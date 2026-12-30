// SPDX-License-Identifier: Apache-2.0
/**
 * Pure-SVG Faz B & Faz C Molecular Dynamics visualizations and Publication Multi-Panel Composer:
 *   - PCA + 2D Boltzmann Free Energy Landscape (FEL: ΔG = -kB·T·ln P) with clickable basin minima
 *   - Daura (1999) GROMOS RMSD Clustering population bars & membership timeline
 *   - Dynamic Cross-Correlation Matrix (DCCM: C_ij ∈ [-1, +1]) divergent heatmap + top pairs
 *   - Kabsch–Sander (1983) DSSP secondary structure composition curves & Residue × Time map
 *   - Binding Energy trajectory curve (Vina Empirical / KITE Apex 3-CNN) + component breakdown
 *   - GROMACS .edr / .xvg thermodynamics monitor
 *   - Multi-Replica / Apo-vs-Holo Ensemble Mean ± SD RMSD + ΔRMSF divergent chart
 *   - One-Click 6-Panel Publication Vector SVG & self-contained HTML Report
 */

import {
  renderMdRmsdChartSvg,
  renderMdRmsfChartSvg,
  renderMdSidChartSvg,
} from './mdCharts.js';

const PALETTE = Object.freeze({
  bg: '#ffffff',
  plotBg: '#f8fafc',
  border: '#d6dde8',
  grid: '#e2e8f0',
  ink: '#16202e',
  muted: '#475569',
  blue: '#0b63ce',
  teal: '#0d9488',
  amber: '#d97706',
  violet: '#7c3aed',
  rose: '#e11d48',
  emerald: '#16a34a',
  cursor: '#dc2626',
});

const CLUSTER_COLORS = [
  '#0b63ce',
  '#0d9488',
  '#d97706',
  '#7c3aed',
  '#e11d48',
  '#16a34a',
  '#0284c7',
  '#c026d3',
  '#65a30d',
  '#64748b',
];

const COMPARE_COLORS = ['#0b63ce', '#e11d48', '#0d9488', '#d97706', '#7c3aed', '#16a34a'];

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtNum(val, digits = 2) {
  const n = Number(val);
  return Number.isFinite(n) ? n.toFixed(digits) : '0';
}

function clampDim(v, fallback, min) {
  const n = Number(v);
  return Number.isFinite(n) && n >= min ? Math.round(n) : fallback;
}

function renderEmptySvg(kind, title, message, width = 980, height = 228) {
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" data-md-chart="${escapeXml(kind)}">`,
    `<rect x="0" y="0" width="${width}" height="${height}" rx="6" fill="${PALETTE.bg}" stroke="${PALETTE.border}" />`,
    `<text x="14" y="20" font-family="Inter,Segoe UI,sans-serif" font-size="11.5" font-weight="600" fill="${PALETTE.ink}">${escapeXml(title)}</text>`,
    `<text x="${width * 0.5}" y="${height * 0.55}" text-anchor="middle" font-family="Inter,Segoe UI,sans-serif" font-size="11.5" fill="${PALETTE.muted}">${escapeXml(message)}</text>`,
    '</svg>',
  ].join('');
}

