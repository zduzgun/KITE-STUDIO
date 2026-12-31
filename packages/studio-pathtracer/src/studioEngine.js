import * as THREE from 'three/webgpu';
import { TrackballControls } from 'three/examples/jsm/controls/TrackballControls.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { RectAreaLightTexturesLib } from 'three/examples/jsm/lights/RectAreaLightTexturesLib.js';

let _ltcInitialized = false;
function ensureRectAreaLightLtc() {
  if (!_ltcInitialized && typeof THREE.RectAreaLightNode?.setLTC === 'function') {
    THREE.RectAreaLightNode.setLTC(RectAreaLightTexturesLib.init());
    _ltcInitialized = true;
  }
}
import {
  PhysicalCamera,
  ShapedAreaLight,
  ProceduralEquirectTexture,
} from 'three-gpu-pathtracer';
import {
  WebGPUPathTracer,
  OIDNDenoiser,
  RANDOM_SOBOL,
  TRANSMISSIVE_BACKGROUND_ENVIRONMENT,
} from 'three-gpu-pathtracer/webgpu';
import { initUNetFromURL } from 'oidn-webgpu';
import {
  buildDynamicComplexConfig,
  computeProteinStageMetrics,
  COMPLEX_CONFIGS,
  CPK_COLORS,
  PRESET_DEFINITIONS,
  parsePDB,
  fromParsedComplex,
  mapLigandPoseCoords,
  buildMolecularSurfaceGeometry,
  meshChunkToBufferGeometry,
  buildChainRibbonsWithOverrides,
  buildRibbonGeometry,
  buildBallAndStickByElement,
  buildLigandGeometryByElement,
  buildLigandAtomsOnlyByElement,
  buildLigandBondsOnlyByElement,
  collectVisualBondSegments,
  extractPocketAndHBonds,
  buildStudioClipPlanes,
  clipBufferGeometryToSlab,
} from './molGeometry.js';
import {
  applyStylePresetToAppearance,
  createDefaultSceneAppearance,
  createDefaultViewOptics,
  getArtisticStyleDef,
  normalizeArtisticProfile,
  normalizeResidueKey,
  normalizeResidueOverrides,
  normalizeSceneAppearance,
  normalizeViewOptics,
  resolveArtisticGeometryBudget,
  resolveEffectiveStudioAppearance,
  resolveSurfaceQualitySpec,
} from '@kite-studio/scene';
import {
  createComponentMaterial,
  createLigandSurfaceMaterial,
  resolveStudioEnvironment,
} from './materialTextures.js';
import {
  applyFreestyleProceduralTextureToGeometry,
  applyWindPhaseToGeometry,
  buildBraidedYarnBondsGeometry,
  buildCarvedWoodSurfaceGeometry,
  buildLavaSurfaceLayers,
  buildLigandFeltGeometry,
  buildOrigamiLigandGeometries,
  buildOrigamiSurfaceGeometry,
  buildPlushAtomStitchesGeometry,
  buildSurfaceFurGeometry,
  buildSurfaceProtrusionGeometry,
  createArtisticMaterial,
  createFreestyleMaterial,
} from './artisticEffects.js';
import {
  applyWebGL2VelvetFurShader,
  createWebGL2DepthPrepassMesh,
} from './webgl2StudioShaders.js';
import {
  applyFreestylePostFxToCanvas,
  createGradientBackgroundTexture,
  hasActiveFreestylePostFx,
  loadCustomHdriTextureFromDataUrl,
  renderStudioAuxiliaryPasses,
} from './freestylePostFx.js';
import { injectPngPhysDpi } from './imageComposite.js';
import {
  decodePngDataUrl,
  inspectPngMetadata,
  resolveStudioPngExportPlan,
} from './pngExport.js';
import {
  buildStudioOverlayLayout,
  drawStudioOverlayToCanvas2D,
} from './overlayLabels.js';

export { COMPLEX_CONFIGS, PRESET_DEFINITIONS };

const MAX_CACHED_SURFACES = 2;
const MAX_CACHED_BUNDLES = 3;

const GLB_EXPORT_TEXTURE_SLOTS = Object.freeze([
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'emissiveMap',
  'aoMap',
  'clearcoatMap',
  'clearcoatRoughnessMap',
  'clearcoatNormalMap',
  'sheenColorMap',
  'sheenRoughnessMap',
  'transmissionMap',
  'thicknessMap',
  'iridescenceMap',
  'iridescenceThicknessMap',
  'anisotropyMap',
]);

/**
 * Converts a `THREE.DataTexture` into a `THREE.CanvasTexture` backed by a 2D `<canvas>`
 * or `OffscreenCanvas` so Three.js `GLTFExporter.buildMetalRoughTextureAsync()` can safely
 * composite `roughnessMap`/`metalnessMap` channels via `ctx.drawImage()`.
 *
 * @param {THREE.DataTexture} dataTex
 * @returns {THREE.CanvasTexture | null}
 */
export function createCanvasTextureFromDataTexture(dataTex) {
  const img = dataTex?.image;
  const width = Number(img?.width) || 0;
  const height = Number(img?.height) || 0;
  const raw = img?.data;
  if (!dataTex?.isDataTexture || !raw || width <= 0 || height <= 0) {
    return null;
  }

  let canvas = null;
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
  } else if (typeof OffscreenCanvas !== 'undefined') {
    canvas = new OffscreenCanvas(width, height);
  }
  if (!canvas || typeof canvas.getContext !== 'function') {
    return null;
  }

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  const expectedLen = width * height * 4;
  const clamped = new Uint8ClampedArray(expectedLen);
  if (raw.length === expectedLen) {
    clamped.set(raw);
  } else if (raw.length === width * height) {
    for (let i = 0; i < width * height; i += 1) {
      const v = raw[i];
      const off = i * 4;
      clamped[off] = v;
      clamped[off + 1] = v;
      clamped[off + 2] = v;
      clamped[off + 3] = 255;
    }
  } else {
    const n = Math.min(expectedLen, raw.length);
    for (let i = 0; i < n; i += 1) clamped[i] = raw[i];
  }

  if (typeof ImageData !== 'undefined') {
    ctx.putImageData(new ImageData(clamped, width, height), 0, 0);
  } else {
    const imgData = ctx.createImageData(width, height);
    imgData.data.set(clamped);
    ctx.putImageData(imgData, 0, 0);
  }

  const canvasTex = new THREE.CanvasTexture(canvas);
  canvasTex.name = dataTex.name || '';
  canvasTex.colorSpace = dataTex.colorSpace;
  canvasTex.wrapS = dataTex.wrapS;
  canvasTex.wrapT = dataTex.wrapT;
  canvasTex.magFilter = dataTex.magFilter;
  canvasTex.minFilter = dataTex.minFilter;
  canvasTex.flipY = Boolean(dataTex.flipY);
  canvasTex.generateMipmaps = Boolean(dataTex.generateMipmaps);
  canvasTex.channel = dataTex.channel ?? 0;
  if (dataTex.repeat) canvasTex.repeat.copy(dataTex.repeat);
  if (dataTex.offset) canvasTex.offset.copy(dataTex.offset);
  if (dataTex.center) canvasTex.center.copy(dataTex.center);
  if (Number.isFinite(dataTex.rotation)) canvasTex.rotation = dataTex.rotation;
  canvasTex.updateMatrix();
  canvasTex.needsUpdate = true;
  return canvasTex;
}

export function computeCameraBasis(cfg) {
  const forward = new THREE.Vector3(...cfg.cameraDir).normalize();
  const rawUp = new THREE.Vector3(...(cfg.cameraUp || [0, 1, 0])).normalize();
  const right = new THREE.Vector3().crossVectors(rawUp, forward).normalize();
  const up = new THREE.Vector3().crossVectors(forward, right).normalize();
  const target = new THREE.Vector3()
    .addScaledVector(up, cfg.targetUpShift || 0)
    .addScaledVector(right, cfg.targetRightShift || 0);
  const pos = target.clone().addScaledVector(forward, cfg.cameraDist);
  return { forward, right, up, target, pos };
}

export function computeBasisFromSnapshot(snapshot) {
  const posArr = Array.isArray(snapshot?.position) && snapshot.position.length >= 3
    ? snapshot.position
    : [0, 0, 50];
  const tgtArr = Array.isArray(snapshot?.target) && snapshot.target.length >= 3
    ? snapshot.target
    : [0, 0, 0];
  const upArr = Array.isArray(snapshot?.up) && snapshot.up.length >= 3
    ? snapshot.up
    : [0, 1, 0];

  const pos = new THREE.Vector3(
    Number.isFinite(posArr[0]) ? posArr[0] : 0,
    Number.isFinite(posArr[1]) ? posArr[1] : 0,
    Number.isFinite(posArr[2]) ? posArr[2] : 50
  );
  const target = new THREE.Vector3(
    Number.isFinite(tgtArr[0]) ? tgtArr[0] : 0,
    Number.isFinite(tgtArr[1]) ? tgtArr[1] : 0,
    Number.isFinite(tgtArr[2]) ? tgtArr[2] : 0
  );
  const forward = new THREE.Vector3().subVectors(pos, target);
  if (forward.lengthSq() < 1e-8) {
    forward.set(0, 0, 1);
    pos.copy(target).addScaledVector(forward, 50);
  } else {
    forward.normalize();
  }

  const rawUp = new THREE.Vector3(
    Number.isFinite(upArr[0]) ? upArr[0] : 0,
    Number.isFinite(upArr[1]) ? upArr[1] : 1,
    Number.isFinite(upArr[2]) ? upArr[2] : 0
  );
  if (rawUp.lengthSq() < 1e-8) {
    rawUp.set(0, 1, 0);
  } else {
    rawUp.normalize();
  }

  const right = new THREE.Vector3().crossVectors(rawUp, forward);
  if (right.lengthSq() < 1e-6) {
    const fallbackUp = Math.abs(forward.y) < 0.9
      ? new THREE.Vector3(0, 1, 0)
      : new THREE.Vector3(1, 0, 0);
    right.crossVectors(fallbackUp, forward);
  }
  right.normalize();
  const up = new THREE.Vector3().crossVectors(forward, right).normalize();
  return { forward, right, up, target, pos };
}

/**
 * Computes an upright ("leveled") camera `up` vector orthogonal to the current view axis
 * without altering camera position, orbit target, or view direction.
 */
export function levelUpVector(position, target, currentUp = [0, 1, 0]) {
  const pos = Array.isArray(position) ? position : [0, 0, 50];
  const tgt = Array.isArray(target) ? target : [0, 0, 0];
  const fx = (Number(pos[0]) || 0) - (Number(tgt[0]) || 0);
  const fy = (Number(pos[1]) || 0) - (Number(tgt[1]) || 0);
  const fz = (Number(pos[2]) || 0) - (Number(tgt[2]) || 0);
  const flen = Math.hypot(fx, fy, fz);
  const forward = flen > 1e-8 ? [fx / flen, fy / flen, fz / flen] : [0, 0, 1];

  const dotY = Math.abs(forward[1]);
  let refUp = dotY < 0.96 ? [0, 1, 0] : [0, 0, 1];
  if (dotY >= 0.96 && Array.isArray(currentUp) && currentUp.length >= 3) {
    const cz = Number(currentUp[2]) || 0;
    if (cz < -0.1) refUp = [0, 0, -1];
  }

  const d = refUp[0] * forward[0] + refUp[1] * forward[1] + refUp[2] * forward[2];
  let ux = refUp[0] - d * forward[0];
  let uy = refUp[1] - d * forward[1];
  let uz = refUp[2] - d * forward[2];
  let ulen = Math.hypot(ux, uy, uz);
  if (ulen < 1e-6) {
    ux = 1 - forward[0] * forward[0];
    uy = -forward[0] * forward[1];
    uz = -forward[0] * forward[2];
    ulen = Math.hypot(ux, uy, uz) || 1;
  }
  return [ux / ulen, uy / ulen, uz / ulen];
}

/**
 * Computes camera DOF `focusDistance` in Å, keeping a pinned 3D world focus point locked
 * across pan/rotate or tracking the orbit target when `focusWorldPoint` is null.
 */
export function computeDofFocusDistance(cameraPos, targetPos, focusWorldPoint = null) {
  const cx = Number(cameraPos?.[0]) || 0;
  const cy = Number(cameraPos?.[1]) || 0;
  const cz = Number(cameraPos?.[2]) || 0;
  const tx = Number(targetPos?.[0]) || 0;
  const ty = Number(targetPos?.[1]) || 0;
  const tz = Number(targetPos?.[2]) || 0;
  const dx = tx - cx;
  const dy = ty - cy;
  const dz = tz - cz;
  const targetDist = Math.hypot(dx, dy, dz);
  if (Array.isArray(focusWorldPoint) && focusWorldPoint.length >= 3 && targetDist > 1e-6) {
    const inv = 1 / targetDist;
    const vx = dx * inv;
    const vy = dy * inv;
    const vz = dz * inv;
    const px = (Number(focusWorldPoint[0]) || 0) - cx;
    const py = (Number(focusWorldPoint[1]) || 0) - cy;
    const pz = (Number(focusWorldPoint[2]) || 0) - cz;
    const proj = px * vx + py * vy + pz * vz;
    return Math.max(1.0, proj);
  }
  return Math.max(1.0, targetDist);
}

const STUDIO_FOG_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPosition;
uniform mat4 uModelMatrix;
uniform mat4 uViewMatrix;
uniform mat4 uProjMatrix;
out vec3 vWorldPos;
void main() {
  vec4 wp = uModelMatrix * vec4(aPosition, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = uProjMatrix * uViewMatrix * wp;
}`;

const STUDIO_FOG_FS = `#version 300 es
precision highp float;
in vec3 vWorldPos;
uniform vec3 uCamPos;
uniform vec3 uCamFwd;
uniform float uFocusDepth;
uniform float uClearHalfWidth;
uniform float uNearDepth;
uniform float uFarDepth;
uniform float uFrontIntensity;
uniform float uBackIntensity;
uniform int uSlabEnabled;
uniform float uSlabNear;
uniform float uSlabFar;
uniform int uApplyAtomSlice;
uniform int uClipPlaneCount;
uniform vec4 uClipPlanes[4];
uniform int uHasInvertedSlab;
uniform vec4 uInvSlabNeg;
uniform vec4 uInvSlabPos;
uniform int uSphereMode;
uniform vec4 uSphere;
uniform vec3 uFogColor;
uniform float uMeshOpacity;
out vec4 fragColor;
void main() {
  float eyeDepth = dot(vWorldPos - uCamPos, uCamFwd);
  if (eyeDepth <= 0.1) discard;
  if (uSlabEnabled == 1) {
    if (eyeDepth < uSlabNear - 1e-3 || eyeDepth > uSlabFar + 1e-3) discard;
  }
  if (uApplyAtomSlice == 1) {
    for (int i = 0; i < 4; i++) {
      if (i >= uClipPlaneCount) break;
      if (dot(vWorldPos, uClipPlanes[i].xyz) + uClipPlanes[i].w < -1e-4) discard;
    }
    if (uHasInvertedSlab == 1) {
      float dNeg = dot(vWorldPos, uInvSlabNeg.xyz) + uInvSlabNeg.w;
      float dPos = dot(vWorldPos, uInvSlabPos.xyz) + uInvSlabPos.w;
      if (dNeg < -1e-4 && dPos < -1e-4) discard;
    }
    if (uSphereMode == 1) {
      if (distance(vWorldPos, uSphere.xyz) < uSphere.w) discard;
    } else if (uSphereMode == 2) {
      if (distance(vWorldPos, uSphere.xyz) > uSphere.w) discard;
    }
  }
  float frontStart = uFocusDepth - uClearHalfWidth;
  float backStart = uFocusDepth + uClearHalfWidth;
  float alpha = 0.0;
  if (eyeDepth < frontStart) {
    if (uFrontIntensity > 0.0) {
      float span = max(0.5, frontStart - uNearDepth);
      float t = clamp((frontStart - eyeDepth) / span, 0.0, 1.0);
      alpha = uFrontIntensity * t * t * (3.0 - 2.0 * t);
    }
  } else if (eyeDepth > backStart) {
    if (uBackIntensity > 0.0) {
      float span = max(0.5, uFarDepth - backStart);
      float t = clamp((eyeDepth - backStart) / span, 0.0, 1.0);
      alpha = uBackIntensity * t * t * (3.0 - 2.0 * t);
    }
  }
  float a = clamp(alpha * uMeshOpacity, 0.0, 1.0);
  fragColor = vec4(uFogColor * a, a);
}`;

function computeWebGLFogProjectionMatrix(camera, outMat) {
  if (camera.isOrthographicCamera) {
    const zoom = camera.zoom || 1;
    const dx = (camera.right - camera.left) / (2 * zoom);
    const dy = (camera.top - camera.bottom) / (2 * zoom);
    const cx = (camera.right + camera.left) / 2;
    const cy = (camera.top + camera.bottom) / 2;
    return outMat.makeOrthographic(
      cx - dx,
      cx + dx,
      cy + dy,
      cy - dy,
      camera.near,
      camera.far,
      THREE.WebGLCoordinateSystem,
      false
    );
  }
  const near = camera.near;
  const fovRad = THREE.MathUtils.degToRad(camera.fov);
  const top = (near * Math.tan(0.5 * fovRad)) / (camera.zoom || 1);
  const height = 2 * top;
  const width = (camera.aspect || 1) * height;
  const left = -0.5 * width;
  return outMat.makePerspective(
    left,
    left + width,
    top,
    top - height,
    near,
    camera.far,
    THREE.WebGLCoordinateSystem,
    false
  );
}

function compileFogShaderProgram(gl, vsSrc, fsSrc) {
  const compile = (type, src) => {
    const sh = gl.createShader(type);
    if (!sh) return null;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(sh) || 'compile error';
      gl.deleteShader(sh);
      throw new Error(`Studio fog shader error: ${log}`);
    }
    return sh;
  };
  const vs = compile(gl.VERTEX_SHADER, vsSrc);
  const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
  const program = gl.createProgram();
  if (!vs || !fs || !program) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    if (program) gl.deleteProgram(program);
    throw new Error('Failed to allocate Studio fog shader program');
  }
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) || 'link error';
    gl.deleteProgram(program);
    throw new Error(`Studio fog program link error: ${log}`);
  }
  return program;
}

function extractFogPositionsArray(posAttr) {
  if (
    posAttr.array instanceof Float32Array &&
    !posAttr.isInterleavedBufferAttribute &&
    posAttr.itemSize === 3
  ) {
    return posAttr.array;
  }
  const out = new Float32Array(posAttr.count * 3);
  for (let i = 0; i < posAttr.count; i++) {
    out[i * 3] = posAttr.getX(i);
    out[i * 3 + 1] = posAttr.getY(i);
    out[i * 3 + 2] = posAttr.getZ(i);
  }
  return out;
}

export function createStudioHDRI(style = 'warm-studio', basis) {
  const tex = new ProceduralEquirectTexture(512, 256);
  const wDir = new THREE.Vector3();
  const keyDir = new THREE.Vector3(0.58, 0.50, 0.64).normalize();
  const rimDir = new THREE.Vector3(-0.46, 0.28, -0.84).normalize();
  const fillDir = new THREE.Vector3(-0.68, -0.18, 0.71).normalize();

  tex.generationCallback = (polar, _uv, _coord, color) => {
    wDir.setFromSpherical(polar);
    const sx = wDir.dot(basis.right);
    const sy = wDir.dot(basis.up);
    const sz = wDir.dot(basis.forward);

    const kDot = Math.max(0, sx * keyDir.x + sy * keyDir.y + sz * keyDir.z);
    const rDot = Math.max(0, sx * rimDir.x + sy * rimDir.y + sz * rimDir.z);
    const fDot = Math.max(0, sx * fillDir.x + sy * fillDir.y + sz * fillDir.z);

    if (style === 'sculpted-studio') {
      // Sculpted sculptural-clay HDRI: restrained lower hemisphere + soft upper dome so
      // deep binding pockets fall into rich natural GI Ambient Occlusion, paired with warm
      // rim/backlight energy that ignites subsurface scattering along thin pocket edges.
      const base = 0.16 + 0.24 * Math.max(0, sy + 0.15);
      let r = base * 1.02, g = base * 1.00, b = base * 0.98;
      if (sy > 0.72) {
        const s = Math.pow((sy - 0.72) / 0.28, 1.6) * 1.6;
        r += s * 1.02; g += s * 1.00; b += s * 0.97;
      }
      if (kDot > 0.84) {
        const s = Math.pow((kDot - 0.84) / 0.16, 2.2) * 5.8;
        r += s * 1.05; g += s * 1.00; b += s * 0.93;
      }
      if (rDot > 0.72) {
        const s = Math.pow((rDot - 0.72) / 0.28, 1.9) * 5.2;
        r += s * 1.18; g += s * 0.96; b += s * 0.78;
      }
      if (fDot > 0.80) {
        const s = Math.pow((fDot - 0.80) / 0.20, 2.0) * 1.2;
        r += s * 0.90; g += s * 0.96; b += s * 1.08;
      }
      color.setRGB(r, g, b);
    } else if (style === 'flat-color') {
      // Uniform pure-white neutral dome for distortion-free quantitative color reading
      color.setRGB(1.06, 1.06, 1.06);
    } else if (style === 'soft-depth') {
      // Pure neutral white directional studio dome (r == g == b, zero tint shift)
      const base = 0.58 + 0.26 * Math.max(0, sy + 0.10);
      let lum = base;
      if (sy > 0.70) {
        lum += Math.pow((sy - 0.70) / 0.30, 1.5) * 1.9;
      }
      if (kDot > 0.78) {
        lum += Math.pow((kDot - 0.78) / 0.22, 2.0) * 3.4;
      }
      if (rDot > 0.74) {
        lum += Math.pow((rDot - 0.74) / 0.26, 2.0) * 1.6;
      }
      if (fDot > 0.78) {
        lum += Math.pow((fDot - 0.78) / 0.22, 2.0) * 1.2;
      }
      color.setRGB(lum, lum, lum);
    } else if (style === 'light-lab') {
      const base = 0.78 + 0.24 * Math.max(0, sy);
      let r = base * 0.99, g = base * 0.995, b = base * 1.015;
      if (sy > 0.68) {
        const s = Math.pow((sy - 0.68) / 0.32, 1.4) * 2.4;
        r += s; g += s; b += s;
      }
      if (kDot > 0.76) {
        const s = Math.pow((kDot - 0.76) / 0.24, 1.9) * 2.8;
        r += s * 1.03; g += s * 1.00; b += s * 0.96;
      }
      if (rDot > 0.74) {
        const s = Math.pow((rDot - 0.74) / 0.26, 2.0) * 3.4;
        r += s * 0.92; g += s * 1.05; b += s * 1.02;
      }
      if (fDot > 0.78) {
        const s = Math.pow((fDot - 0.78) / 0.22, 2.0) * 1.4;
        r += s * 0.94; g += s * 0.98; b += s * 1.06;
      }
      color.setRGB(r, g, b);
    } else if (style === 'dark-jewel') {
      const bg = 0.08 + 0.09 * Math.max(0, sy + 0.35);
      let r = bg * 0.88, g = bg * 0.96, b = bg * 1.18;
      if (sy > 0.76) {
        const s = Math.pow((sy - 0.76) / 0.24, 1.3) * 5.8;
        r += s * 0.96; g += s * 0.99; b += s * 1.06;
      }
      if (rDot > 0.68) {
        const s = Math.pow((rDot - 0.68) / 0.32, 2.0) * 8.5;
        r += s * 0.90; g += s * 1.02; b += s * 1.25;
      }
      if (kDot > 0.78) {
        const s = Math.pow((kDot - 0.78) / 0.22, 1.8) * 6.8;
        r += s * 1.06; g += s * 0.99; b += s * 0.92;
      }
      if (fDot > 0.78) {
        const s = Math.pow((fDot - 0.78) / 0.22, 2.0) * 3.2;
        r += s * 0.85; g += s * 0.96; b += s * 1.15;
      }
      color.setRGB(r, g, b);
    } else {
      const bg = 0.22 + 0.18 * Math.max(0, sy + 0.25);
      let r = bg * 1.04, g = bg * 1.01, b = bg * 0.98;
      if (sy > 0.68) {
        const s = Math.pow((sy - 0.68) / 0.32, 1.4) * 4.0;
        r += s * 1.02; g += s * 0.99; b += s * 0.95;
      }
      if (rDot > 0.66) {
        const s = Math.pow((rDot - 0.66) / 0.34, 1.8) * 10.5;
        r += s * 1.28; g += s * 0.82; b += s * 0.52;
      }
      if (kDot > 0.76) {
        const s = Math.pow((kDot - 0.76) / 0.24, 1.8) * 5.2;
        r += s * 0.98; g += s * 1.00; b += s * 1.06;
      }
      if (fDot > 0.76) {
        const s = Math.pow((fDot - 0.76) / 0.24, 2.0) * 2.4;
        r += s * 0.92; g += s * 0.98; b += s * 1.10;
      }
      color.setRGB(r, g, b);
    }
  };
  tex.update();
  return tex;
}

export function makeMaterialSet(preset) {
  if (preset === 'waxy-sss') {
    const surface = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0xffe4d6),
      roughness: 0.30,
      metalness: 0.0,
      ior: 1.38,
      transmission: 1.0,
      thickness: 6.5,
      attenuationDistance: 1.85,
      attenuationColor: new THREE.Color(0xd64530),
      clearcoat: 0.34,
      clearcoatRoughness: 0.18,
    });
    surface.scatterStrength = 0.90;
    surface.multiscatterColor = new THREE.Color(0xffb599);
    surface.scatterAnisotropy = 0.36;

    const cartoonA = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0xdde6f0),
      roughness: 0.34,
      metalness: 0.0,
      clearcoat: 0.30,
      clearcoatRoughness: 0.20,
    });
    const cartoonB = cartoonA;

    const ligandMat = (elem) => {
      const palette = {
        C: 0xe2ad44,
        N: 0x3b82f6,
        O: 0xe11d48,
        S: 0xfacc15,
      };
      return new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(palette[elem] ?? 0xe2ad44),
        metalness: 0.96,
        roughness: 0.16,
        clearcoat: 0.38,
        clearcoatRoughness: 0.10,
      });
    };

    const pocketMat = (elem) => new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(elem === 'C' ? 0xd8e0ea : (CPK_COLORS[elem] ?? 0x94a3b8)),
      roughness: 0.30,
      metalness: 0.12,
      clearcoat: 0.20,
    });

    const hbondMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0x38bdf8),
      emissive: new THREE.Color(0x38bdf8),
      emissiveIntensity: 1.8,
      roughness: 0.25,
    });

    return {
      hdri: 'warm-studio',
      bgColor: 0x161b23,
      envIntensity: 0.92,
      showSurface: true,
      surfaceShadow: true,
      showCartoonA: true,
      showCartoonB: false,
      fStop: 10.0,
      toneMapping: THREE.ACESFilmicToneMapping,
      exposure: 0.98,
      surface, cartoonA, cartoonB, ligandMat, pocketMat, hbondMat,
      lights: [
        { studioPos: [28, 32, 30], color: 0xfff8f0, intensity: 4.8, w: 20, h: 20 },
        { studioPos: [-22, 14, -36], color: 0xff8a47, intensity: 15.0, w: 26, h: 26 },
        { studioPos: [-24, -12, 26], color: 0xcfe4ff, intensity: 2.2, w: 20, h: 20 },
      ],
    };
  }

  if (preset === 'frosted-glass') {
    const surface = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0xf0f9ff),
      roughness: 0.12,
      metalness: 0.0,
      ior: 1.24,
      transmission: 0.98,
      thickness: 3.5,
      attenuationDistance: 10.0,
      attenuationColor: new THREE.Color(0x7dd3fc),
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
    });

    const cartoonA = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0xcbd5e1),
      roughness: 0.24,
      metalness: 0.80,
      clearcoat: 0.42,
      clearcoatRoughness: 0.14,
    });
    const cartoonB = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0x8ea3b8),
      roughness: 0.26,
      metalness: 0.72,
    });

    const ligandMat = (elem) => {
      const palette = {
        C: 0xf2b086,
        N: 0x60a5fa,
        O: 0xf43f5e,
        S: 0xfacc15,
      };
      return new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(palette[elem] ?? 0xf2b086),
        metalness: 0.98,
        roughness: 0.09,
        clearcoat: 0.55,
        clearcoatRoughness: 0.05,
      });
    };

    const pocketMat = (elem) => new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(elem === 'C' ? 0xb8c5d6 : (CPK_COLORS[elem] ?? 0x94a3b8)),
      metalness: 0.78,
      roughness: 0.20,
    });

    const hbondMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0x7dd3fc),
      emissive: new THREE.Color(0x38bdf8),
      emissiveIntensity: 2.6,
      roughness: 0.2,
    });

    return {
      hdri: 'dark-jewel',
      bgColor: 0x101824,
      envIntensity: 1.18,
      showSurface: true,
      surfaceShadow: false,
      showCartoonA: true,
      showCartoonB: true,
      fStop: 12.0,
      toneMapping: THREE.ACESFilmicToneMapping,
      exposure: 1.08,
      surface, cartoonA, cartoonB, ligandMat, pocketMat, hbondMat,
      lights: [
        { studioPos: [28, 32, 28], color: 0xeef7ff, intensity: 8.0, w: 20, h: 20 },
        { studioPos: [-26, 16, -34], color: 0x7dd3fc, intensity: 12.0, w: 26, h: 26 },
        { studioPos: [-16, -24, 24], color: 0xffd2b3, intensity: 4.5, w: 20, h: 20 },
      ],
    };
  }

  if (preset === 'jade-sss') {
    const surface = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0xd2ffee),
      roughness: 0.16,
      metalness: 0.0,
      ior: 1.46,
      transmission: 1.0,
      thickness: 6.0,
      attenuationDistance: 2.0,
      attenuationColor: new THREE.Color(0x056b49),
      clearcoat: 0.85,
      clearcoatRoughness: 0.05,
    });
    surface.scatterStrength = 0.84;
    surface.multiscatterColor = new THREE.Color(0x5eead4);
    surface.scatterAnisotropy = 0.26;

    const cartoonA = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0x8fa1b5),
      roughness: 0.26,
      metalness: 0.52,
      clearcoat: 0.45,
      clearcoatRoughness: 0.12,
    });
    const cartoonB = cartoonA;

    const ligandMat = (elem) => {
      const palette = {
        C: 0xd07742,
        N: 0x1d4ed8,
        O: 0xc81e1e,
        S: 0xd97706,
      };
      return new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(palette[elem] ?? 0xd07742),
        metalness: 0.96,
        roughness: 0.15,
        clearcoat: 0.42,
        clearcoatRoughness: 0.08,
      });
    };

    const pocketMat = (elem) => new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(elem === 'C' ? 0xb6c4d4 : (CPK_COLORS[elem] ?? 0x94a3b8)),
      metalness: elem === 'C' ? 0.65 : 0.25,
      roughness: 0.24,
    });

    const hbondMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0x0284c7),
      emissive: new THREE.Color(0x0ea5e9),
      emissiveIntensity: 0.9,
      roughness: 0.3,
    });

    return {
      hdri: 'light-lab',
      bgColor: 0xf1f4f8,
      envIntensity: 0.98,
      showSurface: true,
      surfaceShadow: true,
      showCartoonA: true,
      showCartoonB: false,
      fStop: 14.0,
      toneMapping: THREE.ACESFilmicToneMapping,
      exposure: 0.98,
      surface, cartoonA, cartoonB, ligandMat, pocketMat, hbondMat,
      lights: [
        { studioPos: [24, 32, 30], color: 0xffffff, intensity: 5.2, w: 22, h: 22 },
        { studioPos: [-24, 16, -34], color: 0xa7f3d0, intensity: 11.5, w: 26, h: 26 },
      ],
    };
  }

  if (preset === 'chimerax-porcelain') {
    const surface = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0xeef3f8),
      roughness: 0.48,
      metalness: 0.0,
      ior: 1.0,
      transmission: 0.80,
      thickness: 0.0,
      transparent: true,
      opacity: 0.24,
    });

    const cartoonA = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0x4e8aa6),
      roughness: 0.44,
      metalness: 0.0,
      clearcoat: 0.14,
      clearcoatRoughness: 0.32,
    });
    const cartoonB = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0xd49b6a),
      roughness: 0.44,
      metalness: 0.0,
      clearcoat: 0.14,
      clearcoatRoughness: 0.32,
    });

    const ligandMat = (elem) => {
      const palette = {
        C: 0x0ea56c,
        N: 0x2563eb,
        O: 0xdc2626,
        S: 0xd97706,
      };
      return new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(palette[elem] ?? 0x0ea56c),
        roughness: 0.26,
        metalness: 0.08,
        clearcoat: 0.38,
        clearcoatRoughness: 0.18,
      });
    };

    const pocketMat = (elem) => new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(elem === 'C' ? 0xb4c2d0 : (CPK_COLORS[elem] ?? 0x64748b)),
      roughness: 0.38,
      metalness: 0.0,
    });

    const hbondMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0x0284c7),
      roughness: 0.32,
    });

    return {
      hdri: 'light-lab',
      bgColor: 0xf8fafc,
      envIntensity: 1.08,
      showSurface: true,
      surfaceShadow: false,
      showCartoonA: true,
      showCartoonB: true,
      fStop: 32.0,
      toneMapping: THREE.NeutralToneMapping,
      exposure: 1.02,
      surface, cartoonA, cartoonB, ligandMat, pocketMat, hbondMat,
      lights: [
        { studioPos: [26, 34, 32], color: 0xffffff, intensity: 5.5, w: 28, h: 28 },
        { studioPos: [-28, 16, 22], color: 0xf0f6ff, intensity: 3.2, w: 24, h: 24 },
      ],
    };
  }

  // Preset 5: 'gold-obsidian'
  const surface = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0x2c3340),
    roughness: 0.24,
    metalness: 0.88,
    clearcoat: 0.72,
    clearcoatRoughness: 0.10,
  });

  const cartoonA = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0xe5b454),
    roughness: 0.19,
    metalness: 0.96,
    clearcoat: 0.35,
    clearcoatRoughness: 0.12,
  });
  const cartoonB = surface;

  const ligandMat = (elem) => {
    if (elem === 'C') {
      return new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(0xfff0f4),
        roughness: 0.05,
        metalness: 0.0,
        ior: 1.65,
        transmission: 0.96,
        thickness: 2.0,
        attenuationDistance: 1.8,
        attenuationColor: new THREE.Color(0xf43f5e),
        dispersion: 0.06,
        clearcoat: 1.0,
        clearcoatRoughness: 0.02,
      });
    }
    return new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(elem === 'N' ? 0x38bdf8 : (elem === 'O' ? 0xfb7185 : 0xfde047)),
      metalness: 0.95,
      roughness: 0.12,
      clearcoat: 0.6,
    });
  };

  const pocketMat = (elem) => new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(elem === 'C' ? 0xe6c47e : (CPK_COLORS[elem] ?? 0x94a3b8)),
    metalness: 0.92,
    roughness: 0.20,
  });

  const hbondMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xfde68a),
    emissive: new THREE.Color(0xfbbf24),
    emissiveIntensity: 2.8,
    roughness: 0.2,
  });

  return {
    hdri: 'dark-jewel',
    bgColor: 0x0c1118,
    envIntensity: 1.20,
    showSurface: true,
    surfaceShadow: true,
    showCartoonA: true,
    showCartoonB: false,
    fStop: 9.0,
    toneMapping: THREE.ACESFilmicToneMapping,
    exposure: 1.10,
    surface, cartoonA, cartoonB, ligandMat, pocketMat, hbondMat,
    lights: [
      { studioPos: [26, 30, 30], color: 0xfff3de, intensity: 8.5, w: 20, h: 20 },
      { studioPos: [-26, 16, -34], color: 0xffc078, intensity: 12.5, w: 26, h: 26 },
      { studioPos: [-20, -22, 26], color: 0x93c5fd, intensity: 5.0, w: 22, h: 22 },
    ],
  };
}

function countSceneTriangles(root) {
  let tris = 0;
  root.traverse((obj) => {
    if (obj.isMesh && obj.visible && obj.geometry && !obj.userData?.kiteInternalDepthPrepass) {
      const g = obj.geometry;
      tris += g.index ? g.index.count / 3 : g.attributes.position.count / 3;
    }
  });
  return Math.round(tris);
}

function disposeGeometryMap(map) {
  if (!map) return;
  for (const geo of map.values()) {
    if (geo.boundsTree) geo.boundsTree = null;
    geo.dispose();
  }
}

/**
 * Detects phone / tablet browsers so Studio Render avoids desktop WebGPU Path Tracing,
 * Intel OIDN UNet VRAM spikes, multi-pass GTAO/HalfFloat FBOs, and 3rd WebGL contexts
 * that trigger iOS Safari WebKit Jetsam OOM or Android mobile GPU watchdog crashes.
 */
export function detectMobileStudioProfile(env = globalThis) {
  const nav = env?.navigator || {};
  const ua = String(nav.userAgent || '');
  const maxTouch = Number(nav.maxTouchPoints || 0);
  const coarsePointer = Boolean(
    typeof env?.matchMedia === 'function' && env.matchMedia('(pointer: coarse)')?.matches
  );
  const innerW = Number(env?.innerWidth || env?.screen?.width || 0);
  const innerH = Number(env?.innerHeight || env?.screen?.height || 0);
  const minDim = innerW > 0 && innerH > 0 ? Math.min(innerW, innerH) : 0;

  const isPhoneUa =
    /iPhone|iPod|Windows Phone|BlackBerry|IEMobile|Opera Mini/i.test(ua) ||
    (/Android/i.test(ua) && /Mobile/i.test(ua));
  const isTabletUa =
    !isPhoneUa &&
    (/iPad|Tablet|PlayBook|Silk/i.test(ua) ||
      (/Macintosh/i.test(ua) && maxTouch > 1) ||
      (/Android/i.test(ua) && !/Mobile/i.test(ua)));

  const isPhone = isPhoneUa || (!isTabletUa && coarsePointer && minDim > 0 && minDim <= 560);
  const isTablet = !isPhone && isTabletUa;

  if (isPhone) {
    return {
      tier: 'phone',
      isMobile: true,
      preferMobileSafeWebGL2: true,
      disableComposer: true,
      disableFogOverlayContext: true,
      disableShadowMap: false,
      shadowMapSize: 512,
      maxPixelRatio: 1.5,
      antialias: true,
      powerPreference: 'default',
      reason:
        'Mobile Safe Mode (WebGL2 PBR): bypassed desktop WebGPU Path Tracer & OIDN to prevent mobile GPU/memory crashes.',
    };
  }
  if (isTablet) {
    return {
      tier: 'tablet',
      isMobile: true,
      preferMobileSafeWebGL2: true,
      disableComposer: true,
      disableFogOverlayContext: true,
      disableShadowMap: false,
      shadowMapSize: 1024,
      maxPixelRatio: 1.5,
      antialias: true,
      powerPreference: 'default',
      reason:
        'Tablet Safe Mode (WebGL2 Studio PBR): bypassed desktop WebGPU Path Tracer & OIDN for stable tablet memory; pass ?studioBackend=webgpu to override.',
    };
  }
  return {
    tier: 'desktop',
    isMobile: false,
    preferMobileSafeWebGL2: false,
    disableComposer: false,
    disableFogOverlayContext: false,
    disableShadowMap: false,
    shadowMapSize: 2048,
    maxPixelRatio: 2,
    antialias: true,
    powerPreference: 'high-performance',
    reason: null,
  };
}

export class StudioEngine {
  constructor() {
    this.canvas = null;
    this._mobileProfile = detectMobileStudioProfile();
    this._onCanvasReplaced = null;
    this.renderer = null;
    this.renderBackend = 'webgpu';
    this.fallbackReason = null;
    this.pathTracer = null;
    this.denoiser = null;
    this.scene = null;
    this.camera = null;
    this.controls = null;
    this._pmremGenerator = null;
    this._activeEnvPMREM = null;
    this._webglNeedsRender = false;
    this._webglComposer = null;
    this._webglRenderPass = null;
    this._webglGtaoPass = null;
    this._webglBloomPass = null;
    this._webglOutputPass = null;
    this._webglComposerMods = null;
    this._webglComposerSize = { w: 0, h: 0, pr: 1 };
    this._isSoftwareWebGL2 = false;
    this._isLegacyWebGL2 = false;
    this._webglHasHalfFloatFbo = false;
    this._webglStudioEffectsState = {
      sss: true,
      velvetFur: true,
      thinFilmGlass: true,
      gtaoEnabled: false,
      bloomEnabled: false,
      depthPrepassCount: 0,
    };
    this._logicalWidth = 0;
    this._logicalHeight = 0;
    this._onContextLost = null;
    this._onContextRestored = null;

    this.complexKey = '2HYY';
    this.presetKey = 'active-scene';
    this.sceneAppearance = createDefaultSceneAppearance();
    this.maxSamples = 96;
    this.useOidn = true;

    this.cachedBundles = new Map();
    this.activeSceneGroup = null;
    this.activeLigandGroup = null;
    this.activeLights = [];
    this.activeEnvTex = null;
    this.activeMatSet = null;
    this.activeBasis = null;
    this._lastEnvBasisForward = null;
    this._lastEnvBasisUp = null;
    this.lightsPinnedToWorld = false;
    this.trackOrbitCenterFocus = true;
    this.focusWorldPoint = null;

    this._labelLayerEl = null;
    this._labelSvgEl = null;
    this._labelChipEls = [];
    this._onLabelOffsetChange = null;
    this._labelDragState = null;
    this._overlayLabels = {
      residueLabels: [],
      measurements: [],
      labelOffsets: {},
      style: 'halo',
      fontSize: 12,
      color: '#16202e',
      visible: true,
    };

    this.stage = 'init';
    this.complete = false;
    this.latestSamples = null;
    this.triangles = 0;
    this.geometryBuildMs = 0;
    this.bvhInitMs = 0;
    this.renderStartMs = 0;
    this.renderCompletedMs = null;
    this.oidnProgress = 0;
    this.oidnComplete = false;
    this.oidnError = null;

    this.poseInfo = null;
    this.surfaceMetrics = null;
    this._surfaceProvider = null;
    this._activeCenteredLigandCoords = null;
    this._activeLigandId = null;
    this._activeHasExternalTopology = false;
    this._activePoseMeta = null;
    this._poseOpEpoch = 0;
    this.deviceLostCount = 0;
    this.lastDeviceLostReason = null;
    this.lastDeviceLostAt = null;
    this.recoveryCount = 0;
    this.lastRecoveryMs = null;
    this.lastRecoveredAt = null;
    this.lastGpuError = null;
    this.gpuDiagnostics = null;
    this._deviceLost = false;
    this._rendererEpoch = 0;
    this._recoveringPromise = null;
    this._expectedDeviceDestroys = new WeakSet();
    this._activeRenderWaiters = new Set();
    this._initParams = null;

    this._rafId = null;
    this._lastRafTickAt = 0;
    this._inRenderStep = false;
    this._fixedSize = false;
    this._onUpdate = null;
    this._onError = null;
    this._sceneBusy = false;
    this._sceneChain = Promise.resolve();
    this._pendingPose = null;
    this._poseDrainPromise = null;
    this._pendingAppearance = null;
    this._appearanceDrainPromise = null;
    this._suppressControlsChange = false;
    this._renderTickCount = 0;
    this._needsPresentFrame = false;
    this._exportingHighRes = false;
    this._modelTransformMatrix = new THREE.Matrix4();
    this._modelTransformEulerDeg = [0, 0, 0];
    this._modelTransformOffset = [0, 0, 0];
    this._pointerDragging = false;
    this._wheelActive = false;
    this._wheelSettleTimer = null;
    this._pendingCameraSettle = false;
    this._needsDragRasterRender = false;
    this._webgpuRasterSupported = true;
    this._cameraEpoch = 0;
    this._ptRenderEpoch = 0;
    this._levelAnim = null;
    this._disposed = false;

    this._perspCamera = null;
    this._orthoCamera = null;
    this._fogOverlayCanvas = null;
    this._fogGl = null;
    this._fogGlState = null;
    this._fogGlUnavailable = false;
    this._fogProjMat = new THREE.Matrix4();
    this._userManuallyOrbited = false;
    this._preRevealCameraSnapshot = null;
    this._lastPocketOcclusion = null;
    this._customHdriTex = null;
    this._customHdriKey = null;
    this._gradientBgTex = null;
    this._cameraLocked = false;
    this._cameraRollDeg = 0;
    this._freestylePostFx = null;
    this._oidnBeforeDataUrl = null;
    this._oidnCompareMode = 'after';
    this._oidnSplitPos = 0.5;
    this._postFxBloomCanvas = null;
    this._postFxVignetteEl = null;
    this._oidnCompareEl = null;
    this._oidnCompareImg = null;
    this._oidnCompareDivider = null;
    this._onFogContextLost = null;
    this._onFogContextRestored = null;
    this._clippedMeshClones = [];
    this._artisticGeometries = [];
    this._artisticWindGeometries = [];
    this._artisticStats = {
      active: false,
      mode: 'scientific',
      styleId: null,
      styleName: null,
      strandCount: 0,
      bondCount: 0,
      requestedQuality: null,
      appliedQuality: null,
      budgetNotice: null,
      windEnabled: false,
      windPhaseSec: 0,
    };
    this._sliceRebuildTimer = null;
    this._lastViewForward = null;
    this._onViewOpticsSync = null;
  }

  async init({
    canvas,
    labelLayer = null,
    weightsBaseUrl = './weights',
    useOidn = true,
    maxSamples = 96,
    width = 0,
    height = 0,
    dynamicLowRes = true,
    adaptiveBudgetTargetMs = 18,
    preferWebGL = false,
    forceWebGPU = false,
    mobileProfile = null,
    webglRendererFactory = null,
    onCanvasReplaced = null,
    onUpdate,
    onError,
    onViewOpticsSync = null,
    onLabelOffsetChange = null,
  }) {
    ensureRectAreaLightLtc();
    this.canvas = canvas;
    this._labelLayerEl = labelLayer || null;
    this._labelSvgEl = null;
    this._labelChipEls = [];
    this._mobileProfile = mobileProfile || detectMobileStudioProfile();
    this._onCanvasReplaced = typeof onCanvasReplaced === 'function' ? onCanvasReplaced : null;
    this.useOidn = useOidn;
    this.maxSamples = maxSamples;
    this._onUpdate = onUpdate || null;
    this._onError = onError || null;
    this._onViewOpticsSync = typeof onViewOpticsSync === 'function' ? onViewOpticsSync : null;
    if (typeof onLabelOffsetChange === 'function') {
      this._onLabelOffsetChange = onLabelOffsetChange;
    }
    this._initParams = {
      weightsBaseUrl,
      useOidn,
      maxSamples,
      dynamicLowRes,
      adaptiveBudgetTargetMs,
      preferWebGL,
      forceWebGPU,
      mobileProfile: this._mobileProfile,
      webglRendererFactory,
      onCanvasReplaced: this._onCanvasReplaced,
    };

    const rect = canvas.getBoundingClientRect?.() || {};
    const w = width || Math.max(320, Math.round(rect.width || globalThis.innerWidth || 960));
    const h = height || Math.max(240, Math.round(rect.height || globalThis.innerHeight || 640));
    this._fixedSize = Boolean(width && height);
    this._logicalWidth = w;
    this._logicalHeight = h;
    canvas.width = w;
    canvas.height = h;
    if (this._fixedSize && canvas.style) {
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
    }

    let fallbackReason = null;
    let triedWebgpuOnCanvas = false;
    this._rendererEpoch += 1;
    const initEpoch = this._rendererEpoch;
    if (preferWebGL) {
      fallbackReason = 'Forced WebGL2 PBR studio backend via studioBackend=webgl2.';
    } else if (!forceWebGPU && this._mobileProfile?.preferMobileSafeWebGL2) {
      fallbackReason = this._mobileProfile.reason || 'Mobile Safe Mode (WebGL2 PBR).';
    } else {
      triedWebgpuOnCanvas = true;
      fallbackReason = await this._initWebgpuRendererCore({ canvas: this.canvas, w, h, epoch: initEpoch });
    }

    if (fallbackReason || !this.renderer) {
      if (triedWebgpuOnCanvas) {
        this._replaceCanvasForBackendSwitch(w, h);
      }
      await this._initWebGL2Fallback({
        canvas: this.canvas,
        w,
        h,
        fallbackReason,
        webglRendererFactory,
      });
    }

    this.scene = new THREE.Scene();
    const initVo = normalizeViewOptics(this.sceneAppearance?.viewOptics);
    this._perspCamera = new PhysicalCamera(initVo.fovDeg, w / h, 0.2, 500);
    this._perspCamera.apertureBlades = 7;
    const initHalfH = initVo.orthoScale * 0.5;
    const initAspect = w / Math.max(1, h);
    this._orthoCamera = new THREE.OrthographicCamera(
      -initHalfH * initAspect,
      initHalfH * initAspect,
      initHalfH,
      -initHalfH,
      0.2,
      500
    );
    this.camera = initVo.projection === 'orthographic' ? this._orthoCamera : this._perspCamera;

    if (
      !this._mobileProfile?.disableFogOverlayContext &&
      typeof document !== 'undefined' &&
      typeof document.createElement === 'function' &&
      this.canvas?.parentElement
    ) {
      const fogCanvas = document.createElement('canvas');
      fogCanvas.className = 'kite-studio-fog-overlay';
      Object.assign(fogCanvas.style, {
        position: 'absolute',
        inset: '0',
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        zIndex: '2',
        opacity: '0',
      });
      if (this._labelLayerEl && this._labelLayerEl.parentElement === this.canvas.parentElement) {
        this.canvas.parentElement.insertBefore(fogCanvas, this._labelLayerEl);
      } else {
        this.canvas.parentElement.appendChild(fogCanvas);
      }
      this._fogOverlayCanvas = fogCanvas;
      this._fogGl = null;
      this._fogGlState = null;
      this._fogGlUnavailable = false;
      if (typeof fogCanvas.addEventListener === 'function') {
        this._onFogContextLost = (ev) => {
          ev?.preventDefault?.();
          this._resetFogWebGLState();
        };
        this._onFogContextRestored = () => {
          this._resetFogWebGLState();
          if (!this._disposed) this._renderStudioFogOverlay();
        };
        fogCanvas.addEventListener('webglcontextlost', this._onFogContextLost);
        fogCanvas.addEventListener('webglcontextrestored', this._onFogContextRestored);
      }
    }

    this._onControlsChange = () => {
      if (this._suppressControlsChange || this._sceneBusy) return;
      this._cameraEpoch += 1;
      const curVo = normalizeViewOptics(this.sceneAppearance?.viewOptics);
      if (this.camera?.isOrthographicCamera && Math.abs(this.camera.zoom - 1) > 1e-4) {
        const nextOrtho = Math.max(6, Math.min(240, Math.round((curVo.orthoScale / this.camera.zoom) * 10) / 10));
        this.camera.zoom = 1;
        this.sceneAppearance = normalizeSceneAppearance({
          ...this.sceneAppearance,
          viewOptics: { ...curVo, orthoScale: nextOrtho },
        });
        this._syncCameraProjectionParams(this.sceneAppearance.viewOptics);
        this._onViewOpticsSync?.({ ...this.sceneAppearance.viewOptics });
      }
      this._syncCameraFocusDistance();
      const snap = this.getCameraSnapshot();
      if (snap) {
        this.activeBasis = computeBasisFromSnapshot(snap);
        if (this.activeMatSet && !this.lightsPinnedToWorld) {
          this._updateLightTransformsForBasis(this.activeBasis);
        }
      }
      this._renderStudioOverlayLabels();
      this._renderStudioFogOverlay();
      if (this.renderBackend === 'webgl2') {
        this._requestWebGLRender();
        return;
      }
      if (this.triangles > 0 && this.pathTracer?.scene && this.pathTracer._cameraRayFnHandle) {
        if (this._pointerDragging || this._wheelActive) {
          this._needsDragRasterRender = true;
          this._pendingCameraSettle = true;
        } else {
          this._settleWebgpuCamera();
        }
      }
    };

    this._initTrackballControls(this.canvas);
    this._bindCanvasInteractionListeners(this.canvas);

    if (this.renderBackend === 'webgpu') {
      this._initWebgpuPathTracerAndDenoiser({
        epoch: initEpoch,
        maxSamples,
        dynamicLowRes,
        adaptiveBudgetTargetMs,
        useOidn,
        weightsBaseUrl,
      });
    }

    if (typeof requestAnimationFrame === 'function') {
      const tick = () => {
        this._rafId = requestAnimationFrame(tick);
        this._lastRafTickAt = performance.now();
        this._stepRenderFrame();
      };
      tick();
    }
  }

  _stepRenderFrame() {
    if (
      this._disposed ||
      this._sceneBusy ||
      this._deviceLost ||
      this._recoveringPromise ||
      this._inRenderStep
    ) {
      return false;
    }
    this._inRenderStep = true;
    try {
      this._stepLevelAnimation();
      this.controls?.update?.();

      if (this.renderBackend === 'webgl2') {
        if (this._webglNeedsRender && this.activeSceneGroup) {
          this._renderTickCount += 1;
          this._renderWebGLNow();
          return true;
        }
        return false;
      }
      if (!this.pathTracer?.scene || this.triangles === 0) {
        return false;
      }
      if (this._pointerDragging || this._wheelActive) {
        if (this._needsDragRasterRender && this._webgpuRasterSupported && this.activeSceneGroup) {
          this._needsDragRasterRender = false;
          this._renderTickCount += 1;
          this._renderWebgpuDragRaster();
          return true;
        } else if (!this._webgpuRasterSupported) {
          if (this._pendingCameraSettle) {
            this._pendingCameraSettle = false;
            this._settleWebgpuCamera();
          }
          this._renderTickCount += 1;
          this.pathTracer.renderSample();
          return true;
        }
        return false;
      }
      if (this._pendingCameraSettle) {
        this._flushInteractionSettle();
      }
      // F11 (PERF-01): Never spam fullscreen WebGPU present/draw passes at 144 Hz once a frame
      // (and its optional OIDN pass) has completely finished; wake immediately on any reset or resize.
      const isFullySettled =
        this.complete && (!(this.useOidn && this.denoiser) || this.oidnComplete || Boolean(this.oidnError));
      if (isFullySettled && !this._needsPresentFrame) {
        return false;
      }
      this._needsPresentFrame = false;
      this._renderTickCount += 1;
      this.pathTracer.renderSample();
      return true;
    } finally {
      this._inRenderStep = false;
    }
  }

  async _initWebgpuRendererCore({ canvas, w, h, epoch }) {
    if (typeof navigator === 'undefined' || !navigator.gpu) {
      return 'WebGPU API (navigator.gpu) is unavailable in this browser/WebView.';
    }
    let adapter = null;
    try {
      adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
      if (!adapter) {
        return 'No WebGPU GPU adapter found.';
      }
    } catch (err) {
      return err?.message || String(err) || 'WebGPU adapter request failed.';
    }

    const info = adapter.info || {};
    const featuresList = adapter.features ? [...adapter.features] : [];
    const limits = adapter.limits || {};

    this.gpuDiagnostics = {
      backend: 'webgpu',
      fallbackReason: null,
      adapterName: info.description || info.device || info.vendor || 'WebGPU Adapter',
      vendor: info.vendor || 'unknown',
      architecture: info.architecture || 'unknown',
      device: info.device || 'unknown',
      description: info.description || '',
      hasShaderF16: Boolean(adapter.features?.has('shader-f16')),
      hasSubgroups: Boolean(adapter.features?.has('subgroups')),
      hasTimestampQuery: Boolean(adapter.features?.has('timestamp-query')),
      features: featuresList,
      limits: {
        maxStorageBufferBindingSize: limits.maxStorageBufferBindingSize ?? 0,
        maxComputeWorkgroupStorageSize: limits.maxComputeWorkgroupStorageSize ?? 0,
        maxTextureDimension2D: limits.maxTextureDimension2D ?? 0,
        maxBufferSize: limits.maxBufferSize ?? 0,
      },
      crossOriginIsolated: Boolean(globalThis.crossOriginIsolated),
    };

    const requiredLimits = {};
    if ((limits.maxStorageBufferBindingSize ?? 0) > 134217728) {
      requiredLimits.maxStorageBufferBindingSize = Math.min(limits.maxStorageBufferBindingSize, 536870912);
    }
    if ((limits.maxBufferSize ?? 0) > 268435456) {
      requiredLimits.maxBufferSize = Math.min(limits.maxBufferSize, 1073741824);
    }

    const createAndInitRenderer = async (withLimits) => {
      const opts = {
        canvas,
        alpha: true,
        antialias: false,
        preserveDrawingBuffer: true,
        trackTimestamp: true,
        powerPreference: 'high-performance',
      };
      if (withLimits && Object.keys(requiredLimits).length > 0) {
        opts.requiredLimits = requiredLimits;
      }
      const renderer = new THREE.WebGPURenderer(opts);
      renderer.setPixelRatio(1);
      renderer.setSize(w, h, false);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      await renderer.init();
      return renderer;
    };

    try {
      try {
        this.renderer = await createAndInitRenderer(true);
      } catch (err) {
        if (Object.keys(requiredLimits).length === 0) throw err;
        console.warn('[StudioEngine] Retrying WebGPURenderer without elevated requiredLimits:', err);
        this.renderer = await createAndInitRenderer(false);
      }
      if (this._disposed || epoch !== this._rendererEpoch) {
        try {
          const staleDev = this.renderer?.backend?.device;
          if (staleDev) this._expectedDeviceDestroys.add(staleDev);
          this.renderer?.dispose?.();
        } catch {
          // Ignore stale teardown error
        }
        return 'Renderer initialization superseded.';
      }
      this.renderBackend = 'webgpu';
      this.fallbackReason = null;
      this._deviceLost = false;

      const gpuDevice = this.renderer.backend?.device;
      const deviceLimits = gpuDevice?.limits;
      this.gpuDiagnostics.limits = {
        maxStorageBufferBindingSize:
          deviceLimits?.maxStorageBufferBindingSize ?? limits.maxStorageBufferBindingSize ?? 0,
        maxComputeWorkgroupStorageSize:
          deviceLimits?.maxComputeWorkgroupStorageSize ?? limits.maxComputeWorkgroupStorageSize ?? 0,
        maxTextureDimension2D:
          deviceLimits?.maxTextureDimension2D ?? limits.maxTextureDimension2D ?? 0,
        maxBufferSize: deviceLimits?.maxBufferSize ?? limits.maxBufferSize ?? 0,
      };

      if (gpuDevice?.lost) {
        gpuDevice.lost.then((lostInfo) => {
          this._handleWebgpuDeviceLost(lostInfo, epoch, gpuDevice);
        });
      }
      if (typeof gpuDevice?.addEventListener === 'function') {
        gpuDevice.addEventListener('uncapturederror', (ev) => {
          if (this._disposed || epoch !== this._rendererEpoch) return;
          const msg = ev?.error?.message || String(ev?.error || 'WebGPU uncaptured error');
          if (msg !== this.lastGpuError) {
            this.lastGpuError = msg;
            this._onError?.(new Error(`WebGPU error: ${msg}`));
            this._emitUpdate();
          }
        });
      }
      return null;
    } catch (err) {
      this.renderer = null;
      return err?.message || String(err) || 'WebGPU renderer initialization failed.';
    }
  }

  _initWebgpuPathTracerAndDenoiser({
    epoch,
    maxSamples,
    dynamicLowRes,
    adaptiveBudgetTargetMs,
    useOidn,
    weightsBaseUrl,
  }) {
    this.pathTracer = new WebGPUPathTracer(this.renderer);
    this.pathTracer.maxBounces = 10;
    this.pathTracer.maxTransparentBounces = 16;
    this.pathTracer.maxSubsurfaceBounces = 128;
    this.pathTracer.maxSamples = maxSamples;
    this.pathTracer.clampIndirect = 8;
    this.pathTracer.filterGlossyFactor = 0.8;
    this.pathTracer.transmissiveBackground = TRANSMISSIVE_BACKGROUND_ENVIRONMENT;
    this.pathTracer.dynamicLowRes = dynamicLowRes;
    this.pathTracer.adaptiveFrameBudget = true;
    this.pathTracer.targetFrameTime = adaptiveBudgetTargetMs;
    this.pathTracer.setRandom(RANDOM_SOBOL);

    this.denoiser = null;
    this.oidnProgress = 0;
    this.oidnComplete = false;
    this.oidnError = null;
    if (useOidn) {
      const base = String(weightsBaseUrl || './weights').replace(/\/$/, '');
      this.denoiser = new OIDNDenoiser({
        initUNetFromURL,
        auxWeightsUrl: `${base}/rt_hdr_alb_nrm.tza`,
        colorWeightsUrl: `${base}/rt_hdr_small.tza`,
        useAuxiliaryBuffers: true,
      });
      this.denoiser.addEventListener('progress', (e) => {
        if (
          this._disposed ||
          this._deviceLost ||
          epoch !== this._rendererEpoch ||
          this._pointerDragging ||
          this._wheelActive ||
          this._pendingCameraSettle ||
          this._ptRenderEpoch !== this._cameraEpoch
        ) {
          return;
        }
        this.oidnProgress = e.progress ?? 0;
        const wantsOidnCompare = (this._oidnCompareMode || 'after') !== 'after';
        if (wantsOidnCompare && !this._exportingHighRes && !this._oidnBeforeDataUrl && !this.denoiser?.complete && this.canvas) {
          try {
            if (this.renderBackend === 'webgpu' && this.pathTracer?.scene && this.triangles > 0 && !this._deviceLost) {
              this.pathTracer.renderTo(null);
            }
            this._oidnBeforeDataUrl = this.canvas.toDataURL('image/png');
          } catch {}
        }
        this.oidnComplete = Boolean(this.denoiser?.complete);
        if (this.oidnComplete) {
          this._needsPresentFrame = true;
          this._syncLiveCanvasPostFxPreview();
        }
        this._emitUpdate();
      });
      this.denoiser.addEventListener('error', (e) => {
        if (this._disposed || epoch !== this._rendererEpoch) return;
        this.oidnError = String(e.error?.message || e.error || 'OIDN error');
        this._onError?.(e.error);
        this._emitUpdate();
      });
      this.pathTracer.setDenoiser(this.denoiser);
    }

    this.pathTracer.addEventListener('progress', (ev) => {
      if (
        this._disposed ||
        this._deviceLost ||
        epoch !== this._rendererEpoch ||
        this.triangles === 0 ||
        this._pointerDragging ||
        this._wheelActive ||
        this._pendingCameraSettle ||
        this._ptRenderEpoch !== this._cameraEpoch
      ) {
        return;
      }
      this.stage = ev.stage;
      if (ev.samples) this.latestSamples = ev.samples;
      if (this.denoiser) {
        const wantsOidnCompare = (this._oidnCompareMode || 'after') !== 'after';
        if (wantsOidnCompare && !this._exportingHighRes && ev.stage === 'denoising' && !this.denoiser.complete && !this._oidnBeforeDataUrl && this.canvas) {
          try {
            this._oidnBeforeDataUrl = this.canvas.toDataURL('image/png');
          } catch {}
        }
        this.oidnComplete = Boolean(this.denoiser.complete);
      }
      this._emitUpdate();
    });
    this.pathTracer.addEventListener('complete', () => {
      if (
        this._disposed ||
        this._deviceLost ||
        epoch !== this._rendererEpoch ||
        this.triangles === 0 ||
        this._pointerDragging ||
        this._wheelActive ||
        this._pendingCameraSettle ||
        this._ptRenderEpoch !== this._cameraEpoch
      ) {
        return;
      }
      this.complete = true;
      this._needsPresentFrame = true;
      this.stage = 'complete';
      this.renderCompletedMs = this.renderStartMs
        ? Math.round(performance.now() - this.renderStartMs)
        : 0;
      if (this.denoiser) {
        const wantsOidnCompare = (this._oidnCompareMode || 'after') !== 'after';
        if (wantsOidnCompare && !this._exportingHighRes && !this.denoiser.complete && !this._oidnBeforeDataUrl && this.canvas) {
          try {
            this._oidnBeforeDataUrl = this.canvas.toDataURL('image/png');
          } catch {}
        }
        this.oidnComplete = Boolean(this.denoiser.complete);
      }
      this._syncLiveCanvasPostFxPreview();
      this._emitUpdate();
    });
  }

  _rejectActiveRenderWaiters(error) {
    if (!this._activeRenderWaiters || this._activeRenderWaiters.size === 0) return;
    const waiters = [...this._activeRenderWaiters];
    this._activeRenderWaiters.clear();
    for (const fail of waiters) {
      try {
        fail(error);
      } catch {
        // Ignore waiter teardown errors
      }
    }
  }

  _handleWebgpuDeviceLost(lostInfo, epoch, gpuDevice = null) {
    // KS-43: Separate planned teardown/recreation from genuine unexpected WebGPU device loss.
    if (this._disposed) return;
    if (gpuDevice && this._expectedDeviceDestroys.has(gpuDevice)) return;
    if (lostInfo?.reason === 'destroyed' && epoch !== this._rendererEpoch) return;
    if (epoch !== this._rendererEpoch) return;

    const reason = lostInfo?.message || lostInfo?.reason || 'WebGPU device lost';
    this._deviceLost = true;
    this.deviceLostCount += 1;
    this.lastDeviceLostReason = reason;
    this.lastDeviceLostAt = new Date().toISOString();
    this.stage = 'device_lost';
    this.complete = false;
    this.oidnComplete = false;
    this._oidnBeforeDataUrl = null;
    this.oidnProgress = 0;

    // Immediately reject any pending high-res / frame render promises so callers never hang (KS-43).
    const lossErr = new Error(
      `WebGPU device lost (${reason}). Studio will automatically recover on next render or click Recover GPU.`
    );
    this._rejectActiveRenderWaiters(lossErr);

    // Release dead GPU / OIDN wrappers safely without touching live CPU scene bundles.
    try {
      this.denoiser?.dispose?.();
    } catch {
      // Dead device teardown
    }
    this.denoiser = null;
    try {
      this.pathTracer?.dispose?.();
    } catch {
      // Dead device teardown
    }
    this.pathTracer = null;
    try {
      this._pmremGenerator?.dispose?.();
    } catch {
      // Dead device teardown
    }
    this._pmremGenerator = null;

    this._onError?.(lossErr);
    this._emitUpdate();
  }

  /**
   * Controlled test helper for verifying KS-43 WebGPU device-loss rejection and recovery without
   * touching OS GPU drivers. Never invoked in production workflows.
   */
  simulateDeviceLostForTesting(message = 'Simulated WebGPU device lost (KS-43 test)') {
    this._handleWebgpuDeviceLost(
      { reason: 'unknown', message },
      this._rendererEpoch,
      null
    );
  }

  /**
   * Cleanly tears down the lost/stale GPU renderer + OIDN denoiser and rebuilds a fresh WebGPU
   * (or WebGL2 fallback) context on the active canvas, restoring the active complex, camera, and pose (KS-43).
   */
  async recoverDevice({ reason = 'device_lost' } = {}) {
    if (this._disposed || !this.canvas) {
      throw new Error('StudioEngine is disposed and cannot recover');
    }
    if (this._recoveringPromise) {
      return this._recoveringPromise;
    }

    const t0 = performance.now();
    this._recoveringPromise = (async () => {
      const savedCam = this.getCameraSnapshot();
      const savedComplexKey = this.complexKey;
      const savedBundle = savedComplexKey ? this.cachedBundles.get(savedComplexKey) : null;
      const savedHadActivePose = Boolean(
        this.poseInfo &&
          Array.isArray(this._activeCenteredLigandCoords) &&
          this._activeCenteredLigandCoords.length >= 3
      );
      const savedPoseCoords = savedHadActivePose ? [...this._activeCenteredLigandCoords] : null;
      const savedPoseMeta = savedHadActivePose
        ? (this._activePoseMeta
            ? { ...this._activePoseMeta }
            : { ...this.poseInfo, ligandId: this._activeLigandId ?? null })
        : null;
      const params = this._initParams || {
        weightsBaseUrl: './weights',
        useOidn: this.useOidn,
        maxSamples: this.maxSamples,
        dynamicLowRes: true,
        adaptiveBudgetTargetMs: 18,
        preferWebGL: false,
        webglRendererFactory: null,
      };

      // Reject any lingering waiters before swapping epochs.
      this._rejectActiveRenderWaiters(new Error(`Studio GPU recovery started (${reason})`));

      // Advance epoch so any late callbacks from the dead device/renderer are permanently ignored.
      this._rendererEpoch += 1;
      const nextEpoch = this._rendererEpoch;

      const oldDevice = this.renderer?.backend?.device;
      if (oldDevice) {
        this._expectedDeviceDestroys.add(oldDevice);
      }
      try {
        this.denoiser?.dispose?.();
      } catch {
        // Ignore teardown error on lost device
      }
      this.denoiser = null;
      try {
        this.pathTracer?.dispose?.();
      } catch {
        // Ignore teardown error on lost device
      }
      this.pathTracer = null;
      try {
        this._disposeActiveMaterials();
    if (this._gradientBgTex) {
      try { this._gradientBgTex.dispose(); } catch {}
      this._gradientBgTex = null;
    }
      } catch {
        // Ignore teardown error on lost device
      }
      try {
        this._pmremGenerator?.dispose?.();
      } catch {
        // Ignore teardown error on lost device
      }
      this._pmremGenerator = null;
      try {
        this.renderer?.dispose?.();
      } catch {
        // Ignore teardown error on lost device
      }
      this.renderer = null;

      const w = Math.max(320, Math.round(this._logicalWidth || this.canvas.width || 960));
      const h = Math.max(240, Math.round(this._logicalHeight || this.canvas.height || 640));

      let fallbackReason = null;
      let triedWebgpuOnCanvas = false;
      if (params.preferWebGL) {
        fallbackReason = 'Forced WebGL2 PBR studio backend.';
      } else if (!params.forceWebGPU && this._mobileProfile?.preferMobileSafeWebGL2) {
        fallbackReason = this._mobileProfile.reason || 'Mobile Safe Mode (WebGL2 PBR).';
      } else {
        triedWebgpuOnCanvas = true;
        fallbackReason = await this._initWebgpuRendererCore({
          canvas: this.canvas,
          w,
          h,
          epoch: nextEpoch,
        });
      }

      if (fallbackReason || !this.renderer) {
        if (triedWebgpuOnCanvas) {
          const swapped = this._replaceCanvasForBackendSwitch(w, h);
          if (swapped) {
            this._initTrackballControls(this.canvas);
            this._bindCanvasInteractionListeners(this.canvas);
          }
        }
        await this._initWebGL2Fallback({
          canvas: this.canvas,
          w,
          h,
          fallbackReason: fallbackReason || 'WebGPU recovery unavailable; fell back to WebGL2.',
          webglRendererFactory: params.webglRendererFactory,
        });
      } else {
        this._initWebgpuPathTracerAndDenoiser({
          epoch: nextEpoch,
          maxSamples: this.maxSamples || params.maxSamples || 96,
          dynamicLowRes: params.dynamicLowRes ?? true,
          adaptiveBudgetTargetMs: params.adaptiveBudgetTargetMs ?? 18,
          useOidn: params.useOidn ?? true,
          weightsBaseUrl: params.weightsBaseUrl || './weights',
        });
      }

      this._deviceLost = false;
      this.lastGpuError = null;
      this.stage = 'recovered';

      if (savedBundle && !this._disposed) {
        await this._applySceneState(savedBundle, { resetCamera: !savedCam });
        if (savedCam) {
          await this.applyCameraSnapshot(savedCam);
        }
        if (savedHadActivePose && savedPoseCoords && savedPoseCoords.length >= 3) {
          await this._applyLigandPoseInternal(
            savedPoseCoords,
            savedPoseMeta?.scoreKcal ?? null,
            savedPoseMeta || {}
          ).catch(() => {});
        }
        if (this.renderBackend === 'webgpu' && this.pathTracer?.scene) {
          this._settleWebgpuCamera();
        } else if (this.renderBackend === 'webgl2') {
          this._renderWebGLNow();
        }
      }

      this.recoveryCount += 1;
      this.lastRecoveryMs = Math.round(performance.now() - t0);
      this.lastRecoveredAt = new Date().toISOString();
      this._emitUpdate();
      return {
        recovered: true,
        backend: this.renderBackend,
        recoveryMs: this.lastRecoveryMs,
        rendererEpoch: this._rendererEpoch,
        reason,
      };
    })();

    try {
      return await this._recoveringPromise;
    } finally {
      this._recoveringPromise = null;
    }
  }

  _initTrackballControls(canvas, targetVec = null) {
    if (!canvas) return;
    if (this.controls) {
      this.controls.removeEventListener?.('change', this._onControlsChange);
      this.controls.dispose?.();
      this.controls = null;
    }
    const prevSuppress = this._suppressControlsChange;
    this._suppressControlsChange = true;
    try {
      const savedPos = this.camera.position.clone();
      const savedUp = this.camera.up.clone();
      const hasDomEnv =
        typeof window !== 'undefined' &&
        Boolean(canvas?.ownerDocument?.documentElement);
      const controls = hasDomEnv
        ? new TrackballControls(this.camera, canvas)
        : {
            target: new THREE.Vector3(),
            staticMoving: true,
            rotateSpeed: 2.4,
            zoomSpeed: 1.2,
            panSpeed: 0.8,
            minDistance: 2.0,
            maxDistance: 400.0,
            keys: ['', '', ''],
            mouseButtons: {},
            update: () => {
              this.camera.lookAt(controls.target);
            },
            handleResize: () => {},
            addEventListener: () => {},
            removeEventListener: () => {},
            dispose: () => {},
          };
      controls.staticMoving = true;
      controls.rotateSpeed = 2.4;
      controls.zoomSpeed = 1.2;
      controls.panSpeed = 0.8;
      controls.minDistance = 2.0;
      controls.maxDistance = 400.0;
      controls.keys = ['', '', ''];
      controls.mouseButtons = {
        LEFT: THREE.MOUSE.ROTATE,
        MIDDLE: THREE.MOUSE.PAN,
        RIGHT: THREE.MOUSE.PAN,
      };
      if (targetVec) {
        controls.target.copy(targetVec);
      }
      this.camera.up.copy(savedUp);
      this.camera.position.copy(savedPos);
      this.camera.lookAt(controls.target);
      controls.handleResize?.();
      controls.update();
      controls.addEventListener('change', this._onControlsChange);
      this.controls = controls;
    } finally {
      this._suppressControlsChange = prevSuppress;
    }
  }

  _bindCanvasInteractionListeners(canvas) {
    if (!canvas || typeof canvas.addEventListener !== 'function') return;
    const doc = canvas.ownerDocument || (typeof document !== 'undefined' ? document : null);
    this._canvasDoc = doc;

    this._onCanvasPointerDown = (ev) => {
      if (this._cameraLocked) return;
      this._levelAnim = null;
      this._pointerDragging = true;
      this._userManuallyOrbited = true;
      if (this.controls?.mouseButtons) {
        this.controls.mouseButtons.LEFT = ev?.shiftKey ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
      }
    };
    this._onDocPointerUp = () => {
      if (this.controls?.mouseButtons) {
        this.controls.mouseButtons.LEFT = THREE.MOUSE.ROTATE;
      }
      if (!this._pointerDragging) return;
      this._pointerDragging = false;
      if (!this._wheelActive && this._pendingCameraSettle) {
        this._flushInteractionSettle();
      } else if (!this._wheelActive) {
        this._scheduleViewSliceRebuildOnSettle();
      }
    };
    this._onCanvasWheel = () => {
      if (this._cameraLocked) return;
      this._levelAnim = null;
      this._wheelActive = true;
      this._userManuallyOrbited = true;
      if (this._wheelSettleTimer) {
        clearTimeout(this._wheelSettleTimer);
      }
      this._wheelSettleTimer = setTimeout(() => {
        this._wheelSettleTimer = null;
        this._wheelActive = false;
        if (!this._pointerDragging && this._pendingCameraSettle) {
          this._flushInteractionSettle();
        } else if (!this._pointerDragging) {
          this._scheduleViewSliceRebuildOnSettle();
        }
      }, 120);
    };

    canvas.addEventListener('pointerdown', this._onCanvasPointerDown, { capture: true });
    canvas.addEventListener('wheel', this._onCanvasWheel, { capture: true, passive: true });
    if (doc && typeof doc.addEventListener === 'function') {
      doc.addEventListener('pointerup', this._onDocPointerUp, { capture: true });
      doc.addEventListener('pointercancel', this._onDocPointerUp, { capture: true });
    }
  }

  _syncCameraFocusDistance() {
    if (!this.camera || !this.controls) return;
    const eff = this._resolveEffectiveAppearance(this.sceneAppearance);
    const vo = normalizeViewOptics(eff?.viewOptics);
    const fsFocus = eff?.freestyleDraft?.cameraOptics?.focusDistance;
    const focusPt =
      !this.trackOrbitCenterFocus && Array.isArray(this.focusWorldPoint)
        ? this.focusWorldPoint
        : null;
    const baseDist = computeDofFocusDistance(
      [this.camera.position.x, this.camera.position.y, this.camera.position.z],
      [this.controls.target.x, this.controls.target.y, this.controls.target.z],
      focusPt
    );
    const focusDist =
      fsFocus != null && Number.isFinite(Number(fsFocus)) && Number(fsFocus) >= 0.5
        ? Math.max(0.5, Number(fsFocus))
        : Math.max(0.5, baseDist + (focusPt ? 0 : vo.focusOffset));
    if (this._perspCamera) {
      this._perspCamera.focusDistance = focusDist;
      this._perspCamera.fStop = vo.dofEnabled ? vo.dofFStop : (this.activeMatSet?.fStop ?? 16.0);
    }
    if (this.camera && 'focusDistance' in this.camera) {
      this.camera.focusDistance = focusDist;
    }
  }

  _getProteinRigAnchorAndScale(bundle = null) {
    const activeBundle = bundle || this.cachedBundles?.get?.(this.complexKey) || null;
    const sm = activeBundle?.stageMetrics || activeBundle?.cfg?.stageMetrics || null;
    const c = Array.isArray(sm?.center) && sm.center.length >= 3 ? sm.center : [0, 0, 0];
    const radius = Number.isFinite(Number(sm?.radius)) ? Math.max(14.0, Number(sm.radius)) : 22.0;
    const rigScale = Number.isFinite(Number(sm?.rigScale)) ? Math.max(0.85, Number(sm.rigScale)) : 1.0;
    const shadowHalf = Number.isFinite(Number(sm?.shadowHalf)) ? Math.max(24, Number(sm.shadowHalf)) : 28;
    const shadowFar = Number.isFinite(Number(sm?.shadowFar)) ? Math.max(140, Number(sm.shadowFar)) : 154;
    return {
      anchor: new THREE.Vector3(Number(c[0]) || 0, Number(c[1]) || 0, Number(c[2]) || 0),
      radius,
      rigScale,
      shadowHalf,
      shadowFar,
    };
  }

  _applyProteinStageBounds(bundle = null) {
    const { radius } = this._getProteinRigAnchorAndScale(bundle);
    const farDist = Math.max(600.0, Math.ceil(radius * 20.0));
    if (this.controls) {
      this.controls.minDistance = Math.max(2.0, Math.round(radius * 0.10 * 10) / 10);
      this.controls.maxDistance = Math.max(400.0, Math.ceil(radius * 14.0));
    }
    if (this._perspCamera && this._perspCamera.far !== farDist) {
      this._perspCamera.far = farDist;
      this._perspCamera.updateProjectionMatrix?.();
    }
    if (this._orthoCamera && this._orthoCamera.far !== farDist) {
      this._orthoCamera.far = farDist;
      this._orthoCamera.updateProjectionMatrix?.();
    }
  }

  _updateLightTransformsForBasis(basis, bundle = null) {
    const matSet = this.activeMatSet;
    if (!matSet || !basis || !this.activeLights?.length) return;
    const { anchor, rigScale, shadowHalf, shadowFar } = this._getProteinRigAnchorAndScale(bundle);
    if (this.renderBackend === 'webgl2') {
      // Hemisphere light sits at index 0, directional lights follow.
      let dirIdx = 0;
      for (const l of this.activeLights) {
        if (!l?.isDirectionalLight) continue;
        const lc = matSet.lights?.[dirIdx];
        const curIdx = dirIdx;
        dirIdx += 1;
        if (!lc) continue;
        const [sr, su, sf] = lc.studioPos;
        l.position
          .copy(anchor)
          .addScaledVector(basis.right, sr * rigScale)
          .addScaledVector(basis.up, su * rigScale)
          .addScaledVector(basis.forward, sf * rigScale);
        if (l.target) {
          l.target.position.copy(anchor);
          l.target.updateMatrixWorld(true);
        }
        if (curIdx === 0 && l.shadow?.camera) {
          l.shadow.camera.left = -shadowHalf;
          l.shadow.camera.right = shadowHalf;
          l.shadow.camera.top = shadowHalf;
          l.shadow.camera.bottom = -shadowHalf;
          l.shadow.camera.far = shadowFar;
          l.shadow.camera.updateProjectionMatrix?.();
        }
        l.updateMatrixWorld(true);
      }
      return;
    }

    for (let i = 0; i < Math.min(this.activeLights.length, matSet.lights?.length || 0); i += 1) {
      const lc = matSet.lights[i];
      const light = this.activeLights[i];
      const [sr, su, sf] = lc.studioPos;
      light.width = lc.w * rigScale;
      light.height = lc.h * rigScale;
      light.position
        .copy(anchor)
        .addScaledVector(basis.right, sr * rigScale)
        .addScaledVector(basis.up, su * rigScale)
        .addScaledVector(basis.forward, sf * rigScale);
      light.lookAt(anchor);
      light.updateMatrixWorld(true);
    }
  }

  _renderWebgpuDragRaster() {
    if (!this.renderer || !this.scene || !this.camera || !this._webgpuRasterSupported) return;
    try {
      this.renderer.render(this.scene, this.camera);
    } catch (err) {
      this._webgpuRasterSupported = false;
      console.warn('[StudioEngine] WebGPU raster drag preview unavailable; falling back to dynamicLowRes:', err);
      if (this._pendingCameraSettle) {
        this._pendingCameraSettle = false;
        this._settleWebgpuCamera();
      }
    }
  }

  _settleWebgpuCamera() {
    if (
      this.renderBackend !== 'webgpu' ||
      this.triangles === 0 ||
      !this.pathTracer?.scene ||
      !this.pathTracer._cameraRayFnHandle
    ) {
      return;
    }
    this._ptRenderEpoch = this._cameraEpoch;
    this.pathTracer.updateCamera();
    if (!this.lightsPinnedToWorld) {
      if (this.activeMatSet && this.activeBasis) {
        const fwd = this.activeBasis.forward;
        const up = this.activeBasis.up;
        const prevF = this._lastEnvBasisForward;
        const prevU = this._lastEnvBasisUp;
        const dotF = prevF ? fwd.x * prevF[0] + fwd.y * prevF[1] + fwd.z * prevF[2] : -1;
        const dotU = prevU ? up.x * prevU[0] + up.y * prevU[1] + up.z * prevU[2] : -1;
        if (!prevF || dotF < 0.9998 || dotU < 0.9998) {
          const prevEnv = this.activeEnvTex;
          this.activeEnvTex = createStudioHDRI(this.activeMatSet.hdri, this.activeBasis);
          this.scene.environment = this.activeEnvTex;
          this._lastEnvBasisForward = [fwd.x, fwd.y, fwd.z];
          this._lastEnvBasisUp = [up.x, up.y, up.z];
          this.pathTracer.updateEnvironment?.();
          if (prevEnv) prevEnv.dispose();
        }
      }
      this.pathTracer.updateLights?.();
    }
    this.complete = false;
    this.oidnComplete = false;
    this.renderCompletedMs = null;
    this.renderStartMs = performance.now();
    this._renderStudioFogOverlay();
    this._scheduleViewSliceRebuildOnSettle();
    this._emitUpdate();
  }

  _flushInteractionSettle() {
    if (!this._pendingCameraSettle) return;
    this._pendingCameraSettle = false;
    this._settleWebgpuCamera();
  }

  _stepLevelAnimation() {
    const anim = this._levelAnim;
    if (!anim || !this.camera || !this.controls) return;
    const elapsed = performance.now() - anim.startMs;
    const rawT = anim.durationMs > 0 ? Math.min(1, elapsed / anim.durationMs) : 1;
    const t = rawT < 1 ? 1 - Math.pow(1 - rawT, 3) : 1;

    const up = new THREE.Vector3().lerpVectors(anim.fromUp, anim.toUp, t);
    const forward = new THREE.Vector3()
      .subVectors(this.camera.position, this.controls.target)
      .normalize();
    up.addScaledVector(forward, -up.dot(forward));
    if (up.lengthSq() < 1e-6) {
      up.copy(anim.toUp);
    } else {
      up.normalize();
    }

    this._suppressControlsChange = true;
    try {
      this.camera.up.copy(up);
      this.camera.lookAt(this.controls.target);
      this.camera.updateMatrixWorld(true);
    } finally {
      this._suppressControlsChange = false;
    }
    this._syncCameraFocusDistance();
    const snap = this.getCameraSnapshot();
    if (snap) {
      this.activeBasis = computeBasisFromSnapshot(snap);
      if (this.activeMatSet && !this.lightsPinnedToWorld) {
        this._updateLightTransformsForBasis(this.activeBasis);
      }
    }
    this._renderStudioOverlayLabels();
    if (this.renderBackend === 'webgl2') {
      this._requestWebGLRender();
    } else if (this._webgpuRasterSupported && t < 1) {
      this._renderWebgpuDragRaster();
    }

    if (t >= 1) {
      this._levelAnim = null;
      this._cameraEpoch += 1;
      if (this.renderBackend === 'webgpu') {
        this._settleWebgpuCamera();
      } else {
        this._renderWebGLNow();
      }
    }
  }

  /**
   * Smoothly aligns camera `up` to world +Y (or +Z when viewing top-down) while preserving
   * exact look direction, target, and distance. Never called automatically on sync.
   */
  levelCamera({ durationMs = 250 } = {}) {
    const snap = this.getCameraSnapshot();
    if (!snap || !this.camera || !this.controls) return null;
    const targetUpArr = levelUpVector(snap.position, snap.target, snap.up);
    const fromUp = new THREE.Vector3(...snap.up).normalize();
    const toUp = new THREE.Vector3(...targetUpArr).normalize();

    if (durationMs <= 0 || fromUp.distanceToSquared(toUp) < 1e-6) {
      this._levelAnim = null;
      const basis = computeBasisFromSnapshot({ ...snap, up: targetUpArr });
      this._applyCameraToControls(basis, { fovDeg: snap.fovDeg, focusToOrigin: false });
      if (this.activeMatSet && !this.lightsPinnedToWorld) {
        this._applyLightingForBasis(basis, {
          syncPathTracer: this.renderBackend === 'webgpu' && this.triangles > 0,
        });
      }
      this._cameraEpoch += 1;
      if (this.renderBackend === 'webgl2') {
        this._renderWebGLNow();
      } else if (this.triangles > 0 && this.pathTracer?.scene) {
        this._settleWebgpuCamera();
      }
      this._renderStudioOverlayLabels();
      return this.getCameraSnapshot();
    }

    this._levelAnim = {
      fromUp,
      toUp,
      startMs: performance.now(),
      durationMs,
    };
    return snap;
  }

  setLightsPinnedToWorld(pinned) {
    this.lightsPinnedToWorld = Boolean(pinned);
  }

  setTrackOrbitCenterFocus(track) {
    this.trackOrbitCenterFocus = Boolean(track);
    if (this.trackOrbitCenterFocus) {
      this.focusWorldPoint = null;
    }
    this._syncCameraFocusDistance();
    if (this.renderBackend === 'webgpu' && this.triangles > 0 && this.pathTracer?.scene) {
      this._cameraEpoch += 1;
      this._settleWebgpuCamera();
    }
  }

  setFocusWorldPoint(point3) {
    if (Array.isArray(point3) && point3.length >= 3 && point3.every((v) => Number.isFinite(Number(v)))) {
      this.focusWorldPoint = [Number(point3[0]), Number(point3[1]), Number(point3[2])];
      this.trackOrbitCenterFocus = false;
    } else {
      this.focusWorldPoint = null;
      this.trackOrbitCenterFocus = true;
    }
    this._syncCameraFocusDistance();
    if (this.renderBackend === 'webgpu' && this.triangles > 0 && this.pathTracer?.scene) {
      this._cameraEpoch += 1;
      this._settleWebgpuCamera();
    }
  }

  /**
   * Per HTML Canvas spec, a <canvas> that already attempted getContext('webgpu') returns null
   * for getContext('webgl2'). Replacing the DOM node with a clean clone prevents fallback crashes.
   */
  _replaceCanvasForBackendSwitch(w, h) {
    const oldCanvas = this.canvas;
    if (!oldCanvas || typeof oldCanvas.cloneNode !== 'function' || !oldCanvas.parentElement) {
      return false;
    }
    const freshCanvas = oldCanvas.cloneNode(false);
    freshCanvas.width = w;
    freshCanvas.height = h;
    if (this._fixedSize && freshCanvas.style) {
      freshCanvas.style.width = `${w}px`;
      freshCanvas.style.height = `${h}px`;
    }
    oldCanvas.parentElement.replaceChild(freshCanvas, oldCanvas);
    this.canvas = freshCanvas;
    try {
      this._onCanvasReplaced?.(freshCanvas);
    } catch {
      // Ignore host callback error
    }
    return true;
  }

  async _initWebGL2Fallback({ canvas, w, h, fallbackReason, webglRendererFactory = null }) {
    const threeClassic = await import('three');
    const mp = this._mobileProfile || detectMobileStudioProfile();
    const createDefaultWebGLRenderer = () => {
      const primaryOpts = {
        canvas,
        antialias: Boolean(mp.antialias),
        alpha: true,
        preserveDrawingBuffer: true,
        powerPreference: mp.powerPreference || 'high-performance',
      };
      try {
        return new threeClassic.WebGLRenderer(primaryOpts);
      } catch (firstErr) {
        // Low-end mobile GPUs can reject antialias or preserveDrawingBuffer allocations; retry minimal context.
        console.warn('[StudioEngine] Retrying minimal WebGL2 renderer options:', firstErr);
        return new threeClassic.WebGLRenderer({
          canvas,
          antialias: false,
          alpha: true,
          preserveDrawingBuffer: false,
          powerPreference: 'default',
        });
      }
    };
    const renderer =
      typeof webglRendererFactory === 'function'
        ? await webglRendererFactory({ canvas, width: w, height: h })
        : createDefaultWebGLRenderer();

    let glRenderer = '';
    let glVendor = '';
    let maxTex2d = 0;
    try {
      const gl = renderer.getContext?.();
      if (gl) {
        const dbg = gl.getExtension?.('WEBGL_debug_renderer_info');
        glRenderer =
          (dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : null) ||
          gl.getParameter(gl.RENDERER) ||
          '';
        glVendor =
          (dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : null) ||
          gl.getParameter(gl.VENDOR) ||
          '';
        maxTex2d = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 0;
      }
    } catch {
      // ignore context inspection failures in stripped environments
    }

    const isSoftwareGl = /llvmpipe|swiftshader|softpipe|basic render/i.test(String(glRenderer));
    const isLegacyGl =
      isSoftwareGl || /Intel\(R\) HD Graphics [2-5]\d\d\d|GT 7\d\d|GT 6\d\d|GeForce 9\d\d/i.test(String(glRenderer));
    let hasHalfFloatFbo = false;
    try {
      const gl = renderer.getContext?.();
      if (gl) {
        hasHalfFloatFbo = Boolean(
          gl.getExtension?.('EXT_color_buffer_float') || gl.getExtension?.('EXT_color_buffer_half_float')
        );
      }
    } catch {
      hasHalfFloatFbo = false;
    }
    this._isSoftwareWebGL2 = isSoftwareGl;
    this._isLegacyWebGL2 = isLegacyGl;
    this._webglHasHalfFloatFbo = hasHalfFloatFbo;
    const maxPr = isLegacyGl ? Math.min(1.25, mp.maxPixelRatio || 1.25) : (mp.maxPixelRatio || 2);
    const pixelRatio = this._fixedSize || isSoftwareGl ? 1 : Math.min(globalThis.devicePixelRatio || 1, maxPr);

    if (renderer.shadowMap) {
      renderer.shadowMap.enabled = !isSoftwareGl && !mp.disableShadowMap;
      if (renderer.shadowMap.enabled) {
        renderer.shadowMap.type = THREE.PCFShadowMap;
      }
    }
    renderer.setPixelRatio?.(pixelRatio);
    renderer.setSize?.(w, h, false);
    if ('localClippingEnabled' in renderer) {
      renderer.localClippingEnabled = true;
    }
    if ('outputColorSpace' in renderer) {
      renderer.outputColorSpace = THREE.SRGBColorSpace;
    }

    this._pmremGenerator = null;
    if (typeof renderer.getContext === 'function' && renderer.getContext()) {
      try {
        const pmrem = new threeClassic.PMREMGenerator(renderer);
        pmrem.compileEquirectangularShader?.();
        this._pmremGenerator = pmrem;
      } catch {
        this._pmremGenerator = null;
      }
    }

    if (typeof canvas?.addEventListener === 'function') {
      this._onContextLost = (ev) => {
        ev?.preventDefault?.();
        this.deviceLostCount += 1;
        this.lastDeviceLostReason = 'WebGL2 context lost';
        this._emitUpdate();
      };
      this._onContextRestored = () => {
        this._requestWebGLRender();
      };
      canvas.addEventListener('webglcontextlost', this._onContextLost);
      canvas.addEventListener('webglcontextrestored', this._onContextRestored);
    }

    this._webglComposerMods = null;
    if (
      !isSoftwareGl &&
      !mp.disableComposer &&
      typeof renderer.getContext === 'function' &&
      renderer.getContext() &&
      typeof renderer.getPixelRatio === 'function'
    ) {
      try {
        const [
          { EffectComposer },
          { RenderPass },
          { GTAOPass },
          { UnrealBloomPass },
          { OutputPass },
        ] = await Promise.all([
          import('three/examples/jsm/postprocessing/EffectComposer.js'),
          import('three/examples/jsm/postprocessing/RenderPass.js'),
          import('three/examples/jsm/postprocessing/GTAOPass.js'),
          import('three/examples/jsm/postprocessing/UnrealBloomPass.js'),
          import('three/examples/jsm/postprocessing/OutputPass.js'),
        ]);
        this._webglComposerMods = {
          threeClassic,
          EffectComposer,
          RenderPass,
          GTAOPass,
          UnrealBloomPass,
          OutputPass,
        };
      } catch {
        this._webglComposerMods = null;
      }
    }

    this.renderer = renderer;
    this.renderBackend = 'webgl2';
    this.fallbackReason = fallbackReason || 'WebGPU unavailable';
    this.pathTracer = null;
    this.denoiser = null;
    this.useOidn = false;
    this.oidnComplete = false;
    this.oidnError = null;
    const wglFeatures = ['webgl2-pbr', 'webgl2-sss', 'webgl2-velvet-fur', 'webgl2-thinfilm-glass'];
    if (mp.isMobile) {
      wglFeatures.push(`mobile-safe-${mp.tier}`);
    }
    if (this._webglComposerMods) {
      wglFeatures.push('webgl2-gtao');
      if (hasHalfFloatFbo) wglFeatures.push('webgl2-bloom');
    }
    this.gpuDiagnostics = {
      backend: 'webgl2',
      mobileProfile: mp.tier,
      fallbackReason: this.fallbackReason,
      adapterName: `${glRenderer || 'WebGL2'} (${mp.isMobile ? 'Mobile Safe WebGL2' : 'WebGL2 Fallback'})`,
      vendor: glVendor || 'WebGL2',
      architecture: isSoftwareGl
        ? 'WebGL2 Software PBR'
        : mp.tier === 'phone'
          ? 'Mobile Safe WebGL2 PBR'
          : mp.tier === 'tablet'
            ? 'Tablet Safe WebGL2 PBR'
            : 'WebGL2 Studio PBR',
      device: glRenderer || 'webgl2',
      description: this.fallbackReason,
      hasShaderF16: false,
      hasSubgroups: false,
      hasTimestampQuery: false,
      features: wglFeatures,
      limits: {
        maxStorageBufferBindingSize: 0,
        maxComputeWorkgroupStorageSize: 0,
        maxTextureDimension2D: maxTex2d || 0,
        maxBufferSize: 0,
      },
      crossOriginIsolated: Boolean(globalThis.crossOriginIsolated),
    };

    console.warn('[StudioEngine] Falling back to WebGL2 PBR renderer:', this.fallbackReason);
  }

  _disposeWebGL2Composer() {
    try { this._webglGtaoPass?.dispose?.(); } catch {}
    try { this._webglBloomPass?.dispose?.(); } catch {}
    try { this._webglOutputPass?.dispose?.(); } catch {}
    try { this._webglComposer?.dispose?.(); } catch {}
    this._webglComposer = null;
    this._webglRenderPass = null;
    this._webglGtaoPass = null;
    this._webglBloomPass = null;
    this._webglOutputPass = null;
    this._webglComposerSize = { w: 0, h: 0, pr: 1 };
  }

  _ensureWebGL2StudioComposer(logicalW, logicalH) {
    if (!this._webglComposerMods || !this.renderer || !this.scene || !this.camera) return null;
    const w = Math.max(1, Math.round(logicalW || this._logicalWidth || this.canvas?.clientWidth || 640));
    const h = Math.max(1, Math.round(logicalH || this._logicalHeight || this.canvas?.clientHeight || 400));
    const pr = typeof this.renderer.getPixelRatio === 'function' ? this.renderer.getPixelRatio() : 1;
    const { threeClassic, EffectComposer, RenderPass, GTAOPass, UnrealBloomPass, OutputPass } = this._webglComposerMods;

    if (!this._webglComposer) {
      try {
        const rtType = this._webglHasHalfFloatFbo ? threeClassic.HalfFloatType : threeClassic.UnsignedByteType;
        const rt = new threeClassic.WebGLRenderTarget(
          Math.max(1, Math.round(w * pr)),
          Math.max(1, Math.round(h * pr)),
          {
            type: rtType,
            format: threeClassic.RGBAFormat,
            depthBuffer: true,
            stencilBuffer: false,
          }
        );
        const composer = new EffectComposer(this.renderer, rt);
        composer.setPixelRatio(pr);
        composer.setSize(w, h);

        const renderPass = new RenderPass(this.scene, this.camera);
        composer.addPass(renderPass);

        const gtaoPass = new GTAOPass(
          this.scene,
          this.camera,
          Math.max(1, Math.round(w * pr)),
          Math.max(1, Math.round(h * pr))
        );
        gtaoPass.output = GTAOPass.OUTPUT.Default;
        gtaoPass.blendIntensity = 0.72;
        gtaoPass.updateGtaoMaterial({
          radius: 2.35,
          distanceExponent: 1.6,
          thickness: 2.2,
          scale: 1.05,
          samples: this._isLegacyWebGL2 ? 12 : 16,
          distanceFallOff: 0.85,
        });
        gtaoPass.updatePdMaterial({
          lumaPhi: 10,
          depthPhi: 2,
          normalPhi: 3,
          radius: 5,
          rings: 2,
          samples: this._isLegacyWebGL2 ? 8 : 12,
        });
        composer.addPass(gtaoPass);

        const bloomPass = new UnrealBloomPass(
          new threeClassic.Vector2(w, h),
          0.24,
          0.38,
          1.08
        );
        bloomPass.enabled = false;
        composer.addPass(bloomPass);

        const outputPass = new OutputPass();
        composer.addPass(outputPass);

        this._webglComposer = composer;
        this._webglRenderPass = renderPass;
        this._webglGtaoPass = gtaoPass;
        this._webglBloomPass = bloomPass;
        this._webglOutputPass = outputPass;
        this._webglComposerSize = { w, h, pr };
      } catch (err) {
        console.warn('[StudioEngine] WebGL2 Studio Composer unavailable, using direct WebGL2 render:', err);
        this._disposeWebGL2Composer();
        this._webglComposerMods = null;
        return null;
      }
    } else if (
      this._webglComposerSize.w !== w ||
      this._webglComposerSize.h !== h ||
      Math.abs(this._webglComposerSize.pr - pr) > 1e-3
    ) {
      this._webglComposer.setPixelRatio(pr);
      this._webglComposer.setSize(w, h);
      this._webglGtaoPass?.setSize?.(Math.max(1, Math.round(w * pr)), Math.max(1, Math.round(h * pr)));
      this._webglBloomPass?.setSize?.(w, h);
      this._webglComposerSize = { w, h, pr };
    }
    return this._webglComposer;
  }

  _requestWebGLRender() {
    this._webglNeedsRender = true;
  }

  _renderWebGLNow() {
    if (this._disposed || this.renderBackend !== 'webgl2' || !this.renderer || !this.scene || !this.camera) {
      return;
    }
    this._webglNeedsRender = false;
    const eff = this._resolveEffectiveAppearance(this.sceneAppearance);
    let hasTransparentSurface = false;
    let depthPrepassCount = 0;
    if (this.activeSceneGroup) {
      this.activeSceneGroup.traverse((o) => {
        if (o?.userData?.kiteInternalDepthPrepass) {
          depthPrepassCount += 1;
        } else if (o?.isMesh && o.userData?.kiteComponent === 'surface' && o.material?.transparent) {
          hasTransparentSurface = true;
        }
      });
    }

    // Transparent-alpha export (scene.background === null) renders directly to preserve exact [0,0,0,0] corner alpha.
    const canUseComposer = Boolean(
      this._webglComposerMods &&
        !this._isSoftwareWebGL2 &&
        this.scene.background !== null &&
        this.triangles > 0
    );

    if (canUseComposer) {
      const composer = this._ensureWebGL2StudioComposer(this._logicalWidth, this._logicalHeight);
      if (composer && this._webglRenderPass && this._webglGtaoPass) {
        this._webglRenderPass.scene = this.scene;
        this._webglRenderPass.camera = this.camera;
        this._webglGtaoPass.scene = this.scene;
        this._webglGtaoPass.camera = this.camera;

        // Neutral grayscale cavity AO: ON for Scientific (non-quantitative) & opaque Artistic; OFF for quantitative maps & transparent glass shells.
        const gtaoOn = Boolean(!eff?.quantitativeColorProtectionActive && !hasTransparentSurface);
        this._webglGtaoPass.enabled = gtaoOn;
        this._webglGtaoPass.blendIntensity = eff?.studioMode === 'scientific' ? 0.60 : 0.76;

        // Selective HDR Bloom: strictly Artistic mode only, limited to emissive/jewel/iridescent looks
        // (Lava, Neon, Obsidian & Gold, Crystal, Soap Bubble, Frozen) or explicit Freestyle bloom/emissive layers.
        // Never blooms non-emissive white Porcelain, Origami paper, Fur, Wood, Moss, or bright white backgrounds.
        let bloomOn = false;
        if (this._webglBloomPass && this._webglHasHalfFloatFbo && eff?.studioMode === 'artistic') {
          const styleId =
            eff?.activeArtisticStyleId ||
            (eff?.freestyleActive ? (eff?.freestyleDraft?.sourceStyleId || '') : '');
          const legacyId = eff?.activeLegacyCinematicId || '';
          const fsPostBloom = eff?.freestyleDraft?.postFx?.bloomEnabled
            ? Number(eff?.freestyleDraft?.postFx?.bloomIntensity ?? 0)
            : 0;
          const fsSurfLayer = eff?.freestyleActive ? eff?.freestyleDraft?.targets?.proteinSurface : null;
          const hasFsLava = Boolean(
            fsSurfLayer?.visible &&
              !fsSurfLayer?.bypass &&
              fsSurfLayer?.texture?.enabled &&
              fsSurfLayer?.texture?.kind === 'lava'
          );
          const isFsManualSss = Boolean(fsSurfLayer?.material?.baseMaterialId === 'organic-sss');
          const hasFsEmissive = Boolean(
            eff?.freestyleActive &&
              !(styleId === 'frozen' && Number(fsSurfLayer?.material?.emissiveIntensity ?? 0) <= 0.15) &&
              Object.values(eff?.freestyleDraft?.targets || {}).some(
                (t) => t?.visible && !t?.bypass && Number(t?.material?.emissiveIntensity ?? 0) > 0.15
              )
          );
          const isEmissiveLook = styleId === 'lava' || styleId === 'neon' || hasFsLava || hasFsEmissive;
          const isSparkleLook =
            !isFsManualSss &&
            (legacyId === 'gold-obsidian' ||
              styleId === 'crystal-cave' ||
              styleId === 'soap-bubble' ||
              styleId === 'frozen');
          let bgLum = 1.0;
          if (this.scene.background?.isColor) {
            const c = this.scene.background;
            bgLum = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
          }
          if (isEmissiveLook || fsPostBloom > 0.01 || (isSparkleLook && bgLum < 0.45)) {
            bloomOn = true;
            this._webglBloomPass.threshold = isEmissiveLook ? 0.96 : 1.18;
            this._webglBloomPass.strength = isEmissiveLook
              ? 0.34
              : fsPostBloom > 0.01
                ? Math.min(0.45, fsPostBloom * 0.5)
                : 0.14;
            this._webglBloomPass.radius = isEmissiveLook ? 0.38 : 0.28;
          }
        }
        if (this._webglBloomPass) {
          this._webglBloomPass.enabled = bloomOn;
        }
        this._webglStudioEffectsState = {
          sss: true,
          velvetFur: true,
          thinFilmGlass: true,
          gtaoEnabled: gtaoOn,
          bloomEnabled: bloomOn,
          depthPrepassCount,
        };
        try {
          // Preserve exact #ffffff pure-white publication backgrounds in Scientific mode without OutputPass neutral highlight compression.
          const prevTone = this.renderer.toneMapping;
          const isPureWhiteSci =
            eff?.studioMode === 'scientific' &&
            this.scene.background?.isColor &&
            this.scene.background.r > 0.98 &&
            this.scene.background.g > 0.98 &&
            this.scene.background.b > 0.98;
          if (isPureWhiteSci) {
            this.renderer.toneMapping = THREE.NoToneMapping;
          }
          try {
            composer.render();
          } finally {
            if (isPureWhiteSci) {
              this.renderer.toneMapping = prevTone;
            }
          }
          this._renderStudioFogOverlay();
          return;
        } catch (err) {
          console.warn('[StudioEngine] WebGL2 Studio Composer render failed, falling back to direct render:', err);
          this._disposeWebGL2Composer();
          this._webglComposerMods = null;
        }
      }
    }

    this._webglStudioEffectsState = {
      sss: true,
      velvetFur: true,
      thinFilmGlass: true,
      gtaoEnabled: false,
      bloomEnabled: false,
      depthPrepassCount,
    };
    this.renderer.render(this.scene, this.camera);
    this._renderStudioFogOverlay();
  }

  _enqueueSceneOp(opFn) {
    const run = async () => {
      if (this._disposed) return undefined;
      await this._waitForCompilerIdle();
      if (this._disposed) return undefined;
      this._sceneBusy = true;
      try {
        return await opFn();
      } finally {
        this._sceneBusy = false;
      }
    };
    const next = this._sceneChain.then(run, run);
    this._sceneChain = next.catch(() => {});
    return next;
  }

  async _waitForCompilerIdle(maxWaitMs = 2500) {
    const backend = this.pathTracer?._pathTracer;
    if (!backend || !backend.compiling) return;
    const deadline = performance.now() + maxWaitMs;
    while (backend.compiling && performance.now() < deadline && !this._disposed) {
      const prevTick = this._renderTickCount;
      await new Promise((r) => setTimeout(r, 24));
      if (
        backend.compiling &&
        this._renderTickCount === prevTick &&
        this.pathTracer &&
        this.pathTracer.scene &&
        !this._sceneBusy &&
        !this._disposed
      ) {
        try {
          this.pathTracer.renderSample();
        } catch {
          // ignore transient errors while compiler drains
        }
      }
    }
  }

  _emitUpdate() {
    this._onUpdate?.(this.getState());
  }

  _buildBundleFromInput(complexKey, complexInput, opts = {}) {
    const t0 = performance.now();
    const knownCfg = COMPLEX_CONFIGS[complexKey];
    const ligandRes = complexInput?.ligandRes ?? knownCfg?.ligandRes;
    const fixedCenter = opts.fixedCenter ?? complexInput?.fixedCenter ?? null;
    const secondaryStructure = opts.secondaryStructure ?? complexInput?.secondaryStructure ?? null;
    const parseOpts = {};
    if (fixedCenter) parseOpts.fixedCenter = fixedCenter;
    if (secondaryStructure) parseOpts.secondaryStructure = secondaryStructure;
    let parsed;
    if (typeof complexInput === 'string') {
      parsed = parsePDB(complexInput, ligandRes, parseOpts);
    } else if (complexInput?.parsedComplex) {
      parsed = fromParsedComplex(complexInput.parsedComplex, opts.metalAtoms || complexInput.metalAtoms || null);
      if ((!parsed.metalAtoms || parsed.metalAtoms.length === 0) && typeof complexInput.pdbText === 'string') {
        const tmp = parsePDB(complexInput.pdbText, ligandRes, parseOpts);
        parsed.metalAtoms = tmp.metalAtoms || [];
      }
    } else if (complexInput?.pdbText) {
      parsed = parsePDB(complexInput.pdbText, ligandRes, parseOpts);
    } else {
      throw new Error(`Unsupported complex payload for ${complexKey}`);
    }

    const cfg = knownCfg || buildDynamicComplexConfig(complexKey, parsed);
    const stageMetrics = cfg.stageMetrics || computeProteinStageMetrics(parsed);
    const roInit = normalizeResidueOverrides(this.sceneAppearance?.residueOverrides);
    const pocketRadius = Number(opts.pocketRadius ?? this.sceneAppearance.pocketRadius ?? cfg.pocketRadius ?? 5.0);

    const initialLigStyle = this.sceneAppearance?.ligandStyle || 'ball-and-stick';
    const ligandByElem = buildLigandGeometryByElement(parsed.ligandAtoms, {
      style: initialLigStyle,
      isCrystalRef: false,
    });
    const metalsByElem = parsed.metalAtoms?.length
      ? buildBallAndStickByElement(parsed.metalAtoms, {
          atomScale: 0.55,
          bondRadius: 0.12,
          sameResidueOnly: true,
        })
      : new Map();

    const sig = `${parsed.proteinAtoms.length}:${parsed.ligandAtoms.length}:${parsed.metalAtoms?.length || 0}`;
    const bundle = {
      complexKey,
      cfg,
      stageMetrics,
      parsed,
      fogCoords: new Float32Array(0),
      sig,
      surfaceCache: new Map(),
      ligandSurfaceCache: new Map(),
      activeLigandSurfaceGeo: null,
      ribbonsByChain: new Map(),
      ribbonOverrides: [],
      ribbonA: null,
      ribbonB: null,
      pocketRadius,
      builtOverridesSig: '',
      activePocketKeySig: '',
      pocketByElem: new Map(),
      ligandByElem,
      builtLigandStyle: initialLigStyle,
      activePoseAtoms: null,
      activeLigandByElem: null,
      crystalRefByElem: null,
      builtCrystalRefStyle: null,
      hasCrystalReference: false,
      showCrystalReference: false,
      suppressCrystalLigand: false,
      metalsByElem,
      hbondGeometry: null,
      hbondFromPose: false,
      hbondCount: 0,
      pocketResidueCount: 0,
      buildMs: 0,
    };
    this._syncBundleResidueOverrides(bundle, {
      ...this.sceneAppearance,
      pocketRadius,
      residueOverrides: roInit,
    });
    bundle.buildMs = Math.round(performance.now() - t0);
    this._putCachedBundle(complexKey, bundle);
    return bundle;
  }

  _putCachedBundle(complexKey, bundle) {
    if (this.cachedBundles.has(complexKey)) {
      const prev = this.cachedBundles.get(complexKey);
      this.cachedBundles.delete(complexKey);
      if (prev && prev !== bundle) {
        this._disposeBundle(prev);
      }
    }
    this.cachedBundles.set(complexKey, bundle);
    while (this.cachedBundles.size > MAX_CACHED_BUNDLES) {
      let evictKey = null;
      for (const k of this.cachedBundles.keys()) {
        if (k !== complexKey && k !== this.complexKey) {
          evictKey = k;
          break;
        }
      }
      if (evictKey === null) break;
      const evicted = this.cachedBundles.get(evictKey);
      this.cachedBundles.delete(evictKey);
      this._disposeBundle(evicted);
    }
  }

  /**
   * Disposes cached geometry bundles from previous complexes/projects.
   * When `preserveActive` is false, queues active scene material disposal first so
   * Three.js geometries are never released while mounted in the live scene graph.
   */
  clearCachedBundles({ preserveActive = true } = {}) {
    if (preserveActive) {
      for (const [k, b] of Array.from(this.cachedBundles.entries())) {
        if (k === this.complexKey) continue;
        this.cachedBundles.delete(k);
        this._disposeBundle(b);
      }
      return Promise.resolve();
    }
    return this._enqueueSceneOp(async () => {
      if (this._disposed) return;
      this._disposeActiveMaterials();
    if (this._gradientBgTex) {
      try { this._gradientBgTex.dispose(); } catch {}
      this._gradientBgTex = null;
    }
      for (const b of this.cachedBundles.values()) {
        this._disposeBundle(b);
      }
      this.cachedBundles.clear();
      this.triangles = 0;
      this.complete = false;
      this.oidnComplete = false;
      this.oidnProgress = 0;
    });
  }

  /**
   * Unloads the active molecular scene, clears cached geometry bundles, and paints a blank frame.
   */
  clearScene() {
    return this._enqueueSceneOp(async () => {
      if (this._disposed) return;
      this._disposeActiveMaterials();
      if (this._gradientBgTex) {
        try { this._gradientBgTex.dispose(); } catch {}
        this._gradientBgTex = null;
      }
      for (const b of this.cachedBundles.values()) {
        this._disposeBundle(b);
      }
      this.cachedBundles.clear();
      this.complexKey = null;
      this.triangles = 0;
      this.samples = 0;
      this.complete = false;
      this.oidnComplete = false;
      this.oidnProgress = 0;
      try {
        if (this.renderer && this.scene && this.camera) {
          this.renderer.render(this.scene, this.camera);
        }
      } catch {
        // Ignore clear-frame draw errors when WebGL/WebGPU context is inactive
      }
    });
  }

  _computePosePocketSig(atoms) {
    if (!Array.isArray(atoms) || atoms.length === 0) return 'crystal';
    const n = atoms.length;
    const idxs = n === 1 ? [0] : n === 2 ? [0, 1] : [0, Math.floor(n / 2), n - 1];
    const parts = [String(n)];
    for (const i of idxs) {
      const a = atoms[i];
      if (!a) continue;
      parts.push(
        `${Math.round((Number(a.x) || 0) * 20)},${Math.round((Number(a.y) || 0) * 20)},${Math.round((Number(a.z) || 0) * 20)}`
      );
    }
    return parts.join(':');
  }

  _computePocketAtomKeySig(pocketAtoms) {
    if (!Array.isArray(pocketAtoms) || pocketAtoms.length === 0) return '';
    const keys = new Set();
    for (const a of pocketAtoms) {
      const rk = normalizeResidueKey(`${a.chain}:${a.resSeq}`);
      if (rk) keys.add(rk);
    }
    return Array.from(keys).sort().join(',');
  }

  _syncBundleResidueOverrides(bundle, appearance = this.sceneAppearance) {
    if (!bundle?.parsed) return;
    const ro = normalizeResidueOverrides(appearance?.residueOverrides);
    const fsDraft = appearance?.freestyleActive
      ? appearance.freestyleDraft
      : appearance?.studioMode === 'artistic' && appearance?.artisticProfile?.subMode === 'freestyle'
        ? appearance.artisticProfile?.freestyle
        : null;
    const fsSelResOn = Boolean(fsDraft?.targets?.selectedResidues?.visible && !fsDraft.targets.selectedResidues.bypass);
    const fsSelKeys = fsSelResOn && Array.isArray(fsDraft?.residueScope?.keys)
      ? fsDraft.residueScope.keys.map((k) => normalizeResidueKey(k)).filter(Boolean)
      : [];
    const fsSelHex = fsDraft?.targets?.selectedResidues?.material?.albedo || '#f59e0b';
    const pocketRadius = Number(appearance?.pocketRadius ?? bundle.pocketRadius ?? 5.0);
    const cartoonQuality = appearance?.cartoonQuality || 'high';
    const cartoonSmoothness = Number.isFinite(Number(appearance?.cartoonSmoothness))
      ? Math.max(0, Math.min(10, Math.round(Number(appearance.cartoonSmoothness))))
      : 5;
    const posePocketSig = this._computePosePocketSig(bundle.activePoseAtoms);
    const suppressCrystal = Boolean(bundle.suppressCrystalLigand);
    const nextSig = JSON.stringify({ ro, fsSelKeys, fsSelHex, pocketRadius, posePocketSig, suppressCrystal, cartoonQuality, cartoonSmoothness });
    if (bundle.builtOverridesSig === nextSig) return;

    disposeGeometryMap(bundle.ribbonsByChain);
    if (Array.isArray(bundle.ribbonOverrides)) {
      for (const item of bundle.ribbonOverrides) {
        if (item.geo?.boundsTree) item.geo.boundsTree = null;
        item.geo?.dispose?.();
      }
    }
    disposeGeometryMap(bundle.pocketByElem);
    if (bundle.hbondGeometry && !bundle.hbondFromPose) {
      if (bundle.hbondGeometry.boundsTree) bundle.hbondGeometry.boundsTree = null;
      bundle.hbondGeometry.dispose();
    }

    const hiddenSet = new Set(ro.hidden);
    const ribbonsByChain = new Map();
    const ribbonOverrides = [];
    for (const [chId, caList] of bundle.parsed.chains.entries()) {
      const { baseGeo, overrideGeos } = buildChainRibbonsWithOverrides(chId, caList, ro, {
        quality: cartoonQuality,
        smoothness: cartoonSmoothness,
      });
      if (baseGeo) ribbonsByChain.set(chId, baseGeo);
      for (const [hex, geo] of overrideGeos.entries()) {
        ribbonOverrides.push({ chainId: chId, hex, geo });
      }
    }
    const chainKeys = [...ribbonsByChain.keys()];
    bundle.ribbonsByChain = ribbonsByChain;
    bundle.ribbonOverrides = ribbonOverrides;
    bundle.ribbonA = chainKeys[0] ? ribbonsByChain.get(chainKeys[0]) : null;
    bundle.ribbonB = chainKeys[1] ? ribbonsByChain.get(chainKeys[1]) : null;

    const visibleProtAtoms = hiddenSet.size > 0
      ? bundle.parsed.proteinAtoms.filter((a) => {
          const rk = normalizeResidueKey(`${a.chain}:${a.resSeq}`);
          return !rk || !hiddenSet.has(rk);
        })
      : bundle.parsed.proteinAtoms;

    const activeLigBase = bundle.activePoseAtoms?.length
      ? bundle.activePoseAtoms
      : (bundle.suppressCrystalLigand ? [] : bundle.parsed.ligandAtoms);
    let pocketResidueKeys = null;
    if (ro.sticks.length > 0 || ro.hiddenSticks.length > 0 || hiddenSet.size > 0 || fsSelKeys.length > 0) {
      const baseAuto = extractPocketAndHBonds(visibleProtAtoms, activeLigBase, pocketRadius, {
        includePocketAtoms: true,
        maxPocketResidues: Infinity,
        hbondCutoff: 3.5,
        maxHbonds: 16,
      });
      const keys = new Set();
      for (const a of baseAuto.pocketAtoms) {
        const rk = normalizeResidueKey(`${a.chain}:${a.resSeq}`);
        if (rk) keys.add(rk);
      }
      for (const k of ro.hiddenSticks) keys.delete(k);
      for (const k of ro.sticks) {
        if (!hiddenSet.has(k)) keys.add(k);
      }
      for (const k of fsSelKeys) {
        if (!hiddenSet.has(k)) keys.add(k);
      }
      pocketResidueKeys = keys;
    }

    const mergedPocketColors =
      fsSelKeys.length > 0
        ? {
            ...(ro.colors || {}),
            ...Object.fromEntries(fsSelKeys.map((k) => [k, fsSelHex])),
          }
        : ro.colors;

    const activeLigForHbonds = activeLigBase;
    const { pocketAtoms, hbondGeometry, hbondCount, pocketResidueCount } = extractPocketAndHBonds(
      visibleProtAtoms,
      activeLigForHbonds,
      pocketRadius,
      {
        includePocketAtoms: true,
        maxPocketResidues: Infinity,
        pocketResidueKeys,
        hbondCutoff: 3.5,
        maxHbonds: 16,
      }
    );

    bundle.pocketByElem = buildBallAndStickByElement(pocketAtoms, {
      atomScale: 0.175,
      bondRadius: 0.105,
      sameResidueOnly: true,
      colorOverrideMap: mergedPocketColors,
    });
    if (!bundle.hbondFromPose) {
      bundle.hbondGeometry = hbondGeometry;
      bundle.hbondCount = hbondCount;
    } else if (hbondGeometry) {
      hbondGeometry.dispose();
    }
    bundle.pocketRadius = pocketRadius;
    bundle.pocketResidueCount = pocketResidueCount;
    bundle.activePocketKeySig = this._computePocketAtomKeySig(pocketAtoms);
    bundle.fogCoords = new Float32Array(0);
    bundle.builtOverridesSig = nextSig;
  }

  setSurfaceProvider(providerFn) {
    this._surfaceProvider = typeof providerFn === 'function' ? providerFn : null;
  }

  _disposeBundle(bundle) {
    if (!bundle) return;
    if (bundle.surfaceCache) {
      for (const entry of bundle.surfaceCache.values()) {
        if (entry?.geometry) {
          if (entry.geometry.boundsTree) entry.geometry.boundsTree = null;
          entry.geometry.dispose();
        }
      }
      bundle.surfaceCache.clear();
    }
    if (bundle.ligandSurfaceCache) {
      for (const geo of bundle.ligandSurfaceCache.values()) {
        if (geo) {
          if (geo.boundsTree) geo.boundsTree = null;
          geo.dispose();
        }
      }
      bundle.ligandSurfaceCache.clear();
    }
    bundle.activeLigandSurfaceGeo = null;
    bundle.activePoseAtoms = null;
    if (bundle.ribbonsByChain) {
      for (const geo of bundle.ribbonsByChain.values()) geo.dispose();
      bundle.ribbonsByChain.clear();
    }
    if (Array.isArray(bundle.ribbonOverrides)) {
      for (const item of bundle.ribbonOverrides) {
        if (item.geo?.boundsTree) item.geo.boundsTree = null;
        item.geo?.dispose?.();
      }
      bundle.ribbonOverrides = [];
    }
    if (bundle.hbondGeometry) {
      bundle.hbondGeometry.dispose();
      bundle.hbondGeometry = null;
    }
    disposeGeometryMap(bundle.ligandByElem);
    disposeGeometryMap(bundle.activeLigandByElem);
    disposeGeometryMap(bundle.crystalRefByElem);
    disposeGeometryMap(bundle.pocketByElem);
    disposeGeometryMap(bundle.metalsByElem);
  }

  _putBundleSurfaceCache(bundle, cacheKey, entry) {
    if (!bundle?.surfaceCache) return;
    if (bundle.surfaceCache.has(cacheKey)) {
      const prev = bundle.surfaceCache.get(cacheKey);
      bundle.surfaceCache.delete(cacheKey);
      if (prev?.geometry && prev.geometry !== entry?.geometry) {
        if (prev.geometry.boundsTree) prev.geometry.boundsTree = null;
        prev.geometry.dispose?.();
      }
    }
    const activeGeos = new Set();
    if (this.activeSceneGroup) {
      this.activeSceneGroup.traverse((o) => {
        if (o.isMesh && o.geometry) activeGeos.add(o.geometry);
      });
    }
    while (bundle.surfaceCache.size >= MAX_CACHED_SURFACES) {
      let evictedKey = null;
      let evictedEntry = null;
      for (const [k, v] of bundle.surfaceCache.entries()) {
        if (!activeGeos.has(v?.geometry)) {
          evictedKey = k;
          evictedEntry = v;
          break;
        }
      }
      if (evictedKey === null) break;
      bundle.surfaceCache.delete(evictedKey);
      if (evictedEntry?.geometry) {
        if (evictedEntry.geometry.boundsTree) evictedEntry.geometry.boundsTree = null;
        evictedEntry.geometry.dispose?.();
      }
    }
    bundle.surfaceCache.set(cacheKey, entry);
  }

  _getActiveSliceCenter() {
    const bundle = this.cachedBundles.get(this.complexKey);
    const atoms = bundle?.activePoseAtoms?.length ? bundle.activePoseAtoms : null;
    if (!atoms || atoms.length === 0) return [0, 0, 0];
    let sx = 0;
    let sy = 0;
    let sz = 0;
    for (const a of atoms) {
      sx += Number(a.x) || 0;
      sy += Number(a.y) || 0;
      sz += Number(a.z) || 0;
    }
    const n = atoms.length;
    return [sx / n, sy / n, sz / n];
  }

  _resolveActiveSliceSpec(appearance = this.sceneAppearance) {
    const vo = normalizeViewOptics(appearance?.viewOptics);
    if (!vo.sliceMode || vo.sliceMode === 'none') return null;
    const snap = this.getCameraSnapshot() || { position: [0, 0, 42], target: [0, 0, 0] };
    const fx = (snap.target?.[0] || 0) - (snap.position?.[0] || 0);
    const fy = (snap.target?.[1] || 0) - (snap.position?.[1] || 0);
    const fz = (snap.target?.[2] || 0) - (snap.position?.[2] || 0);
    const fLen = Math.hypot(fx, fy, fz) || 1;
    let normal = [-fx / fLen, -fy / fLen, -fz / fLen];
    if (vo.sliceMode === 'plane-x') normal = [1, 0, 0];
    else if (vo.sliceMode === 'plane-y') normal = [0, 1, 0];
    else if (vo.sliceMode === 'plane-z') normal = [0, 0, 1];
    const center = this._getActiveSliceCenter();
    const rustMode = vo.sliceMode === 'view-slab'
      ? 'slab'
      : vo.sliceMode === 'pocket-sphere'
        ? 'sphere'
        : 'plane';
    const nxQ = Math.round(normal[0] * 100);
    const nyQ = Math.round(normal[1] * 100);
    const nzQ = Math.round(normal[2] * 100);
    const cxQ = Math.round(center[0] * 10);
    const cyQ = Math.round(center[1] * 10);
    const czQ = Math.round(center[2] * 10);
    const cacheTag = `${vo.sliceMode}:${vo.sliceOffset.toFixed(1)}:${vo.sliceThickness.toFixed(1)}:${vo.sliceInvert ? 1 : 0}:${nxQ},${nyQ},${nzQ}@${cxQ},${cyQ},${czQ}`;
    return {
      rawMode: vo.sliceMode,
      rustMode,
      normal,
      center,
      offset: vo.sliceOffset,
      thickness: vo.sliceThickness,
      invert: Boolean(vo.sliceInvert),
      cacheTag,
    };
  }

  _maybeClipMeshGeometry(geo, { isSurface = false, appearance = this.sceneAppearance } = {}) {
    if (!geo) return geo;
    const vo = normalizeViewOptics(appearance?.viewOptics);
    const isWebGpu = this.renderBackend === 'webgpu';
    const includeSlab = Boolean(isWebGpu && vo.slabEnabled);
    const includeSlice = Boolean(!isSurface && vo.sliceMode !== 'none' && vo.sliceAffectAtoms);
    const clipSpec = buildStudioClipPlanes(vo, this.getCameraSnapshot(), {
      includeSlab,
      includeSlice,
      sliceCenter: this._getActiveSliceCenter(),
    });
    const needsMeshClip = includeSlab || includeSlice || Boolean(!isWebGpu && vo.slabEnabled && (clipSpec.invertedSlab || clipSpec.sphere));
    if (!needsMeshClip || !clipSpec.isActive) return geo;
    const clipped = clipBufferGeometryToSlab(geo, clipSpec);
    this._clippedMeshClones.push(clipped);
    return clipped;
  }

  async _ensureBundleSurface(bundle, appearance) {
    if (!bundle || !bundle.parsed.proteinAtoms.length) return null;
    const mode = ['ses', 'sas', 'vdw'].includes(appearance?.surfaceMode)
      ? appearance.surfaceMode
      : 'ses';
    const qual = resolveSurfaceQualitySpec(appearance?.surfaceQuality);
    const smoothPasses = Number.isFinite(Number(appearance?.surfaceSmoothness))
      ? Math.max(0, Math.min(10, Math.round(Number(appearance.surfaceSmoothness))))
      : qual.smoothPasses;
    const rawProbe = Number(appearance?.surfaceProbeRadius ?? 1.4);
    const probeRadius = mode === 'vdw' ? 0.0 : Math.min(2.0, Math.max(0.8, Number.isFinite(rawProbe) ? rawProbe : 1.4));
    const sliceSpec = this._resolveActiveSliceSpec(appearance);
    const hasLigandForCarve = Boolean(
      (Array.isArray(this._activeCenteredLigandCoords) && this._activeCenteredLigandCoords.length > 0) ||
      (!bundle.suppressCrystalLigand && Array.isArray(bundle.parsed?.ligandAtoms) && bundle.parsed.ligandAtoms.length > 0)
    );
    const useCarve = Boolean(
      !sliceSpec &&
      appearance?.surfaceCarve === 'preset' &&
      hasLigandForCarve
    );
    const carveMode = sliceSpec ? 'none' : (useCarve ? 'preset' : 'none');
    const surfColorMode = appearance?.components?.surface?.colorMode || 'chain';
    const isScalarFieldMode = ['sasa', 'electrostatic', 'lipophilicity', 'plddt'].includes(surfColorMode);
    const scalarField = isScalarFieldMode ? surfColorMode : 'sasa';
    const useSasaUv = isScalarFieldMode;
    const aoStrength = useSasaUv
      ? 0
      : Math.round(Math.min(1, Math.max(0, Number(appearance?.ambientOcclusion ?? 0.72))) * 100) / 100;
    const ro = normalizeResidueOverrides(appearance?.residueOverrides);
    const hiddenSet = new Set(ro.hidden);
    const poseKey = this.poseInfo
      ? `${this.poseInfo.runId}:${this._activeLigandId || 'native'}:${this.poseInfo.poseId}`
      : (bundle.suppressCrystalLigand ? 'no_pose' : 'crystal');
    const sliceKeyPart = sliceSpec ? `|sl:${sliceSpec.cacheTag}` : '';
    const exclKeyPart = ro.hidden.length > 0 ? `|ex:${ro.hidden.join(',')}` : '';
    const aoKeyPart = aoStrength > 0.005 ? `|ao:${aoStrength.toFixed(2)}` : '|ao:0';
    const cacheKey = `${mode}|${qual.id}|s${smoothPasses}|${probeRadius.toFixed(2)}|${carveMode}|${useSasaUv ? scalarField : 'planar'}|${poseKey}${sliceKeyPart}${exclKeyPart}${aoKeyPart}`;

    const cached = bundle.surfaceCache.get(cacheKey);
    if (cached) {
      bundle.surfaceCache.delete(cacheKey);
      bundle.surfaceCache.set(cacheKey, cached);
      this.surfaceMetrics = cached.metrics || null;
      return cached.geometry;
    }

    if (this._surfaceProvider) {
      try {
        const chunk = await this._surfaceProvider({
          complex_id: bundle.complexKey,
          mode,
          scalar_field: scalarField,
          probe_radius: probeRadius,
          resolution: qual.resolution,
          chains: useCarve && bundle.cfg?.surfaceChainFilter?.length ? bundle.cfg.surfaceChainFilter : null,
          carve_mode: carveMode,
          centered_ligand_coords: this._activeCenteredLigandCoords || null,
          ligand_id: this._activeLigandId || null,
          ligand_target_mode: this.poseInfo
            ? 'pose'
            : (bundle.suppressCrystalLigand ? 'none' : 'auto'),
          smooth_passes: smoothPasses,
          slice_mode: sliceSpec?.rustMode || null,
          slice_normal: sliceSpec?.normal || null,
          slice_center: sliceSpec?.center || null,
          slice_offset: sliceSpec?.offset || 0,
          slice_thickness: sliceSpec?.thickness || 14,
          slice_invert: Boolean(sliceSpec?.invert),
          exclude_residues: ro.hidden,
        });
        if (chunk && chunk.positions && chunk.indices) {
          const geometry = meshChunkToBufferGeometry(chunk, { useSasaUv, aoStrength });
          const metrics = chunk.metrics || null;
          this._putBundleSurfaceCache(bundle, cacheKey, { geometry, metrics });
          this.surfaceMetrics = metrics;
          return geometry;
        }
      } catch (err) {
        console.warn('[StudioEngine] Rust surface provider fell back to local EDT:', err);
      }
    }

    let surfaceAtoms =
      useCarve && bundle.cfg?.surfaceChainFilter?.length
        ? bundle.parsed.proteinAtoms.filter((a) => bundle.cfg.surfaceChainFilter.includes(a.chain))
        : bundle.parsed.proteinAtoms;
    if (hiddenSet.size > 0) {
      surfaceAtoms = surfaceAtoms.filter((a) => {
        const rk = normalizeResidueKey(`${a.chain}:${a.resSeq}`);
        return !rk || !hiddenSet.has(rk);
      });
    }
    if (
      useCarve &&
      (!bundle.cfg?.carveMode || bundle.cfg.carveMode === 'pocket_window' || bundle.cfg.carveMode === 'none') &&
      bundle.parsed.ligandAtoms?.length
    ) {
      const ligAtoms = bundle.parsed.ligandAtoms;
      let lx = 0;
      let ly = 0;
      let lz = 0;
      for (const a of ligAtoms) {
        lx += a.x;
        ly += a.y;
        lz += a.z;
      }
      lx /= ligAtoms.length;
      ly /= ligAtoms.length;
      lz /= ligAtoms.length;
      const camDir = new THREE.Vector3(...(bundle.cfg.cameraDir || [0.82, -0.25, 0.52])).normalize();
      const pocketR2 = Math.pow(bundle.cfg.pocketRadius ?? 4.6, 2);
      const frontOffset = bundle.cfg.windowFrontOffset ?? 2.0;
      const winPerp2 = Math.pow(bundle.cfg.windowRadius ?? 7.2, 2);
      const excluded = new Set();
      for (const a of surfaceAtoms) {
        const resKey = `${String(a.chain || '').toUpperCase()}:${a.resSeq}:${a.insCode || ''}`;
        if (excluded.has(resKey)) continue;
        let inPocket = false;
        for (const la of ligAtoms) {
          const dx = a.x - la.x;
          const dy = a.y - la.y;
          const dz = a.z - la.z;
          if (dx * dx + dy * dy + dz * dz <= pocketR2) {
            inPocket = true;
            break;
          }
        }
        let inFrontWindow = false;
        if (!inPocket) {
          const dx = a.x - lx;
          const dy = a.y - ly;
          const dz = a.z - lz;
          const dot = dx * camDir.x + dy * camDir.y + dz * camDir.z;
          if (dot > frontOffset) {
            const perp2 = Math.max(0, dx * dx + dy * dy + dz * dz - dot * dot);
            if (perp2 < winPerp2) {
              inFrontWindow = true;
            }
          }
        }
        if (inPocket || inFrontWindow) {
          excluded.add(resKey);
        }
      }
      if (excluded.size > 0) {
        const rearSealOffset = bundle.cfg.rearSealOffset ?? -5.4;
        surfaceAtoms = surfaceAtoms.filter((a) => {
          const dot = (a.x - lx) * camDir.x + (a.y - ly) * camDir.y + (a.z - lz) * camDir.z;
          if (dot < rearSealOffset) return true;
          return !excluded.has(`${String(a.chain || '').toUpperCase()}:${a.resSeq}:${a.insCode || ''}`);
        });
      }
    }
    if (surfaceAtoms.length === 0) return null;

    const surfOpts = {
      mode,
      probeRadius,
      resolution: qual.resolution,
      smoothPasses,
      useSasaUv,
      aoStrength,
      slice: sliceSpec
        ? {
            mode: sliceSpec.rawMode,
            normal: sliceSpec.normal,
            center: sliceSpec.center,
            offset: sliceSpec.offset,
            thickness: sliceSpec.thickness,
            invert: sliceSpec.invert,
          }
        : null,
    };
    if (useCarve && bundle.cfg.carveMode === 'sphere') {
      const dir = new THREE.Vector3(...bundle.cfg.cameraDir).normalize();
      const cc = dir.multiplyScalar(bundle.cfg.carveCenterOffset ?? 7.2);
      surfOpts.carveCenter = [cc.x, cc.y, cc.z];
      surfOpts.carveRadius = bundle.cfg.carveRadius ?? 10.6;
    } else if (useCarve && bundle.cfg.carveMode === 'halfplane') {
      surfOpts.carveHalfDir = bundle.cfg.cameraDir;
      surfOpts.carveHalfOffset = bundle.cfg.carveHalfOffset ?? 0.4;
    }

    const geometry = buildMolecularSurfaceGeometry(surfaceAtoms, surfOpts);
    this._putBundleSurfaceCache(bundle, cacheKey, { geometry, metrics: null });
    this.surfaceMetrics = null;
    return geometry;
  }

  _putLigandSurfaceCache(bundle, cacheKey, geo) {
    if (!bundle) return;
    if (!bundle.ligandSurfaceCache) bundle.ligandSurfaceCache = new Map();
    if (bundle.ligandSurfaceCache.has(cacheKey)) {
      const prev = bundle.ligandSurfaceCache.get(cacheKey);
      bundle.ligandSurfaceCache.delete(cacheKey);
      if (prev && prev !== geo) {
        if (prev.boundsTree) prev.boundsTree = null;
        prev.dispose?.();
      }
    }
    const activeGeos = new Set();
    if (this.activeSceneGroup) {
      this.activeSceneGroup.traverse((o) => {
        if (o.isMesh && o.geometry) activeGeos.add(o.geometry);
      });
    }
    while (bundle.ligandSurfaceCache.size >= 4) {
      let evictedKey = null;
      let evictedGeo = null;
      for (const [k, v] of bundle.ligandSurfaceCache.entries()) {
        if (!activeGeos.has(v)) {
          evictedKey = k;
          evictedGeo = v;
          break;
        }
      }
      if (evictedKey === null) break;
      bundle.ligandSurfaceCache.delete(evictedKey);
      if (evictedGeo) {
        if (evictedGeo.boundsTree) evictedGeo.boundsTree = null;
        evictedGeo.dispose?.();
      }
    }
    bundle.ligandSurfaceCache.set(cacheKey, geo);
  }

  async _ensureLigandGeometryForAppearance(
    bundle,
    appearance,
    { forceBuildSurface = false, forceBuildCrystalRef = false } = {}
  ) {
    if (!bundle) return;
    const targetStyle = appearance?.ligandStyle || 'ball-and-stick';
    if (bundle.builtLigandStyle !== targetStyle) {
      const prevBase = bundle.ligandByElem;
      bundle.ligandByElem = buildLigandGeometryByElement(bundle.parsed.ligandAtoms, {
        style: targetStyle,
        isCrystalRef: false,
      });
      if (prevBase) {
        for (const geo of prevBase.values()) {
          if (geo?.boundsTree) geo.boundsTree = null;
          geo?.dispose?.();
        }
      }
      if (bundle.activePoseAtoms?.length) {
        const prevActive = bundle.activeLigandByElem;
        bundle.activeLigandByElem = buildLigandGeometryByElement(bundle.activePoseAtoms, {
          style: targetStyle,
          isCrystalRef: false,
        });
        if (prevActive) {
          for (const geo of prevActive.values()) {
            if (geo?.boundsTree) geo.boundsTree = null;
            geo?.dispose?.();
          }
        }
      }
      bundle.builtLigandStyle = targetStyle;
    }

    const targetCrystalStyle = appearance?.crystalLigandStyle || 'sticks';
    if (
      (bundle.showCrystalReference || bundle.hasCrystalReference || forceBuildCrystalRef) &&
      bundle.parsed.ligandAtoms?.length &&
      (!bundle.crystalRefByElem || bundle.builtCrystalRefStyle !== targetCrystalStyle)
    ) {
      const prevRef = bundle.crystalRefByElem;
      bundle.crystalRefByElem = buildLigandGeometryByElement(bundle.parsed.ligandAtoms, {
        style: targetCrystalStyle,
        isCrystalRef: true,
      });
      bundle.builtCrystalRefStyle = targetCrystalStyle;
      if (prevRef) {
        for (const geo of prevRef.values()) {
          if (geo?.boundsTree) geo.boundsTree = null;
          geo?.dispose?.();
        }
      }
    }

    if (targetStyle !== 'surface' || (!appearance?.components?.ligand?.visible && !forceBuildSurface)) {
      bundle.activeLigandSurfaceGeo = null;
      return;
    }

    if (bundle.suppressCrystalLigand && !bundle.activePoseAtoms?.length) {
      bundle.activeLigandSurfaceGeo = null;
      return;
    }

    const activeAtoms = bundle.activePoseAtoms?.length
      ? bundle.activePoseAtoms
      : bundle.parsed.ligandAtoms;
    if (!activeAtoms?.length) {
      bundle.activeLigandSurfaceGeo = null;
      return;
    }

    const ligSurfMode = appearance?.ligandSurfaceMode === 'vdw' ? 'vdw' : 'ses';
    const probeRadius = ligSurfMode === 'vdw' ? 0.0 : 1.4;
    const usePolarityUv =
      (appearance?.ligandSurfaceColorMode || 'polarity') === 'polarity' &&
      appearance?.components?.ligand?.colorMode !== 'uniform';
    const aoStrength = usePolarityUv ? 0 : Math.min(1, Math.max(0, Number(appearance?.ambientOcclusion ?? 0.62)));
    const aoTag = Math.round(aoStrength * 100);
    const poseKey = this.poseInfo
      ? `${this.poseInfo.runId}:${this._activeLigandId || 'native'}:${this.poseInfo.poseId}`
      : (bundle.suppressCrystalLigand ? 'no_pose' : 'crystal');
    const sliceSpec = this._resolveActiveSliceSpec(appearance);
    const sliceKeyPart = sliceSpec ? `|sl:${sliceSpec.cacheTag}` : '';
    const cacheKey = `${ligSurfMode}|${usePolarityUv ? 'pol' : 'uv3d'}|ao${aoTag}|${poseKey}|${this._activeLigandId || 'native'}${sliceKeyPart}`;
    if (!bundle.ligandSurfaceCache) bundle.ligandSurfaceCache = new Map();
    const cached = bundle.ligandSurfaceCache.get(cacheKey);
    if (cached) {
      bundle.ligandSurfaceCache.delete(cacheKey);
      bundle.ligandSurfaceCache.set(cacheKey, cached);
      bundle.activeLigandSurfaceGeo = cached;
      return;
    }

    if (this._surfaceProvider) {
      try {
        const chunk = await this._surfaceProvider({
          complex_id: bundle.complexKey,
          scope: 'ligand',
          mode: ligSurfMode,
          probe_radius: probeRadius,
          resolution: 0.22,
          chains: null,
          carve_mode: 'none',
          centered_ligand_coords: this._activeCenteredLigandCoords || null,
          ligand_id: this._activeLigandId || null,
          ligand_target_mode: this.poseInfo
            ? 'pose'
            : (bundle.suppressCrystalLigand ? 'none' : 'auto'),
          smooth_passes: 6,
          slice_mode: sliceSpec?.rustMode || null,
          slice_normal: sliceSpec?.normal || null,
          slice_center: sliceSpec?.center || null,
          slice_offset: sliceSpec?.offset || 0,
          slice_thickness: sliceSpec?.thickness || 14,
          slice_invert: Boolean(sliceSpec?.invert),
        });
        if (chunk && chunk.positions && chunk.indices) {
          const geo = meshChunkToBufferGeometry(chunk, { useSasaUv: usePolarityUv, aoStrength });
          this._putLigandSurfaceCache(bundle, cacheKey, geo);
          bundle.activeLigandSurfaceGeo = geo;
          return;
        }
      } catch (err) {
        console.warn('[StudioEngine] Rust ligand surface fallback to local EDT:', err);
      }
    }

    const fallbackGeo = buildMolecularSurfaceGeometry(activeAtoms, {
      mode: ligSurfMode,
      probeRadius,
      resolution: 0.25,
      smoothPasses: 5,
      useSasaUv: usePolarityUv,
      aoStrength,
      slice: sliceSpec
        ? {
            mode: sliceSpec.rawMode,
            normal: sliceSpec.normal,
            center: sliceSpec.center,
            offset: sliceSpec.offset,
            thickness: sliceSpec.thickness,
            invert: sliceSpec.invert,
          }
        : null,
    });
    this._putLigandSurfaceCache(bundle, cacheKey, fallbackGeo);
    bundle.activeLigandSurfaceGeo = fallbackGeo;
  }

  setComplexFromPdb(
    complexKey,
    complexInput,
    {
      presetKey = null,
      sceneAppearance = null,
      resetCamera = true,
      cameraSnapshot = null,
      applyPresetVisibility = false,
      metalAtoms = null,
      forceRebuild = false,
      fixedCenter = null,
      secondaryStructure = null,
    } = {}
  ) {
    this._pendingPose = null;
    this._pendingAppearance = null;
    return this._enqueueSceneOp(async () => {
      this.complexKey = complexKey;
      if (sceneAppearance) {
        this.sceneAppearance = normalizeSceneAppearance(sceneAppearance);
        this.presetKey = this.sceneAppearance.presetId;
      } else if (presetKey) {
        this.presetKey = presetKey;
        this.sceneAppearance = applyStylePresetToAppearance(this.sceneAppearance, presetKey, {
          applyVisibility: applyPresetVisibility,
          preserveLighting: false,
        });
      }

      this.stage = 'building-geometry';
      this.complete = false;
      this.oidnComplete = false;
      this.oidnProgress = 0;
      this.latestSamples = null;
      this.renderCompletedMs = null;
      this.poseInfo = null;
      this.surfaceMetrics = null;
      this._activeCenteredLigandCoords = null;
      this._activeLigandId = null;
      this._activeHasExternalTopology = false;
      this._activePoseMeta = null;
      this._poseOpEpoch += 1;
      this._emitUpdate();

      let bundle = this.cachedBundles.get(complexKey);
      const hasExplicitMetals = Array.isArray(metalAtoms) && metalAtoms.length > 0;
      const expectedMetalCount = hasExplicitMetals
        ? metalAtoms.length
        : (complexInput?.parsedComplex?.metal_atoms?.length || 0);
      if (bundle && forceRebuild) {
        this._disposeBundle(bundle);
        this.cachedBundles.delete(complexKey);
        bundle = null;
      } else if (bundle && complexInput?.parsedComplex) {
        const incomingSig = `${complexInput.parsedComplex.protein_atoms?.length || 0}:${complexInput.parsedComplex.ligand_atoms?.length || 0}:${expectedMetalCount}`;
        if (bundle.sig !== incomingSig) {
          this._disposeBundle(bundle);
          this.cachedBundles.delete(complexKey);
          bundle = null;
        }
      } else if (bundle && hasExplicitMetals && (bundle.parsed?.metalAtoms?.length || 0) !== metalAtoms.length) {
        this._disposeBundle(bundle);
        this.cachedBundles.delete(complexKey);
        bundle = null;
      }
      if (!bundle) {
        bundle = this._buildBundleFromInput(complexKey, complexInput, {
          metalAtoms,
          fixedCenter,
          secondaryStructure,
        });
      } else {
        // Touch LRU entry so the active complex stays at the tail of cachedBundles.
        this.cachedBundles.delete(complexKey);
        this.cachedBundles.set(complexKey, bundle);
        disposeGeometryMap(bundle.activeLigandByElem);
        bundle.activeLigandByElem = null;
        bundle.activePoseAtoms = null;
        bundle.activePocketKeySig = '';
        bundle.activeLigandSurfaceGeo = null;
        bundle.suppressCrystalLigand = false;
        bundle.hasCrystalReference = false;
        bundle.showCrystalReference = false;
        bundle.hbondFromPose = false;
        bundle.builtOverridesSig = '';
      }
      this.geometryBuildMs = bundle.buildMs;

      if (cameraSnapshot && this.camera && this.controls) {
        const snapBasis = computeBasisFromSnapshot(cameraSnapshot);
        const voMerged = normalizeViewOptics({
          ...this.sceneAppearance?.viewOptics,
          projection: cameraSnapshot.projection ?? this.sceneAppearance?.viewOptics?.projection,
          fovDeg: cameraSnapshot.fovDeg ?? this.sceneAppearance?.viewOptics?.fovDeg,
          orthoScale: cameraSnapshot.orthoScale ?? this.sceneAppearance?.viewOptics?.orthoScale,
        });
        this.sceneAppearance = normalizeSceneAppearance({
          ...this.sceneAppearance,
          viewOptics: voMerged,
        });
        this._applyCameraToControls(snapBasis, {
          fovDeg: voMerged.fovDeg,
          focusToOrigin: false,
        });
        await this._applySceneState(bundle, { resetCamera: false });
        return;
      }

      await this._applySceneState(bundle, { resetCamera });
    });
  }

  _resolveEffectiveAppearance(appearance = this.sceneAppearance) {
    const norm = normalizeSceneAppearance(appearance);
    if (norm.studioMode === 'artistic' || norm.scientificNeutralGuard === true) {
      return resolveEffectiveStudioAppearance(norm, { forEngine: true });
    }
    return {
      ...norm,
      effectiveStudioMode: 'scientific',
      artisticActive: false,
      activeArtisticStyleId: null,
      activeArtisticStyleName: null,
      activeLegacyCinematicId: null,
      scientificScalesAllowed: true,
    };
  }

  _isFreestyleLiveOverlayOnlyChange(prevApp, nextApp) {
    if (!prevApp || !nextApp) return false;
    const prevEff = this._resolveEffectiveAppearance(prevApp);
    const nextEff = this._resolveEffectiveAppearance(nextApp);
    if (!prevEff.freestyleActive || !nextEff.freestyleActive) return false;
    const stripOverlay = (eff) => {
      const fs = eff.freestyleDraft;
      if (!fs) return eff;
      return {
        ...eff,
        freestyleDraft: {
          ...fs,
          postFx: {
            toneMapping: fs.postFx?.toneMapping,
            exposure: fs.postFx?.exposure,
            includeLabels: fs.postFx?.includeLabels,
          },
          render: {
            ...fs.render,
            oidnCompareMode: 'after',
            oidnSplitPos: 0.5,
          },
        },
        artisticProfile: null,
        scientificSnapshot: null,
      };
    };
    return JSON.stringify(stripOverlay(prevEff)) === JSON.stringify(stripOverlay(nextEff));
  }

  _isLightingOnlyAppearanceChange(prevApp, nextApp) {
    if (!prevApp || !nextApp) return false;
    const prevEff = this._resolveEffectiveAppearance(prevApp);
    const nextEff = this._resolveEffectiveAppearance(nextApp);
    if (prevEff.presetId !== nextEff.presetId) return false;
    if (prevEff.effectiveStudioMode !== nextEff.effectiveStudioMode) return false;
    if (prevEff.freestyleActive || nextEff.freestyleActive) return false;
    if (prevEff.activeArtisticStyleId !== nextEff.activeArtisticStyleId) return false;
    if (prevEff.activeLegacyCinematicId !== nextEff.activeLegacyCinematicId) return false;
    const strip = (app) => {
      const {
        lighting: _l,
        shadowStrength: _ss,
        lightRig: _lr,
        background: _bg,
        backgroundHex: _bgh,
        artisticProfile: ap,
        scientificSnapshot: _snap,
        ...rest
      } = app;
      if (ap && typeof ap === 'object') {
        const {
          lighting: _al,
          shadowStrength: _ass,
          lightRig: _alr,
          background: _abg,
          backgroundHex: _abgh,
          ...apRest
        } = ap;
        return { ...rest, artisticProfile: apRest };
      }
      return rest;
    };
    return JSON.stringify(strip(prevEff)) === JSON.stringify(strip(nextEff));
  }

  _canSyncLightsInPlace(env) {
    const expectedLights = env?.lights?.length || 0;
    if (!expectedLights || !this.activeLights?.length) return false;
    if (this.renderBackend === 'webgl2') {
      const dirCount = this.activeLights.filter((l) => l?.isDirectionalLight).length;
      return dirCount === expectedLights;
    }
    return this.activeLights.length === expectedLights;
  }

  _syncLightsInPlace(basis, env, bundle = null) {
    if (!basis || !env) return;
    const { anchor, rigScale, shadowHalf, shadowFar } = this._getProteinRigAnchorAndScale(bundle);
    if (this.renderBackend === 'webgl2') {
      const shStrength = Number.isFinite(Number(env.shadowStrength))
        ? Math.min(1.0, Math.max(0.0, Number(env.shadowStrength)))
        : 0.5;
      const scale =
        env.hdri === 'sculpted-studio'
          ? 0.115
          : env.hdri === 'light-lab'
            ? 0.24
            : 0.20;
      const shadowsEnabled = this.sceneAppearance?.castShadows !== false && shStrength > 0.02;
      const shadowsOn = Boolean(shadowsEnabled && this.renderer?.shadowMap?.enabled);
      let dirIdx = 0;
      for (const light of this.activeLights) {
        if (!light?.isDirectionalLight) continue;
        const lc = env.lights?.[dirIdx];
        const curIdx = dirIdx;
        dirIdx += 1;
        if (!lc) continue;
        const effInt = Number.isFinite(Number(lc.webglIntensity)) ? Number(lc.webglIntensity) : lc.intensity;
        const isOff = lc.enabled === false || effInt <= 0.0001;
        const intensity = isOff ? 0 : Math.min(4.2, Math.max(0.05, effInt * scale));
        light.color?.setHex?.(lc.color);
        light.intensity = intensity;
        light.visible = !isOff;
        const [sr, su, sf] = lc.studioPos;
        light.position
          .copy(anchor)
          .addScaledVector(basis.right, sr * rigScale)
          .addScaledVector(basis.up, su * rigScale)
          .addScaledVector(basis.forward, sf * rigScale);
        if (light.target) {
          light.target.position.copy(anchor);
          light.target.updateMatrixWorld(true);
        }
        if (curIdx === 0) {
          light.castShadow = Boolean(shadowsOn && !isOff);
          if (light.shadow) {
            const sizeScale = Number.isFinite(Number(lc.sizeScale)) ? Number(lc.sizeScale) : 1.0;
            light.shadow.radius = Math.round(Math.max(0.8, Math.min(12.0, (4.4 - shStrength * 3.1) * sizeScale)) * 10) / 10;
            if (light.shadow.camera) {
              light.shadow.camera.left = -shadowHalf;
              light.shadow.camera.right = shadowHalf;
              light.shadow.camera.top = shadowHalf;
              light.shadow.camera.bottom = -shadowHalf;
              light.shadow.camera.far = shadowFar;
              light.shadow.camera.updateProjectionMatrix?.();
            }
          }
        }
        light.updateMatrixWorld(true);
      }
      return;
    }

    for (let i = 0; i < env.lights.length; i += 1) {
      const lc = env.lights[i];
      const light = this.activeLights[i];
      if (!light) continue;
      light.color?.setHex?.(lc.color);
      light.intensity = lc.enabled === false ? 0 : lc.intensity;
      light.width = lc.w * rigScale;
      light.height = lc.h * rigScale;
      const [sr, su, sf] = lc.studioPos;
      light.position
        .copy(anchor)
        .addScaledVector(basis.right, sr * rigScale)
        .addScaledVector(basis.up, su * rigScale)
        .addScaledVector(basis.forward, sf * rigScale);
      light.lookAt(anchor);
      light.updateMatrixWorld(true);
    }
    if (this.triangles > 0 && this.pathTracer?.scene) {
      this.pathTracer.updateLights?.();
    }
  }

  _applyLightingOnlyUpdate(bundle) {
    const prevEnv = this.activeMatSet;
    const effective = this._resolveEffectiveAppearance(this.sceneAppearance);
    const env = resolveStudioEnvironment(effective);
    const isTransparentNow = Boolean(
      this.transparentBackground || effective?.background === 'transparent' || env.transparent
    );
    const envChanged =
      !prevEnv ||
      prevEnv.hdri !== env.hdri ||
      prevEnv.envIntensity !== env.envIntensity ||
      prevEnv.bgColor !== env.bgColor ||
      prevEnv.shadowStrength !== env.shadowStrength ||
      Boolean(prevEnv.transparent) !== isTransparentNow;

    this.activeMatSet = { ...env, transparent: isTransparentNow };
    if (!envChanged && this._canSyncLightsInPlace(env)) {
      this._syncLightsInPlace(this.activeBasis, env, bundle);
    } else {
      this._applyLightingForBasis(this.activeBasis, {
        syncPathTracer: this.renderBackend === 'webgpu' && this.triangles > 0,
        bundle,
      });
    }

    if (this.renderer) {
      this.renderer.toneMapping = env.toneMapping;
      this.renderer.toneMappingExposure = env.exposure;
    }
    this._syncCameraProjectionParams(this.sceneAppearance.viewOptics, { env });

    if (this.renderBackend === 'webgl2') {
      const tRender0 = performance.now();
      this._renderWebGLNow();
      this.renderStartMs = tRender0;
      this.renderCompletedMs = Math.max(1, Math.round(performance.now() - tRender0));
      this.stage = this.triangles > 0 ? 'complete' : 'empty';
      this.complete = this.triangles > 0;
    } else if (this.triangles > 0) {
      this.complete = false;
      this.oidnComplete = false;
      this.oidnProgress = 0;
      this.latestSamples = null;
      this.renderCompletedMs = null;
      this.renderStartMs = performance.now();
      this.stage = 'rendering';
      this._renderStudioFogOverlay();
    }
    this._emitUpdate();
  }

  setSceneAppearance(appearance, { resetCamera = false } = {}) {
    this._pendingAppearance = {
      appearance,
      resetCamera: Boolean(this._pendingAppearance?.resetCamera || resetCamera),
    };
    if (this._appearanceDrainPromise) {
      return this._appearanceDrainPromise;
    }
    const drain = this._enqueueSceneOp(async () => {
      while (this._pendingAppearance && !this._disposed) {
        const next = this._pendingAppearance;
        this._pendingAppearance = null;
        const prevAppearance = this.sceneAppearance ? normalizeSceneAppearance(this.sceneAppearance) : null;
        const nextAppearance = normalizeSceneAppearance(next.appearance);
        this.sceneAppearance = nextAppearance;
        this.presetKey = this.sceneAppearance.presetId;
        const bundle = this.cachedBundles.get(this.complexKey);
        if (!bundle) continue;
        bundle.showCrystalReference = Boolean(
          bundle.hasCrystalReference && this.sceneAppearance.components.crystalLigand?.visible
        );

        if (
          !next.resetCamera &&
          Boolean(this.activeSceneGroup && this.activeBasis && this.scene) &&
          this._isFreestyleLiveOverlayOnlyChange(prevAppearance, nextAppearance)
        ) {
          const eff = this._resolveEffectiveAppearance(nextAppearance);
          const fs = eff.freestyleDraft;
          this._freestylePostFx = fs?.postFx || null;
          if (fs?.render) {
            this._oidnCompareMode = ['after', 'before', 'split'].includes(fs.render.oidnCompareMode)
              ? fs.render.oidnCompareMode
              : 'after';
            this._oidnSplitPos = Math.max(0.05, Math.min(0.95, Number(fs.render.oidnSplitPos ?? 0.5)));
          }
          this._syncLiveCanvasPostFxPreview();
          this._emitUpdate();
          continue;
        }

        const canFastLightUpdate =
          !next.resetCamera &&
          Boolean(this.activeSceneGroup && this.activeBasis && this.scene) &&
          (this.renderBackend === 'webgl2' || Boolean(this.pathTracer?.scene)) &&
          this._isLightingOnlyAppearanceChange(prevAppearance, nextAppearance);

        if (canFastLightUpdate) {
          this._applyLightingOnlyUpdate(bundle);
          continue;
        }

        this._syncBundleResidueOverrides(bundle, this.sceneAppearance);

        await this._applySceneState(bundle, { resetCamera: next.resetCamera });
        if (this._pendingAppearance) {
          this._sceneBusy = false;
          try {
            await this._waitForCompilerIdle();
          } finally {
            this._sceneBusy = true;
          }
        }
      }
    }).finally(() => {
      if (this._appearanceDrainPromise === drain) {
        this._appearanceDrainPromise = null;
      }
    });
    this._appearanceDrainPromise = drain;
    return drain;
  }

  setPreset(
    presetKey,
    {
      resetCamera = false,
      applyVisibility = false,
      activeSceneSnapshot = null,
      preserveLighting = true,
    } = {}
  ) {
    this._pendingAppearance = null;
    return this._enqueueSceneOp(async () => {
      this.presetKey = presetKey;
      this.sceneAppearance = applyStylePresetToAppearance(this.sceneAppearance, presetKey, {
        applyVisibility,
        activeSceneSnapshot,
        preserveLighting,
      });
      const bundle = this.cachedBundles.get(this.complexKey);
      if (!bundle) return;
      bundle.showCrystalReference = Boolean(
        bundle.hasCrystalReference && this.sceneAppearance.components.crystalLigand?.visible
      );
      await this._applySceneState(bundle, { resetCamera });
    });
  }

  setLabelLayer(labelLayer, { onLabelOffsetChange = null } = {}) {
    this._labelLayerEl = labelLayer || null;
    this._labelSvgEl = null;
    this._labelChipEls = [];
    if (typeof onLabelOffsetChange === 'function') {
      this._onLabelOffsetChange = onLabelOffsetChange;
    }
    this._renderStudioOverlayLabels();
  }

  setLabelOffsetCallback(cb) {
    this._onLabelOffsetChange = typeof cb === 'function' ? cb : null;
  }

  setOverlayLabels(spec = {}) {
    if (!spec || typeof spec !== 'object') return;
    const nextOffsets =
      spec.labelOffsets && typeof spec.labelOffsets === 'object'
        ? { ...spec.labelOffsets }
        : this._overlayLabels.labelOffsets || {};
    this._overlayLabels = {
      residueLabels: Array.isArray(spec.residueLabels)
        ? spec.residueLabels
        : this._overlayLabels.residueLabels,
      measurements: Array.isArray(spec.measurements)
        ? spec.measurements
        : this._overlayLabels.measurements,
      labelOffsets: nextOffsets,
      style: spec.style || this._overlayLabels.style || 'halo',
      fontSize: Number.isFinite(Number(spec.fontSize))
        ? Number(spec.fontSize)
        : this._overlayLabels.fontSize || 12,
      color: spec.color || this._overlayLabels.color || '#16202e',
      visible: spec.visible !== undefined ? Boolean(spec.visible) : this._overlayLabels.visible,
    };
    this._renderStudioOverlayLabels();
  }

  _projectCrystalCoordToScreen(coords, width, height) {
    if (!this.camera || !Array.isArray(coords) || coords.length < 3 || width <= 0 || height <= 0) {
      return null;
    }
    const c = this.getLigandCentroid();
    const v = new THREE.Vector3(
      Number(coords[0]) - c[0],
      Number(coords[1]) - c[1],
      Number(coords[2]) - c[2]
    );
    this.camera.updateMatrixWorld(true);
    v.project(this.camera);
    if (!Number.isFinite(v.x) || !Number.isFinite(v.y) || v.z < -1 || v.z > 1) {
      return null;
    }
    const x = (v.x * 0.5 + 0.5) * width;
    const y = (-v.y * 0.5 + 0.5) * height;
    if (x < -80 || x > width + 80 || y < -40 || y > height + 40) {
      return null;
    }
    return { x, y };
  }

  _getVisibleOverlayResidueLabels() {
    const rawResItems = this._overlayLabels.residueLabels || [];
    const roHiddenSet = new Set(normalizeResidueOverrides(this.sceneAppearance?.residueOverrides).hidden);
    if (roHiddenSet.size === 0) return rawResItems;
    return rawResItems.filter((lbl) => {
      const rk = normalizeResidueKey(lbl.key);
      return !rk || !roHiddenSet.has(rk);
    });
  }

  _ensureStudioLabelLayerDom(layer) {
    if (!layer || typeof document === 'undefined') return null;
    if (!this._labelSvgEl || this._labelSvgEl.parentNode !== layer) {
      const SVG_NS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('class', 'kite-studio-overlay-svg');
      svg.setAttribute('aria-hidden', 'true');
      Object.assign(svg.style, {
        position: 'absolute',
        inset: '0',
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        overflow: 'visible',
      });
      layer.insertBefore(svg, layer.firstChild || null);
      this._labelSvgEl = svg;
    }
    return this._labelSvgEl;
  }

  _startStudioLabelDrag(ev, chipEl) {
    if (!ev || ev.button !== 0 || !chipEl) return;
    const offsetKey = chipEl.dataset.offsetKey;
    const ax = Number(chipEl.dataset.anchorX);
    const ay = Number(chipEl.dataset.anchorY);
    const curX = Number(chipEl.dataset.posX);
    const curY = Number(chipEl.dataset.posY);
    if (!offsetKey || !Number.isFinite(ax) || !Number.isFinite(ay)) return;
    ev.stopPropagation();
    ev.preventDefault();

    const startClientX = Number(ev.clientX || 0);
    const startClientY = Number(ev.clientY || 0);
    const baseDx = Number.isFinite(curX) ? curX - ax : 0;
    const baseDy = Number.isFinite(curY) ? curY - ay : 0;
    let moved = false;
    let lastDx = baseDx;
    let lastDy = baseDy;
    chipEl.style.cursor = 'grabbing';

    const onMove = (moveEv) => {
      if (this._disposed) return;
      const dx = Math.round(Math.max(-600, Math.min(600, baseDx + (moveEv.clientX - startClientX))) * 10) / 10;
      const dy = Math.round(Math.max(-600, Math.min(600, baseDy + (moveEv.clientY - startClientY))) * 10) / 10;
      if (Math.abs(moveEv.clientX - startClientX) > 2 || Math.abs(moveEv.clientY - startClientY) > 2) {
        moved = true;
      }
      lastDx = dx;
      lastDy = dy;
      this._overlayLabels.labelOffsets = {
        ...(this._overlayLabels.labelOffsets || {}),
        [offsetKey]: [dx, dy],
      };
      this._renderStudioOverlayLabels();
    };

    const cleanup = () => {
      chipEl.style.cursor = 'grab';
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      this._labelDragState = null;
    };

    const onUp = () => {
      cleanup();
      if (moved) {
        this._onLabelOffsetChange?.(offsetKey, [lastDx, lastDy]);
      }
    };

    this._labelDragState = { cleanup };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }

  _renderStudioOverlayLabels() {
    const layer = this._labelLayerEl;
    if (!layer) return;
    if (!this.camera || !this.canvas || this._disposed || !this._overlayLabels.visible) {
      if (this._labelSvgEl) this._labelSvgEl.innerHTML = '';
      for (const chip of this._labelChipEls) chip.style.display = 'none';
      return;
    }

    const width = this.canvas.clientWidth || this.canvas.width || 0;
    const height = this.canvas.clientHeight || this.canvas.height || 0;
    if (width <= 0 || height <= 0) {
      if (this._labelSvgEl) this._labelSvgEl.innerHTML = '';
      for (const chip of this._labelChipEls) chip.style.display = 'none';
      return;
    }

    const svgEl = this._ensureStudioLabelLayerDom(layer);
    const resItems = this._getVisibleOverlayResidueLabels();
    const measItems = this._overlayLabels.measurements || [];
    const styleKind = this._overlayLabels.style || 'halo';
    const fontSize = this._overlayLabels.fontSize || 12;
    const textColor = this._overlayLabels.color || '#16202e';

    const layout = buildStudioOverlayLayout({
      residueLabels: resItems,
      measurements: measItems,
      projectCoord: (coords) => this._projectCrystalCoordToScreen(coords, width, height),
      width,
      height,
      fontSize,
      style: styleKind,
      labelOffsets: this._overlayLabels.labelOffsets,
      dpr: 1,
      offsetScaleX: 1,
      offsetScaleY: 1,
    });

    // 1. Render crisp SVG vector overlay (dashed distance lines, angle/dihedral arcs, dots, leader lines)
    if (svgEl) {
      svgEl.setAttribute('viewBox', `0 0 ${width} ${height}`);
      const parts = [];
      for (const vec of layout.measurementVectors) {
        for (const seg of vec.lines) {
          const dashAttr = seg.dashed ? ' stroke-dasharray="6 4"' : '';
          const lw = seg.weight.toFixed(2);
          const haloLw = (seg.weight + 2.2).toFixed(2);
          parts.push(
            `<line x1="${seg.x1.toFixed(1)}" y1="${seg.y1.toFixed(1)}" x2="${seg.x2.toFixed(1)}" y2="${seg.y2.toFixed(1)}" stroke="rgba(255,255,255,0.85)" stroke-width="${haloLw}" stroke-linecap="round"${dashAttr}/>`
          );
          parts.push(
            `<line x1="${seg.x1.toFixed(1)}" y1="${seg.y1.toFixed(1)}" x2="${seg.x2.toFixed(1)}" y2="${seg.y2.toFixed(1)}" stroke="${vec.stroke}" stroke-width="${lw}" stroke-linecap="round"${dashAttr}/>`
          );
        }
        if (vec.arc.length >= 2) {
          const ptsStr = vec.arc.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
          parts.push(
            `<polyline points="${ptsStr}" fill="none" stroke="rgba(255,255,255,0.82)" stroke-width="3.65" stroke-linecap="round" stroke-linejoin="round"/>`
          );
          parts.push(
            `<polyline points="${ptsStr}" fill="none" stroke="${vec.stroke}" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"/>`
          );
        }
        for (const pt of vec.atoms) {
          parts.push(
            `<circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="4.4" fill="#ffffff"/>`
          );
          parts.push(
            `<circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="3.1" fill="${vec.stroke}"/>`
          );
        }
      }

      const pushLeader = (leader, strokeColor) => {
        if (!leader) return;
        parts.push(
          `<line x1="${leader.x1.toFixed(1)}" y1="${leader.y1.toFixed(1)}" x2="${leader.x2.toFixed(1)}" y2="${leader.y2.toFixed(1)}" stroke="rgba(255,255,255,0.72)" stroke-width="2.2" stroke-linecap="round"/>`
        );
        parts.push(
          `<line x1="${leader.x1.toFixed(1)}" y1="${leader.y1.toFixed(1)}" x2="${leader.x2.toFixed(1)}" y2="${leader.y2.toFixed(1)}" stroke="${strokeColor}" stroke-width="0.95" stroke-linecap="round"/>`
        );
        parts.push(
          `<circle cx="${leader.x1.toFixed(1)}" cy="${leader.y1.toFixed(1)}" r="1.8" fill="${strokeColor}"/>`
        );
      };
      for (const item of layout.residueItems) {
        pushLeader(item.leader, 'rgba(22, 32, 46, 0.52)');
      }
      for (const item of layout.measurementItems) {
        pushLeader(item.leader, item.border || 'rgba(22, 32, 46, 0.52)');
      }
      svgEl.innerHTML = parts.join('');
    }

    // 2. Render interactive draggable label & measurement badge chips
    const total = layout.residueItems.length + layout.measurementItems.length;
    while (this._labelChipEls.length < total) {
      const el = document.createElement('div');
      el.className = 'kite-studio-overlay-chip';
      Object.assign(el.style, {
        position: 'absolute',
        left: '0',
        top: '0',
        pointerEvents: 'auto',
        cursor: 'grab',
        userSelect: 'none',
        touchAction: 'none',
        whiteSpace: 'nowrap',
        display: 'none',
        fontFamily: '"Segoe UI", system-ui, -apple-system, sans-serif',
      });
      el.title = 'Drag to reposition · Double-click to reset';
      el.addEventListener('pointerdown', (ev) => this._startStudioLabelDrag(ev, el));
      el.addEventListener('dblclick', (ev) => {
        ev.stopPropagation();
        ev.preventDefault();
        const key = el.dataset.offsetKey;
        if (!key || !this._overlayLabels.labelOffsets?.[key]) return;
        const next = { ...(this._overlayLabels.labelOffsets || {}) };
        delete next[key];
        this._overlayLabels.labelOffsets = next;
        this._renderStudioOverlayLabels();
        this._onLabelOffsetChange?.(key, null);
      });
      layer.appendChild(el);
      this._labelChipEls.push(el);
    }
    for (let i = total; i < this._labelChipEls.length; i++) {
      this._labelChipEls[i].style.display = 'none';
    }

    let idx = 0;
    for (const item of layout.residueItems) {
      const el = this._labelChipEls[idx++];
      el.dataset.offsetKey = item.offsetKey;
      el.dataset.anchorX = String(item.ax);
      el.dataset.anchorY = String(item.ay);
      el.dataset.posX = String(item.x);
      el.dataset.posY = String(item.y);
      el.classList.toggle('is-custom-offset', Boolean(item.isCustomOffset));
      el.textContent = item.text;
      el.style.fontFamily = '"Segoe UI", system-ui, -apple-system, sans-serif';
      el.style.fontSize = `${fontSize}px`;
      el.style.fontWeight = '700';
      el.style.color = textColor;
      if (styleKind === 'pill') {
        el.style.background = 'rgba(255, 255, 255, 0.94)';
        el.style.border = '1px solid #c2ccda';
        el.style.borderRadius = '999px';
        el.style.padding = '1px 6px';
        el.style.boxShadow = '0 1px 4px rgba(15, 23, 42, 0.14)';
        el.style.textShadow = 'none';
      } else {
        el.style.background = 'transparent';
        el.style.border = 'none';
        el.style.borderRadius = '4px';
        el.style.padding = '1px 3px';
        el.style.boxShadow = 'none';
        el.style.textShadow =
          '0 0 3px #ffffff, 1px 0 2px #ffffff, -1px 0 2px #ffffff, 0 1px 2px #ffffff, 0 -1px 2px #ffffff';
      }
      el.style.transform = `translate(${item.x.toFixed(1)}px, ${item.y.toFixed(1)}px) translate(-50%, -50%)`;
      el.style.display = 'block';
    }

    for (const item of layout.measurementItems) {
      const el = this._labelChipEls[idx++];
      el.dataset.offsetKey = item.offsetKey;
      el.dataset.anchorX = String(item.ax);
      el.dataset.anchorY = String(item.ay);
      el.dataset.posX = String(item.x);
      el.dataset.posY = String(item.y);
      el.classList.toggle('is-custom-offset', Boolean(item.isCustomOffset));
      el.textContent = item.text;
      el.style.fontFamily = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      el.style.fontSize = '11px';
      el.style.fontWeight = '600';
      el.style.color = item.accent;
      el.style.background = 'rgba(255, 255, 255, 0.96)';
      el.style.border = `1px solid ${item.border}`;
      el.style.borderRadius = '999px';
      el.style.padding = '2px 7px';
      el.style.boxShadow = '0 2px 6px rgba(15, 23, 42, 0.12)';
      el.style.textShadow = 'none';
      el.style.transform = `translate(${item.x.toFixed(1)}px, ${item.y.toFixed(1)}px) translate(-50%, -50%)`;
      el.style.display = 'block';
    }
  }

  /**
   * Returns `[cx, cy, cz]` of the active complex's original PDB ligand centroid
   * so `@kite-studio/scene` can convert seamlessly between Mol* crystal coordinates
   * and StudioEngine's ligand-centered coordinate frame.
   */
  getLigandCentroid() {
    const bundle = this.cachedBundles.get(this.complexKey);
    const c = bundle?.parsed?.originalCentroid || bundle?.parsed?.center;
    if (!c) return [0, 0, 0];
    return [c.x, c.y, c.z];
  }

  /**
   * Returns `{ position, target, up, fovDeg, projection, orthoScale }` in StudioEngine's ligand-centered coordinate frame.
   */
  getCameraSnapshot() {
    if (!this.camera || !this.controls) return null;
    this.camera.updateMatrixWorld(true);
    const actualUp = new THREE.Vector3(0, 1, 0)
      .applyQuaternion(this.camera.quaternion)
      .normalize();
    const vo = normalizeViewOptics(this.sceneAppearance?.viewOptics);
    return {
      position: [this.camera.position.x, this.camera.position.y, this.camera.position.z],
      target: [this.controls.target.x, this.controls.target.y, this.controls.target.z],
      up: [actualUp.x, actualUp.y, actualUp.z],
      fovDeg: this._perspCamera ? this._perspCamera.fov : (this.camera.fov ?? vo.fovDeg),
      projection: this.camera.isOrthographicCamera ? 'orthographic' : 'perspective',
      orthoScale: vo.orthoScale,
    };
  }

  _syncCameraProjectionParams(voInput = this.sceneAppearance?.viewOptics, { env = this.activeMatSet } = {}) {
    if (!this.camera || !this.controls) return false;
    const vo = normalizeViewOptics(voInput);
    const wantsOrtho = vo.projection === 'orthographic';
    const targetCam = wantsOrtho && this._orthoCamera ? this._orthoCamera : (this._perspCamera || this.camera);
    let swapped = false;

    if (targetCam && this.camera !== targetCam) {
      targetCam.position.copy(this.camera.position);
      targetCam.up.copy(this.camera.up);
      targetCam.quaternion.copy(this.camera.quaternion);
      targetCam.zoom = 1;
      const savedTarget = this.controls.target.clone();
      this.camera = targetCam;
      this._initTrackballControls(this.canvas, savedTarget);
      if (this.renderBackend === 'webgpu' && this.pathTracer?.scene) {
        this.pathTracer.setCamera(this.camera);
      }
      swapped = true;
    }

    const w = this._logicalWidth || this.canvas?.clientWidth || this.canvas?.width || 800;
    const h = this._logicalHeight || this.canvas?.clientHeight || this.canvas?.height || 600;
    const aspect = Math.max(0.1, w / Math.max(1, h));

    if (this._perspCamera) {
      this._perspCamera.fov = vo.fovDeg;
      this._perspCamera.aspect = aspect;
      this._perspCamera.fStop = vo.dofEnabled ? vo.dofFStop : (env?.fStop ?? 16.0);
    }
    if (this._orthoCamera) {
      const halfH = Math.max(2, vo.orthoScale * 0.5);
      const halfW = halfH * aspect;
      this._orthoCamera.top = halfH;
      this._orthoCamera.bottom = -halfH;
      this._orthoCamera.left = -halfW;
      this._orthoCamera.right = halfW;
      this._orthoCamera.zoom = 1;
    }

    const dist = this.camera.position.distanceTo(this.controls.target);
    if (vo.slabEnabled) {
      const nearOff = Math.min(vo.slabNearOffset, vo.slabFarOffset - 0.5);
      const farOff = Math.max(vo.slabFarOffset, nearOff + 0.5);
      this.camera.near = Math.max(0.2, dist + nearOff);
      this.camera.far = Math.max(this.camera.near + 0.5, dist + farOff);
    } else {
      this.camera.near = 0.2;
      this.camera.far = Math.max(500, Math.ceil(dist * 4));
    }
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld(true);
    this._syncCameraFocusDistance();
    return swapped;
  }

  _syncWebglClippingPlanes(voInput = this.sceneAppearance?.viewOptics) {
    if (this.renderBackend !== 'webgl2' || !this.renderer) return;
    const vo = normalizeViewOptics(voInput);
    const clipSpec = buildStudioClipPlanes(vo, this.getCameraSnapshot(), {
      includeSlab: vo.slabEnabled,
      includeSlice: vo.sliceMode !== 'none' && vo.sliceAffectAtoms,
      sliceCenter: this._getActiveSliceCenter(),
    });
    if ('clippingPlanes' in this.renderer) {
      this.renderer.clippingPlanes =
        clipSpec.isActive && !clipSpec.invertedSlab && !clipSpec.sphere
          ? clipSpec.planes
          : [];
    }
  }

  _scheduleViewSliceRebuildOnSettle() {
    const vo = normalizeViewOptics(this.sceneAppearance?.viewOptics);
    if (!vo.sliceMode || vo.sliceMode === 'none') return;
    if (vo.sliceMode !== 'view-plane' && vo.sliceMode !== 'view-slab' && vo.sliceMode !== 'pocket-sphere') return;
    const snap = this.getCameraSnapshot();
    if (!snap) return;
    const fx = snap.target[0] - snap.position[0];
    const fy = snap.target[1] - snap.position[1];
    const fz = snap.target[2] - snap.position[2];
    const fLen = Math.hypot(fx, fy, fz) || 1;
    const fwd = [fx / fLen, fy / fLen, fz / fLen];
    if (this._lastViewForward) {
      const dot = fwd[0] * this._lastViewForward[0] + fwd[1] * this._lastViewForward[1] + fwd[2] * this._lastViewForward[2];
      if (dot > 0.998) return;
    }
    this._lastViewForward = fwd;
    const bundle = this.cachedBundles.get(this.complexKey);
    if (!bundle) return;
    if (this._sliceRebuildTimer) clearTimeout(this._sliceRebuildTimer);
    this._sliceRebuildTimer = setTimeout(() => {
      this._sliceRebuildTimer = null;
      if (this._disposed) return;
      this._enqueueSceneOp(async () => {
        const b = this.cachedBundles.get(this.complexKey);
        if (b && !this._disposed) {
          await this._applySceneState(b, { resetCamera: false });
        }
      });
    }, 110);
  }

  _applyCameraToControls(basis, { fovDeg = null, focusToOrigin = false } = {}) {
    if (!this.camera || !this.controls) return;
    this._levelAnim = null;
    this._pointerDragging = false;
    this._wheelActive = false;
    this._pendingCameraSettle = false;
    const curVo = normalizeViewOptics(this.sceneAppearance?.viewOptics);
    const resolvedFov = Number.isFinite(fovDeg) && fovDeg >= 10 && fovDeg <= 120 ? fovDeg : curVo.fovDeg;
    if (Number.isFinite(fovDeg) && fovDeg >= 10 && fovDeg <= 120 && Math.abs(resolvedFov - curVo.fovDeg) > 0.05) {
      this.sceneAppearance = normalizeSceneAppearance({
        ...this.sceneAppearance,
        viewOptics: { ...curVo, fovDeg: resolvedFov },
      });
    }
    if (this._perspCamera) this._perspCamera.fov = resolvedFov;
    const distToTarget = basis.pos.distanceTo(basis.target);
    const distToOrigin = basis.pos.length();
    const defaultFocusDist = Math.max(1.0, focusToOrigin ? distToOrigin : (distToTarget || distToOrigin));

    this._suppressControlsChange = true;
    try {
      this.camera.up.copy(basis.up);
      this.camera.position.copy(basis.pos);
      this.camera.lookAt(basis.target);
      this._initTrackballControls(this.canvas, basis.target);
      this.camera.up.copy(basis.up);
      this.camera.position.copy(basis.pos);
      this.camera.lookAt(basis.target);
      if (this.controls) {
        this.controls.target.copy(basis.target);
        this.controls.update();
      }
      this._syncCameraProjectionParams(this.sceneAppearance?.viewOptics);
      if (this.trackOrbitCenterFocus && !Array.isArray(this.focusWorldPoint)) {
        const voNow = normalizeViewOptics(this.sceneAppearance?.viewOptics);
        const fDist = Math.max(0.5, defaultFocusDist + voNow.focusOffset);
        if (this._perspCamera) this._perspCamera.focusDistance = fDist;
        if ('focusDistance' in this.camera) this.camera.focusDistance = fDist;
      }
      this.activeBasis = basis;
    } finally {
      this._suppressControlsChange = false;
    }
  }

  _applyLightingForBasis(basis, { lookTarget = null, syncPathTracer = false, bundle = null } = {}) {
    const matSet = this.activeMatSet;
    if (!matSet || !this.scene) return;

    this.activeBasis = basis;
    const { anchor, rigScale, shadowHalf, shadowFar } = this._getProteinRigAnchorAndScale(bundle);
    const aimPoint = lookTarget || anchor;
    const prevEnvTex = this.activeEnvTex;
    const prevEnvPmrem = this._activeEnvPMREM;
    const prevGradBg = this._gradientBgTex;
    this._gradientBgTex = null;

    const hdriRotRad = ((Number(matSet.hdriRotationDeg ?? 0) || 0) * Math.PI) / 180;
    const rotatedBasis =
      Math.abs(hdriRotRad) > 1e-4
        ? {
            forward: basis.forward.clone().applyAxisAngle(basis.up, hdriRotRad).normalize(),
            right: basis.right.clone().applyAxisAngle(basis.up, hdriRotRad).normalize(),
            up: basis.up.clone(),
          }
        : basis;
    const useCustomHdri = Boolean(matSet.hdriPreset === 'custom-file' && this._customHdriTex);
    const isTransparentBg = Boolean(
      this.transparentBackground ||
        this.sceneAppearance?.background === 'transparent' ||
        matSet.backgroundMode === 'transparent' ||
        matSet.transparent
    );
    const applySceneBackground = (envTexForBg) => {
      if (isTransparentBg) {
        this.scene.background = null;
        this.renderer?.setClearColor?.(0x000000, 0);
      } else if (matSet.backgroundMode === 'hdri' || matSet.hdriVisible) {
        this.scene.background = envTexForBg || new THREE.Color(matSet.bgColor);
        this.renderer?.setClearColor?.(matSet.bgColor, 1);
      } else if (matSet.backgroundMode === 'gradient') {
        const gTex = createGradientBackgroundTexture(
          matSet.backgroundGradientTop,
          matSet.backgroundGradientBottom,
          matSet.backgroundGradientAngleDeg,
          this.renderBackend === 'webgpu' ? basis : null
        );
        this._gradientBgTex = gTex;
        this.scene.background = gTex;
        this.renderer?.setClearColor?.(matSet.bgColor, 1);
      } else {
        this.scene.background = new THREE.Color(matSet.bgColor);
        this.renderer?.setClearColor?.(matSet.bgColor, 1);
      }
      if (prevGradBg && prevGradBg !== this._gradientBgTex) {
        try {
          prevGradBg.dispose();
        } catch {}
      }
    };
    if (this.scene.environmentRotation) {
      this.scene.environmentRotation.set(0, hdriRotRad, 0);
    }
    if (this.scene.backgroundRotation) {
      this.scene.backgroundRotation.set(0, hdriRotRad, 0);
    }

    if (this.renderBackend === 'webgl2') {
      const rawEnvTex = useCustomHdri ? this._customHdriTex : createStudioHDRI(matSet.hdri, rotatedBasis);
      let pmremTarget = null;
      if (this._pmremGenerator) {
        try {
          pmremTarget = this._pmremGenerator.fromEquirectangular(rawEnvTex);
        } catch {
          pmremTarget = null;
        }
      }
      if (!useCustomHdri) {
        rawEnvTex.dispose();
      }
      this.activeEnvTex = null;
      this._activeEnvPMREM = pmremTarget;
      this._lastEnvBasisForward = [basis.forward.x, basis.forward.y, basis.forward.z];
      this._lastEnvBasisUp = [basis.up.x, basis.up.y, basis.up.z];
      this.scene.environment = pmremTarget ? pmremTarget.texture : null;
      this.scene.environmentIntensity = (matSet.envIntensity ?? 1.0) * 0.85;
      applySceneBackground(pmremTarget ? pmremTarget.texture : null);

      if (prevEnvTex && prevEnvTex !== this._customHdriTex) {
        prevEnvTex.dispose();
      }
      if (prevEnvPmrem && prevEnvPmrem !== pmremTarget) {
        prevEnvPmrem.dispose();
      }

      for (const l of this.activeLights) {
        if (l.target) {
          this.scene.remove(l.target);
        }
        this.scene.remove(l);
        l.dispose?.();
      }
      this.activeLights = [];

      const [skyColor, groundColor, baseHemiIntensity] =
        matSet.hdri === 'sculpted-studio'
          ? [0xfffbf4, 0x8f7a66, 0.36]
          : matSet.hdri === 'flat-color'
            ? [0xffffff, 0xf8fafc, 0.96]
            : matSet.hdri === 'soft-depth'
              ? [0xffffff, 0xe2e8f0, 0.56]
              : matSet.hdri === 'light-lab'
                ? [0xffffff, 0xd8e2ef, 0.65]
                : matSet.hdri === 'dark-jewel'
                  ? [0xdbeafe, 0x162030, 0.42]
                  : [0xfff6eb, 0x2d3440, 0.48];
      const shStrength = Number.isFinite(Number(matSet.shadowStrength))
        ? Math.min(1.0, Math.max(0.0, Number(matSet.shadowStrength)))
        : 0.5;
      const shT = (shStrength - 0.5) * 2.0;
      const hemiMult = shT >= 0 ? 1.0 - 0.58 * shT : 1.0 + 0.30 * (-shT);
      const hemi = new THREE.HemisphereLight(skyColor, groundColor, baseHemiIntensity * hemiMult);
      this.scene.add(hemi);
      this.activeLights.push(hemi);

      const scale =
        matSet.hdri === 'sculpted-studio'
          ? 0.115
          : matSet.hdri === 'light-lab'
            ? 0.24
            : 0.20;
      const shadowsEnabled = this.sceneAppearance?.castShadows !== false && shStrength > 0.02;
      const shadowsOn = Boolean(shadowsEnabled && this.renderer?.shadowMap?.enabled);
      const baseShadowBlur = 4.4 - shStrength * 3.1;
      for (let i = 0; i < matSet.lights.length; i++) {
        const lc = matSet.lights[i];
        const effInt = Number.isFinite(Number(lc.webglIntensity)) ? Number(lc.webglIntensity) : lc.intensity;
        const isOff = lc.enabled === false || effInt <= 0.0001;
        const intensity = isOff ? 0 : Math.min(4.2, Math.max(0.05, effInt * scale));
        const light = new THREE.DirectionalLight(lc.color, intensity);
        light.visible = !isOff;
        const [sr, su, sf] = lc.studioPos;
        const worldPos = anchor
          .clone()
          .addScaledVector(basis.right, sr * rigScale)
          .addScaledVector(basis.up, su * rigScale)
          .addScaledVector(basis.forward, sf * rigScale);
        light.position.copy(worldPos);
        light.target.position.copy(aimPoint);
        this.scene.add(light.target);
        light.target.updateMatrixWorld(true);
        if (i === 0 && shadowsOn && !isOff && !this._mobileProfile?.disableShadowMap) {
          const sizeScale = Number.isFinite(Number(lc.sizeScale)) ? Number(lc.sizeScale) : 1.0;
          const shadowMapSize = this._mobileProfile?.shadowMapSize || 2048;
          light.castShadow = true;
          light.shadow.mapSize.set(shadowMapSize, shadowMapSize);
          light.shadow.camera.left = -shadowHalf;
          light.shadow.camera.right = shadowHalf;
          light.shadow.camera.top = shadowHalf;
          light.shadow.camera.bottom = -shadowHalf;
          light.shadow.camera.near = 1;
          light.shadow.camera.far = shadowFar;
          light.shadow.bias = -0.0003;
          light.shadow.normalBias = 0.03;
          light.shadow.radius = Math.round(Math.max(0.8, Math.min(12.0, baseShadowBlur * sizeScale)) * 10) / 10;
        }
        light.updateMatrixWorld(true);
        this.scene.add(light);
        this.activeLights.push(light);
      }
      return;
    }

    this.activeEnvTex = useCustomHdri ? this._customHdriTex : createStudioHDRI(matSet.hdri, rotatedBasis);
    this._activeEnvPMREM = null;
    this._lastEnvBasisForward = [basis.forward.x, basis.forward.y, basis.forward.z];
    this._lastEnvBasisUp = [basis.up.x, basis.up.y, basis.up.z];
    this.scene.environment = this.activeEnvTex;
    this.scene.environmentIntensity = matSet.envIntensity;
    applySceneBackground(this.activeEnvTex);

    if (this.activeLights.length !== matSet.lights.length) {
      for (const l of this.activeLights) {
        if (l.target) {
          this.scene.remove(l.target);
        }
        this.scene.remove(l);
        l.dispose?.();
      }
      this.activeLights = [];
      for (const lc of matSet.lights) {
        const light = new ShapedAreaLight(lc.color, lc.intensity, lc.w * rigScale, lc.h * rigScale);
        light.isCircular = true;
        light.visibleToCameraRays = false;
        this.scene.add(light);
        this.activeLights.push(light);
      }
    }

    for (let i = 0; i < matSet.lights.length; i++) {
      const lc = matSet.lights[i];
      const light = this.activeLights[i];
      light.color.setHex(lc.color);
      light.intensity = lc.intensity;
      light.width = lc.w * rigScale;
      light.height = lc.h * rigScale;
      const [sr, su, sf] = lc.studioPos;
      const worldPos = anchor
        .clone()
        .addScaledVector(basis.right, sr * rigScale)
        .addScaledVector(basis.up, su * rigScale)
        .addScaledVector(basis.forward, sf * rigScale);
      light.position.copy(worldPos);
      light.lookAt(aimPoint);
      light.updateMatrixWorld(true);
    }

    if (syncPathTracer && this.pathTracer && this.pathTracer.scene) {
      this.pathTracer.updateEnvironment();
      this.pathTracer.updateLights();
    }
    if (prevEnvTex && prevEnvTex !== this._customHdriTex && prevEnvTex !== this.activeEnvTex) {
      prevEnvTex.dispose();
    }
    if (prevEnvPmrem) {
      prevEnvPmrem.dispose();
    }
  }

  /**
   * Apply a Studio-space camera snapshot `{ position, target, up, fovDeg }` (e.g. synced from Mol*),
   * realign the studio HDRI & lighting rig to the new view, update focusDistance, and reset
   * path-tracer accumulation (or re-render in WebGL2 fallback) without rebuilding BVHs.
   */
  setUseOidn(enabled) {
    const next = Boolean(enabled);
    this.useOidn = next;
    if (this.denoiser) {
      this.denoiser.enabled = next;
    }
    this.oidnComplete = !next;
    this.oidnProgress = 0;
    this._oidnBeforeDataUrl = null;
    if (this.renderBackend === 'webgpu' && this.pathTracer && !this._deviceLost) {
      this.pathTracer.setDenoiser?.(next ? this.denoiser : null);
      if (this.triangles > 0) {
        this.complete = false;
        this._needsPresentFrame = true;
        this.renderCompletedMs = null;
        this.renderStartMs = performance.now();
        this.stage = 'rendering';
        this.pathTracer.reset?.();
        this.pathTracer.updateCamera();
        this._emitUpdate();
      }
    }
    return this.useOidn;
  }

  applyCameraSnapshot(snapshot) {
    if (!snapshot || !this.camera || !this.controls) {
      return Promise.resolve(this.getCameraSnapshot());
    }

    const applyNow = (skipRebuildRender = false) => {
      if (this._disposed || !this.camera || !this.controls) {
        return { snapshot: null, needsGeometryRebuild: false };
      }
      const prevForward = this._lastViewForward ? [...this._lastViewForward] : null;
      const prevCamDist = this.camera.position.distanceTo(this.controls.target);
      const prevVo = normalizeViewOptics(this.sceneAppearance?.viewOptics);
      const nextVo = normalizeViewOptics({
        ...prevVo,
        projection: snapshot.projection ?? prevVo.projection,
        fovDeg: snapshot.fovDeg ?? prevVo.fovDeg,
        orthoScale: snapshot.orthoScale ?? prevVo.orthoScale,
      });
      this.sceneAppearance = normalizeSceneAppearance({
        ...this.sceneAppearance,
        viewOptics: nextVo,
      });
      const basis = computeBasisFromSnapshot(snapshot);
      this._applyCameraToControls(basis, {
        fovDeg: nextVo.fovDeg,
        focusToOrigin: false,
      });
      this._syncWebglClippingPlanes(nextVo);

      const fwdVec = new THREE.Vector3().subVectors(this.controls.target, this.camera.position);
      const newCamDist = fwdVec.length() || 42;
      fwdVec.divideScalar(newCamDist);
      const fwd = [fwdVec.x, fwdVec.y, fwdVec.z];
      const dotFwd = prevForward
        ? fwd[0] * prevForward[0] + fwd[1] * prevForward[1] + fwd[2] * prevForward[2]
        : -1;
      const dirChanged = !prevForward || dotFwd < 0.9995;
      const viewSliceActive =
        nextVo.sliceMode === 'view-plane' ||
        nextVo.sliceMode === 'view-slab' ||
        (nextVo.sliceMode === 'pocket-sphere' && Math.abs(nextVo.sliceOffset) > 1e-4);
      const webgpuSlabMoved =
        this.renderBackend === 'webgpu' &&
        nextVo.slabEnabled &&
        (dirChanged || Math.abs(newCamDist - prevCamDist) > 0.05);

      const hasActiveScene = Boolean(
        this.triangles > 0 &&
          this.activeSceneGroup &&
          this.activeMatSet &&
          (this.renderBackend === 'webgl2' || (this.pathTracer && this.pathTracer.scene))
      );
      const needsGeometryRebuild = Boolean(
        hasActiveScene &&
          this.cachedBundles.get(this.complexKey) &&
          ((viewSliceActive && dirChanged) || webgpuSlabMoved)
      );

      if (this.activeMatSet) {
        this._applyLightingForBasis(basis, {
          syncPathTracer: hasActiveScene && !needsGeometryRebuild && this.renderBackend === 'webgpu',
        });
      }

      if (hasActiveScene && (!needsGeometryRebuild || !skipRebuildRender)) {
        this._cameraEpoch += 1;
        this._ptRenderEpoch = this._cameraEpoch;
        this.latestSamples = null;
        if (this.renderBackend === 'webgl2') {
          const t0 = performance.now();
          this.renderStartMs = t0;
          this._renderWebGLNow();
          this.renderCompletedMs = Math.max(1, Math.round(performance.now() - t0));
          this.stage = 'complete';
          this.complete = true;
          this.oidnComplete = false;
          this.oidnProgress = 0;
        } else {
          this.complete = false;
          this.oidnComplete = false;
          this.oidnProgress = 0;
          this.renderCompletedMs = null;
          this.renderStartMs = performance.now();
          this.stage = 'rendering';
          this.pathTracer.updateCamera();
        }
        this._renderStudioOverlayLabels();
        this._renderStudioFogOverlay();
        this._emitUpdate();
      }
      return { snapshot: this.getCameraSnapshot(), needsGeometryRebuild };
    };

    const runInQueue = () =>
      this._enqueueSceneOp(async () => {
        const res = applyNow(true);
        if (res?.needsGeometryRebuild) {
          const b = this.cachedBundles.get(this.complexKey);
          if (b && !this._disposed) {
            await this._applySceneState(b, { resetCamera: false });
          }
        }
        return this.getCameraSnapshot();
      });

    if (this._sceneBusy) {
      return runInQueue();
    }
    const immediate = applyNow(false);
    if (immediate?.needsGeometryRebuild) {
      return this._enqueueSceneOp(async () => {
        const b = this.cachedBundles.get(this.complexKey);
        if (b && !this._disposed) {
          await this._applySceneState(b, { resetCamera: false });
        }
        return this.getCameraSnapshot();
      });
    }
    return Promise.resolve(immediate?.snapshot ?? null);
  }

  _trackArtisticGeometry(geo, { windEnabled = false, role = null, targetId = null, windConfig = null } = {}) {
    if (!geo) return null;
    this._artisticGeometries.push(geo);
    if (geo.userData?._windBase) {
      geo.userData = {
        ...geo.userData,
        kiteWindEnabled: Boolean(windEnabled),
        kiteWindTargetId: targetId || null,
        kiteWindConfig: windConfig ? { ...windConfig } : null,
      };
      if (windEnabled) {
        this._artisticWindGeometries.push(geo);
      }
    }
    if (role) {
      geo.userData = { ...(geo.userData || {}), kiteArtisticRole: role };
    }
    return geo;
  }

  _disposeArtisticGeometries({ rolePrefix = null } = {}) {
    if (!Array.isArray(this._artisticGeometries) || this._artisticGeometries.length === 0) {
      if (!rolePrefix) {
        this._artisticGeometries = [];
        this._artisticWindGeometries = [];
      }
      return;
    }
    if (!rolePrefix) {
      for (const ag of this._artisticGeometries) {
        if (ag?.boundsTree) ag.boundsTree = null;
        if (ag?.userData?._windBase) ag.userData._windBase = null;
        ag?.dispose?.();
      }
      this._artisticGeometries = [];
      this._artisticWindGeometries = [];
      return;
    }
    const kept = [];
    const removedSet = new Set();
    for (const ag of this._artisticGeometries) {
      const r = String(ag?.userData?.kiteArtisticRole || '');
      if (r.startsWith(rolePrefix)) {
        removedSet.add(ag);
        if (ag?.boundsTree) ag.boundsTree = null;
        if (ag?.userData?._windBase) ag.userData._windBase = null;
        ag?.dispose?.();
      } else {
        kept.push(ag);
      }
    }
    this._artisticGeometries = kept;
    this._artisticWindGeometries = this._artisticWindGeometries.filter((g) => !removedSet.has(g));
  }

  _resolveArtisticBudgetForEngine(profile, surfaceAreaApprox = 4000) {
    const maxStorage = Number(this.gpuDiagnostics?.limits?.maxStorageBufferBindingSize || 134217728);
    return resolveArtisticGeometryBudget(profile?.quality || 'balanced', {
      surfaceAreaApprox,
      maxStorageBufferBytes: maxStorage,
      renderBackend: this.renderBackend,
    });
  }

  /**
   * Steps artistic wind animation cleanly to a deterministic phase (seconds) without
   * rebuilding strand topology or touching scientific geometry. Frozen during static SPP.
   * Supports BOTH Presets global wind AND Freestyle per-target wind (`F03 / U28`), respecting
   * target `enabled`, `strength`, `speed`, `directionDeg`, `phaseSec`, `locked`, and `bypass`.
   * Pass `phaseSec = null` to restore each target's frozen draft `phaseSec` cleanly on Stop.
   */
  setArtisticWindPhase(phaseSec = 0) {
    const restoreFrozen = phaseSec === null;
    const t = restoreFrozen ? null : Math.max(0, Number(phaseSec) || 0);
    const eff = this._resolveEffectiveAppearance(this.sceneAppearance);
    if (!eff.artisticActive) {
      return false;
    }

    let moved = false;
    let appliedPhase = 0;
    if (eff.freestyleActive && eff.freestyleDraft) {
      const fs = eff.freestyleDraft;
      let anyTargetWind = false;
      for (const geo of this._artisticWindGeometries) {
        const tid = geo.userData?.kiteWindTargetId;
        const tLayer = tid ? fs.targets?.[tid] : null;
        if (!tLayer || tLayer.bypass || tLayer.locked || !tLayer.fiber?.enabled || !tLayer.fiber?.wind?.enabled) {
          continue;
        }
        anyTargetWind = true;
        const targetPhase = restoreFrozen ? Math.max(0, Number(tLayer.fiber.wind.phaseSec || 0)) : t;
        const w = { ...tLayer.fiber.wind, enabled: true, phaseSec: targetPhase };
        if (applyWindPhaseToGeometry(geo, w)) {
          moved = true;
          appliedPhase = targetPhase;
        }
      }
      if (!anyTargetWind) {
        return false;
      }
      this._artisticStats.windEnabled = true;
      this._artisticStats.windPhaseSec = appliedPhase;
    } else {
      if (!eff.artisticProfile?.wind?.enabled) {
        return false;
      }
      appliedPhase = restoreFrozen ? Math.max(0, Number(eff.artisticProfile.wind.phaseSec || 0)) : t;
      const wind = { ...eff.artisticProfile.wind, phaseSec: appliedPhase };
      for (const geo of this._artisticWindGeometries) {
        if (applyWindPhaseToGeometry(geo, wind)) {
          moved = true;
        }
      }
      this._artisticStats.windPhaseSec = appliedPhase;
    }

    if (moved && !this._disposed && !this._deviceLost && this.triangles > 0) {
      if (this.renderBackend === 'webgl2') {
        this._renderWebGLNow();
      } else if (this.pathTracer?.scene) {
        this.complete = false;
        this.oidnComplete = false;
        this.oidnProgress = 0;
        this.latestSamples = null;
        this.renderStartMs = performance.now();
        this.stage = 'rendering';
        this._emitUpdate();
        return this._enqueueSceneOp(async () => {
          if (this._disposed || this._deviceLost || !this.pathTracer) return false;
          this._pendingCameraSettle = false;
          this._ptRenderEpoch = this._cameraEpoch;
          await this.pathTracer.setScene(this.scene, this.camera);
          this._ptRenderEpoch = this._cameraEpoch;
          this._emitUpdate();
          return true;
        });
      }
    }
    return moved;
  }

  _disposeActiveMaterials() {
    if (this.activeSceneGroup) {
      this.scene.remove(this.activeSceneGroup);
      this.activeSceneGroup.traverse((o) => {
        if (o.isMesh && o.material) {
          if (Array.isArray(o.material)) {
            o.material.forEach((m) => m.dispose());
          } else {
            o.material.dispose();
          }
        }
      });
      this.activeSceneGroup = null;
      this.activeLigandGroup = null;
    }
    if (Array.isArray(this._clippedMeshClones) && this._clippedMeshClones.length > 0) {
      for (const cg of this._clippedMeshClones) {
        if (cg.boundsTree) cg.boundsTree = null;
        cg.dispose?.();
      }
      this._clippedMeshClones = [];
    }
    this._disposeArtisticGeometries();
    for (const l of this.activeLights) {
      if (l.target) {
        this.scene.remove(l.target);
      }
      this.scene.remove(l);
      l.dispose?.();
    }
    this.activeLights = [];
    if (this.activeEnvTex) {
      this.activeEnvTex.dispose();
      this.activeEnvTex = null;
    }
    if (this._activeEnvPMREM) {
      this._activeEnvPMREM.dispose();
      this._activeEnvPMREM = null;
    }
    this.activeMatSet = null;
  }

  _buildLigandGroup(
    bundle,
    appearance,
    {
      includeLigand,
      includeCrystalLigand,
      includeHbonds,
    } = {}
  ) {
    const comp = appearance.components;
    const isWebGL2 = this.renderBackend === 'webgl2';
    const shadowsEnabled = appearance?.castShadows !== false;
    const shadowsOn = Boolean(isWebGL2 && shadowsEnabled && this.renderer?.shadowMap?.enabled);
    const ligGroup = new THREE.Group();
    ligGroup.name = 'LigandAndHBonds';
    const suppressAllLigands = Boolean(bundle.suppressCrystalLigand && !bundle.activePoseAtoms?.length);
    const emitLigand = suppressAllLigands
      ? false
      : (includeLigand !== undefined ? Boolean(includeLigand) : Boolean(comp.ligand?.visible));
    const emitCrystalRef = suppressAllLigands
      ? false
      : Boolean(
          bundle.crystalRefByElem &&
            (includeCrystalLigand !== undefined
              ? Boolean(includeCrystalLigand)
              : bundle.hasCrystalReference &&
                bundle.showCrystalReference &&
                comp.crystalLigand?.visible)
        );
    const emitHbonds = suppressAllLigands
      ? false
      : Boolean(
          bundle.hbondGeometry &&
            (includeHbonds !== undefined ? Boolean(includeHbonds) : Boolean(comp.hbonds?.visible))
        );
    if (emitLigand) {
      const ligSpec = comp.ligand;
      const isSurfaceOnly = Boolean(
        appearance?.ligandStyle === 'surface' && bundle.activeLigandSurfaceGeo
      );
      const isArtisticStyle = Boolean(appearance?.artisticActive && appearance?.activeArtisticStyleId);
      const isFreestyle = Boolean(appearance?.freestyleActive && appearance?.freestyleDraft);
      if (!isSurfaceOnly && isFreestyle) {
        const fs = appearance.freestyleDraft;
        const atomLayer = fs.targets?.ligandAtoms;
        const bondLayer = fs.targets?.ligandBonds;
        const hasSolo = Object.values(fs.targets || {}).some((t) => t && t.solo);
        const showAtoms = Boolean(atomLayer?.visible && (!hasSolo || atomLayer.solo));
        const showBonds = Boolean(bondLayer?.visible && (!hasSolo || bondLayer.solo));
        const activeAtoms = bundle.activePoseAtoms?.length ? bundle.activePoseAtoms : bundle.parsed.ligandAtoms;
        const explicitBonds = this._activePoseMeta?.ligandTopology?.bonds || null;
        const bondSegments =
          appearance.ligandStyle === 'spacefill'
            ? []
            : collectVisualBondSegments(activeAtoms, { sameResidueOnly: false, explicitBonds });
        const segOverride = atomLayer?.fiber?.enabled ? atomLayer.fiber.segments : null;
        const budget = resolveArtisticGeometryBudget(fs.quality || 'balanced', {
          surfaceAreaApprox: 4000,
          maxStorageBufferBytes: this.gpuDiagnostics?.maxStorageBufferBindingSize || 134217728,
          renderBackend: this.renderBackend,
          segmentsOverride: segOverride,
        });
        const atomScale = appearance.ligandStyle === 'spacefill' ? 0.92 : 0.30;

        const isOrigamiAtoms = Boolean(
          !atomLayer?.bypass &&
            (atomLayer?.texture?.kind === 'origami' ||
              (atomLayer?.material?.presetId === 'paper' && atomLayer?.material?.flatShading))
        );
        const isOrigamiBonds = Boolean(
          !bondLayer?.bypass &&
            (bondLayer?.texture?.kind === 'origami' ||
              (bondLayer?.material?.presetId === 'paper' && bondLayer?.material?.flatShading))
        );
        let origamiLigPair = null;
        if ((showAtoms && isOrigamiAtoms) || (showBonds && isOrigamiBonds)) {
          origamiLigPair = buildOrigamiLigandGeometries(activeAtoms, bondSegments, {
            foldScale: atomLayer?.texture?.scale ?? bondLayer?.texture?.scale ?? 1.0,
            atomScale: appearance.ligandStyle === 'spacefill' ? 0.92 : 0.42,
            seed: atomLayer?.texture?.seed ?? fs.seed,
            useSciColor: atomLayer?.material?.colorMode === 'cpk' || atomLayer?.material?.colorMode === 'scientific',
          });
        }

        if (showAtoms && activeAtoms?.length) {
          if (isOrigamiAtoms && origamiLigPair?.atomsGeo) {
            const oGeo = origamiLigPair.atomsGeo;
            this._trackArtisticGeometry(oGeo, { role: 'ligand-origami-atoms' });
            const mat = createFreestyleMaterial(atomLayer, {
              renderBackend: this.renderBackend,
              useVertexColors: true,
            });
            const m = new THREE.Mesh(this._maybeClipMeshGeometry(oGeo, { isSurface: false, appearance }), mat);
            m.name = 'LigandAtoms_Origami';
            m.userData = { kiteComponent: 'ligand', kiteArtistic: true, kiteFreestyle: true, kiteMeshKey: m.name };
            m.visibleToShadowRays = shadowsEnabled && !mat.transparent;
            if (shadowsOn) { m.castShadow = !mat.transparent; m.receiveShadow = !mat.transparent; }
            ligGroup.add(m);
          } else {
          const isFaceted = Boolean(atomLayer?.material?.flatShading);
          const atomsByElem = buildLigandAtomsOnlyByElement(activeAtoms, {
            style: appearance.ligandStyle,
            atomScale,
            sphereSegments: isFaceted ? [8, 5] : [28, 20],
          });
          for (const [elem, rawGeo] of atomsByElem) {
            const useTex = Boolean(atomLayer?.texture?.enabled && atomLayer.texture.kind !== 'none' && !atomLayer.bypass);
            const geo = useTex
              ? applyFreestyleProceduralTextureToGeometry(rawGeo, atomLayer.texture, activeAtoms, {
                  baseColorHex: atomLayer?.material?.albedo || null,
                  modelMatrix: this._modelTransformMatrix,
                })
              : rawGeo;
            if (geo !== rawGeo) rawGeo.dispose();
            this._trackArtisticGeometry(geo, { role: 'ligand-atoms' });
            const mat =
              atomLayer?.bypass || atomLayer?.materialEnabled === false
                ? createComponentMaterial(
                    { ...ligSpec, material: 'satin-studio', colorMode: 'cpk' },
                    { element: elem, componentId: 'ligand', renderBackend: this.renderBackend }
                  )
                : createFreestyleMaterial(atomLayer, {
                    renderBackend: this.renderBackend,
                    element: elem,
                    useVertexColors: useTex,
                  });
            const m = new THREE.Mesh(this._maybeClipMeshGeometry(geo, { isSurface: false, appearance }), mat);
            m.name = `Ligand_${elem}`;
            m.userData = { kiteComponent: 'ligand', kiteElement: elem, kiteFreestyle: true, kiteMeshKey: m.name };
            m.visibleToShadowRays = shadowsEnabled && !mat.transparent;
            if (shadowsOn) { m.castShadow = !mat.transparent; m.receiveShadow = !mat.transparent; }
            ligGroup.add(m);
          }
          }

          const af = atomLayer?.fiber;
          if (af?.enabled && !atomLayer?.bypass && af.kind && af.kind !== 'none' && Number(af.density ?? 0) > 0.001) {
            if (af.kind === 'stitches') {
              const stGeo = buildPlushAtomStitchesGeometry(activeAtoms, {
                atomScale,
                seamColor: af.tipColor || '#fff5f8',
              });
              if (stGeo) {
                this._trackArtisticGeometry(stGeo, { role: 'ligand-stitch' });
                const stMat = createFreestyleMaterial(atomLayer, { renderBackend: this.renderBackend, useVertexColors: true });
                const sm = new THREE.Mesh(this._maybeClipMeshGeometry(stGeo, { isSurface: false, appearance }), stMat);
                sm.name = 'LigandAtoms_FreestyleStitches';
                sm.userData = { kiteComponent: 'ligand', kiteArtistic: true, kiteFreestyle: true, kiteMeshKey: sm.name };
                ligGroup.add(sm);
              }
            } else {
              const feltGeo = buildLigandFeltGeometry(
                activeAtoms,
                bondSegments,
                {
                  enabled: true,
                  colorSource: af.cpkBlend > 0.5 ? 'scientific' : 'artistic',
                  rootColor: af.rootColor,
                  tipColor: af.tipColor,
                  fiberLength: af.length,
                  density: af.density,
                  thickness: af.thickness,
                  segments: af.segments,
                  curl: af.curl,
                  clumping: af.clumping,
                  fuzziness: af.fuzziness,
                },
                {
                  budget,
                  wind: af.wind,
                  seed: af.seed ?? fs.seed,
                  atomScale,
                  plushMode: af.kind === 'plush',
                }
              );
              if (feltGeo) {
                this._trackArtisticGeometry(feltGeo, {
                  windEnabled: Boolean(af.wind?.enabled),
                  role: 'ligand-felt',
                  targetId: 'ligandAtoms',
                  windConfig: af.wind,
                });
                const feltMat = new THREE.MeshPhysicalMaterial({
                  color: new THREE.Color(0xffffff),
                  vertexColors: true,
                  roughness: Math.max(0.45, Number(atomLayer?.material?.roughness ?? 0.88)),
                  metalness: Number(atomLayer?.material?.metalness ?? 0),
                  sheen: Math.max(0.35, Number(atomLayer?.material?.sheen ?? 0.55)),
                  sheenColor: new THREE.Color(af.tipColor || '#ffd2b5'),
                  side: THREE.DoubleSide,
                });
                if (this.renderBackend === 'webgl2') {
                  applyWebGL2VelvetFurShader(feltMat, { rimColor: af.tipColor || '#ffd2b5', rimStrength: 0.44, rimPower: 2.2, wrap: 0.65 });
                }
                const fm = new THREE.Mesh(this._maybeClipMeshGeometry(feltGeo, { isSurface: false, appearance }), feltMat);
                fm.name = 'LigandAtoms_FreestyleFibers';
                fm.userData = { kiteComponent: 'ligand', kiteArtistic: true, kiteFreestyle: true, kiteArtisticRole: 'ligand-felt', kiteMeshKey: fm.name };
                fm.visibleToShadowRays = shadowsEnabled;
                if (shadowsOn) {
                  const hairShadow = this.renderBackend !== 'webgl2';
                  fm.castShadow = hairShadow;
                  fm.receiveShadow = hairShadow;
                }
                ligGroup.add(fm);
                this._artisticStats.strandCount += Number(feltGeo.userData?.kiteStrandCount || 0);
              }
            }
          }
        }

        if (showBonds && bondSegments.length > 0) {
          const bf = bondLayer?.fiber;
          if (bf?.enabled && !bondLayer?.bypass && bf.kind === 'yarn' && Number(bf.density ?? 1) > 0.001) {
            const yarnGeo = buildBraidedYarnBondsGeometry(
              bondSegments,
              activeAtoms,
              {
                enabled: true,
                freestyle: true,
                rootColor: bf.rootColor,
                tipColor: bf.tipColor,
                yarnStrands: bf.yarnStrands,
                yarnTwist: bf.yarnTwist,
                yarnTwistDir: bf.yarnTwistDir,
                yarnBraided: bf.yarnBraided,
                cpkBlend: bf.cpkBlend,
                thickness: bf.thickness,
              },
              { budget, seed: bf.seed ?? fs.seed, atomScale }
            );
            if (yarnGeo) {
              this._trackArtisticGeometry(yarnGeo, { role: 'ligand-yarn' });
              const yarnMat = createFreestyleMaterial(bondLayer, { renderBackend: this.renderBackend, useVertexColors: true });
              const ym = new THREE.Mesh(this._maybeClipMeshGeometry(yarnGeo, { isSurface: false, appearance }), yarnMat);
              ym.name = 'LigandBonds_FreestyleYarn';
              ym.userData = { kiteComponent: 'ligand', kiteArtistic: true, kiteFreestyle: true, kiteArtisticRole: 'ligand-yarn', kiteMeshKey: ym.name };
              ym.visibleToShadowRays = shadowsEnabled;
              if (shadowsOn) { ym.castShadow = true; ym.receiveShadow = true; }
              ligGroup.add(ym);
              this._artisticStats.bondCount += bondSegments.length;
            }
          } else if (isOrigamiBonds && origamiLigPair?.bondsGeo) {
            const obGeo = origamiLigPair.bondsGeo;
            this._trackArtisticGeometry(obGeo, { role: 'ligand-origami-bonds' });
            const mat = createFreestyleMaterial(bondLayer, { renderBackend: this.renderBackend, useVertexColors: true });
            const bm = new THREE.Mesh(this._maybeClipMeshGeometry(obGeo, { isSurface: false, appearance }), mat);
            bm.name = 'LigandBonds_Origami';
            bm.userData = { kiteComponent: 'ligand', kiteArtistic: true, kiteFreestyle: true, kiteMeshKey: bm.name };
            bm.visibleToShadowRays = shadowsEnabled && !mat.transparent;
            if (shadowsOn) { bm.castShadow = !mat.transparent; bm.receiveShadow = !mat.transparent; }
            ligGroup.add(bm);
            this._artisticStats.bondCount += bondSegments.length;
          } else {
            if (origamiLigPair?.bondsGeo && !isOrigamiBonds) origamiLigPair.bondsGeo.dispose();
            const bondsByElem = buildLigandBondsOnlyByElement(activeAtoms, {
              bondRadius: 0.145,
              explicitBonds,
            });
            for (const [elem, rawGeo] of bondsByElem) {
              const useTex = Boolean(bondLayer?.texture?.enabled && bondLayer.texture.kind !== 'none' && !bondLayer.bypass);
              const geo = useTex
                ? applyFreestyleProceduralTextureToGeometry(rawGeo, bondLayer.texture, activeAtoms, {
                    baseColorHex: bondLayer?.material?.albedo || null,
                    modelMatrix: this._modelTransformMatrix,
                  })
                : rawGeo;
              if (geo !== rawGeo) rawGeo.dispose();
              this._trackArtisticGeometry(geo, { role: 'ligand-bonds' });
              const mat =
                bondLayer?.bypass || bondLayer?.materialEnabled === false
                  ? createComponentMaterial(
                      { ...ligSpec, material: 'satin-studio', colorMode: 'cpk' },
                      { element: elem, componentId: 'ligand', renderBackend: this.renderBackend }
                    )
                  : createFreestyleMaterial(bondLayer, {
                      renderBackend: this.renderBackend,
                      element: elem,
                      useVertexColors: useTex,
                    });
              const bm = new THREE.Mesh(this._maybeClipMeshGeometry(geo, { isSurface: false, appearance }), mat);
              bm.name = `LigandBond_${elem}`;
              bm.userData = { kiteComponent: 'ligand', kiteElement: elem, kiteFreestyle: true, kiteMeshKey: bm.name };
              bm.visibleToShadowRays = shadowsEnabled && !mat.transparent;
              if (shadowsOn) { bm.castShadow = !mat.transparent; bm.receiveShadow = !mat.transparent; }
              ligGroup.add(bm);
            }
            this._artisticStats.bondCount += bondSegments.length;
          }
        }
      } else if (!isSurfaceOnly && isArtisticStyle) {
        const styleId = appearance.activeArtisticStyleId;
        const styleDef = getArtisticStyleDef(styleId);
        const profile = normalizeArtisticProfile(appearance.artisticProfile, styleId);
        const atomTarget = profile.targets.ligandAtoms;
        const bondTarget = profile.targets.ligandBonds;
        const activeAtoms = bundle.activePoseAtoms?.length
          ? bundle.activePoseAtoms
          : bundle.parsed.ligandAtoms;
        const explicitBonds = this._activePoseMeta?.ligandTopology?.bonds || null;
        const bondSegments =
          appearance.ligandStyle === 'spacefill'
            ? []
            : collectVisualBondSegments(activeAtoms, { sameResidueOnly: false, explicitBonds });
        const budget = this._resolveArtisticBudgetForEngine(profile, 4000);
        const atomScale = styleDef.ligandAtomsBase?.atomScale ?? 0.42;

        // 1. Ligand Atoms layer (independent toggle & scientific/artistic color mixing)
        if (styleDef.effectKind === 'origami' && atomTarget.enabled) {
          const { atomsGeo, bondsGeo } = buildOrigamiLigandGeometries(activeAtoms, bondSegments, {
            foldScale: profile.styleParams?.origamiFoldScale ?? 1.0,
            atomScale,
            seed: profile.seed,
            useSciColor: atomTarget.colorSource === 'scientific',
          });
          if (atomsGeo) {
            this._trackArtisticGeometry(atomsGeo, { role: 'ligand-origami-atoms' });
            const mat = createArtisticMaterial(styleId, 'ligand-atoms', {
              profile,
              renderBackend: this.renderBackend,
              useVertexColors: true,
            });
            const m = new THREE.Mesh(
              this._maybeClipMeshGeometry(atomsGeo, { isSurface: false, appearance }),
              mat
            );
            m.name = 'LigandAtoms_Origami';
            m.userData = { kiteComponent: 'ligand', kiteArtistic: true, kiteMeshKey: m.name };
            m.visibleToShadowRays = shadowsEnabled;
            if (shadowsOn) { m.castShadow = true; m.receiveShadow = true; }
            ligGroup.add(m);
          }
          if (bondsGeo && bondTarget.enabled && bondSegments.length > 0) {
            this._trackArtisticGeometry(bondsGeo, { role: 'ligand-origami-bonds' });
            const mat = createArtisticMaterial(styleId, 'ligand-bonds', {
              profile,
              renderBackend: this.renderBackend,
              useVertexColors: true,
            });
            const m = new THREE.Mesh(
              this._maybeClipMeshGeometry(bondsGeo, { isSurface: false, appearance }),
              mat
            );
            m.name = 'LigandBonds_Origami';
            m.userData = { kiteComponent: 'ligand', kiteArtistic: true, kiteMeshKey: m.name };
            m.visibleToShadowRays = shadowsEnabled;
            if (shadowsOn) { m.castShadow = true; m.receiveShadow = true; }
            ligGroup.add(m);
            this._artisticStats.bondCount += bondSegments.length;
          } else if (bondsGeo) {
            bondsGeo.dispose();
          }
        } else {
          const isFacetedAtom = styleDef.effectKind === 'crystal-cave' && atomTarget.enabled;
          const atomsByElem = buildLigandAtomsOnlyByElement(activeAtoms, {
            style: appearance.ligandStyle,
            atomScale: atomTarget.enabled ? atomScale : null,
            sphereSegments: isFacetedAtom ? [8, 5] : [28, 20],
          });
          for (const [elem, geo] of atomsByElem) {
            this._trackArtisticGeometry(geo, { role: 'ligand-atoms' });
            const mat = ligSpec?.hasManualOverride
              ? createComponentMaterial(ligSpec, {
                  element: elem,
                  componentId: 'ligand',
                  renderBackend: this.renderBackend,
                })
              : atomTarget.enabled
                ? createArtisticMaterial(styleId, 'ligand-atoms', {
                    profile,
                    renderBackend: this.renderBackend,
                    element: elem,
                    useScientificColor: atomTarget.colorSource === 'scientific',
                  })
                : createComponentMaterial(
                    { ...ligSpec, material: 'satin-studio', colorMode: 'cpk' },
                    { element: elem, componentId: 'ligand', renderBackend: this.renderBackend }
                  );
            const m = new THREE.Mesh(
              this._maybeClipMeshGeometry(geo, { isSurface: false, appearance }),
              mat
            );
            m.name = `Ligand_${elem}`;
            m.userData = { kiteComponent: 'ligand', kiteElement: elem, kiteMeshKey: m.name };
            m.visibleToShadowRays = shadowsEnabled && !mat.transparent;
            if (shadowsOn) {
              m.castShadow = !mat.transparent;
              m.receiveShadow = !mat.transparent;
            }
            ligGroup.add(m);
          }

          // Felted wool fibers on Ligand Atoms for Fur & Wool and Plush
          if (atomTarget.enabled && (styleDef.effectKind === 'fur-wool' || styleDef.effectKind === 'plush')) {
            const feltGeo = buildLigandFeltGeometry(activeAtoms, bondSegments, atomTarget, {
              budget,
              wind: profile.wind,
              seed: profile.seed,
              atomScale,
              terminalHighlightColor: styleDef.ligandAtomsBase?.terminalHighlightColor || '#f4efe6',
              plushMode: styleDef.effectKind === 'plush',
            });
            if (feltGeo) {
              this._trackArtisticGeometry(feltGeo, {
                windEnabled: Boolean(profile.wind?.enabled),
                role: 'ligand-felt',
              });
              const feltMat = createArtisticMaterial(styleId, 'ligand-felt', {
                profile,
                renderBackend: this.renderBackend,
                useVertexColors: true,
              });
              const fm = new THREE.Mesh(
                this._maybeClipMeshGeometry(feltGeo, { isSurface: false, appearance }),
                feltMat
              );
              fm.name = 'LigandAtoms_ArtisticFelt';
              fm.userData = { kiteComponent: 'ligand', kiteArtistic: true, kiteArtisticRole: 'ligand-felt', kiteMeshKey: fm.name };
              fm.visibleToShadowRays = shadowsEnabled;
              if (shadowsOn) {
                const hairShadow = this.renderBackend !== 'webgl2';
                fm.castShadow = hairShadow;
                fm.receiveShadow = hairShadow;
              }
              ligGroup.add(fm);
              this._artisticStats.strandCount += Number(feltGeo.userData?.kiteStrandCount || 0);
            }
            if (styleDef.effectKind === 'plush') {
              const stitchGeo = buildPlushAtomStitchesGeometry(activeAtoms, {
                atomScale,
                seamColor: styleDef.ligandAtomsBase?.seamColor || '#fff5f8',
              });
              if (stitchGeo) {
                this._trackArtisticGeometry(stitchGeo, { role: 'ligand-stitch' });
                const stitchMat = createArtisticMaterial(styleId, 'ligand-stitch', {
                  profile,
                  renderBackend: this.renderBackend,
                  useVertexColors: true,
                });
                const sm = new THREE.Mesh(
                  this._maybeClipMeshGeometry(stitchGeo, { isSurface: false, appearance }),
                  stitchMat
                );
                sm.name = 'LigandAtoms_ArtisticStitches';
                sm.userData = { kiteComponent: 'ligand', kiteArtistic: true, kiteMeshKey: sm.name };
                ligGroup.add(sm);
              }
            }
          }

          // 2. Ligand Bonds layer (continuous atom-to-atom braided yarn for Fur, or style-specific bonds)
          if (bondSegments.length > 0) {
            if (bondTarget.enabled && styleDef.effectKind === 'fur-wool') {
              const yarnGeo = buildBraidedYarnBondsGeometry(bondSegments, activeAtoms, bondTarget, {
                budget,
                seed: profile.seed,
                atomScale,
              });
              if (yarnGeo) {
                this._trackArtisticGeometry(yarnGeo, { role: 'ligand-yarn' });
                const yarnMat = createArtisticMaterial(styleId, 'ligand-yarn', {
                  profile,
                  renderBackend: this.renderBackend,
                  useVertexColors: true,
                });
                const ym = new THREE.Mesh(
                  this._maybeClipMeshGeometry(yarnGeo, { isSurface: false, appearance }),
                  yarnMat
                );
                ym.name = 'LigandBonds_ArtisticYarn';
                ym.userData = { kiteComponent: 'ligand', kiteArtistic: true, kiteArtisticRole: 'ligand-yarn', kiteMeshKey: ym.name };
                ym.visibleToShadowRays = shadowsEnabled;
                if (shadowsOn) { ym.castShadow = true; ym.receiveShadow = true; }
                ligGroup.add(ym);
                this._artisticStats.bondCount += bondSegments.length;
              }
            } else {
              const bRad = bondTarget.enabled ? (styleDef.ligandBondsBase?.bondRadius ?? 0.145) : 0.155;
              const bondsByElem = buildLigandBondsOnlyByElement(activeAtoms, {
                bondRadius: bRad,
                explicitBonds,
              });
              for (const [elem, geo] of bondsByElem) {
                this._trackArtisticGeometry(geo, { role: 'ligand-bonds' });
                const mat = ligSpec?.hasManualOverride
                  ? createComponentMaterial(ligSpec, {
                      element: elem,
                      componentId: 'ligand',
                      renderBackend: this.renderBackend,
                    })
                  : bondTarget.enabled
                    ? createArtisticMaterial(styleId, 'ligand-bonds', {
                        profile,
                        renderBackend: this.renderBackend,
                        element: elem,
                        useScientificColor: bondTarget.colorSource === 'scientific',
                      })
                    : createComponentMaterial(
                        { ...ligSpec, material: 'satin-studio', colorMode: 'cpk' },
                        { element: elem, componentId: 'ligand', renderBackend: this.renderBackend }
                      );
                const bm = new THREE.Mesh(
                  this._maybeClipMeshGeometry(geo, { isSurface: false, appearance }),
                  mat
                );
                bm.name = `LigandBond_${elem}`;
                bm.userData = { kiteComponent: 'ligand', kiteElement: elem, kiteMeshKey: bm.name };
                bm.visibleToShadowRays = shadowsEnabled && !mat.transparent;
                if (shadowsOn) {
                  bm.castShadow = !mat.transparent;
                  bm.receiveShadow = !mat.transparent;
                }
                ligGroup.add(bm);
              }
              this._artisticStats.bondCount += bondSegments.length;
            }
          }
        }
      } else if (!isSurfaceOnly) {
        const ligMap = bundle.activeLigandByElem || bundle.ligandByElem;
        for (const [elem, geo] of ligMap) {
          const mat = createComponentMaterial(ligSpec, {
            element: elem,
            componentId: 'ligand',
            renderBackend: this.renderBackend,
          });
          const m = new THREE.Mesh(
            this._maybeClipMeshGeometry(geo, { isSurface: false, appearance }),
            mat
          );
          m.name = `Ligand_${elem}`;
          m.userData = {
            kiteComponent: 'ligand',
            kiteElement: elem,
            kiteMeshKey: m.name,
          };
          m.visibleToShadowRays = shadowsEnabled && !mat.transparent;
          if (shadowsOn) {
            m.castShadow = !mat.transparent;
            m.receiveShadow = !mat.transparent;
          }
          ligGroup.add(m);
        }
      }
      if (isSurfaceOnly) {
        const surfMat = isArtisticStyle
          ? createArtisticMaterial(appearance.activeArtisticStyleId, 'ligand-atoms', {
              profile: appearance.artisticProfile,
              renderBackend: this.renderBackend,
              useScientificColor: appearance.artisticProfile?.targets?.ligandAtoms?.colorSource === 'scientific',
            })
          : createLigandSurfaceMaterial(appearance, ligSpec.color, {
              renderBackend: this.renderBackend,
            });
        const usePolarityRamp =
          !isArtisticStyle &&
          (appearance?.ligandSurfaceColorMode || 'polarity') === 'polarity' &&
          ligSpec.colorMode !== 'uniform';
        const surfGeo = this._maybeClipMeshGeometry(bundle.activeLigandSurfaceGeo, {
          isSurface: true,
          appearance,
        });
        const hasAoColors = Boolean(
          surfGeo.getAttribute('color') &&
            !usePolarityRamp &&
            ligSpec.material !== 'frosted-glass'
        );
        if (hasAoColors) {
          surfMat.vertexColors = true;
        }
        const surfMesh = new THREE.Mesh(surfGeo, surfMat);
        surfMesh.name = 'LigandSurface';
        surfMesh.userData = {
          kiteComponent: 'ligand',
          kiteMeshKey: 'LigandSurface',
        };
        surfMesh.visibleToShadowRays = shadowsEnabled && !surfMat.transparent;
        if (shadowsOn) {
          surfMesh.castShadow = !surfMat.transparent;
          surfMesh.receiveShadow = !surfMat.transparent;
        }
        ligGroup.add(surfMesh);
      }
    }
    if (emitCrystalRef) {
      const fsCrysLayer = appearance?.freestyleActive ? appearance.freestyleDraft?.targets?.crystalLigand : null;
      for (const [elem, geo] of bundle.crystalRefByElem) {
        const mat =
          fsCrysLayer && !fsCrysLayer.bypass && fsCrysLayer.materialEnabled !== false
            ? createFreestyleMaterial(fsCrysLayer, { element: elem, renderBackend: this.renderBackend })
            : createComponentMaterial(comp.crystalLigand, {
                element: elem,
                componentId: 'crystalLigand',
                renderBackend: this.renderBackend,
              });
        const m = new THREE.Mesh(
          this._maybeClipMeshGeometry(geo, { isSurface: false, appearance }),
          mat
        );
        m.name = `CrystalLigand_${elem}`;
        m.userData = {
          kiteComponent: 'crystalLigand',
          kiteElement: elem,
          kiteMeshKey: m.name,
        };
        m.visibleToShadowRays = shadowsEnabled && !mat.transparent;
        if (shadowsOn) {
          m.castShadow = !mat.transparent;
          m.receiveShadow = !mat.transparent;
        }
        ligGroup.add(m);
      }
    }
    if (emitHbonds) {
      const fsHbLayer = appearance?.freestyleActive ? appearance.freestyleDraft?.targets?.hbonds : null;
      const hbondMat =
        fsHbLayer && !fsHbLayer.bypass && fsHbLayer.materialEnabled !== false
          ? createFreestyleMaterial(fsHbLayer, { renderBackend: this.renderBackend })
          : createComponentMaterial(comp.hbonds, {
              componentId: 'hbonds',
              renderBackend: this.renderBackend,
            });
      const m = new THREE.Mesh(
        this._maybeClipMeshGeometry(bundle.hbondGeometry, { isSurface: false, appearance }),
        hbondMat
      );
      m.name = 'HBonds';
      m.userData = {
        kiteComponent: 'hbonds',
        kiteMeshKey: m.name,
      };
      m.visibleToShadowRays = false;
      ligGroup.add(m);
    }
    return ligGroup;
  }

  async _collectComponentMeshes(bundle, appearance, requestedSet) {
    const comp = appearance.components;
    const isWebGL2 = this.renderBackend === 'webgl2';
    const shadowsEnabled = appearance?.castShadows !== false;
    const shadowsOn = Boolean(isWebGL2 && shadowsEnabled && this.renderer?.shadowMap?.enabled);
    const added = [];

    if (requestedSet.has('surface')) {
      const surfaceGeo = await this._ensureBundleSurface(bundle, appearance);
      if (surfaceGeo && (surfaceGeo.attributes?.position?.count ?? 0) > 0) {
        const isFreestyleSurface = Boolean(appearance?.freestyleActive && appearance?.freestyleDraft);
        const isArtisticSurface = Boolean(appearance?.artisticActive && appearance?.activeArtisticStyleId);
        if (isFreestyleSurface) {
          const fs = appearance.freestyleDraft;
          const surfLayer = fs.targets?.proteinSurface;
          const activeLigAtoms =
            bundle.suppressCrystalLigand && !bundle.activePoseAtoms?.length
              ? []
              : bundle.activePoseAtoms?.length
                ? bundle.activePoseAtoms
                : bundle.parsed.ligandAtoms || [];
          const surfAreaApprox =
            Number(this.surfaceMetrics?.total_sasa_angstrom2 || 0) ||
            Math.max(1200, (surfaceGeo.index ? surfaceGeo.index.count / 3 : surfaceGeo.attributes.position.count / 3) * 0.14);
          const sf = surfLayer?.fiber;
          const budget = resolveArtisticGeometryBudget(fs.quality || 'balanced', {
            surfaceAreaApprox: surfAreaApprox,
            maxStorageBufferBytes: this.gpuDiagnostics?.maxStorageBufferBindingSize || 134217728,
            renderBackend: this.renderBackend,
            segmentsOverride: sf?.enabled ? sf.segments : null,
          });
          this._artisticStats.requestedQuality = budget.requestedQuality;
          this._artisticStats.appliedQuality = budget.appliedQuality;
          this._artisticStats.budgetNotice = budget.notice;

          const clippedBaseSurface = this._maybeClipMeshGeometry(surfaceGeo, { isSurface: true, appearance });
          const bypassed = Boolean(surfLayer?.bypass || surfLayer?.materialEnabled === false);
          const useTex = Boolean(!bypassed && surfLayer?.texture?.enabled && surfLayer.texture.kind !== 'none');

          if (useTex && surfLayer.texture.kind === 'lava') {
            const { crustGeo, magmaGeo } = buildLavaSurfaceLayers(
              clippedBaseSurface,
              { rootColor: surfLayer.texture.colorA, tipColor: surfLayer.texture.colorC },
              {
                crackGlow: surfLayer.texture.strength ?? 1.2,
                seed: surfLayer.texture.seed ?? fs.seed,
                objectSpace: surfLayer.texture.objectSpace !== false,
                modelMatrix: this._modelTransformMatrix,
              }
            );
            if (crustGeo) {
              this._trackArtisticGeometry(crustGeo, { role: 'surface-lava-crust' });
              const cMat = createFreestyleMaterial(surfLayer, { renderBackend: this.renderBackend, useVertexColors: true });
              const cm = new THREE.Mesh(crustGeo, cMat);
              cm.name = 'ProteinSurface';
              cm.userData = { kiteComponent: 'surface', kiteArtistic: true, kiteFreestyle: true, kiteMeshKey: cm.name };
              cm.visibleToShadowRays = shadowsEnabled;
              if (shadowsOn) { cm.castShadow = true; cm.receiveShadow = true; }
              added.push(cm);
            }
            if (magmaGeo) {
              this._trackArtisticGeometry(magmaGeo, { role: 'surface-lava-magma' });
              const mMat = new THREE.MeshStandardMaterial({
                color: new THREE.Color(0xffffff),
                vertexColors: true,
                emissive: new THREE.Color(surfLayer.texture.colorC || '#ff5400'),
                emissiveIntensity: Math.max(0.4, Number(surfLayer.texture.strength ?? 1.2)),
                roughness: 0.28,
              });
              const mm = new THREE.Mesh(magmaGeo, mMat);
              mm.name = 'ProteinSurface_FreestyleMagma';
              mm.userData = { kiteComponent: 'surface', kiteArtistic: true, kiteFreestyle: true, kiteMeshKey: mm.name };
              mm.visibleToShadowRays = false;
              added.push(mm);
            }
          } else {
            const finalSurfGeo = useTex
              ? applyFreestyleProceduralTextureToGeometry(clippedBaseSurface, surfLayer.texture, activeLigAtoms, {
                  baseColorHex: surfLayer?.material?.albedo || null,
                  modelMatrix: this._modelTransformMatrix,
                })
              : clippedBaseSurface;
            if (finalSurfGeo !== clippedBaseSurface) {
              this._trackArtisticGeometry(finalSurfGeo, { role: 'surface-freestyle-tex' });
            }
            const isTrans = Number(surfLayer?.material?.transmission ?? 0) > 0.08;
            const mat = bypassed
              ? createComponentMaterial(
                  { ...comp.surface, material: 'satin-studio' },
                  { chainIndex: 0, componentId: 'surface', renderBackend: this.renderBackend }
                )
              : createFreestyleMaterial(surfLayer, {
                  renderBackend: this.renderBackend,
                  useVertexColors: useTex,
                });
            const isGlassSurf = isWebGL2
              ? Boolean(mat.transparent)
              : Boolean(
                  isTrans &&
                    Number(surfLayer?.material?.sssStrength ?? 0) <= 0.12 &&
                    surfLayer?.material?.baseMaterialId !== 'organic-sss'
                );
            if (!useTex && finalSurfGeo.getAttribute('color') && !isGlassSurf) {
              mat.vertexColors = true;
            }
            const baseMesh = new THREE.Mesh(finalSurfGeo, mat);
            baseMesh.name = 'ProteinSurface';
            baseMesh.userData = { kiteComponent: 'surface', kiteArtistic: true, kiteFreestyle: true, kiteMeshKey: baseMesh.name };
            baseMesh.visibleToShadowRays = shadowsEnabled && !isGlassSurf && !mat.transparent;
            if (shadowsOn) {
              baseMesh.castShadow = !isGlassSurf && !mat.transparent;
              baseMesh.receiveShadow = !isGlassSurf && !mat.transparent;
            }
            added.push(baseMesh);
          }

          if (!surfLayer?.bypass && sf?.enabled && sf.kind && sf.kind !== 'none' && Number(sf.density ?? 0) > 0.001) {
            if (sf.kind === 'fur' || sf.kind === 'felt' || sf.kind === 'plush') {
              const furGeo = buildSurfaceFurGeometry(
                clippedBaseSurface,
                activeLigAtoms,
                {
                  enabled: true,
                  rootColor: sf.rootColor,
                  tipColor: sf.tipColor,
                  fiberLength: sf.length,
                  density: sf.density,
                  thickness: sf.thickness,
                  segments: sf.segments,
                  bend: sf.bend,
                  curl: sf.curl,
                  clumping: sf.clumping,
                  fuzziness: sf.fuzziness,
                  randomness: sf.randomness,
                  surfaceAlign: sf.surfaceAlign,
                  pocketClearance: sf.pocketClearance,
                },
                {
                  budget,
                  wind: sf.wind,
                  seed: sf.seed ?? fs.seed,
                  plushMode: sf.kind === 'plush',
                  feltMode: sf.kind === 'felt',
                }
              );
              if (furGeo) {
                this._trackArtisticGeometry(furGeo, {
                  windEnabled: Boolean(sf.wind?.enabled),
                  role: 'surface-fur',
                  targetId: 'proteinSurface',
                  windConfig: sf.wind,
                });
                const furMat = new THREE.MeshPhysicalMaterial({
                  color: new THREE.Color(0xffffff),
                  vertexColors: true,
                  roughness: Math.max(0.45, Number(surfLayer?.material?.roughness ?? 0.9)),
                  metalness: Number(surfLayer?.material?.metalness ?? 0),
                  sheen: Math.max(0.3, Number(surfLayer?.material?.sheen ?? 0.55)),
                  sheenRoughness: Number(surfLayer?.material?.sheenRoughness ?? 0.65),
                  sheenColor: new THREE.Color(sf.tipColor || '#7beee0'),
                  side: THREE.DoubleSide,
                });
                if (this.renderBackend === 'webgl2') {
                  applyWebGL2VelvetFurShader(furMat, { rimColor: sf.tipColor || '#7beee0', rimStrength: 0.48, rimPower: 2.2, wrap: 0.66 });
                }
                const furMesh = new THREE.Mesh(furGeo, furMat);
                furMesh.name = 'ProteinSurface_FreestyleFur';
                furMesh.userData = { kiteComponent: 'surface', kiteArtistic: true, kiteFreestyle: true, kiteArtisticRole: 'surface-fur', kiteMeshKey: furMesh.name };
                furMesh.visibleToShadowRays = shadowsEnabled;
                if (shadowsOn) {
                  // WebGL2 hairline 0.068A strands skip PCF shadow-map self-casting to eliminate root acne speckles
                  const hairShadow = this.renderBackend !== 'webgl2';
                  furMesh.castShadow = hairShadow;
                  furMesh.receiveShadow = hairShadow;
                }
                added.push(furMesh);
                this._artisticStats.strandCount += Number(furGeo.userData?.kiteStrandCount || 0);
              }
            } else {
              const effectMap = { moss: 'living-moss', crystal: 'crystal-cave', frost: 'frozen', stitches: 'plush' };
              const ek = effectMap[sf.kind];
              if (ek) {
                const protGeo = buildSurfaceProtrusionGeometry(clippedBaseSurface, activeLigAtoms, ek, {
                  paramValue: sf.density,
                  budget,
                  seed: sf.seed ?? fs.seed,
                  rootColor: sf.rootColor,
                  tipColor: sf.tipColor,
                });
                if (protGeo) {
                  if (protGeo.userData?.kiteBudgetNotice) {
                    this._artisticStats.budgetNotice = protGeo.userData.kiteBudgetNotice;
                  }
                  this._trackArtisticGeometry(protGeo, { role: `surface-freestyle-${sf.kind}` });
                  const protMat = new THREE.MeshPhysicalMaterial({
                    color: new THREE.Color(0xffffff),
                    vertexColors: true,
                    roughness: sf.kind === 'crystal' ? 0.08 : 0.88,
                    metalness: sf.kind === 'crystal' ? 0.08 : 0.0,
                    clearcoat: sf.kind === 'crystal' ? 1.0 : 0.0,
                    sheen: sf.kind === 'moss' || sf.kind === 'frost' ? 0.65 : 0.0,
                    flatShading: sf.kind === 'crystal',
                    side: THREE.DoubleSide,
                  });
                  if (isWebGL2 && sf.kind === 'moss') {
                    applyWebGL2VelvetFurShader(protMat, {
                      rimColor: sf.tipColor || '#a6e35f',
                      rimStrength: 0.42,
                      rimPower: 2.3,
                      wrap: 0.56,
                    });
                  }
                  const pm = new THREE.Mesh(protGeo, protMat);
                  pm.name = 'ProteinSurface_FreestyleProtrusions';
                  pm.userData = { kiteComponent: 'surface', kiteArtistic: true, kiteFreestyle: true, kiteMeshKey: pm.name };
                  pm.visibleToShadowRays = shadowsEnabled;
                  if (shadowsOn) { pm.castShadow = true; pm.receiveShadow = true; }
                  added.push(pm);
                }
              }
            }
          }
        } else if (isArtisticSurface) {
          const styleId = appearance.activeArtisticStyleId;
          const styleDef = getArtisticStyleDef(styleId);
          const profile = normalizeArtisticProfile(appearance.artisticProfile, styleId);
          const surfTarget = profile.targets.proteinSurface;
          const activeLigAtoms =
            bundle.suppressCrystalLigand && !bundle.activePoseAtoms?.length
              ? []
              : bundle.activePoseAtoms?.length
                ? bundle.activePoseAtoms
                : bundle.parsed.ligandAtoms || [];
          const surfAreaApprox = Number(this.surfaceMetrics?.total_sasa_angstrom2 || 0) ||
            Math.max(1200, (surfaceGeo.index ? surfaceGeo.index.count / 3 : surfaceGeo.attributes.position.count / 3) * 0.14);
          const budget = this._resolveArtisticBudgetForEngine(profile, surfAreaApprox);
          this._artisticStats.requestedQuality = budget.requestedQuality;
          this._artisticStats.appliedQuality = budget.appliedQuality;
          this._artisticStats.budgetNotice = budget.notice;

          const clippedBaseSurface = this._maybeClipMeshGeometry(surfaceGeo, { isSurface: true, appearance });

          if (comp.surface?.hasManualOverride) {
            // AR-02: Honor explicit Custom Material & Cover Lab override on Protein Surface base mesh!
            const mat = createComponentMaterial(comp.surface, {
              chainIndex: 0,
              componentId: 'surface',
              renderBackend: this.renderBackend,
            });
            const isGlassMat = comp.surface.material === 'frosted-glass' || mat.transmission > 0.08;
            if (clippedBaseSurface.getAttribute('color') && !isGlassMat && !['sasa', 'electrostatic', 'lipophilicity', 'plddt'].includes(comp.surface.colorMode)) {
              mat.vertexColors = true;
            }
            const m = new THREE.Mesh(clippedBaseSurface, mat);
            m.name = 'ProteinSurface';
            m.userData = { kiteComponent: 'surface', kiteArtistic: true, kiteManualOverride: true, kiteMeshKey: m.name };
            m.visibleToShadowRays = shadowsEnabled && !isGlassMat && !mat.transparent;
            if (shadowsOn) { m.castShadow = !isGlassMat && !mat.transparent; m.receiveShadow = !isGlassMat && !mat.transparent; }
            added.push(m);
            if (surfTarget.enabled && (styleDef.effectKind === 'fur-wool' || styleDef.effectKind === 'plush') && Number(surfTarget.density ?? 0) > 0.001) {
              const furGeo = buildSurfaceFurGeometry(clippedBaseSurface, activeLigAtoms, surfTarget, {
                budget,
                wind: profile.wind,
                seed: profile.seed,
                plushMode: styleDef.effectKind === 'plush',
              });
              if (furGeo) {
                this._trackArtisticGeometry(furGeo, { windEnabled: Boolean(profile.wind?.enabled), role: 'surface-fur' });
                const furMat = createArtisticMaterial(styleId, 'surface-fur', { profile, renderBackend: this.renderBackend, useVertexColors: true });
                const furMesh = new THREE.Mesh(furGeo, furMat);
                furMesh.name = 'ProteinSurface_ArtisticFur';
                furMesh.userData = { kiteComponent: 'surface', kiteArtistic: true, kiteArtisticRole: 'surface-fur', kiteMeshKey: furMesh.name };
                furMesh.visibleToShadowRays = shadowsEnabled;
                if (shadowsOn) {
                  const hairShadow = this.renderBackend !== 'webgl2';
                  furMesh.castShadow = hairShadow;
                  furMesh.receiveShadow = hairShadow;
                }
                added.push(furMesh);
                this._artisticStats.strandCount += Number(furGeo.userData?.kiteStrandCount || 0);
              }
            }
          } else if (!surfTarget.enabled) {
            // Protein Surface artistic layer toggled OFF -> clean neutral scientific surface
            const mat = createComponentMaterial(
              { ...comp.surface, material: 'matte-clay' },
              { chainIndex: 0, componentId: 'surface', renderBackend: this.renderBackend }
            );
            if (clippedBaseSurface.getAttribute('color')) mat.vertexColors = true;
            const m = new THREE.Mesh(clippedBaseSurface, mat);
            m.name = 'ProteinSurface';
            m.userData = { kiteComponent: 'surface', kiteMeshKey: m.name };
            m.visibleToShadowRays = shadowsEnabled;
            if (shadowsOn) { m.castShadow = true; m.receiveShadow = true; }
            added.push(m);
          } else if (styleDef.effectKind === 'carved-wood') {
            const woodGeo = buildCarvedWoodSurfaceGeometry(clippedBaseSurface, surfTarget, {
              grainScale: profile.styleParams?.woodGrainScale ?? 1.15,
              seed: profile.seed,
            });
            this._trackArtisticGeometry(woodGeo, { role: 'surface-wood' });
            const mat = createArtisticMaterial(styleId, 'surface-base', {
              profile,
              renderBackend: this.renderBackend,
              useVertexColors: true,
            });
            const m = new THREE.Mesh(woodGeo, mat);
            m.name = 'ProteinSurface';
            m.userData = { kiteComponent: 'surface', kiteArtistic: true, kiteMeshKey: m.name };
            m.visibleToShadowRays = shadowsEnabled;
            if (shadowsOn) { m.castShadow = true; m.receiveShadow = true; }
            added.push(m);
          } else if (styleDef.effectKind === 'origami') {
            const origGeo = buildOrigamiSurfaceGeometry(clippedBaseSurface, surfTarget, {
              foldScale: profile.styleParams?.origamiFoldScale ?? 1.0,
              seed: profile.seed,
            });
            this._trackArtisticGeometry(origGeo, { role: 'surface-origami' });
            const mat = createArtisticMaterial(styleId, 'surface-base', {
              profile,
              renderBackend: this.renderBackend,
              useVertexColors: true,
            });
            const m = new THREE.Mesh(origGeo, mat);
            m.name = 'ProteinSurface';
            m.userData = { kiteComponent: 'surface', kiteArtistic: true, kiteMeshKey: m.name };
            m.visibleToShadowRays = shadowsEnabled;
            if (shadowsOn) { m.castShadow = true; m.receiveShadow = true; }
            added.push(m);
          } else if (styleDef.effectKind === 'lava') {
            const { crustGeo, magmaGeo } = buildLavaSurfaceLayers(clippedBaseSurface, surfTarget, {
              crackGlow: profile.styleParams?.lavaCrackGlow ?? 1.35,
              seed: profile.seed,
            });
            if (crustGeo) {
              this._trackArtisticGeometry(crustGeo, { role: 'surface-lava-crust' });
              const cMat = createArtisticMaterial(styleId, 'surface-base', {
                profile,
                renderBackend: this.renderBackend,
                useVertexColors: true,
              });
              const cm = new THREE.Mesh(crustGeo, cMat);
              cm.name = 'ProteinSurface';
              cm.userData = { kiteComponent: 'surface', kiteArtistic: true, kiteMeshKey: cm.name };
              cm.visibleToShadowRays = shadowsEnabled;
              if (shadowsOn) { cm.castShadow = true; cm.receiveShadow = true; }
              added.push(cm);
            }
            if (magmaGeo) {
              this._trackArtisticGeometry(magmaGeo, { role: 'surface-lava-magma' });
              const mMat = createArtisticMaterial(styleId, 'surface-protrusion', {
                profile,
                renderBackend: this.renderBackend,
                useVertexColors: true,
              });
              const mm = new THREE.Mesh(magmaGeo, mMat);
              mm.name = 'ProteinSurface_ArtisticMagma';
              mm.userData = { kiteComponent: 'surface', kiteArtistic: true, kiteMeshKey: mm.name };
              mm.visibleToShadowRays = false;
              added.push(mm);
            }
          } else {
            const isTransmissiveStyle =
              styleDef.effectKind === 'frozen' ||
              styleDef.effectKind === 'soap-bubble' ||
              styleDef.effectKind === 'neon';
            const useSciColor = surfTarget.colorSource === 'scientific';
            const baseMat = useSciColor
              ? createComponentMaterial(comp.surface, {
                  chainIndex: 0,
                  componentId: 'surface',
                  renderBackend: this.renderBackend,
                })
              : createArtisticMaterial(styleId, 'surface-base', {
                  profile,
                  renderBackend: this.renderBackend,
                  aoVertexColors: Boolean(clippedBaseSurface.getAttribute('color') && !isTransmissiveStyle),
                });
            if (clippedBaseSurface.getAttribute('color') && !isTransmissiveStyle && !['sasa', 'electrostatic', 'lipophilicity', 'plddt'].includes(comp.surface.colorMode)) {
              baseMat.vertexColors = true;
            }
            const baseMesh = new THREE.Mesh(clippedBaseSurface, baseMat);
            baseMesh.name = 'ProteinSurface';
            baseMesh.userData = { kiteComponent: 'surface', kiteArtistic: true, kiteMeshKey: baseMesh.name };
            baseMesh.visibleToShadowRays = shadowsEnabled && !isTransmissiveStyle && !baseMat.transparent;
            if (shadowsOn) {
              baseMesh.castShadow = !isTransmissiveStyle && !baseMat.transparent;
              baseMesh.receiveShadow = !isTransmissiveStyle && !baseMat.transparent;
            }
            added.push(baseMesh);

            // 3D wool/plush strands on clipped surface (clipped cleanly -> ZERO stray floating fibers!)
            if (styleDef.effectKind === 'fur-wool' || styleDef.effectKind === 'plush') {
              const effTarget =
                styleDef.effectKind === 'plush'
                  ? {
                      ...surfTarget,
                      density: Math.min(1.5, Number(profile.styleParams?.plushSeamDensity ?? 0.72) * 1.15),
                    }
                  : surfTarget;
              const furGeo = buildSurfaceFurGeometry(clippedBaseSurface, activeLigAtoms, effTarget, {
                budget,
                wind: profile.wind,
                seed: profile.seed,
                plushMode: styleDef.effectKind === 'plush',
              });
              if (furGeo) {
                this._trackArtisticGeometry(furGeo, {
                  windEnabled: Boolean(profile.wind?.enabled),
                  role: 'surface-fur',
                });
                const furMat = createArtisticMaterial(styleId, 'surface-fur', {
                  profile,
                  renderBackend: this.renderBackend,
                  useVertexColors: true,
                });
                const furMesh = new THREE.Mesh(furGeo, furMat);
                furMesh.name = 'ProteinSurface_ArtisticFur';
                furMesh.userData = {
                  kiteComponent: 'surface',
                  kiteArtistic: true,
                  kiteArtisticRole: 'surface-fur',
                  kiteMeshKey: furMesh.name,
                };
                furMesh.visibleToShadowRays = shadowsEnabled;
                if (shadowsOn) {
                  const hairShadow = this.renderBackend !== 'webgl2';
                  furMesh.castShadow = hairShadow;
                  furMesh.receiveShadow = hairShadow;
                }
                added.push(furMesh);
                this._artisticStats.strandCount += Number(furGeo.userData?.kiteStrandCount || 0);
              }
              if (styleDef.effectKind === 'plush') {
                const seamGeo = buildSurfaceProtrusionGeometry(clippedBaseSurface, activeLigAtoms, 'plush', {
                  paramValue: profile.styleParams?.plushSeamDensity ?? 0.72,
                  budget,
                  seed: profile.seed,
                  tipColor: styleDef.surfaceBase?.seamColor || '#eef4ff',
                });
                if (seamGeo) {
                  this._trackArtisticGeometry(seamGeo, { role: 'surface-plush-seams' });
                  const seamMat = createArtisticMaterial(styleId, 'surface-protrusion', {
                    profile,
                    renderBackend: this.renderBackend,
                    useVertexColors: true,
                  });
                  const sm = new THREE.Mesh(seamGeo, seamMat);
                  sm.name = 'ProteinSurface_ArtisticSeams';
                  sm.userData = { kiteComponent: 'surface', kiteArtistic: true, kiteMeshKey: sm.name };
                  added.push(sm);
                }
              }
            } else if (
              styleDef.effectKind === 'frozen' ||
              styleDef.effectKind === 'living-moss' ||
              styleDef.effectKind === 'crystal-cave'
            ) {
              const pKey = styleDef.characteristicControl?.key;
              const pVal = pKey ? profile.styleParams?.[pKey] : 0.75;
              const protGeo = buildSurfaceProtrusionGeometry(clippedBaseSurface, activeLigAtoms, styleDef.effectKind, {
                paramValue: pVal,
                budget,
                seed: profile.seed,
                rootColor: surfTarget.rootColor || styleDef.surfaceBase.rootColor,
                tipColor: surfTarget.tipColor || styleDef.surfaceBase.tipColor,
              });
              if (protGeo) {
                if (protGeo.userData?.kiteBudgetNotice) {
                  this._artisticStats.budgetNotice = protGeo.userData.kiteBudgetNotice;
                }
                this._trackArtisticGeometry(protGeo, { role: `surface-${styleDef.effectKind}` });
                const protMat = createArtisticMaterial(styleId, 'surface-protrusion', {
                  profile,
                  renderBackend: this.renderBackend,
                  useVertexColors: true,
                });
                const pm = new THREE.Mesh(protGeo, protMat);
                pm.name = 'ProteinSurface_ArtisticProtrusions';
                pm.userData = { kiteComponent: 'surface', kiteArtistic: true, kiteMeshKey: pm.name };
                pm.visibleToShadowRays = shadowsEnabled && !isTransmissiveStyle;
                if (shadowsOn) { pm.castShadow = !isTransmissiveStyle; pm.receiveShadow = true; }
                added.push(pm);
              }
            }
          }
        } else {
          const mat = createComponentMaterial(comp.surface, {
            chainIndex: 0,
            componentId: 'surface',
            renderBackend: this.renderBackend,
          });
          const hasAoColors = Boolean(
            surfaceGeo.getAttribute('color') &&
              !['sasa', 'electrostatic', 'lipophilicity', 'plddt'].includes(comp.surface.colorMode) &&
              comp.surface.material !== 'frosted-glass'
          );
          if (hasAoColors) {
            mat.vertexColors = true;
          }
          const m = new THREE.Mesh(
            this._maybeClipMeshGeometry(surfaceGeo, { isSurface: true, appearance }),
            mat
          );
          m.name = 'ProteinSurface';
          m.userData = {
            kiteComponent: 'surface',
            kiteMeshKey: m.name,
          };
          // Solid clay & volumetric SSS surfaces cast crisp shadows; only frosted-glass / transparent veils skip shadow rays.
          m.visibleToShadowRays =
            shadowsEnabled && !mat.transparent && mat.userData?.kiteMaterialId !== 'frosted-glass';
          if (shadowsOn) {
            m.castShadow = !mat.transparent && mat.userData?.kiteMaterialId !== 'frosted-glass';
            m.receiveShadow = !mat.transparent && mat.userData?.kiteMaterialId !== 'frosted-glass';
          }
          added.push(m);
        }
      }
    }

    const hidePresetSingleRibbon = Boolean(
      appearance?.surfaceCarve === 'preset' &&
        bundle.cfg?.hideSingleChainRibbon &&
        requestedSet.has('surface') &&
        comp.surface?.material !== 'frosted-glass'
    );
    if (requestedSet.has('cartoon') && !hidePresetSingleRibbon) {
      const fsDraft = appearance?.freestyleActive ? appearance.freestyleDraft : null;
      const fsCartoon = fsDraft?.targets?.cartoon;
      const fsChainOvs = fsDraft?.chainOverrides || {};
      let cIdx = 0;
      if (bundle.ribbonsByChain) {
        for (const [chainId, geo] of bundle.ribbonsByChain.entries()) {
          const chainLayer = fsChainOvs[chainId] || (fsDraft?.targets?.chain?.visible && fsDraft.activeChainId === chainId ? fsDraft.targets.chain : null);
          const effLayer = chainLayer && !chainLayer.bypass ? chainLayer : (fsCartoon && !fsCartoon.bypass && fsCartoon.materialEnabled !== false ? fsCartoon : null);
          const clippedRibbon = this._maybeClipMeshGeometry(geo, { isSurface: false, appearance });
          const useRibbonTex = Boolean(effLayer?.texture?.enabled && effLayer.texture.kind && effLayer.texture.kind !== 'none');
          const finalRibbonGeo = useRibbonTex
            ? applyFreestyleProceduralTextureToGeometry(clippedRibbon, effLayer.texture, bundle.activePoseAtoms?.length ? bundle.activePoseAtoms : (bundle.parsed?.ligandAtoms || []), {
                baseColorHex: effLayer?.material?.albedo || null,
                modelMatrix: this._modelTransformMatrix,
              })
            : clippedRibbon;
          if (finalRibbonGeo !== clippedRibbon) {
            this._trackArtisticGeometry(finalRibbonGeo, { role: 'cartoon-freestyle-tex' });
          }
          const mat = effLayer
            ? createFreestyleMaterial(effLayer, { chainIndex: cIdx, renderBackend: this.renderBackend, useVertexColors: useRibbonTex })
            : createComponentMaterial(comp.cartoon, {
                chainIndex: cIdx,
                componentId: 'cartoon',
                renderBackend: this.renderBackend,
              });
          const m = new THREE.Mesh(
            finalRibbonGeo,
            mat
          );
          m.name = `ProteinCartoon_${chainId}`;
          m.userData = {
            kiteComponent: 'cartoon',
            kiteChain: chainId,
            kiteMeshKey: m.name,
            ...(chainLayer ? { kiteFreestyleChainOverride: chainId } : {}),
          };
          m.visibleToShadowRays = shadowsEnabled && !mat.transparent;
          if (shadowsOn) {
            m.castShadow = !mat.transparent;
            m.receiveShadow = !mat.transparent;
          }
          added.push(m);
          cIdx += 1;
        }
      }
      if (Array.isArray(bundle.ribbonOverrides)) {
        for (const ov of bundle.ribbonOverrides) {
          const hexNoHash = String(ov.hex || '').replace(/^#/, '');
          const mat = createComponentMaterial(
            { ...comp.cartoon, colorMode: 'uniform', color: ov.hex },
            {
              chainIndex: 0,
              componentId: 'cartoon',
              renderBackend: this.renderBackend,
            }
          );
          const m = new THREE.Mesh(
            this._maybeClipMeshGeometry(ov.geo, { isSurface: false, appearance }),
            mat
          );
          m.name = `ProteinCartoonOverride_${hexNoHash}_${ov.chainId}`;
          m.userData = {
            kiteComponent: 'cartoon',
            kiteChain: ov.chainId,
            kiteOverrideHex: ov.hex,
            kiteMeshKey: m.name,
          };
          if (shadowsOn) {
            m.castShadow = !mat.transparent;
            m.receiveShadow = !mat.transparent;
          }
          added.push(m);
        }
      }
    }

    if (requestedSet.has('pocket') && bundle.pocketByElem) {
      const fsDraft = appearance?.freestyleActive ? appearance.freestyleDraft : null;
      const fsPocket = fsDraft?.targets?.pocket;
      const fsSelRes = fsDraft?.targets?.selectedResidues;
      const useSelRes = Boolean(fsSelRes?.visible && !fsSelRes.bypass && (fsDraft?.residueScope?.keys?.length || 0) > 0);
      const invertSelRes = fsDraft?.residueScope?.mode === 'inverted';
      const pocketBaseVisible = Boolean(comp.pocket?.visible);
      for (const [elem, geo] of bundle.pocketByElem) {
        const isOverride = String(elem).startsWith('C_OVR_');
        const ovHex = isOverride ? `#${elem.slice(6)}` : null;
        const matchesSelMask = (isOverride && !invertSelRes) || (!isOverride && invertSelRes);
        if (!pocketBaseVisible && useSelRes && !matchesSelMask) {
          continue;
        }
        const pocketSpec = isOverride
          ? { ...comp.pocket, colorMode: 'uniform', color: ovHex }
          : comp.pocket;
        const activePocketLayer =
          useSelRes && matchesSelMask
            ? fsSelRes
            : fsPocket && !fsPocket.bypass && fsPocket.materialEnabled !== false && !isOverride
              ? fsPocket
              : null;
        const clippedPocket = this._maybeClipMeshGeometry(geo, { isSurface: false, appearance });
        const usePocketTex = Boolean(
          activePocketLayer?.texture?.enabled && activePocketLayer.texture.kind && activePocketLayer.texture.kind !== 'none'
        );
        const finalPocketGeo = usePocketTex
          ? applyFreestyleProceduralTextureToGeometry(
              clippedPocket,
              activePocketLayer.texture,
              bundle.activePoseAtoms?.length ? bundle.activePoseAtoms : (bundle.parsed?.ligandAtoms || []),
              {
                baseColorHex: activePocketLayer?.material?.albedo || null,
                modelMatrix: this._modelTransformMatrix,
              }
            )
          : clippedPocket;
        if (finalPocketGeo !== clippedPocket) {
          this._trackArtisticGeometry(finalPocketGeo, { role: 'pocket-freestyle-tex' });
        }
        let mat;
        if (activePocketLayer) {
          mat = createFreestyleMaterial(activePocketLayer, {
            element: isOverride ? 'C' : elem,
            renderBackend: this.renderBackend,
            useVertexColors: usePocketTex,
          });
        } else {
          mat = createComponentMaterial(pocketSpec, {
            element: isOverride ? 'C' : elem,
            componentId: 'pocket',
            renderBackend: this.renderBackend,
          });
        }
        const m = new THREE.Mesh(
          finalPocketGeo,
          mat
        );
        m.name = isOverride ? `PocketOverride_${elem.slice(6)}` : `Pocket_${elem}`;
        m.userData = {
          kiteComponent: 'pocket',
          kiteElement: isOverride ? 'C' : elem,
          ...(ovHex ? { kiteOverrideHex: ovHex } : {}),
          kiteMeshKey: m.name,
        };
        m.visibleToShadowRays = shadowsEnabled && !mat.transparent;
        if (shadowsOn) {
          m.castShadow = !mat.transparent;
          m.receiveShadow = !mat.transparent;
        }
        added.push(m);
      }
    }

    if (requestedSet.has('metals') && bundle.metalsByElem) {
      const fsMetals = appearance?.freestyleActive ? appearance.freestyleDraft?.targets?.metals : null;
      for (const [elem, geo] of bundle.metalsByElem) {
        const activeMetalsLayer = fsMetals && !fsMetals.bypass && fsMetals.materialEnabled !== false ? fsMetals : null;
        const clippedMetal = this._maybeClipMeshGeometry(geo, { isSurface: false, appearance });
        const useMetalTex = Boolean(
          activeMetalsLayer?.texture?.enabled && activeMetalsLayer.texture.kind && activeMetalsLayer.texture.kind !== 'none'
        );
        const finalMetalGeo = useMetalTex
          ? applyFreestyleProceduralTextureToGeometry(
              clippedMetal,
              activeMetalsLayer.texture,
              bundle.activePoseAtoms?.length ? bundle.activePoseAtoms : (bundle.parsed?.ligandAtoms || []),
              {
                baseColorHex: activeMetalsLayer?.material?.albedo || null,
                modelMatrix: this._modelTransformMatrix,
              }
            )
          : clippedMetal;
        if (finalMetalGeo !== clippedMetal) {
          this._trackArtisticGeometry(finalMetalGeo, { role: 'metals-freestyle-tex' });
        }
        const mat = activeMetalsLayer
          ? createFreestyleMaterial(activeMetalsLayer, {
              element: elem,
              renderBackend: this.renderBackend,
              useVertexColors: useMetalTex,
            })
          : createComponentMaterial(comp.metals, {
              element: elem,
              componentId: 'metals',
              renderBackend: this.renderBackend,
            });
        const m = new THREE.Mesh(
          finalMetalGeo,
          mat
        );
        m.name = `Metal_${elem}`;
        m.userData = {
          kiteComponent: 'metals',
          kiteElement: elem,
          kiteMeshKey: m.name,
        };
        m.visibleToShadowRays = shadowsEnabled && !mat.transparent;
        if (shadowsOn) {
          m.castShadow = !mat.transparent;
          m.receiveShadow = !mat.transparent;
        }
        added.push(m);
      }
    }

    if (this.renderBackend === 'webgl2') {
      // Front-face depth prepass for translucent WebGL2 molecular shells (Soap Bubble, Frozen Ice, Frosted Glass)
      // eliminates overlapping interior polygon clutter while letting opaque ligands inside shine through.
      const withPrepass = [];
      for (const m of added) {
        if (m?.isMesh && m.userData?.kiteComponent === 'surface' && m.material?.transparent && !m.material?.depthWrite) {
          const pre = createWebGL2DepthPrepassMesh(m);
          if (pre) withPrepass.push(pre);
        }
        withPrepass.push(m);
      }
      return withPrepass;
    }

    return added;
  }

  async _applySceneState(bundle, { resetCamera = true } = {}) {
    this.complete = false;
    this.oidnComplete = false;
    this._oidnBeforeDataUrl = null;
    this.oidnProgress = 0;
    this.latestSamples = null;
    this.renderCompletedMs = null;

    this._disposeActiveMaterials();
    if (this._gradientBgTex) {
      try { this._gradientBgTex.dispose(); } catch {}
      this._gradientBgTex = null;
    }
    const storedAppearance = normalizeSceneAppearance(this.sceneAppearance);
    this.sceneAppearance = storedAppearance;
    const appearance = this._resolveEffectiveAppearance(storedAppearance);
    this._artisticStats = {
      active: Boolean(appearance.artisticActive),
      mode: appearance.effectiveStudioMode || 'scientific',
      subMode: appearance.effectiveArtisticSubMode || (appearance.artisticActive ? 'presets' : null),
      freestyleActive: Boolean(appearance.freestyleActive),
      styleId: appearance.activeArtisticStyleId || null,
      styleName: appearance.activeArtisticStyleName || null,
      strandCount: 0,
      bondCount: 0,
      requestedQuality: appearance.artisticActive
        ? (appearance.freestyleDraft?.quality || appearance.artisticProfile?.quality || 'balanced')
        : null,
      appliedQuality: appearance.artisticActive
        ? (appearance.freestyleDraft?.quality || appearance.artisticProfile?.quality || 'balanced')
        : null,
      budgetNotice: null,
      windEnabled: Boolean(
        appearance.artisticActive &&
          (appearance.freestyleActive
            ? Object.values(appearance.freestyleDraft?.targets || {}).some(
                (t) => t && !t.bypass && t.fiber?.enabled && t.fiber?.wind?.enabled
              )
            : appearance.artisticProfile?.wind?.enabled)
      ),
      windPhaseSec: appearance.artisticActive
        ? Number(
            appearance.freestyleActive
              ? (Object.values(appearance.freestyleDraft?.targets || {}).find(
                  (t) => t && !t.bypass && t.fiber?.enabled && t.fiber?.wind?.enabled
                )?.fiber?.wind?.phaseSec ?? 0)
              : (appearance.artisticProfile?.wind?.phaseSec ?? 0)
          )
        : 0,
    };
    if (appearance.freestyleActive && appearance.freestyleDraft) {
      const fs = appearance.freestyleDraft;
      this.lightsPinnedToWorld = fs.lighting?.lockToCamera === false;
      this._freestylePostFx = fs.postFx || null;
      this.setCameraLocked(Boolean(fs.cameraOptics?.cameraLocked));
      this._applyFreestyleRenderParams(fs.render, { resetPathTracer: false });
      if (fs.lighting?.hdriPreset === 'custom-file' && fs.lighting.hdriCustomDataUrl) {
        const key = `${fs.lighting.hdriCustomName || ''}:${fs.lighting.hdriCustomDataUrl.length}`;
        if (this._customHdriKey !== key) {
          try {
            const tex = await loadCustomHdriTextureFromDataUrl(fs.lighting.hdriCustomDataUrl, fs.lighting.hdriCustomName || '');
            if (tex) {
              if (this._customHdriTex && this._customHdriTex !== tex) {
                try { this._customHdriTex.dispose(); } catch {}
              }
              this._customHdriTex = tex;
              this._customHdriKey = key;
            }
          } catch {
            // Fall back cleanly to built-in HDRI without failing scene build
          }
        }
      }
    } else {
      this._freestylePostFx = null;
      this.setCameraLocked(false);
    }
    this._syncLiveCanvasPostFxPreview();
    if (resetCamera) {
      this._userManuallyOrbited = false;
      this._preRevealCameraSnapshot = null;
    }
    this._syncBundleResidueOverrides(bundle, appearance);
    const comp = appearance.components;
    const env = resolveStudioEnvironment(appearance);
    this.activeMatSet = env;
    const isWebGL2 = this.renderBackend === 'webgl2';

    this._applyProteinStageBounds(bundle);
    const hadBasis = Boolean(this.activeBasis);
    const fovDeg = appearance.viewOptics?.fovDeg ?? 36;
    const basis = !resetCamera && this.activeBasis
      ? this.activeBasis
      : this.computeAutoFullViewBasis(bundle, {
          fovDeg,
          direction: bundle.cfg?.cameraDir,
          up: bundle.cfg?.cameraUp,
        });
    this._applyLightingForBasis(basis, { syncPathTracer: false, bundle });

    if (resetCamera || !hadBasis) {
      this._applyCameraToControls(basis, { fovDeg, focusToOrigin: false });
    }
    this._syncCameraProjectionParams(appearance.viewOptics, { env });
    this._syncWebglClippingPlanes(appearance.viewOptics);

    const group = new THREE.Group();
    group.name = `${bundle.complexKey}_${appearance.presetId}`;

    const requested = new Set();
    if (comp.surface?.visible) requested.add('surface');
    if (comp.cartoon?.visible) requested.add('cartoon');
    if (
      comp.pocket?.visible ||
      (appearance?.freestyleActive &&
        appearance.freestyleDraft?.targets?.selectedResidues?.visible &&
        !appearance.freestyleDraft?.targets?.selectedResidues?.bypass &&
        (appearance.freestyleDraft?.residueScope?.keys?.length || 0) > 0)
    ) {
      requested.add('pocket');
    }
    if (comp.metals?.visible) requested.add('metals');

    const builtMeshes = await this._collectComponentMeshes(bundle, appearance, requested);
    for (const m of builtMeshes) group.add(m);

    await this._ensureLigandGeometryForAppearance(bundle, appearance);
    const ligGroup = this._buildLigandGroup(bundle, appearance);
    this.activeLigandGroup = ligGroup;
    if (ligGroup.children.length > 0) {
      group.add(ligGroup);
    }

    // F06 (U19): Apply any active model world transform (identity by default) so world-space vs object-space textures
    // can be genuinely verified under real model rotation/translation on both WebGPU and WebGL2.
    if (this._modelTransformMatrix) {
      const pos = new THREE.Vector3();
      const quat = new THREE.Quaternion();
      const scl = new THREE.Vector3();
      this._modelTransformMatrix.decompose(pos, quat, scl);
      group.position.copy(pos);
      group.quaternion.copy(quat);
      group.scale.copy(scl);
      group.updateMatrixWorld(true);
    }

    this.activeSceneGroup = group;
    this.scene.add(group);
    this.triangles = countSceneTriangles(group);

    const snapNow = this.getCameraSnapshot();
    if (snapNow) {
      const fx = snapNow.target[0] - snapNow.position[0];
      const fy = snapNow.target[1] - snapNow.position[1];
      const fz = snapNow.target[2] - snapNow.position[2];
      const fLen = Math.hypot(fx, fy, fz) || 1;
      this._lastViewForward = [fx / fLen, fy / fLen, fz / fLen];
    }

    this.renderer.toneMapping = env.toneMapping;
    this.renderer.toneMappingExposure = env.exposure;

    if (this.triangles > 0) {
      if (isWebGL2) {
        const tRender0 = performance.now();
        this.bvhInitMs = 0;
        this._renderWebGLNow();
        this.renderStartMs = tRender0;
        this.renderCompletedMs = Math.max(1, Math.round(performance.now() - tRender0));
        this.latestSamples = null;
        this.stage = 'complete';
        this.complete = true;
      } else {
        const tBvh0 = performance.now();
        this.stage = 'building-bvh';
        this._emitUpdate();
        try {
          this._pendingCameraSettle = false;
          this._ptRenderEpoch = this._cameraEpoch;
          await this.pathTracer.setScene(this.scene, this.camera);
          this._ptRenderEpoch = this._cameraEpoch;
        } catch (err) {
          this.stage = 'error';
          this._onError?.(err);
          this._emitUpdate();
          throw err;
        }
        this.bvhInitMs = Math.round(performance.now() - tBvh0);
        this.renderStartMs = performance.now();
        this.stage = 'rendering';
      }
    } else {
      this.bvhInitMs = 0;
      this.renderStartMs = 0;
      this.stage = 'empty';
      this.renderer?.render?.(this.scene, this.camera);
    }
    this._renderStudioOverlayLabels();
    this._renderStudioFogOverlay();
    this._emitUpdate();
  }

  /**
   * Updates `viewOptics` (Projection, FOV/OrthoScale, Near/Far Slab, Depth Fog, Optical DoF,
   * Capped Slice) immediately on Camera/Fog, and debounces geometry/BVH rebuild when slice or
   * WebGPU slab changes.
   *
   * @param {object} [patchOrFull]
   * @param {{ replace?: boolean, debounceGeometryMs?: number }} [options]
   */
  setViewOptics(patchOrFull = {}, options = {}) {
    const prevVo = normalizeViewOptics(this.sceneAppearance?.viewOptics);
    const nextRaw = options.replace ? patchOrFull : { ...prevVo, ...(patchOrFull || {}) };
    const nextVo = normalizeViewOptics(nextRaw);

    this.sceneAppearance = normalizeSceneAppearance({
      ...this.sceneAppearance,
      viewOptics: nextVo,
    });

    const sliceChanged =
      prevVo.sliceMode !== nextVo.sliceMode ||
      Math.abs(prevVo.sliceOffset - nextVo.sliceOffset) > 1e-4 ||
      Math.abs(prevVo.sliceThickness - nextVo.sliceThickness) > 1e-4 ||
      prevVo.sliceInvert !== nextVo.sliceInvert ||
      prevVo.sliceAffectAtoms !== nextVo.sliceAffectAtoms;
    const slabChanged =
      prevVo.slabEnabled !== nextVo.slabEnabled ||
      Math.abs(prevVo.slabNearOffset - nextVo.slabNearOffset) > 1e-4 ||
      Math.abs(prevVo.slabFarOffset - nextVo.slabFarOffset) > 1e-4;
    const cameraOpticsChanged =
      prevVo.projection !== nextVo.projection ||
      Math.abs(prevVo.fovDeg - nextVo.fovDeg) > 1e-4 ||
      Math.abs(prevVo.orthoScale - nextVo.orthoScale) > 1e-4 ||
      Math.abs(prevVo.focusOffset - nextVo.focusOffset) > 1e-4 ||
      prevVo.dofEnabled !== nextVo.dofEnabled ||
      Math.abs(prevVo.dofFStop - nextVo.dofFStop) > 1e-4;

    const swappedCamera = this._syncCameraProjectionParams(nextVo, { env: this.activeMatSet });
    this._syncWebglClippingPlanes(nextVo);
    this._renderStudioOverlayLabels();
    this._renderStudioFogOverlay();

    const bundle = this.cachedBundles.get(this.complexKey);
    const needsGeometryRebuild =
      Boolean(bundle && this.activeSceneGroup) &&
      (sliceChanged || (this.renderBackend === 'webgpu' && slabChanged));

    if (needsGeometryRebuild) {
      const waitMs = Number.isFinite(Number(options.debounceGeometryMs))
        ? Math.max(0, Number(options.debounceGeometryMs))
        : 90;
      if (this._sliceRebuildTimer) {
        clearTimeout(this._sliceRebuildTimer);
        this._sliceRebuildTimer = null;
      }
      const trigger = () =>
        this._enqueueSceneOp(async () => {
          const b = this.cachedBundles.get(this.complexKey);
          if (b && !this._disposed) {
            await this._applySceneState(b, { resetCamera: false });
          }
        });
      if (waitMs <= 0) {
        return trigger().then(() => ({ ...nextVo }));
      }
      this._sliceRebuildTimer = setTimeout(() => {
        this._sliceRebuildTimer = null;
        if (!this._disposed) void trigger();
      }, waitMs);
      return Promise.resolve({ ...nextVo });
    }

    if ((cameraOpticsChanged || slabChanged) && this.triangles > 0 && !this._sceneBusy && !this._disposed) {
      this._cameraEpoch += 1;
      if (this.renderBackend === 'webgl2') {
        this._renderWebGLNow();
      } else if (this.pathTracer?.scene) {
        if (swappedCamera) {
          this.pathTracer.setCamera(this.camera);
        } else {
          this.pathTracer.updateCamera();
        }
        this.complete = false;
        this.oidnComplete = false;
        this.renderCompletedMs = null;
        this.renderStartMs = performance.now();
        this._ptRenderEpoch = this._cameraEpoch;
        this._emitUpdate();
      }
    }
    return Promise.resolve({ ...nextVo });
  }

  getViewOptics() {
    return normalizeViewOptics(this.sceneAppearance?.viewOptics);
  }

  _resetFogWebGLState() {
    if (this._fogGlState?.vaoMap) {
      this._fogGlState.vaoMap.clear();
    }
    this._fogGlState = null;
  }

  _disposeFogWebGL() {
    const gl = this._fogGl;
    const state = this._fogGlState;
    if (gl && state && !gl.isContextLost?.()) {
      for (const entry of state.vaoMap.values()) {
        if (entry.vao) gl.deleteVertexArray(entry.vao);
        if (entry.posBuf) gl.deleteBuffer(entry.posBuf);
        if (entry.idxBuf) gl.deleteBuffer(entry.idxBuf);
      }
      state.vaoMap.clear();
      if (state.program) gl.deleteProgram(state.program);
    } else if (state?.vaoMap) {
      state.vaoMap.clear();
    }
    this._fogGlState = null;
    this._fogGl = null;
  }

  _ensureFogWebGL() {
    const canvas = this._fogOverlayCanvas;
    if (!canvas || this._fogGlUnavailable || this._disposed) return null;
    if (!this._fogGl) {
      const gl = canvas.getContext?.('webgl2', {
        alpha: true,
        premultipliedAlpha: true,
        antialias: true,
        depth: true,
        stencil: false,
        preserveDrawingBuffer: true,
      }) || null;
      if (!gl) {
        this._fogGlUnavailable = true;
        return null;
      }
      this._fogGl = gl;
    }
    const gl = this._fogGl;
    if (gl.isContextLost?.()) {
      this._resetFogWebGLState();
      return null;
    }
    if (!this._fogGlState) {
      try {
        const program = compileFogShaderProgram(gl, STUDIO_FOG_VS, STUDIO_FOG_FS);
        const u = (name) => gl.getUniformLocation(program, name);
        this._fogGlState = {
          program,
          vaoMap: new Map(),
          frameCounter: 0,
          clipPlaneData: new Float32Array(16),
          uniforms: {
            uModelMatrix: u('uModelMatrix'),
            uViewMatrix: u('uViewMatrix'),
            uProjMatrix: u('uProjMatrix'),
            uCamPos: u('uCamPos'),
            uCamFwd: u('uCamFwd'),
            uFocusDepth: u('uFocusDepth'),
            uClearHalfWidth: u('uClearHalfWidth'),
            uNearDepth: u('uNearDepth'),
            uFarDepth: u('uFarDepth'),
            uFrontIntensity: u('uFrontIntensity'),
            uBackIntensity: u('uBackIntensity'),
            uSlabEnabled: u('uSlabEnabled'),
            uSlabNear: u('uSlabNear'),
            uSlabFar: u('uSlabFar'),
            uApplyAtomSlice: u('uApplyAtomSlice'),
            uClipPlaneCount: u('uClipPlaneCount'),
            uClipPlanes: u('uClipPlanes[0]') ?? u('uClipPlanes'),
            uHasInvertedSlab: u('uHasInvertedSlab'),
            uInvSlabNeg: u('uInvSlabNeg'),
            uInvSlabPos: u('uInvSlabPos'),
            uSphereMode: u('uSphereMode'),
            uSphere: u('uSphere'),
            uFogColor: u('uFogColor'),
            uMeshOpacity: u('uMeshOpacity'),
          },
        };
      } catch (err) {
        console.warn('[StudioEngine] WebGL2 fog shader init failed:', err);
        this._fogGlUnavailable = true;
        return null;
      }
    }
    return { gl, state: this._fogGlState };
  }

  _getOrCreateFogVao(gl, state, geometry) {
    const posAttr = geometry?.attributes?.position;
    if (!posAttr || posAttr.count <= 0) return null;
    const indexAttr = geometry.index || null;
    const key = geometry.uuid || geometry;
    const posVer = posAttr.version ?? 0;
    const idxVer = indexAttr ? (indexAttr.version ?? 0) : -1;
    let entry = state.vaoMap.get(key);
    const needsUpload =
      !entry ||
      entry.posVersion !== posVer ||
      entry.idxVersion !== idxVer ||
      entry.posCount !== posAttr.count ||
      entry.idxCount !== (indexAttr ? indexAttr.count : 0);

    if (needsUpload) {
      if (!entry) {
        entry = {
          vao: gl.createVertexArray(),
          posBuf: gl.createBuffer(),
          idxBuf: null,
        };
        state.vaoMap.set(key, entry);
      }
      gl.bindVertexArray(entry.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, entry.posBuf);
      gl.bufferData(gl.ARRAY_BUFFER, extractFogPositionsArray(posAttr), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

      if (indexAttr && indexAttr.count > 0) {
        if (!entry.idxBuf) entry.idxBuf = gl.createBuffer();
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, entry.idxBuf);
        const rawIdx = indexAttr.array;
        if (rawIdx instanceof Uint16Array) {
          gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, rawIdx, gl.STATIC_DRAW);
          entry.idxType = gl.UNSIGNED_SHORT;
        } else {
          const idxArr = rawIdx instanceof Uint32Array ? rawIdx : Uint32Array.from(rawIdx);
          gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idxArr, gl.STATIC_DRAW);
          entry.idxType = gl.UNSIGNED_INT;
        }
        entry.indexed = true;
        entry.drawCount = indexAttr.count;
      } else {
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);
        if (entry.idxBuf) {
          gl.deleteBuffer(entry.idxBuf);
          entry.idxBuf = null;
        }
        entry.indexed = false;
        entry.drawCount = posAttr.count;
      }
      gl.bindVertexArray(null);
      entry.posVersion = posVer;
      entry.idxVersion = idxVer;
      entry.posCount = posAttr.count;
      entry.idxCount = indexAttr ? indexAttr.count : 0;
    }

    entry.lastFrame = state.frameCounter;
    return entry;
  }

  _renderStudioFogOverlay() {
    const canvas = this._fogOverlayCanvas;
    if (!canvas || this._disposed) return;
    // AR-01: Read resolved effective appearance so Scientific Quantitative Color Protection ALWAYS suppresses fog!
    const eff = this._resolveEffectiveAppearance(this.sceneAppearance);
    const vo = normalizeViewOptics(eff?.viewOptics);
    const hasFog =
      !eff?.quantitativeColorProtectionActive &&
      vo.fogEnabled &&
      (vo.fogFrontIntensity > 0.005 || vo.fogBackIntensity > 0.005);
    const hasScene = Boolean(this.activeSceneGroup && this.triangles > 0 && this.camera && this.controls);

    if (!hasFog || !hasScene) {
      canvas.style.opacity = '0';
      if (this._fogGl && !this._fogGl.isContextLost?.() && canvas.width > 0 && canvas.height > 0) {
        this._fogGl.viewport(0, 0, canvas.width, canvas.height);
        this._fogGl.clearColor(0, 0, 0, 0);
        this._fogGl.clearDepth(1.0);
        this._fogGl.clear(this._fogGl.COLOR_BUFFER_BIT | this._fogGl.DEPTH_BUFFER_BIT);
      }
      return;
    }

    const fogCtx = this._ensureFogWebGL();
    if (!fogCtx) {
      canvas.style.opacity = '0';
      return;
    }
    const { gl, state } = fogCtx;
    const dpr = typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio) ? window.devicePixelRatio : 1;
    const fallbackW = Math.round((this.canvas?.clientWidth || this._logicalWidth || canvas.clientWidth || 640) * dpr);
    const fallbackH = Math.round((this.canvas?.clientHeight || this._logicalHeight || canvas.clientHeight || 400) * dpr);
    const targetW = Math.max(1, Math.min(4096, this.canvas?.width || fallbackW));
    const targetH = Math.max(1, Math.min(4096, this.canvas?.height || fallbackH));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    this.scene?.updateMatrixWorld(true);
    this.camera.updateMatrixWorld(true);

    const camPos = this.camera.position;
    const camTgt = this.controls.target;
    const fwd = new THREE.Vector3().subVectors(camTgt, camPos);
    const camDist = fwd.length() || 42;
    fwd.divideScalar(camDist);

    const nearOff = Math.min(vo.slabNearOffset, vo.slabFarOffset - 0.5);
    const farOff = Math.max(vo.slabFarOffset, nearOff + 0.5);
    const slabNear = Math.max(0.2, camDist + nearOff);
    const slabFar = Math.max(slabNear + 0.5, camDist + farOff);
    const nearDepth = vo.slabEnabled ? slabNear : Math.max(0.2, camDist + vo.focusOffset - vo.fogClearHalfWidth - 28.0);
    const farDepth = vo.slabEnabled ? slabFar : camDist + vo.focusOffset + vo.fogClearHalfWidth + 32.0;
    const focusDepth = Math.max(0.5, camDist + vo.focusOffset);

    const fsFogHex = eff?.freestyleDraft?.cameraOptics?.fogColor;
    const bgHex =
      typeof fsFogHex === 'string' && /^#[0-9a-fA-F]{6}$/.test(fsFogHex)
        ? parseInt(fsFogHex.slice(1), 16)
        : Number.isFinite(this.activeMatSet?.bgColor)
          ? (this.activeMatSet.bgColor >>> 0)
          : 0xffffff;
    const fogR = ((bgHex >> 16) & 255) / 255;
    const fogG = ((bgHex >> 8) & 255) / 255;
    const fogB = (bgHex & 255) / 255;

    const projMat = computeWebGLFogProjectionMatrix(this.camera, this._fogProjMat);
    const viewMat = this.camera.matrixWorldInverse;

    const opaqueMeshes = [];
    const translucentMeshes = [];
    this.activeSceneGroup.traverse((obj) => {
      if (!obj?.isMesh || !obj.visible) return;
      const posAttr = obj.geometry?.attributes?.position;
      if (!posAttr || posAttr.count <= 0) return;
      const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
      const matId = mat?.userData?.kiteMaterialId;
      const matOpacity = Number.isFinite(mat?.opacity) ? Math.min(1, Math.max(0, mat.opacity)) : 1.0;
      const isSurfaceMesh =
        obj.userData?.kiteComponent === 'surface' ||
        obj.name === 'ProteinSurface' ||
        obj.name === 'LigandSurface';
      const isTranslucent =
        matOpacity < 0.85 || matId === 'frosted-glass' || matId === 'ligand-surface';
      const item = { mesh: obj, opacity: matOpacity, isSurfaceMesh };
      if (isTranslucent) translucentMeshes.push(item);
      else opaqueMeshes.push(item);
    });

    if (opaqueMeshes.length === 0 && translucentMeshes.length === 0) {
      canvas.style.opacity = '0';
      return;
    }

    const sliceClipSpec =
      this.renderBackend === 'webgl2' && vo.sliceMode !== 'none' && vo.sliceAffectAtoms
        ? buildStudioClipPlanes(vo, this.getCameraSnapshot(), {
            includeSlab: false,
            includeSlice: true,
            sliceCenter: this._getActiveSliceCenter(),
          })
        : null;

    state.frameCounter += 1;
    const u = state.uniforms;
    gl.viewport(0, 0, targetW, targetH);
    gl.clearColor(0, 0, 0, 0);
    gl.clearDepth(1.0);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.CULL_FACE);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    gl.useProgram(state.program);
    gl.uniformMatrix4fv(u.uViewMatrix, false, viewMat.elements);
    gl.uniformMatrix4fv(u.uProjMatrix, false, projMat.elements);
    gl.uniform3f(u.uCamPos, camPos.x, camPos.y, camPos.z);
    gl.uniform3f(u.uCamFwd, fwd.x, fwd.y, fwd.z);
    gl.uniform1f(u.uFocusDepth, focusDepth);
    gl.uniform1f(u.uClearHalfWidth, vo.fogClearHalfWidth);
    gl.uniform1f(u.uNearDepth, nearDepth);
    gl.uniform1f(u.uFarDepth, farDepth);
    gl.uniform1f(u.uFrontIntensity, vo.fogFrontIntensity);
    gl.uniform1f(u.uBackIntensity, vo.fogBackIntensity);
    gl.uniform1i(u.uSlabEnabled, vo.slabEnabled ? 1 : 0);
    gl.uniform1f(u.uSlabNear, slabNear);
    gl.uniform1f(u.uSlabFar, slabFar);
    gl.uniform3f(u.uFogColor, fogR, fogG, fogB);

    if (sliceClipSpec && sliceClipSpec.isActive) {
      const planes = sliceClipSpec.planes || [];
      const count = Math.min(4, planes.length);
      state.clipPlaneData.fill(0);
      for (let i = 0; i < count; i++) {
        state.clipPlaneData[i * 4] = planes[i].normal.x;
        state.clipPlaneData[i * 4 + 1] = planes[i].normal.y;
        state.clipPlaneData[i * 4 + 2] = planes[i].normal.z;
        state.clipPlaneData[i * 4 + 3] = planes[i].constant;
      }
      gl.uniform1i(u.uClipPlaneCount, count);
      if (u.uClipPlanes) gl.uniform4fv(u.uClipPlanes, state.clipPlaneData);
      if (sliceClipSpec.invertedSlab) {
        const { negPlane, posPlane } = sliceClipSpec.invertedSlab;
        gl.uniform1i(u.uHasInvertedSlab, 1);
        gl.uniform4f(u.uInvSlabNeg, negPlane.normal.x, negPlane.normal.y, negPlane.normal.z, negPlane.constant);
        gl.uniform4f(u.uInvSlabPos, posPlane.normal.x, posPlane.normal.y, posPlane.normal.z, posPlane.constant);
      } else {
        gl.uniform1i(u.uHasInvertedSlab, 0);
      }
      if (sliceClipSpec.sphere) {
        const sp = sliceClipSpec.sphere;
        gl.uniform1i(u.uSphereMode, sp.invert ? 2 : 1);
        gl.uniform4f(u.uSphere, sp.center[0], sp.center[1], sp.center[2], sp.radius);
      } else {
        gl.uniform1i(u.uSphereMode, 0);
      }
    } else {
      gl.uniform1i(u.uClipPlaneCount, 0);
      gl.uniform1i(u.uHasInvertedSlab, 0);
      gl.uniform1i(u.uSphereMode, 0);
    }

    const drawBatch = (batch, useOpacity) => {
      for (const item of batch) {
        const entry = this._getOrCreateFogVao(gl, state, item.mesh.geometry);
        if (!entry || entry.drawCount <= 0) continue;
        const applyAtomSlice = Boolean(sliceClipSpec?.isActive && !item.isSurfaceMesh);
        gl.uniform1i(u.uApplyAtomSlice, applyAtomSlice ? 1 : 0);
        gl.uniform1f(u.uMeshOpacity, useOpacity ? Math.max(0.05, Math.min(1, item.opacity)) : 1.0);
        gl.uniformMatrix4fv(u.uModelMatrix, false, item.mesh.matrixWorld.elements);
        gl.bindVertexArray(entry.vao);
        if (entry.indexed) {
          gl.drawElements(gl.TRIANGLES, entry.drawCount, entry.idxType, 0);
        } else {
          gl.drawArrays(gl.TRIANGLES, 0, entry.drawCount);
        }
      }
    };

    if (opaqueMeshes.length > 0) {
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      drawBatch(opaqueMeshes, false);
    }
    if (translucentMeshes.length > 0) {
      gl.depthMask(false);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      drawBatch(translucentMeshes, true);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }
    gl.bindVertexArray(null);

    const expireBefore = state.frameCounter - 4;
    for (const [key, entry] of state.vaoMap.entries()) {
      if (entry.lastFrame < expireBefore) {
        if (entry.vao) gl.deleteVertexArray(entry.vao);
        if (entry.posBuf) gl.deleteBuffer(entry.posBuf);
        if (entry.idxBuf) gl.deleteBuffer(entry.idxBuf);
        state.vaoMap.delete(key);
      }
    }
    canvas.style.opacity = '1';
  }

  getSideViewDepthProfile() {
    const vo = normalizeViewOptics(this.sceneAppearance?.viewOptics);
    const snap = this.getCameraSnapshot() || { position: [0, 0, 42], target: [0, 0, 0], up: [0, 1, 0] };
    const tgt = snap.target;
    const fx = tgt[0] - snap.position[0];
    const fy = tgt[1] - snap.position[1];
    const fz = tgt[2] - snap.position[2];
    const camDist = Math.hypot(fx, fy, fz) || 42;
    const fwd = [fx / camDist, fy / camDist, fz / camDist];
    const up = snap.up || [0, 1, 0];

    const points = [];
    const bundle = this.cachedBundles.get(this.complexKey);
    if (bundle) {
      const ligAtoms = bundle.activePoseAtoms?.length
        ? bundle.activePoseAtoms
        : (bundle.suppressCrystalLigand ? [] : bundle.parsed?.ligandAtoms);
      const ligCount = ligAtoms?.length || 0;
      const ligStride = Math.max(1, Math.ceil(ligCount / 90));
      for (let i = 0; i < ligCount; i += ligStride) {
        const a = ligAtoms[i];
        const dx = a.x - tgt[0];
        const dy = a.y - tgt[1];
        const dz = a.z - tgt[2];
        points.push([
          Math.round((dx * fwd[0] + dy * fwd[1] + dz * fwd[2]) * 100) / 100,
          Math.round((dx * up[0] + dy * up[1] + dz * up[2]) * 100) / 100,
          1,
        ]);
      }
      const fc = bundle.fogCoords;
      if (fc && fc.length >= 3) {
        const recCount = Math.floor(fc.length / 3);
        const stride = Math.max(1, Math.ceil(recCount / 260));
        for (let i = 0; i < recCount; i += stride) {
          const idx = i * 3;
          const dx = fc[idx] - tgt[0];
          const dy = fc[idx + 1] - tgt[1];
          const dz = fc[idx + 2] - tgt[2];
          points.push([
            Math.round((dx * fwd[0] + dy * fwd[1] + dz * fwd[2]) * 100) / 100,
            Math.round((dx * up[0] + dy * up[1] + dz * up[2]) * 100) / 100,
            0,
          ]);
        }
      }
    }

    return {
      camDist: Math.round(camDist * 100) / 100,
      nearOffset: vo.slabNearOffset,
      farOffset: vo.slabFarOffset,
      focusOffset: vo.focusOffset,
      clearHalfWidth: vo.fogClearHalfWidth,
      fovDeg: vo.fovDeg,
      projection: vo.projection,
      orthoScale: vo.orthoScale,
      points,
    };
  }

  computeAutoPocketSlab(padding = 9.0) {
    const pad = Math.max(2, Math.min(40, Number(padding) || 9.0));
    const snap = this.getCameraSnapshot() || { position: [0, 0, 42], target: [0, 0, 0] };
    const tgt = snap.target;
    const fx = tgt[0] - snap.position[0];
    const fy = tgt[1] - snap.position[1];
    const fz = tgt[2] - snap.position[2];
    const camDist = Math.hypot(fx, fy, fz) || 42;
    const fwd = [fx / camDist, fy / camDist, fz / camDist];

    const bundle = this.cachedBundles.get(this.complexKey);
    let minRelZ = Infinity;
    let maxRelZ = -Infinity;
    if (bundle) {
      const ligAtoms = bundle.activePoseAtoms?.length
        ? bundle.activePoseAtoms
        : (bundle.suppressCrystalLigand ? [] : bundle.parsed?.ligandAtoms);
      if (ligAtoms?.length) {
        for (const a of ligAtoms) {
          const z = (a.x - tgt[0]) * fwd[0] + (a.y - tgt[1]) * fwd[1] + (a.z - tgt[2]) * fwd[2];
          if (z < minRelZ) minRelZ = z;
          if (z > maxRelZ) maxRelZ = z;
        }
      }
      const fc = bundle.fogCoords;
      if (fc?.length >= 3) {
        for (let i = 0; i < fc.length; i += 3) {
          if (fc[i] * fc[i] + fc[i + 1] * fc[i + 1] + fc[i + 2] * fc[i + 2] <= 36.0) {
            const z = (fc[i] - tgt[0]) * fwd[0] + (fc[i + 1] - tgt[1]) * fwd[1] + (fc[i + 2] - tgt[2]) * fwd[2];
            if (z < minRelZ) minRelZ = z;
            if (z > maxRelZ) maxRelZ = z;
          }
        }
      }
    }

    if (!Number.isFinite(minRelZ) || !Number.isFinite(maxRelZ)) {
      minRelZ = -4.0;
      maxRelZ = 4.0;
    }

    const slabNearOffset = Math.max(-180, Math.min(175, Math.round((minRelZ - pad) * 10) / 10));
    const slabFarOffset = Math.max(slabNearOffset + 2.0, Math.min(180, Math.round((maxRelZ + pad) * 10) / 10));
    const focusOffset = Math.max(-120, Math.min(120, Math.round(0.5 * (minRelZ + maxRelZ) * 10) / 10));
    const fogClearHalfWidth = Math.max(4, Math.min(24, Math.round(((maxRelZ - minRelZ) * 0.5 + pad * 0.45) * 10) / 10));
    return {
      slabEnabled: true,
      slabNearOffset,
      slabFarOffset,
      focusOffset,
      fogClearHalfWidth,
    };
  }

  async _applyLigandPoseInternal(coordsInput, scoreKcal, poseMeta = {}) {
    if (poseMeta._poseOpEpoch !== undefined && poseMeta._poseOpEpoch !== this._poseOpEpoch) {
      return false;
    }
    const bundle = this.cachedBundles.get(this.complexKey);
    if (!bundle || !this.activeSceneGroup || this._disposed) return false;
    if (!coordsInput || coordsInput.length < 3) return false;

    const coordsFloat32Array =
      coordsInput instanceof Float32Array ? coordsInput : Float32Array.from(coordsInput);

    const t0 = performance.now();
    const refCenter = bundle.parsed.originalCentroid || bundle.parsed.center;
    const poseAtomCount = Math.floor(coordsFloat32Array.length / 3);
    const hasMatchingExtTopo =
      Array.isArray(poseMeta.ligandTopology?.atoms) &&
      poseMeta.ligandTopology.atoms.length === poseAtomCount &&
      poseAtomCount > 0;
    const canUseCrystalTopo =
      !hasMatchingExtTopo &&
      !poseMeta.ligandId &&
      Array.isArray(bundle.parsed.ligandAtoms) &&
      bundle.parsed.ligandAtoms.length === poseAtomCount &&
      poseAtomCount > 0;
    const baseTopology = hasMatchingExtTopo
      ? poseMeta.ligandTopology.atoms.map((a, idx) => ({
          rec: 'HETATM',
          name: a.name || a.atom_name || `${a.elem || 'C'}${idx + 1}`,
          resName: a.resName || a.res_name || 'LIG',
          chain: a.chain || 'L',
          resSeq: Number(a.resSeq ?? a.res_seq ?? 1),
          x: 0,
          y: 0,
          z: 0,
          elem: String(a.elem || 'C').trim().toUpperCase() || 'C',
        }))
      : canUseCrystalTopo
        ? bundle.parsed.ligandAtoms
        : Array.from({ length: poseAtomCount }, (_, idx) => ({
            rec: 'HETATM',
            name: `C${idx + 1}`,
            resName: 'LIG',
            chain: 'L',
            resSeq: 1,
            x: 0,
            y: 0,
            z: 0,
            elem: 'C',
          }));

    const updatedLigandAtoms = mapLigandPoseCoords(
      baseTopology,
      coordsFloat32Array,
      refCenter
    );
    if (updatedLigandAtoms.length === 0) return false;

    const prevLigandByElem = bundle.activeLigandByElem;
    const prevHBondGeo = bundle.hbondGeometry;
    const prevLigGroup = this.activeLigandGroup;
    let prevPocketByElem = null;

    const ro = normalizeResidueOverrides(this.sceneAppearance?.residueOverrides);
    const pocketRadius = Number(this.sceneAppearance?.pocketRadius ?? bundle.pocketRadius ?? 5.0);
    const hiddenSet = new Set(ro.hidden);
    const visibleProtAtoms = hiddenSet.size > 0
      ? bundle.parsed.proteinAtoms.filter((a) => {
          const rk = normalizeResidueKey(`${a.chain}:${a.resSeq}`);
          return !rk || !hiddenSet.has(rk);
        })
      : bundle.parsed.proteinAtoms;

    let pocketResidueKeys = null;
    if (ro.sticks.length > 0 || ro.hiddenSticks.length > 0 || hiddenSet.size > 0) {
      const baseAuto = extractPocketAndHBonds(visibleProtAtoms, updatedLigandAtoms, pocketRadius, {
        includePocketAtoms: true,
        maxPocketResidues: Infinity,
        hbondCutoff: 3.5,
        maxHbonds: 16,
      });
      const keys = new Set();
      for (const a of baseAuto.pocketAtoms) {
        const rk = normalizeResidueKey(`${a.chain}:${a.resSeq}`);
        if (rk) keys.add(rk);
      }
      for (const k of ro.hiddenSticks) keys.delete(k);
      for (const k of ro.sticks) {
        if (!hiddenSet.has(k)) keys.add(k);
      }
      pocketResidueKeys = keys;
    }

    const { pocketAtoms, hbondGeometry, hbondCount, pocketResidueCount } = extractPocketAndHBonds(
      visibleProtAtoms,
      updatedLigandAtoms,
      pocketRadius,
      {
        includePocketAtoms: true,
        maxPocketResidues: Infinity,
        pocketResidueKeys,
        hbondCutoff: 3.5,
        maxHbonds: 16,
      }
    );
    const nextPocketKeySig = this._computePocketAtomKeySig(pocketAtoms);
    const pocketChanged = nextPocketKeySig !== (bundle.activePocketKeySig || '');
    if (pocketChanged) {
      prevPocketByElem = bundle.pocketByElem;
      bundle.pocketByElem = buildBallAndStickByElement(pocketAtoms, {
        atomScale: 0.175,
        bondRadius: 0.105,
        sameResidueOnly: true,
        colorOverrideMap: ro.colors,
      });
      bundle.pocketRadius = pocketRadius;
      bundle.pocketResidueCount = pocketResidueCount;
      bundle.activePocketKeySig = nextPocketKeySig;
    }
    const cartoonQuality = this.sceneAppearance?.cartoonQuality || 'high';
    const cartoonSmoothness = Number.isFinite(Number(this.sceneAppearance?.cartoonSmoothness))
      ? Math.max(0, Math.min(10, Math.round(Number(this.sceneAppearance.cartoonSmoothness))))
      : 5;
    bundle.builtOverridesSig = JSON.stringify({
      ro,
      pocketRadius,
      posePocketSig: this._computePosePocketSig(updatedLigandAtoms),
      cartoonQuality,
      cartoonSmoothness,
    });
    bundle.hbondFromPose = true;
    const targetLigStyle = this.sceneAppearance?.ligandStyle || 'ball-and-stick';
    const ligandByElem = buildLigandGeometryByElement(updatedLigandAtoms, {
      style: targetLigStyle,
      isCrystalRef: false,
    });

    bundle.suppressCrystalLigand = false;
    bundle.activePoseAtoms = updatedLigandAtoms;
    bundle.activeLigandByElem = ligandByElem;
    bundle.builtLigandStyle = targetLigStyle;
    bundle.hbondGeometry = hbondGeometry;
    bundle.hbondCount = hbondCount;
    const hasCrystalRef = Boolean(
      (poseMeta.isRedock || poseMeta.showCrystalReference) &&
        !poseMeta.ligandTopology?.atoms?.length &&
        bundle.parsed.ligandAtoms?.length > 0
    );
    bundle.hasCrystalReference = hasCrystalRef;
    bundle.showCrystalReference =
      hasCrystalRef &&
      (poseMeta.showCrystalReference !== undefined
        ? Boolean(poseMeta.showCrystalReference)
        : Boolean(this.sceneAppearance?.components?.crystalLigand?.visible ?? true));
    this._activeCenteredLigandCoords = Array.from(coordsFloat32Array);
    this._activeLigandId = poseMeta.ligandId ?? null;
    this._activeHasExternalTopology = Boolean(poseMeta.ligandTopology?.atoms?.length);
    this._activePoseMeta = {
      runId: poseMeta.runId ?? 0,
      poseId: poseMeta.poseId ?? 0,
      scoreKcal,
      ligandId: poseMeta.ligandId ?? null,
      ligandTopology: poseMeta.ligandTopology ?? null,
      isRedock: Boolean(poseMeta.isRedock),
      showCrystalReference: poseMeta.showCrystalReference,
      checksumOk: poseMeta.checksumOk ?? true,
      staticPose: Boolean(poseMeta.staticPose),
    };
    this.poseInfo = {
      runId: poseMeta.runId ?? 0,
      poseId: poseMeta.poseId ?? 0,
      scoreKcal,
      atomCount: updatedLigandAtoms.length,
      hbondCount,
      poseUpdateMs: 0,
      checksumOk: poseMeta.checksumOk ?? true,
      staticPose: Boolean(poseMeta.staticPose),
    };
    const effectiveAppearance = this._resolveEffectiveAppearance(this.sceneAppearance);
    await this._ensureLigandGeometryForAppearance(bundle, effectiveAppearance);

    if (prevLigGroup) {
      this.activeSceneGroup.remove(prevLigGroup);
      prevLigGroup.traverse((o) => {
        if (o.isMesh && o.material) {
          o.material.dispose();
        }
      });
    }
    this._disposeArtisticGeometries({ rolePrefix: 'ligand-' });

    if (pocketChanged && this.activeSceneGroup) {
      const stalePocketMeshes = this.activeSceneGroup.children.filter(
        (c) => c?.userData?.kiteComponent === 'pocket'
      );
      for (const oldMesh of stalePocketMeshes) {
        this.activeSceneGroup.remove(oldMesh);
        if (oldMesh.material) {
          if (Array.isArray(oldMesh.material)) {
            oldMesh.material.forEach((m) => m.dispose());
          } else {
            oldMesh.material.dispose();
          }
        }
      }
      if (effectiveAppearance?.components?.pocket?.visible) {
        const nextPocketMeshes = await this._collectComponentMeshes(
          bundle,
          effectiveAppearance,
          new Set(['pocket'])
        );
        for (const pm of nextPocketMeshes) {
          this.activeSceneGroup.add(pm);
        }
      }
    }

    if (
      this.activeSceneGroup &&
      effectiveAppearance?.components?.surface?.visible &&
      (this._resolveActiveSliceSpec(effectiveAppearance) ||
        (effectiveAppearance.artisticActive &&
          ['fur-wool', 'living-moss', 'crystal-cave', 'plush'].includes(effectiveAppearance.activeArtisticStyleId)))
    ) {
      const staleSurfaceMeshes = this.activeSceneGroup.children.filter(
        (c) => c?.userData?.kiteComponent === 'surface'
      );
      for (const oldMesh of staleSurfaceMeshes) {
        this.activeSceneGroup.remove(oldMesh);
        if (oldMesh.material) {
          if (Array.isArray(oldMesh.material)) {
            oldMesh.material.forEach((m) => m.dispose());
          } else {
            oldMesh.material.dispose();
          }
        }
      }
      this._disposeArtisticGeometries({ rolePrefix: 'surface-' });
      const nextSurfaceMeshes = await this._collectComponentMeshes(
        bundle,
        effectiveAppearance,
        new Set(['surface'])
      );
      for (const sm of nextSurfaceMeshes) {
        this.activeSceneGroup.add(sm);
      }
    }

    const nextLigGroup = this._buildLigandGroup(bundle, effectiveAppearance);
    this.activeLigandGroup = nextLigGroup;
    if (nextLigGroup.children.length > 0) {
      this.activeSceneGroup.add(nextLigGroup);
    }
    this.triangles = countSceneTriangles(this.activeSceneGroup);

    this.complete = false;
    this.oidnComplete = false;
    this._oidnBeforeDataUrl = null;
    this.oidnProgress = 0;
    this.latestSamples = null;
    this.renderCompletedMs = null;

    try {
      if (this.triangles > 0) {
        if (this.renderBackend === 'webgl2') {
          this._renderWebGLNow();
        } else {
          this._pendingCameraSettle = false;
          this._ptRenderEpoch = this._cameraEpoch;
          await this.pathTracer.setScene(this.scene, this.camera);
          this._ptRenderEpoch = this._cameraEpoch;
        }
      }
    } finally {
      disposeGeometryMap(prevLigandByElem);
      if (prevPocketByElem) {
        disposeGeometryMap(prevPocketByElem);
      }
      if (prevHBondGeo) {
        if (prevHBondGeo.boundsTree) prevHBondGeo.boundsTree = null;
        prevHBondGeo.dispose();
      }
    }

    const updateMs = Math.round(performance.now() - t0);
    this.renderStartMs = performance.now();
    if (this.triangles === 0) {
      this.renderStartMs = 0;
      this.stage = 'empty';
      this.renderer?.render?.(this.scene, this.camera);
    } else if (this.renderBackend === 'webgl2') {
      this.stage = 'complete';
      this.complete = true;
      this.renderCompletedMs = Math.max(1, updateMs);
    } else {
      this.stage = 'rendering';
    }
    this.poseInfo = {
      runId: poseMeta.runId ?? 0,
      poseId: poseMeta.poseId ?? 0,
      scoreKcal,
      atomCount: updatedLigandAtoms.length,
      hbondCount,
      poseUpdateMs: updateMs,
      checksumOk: poseMeta.checksumOk ?? true,
      staticPose: Boolean(poseMeta.staticPose),
    };
    this._renderStudioOverlayLabels();
    this._renderStudioFogOverlay();
    this._emitUpdate();
    return true;
  }

  /**
   * Update only the lightweight ligand ball-and-stick + H-bonds mesh while keeping
   * cached protein surface, ribbons, and pocket BVHs intact! Serialized via `_sceneBusy`
   * + latest-wins coalescing so rapid 30 Hz pose streams never overlap `setScene`.
   */
  updateLigandPose(coordsFloat32Array, scoreKcal, poseMeta = {}) {
    const opEpoch = ++this._poseOpEpoch;
    this._pendingPose = { coords: coordsFloat32Array, scoreKcal, poseMeta: { ...poseMeta, _poseOpEpoch: opEpoch } };
    if (this._poseDrainPromise) {
      return this._poseDrainPromise;
    }
    const drain = this._enqueueSceneOp(async () => {
      let lastResult = false;
      while (this._pendingPose && !this._disposed) {
        const next = this._pendingPose;
        this._pendingPose = null;
        if (next.poseMeta?._poseOpEpoch !== undefined && next.poseMeta._poseOpEpoch !== this._poseOpEpoch) {
          continue;
        }
        lastResult = await this._applyLigandPoseInternal(
          next.coords,
          next.scoreKcal,
          next.poseMeta
        );
        if (this._pendingPose) {
          this._sceneBusy = false;
          try {
            await this._waitForCompilerIdle();
          } finally {
            this._sceneBusy = true;
          }
        }
      }
      return lastResult;
    }).finally(() => {
      if (this._poseDrainPromise === drain) {
        this._poseDrainPromise = null;
      }
    });
    this._poseDrainPromise = drain;
    return drain;
  }

  /**
   * Cleanly render a single clicked docking pose through the serialized scene queue,
   * disposing prior ligand/H-bond geometries and resetting path-tracer accumulation
   * with zero WGSL `bvh_GeometryStruct` validation errors.
   */
  setLigandPoseStatic(coordsFloat32Array, scoreKcal = null, meta = {}) {
    this._pendingPose = null;
    const opEpoch = ++this._poseOpEpoch;
    return this._enqueueSceneOp(async () =>
      this._applyLigandPoseInternal(coordsFloat32Array, scoreKcal, {
        ...meta,
        staticPose: true,
        _poseOpEpoch: opEpoch,
      })
    );
  }

  /**
   * Clears any previously applied docked / external batch ligand pose and its pocket sticks,
   * H-bonds, coordinates, surfaces, and cached pose metadata from the active Studio scene
   * (`KS-91`, `KS-94`), optionally restoring the receptor's bound crystal ligand.
   */
  clearDockedLigandPose({ restoreCrystal = false } = {}) {
    this._pendingPose = null;
    const clearEpoch = ++this._poseOpEpoch;
    // Immediately invalidate active pose references before awaiting the queue so concurrent
    // callers / recovery never observe stale coordinates from a cleared row.
    this.poseInfo = null;
    this._activePoseMeta = null;
    this._activeCenteredLigandCoords = null;
    this._activeLigandId = null;
    this._activeHasExternalTopology = false;

    return this._enqueueSceneOp(async () => {
      if (clearEpoch !== this._poseOpEpoch || this._disposed) {
        return false;
      }
      const bundle = this.cachedBundles.get(this.complexKey);
      const canRestoreCrystal = Boolean(restoreCrystal && bundle?.parsed?.ligandAtoms?.length > 0);

      if (!bundle || !this.activeSceneGroup || this._disposed) {
        this.poseInfo = null;
        this._activePoseMeta = null;
        this._activeCenteredLigandCoords = null;
        this._activeLigandId = null;
        this._activeHasExternalTopology = false;
        if (bundle) {
          if (bundle.activeLigandByElem && bundle.activeLigandByElem !== bundle.ligandByElem) {
            disposeGeometryMap(bundle.activeLigandByElem);
          }
          if (bundle.hbondGeometry) {
            if (bundle.hbondGeometry.boundsTree) bundle.hbondGeometry.boundsTree = null;
            bundle.hbondGeometry.dispose();
          }
          bundle.activeLigandByElem = null;
          bundle.activePoseAtoms = null;
          bundle.hbondGeometry = null;
          bundle.hbondCount = 0;
          bundle.hbondFromPose = false;
          bundle.activeLigandSurfaceGeo = null;
          bundle.suppressCrystalLigand = !canRestoreCrystal;
          bundle.hasCrystalReference = false;
          bundle.showCrystalReference = false;
          bundle.activePocketKeySig = '';
          bundle.builtOverridesSig = '';
        }
        return false;
      }

      const prevLigandByElem = bundle.activeLigandByElem;
      const prevHBondGeo = bundle.hbondGeometry;
      const prevPocketByElem = bundle.pocketByElem;
      const prevLigGroup = this.activeLigandGroup;

      if (prevLigGroup) {
        this.activeSceneGroup.remove(prevLigGroup);
        prevLigGroup.traverse((o) => {
          if (o.isMesh && o.material) {
            if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
            else o.material.dispose();
          }
        });
        this.activeLigandGroup = null;
      }
      this._disposeArtisticGeometries({ rolePrefix: 'ligand-' });

      const stalePocketMeshes = this.activeSceneGroup.children.filter(
        (c) => c?.userData?.kiteComponent === 'pocket' || c?.userData?.kiteComponent === 'pocketSticks'
      );
      for (const oldMesh of stalePocketMeshes) {
        this.activeSceneGroup.remove(oldMesh);
        if (oldMesh.material) {
          if (Array.isArray(oldMesh.material)) oldMesh.material.forEach((m) => m.dispose());
          else oldMesh.material.dispose();
        }
      }

      // Evict pose-specific ligand surfaces from cache so cleared pose meshes can never resurface.
      if (bundle.ligandSurfaceCache instanceof Map) {
        for (const [k, geo] of [...bundle.ligandSurfaceCache.entries()]) {
          if (!String(k).includes('|crystal|')) {
            bundle.ligandSurfaceCache.delete(k);
            if (geo) {
              if (geo.boundsTree) geo.boundsTree = null;
              geo.dispose?.();
            }
          }
        }
      }

      bundle.activeLigandByElem = null;
      bundle.activePoseAtoms = null;
      bundle.activeLigandSurfaceGeo = null;
      bundle.suppressCrystalLigand = !canRestoreCrystal;
      bundle.hbondGeometry = null;
      bundle.hbondCount = 0;
      bundle.hbondFromPose = false;
      bundle.hasCrystalReference = false;
      bundle.showCrystalReference = false;
      bundle.pocketByElem = new Map();
      bundle.pocketResidueCount = 0;
      bundle.activePocketKeySig = '';
      bundle.builtOverridesSig = '';
      this._activeCenteredLigandCoords = null;
      this._activeLigandId = null;
      this._activeHasExternalTopology = false;
      this._activePoseMeta = null;
      this.poseInfo = null;

      const effectiveCleared = this._resolveEffectiveAppearance(this.sceneAppearance);
      if (canRestoreCrystal) {
        this._syncBundleResidueOverrides(bundle, effectiveCleared);
        await this._ensureLigandGeometryForAppearance(bundle, effectiveCleared);
        if (effectiveCleared?.components?.pocket?.visible) {
          const nextPocketMeshes = await this._collectComponentMeshes(
            bundle,
            effectiveCleared,
            new Set(['pocket'])
          );
          for (const pm of nextPocketMeshes) {
            this.activeSceneGroup.add(pm);
          }
        }
      }

      const nextLigGroup = this._buildLigandGroup(bundle, effectiveCleared, {
        includeLigand: canRestoreCrystal,
        includeCrystalLigand: false,
        includeHbonds: canRestoreCrystal,
      });
      this.activeLigandGroup = nextLigGroup;
      if (nextLigGroup.children.length > 0) {
        this.activeSceneGroup.add(nextLigGroup);
      }

      this.triangles = countSceneTriangles(this.activeSceneGroup);
      this.complete = false;
      this.oidnComplete = false;
      this.oidnProgress = 0;
      this.latestSamples = null;
      this.renderCompletedMs = null;

      try {
        if (this.triangles > 0) {
          if (this.renderBackend === 'webgl2') {
            this._renderWebGLNow();
          } else {
            this._pendingCameraSettle = false;
            this._ptRenderEpoch = this._cameraEpoch;
            await this.pathTracer.setScene(this.scene, this.camera);
            this._ptRenderEpoch = this._cameraEpoch;
          }
        }
      } finally {
        if (prevLigandByElem && prevLigandByElem !== bundle.ligandByElem && prevLigandByElem !== bundle.activeLigandByElem) {
          disposeGeometryMap(prevLigandByElem);
        }
        if (prevPocketByElem && prevPocketByElem !== bundle.pocketByElem) {
          disposeGeometryMap(prevPocketByElem);
        }
        if (prevHBondGeo && prevHBondGeo !== bundle.hbondGeometry) {
          if (prevHBondGeo.boundsTree) prevHBondGeo.boundsTree = null;
          prevHBondGeo.dispose();
        }
      }
      this._renderStudioOverlayLabels();
      this._renderStudioFogOverlay();
      this._emitUpdate();
      return true;
    });
  }

  async setShowCrystalReference(visible) {
    return this._enqueueSceneOp(async () => {
      const nextVis = Boolean(visible);
      this.sceneAppearance = normalizeSceneAppearance({
        ...this.sceneAppearance,
        components: {
          ...this.sceneAppearance.components,
          crystalLigand: {
            ...this.sceneAppearance.components?.crystalLigand,
            visible: nextVis,
          },
        },
      });
      const bundle = this.cachedBundles.get(this.complexKey);
      if (!bundle || !this.activeSceneGroup || this._disposed) return false;
      const canShowRef = Boolean(
        (bundle.hasCrystalReference ||
          (bundle.activeLigandByElem && !this._activeLigandId && !this._activeHasExternalTopology)) &&
          bundle.parsed.ligandAtoms?.length > 0
      );
      bundle.hasCrystalReference = canShowRef;
      const nextShow = nextVis && canShowRef;
      const hasMeshNow = Boolean(
        this.activeLigandGroup?.children?.some((c) => c.userData?.kiteComponent === 'crystalLigand')
      );
      if (Boolean(bundle.showCrystalReference) === nextShow && hasMeshNow === nextShow) return true;
      bundle.showCrystalReference = nextShow;
      if (nextShow) {
        await this._ensureLigandGeometryForAppearance(bundle, this.sceneAppearance);
      }
      const prevLigGroup = this.activeLigandGroup;
      if (prevLigGroup) {
        this.activeSceneGroup.remove(prevLigGroup);
        prevLigGroup.traverse((o) => {
          if (o.isMesh && o.material) {
            o.material.dispose();
          }
        });
      }
      const effectiveCrys = this._resolveEffectiveAppearance(this.sceneAppearance);
      const nextLigGroup = this._buildLigandGroup(bundle, effectiveCrys);
      this.activeLigandGroup = nextLigGroup;
      if (nextLigGroup.children.length > 0) {
        this.activeSceneGroup.add(nextLigGroup);
      }
      this.triangles = countSceneTriangles(this.activeSceneGroup);
      this.complete = false;
      this.oidnComplete = false;
      this.oidnProgress = 0;
      this.latestSamples = null;
      this.renderCompletedMs = null;
      if (this.triangles > 0) {
        if (this.renderBackend === 'webgl2') {
          this._renderWebGLNow();
        } else {
          this._pendingCameraSettle = false;
          this._ptRenderEpoch = this._cameraEpoch;
          await this.pathTracer.setScene(this.scene, this.camera);
          this._ptRenderEpoch = this._cameraEpoch;
        }
      }
      this._emitUpdate();
      return true;
    });
  }

  resize(width, height, { allowMovieOverride = false } = {}) {
    if (!this.renderer || !this.camera || (this.renderBackend === 'webgpu' && !this.pathTracer) || this._disposed || this._deviceLost) {
      return;
    }
    if (this._fixedSize && !allowMovieOverride) return;
    if (this._movieSizeOverride && !allowMovieOverride) return;
    const w = Math.max(320, Math.round(width));
    const h = Math.max(240, Math.round(height));
    if (this._logicalWidth === w && this._logicalHeight === h) {
      return;
    }
    this._logicalWidth = w;
    this._logicalHeight = h;
    const vo = normalizeViewOptics(this.sceneAppearance?.viewOptics);
    const aspect = w / h;
    if (this._perspCamera) {
      this._perspCamera.aspect = aspect;
      this._perspCamera.updateProjectionMatrix();
    }
    if (this._orthoCamera) {
      const halfH = Math.max(2, vo.orthoScale * 0.5);
      this._orthoCamera.top = halfH;
      this._orthoCamera.bottom = -halfH;
      this._orthoCamera.left = -halfH * aspect;
      this._orthoCamera.right = halfH * aspect;
      this._orthoCamera.updateProjectionMatrix();
    }
    this.renderer.setSize(w, h, false);
    this.controls?.handleResize?.();
    if (this.renderBackend === 'webgl2') {
      this._renderWebGLNow();
    } else if (this.triangles > 0 && !this._sceneBusy && this.pathTracer.scene) {
      this._pendingCameraSettle = false;
      this._ptRenderEpoch = this._cameraEpoch;
      this.complete = false;
      this.oidnComplete = false;
      this.oidnProgress = 0;
      this.latestSamples = null;
      this.renderCompletedMs = null;
      this.renderStartMs = performance.now();
      if (this.pathTracer._cameraRayFnHandle) {
        this.pathTracer.updateCamera();
      }
      this.pathTracer.reset?.();
    }
    this._renderStudioOverlayLabels();
    this._renderStudioFogOverlay();
  }

  exportPngDataUrl() {
    if (!this.canvas || this._deviceLost) return null;
    if (this.renderBackend === 'webgl2') {
      this._renderWebGLNow();
    } else if (this.renderBackend === 'webgpu' && this.pathTracer?.scene && this.triangles > 0) {
      // When the window is occluded (e.g. macOS WKWebView App Nap / hidden tab) after a scene
      // update, requestAnimationFrame may never have ticked even one sample. Pump a single sample
      // before presenting so workbench_capture never returns a stale framebuffer.
      if (
        !this._sceneBusy &&
        !this._recoveringPromise &&
        !this.complete &&
        Number(this.latestSamples?.avg ?? 0) === 0
      ) {
        this._stepRenderFrame();
      }
      this.pathTracer.renderTo(null);
    }
    this._renderStudioFogOverlay();
    const rawResItems = this._overlayLabels.residueLabels || [];
    const roHiddenSet = new Set(normalizeResidueOverrides(this.sceneAppearance?.residueOverrides).hidden);
    const resItems = roHiddenSet.size > 0
      ? rawResItems.filter((lbl) => {
          const rk = normalizeResidueKey(lbl.key);
          return !rk || !roHiddenSet.has(rk);
        })
      : rawResItems;
    const measItems = this._overlayLabels.measurements || [];
    const eff = this._resolveEffectiveAppearance(this.sceneAppearance);
    const hasLabels = this._overlayLabels.visible && (resItems.length > 0 || measItems.length > 0);
    const hasFogOverlay =
      !eff?.quantitativeColorProtectionActive &&
      Boolean(this._fogOverlayCanvas && this._fogOverlayCanvas.style.opacity !== '0' && this._fogOverlayCanvas.width > 0);
    const fsPostFx = eff?.freestyleActive ? eff.freestyleDraft?.postFx : null;
    const hasPostFx = Boolean(fsPostFx && hasActiveFreestylePostFx(fsPostFx));
    const isTransparentExport = Boolean(
      this.transparentBackground ||
        eff?.background === 'transparent' ||
        this.sceneAppearance?.background === 'transparent'
    );
    if ((!hasLabels && !hasFogOverlay && !hasPostFx) || typeof document === 'undefined' || typeof document.createElement !== 'function') {
      return this.canvas.toDataURL('image/png');
    }

    const w = this.canvas.width || this.canvas.clientWidth || 1;
    const h = this.canvas.height || this.canvas.clientHeight || 1;
    const offscreen = document.createElement('canvas');
    offscreen.width = w;
    offscreen.height = h;
    const ctx = offscreen.getContext('2d');
    if (!ctx) return this.canvas.toDataURL('image/png');

    if (!isTransparentExport) {
      const bgHex = Number.isFinite(this.activeMatSet?.bgColor) ? (this.activeMatSet.bgColor >>> 0) : 0xffffff;
      ctx.fillStyle = `#${bgHex.toString(16).padStart(6, '0')}`;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.drawImage(this.canvas, 0, 0, w, h);
    if (hasFogOverlay) {
      ctx.drawImage(this._fogOverlayCanvas, 0, 0, w, h);
    }
    if (hasPostFx) {
      applyFreestylePostFxToCanvas(offscreen, fsPostFx, { transparentBackground: isTransparentExport });
    }

    if (!hasLabels) {
      return offscreen.toDataURL('image/png');
    }

    const scaleX = w / Math.max(1, this.canvas.clientWidth || w);
    const scaleY = h / Math.max(1, this.canvas.clientHeight || h);
    const dpr = Math.max(1, Math.min(scaleX, scaleY));
    const styleKind = this._overlayLabels.style || 'halo';
    const baseFontSize = this._overlayLabels.fontSize || 12;
    const textColor = this._overlayLabels.color || '#16202e';

    const layout = buildStudioOverlayLayout({
      residueLabels: resItems,
      measurements: measItems,
      projectCoord: (coords) => this._projectCrystalCoordToScreen(coords, w, h),
      width: w,
      height: h,
      fontSize: baseFontSize,
      style: styleKind,
      labelOffsets: this._overlayLabels.labelOffsets,
      dpr,
      offsetScaleX: scaleX,
      offsetScaleY: scaleY,
      measureTextWidth: (text, px, mono) => {
        ctx.font = mono
          ? `600 ${px}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`
          : `700 ${px}px "Segoe UI", system-ui, -apple-system, sans-serif`;
        return ctx.measureText(text).width;
      },
    });
    drawStudioOverlayToCanvas2D(ctx, layout, {
      style: styleKind,
      fontSize: baseFontSize,
      textColor,
      dpr,
    });
    return offscreen.toDataURL('image/png');
  }

  downloadPng(filename) {
    const url = this.exportPngDataUrl();
    if (!url) return;
    const a = document.createElement('a');
    a.download = filename || `kite_${this.complexKey}_${this.presetKey}.png`;
    a.href = url;
    a.click();
  }

  async exportGlbBlob({ includeAllComponents = false } = {}) {
    if (!this.activeSceneGroup) throw new Error('No active scene to export');
    const converted = new Map();
    const replacements = [];
    const tempNodes = [];

    try {
      if (includeAllComponents) {
        const bundle = this.cachedBundles.get(this.complexKey);
        if (bundle) {
          const present = new Set();
          this.activeSceneGroup.traverse((obj) => {
            if (obj?.isMesh && obj.userData?.kiteComponent) {
              present.add(obj.userData.kiteComponent);
            }
          });
          const appearance = normalizeSceneAppearance(this.sceneAppearance);
          const missingSet = new Set();
          for (const cid of ['surface', 'cartoon', 'pocket', 'metals']) {
            if (!present.has(cid)) missingSet.add(cid);
          }
          if (missingSet.size > 0) {
            const extraMeshes = await this._collectComponentMeshes(bundle, appearance, missingSet);
            for (const m of extraMeshes) {
              m.visible = true;
              this.activeSceneGroup.add(m);
              tempNodes.push(m);
            }
          }
          const wantLig = !present.has('ligand');
          const wantCrystalLig = Boolean(bundle.hasCrystalReference) && !present.has('crystalLigand');
          const wantHb = !present.has('hbonds');
          if (wantLig || wantCrystalLig || wantHb) {
            await this._ensureLigandGeometryForAppearance(bundle, appearance, {
              forceBuildSurface: wantLig,
              forceBuildCrystalRef: wantCrystalLig,
            });
            const extraLig = this._buildLigandGroup(bundle, appearance, {
              includeLigand: wantLig,
              includeCrystalLigand: wantCrystalLig,
              includeHbonds: wantHb,
            });
            if (extraLig.children.length > 0) {
              extraLig.visible = true;
              this.activeSceneGroup.add(extraLig);
              tempNodes.push(extraLig);
            }
          }
        }
      }

      this.activeSceneGroup.traverse((obj) => {
        if (!obj?.material) return;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const mat of mats) {
          if (!mat) continue;
          for (const slot of GLB_EXPORT_TEXTURE_SLOTS) {
            const tex = mat[slot];
            if (!tex || !tex.isDataTexture) continue;
            let canvasTex = converted.get(tex);
            if (!canvasTex) {
              canvasTex = createCanvasTextureFromDataTexture(tex);
              if (!canvasTex) continue;
              converted.set(tex, canvasTex);
            }
            replacements.push([mat, slot, tex]);
            mat[slot] = canvasTex;
          }
        }
      });

      const detachedPrepass = [];
      for (const ch of [...this.activeSceneGroup.children]) {
        if (ch?.userData?.kiteInternalDepthPrepass) {
          this.activeSceneGroup.remove(ch);
          detachedPrepass.push(ch);
        }
      }

      const exp = new GLTFExporter();
      try {
        return await new Promise((resolve, reject) => {
          exp.parse(
            this.activeSceneGroup,
            (buf) => resolve(new Blob([buf], { type: 'model/gltf-binary' })),
            (err) => reject(err),
            { binary: true, onlyVisible: false }
          );
        });
      } finally {
        for (const ch of detachedPrepass) {
          this.activeSceneGroup.add(ch);
        }
      }
    } finally {
      for (const [mat, slot, origTex] of replacements) {
        mat[slot] = origTex;
      }
      for (const tempTex of converted.values()) {
        tempTex.dispose?.();
      }
      for (const node of tempNodes) {
        this.activeSceneGroup.remove(node);
        node.traverse((o) => {
          if (o.isMesh && o.material) {
            if (Array.isArray(o.material)) o.material.forEach((m) => m?.dispose?.());
            else o.material.dispose?.();
          }
        });
      }
    }
  }

  async downloadGlb(filename) {
    const blob = await this.exportGlbBlob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.download = filename || `kite_${this.complexKey}_${this.presetKey}.glb`;
    a.href = url;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  getBlenderScenePayload() {
    const cam = this.getCameraSnapshot() || {
      position: [0, 0, 50],
      target: [0, 0, 0],
      up: [0, 1, 0],
      fovDeg: 36,
      projection: 'perspective',
      orthoScale: 42,
    };
    const appearance = this._resolveEffectiveAppearance(this.sceneAppearance);
    const vo = normalizeViewOptics(appearance.viewOptics);
    const env = resolveStudioEnvironment(appearance);
    const basis = this.activeBasis || computeBasisFromSnapshot(cam);

    const camDist = Math.hypot(
      cam.target[0] - cam.position[0],
      cam.target[1] - cam.position[1],
      cam.target[2] - cam.position[2]
    ) || 42;
    const nearOff = Math.min(vo.slabNearOffset, vo.slabFarOffset - 0.5);
    const farOff = Math.max(vo.slabFarOffset, nearOff + 0.5);
    const nearDist = Math.max(0.2, camDist + nearOff);
    const farDist = Math.max(nearDist + 0.5, camDist + farOff);
    const focusDist = Math.max(0.5, camDist + vo.focusOffset);
    const bgHex = `#${new THREE.Color(env.bgColor ?? 0xffffff).getHexString()}`;

    const { anchor, rigScale } = this._getProteinRigAnchorAndScale();
    const lights = (env.lights || []).map((lc) => {
      const [sr, su, sf] = lc.studioPos || [26, 34, 32];
      const worldPos = anchor
        .clone()
        .addScaledVector(basis.right, sr * rigScale)
        .addScaledVector(basis.up, su * rigScale)
        .addScaledVector(basis.forward, sf * rigScale);
      return {
        position: [worldPos.x, worldPos.y, worldPos.z],
        target: [anchor.x, anchor.y, anchor.z],
        color_hex: `#${new THREE.Color(lc.color ?? 0xffffff).getHexString()}`,
        intensity: Number(lc.intensity ?? 4.0),
        width: Number(lc.w ?? 20.0) * rigScale,
        height: Number(lc.h ?? 20.0) * rigScale,
      };
    });

    const artStyleDef = appearance.artisticActive && appearance.activeArtisticStyleId
      ? getArtisticStyleDef(appearance.activeArtisticStyleId)
      : null;
    return {
      complex_id: this.complexKey || '2HYY',
      preset_id: this.presetKey || appearance.presetId || 'active-scene',
      visualization_mode: appearance.effectiveStudioMode || 'scientific',
      artistic_style_id: appearance.activeArtisticStyleId || null,
      artistic_style_name: appearance.activeArtisticStyleName || null,
      artistic_fallback_note: artStyleDef ? artStyleDef.capabilities?.blender || null : null,
      background_hex: bgHex,
      lighting_preset: env.hdri || appearance.lighting || 'light-lab',
      env_intensity: Number(env.envIntensity ?? 1.0),
      exposure: Number(env.exposure ?? 1.0),
      view_optics: { ...vo },
      camera: {
        position: [Number(cam.position[0]), Number(cam.position[1]), Number(cam.position[2])],
        target: [Number(cam.target[0]), Number(cam.target[1]), Number(cam.target[2])],
        up: [Number(cam.up[0]), Number(cam.up[1]), Number(cam.up[2])],
        fov_deg: Number(vo.fovDeg),
        projection: vo.projection,
        ortho_scale: vo.orthoScale,
        clip_start: vo.slabEnabled ? nearDist : null,
        clip_end: vo.slabEnabled ? farDist : null,
        dof_enabled: Boolean(vo.dofEnabled && vo.projection !== 'orthographic'),
        dof_focus_distance: focusDist,
        dof_fstop: Number(vo.dofFStop),
      },
      depth_fog: {
        enabled: Boolean(vo.fogEnabled),
        front_intensity: Number(vo.fogFrontIntensity),
        back_intensity: Number(vo.fogBackIntensity),
        focus_distance: focusDist,
        clear_half_width: Number(vo.fogClearHalfWidth),
        near_distance: vo.slabEnabled ? nearDist : Math.max(0.2, focusDist - vo.fogClearHalfWidth - 28.0),
        far_distance: vo.slabEnabled ? farDist : focusDist + vo.fogClearHalfWidth + 32.0,
        color_hex: bgHex,
      },
      lights,
    };
  }

  getDiagnostics() {
    const elapsedMs = this.renderCompletedMs ?? (this.renderStartMs ? Math.round(performance.now() - this.renderStartMs) : 0);
    return {
      renderBackend: this.renderBackend,
      fallbackReason: this.fallbackReason,
      gpu: this.gpuDiagnostics,
      webgl2StudioEffects: this.renderBackend === 'webgl2' ? { ...this._webglStudioEffectsState } : null,
      oidn: {
        supported: this.renderBackend === 'webgpu',
        enabled: this.useOidn,
        complete: this.oidnComplete,
        running: Boolean(this.denoiser?.running),
        progress: this.oidnProgress,
        error: this.oidnError,
        crossOriginIsolated: Boolean(globalThis.crossOriginIsolated),
      },
      timings: {
        geometryBuildMs: this.geometryBuildMs,
        bvhInitMs: this.bvhInitMs,
        renderElapsedMs: elapsedMs,
        totalRenderAndOidnMs: this.complete ? elapsedMs : null,
        samplesPerSecond: this.latestSamples?.samplesPerSecond ?? 0,
      },
      deviceLost: this._deviceLost,
      deviceLostCount: this.deviceLostCount,
      lastDeviceLostReason: this.lastDeviceLostReason,
      lastDeviceLostAt: this.lastDeviceLostAt,
      recoveryCount: this.recoveryCount,
      lastRecoveryMs: this.lastRecoveryMs,
      lastRecoveredAt: this.lastRecoveredAt,
      rendererEpoch: this._rendererEpoch,
      lastGpuError: this.lastGpuError,
      surfaceMetrics: this.surfaceMetrics,
      artistic: { ...this._artisticStats },
      pocketOcclusion: this._lastPocketOcclusion,
      canRestorePreReveal: Boolean(this._preRevealCameraSnapshot),
      pathTracerParams: this.pathTracer
        ? {
            maxSamples: this.maxSamples,
            maxBounces: this.pathTracer.maxBounces,
            maxTransparentBounces: this.pathTracer.maxTransparentBounces,
            maxSubsurfaceBounces: this.pathTracer.maxSubsurfaceBounces,
            clampIndirect: this.pathTracer.clampIndirect,
            filterGlossyFactor: this.pathTracer.filterGlossyFactor,
            renderScale: this.pathTracer.renderScale,
            previewScale: this.pathTracer.renderScale,
            dynamicLowRes: this.pathTracer.dynamicLowRes,
            adaptiveFrameBudget: this.pathTracer.adaptiveFrameBudget,
            targetFrameTime: this.pathTracer.targetFrameTime,
          }
        : null,
    };
  }

  setMaxSamples(count) {
    const n = Math.max(1, Math.min(4096, Math.round(Number(count) || 96)));
    this.maxSamples = n;
    if (this.pathTracer) {
      this.pathTracer.maxSamples = n;
    }
    return n;
  }

  /**
   * Temporarily sets an explicit offscreen/movie render buffer size (bypassing `_fixedSize`
   * and locking out external ResizeObserver updates until restored).
   * Pass `(null, null)` to restore normal container sizing.
   */
  setOverrideRenderSize(width, height) {
    if (!this.renderer || !this.camera || this._disposed || this._deviceLost) return false;
    if (width == null || height == null) {
      this._movieSizeOverride = null;
      const rect = this.canvas?.parentElement?.getBoundingClientRect?.() || {};
      const restoreW = Math.max(320, Math.round(rect.width || this._preOverrideSize?.width || this._logicalWidth || 960));
      const restoreH = Math.max(240, Math.round(rect.height || this._preOverrideSize?.height || this._logicalHeight || 640));
      const restorePixelRatio = this._preOverrideSize?.pixelRatio;
      this._preOverrideSize = null;
      if (restorePixelRatio != null && typeof this.renderer.setPixelRatio === 'function') {
        this.renderer.setPixelRatio(restorePixelRatio);
      }
      this._logicalWidth = 0;
      this._logicalHeight = 0;
      this.resize(restoreW, restoreH, { allowMovieOverride: true });
      return true;
    }
    if (!this._preOverrideSize) {
      this._preOverrideSize = {
        width: this._logicalWidth,
        height: this._logicalHeight,
        pixelRatio: typeof this.renderer.getPixelRatio === 'function' ? this.renderer.getPixelRatio() : 1,
      };
    }
    const w = Math.max(320, Math.round(Number(width) || 1280));
    const h = Math.max(240, Math.round(Number(height) || 720));
    this._movieSizeOverride = { width: w, height: h };
    if (typeof this.renderer.setPixelRatio === 'function') {
      this.renderer.setPixelRatio(1);
    }
    this._logicalWidth = 0;
    this._logicalHeight = 0;
    this.resize(w, h, { allowMovieOverride: true });
    return true;
  }

  /**
   * Computes a Full View camera basis centered on the active protein's 3D bounding sphere
   * so all atoms remain inside the viewport with clean margins on top, bottom, left, and right (KS-13).
   */
  computeAutoFullViewBasis(bundle, { margin = 0.80, fovDeg = null, direction = null, up = null } = {}) {
    const metrics = bundle?.stageMetrics || this._stageMetrics || { center: [0, 0, 0], radius: 24 };
    const center = Array.isArray(metrics.center) && metrics.center.length >= 3
      ? new THREE.Vector3(Number(metrics.center[0]) || 0, Number(metrics.center[1]) || 0, Number(metrics.center[2]) || 0)
      : new THREE.Vector3(0, 0, 0);
    const radius = Math.max(10.0, Number(metrics.radius) || 24.0);
    const effMargin = Math.max(0.55, Math.min(0.92, Number(margin) || 0.80));
    const vo = normalizeViewOptics(this.sceneAppearance?.viewOptics);
    const effFovDeg = Math.max(15, Math.min(75, Number(fovDeg ?? vo.fovDeg ?? 36)));
    const vHalfRad = ((effFovDeg * Math.PI) / 180) * 0.5;
    const w = Math.max(320, this._logicalWidth || this.canvas?.clientWidth || this.canvas?.width || 960);
    const h = Math.max(240, this._logicalHeight || this.canvas?.clientHeight || this.canvas?.height || 640);
    const aspect = Math.max(0.4, Math.min(3.5, w / h));
    const hHalfRad = Math.atan(Math.tan(vHalfRad) * aspect);
    const limHalfRad = Math.min(vHalfRad, hHalfRad);
    const dist = Math.max(radius * 1.8, radius / Math.max(0.12, Math.sin(limHalfRad) * effMargin));

    const dirArr = Array.isArray(direction) && direction.length >= 3
      ? direction
      : this.activeBasis
        ? [this.activeBasis.forward.x, this.activeBasis.forward.y, this.activeBasis.forward.z]
        : [0.45, -0.15, 0.88];
    const upArr = Array.isArray(up) && up.length >= 3
      ? up
      : this.activeBasis
        ? [this.activeBasis.up.x, this.activeBasis.up.y, this.activeBasis.up.z]
        : [0, 1, 0];

    const forward = new THREE.Vector3(Number(dirArr[0]) || 0, Number(dirArr[1]) || 0, Number(dirArr[2]) || 1);
    if (forward.lengthSq() < 1e-8) forward.set(0, 0, 1);
    forward.normalize();

    const rawUp = new THREE.Vector3(Number(upArr[0]) || 0, Number(upArr[1]) || 1, Number(upArr[2]) || 0);
    if (rawUp.lengthSq() < 1e-8) rawUp.set(0, 1, 0);
    rawUp.normalize();

    const right = new THREE.Vector3().crossVectors(rawUp, forward);
    if (right.lengthSq() < 1e-6) {
      const fb = Math.abs(forward.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
      right.crossVectors(fb, forward);
    }
    right.normalize();
    const orthoUp = new THREE.Vector3().crossVectors(forward, right).normalize();
    const pos = center.clone().addScaledVector(forward, dist);
    return { forward, right, up: orthoUp, target: center, pos, radius, dist };
  }

  /**
   * Frames the entire loaded protein cleanly in Full View (both perspective and orthographic)
   * without touching user manual zoom unless explicitly invoked (KS-13).
   */
  fitFullView({ margin = 0.80 } = {}) {
    const bundle = this.cachedBundles.get(this.complexKey);
    if (!bundle || !this.camera || !this.controls) return null;
    const vo = normalizeViewOptics(this.sceneAppearance?.viewOptics);
    const basis = this.computeAutoFullViewBasis(bundle, {
      margin,
      fovDeg: vo.fovDeg,
      direction: this.activeBasis
        ? [this.activeBasis.forward.x, this.activeBasis.forward.y, this.activeBasis.forward.z]
        : bundle.cfg?.cameraDir,
      up: this.activeBasis
        ? [this.activeBasis.up.x, this.activeBasis.up.y, this.activeBasis.up.z]
        : bundle.cfg?.cameraUp,
    });
    if (vo.projection === 'orthographic') {
      const w = Math.max(320, this._logicalWidth || this.canvas?.clientWidth || 960);
      const h = Math.max(240, this._logicalHeight || this.canvas?.clientHeight || 640);
      const aspect = Math.max(0.4, w / h);
      const neededScale = Math.ceil((basis.radius * 2) / (margin * Math.min(1, aspect)));
      this.sceneAppearance = normalizeSceneAppearance({
        ...this.sceneAppearance,
        viewOptics: { ...vo, orthoScale: Math.max(12, Math.min(260, neededScale)) },
      });
    }
    this._applyCameraToControls(basis, { fovDeg: vo.fovDeg, focusToOrigin: false });
    this._syncCameraProjectionParams(this.sceneAppearance?.viewOptics, { env: this.activeMatSet });
    this.activeBasis = basis;
    if (this.activeMatSet && !this.lightsPinnedToWorld) {
      this._updateLightTransformsForBasis(basis);
    }
    this._cameraEpoch += 1;
    if (this.renderBackend === 'webgl2') {
      this._renderWebGLNow();
    } else {
      this._settleWebgpuCamera();
    }
    this._renderStudioOverlayLabels();
    this._renderStudioFogOverlay();
    return this.getCameraSnapshot();
  }

  _applyFreestyleRenderParams(fsRender, { resetPathTracer = true } = {}) {
    if (!fsRender || typeof fsRender !== 'object') return;
    const spp = Math.max(1, Math.min(4096, Math.round(Number(fsRender.samples ?? this.maxSamples ?? 96))));
    this.maxSamples = spp;
    this._oidnCompareMode = ['after', 'before', 'split'].includes(fsRender.oidnCompareMode) ? fsRender.oidnCompareMode : 'after';
    this._oidnSplitPos = Math.max(0.05, Math.min(0.95, Number(fsRender.oidnSplitPos ?? 0.5)));
    let oidnChanged = false;
    if (fsRender.oidnEnabled !== undefined && Boolean(fsRender.oidnEnabled) !== this.useOidn) {
      this.useOidn = Boolean(fsRender.oidnEnabled);
      oidnChanged = true;
      if (this.denoiser) {
        this.denoiser.enabled = this.useOidn;
      }
      this.oidnComplete = !this.useOidn;
      this.oidnProgress = 0;
      this._oidnBeforeDataUrl = null;
      if (this.pathTracer && this.renderBackend === 'webgpu') {
        this.pathTracer.setDenoiser?.(this.useOidn ? this.denoiser : null);
      }
    }
    if (this.pathTracer) {
      let needsReset = oidnChanged;
      const setIfChanged = (prop, val) => {
        if (val !== undefined && this.pathTracer[prop] !== val) {
          this.pathTracer[prop] = val;
          needsReset = true;
        }
      };
      this.pathTracer.maxSamples = spp;
      setIfChanged('maxBounces', Math.max(1, Math.min(16, Math.round(Number(fsRender.maxBounces ?? 10)))));
      setIfChanged('maxTransparentBounces', Math.max(1, Math.min(32, Math.round(Number(fsRender.maxTransparentBounces ?? 16)))));
      setIfChanged('maxSubsurfaceBounces', Math.max(0, Math.min(256, Math.round(Number(fsRender.maxSubsurfaceBounces ?? 128)))));
      setIfChanged('clampIndirect', Math.max(0, Math.min(32, Number(fsRender.clampIndirect ?? 8))));
      setIfChanged('filterGlossyFactor', Math.max(0, Math.min(2, Number(fsRender.filterGlossyFactor ?? 0.8))));
      const rScale = Math.max(0.25, Math.min(1.0, Number(fsRender.previewScale ?? 1.0)));
      if (this.pathTracer.renderScale !== rScale) {
        this.pathTracer.renderScale = rScale;
        needsReset = true;
      }
      const adapt = fsRender.adaptivePreview !== false;
      this.pathTracer.dynamicLowRes = adapt;
      this.pathTracer.adaptiveFrameBudget = adapt;
      this.pathTracer.targetFrameTime = Math.max(8, Math.min(60, Math.round(Number(fsRender.adaptiveFrameBudgetMs ?? 18))));
      if (resetPathTracer && needsReset && this.renderBackend === 'webgpu' && this.triangles > 0 && !this._deviceLost) {
        this.complete = false;
        this.oidnComplete = false;
        this._oidnBeforeDataUrl = null;
        this.oidnProgress = 0;
        this.latestSamples = null;
        this.renderCompletedMs = null;
        this.renderStartMs = performance.now();
        this.pathTracer.reset?.();
      }
    }
    this._syncLiveCanvasPostFxPreview();
  }

  _ensureLivePostFxOverlays() {
    if (
      this._postFxBloomCanvas ||
      typeof document === 'undefined' ||
      typeof document.createElement !== 'function' ||
      !this.canvas?.parentElement
    ) {
      return;
    }
    try {
      const parent = this.canvas.parentElement;
      const insertRef = this._labelLayerEl && this._labelLayerEl.parentElement === parent ? this._labelLayerEl : null;
      const mountEl = (el) => {
        if (insertRef) parent.insertBefore(el, insertRef);
        else parent.appendChild(el);
      };
      const bloomCanvas = document.createElement('canvas');
      bloomCanvas.className = 'kite-studio-bloom-overlay';
      Object.assign(bloomCanvas.style, {
        position: 'absolute',
        inset: '0',
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        mixBlendMode: 'screen',
        zIndex: '3',
        opacity: '0',
      });
      const vigEl = document.createElement('div');
      vigEl.className = 'kite-studio-vignette-overlay';
      Object.assign(vigEl.style, {
        position: 'absolute',
        inset: '0',
        pointerEvents: 'none',
        zIndex: '4',
        opacity: '0',
      });
      const oidnWrap = document.createElement('div');
      oidnWrap.className = 'kite-studio-oidn-compare-overlay';
      Object.assign(oidnWrap.style, {
        position: 'absolute',
        inset: '0',
        pointerEvents: 'none',
        zIndex: '5',
        display: 'none',
        overflow: 'hidden',
      });
      const oidnImg = document.createElement('img');
      Object.assign(oidnImg.style, {
        position: 'absolute',
        inset: '0',
        width: '100%',
        height: '100%',
        objectFit: 'fill',
        pointerEvents: 'none',
      });
      const oidnDiv = document.createElement('div');
      Object.assign(oidnDiv.style, {
        position: 'absolute',
        top: '0',
        bottom: '0',
        width: '2px',
        background: '#38bdf8',
        boxShadow: '0 0 8px rgba(56,189,248,0.85)',
        pointerEvents: 'none',
      });
      oidnWrap.appendChild(oidnImg);
      oidnWrap.appendChild(oidnDiv);
      mountEl(bloomCanvas);
      mountEl(vigEl);
      mountEl(oidnWrap);
      this._postFxBloomCanvas = bloomCanvas;
      this._postFxVignetteEl = vigEl;
      this._oidnCompareEl = oidnWrap;
      this._oidnCompareImg = oidnImg;
      this._oidnCompareDivider = oidnDiv;
    } catch {
      // Headless / minimal DOM mock without div/img support
    }
  }

  _syncLiveCanvasPostFxPreview() {
    if (!this.canvas?.style) return;
    const p = this._freestylePostFx;
    const needsOverlay =
      Boolean(p && (Number(p.vignetteIntensity ?? 0) > 0.01 || (p.bloomEnabled && Number(p.bloomIntensity ?? 0) > 0.01))) ||
      Boolean(this.useOidn && (this._oidnCompareMode || 'after') !== 'after');
    if (needsOverlay) {
      this._ensureLivePostFxOverlays();
    }

    // 1. CSS tonal grading (contrast, saturation, Kelvin white balance)
    if (!p || !hasActiveFreestylePostFx(p)) {
      this.canvas.style.filter = '';
    } else {
      const c = Math.max(0.5, Math.min(1.6, Number(p.contrast ?? 1.0)));
      const s = Math.max(0.0, Math.min(2.0, Number(p.saturation ?? 1.0)));
      const wbDelta = (6500 - Math.max(2500, Math.min(11000, Number(p.whiteBalanceK ?? 6500)))) / 4000;
      const sepia = wbDelta > 0.05 ? Math.min(0.32, wbDelta * 0.28) : 0;
      const hue = wbDelta < -0.05 ? Math.max(-22, wbDelta * 18) : 0;
      const parts = [`contrast(${c.toFixed(2)})`, `saturate(${s.toFixed(2)})`];
      if (sepia > 0.01) parts.push(`sepia(${sepia.toFixed(2)})`);
      if (Math.abs(hue) > 0.5) parts.push(`hue-rotate(${hue.toFixed(1)}deg)`);
      this.canvas.style.filter = parts.join(' ');
    }

    // 2. Live radial vignette overlay (exact immediate response while dragging fs-fx-vignette)
    if (this._postFxVignetteEl) {
      const vig = p ? Math.max(0, Math.min(1, Number(p.vignetteIntensity ?? 0))) : 0;
      if (vig > 0.01) {
        const edgeAlpha = Math.min(0.92, vig * 0.88).toFixed(3);
        const midAlpha = (vig * 0.28).toFixed(3);
        this._postFxVignetteEl.style.background = `radial-gradient(ellipse at center, rgba(0,0,0,0) 36%, rgba(0,0,0,${midAlpha}) 70%, rgba(0,0,0,${edgeAlpha}) 100%)`;
        this._postFxVignetteEl.style.opacity = '1';
      } else {
        this._postFxVignetteEl.style.opacity = '0';
        this._postFxVignetteEl.style.background = 'none';
      }
    }

    // 3. Live bright-pass bloom overlay (driven by exact bloomThreshold & bloomIntensity!)
    if (this._postFxBloomCanvas) {
      const bloomOn = Boolean(p?.bloomEnabled && Number(p.bloomIntensity ?? 0) > 0.01);
      if (bloomOn && this.canvas && this.canvas.width > 0 && this.canvas.height > 0) {
        const bw = 240;
        const bh = Math.max(120, Math.round((bw * this.canvas.height) / Math.max(1, this.canvas.width)));
        if (this._postFxBloomCanvas.width !== bw || this._postFxBloomCanvas.height !== bh) {
          this._postFxBloomCanvas.width = bw;
          this._postFxBloomCanvas.height = bh;
        }
        const ctx = this._postFxBloomCanvas.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          try {
            if (this.renderBackend === 'webgpu' && this.pathTracer?.scene && this.triangles > 0 && !this._deviceLost) {
              this.pathTracer.renderTo(null);
            } else if (this.renderBackend === 'webgl2') {
              this._renderWebGLNow();
            }
            ctx.clearRect(0, 0, bw, bh);
            ctx.filter = 'none';
            ctx.drawImage(this.canvas, 0, 0, bw, bh);
            const img = ctx.getImageData(0, 0, bw, bh);
            const d = img.data;
            const thr = Math.max(0.15, Math.min(1.5, Number(p.bloomThreshold ?? 0.78))) * 255;
            const gain = Math.max(0, Math.min(2.5, Number(p.bloomIntensity ?? 0.35))) * 1.45;
            for (let i = 0; i < d.length; i += 4) {
              const lum = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
              if (lum > thr) {
                const k = Math.min(2.0, ((lum - thr) / Math.max(12, 255 - thr * 0.7)) * gain);
                d[i] = Math.min(255, Math.round(d[i] * k));
                d[i + 1] = Math.min(255, Math.round(d[i + 1] * k));
                d[i + 2] = Math.min(255, Math.round(d[i + 2] * k));
                d[i + 3] = 255;
              } else {
                d[i] = 0;
                d[i + 1] = 0;
                d[i + 2] = 0;
                d[i + 3] = 0;
              }
            }
            ctx.putImageData(img, 0, 0);
            this._postFxBloomCanvas.style.filter = 'blur(10px)';
            this._postFxBloomCanvas.style.opacity = String(Math.min(1, Number(p.bloomIntensity ?? 0.35)));
          } catch {
            this._postFxBloomCanvas.style.opacity = '0';
          }
        }
      } else {
        this._postFxBloomCanvas.style.opacity = '0';
      }
    }

    // 4. Live OIDN Before / Split / After comparison curtain (driven by oidnCompareMode & oidnSplitPos!)
    if (this._oidnCompareEl) {
      const mode = this._oidnCompareMode || 'after';
      if (mode === 'after' || !this.useOidn) {
        this._oidnCompareEl.style.display = 'none';
      } else {
        this._oidnCompareEl.style.display = 'block';
        const pct = Math.max(5, Math.min(95, Math.round((this._oidnSplitPos ?? 0.5) * 1000) / 10));
        if (this._oidnCompareImg) {
          if (this._oidnBeforeDataUrl) {
            if (this._oidnCompareImg.src !== this._oidnBeforeDataUrl) {
              this._oidnCompareImg.src = this._oidnBeforeDataUrl;
            }
            this._oidnCompareImg.style.display = 'block';
            this._oidnCompareImg.style.clipPath = mode === 'split' ? `inset(0 ${100 - pct}% 0 0)` : 'none';
          } else {
            this._oidnCompareImg.style.display = 'none';
          }
        }
        if (this._oidnCompareDivider) {
          this._oidnCompareDivider.style.display = mode === 'split' ? 'block' : 'none';
          this._oidnCompareDivider.style.left = `${pct}%`;
        }
      }
    }
  }

  setCameraLocked(locked) {
    this._cameraLocked = Boolean(locked);
    if (this.controls) {
      this.controls.enabled = !this._cameraLocked;
    }
    return this._cameraLocked;
  }

  setCameraRoll(rollDeg = 0) {
    const nextRoll = Math.max(-180, Math.min(180, Number(rollDeg) || 0));
    const delta = nextRoll - (this._cameraRollDeg || 0);
    this._cameraRollDeg = nextRoll;
    if (!this.camera || !this.controls || Math.abs(delta) < 1e-4) return this._cameraRollDeg;
    const viewDir = new THREE.Vector3().subVectors(this.controls.target, this.camera.position).normalize();
    const rad = (delta * Math.PI) / 180;
    this.camera.up.applyAxisAngle(viewDir, rad).normalize();
    this.camera.lookAt(this.controls.target);
    this.camera.updateMatrixWorld(true);
    this._cameraEpoch += 1;
    if (this.renderBackend === 'webgl2') {
      this._renderWebGLNow();
    } else {
      this._settleWebgpuCamera();
    }
    return this._cameraRollDeg;
  }

  pickFocusDistanceAtClientPoint(clientX, clientY) {
    if (!this.canvas || !this.camera || !this.activeSceneGroup) return null;
    const rect = this.canvas.getBoundingClientRect();
    if (!rect || rect.width < 2 || rect.height < 2) return null;
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -(((clientY - rect.top) / rect.height) * 2 - 1);
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    const hits = raycaster.intersectObject(this.activeSceneGroup, true);
    if (!hits || hits.length === 0) return null;
    const hit = hits[0];
    const dist = Math.max(0.5, Number(hit.distance));
    this.trackOrbitCenterFocus = false;
    this.focusWorldPoint = [hit.point.x, hit.point.y, hit.point.z];
    if (this._perspCamera) {
      this._perspCamera.focusDistance = dist;
    }
    if (this.renderBackend === 'webgpu' && this.pathTracer?.scene) {
      this.pathTracer.updateCamera();
      this.pathTracer.reset?.();
      this.complete = false;
      this.oidnComplete = false;
    }
    return {
      distance: Number(dist.toFixed(2)),
      point: [hit.point.x, hit.point.y, hit.point.z],
      objectName: hit.object?.name || null,
    };
  }

  clearCustomHdri() {
    if (this._customHdriTex) {
      try {
        if (this.activeEnvTex === this._customHdriTex) {
          this.activeEnvTex = null;
        }
        this._customHdriTex.dispose();
      } catch {}
      this._customHdriTex = null;
    }
    this._customHdriKey = null;
  }

  resetDocumentTransientState() {
    this.clearCustomHdri();
    this._preRevealCameraSnapshot = null;
    this._oidnBeforeDataUrl = null;
    this._pendingAppearance = null;
    this._modelTransformMatrix.identity();
    this._modelTransformEulerDeg = [0, 0, 0];
    this._modelTransformOffset = [0, 0, 0];
    if (this._sliceRebuildTimer) {
      clearTimeout(this._sliceRebuildTimer);
      this._sliceRebuildTimer = null;
    }
    this._hideLivePostFxOverlays?.();
  }

  /**
   * Rotates and/or translates the actual 3D molecular scene group relative to fixed world coordinates (F06 / U19).
   * Object-space textures move rigidly with the transformed model; World-space textures re-sample against fixed
   * world coordinates so the pattern visibly slides across the rotated/translated mesh on both WebGPU and WebGL2.
   */
  async setModelTransform({ rotationDeg = [0, 0, 0], translation = null, position = null } = {}) {
    const offset = Array.isArray(translation) ? translation : Array.isArray(position) ? position : [0, 0, 0];
    const rx = Number(rotationDeg?.[0] ?? 0) || 0;
    const ry = Number(rotationDeg?.[1] ?? 0) || 0;
    const rz = Number(rotationDeg?.[2] ?? 0) || 0;
    const tx = Number(offset?.[0] ?? 0) || 0;
    const ty = Number(offset?.[1] ?? 0) || 0;
    const tz = Number(offset?.[2] ?? 0) || 0;
    this._modelTransformEulerDeg = [rx, ry, rz];
    this._modelTransformOffset = [tx, ty, tz];
    const euler = new THREE.Euler((rx * Math.PI) / 180, (ry * Math.PI) / 180, (rz * Math.PI) / 180, 'XYZ');
    const quat = new THREE.Quaternion().setFromEuler(euler);
    this._modelTransformMatrix.compose(new THREE.Vector3(tx, ty, tz), quat, new THREE.Vector3(1, 1, 1));
    const bundle = this.cachedBundles.get(this.complexKey);
    if (bundle && !this._disposed) {
      await this._enqueueSceneOp(async () => {
        await this._applySceneState(bundle, { resetCamera: false });
      });
    }
    return {
      rotationDeg: [...this._modelTransformEulerDeg],
      translation: [...this._modelTransformOffset],
      position: [...this._modelTransformOffset],
      elements: Array.from(this._modelTransformMatrix.elements),
    };
  }

  async loadCustomHdriDataUrl(dataUrl, filename = '') {
    const tex = await loadCustomHdriTextureFromDataUrl(dataUrl, filename);
    if (!tex) throw new Error('Unable to load custom HDRI texture.');
    if (this._customHdriTex && this._customHdriTex !== tex) {
      try { this._customHdriTex.dispose(); } catch {}
    }
    this._customHdriTex = tex;
    this._customHdriKey = `${filename}:${String(dataUrl || '').length}`;
    if (this.activeBasis) {
      this._applyLightingForBasis(this.activeBasis, { syncPathTracer: true });
      if (this.renderBackend === 'webgl2') {
        this._renderWebGLNow();
      } else if (this.pathTracer?.scene) {
        this.complete = false;
        this.oidnComplete = false;
        this.pathTracer.reset?.();
      }
    }
    return { ok: true, filename: filename || 'custom.hdr', width: tex.image?.width || 0, height: tex.image?.height || 0 };
  }

  exportAuxiliaryPasses({ width = null, height = null, passes = ['albedo', 'normal', 'depth'] } = {}) {
    if (!this.activeSceneGroup || !this.camera) return null;
    const w = Math.max(160, Math.min(2048, Math.round(Number(width || this.canvas?.width || this._logicalWidth || 960))));
    const h = Math.max(120, Math.min(2048, Math.round(Number(height || this.canvas?.height || this._logicalHeight || 640))));
    const rawMap = renderStudioAuxiliaryPasses(this.activeSceneGroup, this.camera, { width: w, height: h, passes });
    const outPasses = {};
    for (const [k, dataUrl] of Object.entries(rawMap || {})) {
      if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/png;base64,')) continue;
      const b64 = dataUrl.slice('data:image/png;base64,'.length);
      let bytes = null;
      try {
        const bin = atob(b64);
        bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
      } catch {
        bytes = new Uint8Array(0);
      }
      outPasses[k] = { dataUrl, bytes };
    }
    return {
      width: w,
      height: h,
      passes: outPasses,
      depthMeta: rawMap?.depthMeta || null,
    };
  }

  /**
   * Pure geometric sight-cone occlusion scorer (AR-03): evaluates 48 uniform Fibonacci-sphere
   * view directions around the active ligand centroid to find the most open, unobstructed view
   * into the binding pocket for ANY receptor-ligand complex (zero hardcoded PDB angles).
   */
  computeOpenPocketDirection(bundle = null, { preferredDir = null } = {}) {
    const b = bundle || this.cachedBundles.get(this.complexKey);
    if (!b?.parsed) return { available: false, reason: 'No active complex loaded.' };
    const ligAtoms =
      b.suppressCrystalLigand && !b.activePoseAtoms?.length
        ? []
        : b.activePoseAtoms?.length
          ? b.activePoseAtoms
          : b.parsed.ligandAtoms || [];
    if (!ligAtoms.length) {
      return { available: false, reason: 'Apo protein (no bound ligand to frame).' };
    }
    const protAtoms = b.parsed.proteinAtoms || [];
    let lx = 0;
    let ly = 0;
    let lz = 0;
    for (const a of ligAtoms) {
      lx += Number(a.x) || 0;
      ly += Number(a.y) || 0;
      lz += Number(a.z) || 0;
    }
    lx /= ligAtoms.length;
    ly /= ligAtoms.length;
    lz /= ligAtoms.length;

    const scoreDirection = (dx, dy, dz) => {
      let occWeight = 0;
      let blockingAtoms = 0;
      // Compute direct physical line-of-sight occlusion fraction across ligand atoms (tight 2.35 Å ray cylinder)
      let occludedLigAtoms = 0;
      const rayRadiusSq = 2.35 * 2.35;
      for (let li = 0; li < ligAtoms.length; li += 1) {
        const la = ligAtoms[li];
        const ax = Number(la.x) || 0;
        const ay = Number(la.y) || 0;
        const az = Number(la.z) || 0;
        let blocked = false;
        for (let pi = 0; pi < protAtoms.length; pi += 1) {
          const pa = protAtoms[pi];
          const rx = (Number(pa.x) || 0) - ax;
          const ry = (Number(pa.y) || 0) - ay;
          const rz = (Number(pa.z) || 0) - az;
          const t = rx * dx + ry * dy + rz * dz;
          if (t <= 1.8) continue;
          const px = rx - dx * t;
          const py = ry - dy * t;
          const pz = rz - dz * t;
          if (px * px + py * py + pz * pz < rayRadiusSq) {
            blocked = true;
            break;
          }
        }
        if (blocked) occludedLigAtoms += 1;
      }
      // Also score wider soft-cone pocket mouth clearance for smooth framing around the ligand centroid
      for (let i = 0; i < protAtoms.length; i += 1) {
        const a = protAtoms[i];
        const rx = (Number(a.x) || 0) - lx;
        const ry = (Number(a.y) || 0) - ly;
        const rz = (Number(a.z) || 0) - lz;
        const t = rx * dx + ry * dy + rz * dz;
        if (t <= 1.6) continue;
        const px = rx - dx * t;
        const py = ry - dy * t;
        const pz = rz - dz * t;
        const perp = Math.hypot(px, py, pz);
        const coneR = Math.max(3.2, Math.min(9.5, 2.4 + t * 0.34));
        if (perp < coneR) {
          blockingAtoms += 1;
          const radialWeight = 1.0 - perp / coneR;
          const distWeight = 1.0 / (1.0 + t * 0.08);
          occWeight += (0.5 + radialWeight) * distWeight;
        }
      }
      const ratio = ligAtoms.length > 0 ? occludedLigAtoms / ligAtoms.length : 0;
      return { occWeight: occWeight + ratio * 18.0, blockingAtoms, ratio };
    };

    // F09 (AR-03): Also measure real geometric occlusion from any active opaque ProteinSurface mesh
    // (Scientific, Artistic Presets, and Freestyle) using camera-to-ligand rays so FrontSide molecular
    // surfaces and closed cavities are reported honestly instead of claiming visible ligand!
    const eff = this._resolveEffectiveAppearance(this.sceneAppearance);
    const opaqueSurfaceMeshes = [];
    const considerSurfaceObj = (obj) => {
      if (!obj?.isMesh || !obj.visible) return;
      const ud = obj.userData || {};
      const isSurfaceLike =
        ud.kiteComponent === 'surface' ||
        ud.kiteTargetId === 'proteinSurface' ||
        ud.kiteLayerRole === 'surface-base' ||
        ud.kiteLayerRole === 'surface-fur' ||
        ud.kiteLayerRole === 'surface-protrusion';
      if (!isSurfaceLike) return;
      const m = Array.isArray(obj.material) ? obj.material[0] : obj.material;
      const isTransparent = Boolean(
        m?.transparent || Number(m?.transmission ?? 0) > 0.35 || Number(m?.opacity ?? 1) < 0.75
      );
      if (!isTransparent) {
        opaqueSurfaceMeshes.push(obj);
      }
    };
    if (this.activeSceneGroup) {
      this.activeSceneGroup.updateMatrixWorld(true);
      this.activeSceneGroup.traverse(considerSurfaceObj);
    }
    if (opaqueSurfaceMeshes.length === 0 && b?.surfaceMesh) {
      b.surfaceMesh.updateMatrixWorld?.(true);
      considerSurfaceObj(b.surfaceMesh);
    }
    const hasOpaqueSurface = opaqueSurfaceMeshes.length > 0;
    const meshRaycaster = hasOpaqueSurface ? new THREE.Raycaster() : null;
    const rayOrigin = new THREE.Vector3();
    const rayDir = new THREE.Vector3();
    const RAY_DIST = 200.0;
    const scoreSurfaceRayOcclusion = (dx, dy, dz) => {
      if (!meshRaycaster || !ligAtoms.length) return null;
      // Cast from camera side (atom + dir * RAY_DIST) inward (-dir) toward each ligand atom
      // so outward-facing FrontSide molecular surface triangles are intersected accurately.
      rayDir.set(-dx, -dy, -dz).normalize();
      let hitCount = 0;
      const step = Math.max(1, Math.floor(ligAtoms.length / 24));
      let tested = 0;
      for (let li = 0; li < ligAtoms.length; li += step) {
        const la = ligAtoms[li];
        const ax = Number(la.x) || 0;
        const ay = Number(la.y) || 0;
        const az = Number(la.z) || 0;
        rayOrigin.set(ax - rayDir.x * RAY_DIST, ay - rayDir.y * RAY_DIST, az - rayDir.z * RAY_DIST);
        meshRaycaster.set(rayOrigin, rayDir);
        meshRaycaster.near = 0.05;
        meshRaycaster.far = RAY_DIST - 0.65;
        const hits = meshRaycaster.intersectObjects(opaqueSurfaceMeshes, false);
        if (hits.length > 0) hitCount += 1;
        tested += 1;
      }
      return tested > 0 ? hitCount / tested : 0;
    };

    const pref =
      preferredDir && Number.isFinite(preferredDir.x)
        ? preferredDir.clone().normalize()
        : this.activeBasis?.forward?.clone().normalize() || new THREE.Vector3(0, 0, 1);
    const currentScore = scoreDirection(pref.x, pref.y, pref.z);
    const currentMeshOcc = scoreSurfaceRayOcclusion(pref.x, pref.y, pref.z);
    const effOccBefore = currentMeshOcc !== null ? Math.max(currentScore.ratio, currentMeshOcc) : currentScore.ratio;

    const nDirs = 48;
    const golden = Math.PI * (3 - Math.sqrt(5));
    let bestDir = pref.clone();
    let bestObj = Infinity;
    let bestScore = currentScore;
    let bestMeshOcc = currentMeshOcc;

    for (let i = 0; i < nDirs; i += 1) {
      const y = 1 - ((i + 0.5) / nDirs) * 2;
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      const theta = i * golden;
      const dx = Math.cos(theta) * r;
      const dy = y;
      const dz = Math.sin(theta) * r;
      const sc = scoreDirection(dx, dy, dz);
      const mOcc = hasOpaqueSurface ? scoreSurfaceRayOcclusion(dx, dy, dz) : null;
      const combOcc = mOcc !== null ? Math.max(sc.ratio, mOcc) : sc.ratio;
      const dotPref = dx * pref.x + dy * pref.y + dz * pref.z;
      const horizonPenalty = Math.abs(dy) > 0.88 ? 0.6 : 0;
      const obj = sc.occWeight + combOcc * 24.0 + (1.0 - dotPref) * 0.35 + horizonPenalty;
      if (obj < bestObj) {
        bestObj = obj;
        bestScore = sc;
        bestMeshOcc = mOcc;
        bestDir.set(dx, dy, dz).normalize();
      }
    }

    const effOccAfter = bestMeshOcc !== null ? Math.max(bestScore.ratio, bestMeshOcc) : bestScore.ratio;
    const visibleRatioBefore = Number(Math.max(0, 1 - effOccBefore).toFixed(3));
    const visibleRatioAfter = Number(Math.max(0, 1 - effOccAfter).toFixed(3));
    const carveActive = Boolean(
      eff?.freestyleActive
        ? eff.freestyleDraft?.cameraOptics?.carveLigandCavity
        : eff?.artisticActive
          ? eff.artisticProfile?.carveLigandCavity
          : eff?.surfaceCarve && eff.surfaceCarve !== 'none'
    );
    const surfaceOccluded = Boolean(hasOpaqueSurface && visibleRatioAfter < 0.25);

    const result = {
      available: true,
      center: [lx, ly, lz],
      direction: [bestDir.x, bestDir.y, bestDir.z],
      occlusionBefore: Number(effOccBefore.toFixed(3)),
      blockingAtomsBefore: currentScore.blockingAtoms,
      occlusionAfter: Number(effOccAfter.toFixed(3)),
      blockingAtomsAfter: bestScore.blockingAtoms,
      visibleRatioBefore,
      visibleRatioAfter,
      hasOpaqueSurface,
      surfaceOccluded,
      suggestCarveCavity: Boolean(surfaceOccluded && !carveActive),
      message: surfaceOccluded
        ? `Opaque protein surface still occludes ${Math.round(effOccAfter * 100)}% of the ligand from the clearest camera angle (visible: ${Math.round(visibleRatioAfter * 100)}%). Enable "Expose ligand (carve cavity)" to open the pocket without altering scientific data.`
        : null,
    };
    this._lastPocketOcclusion = result;
    return result;
  }

  /**
   * Explicitly frames the ligand binding pocket from the geometrically open cavity direction
   * while saving the previous camera snapshot so `restorePreRevealView()` is 1-click reversible (AR-03).
   */
  revealPocketView({ radius = 14 } = {}) {
    if (!this.camera || !this.controls) return null;
    const bundle = this.cachedBundles.get(this.complexKey);
    const openInfo = this.computeOpenPocketDirection(bundle, {
      preferredDir: this.activeBasis?.forward,
    });
    if (!openInfo.available) {
      return { ok: false, available: false, reason: openInfo.reason, canRestore: Boolean(this._preRevealCameraSnapshot) };
    }
    this._preRevealCameraSnapshot = this.getCameraSnapshot();
    const vo = normalizeViewOptics(this.sceneAppearance?.viewOptics);
    const vHalfRad = (((vo.fovDeg || 36) * Math.PI) / 180) * 0.5;
    const pocketR = Math.max(7, Math.min(35, Number(radius) || 14));
    const dist = Math.max(18, pocketR / Math.max(0.15, Math.sin(vHalfRad) * 0.80));
    const dir = new THREE.Vector3(openInfo.direction[0], openInfo.direction[1], openInfo.direction[2]).normalize();
    const refUp = Math.abs(dir.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const right = new THREE.Vector3().crossVectors(refUp, dir).normalize();
    const orthoUp = new THREE.Vector3().crossVectors(dir, right).normalize();
    const target = new THREE.Vector3(openInfo.center[0], openInfo.center[1], openInfo.center[2]);
    const pos = target.clone().addScaledVector(dir, dist);
    const basis = { forward: dir, right, up: orthoUp, target, pos };
    if (vo.projection === 'orthographic') {
      this.sceneAppearance = normalizeSceneAppearance({
        ...this.sceneAppearance,
        viewOptics: { ...vo, orthoScale: Math.max(14, Math.round(pocketR * 2.4)) },
      });
    }
    this._applyCameraToControls(basis, { fovDeg: vo.fovDeg, focusToOrigin: false });
    this._syncCameraProjectionParams(this.sceneAppearance?.viewOptics, { env: this.activeMatSet });
    this.activeBasis = basis;
    if (this.activeMatSet && !this.lightsPinnedToWorld) {
      this._updateLightTransformsForBasis(basis);
    }
    this._cameraEpoch += 1;
    if (this.renderBackend === 'webgl2') {
      this._renderWebGLNow();
    } else {
      this._settleWebgpuCamera();
    }
    this._renderStudioOverlayLabels();
    this._renderStudioFogOverlay();
    return {
      ok: true,
      available: true,
      snapshot: this.getCameraSnapshot(),
      direction: openInfo.direction,
      occlusionBefore: openInfo.occlusionBefore,
      occlusionAfter: openInfo.occlusionAfter,
      visibleRatioBefore: openInfo.visibleRatioBefore,
      visibleRatioAfter: openInfo.visibleRatioAfter,
      hasOpaqueSurface: openInfo.hasOpaqueSurface,
      surfaceOccluded: openInfo.surfaceOccluded,
      suggestCarveCavity: openInfo.suggestCarveCavity,
      message: openInfo.message,
      blockingAtomsBefore: openInfo.blockingAtomsBefore,
      blockingAtomsAfter: openInfo.blockingAtomsAfter,
      canRestore: Boolean(this._preRevealCameraSnapshot),
    };
  }

  async restorePreRevealView() {
    if (!this._preRevealCameraSnapshot) return null;
    const snap = this._preRevealCameraSnapshot;
    this._preRevealCameraSnapshot = null;
    return await this.applyCameraSnapshot(snap);
  }

  /**
   * Focuses Studio camera onto the ligand binding pocket cleanly (KS-13 & AR-03).
   * If the user has not manually orbited and the current camera direction is heavily occluded
   * by the back of the protein shell, automatically selects the open-pocket viewing angle while
   * storing the previous view for one-click Restore View.
   */
  focusPocketView({ radius = 14, autoRevealIfOccluded = true } = {}) {
    if (!this.camera || !this.controls) return null;
    const bundle = this.cachedBundles.get(this.complexKey);
    const vo = normalizeViewOptics(this.sceneAppearance?.viewOptics);
    const vHalfRad = (((vo.fovDeg || 36) * Math.PI) / 180) * 0.5;
    const pocketR = Math.max(7, Math.min(35, Number(radius) || 14));
    const dist = Math.max(18, pocketR / Math.max(0.15, Math.sin(vHalfRad) * 0.80));
    let dir = this.activeBasis?.forward?.clone() || new THREE.Vector3(0.45, -0.15, 0.88).normalize();
    let up = this.activeBasis?.up?.clone() || new THREE.Vector3(0, 1, 0);
    let target = new THREE.Vector3(0, 0, 0);
    let autoRevealed = false;
    const openInfo = this.computeOpenPocketDirection(bundle, { preferredDir: dir });
    if (openInfo.available) {
      target.set(openInfo.center[0], openInfo.center[1], openInfo.center[2]);
      if (autoRevealIfOccluded && !this._userManuallyOrbited && openInfo.occlusionBefore >= 0.55 && openInfo.occlusionAfter < openInfo.occlusionBefore * 0.65) {
        this._preRevealCameraSnapshot = this.getCameraSnapshot();
        dir = new THREE.Vector3(openInfo.direction[0], openInfo.direction[1], openInfo.direction[2]).normalize();
        up = Math.abs(dir.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
        autoRevealed = true;
      }
    }
    const right = new THREE.Vector3().crossVectors(up, dir).normalize();
    const orthoUp = new THREE.Vector3().crossVectors(dir, right).normalize();
    const pos = target.clone().addScaledVector(dir, dist);
    const basis = { forward: dir, right, up: orthoUp, target, pos };
    if (vo.projection === 'orthographic') {
      this.sceneAppearance = normalizeSceneAppearance({
        ...this.sceneAppearance,
        viewOptics: { ...vo, orthoScale: Math.max(14, Math.round(pocketR * 2.4)) },
      });
    }
    this._applyCameraToControls(basis, { fovDeg: vo.fovDeg, focusToOrigin: false });
    this._syncCameraProjectionParams(this.sceneAppearance?.viewOptics, { env: this.activeMatSet });
    this.activeBasis = basis;
    if (this.activeMatSet && !this.lightsPinnedToWorld) {
      this._updateLightTransformsForBasis(basis);
    }
    this._cameraEpoch += 1;
    if (this.renderBackend === 'webgl2') {
      this._renderWebGLNow();
    } else {
      this._settleWebgpuCamera();
    }
    this._renderStudioOverlayLabels();
    this._renderStudioFogOverlay();
    const snap = this.getCameraSnapshot();
    if (snap) {
      snap.autoRevealed = autoRevealed;
      snap.pocketOcclusion = openInfo;
    }
    return snap;
  }

  /**
   * Projects all heavy atoms of the active protein-ligand complex into normalized device coordinates
   * (`[-1, +1]`) to verify camera framing and edge margins quantitatively (KS-13).
   */
  projectBoundsToNdc() {
    const bundle = this.cachedBundles.get(this.complexKey);
    if (!bundle || !this.camera) return null;
    this.camera.updateMatrixWorld(true);
    this.camera.updateProjectionMatrix?.();
    const parsed = bundle.parsed || {};
    const groups = [parsed.proteinAtoms || [], parsed.ligandAtoms || [], parsed.metalAtoms || []];
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let behindCount = 0;
    let total = 0;
    const v = new THREE.Vector3();
    for (const list of groups) {
      for (const a of list) {
        if (!Number.isFinite(a?.x) || !Number.isFinite(a?.y) || !Number.isFinite(a?.z)) continue;
        v.set(a.x, a.y, a.z).project(this.camera);
        total += 1;
        if (v.z > 1 || v.z < -1) behindCount += 1;
        if (v.x < minX) minX = v.x;
        if (v.x > maxX) maxX = v.x;
        if (v.y < minY) minY = v.y;
        if (v.y > maxY) maxY = v.y;
      }
    }
    if (total === 0) return null;
    return {
      atomCount: total,
      behindCount,
      minX: Number(minX.toFixed(4)),
      maxX: Number(maxX.toFixed(4)),
      minY: Number(minY.toFixed(4)),
      maxY: Number(maxY.toFixed(4)),
      leftMarginPct: Number((((minX + 1) * 0.5) * 100).toFixed(1)),
      rightMarginPct: Number((((1 - maxX) * 0.5) * 100).toFixed(1)),
      bottomMarginPct: Number((((minY + 1) * 0.5) * 100).toFixed(1)),
      topMarginPct: Number((((1 - maxY) * 0.5) * 100).toFixed(1)),
      clipped: minX < -1 || maxX > 1 || minY < -1 || maxY > 1 || behindCount > 0,
    };
  }

  /**
   * Returns current viewport dimensions and hardware texture limits for high-resolution PNG export (KS-23).
   */
  getPngExportCapabilities() {
    const vpW = Math.max(320, Math.round(this.canvas?.width || this._logicalWidth || this.canvas?.clientWidth || 1064));
    const vpH = Math.max(240, Math.round(this.canvas?.height || this._logicalHeight || this.canvas?.clientHeight || 868));
    let maxTex = Number(this.gpuDiagnostics?.limits?.maxTextureDimension2D || 0);
    if (!maxTex && this.renderBackend === 'webgl2') {
      try {
        const gl = this.renderer?.getContext?.();
        maxTex = Number(gl?.getParameter?.(gl.MAX_TEXTURE_SIZE) || 4096);
      } catch {
        maxTex = 4096;
      }
    }
    if (!maxTex || !Number.isFinite(maxTex)) maxTex = 4096;
    const effCap = this._resolveEffectiveAppearance(this.sceneAppearance);
    const artStyleCap = effCap.artisticActive && effCap.activeArtisticStyleId
      ? getArtisticStyleDef(effCap.activeArtisticStyleId)
      : null;
    return {
      viewportWidth: vpW,
      viewportHeight: vpH,
      maxTextureDimension2D: Math.min(8192, maxTex),
      renderBackend: this.renderBackend,
      targetSamples: this.maxSamples,
      studioMode: effCap.effectiveStudioMode || 'scientific',
      artisticStyleId: effCap.activeArtisticStyleId || null,
      artisticStyleName: effCap.activeArtisticStyleName || null,
      artisticQuality: this._artisticStats?.appliedQuality || effCap.artisticProfile?.quality || null,
      artisticStrandCount: Number(this._artisticStats?.strandCount || 0),
      artisticBudgetNotice: this._artisticStats?.budgetNotice || null,
      artisticBackendNote: artStyleCap
        ? (this.renderBackend === 'webgl2' ? artStyleCap.capabilities?.webgl2 : artStyleCap.capabilities?.webgpu)
        : null,
    };
  }

  /**
   * Renders a true off-viewport high-resolution PNG directly via the active WebGPU Path Tracer + Intel OIDN
   * (or WebGL2 PBR fallback), injecting standard PNG `pHYs` DPI metadata and always restoring the viewport (KS-23).
   */
  async renderHighResPng({
    presetId = 'fhd',
    width = null,
    height = null,
    dpi = 300,
    background = 'current',
    samples = null,
    onProgress = null,
    signal = null,
    timeoutMs = 240000,
    requireWebGPU = false,
  } = {}) {
    if (this._disposed || !this.canvas) {
      throw new Error('StudioEngine is not initialized');
    }
    if (signal?.aborted) {
      throw new Error('High-resolution PNG render cancelled');
    }

    // KS-43: Automatically recover from a prior WebGPU device loss before attempting high-res export.
    if (this._deviceLost) {
      onProgress?.({
        stage: 'Recovering WebGPU device…',
        percent: 2,
        width: width || 0,
        height: height || 0,
      });
      await this.recoverDevice({ reason: 'high_res_png_export' });
      if (signal?.aborted) {
        throw new Error('High-resolution PNG render cancelled');
      }
      if (this._deviceLost) {
        throw new Error(
          `WebGPU device recovery failed (${this.lastDeviceLostReason || 'device lost'})`
        );
      }
    }

    if (requireWebGPU && (this.renderBackend !== 'webgpu' || !this.pathTracer)) {
      throw new Error(this.fallbackReason || 'Studio export requires WebGPU. No fallback image was saved.');
    }
    const caps = this.getPngExportCapabilities();
    const plan = resolveStudioPngExportPlan({
      presetId: width && height ? 'custom' : presetId,
      viewportWidth: caps.viewportWidth,
      viewportHeight: caps.viewportHeight,
      customWidth: width,
      customHeight: height,
      dpi,
      background,
      maxTextureDimension2D: caps.maxTextureDimension2D,
    });
    if (!plan.valid) {
      throw new Error(plan.error || `Unsupported PNG resolution ${plan.width}×${plan.height}`);
    }

    const t0 = performance.now();
    const prevAppearance = this.sceneAppearance ? JSON.parse(JSON.stringify(this.sceneAppearance)) : null;
    const prevTransparent = this.transparentBackground;
    const prevMaxSamples = this.maxSamples;
    const needsResize =
      plan.width !== (this.canvas.width || caps.viewportWidth) ||
      plan.height !== (this.canvas.height || caps.viewportHeight);
    const wantsBgOverride =
      plan.background === 'white' || plan.background === 'transparent';
    const prevBg = this.sceneAppearance?.background || 'white';
    const bgChanged =
      wantsBgOverride &&
      ((plan.background === 'transparent' && !this.transparentBackground) ||
        (plan.background === 'white' && (this.transparentBackground || prevBg !== 'white')));

    let progressTimer = null;
    this._exportingHighRes = true;
    try {
      onProgress?.({
        stage: `Preparing ${plan.width}×${plan.height} render…`,
        percent: 5,
        width: plan.width,
        height: plan.height,
      });

      if (bgChanged && prevAppearance) {
        this.transparentBackground = plan.background === 'transparent';
        const nextApp = {
          ...prevAppearance,
          background: plan.background === 'transparent' ? 'transparent' : 'white',
        };
        if (plan.background === 'white') nextApp.backgroundHex = '#ffffff';
        if (nextApp.studioMode === 'artistic' && nextApp.artisticProfile) {
          nextApp.artisticProfile = {
            ...nextApp.artisticProfile,
            background: nextApp.background,
            ...(plan.background === 'white' ? { backgroundHex: '#ffffff' } : {}),
            ...(nextApp.artisticProfile.freestyle
              ? {
                  freestyle: {
                    ...nextApp.artisticProfile.freestyle,
                    lighting: {
                      ...(nextApp.artisticProfile.freestyle.lighting || {}),
                      backgroundMode: plan.background === 'transparent' ? 'transparent' : 'solid',
                      ...(plan.background === 'white' ? { backgroundColor: '#ffffff' } : {}),
                    },
                  },
                }
              : {}),
          };
        }
        await this.setSceneAppearance(nextApp, { resetCamera: false });
        if (plan.background === 'transparent' && this.scene) {
          this.scene.background = null;
          this.renderer?.setClearColor?.(0x000000, 0);
          if (this.renderBackend === 'webgpu' && this.pathTracer?.scene) {
            this.pathTracer.updateEnvironment?.();
            this.pathTracer.reset?.();
            this.complete = false;
            this.oidnComplete = false;
            this.oidnProgress = 0;
          }
        }
      }

      if (Number.isFinite(samples) && Number(samples) >= 1 && this.renderBackend === 'webgpu') {
        this.maxSamples = Math.max(1, Math.min(4096, Math.round(Number(samples))));
        if (this.pathTracer) this.pathTracer.maxSamples = this.maxSamples;
      }

      if (needsResize) {
        const ok = this.setOverrideRenderSize(plan.width, plan.height);
        if (!ok) {
          throw new Error(`Failed to allocate ${plan.width}×${plan.height} Studio render target`);
        }
      } else if (this.renderBackend === 'webgpu' && this.maxSamples !== prevMaxSamples && this.pathTracer) {
        this._pendingCameraSettle = false;
        this._ptRenderEpoch = this._cameraEpoch;
        this.complete = false;
        this.oidnComplete = false;
        this.oidnProgress = 0;
        this.latestSamples = null;
        this.renderCompletedMs = null;
        this.renderStartMs = performance.now();
        this.pathTracer.reset?.();
      } else if (this.renderBackend === 'webgpu' && (!this.complete || (this.useOidn && this.denoiser && !this.oidnComplete))) {
        // Wait for current viewport render to finish converging + denoising
        this._pendingCameraSettle = false;
        this._ptRenderEpoch = this._cameraEpoch;
      }

      if (signal?.aborted) {
        throw new Error('High-resolution PNG render cancelled');
      }
      if (this._deviceLost) {
        throw new Error(`WebGPU device lost (${this.lastDeviceLostReason || 'device lost'})`);
      }

      if (this.renderBackend === 'webgpu') {
        progressTimer = setInterval(() => {
          const avg = Number(this.latestSamples?.avg ?? 0);
          const tgt = Math.max(1, Number(this.maxSamples || 64));
          const sampleFrac = Math.min(1, avg / tgt);
          let pct = 10 + Math.round(sampleFrac * 70);
          let stage = `Path tracing ${plan.width}×${plan.height} (${avg.toFixed(0)}/${tgt} spp)…`;
          if (this.complete && this.useOidn && this.denoiser && !this.oidnComplete) {
            pct = 82 + Math.round(Math.min(1, Number(this.oidnProgress || 0)) * 14);
            stage = `Intel OIDN denoising ${plan.width}×${plan.height} (${Math.round((this.oidnProgress || 0) * 100)}%)…`;
          }
          onProgress?.({ stage, percent: Math.min(96, pct), width: plan.width, height: plan.height });
        }, 120);

        await this.waitForRenderComplete({
          timeoutMs,
          signal,
          cancelMessage: 'High-resolution PNG render cancelled',
        });
      } else {
        this._renderWebGLNow();
      }

      if (signal?.aborted) {
        throw new Error('High-resolution PNG render cancelled');
      }
      if (this._deviceLost) {
        throw new Error(`WebGPU device lost before PNG encode (${this.lastDeviceLostReason || 'device lost'})`);
      }

      onProgress?.({
        stage: `Encoding ${plan.width}×${plan.height} PNG…`,
        percent: 97,
        width: plan.width,
        height: plan.height,
      });

      // Measure the export target before finally restores the interactive viewport.
      let sampleCounts = null;
      if (requireWebGPU) {
        const tracer = this.pathTracer;
        const counts = await tracer.getSampleCountsAsync();
        if (signal?.aborted || this._deviceLost || this._disposed ||
            this.renderBackend !== 'webgpu' || tracer !== this.pathTracer ||
            !this.complete || counts.min !== samples || counts.max !== samples) {
          throw new Error(
            'Incomplete WebGPU export. Expected ' + samples + ' spp, measured ' +
            counts.min + ' to ' + counts.max + ' spp. No image was saved.'
          );
        }
        sampleCounts = { min: counts.min, max: counts.max, avg: counts.avg };
      }
      const dataUrl = this.exportPngDataUrl();
      if (!dataUrl) {
        throw new Error('Studio canvas returned empty PNG image');
      }
      let pngBytes = decodePngDataUrl(dataUrl);
      if (plan.dpi > 0) {
        pngBytes = injectPngPhysDpi(pngBytes, plan.dpi);
      }
      const meta = inspectPngMetadata(pngBytes);
      if (meta.width !== plan.width || meta.height !== plan.height) {
        throw new Error(
          `PNG output dimensions (${meta.width}×${meta.height}) did not match requested ${plan.width}×${plan.height}`
        );
      }

      return {
        bytes: pngBytes,
        ...(sampleCounts ? { sampleCounts } : {}),
        width: meta.width,
        height: meta.height,
        dpi: meta.dpiX ?? plan.dpi,
        plan,
        renderMs: Math.round(performance.now() - t0),
        backend: this.renderBackend,
      };
    } finally {
      this._exportingHighRes = false;
      this._needsPresentFrame = true;
      if (progressTimer) {
        clearInterval(progressTimer);
        progressTimer = null;
      }
      if (this.maxSamples !== prevMaxSamples) {
        this.maxSamples = prevMaxSamples;
        if (this.pathTracer) this.pathTracer.maxSamples = prevMaxSamples;
      }
      if (needsResize && !this._deviceLost && !this._disposed) {
        this.setOverrideRenderSize(null, null);
      }
      if (bgChanged && prevAppearance && !this._deviceLost && !this._disposed) {
        this.transparentBackground = prevTransparent;
        try {
          await this.setSceneAppearance(prevAppearance, { resetCamera: false });
        } catch {
          // Best-effort restore
        }
      }
    }
  }

  /**
   * Resolves when the active frame has completed path tracing + Intel OIDN denoising
   * (or immediately for synchronous WebGL2 PBR fallback).
   * Immediately rejects if the WebGPU device is lost so callers never hang (KS-43).
   */
  evictCachedComplex(key) {
    if (!key) return false;
    const isActive = this.complexKey === key;
    if (isActive) {
      try {
        this._disposeActiveMaterials?.();
      } catch {}
    }
    const entry = this.cachedBundles?.get?.(key);
    if (entry) {
      try {
        this._disposeBundle(entry);
      } catch {}
      this.cachedBundles.delete(key);
    }
    if (isActive) {
      this.complexKey = null;
      this.triangles = 0;
      this.complete = false;
      this.oidnComplete = false;
      this.oidnProgress = 0;
    }
    return Boolean(entry);
  }

  waitForRenderComplete({
    timeoutMs = 120000,
    signal = null,
    cancelMessage = 'MD movie rendering cancelled',
    rafFallbackThresholdMs = 100,
    fallbackPumpIntervalMs = 16,
  } = {}) {
    if (this._disposed) {
      return Promise.reject(new Error('StudioEngine disposed'));
    }
    if (this._deviceLost) {
      return Promise.reject(
        new Error(`WebGPU device lost (${this.lastDeviceLostReason || 'device lost'})`)
      );
    }
    if (signal?.aborted) {
      return Promise.reject(new Error(cancelMessage));
    }
    const emptySceneError = () => {
      if (this._sceneBusy) return null;
      const missingScene =
        this.renderBackend === 'webgl2'
          ? !this.activeSceneGroup
          : !this.pathTracer?.scene;
      if (this.triangles === 0 || missingScene) {
        return new Error('Studio scene has no visible geometry to render (0 triangles).');
      }
      return null;
    };
    const initialEmptyErr = emptySceneError();
    if (initialEmptyErr) {
      return Promise.reject(initialEmptyErr);
    }
    if (this.renderBackend === 'webgl2' && !this._sceneBusy) {
      if (this.activeSceneGroup) this._renderWebGLNow?.();
      return Promise.resolve(this.getState());
    }
    if (this.renderBackend !== 'webgl2' && !this._pointerDragging && !this._wheelActive) {
      if (this._pendingCameraSettle) {
        this._flushInteractionSettle();
      }
      this._ptRenderEpoch = this._cameraEpoch;
    }
    const isDone = () => {
      if (this._sceneBusy) return false;
      if (this.renderBackend === 'webgl2') {
        if (this.activeSceneGroup && this.triangles > 0) {
          this._renderWebGLNow?.();
          return true;
        }
        return false;
      }
      // Reconcile against authoritative pathTracer.complete so a missed one-shot 'complete' event
      // (e.g. during epoch/camera sync) can never cause a 240s spin-wait.
      if (!this.complete && this.pathTracer?.complete && this.triangles > 0) {
        this.complete = true;
        this.stage = 'complete';
        if (this.denoiser?.complete) {
          this.oidnComplete = true;
        }
      }
      if (!this.complete) return false;
      if (this.useOidn && this.denoiser) {
        if (this.denoiser.complete) this.oidnComplete = true;
        if (!this.oidnComplete && !this.oidnError) return false;
      }
      return true;
    };
    if (isDone()) {
      return Promise.resolve(this.getState());
    }
    return new Promise((resolve, reject) => {
      const started = performance.now();
      let settled = false;
      let timer = null;
      let fallbackTimer = null;
      const failOnDeviceLoss = (err) => finish(reject, err);
      const finish = (fn, val) => {
        if (settled) return;
        settled = true;
        if (timer) {
          clearInterval(timer);
          timer = null;
        }
        if (fallbackTimer) {
          clearTimeout(fallbackTimer);
          fallbackTimer = null;
        }
        if (signal && onAbort) signal.removeEventListener('abort', onAbort);
        this._activeRenderWaiters.delete(failOnDeviceLoss);
        fn(val);
      };
      const onAbort = () => finish(reject, new Error(cancelMessage));
      const isRafStalled = () =>
        (typeof document !== 'undefined' && Boolean(document.hidden)) ||
        performance.now() - (this._lastRafTickAt || 0) >= rafFallbackThresholdMs;
      const scheduleFallbackPump = () => {
        if (settled) return;
        fallbackTimer = setTimeout(() => {
          fallbackTimer = null;
          if (settled || this._disposed || this._deviceLost || signal?.aborted) return;
          const emptyErr = emptySceneError();
          if (emptyErr) {
            finish(reject, emptyErr);
            return;
          }
          if (isDone()) {
            finish(resolve, this.getState());
            return;
          }
          if (isRafStalled()) {
            try {
              this._stepRenderFrame();
            } catch (err) {
              finish(reject, err);
              return;
            }
          }
          if (settled) return;
          if (isDone()) {
            finish(resolve, this.getState());
          } else {
            scheduleFallbackPump();
          }
        }, fallbackPumpIntervalMs);
      };
      this._activeRenderWaiters.add(failOnDeviceLoss);
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
      scheduleFallbackPump();
      timer = setInterval(() => {
        if (this._disposed) {
          finish(reject, new Error('StudioEngine disposed'));
          return;
        }
        if (this._deviceLost) {
          finish(
            reject,
            new Error(`WebGPU device lost (${this.lastDeviceLostReason || 'device lost'})`)
          );
          return;
        }
        if (signal?.aborted) {
          finish(reject, new Error(cancelMessage));
          return;
        }
        const emptyErr = emptySceneError();
        if (emptyErr) {
          finish(reject, emptyErr);
          return;
        }
        if (isDone()) {
          finish(resolve, this.getState());
          return;
        }
        if (performance.now() - started > timeoutMs) {
          finish(reject, new Error(`Timed out waiting for Studio frame render (${timeoutMs} ms)`));
        }
      }, 60);
    });
  }

  /**
   * Ensures at least `minSamples` path-traced samples have rendered (pumping `_stepRenderFrame`
   * when rAF is paused on an occluded WKWebView/tab) so `workbench_capture` never returns an
   * empty 0-sample clear framebuffer while WGSL shaders are compiling.
   */
  waitForFirstSample({
    minSamples = 1,
    timeoutMs = 12000,
    signal = null,
    rafFallbackThresholdMs = 80,
    fallbackPumpIntervalMs = 20,
  } = {}) {
    if (this._disposed) {
      return Promise.reject(new Error('StudioEngine disposed'));
    }
    if (this._deviceLost) {
      return Promise.reject(
        new Error(`WebGPU device lost (${this.lastDeviceLostReason || 'device lost'})`)
      );
    }
    if (signal?.aborted) {
      return Promise.reject(new Error('Viewport sample wait cancelled'));
    }
    if (this.renderBackend === 'webgl2') {
      if (this.activeSceneGroup) this._renderWebGLNow();
      return Promise.resolve(this.getState());
    }
    if (!this._sceneBusy && (this.triangles === 0 || !this.pathTracer?.scene)) {
      return Promise.resolve(this.getState());
    }
    if (!this._pointerDragging && !this._wheelActive) {
      if (this._pendingCameraSettle) {
        this._flushInteractionSettle();
      }
      this._ptRenderEpoch = this._cameraEpoch;
    }
    const targetMin = Math.max(1, Number(minSamples) || 1);
    const hasSample = () => {
      if (this._sceneBusy) return false;
      if (this.complete || this.pathTracer?.complete) return true;
      const ptAvg = Number(this.pathTracer?._lastSampleCounts?.avg ?? 0);
      const localAvg = Number(this.latestSamples?.avg ?? 0);
      return Math.max(ptAvg, localAvg) >= targetMin;
    };
    if (hasSample()) {
      return Promise.resolve(this.getState());
    }
    return new Promise((resolve, reject) => {
      const started = performance.now();
      let settled = false;
      let fallbackTimer = null;
      const finish = (fn, val) => {
        if (settled) return;
        settled = true;
        if (fallbackTimer) {
          clearTimeout(fallbackTimer);
          fallbackTimer = null;
        }
        if (signal && onAbort) signal.removeEventListener('abort', onAbort);
        this._activeRenderWaiters.delete(failOnDeviceLoss);
        fn(val);
      };
      const failOnDeviceLoss = (err) => finish(reject, err);
      const onAbort = () => finish(reject, new Error('Viewport sample wait cancelled'));
      const pump = () => {
        if (settled) return;
        if (this._disposed) {
          finish(reject, new Error('StudioEngine disposed'));
          return;
        }
        if (this._deviceLost) {
          finish(reject, new Error(`WebGPU device lost (${this.lastDeviceLostReason || 'device lost'})`));
          return;
        }
        if (signal?.aborted) {
          finish(reject, new Error('Viewport sample wait cancelled'));
          return;
        }
        if (hasSample()) {
          finish(resolve, this.getState());
          return;
        }
        if (performance.now() - started > timeoutMs) {
          finish(resolve, this.getState());
          return;
        }
        const rafStalled =
          (typeof document !== 'undefined' && Boolean(document.hidden)) ||
          performance.now() - (this._lastRafTickAt || 0) >= rafFallbackThresholdMs;
        if (rafStalled) {
          try {
            this._stepRenderFrame();
          } catch (err) {
            finish(reject, err);
            return;
          }
        }
        if (!settled) {
          fallbackTimer = setTimeout(pump, fallbackPumpIntervalMs);
        }
      };
      this._activeRenderWaiters.add(failOnDeviceLoss);
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
      pump();
    });
  }

  getState() {
    const diag = this.getDiagnostics();
    const eff = this._resolveEffectiveAppearance(this.sceneAppearance);
    return {
      renderBackend: this.renderBackend,
      fallbackReason: this.fallbackReason,
      gpu: this.gpuDiagnostics?.adapterName || 'unknown',
      complex: this.complexKey,
      preset: this.presetKey,
      stage: this.stage,
      complete: this.complete,
      triangles: this.triangles,
      buildMs: this.geometryBuildMs,
      bvhInitMs: this.bvhInitMs,
      renderElapsedMs: diag.timings.renderElapsedMs,
      samples: this.latestSamples,
      targetSamples: this.maxSamples,
      poseInfo: this.poseInfo,
      surfaceMetrics: this.surfaceMetrics,
      studioMode: this._artisticStats?.mode || this.sceneAppearance?.studioMode || 'scientific',
      artistic: { ...this._artisticStats },
      ligandCentroid: this.getLigandCentroid(),
      viewOptics: normalizeViewOptics(eff?.viewOptics ?? this.sceneAppearance?.viewOptics),
      diagnostics: diag,
    };
  }

  dispose() {
    this._disposed = true;
    this._rendererEpoch += 1;
    this._rejectActiveRenderWaiters(new Error('StudioEngine disposed'));
    const liveDevice = this.renderer?.backend?.device;
    if (liveDevice) {
      this._expectedDeviceDestroys.add(liveDevice);
    }
    this._pendingPose = null;
    this._pendingAppearance = null;
    this._levelAnim = null;
    if (this._wheelSettleTimer) {
      clearTimeout(this._wheelSettleTimer);
      this._wheelSettleTimer = null;
    }
    if (this._sliceRebuildTimer) {
      clearTimeout(this._sliceRebuildTimer);
      this._sliceRebuildTimer = null;
    }
    if (this._fogOverlayCanvas) {
      if (typeof this._fogOverlayCanvas.removeEventListener === 'function') {
        if (this._onFogContextLost) {
          this._fogOverlayCanvas.removeEventListener('webglcontextlost', this._onFogContextLost);
          this._onFogContextLost = null;
        }
        if (this._onFogContextRestored) {
          this._fogOverlayCanvas.removeEventListener('webglcontextrestored', this._onFogContextRestored);
          this._onFogContextRestored = null;
        }
      }
      this._disposeFogWebGL();
      if (this._fogOverlayCanvas.parentElement) {
        this._fogOverlayCanvas.parentElement.removeChild(this._fogOverlayCanvas);
      }
      this._fogOverlayCanvas = null;
    }
    for (const elKey of ['_postFxBloomCanvas', '_postFxVignetteEl', '_oidnCompareEl']) {
      if (this[elKey]?.parentElement) {
        this[elKey].parentElement.removeChild(this[elKey]);
      }
      this[elKey] = null;
    }
    this._oidnCompareImg = null;
    this._oidnCompareDivider = null;
    this._fogGl = null;
    this._fogGlState = null;
    this._perspCamera = null;
    this._orthoCamera = null;
    this._onViewOpticsSync = null;
    if (this._rafId !== null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
    if (this.canvas && typeof this.canvas.removeEventListener === 'function') {
      if (this._onCanvasPointerDown) {
        this.canvas.removeEventListener('pointerdown', this._onCanvasPointerDown, { capture: true });
        this._onCanvasPointerDown = null;
      }
      if (this._onCanvasWheel) {
        this.canvas.removeEventListener('wheel', this._onCanvasWheel, { capture: true });
        this._onCanvasWheel = null;
      }
      if (this._onContextLost) {
        this.canvas.removeEventListener('webglcontextlost', this._onContextLost);
        this._onContextLost = null;
      }
      if (this._onContextRestored) {
        this.canvas.removeEventListener('webglcontextrestored', this._onContextRestored);
        this._onContextRestored = null;
      }
    }
    if (this._canvasDoc && typeof this._canvasDoc.removeEventListener === 'function' && this._onDocPointerUp) {
      this._canvasDoc.removeEventListener('pointerup', this._onDocPointerUp, { capture: true });
      this._canvasDoc.removeEventListener('pointercancel', this._onDocPointerUp, { capture: true });
      this._onDocPointerUp = null;
      this._canvasDoc = null;
    }
    this._disposeActiveMaterials();
    if (this._gradientBgTex) {
      try { this._gradientBgTex.dispose(); } catch {}
      this._gradientBgTex = null;
    }
    for (const b of this.cachedBundles.values()) {
      this._disposeBundle(b);
    }
    this.cachedBundles.clear();
    this._disposeWebGL2Composer();
    this._pmremGenerator?.dispose?.();
    this._pmremGenerator = null;
    this.pathTracer?.dispose();
    this.pathTracer = null;
    this.denoiser?.dispose();
    this.denoiser = null;
    try {
      this.renderer?.dispose?.();
    } catch {
      // Ignore renderer teardown errors
    }
    this.renderer = null;
    if (this.controls) {
      this.controls.removeEventListener?.('change', this._onControlsChange);
      this.controls.dispose();
    }
  }
}
