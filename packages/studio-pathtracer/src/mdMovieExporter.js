// SPDX-License-Identifier: Apache-2.0
/**
 * Zero-GPL offline MD trajectory movie renderer, scientific HUD / mini-RMSD
 * compositor, camera orbit planner, WebCodecs H.264 MP4 muxer (`mp4-muxer`, MIT),
 * and lossless Stored-ZIP PNG sequence exporter.
 */

import { ArrayBufferTarget, Muxer } from 'mp4-muxer';

export const MD_MOVIE_ENGINES = Object.freeze([
  { id: 'molstar', label: 'Mol* Fast 3D (WebGL2)', shortLabel: 'Mol* Fast' },
  { id: 'studio', label: 'Studio GPU Path Tracer (WebGPU + OIDN)', shortLabel: 'Studio WebGPU' },
]);

export const MD_MOVIE_FORMATS = Object.freeze([
  { id: 'mp4', label: 'MP4 Video (H.264 · PowerPoint / Journal)', ext: 'mp4', mime: 'video/mp4' },
  { id: 'png-zip', label: 'Lossless PNG Sequence (.zip)', ext: 'zip', mime: 'application/zip' },
]);

export const MD_MOVIE_RESOLUTIONS = Object.freeze([
  { id: '720p', label: '720p HD (1280×720)', width: 1280, height: 720, bitrate: 6_500_000 },
  { id: '1080p', label: '1080p Full HD (1920×1080)', width: 1920, height: 1080, bitrate: 12_000_000 },
  { id: '4x3', label: 'Publication 4:3 (1440×1080)', width: 1440, height: 1080, bitrate: 10_000_000 },
  { id: '1440p', label: '1440p QHD (2560×1440)', width: 2560, height: 1440, bitrate: 20_000_000 },
]);

export const MD_MOVIE_CAMERA_MOTIONS = Object.freeze([
  { id: 'static', label: 'Static (Current View)' },
  { id: 'rock', label: 'Gentle Rock (±22°)' },
  { id: 'turntable', label: '360° Turntable' },
]);

export const MD_MOVIE_FPS_OPTIONS = Object.freeze([15, 24, 30, 60]);
export const MD_MOVIE_STUDIO_SAMPLES_OPTIONS = Object.freeze([16, 24, 32, 64]);
/** Hard in-memory RAM cap for lossless Stored-ZIP PNG sequence exports (512 MiB). */
export const MAX_PNG_ZIP_BYTES = 512 * 1024 * 1024;

/**
 * Conservative uncompressed PNG-ZIP memory estimate (MiB) for UI pre-flight warnings.
 */
export function estimatePngZipExportMb({ width = 1920, height = 1080, frameCount = 1 } = {}) {
  const px = Math.max(1, Number(width) || 1920) * Math.max(1, Number(height) || 1080);
  // Typical scientific molecular renders compress to ~0.35–0.55 bytes/pixel in lossless PNG.
  const estPerFrameBytes = Math.max(64 * 1024, Math.round(px * 0.45));
  return Math.round(((estPerFrameBytes * Math.max(1, Number(frameCount) || 1)) / (1024 * 1024)) * 10) / 10;
}

/**
 * Appends a valid ISO/IEC 14496-12 top-level `free` box carrying machine-readable
 * KITE Studio provenance JSON to an in-memory MP4 container without altering `moov`/`mdat` offsets.
 */
export function appendMp4ProvenanceBox(mp4Bytes, meta = {}) {
  const src = mp4Bytes instanceof Uint8Array ? mp4Bytes : new Uint8Array(mp4Bytes || 0);
  const enc = new TextEncoder();
  const payload = enc.encode(`KITE_STUDIO_PROVENANCE:${JSON.stringify(meta)}`);
  const boxSize = 8 + payload.byteLength;
  const out = new Uint8Array(src.byteLength + boxSize);
  out.set(src, 0);
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  view.setUint32(src.byteLength, boxSize, false);
  out[src.byteLength + 4] = 0x66; // 'f'
  out[src.byteLength + 5] = 0x72; // 'r'
  out[src.byteLength + 6] = 0x65; // 'e'
  out[src.byteLength + 7] = 0x65; // 'e'
  out.set(payload, src.byteLength + 8);
  return out;
}

/**
 * Extracts UTF-8 KITE Studio provenance JSON embedded via `appendMp4ProvenanceBox`.
 */
export function extractMp4ProvenanceBox(mp4Bytes) {
  const src = mp4Bytes instanceof Uint8Array ? mp4Bytes : new Uint8Array(mp4Bytes || 0);
  const markerBytes = new TextEncoder().encode('KITE_STUDIO_PROVENANCE:');
  if (src.byteLength < markerBytes.byteLength + 8) return null;
  const view = new DataView(src.buffer, src.byteOffset, src.byteLength);
  let offset = 0;
  let foundPayload = null;
  while (offset + 8 <= src.byteLength) {
    const boxSize = view.getUint32(offset, false);
    if (boxSize < 8 || offset + boxSize > src.byteLength) break;
    const isFree =
      src[offset + 4] === 0x66 &&
      src[offset + 5] === 0x72 &&
      src[offset + 6] === 0x65 &&
      src[offset + 7] === 0x65;
    if (isFree && boxSize >= 8 + markerBytes.byteLength) {
      let match = true;
      for (let i = 0; i < markerBytes.byteLength; i += 1) {
        if (src[offset + 8 + i] !== markerBytes[i]) {
          match = false;
          break;
        }
      }
      if (match) {
        foundPayload = src.subarray(offset + 8 + markerBytes.byteLength, offset + boxSize);
      }
    }
    offset += boxSize;
  }
  if (!foundPayload) {
    for (let pos = src.byteLength - markerBytes.byteLength; pos >= 0; pos -= 1) {
      let match = true;
      for (let i = 0; i < markerBytes.byteLength; i += 1) {
        if (src[pos + i] !== markerBytes[i]) {
          match = false;
          break;
        }
      }
      if (match) {
        foundPayload = src.subarray(pos + markerBytes.byteLength);
        break;
      }
    }
  }
  if (!foundPayload) return null;
  try {
    return JSON.parse(new TextDecoder('utf-8').decode(foundPayload));
  } catch {
    return null;
  }
}

/**
 * Normalizes MD movie export configuration against a trajectory's total frame count.
 */
