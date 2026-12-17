// SPDX-License-Identifier: Apache-2.0
// Tab 2: Analyze & 3D — HydroSite (WaterMap-Grade GIST Pocket Water Thermodynamics & R-Group Synergy)

function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function siteStyle(cls) {
  if (cls === 'unhappy_displaceable') {
    return { bg: '#fee2e2', fg: '#b91c1c', dot: '#dc2626', label: 'Unhappy' };
  }
  if (cls === 'happy_structural') {
    return { bg: '#dbeafe', fg: '#1d4ed8', dot: '#0b63ce', label: 'Happy' };
  }
  return { bg: '#fef3c7', fg: '#b45309', dot: '#d97706', label: 'Neutral' };
}

/**
 * Renders a compact inline SVG ΔG = ΔH + (-TΔS) thermodynamic bar chart for top pocket hydration sites.
 */
export function renderHydroSiteChartSvg(report) {
  const allSites = Array.isArray(report?.sites) ? report.sites : [];
  if (allSites.length === 0) return '';
  // Show a balanced thermodynamic contrast: top 6 most unhappy (+ΔG) and top 6 most happy (-ΔG)
  let sites = allSites;
  if (allSites.length > 12) {
    const topPos = allSites.slice(0, 6);
    const topNeg = allSites.slice(-6);
    sites = [...topPos, ...topNeg];
  }
  const w = 310;
  const h = 112;
  const padL = 28;
  const padR = 8;
  const padT = 14;
  const padB = 20;
  const pw = w - padL - padR;
  const ph = h - padT - padB;

  let maxAbs = 3.5;
  for (const s of sites) {
    maxAbs = Math.max(maxAbs, Math.abs(Number(s.delta_g_kcal_mol || 0)));
  }
  maxAbs = Math.ceil(maxAbs);
  const zeroY = padT + ph * 0.5;
  const scaleY = (ph * 0.46) / maxAbs;
  const barW = Math.max(10, Math.floor(pw / sites.length) - 4);

  const bars = sites
    .map((s, i) => {
      const dg = Number(s.delta_g_kcal_mol || 0);
      const x = padL + i * (pw / sites.length) + 2;
      const bh = Math.max(2, Math.abs(dg) * scaleY);
      const y = dg >= 0 ? zeroY - bh : zeroY;
      const st = siteStyle(s.classification);
      return `
        <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW}" height="${bh.toFixed(1)}" rx="2" fill="${st.dot}" opacity="0.88">
          <title>${esc(s.site_id)}: ΔG ${dg >= 0 ? '+' : ''}${dg.toFixed(2)} (ΔH ${Number(s.delta_h_kcal_mol).toFixed(2)}, −TΔS +${Number(s.minus_t_delta_s_kcal_mol).toFixed(2)})</title>
        </rect>
        <text x="${(x + barW * 0.5).toFixed(1)}" y="${(h - 5).toFixed(1)}" text-anchor="middle" font-size="8.5" fill="#475569">${esc(s.site_id)}</text>
      `;
    })
    .join('');

  return `
    <svg viewBox="0 0 ${w} ${h}" style="width:100%;height:auto;background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;display:block">
      <line x1="${padL}" y1="${zeroY.toFixed(1)}" x2="${w - padR}" y2="${zeroY.toFixed(1)}" stroke="#94a3b8" stroke-width="1" />
      <text x="3" y="${(padT + 6).toFixed(1)}" font-size="8" fill="#dc2626">+${maxAbs}</text>
      <text x="6" y="${(zeroY + 3).toFixed(1)}" font-size="8" fill="#64748b">0</text>
      <text x="3" y="${(padT + ph).toFixed(1)}" font-size="8" fill="#0b63ce">-${maxAbs}</text>
      ${bars}
    </svg>
  `;
}

