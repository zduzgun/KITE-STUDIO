// SPDX-License-Identifier: Apache-2.0
// Studio Render High-Resolution PNG Export Modal (KS-23).
// Provides viewport-independent pixel resolution presets, journal print sizes (85/180 mm @ 300/600 DPI),
// background choice (current / white / transparent), GPU texture limit validation, and Cancel support.

const PNG_PRESETS = Object.freeze([
  { id: 'fhd', label: '1920 × 1080 (Full HD · 16:9)', kind: 'fixed', width: 1920, height: 1080, dpi: 300 },
  { id: 'qhd', label: '2560 × 1440 (QHD · 16:9)', kind: 'fixed', width: 2560, height: 1440, dpi: 300 },
  { id: 'uhd4k', label: '3840 × 2160 (4K UHD · 16:9)', kind: 'fixed', width: 3840, height: 2160, dpi: 300 },
  { id: 'viewport', label: 'Current Viewport Size', kind: 'viewport', dpi: 96 },
  { id: 'scale2x', label: '2× Current Viewport', kind: 'scale', scale: 2, dpi: 300 },
  { id: 'scale4x', label: '4× Current Viewport', kind: 'scale', scale: 4, dpi: 300 },
  { id: 'journal_1col_300', label: '85 mm Single Column @ 300 DPI', kind: 'journal', widthMm: 85, dpi: 300 },
  { id: 'journal_2col_300', label: '180 mm Double Column @ 300 DPI', kind: 'journal', widthMm: 180, dpi: 300 },
  { id: 'journal_1col_600', label: '85 mm Single Column @ 600 DPI', kind: 'journal', widthMm: 85, dpi: 600 },
  { id: 'journal_2col_600', label: '180 mm Double Column @ 600 DPI', kind: 'journal', widthMm: 180, dpi: 600 },
  { id: 'custom', label: 'Custom Width × Height', kind: 'custom', dpi: 300 },
]);

