// SPDX-License-Identifier: Apache-2.0
// Tab 2: Analyze & 3D — MedChem R-Group Explorer & Pure-Rust ADMET / QED / CNS-MPO / PAINS Panel.

const RGROUP_OPTIONS = [
  { id: 'ALL', label: '★ Sweep All 16 R-Groups (MMP Table)' },
  { id: 'F', label: '−F (Fluoro)' },
  { id: 'Cl', label: '−Cl (Chloro)' },
  { id: 'Br', label: '−Br (Bromo)' },
  { id: 'Me', label: '−CH3 (Methyl)' },
  { id: 'CF3', label: '−CF3 (Trifluoromethyl)' },
  { id: 'OH', label: '−OH (Hydroxyl)' },
  { id: 'OMe', label: '−OCH3 (Methoxy)' },
  { id: 'NH2', label: '−NH2 (Amino)' },
  { id: 'CN', label: '−CN (Cyano)' },
  { id: 'CONH2', label: '−CONH2 (Amide)' },
  { id: 'COOH', label: '−COOH (Carboxylate)' },
  { id: 'SO2NH2', label: '−SO2NH2 (Sulfonamide)' },
  { id: 'Et', label: '−Et (Ethyl)' },
  { id: 'iPr', label: '−iPr (Isopropyl)' },
  { id: 'cPr', label: '−cPr (Cyclopropyl)' },
  { id: 'Ph', label: '−Ph (Phenyl)' },
];

function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtSigned(v, dec = 2) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '0.00';
  return `${n >= 0 ? '+' : ''}${n.toFixed(dec)}`;
}

export function renderMedchemLabCardHtml() {
  const subOpts = RGROUP_OPTIONS.map((o) => `<option value="${o.id}">${esc(o.label)}</option>`).join('');
  return `
    <section class="kite-card" id="medchem-lab-card">
      <div class="kite-card-header">
        <span class="kite-card-title">MedChem R-Group &amp; ADMET Lab</span>
        <span class="kite-badge" id="medchem-badge">Idle</span>
      </div>
      <div style="display:flex;gap:6px;margin-bottom:6px">
        <button type="button" id="btn-medchem-analyze" class="kite-btn sm primary" style="flex:1">Profile Ligand ADMET &amp; Vectors</button>
      </div>
      <div id="medchem-admet-host" style="margin-bottom:8px">
        <div class="kite-muted" style="font-size:11px">RDKit-verified pure-Rust MW, Wildman–Crippen cLogP, Ertl TPSA, QED, CNS-MPO, PAINS alerts, plus exploratory 3D in-pocket R-group MMP ΔΔG triage (Beta).</div>
      </div>
      <div id="medchem-rgroup-controls" style="display:none;border-top:1px solid #e2e8f0;padding-top:7px">
        <div class="kite-field-row" style="gap:6px;margin-bottom:6px">
          <div style="flex:1;min-width:0">
            <label class="kite-label" for="medchem-vector-select">Exit Vector (Pocket Clearance)</label>
            <select id="medchem-vector-select" class="kite-select-sm" style="width:100%"></select>
          </div>
        </div>
        <div class="kite-field-row" style="gap:6px;margin-bottom:6px">
          <div style="flex:1;min-width:0">
            <label class="kite-label" for="medchem-sub-select">Substituent / MMP Sweep</label>
            <select id="medchem-sub-select" class="kite-select-sm" style="width:100%">${subOpts}</select>
          </div>
        </div>
        <div style="display:flex;gap:6px;margin-bottom:6px">
          <button type="button" id="btn-medchem-grow" class="kite-btn sm primary" style="flex:1">Grow &amp; Score ΔΔG</button>
          <button type="button" id="btn-medchem-clear" class="kite-btn sm">Clear 3D</button>
        </div>
        <div id="medchem-mmp-host"></div>
      </div>
    </section>
  `;
}