export function normalizeMdMovieConfig(raw = {}, { totalFrames = 1 } = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const maxFrames = Math.max(1, Math.round(Number(totalFrames) || 1));
  const maxIdx = maxFrames - 1;

  const engine = MD_MOVIE_ENGINES.some((e) => e.id === src.engine) ? src.engine : 'molstar';
  const format = MD_MOVIE_FORMATS.some((f) => f.id === src.format) ? src.format : 'mp4';
  const resolution = MD_MOVIE_RESOLUTIONS.some((r) => r.id === src.resolution)
    ? src.resolution
    : '1080p';
  const cameraMotion = MD_MOVIE_CAMERA_MOTIONS.some((m) => m.id === src.cameraMotion)
    ? src.cameraMotion
    : 'static';

  const rawFps = Number(src.fps);
  const fps = Number.isFinite(rawFps) ? Math.max(5, Math.min(60, Math.round(rawFps))) : 24;

  const startRaw = Number(src.startFrame);
  const startFrame = Number.isFinite(startRaw)
    ? Math.max(0, Math.min(maxIdx, Math.round(startRaw)))
    : 0;

  const endRaw = src.endFrame === '' || src.endFrame === null || src.endFrame === undefined
    ? maxIdx
    : Number(src.endFrame);
  const endFrame = Number.isFinite(endRaw)
    ? Math.max(startFrame, Math.min(maxIdx, Math.round(endRaw)))
    : maxIdx;

  const strideRaw = Number(src.stride);
  const stride = Number.isFinite(strideRaw)
    ? Math.max(1, Math.min(100, Math.round(strideRaw)))
    : 1;

  const samplesRaw = Number(src.studioSamples);
  const studioSamples = Number.isFinite(samplesRaw)
    ? Math.max(8, Math.min(128, Math.round(samplesRaw)))
    : 24;

  const rockRaw = Number(src.rockAmplitudeDeg);
  const rockAmplitudeDeg = Number.isFinite(rockRaw)
    ? Math.max(4, Math.min(90, Math.round(rockRaw)))
    : 22;

  const showHud = src.showHud !== undefined ? Boolean(src.showHud) : true;
  const showRmsdPlot = src.showRmsdPlot !== undefined ? Boolean(src.showRmsdPlot) : true;
  const hudTheme = src.hudTheme === 'light' || src.hudTheme === 'dark' ? src.hudTheme : 'auto';
  const title = typeof src.title === 'string' ? src.title.trim().slice(0, 96) : '';

  return {
    engine,
    format,
    resolution,
    fps,
    startFrame,
    endFrame,
    stride,
    cameraMotion,
    rockAmplitudeDeg,
    studioSamples,
    showHud,
    showRmsdPlot,
    hudTheme,
    title,
  };
}

/**
 * Computes the exact deterministic list of MD frame indices and output video metrics.
 */
export function planMdMovieFrames(rawConfig = {}, { totalFrames = 1 } = {}) {
  const cfg = normalizeMdMovieConfig(rawConfig, { totalFrames });
  const res = MD_MOVIE_RESOLUTIONS.find((r) => r.id === cfg.resolution) || MD_MOVIE_RESOLUTIONS[1];
  const frameIndices = [];
  for (let idx = cfg.startFrame; idx <= cfg.endFrame; idx += cfg.stride) {
    frameIndices.push(idx);
  }
  if (frameIndices.length === 0) {
    frameIndices.push(cfg.startFrame);
  }
  const frameCount = frameIndices.length;
  const durationSec = Math.round((frameCount / cfg.fps) * 100) / 100;
  return {
    config: cfg,
    frameIndices,
    frameCount,
    durationSec,
    width: res.width,
    height: res.height,
    bitrate: res.bitrate,
  };
}

/**
 * Replaces the XYZ coordinate columns (`cols 31..54`, 1-based) of `ATOM` / `HETATM`
 * records in a solute topology PDB string with a frame's flat `Float32Array` coordinates.
 * Preserves all chain IDs, residue names, secondary structure records, and CONECT lines.
 */
export function applyCoordsToPdbText(basePdbText, coordsFloat32) {
  if (typeof basePdbText !== 'string' || !coordsFloat32 || coordsFloat32.length < 3) {
    return String(basePdbText || '');
  }
  const formatCoord = (val) => {
    const n = Number(val);
    const safe = Number.isFinite(n) ? Math.max(-999.999, Math.min(9999.999, n)) : 0;
    return safe.toFixed(3).padStart(8, ' ');
  };
  const lines = basePdbText.split(/\r?\n/);
  const atomCap = Math.floor(coordsFloat32.length / 3);
  let atomIdx = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (
      atomIdx < atomCap &&
      (line.startsWith('ATOM  ') || line.startsWith('HETATM'))
    ) {
      const base = atomIdx * 3;
      const prefix = line.length >= 30 ? line.slice(0, 30) : line.padEnd(30, ' ');
      const suffix = line.length > 54 ? line.slice(54) : '';
      lines[i] =
        prefix +
        formatCoord(coordsFloat32[base]) +
        formatCoord(coordsFloat32[base + 1]) +
        formatCoord(coordsFloat32[base + 2]) +
        suffix;
      atomIdx += 1;
    }
  }
  return lines.join('\n');
}

function normalizeVec3(v, fallback = [0, 1, 0]) {
  const x = Number(v?.[0]);
  const y = Number(v?.[1]);
  const z = Number(v?.[2]);
  const len = Math.hypot(x, y, z);
  if (!Number.isFinite(len) || len < 1e-8) return [...fallback];
  return [x / len, y / len, z / len];
}

function rotateAroundAxis(vec, axisUnit, angleRad) {
  const cosA = Math.cos(angleRad);
  const sinA = Math.sin(angleRad);
  const [vx, vy, vz] = vec;
  const [kx, ky, kz] = axisUnit;
  const dot = kx * vx + ky * vy + kz * vz;
  const cx = ky * vz - kz * vy;
  const cy = kz * vx - kx * vz;
  const cz = kx * vy - ky * vx;
  return [
    vx * cosA + cx * sinA + kx * dot * (1 - cosA),
    vy * cosA + cy * sinA + ky * dot * (1 - cosA),
    vz * cosA + cz * sinA + kz * dot * (1 - cosA),
  ];
}

/**
 * Computes a smooth camera snapshot for movie frame progress `progress01` in `[0, 1)`.
 * - `'static'`: exact copy of `baseCamera`
 * - `'turntable'`: full 360° orbit around the camera's `up` axis (loops seamlessly)
 * - `'rock'`: sinusoidal ±`rockAmplitudeDeg` sway around `up` axis (loops seamlessly)
 */