export function renderStudioPngModalHtml() {
  const optsHtml = PNG_PRESETS.map(
    (p) => `<option value="${p.id}">${p.label}</option>`
  ).join('');
  return `
    <div id="studio-png-modal" class="kite-modal-backdrop" style="display:none;position:fixed;inset:0;background:rgba(15,23,42,0.42);z-index:2600;align-items:center;justify-content:center;padding:16px;" role="dialog" aria-modal="true" aria-labelledby="studio-png-modal-title">
      <div style="background:#ffffff;border:1px solid #d6dde8;border-radius:10px;width:460px;max-width:96vw;box-shadow:0 18px 40px rgba(15,23,42,0.22);overflow:hidden;">
        <div style="display:flex;align-items:center;justify-content:space-between;padding:12px 14px;border-bottom:1px solid #e2e8f0;background:#f8fafc;">
          <div>
            <div id="studio-png-modal-title" style="font-size:13.5px;font-weight:700;color:#0f172a;">Export Studio PNG</div>
            <div id="studio-png-cap-sub" style="font-size:11px;color:#64748b;">True GPU render · independent of window size</div>
          </div>
          <button id="btn-studio-png-close" type="button" class="kite-btn sm" aria-label="Close">✕</button>
        </div>
        <div style="padding:12px 14px;display:flex;flex-direction:column;gap:10px;">
          <div class="kite-field">
            <label for="studio-png-preset">Resolution Preset</label>
            <select id="studio-png-preset" class="kite-select-sm">${optsHtml}</select>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr auto;gap:8px;align-items:end;">
            <div class="kite-field">
              <label for="studio-png-width">Width (px)</label>
              <input id="studio-png-width" class="kite-text-input mono" type="number" min="320" max="8192" step="2" value="1920" />
            </div>
            <div class="kite-field">
              <label for="studio-png-height">Height (px)</label>
              <input id="studio-png-height" class="kite-text-input mono" type="number" min="240" max="8192" step="2" value="1080" />
            </div>
            <label class="kite-check-label" style="margin-bottom:5px;white-space:nowrap;">
              <input id="studio-png-lock-aspect" type="checkbox" checked />
              <span>Lock Aspect</span>
            </label>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
            <div class="kite-field">
              <label for="studio-png-bg">Background</label>
              <select id="studio-png-bg" class="kite-select-sm">
                <option value="current">Current Scene</option>
                <option value="white">White (#FFFFFF)</option>
                <option value="transparent">Transparent (Alpha)</option>
              </select>
            </div>
            <div class="kite-field">
              <label for="studio-png-dpi">Print Metadata (pHYs)</label>
              <select id="studio-png-dpi" class="kite-select-sm">
                <option value="300" selected>300 DPI (Journal)</option>
                <option value="600">600 DPI (High-Res Print)</option>
                <option value="96">96 DPI (Screen)</option>
              </select>
            </div>
          </div>
          <div id="studio-png-mode-banner" style="font-size:11px;line-height:1.4;padding:6px 9px;border-radius:6px;background:#eef5ff;border:1px solid #bfdbfe;color:#1e3a8a;font-weight:600;"></div>
          <div id="studio-png-plan-note" style="font-size:11px;line-height:1.4;padding:7px 9px;border-radius:6px;background:#f8fafc;border:1px solid #e2e8f0;color:#334155;"></div>
          <div id="studio-png-aspect-warn" style="display:none;font-size:11px;line-height:1.35;padding:6px 8px;border-radius:6px;background:#fffbeb;border:1px solid #fde68a;color:#92400e;"></div>
          <div id="studio-png-error-box" style="display:none;font-size:11px;line-height:1.35;padding:6px 8px;border-radius:6px;background:#fef2f2;border:1px solid #fecaca;color:#b91c1c;"></div>
          <div id="studio-png-progress-wrap" style="display:none;">
            <div style="display:flex;justify-content:space-between;font-size:11px;color:#334155;margin-bottom:4px;">
              <span id="studio-png-progress-stage">Rendering…</span>
              <span id="studio-png-progress-pct" class="mono">0%</span>
            </div>
            <div style="height:6px;background:#e2e8f0;border-radius:3px;overflow:hidden;">
              <div id="studio-png-progress-fill" style="height:100%;width:0%;background:#0b63ce;transition:width 0.12s ease;"></div>
            </div>
          </div>
          <div id="studio-png-status" style="display:none;font-size:11.5px;font-weight:600;padding:6px 8px;border-radius:6px;"></div>
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px;padding:10px 14px;border-top:1px solid #e2e8f0;background:#f8fafc;">
          <button id="btn-studio-png-cancel" type="button" class="kite-btn sm">Close</button>
          <button id="btn-studio-png-render" type="button" class="kite-btn primary sm">Render &amp; Save PNG</button>
        </div>
      </div>
    </div>
  `;
}

