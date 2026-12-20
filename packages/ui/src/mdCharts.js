/**
 * @file Pure light-mode scientific SVG chart renderers for Tab 4 (MD Analysis).
 * Zero external dependencies; designed for both browser DOM and Node SVG export.
 */

const PALETTE = {
  bg: '#ffffff',
  plotBg: '#f8fafc',
  border: '#d6dde8',
  grid: '#e2e8f0',
  ink: '#16202e',
  muted: '#4b5c73',
  blue: '#0b63ce',
  blueSoft: 'rgba(11, 99, 206, 0.12)',
  teal: '#0f766e',
  tealSoft: 'rgba(15, 118, 110, 0.12)',
  amber: '#d97706',
  violet: '#7c3aed',
  cursor: '#dc2626',
};

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function clampDim(val, fallback, min = 120) {
  const n = Number(val);
  return Number.isFinite(n) && n >= min ? Math.round(n) : fallback;
}

function fmtNum(val, digits = 2) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '0';
  return n.toFixed(digits);
}

export function resolveMdEmptyMessage({
  report = null,
  emptyState = null,
  zeroMessage = 'No data in this MD report.',
  loadedHint = 'compute metrics',
  unloadedHint = 'run trajectory analytics',
} = {}) {
  if (report) return zeroMessage;
  if (emptyState?.error) {
    return `Trajectory analysis failed: ${String(emptyState.error)}`;
  }
  if (emptyState?.busy) {
    return 'Running trajectory analytics...';
  }
  if (emptyState?.hasSession) {
    return `Trajectory loaded. Click Run Trajectory Analytics to ${loadedHint}.`;
  }
  return `Load a topology and trajectory to ${unloadedHint}.`;
}

function renderEmptyChartSvg({ title, message, width = 760, height = 188, kind = 'empty' }) {
  const w = clampDim(width, 760, 240);
  const h = clampDim(height, 188, 120);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" data-md-chart="${escapeXml(kind)}">`,
    `<rect x="0" y="0" width="${w}" height="${h}" rx="6" fill="${PALETTE.bg}" stroke="${PALETTE.border}" />`,
    `<text x="16" y="24" font-family="Inter,Segoe UI,sans-serif" font-size="12" font-weight="600" fill="${PALETTE.ink}">${escapeXml(title)}</text>`,
    `<text x="${Math.round(w / 2)}" y="${Math.round(h / 2 + 6)}" text-anchor="middle" font-family="Inter,Segoe UI,sans-serif" font-size="12" fill="${PALETTE.muted}">${escapeXml(message)}</text>`,
    '</svg>',
  ].join('');
}

function computeTimeAxis(frames) {
  let minPs = Infinity;
  let maxPs = -Infinity;
  for (const f of frames) {
    const t = Number(f.time_ps ?? 0);
    if (Number.isFinite(t)) {
      if (t < minPs) minPs = t;
      if (t > maxPs) maxPs = t;
    }
  }
  if (!Number.isFinite(minPs)) minPs = 0;
  if (!Number.isFinite(maxPs)) maxPs = 0;
  const spanPs = Math.max(0, maxPs - minPs);
  const useNs = maxPs > 2000;
  const scale = useNs ? 0.001 : 1.0;
  const unit = useNs ? 'ns' : 'ps';
  const useFrameIndex = spanPs < 1e-6;
  return {
    unit,
    useFrameIndex,
    xValue: (f, idx) => (useFrameIndex ? idx : Number(f.time_ps ?? 0) * scale),
  };
}

function findClosestFrameSlot(frames, activeFrame) {
  if (!frames.length) return -1;
  const target = Number(activeFrame ?? 0);
  let bestSlot = 0;
  let bestDist = Infinity;
  for (let i = 0; i < frames.length; i++) {
    const fi = Number(frames[i].frame_index ?? i);
    const d = Math.abs(fi - target);
    if (d < bestDist) {
      bestDist = d;
      bestSlot = i;
    }
  }
  return bestSlot;
}

function renderTimeCursorAndHitCols({
  frames,
  xAtSlot,
  plotLeft,
  plotRight,
  plotTop,
  plotHeight,
  activeSlot,
}) {
  const parts = [];
  if (activeSlot >= 0 && activeSlot < frames.length) {
    const cx = xAtSlot(activeSlot);
    parts.push(
      `<line data-md-cursor="true" x1="${cx.toFixed(1)}" y1="${plotTop}" x2="${cx.toFixed(1)}" y2="${plotTop + plotHeight}" stroke="${PALETTE.cursor}" stroke-width="1.5" stroke-dasharray="3 2" />`
    );
  }
  const n = frames.length;
  for (let i = 0; i < n; i++) {
    const xCenter = xAtSlot(i);
    const xPrev = i === 0 ? plotLeft : (xAtSlot(i - 1) + xCenter) * 0.5;
    const xNext = i === n - 1 ? plotRight : (xCenter + xAtSlot(i + 1)) * 0.5;
    const w = Math.max(2, xNext - xPrev);
    const f = frames[i];
    const frameIdx = Number(f.frame_index ?? i);
    parts.push(
      `<rect class="kite-md-hit-col" data-md-frame="${frameIdx}" data-md-time-ps="${Number(f.time_ps ?? 0)}" data-md-cx="${xCenter.toFixed(1)}" x="${xPrev.toFixed(1)}" y="${plotTop}" width="${w.toFixed(1)}" height="${plotHeight}" fill="transparent" style="cursor:pointer"><title>Frame ${frameIdx + 1} (${fmtNum(f.time_ps ?? 0, 1)} ps)</title></rect>`
    );
  }
  return parts.join('');
}

/**
 * Moves the vertical MD time-cursor `<line data-md-cursor="true">` in place without
 * rebuilding SVG DOM or re-binding click handlers during smooth trajectory playback.
 *
 * @param {HTMLElement | null | undefined} containerEl
 * @param {number} frameIndex
 * @returns {boolean} True when an active SVG cursor line was moved in place.
 */
export function updateMdChartCursor(containerEl, frameIndex) {
  if (!containerEl?.querySelector) return false;
  const cursor = containerEl.querySelector('line[data-md-cursor="true"]');
  if (!cursor) return false;
  const target = Number(frameIndex ?? 0);
  const hits = containerEl.querySelectorAll('.kite-md-hit-col[data-md-frame][data-md-cx]');
  if (!hits || hits.length === 0) return false;
  let bestCx = null;
  let bestDist = Infinity;
  for (let i = 0; i < hits.length; i++) {
    const el = hits[i];
    const fIdx = Number(el.getAttribute('data-md-frame'));
    if (!Number.isFinite(fIdx)) continue;
    const d = Math.abs(fIdx - target);
    if (d < bestDist) {
      bestDist = d;
      bestCx = el.getAttribute('data-md-cx');
      if (d === 0) break;
    }
  }
  if (bestCx == null) return false;
  cursor.setAttribute('x1', bestCx);
  cursor.setAttribute('x2', bestCx);
  return true;
}

function buildGridLines({ plotLeft, plotRight, plotTop, plotHeight, minVal, maxVal, digits = 1, side = 'left', color = PALETTE.muted }) {
  const lines = [];
  const ticks = 4;
  const span = Math.max(1e-6, maxVal - minVal);
  for (let i = 0; i <= ticks; i++) {
    const frac = i / ticks;
    const y = plotTop + plotHeight * (1 - frac);
    const val = minVal + span * frac;
    if (side === 'left') {
      lines.push(
        `<line x1="${plotLeft}" y1="${y.toFixed(1)}" x2="${plotRight}" y2="${y.toFixed(1)}" stroke="${PALETTE.grid}" stroke-width="1" />`
      );
      lines.push(
        `<text x="${plotLeft - 6}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="10" fill="${color}">${fmtNum(val, digits)}</text>`
      );
    } else {
      lines.push(
        `<text x="${plotRight + 6}" y="${(y + 3.5).toFixed(1)}" text-anchor="start" font-family="JetBrains Mono,monospace" font-size="10" fill="${color}">${fmtNum(val, digits)}</text>`
      );
    }
  }
  return lines.join('');
}

