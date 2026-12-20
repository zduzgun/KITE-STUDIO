// SPDX-License-Identifier: Apache-2.0
// Tab 2: Analyze & 3D — Density Studio (X-Ray / Cryo-EM CCP4/MRC Map & Real-Space RSCC Judge)

function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Unified decimal half-away-from-zero 2-decimal formatter matching Rust `density::format_density_2dp` (`KS-86`).
 * Prevents IEEE-754 `f32`/`f64` boundary mismatches (e.g., `0.155` -> `"0.16"` in both summary & KPI/tables).
 * Returns `"N/A"` for `null`, `undefined`, empty string, or non-finite values (`KS-83`, `KS-84`).
 */
export function formatDensity2dp(value) {
  if (value === null || value === undefined || value === '') return 'N/A';
  const n = Number(value);
  if (!Number.isFinite(n)) return 'N/A';
  const scaled = Math.floor(Math.abs(n) * 100 + 0.5 + 1e-5);
  if (scaled === 0) return '0.00';
  const whole = Math.floor(scaled / 100);
  const frac = String(scaled % 100).padStart(2, '0');
  return `${n < 0 ? '-' : ''}${whole}.${frac}`;
}

export function formatDensity1dp(value) {
  if (value === null || value === undefined || value === '') return 'N/A';
  const n = Number(value);
  if (!Number.isFinite(n)) return 'N/A';
  const scaled = Math.floor(Math.abs(n) * 10 + 0.5 + 1e-5);
  if (scaled === 0) return '0.0';
  const whole = Math.floor(scaled / 10);
  const frac = String(scaled % 10);
  return `${n < 0 ? '-' : ''}${whole}.${frac}`;
}

function formatSigma2dp(value) {
  const s = formatDensity2dp(value);
  return s === 'N/A' ? 'N/A' : `${s}σ`;
}

function formatSignedSigma1dp(value) {
  if (value === null || value === undefined || value === '') return 'N/A';
  const n = Number(value);
  if (!Number.isFinite(n)) return 'N/A';
  const s = formatDensity1dp(n);
  if (s === '0.0') return '+0.0σ';
  return `${n > 0 ? '+' : ''}${s}σ`;
}

function verdictStyle(verdict) {
  switch (String(verdict || '').toLowerCase()) {
    case 'excellent':
      return { bg: '#dcfce7', fg: '#15803d', border: '#86efac', label: 'Excellent' };
    case 'good':
      return { bg: '#dbeafe', fg: '#1d4ed8', border: '#93c5fd', label: 'Good' };
    case 'caution':
      return { bg: '#fef3c7', fg: '#b45309', border: '#fcd34d', label: 'Caution' };
    case 'unscorable':
      return { bg: '#f1f5f9', fg: '#475569', border: '#cbd5e1', label: 'Unscorable' };
    case 'not_applicable':
      return { bg: '#f1f5f9', fg: '#475569', border: '#cbd5e1', label: 'Not Applicable' };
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
    case 'out_of_bounds':
    case 'unscorable':
      return '#64748b';
    default:
      return '#ef4444';
  }
}

function contourHasGeometry(mesh) {
  if (!mesh || typeof mesh !== 'object') return false;
  return (
    (Array.isArray(mesh.edge_coords) && mesh.edge_coords.length > 0) ||
    (Array.isArray(mesh.vertices) && mesh.vertices.length > 0) ||
    (Number(mesh.vertex_count ?? 0) > 0)
  );
}

