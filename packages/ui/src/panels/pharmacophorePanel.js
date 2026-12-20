// SPDX-License-Identifier: Apache-2.0
// Tab 2: Analyze & 3D — 3D Static & MD-Dynamic Pharmacophore Builder + Fast Library Pre-Screener.

const KIND_STYLES = {
  hbd: { bg: '#cffafe', fg: '#0e7490', label: 'HBD' },
  hba: { bg: '#ffe4e6', fg: '#be123c', label: 'HBA' },
  aromatic: { bg: '#ede9fe', fg: '#6d28d9', label: 'Arom' },
  hydrophobic: { bg: '#fef3c7', fg: '#b45309', label: 'Hyd' },
  cationic: { bg: '#dbeafe', fg: '#1d4ed8', label: 'Cat+' },
  anionic: { bg: '#fee2e2', fg: '#b91c1c', label: 'Ani−' },
  halogen: { bg: '#d1fae5', fg: '#047857', label: 'Hal' },
  metal: { bg: '#ccfbf1', fg: '#0f766e', label: 'Met' },
};

function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderPharmacophoreCardHtml() {
  return `
    <section class="kite-card" id="pharmacophore-card">
      <div class="kite-card-header">
        <span class="kite-card-title">3D Pharmacophore &amp; Pre-Screen</span>
        <span class="kite-badge" id="pharm-badge">Idle</span>
      </div>
      <div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:6px">
        <button type="button" id="btn-pharm-extract" class="kite-btn sm primary" style="flex:1">Extract 3D Model</button>
        <button type="button" id="btn-pharm-extract-md" class="kite-btn sm" title="Extract dynamic pharmacophore from active MD SID (≥50% occupancy)">From MD SID</button>
        <button type="button" id="btn-pharm-clear" class="kite-btn sm">Hide</button>
      </div>
      <div id="pharm-features-host" style="margin-bottom:6px">
        <div class="kite-muted" style="font-size:11px">Extract weighted 3D pharmacophore spheres from complex contacts or MD occupancy and pre-screen your ligand library in milliseconds.</div>
      </div>
      <div id="pharm-screen-bar" style="display:none;border-top:1px solid #e2e8f0;padding-top:6px">
        <div style="display:flex;gap:5px;align-items:center;margin-bottom:6px">
          <button type="button" id="btn-pharm-screen" class="kite-btn sm primary" style="flex:1">Pre-Screen Ligand Library</button>
          <button type="button" id="btn-pharm-send-batch" class="kite-btn sm" disabled>→ Batch Dock Hits</button>
        </div>
        <div id="pharm-hits-host"></div>
      </div>
    </section>
  `;
}