/**
 * Renders Backbone RMSD and optional Ligand RMSD vs trajectory time.
 *
 * @param {object | null} report
 * @param {{ activeFrame?: number, width?: number, height?: number }} [opts]
 * @returns {string}
 */
export function renderMdRmsdChartSvg(report, opts = {}) {
  const width = clampDim(opts.width, 760, 260);
  const height = clampDim(opts.height, 188, 120);
  const frames = Array.isArray(report?.frames) ? report.frames : [];
  if (!frames.length) {
    return renderEmptyChartSvg({
      title: 'Backbone & Ligand RMSD (Å)',
      message: resolveMdEmptyMessage({
        report,
        emptyState: opts.emptyState,
        zeroMessage: 'No trajectory frames available in this MD report.',
        loadedHint: 'plot Backbone & Ligand RMSD',
        unloadedHint: 'plot RMSD',
      }),
      width,
      height,
      kind: 'rmsd',
    });
  }

  const margin = { left: 48, right: 20, top: 30, bottom: 26 };
  const plotW = Math.max(80, width - margin.left - margin.right);
  const plotH = Math.max(50, height - margin.top - margin.bottom);
  const plotRight = margin.left + plotW;

  const axis = computeTimeAxis(frames);
  const xs = frames.map((f, i) => axis.xValue(f, i));
  const minX = xs[0];
  const maxX = xs[xs.length - 1];
  const spanX = Math.max(1e-6, maxX - minX);
  const xAtSlot = (i) =>
    frames.length === 1 ? margin.left + plotW * 0.5 : margin.left + ((xs[i] - minX) / spanX) * plotW;

  let maxY = 0.5;
  const bbVals = [];
  const ligVals = [];
  let hasLig = false;
  for (const f of frames) {
    const bb = Number(f.backbone_rmsd_angstrom ?? 0);
    bbVals.push(bb);
    if (bb > maxY) maxY = bb;
    if (f.ligand_rmsd_angstrom != null && Number.isFinite(Number(f.ligand_rmsd_angstrom))) {
      const lr = Number(f.ligand_rmsd_angstrom);
      ligVals.push(lr);
      hasLig = true;
      if (lr > maxY) maxY = lr;
    } else {
      ligVals.push(null);
    }
  }
  maxY = Math.ceil(maxY * 1.15 * 10) / 10;
  const yAt = (v) => margin.top + plotH - (Math.max(0, v) / maxY) * plotH;

  const bbPoints = bbVals.map((v, i) => `${xAtSlot(i).toFixed(1)},${yAt(v).toFixed(1)}`).join(' ');
  const ligPoints = hasLig
    ? ligVals
        .map((v, i) => (v == null ? null : `${xAtSlot(i).toFixed(1)},${yAt(v).toFixed(1)}`))
        .filter(Boolean)
        .join(' ')
    : '';

  const activeSlot = findClosestFrameSlot(frames, opts.activeFrame);
  const activeCx = activeSlot >= 0 ? xAtSlot(activeSlot) : margin.left;
  const activeBbY = activeSlot >= 0 ? yAt(bbVals[activeSlot]) : margin.top;
  const activeLigVal = activeSlot >= 0 ? ligVals[activeSlot] : null;
  const xLabelEnd = axis.useFrameIndex
    ? `Frame ${frames[frames.length - 1].frame_index + 1}`
    : `${fmtNum(maxX, axis.unit === 'ns' ? 2 : 0)} ${axis.unit}`;
  const xLabelStart = axis.useFrameIndex
    ? `Frame ${frames[0].frame_index + 1}`
    : `${fmtNum(minX, axis.unit === 'ns' ? 2 : 0)} ${axis.unit}`;

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" data-md-chart="rmsd">`,
    `<rect x="0" y="0" width="${width}" height="${height}" rx="6" fill="${PALETTE.bg}" stroke="${PALETTE.border}" />`,
    `<rect x="${margin.left}" y="${margin.top}" width="${plotW}" height="${plotH}" fill="${PALETTE.plotBg}" />`,
    buildGridLines({ plotLeft: margin.left, plotRight, plotTop: margin.top, plotHeight: plotH, minVal: 0, maxVal: maxY, digits: 1 }),
    `<text x="14" y="19" font-family="Inter,Segoe UI,sans-serif" font-size="11.5" font-weight="600" fill="${PALETTE.ink}">RMSD Trajectory (Å)</text>`,
    `<text x="${plotRight}" y="19" text-anchor="end" font-family="Inter,Segoe UI,sans-serif" font-size="10.5" fill="${PALETTE.muted}"><tspan fill="${PALETTE.blue}">● Backbone</tspan>${hasLig ? `<tspan dx="10" fill="${PALETTE.amber}">● Ligand</tspan>` : ''}</text>`,
    `<polyline points="${bbPoints}" fill="none" stroke="${PALETTE.blue}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />`,
    ligPoints
      ? `<polyline points="${ligPoints}" fill="none" stroke="${PALETTE.amber}" stroke-width="1.8" stroke-dasharray="4 2" stroke-linejoin="round" stroke-linecap="round" />`
      : '',
    `<circle cx="${activeCx.toFixed(1)}" cy="${activeBbY.toFixed(1)}" r="3.5" fill="${PALETTE.blue}" stroke="#ffffff" stroke-width="1.2" />`,
    activeLigVal != null
      ? `<circle cx="${activeCx.toFixed(1)}" cy="${yAt(activeLigVal).toFixed(1)}" r="3.5" fill="${PALETTE.amber}" stroke="#ffffff" stroke-width="1.2" />`
      : '',
    `<text x="${margin.left}" y="${height - 8}" font-family="JetBrains Mono,monospace" font-size="10" fill="${PALETTE.muted}">${escapeXml(xLabelStart)}</text>`,
    `<text x="${plotRight}" y="${height - 8}" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="10" fill="${PALETTE.muted}">${escapeXml(xLabelEnd)}</text>`,
    renderTimeCursorAndHitCols({
      frames,
      xAtSlot,
      plotLeft: margin.left,
      plotRight,
      plotTop: margin.top,
      plotHeight: plotH,
      activeSlot,
    }),
    '</svg>',
  ].join('');
}

/**
 * Renders per-residue C-alpha RMSF profile with binding-pocket highlights.
 *
 * @param {object | null} report
 * @param {{ selectedResKey?: string | null, width?: number, height?: number }} [opts]
 * @returns {string}
 */