export function computeMovieCameraSnapshot(
  baseCamera,
  motion = 'static',
  progress01 = 0,
  { rockAmplitudeDeg = 22 } = {}
) {
  if (!baseCamera || typeof baseCamera !== 'object') return null;
  const pos = [
    Number(baseCamera.position?.[0]) || 0,
    Number(baseCamera.position?.[1]) || 0,
    Number(baseCamera.position?.[2]) || 40,
  ];
  const target = [
    Number(baseCamera.target?.[0]) || 0,
    Number(baseCamera.target?.[1]) || 0,
    Number(baseCamera.target?.[2]) || 0,
  ];
  const up = normalizeVec3(baseCamera.up, [0, 1, 0]);

  const p = Number.isFinite(Number(progress01)) ? Number(progress01) : 0;
  let angleRad = 0;
  if (motion === 'turntable') {
    angleRad = p * Math.PI * 2;
  } else if (motion === 'rock') {
    const amp = (Math.max(4, Math.min(90, Number(rockAmplitudeDeg) || 22)) * Math.PI) / 180;
    angleRad = Math.sin(p * Math.PI * 2) * amp;
  }

  if (Math.abs(angleRad) < 1e-8) {
    return {
      ...baseCamera,
      position: [...pos],
      target: [...target],
      up: [...up],
    };
  }

  const offset = [pos[0] - target[0], pos[1] - target[1], pos[2] - target[2]];
  const rotOffset = rotateAroundAxis(offset, up, angleRad);
  return {
    ...baseCamera,
    position: [
      target[0] + rotOffset[0],
      target[1] + rotOffset[1],
      target[2] + rotOffset[2],
    ],
    target: [...target],
    up: [...up],
  };
}

function parseHexLuminance(hex) {
  const clean = String(hex || '#ffffff').trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return 1.0;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function formatSimTime(timePs, totalDurationPs) {
  const t = Number(timePs);
  if (!Number.isFinite(t)) return '0.0 ps';
  const useNs = Number(totalDurationPs || t) >= 1000;
  if (useNs) {
    return `${(t / 1000).toFixed(2)} ns`;
  }
  return `${t.toFixed(1)} ps`;
}

function drawRoundedRectPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

let _cornerProbeCanvas = null;
let _cornerProbeCtx = null;

function sampleSourceCornerHex(source, srcW, srcH, fallbackHex) {
  if (!source || srcW < 6 || srcH < 6) return fallbackHex;
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return fallbackHex;
  }
  try {
    if (!_cornerProbeCanvas) {
      _cornerProbeCanvas = document.createElement('canvas');
      _cornerProbeCanvas.width = 4;
      _cornerProbeCanvas.height = 1;
      _cornerProbeCtx = _cornerProbeCanvas.getContext('2d', { willReadFrequently: true });
    }
    if (!_cornerProbeCtx) return fallbackHex;
    const pts = [
      [2, 2],
      [srcW - 3, 2],
      [2, srcH - 3],
      [srcW - 3, srcH - 3],
    ];
    _cornerProbeCtx.clearRect(0, 0, 4, 1);
    for (let i = 0; i < 4; i += 1) {
      _cornerProbeCtx.drawImage(source, pts[i][0], pts[i][1], 1, 1, i, 0, 1, 1);
    }
    const data = _cornerProbeCtx.getImageData(0, 0, 4, 1).data;
    const rs = [];
    const gs = [];
    const bs = [];
    for (let i = 0; i < 4; i += 1) {
      const a = data[i * 4 + 3];
      if (a >= 245) {
        rs.push(data[i * 4]);
        gs.push(data[i * 4 + 1]);
        bs.push(data[i * 4 + 2]);
      }
    }
    if (rs.length === 0) return fallbackHex;
    rs.sort((a, b) => a - b);
    gs.sort((a, b) => a - b);
    bs.sort((a, b) => a - b);
    const mid = Math.floor(rs.length / 2);
    const toHex = (v) => Math.max(0, Math.min(255, v | 0)).toString(16).padStart(2, '0');
    return `#${toHex(rs[mid])}${toHex(gs[mid])}${toHex(bs[mid])}`;
  } catch {
    return fallbackHex;
  }
}

/**
 * Composites a rendered 3D frame (canvas or HTMLImageElement) onto the movie target
 * 2D canvas with aspect-preserving framing, seamless corner-matched margins, optional
 * scientific telemetry HUD badge, and optional live animated Backbone + Ligand RMSD
 * sparkline with moving playhead.
 */
