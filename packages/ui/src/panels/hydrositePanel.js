// SPDX-License-Identifier: Apache-2.0
// Tab 2: Analyze & 3D — HydroSite (Pocket Hydration Sites: Static Unitless Frustration Score & MD-GIST Beta)

export const HYDROSITE_LIMITS = Object.freeze({
  RADIUS_MIN: 4.0,
  RADIUS_MAX: 10.0,
  RADIUS_DEFAULT: 6.5,
  TEMP_MIN: 250.0,
  TEMP_MAX: 350.0,
  TEMP_DEFAULT: 300.0,
  SPACING_DEFAULT: 0.75,
  MAX_FRAMES_DEFAULT: 60,
});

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

function isThermoReport(report) {
  if (typeof report?.is_thermodynamic_estimate === 'boolean') {
    return report.is_thermodynamic_estimate;
  }
  return report?.mode === 'md_gist';
}

function formatAppliedRadius(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '—';
  const rounded = Math.round(n * 100) / 100;
  return `${Number.isInteger(rounded * 10) ? rounded.toFixed(1) : rounded.toFixed(2)} Å`;
}

function formatAppliedTemp(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '—';
  const rounded = Math.round(n * 100) / 100;
  return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(2).replace(/0$/, '')} K`;
}

function parseStrictFiniteField(inputEl, { label, unit, min, max }) {
  const badInput = Boolean(inputEl?.validity?.badInput);
  const raw = String(inputEl?.value ?? '').trim();
  if (badInput || raw === '') {
    return {
      ok: false,
      value: NaN,
      error: `${label} is required (${min.toFixed(unit === 'Å' ? 1 : 0)}–${max.toFixed(unit === 'Å' ? 1 : 0)} ${unit}).`,
    };
  }
  const num = Number(raw);
  if (!Number.isFinite(num)) {
    return {
      ok: false,
      value: NaN,
      error: `${label} must be a finite number (${min.toFixed(unit === 'Å' ? 1 : 0)}–${max.toFixed(unit === 'Å' ? 1 : 0)} ${unit}).`,
    };
  }
  if (num < min || num > max) {
    return {
      ok: false,
      value: num,
      error: `${label} must be between ${min.toFixed(unit === 'Å' ? 1 : 0)} and ${max.toFixed(unit === 'Å' ? 1 : 0)} ${unit} (got ${raw}).`,
    };
  }
  return { ok: true, value: num, error: null };
}

function countVisibleSites(report, opts) {
  const sites = Array.isArray(report?.sites) ? report.sites : [];
  let visible = 0;
  for (const s of sites) {
    const cls = String(s?.classification || '');
    if (cls === 'unhappy_displaceable' && opts.showUnhappy) visible += 1;
    else if (cls === 'happy_structural' && opts.showHappy) visible += 1;
    else if (cls === 'neutral' && opts.showNeutral) visible += 1;
  }
  return visible;
}

/**
 * Renders a compact inline SVG bar chart for top pocket hydration sites:
 * - MD-GIST mode: ΔG = ΔH + (-TΔS) in kcal/mol (Beta)
 * - Static crystal/probe mode: unitless relative hydration frustration score in [-1.0, +1.0]
 */
export function renderHydroSiteChartSvg(report) {
  const allSites = Array.isArray(report?.sites) ? report.sites : [];
  if (allSites.length === 0) return '';
  const isThermo = isThermoReport(report);
  // Show a balanced contrast: top 6 most unhappy (+) and top 6 most happy (-)
  let sites = allSites;
  if (allSites.length > 12) {
    const topPos = allSites.slice(0, 6);
    const topNeg = allSites.slice(-6);
    sites = [...topPos, ...topNeg];
  }
  const w = 310;
  const h = 112;
  const padL = 32;
  const padR = 8;
  const padT = 14;
  const padB = 20;
  const pw = w - padL - padR;
  const ph = h - padT - padB;

  let maxAbs = isThermo ? 3.5 : 1.0;
  if (isThermo) {
    for (const s of sites) {
      maxAbs = Math.max(maxAbs, Math.abs(Number(s.delta_g_kcal_mol || 0)));
    }
    maxAbs = Math.ceil(maxAbs);
  }
  const zeroY = padT + ph * 0.5;
  const scaleY = (ph * 0.46) / maxAbs;
  const barW = Math.max(10, Math.floor(pw / sites.length) - 4);

  const bars = sites
    .map((s, i) => {
      const val = isThermo ? Number(s.delta_g_kcal_mol || 0) : Number(s.site_score || 0);
      const x = padL + i * (pw / sites.length) + 2;
      const bh = Math.max(2, Math.abs(val) * scaleY);
      const y = val >= 0 ? zeroY - bh : zeroY;
      const st = siteStyle(s.classification);
      const tip = isThermo
        ? `${s.site_id}: ΔG ${val >= 0 ? '+' : ''}${val.toFixed(2)} kcal/mol (ΔH ${Number(s.delta_h_kcal_mol).toFixed(2)}, −TΔS +${Number(s.minus_t_delta_s_kcal_mol).toFixed(2)})`
        : `${s.site_id}: Static Frustration Score ${val >= 0 ? '+' : ''}${val.toFixed(2)} (unitless, −1 happy to +1 unhappy)`;
      return `
        <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW}" height="${bh.toFixed(1)}" rx="2" fill="${st.dot}" opacity="0.88">
          <title>${esc(tip)}</title>
        </rect>
        <text x="${(x + barW * 0.5).toFixed(1)}" y="${(h - 5).toFixed(1)}" text-anchor="middle" font-size="8.5" fill="#475569">${esc(s.site_id)}</text>
      `;
    })
    .join('');

  const topAxisLabel = isThermo ? `+${maxAbs}` : '+1.0';
  const botAxisLabel = isThermo ? `-${maxAbs}` : '-1.0';

  return `
    <svg viewBox="0 0 ${w} ${h}" style="width:100%;height:auto;background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;display:block">
      <line x1="${padL}" y1="${zeroY.toFixed(1)}" x2="${w - padR}" y2="${zeroY.toFixed(1)}" stroke="#94a3b8" stroke-width="1" />
      <text x="3" y="${(padT + 6).toFixed(1)}" font-size="8" fill="#dc2626">${topAxisLabel}</text>
      <text x="6" y="${(zeroY + 3).toFixed(1)}" font-size="8" fill="#64748b">0</text>
      <text x="3" y="${(padT + ph).toFixed(1)}" font-size="8" fill="#0b63ce">${botAxisLabel}</text>
      ${bars}
    </svg>
  `;
}

export function renderHydrositeCardHtml() {
  return `
    <details class="kite-card kite-discovery-card" id="hydrosite-card" style="padding:10px 12px">
      <summary style="cursor:pointer;display:flex;align-items:center;justify-content:space-between;list-style:none;font-size:11.5px;font-weight:700;letter-spacing:0.04em;color:#16202e">
        <span style="display:inline-flex;align-items:center;gap:5px">HYDROSITE · POCKET WATERS <span style="background:#fef3c7;color:#92400e;border:1px solid #fcd34d;font-size:9px;padding:0 4px;border-radius:4px;font-weight:700;letter-spacing:0.02em">Beta</span></span>
        <span class="kite-pill" id="hydrosite-status-badge">Ready</span>
      </summary>
      <div style="margin-top:8px;display:flex;flex-direction:column;gap:8px">
        <div class="kite-muted" style="font-size:11px;line-height:1.4">
          Locate <strong style="color:#dc2626">frustrated / displaceable</strong> vs. <strong style="color:#0b63ce">stabilized / structural</strong> pocket hydration sites linked to MedChem R-group vectors. Static crystal mode reports a unitless score (−1 to +1); load explicit-solvent MD in Tab 4 for MD-GIST ΔG.
        </div>

        <div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr) auto;gap:6px;align-items:end">
          <label style="font-size:10.5px;color:#475569;display:flex;flex-direction:column;gap:2px;min-width:0">
            <span>Radius (Å)</span>
            <input id="hydrosite-radius-input" type="number" required min="4.0" max="10.0" step="any" value="6.5" style="width:100%;min-width:0;box-sizing:border-box;height:26px;font-size:11px;padding:0 6px;border:1px solid #cbd5e1;border-radius:5px" />
          </label>
          <label style="font-size:10.5px;color:#475569;display:flex;flex-direction:column;gap:2px;min-width:0">
            <span>Temp (K)</span>
            <input id="hydrosite-temp-input" type="number" required min="250" max="350" step="any" value="300" style="width:100%;min-width:0;box-sizing:border-box;height:26px;font-size:11px;padding:0 6px;border:1px solid #cbd5e1;border-radius:5px" />
          </label>
          <button type="button" class="kite-btn kite-btn-primary" id="hydrosite-run-btn" style="height:28px;font-size:11px;padding:0 10px;white-space:nowrap">Map Waters</button>
        </div>

        <div id="hydrosite-validation-error" role="alert" style="display:none;color:#b91c1c;background:#fef2f2;border:1px solid #fecaca;border-radius:6px;padding:5px 7px;font-size:10.5px;line-height:1.35"></div>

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
          <button type="button" class="kite-btn" id="hydrosite-clear-3d-btn" disabled aria-pressed="false" style="height:24px;font-size:10.5px;padding:0 7px;margin-left:auto">Hide 3D</button>
        </div>

        <div id="hydrosite-results-body" style="display:flex;flex-direction:column;gap:6px"></div>

        <details id="hydrosite-validation-details" class="kite-details" style="margin-top:2px;">
          <summary>Validation &amp; limits (prior audit)</summary>
          <div class="kite-muted" style="font-size:10px;line-height:1.4;margin-top:4px;overflow-wrap:anywhere;">
            Prior independent audit (19.12.2026; benchmark reference, not per-site certainty): On held-out PoseBusters (<strong>62/90</strong> water-bearing structures, <strong>130</strong> tight crystal waters), &le; 1.5 &Aring; recall was <strong>73.3%</strong> vs <strong>51.2%</strong> matched random-point null (&le; 1.0 &Aring; difference not significant; &le; 2.0 &Aring; cutoff loose with ~62% null). On the <strong>12-structure</strong> calibration set, &le; 1.5 &Aring; recall was <strong>62.5%</strong> vs <strong>63.4%</strong> random null with score separation <strong>&Delta; +0.673</strong> (earlier pre-update report values 66.7% and &Delta; +0.682 came from a prior <code>hydrosite.rs</code> revision). Static crystal mode reports unitless frustration scores (&minus;1 to +1), not thermodynamic &Delta;G. Source: <code>docs/08_SCIENTIFIC_VALIDATION_REPORT.md</code> &amp; Claude beta audit (<code>beta_pb</code>).
          </div>
        </details>
      </div>
    </details>
  `;
}

export function renderHydrositeReportHtml(report) {
  if (!report) return '';
  const isThermo = isThermoReport(report);
  const modeLabel = isThermo
    ? `MD-GIST Beta (${report.frames_analyzed} frames · ${report.waters_sampled} waters · kcal/mol)`
    : `Static Crystal/Probe Grid (${report.crystal_waters_found} crystal HOH · unitless score [−1, +1])`;
  const appliedParamsLabel = `R ${formatAppliedRadius(report.pocket_radius_angstrom)} · T ${formatAppliedTemp(report.temperature_k)}`;
  const centerLabel = report.center_source
    ? ` · Center: ${String(report.center_source).replace(/_/g, ' ')}`
    : '';

  const sites = Array.isArray(report.sites) ? report.sites : [];
  const displacedCount =
    typeof report.displaced_unhappy_count === 'number'
      ? report.displaced_unhappy_count
      : sites.filter((s) => s.classification === 'unhappy_displaceable' && s.displaced_by_ligand).length;
  const openCount =
    typeof report.open_unhappy_count === 'number'
      ? report.open_unhappy_count
      : sites.filter((s) => s.classification === 'unhappy_displaceable' && !s.displaced_by_ligand).length;

  const kpiDisplacedVal = isThermo
    ? `+${Number(report.displaced_gain_kcal_mol || 0).toFixed(1)}`
    : `${displacedCount} sites`;
  const kpiOppVal = isThermo
    ? `+${Number(report.remaining_opportunity_kcal_mol || 0).toFixed(1)}`
    : `${openCount} sites`;

  const fallbackHtml = report.fallback_reason
    ? `<div id="hydrosite-fallback-notice" style="background:#fff7ed;border:1px solid #fdba74;border-radius:6px;padding:5px 7px;font-size:10px;color:#9a3412;line-height:1.35"><strong>Requested MD-GIST → Static Crystal/Probe Fallback:</strong> ${esc(report.fallback_reason)}</div>`
    : '';

  const modeNoteHtml = !isThermo
    ? `<div style="background:#fffbeb;border:1px solid #fde68a;border-radius:6px;padding:4px 7px;font-size:10px;color:#92400e;line-height:1.35">Static single-frame mode reports a unitless relative frustration score (−1 happy to +1 unhappy). Thermodynamic ΔG / −TΔS (kcal/mol) requires an explicit-solvent MD trajectory in Tab 4.</div>`
    : sites.length === 0
      ? `<div style="background:#f8fafc;border:1px solid #cbd5e1;border-radius:6px;padding:5px 7px;font-size:10px;color:#334155;line-height:1.35">${esc(report.scientific_disclaimer || `MD-GIST sampled ${report.frames_analyzed} frames (${report.waters_sampled} waters in sphere); no localized hydration sites exceeded the g(r) threshold.`)}</div>`
      : `<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:4px 7px;font-size:10px;color:#475569;line-height:1.35">MD-GIST ensemble estimate relative to bulk TIP3P water (Beta · benchmarked vs independent Amber14/TIP3P reference GIST, ΔG ρ = 0.51–0.55; full CPPTRAJ GIST equivalence unverified).</div>`;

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
        <div style="font-size:9.5px;color:#166534">${isThermo ? 'Displaced' : 'Displ. Unh.'}</div>
        <div style="font-size:12px;font-weight:700;color:#15803d">${esc(kpiDisplacedVal)}</div>
      </div>
      <div style="background:#fffbeb;border:1px solid #fde68a;border-radius:6px;padding:5px;text-align:center">
        <div style="font-size:9.5px;color:#92400e">${isThermo ? 'R-Grp Opp.' : 'Open Unh.'}</div>
        <div style="font-size:12px;font-weight:700;color:#b45309">${esc(kpiOppVal)}</div>
      </div>
    </div>
    <div class="kite-muted" style="font-size:10px">${esc(modeLabel)} · ${esc(appliedParamsLabel)}${esc(centerLabel)} · ${report.compute_ms} ms</div>
    ${fallbackHtml}
    ${modeNoteHtml}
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

  const tableHtml = sites.length > 0
    ? `
      <div style="max-height:135px;overflow:auto;border:1px solid #e2e8f0;border-radius:6px">
        <table style="width:100%;border-collapse:collapse;font-size:10.5px">
          <thead><tr style="background:#f8fafc;color:#475569;text-align:left">
            <th style="padding:3px 5px">Site</th>
            <th style="padding:3px 5px">${isThermo ? 'ΔG' : 'Score'}</th>
            <th style="padding:3px 5px">${isThermo ? 'ΔH / −TΔS' : 'Encl. / Occ.'}</th>
            <th style="padding:3px 5px">Partners / Note</th>
          </tr></thead>
          <tbody>
            ${sites.slice(0, 14).map((s) => {
              const st = siteStyle(s.classification);
              const val = isThermo ? Number(s.delta_g_kcal_mol || 0) : Number(s.site_score || 0);
              const col3 = isThermo
                ? `${Number(s.delta_h_kcal_mol).toFixed(1)} / +${Number(s.minus_t_delta_s_kcal_mol).toFixed(1)}`
                : `${Math.round(Number(s.hydrophobic_enclosure || 0) * 100)}% / ${Number(s.occupancy || 0).toFixed(2)}`;
              const note = s.rgroup_target_atom
                ? `Grow ${s.rgroup_target_atom}`
                : s.displaced_by_ligand
                  ? 'Displaced by ligand'
                  : (s.hbond_partners?.slice(0, 2).join(', ') || (s.is_crystal_water ? 'Crystal HOH' : 'Hydrophobic pocket'));
              return `<tr style="border-top:1px solid #f1f5f9">
                <td style="padding:3px 5px;font-weight:700;color:${st.fg}">${esc(s.site_id)}${s.is_crystal_water ? '★' : ''}</td>
                <td style="padding:3px 5px;font-family:monospace;font-weight:700;color:${st.fg}">${val >= 0 ? '+' : ''}${val.toFixed(2)}</td>
                <td style="padding:3px 5px;font-family:monospace;color:#475569">${esc(col3)}</td>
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
  onInvalidateHydrosite,
  onToast,
}) {
  const badgeEl = rootEl.querySelector('#hydrosite-status-badge');
  const radiusInput = rootEl.querySelector('#hydrosite-radius-input');
  const tempInput = rootEl.querySelector('#hydrosite-temp-input');
  const validationEl = rootEl.querySelector('#hydrosite-validation-error');
  const runBtn = rootEl.querySelector('#hydrosite-run-btn');
  const showUnhappyCb = rootEl.querySelector('#hydrosite-show-unhappy');
  const showHappyCb = rootEl.querySelector('#hydrosite-show-happy');
  const showNeutralCb = rootEl.querySelector('#hydrosite-show-neutral');
  const clearBtn = rootEl.querySelector('#hydrosite-clear-3d-btn');
  const resultsEl = rootEl.querySelector('#hydrosite-results-body');

  let lastReport = null;
  let panelRev = 0;
  let isComputing = false;
  let overlayHidden = false;
  let hadInvalidatedReport = false;

  function filterOpts() {
    return {
      showUnhappy: Boolean(showUnhappyCb?.checked ?? true),
      showHappy: Boolean(showHappyCb?.checked ?? true),
      showNeutral: Boolean(showNeutralCb?.checked ?? false),
    };
  }

  function setFieldErrorStyle(el, invalid) {
    if (!el) return;
    if (invalid) {
      el.setAttribute?.('aria-invalid', 'true');
      if (el.style) el.style.borderColor = '#dc2626';
    } else {
      el.removeAttribute?.('aria-invalid');
      if (el.style) el.style.borderColor = '#cbd5e1';
    }
  }

  function renderValidationError(messages) {
    if (!validationEl) return;
    const text = messages.join(' ');
    validationEl.textContent = text;
    if (validationEl.style) {
      validationEl.style.display = text ? 'block' : 'none';
    }
  }

  function validateInputs({ showInlineErrors = true } = {}) {
    const r = parseStrictFiniteField(radiusInput, {
      label: 'Radius (Å)',
      unit: 'Å',
      min: HYDROSITE_LIMITS.RADIUS_MIN,
      max: HYDROSITE_LIMITS.RADIUS_MAX,
    });
    const t = parseStrictFiniteField(tempInput, {
      label: 'Temp (K)',
      unit: 'K',
      min: HYDROSITE_LIMITS.TEMP_MIN,
      max: HYDROSITE_LIMITS.TEMP_MAX,
    });
    const errors = [];
    if (!r.ok) errors.push(r.error);
    if (!t.ok) errors.push(t.error);

    if (showInlineErrors) {
      setFieldErrorStyle(radiusInput, !r.ok);
      setFieldErrorStyle(tempInput, !t.ok);
      renderValidationError(errors);
    }
    return {
      ok: r.ok && t.ok,
      radius: r.value,
      temperature: t.value,
      errors,
    };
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
    const opts = filterOpts();
    const totalSites = Array.isArray(lastReport.sites) ? lastReport.sites.length : 0;
    const visibleCount = countVisibleSites(lastReport, opts);
    if (totalSites > 0 && visibleCount === 0) {
      badgeEl.textContent = '0 shown (filtered)';
      return;
    }
    badgeEl.textContent = `${lastReport.unhappy_count} Unhappy · ${lastReport.happy_count} Happy`;
  }

  function syncOverlay() {
    if (!lastReport || overlayHidden) {
      onToggleHydrositeOverlay?.([], filterOpts());
      return;
    }
    onToggleHydrositeOverlay?.(lastReport.sites || [], filterOpts());
  }

  function renderParamsChangedNotice(radius, temp) {
    if (!resultsEl) return;
    resultsEl.innerHTML = `<div style="background:#fffbeb;border:1px solid #fde68a;border-radius:6px;padding:6px 8px;font-size:10.5px;color:#92400e;line-height:1.35">Parameters changed (${esc(formatAppliedRadius(radius))} · ${esc(formatAppliedTemp(temp))}). Previous HydroSite results cleared — click <strong>Map Waters</strong> to recompute.</div>`;
  }

  function invalidateForParamEdit() {
    const check = validateInputs({ showInlineErrors: true });
    const hadActiveState = Boolean(lastReport) || isComputing;

    if (hadActiveState) {
      panelRev += 1;
      onInvalidateHydrosite?.();
      isComputing = false;
      if (runBtn) runBtn.disabled = false;
      lastReport = null;
      overlayHidden = false;
      hadInvalidatedReport = true;
      onToggleHydrositeOverlay?.([], filterOpts());
      updateVisibilityControls();
    }

    if (!check.ok) {
      if (badgeEl) badgeEl.textContent = 'Invalid input';
      if (resultsEl) resultsEl.innerHTML = '';
      return;
    }

    if (hadActiveState || hadInvalidatedReport) {
      if (badgeEl) badgeEl.textContent = 'Params changed';
      renderParamsChangedNotice(check.radius, check.temperature);
    } else if (badgeEl && badgeEl.textContent === 'Invalid input') {
      badgeEl.textContent = 'Ready';
    }
  }

  let ligandTargetGuard = null;
  function isHydroBlocked() {
    return Boolean(ligandTargetGuard?.blocked && !getMdSessionId?.());
  }
  function renderHydroGuardNotice() {
    if (!resultsEl || !isHydroBlocked()) return;
    const cryBtn = ligandTargetGuard.canSelectCrystal
      ? `<div style="margin-top:5px"><button type="button" class="kite-btn sm soft kite-switch-crystal-btn">Switch to ${esc(ligandTargetGuard.crystalLabel || 'Crystal Ligand')}</button></div>`
      : '';
    resultsEl.innerHTML = `<div role="status" style="color:#92400e;background:#fffbeb;border:1px solid #fcd34d;border-radius:6px;padding:6px 8px;font-size:11px;line-height:1.45">${esc(ligandTargetGuard.reason || 'Select a valid pose, Crystal ligand, or MD trajectory before mapping pocket waters.')}${cryBtn}</div>`;
    resultsEl.querySelector('.kite-switch-crystal-btn')?.addEventListener('click', () => {
      ligandTargetGuard?.onSelectCrystal?.();
    });
  }

  async function runHydrosite() {
    if (isHydroBlocked()) {
      renderHydroGuardNotice();
      onToast?.(ligandTargetGuard.reason || 'Select a valid pose first.', 'warn');
      return;
    }
    const complexId = getComplexId?.();
    if (!complexId) {
      onToast?.('Load a protein complex before running HydroSite.', 'warn');
      return;
    }

    const check = validateInputs({ showInlineErrors: true });
    if (!check.ok) {
      panelRev += 1;
      onInvalidateHydrosite?.();
      isComputing = false;
      if (runBtn) runBtn.disabled = false;
      lastReport = null;
      overlayHidden = false;
      if (badgeEl) badgeEl.textContent = 'Invalid input';
      if (resultsEl) resultsEl.innerHTML = '';
      onToggleHydrositeOverlay?.([], filterOpts());
      updateVisibilityControls();
      onToast?.(`HydroSite parameter error: ${check.errors.join(' ')}`, 'error');
      return;
    }

    const reqRev = ++panelRev;
    isComputing = true;
    if (badgeEl) badgeEl.textContent = 'Computing…';
    if (runBtn) runBtn.disabled = true;
    try {
      const report = await onAnalyzeHydrosite({
        complex_id: complexId,
        md_session_id: getMdSessionId?.() || null,
        pocket_radius_angstrom: check.radius,
        grid_spacing_angstrom: HYDROSITE_LIMITS.SPACING_DEFAULT,
        max_frames: HYDROSITE_LIMITS.MAX_FRAMES_DEFAULT,
        temperature_k: check.temperature,
        include_rgroup_suggestions: true,
      });
      if (reqRev !== panelRev || !report) return;
      lastReport = report;
      hadInvalidatedReport = false;
      overlayHidden = false;
      if (resultsEl) {
        resultsEl.innerHTML = renderHydrositeReportHtml(report);
      }
      updateVisibilityControls();
      updateReportBadge();
      syncOverlay();
      onToast?.(
        `HydroSite (${report.mode}): ${report.unhappy_count} unhappy / ${report.happy_count} happy waters in ${report.compute_ms} ms.`,
        'info'
      );
    } catch (err) {
      if (reqRev !== panelRev) return;
      lastReport = null;
      overlayHidden = false;
      updateVisibilityControls();
      onToggleHydrositeOverlay?.([], filterOpts());
      if (badgeEl) badgeEl.textContent = 'Error';
      if (resultsEl) {
        resultsEl.innerHTML = `<div style="color:#b91c1c;background:#fef2f2;border:1px solid #fecaca;border-radius:6px;padding:6px 8px;font-size:11px">${esc(err?.message || String(err))}</div>`;
      }
      onToast?.(`HydroSite failed: ${err?.message || err}`, 'error');
    } finally {
      if (reqRev === panelRev) {
        isComputing = false;
        if (runBtn) runBtn.disabled = isHydroBlocked();
      }
    }
  }

  runBtn?.addEventListener('click', () => runHydrosite());

  for (const input of [radiusInput, tempInput]) {
    input?.addEventListener('input', () => invalidateForParamEdit());
    input?.addEventListener('change', () => invalidateForParamEdit());
    input?.addEventListener('keydown', (e) => {
      if (e?.key === 'Enter') {
        e.preventDefault?.();
        return runHydrosite();
      }
      return undefined;
    });
  }

  for (const cb of [showUnhappyCb, showHappyCb, showNeutralCb]) {
    cb?.addEventListener('change', () => {
      if (!lastReport) return;
      // KS-65: When 3D overlay is explicitly hidden, updating filter checkboxes stores preferences only
      // and NEVER resurrects 3D spheres or desynchronizes the Hidden badge.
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
      onToggleHydrositeOverlay?.([], filterOpts());
      updateVisibilityControls();
      return;
    }
    overlayHidden = !overlayHidden;
    if (overlayHidden) {
      onToggleHydrositeOverlay?.([], filterOpts());
    } else {
      onToggleHydrositeOverlay?.(lastReport.sites || [], filterOpts());
    }
    updateVisibilityControls();
    updateReportBadge();
  });

  // Sync initial button disabled state
  updateVisibilityControls();

  return {
    reset() {
      panelRev += 1;
      isComputing = false;
      const blocked = isHydroBlocked();
      if (runBtn) runBtn.disabled = blocked;
      lastReport = null;
      hadInvalidatedReport = false;
      overlayHidden = false;
      updateVisibilityControls();
      if (resultsEl) resultsEl.innerHTML = '';
      if (blocked) {
        if (badgeEl) badgeEl.textContent = 'No Pose';
        renderHydroGuardNotice();
      } else {
        const check = validateInputs({ showInlineErrors: true });
        if (badgeEl) badgeEl.textContent = check.ok ? 'Ready' : 'Invalid input';
      }
      onToggleHydrositeOverlay?.([], filterOpts());
    },
    setLigandTargetGuard(guard = null) {
      ligandTargetGuard = guard?.blocked ? { ...guard } : null;
      const blocked = isHydroBlocked();
      if (runBtn) runBtn.disabled = blocked;
      if (blocked) {
        panelRev += 1;
        isComputing = false;
        lastReport = null;
        hadInvalidatedReport = false;
        overlayHidden = false;
        updateVisibilityControls();
        if (badgeEl) badgeEl.textContent = 'No Pose';
        renderHydroGuardNotice();
        onToggleHydrositeOverlay?.([], filterOpts());
      } else if (!lastReport) {
        const check = validateInputs({ showInlineErrors: true });
        if (badgeEl && badgeEl.textContent === 'No Pose') badgeEl.textContent = check.ok ? 'Ready' : 'Invalid input';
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
