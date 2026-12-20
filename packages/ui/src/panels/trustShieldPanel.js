// SPDX-License-Identifier: Apache-2.0
// Tab 2: Analyze & 3D — Trust Shield (Conformational Pose Strain + Assay-pH Protonation/Tautomer Matrix)

function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function strainBadgeStyle(badge) {
  if (badge === 'trusted') return { bg: '#dcfce7', fg: '#15803d', border: '#86efac', label: 'Trusted' };
  if (badge === 'caution') return { bg: '#fef3c7', fg: '#b45309', border: '#fcd34d', label: 'Caution' };
  return { bg: '#fee2e2', fg: '#b91c1c', border: '#fca5a5', label: 'High Strain' };
}

function riskStyle(risk) {
  if (risk === 'low') return { bg: '#dcfce7', fg: '#15803d', border: '#86efac', label: 'Low Risk' };
  if (risk === 'moderate') return { bg: '#fef3c7', fg: '#b45309', border: '#fcd34d', label: 'Moderate Risk' };
  return { bg: '#fee2e2', fg: '#b91c1c', border: '#fca5a5', label: 'High Rank-Flip Risk' };
}

export function renderTrustShieldCardHtml() {
  return `
    <details class="kite-card kite-discovery-card" id="trust-shield-card" style="padding:10px 12px">
      <summary style="cursor:pointer;display:flex;align-items:center;justify-content:space-between;list-style:none;font-size:11.5px;font-weight:700;letter-spacing:0.04em;color:#16202e">
        <span style="display:inline-flex;align-items:center;gap:5px">TRUST SHIELD · STRAIN &amp; pH MATRIX <span style="background:#fef3c7;color:#92400e;border:1px solid #fcd34d;font-size:9px;padding:0 4px;border-radius:4px;font-weight:700;letter-spacing:0.02em">Beta</span></span>
        <span class="kite-pill" id="trust-shield-badge">Ready</span>
      </summary>
      <div style="margin-top:8px;display:flex;flex-direction:column;gap:8px">
        <div class="kite-muted" style="font-size:11px;line-height:1.4">
          Zero-GPL physical triage gate: <strong>MMFF-inspired conformational strain heuristic</strong> (not comparable to force-field energies; scales with ligand rotatable-bond count) and empirical <strong>assay-pH protonation &amp; tautomer</strong> sensitivity.
        </div>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;background:#f1f5f9;padding:3px;border-radius:6px">
          <button type="button" class="kite-btn" id="trust-tab-strain-btn" style="height:25px;font-size:11px;padding:0;background:#0b63ce;color:#fff;border-color:#0b63ce;font-weight:600">1. Pose Strain</button>
          <button type="button" class="kite-btn" id="trust-tab-ph-btn" style="height:25px;font-size:11px;padding:0;background:#fff;color:#334155">2. pH / Tautomer</button>
        </div>

        <div id="trust-pane-strain" style="display:flex;flex-direction:column;gap:6px">
          <div style="display:flex;gap:6px;align-items:center">
            <button type="button" class="kite-btn kite-btn-primary" id="trust-run-strain-btn" style="height:28px;font-size:11px;flex:1">Check Conformational Strain</button>
            <button type="button" class="kite-btn" id="trust-clear-strain-3d-btn" style="height:28px;font-size:10.5px;padding:0 8px">Clear 3D</button>
          </div>
          <div id="trust-strain-results" style="display:flex;flex-direction:column;gap:6px"></div>
        </div>

        <div id="trust-pane-ph" style="display:none;flex-direction:column;gap:6px">
          <div style="display:grid;grid-template-columns:1fr auto;gap:6px;align-items:end">
            <label style="font-size:10.5px;color:#334155;display:flex;flex-direction:column;gap:2px">
              <span>Assay pH: <strong id="trust-ph-val">7.4</strong></span>
              <input id="trust-ph-slider" type="range" min="4.0" max="10.0" step="0.2" value="7.4" />
            </label>
            <button type="button" class="kite-btn kite-btn-primary" id="trust-run-ph-btn" style="height:28px;font-size:11px;padding:0 10px">Run pH Matrix</button>
          </div>
          <label style="display:inline-flex;align-items:center;gap:5px;font-size:10.5px;color:#475569;cursor:pointer">
            <input type="checkbox" id="trust-include-his" checked /> Include pocket His (HID/HIE/HIP), Cys &amp; Asp/Glu
          </label>
          <div id="trust-ph-results" style="display:flex;flex-direction:column;gap:6px"></div>
        </div>

        <details id="trust-shield-validation-details" class="kite-details" style="margin-top:2px;">
          <summary>Validation &amp; limits (prior audit)</summary>
          <div class="kite-muted" style="font-size:10px;line-height:1.4;margin-top:4px;overflow-wrap:anywhere;">
            Prior independent audit (19.12.2026; benchmark reference, not a force-field energy or per-pose error bar): MMFF-inspired size-sensitive heuristic whose total strain correlates with rotatable-bond count (<strong>Spearman &rho; = 0.84</strong>, held-out n = 100; median 1.85 vs RDKit MMFF 28.7 kcal/mol) and cannot be directly compared to force-field energies. Decoy sensitivity (n = 100): clashed 100/100, twisted 61/100. Assay-pH protonation is empirical with no independent experimental pKa benchmark claimed. Source: <code>docs/08_SCIENTIFIC_VALIDATION_REPORT.md</code> &amp; Claude beta audit (<code>beta_pb</code>).
          </div>
        </details>
      </div>
    </details>
  `;
}