function reportLayerAvailability(report) {
  if (!report) {
    return { has2fofc: false, hasFofc: false, hasPeaks: false, peakCount: 0, hasDiffMap: false };
  }
  const primaryMesh = report.contour_2fofc !== undefined ? report.contour_2fofc : report.mesh_2fofc;
  const has2fofc = primaryMesh === undefined ? true : contourHasGeometry(primaryMesh);
  const hasDiffMap = Boolean(report.has_diff_map);
  const hasFofc =
    hasDiffMap &&
    (contourHasGeometry(report.contour_fofc_pos || report.mesh_fofc_pos) ||
      contourHasGeometry(report.contour_fofc_neg || report.mesh_fofc_neg));
  const peakCount = Array.isArray(report.diff_peaks) ? report.diff_peaks.length : 0;
  return { has2fofc, hasFofc, hasPeaks: peakCount > 0, peakCount, hasDiffMap };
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
          <label id="density-show-2fofc-label" style="display:inline-flex;align-items:center;gap:4px;cursor:pointer">
            <input type="checkbox" id="density-show-2fofc" checked /> <span style="color:#2563eb;font-weight:600">2Fo−Fc</span>
          </label>
          <label id="density-show-fofc-label" style="display:inline-flex;align-items:center;gap:4px;cursor:pointer">
            <input type="checkbox" id="density-show-fofc" checked /> <span id="density-show-fofc-text" style="color:#16a34a;font-weight:600">±Fo−Fc</span>
          </label>
          <label id="density-show-peaks-label" style="display:inline-flex;align-items:center;gap:4px;cursor:pointer">
            <input type="checkbox" id="density-show-peaks" checked /> <span id="density-show-peaks-text">Peaks</span>
          </label>
          <button type="button" class="kite-btn" id="density-clear-3d-btn" disabled aria-pressed="false" style="height:24px;font-size:10.5px;padding:0 7px;margin-left:auto">Hide 3D</button>
        </div>

        <div id="density-recontour-warning" role="alert" aria-live="polite" style="display:none;color:#b45309;background:#fffbeb;border:1px solid #fcd34d;border-radius:6px;padding:6px 8px;font-size:10.5px;line-height:1.35"></div>
        <div id="density-results-body" style="display:flex;flex-direction:column;gap:6px"></div>
      </div>
    </details>
  `;
}

export function renderDensityReportHtml(report) {
  if (!report) return '';
  const vs = verdictStyle(report.verdict);
  const scoringStatus = String(report.scoring_status || 'scored').toLowerCase();
  const isScored = scoringStatus === 'scored';
  const targetLabel =
    String(report.target_label || '').trim() ||
    (Array.isArray(report.pose_scores) && report.pose_scores[0]?.label) ||
    (scoringStatus === 'not_applicable' ? 'Apo Receptor (No Ligand)' : 'Active Target');

  const rsccText = isScored ? formatDensity2dp(report.ligand_rscc) : 'N/A';
  const rsrText = isScored ? formatDensity2dp(report.ligand_rsr) : 'N/A';
  const meanSigmaText = isScored ? formatSigma2dp(report.mean_sigma_2fofc) : 'N/A';
  const hasWeakCount =
    isScored &&
    report.unsupported_atom_count !== null &&
    report.unsupported_atom_count !== undefined &&
    Number(report.total_heavy_atoms ?? 0) > 0;
  const weakAtomsText = hasWeakCount
    ? `${report.unsupported_atom_count}/${report.total_heavy_atoms}`
    : 'N/A';
  const weakAtomsColor = !hasWeakCount
    ? '#475569'
    : Number(report.unsupported_atom_count) > 0
      ? '#dc2626'
      : '#16a34a';

  const coveredAtoms = report.covered_atom_count;
  const validSamples = report.valid_sample_count;
  const totalHeavy = Number(report.total_heavy_atoms ?? 0);
  const coverageLine =
    totalHeavy > 0 && coveredAtoms !== undefined && validSamples !== undefined
      ? ` · Coverage ${coveredAtoms}/${totalHeavy} atoms (${validSamples} samples)`
      : '';
  const extraScoringMsg =
    report.scoring_message && String(report.scoring_message).trim() !== String(report.verdict_summary || '').trim()
      ? `<div style="font-size:10px;opacity:0.9;margin-top:2px">${esc(report.scoring_message)}</div>`
      : '';

  const kpiHtml = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;background:#f1f5f9;border:1px solid #cbd5e1;border-radius:6px;padding:4px 8px;font-size:10.5px;color:#1e293b">
      <span id="density-target-label"><strong>Target:</strong> ${esc(targetLabel)}</span>
      <span style="font-family:monospace;color:#475569">${formatDensity1dp(report.sigma_2fofc ?? 1.0)}σ</span>
    </div>
    <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:4px">
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:5px 6px;text-align:center">
        <div style="font-size:9.5px;color:#64748b">RSCC</div>
        <div style="font-size:13px;font-weight:700;color:${vs.fg}">${rsccText}</div>
      </div>
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:5px 6px;text-align:center">
        <div style="font-size:9.5px;color:#64748b">RSR</div>
        <div style="font-size:13px;font-weight:700;color:#1e293b">${rsrText}</div>
      </div>
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:5px 6px;text-align:center">
        <div style="font-size:9.5px;color:#64748b">Mean σ</div>
        <div style="font-size:13px;font-weight:700;color:${isScored ? '#0b63ce' : '#475569'}">${meanSigmaText}</div>
      </div>
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:5px 6px;text-align:center">
        <div style="font-size:9.5px;color:#64748b">Weak Atoms</div>
        <div style="font-size:13px;font-weight:700;color:${weakAtomsColor}">${weakAtomsText}</div>
      </div>
    </div>
    <div style="background:${vs.bg};border:1px solid ${vs.border};color:${vs.fg};border-radius:6px;padding:5px 8px;font-size:11px;line-height:1.35">
      <strong>${esc(vs.label)}</strong> · ${esc(report.verdict_summary)}
      ${extraScoringMsg}
      <div style="font-size:10px;opacity:0.85;margin-top:2px">${esc(report.map_source)} · Grid ${report.grid_dims?.join('×')} · ${report.compute_ms} ms${report.has_diff_map ? ' · Fo−Fc loaded' : ''}${coverageLine}</div>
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
              const pScored = String(p.scoring_status || 'scored').toLowerCase() === 'scored';
              const pWeak =
                pScored && p.unsupported_atom_count !== null && p.unsupported_atom_count !== undefined
                  ? String(p.unsupported_atom_count)
                  : 'N/A';
              return `<tr style="border-top:1px solid #f1f5f9">
                <td style="padding:3px 6px;font-weight:600">${esc(p.label)}</td>
                <td style="padding:3px 6px;font-family:monospace;font-weight:700;color:${ps.fg}">${pScored ? formatDensity2dp(p.rscc) : 'N/A'}</td>
                <td style="padding:3px 6px;font-family:monospace">${pScored ? formatSigma2dp(p.mean_sigma_2fofc) : 'N/A'}</td>
                <td style="padding:3px 6px">${pWeak}</td>
                <td style="padding:3px 6px"><span style="background:${ps.bg};color:${ps.fg};padding:1px 5px;border-radius:4px;font-size:9.5px">${esc(ps.label)}</span></td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
    `
    : '';

  const atoms = Array.isArray(report.atom_supports) ? report.atom_supports : [];
  const weakOrTopAtoms = [...atoms]
    .sort((a, b) => {
      const av = a.sigma_2fofc == null ? Number.POSITIVE_INFINITY : Number(a.sigma_2fofc);
      const bv = b.sigma_2fofc == null ? Number.POSITIVE_INFINITY : Number(b.sigma_2fofc);
      return av - bv;
    })
    .slice(0, 10);
  const atomHtml = weakOrTopAtoms.length > 0
    ? `
      <div style="font-size:10.5px;font-weight:700;color:#334155;margin-top:2px">PER-ATOM SUPPORT (LOWEST σ FIRST)</div>
      <div style="max-height:115px;overflow:auto;border:1px solid #e2e8f0;border-radius:6px">
        <table style="width:100%;border-collapse:collapse;font-size:10.5px">
          <thead><tr style="background:#f8fafc;color:#475569;text-align:left">
            <th style="padding:3px 6px">Atom</th><th style="padding:3px 6px">2Fo−Fc</th><th style="padding:3px 6px">Fo−Fc</th><th style="padding:3px 6px" title="Local Density Support (heuristic proxy; pending EDIAscorer benchmark)">LDS</th><th style="padding:3px 6px">Status</th>
          </tr></thead>
          <tbody>
            ${weakOrTopAtoms.map((a) => {
              const hasDiff = a.sigma_fofc !== null && a.sigma_fofc !== undefined && Number.isFinite(Number(a.sigma_fofc));
              const diffNum = hasDiff ? Number(a.sigma_fofc) : null;
              const diffColor =
                diffNum == null ? '#64748b' : diffNum <= -2.5 ? '#dc2626' : diffNum >= 2.5 ? '#16a34a' : '#475569';
              return `
              <tr style="border-top:1px solid #f1f5f9">
                <td style="padding:3px 6px;font-family:monospace;font-weight:600">${esc(a.atom_name)} (${esc(a.elem)})</td>
                <td style="padding:3px 6px;font-family:monospace">${formatSigma2dp(a.sigma_2fofc)}</td>
                <td style="padding:3px 6px;font-family:monospace;color:${diffColor}">${formatSignedSigma1dp(a.sigma_fofc)}</td>
                <td style="padding:3px 6px;font-family:monospace">${formatDensity2dp(a.edia_score)}</td>
                <td style="padding:3px 6px;color:${atomStatusColor(a.status)};font-weight:600">${esc(a.status)}</td>
              </tr>
            `;
            }).join('')}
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
            ${formatSignedSigma1dp(pk.sigma)} near ${esc(pk.nearest_label)} (${formatDensity1dp(pk.distance_angstrom)} Å)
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
  onInvalidateDensity,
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
  const showFofcLabel = rootEl.querySelector('#density-show-fofc-label');
  const showFofcText = rootEl.querySelector('#density-show-fofc-text');
  const showPeaksLabel = rootEl.querySelector('#density-show-peaks-label');
  const showPeaksText = rootEl.querySelector('#density-show-peaks-text');
  const clearBtn = rootEl.querySelector('#density-clear-3d-btn');
  const warnEl = rootEl.querySelector('#density-recontour-warning');
  const resultsEl = rootEl.querySelector('#density-results-body');

  let lastReport = null;
  let recontourTimer = null;
  let panelRev = 0;
  let activeLoadRev = 0;
  let overlayHidden = false;
  let pendingContourAfterLoad = false;
  let lastAppliedSigma2 = 1.0;
  let lastAppliedSigmaDiff = 3.0;

  function setRecontourWarning(message) {
    if (!warnEl) return;
    const text = String(message || '').trim();
    if (!text) {
      warnEl.style.display = 'none';
      warnEl.textContent = '';
      return;
    }
    warnEl.style.display = 'block';
    warnEl.textContent = text;
  }

  function syncSlidersToApplied() {
    const s2 = formatDensity1dp(lastAppliedSigma2);
    const sd = formatDensity1dp(lastAppliedSigmaDiff);
    if (sigma2Slider) sigma2Slider.value = s2;
    if (sigma2Val) sigma2Val.textContent = `${s2}σ`;
    if (sigmaDiffSlider) sigmaDiffSlider.value = sd;
    if (sigmaDiffVal) sigmaDiffVal.textContent = `${sd}σ`;
  }

  function overlayOpts() {
    return {
      style: styleSelect?.value || 'wireframe',
      show2fofc: Boolean(show2fofcCb?.checked ?? true),
      showFofc: Boolean((showFofcCb?.checked ?? true) && !showFofcCb?.disabled),
      showPeaks: Boolean((showPeaksCb?.checked ?? true) && !showPeaksCb?.disabled),
    };
  }

  function hasAnyEnabledLayer(opts) {
    return Boolean(opts.show2fofc || opts.showFofc || opts.showPeaks);
  }

  function syncLayerAvailabilityControls() {
    if (!lastReport) {
      if (showFofcCb) showFofcCb.disabled = false;
      if (showPeaksCb) showPeaksCb.disabled = false;
      if (showFofcLabel) {
        showFofcLabel.style.opacity = '';
        showFofcLabel.title = '';
      }
      if (showFofcText) showFofcText.textContent = '±Fo−Fc';
      if (showPeaksLabel) {
        showPeaksLabel.style.opacity = '';
        showPeaksLabel.title = '';
      }
      if (showPeaksText) showPeaksText.textContent = 'Peaks';
      return;
    }
    const avail = reportLayerAvailability(lastReport);
    if (showFofcCb) {
      showFofcCb.disabled = !avail.hasDiffMap;
    }
    if (showFofcLabel) {
      showFofcLabel.style.opacity = avail.hasDiffMap ? '' : '0.52';
      showFofcLabel.title = avail.hasDiffMap
        ? 'Toggle ±Fo−Fc difference map contours'
        : 'No Fo−Fc difference map is loaded for this single 2Fo−Fc map';
    }
    if (showFofcText) {
      showFofcText.textContent = avail.hasDiffMap ? '±Fo−Fc' : '±Fo−Fc (none)';
    }
    if (showPeaksCb) {
      showPeaksCb.disabled = !avail.hasPeaks;
    }
    if (showPeaksLabel) {
      showPeaksLabel.style.opacity = avail.hasPeaks ? '' : '0.52';
      showPeaksLabel.title = avail.hasPeaks
        ? `Toggle ${avail.peakCount} ±Fo−Fc difference peak markers`
        : avail.hasDiffMap
          ? 'No ±Fo−Fc difference peaks exceed the current threshold'
          : 'No Fo−Fc difference map loaded — peaks unavailable';
    }
    if (showPeaksText) {
      showPeaksText.textContent = avail.hasPeaks ? `Peaks (${avail.peakCount})` : 'Peaks (0)';
    }
  }

  function cancelPendingRecontour() {
    if (recontourTimer) {
      clearTimeout(recontourTimer);
      recontourTimer = null;
    }
  }

  function updateVisibilityControls() {
    if (!clearBtn) return;
    if (!lastReport) {
      clearBtn.disabled = true;
      clearBtn.textContent = 'Hide 3D';
      clearBtn.setAttribute?.('aria-pressed', 'false');
      return;
    }
    clearBtn.disabled = false;
    if (overlayHidden) {
      clearBtn.textContent = 'Show 3D';
      clearBtn.setAttribute?.('aria-pressed', 'true');
    } else {
      clearBtn.textContent = 'Hide 3D';
      clearBtn.setAttribute?.('aria-pressed', 'false');
    }
  }

  function updateReportBadge() {
    if (!badgeEl || !lastReport) return;
    if (overlayHidden) {
      badgeEl.textContent = 'Hidden';
      return;
    }
    const opts = overlayOpts();
    if (!hasAnyEnabledLayer(opts)) {
      badgeEl.textContent = '0 layers shown (filtered)';
      return;
    }
    const scoringStatus = String(lastReport.scoring_status || 'scored').toLowerCase();
    const vs = verdictStyle(lastReport.verdict);
    if (scoringStatus === 'unscorable') {
      badgeEl.textContent = vs.label;
      return;
    }
    const avail = reportLayerAvailability(lastReport);
    const anyVisibleData =
      (opts.show2fofc && avail.has2fofc) ||
      (opts.showFofc && avail.hasFofc) ||
      (opts.showPeaks && avail.hasPeaks);
    if (!anyVisibleData) {
      badgeEl.textContent = 'No data in selected layer';
      return;
    }
    if (scoringStatus === 'not_applicable') {
      badgeEl.textContent =
        lastReport.scoring_reason === 'no_active_ligand_target'
          ? 'Map Loaded · No Pose (N/A)'
          : 'Map Loaded · Apo (N/A)';
      return;
    }
    badgeEl.textContent = `RSCC ${formatDensity2dp(lastReport.ligand_rscc)} · ${vs.label}`;
  }

  function syncOverlay() {
    const opts = overlayOpts();
    if (!lastReport || overlayHidden || !hasAnyEnabledLayer(opts)) {
      onToggleDensityOverlay?.(null, opts);
      return;
    }
    onToggleDensityOverlay?.(lastReport, opts);
  }

  function clearActiveMapState({ clearOverlay = true } = {}) {
    cancelPendingRecontour();
    pendingContourAfterLoad = false;
    lastReport = null;
    overlayHidden = false;
    lastAppliedSigma2 = 1.0;
    lastAppliedSigmaDiff = 3.0;
    setRecontourWarning('');
    syncLayerAvailabilityControls();
    updateVisibilityControls();
    if (clearOverlay) {
      onToggleDensityOverlay?.(null, overlayOpts());
    }
  }

  updateVisibilityControls();

  function applyReport(report, { preserveHidden = false } = {}) {
    lastReport = report;
    if (!report) {
      overlayHidden = false;
      setRecontourWarning('');
      syncLayerAvailabilityControls();
      updateVisibilityControls();
      if (badgeEl) badgeEl.textContent = 'Ready';
      if (resultsEl) resultsEl.innerHTML = '';
      onToggleDensityOverlay?.(null, overlayOpts());
      return;
    }
    if (Number.isFinite(Number(report.sigma_2fofc))) {
      lastAppliedSigma2 = Number(report.sigma_2fofc);
    }
    if (Number.isFinite(Number(report.sigma_fofc))) {
      lastAppliedSigmaDiff = Number(report.sigma_fofc);
    }
    setRecontourWarning('');
    // Preserve KS-85 in-flight slider edits when reconciliation is pending immediately after load.
    if (!pendingContourAfterLoad) {
      syncSlidersToApplied();
    }
    if (!preserveHidden) {
      overlayHidden = false;
    }
    syncLayerAvailabilityControls();
    updateVisibilityControls();
    if (resultsEl) {
      resultsEl.innerHTML = renderDensityReportHtml(report);
    }
    updateReportBadge();
    // KS-77: While explicitly hidden, never resurrect 3D overlay on background recontour updates!
    if (!overlayHidden) {
      syncOverlay();
    }
  }

  async function executeRecontour(contourRev, expectedMapKey, expectedComplex) {
    if (contourRev !== panelRev || !lastReport || lastReport.map_key !== expectedMapKey) return;
    const reqSigma2 = Number(sigma2Slider?.value ?? lastAppliedSigma2);
    const reqSigmaDiff = Number(sigmaDiffSlider?.value ?? lastAppliedSigmaDiff);
    try {
      const candidatePoses = typeof getCandidatePoses === 'function' ? getCandidatePoses() : [];
      const report = await onRecontourDensityMap({
        complex_id: expectedComplex,
        map_key: expectedMapKey,
        sigma_2fofc: reqSigma2,
        sigma_fofc: reqSigmaDiff,
        pocket_radius_angstrom: 5.5,
        candidate_poses: candidatePoses,
      });
      if (!report || contourRev !== panelRev || !lastReport || lastReport.map_key !== expectedMapKey) return;
      applyReport(report, { preserveHidden: true });
    } catch (err) {
      if (contourRev !== panelRev) return;
      // KS-87: Never leave slider/label silently showing an unapplied sigma (e.g. 1.9σ) while the
      // card and 3D canvas remain at the last applied contour (e.g. 1.2σ). Roll controls back and warn clearly.
      syncSlidersToApplied();
      const sigma2Requested = Math.abs(reqSigma2 - lastAppliedSigma2) > 1e-4;
      const reqText = sigma2Requested
        ? `2Fo−Fc ${formatDensity1dp(reqSigma2)}σ`
        : `Fo−Fc ${formatDensity1dp(reqSigmaDiff)}σ`;
      const keptText = sigma2Requested
        ? `${formatDensity1dp(lastAppliedSigma2)}σ`
        : `${formatDensity1dp(lastAppliedSigmaDiff)}σ`;
      const reason = String(err?.message || err || 'cached map unavailable');
      const warnMsg = `Contour ${reqText} was not applied (${reason}). Keeping last applied contour ${keptText} — reload the map if it was evicted from cache.`;
      setRecontourWarning(warnMsg);
      onToast?.(warnMsg, 'warn');
    }
  }

  function scheduleRecontour({ immediate = false } = {}) {
    // KS-85: If a map load is currently in flight, record the slider change so it reconciles
    // immediately once the load completes and returns a valid map_key (never drop slider moves!).
    if (activeLoadRev !== 0) {
      pendingContourAfterLoad = true;
      return;
    }
    if (!lastReport?.map_key || typeof onRecontourDensityMap !== 'function') return;
    cancelPendingRecontour();
    const expectedMapKey = lastReport.map_key;
    const expectedComplex = getComplexId?.() || lastReport.complex_id;
    const contourRev = ++panelRev;
    if (immediate) {
      void executeRecontour(contourRev, expectedMapKey, expectedComplex);
      return;
    }
    recontourTimer = setTimeout(() => {
      recontourTimer = null;
      void executeRecontour(contourRev, expectedMapKey, expectedComplex);
    }, 90);
  }

  async function runLoad(extra, { existingRev = null } = {}) {
    const complexId = getComplexId?.();
    if (!complexId) {
      onToast?.('Load a protein structure before opening Density Studio.', 'warn');
      return;
    }
    cancelPendingRecontour();
    const reqRev = existingRev !== null ? existingRev : ++panelRev;
    activeLoadRev = reqRev;
    if (existingRev === null) {
      pendingContourAfterLoad = false;
      onInvalidateDensity?.();
    }
    if (badgeEl) badgeEl.textContent = 'Loading map…';
    if (fetchBtn) fetchBtn.disabled = true;
    if (uploadBtn) uploadBtn.disabled = true;
    const reqSigma2 = Number(sigma2Slider?.value ?? 1.0);
    const reqSigmaDiff = Number(sigmaDiffSlider?.value ?? 3.0);
    try {
      const candidatePoses = typeof getCandidatePoses === 'function' ? getCandidatePoses() : [];
      const report = await onLoadDensityMap({
        complex_id: complexId,
        sigma_2fofc: reqSigma2,
        sigma_fofc: reqSigmaDiff,
        pocket_radius_angstrom: 5.5,
        candidate_poses: candidatePoses,
        ...extra,
      });
      if (!report || reqRev !== panelRev) return;
      if (activeLoadRev === reqRev) {
        activeLoadRev = 0;
        if (fetchBtn) fetchBtn.disabled = false;
        if (uploadBtn) uploadBtn.disabled = false;
      }
      applyReport(report, { preserveHidden: false });
      const scoringStatus = String(report.scoring_status || 'scored').toLowerCase();
      if (scoringStatus === 'unscorable') {
        onToast?.(
          `Density Studio: Unscorable (${report.scoring_reason || 'invalid coverage'}) in ${report.compute_ms} ms.`,
          'warn'
        );
      } else if (scoringStatus === 'not_applicable') {
        onToast?.(
          `Density Studio: Map loaded (apo receptor — ligand RSCC N/A) in ${report.compute_ms} ms.`,
          'info'
        );
      } else {
        onToast?.(
          `Density Studio: RSCC ${formatDensity2dp(report.ligand_rscc)} (${report.verdict}) in ${report.compute_ms} ms.`,
          'info'
        );
      }
      // KS-85: Reconcile any slider adjustments made while the map load was in flight!
      const curSigma2 = Number(sigma2Slider?.value ?? 1.0);
      const curSigmaDiff = Number(sigmaDiffSlider?.value ?? 3.0);
      const sigma2Changed = Math.abs(curSigma2 - reqSigma2) > 1e-4;
      const sigmaDiffChanged =
        Boolean(report.has_diff_map) && Math.abs(curSigmaDiff - reqSigmaDiff) > 1e-4;
      const needsReconcile = pendingContourAfterLoad && (sigma2Changed || sigmaDiffChanged);
      pendingContourAfterLoad = false;
      if (needsReconcile && report.map_key && typeof onRecontourDensityMap === 'function') {
        scheduleRecontour({ immediate: true });
      }
    } catch (err) {
      if (reqRev !== panelRev) return;
      // KS-76: A failed map load must completely clear the prior map, timers, controls, and 3D overlay
      // so later slider/filter edits can NEVER resurrect stale RSCC or stale map contours!
      clearActiveMapState({ clearOverlay: true });
      if (badgeEl) badgeEl.textContent = 'Error';
      if (resultsEl) {
        resultsEl.innerHTML = `<div style="color:#b91c1c;background:#fef2f2;border:1px solid #fecaca;border-radius:6px;padding:6px 8px;font-size:11px">${esc(err?.message || String(err))}</div>`;
      }
      onToast?.(`Density Studio failed: ${err?.message || err}`, 'error');
    } finally {
      if (activeLoadRev === reqRev) {
        activeLoadRev = 0;
        if (fetchBtn) fetchBtn.disabled = false;
        if (uploadBtn) uploadBtn.disabled = false;
      } else if (reqRev === panelRev) {
        if (fetchBtn) fetchBtn.disabled = false;
        if (uploadBtn) uploadBtn.disabled = false;
      }
    }
  }

  fetchBtn?.addEventListener('click', () => {
    const manualPdb = String(pdbInput?.value || '').trim().toUpperCase();
    void runLoad({
      source_kind: 'pdbe_auto',
      pdb_id: manualPdb.length > 0 ? manualPdb : null,
    });
  });

  uploadBtn?.addEventListener('click', () => fileInput?.click());
  fileInput?.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    // Cancel in file picker leaves the current valid map intact!
    if (!file) return;
    cancelPendingRecontour();
    pendingContourAfterLoad = false;
    const fileRev = ++panelRev;
    activeLoadRev = fileRev;
    onInvalidateDensity?.();
    if (badgeEl) badgeEl.textContent = 'Reading map…';
    if (fetchBtn) fetchBtn.disabled = true;
    if (uploadBtn) uploadBtn.disabled = true;
    try {
      const buf = await file.arrayBuffer();
      if (fileRev !== panelRev) return;
      const b64 = arrayBufferToBase64(buf);
      if (fileRev !== panelRev) return;
      await runLoad(
        {
          source_kind: 'local_ccp4',
          map_base64: b64,
          map_filename: file.name || undefined,
        },
        { existingRev: fileRev }
      );
    } catch (err) {
      if (activeLoadRev === fileRev) {
        activeLoadRev = 0;
      }
      if (fileRev !== panelRev) return;
      clearActiveMapState({ clearOverlay: true });
      if (badgeEl) badgeEl.textContent = 'Error';
      if (resultsEl) {
        resultsEl.innerHTML = `<div style="color:#b91c1c;background:#fef2f2;border:1px solid #fecaca;border-radius:6px;padding:6px 8px;font-size:11px">${esc(err?.message || String(err))}</div>`;
      }
      if (fetchBtn) fetchBtn.disabled = false;
      if (uploadBtn) uploadBtn.disabled = false;
      onToast?.(`Failed to read map file: ${err?.message || err}`, 'error');
    } finally {
      fileInput.value = '';
    }
  });

  sigma2Slider?.addEventListener('input', () => {
    if (sigma2Val) sigma2Val.textContent = `${formatDensity1dp(sigma2Slider.value)}σ`;
    scheduleRecontour();
  });
  sigma2Slider?.addEventListener('change', () => {
    if (sigma2Val) sigma2Val.textContent = `${formatDensity1dp(sigma2Slider.value)}σ`;
    if (Math.abs(Number(sigma2Slider.value) - lastAppliedSigma2) > 1e-4) {
      scheduleRecontour({ immediate: true });
    }
  });

  sigmaDiffSlider?.addEventListener('input', () => {
    if (sigmaDiffVal) sigmaDiffVal.textContent = `${formatDensity1dp(sigmaDiffSlider.value)}σ`;
    scheduleRecontour();
  });
  sigmaDiffSlider?.addEventListener('change', () => {
    if (sigmaDiffVal) sigmaDiffVal.textContent = `${formatDensity1dp(sigmaDiffSlider.value)}σ`;
    if (Math.abs(Number(sigmaDiffSlider.value) - lastAppliedSigmaDiff) > 1e-4) {
      scheduleRecontour({ immediate: true });
    }
  });

  for (const el of [styleSelect, show2fofcCb, showFofcCb, showPeaksCb]) {
    el?.addEventListener('change', () => {
      if (!lastReport) return;
      // KS-77: While explicitly hidden, changing style/filters stores preferences only and NEVER resurrects 3D overlay!
      if (overlayHidden) {
        updateReportBadge();
        return;
      }
      syncOverlay();
      updateReportBadge();
    });
  }

  clearBtn?.addEventListener('click', () => {
    if (!lastReport) {
      overlayHidden = false;
      updateVisibilityControls();
      onToggleDensityOverlay?.(null, overlayOpts());
      return;
    }
    overlayHidden = !overlayHidden;
    updateVisibilityControls();
    updateReportBadge();
    syncOverlay();
  });

  let ligandTargetGuard = null;
  function renderTargetNoticeIfEmpty() {
    if (!resultsEl || lastReport || !ligandTargetGuard?.blocked) return;
    const cryBtn = ligandTargetGuard.canSelectCrystal
      ? `<div style="margin-top:5px"><button type="button" class="kite-btn sm soft kite-switch-crystal-btn">Switch to ${esc(ligandTargetGuard.crystalLabel || 'Crystal Ligand')}</button></div>`
      : '';
    resultsEl.innerHTML = `<div role="status" style="color:#92400e;background:#fffbeb;border:1px solid #fcd34d;border-radius:6px;padding:6px 8px;font-size:11px;line-height:1.45"><strong>Map-Only Mode (No Active Pose):</strong> ${esc(ligandTargetGuard.reason || 'Select a valid pose or Crystal ligand to score RSCC/RSR.')}${cryBtn}</div>`;
    resultsEl.querySelector('.kite-switch-crystal-btn')?.addEventListener('click', () => {
      ligandTargetGuard?.onSelectCrystal?.();
    });
  }

  return {
    reset() {
      panelRev += 1;
      activeLoadRev = 0;
      pendingContourAfterLoad = false;
      cancelPendingRecontour();
      if (fetchBtn) fetchBtn.disabled = false;
      if (uploadBtn) uploadBtn.disabled = false;
      lastReport = null;
      overlayHidden = false;
      lastAppliedSigma2 = 1.0;
      lastAppliedSigmaDiff = 3.0;
      setRecontourWarning('');
      syncLayerAvailabilityControls();
      updateVisibilityControls();
      if (badgeEl) badgeEl.textContent = ligandTargetGuard?.blocked ? 'No Pose' : 'Ready';
      if (resultsEl) resultsEl.innerHTML = '';
      if (pdbInput) pdbInput.value = '';
      renderTargetNoticeIfEmpty();
      onToggleDensityOverlay?.(null, overlayOpts());
    },
    setLigandTargetGuard(guard = null) {
      ligandTargetGuard = guard?.blocked ? { ...guard } : null;
      if (ligandTargetGuard) {
        if (!lastReport) {
          if (badgeEl) badgeEl.textContent = 'No Pose';
          renderTargetNoticeIfEmpty();
        }
      } else if (!lastReport) {
        if (badgeEl && badgeEl.textContent === 'No Pose') badgeEl.textContent = 'Ready';
        if (resultsEl && resultsEl.querySelector('[role="status"]')) resultsEl.innerHTML = '';
      }
    },
    getLastReport() {
      return lastReport;
    },
    isOverlayHidden() {
      return overlayHidden;
    },
  };
}
