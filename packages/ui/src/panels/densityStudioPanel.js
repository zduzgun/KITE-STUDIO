// SPDX-License-Identifier: Apache-2.0
// Tab 2: Analyze & 3D — Density Studio (X-Ray / Cryo-EM CCP4/MRC Map & Real-Space RSCC Judge)

function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function verdictStyle(verdict) {
  switch (String(verdict || '').toLowerCase()) {
    case 'excellent':
      return { bg: '#dcfce7', fg: '#15803d', border: '#86efac', label: 'Excellent' };
    case 'good':
      return { bg: '#dbeafe', fg: '#1d4ed8', border: '#93c5fd', label: 'Good' };
    case 'caution':
      return { bg: '#fef3c7', fg: '#b45309', border: '#fcd34d', label: 'Caution' };
    default:
      return { bg: '#fee2e2', fg: '#b91c1c', border: '#fca5a5', label: 'Poor' };
  }
}

function atomStatusColor(status) {
  switch (String(status || '').toLowerCase()) {
    case 'strong':
      return '#16a34a';
    case 'acceptable':
      return '#0b63ce';
    case 'weak':
      return '#d97706';
    case 'clash':
      return '#dc2626';
    default:
      return '#ef4444';
  }
}

export function renderDensityStudioCardHtml() {
  return `
    <details class="kite-card kite-discovery-card" id="density-studio-card" style="padding:10px 12px">
      <summary style="cursor:pointer;display:flex;align-items:center;justify-content:space-between;list-style:none;font-size:11.5px;font-weight:700;letter-spacing:0.04em;color:#16202e">
        <span>DENSITY STUDIO · X-RAY / CRYO-EM RSCC</span>
        <span class="kite-pill" id="density-status-badge">Ready</span>
      </summary>
      <div style="margin-top:8px;display:flex;flex-direction:column;gap:8px">
        <div class="kite-muted" style="font-size:11px;line-height:1.4">
          Zero-GPL ligand density judge: fetch PDBe <strong>2Fo−Fc / Fo−Fc</strong> maps or load local <code>.ccp4/.mrc</code>, validate <strong>RSCC / RSR &amp; Local Density Support</strong>, and compare docked poses.
        </div>

        <div style="display:grid;grid-template-columns:minmax(0,1fr) auto;gap:6px;align-items:center">
          <input id="density-pdb-input" type="text" maxlength="4" placeholder="PDB ID (auto)" style="height:28px;font-size:11.5px;padding:0 8px;border:1px solid #cbd5e1;border-radius:6px;background:#fff;text-transform:uppercase;min-width:0" />
          <button type="button" class="kite-btn kite-btn-primary" id="density-fetch-pdbe-btn" style="height:28px;font-size:11px;padding:0 10px;white-space:nowrap">Fetch PDBe Map</button>
        </div>
        <div style="display:flex;gap:6px;align-items:center">
          <button type="button" class="kite-btn" id="density-upload-btn" style="height:26px;font-size:11px;padding:0 10px;width:100%" title="Load local CCP4 or MRC2014 X-Ray / Cryo-EM map file">Load Local .ccp4 / .mrc Map…</button>
          <input id="density-file-input" type="file" accept=".ccp4,.mrc,.map" style="display:none" />
        </div>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:6px 8px">
          <label style="font-size:10.5px;color:#334155;display:flex;flex-direction:column;gap:2px">
            <span>2Fo−Fc Contour: <strong id="density-sigma-2fofc-val">1.0σ</strong></span>
            <input id="density-sigma-2fofc" type="range" min="0.5" max="3.0" step="0.1" value="1.0" />
          </label>
          <label style="font-size:10.5px;color:#334155;display:flex;flex-direction:column;gap:2px">
            <span>Fo−Fc Diff: <strong id="density-sigma-fofc-val">3.0σ</strong></span>
            <input id="density-sigma-fofc" type="range" min="2.0" max="5.0" step="0.2" value="3.0" />
          </label>
        </div>

        <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;font-size:11px">
          <select id="density-style-select" style="height:24px;font-size:11px;border:1px solid #cbd5e1;border-radius:5px;padding:0 6px;background:#fff">
            <option value="wireframe" selected>Coot Wireframe</option>
            <option value="surface">Translucent Surface</option>
          </select>
          <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer">
            <input type="checkbox" id="density-show-2fofc" checked /> <span style="color:#2563eb;font-weight:600">2Fo−Fc</span>
          </label>
          <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer">
            <input type="checkbox" id="density-show-fofc" checked /> <span style="color:#16a34a;font-weight:600">±Fo−Fc</span>
          </label>
          <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer">
            <input type="checkbox" id="density-show-peaks" checked /> <span>Peaks</span>
          </label>
          <button type="button" class="kite-btn" id="density-clear-3d-btn" style="height:24px;font-size:10.5px;padding:0 7px;margin-left:auto">Clear 3D</button>
        </div>

        <div id="density-results-body" style="display:flex;flex-direction:column;gap:6px"></div>
      </div>
    </details>
  `;
}