export function renderHydrositeCardHtml() {
  return `
    <details class="kite-card kite-discovery-card" id="hydrosite-card" style="padding:10px 12px">
      <summary style="cursor:pointer;display:flex;align-items:center;justify-content:space-between;list-style:none;font-size:11.5px;font-weight:700;letter-spacing:0.04em;color:#16202e">
        <span>HYDROSITE · POCKET WATER GIST</span>
        <span class="kite-pill" id="hydrosite-status-badge">Ready</span>
      </summary>
      <div style="margin-top:8px;display:flex;flex-direction:column;gap:8px">
        <div class="kite-muted" style="font-size:11px;line-height:1.4">
          WaterMap-grade pocket water thermodynamics: locate <strong style="color:#dc2626">unhappy (+ΔG)</strong> displaceable waters &amp; <strong style="color:#0b63ce">happy (−ΔG)</strong> structural waters, linked to MedChem R-group vectors.
        </div>

        <div style="display:grid;grid-template-columns:1fr 1fr auto;gap:6px;align-items:end">
          <label style="font-size:10.5px;color:#475569;display:flex;flex-direction:column;gap:2px">
            <span>Radius (Å)</span>
            <input id="hydrosite-radius-input" type="number" min="4.0" max="10.0" step="0.5" value="6.5" style="height:26px;font-size:11px;padding:0 6px;border:1px solid #cbd5e1;border-radius:5px" />
          </label>
          <label style="font-size:10.5px;color:#475569;display:flex;flex-direction:column;gap:2px">
            <span>Temp (K)</span>
            <input id="hydrosite-temp-input" type="number" min="250" max="350" step="5" value="300" style="height:26px;font-size:11px;padding:0 6px;border:1px solid #cbd5e1;border-radius:5px" />
          </label>
          <button type="button" class="kite-btn kite-btn-primary" id="hydrosite-run-btn" style="height:28px;font-size:11px;padding:0 10px">Map Waters</button>
        </div>

        <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;font-size:11px">
          <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer">
            <input type="checkbox" id="hydrosite-show-unhappy" checked /> <span style="color:#dc2626;font-weight:600">Unhappy</span>
          </label>
          <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer">
            <input type="checkbox" id="hydrosite-show-happy" checked /> <span style="color:#0b63ce;font-weight:600">Happy</span>
          </label>
          <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer">
            <input type="checkbox" id="hydrosite-show-neutral" /> <span style="color:#b45309">Neutral</span>
          </label>
          <button type="button" class="kite-btn" id="hydrosite-clear-3d-btn" style="height:24px;font-size:10.5px;padding:0 7px;margin-left:auto">Clear 3D</button>
        </div>

        <div id="hydrosite-results-body" style="display:flex;flex-direction:column;gap:6px"></div>
      </div>
    </details>
  `;
}

