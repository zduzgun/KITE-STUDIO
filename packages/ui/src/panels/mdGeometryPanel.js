// SPDX-License-Identifier: Apache-2.0
/**
 * Tab 4 MD Faz A Panels:
 *   1. Custom Distance / Angle / Dihedral (Collective Variable) Time-Series & Distribution Panel
 *   2. MD % Occupancy-Annotated 2D Pocket Interaction Diagram Panel
 */
import {
  DEFAULT_DIAGRAM_2D_THEME_ID,
  DIAGRAM_2D_THEME_LIST,
  diagramSvgToBytes,
  renderInteractionDiagram2dSvg,
  svgMarkupToPngBytes,
} from '../diagram2d.js';
import { buildMdOccupancyMap, renderMdGeometrySeriesSvg } from '../mdCharts.js';
import { resolveMdChartProvenanceTier, stampSvgProvenanceBanner } from '../mdAdvancedCharts.js';

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Parses a human-friendly atom spec string such as:
 *   "A:199:OG1, LIG:O1"
 *   "ZN:262:ZN, LIG:N1"
 *   "THR199:N; LIG:O2"
 *   "#42, #105"
 * into an array of `MdAtomSelector` objects understood by `kite-md`.
 */
export function parseAtomSpecString(raw) {
  const tokens = String(raw || '')
    .split(/[,;\n]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  const selectors = [];
  for (const tok of tokens) {
    if (/^#\d+$/.test(tok)) {
      selectors.push({ solute_index: parseInt(tok.slice(1), 10) });
      continue;
    }
    const parts = tok.split(':').map((p) => p.trim()).filter(Boolean);
    if (parts.length === 3) {
      const [p0, p1, p2] = parts;
      const seq = /^-?\d+$/.test(p1) ? parseInt(p1, 10) : null;
      if (p0.length === 1 && seq != null) {
        selectors.push({ chain: p0.toUpperCase(), res_seq: seq, atom_name: p2.toUpperCase() });
      } else if (seq != null) {
        selectors.push({ res_name: p0.toUpperCase(), res_seq: seq, atom_name: p2.toUpperCase() });
      } else {
        selectors.push({ chain: p0.toUpperCase(), res_name: p1.toUpperCase(), atom_name: p2.toUpperCase() });
      }
      continue;
    }
    if (parts.length === 2) {
      const [left, atom] = parts;
      const mResNum = /^([A-Za-z]{1,4})(-?\d+)$/.exec(left);
      if (mResNum) {
        selectors.push({
          res_name: mResNum[1].toUpperCase(),
          res_seq: parseInt(mResNum[2], 10),
          atom_name: atom.toUpperCase(),
        });
      } else if (/^-?\d+$/.test(left)) {
        selectors.push({ res_seq: parseInt(left, 10), atom_name: atom.toUpperCase() });
      } else {
        selectors.push({ res_name: left.toUpperCase(), atom_name: atom.toUpperCase() });
      }
    }
  }
  return selectors;
}

export function formatAtomSelectorsSpec(atoms = []) {
  return (Array.isArray(atoms) ? atoms : [])
    .map((a) => {
      if (a.res_name && a.res_seq != null && a.atom_name) {
        return `${a.res_name}:${a.res_seq}:${a.atom_name}`;
      }
      if (a.chain && a.res_seq != null && a.atom_name) {
        return `${a.chain}:${a.res_seq}:${a.atom_name}`;
      }
      if (a.res_name && a.atom_name) {
        return `${a.res_name}:${a.atom_name}`;
      }
      if (a.solute_index != null) {
        return `#${a.solute_index}`;
      }
      return '';
    })
    .filter(Boolean)
    .join(', ');
}

export function renderMdGeometryDockHtml() {
  return `
    <div class="kite-md-geo-shell" id="md-geo-shell">
      <div class="kite-md-geo-bar">
        <div class="kite-md-geo-presets" id="md-geo-presets" aria-label="Suggested geometry monitors"></div>
        <div class="kite-md-geo-form">
          <select id="md-geo-kind" class="kite-select-sm" aria-label="Geometry measurement kind">
            <option value="distance" selected>Distance (2)</option>
            <option value="angle">Angle (3)</option>
            <option value="dihedral">Dihedral (4)</option>
          </select>
          <input id="md-geo-atoms" class="kite-num-input mono kite-md-geo-input" type="text" placeholder="e.g. A:199:OG1, LIG:O1 or ZN:262:ZN, LIG:N1" aria-label="Atom selectors" />
          <button id="btn-md-geo-run" class="kite-btn primary sm" type="button" disabled>Compute</button>
          <button id="btn-md-geo-csv" class="kite-btn sm" type="button" disabled title="Export time-series CSV">CSV</button>
        </div>
      </div>
      <div class="kite-md-geo-chart" id="md-geo-chart-host"></div>
    </div>
  `;
}

export function renderMd2dOccupancyDockHtml() {
  const themeBtns = DIAGRAM_2D_THEME_LIST.map(
    (t) =>
      `<button type="button" class="kite-chip xs kite-md-d2-theme ${t.id === DEFAULT_DIAGRAM_2D_THEME_ID ? 'active' : ''}" data-md-d2-theme="${escapeHtml(t.id)}">${escapeHtml(t.label)}</button>`
  ).join('');
  return `
    <div class="kite-md-d2-shell" id="md-2d-occ-shell">
      <div class="kite-md-d2-bar">
        <div class="kite-md-d2-themes" id="md-2d-occ-themes">${themeBtns}</div>
        <div class="kite-md-d2-actions">
          <span class="kite-md-d2-meta mono" id="md-2d-occ-meta">Run Analytics to annotate MD % occupancy</span>
          <button id="btn-md-d2-refresh" class="kite-btn sm" type="button" disabled>Refresh Frame</button>
          <button id="btn-md-d2-svg" class="kite-btn sm" type="button" disabled>Save .svg</button>
          <button id="btn-md-d2-png" class="kite-btn sm primary" type="button" disabled>Save .png</button>
        </div>
      </div>
      <div class="kite-md-d2-host" id="md-2d-occ-host">
        <div class="kite-sb-empty">Open an MD trajectory with a ligand and click <strong>Refresh Frame</strong> to view the % MD Occupancy 2D Diagram.</div>
      </div>
    </div>
  `;
}

export function attachMdGeometryAnd2dPanels(
  mount,
  {
    onComputeGeometry,
    onSeekFrame,
    onRequest2dOccupancy,
    onFocusResidue,
    onDownloadArtifact,
  } = {}
) {
  const presetsEl = mount.querySelector('#md-geo-presets');
  const kindSel = mount.querySelector('#md-geo-kind');
  const atomsInput = mount.querySelector('#md-geo-atoms');
  const btnGeoRun = mount.querySelector('#btn-md-geo-run');
  const btnGeoCsv = mount.querySelector('#btn-md-geo-csv');
  const geoChartHost = mount.querySelector('#md-geo-chart-host');

  const d2ThemesEl = mount.querySelector('#md-2d-occ-themes');
  const d2MetaEl = mount.querySelector('#md-2d-occ-meta');
  const btnD2Refresh = mount.querySelector('#btn-md-d2-refresh');
  const btnD2Svg = mount.querySelector('#btn-md-d2-svg');
  const btnD2Png = mount.querySelector('#btn-md-d2-png');
  const d2Host = mount.querySelector('#md-2d-occ-host');

  let session = null;
  let mdReport = null;
  let geoReport = null;
  let activeFrame = 0;
  let activePresetId = null;
  let d2Diagram = null;
  let d2FrameMeta = null;
  let d2ThemeId = DEFAULT_DIAGRAM_2D_THEME_ID;
  let lastD2Svg = '';

  function renderPresets() {
    if (!presetsEl) return;
    const list = Array.isArray(session?.geometry_presets) ? session.geometry_presets : [];
    if (!list.length) {
      presetsEl.innerHTML = '<span class="kite-md-geo-hint">Enter 2 (dist), 3 (angle), or 4 (dihedral) atoms: <code>A:199:OG1, LIG:O1</code></span>';
      return;
    }
    presetsEl.innerHTML = list
      .map(
        (p) =>
          `<button type="button" class="kite-chip xs kite-md-geo-preset ${activePresetId === p.id ? 'active' : ''}" data-geo-preset="${escapeHtml(p.id)}" title="${escapeHtml(p.label)}">${escapeHtml(p.label.slice(0, 34))}</button>`
      )
      .join('');
    presetsEl.querySelectorAll('[data-geo-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pid = btn.getAttribute('data-geo-preset');
        const preset = list.find((item) => item.id === pid);
        if (!preset || !session?.session_id) return;
        activePresetId = preset.id;
        if (kindSel) kindSel.value = preset.kind;
        if (atomsInput) atomsInput.value = formatAtomSelectorsSpec(preset.atoms);
        renderPresets();
        onComputeGeometry?.({
          session_id: session.session_id,
          kind: preset.kind,
          atoms: preset.atoms,
          label: preset.label,
        });
      });
    });
  }

  function renderGeoChart() {
    if (!geoChartHost) return;
    geoChartHost.innerHTML = renderMdGeometrySeriesSvg(geoReport, { activeFrame });
    geoChartHost.querySelectorAll('[data-md-frame]').forEach((el) => {
      el.addEventListener('click', () => {
        const idx = Number(el.getAttribute('data-md-frame'));
        if (Number.isFinite(idx)) onSeekFrame?.(Math.max(0, Math.round(idx)));
      });
    });
    if (btnGeoCsv) btnGeoCsv.disabled = !geoReport?.points?.length;
    if (btnGeoRun) btnGeoRun.disabled = !session?.session_id;
  }

  function render2dDiagram() {
    if (!d2Host) return;
    if (btnD2Refresh) btnD2Refresh.disabled = !session?.session_id;
    if (!d2Diagram) {
      lastD2Svg = '';
      if (btnD2Svg) btnD2Svg.disabled = true;
      if (btnD2Png) btnD2Png.disabled = true;
      if (d2MetaEl) {
        d2MetaEl.textContent = session?.session_id
          ? 'Click Refresh Frame to render % MD Occupancy 2D Diagram'
          : 'Open an MD trajectory with a ligand';
      }
      d2Host.innerHTML =
        '<div class="kite-sb-empty">Open an MD trajectory with a ligand and click <strong>Refresh Frame</strong> to generate a % MD Occupancy 2D Diagram.</div>';
      return;
    }

    const occMap = buildMdOccupancyMap(mdReport);
    lastD2Svg = renderInteractionDiagram2dSvg(d2Diagram, {
      themeId: d2ThemeId,
      idPrefix: 'km2d',
      distanceMode: 'all',
      showBackboneRibbon: true,
      showWaterBridges: true,
      mdOccupancyMap: occMap,
    });
    d2Host.innerHTML = lastD2Svg;
    d2Host.querySelectorAll('.kite-d2-res-node[data-res-key]').forEach((node) => {
      node.addEventListener('click', () => {
        const chain = node.getAttribute('data-chain') || '';
        const resSeq = Number(node.getAttribute('data-res-seq'));
        const key = node.getAttribute('data-res-key') || '';
        if (chain && Number.isFinite(resSeq)) {
          onFocusResidue?.({ chain, res_seq: resSeq, key });
        }
      });
    });

    const fNum = Number(d2FrameMeta?.frameIndex ?? activeFrame) + 1;
    const occCount = occMap.size;
    if (d2MetaEl) {
      d2MetaEl.textContent = `Frame #${fNum} · ${occCount} MD residues annotated`;
    }
    if (btnD2Svg) btnD2Svg.disabled = false;
    if (btnD2Png) btnD2Png.disabled = false;
  }

  btnGeoRun?.addEventListener('click', () => {
    if (!session?.session_id) return;
    const kind = kindSel?.value || 'distance';
    const atoms = parseAtomSpecString(atomsInput?.value || '');
    const need = kind === 'dihedral' ? 4 : kind === 'angle' ? 3 : 2;
    if (atoms.length !== need) {
      geoChartHost.innerHTML = `<div class="kite-sb-empty">Enter exactly <strong>${need}</strong> comma-separated atom specs for <code>${escapeHtml(kind)}</code> (e.g. <code>A:199:OG1, LIG:O1</code>).</div>`;
      return;
    }
    activePresetId = null;
    renderPresets();
    onComputeGeometry?.({
      session_id: session.session_id,
      kind,
      atoms,
    });
  });

  btnGeoCsv?.addEventListener('click', async () => {
    if (!geoReport?.points?.length) return;
    const provTier = resolveMdChartProvenanceTier(session, mdReport);
    const lines = [];
    if (provTier !== 'LIVE') {
      lines.push(
        `# provenance_tier=${provTier}; note=Teaching/reference fixture - metrics computed live by Rust kite-md`
      );
    }
    lines.push(`frame_index,time_ps,${geoReport.kind}_${geoReport.unit === 'Å' ? 'angstrom' : 'deg'}`);
    for (const p of geoReport.points) {
      lines.push(`${p.frame_index},${Number(p.time_ps).toFixed(4)},${Number(p.value).toFixed(4)}`);
    }
    const stem = String(geoReport.label || geoReport.kind || 'md_geometry')
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '_')
      .slice(0, 42);
    await onDownloadArtifact?.({
      filename: `${stem}.csv`,
      mimeType: 'text/csv; charset=utf-8',
      bytes: new TextEncoder().encode(lines.join('\r\n') + '\r\n'),
      filterName: 'CSV Table',
      extensions: ['csv'],
    });
  });

  d2ThemesEl?.querySelectorAll('[data-md-d2-theme]').forEach((btn) => {
    btn.addEventListener('click', () => {
      d2ThemeId = btn.getAttribute('data-md-d2-theme') || DEFAULT_DIAGRAM_2D_THEME_ID;
      d2ThemesEl.querySelectorAll('[data-md-d2-theme]').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      render2dDiagram();
    });
  });

  btnD2Refresh?.addEventListener('click', () => onRequest2dOccupancy?.());

  btnD2Svg?.addEventListener('click', async () => {
    if (!d2Diagram) return;
    const occMap = buildMdOccupancyMap(mdReport);
    const provTier = resolveMdChartProvenanceTier(session, mdReport);
    const expSvg = stampSvgProvenanceBanner(
      renderInteractionDiagram2dSvg(d2Diagram, {
        themeId: d2ThemeId,
        idPrefix: 'km2d',
        distanceMode: 'all',
        isExport: true,
        mdOccupancyMap: occMap,
      }),
      provTier
    );
    const base = (session?.title || session?.session_id || 'md_complex').replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 32);
    await onDownloadArtifact?.({
      filename: `${base}_md_2d_occupancy.svg`,
      mimeType: 'image/svg+xml;charset=utf-8',
      bytes: diagramSvgToBytes(expSvg),
      filterName: 'SVG Vector Image',
      extensions: ['svg'],
    });
  });

  btnD2Png?.addEventListener('click', async () => {
    if (!d2Diagram) return;
    const occMap = buildMdOccupancyMap(mdReport);
    const provTier = resolveMdChartProvenanceTier(session, mdReport);
    const expSvg = stampSvgProvenanceBanner(
      renderInteractionDiagram2dSvg(d2Diagram, {
        themeId: d2ThemeId,
        idPrefix: 'km2d',
        distanceMode: 'all',
        isExport: true,
        mdOccupancyMap: occMap,
      }),
      provTier
    );
    const bytes = await svgMarkupToPngBytes(expSvg, 3);
    const base = (session?.title || session?.session_id || 'md_complex').replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 32);
    await onDownloadArtifact?.({
      filename: `${base}_md_2d_occupancy.png`,
      mimeType: 'image/png',
      bytes,
      filterName: 'PNG Image (300 DPI)',
      extensions: ['png'],
    });
  });

  renderGeoChart();

  return {
    setSession(summary) {
      session = summary || null;
      geoReport = null;
      d2Diagram = null;
      d2FrameMeta = null;
      activePresetId = null;
      if (atomsInput && session?.geometry_presets?.[0]) {
        atomsInput.value = formatAtomSelectorsSpec(session.geometry_presets[0].atoms);
        if (kindSel) kindSel.value = session.geometry_presets[0].kind;
      }
      renderPresets();
      renderGeoChart();
      render2dDiagram();
    },
    setMdReport(report) {
      mdReport = report || null;
      render2dDiagram();
    },
    setGeometryReport(report) {
      geoReport = report || null;
      renderGeoChart();
    },
    set2dOccupancyDiagram(diagram, meta = null) {
      d2Diagram = diagram || null;
      d2FrameMeta = meta;
      render2dDiagram();
    },
    setActiveFrame(idx, { rerender = true } = {}) {
      activeFrame = Math.max(0, Math.round(Number(idx) || 0));
      if (rerender && geoReport) renderGeoChart();
    },
    getGeometrySvg() {
      return renderMdGeometrySeriesSvg(geoReport, { activeFrame });
    },
    get2dOccupancySvg() {
      return lastD2Svg;
    },
  };
}