function lerpRgb(c0, c1, t) {
  const u = Math.max(0, Math.min(1, t));
  const r = Math.round(c0[0] + (c1[0] - c0[0]) * u);
  const g = Math.round(c0[1] + (c1[1] - c0[1]) * u);
  const b = Math.round(c0[2] + (c1[2] - c0[2]) * u);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

/**
 * Perceptual low-energy (deep indigo/blue) -> mid (teal/emerald) -> high-energy (amber/ivory) FEL ramp.
 */
export function felEnergyToHex(dg, maxDg) {
  const t = Math.max(0, Math.min(1, Number(dg || 0) / Math.max(0.25, Number(maxDg || 1))));
  const stops = [
    [0.0, [29, 43, 128]],
    [0.25, [14, 116, 144]],
    [0.5, [16, 185, 129]],
    [0.75, [245, 158, 11]],
    [1.0, [254, 243, 199]],
  ];
  for (let i = 0; i < stops.length - 1; i += 1) {
    const [t0, c0] = stops[i];
    const [t1, c1] = stops[i + 1];
    if (t <= t1) return lerpRgb(c0, c1, (t - t0) / Math.max(1e-6, t1 - t0));
  }
  return '#fef3c7';
}

/**
 * Divergent Blue (-1.0 anti-correlated) -> White (0.0) -> Red (+1.0 correlated) DCCM ramp.
 */
export function dccmCorrToHex(corr) {
  const c = Math.max(-1, Math.min(1, Number(corr || 0)));
  if (c >= 0) {
    return lerpRgb([255, 255, 255], [220, 38, 38], c);
  }
  return lerpRgb([255, 255, 255], [29, 78, 216], -c);
}

function formatTimeAxisMeta(timesPs) {
  const maxT = timesPs.length ? Math.max(...timesPs.map((v) => Number(v || 0))) : 0;
  const useNs = maxT >= 2000;
  return {
    unit: useNs ? 'ns' : 'ps',
    scale: useNs ? 0.001 : 1,
    fmt(tPs) {
      return `${fmtNum(Number(tPs || 0) * (useNs ? 0.001 : 1), useNs ? 1 : 0)} ${useNs ? 'ns' : 'ps'}`;
    },
  };
}

/**
 * 1. PCA + 2D Boltzmann Free Energy Landscape (ΔG = -kB·T·ln P) SVG.
 */
export function renderMdPcaFelChartSvg(report, opts = {}) {
  const width = clampDim(opts.width, 980, 460);
  const height = clampDim(opts.height, 232, 160);
  const pca = report?.pca_fel;
  if (!pca || !Array.isArray(pca.frames) || pca.frames.length < 3) {
    return renderEmptySvg(
      'pca_fel',
      'PCA & 2D Free Energy Landscape (FEL)',
      'Run Trajectory Analytics to compute Cα PCA and 2D Boltzmann Free Energy Landscape.',
      width,
      height
    );
  }

  const g = Math.max(4, Number(pca.fel_grid_size || 32));
  const felTop = 28;
  const felBottom = height - 26;
  const felH = Math.max(80, felBottom - felTop);
  const felW = Math.min(260, Math.round(felH * 1.38));
  const felLeft = 48;
  const felRight = felLeft + felW;
  const cbLeft = felRight + 10;
  const cbW = 10;

  const rightLeft = cbLeft + cbW + 58;
  const rightPad = 14;
  const rightW = Math.max(200, width - rightLeft - rightPad);
  const rightSplitH = Math.round((felH - 36) * 0.56);

  const maxDg = Math.max(0.5, Number(pca.max_delta_g_kcal_mol || 3.0));
  const cellW = felW / g;
  const cellH = felH / g;
  const grid = Array.isArray(pca.fel_grid_kcal_mol) ? pca.fel_grid_kcal_mol : [];

  const cells = [];
  for (let r = 0; r < g; r += 1) {
    for (let c = 0; c < g; c += 1) {
      const val = grid[r * g + c];
      if (val == null || !Number.isFinite(Number(val))) continue;
      const x = felLeft + c * cellW;
      const y = felBottom - (r + 1) * cellH;
      cells.push(
        `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${(cellW + 0.4).toFixed(1)}" height="${(cellH + 0.4).toFixed(1)}" fill="${felEnergyToHex(val, maxDg)}" />`
      );
    }
  }

  const span1 = Math.max(1e-5, Number(pca.pc1_max) - Number(pca.pc1_min));
  const span2 = Math.max(1e-5, Number(pca.pc2_max) - Number(pca.pc2_min));
  const xPc1 = (v) => felLeft + ((Number(v) - Number(pca.pc1_min)) / span1) * felW;
  const yPc2 = (v) => felBottom - ((Number(v) - Number(pca.pc2_min)) / span2) * felH;

  // Faint trajectory scatter dots (strided to <= 240 dots)
  const scatterStride = Math.max(1, Math.floor(pca.frames.length / 240));
  const scatterDots = [];
  let activePt = null;
  const activeFrame = Number(opts.activeFrame ?? -1);
  for (let i = 0; i < pca.frames.length; i += 1) {
    const f = pca.frames[i];
    if (f.frame_index === activeFrame) activePt = f;
    if (i % scatterStride === 0) {
      scatterDots.push(
        `<circle cx="${xPc1(f.pc1).toFixed(1)}" cy="${yPc2(f.pc2).toFixed(1)}" r="1.35" fill="#0f172a" fill-opacity="0.22" />`
      );
    }
  }

  // Clickable Basin Minima pins
  const basins = Array.isArray(pca.basins) ? pca.basins : [];
  const basinPins = [];
  const basinChips = [];
  const chipTop = felTop + rightSplitH + 26;
  const chipW = Math.floor((rightW - 16) / Math.max(1, Math.min(5, basins.length || 1)));
  basins.slice(0, 5).forEach((b, idx) => {
    const bx = xPc1(b.pc1);
    const by = yPc2(b.pc2);
    const tLabel = formatTimeAxisMeta(pca.frames.map((f) => f.time_ps)).fmt(b.time_ps);
    basinPins.push(
      `<g class="kite-md-hit-basin" data-md-frame="${b.representative_frame_index}" style="cursor:pointer">` +
        `<title>Basin B${b.basin_id}: ΔG = ${fmtNum(b.delta_g_kcal_mol, 2)} kcal/mol · Pop ${fmtNum(b.population_pct, 1)}% · Frame #${b.representative_frame_index + 1} (${escapeXml(tLabel)}) — click to jump 3D</title>` +
        `<circle cx="${bx.toFixed(1)}" cy="${by.toFixed(1)}" r="7.5" fill="#ffffff" fill-opacity="0.92" stroke="#0f172a" stroke-width="1.3" />` +
        `<text x="${bx.toFixed(1)}" y="${(by + 3.2).toFixed(1)}" text-anchor="middle" font-family="Inter,Segoe UI,sans-serif" font-size="8.5" font-weight="700" fill="#0f172a">B${b.basin_id}</text>` +
        `</g>`
    );
    const cx = rightLeft + idx * (chipW + 4);
    const isActiveBasin = b.representative_frame_index === activeFrame;
    basinChips.push(
      `<g class="kite-md-hit-basin" data-md-frame="${b.representative_frame_index}" style="cursor:pointer">` +
        `<title>Click to jump 3D to Basin B${b.basin_id} representative Frame #${b.representative_frame_index + 1}</title>` +
        `<rect x="${cx}" y="${chipTop}" width="${Math.max(76, chipW)}" height="42" rx="5" fill="${isActiveBasin ? '#eff6ff' : PALETTE.plotBg}" stroke="${isActiveBasin ? PALETTE.blue : PALETTE.border}" />` +
        `<text x="${cx + 7}" y="${chipTop + 14}" font-family="Inter,Segoe UI,sans-serif" font-size="9.5" font-weight="700" fill="${PALETTE.ink}">B${b.basin_id} · ${fmtNum(b.delta_g_kcal_mol, 2)} kcal</text>` +
        `<text x="${cx + 7}" y="${chipTop + 26}" font-family="JetBrains Mono,monospace" font-size="8.5" fill="${PALETTE.muted}">${fmtNum(b.population_pct, 0)}% · #${b.representative_frame_index + 1}</text>` +
        `<text x="${cx + 7}" y="${chipTop + 37}" font-family="JetBrains Mono,monospace" font-size="8" fill="${PALETTE.blue}">${escapeXml(tLabel)}</text>` +
        `</g>`
    );
  });

  // Right top panel: PC1 & PC2 vs Time curves
  const tMeta = formatTimeAxisMeta(pca.frames.map((f) => f.time_ps));
  const nF = pca.frames.length;
  const xT = (i) => rightLeft + (i / Math.max(1, nF - 1)) * rightW;
  const pcAbs = Math.max(
    1,
    Math.abs(pca.pc1_min),
    Math.abs(pca.pc1_max),
    Math.abs(pca.pc2_min),
    Math.abs(pca.pc2_max)
  );
  const yPcT = (v) => felTop + rightSplitH * 0.5 - (Number(v) / pcAbs) * (rightSplitH * 0.45);
  const pc1Pts = pca.frames.map((f, i) => `${xT(i).toFixed(1)},${yPcT(f.pc1).toFixed(1)}`).join(' ');
  const pc2Pts = pca.frames.map((f, i) => `${xT(i).toFixed(1)},${yPcT(f.pc2).toFixed(1)}`).join(' ');
  const activeIdx = pca.frames.findIndex((f) => f.frame_index === activeFrame);
  const activeTimeX = activeIdx >= 0 ? xT(activeIdx) : rightLeft;

  const ev = Array.isArray(pca.explained_variance_pct) ? pca.explained_variance_pct : [];
  const evText = `PC1 ${fmtNum(ev[0] ?? 0, 1)}% · PC2 ${fmtNum(ev[1] ?? 0, 1)}%${ev[2] != null ? ` · PC3 ${fmtNum(ev[2], 1)}%` : ''} · T=${Math.round(Number(pca.temperature_k || 300))} K`;

  // Clickable time columns on right PC1/PC2 panel
  const colCount = Math.min(nF, 80);
  const colW = rightW / colCount;
  const hitCols = [];
  for (let c = 0; c < colCount; c += 1) {
    const slot = Math.min(nF - 1, Math.floor(((c + 0.5) / colCount) * nF));
    const fi = pca.frames[slot].frame_index;
    hitCols.push(
      `<rect class="kite-md-hit-col" data-md-frame="${fi}" x="${(rightLeft + c * colW).toFixed(1)}" y="${felTop}" width="${(colW + 0.5).toFixed(1)}" height="${rightSplitH}" fill="transparent" style="cursor:pointer"><title>Frame #${fi + 1} (${escapeXml(tMeta.fmt(pca.frames[slot].time_ps))}) · PC1=${fmtNum(pca.frames[slot].pc1, 1)} Å, PC2=${fmtNum(pca.frames[slot].pc2, 1)} Å</title></rect>`
    );
  }

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" data-md-chart="pca_fel">`,
    `<defs><linearGradient id="kite-fel-grad" x1="0" y1="1" x2="0" y2="0">` +
      `<stop offset="0%" stop-color="#1d2b80" /><stop offset="25%" stop-color="#0e7490" />` +
      `<stop offset="50%" stop-color="#10b981" /><stop offset="75%" stop-color="#f59e0b" />` +
      `<stop offset="100%" stop-color="#fef3c7" /></linearGradient></defs>`,
    `<rect x="0" y="0" width="${width}" height="${height}" rx="6" fill="${PALETTE.bg}" stroke="${PALETTE.border}" />`,
    `<text x="12" y="18" font-family="Inter,Segoe UI,sans-serif" font-size="11.5" font-weight="600" fill="${PALETTE.ink}">PCA &amp; 2D Boltzmann Free Energy Landscape (ΔG = −kᵦT ln P)</text>`,
    `<text x="${width - 12}" y="18" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="9.5" fill="${PALETTE.muted}">${escapeXml(evText)}</text>`,
    // Left FEL heatmap box
    `<rect x="${felLeft}" y="${felTop}" width="${felW}" height="${felH}" fill="${PALETTE.plotBg}" stroke="${PALETTE.border}" />`,
    cells.join(''),
    scatterDots.join(''),
    activePt
      ? `<circle cx="${xPc1(activePt.pc1).toFixed(1)}" cy="${yPc2(activePt.pc2).toFixed(1)}" r="4.5" fill="${PALETTE.cursor}" stroke="#ffffff" stroke-width="1.5" />`
      : '',
    basinPins.join(''),
    // FEL axes & colorbar
    `<text x="${felLeft + felW * 0.5}" y="${height - 8}" text-anchor="middle" font-family="Inter,Segoe UI,sans-serif" font-size="9.5" fill="${PALETTE.muted}">PC1 (${fmtNum(ev[0] ?? 0, 1)}% var, Å)</text>`,
    `<text x="14" y="${felTop + felH * 0.5}" text-anchor="middle" transform="rotate(-90 14 ${felTop + felH * 0.5})" font-family="Inter,Segoe UI,sans-serif" font-size="9.5" fill="${PALETTE.muted}">PC2 (${fmtNum(ev[1] ?? 0, 1)}%)</text>`,
    `<rect x="${cbLeft}" y="${felTop}" width="${cbW}" height="${felH}" rx="2" fill="url(#kite-fel-grad)" stroke="${PALETTE.border}" />`,
    `<text x="${cbLeft + cbW + 4}" y="${felTop + 8}" font-family="JetBrains Mono,monospace" font-size="8.5" fill="${PALETTE.muted}">${fmtNum(maxDg, 1)}</text>`,
    `<text x="${cbLeft + cbW + 4}" y="${felTop + felH * 0.5 + 3}" font-family="Inter,Segoe UI,sans-serif" font-size="8" fill="${PALETTE.muted}">kcal</text>`,
    `<text x="${cbLeft + cbW + 4}" y="${felBottom}" font-family="JetBrains Mono,monospace" font-size="8.5" fill="${PALETTE.muted}">0.0</text>`,
    // Right PC1/PC2 time traces
    `<rect x="${rightLeft}" y="${felTop}" width="${rightW}" height="${rightSplitH}" rx="3" fill="${PALETTE.plotBg}" stroke="${PALETTE.grid}" />`,
    `<line x1="${rightLeft}" y1="${(felTop + rightSplitH * 0.5).toFixed(1)}" x2="${rightLeft + rightW}" y2="${(felTop + rightSplitH * 0.5).toFixed(1)}" stroke="${PALETTE.grid}" stroke-dasharray="3 3" />`,
    `<polyline fill="none" stroke="${PALETTE.blue}" stroke-width="1.4" points="${pc1Pts}" />`,
    `<polyline fill="none" stroke="${PALETTE.teal}" stroke-width="1.25" opacity="0.85" points="${pc2Pts}" />`,
    activeIdx >= 0
      ? `<line x1="${activeTimeX.toFixed(1)}" y1="${felTop}" x2="${activeTimeX.toFixed(1)}" y2="${felTop + rightSplitH}" stroke="${PALETTE.cursor}" stroke-width="1.3" stroke-dasharray="3 2" />`
      : '',
    `<text x="${rightLeft + 6}" y="${felTop + 11}" font-family="Inter,Segoe UI,sans-serif" font-size="9" font-weight="600"><tspan fill="${PALETTE.blue}">■ PC1</tspan><tspan dx="8" fill="${PALETTE.teal}">■ PC2</tspan></text>`,
    `<text x="${rightLeft}" y="${felTop + rightSplitH + 12}" font-family="JetBrains Mono,monospace" font-size="8.5" fill="${PALETTE.muted}">${escapeXml(tMeta.fmt(pca.frames[0].time_ps))}</text>`,
    `<text x="${rightLeft + rightW}" y="${felTop + rightSplitH + 12}" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="8.5" fill="${PALETTE.muted}">${escapeXml(tMeta.fmt(pca.frames[nF - 1].time_ps))}</text>`,
    hitCols.join(''),
    `<text x="${rightLeft}" y="${chipTop - 5}" font-family="Inter,Segoe UI,sans-serif" font-size="9.5" font-weight="600" fill="${PALETTE.muted}">Free-Energy Minima Basins (click any basin to jump 3D to representative conformation)</text>`,
    basinChips.join(''),
    '</svg>',
  ].join('');
}

/**
 * 2. GROMOS RMSD Clustering population bars + membership timeline SVG.
 */
