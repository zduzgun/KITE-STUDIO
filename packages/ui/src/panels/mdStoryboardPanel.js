// SPDX-License-Identifier: Apache-2.0
/**
 * Tab 4 MD Movie Storyboard Director Panel (ChimeraX-style visual Scenario Wizard).
 * Lives inside the resizable Tab 4 bottom dock alongside Charts so the 3D Mol*
 * viewport stays 100% open & interactive while capturing shots and previewing.
 */

const TEMPLATE_ITEMS = [
  {
    id: 'fly-in-dynamics',
    label: '1. Publication Fly-In & MD Dynamics (10.0s)',
    hint: 'Auto-framed overview → Arc-Fly pocket zoom → full MD + RMSD → finale pull-back',
  },
  {
    id: 'turntable-md',
    label: '2. 360° Full Complex Turntable + MD (8.0s)',
    hint: 'Auto-framed full complex with smooth 360° orbit synced across the full MD trajectory',
  },
  {
    id: 'active-site-focus',
    label: '3. Active-Site Pocket Focus & MD (8.5s)',
    hint: 'Starts directly in unobstructed pocket view (+45° sweep) → pocket MD → full overview',
  },
  {
    id: 'rmsd-peak-slowmo',
    label: '4. RMSD Peak Slow-Motion 0.25× (9.5s)',
    hint: 'Auto-detects peak Ligand/Backbone RMSD, zooms into pocket for 0.25× slow-mo, then pulls out',
  },
  {
    id: 'start-final-morph',
    label: '5. Start ↔ Final Conformation Morph (8.5s)',
    hint: 'Holds 0 ns pose → forward MD → holds final pose → Ping-Pong conformational comparison',
  },
  {
    id: 'shell-to-core',
    label: '6. Glass Shell to Active-Site Reveal (9.5s)',
    hint: '35% translucent glass shell overview (+30° orbit) → clean reveal + pocket dive → pocket MD',
  },
];

const TEMPLATE_HINT_BY_ID = new Map(TEMPLATE_ITEMS.map((it) => [it.id, it.hint]));