export function compositeMdMovieFrame(
  ctx,
  source,
  frameMeta = {},
  {
    width = 1920,
    height = 1080,
    backgroundHex = '#ffffff',
    showHud = true,
    showRmsdPlot = true,
    hudTheme = 'auto',
    title = '',
    rmsdSeries = null,
    caption = '',
    captionAlpha = 1,
    provenanceTier = 'LIVE',
    alignMode = '',
    referenceFrame = null,
  } = {}
) {
  if (!ctx || !source) return;
  const fallbackBg = /^#[0-9a-fA-F]{6}$/.test(String(backgroundHex || ''))
    ? String(backgroundHex)
    : '#ffffff';
  const srcW = Number(source.naturalWidth || source.width || width);
  const srcH = Number(source.naturalHeight || source.height || height);
  const bg = sampleSourceCornerHex(source, srcW, srcH, fallbackBg);

  ctx.save();
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  if (srcW > 0 && srcH > 0) {
    const scale = Math.min(width / srcW, height / srcH);
    const drawW = Math.round(srcW * scale);
    const drawH = Math.round(srcH * scale);
    const dx = Math.round((width - drawW) * 0.5);
    const dy = Math.round((height - drawH) * 0.5);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, dx, dy, drawW, drawH);
  }

  const isDarkBg =
    hudTheme === 'dark' ? true : hudTheme === 'light' ? false : parseHexLuminance(bg) < 0.45;
  const scaleUi = Math.max(0.72, Math.min(1.5, width / 1440));
  const pad = Math.round(22 * scaleUi);

  const panelFill = isDarkBg ? 'rgba(13, 20, 32, 0.78)' : 'rgba(255, 255, 255, 0.86)';
  const panelStroke = isDarkBg ? 'rgba(148, 163, 184, 0.34)' : 'rgba(22, 32, 46, 0.16)';
  const textPrimary = isDarkBg ? '#f8fafc' : '#0f172a';
  const textMuted = isDarkBg ? '#cbd5e1' : '#475569';
  const accentBlue = isDarkBg ? '#38bdf8' : '#0b63ce';
  const accentAmber = isDarkBg ? '#fbbf24' : '#d97706';

  const capText = String(caption || '').trim();
  const capAlpha = Math.max(0, Math.min(1, Number(captionAlpha ?? 1)));
  if (capText && capAlpha > 0.02) {
    ctx.save();
    ctx.globalAlpha = capAlpha;
    const capFont = Math.round(16 * scaleUi);
    ctx.font = `600 ${capFont}px "Segoe UI", system-ui, -apple-system, sans-serif`;
    const cw = Math.min(width - pad * 2, Math.ceil(ctx.measureText(capText).width) + Math.round(36 * scaleUi));
    const ch = Math.round(36 * scaleUi);
    const cx = pad;
    const cy = pad;
    drawRoundedRectPath(ctx, cx, cy, cw, ch, Math.round(18 * scaleUi));
    ctx.fillStyle = panelFill;
    ctx.fill();
    ctx.lineWidth = Math.max(1, scaleUi);
    ctx.strokeStyle = panelStroke;
    ctx.stroke();

    // Accent dot + crisp caption text
    ctx.beginPath();
    ctx.arc(cx + Math.round(15 * scaleUi), cy + ch * 0.5, Math.round(4 * scaleUi), 0, Math.PI * 2);
    ctx.fillStyle = accentBlue;
    ctx.fill();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = textPrimary;
    ctx.fillText(capText, cx + Math.round(26 * scaleUi), cy + ch * 0.5 + Math.round(0.5 * scaleUi));
    ctx.restore();
  }

  if (showHud) {
    const timeStr = formatSimTime(frameMeta.timePs, frameMeta.totalDurationPs);
    const frameStr = `Frame ${(Number(frameMeta.frameIndex) || 0) + 1} / ${Math.max(1, Number(frameMeta.totalFrames) || 1)}`;
    const isFiniteMetric = (v) =>
      v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
    const metrics = [];
    if (isFiniteMetric(frameMeta.rmsdAngstrom)) {
      metrics.push(`Backbone RMSD ${Number(frameMeta.rmsdAngstrom).toFixed(2)} Å`);
    }
    if (isFiniteMetric(frameMeta.ligandRmsdAngstrom)) {
      metrics.push(`Ligand ${Number(frameMeta.ligandRmsdAngstrom).toFixed(2)} Å`);
    }
    if (isFiniteMetric(frameMeta.rgAngstrom)) {
      metrics.push(`Rg ${Number(frameMeta.rgAngstrom).toFixed(2)} Å`);
    }
    const line1 = title ? `${title}  ·  ${timeStr}` : `t = ${timeStr}  ·  ${frameStr}`;
    const line2 = title
      ? [frameStr, ...metrics].join('  ·  ')
      : metrics.join('  ·  ') || 'KITE Studio MD';

    const f1 = Math.round(17 * scaleUi);
    const f2 = Math.round(13 * scaleUi);
    ctx.font = `600 ${f1}px "Segoe UI", system-ui, -apple-system, sans-serif`;
    const w1 = ctx.measureText(line1).width;
    ctx.font = `500 ${f2}px "Cascadia Mono", "Consolas", ui-monospace, monospace`;
    const w2 = ctx.measureText(line2).width;

    const innerPadX = Math.round(16 * scaleUi);
    const innerPadY = Math.round(11 * scaleUi);
    const boxW = Math.min(width - pad * 2, Math.ceil(Math.max(w1, w2)) + innerPadX * 2);
    const boxH = Math.round(f1 + f2 + innerPadY * 2 + 8 * scaleUi);
    const boxX = pad;
    const boxY = height - pad - boxH;

    drawRoundedRectPath(ctx, boxX, boxY, boxW, boxH, Math.round(10 * scaleUi));
    ctx.fillStyle = panelFill;
    ctx.fill();
    ctx.lineWidth = Math.max(1, scaleUi);
    ctx.strokeStyle = panelStroke;
    ctx.stroke();

    ctx.textBaseline = 'top';
    ctx.fillStyle = textPrimary;
    ctx.font = `600 ${f1}px "Segoe UI", system-ui, -apple-system, sans-serif`;
    ctx.fillText(line1, boxX + innerPadX, boxY + innerPadY);

    ctx.fillStyle = textMuted;
    ctx.font = `500 ${f2}px "Cascadia Mono", "Consolas", ui-monospace, monospace`;
    ctx.fillText(line2, boxX + innerPadX, boxY + innerPadY + f1 + Math.round(6 * scaleUi));
  }

  const pts = Array.isArray(rmsdSeries?.frames) ? rmsdSeries.frames : [];
  if (showRmsdPlot && pts.length >= 2) {
    const plotBoxW = Math.round(Math.min(390 * scaleUi, width * 0.28));
    const plotBoxH = Math.round(142 * scaleUi);
    const plotX = width - pad - plotBoxW;
    const plotY = height - pad - plotBoxH;

    drawRoundedRectPath(ctx, plotX, plotY, plotBoxW, plotBoxH, Math.round(10 * scaleUi));
    ctx.fillStyle = panelFill;
    ctx.fill();
    ctx.lineWidth = Math.max(1, scaleUi);
    ctx.strokeStyle = panelStroke;
    ctx.stroke();

    const pLeft = plotX + Math.round(36 * scaleUi);
    const pRight = plotX + plotBoxW - Math.round(14 * scaleUi);
    const pTop = plotY + Math.round(28 * scaleUi);
    const pBottom = plotY + plotBoxH - Math.round(22 * scaleUi);
    const pW = Math.max(20, pRight - pLeft);
    const pH = Math.max(20, pBottom - pTop);

    let maxVal = 0.5;
    let hasLig = false;
    for (const pt of pts) {
      if (pt.backbone !== null && pt.backbone !== undefined && Number.isFinite(pt.backbone) && pt.backbone > maxVal) {
        maxVal = pt.backbone;
      }
      if (pt.ligand !== null && pt.ligand !== undefined && Number.isFinite(pt.ligand)) {
        hasLig = true;
        if (pt.ligand > maxVal) maxVal = pt.ligand;
      }
    }
    maxVal = Math.ceil(maxVal * 1.12 * 10) / 10;

    const minFrame = pts[0].frameIndex;
    const maxFrame = pts[pts.length - 1].frameIndex;
    const frameSpan = Math.max(1, maxFrame - minFrame);
    const xOf = (fIdx) => pLeft + ((fIdx - minFrame) / frameSpan) * pW;
    const yOf = (val) => pBottom - (Math.max(0, val) / maxVal) * pH;

    // Header & legend
    const hdrFont = Math.round(11.5 * scaleUi);
    ctx.font = `600 ${hdrFont}px "Segoe UI", system-ui, sans-serif`;
    ctx.fillStyle = textPrimary;
    ctx.textBaseline = 'top';
    ctx.fillText('RMSD (Å)', plotX + Math.round(12 * scaleUi), plotY + Math.round(8 * scaleUi));

    ctx.font = `500 ${Math.round(10.5 * scaleUi)}px "Segoe UI", system-ui, sans-serif`;
    const legendRight = plotX + plotBoxW - Math.round(12 * scaleUi);
    ctx.textAlign = 'right';
    ctx.fillStyle = accentBlue;
    ctx.fillText(hasLig ? '● Backbone' : '● Backbone', hasLig ? legendRight - Math.round(62 * scaleUi) : legendRight, plotY + Math.round(9 * scaleUi));
    if (hasLig) {
      ctx.fillStyle = accentAmber;
      ctx.fillText('● Ligand', legendRight, plotY + Math.round(9 * scaleUi));
    }
    ctx.textAlign = 'left';

    // Grid & Y labels
    ctx.strokeStyle = isDarkBg ? 'rgba(148,163,184,0.16)' : 'rgba(15,23,42,0.10)';
    ctx.lineWidth = 1;
    for (const frac of [0, 0.5, 1]) {
      const gy = pBottom - frac * pH;
      ctx.beginPath();
      ctx.moveTo(pLeft, gy);
      ctx.lineTo(pRight, gy);
      ctx.stroke();
      ctx.fillStyle = textMuted;
      ctx.font = `500 ${Math.round(9.5 * scaleUi)}px "Cascadia Mono", ui-monospace, monospace`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText((frac * maxVal).toFixed(1), pLeft - Math.round(5 * scaleUi), gy);
    }
    ctx.textAlign = 'left';

    const curIdx = Number(frameMeta.frameIndex) || 0;
    const drawCurve = (key, strokeMuted, strokeActive, widthPx) => {
      // Full curve (soft)
      ctx.beginPath();
      let started = false;
      for (const pt of pts) {
        const v = pt[key];
        if (v === null || v === undefined || !Number.isFinite(v)) continue;
        const x = xOf(pt.frameIndex);
        const y = yOf(v);
        if (!started) { ctx.moveTo(x, y); started = true; }
        else ctx.lineTo(x, y);
      }
      if (started) {
        ctx.strokeStyle = strokeMuted;
        ctx.lineWidth = Math.max(1, widthPx * 0.85);
        ctx.stroke();
      }
      // Played portion (crisp)
      ctx.beginPath();
      started = false;
      let lastPt = null;
      for (const pt of pts) {
        if (pt.frameIndex > curIdx) break;
        const v = pt[key];
        if (!Number.isFinite(v)) continue;
        const x = xOf(pt.frameIndex);
        const y = yOf(v);
        if (!started) { ctx.moveTo(x, y); started = true; }
        else ctx.lineTo(x, y);
        lastPt = { x, y };
      }
      if (started) {
        ctx.strokeStyle = strokeActive;
        ctx.lineWidth = widthPx;
        ctx.stroke();
      }
      return lastPt;
    };

    const ligDot = hasLig
      ? drawCurve('ligand', isDarkBg ? 'rgba(251,191,36,0.28)' : 'rgba(217,119,6,0.28)', accentAmber, Math.max(1.5, 1.8 * scaleUi))
      : null;
    const bbDot = drawCurve('backbone', isDarkBg ? 'rgba(56,189,248,0.28)' : 'rgba(11,99,206,0.28)', accentBlue, Math.max(1.6, 2.0 * scaleUi));

    // Playhead line
    const cursorX = Math.max(pLeft, Math.min(pRight, xOf(curIdx)));
    ctx.save();
    ctx.setLineDash([4 * scaleUi, 3 * scaleUi]);
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = Math.max(1.2, 1.4 * scaleUi);
    ctx.beginPath();
    ctx.moveTo(cursorX, pTop);
    ctx.lineTo(cursorX, pBottom);
    ctx.stroke();
    ctx.restore();

    for (const [dot, color] of [[ligDot, accentAmber], [bbDot, accentBlue]]) {
      if (!dot) continue;
      ctx.beginPath();
      ctx.arc(dot.x, dot.y, Math.max(2.6, 3.2 * scaleUi), 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.lineWidth = Math.max(1, 1.3 * scaleUi);
      ctx.strokeStyle = isDarkBg ? '#0f172a' : '#ffffff';
      ctx.stroke();
    }

    // X-axis end labels
    ctx.fillStyle = textMuted;
    ctx.font = `500 ${Math.round(9.5 * scaleUi)}px "Cascadia Mono", ui-monospace, monospace`;
    ctx.textBaseline = 'top';
    ctx.fillText(formatSimTime(pts[0].timePs, frameMeta.totalDurationPs), pLeft, pBottom + Math.round(5 * scaleUi));
    ctx.textAlign = 'right';
    ctx.fillText(
      formatSimTime(pts[pts.length - 1].timePs, frameMeta.totalDurationPs),
      pRight,
      pBottom + Math.round(5 * scaleUi)
    );
    ctx.textAlign = 'left';
  }

  // Immutable provenance watermark for non-LIVE tiers (survives hiding optional HUD!).
  const normProv = String(provenanceTier || 'LIVE').trim().toUpperCase();
  let watermarkBurned = false;
  let watermarkRect = null;
  if (normProv === 'ILLUSTRATIVE' || normProv === 'REFERENCE') {
    ctx.save();
    const wmLabel =
      normProv === 'ILLUSTRATIVE'
        ? 'ILLUSTRATIVE TEACHING DATA · NOT LIVE MD'
        : 'REFERENCE BENCHMARK DATA';
    const wmDetail = alignMode
      ? `align=${alignMode}${referenceFrame != null ? ` · ref=#${Number(referenceFrame) + 1}` : ''}`
      : '';
    const wmText = wmDetail ? `${wmLabel}  ·  ${wmDetail}` : wmLabel;
    const wmFont = Math.round(12.5 * scaleUi);
    ctx.font = `700 ${wmFont}px "Segoe UI", system-ui, -apple-system, sans-serif`;
    const wmW = Math.min(width - pad * 2, Math.ceil(ctx.measureText(wmText).width) + Math.round(24 * scaleUi));
    const wmH = Math.round(28 * scaleUi);
    const wmX = width - pad - wmW;
    const wmY = pad;
    drawRoundedRectPath(ctx, wmX, wmY, wmW, wmH, Math.round(14 * scaleUi));
    ctx.fillStyle = normProv === 'ILLUSTRATIVE' ? 'rgba(180, 83, 9, 0.90)' : 'rgba(30, 64, 175, 0.88)';
    ctx.fill();
    ctx.lineWidth = Math.max(1, scaleUi);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(wmText, wmX + wmW * 0.5, wmY + wmH * 0.5 + Math.round(0.5 * scaleUi));
    ctx.restore();
    watermarkBurned = true;
    watermarkRect = { x: wmX, y: wmY, w: wmW, h: wmH };
  }

  ctx.restore();
  return { watermarkTier: normProv, watermarkBurned, watermarkRect };
}