export function renderMdClustersChartSvg(report, opts = {}) {
  const width = clampDim(opts.width, 980, 460);
  const height = clampDim(opts.height, 232, 160);
  const cl = report?.clustering;
  const frames = Array.isArray(report?.frames) ? report.frames : [];
  if (!cl || !Array.isArray(cl.clusters) || cl.clusters.length === 0) {
    return renderEmptySvg(
      'clusters',
      'GROMOS RMSD Conformational Clustering',
      'Run Trajectory Analytics to cluster conformations and extract representative medoids.',
      width,
      height
    );
  }

  const clusters = cl.clusters.slice(0, 8);
  const leftPad = 72;
  const barW = 240;
  const gap = 82;
  const tlLeft = leftPad + barW + gap;
  const tlW = Math.max(220, width - tlLeft - 14);
  const topY = 34;
  const botY = height - 24;
  const availH = botY - topY;
  const rowH = Math.min(24, availH / Math.max(1, clusters.length));
  const tMeta = formatTimeAxisMeta(frames.map((f) => f.time_ps));
  const activeFrame = Number(opts.activeFrame ?? -1);

  const barRows = [];
  clusters.forEach((c, i) => {
    const y = topY + i * rowH;
    const bh = Math.max(10, rowH - 4);
    const by = y + (rowH - bh) * 0.5;
    const col = CLUSTER_COLORS[i % CLUSTER_COLORS.length];
    const w = Math.max(3, (Number(c.population_pct || 0) / 100) * barW);
    const isActive = c.medoid_frame_index === activeFrame;
    const medT = tMeta.fmt(c.medoid_time_ps);
    barRows.push(
      `<g class="kite-md-hit-cluster" data-md-frame="${c.medoid_frame_index}" style="cursor:pointer">` +
        `<title>Cluster #${c.cluster_id}: ${fmtNum(c.population_pct, 1)}% (${c.size} frames) · Medoid Frame #${c.medoid_frame_index + 1} (${escapeXml(medT)}) · Intra-RMSD ${fmtNum(c.mean_intra_rmsd_angstrom, 2)} Å — click to load medoid in 3D</title>` +
        `<text x="${leftPad - 6}" y="${(by + bh * 0.78).toFixed(1)}" text-anchor="end" font-family="Inter,Segoe UI,sans-serif" font-size="10" font-weight="${isActive ? '700' : '600'}" fill="${isActive ? PALETTE.blue : PALETTE.ink}">Cluster #${c.cluster_id}</text>` +
        `<rect x="${leftPad}" y="${by.toFixed(1)}" width="${barW}" height="${bh.toFixed(1)}" rx="3" fill="#f1f5f9" />` +
        `<rect x="${leftPad}" y="${by.toFixed(1)}" width="${w.toFixed(1)}" height="${bh.toFixed(1)}" rx="3" fill="${col}" />` +
        `<text x="${leftPad + barW + 6}" y="${(by + bh * 0.78).toFixed(1)}" font-family="JetBrains Mono,monospace" font-size="9" fill="${PALETTE.muted}">${fmtNum(c.population_pct, 1)}% (#${c.medoid_frame_index + 1})</text>` +
        `</g>`
    );
  });

  // Right: Cluster membership timeline strip (stacked swimlane + colored bar)
  const ids = Array.isArray(cl.frame_cluster_ids) ? cl.frame_cluster_ids : [];
  const nF = Math.max(1, ids.length);
  const stripCols = Math.min(nF, Math.max(60, Math.floor(tlW / 3)));
  const colW = tlW / stripCols;
  const tlCells = [];
  const hitCols = [];
  const laneH = Math.max(12, Math.min(20, (availH - 26) / Math.max(1, clusters.length)));

  for (let s = 0; s < stripCols; s += 1) {
    const slot = Math.min(nF - 1, Math.floor(((s + 0.5) / stripCols) * nF));
    const cid = Number(ids[slot] || 0);
    const fi = frames[slot]?.frame_index ?? slot;
    const x = tlLeft + s * colW;
    if (cid >= 1 && cid <= clusters.length) {
      const ci = cid - 1;
      const col = CLUSTER_COLORS[ci % CLUSTER_COLORS.length];
      // Top summary ribbon
      tlCells.push(
        `<rect x="${x.toFixed(1)}" y="${topY}" width="${(colW + 0.4).toFixed(1)}" height="14" fill="${col}" />`
      );
      // Individual cluster lane dot/bar
      const ly = topY + 22 + ci * laneH;
      tlCells.push(
        `<rect x="${x.toFixed(1)}" y="${(ly + 1).toFixed(1)}" width="${(colW + 0.4).toFixed(1)}" height="${Math.max(4, laneH - 3).toFixed(1)}" fill="${col}" fill-opacity="0.88" />`
      );
    }
    hitCols.push(
      `<rect class="kite-md-hit-col" data-md-frame="${fi}" x="${x.toFixed(1)}" y="${topY}" width="${(colW + 0.4).toFixed(1)}" height="${availH}" fill="transparent" style="cursor:pointer"><title>Frame #${fi + 1} · Cluster ${cid > 0 ? `#${cid}` : 'Unassigned'}</title></rect>`
    );
  }

  const activeSlot = frames.findIndex((f) => f.frame_index === activeFrame);
  const activeX = activeSlot >= 0 ? tlLeft + (activeSlot / Math.max(1, nF - 1)) * tlW : tlLeft;

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" data-md-chart="clusters">`,
    `<rect x="0" y="0" width="${width}" height="${height}" rx="6" fill="${PALETTE.bg}" stroke="${PALETTE.border}" />`,
    `<text x="12" y="19" font-family="Inter,Segoe UI,sans-serif" font-size="11.5" font-weight="600" fill="${PALETTE.ink}">GROMOS RMSD Clustering (${escapeXml(cl.algorithm || 'Daura 1999')})</text>`,
    `<text x="${width - 12}" y="19" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="9.5" fill="${PALETTE.muted}">Cutoff ${fmtNum(cl.cutoff_angstrom, 2)} Å · ${cl.clusters.length} clusters · ${cl.total_frames} frames</text>`,
    barRows.join(''),
    `<rect x="${tlLeft}" y="${topY}" width="${tlW}" height="14" rx="2" fill="#f1f5f9" stroke="${PALETTE.grid}" />`,
    `<rect x="${tlLeft}" y="${topY + 20}" width="${tlW}" height="${Math.max(24, availH - 20)}" rx="3" fill="${PALETTE.plotBg}" stroke="${PALETTE.grid}" />`,
    tlCells.join(''),
    activeSlot >= 0
      ? `<line x1="${activeX.toFixed(1)}" y1="${topY}" x2="${activeX.toFixed(1)}" y2="${botY}" stroke="${PALETTE.cursor}" stroke-width="1.4" stroke-dasharray="3 2" />`
      : '',
    `<text x="${leftPad}" y="${height - 7}" font-family="Inter,Segoe UI,sans-serif" font-size="9.5" fill="${PALETTE.muted}">Click any cluster bar to jump 3D to its medoid conformation</text>`,
    `<text x="${tlLeft}" y="${height - 7}" font-family="JetBrains Mono,monospace" font-size="9" fill="${PALETTE.muted}">${frames.length ? escapeXml(tMeta.fmt(frames[0].time_ps)) : '0 ps'}</text>`,
    `<text x="${tlLeft + tlW}" y="${height - 7}" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="9" fill="${PALETTE.muted}">${frames.length ? escapeXml(tMeta.fmt(frames[frames.length - 1].time_ps)) : ''}</text>`,
    hitCols.join(''),
    '</svg>',
  ].join('');
}

/**
 * 3. Dynamic Cross-Correlation Matrix (DCCM: C_ij ∈ [-1, +1]) divergent SVG.
 */
export function renderMdDccmChartSvg(report, opts = {}) {
  const width = clampDim(opts.width, 980, 460);
  const height = clampDim(opts.height, 232, 160);
  const dccm = report?.dccm;
  if (!dccm || !dccm.grid_size || !Array.isArray(dccm.matrix) || dccm.matrix.length === 0) {
    return renderEmptySvg(
      'dccm',
      'Dynamic Cross-Correlation Matrix (DCCM)',
      'Run Trajectory Analytics to compute Cα correlated (+1) and anti-correlated (−1) motions.',
      width,
      height
    );
  }

  const g = Math.max(2, Number(dccm.grid_size));
  const topY = 28;
  const botY = height - 24;
  const matSize = Math.max(80, botY - topY);
  const matLeft = 58;
  const cbLeft = matLeft + matSize + 12;
  const cbW = 10;
  const infoLeft = cbLeft + cbW + 46;
  const infoW = Math.max(220, width - infoLeft - 14);

  // Render matrix downsampled to max 48x48 crisp SVG rects so DOM stays ultra-light
  const drawN = Math.min(g, 48);
  const cell = matSize / drawN;
  const matRects = [];
  for (let r = 0; r < drawN; r += 1) {
    const gr = Math.min(g - 1, Math.floor((r / drawN) * g));
    for (let c = 0; c < drawN; c += 1) {
      const gc = Math.min(g - 1, Math.floor((c / drawN) * g));
      const val = Number(dccm.matrix[gr * g + gc] ?? 0);
      const x = matLeft + c * cell;
      const y = botY - (r + 1) * cell;
      const keyI = dccm.residue_keys?.[gr] || '';
      const lblI = dccm.residue_labels?.[gr] || '';
      const lblJ = dccm.residue_labels?.[gc] || '';
      matRects.push(
        `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${(cell + 0.35).toFixed(1)}" height="${(cell + 0.35).toFixed(1)}" fill="${dccmCorrToHex(val)}" data-md-res="${escapeXml(keyI)}" style="cursor:pointer"><title>${escapeXml(lblI)} ↔ ${escapeXml(lblJ)}: C = ${val >= 0 ? '+' : ''}${fmtNum(val, 2)}</title></rect>`
      );
    }
  }

  const colW = Math.floor((infoW - 14) * 0.5);
  const corrList = (Array.isArray(dccm.top_correlated) ? dccm.top_correlated : []).slice(0, 6);
  const antiList = (Array.isArray(dccm.top_anticorrelated) ? dccm.top_anticorrelated : []).slice(0, 6);

  const renderPairCol = (items, x0, heading, accent) => {
    const out = [
      `<text x="${x0}" y="${topY + 11}" font-family="Inter,Segoe UI,sans-serif" font-size="10" font-weight="700" fill="${accent}">${escapeXml(heading)}</text>`,
    ];
    if (!items.length) {
      out.push(
        `<text x="${x0}" y="${topY + 30}" font-family="Inter,Segoe UI,sans-serif" font-size="9.5" fill="${PALETTE.muted}">No strong non-local pairs detected</text>`
      );
      return out.join('');
    }
    items.forEach((p, idx) => {
      const ry = topY + 20 + idx * 25;
      const parts = String(p.res_i_key || '').split(':');
      out.push(
        `<g class="kite-md-hit-row" data-md-res="${escapeXml(p.res_i_key)}" data-md-chain="${escapeXml(parts[0] || '')}" data-md-resseq="${escapeXml(parts[1] || '')}" style="cursor:pointer">` +
          `<rect x="${x0}" y="${ry}" width="${colW}" height="21" rx="4" fill="${PALETTE.plotBg}" stroke="${PALETTE.grid}" />` +
          `<text x="${x0 + 7}" y="${ry + 14}" font-family="Inter,Segoe UI,sans-serif" font-size="9.5" fill="${PALETTE.ink}">${escapeXml(p.res_i_label)} ↔ ${escapeXml(p.res_j_label)}</text>` +
          `<text x="${x0 + colW - 7}" y="${ry + 14}" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="9.5" font-weight="700" fill="${accent}">${p.corr >= 0 ? '+' : ''}${fmtNum(p.corr, 2)}</text>` +
          `</g>`
      );
    });
    return out.join('');
  };

  const firstLbl = dccm.residue_keys?.[0] || '1';
  const lastLbl = dccm.residue_keys?.[g - 1] || String(g);

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" data-md-chart="dccm">`,
    `<defs><linearGradient id="kite-dccm-grad" x1="0" y1="1" x2="0" y2="0">` +
      `<stop offset="0%" stop-color="#1d4ed8" /><stop offset="50%" stop-color="#ffffff" /><stop offset="100%" stop-color="#dc2626" /></linearGradient></defs>`,
    `<rect x="0" y="0" width="${width}" height="${height}" rx="6" fill="${PALETTE.bg}" stroke="${PALETTE.border}" />`,
    `<text x="12" y="18" font-family="Inter,Segoe UI,sans-serif" font-size="11.5" font-weight="600" fill="${PALETTE.ink}">Dynamic Cross-Correlation Matrix (DCCM · Cᵢⱼ ∈ [−1, +1])</text>`,
    `<text x="${width - 12}" y="18" text-anchor="end" font-family="Inter,Segoe UI,sans-serif" font-size="9.5" fill="${PALETTE.muted}"><tspan fill="#dc2626">■ Correlated (+1)</tspan><tspan dx="10" fill="#1d4ed8">■ Anti-correlated (−1)</tspan></text>`,
    `<rect x="${matLeft}" y="${topY}" width="${matSize}" height="${matSize}" fill="#ffffff" stroke="${PALETTE.border}" />`,
    matRects.join(''),
    `<line x1="${matLeft}" y1="${botY}" x2="${matLeft + matSize}" y2="${topY}" stroke="#0f172a" stroke-opacity="0.25" stroke-width="0.8" />`,
    `<text x="${matLeft}" y="${height - 8}" font-family="JetBrains Mono,monospace" font-size="8.5" fill="${PALETTE.muted}">${escapeXml(firstLbl)}</text>`,
    `<text x="${matLeft + matSize}" y="${height - 8}" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="8.5" fill="${PALETTE.muted}">${escapeXml(lastLbl)}</text>`,
    `<rect x="${cbLeft}" y="${topY}" width="${cbW}" height="${matSize}" rx="2" fill="url(#kite-dccm-grad)" stroke="${PALETTE.border}" />`,
    `<text x="${cbLeft + cbW + 4}" y="${topY + 8}" font-family="JetBrains Mono,monospace" font-size="8.5" fill="#dc2626">+1.0</text>`,
    `<text x="${cbLeft + cbW + 4}" y="${topY + matSize * 0.5 + 3}" font-family="JetBrains Mono,monospace" font-size="8.5" fill="${PALETTE.muted}">0.0</text>`,
    `<text x="${cbLeft + cbW + 4}" y="${botY}" font-family="JetBrains Mono,monospace" font-size="8.5" fill="#1d4ed8">-1.0</text>`,
    renderPairCol(corrList, infoLeft, 'Top Correlated Pairs (|Δseq| ≥ 8)', '#dc2626'),
    renderPairCol(antiList, infoLeft + colW + 14, 'Top Anti-Correlated Pairs (Allostery)', '#1d4ed8'),
    '</svg>',
  ].join('');
}

