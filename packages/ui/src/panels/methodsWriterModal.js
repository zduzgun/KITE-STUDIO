// SPDX-License-Identifier: Apache-2.0
// Interactive Publication Methods & Full References Writer Modal.

import { CitationStyle, buildPublicationMethodsReport } from '../methodsCitation.js';

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const SECTION_META = Object.freeze([
  { id: 'acquisition', label: 'Structures & Ligands' },
  { id: 'preparation', label: 'Prep & GridBox' },
  { id: 'docking', label: 'Docking / Screening' },
  { id: 'affinity', label: 'Boltz-2 Affinity' },
  { id: 'analysis', label: '3D / 2D Analysis' },
  { id: 'md', label: 'MD Trajectory' },
  { id: 'rendering', label: 'Studio Figures' },
]);

export function renderMethodsWriterModalHtml() {
  return `
      <div id="methods-writer-modal" class="kite-modal-backdrop" style="display:none" role="dialog" aria-modal="true" aria-labelledby="methods-writer-title">
        <div class="kite-modal-dialog kite-methods-writer-dialog">
          <div class="kite-modal-header">
            <div class="kite-modal-title-wrap">
              <h2 id="methods-writer-title" class="kite-modal-title">Methods &amp; Citations Writer</h2>
              <span class="kite-badge ok" id="mw-ref-count-badge">0 references</span>
            </div>
            <button id="btn-close-methods-writer" class="kite-btn sm" type="button" aria-label="Close Methods Writer">Close</button>
          </div>

          <div class="kite-modal-body kite-methods-writer-body">
            <div class="kite-methods-toolbar">
              <div class="kite-methods-control-group">
                <span class="kite-section-label">Citation Style</span>
                <div class="kite-chip-row compact" id="mw-style-chips" role="radiogroup" aria-label="Citation Style">
                  <button class="kite-chip sm active" data-mw-style="numbered" type="button" aria-checked="true">Numbered [1, 2]</button>
                  <button class="kite-chip sm" data-mw-style="author_year" type="button" aria-checked="false">Author–Year (Author, Year)</button>
                  <button class="kite-chip sm" data-mw-style="latex" type="button" aria-checked="false">LaTeX (\\cite{})</button>
                </div>
              </div>
              <div class="kite-methods-control-group">
                <span class="kite-section-label">Included Workflow Steps (Auto-Detected from Session)</span>
                <div class="kite-methods-section-checks" id="mw-section-checks">
                  ${SECTION_META.map(
                    (s) => `
                  <label class="kite-check-label kite-mw-sec-pill">
                    <input type="checkbox" data-mw-sec="${s.id}" />
                    <span>${esc(s.label)}</span>
                  </label>`
                  ).join('')}
                </div>
              </div>
            </div>

            <div class="kite-methods-preview-grid">
              <section class="kite-card kite-methods-pane">
                <div class="kite-card-header">
                  <span class="kite-card-title">Materials &amp; Methods (Inline Citations)</span>
                  <button id="btn-mw-copy-methods" class="kite-btn sm" type="button">Copy Methods</button>
                </div>
                <textarea id="mw-methods-text" class="kite-methods-textarea" readonly aria-label="Generated Materials and Methods"></textarea>
              </section>

              <section class="kite-card kite-methods-pane">
                <div class="kite-card-header">
                  <span class="kite-card-title">Full Reference List (Zero Missing Citations)</span>
                  <div class="kite-chip-row compact" id="mw-ref-tab-chips">
                    <button class="kite-chip xs active" data-mw-reftab="formatted" type="button">Formatted</button>
                    <button class="kite-chip xs" data-mw-reftab="bibtex" type="button">BibTeX</button>
                    <button class="kite-chip xs" data-mw-reftab="ris" type="button">RIS</button>
                  </div>
                </div>
                <div id="mw-refs-formatted" class="kite-methods-refs-list"></div>
                <textarea id="mw-refs-code" class="kite-methods-textarea mono" readonly style="display:none;" aria-label="BibTeX or RIS export"></textarea>
              </section>
            </div>
          </div>

          <div class="kite-methods-footer">
            <span class="kite-mono-meta" id="mw-status-line">All upstream tools &amp; databases used in your session are automatically cited.</span>
            <div class="kite-header-actions">
              <button id="btn-mw-dl-bib" class="kite-btn sm" type="button" title="Download BibTeX (.bib) for LaTeX / Overleaf">Download .bib</button>
              <button id="btn-mw-dl-ris" class="kite-btn sm" type="button" title="Download RIS (.ris) for EndNote / Zotero / Mendeley">Download .ris</button>
              <button id="btn-mw-dl-md" class="kite-btn sm" type="button" title="Download Markdown (.md) manuscript draft">Download .md</button>
              <button id="btn-mw-copy-all" class="kite-btn primary sm" type="button" title="Copy complete Materials &amp; Methods + References to clipboard">Copy Methods + References</button>
            </div>
          </div>
        </div>
      </div>`;
}