export function renderHydrositeReportHtml(report) {
  if (!report) return '';
  const modeLabel = report.mode === 'md_gist'
    ? `MD GIST (${report.frames_analyzed} frames · ${report.waters_sampled} waters)`
    : `Crystal + Probe Grid (${report.crystal_waters_found} crystal HOH)`;

  const kpis = `
    <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:4px">
      <div style="background:#fef2f2;border:1px solid #fecaca;border-radius:6px;padding:5px;text-align:center">
        <div style="font-size:9.5px;color:#991b1b">Unhappy</div>
        <div style="font-size:13px;font-weight:700;color:#dc2626">${report.unhappy_count}</div>
      </div>
      <div style="background:#eff6ff;border:1px solid #bfdbfe;border-radius:6px;padding:5px;text-align:center">
        <div style="font-size:9.5px;color:#1e40af">Happy</div>
        <div style="font-size:13px;font-weight:700;color:#0b63ce">${report.happy_count}</div>
      </div>
      <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:6px;padding:5px;text-align:center">
        <div style="font-size:9.5px;color:#166534">Displaced</div>
        <div style="font-size:12px;font-weight:700;color:#15803d">+${Number(report.displaced_gain_kcal_mol || 0).toFixed(1)}</div>
      </div>
      <div style="background:#fffbeb;border:1px solid #fde68a;border-radius:6px;padding:5px;text-align:center">
        <div style="font-size:9.5px;color:#92400e">R-Grp Opp.</div>
        <div style="font-size:12px;font-weight:700;color:#b45309">+${Number(report.remaining_opportunity_kcal_mol || 0).toFixed(1)}</div>
      </div>
    </div>
    <div class="kite-muted" style="font-size:10px">${esc(modeLabel)} · ${report.compute_ms} ms</div>
  `;

  const chart = renderHydroSiteChartSvg(report);

  const tips = Array.isArray(report.top_rgroup_opportunities) ? report.top_rgroup_opportunities : [];
  const tipsHtml = tips.length > 0
    ? `
      <div style="background:#f0fdf4;border:1px solid #86efac;border-radius:6px;padding:6px 8px;font-size:10.5px;color:#14532d;display:flex;flex-direction:column;gap:3px">
        <div style="font-weight:700;font-size:10px;letter-spacing:0.03em">MEDCHEM R-GROUP DISPLACEMENT ADVISOR</div>
        ${tips.slice(0, 3).map((t) => `<div>• ${esc(t)}</div>`).join('')}
      </div>
    `
    : '';

  const sites = Array.isArray(report.sites) ? report.sites : [];
  const tableHtml = sites.length > 0
    ? `
      <div style="max-height:135px;overflow:auto;border:1px solid #e2e8f0;border-radius:6px">
        <table style="width:100%;border-collapse:collapse;font-size:10.5px">
          <thead><tr style="background:#f8fafc;color:#475569;text-align:left">
            <th style="padding:3px 5px">Site</th>
            <th style="padding:3px 5px">ΔG</th>
            <th style="padding:3px 5px">ΔH / −TΔS</th>
            <th style="padding:3px 5px">Partners / Note</th>
          </tr></thead>
          <tbody>
            ${sites.slice(0, 14).map((s) => {
              const st = siteStyle(s.classification);
              const dg = Number(s.delta_g_kcal_mol || 0);
              const note = s.rgroup_target_atom
                ? `Grow ${s.rgroup_target_atom}`
                : s.displaced_by_ligand
                  ? 'Displaced by ligand'
                  : (s.hbond_partners?.slice(0, 2).join(', ') || (s.is_crystal_water ? 'Crystal HOH' : 'Hydrophobic pocket'));
              return `<tr style="border-top:1px solid #f1f5f9">
                <td style="padding:3px 5px;font-weight:700;color:${st.fg}">${esc(s.site_id)}${s.is_crystal_water ? '★' : ''}</td>
                <td style="padding:3px 5px;font-family:monospace;font-weight:700;color:${st.fg}">${dg >= 0 ? '+' : ''}${dg.toFixed(2)}</td>
                <td style="padding:3px 5px;font-family:monospace;color:#475569">${Number(s.delta_h_kcal_mol).toFixed(1)} / +${Number(s.minus_t_delta_s_kcal_mol).toFixed(1)}</td>
                <td style="padding:3px 5px;color:#334155">${esc(note)}</td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
    `
    : '';

  return kpis + chart + tipsHtml + tableHtml;
}

export function createHydrositeController({
  rootEl,
  getComplexId,
  getMdSessionId,
  onAnalyzeHydrosite,
  onToggleHydrositeOverlay,
  onToast,
}) {
  const badgeEl = rootEl.querySelector('#hydrosite-status-badge');
  const radiusInput = rootEl.querySelector('#hydrosite-radius-input');
  const tempInput = rootEl.querySelector('#hydrosite-temp-input');
  const runBtn = rootEl.querySelector('#hydrosite-run-btn');
  const showUnhappyCb = rootEl.querySelector('#hydrosite-show-unhappy');
  const showHappyCb = rootEl.querySelector('#hydrosite-show-happy');
  const showNeutralCb = rootEl.querySelector('#hydrosite-show-neutral');
  const clearBtn = rootEl.querySelector('#hydrosite-clear-3d-btn');
  const resultsEl = rootEl.querySelector('#hydrosite-results-body');

  let lastReport = null;

  function filterOpts() {
    return {
      showUnhappy: Boolean(showUnhappyCb?.checked ?? true),
      showHappy: Boolean(showHappyCb?.checked ?? true),
      showNeutral: Boolean(showNeutralCb?.checked ?? false),
    };
  }

  function syncOverlay() {
    onToggleHydrositeOverlay?.(lastReport?.sites || [], filterOpts());
  }

  runBtn?.addEventListener('click', async () => {
    const complexId = getComplexId?.();
    if (!complexId) {
      onToast?.('Load a protein complex before running HydroSite.', 'warn');
      return;
    }
    if (badgeEl) badgeEl.textContent = 'Computing…';
    if (runBtn) runBtn.disabled = true;
    try {
      const report = await onAnalyzeHydrosite({
        complex_id: complexId,
        md_session_id: getMdSessionId?.() || null,
        pocket_radius_angstrom: Number(radiusInput?.value ?? 6.5),
        grid_spacing_angstrom: 0.75,
        max_frames: 60,
        temperature_k: Number(tempInput?.value ?? 300),
        include_rgroup_suggestions: true,
      });
      lastReport = report;
      if (badgeEl) {
        badgeEl.textContent = `${report.unhappy_count} Unhappy · ${report.happy_count} Happy`;
      }
      if (resultsEl) {
        resultsEl.innerHTML = renderHydrositeReportHtml(report);
      }
      syncOverlay();
      onToast?.(`HydroSite (${report.mode}): ${report.unhappy_count} unhappy / ${report.happy_count} happy waters in ${report.compute_ms} ms.`, 'info');
    } catch (err) {
      if (badgeEl) badgeEl.textContent = 'Error';
      if (resultsEl) {
        resultsEl.innerHTML = `<div style="color:#b91c1c;background:#fef2f2;border:1px solid #fecaca;border-radius:6px;padding:6px 8px;font-size:11px">${esc(err?.message || String(err))}</div>`;
      }
      onToast?.(`HydroSite failed: ${err?.message || err}`, 'error');
    } finally {
      if (runBtn) runBtn.disabled = false;
    }
  });

  for (const cb of [showUnhappyCb, showHappyCb, showNeutralCb]) {
    cb?.addEventListener('change', () => {
      if (lastReport) syncOverlay();
    });
  }

  clearBtn?.addEventListener('click', () => {
    onToggleHydrositeOverlay?.([], filterOpts());
    if (badgeEl) badgeEl.textContent = 'Hidden';
  });

  return {
    reset() {
      lastReport = null;
      if (badgeEl) badgeEl.textContent = 'Ready';
      if (resultsEl) resultsEl.innerHTML = '';
    },
    getLastReport() {
      return lastReport;
    },
  };
}