/**
 * 4. Kabsch-Sander (1983) DSSP Secondary Structure Timeline SVG.
 */
export function renderMdDsspChartSvg(report, opts = {}) {
  const width = clampDim(opts.width, 980, 460);
  const height = clampDim(opts.height, 232, 160);
  const dssp = report?.dssp_timeline;
  if (!dssp || !Array.isArray(dssp.frame_summaries) || dssp.frame_summaries.length === 0) {
    return renderEmptySvg(
      'dssp',
      'DSSP Secondary Structure Timeline (Kabsch–Sander 1983)',
      'Run Trajectory Analytics to compute time-resolved α-Helix, β-Sheet, Turn, and Coil stability.',
      width,
      height
    );
  }

  const leftPad = 56;
  const rightInfoW = 196;
  const plotW = Math.max(260, width - leftPad - rightInfoW - 22);
  const plotRight = leftPad + plotW;
  const topCurveTop = 28;
  const topCurveH = 44;
  const mapTop = topCurveTop + topCurveH + 8;
  const mapBot = height - 22;
  const mapH = Math.max(70, mapBot - mapTop);

  const sums = dssp.frame_summaries;
  const nF = sums.length;
  const tMeta = formatTimeAxisMeta(dssp.frame_times_ps || []);
  const xAt = (i) => leftPad + (i / Math.max(1, nF - 1)) * plotW;
  const yPct = (p) => topCurveTop + topCurveH - (Math.max(0, Math.min(100, Number(p || 0))) / 100) * topCurveH;

  const hLine = sums.map((s, i) => `${xAt(i).toFixed(1)},${yPct(s.helix_pct).toFixed(1)}`).join(' ');
  const eLine = sums.map((s, i) => `${xAt(i).toFixed(1)},${yPct(s.sheet_pct).toFixed(1)}`).join(' ');
  const tLine = sums.map((s, i) => `${xAt(i).toFixed(1)},${yPct(s.turn_pct).toFixed(1)}`).join(' ');

  // Residue × Time DSSP heatmap (downsampled vertically to <= 52 bands & horizontally to <= 120 cols)
  const codes = Array.isArray(dssp.matrix_codes) ? dssp.matrix_codes : [];
  const nRes = codes.length;
  const drawRows = Math.min(nRes, 52);
  const drawCols = Math.min(nF, 120);
  const rowH = mapH / Math.max(1, drawRows);
  const colW = plotW / Math.max(1, drawCols);

  const ssColor = (ch) => {
    if (ch === 'H' || ch === 'G' || ch === 'I') return '#e11d48'; // Helix
    if (ch === 'E' || ch === 'B') return '#2563eb'; // Sheet
    if (ch === 'T' || ch === 'S') return '#f59e0b'; // Turn/Bend
    return '#e2e8f0'; // Coil
  };

  const mapRects = [];
  for (let r = 0; r < drawRows; r += 1) {
    const ri = Math.min(nRes - 1, Math.floor((r / drawRows) * nRes));
    const rowStr = codes[ri] || '';
    const y = mapTop + r * rowH;
    // Compress contiguous runs of same DSSP color for fast lightweight SVG
    let runStart = 0;
    let runCol = '';
    for (let c = 0; c <= drawCols; c += 1) {
      const fi = Math.min(nF - 1, Math.floor((c / drawCols) * nF));
      const col = c < drawCols ? ssColor(rowStr[fi] || 'C') : '';
      if (col !== runCol) {
        if (runCol && runCol !== '#e2e8f0') {
          const x = leftPad + runStart * colW;
          const w = (c - runStart) * colW;
          mapRects.push(
            `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${(w + 0.3).toFixed(1)}" height="${(rowH + 0.3).toFixed(1)}" fill="${runCol}" />`
          );
        }
        runStart = c;
        runCol = col;
      }
    }
  }

  // Clickable time columns
  const hitCols = [];
  const hitN = Math.min(nF, 80);
  const hitW = plotW / hitN;
  for (let c = 0; c < hitN; c += 1) {
    const slot = Math.min(nF - 1, Math.floor(((c + 0.5) / hitN) * nF));
    const fi = dssp.frame_indices?.[slot] ?? slot;
    const s = sums[slot];
    hitCols.push(
      `<rect class="kite-md-hit-col" data-md-frame="${fi}" x="${(leftPad + c * hitW).toFixed(1)}" y="${topCurveTop}" width="${(hitW + 0.5).toFixed(1)}" height="${mapBot - topCurveTop}" fill="transparent" style="cursor:pointer"><title>Frame #${fi + 1} (${escapeXml(tMeta.fmt(s.time_ps))}) · Helix ${fmtNum(s.helix_pct, 1)}%, Sheet ${fmtNum(s.sheet_pct, 1)}%, Turn ${fmtNum(s.turn_pct, 1)}%, Coil ${fmtNum(s.coil_pct, 1)}%</title></rect>`
    );
  }

  const activeFrame = Number(opts.activeFrame ?? 0);
  let closestSlot = 0;
  let bestDiff = Infinity;
  (dssp.frame_indices || []).forEach((fi, idx) => {
    const d = Math.abs(fi - activeFrame);
    if (d < bestDiff) {
      bestDiff = d;
      closestSlot = idx;
    }
  });
  const activeX = xAt(closestSlot);

  // Right summary panel: mean composition bars + top dynamic residues
  const infoX = plotRight + 14;
  const meanBars = [
    ['α-Helix (H/G/I)', dssp.mean_helix_pct, '#e11d48'],
    ['β-Sheet (E/B)', dssp.mean_sheet_pct, '#2563eb'],
    ['Turn / Bend (T/S)', dssp.mean_turn_pct, '#f59e0b'],
    ['Coil (C)', dssp.mean_coil_pct, '#94a3b8'],
  ]
    .map(([lbl, pct, col], i) => {
      const y = topCurveTop + 14 + i * 20;
      const bw = Math.max(2, (Number(pct || 0) / 100) * (rightInfoW - 16));
      return (
        `<text x="${infoX}" y="${y}" font-family="Inter,Segoe UI,sans-serif" font-size="9" fill="${PALETTE.ink}">${escapeXml(lbl)}</text>` +
        `<text x="${width - 14}" y="${y}" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="9" font-weight="600" fill="${PALETTE.muted}">${fmtNum(pct, 1)}%</text>` +
        `<rect x="${infoX}" y="${y + 3}" width="${rightInfoW - 16}" height="5" rx="2" fill="#f1f5f9" />` +
        `<rect x="${infoX}" y="${y + 3}" width="${bw.toFixed(1)}" height="5" rx="2" fill="${col}" />`
      );
    })
    .join('');

  const dynRows = (Array.isArray(dssp.dynamic_residues) ? dssp.dynamic_residues : [])
    .slice(0, 4)
    .map((r, i) => {
      const y = topCurveTop + 108 + i * 20;
      return (
        `<g class="kite-md-hit-row" data-md-res="${escapeXml(r.residue_key)}" data-md-chain="${escapeXml(r.chain)}" data-md-resseq="${r.res_seq}" style="cursor:pointer">` +
        `<rect x="${infoX}" y="${y}" width="${rightInfoW - 16}" height="17" rx="3" fill="${PALETTE.plotBg}" stroke="${PALETTE.grid}" />` +
        `<text x="${infoX + 6}" y="${y + 11.5}" font-family="Inter,Segoe UI,sans-serif" font-size="9" fill="${PALETTE.ink}">${escapeXml(r.res_name)} ${escapeXml(r.residue_key)}</text>` +
        `<text x="${width - 20}" y="${y + 11.5}" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="8.5" fill="${PALETTE.amber}">${r.transitions} flips</text>` +
        `</g>`
      );
    })
    .join('');

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" data-md-chart="dssp">`,
    `<rect x="0" y="0" width="${width}" height="${height}" rx="6" fill="${PALETTE.bg}" stroke="${PALETTE.border}" />`,
    `<text x="12" y="18" font-family="Inter,Segoe UI,sans-serif" font-size="11.5" font-weight="600" fill="${PALETTE.ink}">DSSP Secondary Structure Timeline (Kabsch–Sander 1983)</text>`,
    `<text x="${plotRight}" y="18" text-anchor="end" font-family="Inter,Segoe UI,sans-serif" font-size="9.5"><tspan fill="#e11d48">■ Helix</tspan><tspan dx="8" fill="#2563eb">■ Sheet</tspan><tspan dx="8" fill="#f59e0b">■ Turn</tspan><tspan dx="8" fill="#94a3b8">■ Coil</tspan></text>`,
    `<rect x="${leftPad}" y="${topCurveTop}" width="${plotW}" height="${topCurveH}" fill="${PALETTE.plotBg}" stroke="${PALETTE.grid}" />`,
    `<text x="${leftPad - 5}" y="${topCurveTop + 9}" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="8" fill="${PALETTE.muted}">100%</text>`,
    `<text x="${leftPad - 5}" y="${topCurveTop + topCurveH}" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="8" fill="${PALETTE.muted}">0%</text>`,
    `<polyline fill="none" stroke="#e11d48" stroke-width="1.4" points="${hLine}" />`,
    `<polyline fill="none" stroke="#2563eb" stroke-width="1.4" points="${eLine}" />`,
    `<polyline fill="none" stroke="#f59e0b" stroke-width="1.2" opacity="0.85" points="${tLine}" />`,
    `<rect x="${leftPad}" y="${mapTop}" width="${plotW}" height="${mapH}" fill="#f1f5f9" stroke="${PALETTE.grid}" />`,
    mapRects.join(''),
    `<line x1="${activeX.toFixed(1)}" y1="${topCurveTop}" x2="${activeX.toFixed(1)}" y2="${mapBot}" stroke="${PALETTE.cursor}" stroke-width="1.4" stroke-dasharray="3 2" />`,
    `<text x="${leftPad - 5}" y="${mapTop + 9}" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="8.5" fill="${PALETTE.muted}">${escapeXml(dssp.residue_keys?.[0] || '1')}</text>`,
    `<text x="${leftPad - 5}" y="${mapBot}" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="8.5" fill="${PALETTE.muted}">${escapeXml(dssp.residue_keys?.[nRes - 1] || String(nRes))}</text>`,
    `<text x="${leftPad}" y="${height - 7}" font-family="JetBrains Mono,monospace" font-size="9" fill="${PALETTE.muted}">${escapeXml(tMeta.fmt(dssp.frame_times_ps?.[0] || 0))}</text>`,
    `<text x="${plotRight}" y="${height - 7}" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="9" fill="${PALETTE.muted}">${escapeXml(tMeta.fmt(dssp.frame_times_ps?.[nF - 1] || 0))}</text>`,
    meanBars,
    `<text x="${infoX}" y="${topCurveTop + 102}" font-family="Inter,Segoe UI,sans-serif" font-size="9" font-weight="700" fill="${PALETTE.muted}">Most Dynamic Residues</text>`,
    dynRows,
    hitCols.join(''),
    '</svg>',
  ].join('');
}