export function renderMdRmsfChartSvg(report, opts = {}) {
  const width = clampDim(opts.width, 760, 260);
  const height = clampDim(opts.height, 188, 120);
  const rmsf = Array.isArray(report?.rmsf) ? report.rmsf : [];
  if (!rmsf.length) {
    return renderEmptyChartSvg({
      title: 'Per-Residue Cα RMSF (Å)',
      message: resolveMdEmptyMessage({
        report,
        emptyState: opts.emptyState,
        zeroMessage: 'No Cα RMSF profile available in this MD report.',
        loadedHint: 'compute per-residue Cα RMSF',
        unloadedHint: 'plot Cα RMSF',
      }),
      width,
      height,
      kind: 'rmsf',
    });
  }

  const margin = { left: 48, right: 20, top: 30, bottom: 26 };
  const plotW = Math.max(80, width - margin.left - margin.right);
  const plotH = Math.max(50, height - margin.top - margin.bottom);
  const plotRight = margin.left + plotW;

  let maxY = 0.5;
  for (const r of rmsf) {
    const v = Number(r.rmsf_angstrom ?? 0);
    if (v > maxY) maxY = v;
  }
  maxY = Math.ceil(maxY * 1.15 * 10) / 10;

  const n = rmsf.length;
  const xAt = (i) => (n === 1 ? margin.left + plotW * 0.5 : margin.left + (i / (n - 1)) * plotW);
  const yAt = (v) => margin.top + plotH - (Math.max(0, v) / maxY) * plotH;

  const points = rmsf
    .map((r, i) => `${xAt(i).toFixed(1)},${yAt(Number(r.rmsf_angstrom ?? 0)).toFixed(1)}`)
    .join(' ');
  const areaPoints = `${xAt(0).toFixed(1)},${margin.top + plotH} ${points} ${xAt(n - 1).toFixed(1)},${margin.top + plotH}`;

  const selectedKey = opts.selectedResKey ? String(opts.selectedResKey) : null;
  const pocketDots = [];
  const hitCols = [];
  for (let i = 0; i < n; i++) {
    const r = rmsf[i];
    const key = `${r.chain}:${r.res_seq}`;
    const cx = xAt(i);
    const cy = yAt(Number(r.rmsf_angstrom ?? 0));
    const isSel = selectedKey === key;
    if (r.is_pocket || isSel) {
      pocketDots.push(
        `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${isSel ? '4.5' : '3'}" fill="${isSel ? PALETTE.cursor : PALETTE.amber}" stroke="#ffffff" stroke-width="1" />`
      );
    }
    const xPrev = i === 0 ? margin.left : (xAt(i - 1) + cx) * 0.5;
    const xNext = i === n - 1 ? plotRight : (cx + xAt(i + 1)) * 0.5;
    const w = Math.max(2, xNext - xPrev);
    hitCols.push(
      `<rect class="kite-md-hit-col" data-md-res="${escapeXml(key)}" data-md-chain="${escapeXml(r.chain)}" data-md-resseq="${Number(r.res_seq)}" x="${xPrev.toFixed(1)}" y="${margin.top}" width="${w.toFixed(1)}" height="${plotH}" fill="transparent" style="cursor:pointer"><title>${escapeXml(r.res_name)} ${escapeXml(key)}: ${fmtNum(r.rmsf_angstrom ?? 0, 2)} Å${r.is_pocket ? ' (Pocket)' : ''}</title></rect>`
    );
  }

  const firstLbl = `${rmsf[0].chain}:${rmsf[0].res_seq}`;
  const lastLbl = `${rmsf[n - 1].chain}:${rmsf[n - 1].res_seq}`;

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" data-md-chart="rmsf">`,
    `<rect x="0" y="0" width="${width}" height="${height}" rx="6" fill="${PALETTE.bg}" stroke="${PALETTE.border}" />`,
    `<rect x="${margin.left}" y="${margin.top}" width="${plotW}" height="${plotH}" fill="${PALETTE.plotBg}" />`,
    buildGridLines({ plotLeft: margin.left, plotRight, plotTop: margin.top, plotHeight: plotH, minVal: 0, maxVal: maxY, digits: 1 }),
    `<text x="14" y="19" font-family="Inter,Segoe UI,sans-serif" font-size="11.5" font-weight="600" fill="${PALETTE.ink}">Per-Residue Cα RMSF (Å)</text>`,
    `<text x="${plotRight}" y="19" text-anchor="end" font-family="Inter,Segoe UI,sans-serif" font-size="10.5" fill="${PALETTE.muted}"><tspan fill="${PALETTE.teal}">● All Cα</tspan><tspan dx="10" fill="${PALETTE.amber}">● Pocket 5 Å</tspan></text>`,
    `<polygon points="${areaPoints}" fill="${PALETTE.tealSoft}" />`,
    `<polyline points="${points}" fill="none" stroke="${PALETTE.teal}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" />`,
    pocketDots.join(''),
    `<text x="${margin.left}" y="${height - 8}" font-family="JetBrains Mono,monospace" font-size="10" fill="${PALETTE.muted}">${escapeXml(firstLbl)}</text>`,
    `<text x="${plotRight}" y="${height - 8}" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="10" fill="${PALETTE.muted}">${escapeXml(lastLbl)} (${n} res)</text>`,
    hitCols.join(''),
    '</svg>',
  ].join('');
}

/**
 * Renders Radius of Gyration (left axis) and Protein SASA / Buried ΔSASA (right axis).
 *
 * @param {object | null} report
 * @param {{ activeFrame?: number, width?: number, height?: number }} [opts]
 * @returns {string}
 */