/**
 * Extracts a single UTF-8 text entry from a Stored-ZIP archive (`compression === 0`) by parsing
 * the PKZIP End-of-Central-Directory and Central Directory headers in O(entries) without ever
 * decoding image payloads as strings.
 */
export function extractStoredZipEntryText(zipBytes, targetName) {
  if (!(zipBytes instanceof Uint8Array) || zipBytes.byteLength < 22 || !targetName) return null;
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  const decoder = new TextDecoder('utf-8', { fatal: false });
  const minEocd = Math.max(0, zipBytes.byteLength - 65557);
  let eocdPos = -1;
  for (let i = zipBytes.byteLength - 22; i >= minEocd; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdPos = i;
      break;
    }
  }
  if (eocdPos < 0) return null;
  const entryCount = view.getUint16(eocdPos + 10, true);
  const cdSize = view.getUint32(eocdPos + 12, true);
  const cdOffset = view.getUint32(eocdPos + 16, true);
  if (cdOffset + cdSize > zipBytes.byteLength) return null;

  let pos = cdOffset;
  for (let idx = 0; idx < entryCount && pos + 46 <= cdOffset + cdSize; idx += 1) {
    if (view.getUint32(pos, true) !== 0x02014b50) break;
    const method = view.getUint16(pos + 10, true);
    const compSize = view.getUint32(pos + 20, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const localOffset = view.getUint32(pos + 42, true);
    const nameStart = pos + 46;
    if (nameStart + nameLen > zipBytes.byteLength) break;
    const entryName = decoder.decode(zipBytes.subarray(nameStart, nameStart + nameLen));
    if (entryName === targetName && method === 0 && localOffset + 30 <= zipBytes.byteLength) {
      if (view.getUint32(localOffset, true) !== 0x04034b50) return null;
      const locNameLen = view.getUint16(localOffset + 26, true);
      const locExtraLen = view.getUint16(localOffset + 28, true);
      const dataStart = localOffset + 30 + locNameLen + locExtraLen;
      if (dataStart + compSize > zipBytes.byteLength) return null;
      return decoder.decode(zipBytes.subarray(dataStart, dataStart + compSize));
    }
    pos = nameStart + nameLen + extraLen + commentLen;
  }
  return null;
}