/**
 * 5. Trajectory Binding Energy (Vina Empirical / KITE Apex 3-CNN) + Component Breakdown SVG.
 */
export function renderMdBindingEnergyChartSvg(energyReport, opts = {}) {
  const width = clampDim(opts.width, 980, 460);
  const height = clampDim(opts.height, 200, 140);
  const pts = Array.isArray(energyReport?.points) ? energyReport.points : [];
  if (!pts.length) {
    return renderEmptySvg(
      'binding_energy',
      'MD Binding Energy Profile (ΔG kcal/mol)',
      'Click Compute ΔG above to evaluate protein-ligand binding energy across MD snapshots or cluster medoids.',
      width,
      height
    );
  }

  const leftPad = 56;
  const rightBreakW = 220;
  const plotW = Math.max(240, width - leftPad - rightBreakW - 26);
  const plotRight = leftPad + plotW;
  const topY = 28;
  const botY = height - 24;
  const plotH = Math.max(60, botY - topY);

  const vals = pts.map((p) => Number(p.score_kcal_mol ?? 0));
  let yMin = Math.min(...vals);
  let yMax = Math.max(...vals);
  const span = Math.max(0.6, yMax - yMin);
  yMin -= span * 0.14;
  yMax += span * 0.14;

  const xAt = (i) => (pts.length === 1 ? leftPad + plotW * 0.5 : leftPad + (i / (pts.length - 1)) * plotW);
  const yAt = (v) => topY + plotH - ((v - yMin) / Math.max(1e-6, yMax - yMin)) * plotH;

  const mean = Number(energyReport.mean_kcal_mol ?? 0);
  const sd = Number(energyReport.std_kcal_mol ?? 0);
  const yMean = yAt(mean);
  const yTopBand = yAt(Math.min(yMax, mean + sd));
  const yBotBand = yAt(Math.max(yMin, mean - sd));
  const poly = pts.map((p, i) => `${xAt(i).toFixed(1)},${yAt(p.score_kcal_mol).toFixed(1)}`).join(' ');
  const tMeta = formatTimeAxisMeta(pts.map((p) => p.time_ps));
  const activeFrame = Number(opts.activeFrame ?? -1);

  const dots = pts.map((p, i) => {
    const cx = xAt(i);
    const cy = yAt(p.score_kcal_mol);
    const isBest = p.frame_index === energyReport.best_frame_index;
    const isAct = p.frame_index === activeFrame;
    const r = isBest || isAct ? 5.2 : 3.6;
    const fill = isBest ? PALETTE.emerald : isAct ? PALETTE.cursor : PALETTE.blue;
    return (
      `<circle class="kite-md-hit-col" data-md-frame="${p.frame_index}" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r}" fill="${fill}" stroke="#ffffff" stroke-width="1.3" style="cursor:pointer">` +
      `<title>Frame #${p.frame_index + 1} (${escapeXml(tMeta.fmt(p.time_ps))})${p.cluster_id ? ` · Cluster #${p.cluster_id}` : ''}: ΔG = ${fmtNum(p.score_kcal_mol, 2)} kcal/mol${p.cnn_affinity_pk != null ? ` · CNN pK = ${fmtNum(p.cnn_affinity_pk, 2)}` : ''} — click to jump 3D</title></circle>`
    );
  });

  // Mean component breakdown on right panel
  const avg = (fn) => pts.reduce((a, p) => a + Number(fn(p) || 0), 0) / pts.length;
  const terms = [
    ['Gauss1 (Steric)', avg((p) => p.gauss1), '#0b63ce'],
    ['Gauss2 (Long-vdW)', avg((p) => p.gauss2), '#0284c7'],
    ['Hydrophobic', avg((p) => p.hydrophobic), '#16a34a'],
    ['H-Bond', avg((p) => p.hbond), '#0d9488'],
    ['Metal Coord.', avg((p) => p.metal_term), '#7c3aed'],
    ['Repulsion (+)', avg((p) => p.repulsion), '#e11d48'],
  ];
  const maxAbsTerm = Math.max(0.5, ...terms.map(([, v]) => Math.abs(v)));
  const bx0 = plotRight + 16;
  const barMaxW = rightBreakW - 92;
  const breakRows = terms.map(([lbl, v, col], idx) => {
    const y = topY + 14 + idx * 23;
    const bw = Math.max(2, (Math.abs(v) / maxAbsTerm) * barMaxW);
    return (
      `<text x="${bx0}" y="${y}" font-family="Inter,Segoe UI,sans-serif" font-size="9" fill="${PALETTE.ink}">${escapeXml(lbl)}</text>` +
      `<text x="${width - 14}" y="${y}" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="9" font-weight="600" fill="${col}">${v >= 0 ? '+' : ''}${fmtNum(v, 2)}</text>` +
      `<rect x="${bx0}" y="${y + 3}" width="${rightBreakW - 16}" height="5.5" rx="2" fill="#f1f5f9" />` +
      `<rect x="${bx0}" y="${y + 3}" width="${bw.toFixed(1)}" height="5.5" rx="2" fill="${col}" />`
    );
  });

  const stats = `Mean ${fmtNum(mean, 2)} ± ${fmtNum(sd, 2)} kcal/mol · Best ${fmtNum(energyReport.min_kcal_mol, 2)} (#${Number(energyReport.best_frame_index || 0) + 1})${energyReport.mean_cnn_pk != null ? ` · CNN pK ${fmtNum(energyReport.mean_cnn_pk, 2)}` : ''}`;

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" data-md-chart="binding_energy">`,
    `<rect x="0" y="0" width="${width}" height="${height}" rx="6" fill="${PALETTE.bg}" stroke="${PALETTE.border}" />`,
    `<text x="12" y="18" font-family="Inter,Segoe UI,sans-serif" font-size="11" font-weight="600" fill="${PALETTE.ink}">${escapeXml(energyReport.engine_label || 'MD Binding Energy')} (kcal/mol)</text>`,
    `<text x="${width - 12}" y="18" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="9.5" fill="${PALETTE.muted}">${escapeXml(stats)}</text>`,
    `<rect x="${leftPad}" y="${topY}" width="${plotW}" height="${plotH}" fill="${PALETTE.plotBg}" stroke="${PALETTE.grid}" />`,
    `<rect x="${leftPad}" y="${yTopBand.toFixed(1)}" width="${plotW}" height="${Math.max(1, yBotBand - yTopBand).toFixed(1)}" fill="${PALETTE.blue}" fill-opacity="0.10" />`,
    `<line x1="${leftPad}" y1="${yMean.toFixed(1)}" x2="${plotRight}" y2="${yMean.toFixed(1)}" stroke="${PALETTE.blue}" stroke-width="1" stroke-dasharray="4 3" opacity="0.7" />`,
    `<text x="${leftPad - 6}" y="${topY + 9}" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="9" fill="${PALETTE.muted}">${fmtNum(yMax, 1)}</text>`,
    `<text x="${leftPad - 6}" y="${(topY + plotH * 0.5 + 3).toFixed(1)}" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="9" fill="${PALETTE.muted}">${fmtNum((yMin + yMax) * 0.5, 1)}</text>`,
    `<text x="${leftPad - 6}" y="${botY}" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="9" fill="${PALETTE.muted}">${fmtNum(yMin, 1)}</text>`,
    `<polyline fill="none" stroke="${PALETTE.blue}" stroke-width="1.8" points="${poly}" />`,
    dots.join(''),
    `<text x="${leftPad}" y="${height - 7}" font-family="JetBrains Mono,monospace" font-size="9" fill="${PALETTE.muted}">${escapeXml(tMeta.fmt(pts[0].time_ps))}</text>`,
    `<text x="${plotRight}" y="${height - 7}" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="9" fill="${PALETTE.muted}">${escapeXml(tMeta.fmt(pts[pts.length - 1].time_ps))} · Green dot = lowest ΔG</text>`,
    breakRows.join(''),
    '</svg>',
  ].join('');
}

