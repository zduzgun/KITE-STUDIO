// SPDX-License-Identifier: Apache-2.0
// Tab 2: Analyze & 3D — Pure-Rust Cryptic & Allosteric Pocket Hunter + Druggability Panel,
// plus reusable MD Cryptic Pocket Volume Timeline SVG renderer.

function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function druggabilityColors(score) {
  const s = Number(score ?? 0);
  if (s >= 0.65) return { bg: '#dcfce7', fg: '#15803d', bar: '#10b981', label: 'Druggable' };
  if (s >= 0.4) return { bg: '#dbeafe', fg: '#1d4ed8', bar: '#0b63ce', label: 'Moderate' };
  return { bg: '#f1f5f9', fg: '#475569', bar: '#64748b', label: 'Difficult' };
}

/**
 * Renders an inline multi-line SVG chart of cryptic/persistent pocket volume opening over MD time.
 */
export function renderMdCrypticPocketsSvg(report) {
  const pockets = Array.isArray(report?.tracked_pockets) ? report.tracked_pockets : [];
  const timesPs = Array.isArray(report?.sampled_times_ps) ? report.sampled_times_ps : [];
  if (pockets.length === 0 || timesPs.length < 2) {
    return '<div class="kite-muted" style="font-size:11px;padding:6px 0">No tracked cavities across sampled MD frames.</div>';
  }
  const palette = ['#dc2626', '#0b63ce', '#10b981', '#d97706', '#7c3aed', '#0891b2'];
  const w = 520;
  const h = 165;
  const padL = 44;
  const padR = 12;
  const padT = 18;
  const padB = 26;
  const pw = w - padL - padR;
  const ph = h - padT - padB;
  const tMin = timesPs[0] / 1000;
  const tMax = Math.max(tMin + 0.01, timesPs[timesPs.length - 1] / 1000);
  let maxVol = 150;
  for (const p of pockets) {
    if (Number(p.max_volume_angstrom3) > maxVol) maxVol = Number(p.max_volume_angstrom3);
  }
  maxVol = Math.ceil(maxVol / 100) * 100;

  const toX = (tPs) => padL + ((tPs / 1000 - tMin) / (tMax - tMin)) * pw;
  const toY = (vol) => padT + ph - (Math.max(0, vol) / maxVol) * ph;

  const lines = pockets
    .slice(0, 5)
    .map((p, idx) => {
      const col = palette[idx % palette.length];
      const pts = (p.volumes_by_sample || [])
        .map((v, si) => `${toX(timesPs[si] ?? 0).toFixed(1)},${toY(v).toFixed(1)}`)
        .join(' ');
      const dash = p.is_cryptic ? '' : 'stroke-dasharray="4,2"';
      return `<polyline fill="none" stroke="${col}" stroke-width="${p.is_cryptic ? 2.2 : 1.5}" ${dash} points="${pts}"/>`;
    })
    .join('');

  const legend = pockets
    .slice(0, 5)
    .map((p, idx) => {
      const col = palette[idx % palette.length];
      return `<span class="kite-cryptic-chip" data-frame="${p.peak_frame_index}" style="display:inline-flex;align-items:center;gap:4px;font-size:10.5px;padding:2px 6px;border-radius:4px;border:1px solid #cbd5e1;background:#fff;cursor:pointer;margin:2px" title="Click to jump to peak opening frame #${p.peak_frame_index}">
        <span style="width:8px;height:8px;border-radius:50%;background:${col}"></span>
        <strong>${esc(p.pocket_id)}</strong> ${p.is_cryptic ? 'Cryptic' : 'Persistent'} · max ${Math.round(p.max_volume_angstrom3)} Å³ (D=${Number(p.peak_druggability).toFixed(2)})
      </span>`;
    })
    .join('');

  return `
    <div style="margin-bottom:4px">${legend}</div>
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="100%" style="display:block;background:#fff;border:1px solid #e2e8f0;border-radius:6px">
      <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + ph}" stroke="#cbd5e1"/>
      <line x1="${padL}" y1="${padT + ph}" x2="${w - padR}" y2="${padT + ph}" stroke="#cbd5e1"/>
      <text x="${padL - 5}" y="${padT + 8}" text-anchor="end" font-size="9.5" fill="#64748b">${maxVol}</text>
      <text x="${padL - 5}" y="${padT + ph}" text-anchor="end" font-size="9.5" fill="#64748b">0 Å³</text>
      <text x="${padL}" y="${h - 6}" font-size="9.5" fill="#64748b">${tMin.toFixed(1)} ns</text>
      <text x="${w - padR}" y="${h - 6}" text-anchor="end" font-size="9.5" fill="#64748b">${tMax.toFixed(1)} ns</text>
      <text x="${padL + 6}" y="12" font-size="10" font-weight="600" fill="#334155">Dynamic &amp; Cryptic Pocket Volume Opening (solid = cryptic, dashed = persistent)</text>
      ${lines}
    </svg>
  `;
}

