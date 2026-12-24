// SPDX-License-Identifier: Apache-2.0
// Pure-JS Radiance .hdr (RGBE) loader, gradient background generator,
// Freestyle Post-FX compositor (white balance, contrast, saturation, bloom, vignette —
// strictly alpha-safe for transparent exports), and auxiliary pass exporter (Albedo/Normal/Depth).

import * as THREE from 'three/webgpu';
import * as THREE_WEBGL from 'three';

/**
 * Pure-JS Radiance RGBE `.hdr` decoder (supports both new-style RLE and uncompressed scanlines).
 * Zero external dependencies, Apache-2.0 clean.
 */
export function parseRgbeHdrBuffer(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  let pos = 0;
  const len = bytes.length;

  const readLine = () => {
    let line = '';
    while (pos < len) {
      const ch = bytes[pos++];
      if (ch === 10) break;
      if (ch !== 13) line += String.fromCharCode(ch);
    }
    return line;
  };

  const magic = readLine();
  if (!magic.startsWith('#?RADIANCE') && !magic.startsWith('#?RGBE')) {
    throw new Error('Invalid Radiance .hdr file header (missing #?RADIANCE or #?RGBE).');
  }

  let resLine = '';
  while (pos < len) {
    const line = readLine().trim();
    if (line === '') {
      resLine = readLine().trim();
      break;
    }
  }
  const m = /-Y\s+(\d+)\s+\+X\s+(\d+)/.exec(resLine) || /\+Y\s+(\d+)\s+\+X\s+(\d+)/.exec(resLine);
  if (!m) {
    throw new Error(`Unsupported .hdr resolution header: "${resLine}"`);
  }
  const height = parseInt(m[1], 10);
  const width = parseInt(m[2], 10);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1 || width > 8192 || height > 4096) {
    throw new Error(`Out-of-bounds .hdr dimensions: ${width}x${height}`);
  }

  const floatData = new Float32Array(width * height * 4);
  const scanline = new Uint8Array(width * 4);

  for (let y = 0; y < height; y += 1) {
    if (pos + 4 > len) break;
    const b0 = bytes[pos];
    const b1 = bytes[pos + 1];
    const b2 = bytes[pos + 2];
    const b3 = bytes[pos + 3];
    const isNewRle = b0 === 2 && b1 === 2 && (b2 & 0x80) === 0 && ((b2 << 8) | b3) === width;

    if (isNewRle) {
      pos += 4;
      for (let ch = 0; ch < 4; ch += 1) {
        let x = 0;
        while (x < width && pos < len) {
          const code = bytes[pos++];
          if (code > 128) {
            const runLen = code - 128;
            const val = bytes[pos++];
            for (let k = 0; k < runLen && x < width; k += 1) {
              scanline[x * 4 + ch] = val;
              x += 1;
            }
          } else {
            for (let k = 0; k < code && x < width && pos < len; k += 1) {
              scanline[x * 4 + ch] = bytes[pos++];
              x += 1;
            }
          }
        }
      }
    } else {
      for (let x = 0; x < width && pos + 4 <= len; x += 1) {
        scanline[x * 4] = bytes[pos++];
        scanline[x * 4 + 1] = bytes[pos++];
        scanline[x * 4 + 2] = bytes[pos++];
        scanline[x * 4 + 3] = bytes[pos++];
      }
    }

    const rowOut = (height - 1 - y) * width * 4;
    for (let x = 0; x < width; x += 1) {
      const e = scanline[x * 4 + 3];
      const o = rowOut + x * 4;
      if (e === 0) {
        floatData[o] = 0;
        floatData[o + 1] = 0;
        floatData[o + 2] = 0;
        floatData[o + 3] = 1;
      } else {
        const f = Math.pow(2.0, e - 128 - 8);
        floatData[o] = Math.min(64.0, scanline[x * 4] * f);
        floatData[o + 1] = Math.min(64.0, scanline[x * 4 + 1] * f);
        floatData[o + 2] = Math.min(64.0, scanline[x * 4 + 2] * f);
        floatData[o + 3] = 1.0;
      }
    }
  }

  const tex = new THREE.DataTexture(floatData, width, height, THREE.RGBAFormat, THREE.FloatType);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.LinearSRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Decodes either a Radiance `.hdr` file or a standard equirectangular image data URL into a
 * Three.js equirectangular environment texture.
 */