/**
 * 6. GROMACS .edr / .xvg Thermodynamics Series SVG.
 */
export function renderMdThermodynamicsChartSvg(thermoReport, opts = {}) {
  const width = clampDim(opts.width, 980, 460);
  const height = clampDim(opts.height, 200, 140);
  const list = Array.isArray(thermoReport?.series) ? thermoReport.series : [];
  const times = Array.isArray(thermoReport?.times_ps) ? thermoReport.times_ps : [];
  if (!list.length || !times.length) {
    return renderEmptySvg(
      'thermodynamics',
      'GROMACS .edr / .xvg Thermodynamics',
      'Load a GROMACS .edr binary or .xvg energy file to plot Potential, Temperature, Pressure, and Density.',
      width,
      height
    );
  }
  const idx = Math.max(0, Math.min(list.length - 1, Number(opts.seriesIndex ?? 0)));
  const s = list[idx];
  const vals = Array.isArray(s.values) ? s.values : [];
  const leftPad = 76;
  const plotW = width - leftPad - 18;
  const topY = 28;
  const botY = height - 24;
  const plotH = botY - topY;
  const minV = Number(s.min ?? 0);
  const maxV = Number(s.max ?? 1);
  const span = Math.max(1e-4, maxV - minV);
  const lo = minV - span * 0.08;
  const hi = maxV + span * 0.08;
  const xAt = (i) => leftPad + (i / Math.max(1, vals.length - 1)) * plotW;
  const yAt = (v) => topY + plotH - ((v - lo) / Math.max(1e-6, hi - lo)) * plotH;
  const pts = vals.map((v, i) => `${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`).join(' ');
  const tMeta = formatTimeAxisMeta(times);

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" data-md-chart="thermodynamics">`,
    `<rect x="0" y="0" width="${width}" height="${height}" rx="6" fill="${PALETTE.bg}" stroke="${PALETTE.border}" />`,
    `<text x="12" y="18" font-family="Inter,Segoe UI,sans-serif" font-size="11" font-weight="600" fill="${PALETTE.ink}">${escapeXml(s.name)} (${escapeXml(s.unit)}) · ${escapeXml(thermoReport.filename)}</text>`,
    `<text x="${width - 12}" y="18" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="9.5" fill="${PALETTE.muted}">Mean ${fmtNum(s.mean, 2)} ± ${fmtNum(s.std_dev, 2)} · [${fmtNum(minV, 1)}..${fmtNum(maxV, 1)}] · ${thermoReport.frame_count} pts</text>`,
    `<rect x="${leftPad}" y="${topY}" width="${plotW}" height="${plotH}" fill="${PALETTE.plotBg}" stroke="${PALETTE.grid}" />`,
    `<line x1="${leftPad}" y1="${yAt(s.mean).toFixed(1)}" x2="${leftPad + plotW}" y2="${yAt(s.mean).toFixed(1)}" stroke="${PALETTE.amber}" stroke-dasharray="4 3" stroke-width="1" />`,
    `<polyline fill="none" stroke="${PALETTE.amber}" stroke-width="1.5" points="${pts}" />`,
    `<text x="${leftPad - 6}" y="${topY + 9}" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="9" fill="${PALETTE.muted}">${fmtNum(hi, 1)}</text>`,
    `<text x="${leftPad - 6}" y="${botY}" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="9" fill="${PALETTE.muted}">${fmtNum(lo, 1)}</text>`,
    `<text x="${leftPad}" y="${height - 7}" font-family="JetBrains Mono,monospace" font-size="9" fill="${PALETTE.muted}">${escapeXml(tMeta.fmt(times[0]))}</text>`,
    `<text x="${leftPad + plotW}" y="${height - 7}" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="9" fill="${PALETTE.muted}">${escapeXml(tMeta.fmt(times[times.length - 1]))}</text>`,
    '</svg>',
  ].join('');
}

/**
 * 7. Multi-Replica / Apo-vs-Holo Comparison SVG:
 *    Left: Ensemble Backbone RMSD Overlay with Mean ± SD shaded envelope
 *    Right: Per-Residue ΔRMSF (Target − Base, e.g., Holo − Apo) divergent chart
 */