export function renderPocketHunterCardHtml() {
  return `
    <section class="kite-card" id="pocket-hunter-card">
      <div class="kite-card-header">
        <span class="kite-card-title" style="display:inline-flex;align-items:center;gap:5px">Pocket Hunter &amp; Druggability <span style="background:#fef3c7;color:#92400e;border:1px solid #fcd34d;font-size:9px;padding:0 4px;border-radius:4px;font-weight:700">Beta</span></span>
        <span class="kite-badge" id="pocket-hunter-badge">Idle</span>
      </div>
      <div style="display:flex;gap:6px;align-items:center;margin-bottom:7px">
        <button type="button" id="btn-discover-pockets" class="kite-btn primary sm" style="flex:1">Scan All Pockets</button>
        <button type="button" id="btn-clear-pockets" class="kite-btn sm" title="Hide 3D cavity overlay">Hide 3D</button>
      </div>
      <div id="pocket-hunter-list">
        <div class="kite-muted" style="font-size:11px">Discover active, allosteric, and buried cryptic cavities directly in pure Rust (geometric 0–1 druggability heuristic, pending CryptoBench/DoGSiteScorer calibration) and send any pocket to Docking GridBox.</div>
      </div>
      <details id="pocket-hunter-validation-details" class="kite-details" style="margin-top:6px;">
        <summary>Validation &amp; limits (prior audit)</summary>
        <div class="kite-muted" style="font-size:10px;line-height:1.4;margin-top:4px;overflow-wrap:anywhere;">
          Prior independent audit (19.12.2026; benchmark reference, not per-query confidence): Target-chain Top-1 DCA &le; 4 &Aring; was <strong>60/100 (60.0%)</strong> on held-out PoseBusters (95% CI 50–69%; Top-3: 74%) versus <strong>25/30 (83.3%)</strong> on the in-sample calibration set. Expect lower accuracy on held-out targets than calibration; inspect lining residues before setting GridBox. Source: <code>docs/08_SCIENTIFIC_VALIDATION_REPORT.md</code> &amp; Claude held-out audit (<code>heldout_pb100</code>).
        </div>
      </details>
    </section>
  `;
}