export function renderMdRgSasaChartSvg(report, opts = {}) {
  const width = clampDim(opts.width, 760, 260);
  const height = clampDim(opts.height, 188, 120);
  const frames = Array.isArray(report?.frames) ? report.frames : [];
  if (!frames.length) {
    return renderEmptyChartSvg({
      title: 'Radius of Gyration & SASA',
      message: resolveMdEmptyMessage({
        report,
        emptyState: opts.emptyState,
        zeroMessage: 'No Rg or SASA frames available in this MD report.',
        loadedHint: 'plot Rg & SASA',
        unloadedHint: 'plot Rg & SASA',
      }),
      width,
      height,
      kind: 'rg_sasa',
    });
  }

  const sasaVals = frames.map((f) =>
    f.total_sasa_angstrom2 != null && Number.isFinite(Number(f.total_sasa_angstrom2))
      ? Number(f.total_sasa_angstrom2)
      : null
  );
  const hasSasa = sasaVals.some((v) => v != null);

  const margin = { left: 48, right: hasSasa ? 58 : 20, top: 30, bottom: 26 };
  const plotW = Math.max(80, width - margin.left - margin.right);
  const plotH = Math.max(50, height - margin.top - margin.bottom);
  const plotRight = margin.left + plotW;

  const axis = computeTimeAxis(frames);
  const xs = frames.map((f, i) => axis.xValue(f, i));
  const minX = xs[0];
  const maxX = xs[xs.length - 1];
  const spanX = Math.max(1e-6, maxX - minX);
  const xAtSlot = (i) =>
    frames.length === 1 ? margin.left + plotW * 0.5 : margin.left + ((xs[i] - minX) / spanX) * plotW;

  const rgVals = frames.map((f) => Number(f.rg_angstrom ?? 0));
  let rgMin = Math.min(...rgVals);
  let rgMax = Math.max(...rgVals);
  if (rgMax - rgMin < 0.4) {
    rgMin = Math.max(0, rgMin - 0.5);
    rgMax = rgMax + 0.5;
  } else {
    const pad = (rgMax - rgMin) * 0.15;
    rgMin = Math.max(0, rgMin - pad);
    rgMax += pad;
  }
  const yRg = (v) => margin.top + plotH - ((v - rgMin) / Math.max(1e-6, rgMax - rgMin)) * plotH;

  let sasaMin = 0;
  let sasaMax = 100;
  if (hasSasa) {
    const valid = sasaVals.filter((v) => v != null);
    sasaMin = Math.min(...valid);
    sasaMax = Math.max(...valid);
    const pad = Math.max(20, (sasaMax - sasaMin) * 0.15);
    sasaMin = Math.max(0, sasaMin - pad);
    sasaMax += pad;
  }
  const ySasa = (v) =>
    margin.top + plotH - ((v - sasaMin) / Math.max(1e-6, sasaMax - sasaMin)) * plotH;

  const rgPoints = rgVals.map((v, i) => `${xAtSlot(i).toFixed(1)},${yRg(v).toFixed(1)}`).join(' ');
  const sasaPoints = hasSasa
    ? sasaVals
        .map((v, i) => (v == null ? null : `${xAtSlot(i).toFixed(1)},${ySasa(v).toFixed(1)}`))
        .filter(Boolean)
        .join(' ')
    : '';

  const activeSlot = findClosestFrameSlot(frames, opts.activeFrame);
  const activeCx = activeSlot >= 0 ? xAtSlot(activeSlot) : margin.left;
  const xLabelEnd = axis.useFrameIndex
    ? `Frame ${frames[frames.length - 1].frame_index + 1}`
    : `${fmtNum(maxX, axis.unit === 'ns' ? 2 : 0)} ${axis.unit}`;
  const xLabelStart = axis.useFrameIndex
    ? `Frame ${frames[0].frame_index + 1}`
    : `${fmtNum(minX, axis.unit === 'ns' ? 2 : 0)} ${axis.unit}`;

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" data-md-chart="rg_sasa">`,
    `<rect x="0" y="0" width="${width}" height="${height}" rx="6" fill="${PALETTE.bg}" stroke="${PALETTE.border}" />`,
    `<rect x="${margin.left}" y="${margin.top}" width="${plotW}" height="${plotH}" fill="${PALETTE.plotBg}" />`,
    buildGridLines({ plotLeft: margin.left, plotRight, plotTop: margin.top, plotHeight: plotH, minVal: rgMin, maxVal: rgMax, digits: 2, side: 'left', color: PALETTE.blue }),
    hasSasa
      ? buildGridLines({ plotLeft: margin.left, plotRight, plotTop: margin.top, plotHeight: plotH, minVal: sasaMin, maxVal: sasaMax, digits: 0, side: 'right', color: PALETTE.violet })
      : '',
    `<text x="14" y="19" font-family="Inter,Segoe UI,sans-serif" font-size="11.5" font-weight="600" fill="${PALETTE.ink}">Radius of Gyration (Å)${hasSasa ? ' &amp; SASA (Å²)' : ''}</text>`,
    `<text x="${plotRight}" y="19" text-anchor="end" font-family="Inter,Segoe UI,sans-serif" font-size="10.5" fill="${PALETTE.muted}"><tspan fill="${PALETTE.blue}">● Rg</tspan>${hasSasa ? `<tspan dx="10" fill="${PALETTE.violet}">● SASA</tspan>` : ''}</text>`,
    `<polyline points="${rgPoints}" fill="none" stroke="${PALETTE.blue}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />`,
    sasaPoints
      ? `<polyline points="${sasaPoints}" fill="none" stroke="${PALETTE.violet}" stroke-width="1.8" stroke-dasharray="5 3" stroke-linejoin="round" stroke-linecap="round" />`
      : '',
    activeSlot >= 0
      ? `<circle cx="${activeCx.toFixed(1)}" cy="${yRg(rgVals[activeSlot]).toFixed(1)}" r="3.5" fill="${PALETTE.blue}" stroke="#ffffff" stroke-width="1.2" />`
      : '',
    activeSlot >= 0 && sasaVals[activeSlot] != null
      ? `<circle cx="${activeCx.toFixed(1)}" cy="${ySasa(sasaVals[activeSlot]).toFixed(1)}" r="3.5" fill="${PALETTE.violet}" stroke="#ffffff" stroke-width="1.2" />`
      : '',
    `<text x="${margin.left}" y="${height - 8}" font-family="JetBrains Mono,monospace" font-size="10" fill="${PALETTE.muted}">${escapeXml(xLabelStart)}</text>`,
    `<text x="${plotRight}" y="${height - 8}" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="10" fill="${PALETTE.muted}">${escapeXml(xLabelEnd)}</text>`,
    renderTimeCursorAndHitCols({
      frames,
      xAtSlot,
      plotLeft: margin.left,
      plotRight,
      plotTop: margin.top,
      plotHeight: plotH,
      activeSlot,
    }),
    '</svg>',
  ].join('');
}

function parseDonorChainRes(label) {
  const m = String(label || '').match(/([A-Za-z0-9]+):(-?\d+)/);
  if (!m) return { chain: '', resSeq: null, resKey: '' };
  return { chain: m[1], resSeq: Number(m[2]), resKey: `${m[1]}:${m[2]}` };
}

/**
 * Renders top H-bond and metal donor occupancy (%) horizontal bar summary.
 *
 * @param {object | null} report
 * @param {{ width?: number, height?: number }} [opts]
 * @returns {string}
 */
export function renderMdContactsChartSvg(report, opts = {}) {
  const width = clampDim(opts.width, 760, 260);
  const height = clampDim(opts.height, 188, 120);
  const hbonds = Array.isArray(report?.hbonds) ? report.hbonds : [];
  const metals = Array.isArray(report?.metals) ? report.metals : [];

  const rows = [];
  for (const hb of hbonds.slice(0, 6)) {
    rows.push({
      kind: 'hbond',
      label: `${hb.protein_res_name} ${hb.protein_chain}:${hb.protein_res_seq}.${hb.protein_atom} ↔ ${hb.partner_label}.${hb.partner_atom}`,
      occupancy: Number(hb.occupancy_pct ?? 0),
      dist: Number(hb.mean_distance_angstrom ?? 0),
      resKey: `${hb.protein_chain}:${hb.protein_res_seq}`,
      chain: hb.protein_chain,
      resSeq: Number(hb.protein_res_seq),
    });
  }
  for (const m of metals) {
    for (const d of (m.donors || []).slice(0, 3)) {
      const parsed = parseDonorChainRes(d.donor_label);
      rows.push({
        kind: 'metal',
        label: `${m.metal_label} ↔ ${d.donor_label}.${d.donor_atom}`,
        occupancy: Number(d.occupancy_pct ?? 0),
        dist: Number(d.mean_distance_angstrom ?? 0),
        resKey: parsed.resKey,
        chain: parsed.chain,
        resSeq: parsed.resSeq,
      });
    }
  }
  rows.sort((a, b) => b.occupancy - a.occupancy);
  const visibleRows = rows.slice(0, 8);

  if (!visibleRows.length) {
    return renderEmptyChartSvg({
      title: 'H-Bond & Metal Coordination Occupancy (%)',
      message: resolveMdEmptyMessage({
        report,
        emptyState: opts.emptyState,
        zeroMessage: 'No persistent polar H-bonds or metal coordination donors detected.',
        loadedHint: 'compute H-bond and metal coordination occupancy',
        unloadedHint: 'inspect H-bonds and metal coordination',
      }),
      width,
      height,
      kind: 'contacts',
    });
  }

  const labelColW = Math.min(270, Math.round(width * 0.38));
  const rightPad = 76;
  const barAreaW = Math.max(80, width - labelColW - rightPad);
  const topY = 30;
  const rowH = Math.max(16, Math.floor((height - topY - 12) / visibleRows.length));

  const rowEls = visibleRows.map((row, idx) => {
    const y = topY + idx * rowH;
    const barH = Math.max(10, rowH - 5);
    const fillW = Math.max(2, (Math.max(0, Math.min(100, row.occupancy)) / 100) * barAreaW);
    const color = row.kind === 'metal' ? PALETTE.teal : PALETTE.blue;
    const attrs =
      row.resKey && Number.isFinite(row.resSeq)
        ? `data-md-res="${escapeXml(row.resKey)}" data-md-chain="${escapeXml(row.chain)}" data-md-resseq="${row.resSeq}"`
        : '';
    return [
      `<g class="kite-md-contact-row">`,
      `<text x="${labelColW - 8}" y="${(y + barH * 0.78).toFixed(1)}" text-anchor="end" font-family="Inter,Segoe UI,sans-serif" font-size="10.5" fill="${PALETTE.ink}">${escapeXml(row.label.slice(0, 36))}</text>`,
      `<rect x="${labelColW}" y="${y}" width="${barAreaW}" height="${barH}" rx="3" fill="${PALETTE.grid}" />`,
      `<rect x="${labelColW}" y="${y}" width="${fillW.toFixed(1)}" height="${barH}" rx="3" fill="${color}" />`,
      `<text x="${labelColW + barAreaW + 6}" y="${(y + barH * 0.78).toFixed(1)}" font-family="JetBrains Mono,monospace" font-size="10" fill="${PALETTE.muted}">${fmtNum(row.occupancy, 0)}% (${fmtNum(row.dist, 1)}Å)</text>`,
      attrs
        ? `<rect class="kite-md-hit-row" ${attrs} x="0" y="${y}" width="${width}" height="${rowH}" fill="transparent" style="cursor:pointer"><title>${escapeXml(row.label)} · ${fmtNum(row.occupancy, 1)}%</title></rect>`
        : '',
      '</g>',
    ].join('');
  });

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" data-md-chart="contacts">`,
    `<rect x="0" y="0" width="${width}" height="${height}" rx="6" fill="${PALETTE.bg}" stroke="${PALETTE.border}" />`,
    `<text x="14" y="19" font-family="Inter,Segoe UI,sans-serif" font-size="11.5" font-weight="600" fill="${PALETTE.ink}">H-Bond &amp; Metal Coordination Occupancy (%)</text>`,
    `<text x="${width - 14}" y="19" text-anchor="end" font-family="Inter,Segoe UI,sans-serif" font-size="10.5" fill="${PALETTE.muted}"><tspan fill="${PALETTE.blue}">■ H-Bond</tspan><tspan dx="10" fill="${PALETTE.teal}">■ Metal</tspan></text>`,
    rowEls.join(''),
    '</svg>',
  ].join('');
}

