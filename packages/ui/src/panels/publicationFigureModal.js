// SPDX-License-Identifier: Apache-2.0
/**
 * One-Click Multi-Panel Publication Figure Composer Modal.
 * Combines Tab 3 3D Studio Render (Panel A), Tab 2 2D Pocket Interaction Diagram (Panel B),
 * and optional Booktabs Quantitative Summary & 3D Measurements Table (Panel C) into a single
 * 300/600 DPI PNG or uncompressed TIFF journal plate with live WYSIWYG preview.
 */

import {
  PUBLICATION_FIGURE_PRESETS,
  FIGURE_LAYOUT_MODES,
  FIGURE_LABEL_STYLES,
  resolvePublicationFigureLayout,
  drawPublicationFigureToCanvas,
} from '../publicationFigure.js';
import { normalizeSvgMarkupForRaster } from '../diagram2d.js';

export function renderPublicationFigureModalHtml() {
  const presetOpts = PUBLICATION_FIGURE_PRESETS.map(
    (p) => `<option value="${p.id}">${p.label}</option>`
  ).join('');
  const labelStyleOpts = FIGURE_LABEL_STYLES.map(
    (s) => `<option value="${s.id}">${s.label}</option>`
  ).join('');
  const layoutChips = FIGURE_LAYOUT_MODES.map(
    (m, i) =>
      `<button type="button" class="kite-chip xs${i === 0 ? ' active' : ''}" data-pubfig-layout="${m.id}">${m.label}</button>`
  ).join('');

  return `
    <div id="pubfig-modal" class="kite-modal-backdrop" style="display:none;position:fixed;inset:0;background:rgba(15,23,42,0.46);z-index:2620;align-items:center;justify-content:center;padding:16px;" role="dialog" aria-modal="true" aria-labelledby="pubfig-modal-title">
      <div class="kite-pubfig-dialog">
        <div class="kite-pubfig-header">
          <div>
            <div id="pubfig-modal-title" class="kite-pubfig-title">Publication Figure Composer (Multi-Panel)</div>
            <div id="pubfig-modal-sub" class="kite-pubfig-sub">Combine 3D Studio Render + 2D Pocket Diagram + Quantitative Table into one 300/600 DPI journal figure</div>
          </div>
          <button id="btn-pubfig-close" type="button" class="kite-btn sm" aria-label="Close">&times;</button>
        </div>

        <div class="kite-pubfig-body">
          <div class="kite-pubfig-controls">
            <div class="kite-field">
              <label for="pubfig-preset">Journal Width &amp; DPI Preset</label>
              <select id="pubfig-preset" class="kite-select-sm">${presetOpts}</select>
            </div>

            <div class="kite-field">
              <label>Panel Arrangement</label>
              <div class="kite-chip-row compact" id="pubfig-layout-row">${layoutChips}</div>
            </div>

            <div class="kite-prep-grid">
              <div class="kite-field">
                <label for="pubfig-label-style">Panel Letters</label>
                <select id="pubfig-label-style" class="kite-select-sm">${labelStyleOpts}</select>
              </div>
              <div class="kite-field">
                <label for="pubfig-format">File Format</label>
                <select id="pubfig-format" class="kite-select-sm">
                  <option value="png" selected>PNG (pHYs DPI)</option>
                  <option value="tiff">TIFF (Uncompressed Print)</option>
                </select>
              </div>
            </div>

            <div class="kite-field">
              <label for="pubfig-title">Figure Title</label>
              <input id="pubfig-title" class="kite-text-input" type="text" value="Protein–Ligand Binding Mode Analysis" maxlength="160" />
            </div>

            <div class="kite-field">
              <label for="pubfig-subtitle">Subtitle (optional)</label>
              <input id="pubfig-subtitle" class="kite-text-input" type="text" placeholder="e.g. PDB 2HYY · Imatinib · AutoDock Vina" maxlength="180" />
            </div>

            <div class="kite-prep-grid">
              <div class="kite-field">
                <label for="pubfig-panel-a-title">Panel A Caption</label>
                <input id="pubfig-panel-a-title" class="kite-text-input" type="text" value="3D Binding Mode" maxlength="80" />
              </div>
              <div class="kite-field">
                <label for="pubfig-panel-b-title">Panel B Caption</label>
                <input id="pubfig-panel-b-title" class="kite-text-input" type="text" value="2D Pocket Interactions" maxlength="80" />
              </div>
            </div>

            <div class="kite-pubfig-checks">
              <label class="kite-check-label">
                <input id="pubfig-include-title" type="checkbox" checked />
                <span>Include Figure Header</span>
              </label>
              <label class="kite-check-label">
                <input id="pubfig-include-borders" type="checkbox" checked />
                <span>Panel Borders</span>
              </label>
              <label class="kite-check-label">
                <input id="pubfig-highres-3d" type="checkbox" checked />
                <span>High-Res 3D Studio Render on Save</span>
              </label>
              <label class="kite-check-label">
                <input id="pubfig-include-footer" type="checkbox" />
                <span>KITE Studio Credit Footer</span>
              </label>
            </div>

            <div id="pubfig-spec-note" class="kite-pubfig-spec-note"></div>
            <div id="pubfig-error-box" class="kite-pubfig-error" style="display:none;"></div>
          </div>

          <div class="kite-pubfig-preview-col">
            <div class="kite-pubfig-preview-bar">
              <span class="kite-pubfig-preview-label">Live WYSIWYG Print Preview</span>
              <button id="btn-pubfig-refresh" type="button" class="kite-chip xs" title="Refresh live 3D Studio &amp; 2D Diagram snapshot">Refresh Preview</button>
            </div>
            <div class="kite-pubfig-stage" id="pubfig-stage">
              <canvas id="pubfig-preview-canvas" class="kite-pubfig-canvas"></canvas>
              <div id="pubfig-stage-loading" class="kite-pubfig-stage-loading" style="display:none;">Capturing 3D Studio &amp; 2D Diagram…</div>
            </div>
            <div id="pubfig-progress-wrap" class="kite-pubfig-progress" style="display:none;">
              <div class="kite-pubfig-progress-head">
                <span id="pubfig-progress-stage">Rendering…</span>
                <span id="pubfig-progress-pct" class="mono">0%</span>
              </div>
              <div class="kite-pubfig-progress-track">
                <div id="pubfig-progress-fill" class="kite-pubfig-progress-fill" style="width:0%"></div>
              </div>
            </div>
            <div id="pubfig-status" class="kite-pubfig-status" style="display:none;"></div>
          </div>
        </div>

        <div class="kite-pubfig-footer">
          <button id="btn-pubfig-cancel" type="button" class="kite-btn sm">Close</button>
          <button id="btn-pubfig-export" type="button" class="kite-btn primary sm">Render &amp; Save Publication Figure</button>
        </div>
      </div>
    </div>
  `;
}