export function renderPoseStrainReportHtml(report) {
  if (!report) return '';
  const st = strainBadgeStyle(report.trust_badge);
  const kpis = `
    <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:4px">
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:5px;text-align:center">
        <div style="font-size:9.5px;color:#64748b">Total</div>
        <div style="font-size:13px;font-weight:700;color:${st.fg}">${Number(report.total_strain_kcal_mol).toFixed(2)}</div>
      </div>
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:5px;text-align:center">
        <div style="font-size:9.5px;color:#64748b">Torsion</div>
        <div style="font-size:12px;font-weight:700;color:#1e293b">${Number(report.torsion_strain_kcal_mol).toFixed(2)}</div>
      </div>
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:5px;text-align:center">
        <div style="font-size:9.5px;color:#64748b">Geom</div>
        <div style="font-size:12px;font-weight:700;color:#1e293b">${Number(report.bond_angle_strain_kcal_mol).toFixed(2)}</div>
      </div>
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:5px;text-align:center">
        <div style="font-size:9.5px;color:#64748b">Clash</div>
        <div style="font-size:12px;font-weight:700;color:${report.intramolecular_clash_kcal_mol > 0.5 ? '#dc2626' : '#16a34a'}">${Number(report.intramolecular_clash_kcal_mol).toFixed(2)}</div>
      </div>
    </div>
    <div style="background:${st.bg};border:1px solid ${st.border};color:${st.fg};border-radius:6px;padding:5px 8px;font-size:11px;line-height:1.35">
      <strong>${esc(st.label)}</strong> · ${esc(report.summary)}
    </div>
  `;

  const torsions = Array.isArray(report.torsions) ? report.torsions : [];
  const torsHtml = torsions.length > 0
    ? `
      <div style="font-size:10.5px;font-weight:700;color:#334155">ROTATABLE BOND TORSIONS (${torsions.length})</div>
      <div style="max-height:125px;overflow:auto;border:1px solid #e2e8f0;border-radius:6px">
        <table style="width:100%;border-collapse:collapse;font-size:10.5px">
          <thead><tr style="background:#f8fafc;color:#475569;text-align:left">
            <th style="padding:3px 5px">Bond</th><th style="padding:3px 5px">Type</th><th style="padding:3px 5px">φ / Ideal</th><th style="padding:3px 5px">Strain</th>
          </tr></thead>
          <tbody>
            ${torsions.slice(0, 12).map((t) => {
              const col = t.severity === 'strained' ? '#dc2626' : t.severity === 'moderate' ? '#d97706' : '#16a34a';
              return `<tr style="border-top:1px solid #f1f5f9">
                <td style="padding:3px 5px;font-family:monospace;font-weight:600">${esc(t.bond_label)}</td>
                <td style="padding:3px 5px;color:#64748b">${esc(t.barrier_type)}</td>
                <td style="padding:3px 5px;font-family:monospace">${Number(t.dihedral_deg).toFixed(0)}° / ${Number(t.nearest_ideal_deg).toFixed(0)}°</td>
                <td style="padding:3px 5px;font-family:monospace;font-weight:700;color:${col}">${Number(t.strain_kcal_mol).toFixed(2)}</td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
    `
    : '<div class="kite-muted" style="font-size:11px">Rigid ligand (0 non-ring rotatable bonds).</div>';

  const poses = Array.isArray(report.pose_summaries) ? report.pose_summaries : [];
  const poseHtml = poses.length > 1
    ? `
      <div style="font-size:10.5px;font-weight:700;color:#334155">DOCKED POSE STRAIN COMPARISON</div>
      <div style="max-height:105px;overflow:auto;border:1px solid #e2e8f0;border-radius:6px">
        <table style="width:100%;border-collapse:collapse;font-size:10.5px">
          <thead><tr style="background:#f8fafc;color:#475569;text-align:left">
            <th style="padding:3px 5px">Pose</th><th style="padding:3px 5px">Strain</th><th style="padding:3px 5px">Red Bonds</th><th style="padding:3px 5px">Badge</th>
          </tr></thead>
          <tbody>
            ${poses.map((p) => {
              const ps = strainBadgeStyle(p.trust_badge);
              return `<tr style="border-top:1px solid #f1f5f9">
                <td style="padding:3px 5px;font-weight:600">${esc(p.label)}</td>
                <td style="padding:3px 5px;font-family:monospace;font-weight:700;color:${ps.fg}">${Number(p.total_strain_kcal_mol).toFixed(2)}</td>
                <td style="padding:3px 5px">${p.strained_torsion_count}</td>
                <td style="padding:3px 5px"><span style="background:${ps.bg};color:${ps.fg};padding:1px 5px;border-radius:4px;font-size:9.5px">${esc(ps.label)}</span></td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
    `
    : '';

  return kpis + torsHtml + poseHtml;
}

export function renderProtonationReportHtml(report) {
  if (!report) return '';
  const rs = riskStyle(report.rank_flip_risk);
  const kpis = `
    <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:4px">
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:5px;text-align:center">
        <div style="font-size:9.5px;color:#64748b">Dom. Charge</div>
        <div style="font-size:13px;font-weight:700;color:#0b63ce">${report.dominant_ligand_charge >= 0 ? '+' : ''}${report.dominant_ligand_charge}</div>
      </div>
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:5px;text-align:center">
        <div style="font-size:9.5px;color:#64748b">Ambiguous</div>
        <div style="font-size:13px;font-weight:700;color:${report.ambiguous_site_count > 0 ? '#b45309' : '#16a34a'}">${report.ambiguous_site_count}</div>
      </div>
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:5px;text-align:center">
        <div style="font-size:9.5px;color:#64748b">Max ΔScore</div>
        <div style="font-size:13px;font-weight:700;color:${rs.fg}">${Number(report.max_score_swing_kcal_mol).toFixed(2)}</div>
      </div>
    </div>
    <div style="background:${rs.bg};border:1px solid ${rs.border};color:${rs.fg};border-radius:6px;padding:5px 8px;font-size:11px;line-height:1.35">
      <strong>${esc(rs.label)}</strong> · ${esc(report.summary)}
    </div>
  `;

  const sites = Array.isArray(report.ionizable_sites) ? report.ionizable_sites : [];
  const sitesHtml = sites.length > 0
    ? `
      <div style="font-size:10.5px;font-weight:700;color:#334155">IONIZABLE &amp; TAUTOMERIC SITES (${sites.length})</div>
      <div style="max-height:105px;overflow:auto;border:1px solid #e2e8f0;border-radius:6px">
        <table style="width:100%;border-collapse:collapse;font-size:10px">
          <thead><tr style="background:#f8fafc;color:#475569;text-align:left">
            <th style="padding:3px 5px">Site</th><th style="padding:3px 5px">pKa</th><th style="padding:3px 5px">%Prot</th><th style="padding:3px 5px">State</th>
          </tr></thead>
          <tbody>
            ${sites.map((s) => `<tr style="border-top:1px solid #f1f5f9;${s.is_ambiguous_at_ph ? 'background:#fffbeb' : ''}">
              <td style="padding:3px 5px;font-weight:600">${esc(s.site_label)}</td>
              <td style="padding:3px 5px;font-family:monospace">${Number(s.estimated_pka).toFixed(1)}</td>
              <td style="padding:3px 5px;font-family:monospace">${Math.round(Number(s.fraction_protonated) * 100)}%</td>
              <td style="padding:3px 5px;color:${s.is_ambiguous_at_ph ? '#b45309' : '#334155'}">${esc(s.dominant_state)}${s.is_ambiguous_at_ph ? ' ⚠' : ''}</td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>
    `
    : '<div class="kite-muted" style="font-size:11px">No ionizable or tautomeric functional groups detected near assay pH.</div>';

  const scenarios = Array.isArray(report.scenarios) ? report.scenarios : [];
  const scenHtml = scenarios.length > 0
    ? `
      <div style="font-size:10.5px;font-weight:700;color:#334155">MICROSTATE SENSITIVITY MATRIX</div>
      <div style="max-height:135px;overflow:auto;border:1px solid #e2e8f0;border-radius:6px">
        <table style="width:100%;border-collapse:collapse;font-size:10px">
          <thead><tr style="background:#f8fafc;color:#475569;text-align:left">
            <th style="padding:3px 5px">Microstate</th><th style="padding:3px 5px">Pop</th><th style="padding:3px 5px">Score / Δ</th><th style="padding:3px 5px">Contact Flips</th>
          </tr></thead>
          <tbody>
            ${scenarios.map((sc) => {
              const ds = Number(sc.delta_score_kcal_mol || 0);
              const flipCol = sc.verdict === 'rank_flip_risk' ? '#dc2626' : sc.verdict === 'dominant' ? '#0b63ce' : '#475569';
              return `<tr style="border-top:1px solid #f1f5f9">
                <td style="padding:3px 5px;font-weight:600;color:${flipCol}">${esc(sc.label)}</td>
                <td style="padding:3px 5px;font-family:monospace">${Number(sc.boltzmann_weight_pct).toFixed(0)}%</td>
                <td style="padding:3px 5px;font-family:monospace">${Number(sc.vina_score_kcal_mol).toFixed(2)} (${ds >= 0 ? '+' : ''}${ds.toFixed(2)})</td>
                <td style="padding:3px 5px;color:#334155">${esc((sc.flipped_contacts || []).slice(0, 2).join('; ') || '—')}</td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
    `
    : '';

  return kpis + sitesHtml + scenHtml;
}

export function createTrustShieldController({
  rootEl,
  getComplexId,
  getCandidatePoses,
  onAnalyzePoseStrain,
  onAnalyzeProtonationSensitivity,
  onToggleStrainOverlay,
  onToast,
}) {
  const badgeEl = rootEl.querySelector('#trust-shield-badge');
  const tabStrainBtn = rootEl.querySelector('#trust-tab-strain-btn');
  const tabPhBtn = rootEl.querySelector('#trust-tab-ph-btn');
  const paneStrain = rootEl.querySelector('#trust-pane-strain');
  const panePh = rootEl.querySelector('#trust-pane-ph');

  const runStrainBtn = rootEl.querySelector('#trust-run-strain-btn');
  const clearStrainBtn = rootEl.querySelector('#trust-clear-strain-3d-btn');
  const strainResultsEl = rootEl.querySelector('#trust-strain-results');

  const phSlider = rootEl.querySelector('#trust-ph-slider');
  const phValEl = rootEl.querySelector('#trust-ph-val');
  const includeHisCb = rootEl.querySelector('#trust-include-his');
  const runPhBtn = rootEl.querySelector('#trust-run-ph-btn');
  const phResultsEl = rootEl.querySelector('#trust-ph-results');

  let lastStrain = null;
  let lastPh = null;
  let strainRev = 0;
  let phRev = 0;

  function switchSubTab(mode) {
    const isStrain = mode === 'strain';
    if (paneStrain) paneStrain.style.display = isStrain ? 'flex' : 'none';
    if (panePh) panePh.style.display = isStrain ? 'none' : 'flex';
    const paint = (btn, active) => {
      if (!btn) return;
      btn.style.background = active ? '#0b63ce' : '#fff';
      btn.style.color = active ? '#fff' : '#334155';
      btn.style.borderColor = active ? '#0b63ce' : '#cbd5e1';
      btn.style.fontWeight = active ? '600' : '500';
    };
    paint(tabStrainBtn, isStrain);
    paint(tabPhBtn, !isStrain);
  }

  tabStrainBtn?.addEventListener('click', () => switchSubTab('strain'));
  tabPhBtn?.addEventListener('click', () => switchSubTab('ph'));

  phSlider?.addEventListener('input', () => {
    if (phValEl) phValEl.textContent = Number(phSlider.value).toFixed(1);
  });

  let ligandTargetGuard = null;

  function renderGuardNotice(hostEl) {
    if (!hostEl || !ligandTargetGuard?.blocked) return;
    const cryBtn = ligandTargetGuard.canSelectCrystal
      ? `<div style="margin-top:5px"><button type="button" class="kite-btn sm soft kite-switch-crystal-btn">Switch to ${esc(ligandTargetGuard.crystalLabel || 'Crystal Ligand')}</button></div>`
      : '';
    hostEl.innerHTML = `<div role="status" style="color:#92400e;background:#fffbeb;border:1px solid #fcd34d;border-radius:6px;padding:6px 8px;font-size:11px;line-height:1.45">${esc(ligandTargetGuard.reason || 'Select a valid pose or Crystal ligand before running Trust Shield.')}${cryBtn}</div>`;
    hostEl.querySelector('.kite-switch-crystal-btn')?.addEventListener('click', () => {
      ligandTargetGuard?.onSelectCrystal?.();
    });
  }

  runStrainBtn?.addEventListener('click', async () => {
    if (ligandTargetGuard?.blocked) {
      renderGuardNotice(strainResultsEl);
      onToast?.(ligandTargetGuard.reason || 'Select a valid pose first.', 'warn');
      return;
    }
    const complexId = getComplexId?.();
    if (!complexId) {
      onToast?.('Load a protein-ligand complex before checking pose strain.', 'warn');
      return;
    }
    const reqRev = ++strainRev;
    if (badgeEl) badgeEl.textContent = 'Checking…';
    if (runStrainBtn) runStrainBtn.disabled = true;
    try {
      const candidatePoses = typeof getCandidatePoses === 'function' ? getCandidatePoses() : [];
      const report = await onAnalyzePoseStrain({
        complex_id: complexId,
        candidate_poses: candidatePoses,
      });
      if (reqRev !== strainRev) return;
      lastStrain = report;
      const st = strainBadgeStyle(report.trust_badge);
      if (badgeEl) badgeEl.textContent = `${Number(report.total_strain_kcal_mol).toFixed(1)} kcal · ${st.label}`;
      if (strainResultsEl) strainResultsEl.innerHTML = renderPoseStrainReportHtml(report);
      onToggleStrainOverlay?.(report.torsions || []);
      onToast?.(`Trust Shield: ${Number(report.total_strain_kcal_mol).toFixed(2)} kcal/mol strain (${st.label}) in ${report.compute_ms} ms.`, 'info');
    } catch (err) {
      if (reqRev !== strainRev) return;
      if (badgeEl) badgeEl.textContent = 'Error';
      if (strainResultsEl) {
        strainResultsEl.innerHTML = `<div style="color:#b91c1c;background:#fef2f2;border:1px solid #fecaca;border-radius:6px;padding:6px 8px;font-size:11px">${esc(err?.message || String(err))}</div>`;
      }
      onToast?.(`Pose strain failed: ${err?.message || err}`, 'error');
    } finally {
      if (reqRev === strainRev && runStrainBtn) runStrainBtn.disabled = Boolean(ligandTargetGuard?.blocked);
    }
  });

  clearStrainBtn?.addEventListener('click', () => {
    onToggleStrainOverlay?.([]);
  });

  runPhBtn?.addEventListener('click', async () => {
    if (ligandTargetGuard?.blocked) {
      renderGuardNotice(phResultsEl);
      onToast?.(ligandTargetGuard.reason || 'Select a valid pose first.', 'warn');
      return;
    }
    const complexId = getComplexId?.();
    if (!complexId) {
      onToast?.('Load a protein-ligand complex before running the pH matrix.', 'warn');
      return;
    }
    const reqRev = ++phRev;
    if (badgeEl) badgeEl.textContent = 'Scanning pH…';
    if (runPhBtn) runPhBtn.disabled = true;
    try {
      const report = await onAnalyzeProtonationSensitivity({
        complex_id: complexId,
        assay_ph: Number(phSlider?.value ?? 7.4),
        include_pocket_his: Boolean(includeHisCb?.checked ?? true),
      });
      if (reqRev !== phRev) return;
      lastPh = report;
      const rs = riskStyle(report.rank_flip_risk);
      if (badgeEl) badgeEl.textContent = `pH ${Number(report.assay_ph).toFixed(1)} · ${rs.label}`;
      if (phResultsEl) phResultsEl.innerHTML = renderProtonationReportHtml(report);
      onToast?.(`pH ${Number(report.assay_ph).toFixed(1)} Matrix: max swing ${Number(report.max_score_swing_kcal_mol).toFixed(2)} kcal/mol (${rs.label}).`, 'info');
    } catch (err) {
      if (reqRev !== phRev) return;
      if (badgeEl) badgeEl.textContent = 'Error';
      if (phResultsEl) {
        phResultsEl.innerHTML = `<div style="color:#b91c1c;background:#fef2f2;border:1px solid #fecaca;border-radius:6px;padding:6px 8px;font-size:11px">${esc(err?.message || String(err))}</div>`;
      }
      onToast?.(`pH sensitivity failed: ${err?.message || err}`, 'error');
    } finally {
      if (reqRev === phRev && runPhBtn) runPhBtn.disabled = Boolean(ligandTargetGuard?.blocked);
    }
  });

  return {
    reset() {
      strainRev += 1;
      phRev += 1;
      const blocked = Boolean(ligandTargetGuard?.blocked);
      if (runStrainBtn) runStrainBtn.disabled = blocked;
      if (runPhBtn) runPhBtn.disabled = blocked;
      lastStrain = null;
      lastPh = null;
      if (badgeEl) badgeEl.textContent = blocked ? 'No Pose' : 'Ready';
      if (strainResultsEl) strainResultsEl.innerHTML = '';
      if (phResultsEl) phResultsEl.innerHTML = '';
      if (blocked) {
        renderGuardNotice(strainResultsEl);
        renderGuardNotice(phResultsEl);
      }
      onToggleStrainOverlay?.([]);
    },
    setLigandTargetGuard(guard = null) {
      ligandTargetGuard = guard?.blocked ? { ...guard } : null;
      const blocked = Boolean(ligandTargetGuard);
      if (runStrainBtn) runStrainBtn.disabled = blocked;
      if (runPhBtn) runPhBtn.disabled = blocked;
      if (blocked) {
        strainRev += 1;
        phRev += 1;
        lastStrain = null;
        lastPh = null;
        if (badgeEl) badgeEl.textContent = 'No Pose';
        renderGuardNotice(strainResultsEl);
        renderGuardNotice(phResultsEl);
        onToggleStrainOverlay?.([]);
      } else {
        if (badgeEl && badgeEl.textContent === 'No Pose') badgeEl.textContent = 'Ready';
        if (strainResultsEl && strainResultsEl.querySelector('[role="status"]')) strainResultsEl.innerHTML = '';
        if (phResultsEl && phResultsEl.querySelector('[role="status"]')) phResultsEl.innerHTML = '';
      }
    },
    getLastStrainReport() {
      return lastStrain;
    },
    getLastProtonationReport() {
      return lastPh;
    },
  };
}