export function bindStudioPngModal({
  mount,
  getCapabilities,
  onRenderAndSave,
  onCancelRender,
}) {
  const modal = mount.querySelector('#studio-png-modal');
  const capSub = mount.querySelector('#studio-png-cap-sub');
  const btnClose = mount.querySelector('#btn-studio-png-close');
  const presetSel = mount.querySelector('#studio-png-preset');
  const widthInp = mount.querySelector('#studio-png-width');
  const heightInp = mount.querySelector('#studio-png-height');
  const lockAspectChk = mount.querySelector('#studio-png-lock-aspect');
  const bgSel = mount.querySelector('#studio-png-bg');
  const dpiSel = mount.querySelector('#studio-png-dpi');
  const modeBanner = mount.querySelector('#studio-png-mode-banner');
  const planNote = mount.querySelector('#studio-png-plan-note');
  const aspectWarn = mount.querySelector('#studio-png-aspect-warn');
  const errBox = mount.querySelector('#studio-png-error-box');
  const progWrap = mount.querySelector('#studio-png-progress-wrap');
  const progStage = mount.querySelector('#studio-png-progress-stage');
  const progPct = mount.querySelector('#studio-png-progress-pct');
  const progFill = mount.querySelector('#studio-png-progress-fill');
  const statusEl = mount.querySelector('#studio-png-status');
  const btnCancel = mount.querySelector('#btn-studio-png-cancel');
  const btnRender = mount.querySelector('#btn-studio-png-render');

  let busy = false;
  let caps = { viewportWidth: 1064, viewportHeight: 868, maxTextureDimension2D: 8192, renderBackend: 'webgpu' };

  function evenDim(v, minV) {
    const n = Math.max(minV, Math.round(Number(v) || minV));
    return n % 2 === 0 ? n : n + 1;
  }

  function applyPresetToInputs() {
    const preset = PNG_PRESETS.find((p) => p.id === presetSel?.value) || PNG_PRESETS[0];
    const vpW = Math.max(320, caps.viewportWidth || 1064);
    const vpH = Math.max(240, caps.viewportHeight || 868);
    const aspect = vpW / vpH;
    let w = vpW;
    let h = vpH;
    if (preset.kind === 'fixed') {
      w = preset.width;
      h = preset.height;
    } else if (preset.kind === 'scale') {
      w = evenDim(vpW * preset.scale, 320);
      h = evenDim(vpH * preset.scale, 240);
    } else if (preset.kind === 'journal') {
      const dpi = preset.dpi || 300;
      if (dpiSel) dpiSel.value = String(dpi);
      w = evenDim((preset.widthMm / 25.4) * dpi, 320);
      h = evenDim(w / aspect, 240);
    } else if (preset.kind === 'custom') {
      w = evenDim(widthInp?.value || vpW, 320);
      h = evenDim(heightInp?.value || vpH, 240);
    }
    if (widthInp) widthInp.value = String(w);
    if (heightInp) heightInp.value = String(h);
    if (preset.kind === 'viewport' && dpiSel) dpiSel.value = '96';
    updatePlanSummary();
  }

  function readOptions() {
    const width = evenDim(widthInp?.value || caps.viewportWidth, 320);
    const height = evenDim(heightInp?.value || caps.viewportHeight, 240);
    const dpi = Math.max(72, Math.min(1200, Number(dpiSel?.value || 300) || 300));
    const background = bgSel?.value || 'current';
    return {
      presetId: presetSel?.value || 'custom',
      width,
      height,
      dpi,
      background,
    };
  }

  function updatePlanSummary() {
    const opt = readOptions();
    const maxTex = Math.max(1024, Number(caps.maxTextureDimension2D || 4096));
    const vpW = Math.max(320, Number(caps.viewportWidth || 1064));
    const vpH = Math.max(240, Number(caps.viewportHeight || 868));
    const vpAspect = vpW / vpH;
    const outAspect = opt.width / opt.height;
    const aspectDeltaPct = (Math.abs(outAspect - vpAspect) / Math.max(1e-6, vpAspect)) * 100;
    const mp = (opt.width * opt.height) / 1e6;
    const wMm = ((opt.width / opt.dpi) * 25.4).toFixed(1);
    const hMm = ((opt.height / opt.dpi) * 25.4).toFixed(1);

    let err = null;
    if (opt.width > maxTex || opt.height > maxTex) {
      err = `Requested ${opt.width} × ${opt.height} px exceeds this GPU's maxTextureDimension2D (${maxTex} px). Choose a smaller resolution.`;
    } else if (opt.width * opt.height > 20_000_000) {
      err = `Requested ${opt.width} × ${opt.height} px (${mp.toFixed(1)} MP) exceeds the safe 20 MP WebGPU buffer budget.`;
    }

    if (modeBanner) {
      const isArt = caps.studioMode === 'artistic';
      if (isArt) {
        const styleLbl = caps.artisticStyleName || caps.artisticStyleId || 'Artistic Style';
        const qualLbl = caps.artisticQuality ? ` · Quality: ${caps.artisticQuality}` : '';
        const strandLbl = caps.artisticStrandCount > 0 ? ` · ${caps.artisticStrandCount.toLocaleString()} strands` : '';
        const noteExtra = caps.artisticBudgetNotice || (caps.renderBackend === 'webgl2' && caps.artisticBackendNote) || '';
        modeBanner.style.background = '#f0fdf4';
        modeBanner.style.borderColor = '#bbf7d0';
        modeBanner.style.color = '#14532d';
        modeBanner.innerHTML = `Mode: <strong>Artistic Visualization</strong> · ${styleLbl}${qualLbl}${strandLbl}${noteExtra ? `<br/><span style="font-weight:500;color:#166534;">${noteExtra}</span>` : ''}`;
      } else {
        modeBanner.style.background = '#eef5ff';
        modeBanner.style.borderColor = '#bfdbfe';
        modeBanner.style.color = '#1e3a8a';
        modeBanner.innerHTML = `Mode: <strong>Scientific Visualization</strong> · Neutral publication profile (quantitative scales &amp; labels preserved)`;
      }
    }
    if (planNote) {
      planNote.innerHTML = `<strong>${opt.width} × ${opt.height} px</strong> (${mp.toFixed(2)} MP) · Physical print: <strong>${wMm} × ${hMm} mm</strong> at ${opt.dpi} DPI (DPI sets print metadata; pixel count controls detail).<br/>Viewport: ${vpW} × ${vpH} px · Max GPU texture: ${maxTex} px (${caps.renderBackend === 'webgpu' ? 'WebGPU Path Tracer + OIDN' : 'WebGL2 PBR'}).`;
    }
    if (aspectWarn) {
      if (aspectDeltaPct > 1.5) {
        aspectWarn.style.display = 'block';
        aspectWarn.textContent = `Aspect ratio differs from current viewport by ${aspectDeltaPct.toFixed(1)}% (${outAspect.toFixed(2)} vs ${vpAspect.toFixed(2)}). Horizontal framing will expand/crop proportionally without distorting molecular geometry.`;
      } else {
        aspectWarn.style.display = 'none';
      }
    }
    if (errBox) {
      errBox.style.display = err ? 'block' : 'none';
      errBox.textContent = err || '';
    }
    if (btnRender && !busy) {
      btnRender.disabled = Boolean(err);
    }
  }

  function setStatus(kind, msg) {
    if (!statusEl) return;
    if (!msg) {
      statusEl.style.display = 'none';
      statusEl.textContent = '';
      return;
    }
    statusEl.style.display = 'block';
    statusEl.textContent = msg;
    if (kind === 'ok') {
      statusEl.style.background = '#dcfce7';
      statusEl.style.color = '#166534';
      statusEl.style.border = '1px solid #86efac';
    } else if (kind === 'warn') {
      statusEl.style.background = '#fef3c7';
      statusEl.style.color = '#92400e';
      statusEl.style.border = '1px solid #fcd34d';
    } else if (kind === 'err') {
      statusEl.style.background = '#fef2f2';
      statusEl.style.color = '#b91c1c';
      statusEl.style.border = '1px solid #fecaca';
    } else {
      statusEl.style.background = '#eff6ff';
      statusEl.style.color = '#1e40af';
      statusEl.style.border = '1px solid #bfdbfe';
    }
  }

  function setProgress(evt) {
    if (!progWrap) return;
    if (!evt) {
      progWrap.style.display = 'none';
      return;
    }
    progWrap.style.display = 'block';
    const pct = Math.max(0, Math.min(100, Math.round(Number(evt.percent ?? 0))));
    if (progStage) progStage.textContent = String(evt.stage || 'Rendering…');
    if (progPct) progPct.textContent = `${pct}%`;
    if (progFill) progFill.style.width = `${pct}%`;
  }

  function setBusy(nextBusy) {
    busy = Boolean(nextBusy);
    if (btnRender) {
      btnRender.disabled = busy;
      btnRender.textContent = busy ? 'Rendering…' : 'Render & Save PNG';
    }
    if (btnCancel) {
      btnCancel.textContent = busy ? 'Cancel Render' : 'Close';
    }
    for (const el of [presetSel, widthInp, heightInp, lockAspectChk, bgSel, dpiSel]) {
      if (el) el.disabled = busy;
    }
  }

  function open(nextCaps = null) {
    if (!modal) return;
    const resolvedCaps = nextCaps || getCapabilities?.() || caps;
    caps = {
      viewportWidth: Math.max(320, Number(resolvedCaps?.viewportWidth || 1064)),
      viewportHeight: Math.max(240, Number(resolvedCaps?.viewportHeight || 868)),
      maxTextureDimension2D: Math.max(1024, Number(resolvedCaps?.maxTextureDimension2D || 4096)),
      renderBackend: resolvedCaps?.renderBackend || 'webgpu',
    };
    if (capSub) {
      capSub.textContent = `True GPU render · Viewport ${caps.viewportWidth}×${caps.viewportHeight} · Max ${caps.maxTextureDimension2D} px`;
    }
    setStatus(null, '');
    setProgress(null);
    applyPresetToInputs();
    modal.style.display = 'flex';
  }

  function close() {
    if (!modal) return;
    if (busy) {
      onCancelRender?.();
      return;
    }
    modal.style.display = 'none';
  }

  presetSel?.addEventListener('change', applyPresetToInputs);
  widthInp?.addEventListener('input', () => {
    if (presetSel) presetSel.value = 'custom';
    if (lockAspectChk?.checked && heightInp) {
      const vpAspect = (caps.viewportWidth || 1064) / Math.max(1, caps.viewportHeight || 868);
      const w = Number(widthInp.value || 0);
      if (w >= 320) heightInp.value = String(evenDim(w / vpAspect, 240));
    }
    updatePlanSummary();
  });
  heightInp?.addEventListener('input', () => {
    if (presetSel) presetSel.value = 'custom';
    if (lockAspectChk?.checked && widthInp) {
      const vpAspect = (caps.viewportWidth || 1064) / Math.max(1, caps.viewportHeight || 868);
      const h = Number(heightInp.value || 0);
      if (h >= 240) widthInp.value = String(evenDim(h * vpAspect, 320));
    }
    updatePlanSummary();
  });
  dpiSel?.addEventListener('change', updatePlanSummary);
  bgSel?.addEventListener('change', updatePlanSummary);

  btnClose?.addEventListener('click', close);
  btnCancel?.addEventListener('click', close);
  modal?.addEventListener('click', (e) => {
    if (e.target === modal && !busy) close();
  });

  btnRender?.addEventListener('click', async () => {
    if (busy) return;
    const opts = readOptions();
    setBusy(true);
    setStatus(null, '');
    setProgress({ stage: `Starting ${opts.width}×${opts.height} render…`, percent: 3 });
    try {
      const res = await onRenderAndSave?.(opts, {
        onProgress: (evt) => setProgress(evt),
      });
      if (res?.cancelled && !res?.saved) {
        setProgress(null);
        setStatus('warn', res?.reason || 'Save cancelled — PNG was not written to disk.');
      } else if (res?.saved) {
        setProgress({ stage: 'Saved', percent: 100 });
        setStatus(
          'ok',
          `Saved ${res.width} × ${res.height} px PNG (${res.dpi} DPI${res.bytesWritten ? `, ${(res.bytesWritten / 1024).toFixed(0)} KB` : ''}).`
        );
      } else if (res?.encodedOnly) {
        setProgress(null);
        setStatus('info', `Rendered ${res.width} × ${res.height} px PNG in memory (not saved to disk).`);
      }
    } catch (err) {
      setProgress(null);
      const msg = err?.message || String(err);
      const isCancel = /cancel/i.test(msg);
      setStatus(isCancel ? 'warn' : 'err', isCancel ? 'Rendering cancelled.' : `Export failed: ${msg}`);
    } finally {
      setBusy(false);
      updatePlanSummary();
    }
  });

  return {
    open,
    close,
    isOpen: () => Boolean(modal && modal.style.display !== 'none'),
    setProgress,
    setStatus,
    getOptions: readOptions,
  };
}
