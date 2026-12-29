// SPDX-License-Identifier: Apache-2.0
/**
 * Tab 5 Affinity Publication Studio Modal:
 *   1. Multi-Panel Journal Benchmark Figure Composer (300/600 DPI pHYs PNG,
 *      Uncompressed TIFF, Vector SVG, Self-Contained HTML Report) combining
 *      Predicted vs. Exp pK Scatter, Multi-Method ROC Curves, Method Comparison Bars,
 *      Dual-Head Basin Telemetry, Prediction Residuals, and optional Booktabs Summary Plate.
 *   2. Booktabs Publication Tables (Multi-Method Benchmark Metrics & Ranked Compound
 *      Predictions) exportable to LaTeX booktabs, Word/Docs Rich HTML, Markdown, and TSV.
 */

import {
  AFFINITY_FIGURE_LAYOUTS,
  AFFINITY_PANEL_CATALOG,
  AFFINITY_PUBLICATION_PRESETS,
  buildAffinityJournalReportHtml,
  buildAffinityPublicationTableDataset,
  composeAffinityJournalFigureSvg,
  formatBooktabsLatex,
  formatDelimitedTable,
  formatMarkdownTable,
  formatWordBooktabsHtml,
  resolveDefaultAffinityPanelSlots,
} from '../affinityPublicationReport.js';
import { diagramSvgToBytes, svgMarkupToPngBytes } from '../diagram2d.js';
import { encodeFigureTiff, injectFigurePngDpi } from '../publicationFigure.js';

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderAffinityPubStudioModalHtml() {
  const presetOptions = Object.values(AFFINITY_PUBLICATION_PRESETS)
    .map(
      (p) =>
        `<option value="${p.id}"${p.id === 'nature_300' ? ' selected' : ''}>${escapeHtml(p.label)}</option>`
    )
    .join('');

  return `
    <div id="aff-pubstudio-modal" class="kite-modal-backdrop" style="display:none;position:fixed;inset:0;background:rgba(15,23,42,0.46);z-index:2625;align-items:center;justify-content:center;padding:16px;" role="dialog" aria-modal="true" aria-labelledby="aff-pubstudio-title">
      <div class="kite-docktable-dialog kite-mdpub-dialog">
        <div class="kite-pubfig-header">
          <div>
            <div id="aff-pubstudio-title" class="kite-pubfig-title">Affinity Publication Studio (300/600 DPI Figures &amp; Booktabs Tables)</div>
            <div class="kite-pubfig-sub">Export journal-ready correlation, ROC &amp; residual plates (PNG pHYs / TIFF / SVG / HTML) and LaTeX / Word Booktabs benchmark tables</div>
          </div>
          <button id="btn-affpub-close" type="button" class="kite-btn sm" aria-label="Close">&times;</button>
        </div>

        <div class="kite-docktable-toolbar">
          <div class="kite-chip-row compact" role="tablist" aria-label="Affinity Publication Studio Mode" style="margin:0;">
            <button type="button" class="kite-chip xs active" data-affpub-view="figure" id="btn-affpub-view-figure" role="tab" aria-selected="true">Multi-Panel Figure</button>
            <button type="button" class="kite-chip xs" data-affpub-view="table" id="btn-affpub-view-table" role="tab" aria-selected="false">Booktabs Tables (LaTeX / Word)</button>
          </div>
          <div id="affpub-spec-badge" class="kite-mdpub-spec mono">180 mm · 300 DPI</div>
        </div>

        <div class="kite-docktable-body">
          <!-- VIEW 1: MULTI-PANEL JOURNAL FIGURE -->
          <div id="affpub-pane-figure" class="kite-docktable-pane">
            <div class="kite-mdpub-controls-grid">
              <div class="kite-field">
                <label for="affpub-preset">Journal Preset</label>
                <select id="affpub-preset" class="kite-select-sm">${presetOptions}</select>
              </div>
              <div class="kite-field">
                <label for="affpub-label-style">Panel Labels</label>
                <select id="affpub-label-style" class="kite-select-sm">
                  <option value="upper" selected>A, B, C (Uppercase)</option>
                  <option value="lower">a, b, c (Nature Lowercase)</option>
                  <option value="none">None</option>
                </select>
              </div>
              <div class="kite-mdpub-checks">
                <label class="kite-check-label">
                  <input id="affpub-show-header" type="checkbox" checked />
                  <span>Header</span>
                </label>
                <label class="kite-check-label">
                  <input id="affpub-show-borders" type="checkbox" checked />
                  <span>Borders</span>
                </label>
              </div>
            </div>

            <div class="kite-mdpub-layout-bar">
              <div class="kite-chip-row compact" role="group" aria-label="Affinity Figure Layout" style="margin:0;">
                <button type="button" class="kite-chip xs active" data-affpub-layout="quad_4" id="btn-affpub-lay-quad4">4-Panel (2&times;2)</button>
                <button type="button" class="kite-chip xs" data-affpub-layout="quad_4_table" id="btn-affpub-lay-quad4tbl">4-Panel + Booktabs</button>
                <button type="button" class="kite-chip xs" data-affpub-layout="trio_3" id="btn-affpub-lay-trio3">3-Panel Strip</button>
                <button type="button" class="kite-chip xs" data-affpub-layout="pair_2" id="btn-affpub-lay-pair2">2-Panel Compact</button>
              </div>
              <input id="affpub-fig-title" class="kite-text-input kite-mdpub-title-inp" type="text" maxlength="160" placeholder="Custom figure header title (optional)..." />
            </div>

            <div id="affpub-slots-grid" class="kite-mdpub-slots-grid" aria-label="Panel Slot Assignment"></div>

            <div class="kite-docktable-svg-stage kite-mdpub-svg-stage" id="affpub-svg-stage"></div>
            <div id="affpub-fig-caption" class="kite-mdpub-caption"></div>
          </div>

          <!-- VIEW 2: BOOKTABS PUBLICATION TABLES -->
          <div id="affpub-pane-table" class="kite-docktable-pane" style="display:none;">
            <div class="kite-docktable-chart-bar">
              <div class="kite-chip-row compact" role="group" aria-label="Affinity Table Source" style="margin:0;">
                <button type="button" class="kite-chip xs active" data-affpub-tbl="benchmark" id="btn-affpub-tbl-benchmark">Method Benchmark</button>
                <button type="button" class="kite-chip xs" data-affpub-tbl="predictions" id="btn-affpub-tbl-predictions">Compound Predictions</button>
              </div>
            </div>

            <div class="kite-docktable-controls-row">
              <div class="kite-field">
                <label for="affpub-tbl-format">Export Format</label>
                <select id="affpub-tbl-format" class="kite-select-sm">
                  <option value="latex" selected>LaTeX (booktabs .tex)</option>
                  <option value="word">Word / Docs Rich HTML (.html)</option>
                  <option value="markdown">Markdown (.md)</option>
                  <option value="tsv">Tab-Separated (.tsv)</option>
                </select>
              </div>
              <div class="kite-field">
                <label for="affpub-tbl-topn">Rows</label>
                <select id="affpub-tbl-topn" class="kite-select-sm">
                  <option value="0" selected>All rows</option>
                  <option value="5">Top 5</option>
                  <option value="10">Top 10</option>
                  <option value="20">Top 20</option>
                </select>
              </div>
              <label class="kite-check-label" style="align-self:end;margin-bottom:5px;">
                <input id="affpub-tbl-bold" type="checkbox" checked />
                <span>Bold Best Metrics</span>
              </label>
            </div>

            <div class="kite-field">
              <label for="affpub-tbl-caption">Table Caption</label>
              <input id="affpub-tbl-caption" class="kite-text-input" type="text" maxlength="360" placeholder="Table caption..." />
            </div>

            <div class="kite-docktable-preview-wrap" id="affpub-tbl-html-preview"></div>

            <details class="kite-details" id="affpub-tbl-code-details" open>
              <summary id="affpub-tbl-code-summary">Formatted LaTeX / Source Preview</summary>
              <textarea id="affpub-tbl-code-out" class="kite-docktable-code mono" rows="7" readonly aria-label="Formatted affinity publication table output"></textarea>
            </details>
          </div>

          <div id="affpub-status" class="kite-pubfig-status" style="display:none;"></div>
        </div>

        <div class="kite-pubfig-footer kite-mdpub-footer">
          <div id="affpub-footer-figure-actions" class="kite-mdpub-footer-group">
            <button id="btn-affpub-save-svg" type="button" class="kite-btn sm">Save .svg</button>
            <button id="btn-affpub-save-png" type="button" class="kite-btn primary sm">Save 300 DPI .png</button>
            <button id="btn-affpub-save-tiff" type="button" class="kite-btn soft sm">Save 300 DPI .tiff</button>
            <button id="btn-affpub-save-html" type="button" class="kite-btn sm">Save .html Report</button>
          </div>
          <div id="affpub-footer-table-actions" class="kite-mdpub-footer-group" style="display:none;">
            <button id="btn-affpub-copy-table" type="button" class="kite-btn soft sm">Copy Table</button>
            <button id="btn-affpub-save-table" type="button" class="kite-btn primary sm">Save Table File</button>
          </div>
          <button id="btn-affpub-done" type="button" class="kite-btn sm">Close</button>
        </div>
      </div>
    </div>
  `;
}