export function createMedchemLabController({
  root,
  onAnalyzeMedchem,
  onMutateRgroup,
  onPreviewAnalog3d,
  onClearAnalog3d,
  onSaveAnalogSdf,
  onRegisterAnalogLibrary,
  onFocusCoords,
}) {
  const badgeEl = root.querySelector('#medchem-badge');
  const analyzeBtn = root.querySelector('#btn-medchem-analyze');
  const admetHost = root.querySelector('#medchem-admet-host');
  const rgroupControls = root.querySelector('#medchem-rgroup-controls');
  const vectorSel = root.querySelector('#medchem-vector-select');
  const subSel = root.querySelector('#medchem-sub-select');
  const growBtn = root.querySelector('#btn-medchem-grow');
  const clearBtn = root.querySelector('#btn-medchem-clear');
  const mmpHost = root.querySelector('#medchem-mmp-host');

  let busy = false;
  let lastProfile = null;
  let lastDesign = null;
  let panelRev = 0;

  function setBadge(text, cls = '') {
    if (!badgeEl) return;
    badgeEl.textContent = text;
    badgeEl.className = `kite-badge ${cls}`.trim();
  }

  function renderAdmet(rep) {
    lastProfile = rep;
    if (!admetHost) return;
    if (!rep) {
      admetHost.innerHTML =
        '<div class="kite-muted" style="font-size:11px">Pure-Rust MW, cLogP, TPSA, QED, CNS-MPO, PAINS alerts, and 3D in-pocket R-group MMP explorer.</div>';
      if (rgroupControls) rgroupControls.style.display = 'none';
      setBadge('Idle');
      return;
    }
    const a = rep.admet;
    const qedCol = a.qed >= 0.6 ? '#15803d' : a.qed >= 0.35 ? '#b45309' : '#b91c1c';
    const ro5Text = a.lipinski_violations === 0 ? 'Ro5 Pass' : `Ro5 ${a.lipinski_violations} viol.`;
    setBadge(`QED ${Number(a.qed).toFixed(2)} · LE ${Number(rep.ligand_efficiency).toFixed(2)}`, a.qed >= 0.5 ? 'ok' : '');

    const alertHtml =
      a.alerts && a.alerts.length > 0
        ? `<div style="margin-top:5px;padding:4px 6px;border-radius:4px;background:#fef2f2;border:1px solid #fecaca;color:#991b1b;font-size:10.5px">${a.alerts.map((al) => `⚠ ${esc(al)}`).join('<br/>')}</div>`
        : `<div style="margin-top:4px;font-size:10.5px;color:#15803d">✓ Zero PAINS / Brenk structural alerts</div>`;

    admetHost.innerHTML = `
      <div style="border:1px solid #d6dde8;border-radius:6px;padding:7px 8px;background:#f8fafc">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">
          <strong style="font-size:11.5px;color:#0f172a">${esc(rep.ligand_name)} · ${esc(a.formula)}</strong>
          <span style="font-size:10.5px;font-weight:700;color:${qedCol}">QED ${Number(a.qed).toFixed(2)} · CNS ${Number(a.cns_mpo).toFixed(1)}/6</span>
        </div>
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:4px;font-size:10.5px;font-family:ui-monospace,Consolas,monospace;color:#334155">
          <div>MW <strong>${Number(a.molecular_weight).toFixed(1)}</strong></div>
          <div>cLogP <strong>${Number(a.clogp).toFixed(2)}</strong></div>
          <div>TPSA <strong>${Number(a.tpsa).toFixed(0)}</strong></div>
          <div>HBD/A <strong>${a.hbd}/${a.hba}</strong></div>
          <div>RotB <strong>${a.rotatable_bonds}</strong></div>
          <div>Fsp3 <strong>${Number(a.fsp3).toFixed(2)}</strong></div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:4px;font-size:10.5px;color:#475569">
          <span>${esc(ro5Text)}</span>
          <span>${a.veber_compliant ? 'Veber ✓' : 'Veber ✗'}</span>
          <span>SA ~${Number(a.sa_score_est).toFixed(1)}</span>
          <span>ΔG ${Number(rep.vina_score_kcal_mol).toFixed(2)}</span>
        </div>
        ${alertHtml}
      </div>
    `;

    const vectors = Array.isArray(rep.growth_vectors) ? rep.growth_vectors : [];
    if (vectorSel && rgroupControls) {
      if (vectors.length > 0) {
        rgroupControls.style.display = 'block';
        vectorSel.innerHTML = vectors
          .map(
            (v) =>
              `<option value="${v.atom_index}">${esc(v.atom_name)} (${esc(v.elem)}${v.is_aromatic ? ' Ar' : ''}) · ${Number(v.pocket_clearance_angstrom).toFixed(1)} Å space</option>`,
          )
          .join('');
      } else {
        rgroupControls.style.display = 'none';
      }
    }
  }

  function renderMmpResults(design) {
    lastDesign = design;
    if (!mmpHost) return;
    const analogs = Array.isArray(design?.analogs) ? design.analogs : [];
    if (analogs.length === 0) {
      mmpHost.innerHTML = '';
      return;
    }
    const rows = analogs
      .map((an, idx) => {
        const ddg = Number(an.ddg_kcal_mol || 0);
        const col = ddg <= -0.35 ? '#15803d' : ddg >= 0.4 ? '#b91c1c' : '#334155';
        const bg = ddg <= -0.35 ? '#f0fdf4' : '#ffffff';
        return `
          <div class="kite-mmp-row" data-idx="${idx}" style="border:1px solid #d6dde8;border-radius:5px;padding:5px 7px;background:${bg};margin-bottom:4px">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:4px">
              <strong style="font-size:11px;color:#0f172a">${esc(an.substituent_label)}</strong>
              <span style="font-size:11px;font-weight:700;color:${col};font-family:ui-monospace,Consolas,monospace">${esc(fmtSigned(ddg))} kcal/mol</span>
            </div>
            <div style="display:flex;gap:7px;flex-wrap:wrap;font-size:10px;color:#475569;font-family:ui-monospace,Consolas,monospace;margin-top:2px">
              <span>ΔHB ${esc(fmtSigned(an.delta_hbond))}</span>
              <span>ΔQED ${esc(fmtSigned(an.delta_qed))}</span>
              <span>ΔLogP ${esc(fmtSigned(an.delta_clogp))}</span>
              <span>+${an.gained_contact_count} ct</span>
            </div>
            <div style="display:flex;gap:4px;margin-top:4px">
              <button type="button" class="kite-btn sm kite-mmp-preview" data-idx="${idx}">Preview 3D</button>
              <button type="button" class="kite-btn sm primary kite-mmp-addlib" data-idx="${idx}">+ Library</button>
              <button type="button" class="kite-btn sm kite-mmp-sdf" data-idx="${idx}">.sdf</button>
            </div>
          </div>
        `;
      })
      .join('');

    mmpHost.innerHTML = `
      <div style="font-size:10.5px;color:#475569;margin-bottom:4px">
        Anchor <strong>${esc(design.anchor_atom_name)}</strong> · ${analogs.length} MMP analog(s) · ${design.compute_ms} ms
      </div>
      <div style="max-height:240px;overflow-y:auto">${rows}</div>
    `;

    mmpHost.querySelectorAll('.kite-mmp-preview').forEach((btn) => {
      btn.addEventListener('click', () => {
        const an = analogs[Number(btn.getAttribute('data-idx'))];
        if (an) onPreviewAnalog3d?.(an, design);
      });
    });
    mmpHost.querySelectorAll('.kite-mmp-addlib').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const an = analogs[Number(btn.getAttribute('data-idx'))];
        if (!an) return;
        btn.disabled = true;
        btn.textContent = 'Adding...';
        try {
          const ok = await onRegisterAnalogLibrary?.(an, design);
          btn.textContent = ok ? '✓ Added' : '+ Library';
        } finally {
          btn.disabled = false;
        }
      });
    });
    mmpHost.querySelectorAll('.kite-mmp-sdf').forEach((btn) => {
      btn.addEventListener('click', () => {
        const an = analogs[Number(btn.getAttribute('data-idx'))];
        if (an) onSaveAnalogSdf?.(an, design);
      });
    });
  }

  vectorSel?.addEventListener('change', () => {
    const idx = Number.parseInt(vectorSel.value || '', 10);
    const v = (lastProfile?.growth_vectors || []).find((x) => x.atom_index === idx);
    if (v?.coords) onFocusCoords?.(v.coords);
  });

  let ligandTargetGuard = null;
  function renderGuardNotice() {
    if (!admetHost || !ligandTargetGuard?.blocked) return;
    const cryBtn = ligandTargetGuard.canSelectCrystal
      ? `<div style="margin-top:5px"><button type="button" class="kite-btn sm soft kite-switch-crystal-btn">Switch to ${esc(ligandTargetGuard.crystalLabel || 'Crystal Ligand')}</button></div>`
      : '';
    admetHost.innerHTML = `<div role="status" style="color:#92400e;background:#fffbeb;border:1px solid #fcd34d;border-radius:6px;padding:6px 8px;font-size:11px;line-height:1.45">${esc(ligandTargetGuard.reason || 'Select a valid pose or Crystal ligand before running MedChem profiling.')}${cryBtn}</div>`;
    admetHost.querySelector('.kite-switch-crystal-btn')?.addEventListener('click', () => {
      ligandTargetGuard?.onSelectCrystal?.();
    });
  }

  analyzeBtn?.addEventListener('click', async () => {
    if (ligandTargetGuard?.blocked) {
      renderGuardNotice();
      return;
    }
    if (busy) return;
    const reqRev = ++panelRev;
    busy = true;
    analyzeBtn.disabled = true;
    setBadge('Profiling...', 'accent');
    try {
      const rep = await onAnalyzeMedchem?.();
      if (reqRev !== panelRev) return;
      if (rep) {
        lastDesign = null;
        if (mmpHost) mmpHost.innerHTML = '';
        renderAdmet(rep);
      } else {
        setBadge('Idle');
      }
    } catch (err) {
      if (reqRev !== panelRev) return;
      setBadge('Error', 'err');
      if (admetHost) {
        admetHost.innerHTML = `<div style="font-size:11px;color:#b91c1c">${esc(err?.message || String(err))}</div>`;
      }
    } finally {
      if (reqRev === panelRev) {
        busy = false;
        analyzeBtn.disabled = Boolean(ligandTargetGuard?.blocked);
      }
    }
  });

  growBtn?.addEventListener('click', async () => {
    if (ligandTargetGuard?.blocked) {
      renderGuardNotice();
      return;
    }
    if (busy) return;
    const anchorIdx = Number.parseInt(vectorSel?.value || '', 10);
    if (!Number.isFinite(anchorIdx)) return;
    const reqRev = ++panelRev;
    busy = true;
    growBtn.disabled = true;
    setBadge('Growing...', 'accent');
    try {
      const design = await onMutateRgroup?.({
        anchor_atom_index: anchorIdx,
        substituent_id: subSel?.value || 'ALL',
        register_in_library: false,
      });
      if (reqRev !== panelRev) return;
      if (design) {
        renderMmpResults(design);
        const best = design.analogs?.[0];
        if (best) {
          setBadge(`Best ${best.substituent_id} ${fmtSigned(best.ddg_kcal_mol)}`, best.ddg_kcal_mol < 0 ? 'ok' : '');
          onPreviewAnalog3d?.(best, design);
        }
      } else {
        setBadge('Idle');
      }
    } catch (err) {
      if (reqRev !== panelRev) return;
      setBadge('Error', 'err');
      if (mmpHost) {
        mmpHost.innerHTML = `<div style="font-size:11px;color:#b91c1c">${esc(err?.message || String(err))}</div>`;
      }
    } finally {
      if (reqRev === panelRev) {
        busy = false;
        growBtn.disabled = Boolean(ligandTargetGuard?.blocked);
      }
    }
  });

  clearBtn?.addEventListener('click', () => {
    onClearAnalog3d?.();
  });

  return {
    renderAdmet,
    renderMmpResults,
    reset() {
      panelRev += 1;
      busy = false;
      const blocked = Boolean(ligandTargetGuard?.blocked);
      if (analyzeBtn) analyzeBtn.disabled = blocked;
      if (growBtn) growBtn.disabled = blocked;
      lastDesign = null;
      if (vectorSel) vectorSel.innerHTML = '';
      renderAdmet(null);
      if (mmpHost) mmpHost.innerHTML = '';
      if (blocked) {
        setBadge('No Pose');
        renderGuardNotice();
      }
      onClearAnalog3d?.();
    },
    setLigandTargetGuard(guard = null) {
      ligandTargetGuard = guard?.blocked ? { ...guard } : null;
      const blocked = Boolean(ligandTargetGuard);
      if (analyzeBtn) analyzeBtn.disabled = blocked;
      if (growBtn) growBtn.disabled = blocked;
      if (blocked) {
        panelRev += 1;
        busy = false;
        lastDesign = null;
        if (vectorSel) vectorSel.innerHTML = '';
        renderAdmet(null);
        if (mmpHost) mmpHost.innerHTML = '';
        setBadge('No Pose');
        renderGuardNotice();
        onClearAnalog3d?.();
      } else {
        setBadge('Idle');
        if (admetHost && admetHost.querySelector('[role="status"]')) renderAdmet(null);
      }
    },
    getLastProfile: () => lastProfile,
    getLastDesign: () => lastDesign,
  };
}