const SID_COLORS = Object.freeze({
  hbond: { bit: 1 << 0, label: 'H-Bond', color: '#0ea5e9' },
  hydrophobic: { bit: 1 << 1, label: 'Hydroph.', color: '#65a30d' },
  salt_bridge: { bit: 1 << 2, label: 'Salt', color: '#dc2626' },
  pi_stacking: { bit: 1 << 3, label: 'π–π', color: '#0284c7' },
  halogen_bond: { bit: 1 << 4, label: 'Halogen', color: '#0d9488' },
  metal: { bit: 1 << 5, label: 'Metal', color: '#7c3aed' },
  water_bridge: { bit: 1 << 6, label: 'Water Br.', color: '#6366f1' },
});

const SID_ORDER = ['hbond', 'hydrophobic', 'salt_bridge', 'pi_stacking', 'halogen_bond', 'metal', 'water_bridge'];
const SID_PRIORITY = ['metal', 'salt_bridge', 'hbond', 'pi_stacking', 'halogen_bond', 'water_bridge', 'hydrophobic'];

/**
 * Builds a Map<"CHAIN:RESSEQ", occupancyRecord> from `MdAnalysisReport.interaction_timeline`
 * (falling back to `hbonds`/`metals` when timeline is absent) for 2D diagram % annotation.
 */
export function buildMdOccupancyMap(report) {
  const map = new Map();
  const tl = report?.interaction_timeline;
  if (tl && Array.isArray(tl.residues) && tl.residues.length > 0) {
    for (const r of tl.residues) {
      const key = String(r.residue_key || `${r.chain}:${r.res_seq}`).toUpperCase();
      map.set(key, {
        anyPct: Number(r.any_contact_pct ?? 0),
        hbondPct: Number(r.hbond_pct ?? 0),
        hydrophobicPct: Number(r.hydrophobic_pct ?? 0),
        saltPct: Number(r.salt_bridge_pct ?? 0),
        piPct: Number(r.pi_stacking_pct ?? 0),
        halogenPct: Number(r.halogen_bond_pct ?? 0),
        metalPct: Number(r.metal_pct ?? 0),
        waterPct: Number(r.water_bridge_pct ?? 0),
        dominantKind: String(r.dominant_kind || 'hbond'),
      });
    }
    return map;
  }
  for (const hb of report?.hbonds || []) {
    const key = `${hb.protein_chain}:${hb.protein_res_seq}`.toUpperCase();
    const pct = Number(hb.occupancy_pct ?? 0);
    const prev = map.get(key) || { anyPct: 0, hbondPct: 0, hydrophobicPct: 0, saltPct: 0, piPct: 0, halogenPct: 0, metalPct: 0, waterPct: 0, dominantKind: 'hbond' };
    prev.hbondPct = Math.max(prev.hbondPct, pct);
    prev.anyPct = Math.max(prev.anyPct, pct);
    map.set(key, prev);
  }
  return map;
}

function lerpChannel(a, b, t) {
  return Math.round(a + (b - a) * t);
}