function triggerBrowserBlobDownload(filename, mime, bytes) {
  if (typeof Blob === 'undefined' || typeof URL === 'undefined' || typeof document === 'undefined') {
    return false;
  }
  const blob = new Blob([bytes], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

async function rasterizeSvgToCanvas(svgMarkup, targetW, targetH) {
  if (typeof document === 'undefined' || typeof Image === 'undefined' || typeof Blob === 'undefined') {
    return null;
  }
  const maxDim = 4800;
  let w = Math.max(320, Math.round(targetW));
  let h = Math.max(200, Math.round(targetH));
  if (w > maxDim || h > maxDim) {
    const k = maxDim / Math.max(w, h);
    w = Math.round(w * k);
    h = Math.round(h * k);
  }
  const blob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = (err) => reject(err || new Error('Failed to decode SVG'));
      el.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return { canvas, ctx, width: w, height: h };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function canvasToPngBytes(canvas) {
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Canvas PNG encoding returned empty blob');
  return new Uint8Array(await blob.arrayBuffer());
}

export function bindAffinityPubStudioModal({
  mount,
  getAffinitySnapshot,
  onSaveExportFile,
} = {}) {
  const modal = mount.querySelector('#aff-pubstudio-modal');
  const btnClose = mount.querySelector('#btn-affpub-close');
  const btnDone = mount.querySelector('#btn-affpub-done');
  const specBadge = mount.querySelector('#affpub-spec-badge');
  const statusEl = mount.querySelector('#affpub-status');

  const viewBtns = Array.from(mount.querySelectorAll?.('[data-affpub-view]') || []);
  const layoutBtns = Array.from(mount.querySelectorAll?.('[data-affpub-layout]') || []);
  const tblBtns = Array.from(mount.querySelectorAll?.('[data-affpub-tbl]') || []);

  const paneFigure = mount.querySelector('#affpub-pane-figure');
  const paneTable = mount.querySelector('#affpub-pane-table');
  const footerFigActions = mount.querySelector('#affpub-footer-figure-actions');
  const footerTblActions = mount.querySelector('#affpub-footer-table-actions');

  const presetSel = mount.querySelector('#affpub-preset');
  const labelStyleSel = mount.querySelector('#affpub-label-style');
  const showHeaderChk = mount.querySelector('#affpub-show-header');
  const showBordersChk = mount.querySelector('#affpub-show-borders');
  const figTitleInp = mount.querySelector('#affpub-fig-title');
  const slotsGrid = mount.querySelector('#affpub-slots-grid');
  const svgStage = mount.querySelector('#affpub-svg-stage');
  const figCaptionEl = mount.querySelector('#affpub-fig-caption');

  const btnSaveSvg = mount.querySelector('#btn-affpub-save-svg');
  const btnSavePng = mount.querySelector('#btn-affpub-save-png');
  const btnSaveTiff = mount.querySelector('#btn-affpub-save-tiff');
  const btnSaveHtml = mount.querySelector('#btn-affpub-save-html');

  const tblFormatSel = mount.querySelector('#affpub-tbl-format');
  const tblTopNSel = mount.querySelector('#affpub-tbl-topn');
  const tblBoldChk = mount.querySelector('#affpub-tbl-bold');
  const tblCaptionInp = mount.querySelector('#affpub-tbl-caption');
  const tblHtmlPreview = mount.querySelector('#affpub-tbl-html-preview');
  const tblCodeSummary = mount.querySelector('#affpub-tbl-code-summary');
  const tblCodeOut = mount.querySelector('#affpub-tbl-code-out');
  const btnCopyTable = mount.querySelector('#btn-affpub-copy-table');
  const btnSaveTable = mount.querySelector('#btn-affpub-save-table');

  if (modal) modal.style.display = 'none';

  let activeView = 'figure';
  let activeLayout = 'quad_4';
  let activeTableKind = 'benchmark';
  let customPanelSlots = null;
  let userEditedCaption = false;
  let lastComposedFig = null;
  let lastTableDataset = null;
  let lastFormattedText = '';
  let lastWordHtml = '';

  function setStatus(msg) {
    if (!statusEl) return;
    if (!msg) {
      statusEl.style.display = 'none';
      statusEl.textContent = '';
      return;
    }
    statusEl.textContent = String(msg);
    statusEl.style.display = 'block';
  }

  function safeSnap() {
    return typeof getAffinitySnapshot === 'function' ? getAffinitySnapshot() || {} : {};
  }

  function baseFilename(snap) {
    const raw = String(snap?.complexId || snap?.validationReport?.source_label || 'affinity')
      .replace(/[^A-Za-z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 32);
    return raw || 'affinity';
  }

  function syncViewButtons() {
    for (const btn of viewBtns) {
      const on = btn.dataset.affpubView === activeView;
      btn.classList.toggle('active', on);
      btn.setAttribute?.('aria-selected', on ? 'true' : 'false');
    }
    if (paneFigure) paneFigure.style.display = activeView === 'figure' ? 'flex' : 'none';
    if (paneTable) paneTable.style.display = activeView === 'table' ? 'flex' : 'none';
    if (footerFigActions) footerFigActions.style.display = activeView === 'figure' ? 'flex' : 'none';
    if (footerTblActions) footerTblActions.style.display = activeView === 'table' ? 'flex' : 'none';
  }

  function syncLayoutButtons() {
    for (const btn of layoutBtns) {
      btn.classList.toggle('active', btn.dataset.affpubLayout === activeLayout);
    }
  }

  function syncTableButtons(snap) {
    const hasBench = Boolean(snap?.validationReport?.methods?.length);
    const hasPreds = Boolean(snap?.telemetryRows?.length);
    const avail = { benchmark: hasBench, predictions: hasPreds };
    if (!avail[activeTableKind]) {
      activeTableKind = avail.benchmark ? 'benchmark' : avail.predictions ? 'predictions' : 'benchmark';
    }
    for (const btn of tblBtns) {
      const k = btn.dataset.affpubTbl;
      btn.disabled = !avail[k];
      btn.classList.toggle('active', k === activeTableKind);
    }
  }

  function renderSlotSelectors(snap, chosenSlots) {
    if (!slotsGrid) return;
    const labelStyle = String(labelStyleSel?.value || 'upper');
    const html = chosenSlots
      .map((slotId, idx) => {
        const badge =
          labelStyle === 'none'
            ? `P${idx + 1}`
            : String.fromCharCode((labelStyle === 'lower' ? 97 : 65) + idx);
        const options = AFFINITY_PANEL_CATALOG.map((entry) => {
          const ok = entry.isAvailable(snap);
          const tag = ok ? entry.label : `${entry.label} (no data)`;
          return `<option value="${entry.id}"${entry.id === slotId ? ' selected' : ''}>${escapeHtml(tag)}</option>`;
        }).join('');
        return `<label class="kite-mdpub-slot-item"><span>${escapeHtml(badge)}</span><select class="kite-select-sm" data-affpub-slot-idx="${idx}" aria-label="Panel ${escapeHtml(badge)}">${options}</select></label>`;
      })
      .join('');
    slotsGrid.innerHTML = html;
    const selects = Array.from(slotsGrid.querySelectorAll?.('select[data-affpub-slot-idx]') || []);
    for (const sel of selects) {
      sel.addEventListener('change', () => {
        const idx = Number(sel.dataset.affpubSlotIdx);
        if (!Number.isInteger(idx) || idx < 0) return;
        const base = Array.isArray(customPanelSlots)
          ? [...customPanelSlots]
          : resolveDefaultAffinityPanelSlots(activeLayout, safeSnap());
        base[idx] = String(sel.value || 'scatter');
        customPanelSlots = base;
        refreshFigureView();
      });
    }
  }

  function refreshFigureView() {
    const snap = safeSnap();
    const presetId = String(presetSel?.value || 'nature_300');
    const labelStyle = String(labelStyleSel?.value || 'upper');
    const includeHeader = Boolean(showHeaderChk?.checked ?? true);
    const includeBorders = Boolean(showBordersChk?.checked ?? true);
    const customTitle = String(figTitleInp?.value || '').trim();
    const layoutSpec = AFFINITY_FIGURE_LAYOUTS[activeLayout] || AFFINITY_FIGURE_LAYOUTS.quad_4;
    if (!Array.isArray(customPanelSlots) || customPanelSlots.length !== layoutSpec.panelCount) {
      customPanelSlots = resolveDefaultAffinityPanelSlots(activeLayout, snap);
    }

    lastComposedFig = composeAffinityJournalFigureSvg({
      ...snap,
      presetId,
      layout: activeLayout,
      panelSlots: customPanelSlots,
      labelStyle,
      includeHeader,
      includeBorders,
      title: customTitle || null,
    });

    if (specBadge) {
      specBadge.textContent = `${lastComposedFig.pixelWidth} × ${lastComposedFig.pixelHeight} px · ${lastComposedFig.widthMm} × ${lastComposedFig.heightMm} mm @ ${lastComposedFig.dpi} DPI`;
    }
    if (btnSavePng) btnSavePng.textContent = `Save ${lastComposedFig.dpi} DPI .png`;
    if (btnSaveTiff) btnSaveTiff.textContent = `Save ${lastComposedFig.dpi} DPI .tiff`;
    if (svgStage) svgStage.innerHTML = lastComposedFig.svg;
    if (figCaptionEl) figCaptionEl.textContent = lastComposedFig.caption;
    renderSlotSelectors(snap, lastComposedFig.panelSlotsUsed);
  }

  function refreshTableView() {
    const snap = safeSnap();
    syncTableButtons(snap);
    const topN = Number(tblTopNSel?.value || 0);
    const format = String(tblFormatSel?.value || 'latex');
    const boldBest = Boolean(tblBoldChk?.checked ?? true);

    lastTableDataset = buildAffinityPublicationTableDataset({
      tableKind: activeTableKind,
      complexId: snap.complexId,
      validationReport: snap.validationReport,
      telemetryRows: snap.telemetryRows,
      topN: topN > 0 ? topN : null,
    });

    if (!userEditedCaption && tblCaptionInp) {
      tblCaptionInp.value = lastTableDataset.caption || '';
    }
    const caption = String(tblCaptionInp?.value || '').trim() || lastTableDataset.caption;

    lastWordHtml = formatWordBooktabsHtml(lastTableDataset, {
      caption,
      boldBest,
      standaloneDocument: false,
    });

    if (tblHtmlPreview) {
      tblHtmlPreview.innerHTML = lastTableDataset.rows.length
        ? lastWordHtml
        : '<div class="kite-empty" style="padding:18px;text-align:center;">No rows available yet. Run Boltz-2 Affinity rescoring or Evaluate Benchmark first.</div>';
    }

    if (format === 'latex') {
      lastFormattedText = formatBooktabsLatex(lastTableDataset, { caption, boldBest });
      if (tblCodeSummary) tblCodeSummary.textContent = 'LaTeX (booktabs) Source Preview';
    } else if (format === 'word') {
      lastFormattedText = formatWordBooktabsHtml(lastTableDataset, {
        caption,
        boldBest,
        standaloneDocument: true,
      });
      if (tblCodeSummary) tblCodeSummary.textContent = 'Word / Google Docs Rich HTML Source';
    } else if (format === 'markdown') {
      lastFormattedText = formatMarkdownTable(lastTableDataset, { boldBest });
      if (tblCodeSummary) tblCodeSummary.textContent = 'GitHub / Markdown Table Preview';
    } else {
      lastFormattedText = formatDelimitedTable(lastTableDataset, { delimiter: '\t' });
      if (tblCodeSummary) tblCodeSummary.textContent = 'Tab-Separated Values (.tsv) Preview';
    }
    if (tblCodeOut) tblCodeOut.value = lastFormattedText;

    const hasRows = lastTableDataset.rows.length > 0;
    if (btnCopyTable) btnCopyTable.disabled = !hasRows;
    if (btnSaveTable) btnSaveTable.disabled = !hasRows;
  }

  function refresh() {
    setStatus('');
    syncViewButtons();
    syncLayoutButtons();
    refreshFigureView();
    refreshTableView();
  }

  async function saveBytes({ filename, mimeType, bytes, filterName, extensions }) {
    if (typeof onSaveExportFile === 'function') {
      const saved = await onSaveExportFile({ filename, mimeType, bytes, filterName, extensions });
      return saved !== false;
    }
    return triggerBrowserBlobDownload(filename, mimeType, bytes);
  }

  async function handleSaveSvg() {
    if (!lastComposedFig?.svg) return;
    const snap = safeSnap();
    const filename = `${baseFilename(snap)}_affinity_${activeLayout}.svg`;
    const ok = await saveBytes({
      filename,
      mimeType: 'image/svg+xml;charset=utf-8',
      bytes: diagramSvgToBytes(lastComposedFig.svg),
      filterName: 'Vector SVG Image',
      extensions: ['svg'],
    });
    if (ok) setStatus(`Saved vector figure ${filename}`);
  }

  async function handleSavePng() {
    if (!lastComposedFig?.svg) return;
    const snap = safeSnap();
    const { dpi, pixelWidth, pixelHeight } = lastComposedFig;
    setStatus(`Rendering ${pixelWidth} × ${pixelHeight} px (${dpi} DPI pHYs PNG)...`);
    try {
      let rawPng = null;
      const rendered = await rasterizeSvgToCanvas(lastComposedFig.svg, pixelWidth, pixelHeight);
      if (rendered?.canvas) {
        rawPng = await canvasToPngBytes(rendered.canvas);
      } else {
        rawPng = await svgMarkupToPngBytes(lastComposedFig.svg, dpi >= 600 ? 3 : 2);
      }
      const dpiPng = injectFigurePngDpi(rawPng, dpi);
      const filename = `${baseFilename(snap)}_affinity_${activeLayout}_${dpi}dpi.png`;
      const ok = await saveBytes({
        filename,
        mimeType: 'image/png',
        bytes: dpiPng,
        filterName: `PNG Image (${dpi} DPI)`,
        extensions: ['png'],
      });
      if (ok) setStatus(`Saved ${dpi} DPI PNG (${pixelWidth} × ${pixelHeight} px): ${filename}`);
    } catch (err) {
      setStatus(`PNG export failed: ${err?.message || err}`);
    }
  }

  async function handleSaveTiff() {
    if (!lastComposedFig?.svg) return;
    const snap = safeSnap();
    const { dpi, pixelWidth, pixelHeight } = lastComposedFig;
    setStatus(`Encoding ${pixelWidth} × ${pixelHeight} px (${dpi} DPI Uncompressed TIFF)...`);
    try {
      const rendered = await rasterizeSvgToCanvas(lastComposedFig.svg, pixelWidth, pixelHeight);
      if (!rendered?.ctx) {
        setStatus('TIFF rasterization requires an active browser Canvas2D context.');
        return;
      }
      const imgData = rendered.ctx.getImageData(0, 0, rendered.width, rendered.height);
      const tiffBytes = encodeFigureTiff(imgData.data, rendered.width, rendered.height, { dpi });
      const filename = `${baseFilename(snap)}_affinity_${activeLayout}_${dpi}dpi.tiff`;
      const ok = await saveBytes({
        filename,
        mimeType: 'image/tiff',
        bytes: tiffBytes,
        filterName: `TIFF Image (${dpi} DPI)`,
        extensions: ['tiff', 'tif'],
      });
      if (ok) setStatus(`Saved ${dpi} DPI Uncompressed TIFF (${rendered.width} × ${rendered.height} px): ${filename}`);
    } catch (err) {
      setStatus(`TIFF export failed: ${err?.message || err}`);
    }
  }

  async function handleSaveHtmlReport() {
    const snap = safeSnap();
    const presetId = String(presetSel?.value || 'nature_300');
    const labelStyle = String(labelStyleSel?.value || 'upper');
    const includeHeader = Boolean(showHeaderChk?.checked ?? true);
    const includeBorders = Boolean(showBordersChk?.checked ?? true);
    const customTitle = String(figTitleInp?.value || '').trim();
    const html = buildAffinityJournalReportHtml({
      ...snap,
      presetId,
      layout: activeLayout,
      panelSlots: customPanelSlots,
      labelStyle,
      includeHeader,
      includeBorders,
      title: customTitle || null,
    });
    const filename = `${baseFilename(snap)}_affinity_publication_report.html`;
    const ok = await saveBytes({
      filename,
      mimeType: 'text/html;charset=utf-8',
      bytes: new TextEncoder().encode(html),
      filterName: 'HTML Publication Report',
      extensions: ['html'],
    });
    if (ok) setStatus(`Saved publication HTML report ${filename}`);
  }

  async function handleCopyTable() {
    if (!lastTableDataset?.rows?.length) return;
    const format = String(tblFormatSel?.value || 'latex');
    try {
      if (
        format === 'word' &&
        typeof navigator !== 'undefined' &&
        navigator.clipboard?.write &&
        typeof ClipboardItem !== 'undefined' &&
        typeof Blob !== 'undefined'
      ) {
        const plainTsv = formatDelimitedTable(lastTableDataset, { delimiter: '\t' });
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/html': new Blob([lastWordHtml], { type: 'text/html' }),
            'text/plain': new Blob([plainTsv], { type: 'text/plain' }),
          }),
        ]);
        setStatus('Copied formatted Booktabs table for Word / Google Docs.');
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(lastFormattedText);
        setStatus(`Copied ${format.toUpperCase()} Booktabs table to clipboard.`);
        return;
      }
      setStatus('Clipboard unavailable — copy directly from the source preview box.');
    } catch (err) {
      setStatus(`Copy failed: ${err?.message || err}`);
    }
  }

  async function handleSaveTable() {
    if (!lastTableDataset?.rows?.length) return;
    const snap = safeSnap();
    const format = String(tblFormatSel?.value || 'latex');
    const meta =
      format === 'latex'
        ? { ext: 'tex', mime: 'application/x-tex;charset=utf-8', filter: 'LaTeX Table' }
        : format === 'word'
          ? { ext: 'html', mime: 'text/html;charset=utf-8', filter: 'Word HTML Table' }
          : format === 'markdown'
            ? { ext: 'md', mime: 'text/markdown;charset=utf-8', filter: 'Markdown Table' }
            : { ext: 'tsv', mime: 'text/tab-separated-values;charset=utf-8', filter: 'TSV Table' };
    const filename = `${baseFilename(snap)}_affinity_${activeTableKind}_table.${meta.ext}`;
    const ok = await saveBytes({
      filename,
      mimeType: meta.mime,
      bytes: new TextEncoder().encode(lastFormattedText),
      filterName: meta.filter,
      extensions: [meta.ext],
    });
    if (ok) setStatus(`Saved ${filename}`);
  }

  function open({ view = 'figure', layout = null, tableKind = null } = {}) {
    if (!modal) return;
    activeView = view === 'table' ? 'table' : 'figure';
    if (layout && AFFINITY_FIGURE_LAYOUTS[layout]) {
      activeLayout = layout;
      customPanelSlots = null;
    }
    if (tableKind && ['benchmark', 'predictions'].includes(tableKind)) {
      activeTableKind = tableKind;
    }
    userEditedCaption = false;
    modal.style.display = 'flex';
    refresh();
  }

  function close() {
    if (!modal) return;
    modal.style.display = 'none';
    setStatus('');
  }

  for (const btn of viewBtns) {
    btn.addEventListener('click', () => {
      activeView = btn.dataset.affpubView === 'table' ? 'table' : 'figure';
      syncViewButtons();
      setStatus('');
    });
  }
  for (const btn of layoutBtns) {
    btn.addEventListener('click', () => {
      const next = btn.dataset.affpubLayout;
      if (!AFFINITY_FIGURE_LAYOUTS[next]) return;
      activeLayout = next;
      customPanelSlots = null;
      syncLayoutButtons();
      refreshFigureView();
    });
  }
  for (const btn of tblBtns) {
    btn.addEventListener('click', () => {
      if (btn.disabled) return;
      activeTableKind = btn.dataset.affpubTbl || 'benchmark';
      userEditedCaption = false;
      refreshTableView();
    });
  }

  presetSel?.addEventListener('change', refreshFigureView);
  labelStyleSel?.addEventListener('change', refreshFigureView);
  showHeaderChk?.addEventListener('change', refreshFigureView);
  showBordersChk?.addEventListener('change', refreshFigureView);
  figTitleInp?.addEventListener('input', refreshFigureView);

  tblFormatSel?.addEventListener('change', refreshTableView);
  tblTopNSel?.addEventListener('change', refreshTableView);
  tblBoldChk?.addEventListener('change', refreshTableView);
  tblCaptionInp?.addEventListener('input', () => {
    userEditedCaption = true;
    refreshTableView();
  });

  btnSaveSvg?.addEventListener('click', handleSaveSvg);
  btnSavePng?.addEventListener('click', handleSavePng);
  btnSaveTiff?.addEventListener('click', handleSaveTiff);
  btnSaveHtml?.addEventListener('click', handleSaveHtmlReport);
  btnCopyTable?.addEventListener('click', handleCopyTable);
  btnSaveTable?.addEventListener('click', handleSaveTable);

  btnClose?.addEventListener('click', close);
  btnDone?.addEventListener('click', close);
  modal?.addEventListener('click', (e) => {
    if (e.target === modal) close();
  });

  return {
    open,
    close,
    refresh,
    isOpen: () => Boolean(modal && modal.style.display !== 'none'),
  };
}