export async function loadCustomHdriTextureFromDataUrl(dataUrl, filename = '') {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const lower = String(filename || '').toLowerCase();
  const isHdr = lower.endsWith('.hdr') || dataUrl.startsWith('data:image/vnd.radiance') || dataUrl.startsWith('data:application/octet-stream');
  if (isHdr) {
    const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
    const binStr = atob(base64);
    const buf = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i += 1) buf[i] = binStr.charCodeAt(i);
    return parseRgbeHdrBuffer(buf.buffer);
  }
  if (typeof document === 'undefined') return null;
  return await new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const w = Math.min(2048, Math.max(64, img.naturalWidth || 512));
      const h = Math.min(1024, Math.max(32, img.naturalHeight || 256));
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas 2D unavailable for HDRI decode'));
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      const tex = new THREE.CanvasTexture(c);
      tex.mapping = THREE.EquirectangularReflectionMapping;
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.needsUpdate = true;
      resolve(tex);
    };
    img.onerror = () => reject(new Error(`Failed to decode custom HDRI image "${filename || 'upload'}"`));
    img.src = dataUrl;
  });
}

/**
 * Generates a linear gradient texture (DataTexture for WebGPU / WebGL2 parity)
 * matching `backgroundGradientTop`, `backgroundGradientBottom`, and `backgroundGradientAngleDeg`.
 * When `basis` (camera `{ forward, right, up }`) is provided, builds a camera-aligned
 * equirectangular sphere map so `WebGPUPathTracer`'s `EquirectBackgroundInfo` renders the full
 * top-to-bottom 2-stop gradient across the active viewport at every angle `0..360°`.
 */