function rgbToHex(r, g, b) {
  const to2 = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${to2(r)}${to2(g)}${to2(b)}`;
}

/**
 * Maps normalized RMSF t in [0, 1] onto a perceptual scientific thermal palette
 * (Cobalt rigid -> Cyan -> Soft Ice median -> Warm Amber -> Crimson flexible).
 */
export function rmsfScalarToHex(t) {
  const x = Math.max(0, Math.min(1, Number(t) || 0));
  const stops = [
    [0.0, [29, 78, 216]],   // #1d4ed8 Cobalt (rigid)
    [0.25, [6, 182, 212]],  // #06b6d4 Cyan
    [0.5, [226, 232, 240]], // #e2e8f0 Soft Ice (median)
    [0.75, [245, 158, 11]], // #f59e0b Amber
    [1.0, [220, 38, 38]],   // #dc2626 Crimson (flexible)
  ];
  for (let i = 0; i < stops.length - 1; i += 1) {
    const [t0, c0] = stops[i];
    const [t1, c1] = stops[i + 1];
    if (x <= t1 || i === stops.length - 2) {
      const u = t1 > t0 ? (x - t0) / (t1 - t0) : 0;
      return rgbToHex(
        lerpChannel(c0[0], c1[0], u),
        lerpChannel(c0[1], c1[1], u),
        lerpChannel(c0[2], c1[2], u)
      );
    }
  }
  return '#dc2626';
}

/**
 * Computes per-residue 3D overpaint hex colors (`Record<"CHAIN:RESSEQ", "#rrggbb">`)
 * from `MdAnalysisReport.rmsf` using robust 5th–95th percentile normalization.
 */
export function computeRmsfHeatmapColors(report) {
  const pts = Array.isArray(report?.rmsf) ? report.rmsf : [];
  if (!pts.length) {
    return { colors: {}, minRmsf: 0, maxRmsf: 0, p05: 0, p95: 0, residueCount: 0 };
  }
  const vals = pts
    .map((p) => Number(p.rmsf_angstrom ?? 0))
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  const minRmsf = vals[0] ?? 0;
  const maxRmsf = vals[vals.length - 1] ?? 1;
  const p05 = vals[Math.floor((vals.length - 1) * 0.05)] ?? minRmsf;
  const p95 = vals[Math.floor((vals.length - 1) * 0.95)] ?? maxRmsf;
  const lo = p05;
  const hi = p95 > lo + 0.05 ? p95 : Math.max(lo + 0.1, maxRmsf);
  const span = Math.max(0.05, hi - lo);
  const colors = {};
  for (const p of pts) {
    const key = `${String(p.chain || 'A').toUpperCase()}:${p.res_seq}`;
    const v = Number(p.rmsf_angstrom ?? 0);
    const t = Math.max(0, Math.min(1, (v - lo) / span));
    colors[key] = rmsfScalarToHex(t);
  }
  return {
    colors,
    minRmsf,
    maxRmsf,
    p05: lo,
    p95: hi,
    residueCount: pts.length,
  };
}

/**
 * Renders Maestro-SID-style dual-panel Interaction Analysis SVG:
 *   Left  (40%): Stacked Contact Fraction bars across all 7 non-covalent classes
 *   Right (60%): Total Contacts sparkline + clickable Residue x Time Contact Heatmap
 *
 * @param {object | null} report
 * @param {{ width?: number, height?: number, activeFrame?: number, selectedResKey?: string | null }} [opts]
 * @returns {string}
 */
export function renderMdSidChartSvg(report, opts = {}) {
  const width = clampDim(opts.width, 980, 420);
  const height = clampDim(opts.height, 232, 160);
  const tl = report?.interaction_timeline;
  const frames = Array.isArray(report?.frames) ? report.frames : [];
  const residues = Array.isArray(tl?.residues) ? tl.residues : [];

  if (!residues.length || !frames.length) {
    // Gracefully fall back to classic H-bond/metal summary if no ligand timeline exists (e.g. apo MD)
    return renderMdContactsChartSvg(report, { width, height, emptyState: opts.emptyState });
  }

  const visible = residues.slice(0, 10);
  const axis = computeTimeAxis(frames);
  const activeSlot = findClosestFrameSlot(frames, opts.activeFrame ?? 0);

  const leftPad = 88;
  const midGap = 44;
  const rightPad = 14;
  const stackW = Math.max(120, Math.round((width - leftPad - midGap - rightPad) * 0.30));
  const heatLeft = leftPad + stackW + midGap;
  const heatW = Math.max(200, width - heatLeft - rightPad);

  const legendY = 18;
  const sparkTop = 28;
  const sparkH = 24;
  const gridTop = sparkTop + sparkH + 8;
  const gridBottom = height - 22;
  const gridH = Math.max(60, gridBottom - gridTop);
  const rowH = gridH / visible.length;

  // Max stacked fraction for left bar axis (usually 1.0 or >1.0 when multiple classes co-occur)
  let maxFrac = 1.0;
  for (const r of visible) {
    const f = Number(r.total_fraction ?? 0);
    if (f > maxFrac) maxFrac = f;
  }
  maxFrac = Math.ceil(maxFrac * 4) / 4; // neat 0.25 increments

  // Top sparkline: per-frame total contacts
  const totals = Array.isArray(tl.per_frame_total_contacts) ? tl.per_frame_total_contacts : [];
  const maxTot = Math.max(1, ...totals);
  const nFrames = frames.length;
  const maxCols = Math.min(nFrames, Math.max(40, Math.floor(heatW / 3)));
  const colW = heatW / maxCols;

  const sparkPts = [];
  for (let c = 0; c < maxCols; c += 1) {
    const f0 = Math.floor((c / maxCols) * nFrames);
    const f1 = Math.max(f0 + 1, Math.floor(((c + 1) / maxCols) * nFrames));
    let sum = 0;
    for (let f = f0; f < Math.min(f1, totals.length); f += 1) {
      sum += Number(totals[f] ?? 0);
    }
    const avg = sum / Math.max(1, Math.min(f1, totals.length) - f0);
    const x = heatLeft + (c + 0.5) * colW;
    const y = sparkTop + sparkH - (avg / maxTot) * (sparkH - 2);
    sparkPts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }

  // Stacked bars + Residue x Time heatmap cells
  const barEls = [];
  const heatEls = [];
  const selKey = String(opts.selectedResKey || '').toUpperCase();

  for (let ri = 0; ri < visible.length; ri += 1) {
    const r = visible[ri];
    const y = gridTop + ri * rowH;
    const bh = Math.max(7, rowH - 3.5);
    const by = y + (rowH - bh) * 0.5;
    const rKey = String(r.residue_key || `${r.chain}:${r.res_seq}`);
    const isSel = selKey && selKey === rKey.toUpperCase();
    const labelText = `${r.res_name} ${r.chain}:${r.res_seq}`;

    // Left residue label + stacked bar background
    barEls.push(
      `<text x="${leftPad - 6}" y="${(by + bh * 0.78).toFixed(1)}" text-anchor="end" font-family="Inter,Segoe UI,sans-serif" font-size="10" font-weight="${isSel ? '700' : '500'}" fill="${isSel ? PALETTE.blue : PALETTE.ink}">${escapeXml(labelText)}</text>`,
      `<rect x="${leftPad}" y="${by.toFixed(1)}" width="${stackW}" height="${bh.toFixed(1)}" rx="2" fill="#f1f5f9" />`
    );

    let cursorX = leftPad;
    const segs = [
      ['hbond', Number(r.hbond_pct ?? 0) / 100],
      ['hydrophobic', Number(r.hydrophobic_pct ?? 0) / 100],
      ['salt_bridge', Number(r.salt_bridge_pct ?? 0) / 100],
      ['pi_stacking', Number(r.pi_stacking_pct ?? 0) / 100],
      ['halogen_bond', Number(r.halogen_bond_pct ?? 0) / 100],
      ['metal', Number(r.metal_pct ?? 0) / 100],
      ['water_bridge', Number(r.water_bridge_pct ?? 0) / 100],
    ];
    for (const [k, frac] of segs) {
      if (frac <= 0.004) continue;
      const wSeg = Math.max(1.5, (frac / maxFrac) * stackW);
      const clampedW = Math.min(wSeg, leftPad + stackW - cursorX);
      if (clampedW > 0.3) {
        barEls.push(
          `<rect x="${cursorX.toFixed(1)}" y="${by.toFixed(1)}" width="${clampedW.toFixed(1)}" height="${bh.toFixed(1)}" fill="${SID_COLORS[k].color}" />`
        );
        cursorX += clampedW;
      }
    }

    // Percentage tag at right edge of bar
    barEls.push(
      `<text x="${(leftPad + stackW + 5).toFixed(1)}" y="${(by + bh * 0.80).toFixed(1)}" font-family="JetBrains Mono,monospace" font-size="9.5" fill="${PALETTE.muted}">${Math.round(Number(r.any_contact_pct ?? 0))}%</text>`,
      `<rect class="kite-md-hit-row" data-md-res="${escapeXml(rKey)}" data-md-chain="${escapeXml(r.chain)}" data-md-resseq="${r.res_seq}" x="0" y="${y.toFixed(1)}" width="${leftPad + stackW + 34}" height="${rowH.toFixed(1)}" fill="transparent" style="cursor:pointer"><title>${escapeXml(labelText)} · Any ${fmtNum(r.any_contact_pct, 1)}% (H-Bond ${fmtNum(r.hbond_pct, 0)}%, Hydroph ${fmtNum(r.hydrophobic_pct, 0)}%, Salt ${fmtNum(r.salt_bridge_pct, 0)}%, π–π ${fmtNum(r.pi_stacking_pct, 0)}%, Metal ${fmtNum(r.metal_pct, 0)}%${tl.water_bridge_enabled ? `, Water ${fmtNum(r.water_bridge_pct, 0)}%` : ''})</title></rect>`
    );

    // Right heatmap strip for this residue
    const masks = Array.isArray(r.timeline_bitmasks) ? r.timeline_bitmasks : [];
    heatEls.push(
      `<rect x="${heatLeft}" y="${by.toFixed(1)}" width="${heatW}" height="${bh.toFixed(1)}" fill="#f8fafc" />`
    );
    for (let c = 0; c < maxCols; c += 1) {
      const f0 = Math.floor((c / maxCols) * nFrames);
      const f1 = Math.max(f0 + 1, Math.floor(((c + 1) / maxCols) * nFrames));
      let unionMask = 0;
      let activeCount = 0;
      const span = Math.max(1, Math.min(f1, masks.length) - f0);
      for (let f = f0; f < Math.min(f1, masks.length); f += 1) {
        const m = Number(masks[f] ?? 0);
        if (m !== 0) {
          unionMask |= m;
          activeCount += 1;
        }
      }
      if (unionMask === 0) continue;
      let fillCol = SID_COLORS.hydrophobic.color;
      for (const pk of SID_PRIORITY) {
        if ((unionMask & SID_COLORS[pk].bit) !== 0) {
          fillCol = SID_COLORS[pk].color;
          break;
        }
      }
      const opacity = (0.35 + 0.65 * (activeCount / span)).toFixed(2);
      const cx = heatLeft + c * colW;
      heatEls.push(
        `<rect x="${cx.toFixed(1)}" y="${by.toFixed(1)}" width="${Math.max(1.2, colW + 0.3).toFixed(1)}" height="${bh.toFixed(1)}" fill="${fillCol}" fill-opacity="${opacity}" />`
      );
    }
  }

  // Clickable time columns across the heatmap & sparkline
  const hitCols = [];
  for (let c = 0; c < maxCols; c += 1) {
    const fSlot = Math.min(nFrames - 1, Math.floor(((c + 0.5) / maxCols) * nFrames));
    const fi = Number(frames[fSlot]?.frame_index ?? fSlot);
    const tVal = axis.xValue(frames[fSlot], fSlot);
    const tLabel = axis.useFrameIndex ? `Frame #${fi + 1}` : `${fmtNum(tVal, 1)} ${axis.unit}`;
    const cx = heatLeft + c * colW;
    hitCols.push(
      `<rect class="kite-md-hit-col" data-md-frame="${fi}" x="${cx.toFixed(1)}" y="${sparkTop}" width="${Math.max(2, colW).toFixed(1)}" height="${(gridBottom - sparkTop).toFixed(1)}" fill="transparent" style="cursor:pointer"><title>${escapeXml(tLabel)} · ${Number(totals[fSlot] ?? 0)} contacts</title></rect>`
    );
  }

  const activeX = activeSlot >= 0
    ? heatLeft + (activeSlot / Math.max(1, nFrames - 1)) * heatW
    : heatLeft;

  const activeLegendKinds = SID_ORDER.filter((k) => {
    if (k === 'water_bridge' && !tl.water_bridge_enabled) return false;
    return true;
  });
  const legendSpans = activeLegendKinds
    .map(
      (k, i) =>
        `<tspan${i > 0 ? ' dx="8"' : ''} fill="${SID_COLORS[k].color}">■ ${SID_COLORS[k].label}</tspan>`
    )
    .join('');

  const xLabelStart = axis.useFrameIndex ? 'Frame 1' : `${fmtNum(axis.xValue(frames[0], 0), 1)} ${axis.unit}`;
  const xLabelEnd = axis.useFrameIndex
    ? `Frame ${nFrames}`
    : `${fmtNum(axis.xValue(frames[nFrames - 1], nFrames - 1), 1)} ${axis.unit}`;

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" data-md-chart="sid">`,
    `<rect x="0" y="0" width="${width}" height="${height}" rx="6" fill="${PALETTE.bg}" stroke="${PALETTE.border}" />`,
    `<text x="12" y="${legendY}" font-family="Inter,Segoe UI,sans-serif" font-size="11.5" font-weight="600" fill="${PALETTE.ink}">Interaction SID · Contact Fraction &amp; Timeline</text>`,
    `<text x="${width - 12}" y="${legendY}" text-anchor="end" font-family="Inter,Segoe UI,sans-serif" font-size="10" fill="${PALETTE.muted}">${legendSpans}</text>`,
    // Top sparkline frame
    `<rect x="${heatLeft}" y="${sparkTop}" width="${heatW}" height="${sparkH}" rx="2" fill="${PALETTE.plotBg}" stroke="${PALETTE.grid}" />`,
    sparkPts.length > 1
      ? `<polyline fill="none" stroke="${PALETTE.ink}" stroke-width="1.35" points="${sparkPts.join(' ')}" />`
      : '',
    `<rect x="${heatLeft + 4}" y="${sparkTop + 2}" width="118" height="12" rx="2" fill="${PALETTE.plotBg}" fill-opacity="0.82" />`,
    `<text x="${heatLeft + 7}" y="${sparkTop + 11}" font-family="Inter,Segoe UI,sans-serif" font-size="9" font-weight="600" fill="${PALETTE.muted}">Total contacts (max ${maxTot})</text>`,
    // Stacked bar axis header
    `<text x="${leftPad}" y="${sparkTop + 16}" font-family="JetBrains Mono,monospace" font-size="9.5" fill="${PALETTE.muted}">0.0</text>`,
    `<text x="${leftPad + stackW}" y="${sparkTop + 16}" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="9.5" fill="${PALETTE.muted}">${fmtNum(maxFrac, 1)} frac</text>`,
    barEls.join(''),
    heatEls.join(''),
    `<rect x="${heatLeft}" y="${gridTop}" width="${heatW}" height="${gridH}" fill="none" stroke="${PALETTE.grid}" />`,
    `<line x1="${activeX.toFixed(1)}" y1="${sparkTop}" x2="${activeX.toFixed(1)}" y2="${gridBottom}" stroke="${PALETTE.cursor}" stroke-width="1.4" stroke-dasharray="3 2" />`,
    `<text x="${heatLeft}" y="${height - 7}" font-family="JetBrains Mono,monospace" font-size="9.5" fill="${PALETTE.muted}">${escapeXml(xLabelStart)}</text>`,
    `<text x="${heatLeft + heatW}" y="${height - 7}" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="9.5" fill="${PALETTE.muted}">${escapeXml(xLabelEnd)}</text>`,
    `<text x="${leftPad}" y="${height - 7}" font-family="Inter,Segoe UI,sans-serif" font-size="9.5" fill="${PALETTE.muted}">Top ${visible.length}/${residues.length} residues (click to focus 3D)</text>`,
    hitCols.join(''),
    '</svg>',
  ].join('');
}

