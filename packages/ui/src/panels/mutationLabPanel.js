// SPDX-License-Identifier: Apache-2.0
// Tab 2: Analyze & 3D — In-Silico Point Mutation & Alanine/Resistance Scanning Lab Panel.

const STANDARD_AA_OPTIONS = [
  { code3: 'ALA', code1: 'A', name: 'Alanine (A · small)' },
  { code3: 'ILE', code1: 'I', name: 'Isoleucine (I · bulky)' },
  { code3: 'VAL', code1: 'V', name: 'Valine (V · branched)' },
  { code3: 'LEU', code1: 'L', name: 'Leucine (L · hydrophobic)' },
  { code3: 'MET', code1: 'M', name: 'Methionine (M · hydrophobic)' },
  { code3: 'PHE', code1: 'F', name: 'Phenylalanine (F · aromatic)' },
  { code3: 'TYR', code1: 'Y', name: 'Tyrosine (Y · aromatic)' },
  { code3: 'TRP', code1: 'W', name: 'Tryptophan (W · bulky aromatic)' },
  { code3: 'SER', code1: 'S', name: 'Serine (S · polar)' },
  { code3: 'THR', code1: 'T', name: 'Threonine (T · polar)' },
  { code3: 'ASN', code1: 'N', name: 'Asparagine (N · polar)' },
  { code3: 'GLN', code1: 'Q', name: 'Glutamine (Q · polar)' },
  { code3: 'CYS', code1: 'C', name: 'Cysteine (C · thiol)' },
  { code3: 'ASP', code1: 'D', name: 'Aspartate (D · acidic −)' },
  { code3: 'GLU', code1: 'E', name: 'Glutamate (E · acidic −)' },
  { code3: 'LYS', code1: 'K', name: 'Lysine (K · basic +)' },
  { code3: 'ARG', code1: 'R', name: 'Arginine (R · basic +)' },
  { code3: 'HIS', code1: 'H', name: 'Histidine (H · aromatic +)' },
  { code3: 'GLY', code1: 'G', name: 'Glycine (G · backbone)' },
  { code3: 'PRO', code1: 'P', name: 'Proline (P · cyclic)' },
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

function classificationStyle(cls) {
  switch (cls) {
    case 'resistance_strong':
      return { bg: '#fee2e2', fg: '#b91c1c', border: '#fca5a5', label: 'Strong Resistance' };
    case 'destabilizing':
      return { bg: '#fef3c7', fg: '#b45309', border: '#fcd34d', label: 'Destabilizing' };
    case 'stabilizing':
      return { bg: '#dcfce7', fg: '#15803d', border: '#86efac', label: 'Stabilizing' };
    default:
      return { bg: '#f1f5f9', fg: '#475569', border: '#cbd5e1', label: 'Neutral' };
  }
}

/**
 * Renders a crisp publication-grade horizontal SVG bar chart of binding-pocket Alanine scan hotspots.
 */
export function renderAlanineScanChartSvg(report) {
  const rows = Array.isArray(report?.rows) ? report.rows.slice(0, 18) : [];
  if (rows.length === 0) {
    return '<div class="kite-muted" style="font-size:11px;padding:6px 0">No pocket residues within cutoff.</div>';
  }
  const rowH = 20;
  const topPad = 22;
  const botPad = 14;
  const w = 310;
  const h = topPad + rows.length * rowH + botPad;
  const labelW = 78;
  const valW = 54;
  const plotW = w - labelW - valW - 10;

  let minVal = 0;
  let maxVal = 1.2;
  for (const r of rows) {
    const v = Number(r.ddg_kcal_mol || 0);
    if (v < minVal) minVal = v;
    if (v > maxVal) maxVal = v;
  }
  const span = Math.max(0.6, maxVal - minVal);
  const zeroX = labelW + ((0 - minVal) / span) * plotW;

  const bars = rows
    .map((r, i) => {
      const y = topPad + i * rowH;
      const v = Number(r.ddg_kcal_mol || 0);
      const xEnd = labelW + ((v - minVal) / span) * plotW;
      const bx = Math.min(zeroX, xEnd);
      const bw = Math.max(2, Math.abs(xEnd - zeroX));
      const fill = v >= 1.5 ? '#dc2626' : v >= 0.8 ? '#ea580c' : v <= -0.5 ? '#16a34a' : '#64748b';
      const title = `${r.mutation_label} (${r.wt_res_name}→${r.mut_res_name}): ΔΔG ${fmtSigned(v)} kcal/mol · ΔHB ${fmtSigned(r.delta_hbond)} · Lost ${r.lost_contact_count}`;
      return `<g class="kite-alascan-bar" data-chain="${esc(r.chain)}" data-res-seq="${r.res_seq}" style="cursor:pointer">
        <title>${esc(title)}</title>
        <rect x="0" y="${y}" width="${w}" height="${rowH - 2}" fill="transparent"/>
        <text x="${labelW - 6}" y="${y + 13}" text-anchor="end" font-size="10.5" font-weight="${r.is_hotspot ? '700' : '500'}" fill="${r.is_hotspot ? '#991b1b' : '#334155'}" font-family="ui-monospace,Consolas,monospace">${esc(r.mutation_label)}</text>
        <rect x="${bx.toFixed(1)}" y="${y + 3}" width="${bw.toFixed(1)}" height="${rowH - 7}" rx="2.5" fill="${fill}" opacity="0.88"/>
        <text x="${w - 4}" y="${y + 13}" text-anchor="end" font-size="10" font-weight="600" fill="${fill}" font-family="ui-monospace,Consolas,monospace">${esc(fmtSigned(v))}</text>
      </g>`;
    })
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="100%" style="display:block;max-height:320px;overflow:visible">
    <text x="${labelW}" y="13" font-size="9.5" font-weight="600" fill="#64748b">Hotspot ΔΔG (kcal/mol · + destabilizing)</text>
    <line x1="${zeroX.toFixed(1)}" y1="${topPad - 2}" x2="${zeroX.toFixed(1)}" y2="${h - botPad}" stroke="#94a3b8" stroke-width="1" stroke-dasharray="3,2"/>
    ${bars}
  </svg>`;
}

export function renderMutationLabCardHtml() {
  const aaOpts = STANDARD_AA_OPTIONS.map(
    (a) => `<option value="${a.code3}">${esc(a.name)}</option>`,
  ).join('');
  return `
    <section class="kite-card" id="mutation-lab-card">
      <div class="kite-card-header">
        <span class="kite-card-title" style="display:inline-flex;align-items:center;gap:5px">Mutation &amp; Resistance Lab <span style="background:#fef3c7;color:#92400e;border:1px solid #fcd34d;font-size:9px;padding:0 4px;border-radius:4px;font-weight:700">Beta</span></span>
        <span class="kite-badge" id="mut-lab-badge">Ready</span>
      </div>
      <div class="kite-muted" style="font-size:10.5px;margin-bottom:6px;line-height:1.35">
        Rigid-backbone Vina-score <strong>ranking &amp; resistance pre-screening</strong> (not quantitative ΔΔG; steric <em>Strong Resistance</em> flags carry highest signal).
      </div>
      <div class="kite-field-row" style="gap:6px;margin-bottom:6px">
        <div style="flex:1;min-width:0">
          <label class="kite-label" for="mut-residue-select">Target Residue</label>
          <select id="mut-residue-select" class="kite-select-sm" style="width:100%" aria-label="Target Residue"></select>
        </div>
        <div style="flex:1;min-width:0">
          <label class="kite-label" for="mut-target-aa">Mutate To</label>
          <select id="mut-target-aa" class="kite-select-sm" style="width:100%" aria-label="Target Amino Acid">${aaOpts}</select>
        </div>
      </div>
      <div style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:8px">
        <button type="button" class="kite-btn sm kite-mut-quick" data-aa="ALA">→ Ala</button>
        <button type="button" class="kite-btn sm kite-mut-quick" data-aa="ILE">→ Ile</button>
        <button type="button" class="kite-btn sm kite-mut-quick" data-aa="VAL">→ Val</button>
        <button type="button" class="kite-btn sm kite-mut-quick" data-aa="PHE">→ Phe</button>
        <button type="button" class="kite-btn sm kite-mut-quick" data-aa="GLY">→ Gly</button>
      </div>
      <div style="display:flex;gap:6px;margin-bottom:6px">
        <button type="button" id="btn-run-point-mutation" class="kite-btn primary sm" style="flex:1">Mutate &amp; Score ΔΔG</button>
        <button type="button" id="btn-clear-mutation-overlay" class="kite-btn sm" title="Clear 3D mutation overlay">Clear</button>
      </div>
      <div id="mut-result-host" style="margin-bottom:8px"></div>
      <div style="border-top:1px solid #e2e8f0;padding-top:8px;margin-top:4px">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:6px">
          <span style="font-size:11px;font-weight:700;color:#334155">POCKET ALANINE SCAN (5 Å)</span>
          <div style="display:flex;gap:4px">
            <button type="button" id="btn-run-alanine-scan" class="kite-btn sm">Scan Hotspots</button>
            <button type="button" id="btn-export-alascan-csv" class="kite-btn sm" disabled>CSV</button>
          </div>
        </div>
        <div id="mut-alascan-host">
          <div class="kite-muted" style="font-size:11px">Run a 5 Å pocket Alanine scan to rank energetic binding hotspots.</div>
        </div>
      </div>
      <details id="mutation-lab-validation-details" class="kite-details" style="margin-top:6px;">
        <summary>Validation &amp; limits (prior audit)</summary>
        <div class="kite-muted" style="font-size:10px;line-height:1.4;margin-top:4px;overflow-wrap:anywhere;">
          Prior independent audit (19.12.2026; benchmark reference, not quantitative &Delta;&Delta;G): Against <strong>402</strong> Platinum binding-site mutations, predicted &Delta;&Delta;G showed weak rank correlation with experiment (<strong>Spearman &rho; = 0.14</strong>, 95% CI &minus;0.01 to 0.27; median predicted +0.18 vs experimental +0.65 kcal/mol). Intended for qualitative <strong>ranking and resistance pre-screening</strong> only; steric <em>Strong Resistance</em> flags carry the strongest signal (experimental median 1.52 kcal/mol, n = 22). Source: <code>docs/08_SCIENTIFIC_VALIDATION_REPORT.md</code> &amp; Claude beta audit (<code>beta_platinum</code>).
        </div>
      </details>
    </section>
  `;
}

export function createMutationLabController({
  root,
  onMutateResidue,
  onRunAlanineScan,
  onClearOverlay,
  onFocusResidue,
  onLoadRegisteredMutant,
  onSaveMutantPdb,
  onExportCsv,
}) {
  const badgeEl = root.querySelector('#mut-lab-badge');
  const resSelect = root.querySelector('#mut-residue-select');
  const aaSelect = root.querySelector('#mut-target-aa');
  const runBtn = root.querySelector('#btn-run-point-mutation');
  const clearBtn = root.querySelector('#btn-clear-mutation-overlay');
  const resultHost = root.querySelector('#mut-result-host');
  const scanBtn = root.querySelector('#btn-run-alanine-scan');
  const csvBtn = root.querySelector('#btn-export-alascan-csv');
  const scanHost = root.querySelector('#mut-alascan-host');

  let busy = false;
  let lastMutationReport = null;
  let lastScanReport = null;
  let residueEntries = [];
  let panelRev = 0;
  let ligandTargetGuard = null;

  function setBadge(text, cls = '') {
    if (!badgeEl) return;
    badgeEl.textContent = text;
    badgeEl.className = `kite-badge ${cls}`.trim();
  }

  function setBusy(flag, label = 'Working...') {
    busy = Boolean(flag);
    const blocked = Boolean(ligandTargetGuard?.blocked);
    if (runBtn) runBtn.disabled = busy || blocked || residueEntries.length === 0;
    if (scanBtn) scanBtn.disabled = busy || blocked;
    if (busy) setBadge(label, 'accent');
  }

  function populateResidues(sequenceReport) {
    if (!resSelect) return;
    const prev = resSelect.value;
    residueEntries = [];
    const pocket = [];
    const other = [];
    for (const ch of sequenceReport?.chains || []) {
      for (const r of ch.residues || []) {
        const entry = {
          key: `${r.chain}:${r.res_seq}:${r.ins_code || ''}`,
          chain: r.chain,
          res_seq: r.res_seq,
          ins_code: r.ins_code || '',
          res_name: r.res_name,
          code1: r.code1,
          is_pocket: Boolean(r.is_pocket),
        };
        residueEntries.push(entry);
        if (entry.is_pocket) pocket.push(entry);
        else other.push(entry);
      }
    }
    const renderOpt = (e) =>
      `<option value="${esc(e.key)}">${esc(`${e.chain}:${e.res_name}${e.res_seq} (${e.code1})${e.is_pocket ? ' ★' : ''}`)}</option>`;
    let html = '';
    if (pocket.length > 0) {
      html += `<optgroup label="Binding Pocket (5 Å · ${pocket.length})">${pocket.map(renderOpt).join('')}</optgroup>`;
    }
    if (other.length > 0) {
      html += `<optgroup label="Other Residues (${other.length})">${other.slice(0, 400).map(renderOpt).join('')}</optgroup>`;
    }
    resSelect.innerHTML = html || '<option value="">No residues</option>';
    if (prev && residueEntries.some((e) => e.key === prev)) {
      resSelect.value = prev;
    } else if (pocket.length > 0) {
      resSelect.value = pocket[0].key;
    }
    if (runBtn) runBtn.disabled = busy || Boolean(ligandTargetGuard?.blocked) || residueEntries.length === 0;
  }

  function selectResidue(chain, resSeq) {
    if (!resSelect) return;
    const found = residueEntries.find((e) => e.chain === chain && Number(e.res_seq) === Number(resSeq));
    if (found) {
      resSelect.value = found.key;
    }
  }

  function parseSelectedSpec() {
    const val = resSelect?.value || '';
    const [chain, resSeqStr, insCode = ''] = val.split(':');
    const res_seq = Number.parseInt(resSeqStr, 10);
    if (!chain || !Number.isFinite(res_seq)) return null;
    return {
      chain,
      res_seq,
      ins_code: insCode,
      target_res_name: aaSelect?.value || 'ALA',
    };
  }

  function renderMutationReport(report) {
    lastMutationReport = report;
    if (!resultHost) return;
    if (!report) {
      resultHost.innerHTML = '';
      setBadge('Ready');
      return;
    }
    const st = classificationStyle(report.classification);
    setBadge(`${report.short_label} ${fmtSigned(report.ddg_kcal_mol)}`, report.ddg_kcal_mol >= 0.8 ? 'warn' : 'ok');
    const lostTags = (report.lost_interactions || [])
      .slice(0, 6)
      .map(
        (r) =>
          `<span style="display:inline-block;padding:1px 5px;border-radius:4px;background:#fee2e2;color:#991b1b;font-size:10px;text-decoration:line-through;margin:1px">${esc(`${r.kind} ${r.protein_atom}–${r.ligand_atom}`)}</span>`,
      )
      .join('');
    const gainedTags = (report.gained_interactions || [])
      .slice(0, 6)
      .map(
        (r) =>
          `<span style="display:inline-block;padding:1px 5px;border-radius:4px;background:#dcfce7;color:#166534;font-size:10px;margin:1px">${esc(`+${r.kind} ${r.protein_atom}–${r.ligand_atom}`)}</span>`,
      )
      .join('');
    const clashRows = (report.clashes || [])
      .slice(0, 5)
      .map(
        (c) =>
          `<div style="font-size:10.5px;color:#b91c1c;font-family:ui-monospace,Consolas,monospace">⚠ ${esc(c.protein_atom)} ↔ ${esc(c.partner_label)} (${Number(c.distance_angstrom).toFixed(2)} Å · −${Number(c.overlap_angstrom).toFixed(2)} Å)</div>`,
      )
      .join('');

    resultHost.innerHTML = `
      <div style="border:1px solid ${st.border};background:${st.bg};border-radius:6px;padding:7px 8px">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
          <strong style="font-size:12px;color:#0f172a">${esc(report.mutation_label)}</strong>
          <span style="font-size:11px;font-weight:700;color:${st.fg}">${esc(fmtSigned(report.ddg_kcal_mol))} kcal/mol · ${esc(st.label)}</span>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:4px;font-size:10.5px;color:#334155;font-family:ui-monospace,Consolas,monospace">
          <span>ΔHB ${esc(fmtSigned(report.delta_hbond))}</span>
          <span>ΔHyd ${esc(fmtSigned(report.delta_hydrophobic))}</span>
          <span>ΔClash ${esc(fmtSigned(report.delta_repulsion))}</span>
          <span>Rot #${report.rotamer_rank}/${report.rotamers_evaluated}</span>
        </div>
        ${lostTags || gainedTags ? `<div style="margin-top:5px">${lostTags}${gainedTags}</div>` : ''}
        ${clashRows ? `<div style="margin-top:5px">${clashRows}</div>` : ''}
        <div style="display:flex;gap:5px;margin-top:7px;flex-wrap:wrap">
          <button type="button" id="btn-mut-open-3d" class="kite-btn sm primary">Load Mutant Complex</button>
          <button type="button" id="btn-mut-save-pdb" class="kite-btn sm">Save .pdb</button>
        </div>
      </div>
    `;

    resultHost.querySelector('#btn-mut-open-3d')?.addEventListener('click', () => {
      onLoadRegisteredMutant?.(report);
    });
    resultHost.querySelector('#btn-mut-save-pdb')?.addEventListener('click', () => {
      onSaveMutantPdb?.(report);
    });
  }

  function renderAlanineScanReport(report) {
    lastScanReport = report;
    if (csvBtn) csvBtn.disabled = !report?.rows?.length;
    if (!scanHost) return;
    if (!report) {
      scanHost.innerHTML =
        '<div class="kite-muted" style="font-size:11px">Run a 5 Å pocket Alanine scan to rank energetic binding hotspots.</div>';
      return;
    }
    scanHost.innerHTML = `
      <div style="font-size:10.5px;color:#475569;margin-bottom:4px">
        ${report.rows.length} pocket residues · <strong>${report.hotspot_count} hotspots</strong> (≥ +0.8 kcal/mol) · WT ${Number(report.wt_score_kcal_mol).toFixed(2)} kcal/mol · ${report.compute_ms} ms
      </div>
      ${renderAlanineScanChartSvg(report)}
    `;
    scanHost.querySelectorAll('.kite-alascan-bar').forEach((g) => {
      g.addEventListener('click', () => {
        const ch = g.getAttribute('data-chain');
        const rseq = Number.parseInt(g.getAttribute('data-res-seq') || '', 10);
        if (ch && Number.isFinite(rseq)) {
          selectResidue(ch, rseq);
          onFocusResidue?.(ch, rseq);
        }
      });
    });
  }

  root.querySelectorAll('.kite-mut-quick').forEach((btn) => {
    btn.addEventListener('click', () => {
      const aa = btn.getAttribute('data-aa');
      if (aa && aaSelect) aaSelect.value = aa;
    });
  });

  function renderGuardNotice(hostEl) {
    if (!hostEl || !ligandTargetGuard?.blocked) return;
    const cryBtn = ligandTargetGuard.canSelectCrystal
      ? `<button type="button" class="kite-btn sm soft kite-switch-crystal-btn">Switch to ${esc(ligandTargetGuard.crystalLabel || 'Crystal Ligand')}</button>`
      : '';
    const cofactorBtns = Array.isArray(ligandTargetGuard.cofactors)
      ? ligandTargetGuard.cofactors
          .slice(0, 4)
          .map(
            (c) =>
              `<button type="button" class="kite-btn sm soft kite-target-cofactor-btn" data-cofactor-selector="${esc(c.selector || c.label)}">Target Cofactor ${esc(c.label || c.selector)}</button>`,
          )
          .join('')
      : '';
    const actionRow = cryBtn || cofactorBtns
      ? `<div style="margin-top:5px;display:flex;gap:5px;flex-wrap:wrap">${cryBtn}${cofactorBtns}</div>`
      : '';
    hostEl.innerHTML = `<div role="status" style="color:#92400e;background:#fffbeb;border:1px solid #fcd34d;border-radius:6px;padding:6px 8px;font-size:11px;line-height:1.45">${esc(ligandTargetGuard.reason || 'Select a valid pose or Crystal ligand before running Mutation Lab.')}${actionRow}</div>`;
    hostEl.querySelector('.kite-switch-crystal-btn')?.addEventListener('click', () => {
      ligandTargetGuard?.onSelectCrystal?.();
    });
    hostEl.querySelectorAll('.kite-target-cofactor-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const selector = btn.getAttribute('data-cofactor-selector') || '';
        const match = (ligandTargetGuard?.cofactors || []).find(
          (c) => (c.selector || c.label) === selector,
        );
        ligandTargetGuard?.onSelectCofactor?.(match || { selector, label: selector });
      });
    });
  }

  function renderActiveCofactorNotice(hostEl) {
    if (!hostEl || !ligandTargetGuard?.cofactorTarget) return;
    const label = ligandTargetGuard.cofactorTarget.label || ligandTargetGuard.cofactorTarget.selector || 'Cofactor';
    hostEl.innerHTML = `<div role="status" style="color:#0f5132;background:#ecfdf5;border:1px solid #a7f3d0;border-radius:6px;padding:5px 8px;font-size:10.5px;line-height:1.4;display:flex;align-items:center;justify-content:space-between;gap:6px"><span>Explicit cofactor target: <strong>${esc(label)}</strong></span><button type="button" class="kite-btn sm kite-clear-cofactor-btn">Exit</button></div>`;
    hostEl.querySelector('.kite-clear-cofactor-btn')?.addEventListener('click', () => {
      ligandTargetGuard?.onClearCofactor?.();
    });
  }

  runBtn?.addEventListener('click', async () => {
    if (ligandTargetGuard?.blocked) {
      renderGuardNotice(resultHost);
      return;
    }
    const spec = parseSelectedSpec();
    if (!spec || busy) return;
    const reqRev = ++panelRev;
    setBusy(true, 'Mutating...');
    try {
      const report = await onMutateResidue?.(spec, { register: false, includePdb: true });
      if (reqRev !== panelRev) return;
      if (report) renderMutationReport(report);
      else setBadge('Ready');
    } catch (err) {
      if (reqRev !== panelRev) return;
      setBadge('Error', 'err');
      if (resultHost) {
        resultHost.innerHTML = `<div style="font-size:11px;color:#b91c1c">${esc(err?.message || String(err))}</div>`;
      }
    } finally {
      if (reqRev === panelRev) {
        setBusy(false);
        if (ligandTargetGuard?.blocked) {
          if (runBtn) runBtn.disabled = true;
          if (scanBtn) scanBtn.disabled = true;
        }
      }
    }
  });

  clearBtn?.addEventListener('click', () => {
    renderMutationReport(null);
    onClearOverlay?.();
  });

  scanBtn?.addEventListener('click', async () => {
    if (ligandTargetGuard?.blocked) {
      renderGuardNotice(scanHost);
      return;
    }
    if (busy) return;
    const reqRev = ++panelRev;
    setBusy(true, 'Scanning...');
    try {
      const report = await onRunAlanineScan?.({ pocket_radius_angstrom: 5.0, target_res_name: 'ALA' });
      if (reqRev !== panelRev) return;
      if (report) {
        renderAlanineScanReport(report);
        setBadge(`${report.hotspot_count} hotspots`, 'ok');
      } else {
        setBadge('Ready');
      }
    } catch (err) {
      if (reqRev !== panelRev) return;
      setBadge('Error', 'err');
      if (scanHost) {
        scanHost.innerHTML = `<div style="font-size:11px;color:#b91c1c">${esc(err?.message || String(err))}</div>`;
      }
    } finally {
      if (reqRev === panelRev) {
        setBusy(false);
        if (ligandTargetGuard?.blocked) {
          if (runBtn) runBtn.disabled = true;
          if (scanBtn) scanBtn.disabled = true;
        }
      }
    }
  });

  csvBtn?.addEventListener('click', () => {
    if (!lastScanReport?.rows?.length) return;
    const header = 'chain,res_seq,wt_res,mut_res,mutation,min_dist_A,ddg_kcal_mol,delta_hbond,delta_hydrophobic,delta_repulsion,lost_contacts,gained_contacts,clashes,is_hotspot';
    const lines = lastScanReport.rows.map((r) =>
      [
        r.chain,
        r.res_seq,
        r.wt_res_name,
        r.mut_res_name,
        r.mutation_label,
        Number(r.min_ligand_dist_angstrom).toFixed(2),
        Number(r.ddg_kcal_mol).toFixed(3),
        Number(r.delta_hbond).toFixed(3),
        Number(r.delta_hydrophobic).toFixed(3),
        Number(r.delta_repulsion).toFixed(3),
        r.lost_contact_count,
        r.gained_contact_count,
        r.clash_count,
        r.is_hotspot ? 'true' : 'false',
      ].join(','),
    );
    onExportCsv?.(
      `${lastScanReport.complex_id || 'complex'}_alanine_scan.csv`,
      `${header}\n${lines.join('\n')}\n`,
    );
  });

  return {
    populateResidues,
    selectResidue,
    renderMutationReport,
    renderAlanineScanReport,
    reset({ clearResidues = false } = {}) {
      panelRev += 1;
      busy = false;
      if (clearResidues) {
        residueEntries = [];
        if (resSelect) resSelect.innerHTML = '<option value="">No residues</option>';
      }
      const blocked = Boolean(ligandTargetGuard?.blocked);
      if (runBtn) runBtn.disabled = blocked || residueEntries.length === 0;
      if (scanBtn) scanBtn.disabled = blocked;
      renderMutationReport(null);
      renderAlanineScanReport(null);
      if (blocked) {
        setBadge(ligandTargetGuard?.badge || 'No Pose');
        renderGuardNotice(resultHost);
        renderGuardNotice(scanHost);
      } else if (ligandTargetGuard?.cofactorTarget) {
        setBadge(`Cofactor ${ligandTargetGuard.cofactorTarget.resName || ligandTargetGuard.cofactorTarget.label || ''}`.trim(), 'accent');
        renderActiveCofactorNotice(resultHost);
      } else {
        setBadge('Ready');
      }
      onClearOverlay?.();
    },
    setLigandTargetGuard(guard = null) {
      ligandTargetGuard = guard && (guard.blocked || guard.cofactorTarget) ? { ...guard } : null;
      const blocked = Boolean(ligandTargetGuard?.blocked);
      if (runBtn) runBtn.disabled = blocked || residueEntries.length === 0;
      if (scanBtn) scanBtn.disabled = blocked;
      if (blocked) {
        panelRev += 1;
        busy = false;
        renderMutationReport(null);
        renderAlanineScanReport(null);
        setBadge(ligandTargetGuard?.badge || 'No Pose');
        renderGuardNotice(resultHost);
        renderGuardNotice(scanHost);
        onClearOverlay?.();
      } else if (ligandTargetGuard?.cofactorTarget) {
        setBadge(`Cofactor ${ligandTargetGuard.cofactorTarget.resName || ligandTargetGuard.cofactorTarget.label || ''}`.trim(), 'accent');
        if (scanHost && scanHost.querySelector('[role="status"]')) renderAlanineScanReport(null);
        if (!lastMutationReport) renderActiveCofactorNotice(resultHost);
      } else {
        setBadge('Ready');
        if (scanHost && scanHost.querySelector('[role="status"]')) renderAlanineScanReport(null);
        if (resultHost && resultHost.querySelector('[role="status"]')) renderMutationReport(null);
      }
    },
    getLastMutationReport: () => lastMutationReport,
    getLastAlanineScanReport: () => lastScanReport,
  };
}