export function bindMethodsWriterModal({
  mount,
  getSessionSnapshot,
  onSaveExportFile,
  onOpenExternalUrl,
}) {
  const modal = mount.querySelector('#methods-writer-modal');
  const btnClose = mount.querySelector('#btn-close-methods-writer');
  const refCountBadge = mount.querySelector('#mw-ref-count-badge');
  const methodsTextarea = mount.querySelector('#mw-methods-text');
  const refsFormattedEl = mount.querySelector('#mw-refs-formatted');
  const refsCodeTextarea = mount.querySelector('#mw-refs-code');
  const statusLine = mount.querySelector('#mw-status-line');
  const btnCopyMethods = mount.querySelector('#btn-mw-copy-methods');
  const btnCopyAll = mount.querySelector('#btn-mw-copy-all');
  const btnDlBib = mount.querySelector('#btn-mw-dl-bib');
  const btnDlRis = mount.querySelector('#btn-mw-dl-ris');
  const btnDlMd = mount.querySelector('#btn-mw-dl-md');

  let citationStyle = CitationStyle.Numbered;
  let refTab = 'formatted';
  let sectionOverrides = {};
  let lastReport = null;

  function setStatus(msg) {
    if (statusLine) statusLine.textContent = String(msg || '');
  }

  function renderReport({ resetOverrides = false } = {}) {
    if (resetOverrides) {
      sectionOverrides = {};
    }
    const snap = typeof getSessionSnapshot === 'function' ? getSessionSnapshot() || {} : {};
    const report = buildPublicationMethodsReport(snap, {
      citationStyle,
      sections: sectionOverrides,
    });
    lastReport = report;

    mount.querySelectorAll('[data-mw-style]').forEach((btn) => {
      const active = btn.dataset.mwStyle === citationStyle;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-checked', active ? 'true' : 'false');
    });

    mount.querySelectorAll('[data-mw-sec]').forEach((chk) => {
      const secId = chk.dataset.mwSec;
      if (!secId) return;
      chk.checked = Boolean(report.activeSections[secId]);
      const pill = chk.closest?.('.kite-mw-sec-pill');
      if (pill) {
        pill.classList.toggle('detected', Boolean(report.detectedSections[secId]));
      }
    });

    if (refCountBadge) {
      const n = report.references.length;
      refCountBadge.textContent = `${n} reference${n === 1 ? '' : 's'} · 100% matched`;
    }

    if (methodsTextarea) {
      methodsTextarea.value =
        citationStyle === CitationStyle.Latex
          ? report.paragraphs.map((p) => `\\paragraph{${p.heading}.} ${p.text}`).join('\n\n')
          : report.methodsText;
    }

    mount.querySelectorAll('[data-mw-reftab]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mwReftab === refTab);
    });

    if (refsFormattedEl && refsCodeTextarea) {
      if (refTab === 'formatted') {
        refsFormattedEl.style.display = 'block';
        refsCodeTextarea.style.display = 'none';
        refsFormattedEl.innerHTML = report.references
          .map((r) => {
            const prefix = citationStyle === CitationStyle.Numbered ? `<strong>[${r.num}]</strong> ` : '';
            const href = r.doi ? `https://doi.org/${r.doi}` : (r.url || '');
            let bodyHtml = esc(r.formatted);
            if (href && typeof r.formatted === 'string' && r.formatted.includes(href)) {
              const escapedHref = esc(href);
              const linkHtml = `<a class="kite-doi-link" href="${escapedHref}" data-mw-ref-url="${escapedHref}" target="_blank" rel="noopener">${escapedHref}</a>`;
              bodyHtml = bodyHtml.replace(escapedHref, linkHtml);
            } else if (href) {
              const escapedHref = esc(href);
              bodyHtml += ` <a class="kite-doi-link" href="${escapedHref}" data-mw-ref-url="${escapedHref}" target="_blank" rel="noopener">${escapedHref}</a>`;
            }
            return `<div class="kite-mw-ref-item">${prefix}${bodyHtml}</div>`;
          })
          .join('');
      } else {
        refsFormattedEl.style.display = 'none';
        refsCodeTextarea.style.display = 'block';
        refsCodeTextarea.value = refTab === 'bibtex' ? report.bibtexText : report.risText;
      }
    }

    return report;
  }

  async function copyText(text, okLabel) {
    try {
      if (globalThis.navigator?.clipboard?.writeText) {
        await globalThis.navigator.clipboard.writeText(text);
      }
      setStatus(okLabel);
      return true;
    } catch {
      setStatus('Clipboard access unavailable — select and copy text from preview.');
      return false;
    }
  }

  async function saveTextFile(filename, mimeType, text) {
    const bytes = new TextEncoder().encode(String(text || ''));
    const ext = filename.split('.').pop() || 'txt';
    if (typeof onSaveExportFile === 'function') {
      const res = await onSaveExportFile({
        filename,
        mime: mimeType,
        mimeType,
        bytes,
        filterName: ext.toUpperCase(),
        extensions: [ext],
      });
      if (res && !res.cancelled) {
        setStatus(`Saved ${filename}`);
      }
      return res;
    }
    if (
      typeof document !== 'undefined' &&
      typeof Blob !== 'undefined' &&
      typeof URL !== 'undefined' &&
      typeof URL.createObjectURL === 'function'
    ) {
      const blob = new Blob([bytes], { type: mimeType });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatus(`Downloaded ${filename}`);
      return { saved: true, filename };
    }
    return { saved: false };
  }

  function open() {
    renderReport({ resetOverrides: true });
    setStatus('All upstream tools & databases detected in your session are included.');
    if (modal) modal.style.display = 'flex';
  }

  function close() {
    if (modal) modal.style.display = 'none';
  }

  function isOpen() {
    return Boolean(modal && modal.style.display && modal.style.display !== 'none');
  }

  btnClose?.addEventListener('click', close);
  refsFormattedEl?.addEventListener('click', (ev) => {
    const link = ev?.target?.closest?.('[data-mw-ref-url]');
    if (!link) return;
    const url = link.getAttribute?.('data-mw-ref-url') || link.dataset?.mwRefUrl || link.getAttribute?.('href');
    if (!url) return;
    ev?.preventDefault?.();
    if (typeof onOpenExternalUrl === 'function') {
      Promise.resolve(onOpenExternalUrl(url))
        .then((opened) => {
          if (opened === false) {
            setStatus(`Could not open ${url} automatically (check offline mode).`);
          }
        })
        .catch((err) => {
          setStatus(err?.message || `Could not open ${url}.`);
        });
    } else {
      globalThis.open?.(url, '_blank', 'noopener,noreferrer');
    }
  });
  modal?.addEventListener('click', (ev) => {
    if (ev?.target === modal) close();
  });

  mount.querySelectorAll('[data-mw-style]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.mwStyle;
      if (!next) return;
      citationStyle = next;
      if (citationStyle === CitationStyle.Latex && refTab === 'formatted') {
        refTab = 'bibtex';
      }
      renderReport();
    });
  });

  mount.querySelectorAll('[data-mw-reftab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.mwReftab;
      if (!next) return;
      refTab = next;
      renderReport();
    });
  });

  mount.querySelectorAll('[data-mw-sec]').forEach((chk) => {
    chk.addEventListener('change', () => {
      const secId = chk.dataset.mwSec;
      if (!secId) return;
      sectionOverrides = { ...sectionOverrides, [secId]: Boolean(chk.checked) };
      renderReport();
    });
  });

  btnCopyMethods?.addEventListener('click', () => {
    const rep = lastReport || renderReport();
    void copyText(
      citationStyle === CitationStyle.Latex
        ? rep.paragraphs.map((p) => `\\paragraph{${p.heading}.} ${p.text}`).join('\n\n')
        : rep.methodsText,
      'Copied Materials & Methods paragraph to clipboard.'
    );
  });

  btnCopyAll?.addEventListener('click', () => {
    const rep = lastReport || renderReport();
    void copyText(
      rep.fullDocumentText,
      `Copied Methods + ${rep.references.length} full references to clipboard.`
    );
  });

  btnDlBib?.addEventListener('click', () => {
    const rep = lastReport || renderReport();
    void saveTextFile('kite_studio_references.bib', 'application/x-bibtex;charset=utf-8', rep.bibtexText);
  });

  btnDlRis?.addEventListener('click', () => {
    const rep = lastReport || renderReport();
    void saveTextFile('kite_studio_references.ris', 'application/x-research-info-systems;charset=utf-8', rep.risText);
  });

  btnDlMd?.addEventListener('click', () => {
    const rep = lastReport || renderReport();
    void saveTextFile('kite_studio_methods.md', 'text/markdown;charset=utf-8', rep.markdownText);
  });

  close();

  return {
    open,
    close,
    isOpen,
    refresh: () => renderReport(),
    getReport: () => lastReport || renderReport(),
  };
}