// ============================================================================
// Pure-JS Zero-GPL Stored-ZIP builder (for lossless PNG Sequence fallback)
// ============================================================================
let crc32Table = null;
function crc32Bytes(buf) {
  if (!crc32Table) {
    crc32Table = new Uint32Array(256);
    for (let i = 0; i < 256; i += 1) {
      let c = i;
      for (let k = 0; k < 8; k += 1) {
        c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      crc32Table[i] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc = crc32Table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Builds an uncompressed (Stored, method 0) standard PKZIP archive in memory.
 * @param {Array<{ name: string, data: Uint8Array | string }>} entries
 * @returns {Uint8Array}
 */
export function buildStoredZip(entries = []) {
  const encoder = new TextEncoder();
  const normalized = entries.map((e) => {
    const nameBytes = encoder.encode(String(e.name || 'file.bin').replace(/^\/+/, ''));
    const dataBytes =
      e.data instanceof Uint8Array
        ? e.data
        : encoder.encode(typeof e.data === 'string' ? e.data : JSON.stringify(e.data));
    return { nameBytes, dataBytes, crc: crc32Bytes(dataBytes) };
  });

  let localTotal = 0;
  let centralTotal = 0;
  for (const item of normalized) {
    localTotal += 30 + item.nameBytes.length + item.dataBytes.length;
    centralTotal += 46 + item.nameBytes.length;
  }

  const out = new Uint8Array(localTotal + centralTotal + 22);
  const view = new DataView(out.buffer);
  let offset = 0;
  const localOffsets = [];

  for (const item of normalized) {
    localOffsets.push(offset);
    view.setUint32(offset, 0x04034b50, true);
    view.setUint16(offset + 4, 20, true); // version needed
    view.setUint16(offset + 6, 0x0800, true); // UTF-8 flag
    view.setUint16(offset + 8, 0, true); // method 0 (stored)
    view.setUint16(offset + 10, 0, true);
    view.setUint16(offset + 12, 0, true);
    view.setUint32(offset + 14, item.crc, true);
    view.setUint32(offset + 18, item.dataBytes.length, true);
    view.setUint32(offset + 22, item.dataBytes.length, true);
    view.setUint16(offset + 26, item.nameBytes.length, true);
    view.setUint16(offset + 28, 0, true);
    out.set(item.nameBytes, offset + 30);
    out.set(item.dataBytes, offset + 30 + item.nameBytes.length);
    offset += 30 + item.nameBytes.length + item.dataBytes.length;
  }

  const cdStart = offset;
  for (let i = 0; i < normalized.length; i += 1) {
    const item = normalized[i];
    view.setUint32(offset, 0x02014b50, true);
    view.setUint16(offset + 4, 20, true);
    view.setUint16(offset + 6, 20, true);
    view.setUint16(offset + 8, 0x0800, true);
    view.setUint16(offset + 10, 0, true);
    view.setUint16(offset + 12, 0, true);
    view.setUint16(offset + 14, 0, true);
    view.setUint32(offset + 16, item.crc, true);
    view.setUint32(offset + 20, item.dataBytes.length, true);
    view.setUint32(offset + 24, item.dataBytes.length, true);
    view.setUint16(offset + 28, item.nameBytes.length, true);
    view.setUint16(offset + 30, 0, true);
    view.setUint16(offset + 32, 0, true);
    view.setUint16(offset + 34, 0, true);
    view.setUint16(offset + 36, 0, true);
    view.setUint32(offset + 38, 0, true);
    view.setUint32(offset + 42, localOffsets[i], true);
    out.set(item.nameBytes, offset + 46);
    offset += 46 + item.nameBytes.length;
  }

  const cdSize = offset - cdStart;
  view.setUint32(offset, 0x06054b50, true);
  view.setUint16(offset + 4, 0, true);
  view.setUint16(offset + 6, 0, true);
  view.setUint16(offset + 8, normalized.length, true);
  view.setUint16(offset + 10, normalized.length, true);
  view.setUint32(offset + 12, cdSize, true);
  view.setUint32(offset + 16, cdStart, true);
  view.setUint16(offset + 20, 0, true);
  return out;
}

const H264_CODEC_CANDIDATES = Object.freeze([
  'avc1.640033', // High Profile Level 5.1 (up to 4K / 1440p60)
  'avc1.640028', // High Profile Level 4.0 (1080p)
  'avc1.4d0028', // Main Profile Level 4.0
  'avc1.420028', // Baseline Profile Level 4.0
  'avc1.42E01F', // Constrained Baseline Level 3.1
]);

/**
 * Probes WebCodecs `VideoEncoder` support for deterministic H.264 MP4 muxing.
 */
export async function detectWebCodecsMp4Support({
  width = 1920,
  height = 1080,
  fps = 24,
  bitrate = 12_000_000,
} = {}) {
  if (
    typeof globalThis.VideoEncoder !== 'function' ||
    typeof globalThis.VideoFrame !== 'function' ||
    typeof globalThis.VideoEncoder.isConfigSupported !== 'function'
  ) {
    return { supported: false, reason: 'WebCodecs VideoEncoder API unavailable in this WebView.' };
  }
  const evenW = Math.max(2, Math.floor(Number(width) / 2) * 2);
  const evenH = Math.max(2, Math.floor(Number(height) / 2) * 2);
  const accelModes = ['prefer-hardware', 'no-preference'];

  for (const hardwareAcceleration of accelModes) {
    for (const codec of H264_CODEC_CANDIDATES) {
      const cfg = {
        codec,
        width: evenW,
        height: evenH,
        bitrate: Math.max(1_000_000, Math.round(Number(bitrate) || 10_000_000)),
        framerate: Math.max(5, Math.min(60, Number(fps) || 24)),
        hardwareAcceleration,
        avc: { format: 'avc' },
      };
      try {
        const res = await globalThis.VideoEncoder.isConfigSupported(cfg);
        if (res?.supported) {
          return { supported: true, config: res.config || cfg, codec, hardwareAcceleration };
        }
      } catch {
        // try next profile
      }
    }
  }
  return {
    supported: false,
    reason: 'No supported H.264 WebCodecs profile found; falling back to lossless PNG sequence (.zip).',
  };
}

async function canvasToPngBytes(canvas) {
  if (typeof canvas.toBlob === 'function') {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (blob) {
      return new Uint8Array(await blob.arrayBuffer());
    }
  }
  const dataUrl = canvas.toDataURL('image/png');
  const b64 = dataUrl.slice('data:image/png;base64,'.length);
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * Creates a deterministic frame-by-frame video sink supporting:
 * 1) Hardware/software WebCodecs H.264 + MIT `mp4-muxer` (`video/mp4`, `fastStart: 'in-memory'`)
 * 2) Automatic or explicit lossless PNG Sequence Stored-ZIP (`application/zip`)
 */
export async function createMdVideoSink({
  format = 'mp4',
  width = 1920,
  height = 1080,
  fps = 24,
  bitrate = 12_000_000,
  manifest = {},
  signal = null,
  maxPngZipBytes = MAX_PNG_ZIP_BYTES,
} = {}) {
  const assertNotAborted = (sig = null) => {
    if (sig?.aborted || signal?.aborted) {
      throw new Error('MD movie rendering cancelled');
    }
  };
  assertNotAborted();
  const evenW = Math.max(2, Math.floor(Number(width) / 2) * 2);
  const evenH = Math.max(2, Math.floor(Number(height) / 2) * 2);
  const safeFps = Math.max(5, Math.min(60, Number(fps) || 24));
  const frameDurationUs = Math.round(1_000_000 / safeFps);

  let useMp4 = format === 'mp4';
  let probe = null;
  let fallbackNotice = null;
  if (useMp4) {
    probe = await detectWebCodecsMp4Support({
      width: evenW,
      height: evenH,
      fps: safeFps,
      bitrate,
    });
    if (!probe.supported) {
      useMp4 = false;
      fallbackNotice = probe.reason;
    }
  }

  if (useMp4 && probe?.config) {
    const target = new ArrayBufferTarget();
    const muxer = new Muxer({
      target,
      video: {
        codec: 'avc',
        width: evenW,
        height: evenH,
        frameRate: safeFps,
      },
      fastStart: 'in-memory',
      firstTimestampBehavior: 'offset',
    });

    let encoderError = null;
    const encoder = new globalThis.VideoEncoder({
      output: (chunk, meta) => {
        try {
          muxer.addVideoChunk(chunk, meta);
        } catch (err) {
          encoderError = err;
        }
      },
      error: (err) => {
        encoderError = err instanceof Error ? err : new Error(String(err || 'VideoEncoder error'));
      },
    });
    encoder.configure(probe.config);

    let encodedFrames = 0;
    const gop = Math.max(1, Math.round(safeFps));

    return {
      actualFormat: 'mp4',
      extension: 'mp4',
      mimeType: 'video/mp4',
      codec: probe.codec,
      fallbackNotice: null,
      async addFrame(canvas, seqIdx, frameSignal = null) {
        assertNotAborted(frameSignal);
        if (encoderError) throw encoderError;
        while (encoder.encodeQueueSize > 6) {
          assertNotAborted(frameSignal);
          await new Promise((r) => setTimeout(r, 10));
          assertNotAborted(frameSignal);
          if (encoderError) throw encoderError;
        }
        const timestamp = Math.round(seqIdx * frameDurationUs);
        const vf = new globalThis.VideoFrame(canvas, {
          timestamp,
          duration: frameDurationUs,
        });
        try {
          encoder.encode(vf, { keyFrame: seqIdx % gop === 0 });
        } finally {
          vf.close();
        }
        encodedFrames += 1;
      },
      async finalize(finalSignal = null) {
        assertNotAborted(finalSignal);
        if (encoderError) throw encoderError;
        const activeSignals = [signal, finalSignal].filter(Boolean);
        await new Promise((resolve, reject) => {
          let settled = false;
          const cleanup = () => {
            for (const s of activeSignals) s.removeEventListener?.('abort', onAbort);
          };
          const onAbort = () => {
            if (settled) return;
            settled = true;
            cleanup();
            try {
              if (encoder.state !== 'closed') encoder.close();
            } catch {}
            reject(new Error('MD movie rendering cancelled'));
          };
          for (const s of activeSignals) {
            if (s.aborted) {
              onAbort();
              return;
            }
            s.addEventListener?.('abort', onAbort, { once: true });
          }
          Promise.resolve(encoder.flush()).then(
            () => {
              if (settled) return;
              settled = true;
              cleanup();
              resolve();
            },
            (err) => {
              if (settled) return;
              settled = true;
              cleanup();
              reject(err);
            }
          );
        });
        try {
          if (encoder.state !== 'closed') encoder.close();
        } catch {}
        assertNotAborted(finalSignal);
        if (encoderError) throw encoderError;
        muxer.finalize();
        const meta = {
          generator: 'KITE Studio MD Movie Exporter',
          format: 'mp4-h264',
          width: evenW,
          height: evenH,
          fps: safeFps,
          frame_count: encodedFrames,
          duration_sec: Math.round((encodedFrames / safeFps) * 100) / 100,
          provenance_tier: String(manifest?.provenance_tier || 'LIVE').toUpperCase(),
          ...manifest,
        };
        const bytes = appendMp4ProvenanceBox(new Uint8Array(target.buffer), meta);
        return {
          bytes,
          mimeType: 'video/mp4',
          extension: 'mp4',
          actualFormat: 'mp4',
          codec: probe.codec,
          frameCount: encodedFrames,
          durationSec: Math.round((encodedFrames / safeFps) * 100) / 100,
          width: evenW,
          height: evenH,
          fps: safeFps,
          provenanceTier: meta.provenance_tier,
          manifest: meta,
          fallbackNotice: null,
        };
      },
      abort() {
        try {
          if (encoder.state !== 'closed') encoder.close();
        } catch {}
      },
    };
  }

  // Lossless PNG Sequence (.zip) with bounded PEAK in-memory byte ceiling.
  // `buildStoredZip` allocates a contiguous output buffer alongside retained PNG frames (~2x peak)
  // plus per-entry local + central directory ZIP headers (~140 B/entry + 8 KiB metadata/scripts).
  const zipEntries = [];
  let frameCount = 0;
  let accumulatedBytes = 0;
  let zipOverheadBytes = 8192;
  const byteLimit = Math.max(4 * 1024 * 1024, Number(maxPngZipBytes) || MAX_PNG_ZIP_BYTES);
  return {
    actualFormat: 'png-zip',
    extension: 'zip',
    mimeType: 'application/zip',
    codec: 'png',
    fallbackNotice,
    async addFrame(canvas, seqIdx, frameSignal = null) {
      assertNotAborted(frameSignal);
      const pngBytes = await canvasToPngBytes(canvas);
      assertNotAborted(frameSignal);
      const name = `frames/frame_${String(seqIdx + 1).padStart(4, '0')}.png`;
      accumulatedBytes += pngBytes.byteLength;
      // Local header (30 + nameLen) + central directory header (46 + nameLen) + small safety margin
      zipOverheadBytes += 96 + name.length * 2;
      const projectedPeakBytes = accumulatedBytes * 2 + zipOverheadBytes;
      if (projectedPeakBytes > byteLimit) {
        zipEntries.length = 0;
        const limitMb = Math.round(byteLimit / (1024 * 1024));
        throw new Error(
          `PNG Sequence (.zip) export would exceed the ${limitMb} MiB peak in-memory safety ceiling at frame ${seqIdx + 1}. Increase Stride, choose 720p, or use MP4 (H.264) when available.`
        );
      }
      zipEntries.push({ name, data: pngBytes });
      frameCount += 1;
    },
    async finalize(finalSignal = null) {
      assertNotAborted(finalSignal);
      const meta = {
        generator: 'KITE Studio MD Movie Exporter',
        format: 'png-sequence-zip',
        width: evenW,
        height: evenH,
        fps: safeFps,
        frame_count: frameCount,
        duration_sec: Math.round((frameCount / safeFps) * 100) / 100,
        provenance_tier: String(manifest?.provenance_tier || 'LIVE').toUpperCase(),
        fallback_notice: fallbackNotice,
        ...manifest,
      };
      zipEntries.push({
        name: 'movie_manifest.json',
        data: JSON.stringify(meta, null, 2) + '\n',
      });
      zipEntries.push({
        name: 'encode_mp4.sh',
        data: `#!/usr/bin/env bash\nffmpeg -y -framerate ${safeFps} -i frames/frame_%04d.png -c:v libx264 -pix_fmt yuv420p -crf 16 -movflags +faststart kite_md_movie.mp4\n`,
      });
      zipEntries.push({
        name: 'encode_mp4.ps1',
        data: `ffmpeg -y -framerate ${safeFps} -i frames/frame_%04d.png -c:v libx264 -pix_fmt yuv420p -crf 16 -movflags +faststart kite_md_movie.mp4\n`,
      });
      assertNotAborted(finalSignal);
      const bytes = buildStoredZip(zipEntries);
      zipEntries.length = 0;
      return {
        bytes,
        mimeType: 'application/zip',
        extension: 'zip',
        actualFormat: 'png-zip',
        codec: 'png',
        frameCount,
        durationSec: Math.round((frameCount / safeFps) * 100) / 100,
        width: evenW,
        height: evenH,
        fps: safeFps,
        provenanceTier: meta.provenance_tier,
        manifest: meta,
        fallbackNotice,
      };
    },
    abort() {
      zipEntries.length = 0;
    },
  };
}