export function renderMdComparisonChartSvg(cmpReport, opts = {}) {
  const width = clampDim(opts.width, 980, 480);
  const height = clampDim(opts.height, 200, 140);
  if (!cmpReport || !Array.isArray(cmpReport.rmsd_ensemble) || cmpReport.rmsd_ensemble.length < 2) {
    return renderEmptySvg(
      'compare',
      'Multi-Replica & Apo vs. Holo MD Comparison',
      'Pin 2 or more MD runs (e.g., Rep1–3 or Apo + Holo) above and click Run Compare for Mean ± SD and ΔRMSF.',
      width,
      height
    );
  }

  const ens = cmpReport.rmsd_ensemble;
  const dr = Array.isArray(cmpReport.delta_rmsf) ? cmpReport.delta_rmsf : [];
  const rawRuns = Array.isArray(opts.rawRuns) ? opts.rawRuns : [];

  const leftPad = 48;
  const midGap = 54;
  const rightPad = 14;
  const halfW = Math.round((width - leftPad - midGap - rightPad) * 0.5);
  const rightLeft = leftPad + halfW + midGap;
  const topY = 30;
  const botY = height - 24;
  const plotH = Math.max(60, botY - topY);

  // Left panel: Ensemble RMSD Mean ± SD
  const tMeta = formatTimeAxisMeta(ens.map((p) => p.time_ps));
  const maxRmsd = Math.max(
    1.0,
    ...ens.map((p) => Number(p.max ?? p.mean + p.std_dev)),
    ...rawRuns.flatMap((r) => (r.report?.frames || []).map((f) => Number(f.backbone_rmsd_angstrom || 0)))
  ) * 1.1;
  const xE = (i) => leftPad + (i / Math.max(1, ens.length - 1)) * halfW;
  const yE = (v) => topY + plotH - (Math.max(0, Number(v || 0)) / maxRmsd) * plotH;

  const upperPts = ens.map((p, i) => `${xE(i).toFixed(1)},${yE(p.mean + p.std_dev).toFixed(1)}`);
  const lowerPts = ens
    .map((p, i) => `${xE(i).toFixed(1)},${yE(Math.max(0, p.mean - p.std_dev)).toFixed(1)}`)
    .reverse();
  const bandPoly = [...upperPts, ...lowerPts].join(' ');
  const meanLine = ens.map((p, i) => `${xE(i).toFixed(1)},${yE(p.mean).toFixed(1)}`).join(' ');

  // Faint individual run traces overlaid on ensemble band
  const maxT = Math.max(1e-4, Number(ens[ens.length - 1]?.time_ps || 1));
  const runTraces = rawRuns.map((run, ri) => {
    const fr = run.report?.frames || [];
    if (fr.length < 2) return '';
    const col = COMPARE_COLORS[ri % COMPARE_COLORS.length];
    const pts = fr
      .filter((f) => Number(f.time_ps || 0) <= maxT * 1.02)
      .map((f, idx, arr) => {
        const x = leftPad + ((Number(f.time_ps || 0) > 0 ? Number(f.time_ps) / maxT : idx / Math.max(1, arr.length - 1))) * halfW;
        return `${Math.min(leftPad + halfW, x).toFixed(1)},${yE(f.backbone_rmsd_angstrom).toFixed(1)}`;
      })
      .join(' ');
    return `<polyline fill="none" stroke="${col}" stroke-width="1.15" stroke-opacity="0.65" points="${pts}" />`;
  });

  // Right panel: ΔRMSF (Target - Base) divergent vertical bars
  const maxAbsDr = Math.max(0.4, ...dr.map((d) => Math.abs(Number(d.delta_rmsf || 0)))) * 1.12;
  const yZero = topY + plotH * 0.5;
  const yDr = (v) => yZero - (Number(v || 0) / maxAbsDr) * (plotH * 0.46);
  const barStep = halfW / Math.max(1, dr.length);
  const drBars = dr.map((d, i) => {
    const val = Number(d.delta_rmsf || 0);
    const x = rightLeft + i * barStep;
    const yv = yDr(val);
    const top = Math.min(yZero, yv);
    const bh = Math.max(1, Math.abs(yv - yZero));
    const col = val < 0 ? PALETTE.teal : PALETTE.rose;
    const pocketDot = d.is_pocket
      ? `<circle cx="${(x + barStep * 0.5).toFixed(1)}" cy="${(topY + 4).toFixed(1)}" r="2" fill="${PALETTE.amber}" />`
      : '';
    return (
      `<rect class="kite-md-hit-row" data-md-res="${escapeXml(d.residue_key)}" data-md-chain="${escapeXml(d.chain)}" data-md-resseq="${d.res_seq}" x="${x.toFixed(1)}" y="${top.toFixed(1)}" width="${Math.max(1.2, barStep - 0.2).toFixed(1)}" height="${bh.toFixed(1)}" fill="${col}" fill-opacity="0.82" style="cursor:pointer"><title>${escapeXml(d.res_name)} ${escapeXml(d.residue_key)}: ΔRMSF = ${val >= 0 ? '+' : ''}${fmtNum(val, 2)} Å (${fmtNum(d.base_rmsf, 2)} → ${fmtNum(d.target_rmsf, 2)} Å)${d.is_pocket ? ' · Pocket' : ''}</title></rect>` +
      pocketDot
    );
  });

  const runLegend = (cmpReport.runs || [])
    .slice(0, 4)
    .map(
      (r, idx) =>
        `<tspan${idx > 0 ? ' dx="8"' : ''} fill="${COMPARE_COLORS[idx % COMPARE_COLORS.length]}">● ${escapeXml(r.label)} (${fmtNum(r.mean_bb_rmsd, 2)}Å)</tspan>`
    )
    .join('');

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" data-md-chart="compare">`,
    `<rect x="0" y="0" width="${width}" height="${height}" rx="6" fill="${PALETTE.bg}" stroke="${PALETTE.border}" />`,
    `<text x="12" y="18" font-family="Inter,Segoe UI,sans-serif" font-size="11" font-weight="600" fill="${PALETTE.ink}">Ensemble RMSD (Mean ± SD · ${cmpReport.runs.length} runs)</text>`,
    `<text x="${leftPad + halfW}" y="18" text-anchor="end" font-family="Inter,Segoe UI,sans-serif" font-size="9">${runLegend}</text>`,
    `<text x="${rightLeft}" y="18" font-family="Inter,Segoe UI,sans-serif" font-size="11" font-weight="600" fill="${PALETTE.ink}">ΔRMSF: ${escapeXml(cmpReport.delta_rmsf_target_label)} − ${escapeXml(cmpReport.delta_rmsf_base_label)}</text>`,
    `<text x="${width - rightPad}" y="18" text-anchor="end" font-family="Inter,Segoe UI,sans-serif" font-size="9"><tspan fill="${PALETTE.teal}">■ Stabilized (−)</tspan><tspan dx="6" fill="${PALETTE.rose}">■ Mobilized (+)</tspan></text>`,
    // Left plot
    `<rect x="${leftPad}" y="${topY}" width="${halfW}" height="${plotH}" fill="${PALETTE.plotBg}" stroke="${PALETTE.grid}" />`,
    `<polygon points="${bandPoly}" fill="${PALETTE.blue}" fill-opacity="0.16" />`,
    runTraces.join(''),
    `<polyline fill="none" stroke="${PALETTE.ink}" stroke-width="2" points="${meanLine}" />`,
    `<text x="${leftPad - 5}" y="${topY + 9}" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="8.5" fill="${PALETTE.muted}">${fmtNum(maxRmsd, 1)}Å</text>`,
    `<text x="${leftPad - 5}" y="${botY}" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="8.5" fill="${PALETTE.muted}">0.0</text>`,
    `<text x="${leftPad}" y="${height - 7}" font-family="JetBrains Mono,monospace" font-size="8.5" fill="${PALETTE.muted}">${escapeXml(tMeta.fmt(ens[0].time_ps))}</text>`,
    `<text x="${leftPad + halfW}" y="${height - 7}" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="8.5" fill="${PALETTE.muted}">${escapeXml(tMeta.fmt(ens[ens.length - 1].time_ps))}</text>`,
    // Right ΔRMSF plot
    `<rect x="${rightLeft}" y="${topY}" width="${halfW}" height="${plotH}" fill="${PALETTE.plotBg}" stroke="${PALETTE.grid}" />`,
    `<line x1="${rightLeft}" y1="${yZero.toFixed(1)}" x2="${rightLeft + halfW}" y2="${yZero.toFixed(1)}" stroke="${PALETTE.ink}" stroke-opacity="0.35" stroke-width="1" />`,
    drBars.join(''),
    `<text x="${rightLeft - 5}" y="${topY + 9}" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="8.5" fill="${PALETTE.rose}">+${fmtNum(maxAbsDr, 1)}</text>`,
    `<text x="${rightLeft - 5}" y="${(yZero + 3).toFixed(1)}" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="8.5" fill="${PALETTE.muted}">0.0</text>`,
    `<text x="${rightLeft - 5}" y="${botY}" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="8.5" fill="${PALETTE.teal}">-${fmtNum(maxAbsDr, 1)}</text>`,
    `<text x="${rightLeft}" y="${height - 7}" font-family="JetBrains Mono,monospace" font-size="8.5" fill="${PALETTE.muted}">${escapeXml(dr[0]?.residue_key || '')}</text>`,
    `<text x="${rightLeft + halfW}" y="${height - 7}" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="8.5" fill="${PALETTE.muted}">${escapeXml(dr[dr.length - 1]?.residue_key || '')} (${dr.length} matched res)</text>`,
    '</svg>',
  ].join('');
}

export function resolveMdChartProvenanceTier(session = null, report = null, explicit = null) {
  const cand =
    explicit ||
    session?.provenance_tier ||
    report?.provenance_tier ||
    (String(session?.title || '').toLowerCase().includes('illustrative') ||
    String(session?.session_id || '').toLowerCase().includes('pocket_demo')
      ? 'ILLUSTRATIVE'
      : 'LIVE');
  const norm = String(cand || 'LIVE').trim().toUpperCase();
  return norm === 'ILLUSTRATIVE' || norm === 'REFERENCE' ? norm : 'LIVE';
}

export function stampSvgProvenanceBanner(svgStr, provenanceTier = 'LIVE') {
  const tier = String(provenanceTier || 'LIVE').trim().toUpperCase();
  if (tier !== 'ILLUSTRATIVE' && tier !== 'REFERENCE') return String(svgStr || '');
  const s = String(svgStr || '').trim();
  if (!s.includes('<svg')) return s;
  const vbMatch = s.match(/viewBox="([^"]+)"/i);
  const wMatch = s.match(/\bwidth="([0-9.]+)"/i);
  const hMatch = s.match(/\bheight="([0-9.]+)"/i);
  let vbW = wMatch ? Number(wMatch[1]) : 820;
  let vbH = hMatch ? Number(hMatch[1]) : 300;
  if (vbMatch) {
    const nums = vbMatch[1]
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    if (nums.length === 4 && Number.isFinite(nums[2]) && Number.isFinite(nums[3])) {
      vbW = nums[2];
      vbH = nums[3];
    }
  }
  const safeW = Number.isFinite(vbW) && vbW > 0 ? vbW : 820;
  const safeH = Number.isFinite(vbH) && vbH > 0 ? vbH : 300;
  const bannerH = 24;
  const totalH = safeH + bannerH;
  const inner = s.replace(/^<svg[^>]*>/i, '').replace(/<\/svg>\s*$/i, '');
  const bg = tier === 'ILLUSTRATIVE' ? '#fffbeb' : '#f0f9ff';
  const stroke = tier === 'ILLUSTRATIVE' ? '#d97706' : '#0284c7';
  const textCol = tier === 'ILLUSTRATIVE' ? '#92400e' : '#075985';
  const label =
    tier === 'ILLUSTRATIVE'
      ? 'PROVENANCE NOTICE (ILLUSTRATIVE): Synthetic teaching trajectory — metrics computed live by kite-md; do not cite as experimental MD'
      : 'PROVENANCE NOTICE (REFERENCE): Reference benchmark trajectory';
  const vb = vbMatch ? vbMatch[1] : `0 0 ${safeW} ${safeH}`;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${safeW}" height="${totalH}" viewBox="0 0 ${safeW} ${totalH}" data-provenance-tier="${escapeXml(tier)}">`,
    `<rect x="0" y="0" width="${safeW}" height="${totalH}" fill="#ffffff" />`,
    `<rect x="4" y="2" width="${Math.max(40, safeW - 8)}" height="${bannerH - 4}" rx="4" fill="${bg}" stroke="${stroke}" stroke-width="1" />`,
    `<text x="12" y="15.5" font-family="Inter,Helvetica,Arial,sans-serif" font-size="10.5" font-weight="700" fill="${textCol}">${escapeXml(label)}</text>`,
    `<svg x="0" y="${bannerH}" width="${safeW}" height="${safeH}" viewBox="${escapeXml(vb)}" preserveAspectRatio="xMidYMid meet">${inner}</svg>`,
    '</svg>',
  ].join('');
}

/**
 * 8. One-Click 6-Panel Publication Multi-Figure Vector SVG Composer (1800 × 1140 px, A–F).
 */