export function createGradientBackgroundTexture(topHex = '#0f274a', bottomHex = '#050b18', angleDeg = 180, basis = null) {
  const deg = Number.isFinite(Number(angleDeg)) ? Number(angleDeg) : 180;
  const rad = (deg * Math.PI) / 180;
  const cTop = new THREE.Color(topHex || '#0f274a');
  const cBot = new THREE.Color(bottomHex || '#050b18');

  if (basis && basis.right && basis.up) {
    const w = 256;
    const h = 128;
    const data = new Uint8Array(w * h * 4);
    const gx = basis.right.x * Math.sin(rad) - basis.up.x * Math.cos(rad);
    const gy = basis.right.y * Math.sin(rad) - basis.up.y * Math.cos(rad);
    const gz = basis.right.z * Math.sin(rad) - basis.up.z * Math.cos(rad);
    const gLen = Math.hypot(gx, gy, gz) || 1;
    const ux = gx / gLen;
    const uy = gy / gLen;
    const uz = gz / gLen;
    const invSpan = 1 / 0.42;

    for (let y = 0; y < h; y += 1) {
      // Equirectangular v=0 bottom (-Y), v=1 top (+Y)
      const v = (y + 0.5) / h;
      const theta = (1 - v) * Math.PI;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);
      for (let x = 0; x < w; x += 1) {
        const u = (x + 0.5) / w;
        const phi = (u - 0.5) * Math.PI * 2;
        const dx = sinT * Math.cos(phi);
        const dy = cosT;
        const dz = sinT * Math.sin(phi);
        const proj = (dx * ux + dy * uy + dz * uz) * invSpan * 0.5 + 0.5;
        const t = Math.max(0, Math.min(1, proj));
        const r = cTop.r * (1 - t) + cBot.r * t;
        const g = cTop.g * (1 - t) + cBot.g * t;
        const b = cTop.b * (1 - t) + cBot.b * t;
        const idx = (y * w + x) * 4;
        data[idx] = Math.min(255, Math.max(0, Math.round(Math.pow(r, 1 / 2.2) * 255)));
        data[idx + 1] = Math.min(255, Math.max(0, Math.round(Math.pow(g, 1 / 2.2) * 255)));
        data[idx + 2] = Math.min(255, Math.max(0, Math.round(Math.pow(b, 1 / 2.2) * 255)));
        data[idx + 3] = 255;
      }
    }
    const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    return tex;
  }

  const w = 128;
  const h = 128;
  const data = new Uint8Array(w * h * 4);
  const dx = Math.sin(rad);
  const dy = -Math.cos(rad);

  for (let y = 0; y < h; y += 1) {
    const ny = (y / (h - 1)) * 2 - 1;
    for (let x = 0; x < w; x += 1) {
      const nx = (x / (w - 1)) * 2 - 1;
      const proj = (nx * dx + ny * dy) * 0.5 + 0.5;
      const t = Math.max(0, Math.min(1, proj));
      const r = cTop.r * (1 - t) + cBot.r * t;
      const g = cTop.g * (1 - t) + cBot.g * t;
      const b = cTop.b * (1 - t) + cBot.b * t;
      const idx = (y * w + x) * 4;
      data[idx] = Math.min(255, Math.max(0, Math.round(Math.pow(r, 1 / 2.2) * 255)));
      data[idx + 1] = Math.min(255, Math.max(0, Math.round(Math.pow(g, 1 / 2.2) * 255)));
      data[idx + 2] = Math.min(255, Math.max(0, Math.round(Math.pow(b, 1 / 2.2) * 255)));
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Checks whether any pixel-level Freestyle Post-FX pass needs to run beyond renderer toneMapping/exposure.
 */
export function hasActiveFreestylePostFx(postFx) {
  if (!postFx || typeof postFx !== 'object') return false;
  if (Math.abs((Number(postFx.whiteBalanceK ?? 6500) || 6500) - 6500) > 40) return true;
  if (Math.abs((Number(postFx.contrast ?? 1.0) || 1.0) - 1.0) > 0.008) return true;
  if (Math.abs((Number(postFx.saturation ?? 1.0) || 1.0) - 1.0) > 0.008) return true;
  if (Boolean(postFx.bloomEnabled) && Number(postFx.bloomIntensity ?? 0) > 0.01) return true;
  if (Number(postFx.vignetteIntensity ?? 0) > 0.01) return true;
  return false;
}

/**
 * Applies Freestyle Post-FX (white balance Kelvin shift, contrast, saturation, bright-pass bloom,
 * radial vignette) directly to a 2D canvas context. Strictly preserves `alpha === 0` pixels as
 * `[0, 0, 0, 0]` when `transparentBackground` is enabled so transparent PNG exports stay fringe-free!
 */
export function applyFreestylePostFxToCanvas(canvas, postFx, { transparentBackground = false } = {}) {
  if (!canvas || !hasActiveFreestylePostFx(postFx)) return false;
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  const w = canvas.width;
  const h = canvas.height;
  if (w < 2 || h < 2) return false;

  const wbK = Math.max(2500, Math.min(11000, Number(postFx.whiteBalanceK ?? 6500) || 6500));
  // Neutral 6500K -> (1, 1, 1). Warmer (<6500K) boosts R/warmth; cooler (>6500K) boosts B.
  const wbDelta = (6500 - wbK) / 4000; // positive = warm, negative = cool
  const wbR = Math.max(0.72, Math.min(1.32, 1.0 + wbDelta * 0.24));
  const wbG = Math.max(0.86, Math.min(1.12, 1.0 + wbDelta * 0.03));
  const wbB = Math.max(0.72, Math.min(1.32, 1.0 - wbDelta * 0.26));

  const contrast = Math.max(0.5, Math.min(1.6, Number(postFx.contrast ?? 1.0) || 1.0));
  const saturation = Math.max(0.0, Math.min(2.0, Number(postFx.saturation ?? 1.0) || 1.0));
  const bloomOn = Boolean(postFx.bloomEnabled) && Number(postFx.bloomIntensity ?? 0) > 0.01;
  const bloomInt = Math.max(0, Math.min(1.5, Number(postFx.bloomIntensity ?? 0.35) || 0));
  const bloomThr = Math.max(0.3, Math.min(1.5, Number(postFx.bloomThreshold ?? 0.78) || 0.78));
  const vigInt = Math.max(0, Math.min(1.0, Number(postFx.vignetteIntensity ?? 0) || 0));

  // Optional bright-pass bloom rendered via downsampled offscreen canvas blur (alpha-safe)
  let bloomData = null;
  if (bloomOn && typeof document !== 'undefined') {
    const bw = Math.max(32, Math.min(480, Math.round(w * 0.25)));
    const bh = Math.max(32, Math.min(480, Math.round(h * 0.25)));
    const bCanvas = document.createElement('canvas');
    bCanvas.width = bw;
    bCanvas.height = bh;
    const bCtx = bCanvas.getContext('2d');
    if (bCtx) {
      bCtx.drawImage(canvas, 0, 0, bw, bh);
      const bImg = bCtx.getImageData(0, 0, bw, bh);
      const bd = bImg.data;
      const thr255 = Math.min(250, Math.round(bloomThr * 255));
      for (let i = 0; i < bd.length; i += 4) {
        if (bd[i + 3] < 8) {
          bd[i] = 0;
          bd[i + 1] = 0;
          bd[i + 2] = 0;
          bd[i + 3] = 0;
          continue;
        }
        const lum = 0.2126 * bd[i] + 0.7152 * bd[i + 1] + 0.0722 * bd[i + 2];
        if (lum <= thr255) {
          bd[i] = 0;
          bd[i + 1] = 0;
          bd[i + 2] = 0;
        } else {
          const factor = Math.min(1.0, (lum - thr255) / Math.max(12, 255 - thr255));
          bd[i] = Math.round(bd[i] * factor);
          bd[i + 1] = Math.round(bd[i + 1] * factor);
          bd[i + 2] = Math.round(bd[i + 2] * factor);
        }
        bd[i + 3] = 255;
      }
      bCtx.putImageData(bImg, 0, 0);

      // Two-pass separable box blur via scaled canvas draw with CSS blur filter
      const blurCanvas = document.createElement('canvas');
      blurCanvas.width = w;
      blurCanvas.height = h;
      const blurCtx = blurCanvas.getContext('2d');
      if (blurCtx) {
        blurCtx.filter = `blur(${Math.max(4, Math.round(Math.min(w, h) * 0.018))}px)`;
        blurCtx.drawImage(bCanvas, 0, 0, w, h);
        bloomData = blurCtx.getImageData(0, 0, w, h).data;
      }
    }
  }

  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const cx = w * 0.5;
  const cy = h * 0.5;
  const invMaxR = 1.0 / Math.max(1, Math.hypot(cx, cy));

  for (let y = 0; y < h; y += 1) {
    const dy = y - cy;
    const row = y * w;
    for (let x = 0; x < w; x += 1) {
      const i = (row + x) * 4;
      const a = d[i + 3];
      if (transparentBackground && a === 0) {
        d[i] = 0;
        d[i + 1] = 0;
        d[i + 2] = 0;
        d[i + 3] = 0;
        continue;
      }
      let r = d[i] / 255;
      let g = d[i + 1] / 255;
      let b = d[i + 2] / 255;

      // 1. Add bloom (masked strictly by alpha when transparent)
      if (bloomData) {
        const bScale = bloomInt * (transparentBackground ? a / 255 : 1.0);
        r += (bloomData[i] / 255) * bScale;
        g += (bloomData[i + 1] / 255) * bScale;
        b += (bloomData[i + 2] / 255) * bScale;
      }

      // 2. White balance
      r *= wbR;
      g *= wbG;
      b *= wbB;

      // 3. Contrast around perceptual mid-grey (0.5)
      r = (r - 0.5) * contrast + 0.5;
      g = (g - 0.5) * contrast + 0.5;
      b = (b - 0.5) * contrast + 0.5;

      // 4. Saturation
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      r = lum + (r - lum) * saturation;
      g = lum + (g - lum) * saturation;
      b = lum + (b - lum) * saturation;

      // 5. Vignette (never darkens transparent outer pixels!)
      if (vigInt > 0.01 && !transparentBackground) {
        const dx = x - cx;
        const dist = Math.hypot(dx, dy) * invMaxR;
        const vFactor = Math.max(0.15, 1.0 - vigInt * Math.pow(dist, 2.2) * 0.85);
        r *= vFactor;
        g *= vFactor;
        b *= vFactor;
      }

      d[i] = Math.max(0, Math.min(255, Math.round(r * 255)));
      d[i + 1] = Math.max(0, Math.min(255, Math.round(g * 255)));
      d[i + 2] = Math.max(0, Math.min(255, Math.round(b * 255)));
    }
  }

  ctx.putImageData(img, 0, 0);
  return true;
}

/**
 * Renders genuine auxiliary channels (`albedo`, `normal`, `depth`) of the active Three.js scene
 * from the active Studio camera into PNG data URLs via a lightweight offscreen WebGL2 renderer (X08).
 */
export function renderStudioAuxiliaryPasses(sceneGroup, camera, { width = 960, height = 640, passes = ['albedo', 'normal', 'depth'] } = {}) {
  if (!sceneGroup || !camera || typeof document === 'undefined') {
    return {};
  }
  const wanted = Array.isArray(passes) ? passes : ['albedo', 'normal', 'depth'];
  if (wanted.length === 0) return {};

  const w = Math.max(160, Math.min(2048, Math.round(Number(width) || 960)));
  const h = Math.max(120, Math.min(2048, Math.round(Number(height) || 640)));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;

  const renderer = new THREE_WEBGL.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    preserveDrawingBuffer: true,
  });
  renderer.setSize(w, h, false);
  renderer.setPixelRatio(1);
  renderer.toneMapping = THREE_WEBGL.NoToneMapping;

  const auxScene = new THREE_WEBGL.Scene();
  sceneGroup.updateWorldMatrix?.(true, true);
  const meshEntries = [];
  const box = new THREE_WEBGL.Box3();
  sceneGroup.traverse((obj) => {
    if (!obj?.isMesh || !obj.visible || !obj.geometry) return;
    // Skip meshes inside hidden ancestors
    let cur = obj.parent;
    while (cur) {
      if (cur.visible === false) return;
      cur = cur.parent;
    }
    const srcMat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    const auxMesh = new THREE_WEBGL.Mesh(obj.geometry, new THREE_WEBGL.MeshBasicMaterial());
    auxMesh.matrixAutoUpdate = false;
    auxMesh.matrix.copy(obj.matrixWorld);
    auxMesh.matrixWorld.copy(obj.matrixWorld);
    auxScene.add(auxMesh);
    if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox?.();
    if (obj.geometry.boundingBox) {
      const mb = new THREE_WEBGL.Box3().copy(obj.geometry.boundingBox).applyMatrix4(obj.matrixWorld);
      box.union(mb);
    }
    meshEntries.push({ auxMesh, srcMat, geometry: obj.geometry });
  });

  // Build matching WebGL camera from active Studio camera
  let auxCam;
  if (camera.isOrthographicCamera) {
    const halfH = Math.abs(camera.top - camera.bottom) * 0.5 || 20;
    const aspect = w / h;
    auxCam = new THREE_WEBGL.OrthographicCamera(
      -halfH * aspect,
      halfH * aspect,
      halfH,
      -halfH,
      camera.near ?? 0.1,
      camera.far ?? 1000
    );
  } else {
    auxCam = new THREE_WEBGL.PerspectiveCamera(
      camera.fov ?? 36,
      w / h,
      camera.near ?? 0.1,
      camera.far ?? 1000
    );
  }
  auxCam.position.copy(camera.position);
  auxCam.quaternion.copy(camera.quaternion);
  auxCam.up.copy(camera.up);
  auxCam.updateMatrixWorld(true);

  const sphere = new THREE_WEBGL.Sphere();
  if (!box.isEmpty()) {
    box.getBoundingSphere(sphere);
  } else {
    sphere.center.set(0, 0, 0);
    sphere.radius = 25;
  }
  const camDist = auxCam.position.distanceTo(sphere.center);
  const tightNear = Math.max(0.5, camDist - sphere.radius * 1.15);
  const tightFar = Math.max(tightNear + 4.0, camDist + sphere.radius * 1.15);

  const tempMats = meshEntries.map((e) => e.auxMesh.material);
  const results = {};
  try {
    if (wanted.includes('albedo')) {
      auxCam.near = camera.near ?? 0.1;
      auxCam.far = camera.far ?? 1000;
      auxCam.updateProjectionMatrix();
      renderer.setClearColor(0x000000, 0);
      for (const entry of meshEntries) {
        const srcMat = entry.srcMat;
        const hasVCol = Boolean(entry.geometry?.attributes?.color && srcMat?.vertexColors);
        const col = srcMat?.color ? new THREE_WEBGL.Color(srcMat.color.r, srcMat.color.g, srcMat.color.b) : new THREE_WEBGL.Color(0xcbd5e1);
        const flat = new THREE_WEBGL.MeshBasicMaterial({
          color: hasVCol ? new THREE_WEBGL.Color(0xffffff) : col,
          vertexColors: hasVCol,
          side: srcMat?.side ?? THREE_WEBGL.FrontSide,
        });
        tempMats.push(flat);
        entry.auxMesh.material = flat;
      }
      renderer.render(auxScene, auxCam);
      results.albedo = canvas.toDataURL('image/png');
    }

    if (wanted.includes('normal')) {
      auxCam.near = camera.near ?? 0.1;
      auxCam.far = camera.far ?? 1000;
      auxCam.updateProjectionMatrix();
      renderer.setClearColor(0x8080ff, 1);
      const normalMat = new THREE_WEBGL.MeshNormalMaterial({ side: THREE_WEBGL.DoubleSide });
      tempMats.push(normalMat);
      for (const entry of meshEntries) {
        entry.auxMesh.material = normalMat;
      }
      renderer.render(auxScene, auxCam);
      results.normal = canvas.toDataURL('image/png');
    }

    if (wanted.includes('depth')) {
      auxCam.near = tightNear;
      auxCam.far = tightFar;
      auxCam.updateProjectionMatrix();
      renderer.setClearColor(0x000000, 1);
      const depthMat = new THREE_WEBGL.MeshDepthMaterial({ side: THREE_WEBGL.DoubleSide });
      tempMats.push(depthMat);
      for (const entry of meshEntries) {
        entry.auxMesh.material = depthMat;
      }
      renderer.render(auxScene, auxCam);
      // X08: Preserve exact raw MeshDepthMaterial scale AND report physical near/far + observed range + optional contrast-normalized preview
      results.depth = canvas.toDataURL('image/png');
      try {
        const pCanvas = document.createElement('canvas');
        pCanvas.width = w;
        pCanvas.height = h;
        const pCtx = pCanvas.getContext('2d', { willReadFrequently: true });
        if (pCtx) {
          pCtx.drawImage(canvas, 0, 0, w, h);
          const img = pCtx.getImageData(0, 0, w, h);
          const data = img.data;
          let minVal = 255;
          let maxVal = 0;
          let nonZeroCount = 0;
          for (let i = 0; i < data.length; i += 4) {
            const v = data[i];
            if (v > 0) {
              if (v < minVal) minVal = v;
              if (v > maxVal) maxVal = v;
              nonZeroCount += 1;
            }
          }
          if (nonZeroCount === 0) {
            minVal = 0;
            maxVal = 0;
          }
          results.depthMeta = {
            nearAngstrom: Number(tightNear.toFixed(3)),
            farAngstrom: Number(tightFar.toFixed(3)),
            unit: 'Å',
            rawChannelMin: minVal,
            rawChannelMax: maxVal,
            rawChannelSpan: Math.max(0, maxVal - minVal),
            foregroundPixels: nonZeroCount,
            scalePreserved: true,
          };
          if (nonZeroCount > 0 && maxVal > minVal) {
            const invSpan = 235 / (maxVal - minVal);
            for (let i = 0; i < data.length; i += 4) {
              const v = data[i];
              if (v > 0) {
                const stretched = Math.max(20, Math.min(255, Math.round(20 + (v - minVal) * invSpan)));
                data[i] = stretched;
                data[i + 1] = stretched;
                data[i + 2] = stretched;
              }
            }
            pCtx.putImageData(img, 0, 0);
            results.depthPreview = pCanvas.toDataURL('image/png');
          } else {
            results.depthPreview = results.depth;
          }
        }
      } catch {
        // Headless fallback without 2D canvas readback
      }
    }
  } finally {
    for (const m of tempMats) {
      try {
        m.dispose();
      } catch {}
    }
    try {
      renderer.dispose();
    } catch {}
  }
  return results;
}
