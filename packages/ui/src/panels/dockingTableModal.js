// SPDX-License-Identifier: Apache-2.0
/**
 * Tab 1 Docking Comparison, SAR Chart & Publication Booktabs Table Modal.
 * Lets researchers compare ranked poses, batch virtual screening hits (1×N),
 * or multi-protein selectivity matrices (M×N), inspect live Booktabs tables and
 * vector SAR/Funnel/Heatmap SVG charts, copy straight into LaTeX / Microsoft Word / Markdown,
 * or export `.tex`, `.html`, `.md`, `.tsv`, `.svg`, and 300 DPI `.png`.
 */

import {
  buildDockingComparisonDataset,
  formatBooktabsLatex,
  formatWordBooktabsHtml,
  formatMarkdownTable,
  formatDelimitedTable,
  renderDockingComparisonSvg,
} from '../dockingReportTable.js';
import { diagramSvgToBytes, svgMarkupToPngBytes } from '../diagram2d.js';
import { injectFigurePngDpi } from '../publicationFigure.js';

export function renderDockingTableModalHtml() {
  return `
    <div id="docktable-modal" class="kite-modal-backdrop" style="display:none;position:fixed;inset:0;background:rgba(15,23,42,0.46);z-index:2610;align-items:center;justify-content:center;padding:16px;" role="dialog" aria-modal="true" aria-labelledby="docktable-modal-title">
      <div class="kite-docktable-dialog">
        <div class="kite-pubfig-header">
          <div>
            <div id="docktable-modal-title" class="kite-pubfig-title">Docking Comparison &amp; Publication Table (Booktabs · SAR)</div>
            <div class="kite-pubfig-sub">Export journal-ready LaTeX / Word Booktabs tables and 300 DPI vector SAR charts from Tab 1 results</div>
          </div>
          <button id="btn-docktable-close" type="button" class="kite-btn sm" aria-label="Close">&times;</button>
        </div>

        <div class="kite-docktable-toolbar">
          <div class="kite-chip-row compact" role="group" aria-label="Docking Data Source" style="margin:0;">
            <button type="button" class="kite-chip xs active" data-dt-source="single" id="btn-dt-src-single">Single Poses</button>
            <button type="button" class="kite-chip xs" data-dt-source="batch" id="btn-dt-src-batch">Batch (1&times;N)</button>
            <button type="button" class="kite-chip xs" data-dt-source="multi" id="btn-dt-src-multi">Matrix (M&times;N)</button>
          </div>
          <div class="kite-chip-row compact" role="tablist" aria-label="Comparison View" style="margin:0;">
            <button type="button" class="kite-chip xs active" data-dt-view="table" id="btn-dt-view-table" role="tab" aria-selected="true">Booktabs Table</button>
            <button type="button" class="kite-chip xs" data-dt-view="chart" id="btn-dt-view-chart" role="tab" aria-selected="false">SAR &amp; Score Chart</button>
          </div>
        </div>

        <div class="kite-docktable-body">
          <div id="docktable-pane-table" class="kite-docktable-pane">
            <div class="kite-docktable-controls-row">
              <div class="kite-field">
                <label for="docktable-format">Export Format</label>
                <select id="docktable-format" class="kite-select-sm">
                  <option value="latex" selected>LaTeX (booktabs .tex)</option>
                  <option value="word">Word / Docs Rich HTML (.html)</option>
                  <option value="markdown">Markdown (.md)</option>
                  <option value="tsv">Tab-Separated (.tsv)</option>
                </select>
              </div>
              <div class="kite-field">
                <label for="docktable-topn">Rows</label>
                <select id="docktable-topn" class="kite-select-sm">
                  <option value="0" selected>All rows</option>
                  <option value="5">Top 5</option>
                  <option value="10">Top 10</option>
                  <option value="20">Top 20</option>
                </select>
              </div>
              <div class="kite-field">
                <label for="docktable-triage-filter">Triage Filter</label>
                <select id="docktable-triage-filter" class="kite-select-sm">
                  <option value="all" selected>All Hits</option>
                  <option value="keep">Keep Only</option>
                  <option value="keep_review">Keep + Review</option>
                  <option value="review">Review Only</option>
                  <option value="reject">Reject Only</option>
                </select>
              </div>
              <label class="kite-check-label" style="align-self:end;margin-bottom:5px;">
                <input id="docktable-pbvalid-only" type="checkbox" />
                <span>PB-Valid Only</span>
              </label>
              <label class="kite-check-label" style="align-self:end;margin-bottom:5px;">
                <input id="docktable-bold-best" type="checkbox" checked />
                <span>Bold Best Score</span>
              </label>
            </div>

            <div class="kite-field">
              <label for="docktable-caption">Table Caption</label>
              <input id="docktable-caption" class="kite-text-input" type="text" maxlength="320" placeholder="Table caption..." />
            </div>

            <div class="kite-docktable-preview-wrap" id="docktable-html-preview"></div>

            <details class="kite-details" id="docktable-code-details" open>
              <summary id="docktable-code-summary">Formatted LaTeX / Source Preview</summary>
              <textarea id="docktable-code-out" class="kite-docktable-code mono" rows="7" readonly aria-label="Formatted publication table output"></textarea>
            </details>
          </div>

          <div id="docktable-pane-chart" class="kite-docktable-pane" style="display:none;">
            <div class="kite-docktable-chart-bar">
              <div class="kite-chip-row compact" id="docktable-chart-modes" style="margin:0;">
                <button type="button" class="kite-chip xs active" data-dt-chart="bar" id="btn-dt-chart-bar">Ranked Bars</button>
                <button type="button" class="kite-chip xs" data-dt-chart="scatter" id="btn-dt-chart-scatter">SAR / Funnel Scatter</button>
                <button type="button" class="kite-chip xs" data-dt-chart="heatmap" id="btn-dt-chart-heatmap">Selectivity Heatmap</button>
              </div>
              <div style="display:flex;gap:6px;">
                <button type="button" class="kite-btn sm" id="btn-dt-save-svg">Save .svg</button>
                <button type="button" class="kite-btn soft sm" id="btn-dt-save-png">Save 300 DPI .png</button>
              </div>
            </div>
            <div class="kite-docktable-svg-stage" id="docktable-svg-stage"></div>
          </div>

          <div id="docktable-status" class="kite-pubfig-status" style="display:none;"></div>
        </div>

        <div class="kite-pubfig-footer">
          <button id="btn-docktable-copy" type="button" class="kite-btn soft sm">Copy Table</button>
          <button id="btn-docktable-save" type="button" class="kite-btn primary sm">Save Table File</button>
          <button id="btn-docktable-done" type="button" class="kite-btn sm">Close</button>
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

export function bindDockingTableModal({
  mount,
  getDataSnapshot,
  onSaveExportFile,
} = {}) {
  const modal = mount.querySelector('#docktable-modal');
  const btnClose = mount.querySelector('#btn-docktable-close');
  const btnDone = mount.querySelector('#btn-docktable-done');
  const btnCopy = mount.querySelector('#btn-docktable-copy');
  const btnSave = mount.querySelector('#btn-docktable-save');
  const btnSaveSvg = mount.querySelector('#btn-dt-save-svg');
  const btnSavePng = mount.querySelector('#btn-dt-save-png');

  const srcBtns = Array.from(mount.querySelectorAll?.('[data-dt-source]') || []);
  const viewBtns = Array.from(mount.querySelectorAll?.('[data-dt-view]') || []);
  const chartBtns = Array.from(mount.querySelectorAll?.('[data-dt-chart]') || []);

  const paneTable = mount.querySelector('#docktable-pane-table');
  const paneChart = mount.querySelector('#docktable-pane-chart');
  const formatSel = mount.querySelector('#docktable-format');
  const topNSel = mount.querySelector('#docktable-topn');
  const triageFilterSel = mount.querySelector('#docktable-triage-filter');
  const pbValidOnlyChk = mount.querySelector('#docktable-pbvalid-only');
  const boldBestChk = mount.querySelector('#docktable-bold-best');
  const captionInp = mount.querySelector('#docktable-caption');
  const htmlPreviewEl = mount.querySelector('#docktable-html-preview');
  const codeSummaryEl = mount.querySelector('#docktable-code-summary');
  const codeOutEl = mount.querySelector('#docktable-code-out');
  const svgStageEl = mount.querySelector('#docktable-svg-stage');
  const statusEl = mount.querySelector('#docktable-status');

  if (modal) modal.style.display = 'none';

  let activeSource = 'single';
  let activeView = 'table';
  let activeChartMode = 'bar';
  let captionTouched = false;
  let currentDataset = null;
  let currentFormattedText = '';
  let currentSvgMarkup = '';

  function showStatus(msg, cls = 'ok') {
    if (!statusEl) return;
    if (!msg) {
      statusEl.style.display = 'none';
      return;
    }
    statusEl.textContent = msg;
    statusEl.className = `kite-pubfig-status ${cls}`;
    statusEl.style.display = 'block';
  }

  function getSnapshotSafe() {
    return (typeof getDataSnapshot === 'function' ? getDataSnapshot() : null) || {};
  }

  function availabilityMap(snap) {
    return {
      single: Array.isArray(snap.dockingResult?.poses) && snap.dockingResult.poses.length > 0,
      batch: Array.isArray(snap.batchReport?.results) && snap.batchReport.results.length > 0,
      multi:
        Array.isArray(snap.multiReport?.matrix_rows) &&
        snap.multiReport.matrix_rows.length > 0 &&
        Array.isArray(snap.multiReport?.targets) &&
        snap.multiReport.targets.length > 0,
    };
  }

  function render() {
    const snap = getSnapshotSafe();
    const avail = availabilityMap(snap);

    for (const btn of srcBtns) {
      const s = btn.dataset.dtSource;
      btn.disabled = !avail[s];
      btn.classList.toggle('active', s === activeSource);
    }
    for (const btn of viewBtns) {
      const v = btn.dataset.dtView;
      const isAct = v === activeView;
      btn.classList.toggle('active', isAct);
      btn.setAttribute?.('aria-selected', String(isAct));
    }
    if (paneTable) paneTable.style.display = activeView === 'table' ? 'flex' : 'none';
    if (paneChart) paneChart.style.display = activeView === 'chart' ? 'flex' : 'none';

    const topNVal = Number(topNSel?.value || 0);
    currentDataset = buildDockingComparisonDataset({
      source: activeSource,
      complexId: snap.complexId || '',
      dockingResult: snap.dockingResult || null,
      batchReport: snap.batchReport || null,
      multiReport: snap.multiReport || null,
      ligandLibrary: snap.ligandLibrary || [],
      topN: topNVal > 0 ? topNVal : null,
      onlyValidPoses: Boolean(pbValidOnlyChk?.checked),
      triageMap: snap.hitTriageMap || null,
      triageFilter: triageFilterSel?.value || 'all',
    });

    if (!captionTouched && captionInp) {
      captionInp.value = currentDataset.caption || '';
    }
    const effectiveCaption = String(captionInp?.value || currentDataset.caption || '').trim();
    const boldBest = Boolean(boldBestChk?.checked ?? true);
    const fmt = formatSel?.value || 'latex';

    if (fmt === 'word') {
      currentFormattedText = formatWordBooktabsHtml(currentDataset, {
        caption: effectiveCaption,
        boldBest,
        standaloneDocument: true,
      });
      if (codeSummaryEl) codeSummaryEl.textContent = 'Word / Rich HTML Booktabs Source';
    } else if (fmt === 'markdown') {
      currentFormattedText = formatMarkdownTable(currentDataset, { boldBest });
      if (codeSummaryEl) codeSummaryEl.textContent = 'Markdown Table Source';
    } else if (fmt === 'tsv') {
      currentFormattedText = formatDelimitedTable(currentDataset, { delimiter: '\t' });
      if (codeSummaryEl) codeSummaryEl.textContent = 'TSV (Excel / Prism) Source';
    } else {
      currentFormattedText = formatBooktabsLatex(currentDataset, {
        caption: effectiveCaption,
        boldBest,
      });
      if (codeSummaryEl) codeSummaryEl.textContent = 'LaTeX (booktabs) Source';
    }

    if (htmlPreviewEl) {
      if (currentDataset.rows.length === 0) {
        htmlPreviewEl.innerHTML =
          '<div class="kite-empty-row" style="padding:18px;text-align:center;">No docking results available for this source yet.</div>';
      } else {
        htmlPreviewEl.innerHTML = formatWordBooktabsHtml(currentDataset, {
          caption: effectiveCaption,
          boldBest,
          standaloneDocument: false,
        });
      }
    }
    if (codeOutEl) {
      codeOutEl.value = currentFormattedText;
    }

    const supported = currentDataset.supportedCharts || ['bar'];
    if (!supported.includes(activeChartMode)) {
      activeChartMode = currentDataset.defaultChartMode || 'bar';
    }
    for (const btn of chartBtns) {
      const m = btn.dataset.dtChart;
      const ok = supported.includes(m);
      btn.disabled = !ok;
      btn.style.display = ok ? '' : 'none';
      btn.classList.toggle('active', m === activeChartMode);
    }

    currentSvgMarkup = renderDockingComparisonSvg(currentDataset, {
      chartMode: activeChartMode,
      width: 760,
    });
    if (svgStageEl) {
      svgStageEl.innerHTML = currentSvgMarkup;
    }

    const hasRows = currentDataset.rows.length > 0;
    if (btnCopy) btnCopy.disabled = !hasRows;
    if (btnSave) btnSave.disabled = !hasRows;
    if (btnSaveSvg) btnSaveSvg.disabled = !hasRows;
    if (btnSavePng) btnSavePng.disabled = !hasRows;

    return currentDataset;
  }

  async function saveBinary(filename, mime, bytes, filterName, ext) {
    if (typeof onSaveExportFile === 'function') {
      const res = await onSaveExportFile({ filename, mime, bytes, filterName, extensions: [ext] });
      if (res?.cancelled) {
        showStatus('Save cancelled.', 'warn');
      } else if (res?.saved) {
        showStatus(`Saved ${filename}`, 'ok');
      }
      return res;
    }
    const ok = triggerBrowserBlobDownload(filename, mime, bytes);
    if (ok) showStatus(`Downloaded ${filename}`, 'ok');
    return { saved: ok, cancelled: false, filename };
  }

  function open(preferredSource = null) {
    if (!modal) return;
    const snap = getSnapshotSafe();
    const avail = availabilityMap(snap);
    if (preferredSource && avail[preferredSource]) {
      activeSource = preferredSource;
    } else if (avail.batch && preferredSource === 'batch') {
      activeSource = 'batch';
    } else if (avail.multi && preferredSource === 'multi') {
      activeSource = 'multi';
    } else if (avail.single) {
      activeSource = 'single';
    } else if (avail.batch) {
      activeSource = 'batch';
    } else if (avail.multi) {
      activeSource = 'multi';
    }
    captionTouched = false;
    activeView = 'table';
    activeChartMode = activeSource === 'multi' ? 'heatmap' : 'bar';
    showStatus('');
    modal.style.display = 'flex';
    render();
  }

  function close() {
    if (modal) modal.style.display = 'none';
  }

  for (const btn of srcBtns) {
    btn.addEventListener('click', () => {
      if (btn.disabled) return;
      activeSource = btn.dataset.dtSource || 'single';
      captionTouched = false;
      activeChartMode = activeSource === 'multi' ? 'heatmap' : 'bar';
      showStatus('');
      render();
    });
  }

  for (const btn of viewBtns) {
    btn.addEventListener('click', () => {
      activeView = btn.dataset.dtView === 'chart' ? 'chart' : 'table';
      showStatus('');
      render();
    });
  }

  for (const btn of chartBtns) {
    btn.addEventListener('click', () => {
      if (btn.disabled) return;
      activeChartMode = btn.dataset.dtChart || 'bar';
      render();
    });
  }

  [formatSel, topNSel, triageFilterSel, pbValidOnlyChk, boldBestChk].filter(Boolean).forEach((el) => {
    el.addEventListener('change', () => {
      showStatus('');
      render();
    });
  });
  captionInp?.addEventListener('input', () => {
    captionTouched = true;
    render();
  });

  btnCopy?.addEventListener('click', async () => {
    if (!currentDataset?.rows?.length) return;
    const fmt = formatSel?.value || 'latex';
    try {
      if (
        fmt === 'word' &&
        typeof ClipboardItem !== 'undefined' &&
        navigator?.clipboard?.write
      ) {
        const htmlFrag = formatWordBooktabsHtml(currentDataset, {
          caption: captionInp?.value || currentDataset.caption,
          boldBest: Boolean(boldBestChk?.checked ?? true),
          standaloneDocument: false,
        });
        const plain = formatDelimitedTable(currentDataset, { delimiter: '\t' });
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/html': new Blob([htmlFrag], { type: 'text/html' }),
            'text/plain': new Blob([plain], { type: 'text/plain' }),
          }),
        ]);
        showStatus('Copied Word/Docs rich Booktabs table to clipboard (paste directly into Word!).', 'ok');
        return;
      }
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(currentFormattedText);
        showStatus(`Copied ${fmt.toUpperCase()} table to clipboard.`, 'ok');
        return;
      }
      showStatus('Clipboard API unavailable in this environment — use Save Table File.', 'warn');
    } catch (err) {
      showStatus(err?.message || 'Clipboard copy failed — use Save Table File.', 'warn');
    }
  });

  btnSave?.addEventListener('click', async () => {
    if (!currentDataset?.rows?.length) return;
    const fmt = formatSel?.value || 'latex';
    const meta =
      fmt === 'word'
        ? { ext: 'html', mime: 'text/html;charset=utf-8', filter: 'HTML Booktabs Table' }
        : fmt === 'markdown'
          ? { ext: 'md', mime: 'text/markdown;charset=utf-8', filter: 'Markdown Table' }
          : fmt === 'tsv'
            ? { ext: 'tsv', mime: 'text/tab-separated-values;charset=utf-8', filter: 'TSV Table' }
            : { ext: 'tex', mime: 'application/x-tex;charset=utf-8', filter: 'LaTeX Booktabs Table' };
    const snap = getSnapshotSafe();
    const base = `kite_${snap.complexId || 'docking'}_${activeSource}_table.${meta.ext}`;
    const bytes = new TextEncoder().encode(currentFormattedText);
    await saveBinary(base, meta.mime, bytes, meta.filter, meta.ext);
  });

  btnSaveSvg?.addEventListener('click', async () => {
    if (!currentSvgMarkup) return;
    const snap = getSnapshotSafe();
    const filename = `kite_${snap.complexId || 'docking'}_${activeSource}_${activeChartMode}.svg`;
    await saveBinary(filename, 'image/svg+xml;charset=utf-8', diagramSvgToBytes(currentSvgMarkup), 'SVG Vector Chart', 'svg');
  });

  btnSavePng?.addEventListener('click', async () => {
    if (!currentSvgMarkup) return;
    try {
      const rawPng = await svgMarkupToPngBytes(currentSvgMarkup, 3);
      const dpiPng = injectFigurePngDpi(rawPng, 300);
      const snap = getSnapshotSafe();
      const filename = `kite_${snap.complexId || 'docking'}_${activeSource}_${activeChartMode}_300dpi.png`;
      await saveBinary(filename, 'image/png', dpiPng, 'PNG Image (300 DPI)', 'png');
    } catch (err) {
      showStatus(err?.message || 'Failed to render 300 DPI PNG chart.', 'warn');
    }
  });

  btnClose?.addEventListener('click', close);
  btnDone?.addEventListener('click', close);
  modal?.addEventListener('click', (ev) => {
    if (ev.target === modal) close();
  });

  return {
    open,
    close,
    render,
    isOpen: () => Boolean(modal && modal.style.display !== 'none'),
    getCurrentDataset: () => currentDataset,
    getFormattedText: () => currentFormattedText,
  };
}