export function createPocketHunterController({
  root,
  onDiscoverPockets,
  onFocusPocket,
  onSendPocketToGridBox,
  onTogglePocketOverlay,
}) {
  const badgeEl = root.querySelector('#pocket-hunter-badge');
  const scanBtn = root.querySelector('#btn-discover-pockets');
  const clearBtn = root.querySelector('#btn-clear-pockets');
  const listEl = root.querySelector('#pocket-hunter-list');

  let busy = false;
  let lastReport = null;
  let visiblePocketId = 'ALL';
  let panelRev = 0;

  function setBadge(text, cls = '') {
    if (!badgeEl) return;
    badgeEl.textContent = text;
    badgeEl.className = `kite-badge ${cls}`.trim();
  }

  function renderReport(report) {
    lastReport = report;
    if (!listEl) return;
    const pockets = Array.isArray(report?.pockets) ? report.pockets : [];
    if (!report) {
      listEl.innerHTML =
        '<div class="kite-muted" style="font-size:11px">Discover active, allosteric, and buried cryptic cavities directly in pure Rust and send any pocket to Docking GridBox.</div>';
      setBadge('Idle');
      return;
    }
    if (pockets.length === 0) {
      listEl.innerHTML = '<div class="kite-muted" style="font-size:11px">No cavities above 45 Å³ detected.</div>';
      setBadge('0 pockets');
      return;
    }
    setBadge(`${pockets.length} pockets · ${report.druggable_count} drug.`, report.druggable_count > 0 ? 'ok' : '');

    const reportRev = panelRev;
    const ctxTag = report._context
      ? { ...report._context, complexId: report._context.complexId || report.complex_id }
      : report.complex_id
        ? { complexId: report.complex_id }
        : null;

    listEl.innerHTML = `
      <div style="font-size:10.5px;color:#475569;margin-bottom:6px">
        ${pockets.length} cavities found (${report.druggable_count} druggable ≥ 0.65) · ${report.compute_ms} ms
      </div>
      <div style="display:flex;flex-direction:column;gap:5px;max-height:260px;overflow-y:auto">
        ${pockets
          .map((p) => {
            const st = druggabilityColors(p.druggability_score);
            const pct = Math.round(Number(p.druggability_score || 0) * 100);
            const hydPct = Math.round(Number(p.hydrophobicity_fraction || 0) * 100);
            const encPct = Math.round(Number(p.enclosure_fraction || 0) * 100);
            return `
              <div class="kite-pocket-item" data-pocket-id="${esc(p.pocket_id)}" style="border:1px solid #d6dde8;border-radius:6px;padding:6px 7px;background:#fff">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:4px">
                  <strong style="font-size:11.5px;color:#0f172a">${esc(p.label)}</strong>
                  <span style="font-size:10px;font-weight:700;padding:1px 5px;border-radius:4px;background:${st.bg};color:${st.fg}">
                    D ${Number(p.druggability_score).toFixed(2)} · ${esc(st.label)}
                  </span>
                </div>
                <div style="height:4px;background:#e2e8f0;border-radius:2px;margin:4px 0;overflow:hidden">
                  <div style="height:100%;width:${pct}%;background:${st.bar}"></div>
                </div>
                <div style="font-size:10.5px;color:#475569;font-family:ui-monospace,Consolas,monospace;display:flex;gap:8px;flex-wrap:wrap">
                  <span>Vol ${Math.round(p.volume_angstrom3)} Å³</span>
                  <span>Enc ${encPct}%</span>
                  <span>Apol ${hydPct}%</span>
                  <span>HB ${p.hbond_donor_count}/${p.hbond_acceptor_count}</span>
                </div>
                <div style="font-size:10px;color:#64748b;margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="${esc((p.lining_residues || []).join(', '))}">
                  ${esc((p.lining_residues || []).slice(0, 7).join(', '))}
                </div>
                <div style="display:flex;gap:4px;margin-top:5px">
                  <button type="button" class="kite-btn sm kite-pocket-focus" data-pocket-id="${esc(p.pocket_id)}">Focus 3D</button>
                  <button type="button" class="kite-btn sm primary kite-pocket-gridbox" data-pocket-id="${esc(p.pocket_id)}">→ Docking GridBox</button>
                </div>
              </div>
            `;
          })
          .join('')}
      </div>
    `;

    listEl.querySelectorAll('.kite-pocket-focus').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (reportRev !== panelRev || lastReport !== report) return;
        const pid = btn.getAttribute('data-pocket-id');
        const p = pockets.find((x) => x.pocket_id === pid);
        if (p) {
          visiblePocketId = pid;
          onFocusPocket?.(ctxTag ? { ...p, _context: ctxTag } : p);
        }
      });
    });

    listEl.querySelectorAll('.kite-pocket-gridbox').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (reportRev !== panelRev || lastReport !== report) return;
        const pid = btn.getAttribute('data-pocket-id');
        const p = pockets.find((x) => x.pocket_id === pid);
        if (p) onSendPocketToGridBox?.(ctxTag ? { ...p, _context: ctxTag } : p);
      });
    });
  }

  scanBtn?.addEventListener('click', async () => {
    if (busy) return;
    const reqRev = ++panelRev;
    busy = true;
    scanBtn.disabled = true;
    setBadge('Scanning...', 'accent');
    try {
      const report = await onDiscoverPockets?.();
      if (reqRev !== panelRev) return;
      if (report) {
        visiblePocketId = 'ALL';
        renderReport(report);
      } else {
        setBadge('Idle');
      }
    } catch (err) {
      if (reqRev !== panelRev) return;
      setBadge('Error', 'err');
      if (listEl) {
        listEl.innerHTML = `<div style="font-size:11px;color:#b91c1c">${esc(err?.message || String(err))}</div>`;
      }
    } finally {
      if (reqRev === panelRev) {
        busy = false;
        scanBtn.disabled = false;
      }
    }
  });

  clearBtn?.addEventListener('click', () => {
    visiblePocketId = 'NONE';
    onTogglePocketOverlay?.([]);
  });

  return {
    renderReport,
    reset() {
      panelRev += 1;
      busy = false;
      if (scanBtn) scanBtn.disabled = false;
      visiblePocketId = 'NONE';
      renderReport(null);
      onTogglePocketOverlay?.([]);
    },
    getLastReport: () => lastReport,
    getVisiblePocketId: () => visiblePocketId,
  };
}