/**
 * Renders a custom MD collective-variable (Distance / Angle / Dihedral) time-series
 * with Mean ± SD band on the left and a Y-aligned 24-bin distribution histogram on the right.
 *
 * @param {object | null} geoReport
 * @param {{ width?: number, height?: number, activeFrame?: number }} [opts]
 * @returns {string}
 */
export function renderMdGeometrySeriesSvg(geoReport, opts = {}) {
  const width = clampDim(opts.width, 980, 400);
  const height = clampDim(opts.height, 196, 140);
  const points = Array.isArray(geoReport?.points) ? geoReport.points : [];
  if (!points.length) {
    return renderEmptyChartSvg({
      title: 'Distance / Angle / Dihedral Time Series',
      message: 'Pick a preset chip above or enter 2–4 atoms and click Compute Series.',
      width,
      height,
      kind: 'geometry',
    });
  }

  const unit = String(geoReport.unit || 'Å');
  const isDihedral = geoReport.kind === 'dihedral';
  const histBins = Array.isArray(geoReport.histogram) ? geoReport.histogram : [];
  const axis = computeTimeAxis(points);
  const activeSlot = findClosestFrameSlot(points, opts.activeFrame ?? 0);

  const margin = { top: 28, right: 14, bottom: 26, left: 52 };
  const histGap = 14;
  const histW = Math.max(88, Math.round((width - margin.left - margin.right) * 0.24));
  const plotW = Math.max(180, width - margin.left - margin.right - histGap - histW);
  const plotRight = margin.left + plotW;
  const histLeft = plotRight + histGap;
  const plotH = Math.max(60, height - margin.top - margin.bottom);

  const vals = points.map((p) => Number(p.value ?? 0));
  let yMin = isDihedral ? -180 : Math.min(...vals);
  let yMax = isDihedral ? 180 : Math.max(...vals);
  if (!isDihedral) {
    const span = Math.max(0.2, yMax - yMin);
    yMin = Math.max(0, yMin - span * 0.08);
    yMax = yMax + span * 0.08;
  }

  const xAtSlot = (slot) =>
    points.length === 1 ? margin.left + plotW * 0.5 : margin.left + (slot / (points.length - 1)) * plotW;
  const yAt = (v) => margin.top + plotH - ((v - yMin) / Math.max(1e-6, yMax - yMin)) * plotH;

  const mean = Number(geoReport.mean ?? 0);
  const sd = Number(geoReport.std_dev ?? 0);
  const yMean = yAt(mean);
  const yBandTop = yAt(Math.min(yMax, mean + sd));
  const yBandBot = yAt(Math.max(yMin, mean - sd));

  // For dihedrals, break polyline on +/-180 wraparound jumps > 180 deg so plot stays crisp!
  const segments = [];
  let curSeg = [];
  for (let i = 0; i < points.length; i += 1) {
    if (isDihedral && i > 0 && Math.abs(vals[i] - vals[i - 1]) > 180) {
      if (curSeg.length > 0) segments.push(curSeg);
      curSeg = [];
    }
    curSeg.push(`${xAtSlot(i).toFixed(1)},${yAt(vals[i]).toFixed(1)}`);
  }
  if (curSeg.length > 0) segments.push(curSeg);
  const strokeCol = isDihedral ? PALETTE.violet : geoReport.kind === 'angle' ? PALETTE.amber : PALETTE.blue;
  const lineMarkup = segments
    .map((pts) =>
      pts.length > 1
        ? `<polyline fill="none" stroke="${strokeCol}" stroke-width="1.5" points="${pts.join(' ')}" />`
        : ''
    )
    .join('');

  // Y ticks
  const yTicks = isDihedral ? [-180, -90, 0, 90, 180] : [yMin, (yMin + yMax) * 0.5, yMax];
  const gridEls = yTicks.map((v) => {
    const yy = yAt(v);
    return [
      `<line x1="${margin.left}" y1="${yy.toFixed(1)}" x2="${plotRight}" y2="${yy.toFixed(1)}" stroke="${PALETTE.grid}" stroke-width="1" />`,
      `<text x="${margin.left - 6}" y="${(yy + 3.5).toFixed(1)}" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="9.5" fill="${PALETTE.muted}">${fmtNum(v, isDihedral ? 0 : 1)}</text>`,
    ].join('');
  });

  // Y-aligned 24-bin histogram on the right
  const maxFrac = Math.max(0.01, ...histBins.map((b) => Number(b.fraction ?? 0)));
  const histEls = histBins.map((b) => {
    const y1 = yAt(Number(b.bin_end ?? 0));
    const y2 = yAt(Number(b.bin_start ?? 0));
    const top = Math.min(y1, y2);
    const bh = Math.max(1.5, Math.abs(y2 - y1) - 0.8);
    const bw = (Number(b.fraction ?? 0) / maxFrac) * (histW - 6);
    if (bw <= 0.4) return '';
    return `<rect x="${histLeft}" y="${top.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="1.5" fill="${strokeCol}" fill-opacity="0.78"><title>${fmtNum(b.bin_start, 1)}–${fmtNum(b.bin_end, 1)} ${escapeXml(unit)}: ${(Number(b.fraction) * 100).toFixed(1)}% (${b.count})</title></rect>`;
  });

  const activeCx = activeSlot >= 0 ? xAtSlot(activeSlot) : margin.left;
  const activeCy = activeSlot >= 0 ? yAt(vals[activeSlot]) : margin.top;
  const xLabelStart = axis.useFrameIndex ? 'Frame 1' : `${fmtNum(axis.xValue(points[0], 0), 1)} ${axis.unit}`;
  const xLabelEnd = axis.useFrameIndex
    ? `Frame ${points.length}`
    : `${fmtNum(axis.xValue(points[points.length - 1], points.length - 1), 1)} ${axis.unit}`;
  const statsText = `Mean ${fmtNum(mean, isDihedral ? 1 : 2)} ± ${fmtNum(sd, isDihedral ? 1 : 2)} ${unit} · Med ${fmtNum(geoReport.median, 1)} · [${fmtNum(geoReport.min, 1)}..${fmtNum(geoReport.max, 1)}]`;

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" data-md-chart="geometry">`,
    `<rect x="0" y="0" width="${width}" height="${height}" rx="6" fill="${PALETTE.bg}" stroke="${PALETTE.border}" />`,
    `<text x="12" y="18" font-family="Inter,Segoe UI,sans-serif" font-size="11" font-weight="600" fill="${PALETTE.ink}">${escapeXml(geoReport.label || 'Geometry Monitor')} (${escapeXml(unit)})</text>`,
    `<text x="${width - 12}" y="18" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="9.5" fill="${PALETTE.muted}">${escapeXml(statsText)}</text>`,
    `<rect x="${margin.left}" y="${margin.top}" width="${plotW}" height="${plotH}" fill="${PALETTE.plotBg}" stroke="${PALETTE.grid}" />`,
    `<rect x="${histLeft}" y="${margin.top}" width="${histW}" height="${plotH}" fill="${PALETTE.plotBg}" stroke="${PALETTE.grid}" />`,
    !isDihedral
      ? `<rect x="${margin.left}" y="${yBandTop.toFixed(1)}" width="${plotW}" height="${Math.max(1, yBandBot - yBandTop).toFixed(1)}" fill="${strokeCol}" fill-opacity="0.10" />`
      : '',
    gridEls.join(''),
    `<line x1="${margin.left}" y1="${yMean.toFixed(1)}" x2="${plotRight}" y2="${yMean.toFixed(1)}" stroke="${strokeCol}" stroke-width="1" stroke-dasharray="4 3" opacity="0.7" />`,
    lineMarkup,
    histEls.join(''),
    activeSlot >= 0
      ? `<circle cx="${activeCx.toFixed(1)}" cy="${activeCy.toFixed(1)}" r="3.8" fill="${strokeCol}" stroke="#ffffff" stroke-width="1.3" />`
      : '',
    `<text x="${margin.left}" y="${height - 7}" font-family="JetBrains Mono,monospace" font-size="9.5" fill="${PALETTE.muted}">${escapeXml(xLabelStart)}</text>`,
    `<text x="${plotRight}" y="${height - 7}" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="9.5" fill="${PALETTE.muted}">${escapeXml(xLabelEnd)}</text>`,
    `<text x="${histLeft + histW * 0.5}" y="${height - 7}" text-anchor="middle" font-family="Inter,Segoe UI,sans-serif" font-size="9.5" fill="${PALETTE.muted}">Distribution</text>`,
    renderTimeCursorAndHitCols({
      frames: points,
      xAtSlot,
      plotLeft: margin.left,
      plotRight,
      plotTop: margin.top,
      plotHeight: plotH,
      activeSlot,
    }),
    '</svg>',
  ].join('');
}