function escapeText(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderMdStoryboardDockHtml() {
  const opts = TEMPLATE_ITEMS.map(
    (t) => `<option value="${t.id}">${escapeText(t.label)}</option>`
  ).join('');
  const defaultHint = TEMPLATE_ITEMS[0].hint;
  return `
    <div class="kite-sb-shell" id="md-storyboard-shell">
      <div class="kite-sb-toolbar">
        <div class="kite-sb-toolbar-group">
          <select id="md-sb-template" class="kite-select-sm" aria-label="Movie scenario template" title="${escapeText(defaultHint)}">
            ${opts}
          </select>
          <button id="btn-md-sb-apply-template" data-tour-id="md.storyboardApply" class="kite-btn sm" type="button" disabled>Apply Template</button>
          <button id="btn-md-sb-capture" data-tour-id="md.storyboardCapture" class="kite-btn primary sm" type="button" disabled>+ Capture View</button>
          <button id="btn-md-sb-preview" data-tour-id="md.storyboardPreview" class="kite-btn sm" type="button" disabled>▶ Preview (Mol*)</button>
          <span id="md-sb-preview-status" class="kite-sb-status mono">0 shots · 0.0 s</span>
        </div>
        <div class="kite-sb-toolbar-group">
          <div id="md-sb-moments" class="kite-sb-moments"></div>
          <button id="btn-md-sb-save" data-tour-id="md.storyboardSave" class="kite-btn sm" type="button" disabled title="Export storyboard recipe (.kitemovie.json)">Save .json</button>
          <button id="btn-md-sb-load" class="kite-btn sm" type="button" disabled title="Import storyboard recipe (.kitemovie.json)">Load .json</button>
          <input id="md-sb-file-input" type="file" accept=".json,.kitemovie.json" style="display:none;" />
          <button id="btn-md-sb-clear" class="kite-btn sm" type="button" disabled>Clear</button>
        </div>
      </div>
      <div class="kite-sb-template-hint" id="md-sb-template-hint">${escapeText(defaultHint)}</div>
      <div class="kite-sb-workspace">
        <div class="kite-sb-cards" id="md-sb-cards" role="listbox" aria-label="Movie storyboard shots">
          <div class="kite-sb-empty">Load an MD trajectory, then click <strong>Apply Template</strong> or rotate 3D and click <strong>+ Capture View</strong>.</div>
        </div>
        <div class="kite-sb-editor" id="md-sb-editor" style="display:none;">
          <div class="kite-sb-editor-head">
            <span class="kite-sb-editor-title" id="md-sb-ed-title">Shot #1</span>
            <button id="btn-md-sb-recapture" class="kite-btn xs primary" type="button" title="Replace this shot's camera with current 3D view">Update Camera</button>
          </div>
          <div class="kite-sb-ed-grid">
            <label class="kite-field kite-sb-span2">
              <span>Caption Overlay</span>
              <input id="md-sb-ed-caption" class="kite-num-input" type="text" maxlength="96" placeholder="e.g. Active-Site Approach" />
            </label>
            <label class="kite-field">
              <span>Duration (s)</span>
              <input id="md-sb-ed-dur" class="kite-num-input mono" type="number" min="0.3" max="60" step="0.1" value="2.5" />
            </label>
            <label class="kite-field">
              <span>MD Mode</span>
              <select id="md-sb-ed-mdmode" class="kite-select-sm">
                <option value="hold">Hold Frame</option>
                <option value="play">Play (Start→End)</option>
                <option value="reverse">Reverse</option>
                <option value="pingpong">Ping-Pong</option>
              </select>
            </label>
            <label class="kite-field">
              <span>Start Frame</span>
              <input id="md-sb-ed-start" class="kite-num-input mono" type="number" min="0" value="0" />
            </label>
            <label class="kite-field">
              <span>End Frame</span>
              <input id="md-sb-ed-end" class="kite-num-input mono" type="number" min="0" value="0" />
            </label>
            <label class="kite-field">
              <span>Camera Fly</span>
              <select id="md-sb-ed-trans" class="kite-select-sm">
                <option value="arc">Arc-Fly (SLERP)</option>
                <option value="linear">Linear Fly</option>
                <option value="cut">Instant Cut</option>
              </select>
            </label>
            <label class="kite-field">
              <span>Orbit Motion</span>
              <select id="md-sb-ed-orbit" class="kite-select-sm">
                <option value="none">None</option>
                <option value="rock">Rock (±14°)</option>
                <option value="orbit-30">Orbit +30°</option>
                <option value="orbit-45">Orbit +45°</option>
                <option value="orbit-90">Orbit +90°</option>
                <option value="turntable">360° Turntable</option>
              </select>
            </label>
            <label class="kite-field">
              <span>Surface Opacity (<span id="md-sb-ed-surf-val">0%</span>)</span>
              <input id="md-sb-ed-surf-op" type="range" min="0" max="100" step="2" value="0" />
            </label>
            <label class="kite-field">
              <span>Slice Cutaway</span>
              <select id="md-sb-ed-slice" class="kite-select-sm">
                <option value="none">Off</option>
                <option value="view-plane">View Cutaway</option>
              </select>
            </label>
            <label class="kite-field" id="md-sb-ed-slice-off-wrap">
              <span>Slice Offset (Å)</span>
              <input id="md-sb-ed-slice-off" class="kite-num-input mono" type="number" min="-80" max="80" step="1" value="0" />
            </label>
            <div class="kite-sb-ed-checks">
              <label class="kite-check compact"><input id="md-sb-ed-hud" type="checkbox" checked /> <span>HUD</span></label>
              <label class="kite-check compact"><input id="md-sb-ed-plot" type="checkbox" checked /> <span>RMSD</span></label>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
}

export function attachMdStoryboardPanel(
  mount,
  {
    onApplyTemplate,
    onCaptureShot,
    onSelectShot,
    onUpdateShot,
    onRecaptureShotCamera,
    onMoveShot,
    onDuplicateShot,
    onDeleteShot,
    onClearStoryboard,
    onTogglePreview,
    onSaveStoryboard,
    onLoadStoryboardFile,
    onJumpKeyMoment,
  } = {}
) {
  const tplSel = mount.querySelector('#md-sb-template');
  const tplHintEl = mount.querySelector('#md-sb-template-hint');
  const btnApply = mount.querySelector('#btn-md-sb-apply-template');
  const btnCapture = mount.querySelector('#btn-md-sb-capture');
  const btnPreview = mount.querySelector('#btn-md-sb-preview');
  const statusEl = mount.querySelector('#md-sb-preview-status');
  const momentsEl = mount.querySelector('#md-sb-moments');
  const btnSave = mount.querySelector('#btn-md-sb-save');
  const btnLoad = mount.querySelector('#btn-md-sb-load');
  const fileInp = mount.querySelector('#md-sb-file-input');
  const btnClear = mount.querySelector('#btn-md-sb-clear');
  const cardsEl = mount.querySelector('#md-sb-cards');
  const editorEl = mount.querySelector('#md-sb-editor');
  const edTitle = mount.querySelector('#md-sb-ed-title');
  const btnRecapture = mount.querySelector('#btn-md-sb-recapture');
  const edCaption = mount.querySelector('#md-sb-ed-caption');
  const edDur = mount.querySelector('#md-sb-ed-dur');
  const edMdMode = mount.querySelector('#md-sb-ed-mdmode');
  const edStart = mount.querySelector('#md-sb-ed-start');
  const edEnd = mount.querySelector('#md-sb-ed-end');
  const edTrans = mount.querySelector('#md-sb-ed-trans');
  const edOrbit = mount.querySelector('#md-sb-ed-orbit');
  const edSurfOp = mount.querySelector('#md-sb-ed-surf-op');
  const edSurfVal = mount.querySelector('#md-sb-ed-surf-val');
  const edSlice = mount.querySelector('#md-sb-ed-slice');
  const edSliceOff = mount.querySelector('#md-sb-ed-slice-off');
  const edSliceOffWrap = mount.querySelector('#md-sb-ed-slice-off-wrap');
  const edHud = mount.querySelector('#md-sb-ed-hud');
  const edPlot = mount.querySelector('#md-sb-ed-plot');

  let hasSession = false;
  let totalFrames = 0;
  let storyboard = { shots: [], totalDurationSec: 0 };
  let selectedShotId = null;
  let playing = false;
  let activePlayShotIdx = -1;
  let keyMoments = [];
  let syncingEditor = false;

  function selectedShot() {
    if (!storyboard?.shots?.length) return null;
    return storyboard.shots.find((s) => s.id === selectedShotId) || storyboard.shots[0] || null;
  }

  function updateToolbarState() {
    const hasShots = Boolean(storyboard?.shots?.length);
    if (btnApply) btnApply.disabled = !hasSession || playing;
    if (btnCapture) btnCapture.disabled = !hasSession || playing;
    if (btnPreview) {
      btnPreview.disabled = !hasSession || !hasShots;
      btnPreview.textContent = playing ? '■ Stop Preview' : '▶ Preview (Mol*)';
      btnPreview.className = playing ? 'kite-btn sm warn' : 'kite-btn sm';
    }
    if (btnSave) btnSave.disabled = !hasShots;
    if (btnLoad) btnLoad.disabled = !hasSession || playing;
    if (btnClear) btnClear.disabled = !hasShots || playing;
    if (statusEl && !playing) {
      const count = storyboard?.shots?.length || 0;
      const dur = Number(storyboard?.totalDurationSec || 0).toFixed(1);
      const autoTag = storyboard?.autoFramed ? ' · Auto-Cam' : '';
      statusEl.textContent = `${count} shot${count === 1 ? '' : 's'} · ${dur} s${autoTag}`;
    }
  }

  function renderMoments() {
    if (!momentsEl) return;
    if (!hasSession || keyMoments.length === 0) {
      momentsEl.innerHTML = '';
      return;
    }
    momentsEl.innerHTML = keyMoments
      .slice(0, 3)
      .map(
        (m) =>
          `<button type="button" class="kite-chip xs kite-sb-moment-chip" data-moment-frame="${m.frameIndex}" title="Jump to frame #${m.frameIndex + 1}">${escapeText(m.label)}</button>`
      )
      .join('');
    for (const btn of momentsEl.querySelectorAll('[data-moment-frame]')) {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.momentFrame || '0', 10) || 0;
        onJumpKeyMoment?.(idx);
      });
    }
  }

  function syncEditor() {
    const shot = selectedShot();
    if (!editorEl) return;
    if (!shot) {
      editorEl.style.display = 'none';
      return;
    }
    syncingEditor = true;
    editorEl.style.display = '';
    const idx = storyboard.shots.indexOf(shot);
    if (edTitle) edTitle.textContent = `Shot #${idx + 1}`;
    if (edCaption) edCaption.value = shot.caption || '';
    if (edDur) edDur.value = String(shot.durationSec);
    if (edMdMode) edMdMode.value = shot.mdMode || 'hold';
    const maxIdx = Math.max(0, totalFrames - 1);
    if (edStart) {
      edStart.max = String(maxIdx);
      edStart.value = String(shot.startFrame ?? 0);
    }
    if (edEnd) {
      edEnd.max = String(maxIdx);
      edEnd.value = String(shot.endFrame ?? shot.startFrame ?? 0);
      edEnd.disabled = shot.mdMode === 'hold';
    }
    if (edTrans) edTrans.value = shot.cameraTransition || 'arc';
    if (edOrbit) edOrbit.value = shot.cameraOrbit || 'none';
    const opPct = shot.surfaceVisible ? Math.round((shot.surfaceOpacity ?? 0.4) * 100) : 0;
    if (edSurfOp) edSurfOp.value = String(opPct);
    if (edSurfVal) edSurfVal.textContent = `${opPct}%`;
    if (edSlice) edSlice.value = shot.sliceMode || 'none';
    if (edSliceOff) edSliceOff.value = String(shot.sliceOffset ?? 0);
    if (edSliceOffWrap) edSliceOffWrap.style.opacity = shot.sliceMode === 'view-plane' ? '1' : '0.45';
    if (edHud) edHud.checked = shot.showHud !== false;
    if (edPlot) edPlot.checked = shot.showRmsdPlot !== false;
    syncingEditor = false;
  }

  function emitEditorPatch() {
    if (syncingEditor) return;
    const shot = selectedShot();
    if (!shot) return;
    const opPct = Math.max(0, Math.min(100, Number(edSurfOp?.value || 0)));
    if (edSurfVal) edSurfVal.textContent = `${opPct}%`;
    const mdMode = edMdMode?.value || 'hold';
    if (edEnd) edEnd.disabled = mdMode === 'hold';
    const sliceMode = edSlice?.value || 'none';
    if (edSliceOffWrap) edSliceOffWrap.style.opacity = sliceMode === 'view-plane' ? '1' : '0.45';
    onUpdateShot?.(shot.id, {
      caption: edCaption?.value || '',
      durationSec: Number(edDur?.value || 2.5),
      mdMode,
      startFrame: parseInt(edStart?.value || '0', 10) || 0,
      endFrame: mdMode === 'hold' ? (parseInt(edStart?.value || '0', 10) || 0) : (parseInt(edEnd?.value || '0', 10) || 0),
      cameraTransition: edTrans?.value || 'arc',
      cameraOrbit: edOrbit?.value || 'none',
      surfaceVisible: opPct > 0,
      surfaceOpacity: opPct / 100,
      sliceMode,
      sliceOffset: Number(edSliceOff?.value || 0),
      showHud: Boolean(edHud?.checked ?? true),
      showRmsdPlot: Boolean(edPlot?.checked ?? true),
    });
  }

  function renderCards() {
    if (!cardsEl) return;
    const shots = storyboard?.shots || [];
    if (shots.length === 0) {
      cardsEl.innerHTML = hasSession
        ? '<div class="kite-sb-empty">Click <strong>Apply Template</strong> for a 1-click publication sequence, or frame 3D and click <strong>+ Capture View</strong>.</div>'
        : '<div class="kite-sb-empty">Load an MD trajectory first to build a movie scenario.</div>';
      syncEditor();
      updateToolbarState();
      return;
    }
    if (!selectedShotId || !shots.some((s) => s.id === selectedShotId)) {
      selectedShotId = shots[0].id;
    }
    cardsEl.innerHTML = shots
      .map((s, idx) => {
        const isSel = s.id === selectedShotId;
        const isPlayingThis = playing && activePlayShotIdx === idx;
        const rangeTxt =
          s.mdMode === 'hold'
            ? `Hold #${s.startFrame + 1}`
            : `${s.mdMode === 'reverse' ? 'Rev ' : s.mdMode === 'pingpong' ? 'Loop ' : ''}#${s.startFrame + 1}→#${s.endFrame + 1}`;
        const tags = [rangeTxt];
        if (s.cameraOrbit && s.cameraOrbit !== 'none') tags.push(s.cameraOrbit);
        if (s.surfaceVisible && s.surfaceOpacity > 0.01) tags.push(`Surf ${Math.round(s.surfaceOpacity * 100)}%`);
        if (s.sliceMode === 'view-plane') tags.push(`Slice ${s.sliceOffset}Å`);
        const thumbHtml = s.thumbnail
          ? `<div class="kite-sb-thumb" style="background-image:url('${s.thumbnail}')"></div>`
          : `<div class="kite-sb-thumb kite-sb-thumb-placeholder"><span>#${idx + 1}</span></div>`;
        return `
          <div class="kite-sb-card ${isSel ? 'active' : ''} ${isPlayingThis ? 'playing' : ''}" data-shot-id="${escapeText(s.id)}" role="option" aria-selected="${isSel ? 'true' : 'false'}">
            ${thumbHtml}
            <div class="kite-sb-card-top">
              <span class="kite-sb-idx">#${idx + 1}</span>
              <span class="kite-sb-dur mono">${Number(s.durationSec).toFixed(1)}s</span>
            </div>
            <div class="kite-sb-card-label" title="${escapeText(s.caption || s.label)}">${escapeText(s.label)}</div>
            <div class="kite-sb-card-tags">${tags.map((t) => `<span class="kite-sb-tag">${escapeText(t)}</span>`).join('')}</div>
            <div class="kite-sb-card-actions">
              <button type="button" class="kite-sb-mini" data-sb-act="left" data-shot-id="${escapeText(s.id)}" title="Move left" ${idx === 0 ? 'disabled' : ''}>←</button>
              <button type="button" class="kite-sb-mini" data-sb-act="right" data-shot-id="${escapeText(s.id)}" title="Move right" ${idx === shots.length - 1 ? 'disabled' : ''}>→</button>
              <button type="button" class="kite-sb-mini" data-sb-act="dup" data-shot-id="${escapeText(s.id)}" title="Duplicate">⧉</button>
              <button type="button" class="kite-sb-mini danger" data-sb-act="del" data-shot-id="${escapeText(s.id)}" title="Delete">×</button>
            </div>
          </div>
        `;
      })
      .join('');

    for (const card of cardsEl.querySelectorAll('.kite-sb-card')) {
      card.addEventListener('click', (ev) => {
        const actBtn = ev.target?.closest?.('[data-sb-act]');
        if (actBtn) {
          ev.stopPropagation();
          const act = actBtn.dataset.sbAct;
          const sid = actBtn.dataset.shotId;
          if (act === 'left') onMoveShot?.(sid, -1);
          else if (act === 'right') onMoveShot?.(sid, 1);
          else if (act === 'dup') onDuplicateShot?.(sid);
          else if (act === 'del') onDeleteShot?.(sid);
          return;
        }
        const sid = card.dataset.shotId;
        selectedShotId = sid;
        renderCards();
        onSelectShot?.(sid);
      });
    }

    syncEditor();
    updateToolbarState();
  }

  tplSel?.addEventListener('change', () => {
    const hint = TEMPLATE_HINT_BY_ID.get(tplSel.value) || '';
    if (tplHintEl) tplHintEl.textContent = hint;
    if (tplSel) tplSel.title = hint;
  });
  btnApply?.addEventListener('click', () => {
    if (!hasSession || playing) return;
    onApplyTemplate?.(tplSel?.value || 'fly-in-dynamics');
  });
  btnCapture?.addEventListener('click', () => {
    if (!hasSession || playing) return;
    onCaptureShot?.();
  });
  btnPreview?.addEventListener('click', () => {
    if (!hasSession || !storyboard?.shots?.length) return;
    onTogglePreview?.();
  });
  btnSave?.addEventListener('click', () => {
    if (!storyboard?.shots?.length) return;
    onSaveStoryboard?.();
  });
  btnLoad?.addEventListener('click', () => {
    if (!hasSession || playing) return;
    fileInp?.click();
  });
  fileInp?.addEventListener('change', async () => {
    const file = fileInp.files?.[0];
    fileInp.value = '';
    if (!file) return;
    try {
      const txt = await file.text();
      onLoadStoryboardFile?.(txt, file.name);
    } catch (_) {}
  });
  btnClear?.addEventListener('click', () => {
    if (playing) return;
    selectedShotId = null;
    onClearStoryboard?.();
  });
  btnRecapture?.addEventListener('click', () => {
    const shot = selectedShot();
    if (!shot || playing) return;
    onRecaptureShotCamera?.(shot.id);
  });

  for (const el of [edCaption, edDur, edMdMode, edStart, edEnd, edTrans, edOrbit, edSurfOp, edSlice, edSliceOff, edHud, edPlot]) {
    el?.addEventListener('change', emitEditorPatch);
    if (el === edSurfOp || el === edCaption) {
      el?.addEventListener('input', emitEditorPatch);
    }
  }

  return {
    setSession(summary) {
      hasSession = Boolean(summary?.session_id);
      totalFrames = Math.max(0, Number(summary?.frame_count ?? 0) || 0);
      renderMoments();
      renderCards();
    },
    setKeyMoments(moments = []) {
      keyMoments = Array.isArray(moments) ? moments : [];
      renderMoments();
    },
    setStoryboard(nextSb, { selectShotId = null } = {}) {
      storyboard = nextSb && Array.isArray(nextSb.shots)
        ? nextSb
        : { shots: [], totalDurationSec: 0 };
      if (tplSel && storyboard.templateId && TEMPLATE_HINT_BY_ID.has(storyboard.templateId)) {
        tplSel.value = storyboard.templateId;
        const hint = TEMPLATE_HINT_BY_ID.get(storyboard.templateId) || '';
        tplSel.title = hint;
        if (tplHintEl) tplHintEl.textContent = hint;
      }
      if (selectShotId) selectedShotId = selectShotId;
      renderCards();
    },
    setPreviewState({ active = false, shotIndex = -1, timeSec = 0, totalDurationSec = 0 } = {}) {
      playing = Boolean(active);
      activePlayShotIdx = playing ? shotIndex : -1;
      if (statusEl && playing) {
        statusEl.textContent = `Preview ${Number(timeSec).toFixed(1)}s / ${Number(totalDurationSec).toFixed(1)}s · Shot #${shotIndex + 1}`;
      }
      updateToolbarState();
      if (cardsEl) {
        const cards = cardsEl.querySelectorAll('.kite-sb-card');
        cards.forEach((c, i) => c.classList.toggle('playing', playing && i === activePlayShotIdx));
      }
    },
  };
}