function loadImageFromDataUrl(url) {
  return new Promise((resolve, reject) => {
    if (!url || typeof Image === 'undefined') {
      resolve(null);
      return;
    }
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode figure panel image'));
    img.src = url;
  });
}

async function loadImageFromSvgMarkup(svgMarkup) {
  if (!svgMarkup || typeof Image === 'undefined') return null;
  const { svg } = normalizeSvgMarkupForRaster(svgMarkup);
  try {
    const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    return await loadImageFromDataUrl(dataUrl);
  } catch (err) {
    if (typeof Blob === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
      throw err;
    }
    const blobUrl = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
    try {
      return await loadImageFromDataUrl(blobUrl);
    } finally {
      URL.revokeObjectURL(blobUrl);
    }
  }
}

export function bindPublicationFigureModal({
  mount,
  getCapabilities,
  onFetchPreviewAssets,
  onRenderAndSaveFigure,
  onCancelRender,
} = {}) {
  const modal = mount.querySelector('#pubfig-modal');
  const btnClose = mount.querySelector('#btn-pubfig-close');
  const btnCancel = mount.querySelector('#btn-pubfig-cancel');
  const btnExport = mount.querySelector('#btn-pubfig-export');
  const btnRefresh = mount.querySelector('#btn-pubfig-refresh');
  const presetSel = mount.querySelector('#pubfig-preset');
  const labelStyleSel = mount.querySelector('#pubfig-label-style');
  const formatSel = mount.querySelector('#pubfig-format');
  const titleInp = mount.querySelector('#pubfig-title');
  const subtitleInp = mount.querySelector('#pubfig-subtitle');
  const panelATitleInp = mount.querySelector('#pubfig-panel-a-title');
  const panelBTitleInp = mount.querySelector('#pubfig-panel-b-title');
  const includeTitleChk = mount.querySelector('#pubfig-include-title');
  const includeBordersChk = mount.querySelector('#pubfig-include-borders');
  const highRes3dChk = mount.querySelector('#pubfig-highres-3d');
  const includeFooterChk = mount.querySelector('#pubfig-include-footer');
  const specNoteEl = mount.querySelector('#pubfig-spec-note');
  const errBox = mount.querySelector('#pubfig-error-box');
  const previewCanvas = mount.querySelector('#pubfig-preview-canvas');
  const stageLoading = mount.querySelector('#pubfig-stage-loading');
  const progWrap = mount.querySelector('#pubfig-progress-wrap');
  const progStage = mount.querySelector('#pubfig-progress-stage');
  const progPct = mount.querySelector('#pubfig-progress-pct');
  const progFill = mount.querySelector('#pubfig-progress-fill');
  const statusEl = mount.querySelector('#pubfig-status');
  const layoutBtns = Array.from(mount.querySelectorAll?.('[data-pubfig-layout]') || []);

  let activeLayout = 'side_by_side';
  let busy = false;
  let caps = { maxTextureDimension2D: 4096 };
  if (modal) modal.style.display = 'none';
  let cachedPreview = {
    image3d: null,
    image2d: null,
    summaryData: null,
    footerText: 'Generated with KITE Studio',
  };

  function readOptions() {
    const presetId = presetSel?.value || 'nature_2col_300';
    const preset =
      PUBLICATION_FIGURE_PRESETS.find((p) => p.id === presetId) || PUBLICATION_FIGURE_PRESETS[0];
    return {
      presetId,
      layout: activeLayout,
      dpi: preset.dpi || 300,
      labelStyle: labelStyleSel?.value || 'upper',
      format: formatSel?.value || 'png',
      title: String(titleInp?.value || '').trim(),
      subtitle: String(subtitleInp?.value || '').trim(),
      panelATitle: String(panelATitleInp?.value || '3D Binding Mode').trim(),
      panelBTitle: String(panelBTitleInp?.value || '2D Pocket Interactions').trim(),
      includeTitle: Boolean(includeTitleChk?.checked ?? true),
      includeBorders: Boolean(includeBordersChk?.checked ?? true),
      includeFooter: Boolean(includeFooterChk?.checked ?? false),
      highRes3d: Boolean(highRes3dChk?.checked ?? true),
    };
  }

  function syncLayoutButtons() {
    for (const btn of layoutBtns) {
      btn.classList.toggle('active', btn.dataset.pubfigLayout === activeLayout);
    }
  }

  function updateSpecAndPreview() {
    const opts = readOptions();
    const plan = resolvePublicationFigureLayout({
      presetId: opts.presetId,
      layout: opts.layout,
      dpi: opts.dpi,
      labelStyle: opts.labelStyle,
      includeTitle: opts.includeTitle,
      includeSummary: opts.layout === 'three_panel',
      includeBorders: opts.includeBorders,
      includeFooter: opts.includeFooter,
      summaryRowCount: Math.max(
        4,
        cachedPreview.summaryData?.metrics?.length || 0,
        cachedPreview.summaryData?.tableRows?.length || 0
      ),
      maxTextureDimension2D: caps.maxTextureDimension2D || 4096,
    });

    if (specNoteEl) {
      const fmtTag = opts.format === 'tiff' ? 'Uncompressed TIFF' : 'PNG (pHYs)';
      specNoteEl.textContent = `${plan.width} × ${plan.height} px · ${plan.widthMm} × ${plan.heightMm} mm @ ${plan.dpi} DPI · ${fmtTag} · 3D target ${plan.render3dWidth}×${plan.render3dHeight} px`;
    }

    if (previewCanvas && typeof previewCanvas.getContext === 'function') {
      const previewScale = Math.min(1, 960 / Math.max(1, plan.width));
      const pw = Math.max(320, Math.round(plan.width * previewScale));
      const ph = Math.max(200, Math.round(plan.height * previewScale));
      previewCanvas.width = pw;
      previewCanvas.height = ph;
      const ctx = previewCanvas.getContext('2d');
      if (ctx) {
        ctx.save();
        ctx.scale(pw / plan.width, ph / plan.height);
        drawPublicationFigureToCanvas(ctx, plan, {
          image3d: cachedPreview.image3d,
          image2d: cachedPreview.image2d,
          title: opts.title,
          subtitle: opts.subtitle,
          panelATitle: opts.panelATitle,
          panelBTitle: opts.panelBTitle,
          summaryData: cachedPreview.summaryData,
          footerText: cachedPreview.footerText,
        });
        ctx.restore();
      }
    }
    return { opts, plan };
  }

  function setBusy(nextBusy) {
    busy = Boolean(nextBusy);
    if (btnExport) btnExport.disabled = busy;
    if (btnRefresh) btnRefresh.disabled = busy;
    if (btnCancel) btnCancel.textContent = busy ? 'Cancel Render' : 'Close';
    if (progWrap) progWrap.style.display = busy ? 'block' : 'none';
  }

  async function refreshPreview({ populateDefaults = false } = {}) {
    if (errBox) errBox.style.display = 'none';
    if (statusEl) statusEl.style.display = 'none';
    if (stageLoading) stageLoading.style.display = 'flex';
    try {
      if (typeof getCapabilities === 'function') {
        const nextCaps = await getCapabilities();
        if (nextCaps && typeof nextCaps === 'object') {
          caps = { ...caps, ...nextCaps };
        }
      }
      if (typeof onFetchPreviewAssets === 'function') {
        const assets = await onFetchPreviewAssets();
        if (assets && typeof assets === 'object') {
          if (populateDefaults) {
            if (titleInp && assets.defaultTitle) titleInp.value = assets.defaultTitle;
            if (subtitleInp && assets.defaultSubtitle !== undefined) subtitleInp.value = assets.defaultSubtitle;
          }
          const [img3d, img2d] = await Promise.all([
            assets.studioPngDataUrl ? loadImageFromDataUrl(assets.studioPngDataUrl).catch(() => null) : Promise.resolve(null),
            assets.diagram2dSvg ? loadImageFromSvgMarkup(assets.diagram2dSvg).catch(() => null) : Promise.resolve(null),
          ]);
          cachedPreview = {
            image3d: img3d,
            image2d: img2d,
            summaryData: assets.summaryData || null,
            footerText: assets.footerText || 'Generated with KITE Studio',
          };
        }
      }
      updateSpecAndPreview();
    } catch (err) {
      if (errBox) {
        errBox.textContent = err?.message || String(err);
        errBox.style.display = 'block';
      }
    } finally {
      if (stageLoading) stageLoading.style.display = 'none';
    }
  }

  function open() {
    if (!modal) return;
    modal.style.display = 'flex';
    syncLayoutButtons();
    updateSpecAndPreview();
    void refreshPreview({ populateDefaults: true });
  }

  function close() {
    if (busy) {
      onCancelRender?.();
      return;
    }
    if (modal) modal.style.display = 'none';
  }

  presetSel?.addEventListener('change', () => {
    const preset = PUBLICATION_FIGURE_PRESETS.find((p) => p.id === presetSel.value);
    if (preset?.defaultLayout) {
      activeLayout = preset.defaultLayout;
      syncLayoutButtons();
    }
    updateSpecAndPreview();
  });

  for (const btn of layoutBtns) {
    btn.addEventListener('click', () => {
      activeLayout = btn.dataset.pubfigLayout || 'side_by_side';
      syncLayoutButtons();
      updateSpecAndPreview();
    });
  }

  [
    labelStyleSel,
    formatSel,
    includeTitleChk,
    includeBordersChk,
    highRes3dChk,
    includeFooterChk,
  ]
    .filter(Boolean)
    .forEach((el) => el.addEventListener('change', () => updateSpecAndPreview()));

  [titleInp, subtitleInp, panelATitleInp, panelBTitleInp]
    .filter(Boolean)
    .forEach((el) => el.addEventListener('input', () => updateSpecAndPreview()));

  btnRefresh?.addEventListener('click', () => void refreshPreview({ populateDefaults: false }));
  btnClose?.addEventListener('click', close);
  btnCancel?.addEventListener('click', close);
  modal?.addEventListener('click', (ev) => {
    if (ev.target === modal && !busy) close();
  });

  btnExport?.addEventListener('click', async () => {
    if (busy || typeof onRenderAndSaveFigure !== 'function') return;
    const { opts, plan } = updateSpecAndPreview();
    if (errBox) errBox.style.display = 'none';
    if (statusEl) statusEl.style.display = 'none';
    setBusy(true);
    try {
      const res = await onRenderAndSaveFigure(
        { ...opts, plan },
        {
          onProgress: (p) => {
            const pct = Math.max(0, Math.min(100, Math.round(Number(p?.percent || 0))));
            if (progStage) progStage.textContent = p?.stage || 'Composing figure…';
            if (progPct) progPct.textContent = `${pct}%`;
            if (progFill) progFill.style.width = `${pct}%`;
          },
        }
      );
      if (res?.cancelled) {
        if (statusEl) {
          statusEl.textContent = 'Save cancelled.';
          statusEl.className = 'kite-pubfig-status warn';
          statusEl.style.display = 'block';
        }
      } else if (res?.saved) {
        if (statusEl) {
          const kb = Math.max(1, Math.round(Number(res.byteLength || res.bytesWritten || 0) / 1024));
          statusEl.textContent = `Saved ${res.filename} (${res.width}×${res.height} px · ${res.dpi} DPI · ${kb} KB)`;
          statusEl.className = 'kite-pubfig-status ok';
          statusEl.style.display = 'block';
        }
      }
    } catch (err) {
      if (errBox) {
        errBox.textContent = err?.message || String(err);
        errBox.style.display = 'block';
      }
    } finally {
      setBusy(false);
    }
  });

  return {
    open,
    close,
    refreshPreview,
    isOpen: () => Boolean(modal && modal.style.display !== 'none'),
    getOptions: readOptions,
    setLayout: (nextLayout) => {
      if (FIGURE_LAYOUT_MODES.some((m) => m.id === nextLayout)) {
        activeLayout = nextLayout;
        syncLayoutButtons();
        updateSpecAndPreview();
      }
    },
  };
}
