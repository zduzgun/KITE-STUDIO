// SPDX-License-Identifier: Apache-2.0
/**
 * Multi-Panel Scientific Publication Figure Layout, Canvas2D Compositor,
 * RFC-2083 PNG `pHYs` DPI Injector, and Baseline Uncompressed TIFF Writer.
 *
 * Combines Tab 3 3D Studio Render (Panel A), Tab 2 2D Pocket Interaction Diagram (Panel B),
 * and optional Booktabs Quantitative Summary / 3D Measurements Table (Panel C) into a single
 * journal-ready 300/600 DPI PNG or uncompressed TIFF plate.
 *
 * Pure JS, Zero GPL, deterministic layout math testable directly in Node.
 */

const PNG_SIG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const CRC32_TABLE = (() => {
  const tbl = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    tbl[n] = c >>> 0;
  }
  return tbl;
})();

function crc32(bytes, start = 0, end = bytes.length) {
  let c = 0xffffffff;
  for (let i = start; i < end; i += 1) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function readU32BE(buf, offset) {
  return (
    ((buf[offset] << 24) |
      (buf[offset + 1] << 16) |
      (buf[offset + 2] << 8) |
      buf[offset + 3]) >>>
    0
  );
}

function writeU32BE(buf, offset, value) {
  buf[offset] = (value >>> 24) & 0xff;
  buf[offset + 1] = (value >>> 16) & 0xff;
  buf[offset + 2] = (value >>> 8) & 0xff;
  buf[offset + 3] = value & 0xff;
}

/**
 * Splices or replaces the PNG `pHYs` chunk immediately after `IHDR` with exact physical
 * pixels-per-meter metadata derived from `dpi` (e.g. `300 DPI -> 11811 px/m`, `600 DPI -> 23622 px/m`).
 */
export function injectFigurePngDpi(pngBytes, dpi = 300) {
  if (!pngBytes || pngBytes.length < 33) {
    throw new Error('Invalid PNG buffer');
  }
  for (let i = 0; i < PNG_SIG.length; i += 1) {
    if (pngBytes[i] !== PNG_SIG[i]) {
      throw new Error('Missing PNG header signature');
    }
  }
  const cleanDpi = Math.max(72, Math.min(2400, Math.round(Number(dpi) || 300)));
  const ppm = Math.round(cleanDpi / 0.0254);

  const physChunk = new Uint8Array(21);
  writeU32BE(physChunk, 0, 9);
  physChunk[4] = 0x70; // 'p'
  physChunk[5] = 0x48; // 'H'
  physChunk[6] = 0x59; // 'Y'
  physChunk[7] = 0x73; // 's'
  writeU32BE(physChunk, 8, ppm);
  writeU32BE(physChunk, 12, ppm);
  physChunk[16] = 1; // meter
  writeU32BE(physChunk, 17, crc32(physChunk, 4, 17));

  const chunks = [];
  let offset = 8;
  let insertedPhys = false;
  while (offset + 12 <= pngBytes.length) {
    const len = readU32BE(pngBytes, offset);
    const totalLen = 12 + len;
    if (offset + totalLen > pngBytes.length) break;
    const type = String.fromCharCode(
      pngBytes[offset + 4],
      pngBytes[offset + 5],
      pngBytes[offset + 6],
      pngBytes[offset + 7]
    );
    if (type !== 'pHYs') {
      chunks.push(pngBytes.subarray(offset, offset + totalLen));
      if (type === 'IHDR' && !insertedPhys) {
        chunks.push(physChunk);
        insertedPhys = true;
      }
    }
    offset += totalLen;
    if (type === 'IEND') break;
  }

  const outLen = PNG_SIG.length + chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(outLen);
  out.set(PNG_SIG, 0);
  let pos = PNG_SIG.length;
  for (const chunk of chunks) {
    out.set(chunk, pos);
    pos += chunk.length;
  }
  return out;
}

/**
 * Encodes an 8-bit Baseline Uncompressed Little-Endian RGB TIFF with exact X/Y DPI tags
 * ready for journal submission (Nature / Science / ACS / Elsevier).
 */
export function encodeFigureTiff(rgbaBytes, width, height, { dpi = 300 } = {}) {
  const w = Math.round(width);
  const h = Math.round(height);
  if (w <= 0 || h <= 0 || !rgbaBytes || rgbaBytes.length < w * h * 4) {
    throw new Error('encodeFigureTiff received invalid dimensions or RGBA buffer');
  }
  const cleanDpi = Math.max(72, Math.min(2400, Math.round(Number(dpi) || 300)));
  const spp = 3;
  const pixelBytesLen = w * h * spp;

  const entries = [
    { tag: 256, type: 4, count: 1, value: w }, // ImageWidth
    { tag: 257, type: 4, count: 1, value: h }, // ImageLength
    { tag: 258, type: 3, count: 3, arrayShorts: [8, 8, 8] }, // BitsPerSample
    { tag: 259, type: 3, count: 1, value: 1 }, // Compression = None
    { tag: 262, type: 3, count: 1, value: 2 }, // PhotometricInterpretation = RGB
    { tag: 273, type: 4, count: 1, isStripOffset: true }, // StripOffsets
    { tag: 277, type: 3, count: 1, value: spp }, // SamplesPerPixel
    { tag: 278, type: 4, count: 1, value: h }, // RowsPerStrip
    { tag: 279, type: 4, count: 1, value: pixelBytesLen }, // StripByteCounts
    { tag: 282, type: 5, count: 1, rational: [cleanDpi, 1] }, // XResolution
    { tag: 283, type: 5, count: 1, rational: [cleanDpi, 1] }, // YResolution
    { tag: 296, type: 3, count: 1, value: 2 }, // ResolutionUnit = Inch
  ];

  const headerLen = 8;
  const ifdLen = 2 + entries.length * 12 + 4;
  const extraStart = headerLen + ifdLen;
  const bpsOffset = extraStart; // 6 bytes
  const xResOffset = bpsOffset + 6; // 8 bytes
  const yResOffset = xResOffset + 8; // 8 bytes
  const stripOffset = yResOffset + 8;
  const totalLen = stripOffset + pixelBytesLen;

  const out = new Uint8Array(totalLen);
  const view = new DataView(out.buffer);

  // Little-endian TIFF header "II", magic 42, IFD offset 8
  out[0] = 0x49;
  out[1] = 0x49;
  view.setUint16(2, 42, true);
  view.setUint32(4, headerLen, true);

  let pos = headerLen;
  view.setUint16(pos, entries.length, true);
  pos += 2;

  for (const e of entries) {
    view.setUint16(pos, e.tag, true);
    view.setUint16(pos + 2, e.type, true);
    view.setUint32(pos + 4, e.count, true);
    if (e.isStripOffset) {
      view.setUint32(pos + 8, stripOffset, true);
    } else if (e.arrayShorts) {
      view.setUint32(pos + 8, bpsOffset, true);
    } else if (e.rational) {
      view.setUint32(pos + 8, e.tag === 282 ? xResOffset : yResOffset, true);
    } else if (e.type === 3) {
      view.setUint16(pos + 8, e.value, true);
      view.setUint16(pos + 10, 0, true);
    } else {
      view.setUint32(pos + 8, e.value, true);
    }
    pos += 12;
  }
  view.setUint32(pos, 0, true); // next IFD = 0

  view.setUint16(bpsOffset, 8, true);
  view.setUint16(bpsOffset + 2, 8, true);
  view.setUint16(bpsOffset + 4, 8, true);
  view.setUint32(xResOffset, cleanDpi, true);
  view.setUint32(xResOffset + 4, 1, true);
  view.setUint32(yResOffset, cleanDpi, true);
  view.setUint32(yResOffset + 4, 1, true);

  let dst = stripOffset;
  const pixelCount = w * h;
  for (let i = 0; i < pixelCount; i += 1) {
    const src = i * 4;
    out[dst] = rgbaBytes[src];
    out[dst + 1] = rgbaBytes[src + 1];
    out[dst + 2] = rgbaBytes[src + 2];
    dst += 3;
  }
  return out;
}

export const PUBLICATION_FIGURE_PRESETS = Object.freeze([
  {
    id: 'nature_2col_300',
    label: 'Nature / Science Double Column (180 mm · 300 DPI)',
    widthMm: 180,
    dpi: 300,
    defaultLayout: 'side_by_side',
  },
  {
    id: 'nature_2col_600',
    label: 'Nature / Science Double Column High-Res (180 mm · 600 DPI)',
    widthMm: 180,
    dpi: 600,
    defaultLayout: 'side_by_side',
  },
  {
    id: 'acs_2col_300',
    label: 'ACS / J. Med. Chem. Double Column (178 mm · 300 DPI)',
    widthMm: 178,
    dpi: 300,
    defaultLayout: 'three_panel',
  },
  {
    id: 'cell_2col_300',
    label: 'Cell Press Full Width (174 mm · 300 DPI)',
    widthMm: 174,
    dpi: 300,
    defaultLayout: 'side_by_side',
  },
  {
    id: 'single_col_300',
    label: 'Journal Single Column Stacked (85 mm · 300 DPI)',
    widthMm: 85,
    dpi: 300,
    defaultLayout: 'stacked',
  },
  {
    id: 'slide_16x9',
    label: 'Presentation / Poster Wide (2560 × 1440 · 300 DPI)',
    fixedWidth: 2560,
    fixedHeight: 1440,
    dpi: 300,
    defaultLayout: 'side_by_side',
  },
]);

export const FIGURE_LAYOUT_MODES = Object.freeze([
  { id: 'side_by_side', label: 'A | B Side-by-Side' },
  { id: 'three_panel', label: 'A | B + C Table' },
  { id: 'stacked', label: 'A / B Stacked' },
]);

export const FIGURE_LABEL_STYLES = Object.freeze([
  { id: 'upper', label: 'A, B, C (ACS / Cell)' },
  { id: 'lower', label: 'a, b, c (Nature)' },
  { id: 'none', label: 'None' },
]);

function evenPx(v, minVal = 64) {
  const n = Math.max(minVal, Math.round(Number(v) || minVal));
  return n % 2 === 0 ? n : n + 1;
}

export function formatPanelLetter(index, style = 'upper') {
  if (style === 'none') return '';
  const letters = ['A', 'B', 'C', 'D'];
  const ch = letters[index] || String.fromCharCode(65 + index);
  return style === 'lower' ? ch.toLowerCase() : ch;
}

/**
 * Computes deterministic pixel rectangles, physical print dimensions, font scale,
 * and optimal GPU render target size for Panel A (3D Studio Render).
 */
export function resolvePublicationFigureLayout({
  presetId = 'nature_2col_300',
  layout = null,
  dpi = null,
  labelStyle = 'upper',
  includeTitle = true,
  includeSummary = null,
  includeBorders = true,
  includeFooter = false,
  splitRatio = 0.56,
  summaryRowCount = 5,
  maxTextureDimension2D = 4096,
} = {}) {
  const preset =
    PUBLICATION_FIGURE_PRESETS.find((p) => p.id === presetId) || PUBLICATION_FIGURE_PRESETS[0];
  const effLayout = FIGURE_LAYOUT_MODES.some((m) => m.id === layout)
    ? layout
    : preset.defaultLayout || 'side_by_side';
  const effDpi = Math.max(
    72,
    Math.min(1200, Math.round(Number(dpi || preset.dpi || 300)))
  );
  const effLabelStyle = FIGURE_LABEL_STYLES.some((s) => s.id === labelStyle)
    ? labelStyle
    : 'upper';
  const showPanelC =
    includeSummary !== null && includeSummary !== undefined
      ? Boolean(includeSummary)
      : effLayout === 'three_panel';

  const width = preset.fixedWidth
    ? evenPx(preset.fixedWidth, 640)
    : evenPx((preset.widthMm / 25.4) * effDpi, 640);

  const scale = width / 2126;
  const pad = Math.max(16, Math.round(44 * scale));
  const gap = Math.max(12, Math.round(30 * scale));
  const titleH = includeTitle ? Math.max(36, Math.round(88 * scale)) : 0;
  const captionH = Math.max(20, Math.round(40 * scale));
  const footerH = includeFooter ? Math.max(18, Math.round(34 * scale)) : 0;

  const innerW = width - pad * 2;
  const safeSplit = Math.max(0.38, Math.min(0.68, Number(splitRatio) || 0.56));
  const clampedRows = Math.max(3, Math.min(8, Math.round(Number(summaryRowCount) || 5)));

  let panelA;
  let panelB;
  let panelC = null;
  let contentBottomY;
  const topY = pad + titleH;

  if (effLayout === 'stacked') {
    const hA = evenPx(Math.round(innerW * 0.72), 240);
    const hB = evenPx(Math.round(innerW * 0.78), 240);
    panelA = {
      x: pad,
      y: topY,
      w: innerW,
      h: hA,
      contentRect: {
        x: pad,
        y: topY + captionH,
        w: innerW,
        h: Math.max(120, hA - captionH),
      },
      letter: formatPanelLetter(0, effLabelStyle),
    };
    const yB = topY + hA + gap;
    panelB = {
      x: pad,
      y: yB,
      w: innerW,
      h: hB,
      contentRect: {
        x: pad,
        y: yB + captionH,
        w: innerW,
        h: Math.max(120, hB - captionH),
      },
      letter: formatPanelLetter(1, effLabelStyle),
    };
    contentBottomY = yB + hB;
  } else {
    const wA = Math.round((innerW - gap) * safeSplit);
    const wB = innerW - gap - wA;
    const panelH = preset.fixedHeight
      ? Math.max(
          260,
          preset.fixedHeight -
            topY -
            pad -
            footerH -
            (showPanelC ? Math.round(290 * scale) + gap : 0)
        )
      : evenPx(Math.round(Math.max(wA * 0.78, wB * 0.96)), 320);

    panelA = {
      x: pad,
      y: topY,
      w: wA,
      h: panelH,
      contentRect: {
        x: pad,
        y: topY + captionH,
        w: wA,
        h: Math.max(120, panelH - captionH),
      },
      letter: formatPanelLetter(0, effLabelStyle),
    };
    panelB = {
      x: pad + wA + gap,
      y: topY,
      w: wB,
      h: panelH,
      contentRect: {
        x: pad + wA + gap,
        y: topY + captionH,
        w: wB,
        h: Math.max(120, panelH - captionH),
      },
      letter: formatPanelLetter(1, effLabelStyle),
    };
    contentBottomY = topY + panelH;
  }

  if (showPanelC) {
    const rowH = Math.max(18, Math.round(34 * scale));
    const tableHeadH = Math.max(24, Math.round(44 * scale));
    const hC = Math.max(
      Math.round(180 * scale),
      captionH + tableHeadH + clampedRows * rowH + Math.round(28 * scale)
    );
    const yC = contentBottomY + gap;
    panelC = {
      x: pad,
      y: yC,
      w: innerW,
      h: hC,
      contentRect: {
        x: pad,
        y: yC + captionH,
        w: innerW,
        h: Math.max(80, hC - captionH),
      },
      letter: formatPanelLetter(2, effLabelStyle),
    };
    contentBottomY = yC + hC;
  }

  const height = preset.fixedHeight
    ? evenPx(Math.max(preset.fixedHeight, contentBottomY + footerH + pad), 480)
    : evenPx(contentBottomY + footerH + pad, 480);

  const maxTex = Math.max(1024, Math.min(8192, Math.round(Number(maxTextureDimension2D) || 4096)));
  const raw3dW = panelA.contentRect.w;
  const raw3dH = panelA.contentRect.h;
  const texScale = Math.min(1, maxTex / Math.max(raw3dW, raw3dH));
  const render3dWidth = evenPx(Math.max(320, Math.round(raw3dW * texScale)), 320);
  const render3dHeight = evenPx(Math.max(240, Math.round(raw3dH * texScale)), 240);

  const widthMm = Number(((width / effDpi) * 25.4).toFixed(1));
  const heightMm = Number(((height / effDpi) * 25.4).toFixed(1));

  return {
    presetId: preset.id,
    presetLabel: preset.label,
    layout: effLayout,
    dpi: effDpi,
    labelStyle: effLabelStyle,
    includeTitle: Boolean(includeTitle),
    includeSummary: showPanelC,
    includeBorders: Boolean(includeBorders),
    includeFooter: Boolean(includeFooter),
    width,
    height,
    widthMm,
    heightMm,
    scale,
    pad,
    gap,
    titleRect: includeTitle ? { x: pad, y: pad, w: innerW, h: titleH } : null,
    captionH,
    panelA,
    panelB,
    panelC,
    footerRect: includeFooter
      ? { x: pad, y: height - pad - footerH + Math.round(6 * scale), w: innerW, h: footerH }
      : null,
    render3dWidth,
    render3dHeight,
  };
}

/**
 * Summarizes complex, docking/pose metrics, interaction counts, and user 3D measurements
 * into clean booktabs rows for Panel C.
 */
export function buildPublicationSummaryData({
  complexId = '',
  complexTitle = '',
  ligandLabel = '',
  pose = null,
  dockingResult = null,
  interactions = [],
  measurements = [],
} = {}) {
  const counts = {
    HydrogenBond: 0,
    SaltBridge: 0,
    PiStacking: 0,
    Hydrophobic: 0,
    HalogenBond: 0,
    MetalCoordination: 0,
  };
  for (const row of interactions || []) {
    const k = String(row?.kind || '');
    if (k in counts) counts[k] += 1;
  }

  const metrics = [];
  metrics.push({
    key: 'Complex',
    value:
      complexTitle && complexTitle !== complexId
        ? `${complexId} (${complexTitle})`
        : complexId || 'Active Structure',
  });
  if (ligandLabel) {
    metrics.push({ key: 'Ligand', value: ligandLabel });
  }
  if (pose && Number.isFinite(Number(pose.affinity_kcal))) {
    const engine = dockingResult?.pipeline || pose.source_engine || 'Docking';
    const scoreParts = [`${Number(pose.affinity_kcal).toFixed(2)} kcal/mol`];
    if (Number.isFinite(Number(pose.cnn_score))) {
      scoreParts.push(`CNN ${Number(pose.cnn_score).toFixed(3)}`);
    }
    if (Number.isFinite(Number(pose.cnn_affinity_pk))) {
      scoreParts.push(`pK ${Number(pose.cnn_affinity_pk).toFixed(2)}`);
    }
    metrics.push({
      key: `Pose #${pose.pose_id ?? 1} (${engine})`,
      value: scoreParts.join(' · '),
    });
  }
  const contactParts = [];
  if (counts.HydrogenBond > 0) contactParts.push(`${counts.HydrogenBond} H-Bond`);
  if (counts.SaltBridge > 0) contactParts.push(`${counts.SaltBridge} Salt`);
  if (counts.MetalCoordination > 0) contactParts.push(`${counts.MetalCoordination} Metal`);
  if (counts.PiStacking > 0) contactParts.push(`${counts.PiStacking} π-Stack`);
  if (counts.HalogenBond > 0) contactParts.push(`${counts.HalogenBond} Halogen`);
  if (counts.Hydrophobic > 0) contactParts.push(`${counts.Hydrophobic} Hydroph.`);
  metrics.push({
    key: `Non-covalent Contacts (${(interactions || []).length})`,
    value: contactParts.length > 0 ? contactParts.join(' · ') : 'None within cutoffs',
  });

  const tableRows = [];
  for (const m of (measurements || []).slice(0, 4)) {
    const rawKind = String(m.kind || 'distance').toLowerCase();
    const kindLabel =
      rawKind === 'dihedral' ? 'Dihedral' : rawKind === 'angle' ? 'Angle' : 'Distance';
    const atomsStr = Array.isArray(m.atoms)
      ? m.atoms
          .map((a) => a.label || `${a.res_name || ''}${a.res_seq || ''}.${a.atom_name || ''}`)
          .join(rawKind === 'distance' ? ' ↔ ' : '–')
      : '';
    tableRows.push({
      kind: kindLabel,
      pair: atomsStr || '3D Measurement',
      value: m.label || `${m.value ?? ''}${m.unit || ''}`,
    });
  }

  const remaining = Math.max(0, 6 - tableRows.length);
  const priorityOrder = {
    MetalCoordination: 0,
    HydrogenBond: 1,
    SaltBridge: 2,
    HalogenBond: 3,
    PiStacking: 4,
    Hydrophobic: 5,
  };
  const sortedContacts = [...(interactions || [])].sort((a, b) => {
    const pa = priorityOrder[a.kind] ?? 9;
    const pb = priorityOrder[b.kind] ?? 9;
    if (pa !== pb) return pa - pb;
    return Number(a.distance_angstrom || 99) - Number(b.distance_angstrom || 99);
  });
  for (const row of sortedContacts.slice(0, remaining)) {
    const kindShort =
      row.kind === 'HydrogenBond'
        ? 'H-Bond'
        : row.kind === 'SaltBridge'
          ? 'Salt'
          : row.kind === 'PiStacking'
            ? 'π-Stack'
            : row.kind === 'MetalCoordination'
              ? 'Metal'
              : row.kind === 'HalogenBond'
                ? 'Halogen'
                : 'Hydroph.';
    tableRows.push({
      kind: kindShort,
      pair: `${row.chain}:${row.res_name}${row.res_seq} (${row.protein_atom}–${row.ligand_atom})`,
      value: `${Number(row.distance_angstrom).toFixed(2)} Å`,
    });
  }

  return { metrics, tableRows };
}

function drawImageContain(ctx, img, rect, innerPad = 0) {
  if (!img || !rect) return;
  const srcW = img.naturalWidth || img.width || 0;
  const srcH = img.naturalHeight || img.height || 0;
  if (srcW <= 0 || srcH <= 0) return;

  const dstX = rect.x + innerPad;
  const dstY = rect.y + innerPad;
  const dstW = Math.max(1, rect.w - innerPad * 2);
  const dstH = Math.max(1, rect.h - innerPad * 2);

  const fitScale = Math.min(dstW / srcW, dstH / srcH);
  const drawW = srcW * fitScale;
  const drawH = srcH * fitScale;
  const offX = dstX + (dstW - drawW) * 0.5;
  const offY = dstY + (dstH - drawH) * 0.5;

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, offX, offY, drawW, drawH);
  ctx.restore();
}