export function renderDensityReportHtml(report) {
  if (!report) return '';
  const vs = verdictStyle(report.verdict);
  const kpiHtml = `
    <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:4px">
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:5px 6px;text-align:center">
        <div style="font-size:9.5px;color:#64748b">RSCC</div>
        <div style="font-size:13px;font-weight:700;color:${vs.fg}">${Number(report.ligand_rscc ?? 0).toFixed(2)}</div>
      </div>
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:5px 6px;text-align:center">
        <div style="font-size:9.5px;color:#64748b">RSR</div>
        <div style="font-size:13px;font-weight:700;color:#1e293b">${Number(report.ligand_rsr ?? 0).toFixed(2)}</div>
      </div>
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:5px 6px;text-align:center">
        <div style="font-size:9.5px;color:#64748b">Mean σ</div>
        <div style="font-size:13px;font-weight:700;color:#0b63ce">${Number(report.mean_sigma_2fofc ?? 0).toFixed(2)}σ</div>
      </div>
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:5px 6px;text-align:center">
        <div style="font-size:9.5px;color:#64748b">Weak Atoms</div>
        <div style="font-size:13px;font-weight:700;color:${report.unsupported_atom_count > 0 ? '#dc2626' : '#16a34a'}">${report.unsupported_atom_count}/${report.total_heavy_atoms}</div>
      </div>
    </div>
    <div style="background:${vs.bg};border:1px solid ${vs.border};color:${vs.fg};border-radius:6px;padding:5px 8px;font-size:11px;line-height:1.35">
      <strong>${esc(vs.label)}</strong> · ${esc(report.verdict_summary)}
      <div style="font-size:10px;opacity:0.85;margin-top:2px">${esc(report.map_source)} · Grid ${report.grid_dims?.join('×')} · ${report.compute_ms} ms${report.has_diff_map ? ' · Fo−Fc loaded' : ''}</div>
    </div>
  `;

  const poses = Array.isArray(report.pose_scores) ? report.pose_scores : [];
  const poseTableHtml = poses.length > 1
    ? `
      <div style="font-size:10.5px;font-weight:700;color:#334155;margin-top:2px">POSE DENSITY COMPARISON (RSCC)</div>
      <div style="max-height:110px;overflow:auto;border:1px solid #e2e8f0;border-radius:6px">
        <table style="width:100%;border-collapse:collapse;font-size:10.5px">
          <thead><tr style="background:#f8fafc;color:#475569;text-align:left">
            <th style="padding:3px 6px">Pose</th><th style="padding:3px 6px">RSCC</th><th style="padding:3px 6px">Mean σ</th><th style="padding:3px 6px">Weak</th><th style="padding:3px 6px">Verdict</th>
          </tr></thead>
          <tbody>
            ${poses.map((p) => {
              const ps = verdictStyle(p.verdict);
              return `<tr style="border-top:1px solid #f1f5f9">
                <td style="padding:3px 6px;font-weight:600">${esc(p.label)}</td>
                <td style="padding:3px 6px;font-family:monospace;font-weight:700;color:${ps.fg}">${Number(p.rscc).toFixed(2)}</td>
                <td style="padding:3px 6px;font-family:monospace">${Number(p.mean_sigma_2fofc).toFixed(2)}σ</td>
                <td style="padding:3px 6px">${p.unsupported_atom_count}</td>
                <td style="padding:3px 6px"><span style="background:${ps.bg};color:${ps.fg};padding:1px 5px;border-radius:4px;font-size:9.5px">${esc(ps.label)}</span></td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
    `
    : '';

  const atoms = Array.isArray(report.atom_supports) ? report.atom_supports : [];
  const weakOrTopAtoms = [...atoms].sort((a, b) => a.sigma_2fofc - b.sigma_2fofc).slice(0, 10);
  const atomHtml = weakOrTopAtoms.length > 0
    ? `
      <div style="font-size:10.5px;font-weight:700;color:#334155;margin-top:2px">PER-ATOM SUPPORT (LOWEST σ FIRST)</div>
      <div style="max-height:115px;overflow:auto;border:1px solid #e2e8f0;border-radius:6px">
        <table style="width:100%;border-collapse:collapse;font-size:10.5px">
          <thead><tr style="background:#f8fafc;color:#475569;text-align:left">
            <th style="padding:3px 6px">Atom</th><th style="padding:3px 6px">2Fo−Fc</th><th style="padding:3px 6px">Fo−Fc</th><th style="padding:3px 6px" title="Local Density Support (heuristic proxy; pending EDIAscorer benchmark)">LDS</th><th style="padding:3px 6px">Status</th>
          </tr></thead>
          <tbody>
            ${weakOrTopAtoms.map((a) => `
              <tr style="border-top:1px solid #f1f5f9">
                <td style="padding:3px 6px;font-family:monospace;font-weight:600">${esc(a.atom_name)} (${esc(a.elem)})</td>
                <td style="padding:3px 6px;font-family:monospace">${Number(a.sigma_2fofc).toFixed(2)}σ</td>
                <td style="padding:3px 6px;font-family:monospace;color:${a.sigma_fofc <= -2.5 ? '#dc2626' : a.sigma_fofc >= 2.5 ? '#16a34a' : '#475569'}">${a.sigma_fofc >= 0 ? '+' : ''}${Number(a.sigma_fofc).toFixed(1)}σ</td>
                <td style="padding:3px 6px;font-family:monospace">${Number(a.edia_score).toFixed(2)}</td>
                <td style="padding:3px 6px;color:${atomStatusColor(a.status)};font-weight:600">${esc(a.status)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `
    : '';

  const peaks = Array.isArray(report.diff_peaks) ? report.diff_peaks : [];
  const peaksHtml = peaks.length > 0
    ? `
      <div style="font-size:10.5px;font-weight:700;color:#334155;margin-top:2px">Fo−Fc DIFFERENCE PEAKS (${peaks.length})</div>
      <div style="display:flex;flex-wrap:wrap;gap:4px">
        ${peaks.slice(0, 6).map((pk) => {
          const isNeg = pk.kind === 'negative_clash';
          return `<span style="font-size:10px;padding:2px 6px;border-radius:4px;border:1px solid ${isNeg ? '#fca5a5' : '#86efac'};background:${isNeg ? '#fef2f2' : '#f0fdf4'};color:${isNeg ? '#b91c1c' : '#15803d'}">
            ${pk.sigma >= 0 ? '+' : ''}${Number(pk.sigma).toFixed(1)}σ near ${esc(pk.nearest_label)} (${Number(pk.distance_angstrom).toFixed(1)} Å)
          </span>`;
        }).join('')}
      </div>
    `
    : '';

  return kpiHtml + poseTableHtml + atomHtml + peaksHtml;
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunks = [];
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    chunks.push(String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize)));
  }
  return btoa(chunks.join(''));
}

