// SPDX-License-Identifier: Apache-2.0
/**
 * Shared publication-grade 2D vector overlay layout & rendering for KITE Studio Render.
 * Guarantees 100% WYSIWYG parity between the interactive Tab 3 Studio Render viewport
 * (SVG vector lines/arcs + draggable label badges) and high-resolution PNG/TIFF export.
 */

export const MEASUREMENT_OVERLAY_STYLES = Object.freeze({
  distance: Object.freeze({
    stroke: '#6d28d9',
    text: '#5b21b6',
    border: '#6d28d9',
    dashed: true,
  }),
  angle: Object.freeze({
    stroke: '#0f766e',
    text: '#0f766e',
    border: '#0f766e',
    dashed: false,
  }),
  dihedral: Object.freeze({
    stroke: '#d97706',
    text: '#b45309',
    border: '#d97706',
    dashed: false,
  }),
});

function vSub(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function vAdd(a, b) {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function vScale(a, s) {
  return [a[0] * s, a[1] * s, a[2] * s];
}

function vDot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function vCross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function vLen(a) {
  return Math.hypot(a[0], a[1], a[2]);
}

function vNorm(a) {
  const len = vLen(a);
  if (!Number.isFinite(len) || len <= 1e-8) return null;
  return [a[0] / len, a[1] / len, a[2] / len];
}

function normalizeCoord3(raw) {
  if (!raw || (!Array.isArray(raw) && !ArrayBuffer.isView(raw)) || raw.length < 3) return null;
  const x = Number(raw[0]);
  const y = Number(raw[1]);
  const z = Number(raw[2]);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;
  return [x, y, z];
}

export function normalizeMeasurementKind(raw) {
  const k = String(raw || 'distance').trim().toLowerCase();
  if (k === 'dihedral' || k === 'torsion') return 'dihedral';
  if (k === 'angle') return 'angle';
  return 'distance';
}

/**
 * Computes pure 3D crystal-coordinate vector geometry (lines, arcs, atom anchors, label anchor)
 * for a Distance (2pt), Angle (3pt), or Dihedral (4pt) measurement.
 *
 * @param {object} m
 * @param {number} [segments=14]
 * @returns {null | {
 *   kind: 'distance' | 'angle' | 'dihedral',
 *   atoms: Array<[number, number, number]>,
 *   lines: Array<{ from: [number, number, number], to: [number, number, number], dashed: boolean, weight: number }>,
 *   arc: Array<[number, number, number]>,
 *   labelAnchor: [number, number, number]
 * }}
 */
export function computeMeasurement3DGeometry(m, segments = 14) {
  if (!m || typeof m !== 'object' || !Array.isArray(m.atoms)) return null;
  const kind = normalizeMeasurementKind(m.kind);
  const reqCount = kind === 'dihedral' ? 4 : kind === 'angle' ? 3 : 2;
  if (m.atoms.length < reqCount) return null;

  const pts = [];
  for (let i = 0; i < reqCount; i++) {
    const c = normalizeCoord3(m.atoms[i]?.coords);
    if (!c) return null;
    pts.push(c);
  }

  if (kind === 'distance') {
    const [pA, pB] = pts;
    return {
      kind,
      atoms: [pA, pB],
      lines: [{ from: pA, to: pB, dashed: true, weight: 2.0 }],
      arc: [],
      labelAnchor: [(pA[0] + pB[0]) * 0.5, (pA[1] + pB[1]) * 0.5, (pA[2] + pB[2]) * 0.5],
    };
  }

  if (kind === 'angle') {
    const [pA, pB, pC] = pts;
    const vA = vSub(pA, pB);
    const vC = vSub(pC, pB);
    const lenA = vLen(vA);
    const lenC = vLen(vC);
    const uA = vNorm(vA);
    const uC = vNorm(vC);
    const arc = [];
    let labelAnchor = pB;
    if (uA && uC) {
      const arcRadius = Math.min(1.8, 0.42 * Math.min(lenA, lenC));
      const dot = Math.max(-1, Math.min(1, vDot(uA, uC)));
      const theta = Math.acos(dot);
      const sinTheta = Math.sin(theta);
      const bisRaw = vAdd(uA, uC);
      const bisNorm = vNorm(bisRaw);
      let ortho = null;
      if (sinTheta <= 1e-4 || !bisNorm) {
        const ref = Math.abs(uA[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
        ortho = vNorm(vCross(uA, ref)) || [0, 1, 0];
      }
      if (arcRadius > 0.02 && theta > 1e-4) {
        for (let k = 0; k <= segments; k++) {
          const t = k / segments;
          let dir;
          if (sinTheta > 1e-4) {
            const wA = Math.sin((1 - t) * theta) / sinTheta;
            const wC = Math.sin(t * theta) / sinTheta;
            dir = vNorm(vAdd(vScale(uA, wA), vScale(uC, wC)));
          } else {
            const ang = t * Math.PI;
            dir = vNorm(vAdd(vScale(uA, Math.cos(ang)), vScale(ortho, Math.sin(ang))));
          }
          if (dir) {
            arc.push(vAdd(pB, vScale(dir, arcRadius)));
          }
        }
      }
      const labelDir = bisNorm || ortho || [0, 1, 0];
      const labelOffset = Math.min(1.6, Math.max(0.6, 0.36 * Math.min(lenA, lenC)));
      labelAnchor = vAdd(pB, vScale(labelDir, labelOffset));
    }
    return {
      kind,
      atoms: [pA, pB, pC],
      lines: [
        { from: pB, to: pA, dashed: false, weight: 1.9 },
        { from: pB, to: pC, dashed: false, weight: 1.9 },
      ],
      arc,
      labelAnchor,
    };
  }

  // Dihedral (4-point torsion A - B - C - D)
  const [pA, pB, pC, pD] = pts;
  const b1 = vSub(pC, pB);
  const b1Len = vLen(b1);
  const b1u = vNorm(b1);
  const mid = [(pB[0] + pC[0]) * 0.5, (pB[1] + pC[1]) * 0.5, (pB[2] + pC[2]) * 0.5];
  const arc = [];
  let labelAnchor = mid;
  if (b1u) {
    const b0 = vSub(pA, pB);
    const b2 = vSub(pD, pC);
    const v = vSub(b0, vScale(b1u, vDot(b0, b1u)));
    const w = vSub(b2, vScale(b1u, vDot(b2, b1u)));
    const uV = vNorm(v);
    const uW = vNorm(w);
    if (uV && uW) {
      const ortho = vCross(b1u, uV);
      const phi = Math.atan2(vDot(ortho, uW), vDot(uV, uW));
      const arcRadius = Math.max(0.55, Math.min(1.25, 0.42 * b1Len));
      if (Math.abs(phi) > 1e-3) {
        for (let k = 0; k <= segments; k++) {
          const ang = (k / segments) * phi;
          const dir = vAdd(vScale(uV, Math.cos(ang)), vScale(ortho, Math.sin(ang)));
          arc.push(vAdd(mid, vScale(dir, arcRadius)));
        }
      }
      const halfAng = 0.5 * phi;
      const midDir = vAdd(vScale(uV, Math.cos(halfAng)), vScale(ortho, Math.sin(halfAng)));
      labelAnchor = vAdd(mid, vScale(midDir, arcRadius + 0.45));
    }
  }
  return {
    kind: 'dihedral',
    atoms: [pA, pB, pC, pD],
    lines: [
      { from: pA, to: pB, dashed: false, weight: 1.75 },
      { from: pB, to: pC, dashed: false, weight: 2.7 },
      { from: pC, to: pD, dashed: false, weight: 1.75 },
    ],
    arc,
    labelAnchor,
  };
}

/**
 * Clips a leader-line segment from anchor `(ax, ay)` toward label box center `(x, y)` so
 * the segment stops cleanly at the outside border of the label box (never crossing text).
 */
export function computeLeaderSegment(ax, ay, x, y, bw, bh, pad = 3) {
  const dx = x - ax;
  const dy = y - ay;
  const dist = Math.hypot(dx, dy);
  if (!Number.isFinite(dist) || dist <= 1e-4) return null;
  const hx = bw * 0.5 + pad;
  const hy = bh * 0.5 + pad;
  if (Math.abs(dx) <= hx && Math.abs(dy) <= hy) {
    return null;
  }
  const tx = Math.abs(dx) > 1e-6 ? hx / Math.abs(dx) : Infinity;
  const ty = Math.abs(dy) > 1e-6 ? hy / Math.abs(dy) : Infinity;
  const tEdge = Math.min(tx, ty);
  const frac = Math.max(0, 1 - tEdge);
  if (frac <= 0.05) return null;
  return {
    x1: ax,
    y1: ay,
    x2: ax + dx * frac,
    y2: ay + dy * frac,
  };
}

const AUTO_OFFSETS = [
  [0, 0],
  [0, -1],
  [0, 1],
  [1, -0.6],
  [-1, -0.6],
  [1, 0.6],
  [-1, 0.6],
  [0, -2],
  [0, 2],
  [1.4, 0],
  [-1.4, 0],
  [1.2, -1.6],
  [-1.2, -1.6],
  [1.2, 1.6],
  [-1.2, 1.6],
];

/**
 * Builds complete 2D projected measurement vectors + collision-resolved label layout
 * shared identically by live Tab 3 Studio Render and high-resolution PNG export.
 *
 * @param {object} opts
 * @returns {{
 *   measurementVectors: Array<object>,
 *   residueItems: Array<object>,
 *   measurementItems: Array<object>
 * }}
 */
export function buildStudioOverlayLayout({
  residueLabels = [],
  measurements = [],
  projectCoord,
  width,
  height,
  fontSize = 12,
  style = 'halo',
  labelOffsets = null,
  dpr = 1,
  offsetScaleX = dpr,
  offsetScaleY = dpr,
  measureTextWidth = null,
} = {}) {
  const result = {
    measurementVectors: [],
    residueItems: [],
    measurementItems: [],
  };
  if (typeof projectCoord !== 'function' || width <= 0 || height <= 0) {
    return result;
  }

  const safeDpr = Math.max(0.5, Number.isFinite(Number(dpr)) ? Number(dpr) : 1);
  const scaleX = Math.max(0.5, Number.isFinite(Number(offsetScaleX)) ? Number(offsetScaleX) : safeDpr);
  const scaleY = Math.max(0.5, Number.isFinite(Number(offsetScaleY)) ? Number(offsetScaleY) : safeDpr);
  const offsetsMap = labelOffsets && typeof labelOffsets === 'object' ? labelOffsets : {};
  const estWidth = (text, px, mono = false) => {
    if (typeof measureTextWidth === 'function') {
      const w = Number(measureTextWidth(text, px, mono));
      if (Number.isFinite(w) && w > 0) return w;
    }
    return String(text || '').length * px * (mono ? 0.64 : 0.6);
  };

  const margin = 4 * safeDpr;
  const placedBoxes = [];

  // 1. Project measurement 3D geometry (lines, arcs, atom anchors) + prepare measurement badges
  const measBadgeDrafts = [];
  for (let i = 0; i < (measurements || []).length; i++) {
    const m = measurements[i];
    const geom = computeMeasurement3DGeometry(m, 14);
    if (!geom) continue;
    const palette = MEASUREMENT_OVERLAY_STYLES[geom.kind] || MEASUREMENT_OVERLAY_STYLES.distance;

    const projAtoms = [];
    for (const pt of geom.atoms) {
      const p = projectCoord(pt);
      if (p) projAtoms.push(p);
    }

    const projLines = [];
    for (const seg of geom.lines) {
      const p1 = projectCoord(seg.from);
      const p2 = projectCoord(seg.to);
      if (p1 && p2) {
        projLines.push({
          x1: p1.x,
          y1: p1.y,
          x2: p2.x,
          y2: p2.y,
          dashed: seg.dashed,
          weight: seg.weight,
        });
      }
    }

    const projArc = [];
    for (const pt of geom.arc) {
      const p = projectCoord(pt);
      if (p) projArc.push(p);
    }

    if (projLines.length > 0 || projArc.length >= 2 || projAtoms.length > 0) {
      result.measurementVectors.push({
        measurementId: String(m.measurement_id || `${geom.kind}_${i + 1}`),
        kind: geom.kind,
        stroke: palette.stroke,
        lines: projLines,
        arc: projArc,
        atoms: projAtoms,
      });
    }

    const anchor = projectCoord(geom.labelAnchor);
    if (anchor && m.label) {
      const badgeFontPx = Math.round(11 * safeDpr);
      const bw = estWidth(m.label, badgeFontPx, true) + Math.round(14 * safeDpr);
      const bh = Math.round(19 * safeDpr);
      const offsetKey = `meas:${String(m.measurement_id || `${geom.kind}_${i + 1}`)}`;
      const custom = Array.isArray(offsetsMap[offsetKey]) && offsetsMap[offsetKey].length >= 2
        ? offsetsMap[offsetKey]
        : null;
      measBadgeDrafts.push({
        offsetKey,
        measurementId: String(m.measurement_id || `${geom.kind}_${i + 1}`),
        kind: geom.kind,
        text: String(m.label),
        accent: palette.text,
        border: palette.border,
        fontPx: badgeFontPx,
        ax: anchor.x,
        ay: anchor.y,
        bw,
        bh,
        customOffset: custom,
      });
    }
  }

  // 2. Prepare residue label drafts
  const resFontPx = Math.round(fontSize * safeDpr);
  const padX = Math.round((style === 'pill' ? 6 : 4) * safeDpr);
  const padY = Math.round((style === 'pill' ? 3 : 2) * safeDpr);
  const resDrafts = [];
  for (let i = 0; i < (residueLabels || []).length; i++) {
    const lbl = residueLabels[i];
    if (!lbl || !lbl.text) continue;
    const anchor = projectCoord(lbl.coords);
    if (!anchor) continue;
    const bw = estWidth(lbl.text, resFontPx, false) + padX * 2;
    const bh = resFontPx + padY * 2;
    const offsetKey = String(lbl.key || `res_${i}`);
    const custom = Array.isArray(offsetsMap[offsetKey]) && offsetsMap[offsetKey].length >= 2
      ? offsetsMap[offsetKey]
      : null;
    resDrafts.push({
      offsetKey,
      key: String(lbl.key || ''),
      text: String(lbl.text),
      fontPx: resFontPx,
      ax: anchor.x,
      ay: anchor.y,
      defaultDy: -resFontPx * 0.9,
      bw,
      bh,
      customOffset: custom,
    });
  }

  const clampCenter = (cx, cy, bw, bh) => ({
    x: Math.min(width - bw * 0.5 - margin, Math.max(bw * 0.5 + margin, cx)),
    y: Math.min(height - bh * 0.5 - margin, Math.max(bh * 0.5 + margin, cy)),
  });

  const collidesWithPlaced = (cx, cy, bw, bh) =>
    placedBoxes.some(
      (p) =>
        Math.abs(p.x - cx) < (p.bw + bw) * 0.5 + margin * 0.6 &&
        Math.abs(p.y - cy) < (p.bh + bh) * 0.5 + margin * 0.6
    );

  // 3. Place custom-dragged measurement badges & residue labels FIRST so auto-placed labels dodge them
  const placeItem = (draft, isMeasurement) => {
    let x;
    let y;
    let isCustom = false;
    if (draft.customOffset) {
      const clamped = clampCenter(
        draft.ax + Number(draft.customOffset[0]) * scaleX,
        draft.ay + Number(draft.customOffset[1]) * scaleY,
        draft.bw,
        draft.bh
      );
      x = clamped.x;
      y = clamped.y;
      isCustom = true;
    } else {
      const baseDy = isMeasurement ? 0 : draft.defaultDy;
      const base = clampCenter(draft.ax, draft.ay + baseDy, draft.bw, draft.bh);
      x = base.x;
      y = base.y;
      for (const [ox, oy] of AUTO_OFFSETS) {
        const cand = clampCenter(
          draft.ax + ox * (draft.bw * 0.62),
          draft.ay + baseDy + oy * (draft.bh * 1.08),
          draft.bw,
          draft.bh
        );
        if (!collidesWithPlaced(cand.x, cand.y, draft.bw, draft.bh)) {
          x = cand.x;
          y = cand.y;
          break;
        }
      }
    }

    placedBoxes.push({ x, y, bw: draft.bw, bh: draft.bh });
    const dist = Math.hypot(x - draft.ax, y - draft.ay);
    const leaderThreshold = isMeasurement ? Math.max(draft.bh * 1.05, 16 * safeDpr) : draft.bh * 0.95;
    const leader =
      dist > leaderThreshold
        ? computeLeaderSegment(draft.ax, draft.ay, x, y, draft.bw, draft.bh, 2.5 * safeDpr)
        : null;

    return {
      ...draft,
      x,
      y,
      isCustomOffset: isCustom,
      leader,
    };
  };

  // Custom-positioned items first (preserving original visual order in output arrays)
  const placedMeas = new Array(measBadgeDrafts.length);
  const placedRes = new Array(resDrafts.length);
  measBadgeDrafts.forEach((d, idx) => {
    if (d.customOffset) placedMeas[idx] = placeItem(d, true);
  });
  resDrafts.forEach((d, idx) => {
    if (d.customOffset) placedRes[idx] = placeItem(d, false);
  });
  // Auto-positioned measurement badges next (keep measurement pills close to their bonds)
  measBadgeDrafts.forEach((d, idx) => {
    if (!placedMeas[idx]) placedMeas[idx] = placeItem(d, true);
  });
  // Auto-positioned residue labels last (dodge measurement pills and each other cleanly)
  resDrafts.forEach((d, idx) => {
    if (!placedRes[idx]) placedRes[idx] = placeItem(d, false);
  });

  result.measurementItems = placedMeas;
  result.residueItems = placedRes;
  return result;
}

/**
 * Draws the complete overlay layout (measurement vector geometry, leader lines,
 * residue labels, and measurement badges) onto a 2D Canvas for publication PNG/TIFF export.
 */
export function drawStudioOverlayToCanvas2D(
  ctx,
  layout,
  { style = 'halo', fontSize = 12, textColor = '#16202e', dpr = 1 } = {}
) {
  if (!ctx || !layout) return;
  const safeDpr = Math.max(1, Number.isFinite(Number(dpr)) ? Number(dpr) : 1);

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 1. Measurement vector geometry (lines, arcs, atom anchor dots) with crisp contrast under-stroke
  for (const vec of layout.measurementVectors || []) {
    // 1a. Lines
    for (const seg of vec.lines || []) {
      const lw = seg.weight * safeDpr;
      ctx.save();
      if (seg.dashed) ctx.setLineDash([6 * safeDpr, 4 * safeDpr]);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = lw + 2.2 * safeDpr;
      ctx.beginPath();
      ctx.moveTo(seg.x1, seg.y1);
      ctx.lineTo(seg.x2, seg.y2);
      ctx.stroke();

      ctx.strokeStyle = vec.stroke;
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.moveTo(seg.x1, seg.y1);
      ctx.lineTo(seg.x2, seg.y2);
      ctx.stroke();
      ctx.restore();
    }

    // 1b. Angle / dihedral arc polyline
    if (Array.isArray(vec.arc) && vec.arc.length >= 2) {
      const arcLw = 1.65 * safeDpr;
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.82)';
      ctx.lineWidth = arcLw + 2.0 * safeDpr;
      ctx.beginPath();
      ctx.moveTo(vec.arc[0].x, vec.arc[0].y);
      for (let k = 1; k < vec.arc.length; k++) {
        ctx.lineTo(vec.arc[k].x, vec.arc[k].y);
      }
      ctx.stroke();

      ctx.strokeStyle = vec.stroke;
      ctx.lineWidth = arcLw;
      ctx.beginPath();
      ctx.moveTo(vec.arc[0].x, vec.arc[0].y);
      for (let k = 1; k < vec.arc.length; k++) {
        ctx.lineTo(vec.arc[k].x, vec.arc[k].y);
      }
      ctx.stroke();
      ctx.restore();
    }

    // 1c. Atom anchor dots (white halo + colored core)
    const dotR = 3.2 * safeDpr;
    for (const pt of vec.atoms || []) {
      ctx.save();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, dotR + 1.3 * safeDpr, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = vec.stroke;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, dotR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // 2. Hairline leader lines for displaced/dragged residue & measurement labels
  const drawLeader = (leader, strokeColor) => {
    if (!leader) return;
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = Math.max(2, 2.2 * safeDpr);
    ctx.beginPath();
    ctx.moveTo(leader.x1, leader.y1);
    ctx.lineTo(leader.x2, leader.y2);
    ctx.stroke();

    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = Math.max(1, 0.95 * safeDpr);
    ctx.beginPath();
    ctx.moveTo(leader.x1, leader.y1);
    ctx.lineTo(leader.x2, leader.y2);
    ctx.stroke();

    ctx.fillStyle = strokeColor;
    ctx.beginPath();
    ctx.arc(leader.x1, leader.y1, 1.8 * safeDpr, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  for (const item of layout.residueItems || []) {
    drawLeader(item.leader, 'rgba(22, 32, 46, 0.52)');
  }
  for (const item of layout.measurementItems || []) {
    drawLeader(item.leader, item.border || 'rgba(22, 32, 46, 0.52)');
  }

  // 3. Residue labels
  const resFontPx = Math.round(fontSize * safeDpr);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.font = `700 ${resFontPx}px "Segoe UI", system-ui, -apple-system, sans-serif`;

  for (const item of layout.residueItems || []) {
    if (style === 'pill') {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
      ctx.strokeStyle = '#c2ccda';
      ctx.lineWidth = Math.max(1, safeDpr);
      ctx.beginPath();
      if (ctx.roundRect) {
        ctx.roundRect(item.x - item.bw * 0.5, item.y - item.bh * 0.5, item.bw, item.bh, item.bh * 0.5);
      } else {
        ctx.rect(item.x - item.bw * 0.5, item.y - item.bh * 0.5, item.bw, item.bh);
      }
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = textColor;
      ctx.fillText(item.text, item.x, item.y);
    } else {
      ctx.lineJoin = 'round';
      ctx.lineWidth = 3.5 * safeDpr;
      ctx.strokeStyle = '#ffffff';
      ctx.strokeText(item.text, item.x, item.y);
      ctx.fillStyle = textColor;
      ctx.fillText(item.text, item.x, item.y);
    }
  }

  // 4. Measurement pills
  const measFontPx = Math.round(11 * safeDpr);
  ctx.font = `600 ${measFontPx}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
  for (const item of layout.measurementItems || []) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
    ctx.strokeStyle = item.border;
    ctx.lineWidth = 1.25 * safeDpr;
    ctx.beginPath();
    if (ctx.roundRect) {
      ctx.roundRect(item.x - item.bw * 0.5, item.y - item.bh * 0.5, item.bw, item.bh, item.bh * 0.5);
    } else {
      ctx.rect(item.x - item.bw * 0.5, item.y - item.bh * 0.5, item.bw, item.bh);
    }
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = item.accent;
    ctx.fillText(item.text, item.x, item.y);
  }

  ctx.restore();
}