function truncateText(ctx, text, maxW) {
  const s = String(text || '');
  if (!s || maxW <= 20) return '';
  if (ctx.measureText(s).width <= maxW) return s;
  let lo = 0;
  let hi = s.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ctx.measureText(`${s.slice(0, mid)}…`).width <= maxW) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo > 0 ? `${s.slice(0, lo)}…` : '…';
}

/**
 * Draws the complete multi-panel scientific publication plate onto a Canvas2D context.
 */
export function drawPublicationFigureToCanvas(
  ctx,
  layout,
  {
    image3d = null,
    image2d = null,
    title = '',
    subtitle = '',
    panelATitle = '3D Binding Mode',
    panelBTitle = '2D Pocket Interactions',
    panelCTitle = 'Quantitative Summary & Geometry',
    summaryData = null,
    footerText = 'Generated with KITE Studio',
  } = {}
) {
  if (!ctx || !layout) return;
  const { width, height, scale, panelA, panelB, panelC, titleRect, footerRect, captionH } = layout;

  ctx.save();

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  if (titleRect) {
    const titleFont = Math.max(14, Math.round(34 * scale));
    const subFont = Math.max(10, Math.round(21 * scale));
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#0f172a';
    ctx.font = `700 ${titleFont}px "Segoe UI", system-ui, -apple-system, Helvetica, Arial, sans-serif`;
    ctx.fillText(
      truncateText(ctx, title || 'Protein–Ligand Binding Mode Analysis', titleRect.w),
      titleRect.x,
      titleRect.y
    );
    if (subtitle) {
      ctx.fillStyle = '#475569';
      ctx.font = `400 ${subFont}px "Segoe UI", system-ui, -apple-system, Helvetica, Arial, sans-serif`;
      ctx.fillText(
        truncateText(ctx, subtitle, titleRect.w),
        titleRect.x,
        titleRect.y + Math.round(titleFont * 1.24)
      );
    }
  }

  const drawPanelFrame = (panel, heading) => {
    const letterFont = Math.max(14, Math.round(34 * scale));
    const headFont = Math.max(10, Math.round(21 * scale));
    const baselineY = panel.y + Math.round(captionH * 0.52);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    let textX = panel.x;

    if (panel.letter) {
      ctx.fillStyle = '#0f172a';
      ctx.font = `800 ${letterFont}px "Segoe UI", system-ui, -apple-system, Helvetica, Arial, sans-serif`;
      ctx.fillText(panel.letter, textX, baselineY);
      textX += ctx.measureText(panel.letter).width + Math.max(8, Math.round(16 * scale));
    }

    if (heading) {
      ctx.fillStyle = '#334155';
      ctx.font = `600 ${headFont}px "Segoe UI", system-ui, -apple-system, Helvetica, Arial, sans-serif`;
      ctx.fillText(truncateText(ctx, heading, Math.max(40, panel.x + panel.w - textX)), textX, baselineY);
    }

    const cr = panel.contentRect;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(cr.x, cr.y, cr.w, cr.h);
    if (layout.includeBorders) {
      ctx.strokeStyle = '#d6dde8';
      ctx.lineWidth = Math.max(1, 1.5 * scale);
      ctx.strokeRect(cr.x + 0.5, cr.y + 0.5, cr.w - 1, cr.h - 1);
    }
  };

  drawPanelFrame(panelA, panelATitle);
  if (image3d) {
    drawImageContain(ctx, image3d, panelA.contentRect, Math.round(4 * scale));
  } else {
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `500 ${Math.max(11, Math.round(20 * scale))}px "Segoe UI", system-ui, sans-serif`;
    ctx.fillText(
      '3D Studio Render preview unavailable',
      panelA.contentRect.x + panelA.contentRect.w * 0.5,
      panelA.contentRect.y + panelA.contentRect.h * 0.5
    );
  }

  drawPanelFrame(panelB, panelBTitle);
  if (image2d) {
    drawImageContain(ctx, image2d, panelB.contentRect, Math.round(10 * scale));
  } else {
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `500 ${Math.max(11, Math.round(20 * scale))}px "Segoe UI", system-ui, sans-serif`;
    ctx.fillText(
      'No 2D interaction diagram available for current structure',
      panelB.contentRect.x + panelB.contentRect.w * 0.5,
      panelB.contentRect.y + panelB.contentRect.h * 0.5
    );
  }

  if (panelC && summaryData) {
    drawPanelFrame(panelC, panelCTitle);
    const cr = panelC.contentRect;
    const innerPad = Math.max(10, Math.round(22 * scale));
    const colGap = Math.max(14, Math.round(32 * scale));
    const leftW = Math.round((cr.w - innerPad * 2 - colGap) * 0.44);
    const rightW = cr.w - innerPad * 2 - colGap - leftW;
    const leftX = cr.x + innerPad;
    const rightX = leftX + leftW + colGap;
    const topRuleY = cr.y + Math.round(14 * scale);

    const headFontPx = Math.max(9, Math.round(17 * scale));
    const bodyFontPx = Math.max(9, Math.round(16 * scale));
    const rowH = Math.max(16, Math.round(32 * scale));

    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = Math.max(1.2, 2.2 * scale);
    ctx.beginPath();
    ctx.moveTo(leftX, topRuleY);
    ctx.lineTo(leftX + leftW, topRuleY);
    ctx.moveTo(rightX, topRuleY);
    ctx.lineTo(rightX + rightW, topRuleY);
    ctx.stroke();

    const headerTextY = topRuleY + Math.round(rowH * 0.55);
    const midRuleY = topRuleY + Math.round(rowH * 1.1);

    ctx.textBaseline = 'middle';
    ctx.font = `700 ${headFontPx}px "Segoe UI", system-ui, sans-serif`;
    ctx.fillStyle = '#0f172a';
    ctx.textAlign = 'left';
    ctx.fillText('Metric', leftX, headerTextY);
    ctx.textAlign = 'right';
    ctx.fillText('Value', leftX + leftW, headerTextY);

    ctx.textAlign = 'left';
    ctx.fillText('Type', rightX, headerTextY);
    ctx.fillText('Interaction / Atoms', rightX + Math.round(rightW * 0.2), headerTextY);
    ctx.textAlign = 'right';
    ctx.fillText('Dist / Angle', rightX + rightW, headerTextY);

    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = Math.max(0.8, 1.1 * scale);
    ctx.beginPath();
    ctx.moveTo(leftX, midRuleY);
    ctx.lineTo(leftX + leftW, midRuleY);
    ctx.moveTo(rightX, midRuleY);
    ctx.lineTo(rightX + rightW, midRuleY);
    ctx.stroke();

    const metrics = Array.isArray(summaryData.metrics) ? summaryData.metrics : [];
    const rows = Array.isArray(summaryData.tableRows) ? summaryData.tableRows : [];
    const maxVisibleRows = Math.max(
      1,
      Math.floor((cr.y + cr.h - midRuleY - Math.round(16 * scale)) / rowH)
    );

    metrics.slice(0, maxVisibleRows).forEach((m, i) => {
      const y = midRuleY + Math.round((i + 0.55) * rowH);
      ctx.font = `600 ${bodyFontPx}px "Segoe UI", system-ui, sans-serif`;
      ctx.fillStyle = '#475569';
      ctx.textAlign = 'left';
      ctx.fillText(truncateText(ctx, m.key, leftW * 0.48), leftX, y);
      ctx.font = `600 ${bodyFontPx}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
      ctx.fillStyle = '#0f172a';
      ctx.textAlign = 'right';
      ctx.fillText(truncateText(ctx, m.value, leftW * 0.5), leftX + leftW, y);
    });

    if (rows.length === 0) {
      const y = midRuleY + Math.round(0.55 * rowH);
      ctx.font = `400 ${bodyFontPx}px "Segoe UI", system-ui, sans-serif`;
      ctx.fillStyle = '#64748b';
      ctx.textAlign = 'left';
      ctx.fillText('No interactions or 3D geometry measurements recorded.', rightX, y);
    } else {
      rows.slice(0, maxVisibleRows).forEach((r, i) => {
        const y = midRuleY + Math.round((i + 0.55) * rowH);
        ctx.font = `600 ${bodyFontPx}px "Segoe UI", system-ui, sans-serif`;
        ctx.fillStyle = '#0b63ce';
        ctx.textAlign = 'left';
        ctx.fillText(truncateText(ctx, r.kind, rightW * 0.19), rightX, y);
        ctx.font = `500 ${bodyFontPx}px "Segoe UI", system-ui, sans-serif`;
        ctx.fillStyle = '#1e293b';
        ctx.fillText(
          truncateText(ctx, r.pair, rightW * 0.58),
          rightX + Math.round(rightW * 0.2),
          y
        );
        ctx.font = `600 ${bodyFontPx}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
        ctx.fillStyle = '#0f172a';
        ctx.textAlign = 'right';
        ctx.fillText(truncateText(ctx, r.value, rightW * 0.2), rightX + rightW, y);
      });
    }

    const usedRows = Math.max(1, Math.min(maxVisibleRows, Math.max(metrics.length, rows.length)));
    const botRuleY = Math.min(
      cr.y + cr.h - Math.round(10 * scale),
      midRuleY + usedRows * rowH + Math.round(6 * scale)
    );
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = Math.max(1.2, 2.2 * scale);
    ctx.beginPath();
    ctx.moveTo(leftX, botRuleY);
    ctx.lineTo(leftX + leftW, botRuleY);
    ctx.moveTo(rightX, botRuleY);
    ctx.lineTo(rightX + rightW, botRuleY);
    ctx.stroke();
  }

  if (footerRect && footerText) {
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#64748b';
    ctx.font = `500 ${Math.max(9, Math.round(15 * scale))}px "Segoe UI", system-ui, sans-serif`;
    ctx.fillText(footerText, footerRect.x + footerRect.w, footerRect.y + footerRect.h * 0.5);
  }

  ctx.restore();
}

