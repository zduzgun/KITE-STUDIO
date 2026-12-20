// SPDX-License-Identifier: Apache-2.0
// Pure helpers for high-resolution Studio PNG resolution planning, GPU limit validation,
// and RFC 2083 PNG pHYs (DPI) metadata injection + IHDR dimension verification (KS-23).

export const STUDIO_PNG_PRESETS = Object.freeze([
  { id: 'viewport', label: 'Current Viewport', kind: 'viewport', dpi: 96 },
  { id: 'fhd', label: '1920 × 1080 (Full HD · 16:9)', kind: 'fixed', width: 1920, height: 1080, dpi: 300 },
  { id: 'qhd', label: '2560 × 1440 (QHD · 16:9)', kind: 'fixed', width: 2560, height: 1440, dpi: 300 },
  { id: 'uhd4k', label: '3840 × 2160 (4K UHD · 16:9)', kind: 'fixed', width: 3840, height: 2160, dpi: 300 },
  { id: 'scale2x', label: '2× Current Viewport', kind: 'scale', scale: 2, dpi: 300 },
  { id: 'scale4x', label: '4× Current Viewport', kind: 'scale', scale: 4, dpi: 300 },
  { id: 'journal_1col_300', label: '85 mm Single Column @ 300 DPI', kind: 'journal', widthMm: 85, dpi: 300 },
  { id: 'journal_2col_300', label: '180 mm Double Column @ 300 DPI', kind: 'journal', widthMm: 180, dpi: 300 },
  { id: 'journal_1col_600', label: '85 mm Single Column @ 600 DPI', kind: 'journal', widthMm: 85, dpi: 600 },
  { id: 'journal_2col_600', label: '180 mm Double Column @ 600 DPI', kind: 'journal', widthMm: 180, dpi: 600 },
  { id: 'custom', label: 'Custom Width × Height', kind: 'custom', dpi: 300 },
]);

// Standard PNG signature for IHDR / pHYs inspection.
const PNG_SIG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/**
 * Resolves exact pixel dimensions, aspect-ratio delta, physical print size, and GPU limit
 * validation for a Studio high-resolution PNG export request.
 */
export function resolveStudioPngExportPlan({
  presetId = 'fhd',
  viewportWidth = 1064,
  viewportHeight = 868,
  customWidth = null,
  customHeight = null,
  dpi = 300,
  background = 'current',
  maxTextureDimension2D = 8192,
  maxPixels = 20_000_000,
} = {}) {
  const vpW = Math.max(320, Math.round(Number(viewportWidth) || 1064));
  const vpH = Math.max(240, Math.round(Number(viewportHeight) || 868));
  const vpAspect = vpW / vpH;
  const maxTex = Math.max(1024, Math.min(8192, Math.round(Number(maxTextureDimension2D) || 4096)));

  const preset =
    STUDIO_PNG_PRESETS.find((p) => p.id === presetId) || STUDIO_PNG_PRESETS[0];

  let width = vpW;
  let height = vpH;
  let effDpi = Math.max(72, Math.min(1200, Math.round(Number(dpi || preset.dpi || 300))));

  if (preset.kind === 'fixed') {
    width = preset.width;
    height = preset.height;
  } else if (preset.kind === 'scale') {
    width = Math.round(vpW * preset.scale);
    height = Math.round(vpH * preset.scale);
  } else if (preset.kind === 'journal') {
    effDpi = Number(dpi) || preset.dpi || 300;
    width = Math.max(320, Math.round((preset.widthMm / 25.4) * effDpi));
    height = Math.max(240, Math.round(width / vpAspect));
  } else if (preset.kind === 'custom') {
    width = Math.max(320, Math.round(Number(customWidth) || vpW));
    height = Math.max(240, Math.round(Number(customHeight) || vpH));
  } else {
    width = vpW;
    height = vpH;
  }

  // Ensure even dimensions for WebGPU / OIDN alignment
  if (width % 2 !== 0) width += 1;
  if (height % 2 !== 0) height += 1;

  const targetAspect = width / height;
  const aspectDeltaPct = Math.abs(targetAspect - vpAspect) / Math.max(1e-6, vpAspect) * 100;
  const totalPixels = width * height;
  const exceedsTextureLimit = width > maxTex || height > maxTex;
  const exceedsMemoryBudget = totalPixels > maxPixels;
  const valid = !exceedsTextureLimit && !exceedsMemoryBudget && width >= 320 && height >= 240;

  let error = null;
  if (exceedsTextureLimit) {
    error = `Requested ${width} × ${height} exceeds GPU maxTextureDimension2D (${maxTex} px).`;
  } else if (exceedsMemoryBudget) {
    error = `Requested ${width} × ${height} (${(totalPixels / 1e6).toFixed(1)} MP) exceeds safe WebGPU path-tracer buffer budget (${(maxPixels / 1e6).toFixed(0)} MP).`;
  }

  const widthMm = Number(((width / effDpi) * 25.4).toFixed(1));
  const heightMm = Number(((height / effDpi) * 25.4).toFixed(1));

  return {
    presetId: preset.id,
    presetLabel: preset.label,
    width,
    height,
    dpi: effDpi,
    background: ['current', 'white', 'transparent'].includes(background) ? background : 'current',
    viewportWidth: vpW,
    viewportHeight: vpH,
    aspectChanged: aspectDeltaPct > 1.5,
    aspectDeltaPct: Number(aspectDeltaPct.toFixed(1)),
    widthMm,
    heightMm,
    totalPixels,
    maxTextureDimension2D: maxTex,
    valid,
    error,
  };
}

/**
 * Reads the exact `(width, height, dpi)` from a raw PNG byte buffer (`IHDR` + optional `pHYs`).
 */
export function inspectPngMetadata(pngBytes) {
  const bytes = pngBytes instanceof Uint8Array ? pngBytes : new Uint8Array(pngBytes);
  if (bytes.length < 33) {
    throw new Error('Invalid PNG buffer (too short)');
  }
  for (let i = 0; i < 8; i += 1) {
    if (bytes[i] !== PNG_SIG[i]) {
      throw new Error('Invalid PNG signature');
    }
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ihdrTag = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
  if (ihdrTag !== 'IHDR') {
    throw new Error(`Expected IHDR chunk, got ${ihdrTag}`);
  }
  const width = view.getUint32(16, false);
  const height = view.getUint32(20, false);

  let dpiX = null;
  let dpiY = null;
  let offset = 8;
  while (offset + 12 <= bytes.length) {
    const len = view.getUint32(offset, false);
    const tag = String.fromCharCode(
      bytes[offset + 4],
      bytes[offset + 5],
      bytes[offset + 6],
      bytes[offset + 7]
    );
    if (tag === 'pHYs' && len === 9 && offset + 21 <= bytes.length) {
      const ppuX = view.getUint32(offset + 8, false);
      const ppuY = view.getUint32(offset + 12, false);
      const unit = bytes[offset + 16];
      if (unit === 1 && ppuX > 0 && ppuY > 0) {
        dpiX = Math.round(ppuX * 0.0254);
        dpiY = Math.round(ppuY * 0.0254);
      }
      break;
    }
    if (tag === 'IEND') break;
    offset += 12 + len;
  }

  return { width, height, dpiX, dpiY };
}

export function decodePngDataUrl(dataUrl) {
  if (!dataUrl || typeof dataUrl !== 'string') {
    throw new Error('PNG data URL is empty');
  }
  const commaIdx = dataUrl.indexOf(',');
  const b64 = commaIdx !== -1 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}
