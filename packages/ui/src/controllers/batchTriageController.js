// SPDX-License-Identifier: Apache-2.0
// Batch Hit Triage, Multi-Protein Matrix tables, and file drop ingestion.

export function createBatchTriageController($c) {
  const batchTriageNoteInputEl = $c.mount.querySelector('#batch-triage-note-input');
  const btnBatchTriageNoteSave = $c.mount.querySelector('#btn-batch-triage-note-save');
  const btnExportTriageCsv = $c.mount.querySelector('#btn-export-triage-csv');
  const batchCheckpointDirInput = $c.mount.querySelector('#batch-checkpoint-dir');
  const btnBatchCheckpointBrowse = $c.mount.querySelector('#btn-batch-checkpoint-browse');
  const btnBatchCheckpointInspect = $c.mount.querySelector('#btn-batch-checkpoint-inspect');
  const chkBatchResumeCheckpoint = $c.mount.querySelector('#chk-batch-resume-checkpoint');
  const batchCheckpointSummaryEl = $c.mount.querySelector('#batch-checkpoint-summary');

  function getActiveBatchComplexId() {
    return String($c.currentBatchReport?.complex_id || $c.activeReferenceComplexId || $c.complexSelect?.value || '').toUpperCase();
  }

  function updateBatchTriageNoteBar() {
    if (!$c.batchTriageNoteBarEl) return;
    const results = Array.isArray($c.currentBatchReport?.results) ? $c.currentBatchReport.results : [];
    const activeRow = results.find((r) => r.ligand_id === $c.selectedBatchLigandId) || null;
    if (!activeRow) {
      $c.batchTriageNoteBarEl.style.display = 'none';
      return;
    }
    const cid = getActiveBatchComplexId();
    const key = $c.buildBatchTriageKey(cid, activeRow.ligand_id);
    const entry = $c.getTriageEntry($c.hitTriageMap, key);
    $c.batchTriageNoteBarEl.style.display = 'flex';
    if ($c.batchTriageNoteTitleEl) {
      $c.batchTriageNoteTitleEl.textContent = `${activeRow.ligand_name || activeRow.ligand_id} · ${$c.formatTriageLabel(entry?.status)}`;
    }
    if (batchTriageNoteInputEl) {
      batchTriageNoteInputEl.value = entry?.note || '';
    }
  }

  function commitActiveBatchTriageNote() {
    const results = Array.isArray($c.currentBatchReport?.results) ? $c.currentBatchReport.results : [];
    const activeRow = results.find((r) => r.ligand_id === $c.selectedBatchLigandId) || null;
    if (!activeRow || !batchTriageNoteInputEl) return;
    const cid = getActiveBatchComplexId();
    const key = $c.buildBatchTriageKey(cid, activeRow.ligand_id);
    $c.hitTriageMap = $c.setTriageDecision($c.hitTriageMap, {
      key,
      complexId: cid,
      ligandId: activeRow.ligand_id,
      ligandName: activeRow.ligand_name || activeRow.ligand_id,
      poseId: 1,
      note: batchTriageNoteInputEl.value || '',
    });
    renderBatchResultsTable();
  }

  btnBatchTriageNoteSave?.addEventListener('click', commitActiveBatchTriageNote);
  batchTriageNoteInputEl?.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      commitActiveBatchTriageNote();
    }
  });
  $c.mount.querySelectorAll?.('[data-triage-filter]')?.forEach?.((btn) => {
    btn.addEventListener('click', () => {
      $c.activeBatchTriageFilter = btn.dataset.triageFilter || 'all';
      renderBatchResultsTable();
    });
  });
  $c.batchTriagePbValidChk?.addEventListener('change', () => {
    $c.batchTriagePbValidOnly = Boolean($c.batchTriagePbValidChk.checked);
    renderBatchResultsTable();
  });
  btnExportTriageCsv?.addEventListener('click', async () => {
    const results = Array.isArray($c.currentBatchReport?.results) ? $c.currentBatchReport.results : [];
    if (!results.length) return;
    const cid = getActiveBatchComplexId();
    const filtered = $c.filterRowsByTriage(
      results,
      $c.hitTriageMap,
      (r) => $c.buildBatchTriageKey(cid, r.ligand_id),
      { triageFilter: $c.activeBatchTriageFilter, onlyValidPoses: $c.batchTriagePbValidOnly }
    );
    const provTier =
      $c.currentBatchReport?.provenance_tier ||
      (String($c.currentBatchReport?.engine_mode || '').toLowerCase().startsWith('showcase:')
        ? 'ILLUSTRATIVE'
        : 'LIVE');
    const csvText = $c.buildBatchTriageCsv(filtered, $c.hitTriageMap, {
      complexId: cid,
      provenanceTier: provTier,
      provenanceNote: $c.currentBatchReport?.provenance_note || '',
    });
    const suffix = $c.activeBatchTriageFilter === 'all' ? 'triage_all' : `triage_${$c.activeBatchTriageFilter}`;
    const filename = `${(cid || 'batch').toLowerCase()}_${suffix}.csv`;
    if (typeof $c.onSaveExportFile === 'function') {
      const bytes = new TextEncoder().encode(csvText);
      await $c.onSaveExportFile({
        filename,
        mime: 'text/csv;charset=utf-8',
        bytes,
        filterName: 'CSV Table',
        extensions: ['csv'],
      }).catch(() => {});
    } else {
      $c.triggerTextDownload(filename, 'text/csv;charset=utf-8', csvText);
    }
  });
  btnBatchCheckpointBrowse?.addEventListener('click', async () => {
    if (typeof $c.onPickCampaignOutputDir !== 'function') return;
    const picked = await $c.onPickCampaignOutputDir().catch(() => null);
    if (picked && batchCheckpointDirInput) {
      batchCheckpointDirInput.value = picked;
      btnBatchCheckpointInspect?.click?.();
    }
  });
  btnBatchCheckpointInspect?.addEventListener('click', async () => {
    const dir = String(batchCheckpointDirInput?.value || '').trim();
    if (!batchCheckpointSummaryEl) return;
    if (!dir) {
      batchCheckpointSummaryEl.style.display = 'block';
      batchCheckpointSummaryEl.textContent = 'Enter or choose a folder to inspect campaign_checkpoint.json.';
      return;
    }
    if (typeof $c.onInspectCampaignCheckpoint !== 'function') {
      batchCheckpointSummaryEl.style.display = 'block';
      batchCheckpointSummaryEl.textContent = 'Disk checkpoint inspection is available on Desktop / local daemon.';
      return;
    }
    try {
      const info = await $c.onInspectCampaignCheckpoint(dir);
      batchCheckpointSummaryEl.style.display = 'block';
      if (!info) {
        batchCheckpointSummaryEl.textContent = 'No existing campaign_checkpoint.json in this folder — a fresh checkpoint will be created on run.';
      } else {
        batchCheckpointSummaryEl.textContent = `Found ${info.kind} checkpoint: ${info.completed_items}/${info.total_items} completed (${info.remaining_items} remaining${info.failed_items ? `, ${info.failed_items} failed` : ''}) · seed ${info.seed} · exh ${info.exhaustiveness}${info.warning ? ` — ${info.warning}` : ''}`;
      }
    } catch (err) {
      batchCheckpointSummaryEl.style.display = 'block';
      batchCheckpointSummaryEl.textContent = `Checkpoint inspect error: ${err?.message || String(err)}`;
    }
  });

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    const onTriageKeydown = (ev) => {
      if ($c.activeTab !== 'docking' || $c.dockWorkflowMode !== 'batch' || $c.batchScreeningMode !== 'single') return;
      if (!$c.selectedBatchLigandId || !$c.currentBatchReport?.results?.length) return;
      const tag = String(ev.target?.tagName || '').toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || ev.target?.isContentEditable) return;
      if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
      const k = String(ev.key || '').toLowerCase();
      if (k === 'arrowdown' || k === 'arrowup') {
        const cid = getActiveBatchComplexId();
        const visible = $c.filterRowsByTriage(
          $c.currentBatchReport.results,
          $c.hitTriageMap,
          (r) => $c.buildBatchTriageKey(cid, r.ligand_id),
          { triageFilter: $c.activeBatchTriageFilter, onlyValidPoses: $c.batchTriagePbValidOnly }
        );
        if (!visible.length) return;
        const curIdx = visible.findIndex((r) => r.ligand_id === $c.selectedBatchLigandId);
        const nextIdx =
          k === 'arrowdown'
            ? (curIdx < 0 ? 0 : Math.min(visible.length - 1, curIdx + 1))
            : (curIdx <= 0 ? 0 : curIdx - 1);
        const nextRow = visible[nextIdx];
        if (nextRow && nextRow.ligand_id !== $c.selectedBatchLigandId) {
          ev.preventDefault?.();
          $c.selectedBatchLigandId = nextRow.ligand_id;
          renderBatchResultsTable();
          if (!String($c.currentBatchReport?.batch_id || '').startsWith('showcase_')) {
            $c.onSelectBatchLigand?.(nextRow);
          }
        }
        return;
      }
      const mapStatus = k === 'k' ? 'keep' : k === 'r' ? 'review' : k === 'x' ? 'reject' : null;
      if (!mapStatus) return;
      const row = $c.currentBatchReport.results.find((r) => r.ligand_id === $c.selectedBatchLigandId);
      if (!row) return;
      const cid = getActiveBatchComplexId();
      const key = $c.buildBatchTriageKey(cid, row.ligand_id);
      const prev = $c.getTriageEntry($c.hitTriageMap, key)?.status || 'unreviewed';
      $c.hitTriageMap = $c.setTriageDecision($c.hitTriageMap, {
        key,
        complexId: cid,
        ligandId: row.ligand_id,
        ligandName: row.ligand_name || row.ligand_id,
        poseId: 1,
        status: prev === mapStatus ? 'unreviewed' : mapStatus,
      });
      renderBatchResultsTable();
    };
    document.addEventListener('keydown', onTriageKeydown);
    $c.triageKeyListenerCleanup = () => document.removeEventListener('keydown', onTriageKeydown);
  }

  function renderBatchResultsTable() {
    const tbody = $c.mount.querySelector('#batch-results-tbody');
    const results = Array.isArray($c.currentBatchReport?.results) ? $c.currentBatchReport.results : [];
    const cid = getActiveBatchComplexId();
    $c.updateBatchActionButtons();
    if (btnExportTriageCsv) btnExportTriageCsv.disabled = results.length === 0;

    const counts = $c.summarizeTriageCounts(results, $c.hitTriageMap, (r) => $c.buildBatchTriageKey(cid, r.ligand_id));
    if ($c.batchTriageBarEl) {
      $c.batchTriageBarEl.style.display = results.length > 0 ? 'flex' : 'none';
      const setChip = (id, text, mode) => {
        const el = $c.mount.querySelector(id);
        if (!el) return;
        el.textContent = text;
        el.classList.toggle('active', $c.activeBatchTriageFilter === mode);
      };
      setChip('#btn-triage-filter-all', `All (${counts.total})`, 'all');
      setChip('#btn-triage-filter-keep', `Keep (${counts.keep})`, 'keep');
      setChip('#btn-triage-filter-review', `Review (${counts.review})`, 'review');
      setChip('#btn-triage-filter-reject', `Reject (${counts.reject})`, 'reject');
    }

    if (!results.length) {
      tbody.innerHTML =
        '<tr><td colspan="8" class="kite-empty-row">No batch screening results yet.</td></tr>';
      $c.renderBatchRowErrorDetail(null);
      updateBatchTriageNoteBar();
      return;
    }

    const visibleRows = $c.filterRowsByTriage(
      results,
      $c.hitTriageMap,
      (r) => $c.buildBatchTriageKey(cid, r.ligand_id),
      { triageFilter: $c.activeBatchTriageFilter, onlyValidPoses: $c.batchTriagePbValidOnly }
    );

    if (!visibleRows.length) {
      tbody.innerHTML =
        '<tr><td colspan="8" class="kite-empty-row">No hits match the active Triage / Pose Trust filter.</td></tr>';
      $c.renderBatchRowErrorDetail(null);
      updateBatchTriageNoteBar();
      return;
    }

    tbody.innerHTML = visibleRows
      .map((row) => {
        const isActive = row.ligand_id === $c.selectedBatchLigandId;
        const hasPoses = $c.isBatchRowPoseAvailable(row);
        const errDetail = hasPoses ? null : $c.formatBatchRowErrorDetail(row);
        const cnn =
          row.best_cnn_score != null && Number.isFinite(Number(row.best_cnn_score))
            ? Number(row.best_cnn_score).toFixed(3)
            : '—';
        const pk =
          row.best_cnn_affinity_pk != null && Number.isFinite(Number(row.best_cnn_affinity_pk))
            ? Number(row.best_cnn_affinity_pk).toFixed(2)
            : '—';
        const aff =
          row.best_affinity_kcal != null
            ? Number(row.best_affinity_kcal).toFixed(2)
            : row.status === 'failed'
              ? 'ERR'
              : '—';
        const src = $c.formatSourceEngineBadge(row.best_source_engine);
        const b2Badge =
          row.boltz2_hybrid_pk != null && Number.isFinite(Number(row.boltz2_hybrid_pk))
            ? ` <span class="kite-src-pill" title="Boltz-2 Hybrid pK">B2 ${Number(row.boltz2_hybrid_pk).toFixed(2)}</span>`
            : '';
        const pt = row?.poses?.[0]?.pose_trust || null;
        let trustHtml = '<span style="color:#94a3b8;">—</span>';
        if (pt && typeof pt === 'object') {
          const st = String(pt.status || 'valid').toLowerCase();
          const pCnt = Number(pt.passed_checks ?? 0);
          const tCnt = Number(pt.total_checks ?? 7);
          const cls =
            st === 'invalid'
              ? 'background:#fee2e2;color:#991b1b;border:1px solid #fca5a5;'
              : st === 'caution'
                ? 'background:#fef3c7;color:#92400e;border:1px solid #fcd34d;'
                : 'background:#dcfce7;color:#15803d;border:1px solid #86efac;';
          const sym = st === 'invalid' ? '✕' : st === 'caution' ? '⚠' : '✓';
          trustHtml = `<span style="display:inline-block;padding:0 4px;border-radius:4px;font-size:10px;font-weight:700;${cls}">${sym} ${pCnt}/${tCnt}</span>`;
        }
        const tKey = $c.buildBatchTriageKey(cid, row.ligand_id);
        const tEntry = $c.getTriageEntry($c.hitTriageMap, tKey);
        const tSt = tEntry?.status || 'unreviewed';
        const hasNote = Boolean(tEntry?.note);
        const triageHtml = `<span class="kite-triage-cell" data-triage-ligand-id="${$c.escapeHtml(row.ligand_id)}">` +
          `<button type="button" class="kite-triage-mini${tSt === 'keep' ? ' is-keep' : ''}" data-triage-action="keep" title="Keep (K)">&#10003;</button>` +
          `<button type="button" class="kite-triage-mini${tSt === 'review' ? ' is-review' : ''}" data-triage-action="review" title="Review (R)">?</button>` +
          `<button type="button" class="kite-triage-mini${tSt === 'reject' ? ' is-reject' : ''}" data-triage-action="reject" title="Reject (X)">&#10005;</button>` +
          `${hasNote ? `<span class="kite-triage-note-dot" title="${$c.escapeHtml(tEntry.note)}">&#9998;</span>` : ''}` +
          `</span>`;
        const rowTitleAttr = errDetail?.hasError ? ` title="${$c.escapeHtml(errDetail.message)}"` : '';
        const rowAriaAttr = errDetail?.hasError
          ? ` aria-label="${$c.escapeHtml(`${row.ligand_name || row.ligand_id}: ${errDetail.statusLabel} — ${errDetail.message}`)}"`
          : '';
        const affCellTitle = errDetail?.hasError ? ` title="${$c.escapeHtml(errDetail.message)}"` : '';
        return `
          <tr data-batch-ligand-id="${$c.escapeHtml(row.ligand_id)}" data-batch-status="${$c.escapeHtml(row.status || (hasPoses ? 'completed' : 'empty'))}" data-triage-status="${$c.escapeHtml(tSt)}" class="${isActive ? 'active' : ''}${errDetail?.hasError ? ' is-failed' : ''}"${rowTitleAttr}${rowAriaAttr}>
            <td>#${row.rank}${row.boltz2_affinity_rank != null ? `/${row.boltz2_affinity_rank}` : ''}</td>
            <td title="${$c.escapeHtml(errDetail?.hasError ? `${row.source_file || row.ligand_id} — ${errDetail.message}` : (row.source_file || row.ligand_id))}">${$c.escapeHtml(row.ligand_name || row.ligand_id)}${b2Badge}</td>
            <td class="num">${cnn}</td>
            <td class="num">${pk}</td>
            <td class="num kite-affinity-val"${affCellTitle}>${aff}</td>
            <td>${trustHtml}</td>
            <td>${triageHtml}</td>
            <td><span class="kite-src-pill">${$c.escapeHtml(src)}</span></td>
          </tr>
        `;
      })
      .join('');

    const activeRow = results.find((r) => r.ligand_id === $c.selectedBatchLigandId) || null;
    $c.renderBatchRowErrorDetail(activeRow);
    updateBatchTriageNoteBar();

    tbody.querySelectorAll('[data-triage-action]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const lid = btn.closest?.('[data-triage-ligand-id]')?.dataset?.triageLigandId;
        const row = results.find((r) => r.ligand_id === lid);
        if (!row) return;
        const action = btn.dataset.triageAction;
        const key = $c.buildBatchTriageKey(cid, row.ligand_id);
        const prev = $c.getTriageEntry($c.hitTriageMap, key)?.status || 'unreviewed';
        $c.hitTriageMap = $c.setTriageDecision($c.hitTriageMap, {
          key,
          complexId: cid,
          ligandId: row.ligand_id,
          ligandName: row.ligand_name || row.ligand_id,
          poseId: 1,
          status: prev === action ? 'unreviewed' : action,
        });
        $c.selectedBatchLigandId = lid;
        renderBatchResultsTable();
      });
    });

    tbody.querySelectorAll('tr[data-batch-ligand-id]').forEach((tr) => {
      tr.addEventListener('click', () => {
        const lid = tr.dataset.batchLigandId;
        const row = results.find((r) => r.ligand_id === lid);
        if (row) {
          $c.selectedBatchLigandId = lid;
          renderBatchResultsTable();
          if (!String($c.currentBatchReport?.batch_id || '').startsWith('showcase_')) {
            $c.onSelectBatchLigand?.(row);
          }
        }
      });
    });
  }

  function applyBatchScreeningMode(mode) {
    $c.batchScreeningMode = mode === 'multi' ? 'multi' : 'single';
    const isMulti = $c.batchScreeningMode === 'multi';
    if (isMulti && $c.dockWorkflowMode !== 'batch' && !$c.isWebEdition) {
      $c.applyDockWorkflowMode('batch');
    }
    if ($c.btnBatchModeSingle) {
      $c.btnBatchModeSingle.classList.toggle('active', !isMulti);
      $c.btnBatchModeSingle.setAttribute('aria-selected', !isMulti ? 'true' : 'false');
    }
    if ($c.btnBatchModeMulti) {
      $c.btnBatchModeMulti.classList.toggle('active', isMulti);
      $c.btnBatchModeMulti.setAttribute('aria-selected', isMulti ? 'true' : 'false');
    }
    if ($c.batchSinglePane) $c.batchSinglePane.style.display = isMulti ? 'none' : '';
    if ($c.batchMultiPane) $c.batchMultiPane.style.display = isMulti ? '' : 'none';
    if (isMulti) {
      syncMultiTargetInventory();
      renderMultiTargetsTable();
      renderMultiMatrixTable();
    }
  }

  function getVisibleMultiTargets() {
    return $c.complexInventoryState.filter((c) => $c.multiPoolTargetIds.has(c.id));
  }

  function syncMultiTargetInventory() {
    const validIds = new Set($c.complexInventoryState.map((c) => c.id));
    for (const id of Array.from($c.multiPoolTargetIds)) {
      if (!validIds.has(id)) $c.multiPoolTargetIds.delete(id);
    }
    for (const id of Array.from($c.multiSelectedTargetIds)) {
      if (!validIds.has(id) || !$c.multiPoolTargetIds.has(id)) $c.multiSelectedTargetIds.delete(id);
    }
    for (const id of Array.from($c.knownComplexTargetIds)) {
      if (!validIds.has(id)) $c.knownComplexTargetIds.delete(id);
    }
    for (const id of Array.from($c.dismissedMultiTargetIds)) {
      if (!validIds.has(id)) $c.dismissedMultiTargetIds.delete(id);
    }
    for (const c of $c.complexInventoryState) {
      if (c?.is_ephemeral) continue;
      if (!$c.knownComplexTargetIds.has(c.id)) {
        $c.knownComplexTargetIds.add(c.id);
        if (!$c.BUILTIN_EXAMPLE_COMPLEX_IDS.has(c.id) && !$c.dismissedMultiTargetIds.has(c.id)) {
          $c.multiPoolTargetIds.add(c.id);
          $c.multiSelectedTargetIds.add(c.id);
        }
      }
      if (!$c.multiTargetBoxModes.has(c.id)) {
        const saved = $c.multiTargetBoxSummaryMap.get(c.id);
        $c.multiTargetBoxModes.set(c.id, saved?.box_mode || 'auto');
      }
    }
  }

  function syncMultiTargetLigandOverrides() {
    const validLigandIds = new Set($c.ligandLibraryItems.map((it) => it.ligand_id));
    for (const [cid, set] of Array.from($c.multiTargetLigandOverrides.entries())) {
      if (!$c.multiPoolTargetIds.has(cid)) {
        $c.multiTargetLigandOverrides.delete(cid);
        continue;
      }
      for (const lid of Array.from(set)) {
        if (!validLigandIds.has(lid)) set.delete(lid);
      }
    }
    if ($c.activeMultiLigandPickerComplexId && !$c.multiPoolTargetIds.has($c.activeMultiLigandPickerComplexId)) {
      $c.activeMultiLigandPickerComplexId = null;
    }
  }

  function getEffectiveLigandIdsForTarget(complexId) {
    const customSet = $c.multiTargetLigandOverrides.get(complexId);
    if (customSet) {
      return $c.ligandLibraryItems
        .filter((it) => customSet.has(it.ligand_id))
        .map((it) => it.ligand_id);
    }
    return $c.getSelectedLibraryIds();
  }

  function buildMultiTargetSpec(complexId) {
    const mode = $c.multiTargetBoxModes.get(complexId) || 'auto';
    const saved = $c.multiTargetBoxSummaryMap.get(complexId) || null;
    const customSet = $c.multiTargetLigandOverrides.get(complexId);
    const spec = {
      complex_id: complexId,
      box_mode: mode,
      grid_box:
        mode === 'custom' && saved && Array.isArray(saved.center) && Array.isArray(saved.size)
          ? {
              center: [...saved.center],
              size: [...saved.size],
              padding_angstrom: Number(saved.padding_angstrom ?? 4.0),
            }
          : null,
    };
    if (customSet) {
      spec.ligand_ids = $c.ligandLibraryItems
        .filter((it) => customSet.has(it.ligand_id))
        .map((it) => it.ligand_id);
    }
    return spec;
  }

  function getMultiProteinTargetsSelection() {
    syncMultiTargetInventory();
    syncMultiTargetLigandOverrides();
    return getVisibleMultiTargets()
      .filter((c) => $c.multiSelectedTargetIds.has(c.id))
      .map((c) => buildMultiTargetSpec(c.id));
  }

  function updateMultiBatchActionButtons() {
    if (!$c.btnRunMultiBatch) return;
    const visible = getVisibleMultiTargets();
    const checkedTargets = visible.filter((c) => $c.multiSelectedTargetIds.has(c.id));
    const nTargets = checkedTargets.length;
    const nSharedLigands = $c.getSelectedLibraryIds().length;
    let hasCustom = false;
    let totalPairs = 0;
    let anyEmptyTarget = false;
    for (const c of checkedTargets) {
      if ($c.multiTargetLigandOverrides.has(c.id)) hasCustom = true;
      const cnt = getEffectiveLigandIdsForTarget(c.id).length;
      totalPairs += cnt;
      if (cnt === 0) anyEmptyTarget = true;
    }
    if ($c.multiTargetCountBadge) {
      $c.multiTargetCountBadge.textContent = `${nTargets} ${nTargets === 1 ? 'protein' : 'proteins'}`;
      $c.multiTargetCountBadge.className = `kite-badge ${nTargets >= 2 ? 'accent' : ''}`;
    }
    if ($c.btnMultiClearReceptors) {
      $c.btnMultiClearReceptors.disabled = $c.multiBatchBusy || visible.length === 0;
    }
    $c.btnRunMultiBatch.textContent = $c.multiBatchBusy
      ? 'Screening Matrix...'
      : hasCustom
        ? `Screen Matrix (${nTargets} · ${totalPairs} ${totalPairs === 1 ? 'pair' : 'pairs'})`
        : `Screen Matrix (${nTargets}×${nSharedLigands})`;
    $c.btnRunMultiBatch.disabled =
      $c.multiBatchBusy || nTargets === 0 || totalPairs === 0 || anyEmptyTarget;
    if ($c.btnCancelMultiBatch) $c.btnCancelMultiBatch.disabled = !$c.multiBatchBusy;
    const hasReport = Boolean($c.currentMultiProteinReport && $c.currentMultiProteinReport.matrix_id);
    if ($c.btnExportMultiCsv) $c.btnExportMultiCsv.disabled = !hasReport;
    if ($c.btnExportMultiXlsx) $c.btnExportMultiXlsx.disabled = !hasReport;
    if ($c.btnExportMultiBundle) $c.btnExportMultiBundle.disabled = !hasReport || $c.multiBatchBusy;
    if ($c.btnMultiPubTable) {
      $c.btnMultiPubTable.disabled = !(
        Array.isArray($c.currentMultiProteinReport?.matrix_rows) &&
        $c.currentMultiProteinReport.matrix_rows.length > 0
      );
    }
    if ($c.multiTargetsTbody) {
      $c.multiTargetsTbody.querySelectorAll('[data-multi-target-run]').forEach((btn) => {
        const cid = btn.dataset.multiTargetRun;
        const cnt = cid ? getEffectiveLigandIdsForTarget(cid).length : 0;
        btn.disabled = $c.multiBatchBusy || cnt === 0;
      });
    }
  }

  function renderMultiTargetLigandPicker() {
    if (!$c.multiTargetLigandPicker || !$c.multiLigPickerList) return;
    syncMultiTargetLigandOverrides();
    const cid = $c.activeMultiLigandPickerComplexId;
    if (!cid || !$c.multiPoolTargetIds.has(cid)) {
      $c.multiTargetLigandPicker.style.display = 'none';
      return;
    }
    $c.multiTargetLigandPicker.style.display = '';
    const isCustom = $c.multiTargetLigandOverrides.has(cid);
    const activeIds = new Set(getEffectiveLigandIdsForTarget(cid));
    if ($c.multiLigPickerTitle) {
      $c.multiLigPickerTitle.textContent = `Ligands · ${cid}`;
    }
    if ($c.multiLigPickerBadge) {
      $c.multiLigPickerBadge.textContent = isCustom
        ? `Custom (${activeIds.size}/${$c.ligandLibraryItems.length})`
        : `Shared (${activeIds.size}/${$c.ligandLibraryItems.length})`;
      $c.multiLigPickerBadge.className = `kite-badge ${isCustom ? 'accent' : ''}`;
    }
    $c.btnMultiLigModeShared?.classList.toggle('active', !isCustom);
    $c.btnMultiLigModeCustom?.classList.toggle('active', isCustom);

    const q = $c.multiLigandPickerFilter.trim().toLowerCase();
    const filtered = $c.ligandLibraryItems.filter((it) => {
      if (!q) return true;
      return (
        String(it.name || '').toLowerCase().includes(q) ||
        String(it.ligand_id || '').toLowerCase().includes(q)
      );
    });
    if (!$c.ligandLibraryItems.length) {
      $c.multiLigPickerList.innerHTML =
        '<div class="kite-empty-row">Add .sdf / .mol2 ligands above to assign ligands per protein.</div>';
      return;
    }
    if (!filtered.length) {
      $c.multiLigPickerList.innerHTML = '<div class="kite-empty-row">No matching ligands.</div>';
      return;
    }
    $c.multiLigPickerList.innerHTML = filtered
      .map((it) => {
        const lid = it.ligand_id;
        const checked = activeIds.has(lid);
        return `
          <label class="kite-multi-lig-opt" title="${$c.escapeHtml(it.source_file || lid)}">
            <input type="checkbox" data-multi-lig-item="${$c.escapeHtml(lid)}" ${checked ? 'checked' : ''} />
            <span class="kite-multi-lig-opt-name">${$c.escapeHtml(it.name || lid)}</span>
            <span class="kite-multi-lig-opt-meta">${Number(it.molecular_weight || 0).toFixed(0)} Da</span>
          </label>
        `;
      })
      .join('');

    $c.multiLigPickerList.querySelectorAll('[data-multi-lig-item]').forEach((cb) => {
      cb.addEventListener('change', () => {
        const lid = cb.dataset.multiLigItem;
        if (!lid || !$c.activeMultiLigandPickerComplexId) return;
        let set = $c.multiTargetLigandOverrides.get($c.activeMultiLigandPickerComplexId);
        if (!set) {
          set = new Set($c.getSelectedLibraryIds());
          $c.multiTargetLigandOverrides.set($c.activeMultiLigandPickerComplexId, set);
        }
        if (cb.checked) set.add(lid);
        else set.delete(lid);
        renderMultiTargetsTable();
        renderMultiTargetLigandPicker();
      });
    });
  }

  function formatTargetBoxSummary(id, mode) {
    const saved = $c.multiTargetBoxSummaryMap.get(id);
    if (mode === 'blind') {
      return {
        label: 'Blind',
        cls: 'kite-multi-box-pill',
        title: 'Whole-receptor blind docking box',
      };
    }
    if (saved && Array.isArray(saved.size) && saved.size.length === 3) {
      const sz = saved.size.map((v) => Math.round(Number(v) || 0)).join('×');
      const ctr = Array.isArray(saved.center)
        ? saved.center.map((v) => Number(v).toFixed(1)).join(', ')
        : '0, 0, 0';
      return {
        label: `${sz} Å`,
        cls: `kite-multi-box-pill${mode === 'custom' ? ' custom' : ''}`,
        title: `Center (${ctr}) Å · Size (${sz}) Å`,
      };
    }
    return {
      label: mode === 'custom' ? 'Set Box' : 'Auto',
      cls: `kite-multi-box-pill${mode === 'custom' ? ' custom' : ''}`,
      title:
        mode === 'custom'
          ? 'Click Edit Box to adjust this receptor pocket in 3D'
          : 'Auto-box around crystal ligand (falls back to blind box for apo proteins)',
    };
  }

  function renderMultiTargetsTable() {
    if (!$c.multiTargetsTbody) return;
    syncMultiTargetInventory();
    syncMultiTargetLigandOverrides();
    const visibleTargets = getVisibleMultiTargets();
    if (!visibleTargets.length) {
      if ($c.multiTargetSelectAll) $c.multiTargetSelectAll.checked = false;
      $c.multiTargetsTbody.innerHTML =
        '<tr><td colspan="6" class="kite-empty-row">No target proteins added. Click + Add Proteins to load .pdb / .cif receptors.</td></tr>';
      renderMultiTargetLigandPicker();
      updateMultiBatchActionButtons();
      return;
    }

    if ($c.multiTargetSelectAll) {
      $c.multiTargetSelectAll.checked = visibleTargets.every((c) =>
        $c.multiSelectedTargetIds.has(c.id)
      );
    }

    const totalLibCount = $c.ligandLibraryItems.length;
    $c.multiTargetsTbody.innerHTML = visibleTargets
      .map((c) => {
        const checked = $c.multiSelectedTargetIds.has(c.id);
        const mode = $c.multiTargetBoxModes.get(c.id) || 'auto';
        const isCurrent = c.id === $c.activeReferenceComplexId;
        const boxInfo = formatTargetBoxSummary(c.id, mode);
        const isCustomLig = $c.multiTargetLigandOverrides.has(c.id);
        const effLigIds = getEffectiveLigandIdsForTarget(c.id);
        const isPickerOpen = $c.activeMultiLigandPickerComplexId === c.id;
        const ligLabel = isCustomLig
          ? `${effLigIds.length}/${totalLibCount}`
          : `All (${effLigIds.length})`;
        const ligTitle = isCustomLig
          ? `Custom ligand subset for ${c.id} (${effLigIds.length} selected) — click to edit`
          : `Using shared ligand library (${effLigIds.length} selected) — click to assign custom ligands for ${c.id}`;
        const runDisabled = $c.multiBatchBusy || effLigIds.length === 0;
        return `
          <tr data-multi-target-row="${$c.escapeHtml(c.id)}">
            <td class="chk"><input type="checkbox" data-multi-target-select="${$c.escapeHtml(c.id)}" ${checked ? 'checked' : ''} /></td>
            <td title="${$c.escapeHtml(c.title || c.id)}">
              <span class="kite-multi-target-id${isCurrent ? ' is-active' : ''}">${isCurrent ? '<span class="kite-multi-target-dot"></span>' : ''}${$c.escapeHtml(c.id)}</span>
            </td>
            <td>
              <select class="kite-select-xs" data-multi-target-mode="${$c.escapeHtml(c.id)}" aria-label="Pocket mode for ${$c.escapeHtml(c.id)}">
                <option value="auto" ${mode === 'auto' ? 'selected' : ''}>Auto</option>
                <option value="custom" ${mode === 'custom' ? 'selected' : ''}>Custom</option>
                <option value="blind" ${mode === 'blind' ? 'selected' : ''}>Blind</option>
              </select>
            </td>
            <td><span class="${boxInfo.cls}" title="${$c.escapeHtml(boxInfo.title)}">${$c.escapeHtml(boxInfo.label)}</span></td>
            <td>
              <button type="button" class="kite-multi-lig-pill${isCustomLig ? ' custom' : ''}${isPickerOpen ? ' open' : ''}" data-multi-target-ligands="${$c.escapeHtml(c.id)}" title="${$c.escapeHtml(ligTitle)}">${$c.escapeHtml(ligLabel)}</button>
            </td>
            <td class="num"><span class="kite-multi-row-actions"><button type="button" class="kite-btn sm" data-multi-target-edit="${$c.escapeHtml(c.id)}" title="Open ${$c.escapeHtml(c.id)} in 3D to edit its pocket box">Box</button><button type="button" class="kite-btn sm kite-multi-run-btn" data-multi-target-run="${$c.escapeHtml(c.id)}" aria-label="Run only ${$c.escapeHtml(c.id)}" title="Run screening on ONLY ${$c.escapeHtml(c.id)} (${effLigIds.length} ligands)" ${runDisabled ? 'disabled' : ''}>▶</button><button type="button" class="kite-btn sm kite-multi-remove-btn" data-multi-target-remove="${$c.escapeHtml(c.id)}" aria-label="Remove ${$c.escapeHtml(c.id)}" title="Remove ${$c.escapeHtml(c.id)} from matrix">×</button></span></td>
          </tr>
        `;
      })
      .join('');

    $c.multiTargetsTbody.querySelectorAll('[data-multi-target-select]').forEach((cb) => {
      cb.addEventListener('change', () => {
        const cid = cb.dataset.multiTargetSelect;
        if (cb.checked) $c.multiSelectedTargetIds.add(cid);
        else $c.multiSelectedTargetIds.delete(cid);
        const currentVisible = getVisibleMultiTargets();
        if ($c.multiTargetSelectAll) {
          $c.multiTargetSelectAll.checked =
            currentVisible.length > 0 &&
            currentVisible.every((it) => $c.multiSelectedTargetIds.has(it.id));
        }
        updateMultiBatchActionButtons();
      });
    });

    $c.multiTargetsTbody.querySelectorAll('[data-multi-target-mode]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const cid = sel.dataset.multiTargetMode;
        if (cid) {
          $c.multiTargetBoxModes.set(cid, sel.value || 'auto');
          renderMultiTargetsTable();
        }
      });
    });

    $c.multiTargetsTbody.querySelectorAll('[data-multi-target-ligands]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cid = btn.dataset.multiTargetLigands;
        if (!cid) return;
        $c.activeMultiLigandPickerComplexId = $c.activeMultiLigandPickerComplexId === cid ? null : cid;
        $c.multiLigandPickerFilter = '';
        if ($c.multiLigPickerSearch) $c.multiLigPickerSearch.value = '';
        renderMultiTargetsTable();
        renderMultiTargetLigandPicker();
      });
    });

    $c.multiTargetsTbody.querySelectorAll('[data-multi-target-edit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cid = btn.dataset.multiTargetEdit;
        if (cid) {
          $c.multiSelectedTargetIds.add(cid);
          $c.multiTargetBoxModes.set(cid, 'custom');
          renderMultiTargetsTable();
          $c.onEditMultiProteinTargetBox?.(cid);
        }
      });
    });

    $c.multiTargetsTbody.querySelectorAll('[data-multi-target-run]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cid = btn.dataset.multiTargetRun;
        if (!cid || $c.multiBatchBusy) return;
        const effLigs = getEffectiveLigandIdsForTarget(cid);
        if (!effLigs.length) return;
        $c.onRunMultiProteinBatch?.([buildMultiTargetSpec(cid)]);
      });
    });

    $c.multiTargetsTbody.querySelectorAll('[data-multi-target-remove]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cid = btn.dataset.multiTargetRemove;
        if (cid) {
          $c.multiPoolTargetIds.delete(cid);
          $c.multiSelectedTargetIds.delete(cid);
          $c.multiTargetLigandOverrides.delete(cid);
          if ($c.activeMultiLigandPickerComplexId === cid) $c.activeMultiLigandPickerComplexId = null;
          $c.dismissedMultiTargetIds.add(cid);
          renderMultiTargetsTable();
          renderMultiTargetLigandPicker();
        }
      });
    });

    updateMultiBatchActionButtons();
  }

  function renderMultiMatrixTable() {
    if (!$c.multiMatrixThead || !$c.multiMatrixTbody) return;
    updateMultiBatchActionButtons();
    const report = $c.currentMultiProteinReport;
    const targets = Array.isArray(report?.targets) ? report.targets : [];
    const rows = Array.isArray(report?.matrix_rows) ? report.matrix_rows : [];

    if (!targets.length || !rows.length) {
      $c.multiMatrixThead.innerHTML =
        '<tr><th class="kite-matrix-sticky">Ligand</th><th>Best</th><th class="num">Δ</th></tr>';
      $c.multiMatrixTbody.innerHTML =
        '<tr><td colspan="3" class="kite-empty-row">No multi-protein matrix results yet.</td></tr>';
      return;
    }

    let minVal = Infinity;
    let maxVal = -Infinity;
    for (const r of rows) {
      for (const c of r.cells || []) {
        if (c.best_affinity_kcal != null && Number.isFinite(Number(c.best_affinity_kcal))) {
          const v = Number(c.best_affinity_kcal);
          if (v < minVal) minVal = v;
          if (v > maxVal) maxVal = v;
        }
      }
    }
    const span = maxVal > minVal ? maxVal - minVal : 1;

    $c.multiMatrixThead.innerHTML = `
      <tr>
        <th class="kite-matrix-sticky">Ligand</th>
        <th>Best</th>
        <th class="num" title="Selectivity margin: second_best - best (kcal/mol)">Δ</th>
        ${targets
          .map(
            (t) =>
              `<th class="num" title="${$c.escapeHtml(`${t.complex_id} · pocket: ${t.box_source || 'auto'}`)}">${$c.escapeHtml(t.complex_id)}</th>`
          )
          .join('')}
      </tr>
    `;

    $c.multiMatrixTbody.innerHTML = rows
      .map((row) => {
        const bestTarget = row.best_complex_id || '—';
        const deltaVal =
          row.selectivity_delta_kcal != null && Number.isFinite(Number(row.selectivity_delta_kcal))
            ? Number(row.selectivity_delta_kcal)
            : null;
        const covPct =
          row.coverage_pct != null && Number.isFinite(Number(row.coverage_pct))
            ? Math.round(Number(row.coverage_pct))
            : targets.length > 0
              ? Math.round(
                  ((row.cells || []).filter(
                    (c) => c.best_affinity_kcal != null && Number.isFinite(Number(c.best_affinity_kcal))
                  ).length /
                    targets.length) *
                    100
                )
              : 100;
        const covTag =
          covPct < 100
            ? ` <span class="kite-cov-pill" title="Scored in ${covPct}% of targets">${covPct}%</span>`
            : '';
        const deltaHtml =
          deltaVal != null
            ? `<span class="kite-matrix-delta${deltaVal >= 1.0 && covPct === 100 ? ' strong' : ''}${covPct < 100 ? ' partial' : ''}">+${deltaVal.toFixed(2)}</span>${covTag}`
            : `<span class="kite-matrix-delta">—</span>${covTag}`;

        const cellByTarget = new Map((row.cells || []).map((c) => [c.complex_id, c]));
        const cellsHtml = targets
          .map((t) => {
            const cell = cellByTarget.get(t.complex_id);
            const hasScore =
              cell &&
              cell.best_affinity_kcal != null &&
              Number.isFinite(Number(cell.best_affinity_kcal));
            const cellKey = `${t.complex_id}::${row.ligand_id}`;
            const isBest = Boolean(hasScore && row.best_complex_id === t.complex_id);
            const isSelected = $c.selectedMultiCellKey === cellKey;
            if (!hasScore) {
              if (cell?.status === 'failed') {
                const errTitle = cell?.error ? ` title="${$c.escapeHtml(cell.error)}"` : ' title="Docking failed for this pair"';
                return `<td class="kite-matrix-cell is-failed"${errTitle}>ERR</td>`;
              }
              return `<td class="kite-matrix-cell is-na" title="Not assigned to ${$c.escapeHtml(t.complex_id)}">N/A</td>`;
            }
            const score = Number(cell.best_affinity_kcal);
            const strength = Math.max(0, Math.min(1, (maxVal - score) / span));
            const alpha = (0.05 + strength * 0.22).toFixed(3);
            const bgStyle = isBest
              ? `background:rgba(16,185,129,${(0.12 + strength * 0.16).toFixed(3)})`
              : `background:rgba(11,99,206,${alpha})`;
            const cls = [
              'kite-matrix-cell',
              isBest ? 'is-best' : '',
              isSelected ? 'is-selected' : '',
            ]
              .filter(Boolean)
              .join(' ');
            const tipParts = [
              `${row.ligand_name || row.ligand_id} @ ${t.complex_id}`,
              `${score.toFixed(2)} kcal/mol`,
            ];
            if (cell.best_cnn_score != null) {
              tipParts.push(`CNN ${Number(cell.best_cnn_score).toFixed(3)}`);
            }
            if (cell.best_hbond_count != null) {
              tipParts.push(`${cell.best_hbond_count} H-bonds`);
            }
            tipParts.push('Click to inspect 3D pose');
            return `<td class="${cls}" style="${bgStyle}" data-matrix-cell="1" data-matrix-complex="${$c.escapeHtml(t.complex_id)}" data-matrix-ligand="${$c.escapeHtml(row.ligand_id)}" title="${$c.escapeHtml(tipParts.join(' · '))}">${score.toFixed(2)}</td>`;
          })
          .join('');

        return `
          <tr data-matrix-ligand-row="${$c.escapeHtml(row.ligand_id)}">
            <td class="kite-matrix-sticky" title="${$c.escapeHtml(row.ligand_name || row.ligand_id)}">${$c.escapeHtml(row.ligand_name || row.ligand_id)}</td>
            <td>${bestTarget !== '—' ? `<span class="kite-matrix-best-pill">${$c.escapeHtml(bestTarget)}</span>` : '—'}</td>
            <td class="num">${deltaHtml}</td>
            ${cellsHtml}
          </tr>
        `;
      })
      .join('');

    $c.multiMatrixTbody.querySelectorAll('[data-matrix-cell]').forEach((td) => {
      td.addEventListener('click', () => {
        const cid = td.dataset.matrixComplex;
        const lid = td.dataset.matrixLigand;
        if (!cid || !lid || !$c.currentMultiProteinReport) return;
        const targetReport = ($c.currentMultiProteinReport.targets || []).find(
          (t) => t.complex_id === cid
        );
        const ligandResult = targetReport?.results?.find((r) => r.ligand_id === lid) || null;
        if (!targetReport || !ligandResult) return;
        $c.selectedMultiCellKey = `${cid}::${lid}`;
        renderMultiMatrixTable();
        $c.onSelectMultiProteinCell?.({
          matrixId: $c.currentMultiProteinReport.matrix_id,
          complexId: cid,
          ligandId: lid,
          targetReport,
          ligandResult,
        });
      });
    });
  }

  async function readBrowserFile(file) {
    if (!file) return null;
    const content =
      typeof file.text === 'function' ? await file.text() : String(file.content ?? '');
    return {
      filename: file.name || file.filename || 'upload',
      content,
    };
  }

  async function handleDroppedOrSelectedFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    const ligFiles = [];
    for (const f of files) {
      if (String(f?.name || f?.filename || '').toLowerCase().endsWith('.kiteproj')) {
        await $c.onOpenProject?.(f);
        continue;
      }
      const parsed = await readBrowserFile(f);
      if (!parsed) continue;
      const lower = parsed.filename.toLowerCase();
      if (lower.endsWith('.pdb') || lower.endsWith('.cif') || lower.endsWith('.mmcif') || lower.endsWith('.ent')) {
        await $c.onUploadReceptor?.(parsed);
      } else {
        ligFiles.push(parsed);
      }
    }
    if (ligFiles.length > 0) {
      await $c.onUploadLigands?.(ligFiles);
    }
  }

  // Wire navigation tabs
  $c.mount.querySelectorAll('.kite-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.tab;
      if (tab && tab !== $c.activeTab) {
        $c.applyTabVisuals(tab);
        $c.onTabChange?.(tab);
      }
    });
  });

  // Wire Tab 4 MD Workbench controls, SVG charts, and bottom dock resizer
  const mdSessionBadge = $c.mount.querySelector('#md-session-badge');
  const btnMdPickTopo = $c.mount.querySelector('#btn-md-pick-topo');
  const inputMdTopoFile = $c.mount.querySelector('#input-md-topo-file');
  const btnMdPickTraj = $c.mount.querySelector('#btn-md-pick-traj');
  const inputMdTrajFile = $c.mount.querySelector('#input-md-traj-file');
  const mdTopoPathInput = $c.mount.querySelector('#md-topo-path');
  const mdTrajPathInput = $c.mount.querySelector('#md-traj-path');
  const mdLigandResInput = $c.mount.querySelector('#md-ligand-res-input');
  const mdStripSolvent = $c.mount.querySelector('#md-strip-solvent');
  const mdUnwrapPbc = $c.mount.querySelector('#md-unwrap-pbc');
  const btnMdOpen = $c.mount.querySelector('#btn-md-open');
  const btnMdClose = $c.mount.querySelector('#btn-md-close');
  const mdSessionMeta = $c.mount.querySelector('#md-session-meta');

  const mdAnalyzeBadge = $c.mount.querySelector('#md-analyze-badge');
  const mdAlignSelect = $c.mount.querySelector('#md-align-select');
  const mdRefFrame = $c.mount.querySelector('#md-ref-frame');
  const mdStride = $c.mount.querySelector('#md-stride');
  const mdStartFrame = $c.mount.querySelector('#md-start-frame');
  const mdEndFrame = $c.mount.querySelector('#md-end-frame');
  const mdComputeSasa = $c.mount.querySelector('#md-compute-sasa');
  const mdSasaSamples = $c.mount.querySelector('#md-sasa-samples');
  const mdHbondCutoff = $c.mount.querySelector('#md-hbond-cutoff');
  const mdMetalCutoff = $c.mount.querySelector('#md-metal-cutoff');
  const mdClusterCutoff = $c.mount.querySelector('#md-cluster-cutoff');
  const mdFelTemp = $c.mount.querySelector('#md-fel-temp');
  const mdParamFeedback = $c.mount.querySelector('#md-param-feedback');
  const mdKeepPocketWaters = $c.mount.querySelector('#md-keep-pocket-waters');
  const btnMdAnalyze = $c.mount.querySelector('#btn-md-analyze');
  const mdParamFieldEls = {
    reference_frame: mdRefFrame,
    stride: mdStride,
    start_frame: mdStartFrame,
    end_frame: mdEndFrame,
    sasa_max_samples: mdSasaSamples,
    hbond_cutoff_angstrom: mdHbondCutoff,
    metal_cutoff_angstrom: mdMetalCutoff,
    cluster_cutoff_angstrom: mdClusterCutoff,
    fel_temperature_k: mdFelTemp,
  };
  const mdParamDefaultTitles = Object.fromEntries(
    Object.entries(mdParamFieldEls).map(([k, el]) => [k, el?.getAttribute?.('title') || ''])
  );

  const mdHbondsTbody = $c.mount.querySelector('#md-hbonds-tbody');
  const mdMetalsList = $c.mount.querySelector('#md-metals-list');
  const btnMdExportTs = $c.mount.querySelector('#btn-md-export-ts');
  const btnMdExportRmsf = $c.mount.querySelector('#btn-md-export-rmsf');
  const btnMdExportHbonds = $c.mount.querySelector('#btn-md-export-hbonds');
  const btnMdExportMetals = $c.mount.querySelector('#btn-md-export-metals');
  const btnMdExportSid = $c.mount.querySelector('#btn-md-export-sid');
  const btnMdExportMedoids = $c.mount.querySelector('#btn-md-export-medoids');
  const btnMdExportPca = $c.mount.querySelector('#btn-md-export-pca');
  const btnMdExportDssp = $c.mount.querySelector('#btn-md-export-dssp');
  const btnMdExportChartSvg = $c.mount.querySelector('#btn-md-export-chart-svg');
  const btnMdPubStudio = $c.mount.querySelector('#btn-md-pub-studio');
  const btnMdExportPubSvg = $c.mount.querySelector('#btn-md-export-pub-svg');
  const btnMdExportPubPng = $c.mount.querySelector('#btn-md-export-pub-png');
  const btnMdExportPubHtml = $c.mount.querySelector('#btn-md-export-pub-html');
  const btnMdRmsf3d = $c.mount.querySelector('#btn-md-rmsf-3d');
  const mdRmsfColorbar = $c.mount.querySelector('#md-rmsf-colorbar');
  const mdRmsfCbMin = $c.mount.querySelector('#md-rmsf-cb-min');
  const mdRmsfCbMax = $c.mount.querySelector('#md-rmsf-cb-max');
  const btnMdSendStudio = $c.mount.querySelector('#btn-md-send-studio');
  const btnMdOpenAnalyze = $c.mount.querySelector('#btn-md-open-analyze');
  const btnMdSendEnsemble = $c.mount.querySelector('#btn-md-send-ensemble');
  const mdGeometryHost = $c.mount.querySelector('#md-geometry-host');
  const md2dOccupancyHost = $c.mount.querySelector('#md-2d-occupancy-host');
  const mdEnergyHost = $c.mount.querySelector('#md-energy-host');
  const mdCompareHost = $c.mount.querySelector('#md-compare-host');
  const mdStoryboardHost = $c.mount.querySelector('#md-storyboard-host');
  const mdChartNote = $c.mount.querySelector('#md-chart-note');
  const mdCaptionBanner = $c.mount.querySelector('#md-storyboard-caption-banner');
  $c.mdRmsfHeatmapActive = false;
  const mdGeometryAnd2dPanel = $c.attachMdGeometryAnd2dPanels($c.mount, {
    onComputeGeometry: $c.onMdComputeGeometry,
    onSeekFrame: (idx) => $c.onMdSeekFrame?.(idx),
    onRequest2dOccupancy: $c.onMdRequest2dOccupancy,
    onFocusResidue: $c.onMdFocusResidue,
    onDownloadArtifact: $c.onDownloadArtifact,
  });
  const mdAdvancedPanel = $c.attachMdAdvancedPanels($c.mount, {
    onScoreBindingEnergy: $c.onMdScoreBindingEnergy,
    onLoadThermodynamicsFile: $c.onMdLoadThermodynamics,
    onCompareMdRuns: $c.onMdCompareRuns,
    onTrackMdCrypticPockets: $c.onMdTrackCrypticPockets,
    onSeekFrame: (idx) => $c.onMdSeekFrame?.(idx),
    onFocusResidue: $c.onMdFocusResidue,
    onDownloadArtifact: $c.onDownloadArtifact,
  });
  const mdStoryboardPanel = $c.attachMdStoryboardPanel($c.mount, {
    onApplyTemplate: $c.onMdStoryboardApplyTemplate,
    onCaptureShot: $c.onMdStoryboardCaptureShot,
    onSelectShot: $c.onMdStoryboardSelectShot,
    onUpdateShot: $c.onMdStoryboardUpdateShot,
    onRecaptureShotCamera: $c.onMdStoryboardRecaptureCamera,
    onMoveShot: $c.onMdStoryboardMoveShot,
    onDuplicateShot: $c.onMdStoryboardDuplicateShot,
    onDeleteShot: $c.onMdStoryboardDeleteShot,
    onClearStoryboard: $c.onMdStoryboardClear,
    onTogglePreview: $c.onMdStoryboardTogglePreview,
    onSaveStoryboard: $c.onMdStoryboardSave,
    onLoadStoryboardFile: $c.onMdStoryboardLoadFile,
    onJumpKeyMoment: (idx) => $c.onMdSeekFrame?.(idx),
  });
  const mdMoviePanel = $c.attachMdMoviePanel($c.mount, {
    onRenderMdMovie: $c.onRenderMdMovie,
    onCancelMdMovie: $c.onCancelMdMovie,
    onProbeCapability: $c.onProbeMdMovieCapability,
    onOpenScenarioWizard: () => {
      $c.mdChartTab = 'storyboard';
      if ($c.mdDockHeight < 300) $c.applyMdDockHeight(310);
      $c.renderMdChartView();
    },
  });

  const mdWorkbenchDock = $c.mount.querySelector('#md-workbench-dock');
  const mdDockResizer = $c.mount.querySelector('#md-dock-resizer');
  const btnMdPlay = $c.mount.querySelector('#btn-md-play');
  const btnMdPrev = $c.mount.querySelector('#btn-md-prev');
  return { batchTriageNoteInputEl, btnBatchTriageNoteSave, btnExportTriageCsv, batchCheckpointDirInput, btnBatchCheckpointBrowse, btnBatchCheckpointInspect, chkBatchResumeCheckpoint, batchCheckpointSummaryEl, getActiveBatchComplexId, updateBatchTriageNoteBar, commitActiveBatchTriageNote, renderBatchResultsTable, applyBatchScreeningMode, getVisibleMultiTargets, syncMultiTargetInventory, syncMultiTargetLigandOverrides, getEffectiveLigandIdsForTarget, buildMultiTargetSpec, getMultiProteinTargetsSelection, updateMultiBatchActionButtons, renderMultiTargetLigandPicker, formatTargetBoxSummary, renderMultiTargetsTable, renderMultiMatrixTable, readBrowserFile, handleDroppedOrSelectedFiles, mdSessionBadge, btnMdPickTopo, inputMdTopoFile, btnMdPickTraj, inputMdTrajFile, mdTopoPathInput, mdTrajPathInput, mdLigandResInput, mdStripSolvent, mdUnwrapPbc, btnMdOpen, btnMdClose, mdSessionMeta, mdAnalyzeBadge, mdAlignSelect, mdRefFrame, mdStride, mdStartFrame, mdEndFrame, mdComputeSasa, mdSasaSamples, mdHbondCutoff, mdMetalCutoff, mdClusterCutoff, mdFelTemp, mdParamFeedback, mdKeepPocketWaters, btnMdAnalyze, mdParamFieldEls, mdParamDefaultTitles, mdHbondsTbody, mdMetalsList, btnMdExportTs, btnMdExportRmsf, btnMdExportHbonds, btnMdExportMetals, btnMdExportSid, btnMdExportMedoids, btnMdExportPca, btnMdExportDssp, btnMdExportChartSvg, btnMdPubStudio, btnMdExportPubSvg, btnMdExportPubPng, btnMdExportPubHtml, btnMdRmsf3d, mdRmsfColorbar, mdRmsfCbMin, mdRmsfCbMax, btnMdSendStudio, btnMdOpenAnalyze, btnMdSendEnsemble, mdGeometryHost, md2dOccupancyHost, mdEnergyHost, mdCompareHost, mdStoryboardHost, mdChartNote, mdCaptionBanner, mdGeometryAnd2dPanel, mdAdvancedPanel, mdStoryboardPanel, mdMoviePanel, mdWorkbenchDock, mdDockResizer, btnMdPlay, btnMdPrev };
}