function decodeBase64DataUrl(dataUrl) {
  const commaIdx = String(dataUrl || '').indexOf(',');
  const b64 = commaIdx !== -1 ? dataUrl.slice(commaIdx + 1) : String(dataUrl || '');
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

/**
 * Encodes a composed Canvas into either DPI-tagged PNG bytes (`pHYs` chunk) or
 * uncompressed Baseline TIFF bytes (`XResolution`/`YResolution` DPI tags).
 */
export async function encodeComposedFigureCanvas(canvas, { format = 'png', dpi = 300 } = {}) {
  if (!canvas || !canvas.width || !canvas.height) {
    throw new Error('Composed figure canvas is empty');
  }
  const cleanDpi = Math.max(72, Math.min(1200, Math.round(Number(dpi) || 300)));
  const fmt = String(format || 'png').toLowerCase() === 'tiff' ? 'tiff' : 'png';

  if (fmt === 'tiff') {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Unable to read 2D pixel buffer for TIFF encoding');
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const bytes = encodeFigureTiff(imgData.data, canvas.width, canvas.height, { dpi: cleanDpi });
    return {
      bytes,
      mime: 'image/tiff',
      ext: 'tiff',
      width: canvas.width,
      height: canvas.height,
      dpi: cleanDpi,
    };
  }

  let rawPngBytes;
  if (typeof canvas.toBlob === 'function') {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (blob && typeof blob.arrayBuffer === 'function') {
      rawPngBytes = new Uint8Array(await blob.arrayBuffer());
    }
  }
  if (!rawPngBytes && typeof canvas.toDataURL === 'function') {
    rawPngBytes = decodeBase64DataUrl(canvas.toDataURL('image/png'));
  }
  if (!rawPngBytes || rawPngBytes.byteLength < 33) {
    throw new Error('Failed to encode composed figure as PNG');
  }
  const bytes = injectFigurePngDpi(rawPngBytes, cleanDpi);
  return {
    bytes,
    mime: 'image/png',
    ext: 'png',
    width: canvas.width,
    height: canvas.height,
    dpi: cleanDpi,
  };
}