export function buildMdPublicationFigureSvg({
  session = null,
  report = null,
  energyReport = null,
  diagram2dSvg = '',
} = {}) {
  const W = 1800;
  const H = 1140;
  const provenanceTier = resolveMdChartProvenanceTier(session, report);
  const provPrefix =
    provenanceTier === 'ILLUSTRATIVE'
      ? '[ILLUSTRATIVE TEACHING FIXTURE] '
      : provenanceTier === 'REFERENCE'
        ? '[REFERENCE BENCHMARK] '
        : '';
  const rawTitle = session?.title || session?.session_id || 'MD Trajectory Analysis';
  const title = provPrefix && !rawTitle.startsWith(provPrefix) ? `${provPrefix}${rawTitle}` : rawTitle;
  const durNs = session?.end_time_ps ? `${fmtNum(session.end_time_ps / 1000, 1)} ns` : `${report?.analyzed_frames || 0} frames`;
  const baseSub = `${report?.analyzed_frames || 0} frames · ${durNs} · BB RMSD ${fmtNum(report?.mean_backbone_rmsd_angstrom, 2)} Å · Rg ${fmtNum(report?.mean_rg_angstrom, 2)} Å${report?.mean_sasa_angstrom2 != null ? ` · SASA ${Math.round(report.mean_sasa_angstrom2)} Å²` : ''}`;
  const sub =
    provenanceTier === 'ILLUSTRATIVE'
      ? `PROVENANCE: ILLUSTRATIVE TEACHING TRAJECTORY (live kite-md metrics on synthetic teaching inputs) · ${baseSub}`
      : provenanceTier === 'REFERENCE'
        ? `PROVENANCE: REFERENCE BENCHMARK · ${baseSub}`
        : baseSub;

  const stripOuterSvg = (svgStr) => {
    const s = String(svgStr || '').trim();
    const vbMatch = s.match(/viewBox="([^"]+)"/i);
    const inner = s.replace(/^<svg[^>]*>/i, '').replace(/<\/svg>\s*$/i, '');
    return { viewBox: vbMatch ? vbMatch[1] : '0 0 820 220', inner };
  };

  const pA = stripOuterSvg(renderMdRmsdChartSvg(report, { width: 840, height: 280 }));
  const pB = stripOuterSvg(renderMdRmsfChartSvg(report, { width: 840, height: 280 }));
  const pC = stripOuterSvg(renderMdSidChartSvg(report, { width: 840, height: 300 }));
  const pD = stripOuterSvg(renderMdPcaFelChartSvg(report, { width: 840, height: 300 }));
  const pE = diagram2dSvg
    ? stripOuterSvg(diagram2dSvg)
    : stripOuterSvg(renderMdClustersChartSvg(report, { width: 840, height: 300 }));
  const pF = energyReport?.points?.length
    ? stripOuterSvg(renderMdBindingEnergyChartSvg(energyReport, { width: 840, height: 300 }))
    : stripOuterSvg(renderMdDsspChartSvg(report, { width: 840, height: 300 }));

  const placePanel = (letter, x, y, w, h, panel) =>
    `<g transform="translate(${x},${y})">` +
    `<svg x="0" y="0" width="${w}" height="${h}" viewBox="${escapeXml(panel.viewBox)}" preserveAspectRatio="xMidYMid meet">${panel.inner}</svg>` +
    `<rect x="6" y="6" width="24" height="24" rx="5" fill="#16202e" />` +
    `<text x="18" y="23" text-anchor="middle" font-family="Inter,Helvetica,Arial,sans-serif" font-size="14" font-weight="800" fill="#ffffff">${letter}</text>` +
    `</g>`;

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" data-provenance-tier="${escapeXml(provenanceTier)}">`,
    `<rect x="0" y="0" width="${W}" height="${H}" fill="#ffffff" />`,
    `<text x="36" y="42" font-family="Inter,Helvetica,Arial,sans-serif" font-size="22" font-weight="700" fill="#16202e">KITE Studio · Molecular Dynamics Summary — ${escapeXml(title)}</text>`,
    `<text x="36" y="66" font-family="JetBrains Mono,monospace" font-size="13" fill="${provenanceTier === 'LIVE' ? '#475569' : '#b45309'}">${escapeXml(sub)}</text>`,
    `<line x1="36" y1="80" x2="${W - 36}" y2="80" stroke="#d6dde8" stroke-width="1.5" />`,
    placePanel('A', 36, 98, 846, 300, pA),
    placePanel('B', 918, 98, 846, 300, pB),
    placePanel('C', 36, 420, 846, 330, pC),
    placePanel('D', 918, 420, 846, 330, pD),
    placePanel('E', 36, 772, 846, 336, pE),
    placePanel('F', 918, 772, 846, 336, pF),
    '</svg>',
  ].join('');
}

/**
 * 9. Self-contained Publication HTML Summary Report (printable / PDF-ready).
 */
export function buildMdPublicationReportHtml({
  session = null,
  report = null,
  energyReport = null,
  diagram2dSvg = '',
  comparisonReport = null,
} = {}) {
  const title = session?.title || session?.session_id || 'KITE Studio MD Report';
  const provenanceTier = resolveMdChartProvenanceTier(session, report);
  const provBanner =
    provenanceTier === 'ILLUSTRATIVE'
      ? '<div style="margin:0 0 14px;padding:10px 14px;border:1px solid #d97706;border-radius:8px;background:#fffbeb;color:#92400e;font-size:12.5px;"><strong>PROVENANCE NOTICE (ILLUSTRATIVE TEACHING FIXTURE):</strong> Metrics below were computed live by Rust <code>kite-md</code> on a synthetic collective-mode teaching trajectory (not an experimental GROMACS simulation) and must not be cited as live research data.</div>'
      : provenanceTier === 'REFERENCE'
        ? '<div style="margin:0 0 14px;padding:10px 14px;border:1px solid #0284c7;border-radius:8px;background:#f0f9ff;color:#075985;font-size:12.5px;"><strong>PROVENANCE NOTICE (REFERENCE):</strong> Computed from a reference benchmark trajectory.</div>'
        : '';
  const pubSvg = buildMdPublicationFigureSvg({ session, report, energyReport, diagram2dSvg });
  const sidRows = (report?.interaction_timeline?.residues || [])
    .slice(0, 12)
    .map(
      (r) =>
        `<tr><td><strong>${escapeXml(r.res_name)} ${escapeXml(r.residue_key)}</strong></td><td>${fmtNum(r.any_contact_pct, 1)}%</td><td>${fmtNum(r.hbond_pct, 0)}%</td><td>${fmtNum(r.hydrophobic_pct, 0)}%</td><td>${fmtNum(r.metal_pct, 0)}%</td><td>${fmtNum(r.pi_stacking_pct, 0)}%</td><td>${fmtNum(r.water_bridge_pct, 0)}%</td></tr>`
    )
    .join('');
  const clRows = (report?.clustering?.clusters || [])
    .slice(0, 6)
    .map(
      (c) =>
        `<tr><td>Cluster #${c.cluster_id}</td><td>${fmtNum(c.population_pct, 1)}% (${c.size})</td><td>Frame #${c.medoid_frame_index + 1} (${fmtNum(c.medoid_time_ps / 1000, 2)} ns)</td><td>${fmtNum(c.mean_intra_rmsd_angstrom, 2)} Å</td></tr>`
    )
    .join('');
  const cmpSection = comparisonReport?.runs?.length
    ? `<section><h2>Multi-Replica / Apo–Holo Comparison</h2><div class="svg-wrap">${renderMdComparisonChartSvg(comparisonReport, { width: 980, height: 220 })}</div></section>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${escapeXml(title)} — KITE Studio MD Publication Report</title>
<style>
  body { font-family: Inter, 'Segoe UI', system-ui, sans-serif; color: #16202e; background: #f8fafc; margin: 0; padding: 28px; }
  .sheet { max-width: 1180px; margin: 0 auto; background: #ffffff; border: 1px solid #d6dde8; border-radius: 12px; padding: 28px 32px; box-shadow: 0 8px 28px rgba(15,23,42,0.06); }
  h1 { margin: 0 0 6px; font-size: 22px; }
  h2 { margin: 22px 0 10px; font-size: 15px; border-bottom: 1px solid #e2e8f0; padding-bottom: 6px; }
  .meta { color: #475569; font-size: 13px; margin-bottom: 16px; }
  .kpis { display: grid; grid-template-columns: repeat(6, 1fr); gap: 10px; margin-bottom: 18px; }
  .kpi { background: #f8fafc; border: 1px solid #d6dde8; border-radius: 8px; padding: 10px 12px; }
  .kpi span { display: block; font-size: 10.5px; color: #64748b; text-transform: uppercase; letter-spacing: 0.04em; }
  .kpi strong { font-size: 15px; font-family: 'JetBrains Mono', monospace; }
  .svg-wrap svg { width: 100%; height: auto; display: block; border: 1px solid #e2e8f0; border-radius: 8px; }
  .grid2 { display: grid; grid-template-columns: 1.3fr 1fr; gap: 18px; margin-top: 16px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid #e2e8f0; }
  th { background: #f8fafc; color: #475569; font-weight: 600; }
  footer { margin-top: 22px; font-size: 11px; color: #64748b; text-align: right; }
</style>
</head>
<body>
<div class="sheet">
  <h1>KITE Studio — Molecular Dynamics Publication Report</h1>
  <div class="meta">${escapeXml(title)} · Generated ${new Date().toISOString().slice(0, 19).replace('T', ' ')} UTC · Pure-Rust <code>kite-md</code></div>
  ${provBanner}
  <div class="kpis">
    <div class="kpi"><span>Backbone RMSD</span><strong>${fmtNum(report?.mean_backbone_rmsd_angstrom, 2)} Å</strong></div>
    <div class="kpi"><span>Ligand RMSD</span><strong>${report?.mean_ligand_rmsd_angstrom != null ? `${fmtNum(report.mean_ligand_rmsd_angstrom, 2)} Å` : '—'}</strong></div>
    <div class="kpi"><span>Mean Rg</span><strong>${fmtNum(report?.mean_rg_angstrom, 2)} Å</strong></div>
    <div class="kpi"><span>DSSP α / β</span><strong>${report?.dssp_timeline ? `${fmtNum(report.dssp_timeline.mean_helix_pct, 1)}% / ${fmtNum(report.dssp_timeline.mean_sheet_pct, 1)}%` : '—'}</strong></div>
    <div class="kpi"><span>Top Cluster</span><strong>${report?.clustering?.clusters?.[0] ? `${fmtNum(report.clustering.clusters[0].population_pct, 1)}%` : '—'}</strong></div>
    <div class="kpi"><span>Mean ΔG</span><strong>${energyReport ? `${fmtNum(energyReport.mean_kcal_mol, 2)} kcal` : '—'}</strong></div>
  </div>
  <section>
    <h2>Composite Multi-Panel Publication Figure (A–F)</h2>
    <div class="svg-wrap">${pubSvg}</div>
  </section>
  ${cmpSection}
  <div class="grid2">
    <section>
      <h2>Top Maestro-SID Protein–Ligand Contacts</h2>
      <table>
        <thead><tr><th>Residue</th><th>Any %</th><th>H-Bond</th><th>Hydroph</th><th>Metal</th><th>π–π</th><th>Water</th></tr></thead>
        <tbody>${sidRows || '<tr><td colspan="7">No ligand SID contacts</td></tr>'}</tbody>
      </table>
    </section>
    <section>
      <h2>GROMOS RMSD Conformational Clusters</h2>
      <table>
        <thead><tr><th>Cluster</th><th>Population</th><th>Medoid</th><th>Intra-RMSD</th></tr></thead>
        <tbody>${clRows || '<tr><td colspan="4">No clusters available</td></tr>'}</tbody>
      </table>
    </section>
  </div>
  <footer>Generated locally by KITE Studio (Apache-2.0 / Zero-GPL) · Deterministic Rust MD Engine</footer>
</div>
</body>
</html>`;
}
