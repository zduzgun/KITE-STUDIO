// SPDX-License-Identifier: Apache-2.0
/**
 * Tab 4 MD Movie & Video Export Inspector Panel.
 * Renders controls for dual-engine (Mol* Fast 3D & Studio WebGPU + OIDN) offline
 * trajectory movie rendering with scientific HUD, live mini-RMSD plot, and camera motion.
 */

export function renderMdMovieCardHtml() {
  return `
            <section class="kite-card" id="md-movie-card" data-tour-id="md.movieCard" data-md-card-collapsed="1">
              <div class="kite-card-header">
                <span class="kite-card-title">MD Movie &amp; Video Export</span>
                <div class="kite-header-actions">
                  <span class="kite-badge" id="md-movie-badge">Ready</span>
                  <button id="btn-md-movie-toggle" data-tour-id="md.movieExpand" class="kite-chip xs" type="button" aria-expanded="false" title="Expand or collapse MD Movie &amp; Video Export controls">Expand &#9662;</button>
                </div>
              </div>
              <div class="kite-md-collapsible-body" id="md-movie-card-body">

              <div class="kite-seg-row" data-tour-id="md.movieEngineToggle" role="radiogroup" aria-label="Movie Render Engine" style="margin-bottom:8px;">
                <button id="btn-md-movie-eng-molstar" class="kite-seg-btn active" type="button" data-md-movie-engine="molstar" aria-pressed="true">Mol* Fast (3D)</button>
                <button id="btn-md-movie-eng-studio" class="kite-seg-btn" type="button" data-md-movie-engine="studio" aria-pressed="false">Studio GPU (WebGPU)</button>
              </div>

              <div class="kite-md-movie-wizard-row">
                <button id="btn-md-open-wizard" data-tour-id="md.movieOpenStoryboard" class="kite-btn sm kite-md-wizard-btn" type="button" disabled>Open Storyboard</button>
                <label class="kite-check compact" id="md-movie-use-sb-wrap" style="display:none;" title="Render using your multi-shot Storyboard scenario instead of simple linear playback">
                  <input id="md-movie-use-storyboard" type="checkbox" checked />
                  <span>Use Scenario</span>
                </label>
              </div>

              <div class="kite-form-grid-2">
                <label class="kite-field">
                  <span>Format</span>
                  <select id="md-movie-format" data-tour-id="md.movieFormat" class="kite-select">
                    <option value="mp4" selected>MP4 Video (H.264)</option>
                    <option value="png-zip">PNG Sequence (.zip)</option>
                  </select>
                </label>
                <label class="kite-field">
                  <span>Resolution</span>
                  <select id="md-movie-resolution" class="kite-select">
                    <option value="720p">720p (1280×720)</option>
                    <option value="1080p" selected>1080p (1920×1080)</option>
                    <option value="4x3">4:3 Pub (1440×1080)</option>
                    <option value="1440p">1440p (2560×1440)</option>
                  </select>
                </label>
                <label class="kite-field">
                  <span>Frame Rate</span>
                  <select id="md-movie-fps" class="kite-select">
                    <option value="15">15 fps</option>
                    <option value="24" selected>24 fps (Cinema)</option>
                    <option value="30">30 fps</option>
                    <option value="60">60 fps</option>
                  </select>
                </label>
                <label class="kite-field" id="md-movie-camera-field">
                  <span>Camera Motion</span>
                  <select id="md-movie-camera" class="kite-select">
                    <option value="static" selected>Static (Current)</option>
                    <option value="rock">Gentle Rock (±22°)</option>
                    <option value="turntable">360° Turntable</option>
                  </select>
                </label>
              </div>

              <div class="kite-md-movie-range-row" id="md-movie-range-row">
                <label class="kite-field" id="md-movie-start-field">
                  <span>Start</span>
                  <input id="md-movie-start" class="kite-num-input mono" type="number" min="0" value="0" />
                </label>
                <label class="kite-field" id="md-movie-end-field">
                  <span>End</span>
                  <input id="md-movie-end" class="kite-num-input mono" type="number" min="0" placeholder="Last" />
                </label>
                <label class="kite-field" id="md-movie-stride-field">
                  <span>Stride</span>
                  <input id="md-movie-stride" class="kite-num-input mono" type="number" min="1" max="100" value="1" />
                </label>
                <label class="kite-field" id="md-movie-samples-field" style="display:none;">
                  <span>Samples</span>
                  <select id="md-movie-samples" class="kite-select">
                    <option value="16">16 spp (Fast)</option>
                    <option value="24" selected>24 spp + OIDN</option>
                    <option value="32">32 spp + OIDN</option>
                    <option value="64">64 spp (Pub)</option>
                  </select>
                </label>
              </div>

              <div class="kite-md-movie-checks">
                <label class="kite-check-label">
                  <input id="md-movie-hud" type="checkbox" checked />
                  <span>Time &amp; RMSD HUD</span>
                </label>
                <label class="kite-check-label">
                  <input id="md-movie-rmsd-plot" type="checkbox" checked />
                  <span>Live Mini-RMSD Plot</span>
                </label>
              </div>

              <div class="kite-md-movie-summary mono" id="md-movie-summary">Load an MD trajectory to render video.</div>

              <div class="kite-action-row" style="margin-top:8px;">
                <button id="btn-md-render-movie" data-tour-id="md.movieRenderBtn" class="kite-btn primary" type="button" disabled>Render &amp; Save Video</button>
                <button id="btn-md-cancel-movie" class="kite-btn" type="button" style="display:none;">Cancel</button>
              </div>

              <div id="md-movie-progress-wrap" class="kite-md-movie-progress" style="display:none;">
                <div class="kite-progress-wrap">
                  <div id="md-movie-progress-fill" class="kite-progress-fill" style="width:0%;"></div>
                </div>
                <div id="md-movie-progress-text" class="kite-md-movie-progress-text mono">Preparing encoder...</div>
                <img id="md-movie-preview-img" class="kite-md-movie-preview" alt="Latest rendered MD frame preview" style="display:none;" />
              </div>
              </div>
            </section>
  `;
}