export function createPharmacophoreController({
  root,
  onExtractPharmacophore,
  onScreenLibrary,
  onToggleOverlay,
  onFocusFeature,
  onSendHitsToBatch,
}) {
  const badgeEl = root.querySelector('#pharm-badge');
  const extractBtn = root.querySelector('#btn-pharm-extract');
  const extractMdBtn = root.querySelector('#btn-pharm-extract-md');
  const clearBtn = root.querySelector('#btn-pharm-clear');
  const featsHost = root.querySelector('#pharm-features-host');
  const screenBar = root.querySelector('#pharm-screen-bar');
  const screenBtn = root.querySelector('#btn-pharm-screen');
  const sendBatchBtn = root.querySelector('#btn-pharm-send-batch');
  const hitsHost = root.querySelector('#pharm-hits-host');

  let busy = false;
  let currentModel = null;
  let enabledIds = new Set();
  let lastScreen = null;
  let panelRev = 0;

  function setBadge(text, cls = '') {
    if (!badgeEl) return;
    badgeEl.textContent = text;
    badgeEl.className = `kite-badge ${cls}`.trim();
  }

  function activeFeatures() {
    return (currentModel?.features || []).filter((f) => enabledIds.has(f.id));
  }

  function renderModel(model) {
    currentModel = model;
    enabledIds = new Set((model?.features || []).map((f) => f.id));
    lastScreen = null;
    if (sendBatchBtn) sendBatchBtn.disabled = true;
    if (hitsHost) hitsHost.innerHTML = '';

    if (!featsHost) return;
    if (!model || !model.features?.length) {
      featsHost.innerHTML =
        '<div class="kite-muted" style="font-size:11px">No 3D pharmacophore features found on the active ligand/MD session.</div>';
      if (screenBar) screenBar.style.display = 'none';
      setBadge('Idle');
      onToggleOverlay?.([]);
      return;
    }

    setBadge(`${model.features.length} features${model.is_dynamic_md ? ' · MD' : ''}`, 'ok');
    if (screenBar) screenBar.style.display = 'block';

    featsHost.innerHTML = `
      <div style="font-size:10.5px;color:#475569;margin-bottom:4px">${esc(model.source_label)} · ${model.compute_ms} ms</div>
      <div style="display:flex;flex-direction:column;gap:3px;max-height:175px;overflow-y:auto">
        ${model.features
          .map((f) => {
            const st = KIND_STYLES[f.kind] || { bg: '#e2e8f0', fg: '#334155', label: f.kind };
            return `
              <label style="display:flex;align-items:center;gap:5px;font-size:10.5px;padding:3px 5px;border:1px solid #e2e8f0;border-radius:4px;background:#fff;cursor:pointer">
                <input type="checkbox" class="kite-pharm-chk" data-fid="${esc(f.id)}" checked />
                <span style="padding:1px 5px;border-radius:3px;font-weight:700;font-size:9.5px;background:${st.bg};color:${st.fg}">${esc(st.label)}</span>
                <span class="kite-pharm-lbl" data-fid="${esc(f.id)}" style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(f.label)}</span>
                <span style="font-family:ui-monospace,Consolas,monospace;color:#64748b">${Math.round(Number(f.weight || 0) * 100)}%</span>
              </label>
            `;
          })
          .join('')}
      </div>
    `;

    featsHost.querySelectorAll('.kite-pharm-chk').forEach((chk) => {
      chk.addEventListener('change', () => {
        const fid = chk.getAttribute('data-fid');
        if (chk.checked) enabledIds.add(fid);
        else enabledIds.delete(fid);
        onToggleOverlay?.(activeFeatures());
      });
    });
    featsHost.querySelectorAll('.kite-pharm-lbl').forEach((el) => {
      el.addEventListener('click', (ev) => {
        ev.preventDefault();
        const f = model.features.find((x) => x.id === el.getAttribute('data-fid'));
        if (f) onFocusFeature?.(f);
      });
    });

    onToggleOverlay?.(activeFeatures());
  }

  function renderScreenResults(rep) {
    lastScreen = rep;
    if (!hitsHost) return;
    const hits = Array.isArray(rep?.hits) ? rep.hits : [];
    if (sendBatchBtn) sendBatchBtn.disabled = hits.length === 0;
    if (hits.length === 0) {
      hitsHost.innerHTML =
        '<div class="kite-muted" style="font-size:11px">No library ligands matched the active pharmacophore features.</div>';
      return;
    }
    hitsHost.innerHTML = `
      <div style="font-size:10.5px;color:#475569;margin-bottom:4px">
        ${hits.length}/${rep.screened_ligands} hits · ${rep.compute_ms} ms
      </div>
      <div style="max-height:165px;overflow-y:auto;border:1px solid #e2e8f0;border-radius:5px">
        <table class="kite-table" style="font-size:10.5px">
          <thead><tr><th>#</th><th>Ligand</th><th class="num">Fit</th><th class="num">Match</th></tr></thead>
          <tbody>
            ${hits
              .slice(0, 25)
              .map(
                (h) => `
                  <tr>
                    <td>${h.rank}</td>
                    <td style="max-width:110px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(h.ligand_name)}">${esc(h.ligand_name)}</td>
                    <td class="num" style="font-weight:700;color:${h.fitness_score >= 0.7 ? '#15803d' : '#0b63ce'}">${Number(h.fitness_score).toFixed(2)}</td>
                    <td class="num">${h.matched_features}/${h.total_features}</td>
                  </tr>
                `,
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  let ligandTargetGuard = null;
  function renderGuardNotice() {
    if (!featsHost || !ligandTargetGuard?.blocked) return;
    const cryBtn = ligandTargetGuard.canSelectCrystal
      ? `<div style="margin-top:5px"><button type="button" class="kite-btn sm soft kite-switch-crystal-btn">Switch to ${esc(ligandTargetGuard.crystalLabel || 'Crystal Ligand')}</button></div>`
      : '';
    featsHost.innerHTML = `<div role="status" style="color:#92400e;background:#fffbeb;border:1px solid #fcd34d;border-radius:6px;padding:6px 8px;font-size:11px;line-height:1.45">${esc(ligandTargetGuard.reason || 'Select a valid pose or Crystal ligand before extracting a complex pharmacophore.')}${cryBtn}</div>`;
    featsHost.querySelector('.kite-switch-crystal-btn')?.addEventListener('click', () => {
      ligandTargetGuard?.onSelectCrystal?.();
    });
  }

  async function runExtract(fromMd) {
    if (!fromMd && ligandTargetGuard?.blocked) {
      renderGuardNotice();
      return;
    }
    if (busy) return;
    const reqRev = ++panelRev;
    busy = true;
    if (extractBtn) extractBtn.disabled = true;
    if (extractMdBtn) extractMdBtn.disabled = true;
    setBadge('Extracting...', 'accent');
    try {
      const model = await onExtractPharmacophore?.({ fromMd });
      if (reqRev !== panelRev) return;
      if (model) renderModel(model);
      else setBadge('Idle');
    } catch (err) {
      if (reqRev !== panelRev) return;
      setBadge('Error', 'err');
      if (featsHost) {
        featsHost.innerHTML = `<div style="font-size:11px;color:#b91c1c">${esc(err?.message || String(err))}</div>`;
      }
    } finally {
      if (reqRev === panelRev) {
        busy = false;
        if (extractBtn) extractBtn.disabled = Boolean(ligandTargetGuard?.blocked);
        if (extractMdBtn) extractMdBtn.disabled = false;
      }
    }
  }

  extractBtn?.addEventListener('click', () => void runExtract(false));
  extractMdBtn?.addEventListener('click', () => void runExtract(true));
  clearBtn?.addEventListener('click', () => onToggleOverlay?.([]));

  screenBtn?.addEventListener('click', async () => {
    const feats = activeFeatures();
    if (busy || feats.length === 0) return;
    const reqRev = ++panelRev;
    busy = true;
    screenBtn.disabled = true;
    setBadge('Screening...', 'accent');
    try {
      const rep = await onScreenLibrary?.({
        features: feats,
        min_matched_features: Math.min(3, feats.length),
      });
      if (reqRev !== panelRev) return;
      if (rep) {
        renderScreenResults(rep);
        setBadge(`${rep.hits.length} hits (${rep.compute_ms} ms)`, 'ok');
      } else {
        setBadge('Idle');
      }
    } catch (err) {
      if (reqRev !== panelRev) return;
      setBadge('Error', 'err');
      if (hitsHost) {
        hitsHost.innerHTML = `<div style="font-size:11px;color:#b91c1c">${esc(err?.message || String(err))}</div>`;
      }
    } finally {
      if (reqRev === panelRev) {
        busy = false;
        screenBtn.disabled = false;
      }
    }
  });

  sendBatchBtn?.addEventListener('click', () => {
    if (!lastScreen?.hits?.length) return;
    onSendHitsToBatch?.(lastScreen.hits.map((h) => h.ligand_id));
  });

  return {
    renderModel,
    renderScreenResults,
    reset() {
      panelRev += 1;
      busy = false;
      const blocked = Boolean(ligandTargetGuard?.blocked);
      if (extractBtn) extractBtn.disabled = blocked;
      if (extractMdBtn) extractMdBtn.disabled = false;
      if (screenBtn) screenBtn.disabled = false;
      renderModel(null);
      if (blocked) {
        setBadge('No Pose');
        renderGuardNotice();
      }
    },
    setLigandTargetGuard(guard = null) {
      ligandTargetGuard = guard?.blocked ? { ...guard } : null;
      const blocked = Boolean(ligandTargetGuard);
      if (extractBtn) extractBtn.disabled = blocked;
      if (blocked) {
        panelRev += 1;
        busy = false;
        renderModel(null);
        setBadge('No Pose');
        renderGuardNotice();
      } else {
        setBadge('Idle');
        if (featsHost && featsHost.querySelector('[role="status"]')) renderModel(null);
      }
    },
    getModel: () => currentModel,
  };
}