export function createDensityStudioController({
  rootEl,
  getComplexId,
  getCandidatePoses,
  onLoadDensityMap,
  onRecontourDensityMap,
  onToggleDensityOverlay,
  onToast,
}) {
  const badgeEl = rootEl.querySelector('#density-status-badge');
  const pdbInput = rootEl.querySelector('#density-pdb-input');
  const fetchBtn = rootEl.querySelector('#density-fetch-pdbe-btn');
  const uploadBtn = rootEl.querySelector('#density-upload-btn');
  const fileInput = rootEl.querySelector('#density-file-input');
  const sigma2Slider = rootEl.querySelector('#density-sigma-2fofc');
  const sigma2Val = rootEl.querySelector('#density-sigma-2fofc-val');
  const sigmaDiffSlider = rootEl.querySelector('#density-sigma-fofc');
  const sigmaDiffVal = rootEl.querySelector('#density-sigma-fofc-val');
  const styleSelect = rootEl.querySelector('#density-style-select');
  const show2fofcCb = rootEl.querySelector('#density-show-2fofc');
  const showFofcCb = rootEl.querySelector('#density-show-fofc');
  const showPeaksCb = rootEl.querySelector('#density-show-peaks');
  const clearBtn = rootEl.querySelector('#density-clear-3d-btn');
  const resultsEl = rootEl.querySelector('#density-results-body');

  let lastReport = null;
  let recontourTimer = null;

  function overlayOpts() {
    return {
      style: styleSelect?.value || 'wireframe',
      show2fofc: Boolean(show2fofcCb?.checked ?? true),
      showFofc: Boolean(showFofcCb?.checked ?? true),
      showPeaks: Boolean(showPeaksCb?.checked ?? true),
    };
  }

  function applyReport(report) {
    lastReport = report;
    if (!report) {
      if (badgeEl) badgeEl.textContent = 'Ready';
      if (resultsEl) resultsEl.innerHTML = '';
      return;
    }
    const vs = verdictStyle(report.verdict);
    if (badgeEl) {
      badgeEl.textContent = `RSCC ${Number(report.ligand_rscc ?? 0).toFixed(2)} · ${vs.label}`;
    }
    if (resultsEl) {
      resultsEl.innerHTML = renderDensityReportHtml(report);
    }
    onToggleDensityOverlay?.(report, overlayOpts());
  }

  async function runLoad(extra) {
    const complexId = getComplexId?.();
    if (!complexId) {
      onToast?.('Load a protein structure before opening Density Studio.', 'warn');
      return;
    }
    if (badgeEl) badgeEl.textContent = 'Loading map…';
    if (fetchBtn) fetchBtn.disabled = true;
    try {
      const candidatePoses = typeof getCandidatePoses === 'function' ? getCandidatePoses() : [];
      const report = await onLoadDensityMap({
        complex_id: complexId,
        sigma_2fofc: Number(sigma2Slider?.value ?? 1.0),
        sigma_fofc: Number(sigmaDiffSlider?.value ?? 3.0),
        pocket_radius_angstrom: 5.5,
        candidate_poses: candidatePoses,
        ...extra,
      });
      applyReport(report);
      onToast?.(`Density Studio: RSCC ${Number(report.ligand_rscc ?? 0).toFixed(2)} (${report.verdict}) in ${report.compute_ms} ms.`, 'info');
    } catch (err) {
      if (badgeEl) badgeEl.textContent = 'Error';
      if (resultsEl) {
        resultsEl.innerHTML = `<div style="color:#b91c1c;background:#fef2f2;border:1px solid #fecaca;border-radius:6px;padding:6px 8px;font-size:11px">${esc(err?.message || String(err))}</div>`;
      }
      onToast?.(`Density Studio failed: ${err?.message || err}`, 'error');
    } finally {
      if (fetchBtn) fetchBtn.disabled = false;
    }
  }

  function scheduleRecontour() {
    if (!lastReport?.map_key || typeof onRecontourDensityMap !== 'function') return;
    if (recontourTimer) clearTimeout(recontourTimer);
    recontourTimer = setTimeout(async () => {
      try {
        const candidatePoses = typeof getCandidatePoses === 'function' ? getCandidatePoses() : [];
        const report = await onRecontourDensityMap({
          complex_id: getComplexId?.() || lastReport.complex_id,
          map_key: lastReport.map_key,
          sigma_2fofc: Number(sigma2Slider?.value ?? 1.0),
          sigma_fofc: Number(sigmaDiffSlider?.value ?? 3.0),
          pocket_radius_angstrom: 5.5,
          candidate_poses: candidatePoses,
        });
        applyReport(report);
      } catch (err) {
        onToast?.(`Contour update failed: ${err?.message || err}`, 'warn');
      }
    }, 90);
  }

  fetchBtn?.addEventListener('click', () => {
    const manualPdb = String(pdbInput?.value || '').trim().toUpperCase();
    void runLoad({
      source_kind: 'pdbe_auto',
      pdb_id: manualPdb.length === 4 ? manualPdb : null,
    });
  });

  uploadBtn?.addEventListener('click', () => fileInput?.click());
  fileInput?.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const b64 = arrayBufferToBase64(buf);
      await runLoad({
        source_kind: 'local_ccp4',
        map_base64: b64,
      });
    } catch (err) {
      onToast?.(`Failed to read map file: ${err?.message || err}`, 'error');
    } finally {
      fileInput.value = '';
    }
  });

  sigma2Slider?.addEventListener('input', () => {
    if (sigma2Val) sigma2Val.textContent = `${Number(sigma2Slider.value).toFixed(1)}σ`;
    scheduleRecontour();
  });

  sigmaDiffSlider?.addEventListener('input', () => {
    if (sigmaDiffVal) sigmaDiffVal.textContent = `${Number(sigmaDiffSlider.value).toFixed(1)}σ`;
    scheduleRecontour();
  });

  for (const el of [styleSelect, show2fofcCb, showFofcCb, showPeaksCb]) {
    el?.addEventListener('change', () => {
      if (lastReport) onToggleDensityOverlay?.(lastReport, overlayOpts());
    });
  }

  clearBtn?.addEventListener('click', () => {
    onToggleDensityOverlay?.(null, overlayOpts());
    if (badgeEl) badgeEl.textContent = 'Hidden';
  });

  return {
    reset() {
      lastReport = null;
      if (badgeEl) badgeEl.textContent = 'Ready';
      if (resultsEl) resultsEl.innerHTML = '';
      if (pdbInput) pdbInput.value = '';
    },
    getLastReport() {
      return lastReport;
    },
  };
}