export function attachMdMoviePanel(
  mount,
  { onRenderMdMovie, onCancelMdMovie, onOpenScenarioWizard, onProbeCapability = null } = {}
) {
  const movieCard = mount.querySelector('#md-movie-card');
  const btnMovieToggle = mount.querySelector('#btn-md-movie-toggle');
  const setMovieCollapsed = (collapsed) => {
    if (!movieCard) return;
    movieCard.dataset.mdCardCollapsed = collapsed ? '1' : '0';
    if (btnMovieToggle) {
      btnMovieToggle.textContent = collapsed ? 'Expand ▾' : 'Hide';
      btnMovieToggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    }
  };
  btnMovieToggle?.addEventListener('click', () => {
    setMovieCollapsed(movieCard?.dataset?.mdCardCollapsed !== '1');
  });
  const badgeEl = mount.querySelector('#md-movie-badge');
  const engBtns = Array.from(mount.querySelectorAll('[data-md-movie-engine]'));
  const btnWizard = mount.querySelector('#btn-md-open-wizard');
  const useSbWrap = mount.querySelector('#md-movie-use-sb-wrap');
  const useSbChk = mount.querySelector('#md-movie-use-storyboard');
  const formatSel = mount.querySelector('#md-movie-format');
  const resSel = mount.querySelector('#md-movie-resolution');
  const fpsSel = mount.querySelector('#md-movie-fps');
  const camSel = mount.querySelector('#md-movie-camera');
  const camField = mount.querySelector('#md-movie-camera-field');
  const startField = mount.querySelector('#md-movie-start-field');
  const endField = mount.querySelector('#md-movie-end-field');
  const strideField = mount.querySelector('#md-movie-stride-field');
  const startInp = mount.querySelector('#md-movie-start');
  const endInp = mount.querySelector('#md-movie-end');
  const strideInp = mount.querySelector('#md-movie-stride');
  const samplesField = mount.querySelector('#md-movie-samples-field');
  const samplesSel = mount.querySelector('#md-movie-samples');
  const hudChk = mount.querySelector('#md-movie-hud');
  const plotChk = mount.querySelector('#md-movie-rmsd-plot');
  const summaryEl = mount.querySelector('#md-movie-summary');
  const btnRender = mount.querySelector('#btn-md-render-movie');
  const btnCancel = mount.querySelector('#btn-md-cancel-movie');
  const progressWrap = mount.querySelector('#md-movie-progress-wrap');
  const progressFill = mount.querySelector('#md-movie-progress-fill');
  const progressText = mount.querySelector('#md-movie-progress-text');
  const previewImg = mount.querySelector('#md-movie-preview-img');

  let activeEngine = 'molstar';
  let totalFrames = 0;
  let rendering = false;
  let externalBusy = false;
  let storyboardSummary = { shotCount: 0, totalDurationSec: 0 };
  let mp4Capability = null; // null | { supported: boolean, codec?: string, reason?: string }

  function isStoryboardActive() {
    return storyboardSummary.shotCount > 0 && Boolean(useSbChk?.checked ?? true);
  }

  function setEngine(eng) {
    activeEngine = eng === 'studio' ? 'studio' : 'molstar';
    for (const btn of engBtns) {
      const on = btn.dataset.mdMovieEngine === activeEngine;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    if (samplesField) {
      samplesField.style.display = activeEngine === 'studio' ? '' : 'none';
    }
    updateSummary();
  }

  function getConfig() {
    const endRaw = endInp?.value?.trim() || '';
    return {
      engine: activeEngine,
      format: formatSel?.value || 'mp4',
      resolution: resSel?.value || '1080p',
      fps: Number(fpsSel?.value || 24) || 24,
      cameraMotion: camSel?.value || 'static',
      startFrame: Math.max(0, parseInt(startInp?.value || '0', 10) || 0),
      endFrame: endRaw !== '' ? Math.max(0, parseInt(endRaw, 10) || 0) : Math.max(0, totalFrames - 1),
      stride: Math.max(1, parseInt(strideInp?.value || '1', 10) || 1),
      studioSamples: Number(samplesSel?.value || 24) || 24,
      showHud: Boolean(hudChk?.checked ?? true),
      showRmsdPlot: Boolean(plotChk?.checked ?? true),
      useStoryboard: isStoryboardActive(),
    };
  }

  function updateButtons() {
    const canRun = totalFrames > 0 && !rendering && !externalBusy;
    const sbOn = isStoryboardActive();
    if (btnWizard) {
      btnWizard.disabled = totalFrames <= 0 || rendering;
      btnWizard.textContent =
        storyboardSummary.shotCount > 0
          ? `Open Storyboard (${storyboardSummary.shotCount} shots · ${storyboardSummary.totalDurationSec.toFixed(1)}s)`
          : 'Open Storyboard';
    }
    if (useSbWrap) {
      useSbWrap.style.display = storyboardSummary.shotCount > 0 ? '' : 'none';
    }
    for (const el of [camField, startField, endField, strideField]) {
      if (el) el.style.display = sbOn ? 'none' : '';
    }
    if (btnRender) {
      btnRender.disabled = !canRun;
      btnRender.textContent = rendering
        ? 'Rendering Video...'
        : sbOn
          ? activeEngine === 'studio'
            ? 'Render Scenario (WebGPU)'
            : 'Render Scenario (Mol*)'
          : activeEngine === 'studio'
            ? 'Render Studio Video'
            : 'Render & Save Video';
    }
    if (btnCancel) {
      btnCancel.style.display = rendering ? '' : 'none';
      btnCancel.disabled = !rendering;
    }
  }

  function updateSummary() {
    if (!summaryEl) return;
    if (totalFrames <= 0) {
      summaryEl.textContent = 'Load an MD trajectory to render video.';
      updateButtons();
      return;
    }
    const cfg = getConfig();
    const engNote = activeEngine === 'studio'
      ? `Studio WebGPU (${cfg.studioSamples} spp + OIDN)`
      : 'Mol* WebGL2';
    const mp4Unavailable = mp4Capability && mp4Capability.supported === false;
    const fmtNote =
      cfg.format === 'png-zip' || mp4Unavailable
        ? 'PNG .zip'
        : mp4Capability?.supported
          ? 'MP4 H.264'
          : cfg.format.toUpperCase();
    const resDims =
      cfg.resolution === '720p'
        ? [1280, 720]
        : cfg.resolution === '4x3'
          ? [1440, 1080]
          : cfg.resolution === '1440p'
            ? [2560, 1440]
            : [1920, 1080];
    let outFrames = 1;
    let baseText = '';
    if (isStoryboardActive()) {
      outFrames = Math.max(1, Math.round(storyboardSummary.totalDurationSec * cfg.fps));
      baseText = `Scenario: ${storyboardSummary.shotCount} shots · ${outFrames} frames · ${storyboardSummary.totalDurationSec.toFixed(1)} s @ ${cfg.fps} fps · ${engNote} · ${fmtNote}`;
    } else {
      const s = Math.max(0, Math.min(totalFrames - 1, cfg.startFrame));
      const e = Math.max(s, Math.min(totalFrames - 1, cfg.endFrame));
      outFrames = Math.floor((e - s) / Math.max(1, cfg.stride)) + 1;
      const dur = (outFrames / Math.max(1, cfg.fps)).toFixed(1);
      baseText = `${outFrames} frames · ${dur} s @ ${cfg.fps} fps · ${engNote} · ${fmtNote}`;
    }
    if (cfg.format === 'png-zip' || mp4Unavailable) {
      const estMb = Math.round(((resDims[0] * resDims[1] * 0.45 * outFrames) / (1024 * 1024)) * 10) / 10;
      const capWarn =
        estMb > 210
          ? ' (near 512 MiB peak RAM cap / ~256 MiB archive — increase Stride or pick 720p)'
          : '';
      baseText += ` · est ~${estMb} MiB${capWarn}`;
    }
    summaryEl.textContent = baseText;
    updateButtons();
  }

  function setFormatCapability(probe) {
    mp4Capability = probe && typeof probe === 'object' ? { ...probe } : null;
    const mp4Opt = formatSel?.querySelector?.('option[value="mp4"]');
    if (mp4Opt) {
      if (mp4Capability && mp4Capability.supported === false) {
        mp4Opt.textContent = 'MP4 Video (H.264 unavailable here → PNG .zip)';
        if (formatSel && formatSel.value === 'mp4') {
          formatSel.value = 'png-zip';
        }
      } else if (mp4Capability?.supported) {
        mp4Opt.textContent = 'MP4 Video (H.264 · WebCodecs ready)';
      } else {
        mp4Opt.textContent = 'MP4 Video (H.264)';
      }
    }
    updateSummary();
  }

  function setConfig(patch = {}) {
    if (!patch || typeof patch !== 'object') return getConfig();
    if (patch.engine) setEngine(patch.engine);
    if (patch.format && formatSel) formatSel.value = String(patch.format);
    if (patch.resolution && resSel) resSel.value = String(patch.resolution);
    if (patch.fps != null && fpsSel) fpsSel.value = String(patch.fps);
    if (patch.cameraMotion && camSel) camSel.value = String(patch.cameraMotion);
    if (patch.startFrame != null && startInp) startInp.value = String(patch.startFrame);
    if (patch.endFrame != null && endInp) endInp.value = String(patch.endFrame);
    if (patch.stride != null && strideInp) strideInp.value = String(patch.stride);
    if (patch.studioSamples != null && samplesSel) samplesSel.value = String(patch.studioSamples);
    if (patch.showHud !== undefined && hudChk) hudChk.checked = Boolean(patch.showHud);
    if (patch.showRmsdPlot !== undefined && plotChk) plotChk.checked = Boolean(patch.showRmsdPlot);
    if (patch.useStoryboard !== undefined && useSbChk) useSbChk.checked = Boolean(patch.useStoryboard);
    updateSummary();
    if (patch.resolution || patch.fps != null || patch.format) {
      onProbeCapability?.(getConfig());
    }
    return getConfig();
  }

  for (const btn of engBtns) {
    btn.addEventListener('click', () => {
      if (rendering) return;
      setEngine(btn.dataset.mdMovieEngine);
    });
  }
  btnWizard?.addEventListener('click', () => {
    if (totalFrames <= 0 || rendering) return;
    onOpenScenarioWizard?.();
  });
  for (const el of [formatSel, resSel, fpsSel, camSel, startInp, endInp, strideInp, samplesSel, hudChk, plotChk, useSbChk]) {
    el?.addEventListener('change', () => {
      updateSummary();
      if (el === formatSel || el === resSel || el === fpsSel) {
        onProbeCapability?.(getConfig());
      }
    });
    el?.addEventListener('input', updateSummary);
  }

  btnRender?.addEventListener('click', () => {
    if (rendering || totalFrames <= 0) return;
    onRenderMdMovie?.(getConfig());
  });
  btnCancel?.addEventListener('click', () => {
    if (!rendering) return;
    onCancelMdMovie?.();
  });

  function setSession(summary) {
    totalFrames = Math.max(0, Number(summary?.frame_count ?? 0) || 0);
    if (startInp) {
      startInp.max = String(Math.max(0, totalFrames - 1));
      startInp.value = '0';
    }
    if (endInp) {
      endInp.max = String(Math.max(0, totalFrames - 1));
      endInp.value = totalFrames > 0 ? String(totalFrames - 1) : '';
    }
    if (strideInp) {
      // Smart default stride so long 1000-frame trajectories default to ~200 crisp frames (~8 s @ 24 fps)
      const smartStride = totalFrames > 300 ? Math.max(1, Math.round(totalFrames / 200)) : 1;
      strideInp.value = String(smartStride);
    }
    if (badgeEl && !rendering) {
      badgeEl.textContent = totalFrames > 0 ? 'Ready' : 'Standby';
      badgeEl.className = `kite-badge ${totalFrames > 0 ? 'ok' : ''}`;
    }
    updateSummary();
  }

  function setExternalBusy(busy) {
    externalBusy = Boolean(busy);
    updateButtons();
  }

  function setProgress(state = {}) {
    rendering = Boolean(state.active);
    const keepVisible = Boolean(
      state.active || state.done || state.error || state.cancelled || state.saveCancelled || state.encodedOnly
    );
    if (progressWrap) {
      progressWrap.style.display = keepVisible ? '' : 'none';
    }
    const pct = Math.max(0, Math.min(100, Math.round(Number(state.percent ?? 0))));
    if (progressFill) {
      progressFill.style.width = `${pct}%`;
    }
    if (progressText && typeof state.message === 'string') {
      progressText.textContent = state.message;
    }
    if (previewImg) {
      if (typeof state.previewDataUrl === 'string' && state.previewDataUrl.startsWith('data:image/')) {
        previewImg.src = state.previewDataUrl;
        previewImg.style.display = '';
      } else if (!state.active && !state.done) {
        previewImg.style.display = 'none';
      }
    }
    if (badgeEl) {
      if (state.active) {
        badgeEl.textContent = state.stageBadge || `${pct}%`;
        badgeEl.className = 'kite-badge accent';
      } else if (state.error) {
        badgeEl.textContent = state.errorBadge || 'Failed';
        badgeEl.className = 'kite-badge err';
      } else if (state.saveCancelled) {
        badgeEl.textContent = 'Save Cancelled';
        badgeEl.className = 'kite-badge warn';
      } else if (state.cancelled) {
        badgeEl.textContent = 'Cancelled';
        badgeEl.className = 'kite-badge';
      } else if (state.encodedOnly) {
        badgeEl.textContent = state.savedLabel || 'Encoded (Not Saved)';
        badgeEl.className = 'kite-badge accent';
      } else if (state.done && state.saved === true) {
        badgeEl.textContent = state.savedLabel || 'Saved';
        badgeEl.className = 'kite-badge ok';
      } else if (state.done) {
        badgeEl.textContent = state.savedLabel || 'Encoding Complete';
        badgeEl.className = 'kite-badge accent';
      } else {
        badgeEl.textContent = totalFrames > 0 ? 'Ready' : 'Standby';
        badgeEl.className = `kite-badge ${totalFrames > 0 ? 'ok' : ''}`;
      }
    }
    updateButtons();
  }

  function setStoryboardSummary(sb) {
    const shots = Array.isArray(sb?.shots) ? sb.shots : [];
    const prevCount = storyboardSummary.shotCount;
    storyboardSummary = {
      shotCount: shots.length,
      totalDurationSec: Number(sb?.totalDurationSec ?? 0) || 0,
    };
    if (prevCount === 0 && shots.length > 0 && useSbChk) {
      useSbChk.checked = true;
    }
    updateSummary();
  }

  return {
    getConfig,
    setConfig,
    setEngine,
    setSession,
    setExternalBusy,
    setProgress,
    setStoryboardSummary,
    setCollapsed: setMovieCollapsed,
    setFormatCapability,
  };
}
