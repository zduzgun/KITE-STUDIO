// SPDX-License-Identifier: Apache-2.0
// Purely visual/procedural 3D Artistic Materials engine for KITE Studio Render.
// Operates strictly in JS visual space on rendered BufferGeometries & canonical visual
// bond segments; NEVER mutates scientific coordinates, SASA, IFP, docking, or MD data.

import * as THREE from 'three/webgpu';
import {
  getArtisticStyleDef,
  normalizeArtisticProfile,
  resolveArtisticGeometryBudget,
} from '@kite-studio/scene';
import { CPK_COLORS, VDW_RADII } from './molGeometry.js';
import { getProceduralTexturePair } from './materialTextures.js';
import {
  applyWebGL2SubsurfaceShader,
  applyWebGL2ThinFilmGlassShader,
  applyWebGL2VelvetFurShader,
} from './webgl2StudioShaders.js';

/**
 * Fast, deterministic Mulberry32 PRNG for object-space seeded sampling (zero camera swim).
 */
export function createSeededRng(seed = 42) {
  let a = (Math.trunc(Number(seed) || 0) >>> 0) || 1;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash3i(ix, iy, iz, seed) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(iz, 2147483647) + Math.imul(seed | 0, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-6, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function hexToLinearRgb(hex, fallbackHex = '#18a595') {
  const c = new THREE.Color(hex || fallbackHex);
  return [c.r, c.g, c.b];
}

function cpkLinearRgb(elem) {
  const c = new THREE.Color(CPK_COLORS[elem] ?? 0x94a3b8);
  return [c.r, c.g, c.b];
}

function buildOrthoFrame(nx, ny, nz) {
  // Deterministic object-space tangent frame derived strictly from surface normal.
  const ax = Math.abs(ny) < 0.92 ? 0 : 1;
  const ay = Math.abs(ny) < 0.92 ? 1 : 0;
  const az = 0;
  // T = normalize(cross(A, N))
  let tx = ay * nz - az * ny;
  let ty = az * nx - ax * nz;
  let tz = ax * ny - ay * nx;
  const tLen = Math.hypot(tx, ty, tz) || 1;
  tx /= tLen;
  ty /= tLen;
  tz /= tLen;
  // B = cross(N, T)
  const bx = ny * tz - nz * ty;
  const by = nz * tx - nx * tz;
  const bz = nx * ty - ny * tx;
  return { tx, ty, tz, bx, by, bz };
}

function computeTriangleAreaCdf(geometry) {
  const pos = geometry?.attributes?.position;
  if (!pos || pos.count < 3) return null;
  const idx = geometry.index;
  const triCount = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3);
  if (triCount <= 0) return null;

  const cdf = new Float64Array(triCount);
  let totalArea = 0;
  for (let t = 0; t < triCount; t += 1) {
    const i0 = idx ? idx.getX(t * 3) : t * 3;
    const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
    const ax = pos.getX(i0);
    const ay = pos.getY(i0);
    const az = pos.getZ(i0);
    const abx = pos.getX(i1) - ax;
    const aby = pos.getY(i1) - ay;
    const abz = pos.getZ(i1) - az;
    const acx = pos.getX(i2) - ax;
    const acy = pos.getY(i2) - ay;
    const acz = pos.getZ(i2) - az;
    const cx = aby * acz - abz * acy;
    const cy = abz * acx - abx * acz;
    const cz = abx * acy - aby * acx;
    const area = 0.5 * Math.hypot(cx, cy, cz);
    totalArea += Number.isFinite(area) ? area : 0;
    cdf[t] = totalArea;
  }
  if (totalArea <= 1e-6) return null;
  return { cdf, triCount, totalArea };
}

function binarySearchCdf(cdf, target) {
  let lo = 0;
  let hi = cdf.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (cdf[mid] < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function computeWindVector(wind) {
  if (!wind || !wind.enabled || Number(wind.strength) <= 0.001) {
    return null;
  }
  const rad = ((Number(wind.directionDeg) || 0) * Math.PI) / 180;
  return {
    dx: Math.cos(rad),
    dy: 0.28,
    dz: Math.sin(rad),
    strength: Math.max(0, Math.min(1, Number(wind.strength) || 0)),
    speed: Math.max(0.1, Number(wind.speed) || 1.0),
    phaseSec: Math.max(0, Number(wind.phaseSec) || 0),
  };
}

/**
 * Generates a single merged 3D tapered curved wool-strand BufferGeometry anchored in object space
 * onto `surfaceGeo` (zero camera swim, O(1) draw call, pocket-proximity cleared, OIDN-friendly).
 */
export function buildSurfaceFurGeometry(
  surfaceGeo,
  ligandAtoms = [],
  targetConfig = {},
  {
    budget = resolveArtisticGeometryBudget('balanced'),
    wind = null,
    seed = 42,
    plushMode = false,
    feltMode = false,
  } = {}
) {
  if (!surfaceGeo?.attributes?.position) return null;
  const density = Math.max(0, Math.min(1.5, Number(targetConfig.density ?? 0.92)));
  if (density <= 0.001 || targetConfig.enabled === false) return null;

  const areaData = computeTriangleAreaCdf(surfaceGeo);
  if (!areaData) return null;

  const { cdf, triCount, totalArea } = areaData;
  const strandsPerSqA = plushMode ? 9.5 : feltMode ? 19.5 : 15.2;
  const desiredCount = Math.round(totalArea * strandsPerSqA * density * budget.densityMultiplier);
  const strandCount = Math.max(0, Math.min(budget.maxProteinStrands, desiredCount));
  if (strandCount <= 0) return null;

  const segs = Math.max(
    2,
    Math.min(12, Math.round(Number(targetConfig.segments ?? budget.segmentsPerStrand ?? 6)))
  );
  const baseLength =
    Math.max(0.05, Math.min(2.5, Number(targetConfig.fiberLength ?? targetConfig.length ?? 0.68))) *
    (plushMode ? 1.42 : feltMode ? 0.56 : 1.05);
  const baseThickness =
    Math.max(0.015, Math.min(0.22, Number(targetConfig.thickness ?? 0.068))) *
    (plushMode ? 1.18 : feltMode ? 0.84 : 1.08);
  const curlAmt =
    Math.max(0, Math.min(1, Number(targetConfig.curl ?? 0.44))) *
    (plushMode ? 0.55 : feltMode ? 1.35 : 1.0);
  const bendAmt = Math.max(0, Math.min(1, Number(targetConfig.bend ?? 0.45))) * (feltMode ? 1.35 : 1.0);
  const clumpAmt = Math.max(0, Math.min(1, Number(targetConfig.clumping ?? 0.48)));
  const fuzzRatio = Math.max(0, Math.min(1, Number(targetConfig.fuzziness ?? 0.36)));
  const randomnessAmt = Math.max(0, Math.min(1, Number(targetConfig.randomness ?? 0.35)));
  const surfaceAlign = feltMode
    ? Math.max(0.76, Math.min(1, Number(targetConfig.surfaceAlign ?? 0.22) + 0.58))
    : Math.max(0, Math.min(1, Number(targetConfig.surfaceAlign ?? 0.22)));
  const pocketClearance = Math.max(0, Math.min(8.0, Number(targetConfig.pocketClearance ?? 4.5)));

  const rootRgb = hexToLinearRgb(targetConfig.rootColor, '#04332e');
  const tipRgb = hexToLinearRgb(targetConfig.tipColor, '#22baa7');
  const midRgb = [
    rootRgb[0] * 0.36 + tipRgb[0] * 0.64,
    rootRgb[1] * 0.36 + tipRgb[1] * 0.64,
    rootRgb[2] * 0.36 + tipRgb[2] * 0.64,
  ];

  const posAttr = surfaceGeo.attributes.position;
  const normAttr = surfaceGeo.attributes.normal;
  const colAttr = surfaceGeo.attributes.color;
  const idxAttr = surfaceGeo.index;

  // Precompute ligand bounding box & flat array for ultra-fast decorative pocket-clearance check
  const hasLig = Array.isArray(ligandAtoms) && ligandAtoms.length > 0;
  let ligCoords = null;
  let ligCx = 0;
  let ligCy = 0;
  let ligCz = 0;
  let ligMinX = Infinity;
  let ligMaxX = -Infinity;
  let ligMinY = Infinity;
  let ligMaxY = -Infinity;
  let ligMinZ = Infinity;
  let ligMaxZ = -Infinity;
  if (hasLig) {
    ligCoords = new Float32Array(ligandAtoms.length * 3);
    for (let i = 0; i < ligandAtoms.length; i += 1) {
      const a = ligandAtoms[i];
      const x = Number(a.x) || 0;
      const y = Number(a.y) || 0;
      const z = Number(a.z) || 0;
      ligCoords[i * 3] = x;
      ligCoords[i * 3 + 1] = y;
      ligCoords[i * 3 + 2] = z;
      ligCx += x;
      ligCy += y;
      ligCz += z;
      if (x < ligMinX) ligMinX = x;
      if (x > ligMaxX) ligMaxX = x;
      if (y < ligMinY) ligMinY = y;
      if (y > ligMaxY) ligMaxY = y;
      if (z < ligMinZ) ligMinZ = z;
      if (z > ligMaxZ) ligMaxZ = z;
    }
    ligCx /= ligandAtoms.length;
    ligCy /= ligandAtoms.length;
    ligCz /= ligandAtoms.length;
  }

  // Each strand is a curved, twisting tapered ribbon with (segs + 1) rows x 2 verts
  // plus a single sharp tip vertex = (segs * 2 + 1) vertices and (segs * 2 - 1) triangles.
  const vertsPerStrand = segs * 2 + 1;
  const trisPerStrand = segs * 2 - 1;
  const totalVerts = strandCount * vertsPerStrand;
  const totalIndices = strandCount * trisPerStrand * 3;

  const outPos = new Float32Array(totalVerts * 3);
  const outNorm = new Float32Array(totalVerts * 3);
  const outUv = new Float32Array(totalVerts * 2);
  const outCol = new Float32Array(totalVerts * 3);
  const outIdx = new Uint32Array(totalIndices);

  const windVec = computeWindVector(wind);
  const storeWindBase = Boolean(wind && wind.enabled);
  const windBasePos = storeWindBase ? new Float32Array(totalVerts * 3) : null;
  const windFactor = storeWindBase ? new Float32Array(totalVerts) : null;
  const windPhase = storeWindBase ? new Float32Array(totalVerts) : null;

  const rng = createSeededRng((Number(seed) || 42) * 1013 + (plushMode ? 777 : feltMode ? 331 : 19));
  const clumpCellSize = plushMode ? 2.4 : feltMode ? 0.95 : 1.55;
  const ptX = new Float32Array(segs + 1);
  const ptY = new Float32Array(segs + 1);
  const ptZ = new Float32Array(segs + 1);
  let vCursor = 0;
  let iCursor = 0;

  for (let s = 0; s < strandCount; s += 1) {
    const tIdx = binarySearchCdf(cdf, rng() * totalArea);
    const i0 = idxAttr ? idxAttr.getX(tIdx * 3) : tIdx * 3;
    const i1 = idxAttr ? idxAttr.getX(tIdx * 3 + 1) : tIdx * 3 + 1;
    const i2 = idxAttr ? idxAttr.getX(tIdx * 3 + 2) : tIdx * 3 + 2;

    let r1 = rng();
    let r2 = rng();
    if (r1 + r2 > 1) {
      r1 = 1 - r1;
      r2 = 1 - r2;
    }
    const r0 = 1 - r1 - r2;

    const px = posAttr.getX(i0) * r0 + posAttr.getX(i1) * r1 + posAttr.getX(i2) * r2;
    const py = posAttr.getY(i0) * r0 + posAttr.getY(i1) * r1 + posAttr.getY(i2) * r2;
    const pz = posAttr.getZ(i0) * r0 + posAttr.getZ(i1) * r1 + posAttr.getZ(i2) * r2;

    let nx = normAttr ? normAttr.getX(i0) * r0 + normAttr.getX(i1) * r1 + normAttr.getX(i2) * r2 : 0;
    let ny = normAttr ? normAttr.getY(i0) * r0 + normAttr.getY(i1) * r1 + normAttr.getY(i2) * r2 : 1;
    let nz = normAttr ? normAttr.getZ(i0) * r0 + normAttr.getZ(i1) * r1 + normAttr.getZ(i2) * r2 : 0;
    const nLen = Math.hypot(nx, ny, nz) || 1;
    nx /= nLen;
    ny /= nLen;
    nz /= nLen;

    // Sample surface cavity AO if available for lush crevice shading
    let aoR = 1;
    let aoG = 1;
    let aoB = 1;
    if (colAttr) {
      aoR = colAttr.getX(i0) * r0 + colAttr.getX(i1) * r1 + colAttr.getX(i2) * r2;
      aoG = colAttr.getY(i0) * r0 + colAttr.getY(i1) * r1 + colAttr.getY(i2) * r2;
      aoB = colAttr.getZ(i0) * r0 + colAttr.getZ(i1) * r1 + colAttr.getZ(i2) * r2;
    }

    // Pocket-wall clearance: purely decorative shortening + gentle deflection away from ligand
    let pocketLenScale = 1.0;
    let deflX = 0;
    let deflY = 0;
    let deflZ = 0;
    if (
      ligCoords &&
      pocketClearance > 0.2 &&
      px >= ligMinX - pocketClearance - 0.3 &&
      px <= ligMaxX + pocketClearance + 0.3 &&
      py >= ligMinY - pocketClearance - 0.3 &&
      py <= ligMaxY + pocketClearance + 0.3 &&
      pz >= ligMinZ - pocketClearance - 0.3 &&
      pz <= ligMaxZ + pocketClearance + 0.3
    ) {
      let minD2 = 1e9;
      let nearLx = ligCx;
      let nearLy = ligCy;
      let nearLz = ligCz;
      for (let li = 0; li < ligCoords.length; li += 3) {
        const dx = px - ligCoords[li];
        const dy = py - ligCoords[li + 1];
        const dz = pz - ligCoords[li + 2];
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < minD2) {
          minD2 = d2;
          nearLx = ligCoords[li];
          nearLy = ligCoords[li + 1];
          nearLz = ligCoords[li + 2];
        }
      }
      const clearR2 = pocketClearance * pocketClearance;
      if (minD2 < clearR2) {
        const minD = Math.sqrt(minD2);
        const prox = 1 - smoothstep(Math.min(1.5, pocketClearance * 0.33), pocketClearance, minD);
        pocketLenScale = 1.0 - prox * 0.68;
        // Tangential deflection away from ligand center so cavity stays readable
        let awayX = px - nearLx;
        let awayY = py - nearLy;
        let awayZ = pz - nearLz;
        const dotN = awayX * nx + awayY * ny + awayZ * nz;
        awayX -= dotN * nx;
        awayY -= dotN * ny;
        awayZ -= dotN * nz;
        const aLen = Math.hypot(awayX, awayY, awayZ) || 1;
        deflX = (awayX / aLen) * prox * 0.42;
        deflY = (awayY / aLen) * prox * 0.42;
        deflZ = (awayZ / aLen) * prox * 0.42;
      }
    }

    const isFuzz = rng() < fuzzRatio * 0.72;
    const randSpan = 0.25 + randomnessAmt * 0.85;
    const lenJitter = (1.0 - randSpan * 0.32) + rng() * (randSpan * 0.68);
    const strandLen = baseLength * lenJitter * pocketLenScale * (isFuzz ? 1.36 + rng() * 0.32 : 0.92);
    const strandHalfW = baseThickness * (isFuzz ? 0.44 : 0.78 + rng() * (0.18 + randomnessAmt * 0.32));

    const { tx, ty, tz, bx, by, bz } = buildOrthoFrame(nx, ny, nz);

    // Deterministic object-space tuft clumping via spatial voxel hash
    const cx = Math.floor(px / clumpCellSize);
    const cy = Math.floor(py / clumpCellSize);
    const cz = Math.floor(pz / clumpCellSize);
    const cAngle = hash3i(cx, cy, cz, seed + 13) * Math.PI * 2;
    const cTilt = (0.30 + hash3i(cx, cy, cz, seed + 37) * 0.48) * clumpAmt;
    const clumpX = (tx * Math.cos(cAngle) + bx * Math.sin(cAngle)) * cTilt;
    const clumpY = (ty * Math.cos(cAngle) + by * Math.sin(cAngle)) * cTilt;
    const clumpZ = (tz * Math.cos(cAngle) + bz * Math.sin(cAngle)) * cTilt;

    // Plush mode adds a consistent combed pile direction down-right along surface tangent
    let plushLeanX = 0;
    let plushLeanY = 0;
    let plushLeanZ = 0;
    if (plushMode) {
      const combX = 0.35;
      const combY = -0.82;
      const combZ = 0.20;
      const dC = combX * nx + combY * ny + combZ * nz;
      plushLeanX = (combX - dC * nx) * 0.68;
      plushLeanY = (combY - dC * ny) * 0.68;
      plushLeanZ = (combZ - dC * nz) * 0.68;
    }

    const yaw = rng() * Math.PI * 2;
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    // Lush wool hugs and weaves tangentially across the fleece carpet; surfaceAlign blends normal vs tangent lay-flat
    const alignBoost = 0.55 + surfaceAlign * 1.15;
    const spread = (isFuzz ? (0.36 + rng() * 0.42 * randSpan) : (0.58 + rng() * 0.54 * randSpan)) * alignBoost;
    const curlDirAngle = yaw + (rng() - 0.5) * (1.4 + randomnessAmt * 1.6);
    const curlAxisX = tx * Math.cos(curlDirAngle) + bx * Math.sin(curlDirAngle);
    const curlAxisY = ty * Math.cos(curlDirAngle) + by * Math.sin(curlDirAngle);
    const curlAxisZ = tz * Math.cos(curlDirAngle) + bz * Math.sin(curlDirAngle);
    const curlOrthoX = -tx * Math.sin(curlDirAngle) + bx * Math.cos(curlDirAngle);
    const curlOrthoY = -ty * Math.sin(curlDirAngle) + by * Math.cos(curlDirAngle);
    const curlOrthoZ = -tz * Math.sin(curlDirAngle) + bz * Math.cos(curlDirAngle);

    // Individual strand luminance/hue jitter so OIDN preserves rich individual wool hairs
    const shadeVar = 0.80 + rng() * 0.38;
    const tipWarmLift = isFuzz ? 1.24 : 1.08;
    const strandWindPhase = rng() * Math.PI * 2;

    // Slightly tuck root inside surface (-0.05 Å) so fibers never detach on curved silhouettes
    const rx0 = px - nx * 0.05;
    const ry0 = py - ny * 0.05;
    const rz0 = pz - nz * 0.05;

    const baseV = vCursor;

    // Smooth silky curved strand along `segs` segments (F05 / AR-08: quadratic-onset smooth curl +
    // tangent-orthogonal Frenet ribbon frame eliminates sharp polygonal macro zig-zags & twisted needle kinks)
    for (let k = 0; k <= segs; k += 1) {
      const t = k / segs;
      const t2 = t * t;
      const bend = Math.pow(t, 1.75) * (0.48 + bendAmt * 0.88);
      const normalBase = (isFuzz ? 0.96 : 0.78) * (1.0 - surfaceAlign * (feltMode ? 0.78 : 0.48));
      const normalLift = Math.max(feltMode ? 0.04 : 0.08, normalBase - (isFuzz ? 0.22 : 0.44) * bend);
      const curlWave = Math.sin(t * Math.PI * (0.82 + curlAmt * 0.42)) * curlAmt * 0.28 * strandLen * t2;
      const curlHelix = (1 - Math.cos(t * Math.PI * (0.78 + curlAmt * 0.36))) * curlAmt * 0.18 * strandLen * t2;

      const leanX = (tx * cosY + bx * sinY) * spread + clumpX + deflX + plushLeanX;
      const leanY = (ty * cosY + by * sinY) * spread + clumpY + deflY + plushLeanY;
      const leanZ = (tz * cosY + bz * sinY) * spread + clumpZ + deflZ + plushLeanZ;

      ptX[k] = rx0 + (nx * normalLift + leanX * (0.28 + 0.72 * bend)) * (strandLen * t) + curlAxisX * curlWave + curlOrthoX * curlHelix;
      ptY[k] = ry0 + (ny * normalLift + leanY * (0.28 + 0.72 * bend)) * (strandLen * t) + curlAxisY * curlWave + curlOrthoY * curlHelix;
      ptZ[k] = rz0 + (nz * normalLift + leanZ * (0.28 + 0.72 * bend)) * (strandLen * t) + curlAxisZ * curlWave + curlOrthoZ * curlHelix;
    }

    for (let k = 0; k <= segs; k += 1) {
      const t = k / segs;
      const spx = ptX[k];
      const spy = ptY[k];
      const spz = ptZ[k];

      // Apply wind displacement strictly on non-root vertices
      let wOffX = 0;
      let wOffY = 0;
      let wOffZ = 0;
      const wf = t * t * strandLen;
      if (windVec && t > 0) {
        const wave = Math.sin(
          (px * windVec.dx + py * windVec.dy + pz * windVec.dz) * 0.26 -
            windVec.phaseSec * windVec.speed * 2.6 +
            strandWindPhase * 0.35
        );
        const amp = (0.38 + 0.62 * wave) * windVec.strength * wf * 0.55;
        wOffX = windVec.dx * amp;
        wOffY = windVec.dy * amp;
        wOffZ = windVec.dz * amp;
      }

      // Root-to-tip linear color ramp with soft AO depth at root and luminous fleece tip
      let cr;
      let cg;
      let cb;
      if (t <= 0.5) {
        const u = t * 2;
        cr = rootRgb[0] * (1 - u) + midRgb[0] * u;
        cg = rootRgb[1] * (1 - u) + midRgb[1] * u;
        cb = rootRgb[2] * (1 - u) + midRgb[2] * u;
      } else {
        const u = (t - 0.5) * 2;
        cr = midRgb[0] * (1 - u) + tipRgb[0] * u;
        cg = midRgb[1] * (1 - u) + tipRgb[1] * u;
        cb = midRgb[2] * (1 - u) + tipRgb[2] * u;
      }
      const aoBlend = 0.50 + 0.50 * t;
      const rootDark = 0.80 + 0.20 * Math.pow(t, 0.72);
      const lift = shadeVar * rootDark * (t > 0.72 ? tipWarmLift : 1.0);
      cr = Math.min(1.0, cr * lift * (aoR * (1 - aoBlend) + aoBlend));
      cg = Math.min(1.0, cg * lift * (aoG * (1 - aoBlend) + aoBlend));
      cb = Math.min(1.0, cb * lift * (aoB * (1 - aoBlend) + aoBlend));

      if (k === segs) {
        // Softly tapered tip vertex aligned along final tangent
        const v3 = vCursor * 3;
        const v2 = vCursor * 2;
        outPos[v3] = spx + wOffX;
        outPos[v3 + 1] = spy + wOffY;
        outPos[v3 + 2] = spz + wOffZ;
        if (storeWindBase) {
          windBasePos[v3] = spx;
          windBasePos[v3 + 1] = spy;
          windBasePos[v3 + 2] = spz;
          windFactor[vCursor] = wf;
          windPhase[vCursor] = strandWindPhase;
        }
        outNorm[v3] = nx;
        outNorm[v3 + 1] = ny;
        outNorm[v3 + 2] = nz;
        outUv[v2] = 0.5;
        outUv[v2 + 1] = 1.0;
        outCol[v3] = cr;
        outCol[v3 + 1] = cg;
        outCol[v3 + 2] = cb;
        vCursor += 1;
      } else {
        // True Frenet-orthogonal ribbon width along curve tangent with gentle 35° soft twist
        const kPrev = Math.max(0, k - 1);
        const kNext = Math.min(segs, k + 1);
        let tanX = ptX[kNext] - ptX[kPrev];
        let tanY = ptY[kNext] - ptY[kPrev];
        let tanZ = ptZ[kNext] - ptZ[kPrev];
        const tanL = Math.hypot(tanX, tanY, tanZ) || 1;
        tanX /= tanL;
        tanY /= tanL;
        tanZ /= tanL;

        const twistAngle = yaw + t * 0.62;
        const cTw = Math.cos(twistAngle);
        const sTw = Math.sin(twistAngle);
        const refX = tx * cTw + bx * sTw;
        const refY = ty * cTw + by * sTw;
        const refZ = tz * cTw + bz * sTw;

        // Orthogonalize ribbon width against true curve tangent so bent strands stay silky & kink-free
        let sideX = tanY * refZ - tanZ * refY;
        let sideY = tanZ * refX - tanX * refZ;
        let sideZ = tanX * refY - tanY * refX;
        const sideL = Math.hypot(sideX, sideY, sideZ);
        if (sideL > 1e-4) {
          sideX /= sideL;
          sideY /= sideL;
          sideZ /= sideL;
        } else {
          sideX = refX;
          sideY = refY;
          sideZ = refZ;
        }
        let frontX = sideY * tanZ - sideZ * tanY;
        let frontY = sideZ * tanX - sideX * tanZ;
        let frontZ = sideX * tanY - sideY * tanX;
        const fL = Math.hypot(frontX, frontY, frontZ) || 1;
        frontX /= fL;
        frontY /= fL;
        frontZ /= fL;

        const hw = strandHalfW * Math.cos(t * Math.PI * 0.44);
        for (let side = -1; side <= 1; side += 2) {
          const v3 = vCursor * 3;
          const v2 = vCursor * 2;
          const bxP = spx + sideX * hw * side;
          const byP = spy + sideY * hw * side;
          const bzP = spz + sideZ * hw * side;
          outPos[v3] = bxP + wOffX;
          outPos[v3 + 1] = byP + wOffY;
          outPos[v3 + 2] = bzP + wOffZ;
          if (storeWindBase) {
            windBasePos[v3] = bxP;
            windBasePos[v3 + 1] = byP;
            windBasePos[v3 + 2] = bzP;
            windFactor[vCursor] = wf;
            windPhase[vCursor] = strandWindPhase;
          }
          // Cylindrical-tilted normal for round wool specular + rim catch
          let vnx = frontX * 0.72 + sideX * side * 0.52 + nx * 0.45;
          let vny = frontY * 0.72 + sideY * side * 0.52 + ny * 0.45;
          let vnz = frontZ * 0.72 + sideZ * side * 0.52 + nz * 0.45;
          const vnl = Math.hypot(vnx, vny, vnz) || 1;
          outNorm[v3] = vnx / vnl;
          outNorm[v3 + 1] = vny / vnl;
          outNorm[v3 + 2] = vnz / vnl;
          outUv[v2] = side < 0 ? 0.0 : 1.0;
          outUv[v2 + 1] = t;
          outCol[v3] = cr;
          outCol[v3 + 1] = cg;
          outCol[v3 + 2] = cb;
          vCursor += 1;
        }
      }
    }

    // Indices: (segs - 1) quads + 1 tip triangle
    for (let k = 0; k < segs - 1; k += 1) {
      const a = baseV + k * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      outIdx[iCursor++] = a;
      outIdx[iCursor++] = b;
      outIdx[iCursor++] = c;
      outIdx[iCursor++] = b;
      outIdx[iCursor++] = d;
      outIdx[iCursor++] = c;
    }
    const lastRow = baseV + (segs - 1) * 2;
    const tipV = baseV + segs * 2;
    outIdx[iCursor++] = lastRow;
    outIdx[iCursor++] = lastRow + 1;
    outIdx[iCursor++] = tipV;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(outNorm, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(outUv, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(outCol, 3));
  geo.setIndex(new THREE.BufferAttribute(outIdx, 1));
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  geo.userData = {
    kiteArtisticGeometry: true,
    kiteStrandCount: strandCount,
    kiteSegmentsPerStrand: segs,
    kiteSurfaceAreaApprox: Math.round(totalArea),
    ...(storeWindBase
      ? {
          _windBase: {
            basePos: windBasePos,
            factor: windFactor,
            phase: windPhase,
          },
        }
      : {}),
  };
  return geo;
}

/**
 * Generates dense 3D felted wool fibers around every active ligand atom sphere
 * (merged into ONE BufferGeometry, respecting per-target toggle & scientific/artistic color).
 */
export function buildLigandFeltGeometry(
  ligandAtoms = [],
  bondSegments = [],
  targetConfig = {},
  {
    budget = resolveArtisticGeometryBudget('balanced'),
    wind = null,
    seed = 42,
    atomScale = 0.42,
    terminalHighlightColor = '#f4efe6',
    plushMode = false,
  } = {}
) {
  if (!Array.isArray(ligandAtoms) || ligandAtoms.length === 0) return null;
  const density = Math.max(0, Math.min(1.5, Number(targetConfig.density ?? 0.88)));
  if (density <= 0.001 || targetConfig.enabled === false) return null;

  // Degree count purely for optional visual terminal highlight (no chemical perception)
  const degree = new Uint16Array(ligandAtoms.length);
  for (const seg of bondSegments || []) {
    if (seg.idxA >= 0 && seg.idxA < degree.length) degree[seg.idxA] += 1;
    if (seg.idxB >= 0 && seg.idxB < degree.length) degree[seg.idxB] += 1;
  }

  const rawPerAtom = Math.round((plushMode ? 150 : 250) * density * budget.densityMultiplier);
  const maxPerAtom = Math.max(24, Math.floor(budget.maxLigandAtomStrands / Math.max(1, ligandAtoms.length)));
  const strandsPerAtom = Math.max(0, Math.min(maxPerAtom, rawPerAtom));
  if (strandsPerAtom <= 0) return null;

  const totalStrands = strandsPerAtom * ligandAtoms.length;
  const segs = Math.max(
    2,
    Math.min(12, Math.round(Number(targetConfig.segments ?? Math.min(5, Math.max(3, budget.segmentsPerStrand || 4)))))
  );
  const vertsPerStrand = segs * 2 + 1;
  const trisPerStrand = segs * 2 - 1;

  const outPos = new Float32Array(totalStrands * vertsPerStrand * 3);
  const outNorm = new Float32Array(totalStrands * vertsPerStrand * 3);
  const outUv = new Float32Array(totalStrands * vertsPerStrand * 2);
  const outCol = new Float32Array(totalStrands * vertsPerStrand * 3);
  const outIdx = new Uint32Array(totalStrands * trisPerStrand * 3);

  const baseLength = Math.max(0.05, Math.min(2.0, Number(targetConfig.fiberLength ?? targetConfig.length ?? 0.34))) * (plushMode ? 1.25 : 1.0);
  const baseThickness = Math.max(0.018, Math.min(0.11, Number(targetConfig.thickness ?? 0.044)));
  const curlAmt = Math.max(0, Math.min(1, Number(targetConfig.curl ?? 0.38)));
  const fuzzRatio = Math.max(0, Math.min(1, Number(targetConfig.fuzziness ?? 0.42)));
  const useSciColor = targetConfig.colorSource === 'scientific';

  const artRootRgb = hexToLinearRgb(targetConfig.rootColor, '#d45a34');
  const artTipRgb = hexToLinearRgb(targetConfig.tipColor, '#ffbe9c');
  const termRootRgb = hexToLinearRgb('#cfc7b8', '#cfc7b8');
  const termTipRgb = hexToLinearRgb(terminalHighlightColor, '#f4efe6');

  const windVec = computeWindVector(wind);
  const storeWindBase = Boolean(wind && wind.enabled);
  const windBasePos = storeWindBase ? new Float32Array(totalStrands * vertsPerStrand * 3) : null;
  const windFactor = storeWindBase ? new Float32Array(totalStrands * vertsPerStrand) : null;
  const windPhase = storeWindBase ? new Float32Array(totalStrands * vertsPerStrand) : null;

  const rng = createSeededRng((Number(seed) || 42) * 3571 + 91);
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  let vCursor = 0;
  let iCursor = 0;

  for (let ai = 0; ai < ligandAtoms.length; ai += 1) {
    const atom = ligandAtoms[ai];
    const ax = Number(atom.x) || 0;
    const ay = Number(atom.y) || 0;
    const az = Number(atom.z) || 0;
    const radius = Math.max(0.24, (VDW_RADII[atom.elem] || 1.7) * atomScale);

    // Optional off-white highlight on existing terminal heteroatoms (matches brand aesthetic)
    const isTerminalHet = !useSciColor && degree[ai] === 1 && atom.elem !== 'C';
    let rRgb;
    let tRgb;
    if (useSciColor) {
      const cpk = cpkLinearRgb(atom.elem);
      rRgb = [cpk[0] * 0.65, cpk[1] * 0.65, cpk[2] * 0.65];
      tRgb = [Math.min(1, cpk[0] * 1.15), Math.min(1, cpk[1] * 1.15), Math.min(1, cpk[2] * 1.15)];
    } else if (isTerminalHet) {
      rRgb = termRootRgb;
      tRgb = termTipRgb;
    } else {
      rRgb = artRootRgb;
      tRgb = artTipRgb;
    }

    for (let k = 0; k < strandsPerAtom; k += 1) {
      // Fibonacci sphere distribution with deterministic jitter
      const yBase = 1 - ((k + 0.5) / strandsPerAtom) * 2;
      const rRing = Math.sqrt(Math.max(0, 1 - yBase * yBase));
      const theta = k * goldenAngle + (rng() - 0.5) * 0.55;
      let nx = Math.cos(theta) * rRing;
      let ny = yBase + (rng() - 0.5) * (1.2 / Math.sqrt(strandsPerAtom));
      let nz = Math.sin(theta) * rRing;
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl;
      ny /= nl;
      nz /= nl;

      const px = ax + nx * (radius - 0.03);
      const py = ay + ny * (radius - 0.03);
      const pz = az + nz * (radius - 0.03);

      const { tx, ty, tz, bx, by, bz } = buildOrthoFrame(nx, ny, nz);
      const isFuzz = rng() < fuzzRatio * 0.55;
      const sLen = baseLength * (0.64 + rng() * 0.48) * (isFuzz ? 1.32 : 0.92);
      const sHalfW = baseThickness * (isFuzz ? 0.42 : 0.72);
      const yaw = rng() * Math.PI * 2;
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const leanMag = isFuzz ? 0.62 : 0.96; // Soft needle-felted wool hugs the bead contour closely
      const curlAxisX = tx * cosY + bx * sinY;
      const curlAxisY = ty * cosY + by * sinY;
      const curlAxisZ = tz * cosY + bz * sinY;
      const curlOrthoX = -tx * sinY + bx * cosY;
      const curlOrthoY = -ty * sinY + by * cosY;
      const curlOrthoZ = -tz * sinY + bz * cosY;
      const shadeVar = 0.88 + rng() * 0.24;
      const strandWindPhase = rng() * Math.PI * 2;

      const baseV = vCursor;
      for (let s = 0; s <= segs; s += 1) {
        const t = s / segs;
        const bend = t * t;
        const nLift = isFuzz ? (0.86 - 0.34 * bend) : (0.52 - 0.36 * bend);
        const curlOff = Math.sin(t * Math.PI * 1.45) * curlAmt * 0.42 * sLen * t;
        const curlSide = (1 - Math.cos(t * Math.PI * 1.2)) * curlAmt * 0.24 * sLen * t;
        const spx = px + (nx * nLift + curlAxisX * leanMag * (0.35 + 0.65 * bend)) * (sLen * t) + curlAxisX * curlOff + curlOrthoX * curlSide;
        const spy = py + (ny * nLift + curlAxisY * leanMag * (0.35 + 0.65 * bend)) * (sLen * t) + curlAxisY * curlOff + curlOrthoY * curlSide;
        const spz = pz + (nz * nLift + curlAxisZ * leanMag * (0.35 + 0.65 * bend)) * (sLen * t) + curlAxisZ * curlOff + curlOrthoZ * curlSide;

        let wOffX = 0;
        let wOffY = 0;
        let wOffZ = 0;
        const wf = t * t * sLen;
        if (windVec && t > 0) {
          const wave = Math.sin(
            (px * windVec.dx + py * windVec.dy + pz * windVec.dz) * 0.30 -
              windVec.phaseSec * windVec.speed * 2.6 +
              strandWindPhase * 0.35
          );
          const amp = (0.38 + 0.62 * wave) * windVec.strength * wf * 0.45;
          wOffX = windVec.dx * amp;
          wOffY = windVec.dy * amp;
          wOffZ = windVec.dz * amp;
        }

        const cr = Math.min(1, (rRgb[0] * (1 - t) + tRgb[0] * t) * shadeVar);
        const cg = Math.min(1, (rRgb[1] * (1 - t) + tRgb[1] * t) * shadeVar);
        const cb = Math.min(1, (rRgb[2] * (1 - t) + tRgb[2] * t) * shadeVar);

        if (s === segs) {
          const v3 = vCursor * 3;
          const v2 = vCursor * 2;
          outPos[v3] = spx + wOffX;
          outPos[v3 + 1] = spy + wOffY;
          outPos[v3 + 2] = spz + wOffZ;
          if (storeWindBase) {
            windBasePos[v3] = spx;
            windBasePos[v3 + 1] = spy;
            windBasePos[v3 + 2] = spz;
            windFactor[vCursor] = wf;
            windPhase[vCursor] = strandWindPhase;
          }
          outNorm[v3] = nx;
          outNorm[v3 + 1] = ny;
          outNorm[v3 + 2] = nz;
          outUv[v2] = 0.5;
          outUv[v2 + 1] = 1.0;
          outCol[v3] = cr;
          outCol[v3 + 1] = cg;
          outCol[v3 + 2] = cb;
          vCursor += 1;
        } else {
          const tw = yaw + t * 1.15;
          const sideX = tx * Math.cos(tw) + bx * Math.sin(tw);
          const sideY = ty * Math.cos(tw) + by * Math.sin(tw);
          const sideZ = tz * Math.cos(tw) + bz * Math.sin(tw);
          const hw = sHalfW * (1 - 0.62 * t);
          for (let side = -1; side <= 1; side += 2) {
            const v3 = vCursor * 3;
            const v2 = vCursor * 2;
            const bxP = spx + sideX * hw * side;
            const byP = spy + sideY * hw * side;
            const bzP = spz + sideZ * hw * side;
            outPos[v3] = bxP + wOffX;
            outPos[v3 + 1] = byP + wOffY;
            outPos[v3 + 2] = bzP + wOffZ;
            if (storeWindBase) {
              windBasePos[v3] = bxP;
              windBasePos[v3 + 1] = byP;
              windBasePos[v3 + 2] = bzP;
              windFactor[vCursor] = wf;
              windPhase[vCursor] = strandWindPhase;
            }
            let vnx = nx * 0.78 + sideX * side * 0.45;
            let vny = ny * 0.78 + sideY * side * 0.45;
            let vnz = nz * 0.78 + sideZ * side * 0.45;
            const vnl = Math.hypot(vnx, vny, vnz) || 1;
            outNorm[v3] = vnx / vnl;
            outNorm[v3 + 1] = vny / vnl;
            outNorm[v3 + 2] = vnz / vnl;
            outUv[v2] = side < 0 ? 0.0 : 1.0;
            outUv[v2 + 1] = t;
            outCol[v3] = cr;
            outCol[v3 + 1] = cg;
            outCol[v3 + 2] = cb;
            vCursor += 1;
          }
        }
      }

      for (let sk = 0; sk < segs - 1; sk += 1) {
        const a = baseV + sk * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        outIdx[iCursor++] = a;
        outIdx[iCursor++] = b;
        outIdx[iCursor++] = c;
        outIdx[iCursor++] = b;
        outIdx[iCursor++] = d;
        outIdx[iCursor++] = c;
      }
      const lastRow = baseV + (segs - 1) * 2;
      const tipV = baseV + segs * 2;
      outIdx[iCursor++] = lastRow;
      outIdx[iCursor++] = lastRow + 1;
      outIdx[iCursor++] = tipV;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(outNorm, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(outUv, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(outCol, 3));
  geo.setIndex(new THREE.BufferAttribute(outIdx, 1));
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  geo.userData = {
    kiteArtisticGeometry: true,
    kiteStrandCount: totalStrands,
    kiteSegmentsPerStrand: segs,
    ...(storeWindBase
      ? {
          _windBase: {
            basePos: windBasePos,
            factor: windFactor,
            phase: windPhase,
          },
        }
      : {}),
  };
  return geo;
}

/**
 * Generates continuous atom-to-atom multi-strand twisted braided yarn tubes from pre-merge
 * canonical `bondSegments` (ZERO midpoint cut/restart, preserves double/triple bond offsets,
 * reduces twist smoothly on short bonds, tucks cleanly into felted atom spheres).
 */
export function buildBraidedYarnBondsGeometry(
  bondSegments = [],
  atoms = [],
  targetConfig = {},
  {
    budget = resolveArtisticGeometryBudget('balanced'),
    seed = 42,
    atomScale = 0.42,
  } = {}
) {
  if (!Array.isArray(bondSegments) || bondSegments.length === 0) return null;
  if (targetConfig.enabled === false) return null;

  const yarnTwist = Math.max(0, Math.min(4.0, Number(targetConfig.yarnTwist ?? 1.4)));
  const twistDir = Number(targetConfig.yarnTwistDir) < 0 ? -1 : 1;
  const yarnBraided = targetConfig.yarnBraided !== false;
  const maxStrandsAllowed = Math.max(budget.maxYarnStrandsPerBond || 3, targetConfig.freestyle ? 12 : 3);
  const desiredStrands = Math.min(
    maxStrandsAllowed,
    Math.max(1, Math.round(Number(targetConfig.yarnStrands ?? 3)))
  );
  const plyRadiusBase = Math.max(0.02, Math.min(0.20, Number(targetConfig.thickness ?? 0.088)));
  const radialSegs = Math.max(5, budget.yarnRadialSegments || 6);
  const stepsPerA = Math.max(6, budget.yarnTubularStepsPerAngstrom || 10);
  const cpkBlend =
    targetConfig.cpkBlend != null && Number.isFinite(Number(targetConfig.cpkBlend))
      ? Math.max(0, Math.min(1, Number(targetConfig.cpkBlend)))
      : targetConfig.colorSource === 'scientific'
        ? 1.0
        : 0.0;
  const useSciColor = cpkBlend > 0.001;

  const colA = hexToLinearRgb(targetConfig.rootColor, '#ff8a5b');
  const colB = hexToLinearRgb(targetConfig.tipColor, '#ffb896');
  const rng = createSeededRng((Number(seed) || 42) * 5381 + 31);

  const positions = [];
  const normals = [];
  const uvs = [];
  const colors = [];
  const indices = [];

  for (let bi = 0; bi < bondSegments.length; bi += 1) {
    const seg = bondSegments[bi];
    const p1 = seg.p1;
    const p2 = seg.p2;
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const dz = p2.z - p1.z;
    const len = Math.hypot(dx, dy, dz);
    if (!Number.isFinite(len) || len < 0.35) continue;

    const ax = dx / len;
    const ay = dy / len;
    const az = dz / len;
    const { tx: u1x, ty: u1y, tz: u1z, bx: u2x, by: u2y, bz: u2z } = buildOrthoFrame(ax, ay, az);

    // Determine multi-bond parallel tracks preserving double/triple bond identity cleanly
    const order = seg.order === 3 ? 3 : seg.order === 2 ? 2 : 1;
    const trackOffsets =
      order === 3 ? [-0.115, 0, 0.115] : order === 2 ? [-0.088, 0.088] : [0];
    const strandsPerTrack = order > 1 ? Math.min(2, desiredStrands) : desiredStrands;
    const plyRadius = plyRadiusBase * (order === 3 ? 0.68 : order === 2 ? 0.80 : desiredStrands > 4 ? 0.72 : 1.0);
    const orbitRadius =
      strandsPerTrack <= 1
        ? 0.0
        : plyRadius * (strandsPerTrack >= 4 ? 1.15 : strandsPerTrack === 3 ? 0.94 : 0.82);

    // Smoothly damp twist on short bonds so helical plies never kink
    const shortBondDamp = smoothstep(0.60, 1.45, len) * 0.65 + 0.35;
    const totalTwistRad = (yarnBraided ? Math.max(0.0, len * yarnTwist * shortBondDamp) * Math.PI * 2 : 0.0) * twistDir;
    const steps = Math.max(8, Math.min(44, Math.round(len * stepsPerA)));

    // Atom radii for clean socket entry into felted atom balls
    const atomA = atoms[seg.idxA];
    const atomB = atoms[seg.idxB];
    const rA = atomA ? Math.max(0.24, (VDW_RADII[atomA.elem] || 1.7) * atomScale) : 0.55;
    const rB = atomB ? Math.max(0.24, (VDW_RADII[atomB.elem] || 1.7) * atomScale) : 0.55;
    const cpkA = useSciColor ? cpkLinearRgb(seg.elemA) : null;
    const cpkB = useSciColor ? cpkLinearRgb(seg.elemB) : null;
    const bondPhase = rng() * Math.PI * 2;

    for (let ti = 0; ti < trackOffsets.length; ti += 1) {
      const off = trackOffsets[ti];
      const offX = u1x * off;
      const offY = u1y * off;
      const offZ = u1z * off;

      for (let si = 0; si < strandsPerTrack; si += 1) {
        const strandPhase = bondPhase + (si / strandsPerTrack) * Math.PI * 2;
        const plyShade = si === 0 ? 1.06 : si === 1 ? 0.90 : 0.98;
        const plyMix = si / Math.max(1, strandsPerTrack - 1);
        const baseR = colA[0] * (1 - plyMix) + colB[0] * plyMix;
        const baseG = colA[1] * (1 - plyMix) + colB[1] * plyMix;
        const baseB = colA[2] * (1 - plyMix) + colB[2] * plyMix;

        const ringStride = radialSegs + 1;
        const startVert = positions.length / 3;

        for (let k = 0; k <= steps; k += 1) {
          const t = k / steps;
          const distFromA = t * len;
          const distFromB = (1 - t) * len;
          // Socket taper neatly tucks the yarn ends inside the felted atom balls
          const endTaper =
            Math.min(1, smoothstep(0.0, rA * 0.62, distFromA)) *
            Math.min(1, smoothstep(0.0, rB * 0.62, distFromB));
          const effOrbit = orbitRadius * (0.34 + 0.66 * endTaper);
          const effPlyR = plyRadius * (0.64 + 0.36 * endTaper);

          const ang = strandPhase + t * totalTwistRad;
          const ca = Math.cos(ang);
          const sa = Math.sin(ang);

          const cx = p1.x + dx * t + offX + (u1x * ca + u2x * sa) * effOrbit;
          const cy = p1.y + dy * t + offY + (u1y * ca + u2y * sa) * effOrbit;
          const cz = p1.z + dz * t + offZ + (u1z * ca + u2z * sa) * effOrbit;

          // Tangent along the helix so cross-section stays circular
          const dAngDt = totalTwistRad;
          let htx = dx + (-u1x * sa + u2x * ca) * effOrbit * dAngDt;
          let hty = dy + (-u1y * sa + u2y * ca) * effOrbit * dAngDt;
          let htz = dz + (-u1z * sa + u2z * ca) * effOrbit * dAngDt;
          const htLen = Math.hypot(htx, hty, htz) || 1;
          htx /= htLen;
          hty /= htLen;
          htz /= htLen;

          // Radial outward vector from bond center orthogonalized to helix tangent
          let radX = u1x * ca + u2x * sa;
          let radY = u1y * ca + u2y * sa;
          let radZ = u1z * ca + u2z * sa;
          const dotH = radX * htx + radY * hty + radZ * htz;
          radX -= dotH * htx;
          radY -= dotH * hty;
          radZ -= dotH * htz;
          const rLen = Math.hypot(radX, radY, radZ) || 1;
          radX /= rLen;
          radY /= rLen;
          radZ /= rLen;

          const binX = hty * radZ - htz * radY;
          const binY = htz * radX - htx * radZ;
          const binZ = htx * radY - hty * radX;

          // Continuous color along the bond (zero midpoint seam, smooth CPK blend!)
          let cr = baseR * plyShade;
          let cg = baseG * plyShade;
          let cb = baseB * plyShade;
          if (useSciColor && cpkA && cpkB) {
            const blend = smoothstep(0.32, 0.68, t);
            const cpkR = (cpkA[0] * (1 - blend) + cpkB[0] * blend) * plyShade;
            const cpkG = (cpkA[1] * (1 - blend) + cpkB[1] * blend) * plyShade;
            const cpkBVal = (cpkA[2] * (1 - blend) + cpkB[2] * blend) * plyShade;
            cr = cr * (1 - cpkBlend) + cpkR * cpkBlend;
            cg = cg * (1 - cpkBlend) + cpkG * cpkBlend;
            cb = cb * (1 - cpkBlend) + cpkBVal * cpkBlend;
          }
          // Subtle shadow where ply tucks into central twist groove
          for (let j = 0; j <= radialSegs; j += 1) {
            const phi = (j / radialSegs) * Math.PI * 2;
            const cPhi = Math.cos(phi);
            const sPhi = Math.sin(phi);
            const nx = radX * cPhi + binX * sPhi;
            const ny = radY * cPhi + binY * sPhi;
            const nz = radZ * cPhi + binZ * sPhi;
            positions.push(cx + nx * effPlyR, cy + ny * effPlyR, cz + nz * effPlyR);
            normals.push(nx, ny, nz);
            uvs.push(t * len * 1.8, j / radialSegs);
            // Groove crevice darkening on inner face (cPhi < 0) makes braid ridges pop crisply
            const grooveShade = 0.56 + 0.44 * (0.5 + 0.5 * cPhi);
            colors.push(
              Math.min(1, cr * grooveShade),
              Math.min(1, cg * grooveShade),
              Math.min(1, cb * grooveShade)
            );
          }
        }

        // Outward-facing CCW winding: (d - a) x (b - a) = (+bin) x (+ht) = +rad
        for (let k = 0; k < steps; k += 1) {
          for (let j = 0; j < radialSegs; j += 1) {
            const a = startVert + k * ringStride + j;
            const b = startVert + (k + 1) * ringStride + j;
            const c = startVert + (k + 1) * ringStride + (j + 1);
            const d = startVert + k * ringStride + (j + 1);
            indices.push(a, d, b, b, d, c);
          }
        }
      }
    }
  }

  if (positions.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  geo.userData = {
    kiteArtisticGeometry: true,
    kiteBondCount: bondSegments.length,
  };
  return geo;
}

/**
 * Fast in-place wind phase update on decorative fur BufferGeometries (zero topology rebuild!).
 */
export function applyWindPhaseToGeometry(geometry, wind) {
  const wb = geometry?.userData?._windBase;
  const posAttr = geometry?.attributes?.position;
  if (!wb || !posAttr) return false;
  const windVec = computeWindVector(wind);
  const out = posAttr.array;
  const base = wb.basePos;
  const fac = wb.factor;
  const ph = wb.phase;
  const count = posAttr.count;
  if (!windVec) {
    out.set(base);
    posAttr.needsUpdate = true;
    return true;
  }
  for (let i = 0; i < count; i += 1) {
    const i3 = i * 3;
    const wf = fac[i];
    if (wf <= 0) {
      out[i3] = base[i3];
      out[i3 + 1] = base[i3 + 1];
      out[i3 + 2] = base[i3 + 2];
      continue;
    }
    const bx = base[i3];
    const by = base[i3 + 1];
    const bz = base[i3 + 2];
    const wave = Math.sin(
      (bx * windVec.dx + by * windVec.dy + bz * windVec.dz) * 0.26 -
        windVec.phaseSec * windVec.speed * 2.6 +
        ph[i] * 0.35
    );
    const amp = (0.38 + 0.62 * wave) * windVec.strength * wf * 0.55;
    out[i3] = bx + windVec.dx * amp;
    out[i3 + 1] = by + windVec.dy * amp;
    out[i3 + 2] = bz + windVec.dz * amp;
  }
  posAttr.needsUpdate = true;
  geometry.computeBoundingSphere();
  return true;
}

// ---------------------------------------------------------------------------
// Object-space procedural & 3D mesh generators for remaining 11 Artistic styles
// (Implemented cleanly so every one of the 12 styles has unmistakable 3D/material identity)
// ---------------------------------------------------------------------------

/**
 * 3D object-space wood-grain vertex color baking (rotation-invariant walnut concentric rings
 * showing carved cross-section rings inside the pocket cavity).
 */
export function buildCarvedWoodSurfaceGeometry(surfaceGeo, targetConfig, { grainScale = 1.15, seed = 42 } = {}) {
  if (!surfaceGeo?.attributes?.position) return null;
  const geo = surfaceGeo.clone();
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const oldCol = geo.attributes.color;
  const n = pos.count;
  const cols = new Float32Array(n * 3);

  const darkRgb = hexToLinearRgb(targetConfig.rootColor, '#3f2210');
  const lightRgb = hexToLinearRgb(targetConfig.tipColor, '#b57b4a');
  const midRgb = [
    darkRgb[0] * 0.45 + lightRgb[0] * 0.55,
    darkRgb[1] * 0.45 + lightRgb[1] * 0.55,
    darkRgb[2] * 0.45 + lightRgb[2] * 0.55,
  ];
  const sc = Math.max(0.35, Math.min(3.0, Number(grainScale) || 1.15));
  const phase = ((Number(seed) || 42) % 97) * 0.37;

  for (let i = 0; i < n; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    // Concentric cylindrical log rings aligned with diagonal grain axis + organic warp
    const gx = x * 0.88 + z * 0.47;
    const gy = y * 0.94 - x * 0.34;
    const gz = -x * 0.47 + z * 0.88;
    const warp =
      Math.sin(gy * 0.14 * sc + phase) * 1.45 +
      Math.cos(gx * 0.19 * sc - gz * 0.16 * sc + phase) * 0.95 +
      Math.sin((gx + gy + gz) * 0.42 * sc) * 0.32;
    const radial = Math.hypot(gx + warp * 0.65, gz - warp * 0.48) * 0.62 * sc + warp * 0.25;
    const ringFrac = radial - Math.floor(radial);
    const ringBand = Math.pow(Math.sin(ringFrac * Math.PI), 0.65);
    const poreGrain = 0.5 + 0.5 * Math.sin(gy * 2.8 * sc + Math.sin(gx * 1.9) * 1.4);
    // Cross-section end-grain darkening when surface normal aligns with the log axis
    const endGrain = norm ? Math.abs(norm.getY(i) * 0.94 - norm.getX(i) * 0.34) : 0;
    const t = Math.max(0, Math.min(1, ringBand * 0.78 + poreGrain * 0.16 - endGrain * 0.14));

    const aoR = oldCol ? oldCol.getX(i) : 1;
    const aoG = oldCol ? oldCol.getY(i) : 1;
    const aoB = oldCol ? oldCol.getZ(i) : 1;
    const i3 = i * 3;
    const r = (t < 0.5 ? darkRgb[0] * (1 - t * 2) + midRgb[0] * (t * 2) : midRgb[0] * (1 - (t - 0.5) * 2) + lightRgb[0] * ((t - 0.5) * 2));
    const g = (t < 0.5 ? darkRgb[1] * (1 - t * 2) + midRgb[1] * (t * 2) : midRgb[1] * (1 - (t - 0.5) * 2) + lightRgb[1] * ((t - 0.5) * 2));
    const b = (t < 0.5 ? darkRgb[2] * (1 - t * 2) + midRgb[2] * (t * 2) : midRgb[2] * (1 - (t - 0.5) * 2) + lightRgb[2] * ((t - 0.5) * 2));
    cols[i3] = Math.min(1, r * (0.55 + 0.45 * aoR));
    cols[i3 + 1] = Math.min(1, g * (0.55 + 0.45 * aoG));
    cols[i3 + 2] = Math.min(1, b * (0.55 + 0.45 * aoB));
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  geo.userData = { kiteArtisticGeometry: true };
  return geo;
}

/**
 * Builds faceted 3D Origami paper surface (quantized spatial crease planes + crisp flat normals
 * + subtle matte paper grain vertex tint so fold shadows pop sharply).
 */
export function buildOrigamiSurfaceGeometry(
  surfaceGeo,
  targetConfig,
  { foldScale = 1.0, seed = 42, objectSpace = true, modelMatrix = null } = {}
) {
  if (!surfaceGeo?.attributes?.position) return null;
  const nonIdx = surfaceGeo.index ? surfaceGeo.toNonIndexed() : surfaceGeo.clone();
  const pos = nonIdx.attributes.position;
  const n = pos.count;
  const cell = Math.max(0.55, Math.min(2.6, 1.35 * (Number(foldScale) || 1.0)));
  const paperBase = hexToLinearRgb(targetConfig.tipColor, '#f6f1e6');
  const creaseTone = hexToLinearRgb(targetConfig.rootColor, '#d5cbb9');
  const cols = new Float32Array(n * 3);
  const useWorldMat = objectSpace === false && modelMatrix?.elements?.length === 16;
  const matElems = useWorldMat ? modelMatrix.elements : null;
  const invMat = useWorldMat ? modelMatrix.clone().invert().elements : null;

  // Quantize vertices onto discrete paper-fold facets deterministically (object-space default, or world-space when objectSpace=false)
  for (let i = 0; i < n; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    let sx = x;
    let sy = y;
    let sz = z;
    if (matElems) {
      sx = matElems[0] * x + matElems[4] * y + matElems[8] * z + matElems[12];
      sy = matElems[1] * x + matElems[5] * y + matElems[9] * z + matElems[13];
      sz = matElems[2] * x + matElems[6] * y + matElems[10] * z + matElems[14];
    }
    const qx = Math.round(sx / cell) * cell;
    const qy = Math.round(sy / cell) * cell;
    const qz = Math.round(sz / cell) * cell;
    // Blend 66% toward quantized plane vertices so protein silhouette & cavity remain recognizable while creating crisp paper facets
    const jx = (hash3i(Math.round(qx * 2), Math.round(qy * 2), Math.round(qz * 2), seed + 5) - 0.5) * cell * 0.22;
    const jy = (hash3i(Math.round(qx * 2), Math.round(qy * 2), Math.round(qz * 2), seed + 17) - 0.5) * cell * 0.22;
    const jz = (hash3i(Math.round(qx * 2), Math.round(qy * 2), Math.round(qz * 2), seed + 31) - 0.5) * cell * 0.22;
    const wxOut = sx * 0.34 + (qx + jx) * 0.66;
    const wyOut = sy * 0.34 + (qy + jy) * 0.66;
    const wzOut = sz * 0.34 + (qz + jz) * 0.66;
    if (invMat) {
      pos.setXYZ(
        i,
        invMat[0] * wxOut + invMat[4] * wyOut + invMat[8] * wzOut + invMat[12],
        invMat[1] * wxOut + invMat[5] * wyOut + invMat[9] * wzOut + invMat[13],
        invMat[2] * wxOut + invMat[6] * wyOut + invMat[10] * wzOut + invMat[14]
      );
    } else {
      pos.setXYZ(i, wxOut, wyOut, wzOut);
    }
  }
  pos.needsUpdate = true;
  nonIdx.computeVertexNormals();
  const nrm = nonIdx.attributes.normal;
  for (let t = 0; t < n; t += 3) {
    const nx = nrm.getX(t);
    const ny = nrm.getY(t);
    const nz = nrm.getZ(t);
    const facetTone = 0.78 + 0.22 * (0.5 + 0.5 * (nx * 0.45 + ny * 0.72 + nz * 0.52));
    const mix = 0.25 + 0.75 * facetTone;
    const r = creaseTone[0] * (1 - mix) + paperBase[0] * mix;
    const g = creaseTone[1] * (1 - mix) + paperBase[1] * mix;
    const b = creaseTone[2] * (1 - mix) + paperBase[2] * mix;
    for (let k = 0; k < 3; k += 1) {
      const o = (t + k) * 3;
      cols[o] = r;
      cols[o + 1] = g;
      cols[o + 2] = b;
    }
  }
  nonIdx.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  nonIdx.computeBoundingBox();
  nonIdx.computeBoundingSphere();
  nonIdx.userData = { kiteArtisticGeometry: true };
  return nonIdx;
}

/**
 * Builds folded polygonal origami ligand atoms (low-poly faceted octahedra/icosahedra)
 * and crisp flat folded paper ribbon bonds.
 */
export function buildOrigamiLigandGeometries(ligandAtoms = [], bondSegments = [], { foldScale = 1.0, atomScale = 0.44, seed = 42, useSciColor = false } = {}) {
  const atomPos = [];
  const atomNorm = [];
  const atomUv = [];
  const atomCol = [];
  const palette = ['#e86842', '#18a595', '#f4b63d', '#3b82f6', '#e11d48'];
  const rng = createSeededRng((Number(seed) || 42) * 919);

  for (let i = 0; i < ligandAtoms.length; i += 1) {
    const a = ligandAtoms[i];
    const r = Math.max(0.26, (VDW_RADII[a.elem] || 1.7) * atomScale * (0.85 + 0.15 * foldScale));
    const base = new THREE.OctahedronGeometry(r, 0).toNonIndexed();
    const rot = new THREE.Euler(rng() * Math.PI, rng() * Math.PI, rng() * Math.PI);
    base.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(rot));
    base.translate(a.x, a.y, a.z);
    base.computeVertexNormals();
    const p = base.attributes.position;
    const nm = base.attributes.normal;
    const rgb = useSciColor ? cpkLinearRgb(a.elem) : hexToLinearRgb(palette[i % palette.length]);
    for (let k = 0; k < p.count; k += 1) {
      atomPos.push(p.getX(k), p.getY(k), p.getZ(k));
      atomNorm.push(nm.getX(k), nm.getY(k), nm.getZ(k));
      atomUv.push(0.5, 0.5);
      const lift = 0.84 + 0.24 * (0.5 + 0.5 * nm.getY(k));
      atomCol.push(Math.min(1, rgb[0] * lift), Math.min(1, rgb[1] * lift), Math.min(1, rgb[2] * lift));
    }
    base.dispose();
  }

  let atomsGeo = null;
  if (atomPos.length > 0) {
    atomsGeo = new THREE.BufferGeometry();
    atomsGeo.setAttribute('position', new THREE.Float32BufferAttribute(atomPos, 3));
    atomsGeo.setAttribute('normal', new THREE.Float32BufferAttribute(atomNorm, 3));
    atomsGeo.setAttribute('uv', new THREE.Float32BufferAttribute(atomUv, 2));
    atomsGeo.setAttribute('color', new THREE.Float32BufferAttribute(atomCol, 3));
    atomsGeo.computeBoundingBox();
    atomsGeo.computeBoundingSphere();
    atomsGeo.userData = { kiteArtisticGeometry: true };
  }

  // Flat V-creased folded paper ribbon bonds
  const bPos = [];
  const bNorm = [];
  const bUv = [];
  const bCol = [];
  const ribRgb = hexToLinearRgb('#18a595');
  const ribRgb2 = hexToLinearRgb('#f4b63d');

  for (let bi = 0; bi < (bondSegments || []).length; bi += 1) {
    const seg = bondSegments[bi];
    const dir = new THREE.Vector3().subVectors(seg.p2, seg.p1);
    const len = dir.length();
    if (len < 0.35) continue;
    dir.divideScalar(len);
    const { tx, ty, tz, bx, by, bz } = buildOrthoFrame(dir.x, dir.y, dir.z);
    const hw = 0.165;
    const ridge = 0.065;
    const rgb = useSciColor ? cpkLinearRgb(seg.elemA) : (bi % 2 === 0 ? ribRgb : ribRgb2);

    const pushFace = (v0, v1, v2, shade) => {
      const e1x = v1[0] - v0[0], e1y = v1[1] - v0[1], e1z = v1[2] - v0[2];
      const e2x = v2[0] - v0[0], e2y = v2[1] - v0[1], e2z = v2[2] - v0[2];
      let nx = e1y * e2z - e1z * e2y;
      let ny = e1z * e2x - e1x * e2z;
      let nz = e1x * e2y - e1y * e2x;
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl; ny /= nl; nz /= nl;
      for (const v of [v0, v1, v2]) {
        bPos.push(v[0], v[1], v[2]);
        bNorm.push(nx, ny, nz);
        bUv.push(0.5, 0.5);
        bCol.push(Math.min(1, rgb[0] * shade), Math.min(1, rgb[1] * shade), Math.min(1, rgb[2] * shade));
      }
    };

    const aL = [seg.p1.x - tx * hw, seg.p1.y - ty * hw, seg.p1.z - tz * hw];
    const aC = [seg.p1.x + bx * ridge, seg.p1.y + by * ridge, seg.p1.z + bz * ridge];
    const aR = [seg.p1.x + tx * hw, seg.p1.y + ty * hw, seg.p1.z + tz * hw];
    const bL = [seg.p2.x - tx * hw, seg.p2.y - ty * hw, seg.p2.z - tz * hw];
    const bC = [seg.p2.x + bx * ridge, seg.p2.y + by * ridge, seg.p2.z + bz * ridge];
    const bR = [seg.p2.x + tx * hw, seg.p2.y + ty * hw, seg.p2.z + bz * hw];
    // V-creased folded paper strip (2 crisp angled wings)
    pushFace(aL, bL, bC, 0.90);
    pushFace(aL, bC, aC, 0.90);
    pushFace(aC, bC, bR, 1.08);
    pushFace(aC, bR, aR, 1.08);
  }

  let bondsGeo = null;
  if (bPos.length > 0) {
    bondsGeo = new THREE.BufferGeometry();
    bondsGeo.setAttribute('position', new THREE.Float32BufferAttribute(bPos, 3));
    bondsGeo.setAttribute('normal', new THREE.Float32BufferAttribute(bNorm, 3));
    bondsGeo.setAttribute('uv', new THREE.Float32BufferAttribute(bUv, 2));
    bondsGeo.setAttribute('color', new THREE.Float32BufferAttribute(bCol, 3));
    bondsGeo.computeBoundingBox();
    bondsGeo.computeBoundingSphere();
    bondsGeo.userData = { kiteArtisticGeometry: true };
  }
  return { atomsGeo, bondsGeo };
}

/**
 * Builds faceted 3D amethyst crystal prism clusters outside the binding cavity (`08 · Crystal Cave`)
 * OR frosted rime ice crystal patches (`02 · Frozen`) OR multi-density 3D moss tufts (`06 · Living Moss`)
 * OR stitched fabric panel seam ribs (`10 · Plush`) OR glowing magma fissure veins (`11 · Lava`).
 */
export function buildSurfaceProtrusionGeometry(
  surfaceGeo,
  ligandAtoms = [],
  effectKind,
  {
    paramValue = 0.75,
    budget = resolveArtisticGeometryBudget('balanced'),
    seed = 42,
    rootColor = '#2c1159',
    tipColor = '#c4a1ff',
  } = {}
) {
  if (!surfaceGeo?.attributes?.position) return null;
  const areaData = computeTriangleAreaCdf(surfaceGeo);
  if (!areaData) return null;
  const { cdf, totalArea } = areaData;
  const posAttr = surfaceGeo.attributes.position;
  const normAttr = surfaceGeo.attributes.normal;
  const idxAttr = surfaceGeo.index;
  const rng = createSeededRng((Number(seed) || 42) * 7919 + effectKind.length * 37);

  const hasLig = Array.isArray(ligandAtoms) && ligandAtoms.length > 0;
  const nearLigand = (x, y, z, minClear) => {
    if (!hasLig) return false;
    const c2 = minClear * minClear;
    for (let i = 0; i < ligandAtoms.length; i += 1) {
      const a = ligandAtoms[i];
      const dx = x - a.x;
      const dy = y - a.y;
      const dz = z - a.z;
      if (dx * dx + dy * dy + dz * dz < c2) return true;
    }
    return false;
  };

  const parseNumericParam = (val, fallback) => {
    if (val === null || val === undefined || val === '') return fallback;
    const n = Number(val);
    return Number.isFinite(n) ? n : fallback;
  };

  if (effectKind === 'crystal-cave') {
    const rawScale = parseNumericParam(paramValue, 0.95);
    if (rawScale <= 0.001) return null;
    const scale = Math.max(0.15, Math.min(2.0, rawScale));
    const clusterCount = Math.max(36, Math.min(360, Math.round(totalArea * 0.062 * budget.detailMultiplier)));
    const rRgb = hexToLinearRgb(rootColor, '#2c1159');
    const tRgb = hexToLinearRgb(tipColor, '#d8b4fe');
    const positions = [];
    const normals = [];
    const uvs = [];
    const colors = [];
    const indices = [];

    const sides = 6; // Hexagonal quartz/amethyst crystal prism
    for (let c = 0; c < clusterCount; c += 1) {
      const tIdx = binarySearchCdf(cdf, rng() * totalArea);
      const i0 = idxAttr ? idxAttr.getX(tIdx * 3) : tIdx * 3;
      const i1 = idxAttr ? idxAttr.getX(tIdx * 3 + 1) : tIdx * 3 + 1;
      const i2 = idxAttr ? idxAttr.getX(tIdx * 3 + 2) : tIdx * 3 + 2;
      let r1 = rng(), r2 = rng();
      if (r1 + r2 > 1) { r1 = 1 - r1; r2 = 1 - r2; }
      const r0 = 1 - r1 - r2;
      const px = posAttr.getX(i0) * r0 + posAttr.getX(i1) * r1 + posAttr.getX(i2) * r2;
      const py = posAttr.getY(i0) * r0 + posAttr.getY(i1) * r1 + posAttr.getY(i2) * r2;
      const pz = posAttr.getZ(i0) * r0 + posAttr.getZ(i1) * r1 + posAttr.getZ(i2) * r2;
      // Keep binding cavity strictly open & unobstructed
      if (nearLigand(px, py, pz, 5.4)) continue;

      let nx = normAttr ? normAttr.getX(i0) * r0 + normAttr.getX(i1) * r1 + normAttr.getX(i2) * r2 : 0;
      let ny = normAttr ? normAttr.getY(i0) * r0 + normAttr.getY(i1) * r1 + normAttr.getY(i2) * r2 : 1;
      let nz = normAttr ? normAttr.getZ(i0) * r0 + normAttr.getZ(i1) * r1 + normAttr.getZ(i2) * r2 : 0;
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl; ny /= nl; nz /= nl;
      const { tx, ty, tz, bx, by, bz } = buildOrthoFrame(nx, ny, nz);

      const subSpikes = 2 + Math.floor(rng() * 3);
      for (let sp = 0; sp < subSpikes; sp += 1) {
        const tilt = sp === 0 ? 0.12 : 0.25 + rng() * 0.42;
        const yaw = rng() * Math.PI * 2;
        let dx = nx + (tx * Math.cos(yaw) + bx * Math.sin(yaw)) * tilt;
        let dy = ny + (ty * Math.cos(yaw) + by * Math.sin(yaw)) * tilt;
        let dz = nz + (tz * Math.cos(yaw) + bz * Math.sin(yaw)) * tilt;
        const dl = Math.hypot(dx, dy, dz) || 1;
        dx /= dl; dy /= dl; dz /= dl;
        const f = buildOrthoFrame(dx, dy, dz);

        const hShaft = (0.72 + rng() * 1.15) * scale * (sp === 0 ? 1.18 : 0.78);
        const hTip = hShaft * 0.36;
        const rad = (0.20 + rng() * 0.16) * scale * (sp === 0 ? 1.1 : 0.78);
        const baseX = px - dx * 0.18;
        const baseY = py - dy * 0.18;
        const baseZ = pz - dz * 0.18;
        const topX = baseX + dx * hShaft;
        const topY = baseY + dy * hShaft;
        const topZ = baseZ + dz * hShaft;
        const apexX = topX + dx * hTip;
        const apexY = topY + dy * hTip;
        const apexZ = topZ + dz * hTip;
        const rot0 = rng() * Math.PI;

        const pushTriFlat = (a, b, cv, ca, cb, cc) => {
          const e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2];
          const e2x = cv[0] - a[0], e2y = cv[1] - a[1], e2z = cv[2] - a[2];
          let fnx = e1y * e2z - e1z * e2y;
          let fny = e1z * e2x - e1x * e2z;
          let fnz = e1x * e2y - e1y * e2x;
          const fl = Math.hypot(fnx, fny, fnz) || 1;
          fnx /= fl; fny /= fl; fnz /= fl;
          const baseIdx = positions.length / 3;
          const pts = [a, b, cv];
          const cls = [ca, cb, cc];
          for (let m = 0; m < 3; m += 1) {
            positions.push(pts[m][0], pts[m][1], pts[m][2]);
            normals.push(fnx, fny, fnz);
            uvs.push(0.5, 0.5);
            colors.push(cls[m][0], cls[m][1], cls[m][2]);
          }
          indices.push(baseIdx, baseIdx + 1, baseIdx + 2);
        };

        const midRgb = [rRgb[0] * 0.4 + tRgb[0] * 0.6, rRgb[1] * 0.4 + tRgb[1] * 0.6, rRgb[2] * 0.4 + tRgb[2] * 0.6];
        for (let j = 0; j < sides; j += 1) {
          const a0 = rot0 + (j / sides) * Math.PI * 2;
          const a1 = rot0 + ((j + 1) / sides) * Math.PI * 2;
          const rx0 = f.tx * Math.cos(a0) + f.bx * Math.sin(a0);
          const ry0 = f.ty * Math.cos(a0) + f.by * Math.sin(a0);
          const rz0 = f.tz * Math.cos(a0) + f.bz * Math.sin(a0);
          const rx1 = f.tx * Math.cos(a1) + f.bx * Math.sin(a1);
          const ry1 = f.ty * Math.cos(a1) + f.by * Math.sin(a1);
          const rz1 = f.tz * Math.cos(a1) + f.bz * Math.sin(a1);
          const pB0 = [baseX + rx0 * rad, baseY + ry0 * rad, baseZ + rz0 * rad];
          const pB1 = [baseX + rx1 * rad, baseY + ry1 * rad, baseZ + rz1 * rad];
          const pT0 = [topX + rx0 * rad * 0.92, topY + ry0 * rad * 0.92, topZ + rz0 * rad * 0.92];
          const pT1 = [topX + rx1 * rad * 0.92, topY + ry1 * rad * 0.92, topZ + rz1 * rad * 0.92];
          const pAp = [apexX, apexY, apexZ];
          pushTriFlat(pB0, pB1, pT1, rRgb, rRgb, midRgb);
          pushTriFlat(pB0, pT1, pT0, rRgb, midRgb, midRgb);
          pushTriFlat(pT0, pT1, pAp, midRgb, midRgb, tRgb);
        }
      }
    }

    if (positions.length === 0) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    geo.userData = { kiteArtisticGeometry: true, kiteProtrusionCount: clusterCount };
    return geo;
  }

  if (effectKind === 'living-moss') {
    // F05: Distinguish explicit numeric 0 from missing/invalid paramValue (0% MUST emit 0 moss triangles!)
    const rawDensity =
      paramValue === null || paramValue === undefined || paramValue === ''
        ? 0.74
        : Number(paramValue);
    const density = Number.isFinite(rawDensity) ? Math.max(0, Math.min(1.5, rawDensity)) : 0.74;
    if (density <= 0.001) return null;
    // AR-08 + F05: Monotonic botanical moss cushion scaling across 0%..100% without premature 540-cluster saturation
    const maxClusters = Math.max(900, Math.min(1500, Math.round(1350 * budget.detailMultiplier)));
    const rawClusters = Math.max(1, Math.round(totalArea * 0.145 * density * budget.detailMultiplier));
    const clusterCount = Math.min(maxClusters, rawClusters);
    const mossSaturatedNotice =
      rawClusters > maxClusters
        ? `Moss cluster budget clamped at ${maxClusters.toLocaleString()} cushions (${Math.round((maxClusters / rawClusters) * 100)}% of requested density) to stay within GPU budget.`
        : null;
    const rRgb = hexToLinearRgb(rootColor, '#1b3a11');
    const midRgb = hexToLinearRgb('#3d7a24');
    const tRgb = hexToLinearRgb(tipColor, '#82cc3d');
    const warmSpore = hexToLinearRgb('#d8dc58');
    const positions = [];
    const normals = [];
    const uvs = [];
    const colors = [];
    const indices = [];

    const emitMossDome = (cx, cy, cz, nx, ny, nz, tx, ty, tz, bx, by, bz, radXY, height, baseCol, topCol) => {
      const rings = 3;
      const segs = 6;
      const startV = positions.length / 3;
      for (let ri = 0; ri <= rings; ri += 1) {
        const v = ri / rings;
        const elev = v * Math.PI * 0.5;
        const rScale = Math.cos(elev) * radXY;
        const hOff = Math.sin(elev) * height;
        const cR = baseCol[0] * (1 - v) + topCol[0] * v;
        const cG = baseCol[1] * (1 - v) + topCol[1] * v;
        const cB = baseCol[2] * (1 - v) + topCol[2] * v;
        for (let si = 0; si <= segs; si += 1) {
          const u = si / segs;
          const ang = u * Math.PI * 2;
          const ca = Math.cos(ang);
          const sa = Math.sin(ang);
          const dirX = tx * ca + bx * sa;
          const dirY = ty * ca + by * sa;
          const dirZ = tz * ca + bz * sa;
          positions.push(cx + dirX * rScale + nx * hOff, cy + dirY * rScale + ny * hOff, cz + dirZ * rScale + nz * hOff);
          let vnx = dirX * Math.cos(elev) + nx * Math.sin(elev);
          let vny = dirY * Math.cos(elev) + ny * Math.sin(elev);
          let vnz = dirZ * Math.cos(elev) + nz * Math.sin(elev);
          const l = Math.hypot(vnx, vny, vnz) || 1;
          normals.push(vnx / l, vny / l, vnz / l);
          uvs.push(u, v);
          colors.push(cR, cG, cB);
        }
      }
      const stride = segs + 1;
      for (let ri = 0; ri < rings; ri += 1) {
        for (let si = 0; si < segs; si += 1) {
          const a = startV + ri * stride + si;
          const b = a + 1;
          const c = a + stride;
          const d = c + 1;
          indices.push(a, b, c, b, d, c);
        }
      }
    };

    for (let c = 0; c < clusterCount; c += 1) {
      const tIdx = binarySearchCdf(cdf, rng() * totalArea);
      const i0 = idxAttr ? idxAttr.getX(tIdx * 3) : tIdx * 3;
      const i1 = idxAttr ? idxAttr.getX(tIdx * 3 + 1) : tIdx * 3 + 1;
      const i2 = idxAttr ? idxAttr.getX(tIdx * 3 + 2) : tIdx * 3 + 2;
      let r1 = rng();
      let r2 = rng();
      if (r1 + r2 > 1) {
        r1 = 1 - r1;
        r2 = 1 - r2;
      }
      const r0 = 1 - r1 - r2;
      const px = posAttr.getX(i0) * r0 + posAttr.getX(i1) * r1 + posAttr.getX(i2) * r2;
      const py = posAttr.getY(i0) * r0 + posAttr.getY(i1) * r1 + posAttr.getY(i2) * r2;
      const pz = posAttr.getZ(i0) * r0 + posAttr.getZ(i1) * r1 + posAttr.getZ(i2) * r2;
      if (nearLigand(px, py, pz, 4.8)) continue;

      let nx = normAttr ? normAttr.getX(i0) * r0 + normAttr.getX(i1) * r1 + normAttr.getX(i2) * r2 : 0;
      let ny = normAttr ? normAttr.getY(i0) * r0 + normAttr.getY(i1) * r1 + normAttr.getY(i2) * r2 : 1;
      let nz = normAttr ? normAttr.getZ(i0) * r0 + normAttr.getZ(i1) * r1 + normAttr.getZ(i2) * r2 : 0;
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl;
      ny /= nl;
      nz /= nl;
      const { tx, ty, tz, bx, by, bz } = buildOrthoFrame(nx, ny, nz);

      // Multi-lobe plush botanical cushion (3-5 overlapping velvety domes with organic tint gradient)
      const lobes = 3 + Math.floor(rng() * 3);
      const clusterRadius = 0.55 + rng() * 0.52;
      for (let li = 0; li < lobes; li += 1) {
        const ang = (li / lobes) * Math.PI * 2 + rng() * 0.8;
        const offR = li === 0 ? 0.0 : (0.28 + rng() * 0.42) * clusterRadius;
        const ox = px + (tx * Math.cos(ang) + bx * Math.sin(ang)) * offR - nx * 0.06;
        const oy = py + (ty * Math.cos(ang) + by * Math.sin(ang)) * offR - ny * 0.06;
        const oz = pz + (tz * Math.cos(ang) + bz * Math.sin(ang)) * offR - nz * 0.06;
        const lRad = (0.34 + rng() * 0.28) * (li === 0 ? 1.18 : 0.86);
        const lHeight = (0.26 + rng() * 0.30) * (li === 0 ? 1.12 : 0.84);
        const hueVar = 0.82 + rng() * 0.34;
        const isWarmTop = rng() < 0.20;
        const topC = isWarmTop
          ? [Math.min(1, warmSpore[0] * hueVar), Math.min(1, warmSpore[1] * hueVar), Math.min(1, warmSpore[2] * hueVar)]
          : [Math.min(1, (midRgb[0] * 0.35 + tRgb[0] * 0.65) * hueVar), Math.min(1, (midRgb[1] * 0.35 + tRgb[1] * 0.65) * hueVar), Math.min(1, (midRgb[2] * 0.35 + tRgb[2] * 0.65) * hueVar)];
        emitMossDome(ox, oy, oz, nx, ny, nz, tx, ty, tz, bx, by, bz, lRad, lHeight, rRgb, topC);
      }

      // Soft curved botanical shoots/fronds (3-segment arched leaves instead of raw spikes)
      const shoots = 3 + Math.floor(rng() * 3);
      for (let fi = 0; fi < shoots; fi += 1) {
        const ang = rng() * Math.PI * 2;
        const rOff = rng() * clusterRadius * 0.72;
        const ox = px + (tx * Math.cos(ang) + bx * Math.sin(ang)) * rOff - nx * 0.04;
        const oy = py + (ty * Math.cos(ang) + by * Math.sin(ang)) * rOff - ny * 0.04;
        const oz = pz + (tz * Math.cos(ang) + bz * Math.sin(ang)) * rOff - nz * 0.04;
        const yaw = ang + (rng() - 0.5) * 1.0;
        const dx = tx * Math.cos(yaw) + bx * Math.sin(yaw);
        const dy = ty * Math.cos(yaw) + by * Math.sin(yaw);
        const dz = tz * Math.cos(yaw) + bz * Math.sin(yaw);
        const sideX = -tx * Math.sin(yaw) + bx * Math.cos(yaw);
        const sideY = -ty * Math.sin(yaw) + by * Math.cos(yaw);
        const sideZ = -tz * Math.sin(yaw) + bz * Math.cos(yaw);
        const h = 0.36 + rng() * 0.38;
        const maxW = 0.09 + rng() * 0.05;
        const leafSegs = 3;
        const useWarm = rng() < 0.25;
        const leafTipC = useWarm ? warmSpore : tRgb;
        const startV = positions.length / 3;
        for (let ks = 0; ks <= leafSegs; ks += 1) {
          const lt = ks / leafSegs;
          const arch = Math.sin(lt * Math.PI * 0.78);
          const cx = ox + nx * (h * arch) + dx * (h * 0.58 * lt * lt);
          const cy = oy + ny * (h * arch) + dy * (h * 0.58 * lt * lt);
          const cz = oz + nz * (h * arch) + dz * (h * 0.58 * lt * lt);
          const w = maxW * Math.sin(Math.min(1, lt * 0.85 + 0.15) * Math.PI);
          const cR = rRgb[0] * (1 - lt) + leafTipC[0] * lt;
          const cG = rRgb[1] * (1 - lt) + leafTipC[1] * lt;
          const cB = rRgb[2] * (1 - lt) + leafTipC[2] * lt;
          if (ks === leafSegs) {
            positions.push(cx, cy, cz);
            normals.push(nx, ny, nz);
            uvs.push(0.5, 1.0);
            colors.push(cR, cG, cB);
          } else {
            positions.push(cx - sideX * w, cy - sideY * w, cz - sideZ * w);
            normals.push(nx, ny, nz);
            uvs.push(0.0, lt);
            colors.push(cR, cG, cB);
            positions.push(cx + sideX * w, cy + sideY * w, cz + sideZ * w);
            normals.push(nx, ny, nz);
            uvs.push(1.0, lt);
            colors.push(cR, cG, cB);
          }
        }
        for (let ks = 0; ks < leafSegs - 1; ks += 1) {
          const a = startV + ks * 2;
          indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
        const lastR = startV + (leafSegs - 1) * 2;
        indices.push(lastR, lastR + 1, startV + leafSegs * 2);
      }
    }

    if (positions.length === 0) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    geo.userData = {
      kiteArtisticGeometry: true,
      kiteProtrusionCount: clusterCount,
      ...(mossSaturatedNotice ? { kiteBudgetNotice: mossSaturatedNotice } : {}),
    };
    return geo;
  }

  if (effectKind === 'frozen') {
    const frost = Math.max(0, Math.min(1, parseNumericParam(paramValue, 0.62)));
    if (frost <= 0.001) return null;
    // Matte frost rime crystal patches scattered selectively over glacial ice surface
    const rimeCount = Math.max(1, Math.min(4800, Math.round(totalArea * 1.15 * frost * budget.detailMultiplier)));
    const rimeRgb = hexToLinearRgb('#f0f9ff');
    const positions = [];
    const normals = [];
    const uvs = [];
    const colors = [];
    const indices = [];

    for (let i = 0; i < rimeCount; i += 1) {
      const tIdx = binarySearchCdf(cdf, rng() * totalArea);
      const i0 = idxAttr ? idxAttr.getX(tIdx * 3) : tIdx * 3;
      const i1 = idxAttr ? idxAttr.getX(tIdx * 3 + 1) : tIdx * 3 + 1;
      const i2 = idxAttr ? idxAttr.getX(tIdx * 3 + 2) : tIdx * 3 + 2;
      let r1 = rng(), r2 = rng();
      if (r1 + r2 > 1) { r1 = 1 - r1; r2 = 1 - r2; }
      const r0 = 1 - r1 - r2;
      const px = posAttr.getX(i0) * r0 + posAttr.getX(i1) * r1 + posAttr.getX(i2) * r2;
      const py = posAttr.getY(i0) * r0 + posAttr.getY(i1) * r1 + posAttr.getY(i2) * r2;
      const pz = posAttr.getZ(i0) * r0 + posAttr.getZ(i1) * r1 + posAttr.getZ(i2) * r2;
      // Patchy spatial noise so frosted rime contrasts sharply against clear glassy ice!
      const patch = 0.5 + 0.5 * Math.sin(px * 0.24 + py * 0.19) * Math.cos(pz * 0.22 - px * 0.15);
      if (patch < 1.0 - frost * 0.85) continue;

      let nx = normAttr ? normAttr.getX(i0) * r0 + normAttr.getX(i1) * r1 + normAttr.getX(i2) * r2 : 0;
      let ny = normAttr ? normAttr.getY(i0) * r0 + normAttr.getY(i1) * r1 + normAttr.getY(i2) * r2 : 1;
      let nz = normAttr ? normAttr.getZ(i0) * r0 + normAttr.getZ(i1) * r1 + normAttr.getZ(i2) * r2 : 0;
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl; ny /= nl; nz /= nl;
      const { tx, ty, tz, bx, by, bz } = buildOrthoFrame(nx, ny, nz);

      const h = (0.14 + rng() * 0.26) * (0.5 + 0.7 * frost);
      const hw = 0.09 + rng() * 0.08;
      const yaw = rng() * Math.PI * 2;
      const sx = tx * Math.cos(yaw) + bx * Math.sin(yaw);
      const sy = ty * Math.cos(yaw) + by * Math.sin(yaw);
      const sz = tz * Math.cos(yaw) + bz * Math.sin(yaw);
      const baseIdx = positions.length / 3;
      positions.push(
        px - sx * hw, py - sy * hw, pz - sz * hw,
        px + sx * hw, py + sy * hw, pz + sz * hw,
        px + nx * h, py + ny * h, pz + nz * h
      );
      normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
      uvs.push(0, 0, 1, 0, 0.5, 1);
      colors.push(rimeRgb[0], rimeRgb[1], rimeRgb[2], rimeRgb[0], rimeRgb[1], rimeRgb[2], 1, 1, 1);
      indices.push(baseIdx, baseIdx + 1, baseIdx + 2);
    }

    if (positions.length === 0) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    geo.userData = { kiteArtisticGeometry: true };
    return geo;
  }

  if (effectKind === 'plush') {
    const seamDens = Math.max(0, Math.min(1, parseNumericParam(paramValue, 0.72)));
    if (seamDens <= 0.001) return null;
    // Raised stitched fabric seam ribs along clean object-space panel meridian curves
    const seamRgb = hexToLinearRgb(tipColor, '#eef4ff');
    const positions = [];
    const normals = [];
    const uvs = [];
    const colors = [];
    const indices = [];

    const triCount = idxAttr ? Math.floor(idxAttr.count / 3) : Math.floor(posAttr.count / 3);
    const bandWidth = 0.24 + 0.16 * seamDens;
    for (let t = 0; t < triCount; t += 1) {
      const i0 = idxAttr ? idxAttr.getX(t * 3) : t * 3;
      const x = posAttr.getX(i0);
      const y = posAttr.getY(i0);
      const z = posAttr.getZ(i0);
      // Orthogonal stitched fabric panel planes
      const dSeam = Math.min(Math.abs(x * 0.85 + z * 0.52), Math.abs(y - 1.5), Math.abs(-x * 0.52 + z * 0.85));
      if (dSeam > bandWidth) continue;
      // Dashed stitch spacing along seam line
      const stitchWave = Math.sin((x + y + z) * 4.8);
      if (stitchWave < 0.15) continue;

      const nx = normAttr ? normAttr.getX(i0) : 0;
      const ny = normAttr ? normAttr.getY(i0) : 1;
      const nz = normAttr ? normAttr.getZ(i0) : 0;
      const { tx, ty, tz, bx, by, bz } = buildOrthoFrame(nx, ny, nz);
      const ox = x + nx * 0.10;
      const oy = y + ny * 0.10;
      const oz = z + nz * 0.10;
      const sw = 0.065;
      const sl = 0.16;
      const baseIdx = positions.length / 3;
      positions.push(
        ox - tx * sl - bx * sw, oy - ty * sl - by * sw, oz - tz * sl - bz * sw,
        ox + tx * sl - bx * sw, oy + ty * sl - by * sw, oz + tz * sl - bz * sw,
        ox + tx * sl + bx * sw, oy + ty * sl + by * sw, oz + tz * sl + bz * sw,
        ox - tx * sl + bx * sw, oy - ty * sl + by * sw, oz - tz * sl + bz * sw
      );
      for (let k = 0; k < 4; k += 1) {
        normals.push(nx, ny, nz);
        uvs.push(0.5, 0.5);
        colors.push(seamRgb[0], seamRgb[1], seamRgb[2]);
      }
      indices.push(baseIdx, baseIdx + 1, baseIdx + 2, baseIdx, baseIdx + 2, baseIdx + 3);
      if (positions.length > 90000) break;
    }

    if (positions.length === 0) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    geo.userData = { kiteArtisticGeometry: true };
    return geo;
  }

  return null;
}

/**
 * Splits a volcanic basalt surface into cooled dark basalt crust + incandescent molten magma
 * crack/vein ribbons locked to 3D crevices (`11 · Lava`).
 */
export function buildLavaSurfaceLayers(
  surfaceGeo,
  targetConfig,
  { crackGlow = 1.35, seed = 42, objectSpace = true, modelMatrix = null } = {}
) {
  if (!surfaceGeo?.attributes?.position) return { crustGeo: null, magmaGeo: null };
  const crustGeo = surfaceGeo.clone();
  const pos = crustGeo.attributes.position;
  const norm = crustGeo.attributes.normal;
  const oldCol = crustGeo.attributes.color;
  const idx = crustGeo.index;
  const n = pos.count;
  const matElems = objectSpace === false && modelMatrix?.elements?.length === 16 ? modelMatrix.elements : null;

  const darkCrust = hexToLinearRgb(targetConfig.rootColor, '#171518');
  const midCrust = hexToLinearRgb('#343036');
  const hotEdge = hexToLinearRgb('#a82804');
  const crustCols = new Float32Array(n * 3);
  const crackMask = new Float32Array(n);
  const cellSize = 6.2;
  const seedInt = (Number(seed) || 42) | 0;

  // True 3D Worley / Voronoi cellular fracture network (d2 - d1 -> polygonal volcanic cooling cracks!)
  const voronoiEdge3D = (px, py, pz) => {
    // Organic domain warp so polygon boundaries jag like cooled basalt plates
    const wx = px + Math.sin(py * 0.34 + pz * 0.27) * 1.15;
    const wy = py + Math.cos(pz * 0.31 - px * 0.25) * 1.15;
    const wz = pz + Math.sin(px * 0.29 + py * 0.33) * 1.15;
    const gx = Math.floor(wx / cellSize);
    const gy = Math.floor(wy / cellSize);
    const gz = Math.floor(wz / cellSize);
    let d1 = 1e9;
    let d2 = 1e9;
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dz = -1; dz <= 1; dz += 1) {
          const cx = gx + dx;
          const cy = gy + dy;
          const cz = gz + dz;
          const fx = (cx + 0.15 + 0.70 * hash3i(cx, cy, cz, seedInt + 11)) * cellSize;
          const fy = (cy + 0.15 + 0.70 * hash3i(cx, cy, cz, seedInt + 47)) * cellSize;
          const fz = (cz + 0.15 + 0.70 * hash3i(cx, cy, cz, seedInt + 89)) * cellSize;
          const dist = Math.hypot(wx - fx, wy - fy, wz - fz);
          if (dist < d1) {
            d2 = d1;
            d1 = dist;
          } else if (dist < d2) {
            d2 = dist;
          }
        }
      }
    }
    return (d2 - d1) / cellSize;
  };

  for (let i = 0; i < n; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const sx = matElems ? matElems[0] * x + matElems[4] * y + matElems[8] * z + matElems[12] : x;
    const sy = matElems ? matElems[1] * x + matElems[5] * y + matElems[9] * z + matElems[13] : y;
    const sz = matElems ? matElems[2] * x + matElems[6] * y + matElems[10] * z + matElems[14] : z;
    const edgeDist = voronoiEdge3D(sx, sy, sz);
    const ao = oldCol ? oldCol.getX(i) : 0.75;
    // Thin jagged cooling cracks between polygonal dark volcanic basalt plates
    const crackW = 0.085 + (1 - ao) * 0.045;
    const fissure = Math.max(0, 1.0 - edgeDist / crackW);
    crackMask[i] = fissure;

    const basaltVar = 0.65 + 0.35 * (0.5 + 0.5 * Math.sin(sx * 1.9 + sy * 2.3 + sz * 1.7));
    const i3 = i * 3;
    const edgeGlow = Math.pow(fissure, 1.9) * 0.65;
    crustCols[i3] = Math.min(1, (darkCrust[0] * (1 - basaltVar * 0.34) + midCrust[0] * basaltVar * 0.34) * (1 - edgeGlow) + hotEdge[0] * edgeGlow);
    crustCols[i3 + 1] = Math.min(1, (darkCrust[1] * (1 - basaltVar * 0.34) + midCrust[1] * basaltVar * 0.34) * (1 - edgeGlow) + hotEdge[1] * edgeGlow);
    crustCols[i3 + 2] = Math.min(1, (darkCrust[2] * (1 - basaltVar * 0.34) + midCrust[2] * basaltVar * 0.34) * (1 - edgeGlow) + hotEdge[2] * edgeGlow);
  }
  crustGeo.setAttribute('color', new THREE.BufferAttribute(crustCols, 3));
  crustGeo.userData = { kiteArtisticGeometry: true };

  // F05 / AR-08: Exact marching-triangles iso-contour clipping eliminates sawtooth triangle staircase borders
  const mPos = [];
  const mNorm = [];
  const mUv = [];
  const mCol = [];
  const mIdx = [];
  const triCount = idx ? Math.floor(idx.count / 3) : Math.floor(n / 3);
  const emberEdge = hexToLinearRgb('#480d02');
  const hotRed = hexToLinearRgb('#ff4600');
  const hotCore = hexToLinearRgb('#ffd24a');
  const iso = 0.42;

  const readVert = (vi) => ({
    x: pos.getX(vi),
    y: pos.getY(vi),
    z: pos.getZ(vi),
    nx: norm ? norm.getX(vi) : 0,
    ny: norm ? norm.getY(vi) : 1,
    nz: norm ? norm.getZ(vi) : 0,
    f: crackMask[vi],
  });
  const lerpVert = (a, b, t) => {
    let nx = a.nx + (b.nx - a.nx) * t;
    let ny = a.ny + (b.ny - a.ny) * t;
    let nz = a.nz + (b.nz - a.nz) * t;
    const nl = Math.hypot(nx, ny, nz) || 1;
    return {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      z: a.z + (b.z - a.z) * t,
      nx: nx / nl,
      ny: ny / nl,
      nz: nz / nl,
      f: a.f + (b.f - a.f) * t,
    };
  };
  const pushMagmaVert = (v) => {
    const idxOut = mPos.length / 3;
    const u = Math.min(1, Math.max(0, (v.f - iso) / (1.0 - iso)));
    const lift = 0.004 + 0.028 * Math.pow(u, 0.75);
    mPos.push(v.x + v.nx * lift, v.y + v.ny * lift, v.z + v.nz * lift);
    mNorm.push(v.nx, v.ny, v.nz);
    mUv.push(u, 0.5);
    let r;
    let g;
    let b;
    if (u < 0.35) {
      const k = u / 0.35;
      r = emberEdge[0] * (1 - k) + hotRed[0] * k;
      g = emberEdge[1] * (1 - k) + hotRed[1] * k;
      b = emberEdge[2] * (1 - k) + hotRed[2] * k;
    } else {
      const k = (u - 0.35) / 0.65;
      r = hotRed[0] * (1 - k) + hotCore[0] * k;
      g = hotRed[1] * (1 - k) + hotCore[1] * k;
      b = hotRed[2] * (1 - k) + hotCore[2] * k;
    }
    mCol.push(r, g, b);
    return idxOut;
  };
  const emitTri = (va, vb, vc) => {
    const ia = pushMagmaVert(va);
    const ib = pushMagmaVert(vb);
    const ic = pushMagmaVert(vc);
    mIdx.push(ia, ib, ic);
  };

  for (let t = 0; t < triCount; t += 1) {
    const i0 = idx ? idx.getX(t * 3) : t * 3;
    const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
    const f0 = crackMask[i0];
    const f1 = crackMask[i1];
    const f2 = crackMask[i2];
    const in0 = f0 >= iso;
    const in1 = f1 >= iso;
    const in2 = f2 >= iso;
    const cnt = (in0 ? 1 : 0) + (in1 ? 1 : 0) + (in2 ? 1 : 0);
    if (cnt === 0) continue;
    const v0 = readVert(i0);
    const v1 = readVert(i1);
    const v2 = readVert(i2);
    if (cnt === 3) {
      emitTri(v0, v1, v2);
    } else if (cnt === 1) {
      // Rotate so `a` is the single inside vertex while preserving winding
      const [a, b, c] = in0 ? [v0, v1, v2] : in1 ? [v1, v2, v0] : [v2, v0, v1];
      const tab = Math.abs(b.f - a.f) > 1e-6 ? (iso - a.f) / (b.f - a.f) : 0.5;
      const tac = Math.abs(c.f - a.f) > 1e-6 ? (iso - a.f) / (c.f - a.f) : 0.5;
      emitTri(a, lerpVert(a, b, tab), lerpVert(a, c, tac));
    } else {
      // 2 inside: rotate so `c` is the single outside vertex while preserving winding
      const [a, b, c] = !in2 ? [v0, v1, v2] : !in0 ? [v1, v2, v0] : [v2, v0, v1];
      const tac = Math.abs(c.f - a.f) > 1e-6 ? (iso - a.f) / (c.f - a.f) : 0.5;
      const tbc = Math.abs(c.f - b.f) > 1e-6 ? (iso - b.f) / (c.f - b.f) : 0.5;
      const vac = lerpVert(a, c, tac);
      const vbc = lerpVert(b, c, tbc);
      emitTri(a, b, vbc);
      emitTri(a, vbc, vac);
    }
  }

  let magmaGeo = null;
  if (mPos.length > 0 && crackGlow > 0.05) {
    magmaGeo = new THREE.BufferGeometry();
    magmaGeo.setAttribute('position', new THREE.Float32BufferAttribute(mPos, 3));
    magmaGeo.setAttribute('normal', new THREE.Float32BufferAttribute(mNorm, 3));
    magmaGeo.setAttribute('uv', new THREE.Float32BufferAttribute(mUv, 2));
    magmaGeo.setAttribute('color', new THREE.Float32BufferAttribute(mCol, 3));
    magmaGeo.setIndex(mIdx);
    magmaGeo.computeBoundingBox();
    magmaGeo.computeBoundingSphere();
    magmaGeo.userData = { kiteArtisticGeometry: true };
  }
  return { crustGeo, magmaGeo };
}

/**
 * Builds stitched quilted spheres for `10 · Plush` ligand atoms (subtle contrast stitch bands).
 */
export function buildPlushAtomStitchesGeometry(ligandAtoms = [], { atomScale = 0.46, seamColor = '#fff5f8' } = {}) {
  if (!Array.isArray(ligandAtoms) || ligandAtoms.length === 0) return null;
  const positions = [];
  const normals = [];
  const uvs = [];
  const colors = [];
  const indices = [];
  const rgb = hexToLinearRgb(seamColor, '#fff5f8');

  for (let i = 0; i < ligandAtoms.length; i += 1) {
    const a = ligandAtoms[i];
    const r = Math.max(0.28, (VDW_RADII[a.elem] || 1.7) * atomScale) + 0.03;
    const stitches = 14;
    for (let k = 0; k < stitches; k += 1) {
      const ang = (k / stitches) * Math.PI * 2;
      const nx = Math.cos(ang);
      const ny = Math.sin(ang);
      const nz = 0;
      const cx = a.x + nx * r;
      const cy = a.y + ny * r;
      const cz = a.z;
      const tx = -ny;
      const ty = nx;
      const base = positions.length / 3;
      const hw = 0.032;
      const hl = 0.068;
      positions.push(
        cx - tx * hl, cy - ty * hl, cz - hw,
        cx + tx * hl, cy + ty * hl, cz - hw,
        cx + tx * hl, cy + ty * hl, cz + hw,
        cx - tx * hl, cy - ty * hl, cz + hw
      );
      for (let m = 0; m < 4; m += 1) {
        normals.push(nx, ny, nz);
        uvs.push(0.5, 0.5);
        colors.push(rgb[0], rgb[1], rgb[2]);
      }
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  if (positions.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  geo.userData = { kiteArtisticGeometry: true };
  return geo;
}

/**
 * Builds the bespoke MeshPhysicalMaterial for an Artistic style's surface, ligand atoms,
 * ligand bonds, or decorative 3D strand/protrusion mesh across WebGPU and WebGL2 backends.
 */
export function createArtisticMaterial(
  styleId,
  layerRole,
  {
    profile = null,
    renderBackend = 'webgpu',
    element = null,
    useVertexColors = false,
    aoVertexColors = false,
    useScientificColor = false,
  } = {}
) {
  const style = getArtisticStyleDef(styleId);
  const prof = normalizeArtisticProfile(profile, style.id);
  const params = prof.styleParams || {};
  const isWebGL2 = renderBackend === 'webgl2';
  const enableVertexColors = Boolean(useVertexColors || aoVertexColors);

  const baseColorHex = (() => {
    if (useScientificColor && element) {
      return `#${new THREE.Color(CPK_COLORS[element] ?? 0x94a3b8).getHexString()}`;
    }
    if (layerRole === 'surface-base') {
      return style.surfaceBase?.color || prof.targets.proteinSurface.rootColor;
    }
    if (layerRole === 'surface-fur' || layerRole === 'surface-protrusion') {
      return prof.targets.proteinSurface.rootColor || style.surfaceBase.color;
    }
    if (layerRole === 'ligand-atoms' || layerRole === 'ligand-felt') {
      return style.ligandAtomsBase?.color || prof.targets.ligandAtoms.tipColor;
    }
    return prof.targets.ligandBonds.rootColor || style.ligandBondsBase.color;
  })();

  if (layerRole === 'surface-fur' || layerRole === 'ligand-felt') {
    const isLig = layerRole === 'ligand-felt';
    const sheenHex = isLig
      ? (style.ligandAtomsBase?.sheenColor || '#ffbe98')
      : (style.surfaceBase?.sheenColor || '#4ed8c6');
    const mat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0xffffff),
      vertexColors: true,
      roughness: isLig ? 0.88 : 0.90,
      metalness: 0.0,
      sheen: isLig ? 0.28 : 0.26,
      sheenRoughness: 0.68,
      sheenColor: new THREE.Color(sheenHex),
      side: THREE.DoubleSide,
    });
    if (isWebGL2) {
      applyWebGL2VelvetFurShader(mat, {
        rimColor: sheenHex,
        rimStrength: isLig ? 0.42 : 0.50,
        rimPower: 2.2,
        wrap: 0.68,
      });
    }
    mat.userData = { ...(mat.userData || {}), kiteArtisticMaterial: true, kiteStyleId: style.id, kiteLayerRole: layerRole };
    return mat;
  }

  if (layerRole === 'ligand-yarn') {
    const texPair = getProceduralTexturePair('velvet', 3.2);
    const mat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0xffffff),
      vertexColors: true,
      roughness: 0.82,
      metalness: 0.0,
      sheen: 0.28,
      sheenRoughness: 0.62,
      sheenColor: new THREE.Color(style.ligandBondsBase?.sheenColor || '#ffd0b0'),
      side: THREE.DoubleSide,
      ...(texPair
        ? {
            normalMap: texPair.normalMap,
            normalScale: new THREE.Vector2(0.45, 0.45),
            roughnessMap: texPair.roughnessMap,
          }
        : {}),
    });
    mat.userData = { kiteArtisticMaterial: true, kiteStyleId: style.id, kiteLayerRole: layerRole };
    return mat;
  }

  // Style-specific base/protrusion materials across all 12 recipes
  const ek = style.effectKind;

  if (ek === 'fur-wool' || ek === 'plush') {
    const texPair = getProceduralTexturePair('velvet', 3.4);
    const isAtom = layerRole === 'ligand-atoms';
    const isBond = layerRole === 'ligand-bonds';
    const isStitch = layerRole === 'surface-protrusion' || layerRole === 'ligand-stitch';
    const mat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(useVertexColors ? 0xffffff : isStitch ? (style.surfaceBase.seamColor || '#eef4ff') : baseColorHex),
      vertexColors: enableVertexColors,
      roughness: isStitch ? 0.72 : isAtom ? 0.90 : isBond ? 0.86 : 0.94,
      metalness: 0.0,
      sheen: isStitch ? 0.20 : 0.24,
      sheenRoughness: 0.70,
      sheenColor: new THREE.Color(
        isAtom ? (style.ligandAtomsBase.sheenColor || '#ffbe98') : (style.surfaceBase.sheenColor || '#4ed8c6')
      ),
      ...(texPair && !isStitch
        ? {
            normalMap: texPair.normalMap,
            normalScale: new THREE.Vector2(0.58, 0.58),
            roughnessMap: texPair.roughnessMap,
          }
        : {}),
    });
    if (isWebGL2 && !isStitch) {
      applyWebGL2VelvetFurShader(mat, {
        rimColor: isAtom ? (style.ligandAtomsBase.sheenColor || '#ffbe98') : (style.surfaceBase.sheenColor || '#4ed8c6'),
        rimStrength: 0.36,
        rimPower: 2.45,
        wrap: 0.50,
      });
    }
    mat.userData = { ...(mat.userData || {}), kiteArtisticMaterial: true, kiteStyleId: style.id, kiteLayerRole: layerRole };
    return mat;
  }

  if (ek === 'frozen') {
    const frost = Number(params.frostIntensity ?? 0.62);
    if (layerRole === 'surface-protrusion') {
      const mat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(0xffffff),
        vertexColors: true,
        roughness: 0.88,
        metalness: 0.0,
        sheen: 0.65,
        sheenColor: new THREE.Color('#e0f4ff'),
        side: THREE.DoubleSide,
      });
      mat.userData = { kiteArtisticMaterial: true, kiteStyleId: style.id, kiteLayerRole: layerRole };
      return mat;
    }
    if (layerRole === 'surface-base') {
      const mat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color('#d8f3ff'),
        roughness: 0.06 + frost * 0.24,
        metalness: 0.0,
        ior: 1.31,
        transmission: isWebGL2 ? 0 : 0.90 - frost * 0.22,
        transparent: isWebGL2,
        opacity: isWebGL2 ? 0.34 + frost * 0.16 : 1.0,
        depthWrite: !isWebGL2,
        thickness: isWebGL2 ? 0 : 3.2,
        attenuationColor: new THREE.Color('#38bdf8'),
        attenuationDistance: 4.5,
        clearcoat: 0.92,
        clearcoatRoughness: 0.06,
      });
      if (isWebGL2) {
        applyWebGL2ThinFilmGlassShader(mat, {
          baseOpacity: 0.26 + frost * 0.12,
          rimOpacity: 0.86,
          fresnelPower: 2.1,
          iridescence: 0.18,
          thicknessNm: 360,
          tintColor: '#38bdf8',
          tintStrength: 0.42,
        });
      }
      mat.userData = { ...(mat.userData || {}), kiteArtisticMaterial: true, kiteStyleId: style.id, kiteLayerRole: layerRole, kiteMaterialId: 'frosted-glass' };
      return mat;
    }
    // Glowing warm amber ligand atoms & bonds inside the ice
    const isAtom = layerRole === 'ligand-atoms';
    const mat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(useScientificColor ? baseColorHex : isAtom ? '#ffaa2b' : '#f59e0b'),
      emissive: new THREE.Color(isAtom ? '#ff7b00' : '#d96b06'),
      emissiveIntensity: isAtom ? 1.15 : 0.78,
      roughness: 0.14,
      metalness: 0.06,
      clearcoat: 0.90,
      clearcoatRoughness: 0.08,
    });
    mat.userData = { kiteArtisticMaterial: true, kiteStyleId: style.id, kiteLayerRole: layerRole };
    return mat;
  }

  if (ek === 'chocolate') {
    const melt = Number(params.cocoaMelt ?? 0.58);
    const texPair = getProceduralTexturePair('grain', 2.4);
    if (layerRole === 'surface-base') {
      const mat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(useScientificColor ? baseColorHex : '#4b2413'),
        vertexColors: enableVertexColors,
        roughness: 0.56 - melt * 0.34,
        metalness: 0.0,
        clearcoat: 0.18 + melt * 0.78,
        clearcoatRoughness: 0.30 - melt * 0.22,
        sheen: 0.22 * (1 - melt * 0.5),
        sheenColor: new THREE.Color('#8d5135'),
        ...(texPair
          ? {
              normalMap: texPair.normalMap,
              normalScale: new THREE.Vector2(0.35 * (1 - melt * 0.5), 0.35 * (1 - melt * 0.5)),
              roughnessMap: texPair.roughnessMap,
            }
          : {}),
      });
      mat.userData = { kiteArtisticMaterial: true, kiteStyleId: style.id, kiteLayerRole: layerRole };
      return mat;
    }
    const isAtom = layerRole === 'ligand-atoms';
    const mat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(useScientificColor ? baseColorHex : isAtom ? '#f6e8d2' : '#c97524'),
      roughness: isAtom ? 0.24 : 0.14,
      metalness: 0.0,
      clearcoat: isAtom ? 0.52 : 0.90,
      clearcoatRoughness: isAtom ? 0.16 : 0.06,
    });
    mat.userData = { kiteArtisticMaterial: true, kiteStyleId: style.id, kiteLayerRole: layerRole };
    return mat;
  }

  if (ek === 'carved-wood') {
    if (layerRole === 'surface-base') {
      const texPair = getProceduralTexturePair('brushed', 2.6);
      const mat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(useVertexColors ? 0xffffff : baseColorHex),
        vertexColors: Boolean(useVertexColors),
        roughness: 0.44,
        metalness: 0.0,
        clearcoat: 0.30,
        clearcoatRoughness: 0.24,
        ...(texPair
          ? {
              normalMap: texPair.normalMap,
              normalScale: new THREE.Vector2(0.28, 0.28),
            }
          : {}),
      });
      mat.userData = { kiteArtisticMaterial: true, kiteStyleId: style.id, kiteLayerRole: layerRole };
      return mat;
    }
    // Polished 24K gold ligand
    const mat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(useScientificColor ? baseColorHex : layerRole === 'ligand-atoms' ? '#f2be49' : '#d99e2e'),
      roughness: 0.14,
      metalness: 0.96,
      clearcoat: 0.44,
      clearcoatRoughness: 0.08,
    });
    mat.userData = { kiteArtisticMaterial: true, kiteStyleId: style.id, kiteLayerRole: layerRole };
    return mat;
  }

  if (ek === 'soap-bubble') {
    const thickNm = Number(params.filmThicknessNm ?? 420);
    if (layerRole === 'surface-base') {
      const mat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color('#cceeff'),
        roughness: 0.02,
        metalness: 0.04,
        ior: 1.33,
        transmission: isWebGL2 ? 0 : 0.94,
        transparent: isWebGL2,
        opacity: isWebGL2 ? 0.20 : 1.0,
        depthWrite: !isWebGL2,
        thickness: 0.0,
        iridescence: 1.0,
        iridescenceIOR: 1.48,
        iridescenceThicknessMinimum: Math.max(140, thickNm - 160),
        iridescenceThicknessMaximum: Math.min(820, thickNm + 180),
        clearcoat: 1.0,
        clearcoatRoughness: 0.02,
        specularIntensity: 1.05,
      });
      if (isWebGL2) {
        applyWebGL2ThinFilmGlassShader(mat, {
          baseOpacity: 0.14,
          rimOpacity: 0.90,
          fresnelPower: 2.0,
          iridescence: 1.0,
          thicknessNm: thickNm,
          tintColor: '#67e8f9',
          tintStrength: 0.32,
        });
      }
      mat.userData = { ...(mat.userData || {}), kiteArtisticMaterial: true, kiteStyleId: style.id, kiteLayerRole: layerRole, kiteMaterialId: 'frosted-glass' };
      return mat;
    }
    // Refractive water-droplet atoms & transparent liquid-bridge bonds
    const mat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(useScientificColor ? baseColorHex : '#e6f8ff'),
      roughness: 0.03,
      metalness: 0.0,
      ior: 1.333,
      transmission: isWebGL2 ? 0 : 0.94,
      transparent: isWebGL2,
      opacity: isWebGL2 ? 0.42 : 1.0,
      depthWrite: !isWebGL2,
      thickness: isWebGL2 ? 0 : 1.8,
      attenuationColor: new THREE.Color('#67e8f9'),
      attenuationDistance: 3.4,
      iridescence: 0.65,
      iridescenceIOR: 1.34,
      iridescenceThicknessMinimum: Math.max(120, thickNm - 80),
      iridescenceThicknessMaximum: Math.min(820, thickNm + 80),
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
    });
    if (isWebGL2) {
      applyWebGL2ThinFilmGlassShader(mat, {
        baseOpacity: 0.34,
        rimOpacity: 0.92,
        fresnelPower: 1.9,
        iridescence: 0.72,
        thicknessNm: thickNm,
        tintColor: '#67e8f9',
        tintStrength: 0.36,
      });
    }
    mat.userData = { ...(mat.userData || {}), kiteArtisticMaterial: true, kiteStyleId: style.id, kiteLayerRole: layerRole };
    return mat;
  }

  if (ek === 'living-moss') {
    if (layerRole === 'surface-protrusion') {
      const mat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(0xffffff),
        vertexColors: true,
        roughness: 0.90,
        metalness: 0.0,
        sheen: 0.72,
        sheenColor: new THREE.Color('#a6e35f'),
        side: THREE.DoubleSide,
      });
      if (isWebGL2) {
        applyWebGL2VelvetFurShader(mat, {
          rimColor: '#a6e35f',
          rimStrength: 0.42,
          rimPower: 2.3,
          wrap: 0.56,
        });
      }
      mat.userData = { ...(mat.userData || {}), kiteArtisticMaterial: true, kiteStyleId: style.id, kiteLayerRole: layerRole };
      return mat;
    }
    if (layerRole === 'surface-base') {
      const texPair = getProceduralTexturePair('grain', 2.8);
      const mat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(useScientificColor ? baseColorHex : '#2d521d'),
        vertexColors: enableVertexColors,
        roughness: 0.92,
        metalness: 0.0,
        sheen: 0.24,
        sheenColor: new THREE.Color('#80bd49'),
        ...(texPair ? { normalMap: texPair.normalMap, normalScale: new THREE.Vector2(0.5, 0.5), roughnessMap: texPair.roughnessMap } : {}),
      });
      mat.userData = { kiteArtisticMaterial: true, kiteStyleId: style.id, kiteLayerRole: layerRole };
      return mat;
    }
    const isAtom = layerRole === 'ligand-atoms';
    const mat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(useScientificColor ? baseColorHex : isAtom ? '#e5b84b' : '#5a8c38'),
      roughness: isAtom ? 0.38 : 0.62,
      metalness: 0.0,
      sheen: isAtom ? 0.52 : 0.28,
      sheenColor: new THREE.Color(isAtom ? '#fff0a8' : '#a4cf6f'),
    });
    mat.userData = { kiteArtisticMaterial: true, kiteStyleId: style.id, kiteLayerRole: layerRole };
    return mat;
  }

  if (ek === 'porcelain') {
    const glaze = Number(params.glazeSheen ?? 0.88);
    if (layerRole === 'surface-base') {
      const mat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(useScientificColor ? baseColorHex : '#f5f8fc'),
        vertexColors: enableVertexColors,
        roughness: 0.30 - glaze * 0.14,
        metalness: 0.0,
        ior: 1.54,
        clearcoat: 0.25 + glaze * 0.75,
        clearcoatRoughness: 0.16 - glaze * 0.13,
      });
      mat.userData = { kiteArtisticMaterial: true, kiteStyleId: style.id, kiteLayerRole: layerRole };
      return mat;
    }
    // Deep cobalt-blue glazed ceramic ligand
    const isAtom = layerRole === 'ligand-atoms';
    const mat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(useScientificColor ? baseColorHex : isAtom ? '#1b47b8' : '#265cd6'),
      roughness: 0.18 - glaze * 0.08,
      metalness: 0.02,
      ior: 1.54,
      clearcoat: 0.40 + glaze * 0.60,
      clearcoatRoughness: 0.04,
    });
    mat.userData = { kiteArtisticMaterial: true, kiteStyleId: style.id, kiteLayerRole: layerRole };
    return mat;
  }

  if (ek === 'crystal-cave') {
    if (layerRole === 'surface-protrusion') {
      const mat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(0xffffff),
        vertexColors: true,
        roughness: 0.08,
        metalness: 0.06,
        ior: 1.55,
        transmission: isWebGL2 ? 0 : 0.42,
        thickness: isWebGL2 ? 0 : 1.4,
        attenuationColor: new THREE.Color('#7c3aed'),
        attenuationDistance: 2.6,
        clearcoat: 1.0,
        clearcoatRoughness: 0.03,
        flatShading: true,
      });
      mat.userData = { kiteArtisticMaterial: true, kiteStyleId: style.id, kiteLayerRole: layerRole };
      return mat;
    }
    if (layerRole === 'surface-base') {
      const mat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(useScientificColor ? baseColorHex : '#5b2ba8'),
        vertexColors: enableVertexColors,
        roughness: 0.22,
        metalness: 0.10,
        clearcoat: 0.85,
        clearcoatRoughness: 0.08,
      });
      mat.userData = { kiteArtisticMaterial: true, kiteStyleId: style.id, kiteLayerRole: layerRole };
      return mat;
    }
    // Diamond-like faceted ligand
    const mat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(useScientificColor ? baseColorHex : '#f5fbff'),
      roughness: 0.02,
      metalness: 0.0,
      ior: 2.40,
      transmission: isWebGL2 ? 0 : 0.94,
      transparent: isWebGL2,
      opacity: isWebGL2 ? 0.65 : 1.0,
      thickness: isWebGL2 ? 0 : 2.2,
      dispersion: 0.28,
      clearcoat: 1.0,
      clearcoatRoughness: 0.01,
      flatShading: true,
    });
    mat.userData = { kiteArtisticMaterial: true, kiteStyleId: style.id, kiteLayerRole: layerRole };
    return mat;
  }

  if (ek === 'neon') {
    const glow = Math.max(0.3, Math.min(2.8, Number(params.neonGlowIntensity ?? 1.45)));
    if (layerRole === 'surface-base') {
      const mat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color('#182338'),
        roughness: 0.22,
        metalness: 0.12,
        ior: 1.42,
        transmission: isWebGL2 ? 0 : 0.72,
        transparent: isWebGL2,
        opacity: isWebGL2 ? 0.38 : 1.0,
        thickness: isWebGL2 ? 0 : 2.4,
        attenuationColor: new THREE.Color('#1e3a8a'),
        attenuationDistance: 4.0,
        clearcoat: 0.72,
        clearcoatRoughness: 0.10,
      });
      mat.userData = { kiteArtisticMaterial: true, kiteStyleId: style.id, kiteLayerRole: layerRole, kiteMaterialId: 'frosted-glass' };
      return mat;
    }
    // Controlled bloom-safe neon atoms & distinct magenta/cyan bond cores
    const isAtom = layerRole === 'ligand-atoms';
    const colHex = useScientificColor ? baseColorHex : isAtom ? '#00d4ff' : '#ff2a95';
    const mat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(colHex),
      emissive: new THREE.Color(colHex),
      emissiveIntensity: isAtom ? glow * 0.62 : glow * 0.88,
      roughness: 0.20,
      metalness: 0.0,
    });
    mat.userData = { kiteArtisticMaterial: true, kiteStyleId: style.id, kiteLayerRole: layerRole };
    return mat;
  }

  if (ek === 'lava') {
    const glow = Math.max(0.2, Math.min(2.4, Number(params.lavaCrackGlow ?? 1.35)));
    if (layerRole === 'surface-protrusion') {
      const mat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(0xffffff),
        vertexColors: true,
        emissive: new THREE.Color('#ff5400'),
        emissiveIntensity: glow * 1.15,
        roughness: 0.30,
        metalness: 0.0,
      });
      mat.userData = { kiteArtisticMaterial: true, kiteStyleId: style.id, kiteLayerRole: layerRole };
      return mat;
    }
    if (layerRole === 'surface-base') {
      const texPair = getProceduralTexturePair('grain', 3.4);
      const mat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(useVertexColors ? 0xffffff : '#232024'),
        vertexColors: Boolean(useVertexColors),
        roughness: 0.90,
        metalness: 0.04,
        ...(texPair ? { normalMap: texPair.normalMap, normalScale: new THREE.Vector2(0.75, 0.75), roughnessMap: texPair.roughnessMap } : {}),
      });
      mat.userData = { kiteArtisticMaterial: true, kiteStyleId: style.id, kiteLayerRole: layerRole };
      return mat;
    }
    // AR-08: High-contrast incandescent ice-cyan / white plasma ligand so atoms & bonds pop sharply against orange-amber magma cracks!
    const isAtom = layerRole === 'ligand-atoms';
    const mat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(useScientificColor ? baseColorHex : isAtom ? '#e0faff' : '#7dd3fc'),
      emissive: new THREE.Color(isAtom ? '#38e8ff' : '#0ea5e9'),
      emissiveIntensity: glow * (isAtom ? 1.05 : 0.92),
      roughness: isAtom ? 0.14 : 0.18,
      metalness: 0.08,
      clearcoat: 0.90,
      clearcoatRoughness: 0.08,
    });
    mat.userData = { kiteArtisticMaterial: true, kiteStyleId: style.id, kiteLayerRole: layerRole };
    return mat;
  }

  // 12 · Origami
  const paperTex = getProceduralTexturePair('grain', 4.0);
  const mat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(useVertexColors ? 0xffffff : baseColorHex),
    vertexColors: Boolean(useVertexColors),
    roughness: 0.94,
    metalness: 0.0,
    flatShading: true,
    side: THREE.DoubleSide,
    ...(paperTex ? { normalMap: paperTex.normalMap, normalScale: new THREE.Vector2(0.22, 0.22) } : {}),
  });
  mat.userData = { kiteArtisticMaterial: true, kiteStyleId: style.id, kiteLayerRole: layerRole };
  return mat;
}

/**
 * Applies a Freestyle procedural 3D texture (noise, voronoi, crystal, wood, velvet,
 * grain, brushed, frost, moss, lava, origami, scratches, micro-bump) directly onto
 * a cloned BufferGeometry's vertex colors/facets.
 * Supports true Object Space (locked to local mesh coordinates) vs World Space
 * (transformed by `modelMatrix` so rotating/translating the model moves it through
 * stationary world-space procedural fields; F06 / U19).
 */
export function applyFreestyleProceduralTextureToGeometry(
  geometry,
  textureLayer,
  ligandAtoms = [],
  { baseColorHex = null, modelMatrix = null } = {}
) {
  if (!geometry?.attributes?.position || !textureLayer?.enabled || !textureLayer.kind || textureLayer.kind === 'none') {
    return geometry;
  }
  const kind = textureLayer.kind;
  const seed = Math.round(Number(textureLayer.seed ?? 42));
  const scale = Math.max(0.1, Math.min(12.0, Number(textureLayer.scale ?? 2.2)));
  const rotRad = ((Number(textureLayer.rotationDeg ?? 0) || 0) * Math.PI) / 180;
  const cosR = Math.cos(rotRad);
  const sinR = Math.sin(rotRad);
  const offX = Number(textureLayer.offsetX ?? 0) || 0;
  const offY = Number(textureLayer.offsetY ?? 0) || 0;
  const strength = Math.max(0, Math.min(2.0, Number(textureLayer.strength ?? 0.65)));
  const blendMode = textureLayer.blendMode || 'mix';
  const maskMode = textureLayer.maskMode || 'all';
  const maskThreshold = Math.max(0, Math.min(1, Number(textureLayer.maskThreshold ?? 0.45)));
  const scratchAmt = Math.max(0, Math.min(1, Number(textureLayer.scratchIntensity ?? 0)));
  const useObjectSpace = textureLayer.objectSpace !== false;
  const matElems = !useObjectSpace && modelMatrix?.elements?.length === 16 ? modelMatrix.elements : null;

  if (kind === 'origami') {
    const origamiGeo = buildOrigamiSurfaceGeometry(
      geometry,
      { rootColor: textureLayer.colorA, tipColor: textureLayer.colorC },
      {
        foldScale: Math.max(0.4, Math.min(2.0, scale * 0.45)),
        seed,
        objectSpace: useObjectSpace,
        modelMatrix,
      }
    );
    if (origamiGeo) {
      origamiGeo.userData = {
        ...(origamiGeo.userData || {}),
        kiteArtisticGeometry: true,
        kiteProceduralTexture: kind,
        kiteTextureSpace: useObjectSpace ? 'object' : 'world',
      };
    }
    return origamiGeo;
  }

  const outGeo = geometry.clone();
  const pos = outGeo.attributes.position;
  const norm = outGeo.attributes.normal;
  const prevCol = outGeo.attributes.color;
  const idxAttr = outGeo.index;
  const n = pos.count;
  const outCols = new Float32Array(n * 3);

  const colA = hexToLinearRgb(textureLayer.colorA, '#1e3a5f');
  const colB = hexToLinearRgb(textureLayer.colorB, '#18a595');
  const colC = hexToLinearRgb(textureLayer.colorC, '#f8fafc');
  const baseRgb = baseColorHex ? hexToLinearRgb(baseColorHex, '#8899aa') : null;

  // U21: Compute true rotation-invariant welded 1-ring geometric fields for BOTH `curvature`
  // (unsigned ridge+valley magnitude) and `crevice-ao` (signed concave pockets/crevices),
  // working cleanly on indexed AND non-indexed (flat/carved) meshes and uniform-color geometry.
  let curvField = null;
  let creviceField = null;
  if ((maskMode === 'curvature' || maskMode === 'crevice-ao') && n > 0) {
    const weldMap = new Map();
    const vertToWeld = new Int32Array(n);
    const weldX = [];
    const weldY = [];
    const weldZ = [];
    for (let i = 0; i < n; i += 1) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const key = `${Math.round(x * 200)},${Math.round(y * 200)},${Math.round(z * 200)}`;
      let wid = weldMap.get(key);
      if (wid === undefined) {
        wid = weldX.length;
        weldMap.set(key, wid);
        weldX.push(x);
        weldY.push(y);
        weldZ.push(z);
      }
      vertToWeld[i] = wid;
    }
    const wn = weldX.length;
    const sNx = new Float32Array(wn);
    const sNy = new Float32Array(wn);
    const sNz = new Float32Array(wn);
    const nbrPx = new Float32Array(wn);
    const nbrPy = new Float32Array(wn);
    const nbrPz = new Float32Array(wn);
    const nbrEdgeSum = new Float32Array(wn);
    const nbrDeg = new Uint32Array(wn);
    const triCount = idxAttr ? Math.floor(idxAttr.count / 3) : Math.floor(n / 3);
    for (let t = 0; t < triCount; t += 1) {
      const i0 = idxAttr ? idxAttr.getX(t * 3) : t * 3;
      const i1 = idxAttr ? idxAttr.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = idxAttr ? idxAttr.getX(t * 3 + 2) : t * 3 + 2;
      const w0 = vertToWeld[i0];
      const w1 = vertToWeld[i1];
      const w2 = vertToWeld[i2];
      const e1x = weldX[w1] - weldX[w0];
      const e1y = weldY[w1] - weldY[w0];
      const e1z = weldZ[w1] - weldZ[w0];
      const e2x = weldX[w2] - weldX[w0];
      const e2y = weldY[w2] - weldY[w0];
      const e2z = weldZ[w2] - weldZ[w0];
      const fnx = e1y * e2z - e1z * e2y;
      const fny = e1z * e2x - e1x * e2z;
      const fnz = e1x * e2y - e1y * e2x;
      sNx[w0] += fnx; sNy[w0] += fny; sNz[w0] += fnz;
      sNx[w1] += fnx; sNy[w1] += fny; sNz[w1] += fnz;
      sNx[w2] += fnx; sNy[w2] += fny; sNz[w2] += fnz;
      const addNbr = (a, b) => {
        if (a === b) return;
        const dx = weldX[b] - weldX[a];
        const dy = weldY[b] - weldY[a];
        const dz = weldZ[b] - weldZ[a];
        nbrPx[a] += weldX[b];
        nbrPy[a] += weldY[b];
        nbrPz[a] += weldZ[b];
        nbrEdgeSum[a] += Math.hypot(dx, dy, dz);
        nbrDeg[a] += 1;
      };
      addNbr(w0, w1); addNbr(w0, w2);
      addNbr(w1, w0); addNbr(w1, w2);
      addNbr(w2, w0); addNbr(w2, w1);
    }
    for (let w = 0; w < wn; w += 1) {
      const len = Math.hypot(sNx[w], sNy[w], sNz[w]);
      if (len > 1e-8) {
        sNx[w] /= len; sNy[w] /= len; sNz[w] /= len;
      }
    }
    const nbrNx = new Float32Array(wn);
    const nbrNy = new Float32Array(wn);
    const nbrNz = new Float32Array(wn);
    for (let t = 0; t < triCount; t += 1) {
      const w0 = vertToWeld[idxAttr ? idxAttr.getX(t * 3) : t * 3];
      const w1 = vertToWeld[idxAttr ? idxAttr.getX(t * 3 + 1) : t * 3 + 1];
      const w2 = vertToWeld[idxAttr ? idxAttr.getX(t * 3 + 2) : t * 3 + 2];
      const accN = (a, b) => {
        if (a === b) return;
        nbrNx[a] += sNx[b]; nbrNy[a] += sNy[b]; nbrNz[a] += sNz[b];
      };
      accN(w0, w1); accN(w0, w2);
      accN(w1, w0); accN(w1, w2);
      accN(w2, w0); accN(w2, w1);
    }

    // Check if prevCol carries real spatial AO variance (not flat uniform vertex color)
    let prevColVar = 0;
    if (prevCol && maskMode === 'crevice-ao') {
      let minL = 1;
      let maxL = 0;
      const step = Math.max(1, Math.floor(n / 256));
      for (let i = 0; i < n; i += step) {
        const l = (prevCol.getX(i) + prevCol.getY(i) + prevCol.getZ(i)) / 3;
        if (l < minL) minL = l;
        if (l > maxL) maxL = l;
      }
      prevColVar = maxL - minL;
    }

    const wCurv = new Float32Array(wn);
    const wCrev = new Float32Array(wn);
    for (let w = 0; w < wn; w += 1) {
      if (nbrDeg[w] > 0) {
        const invD = 1 / nbrDeg[w];
        const avgEdge = Math.max(1e-4, nbrEdgeSum[w] * invD);
        const lx = nbrPx[w] * invD - weldX[w];
        const ly = nbrPy[w] * invD - weldY[w];
        const lz = nbrPz[w] * invD - weldZ[w];
        // Signed discrete mean curvature: > 0 in concave crevices/pockets, < 0 on convex bumps/ridges
        const signedH = (lx * sNx[w] + ly * sNy[w] + lz * sNz[w]) / avgEdge;
        const anx = nbrNx[w] * invD;
        const any = nbrNy[w] * invD;
        const anz = nbrNz[w] * invD;
        const al = Math.hypot(anx, any, anz) || 1;
        const nDot = Math.max(-1, Math.min(1, (sNx[w] * anx + sNy[w] * any + sNz[w] * anz) / al));
        const angDev = Math.sqrt(Math.max(0, 1 - nDot));
        // Unsigned curvature responds to BOTH convex ridges & concave valleys
        wCurv[w] = Math.min(1, Math.abs(signedH) * 2.2 + angDev * 1.45);
        // Crevice-AO isolates strictly CONCAVE pockets/crevices (signedH > 0)
        wCrev[w] = Math.max(0, Math.min(1, 0.42 + signedH * 3.1));
      } else {
        wCurv[w] = 0.5;
        wCrev[w] = 0.5;
      }
    }
    curvField = new Float32Array(n);
    creviceField = new Float32Array(n);
    for (let i = 0; i < n; i += 1) {
      const w = vertToWeld[i];
      curvField[i] = wCurv[w];
      if (prevCol && prevColVar > 0.04) {
        const bakedOcc = 1.0 - (prevCol.getX(i) + prevCol.getY(i) + prevCol.getZ(i)) / 3;
        creviceField[i] = Math.max(0, Math.min(1, 0.55 * wCrev[w] + 0.45 * bakedOcc));
      } else {
        creviceField[i] = wCrev[w];
      }
    }
  }

  // Geometric centroid for object-space vs world-space anchoring (even when modelMatrix is identity,
  // world space uses uncentered world coordinates while object space centers on the local mesh origin)
  let cx = 0;
  let cy = 0;
  let cz = 0;
  if (useObjectSpace && n > 0) {
    for (let i = 0; i < n; i += 1) {
      cx += pos.getX(i);
      cy += pos.getY(i);
      cz += pos.getZ(i);
    }
    cx /= n;
    cy /= n;
    cz /= n;
  }

  const ligCoords = Array.isArray(ligandAtoms) && ligandAtoms.length > 0
    ? ligandAtoms.map((a) => [Number(a.x) || 0, Number(a.y) || 0, Number(a.z) || 0])
    : null;

  for (let i = 0; i < n; i += 1) {
    const rawX = pos.getX(i);
    const rawY = pos.getY(i);
    const rawZ = pos.getZ(i);
    let sx;
    let sy;
    let sz;
    if (useObjectSpace) {
      // Object-space coordinates anchored to local object centroid (rigidly rotates/translates with the mesh)
      sx = rawX - cx;
      sy = rawY - cy;
      sz = rawZ - cz;
    } else if (matElems) {
      // World-space coordinates transformed by active modelMatrix (stationary in world when mesh moves/rotates)
      sx = matElems[0] * rawX + matElems[4] * rawY + matElems[8] * rawZ + matElems[12];
      sy = matElems[1] * rawX + matElems[5] * rawY + matElems[9] * rawZ + matElems[13];
      sz = matElems[2] * rawX + matElems[6] * rawY + matElems[10] * rawZ + matElems[14];
    } else {
      sx = rawX;
      sy = rawY;
      sz = rawZ;
    }
    const rx = (sx * cosR - sz * sinR + offX) * scale * 0.25;
    const ry = (sy + offY) * scale * 0.25;
    const rz = (sx * sinR + sz * cosR) * scale * 0.25;

    let pat = 0.5;
    if (kind === 'wood') {
      const warp = Math.sin(ry * 0.9 + seed * 0.1) * 1.4 + Math.cos(rz * 0.7) * 0.9;
      const ring = Math.hypot(rx * 1.1 + warp * 0.35, rz * 1.1) * 2.4;
      pat = 0.5 + 0.5 * Math.sin(ring + Math.sin(ry * 1.6) * 0.8);
    } else if (kind === 'voronoi' || kind === 'lava') {
      const gx = Math.floor(rx);
      const gy = Math.floor(ry);
      const gz = Math.floor(rz);
      let d1 = 9e9;
      let d2 = 9e9;
      for (let dx = -1; dx <= 1; dx += 1) {
        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dz = -1; dz <= 1; dz += 1) {
            const fx = gx + dx + hash3i(gx + dx, gy + dy, gz + dz, seed + 17);
            const fy = gy + dy + hash3i(gx + dx, gy + dy, gz + dz, seed + 53);
            const fz = gz + dz + hash3i(gx + dx, gy + dy, gz + dz, seed + 97);
            const d = Math.hypot(rx - fx, ry - fy, rz - fz);
            if (d < d1) {
              d2 = d1;
              d1 = d;
            } else if (d < d2) {
              d2 = d;
            }
          }
        }
      }
      pat = kind === 'lava' ? Math.max(0, 1 - (d2 - d1) * 5.2) : Math.min(1, (d2 - d1) * 1.45);
    } else if (kind === 'crystal') {
      // U17: Faceted mineral quartz crystal planes (flat per-cell crystal orientation + sharp prismatic bevels,
      // genuinely distinct from smooth organic cellular Voronoi!)
      const crx = rx * 1.28;
      const cry = ry * 1.28;
      const crz = rz * 1.28;
      const gx = Math.floor(crx);
      const gy = Math.floor(cry);
      const gz = Math.floor(crz);
      let d1 = 9e9;
      let d2 = 9e9;
      let bestCx = gx;
      let bestCy = gy;
      let bestCz = gz;
      for (let dx = -1; dx <= 1; dx += 1) {
        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dz = -1; dz <= 1; dz += 1) {
            const ccx = gx + dx;
            const ccy = gy + dy;
            const ccz = gz + dz;
            const fx = ccx + hash3i(ccx, ccy, ccz, seed + 131);
            const fy = ccy + hash3i(ccx, ccy, ccz, seed + 211);
            const fz = ccz + hash3i(ccx, ccy, ccz, seed + 307);
            // Manhattan/Chebyshev hybrid metric creates angular prismatic crystal facets
            const adx = Math.abs(crx - fx);
            const ady = Math.abs(cry - fy);
            const adz = Math.abs(crz - fz);
            const d = Math.max(adx, ady, adz) * 0.65 + (adx + ady + adz) * 0.25;
            if (d < d1) {
              d2 = d1;
              d1 = d;
              bestCx = ccx;
              bestCy = ccy;
              bestCz = ccz;
            } else if (d < d2) {
              d2 = d;
            }
          }
        }
      }
      const facetShade = hash3i(bestCx, bestCy, bestCz, seed + 509);
      const ridgeEdge = 1.0 - smoothstep(0.0, 0.14, d2 - d1);
      // Flat faceted crystal color with sharp luminous crystal cleavage ridges
      pat = Math.max(0, Math.min(1, 0.08 + facetShade * 0.72 + ridgeEdge * 0.35));
    } else if (kind === 'grain') {
      // U17: High-frequency isotropic mineral micro-speckle (multi-octave stochastic grain)
      const q1x = Math.floor(rx * 7.5);
      const q1y = Math.floor(ry * 7.5);
      const q1z = Math.floor(rz * 7.5);
      const q2x = Math.floor(rx * 19.0);
      const q2y = Math.floor(ry * 19.0);
      const q2z = Math.floor(rz * 19.0);
      const g1 = hash3i(q1x, q1y, q1z, seed + 71);
      const g2 = hash3i(q2x, q2y, q2z, seed + 173);
      const fine = 0.5 + 0.5 * Math.sin(rx * 31.3 + ry * 27.9 - rz * 35.1 + seed * 0.7);
      pat = Math.max(0, Math.min(1, g1 * 0.45 + g2 * 0.35 + fine * 0.20));
    } else if (kind === 'velvet') {
      // U17: Smooth anisotropic directional velvet nap + grazing micro-pile sheen modulation
      const nx = norm ? norm.getX(i) : 0;
      const ny = norm ? norm.getY(i) : 1;
      const nz = norm ? norm.getZ(i) : 0;
      const napWave = 0.5 + 0.5 * Math.sin(rx * 0.95 + Math.sin(ry * 1.35 + seed * 0.19) * 1.15 + rz * 0.55);
      const grazing = Math.pow(Math.max(0, 1 - Math.abs(ny * 0.72 + nz * 0.48 + nx * 0.22)), 1.35);
      pat = Math.max(0, Math.min(1, napWave * 0.48 + grazing * 0.52));
    } else if (kind === 'brushed') {
      pat = 0.5 + 0.32 * Math.sin(ry * 14.0 + rx * 0.6 + seed) + 0.18 * Math.cos(ry * 27.0 + rz * 1.1);
    } else if (kind === 'frost') {
      pat = 0.5 + 0.5 * Math.sin(rx * 2.4 + ry * 1.9 + seed) * Math.cos(rz * 2.2 - rx * 1.6);
    } else if (kind === 'moss') {
      const n1 = Math.sin(rx * 1.8 + seed) * Math.cos(ry * 1.7) * Math.sin(rz * 1.9);
      const n2 = Math.sin(rx * 4.5 + rz * 3.8) * 0.35;
      pat = Math.max(0, Math.min(1, 0.5 + n1 * 0.42 + n2));
    } else {
      // Perlin-like 3D trigonometric fBM noise / scratches / micro-bump
      const f1 = Math.sin(rx * 1.7 + ry * 1.3 + seed * 0.13) * Math.cos(rz * 1.9 - rx * 1.1);
      const f2 = Math.sin(rx * 3.9 - rz * 3.3 + seed * 0.31) * 0.45;
      const f3 = Math.cos(ry * 7.1 + rx * 5.4) * 0.22;
      pat = Math.max(0, Math.min(1, 0.5 + (f1 + f2 + f3) * 0.36));
    }

    if (scratchAmt > 0.01 || kind === 'scratches') {
      const scr = Math.pow(Math.abs(Math.sin(rx * 18.0 + ry * 5.2 + seed) * Math.cos(rz * 22.0 - rx * 9.0)), 14);
      pat = Math.min(1, pat + scr * (kind === 'scratches' ? 0.85 : scratchAmt * 0.7));
    }

    // 3-stop ramp
    let tr;
    let tg;
    let tb;
    if (pat < 0.5) {
      const u = pat * 2;
      tr = colA[0] * (1 - u) + colB[0] * u;
      tg = colA[1] * (1 - u) + colB[1] * u;
      tb = colA[2] * (1 - u) + colB[2] * u;
    } else {
      const u = (pat - 0.5) * 2;
      tr = colB[0] * (1 - u) + colC[0] * u;
      tg = colB[1] * (1 - u) + colC[1] * u;
      tb = colB[2] * (1 - u) + colC[2] * u;
    }

    // Mask evaluation (U21: independent geometric crevice-ao, discrete mean curvature, and pocket-outside)
    let mask = 1.0;
    if (maskMode === 'crevice-ao' && creviceField) {
      mask = smoothstep(maskThreshold - 0.22, maskThreshold + 0.22, creviceField[i]);
    } else if (maskMode === 'curvature' && curvField) {
      mask = smoothstep(maskThreshold - 0.20, maskThreshold + 0.20, curvField[i]);
    } else if (maskMode === 'pocket-outside' && ligCoords) {
      let minD2 = 1e9;
      for (let li = 0; li < ligCoords.length; li += 1) {
        const d2 = (rawX - ligCoords[li][0]) ** 2 + (rawY - ligCoords[li][1]) ** 2 + (rawZ - ligCoords[li][2]) ** 2;
        if (d2 < minD2) minD2 = d2;
      }
      const cut = 3.0 + maskThreshold * 5.0;
      mask = smoothstep(cut - 1.5, cut + 1.5, Math.sqrt(minD2));
    }

    const alpha = Math.max(0, Math.min(1, strength * mask));
    const aoR = prevCol ? prevCol.getX(i) : 0.88;
    const aoG = prevCol ? prevCol.getY(i) : 0.88;
    const aoB = prevCol ? prevCol.getZ(i) : 0.88;
    const br = baseRgb ? baseRgb[0] * (0.45 + 0.55 * aoR) : aoR;
    const bg = baseRgb ? baseRgb[1] * (0.45 + 0.55 * aoG) : aoG;
    const bb = baseRgb ? baseRgb[2] * (0.45 + 0.55 * aoB) : aoB;
    const aoMod = 0.5 + 0.5 * ((aoR + aoG + aoB) / 3);
    const i3 = i * 3;
    if (blendMode === 'multiply') {
      outCols[i3] = br * (1 - alpha + alpha * tr);
      outCols[i3 + 1] = bg * (1 - alpha + alpha * tg);
      outCols[i3 + 2] = bb * (1 - alpha + alpha * tb);
    } else if (blendMode === 'add') {
      outCols[i3] = Math.min(1, br + tr * alpha);
      outCols[i3 + 1] = Math.min(1, bg + tg * alpha);
      outCols[i3 + 2] = Math.min(1, bb + tb * alpha);
    } else if (blendMode === 'overlay') {
      const ov = (b, t) => (b < 0.5 ? 2 * b * t : 1 - 2 * (1 - b) * (1 - t));
      outCols[i3] = br * (1 - alpha) + ov(br, tr) * alpha;
      outCols[i3 + 1] = bg * (1 - alpha) + ov(bg, tg) * alpha;
      outCols[i3 + 2] = bb * (1 - alpha) + ov(bb, tb) * alpha;
    } else {
      outCols[i3] = br * (1 - alpha) + tr * aoMod * alpha;
      outCols[i3 + 1] = bg * (1 - alpha) + tg * aoMod * alpha;
      outCols[i3 + 2] = bb * (1 - alpha) + tb * aoMod * alpha;
    }
  }
  outGeo.setAttribute('color', new THREE.BufferAttribute(outCols, 3));
  outGeo.userData = {
    ...(outGeo.userData || {}),
    kiteArtisticGeometry: true,
    kiteFreestyleTextured: true,
    kiteTextureSpace: useObjectSpace ? 'object' : 'world',
    kiteTextureKind: kind,
  };
  return outGeo;
}

/**
 * Creates a full physical Three.js material from a Freestyle TargetLayer specification,
 * wiring ALL U07..U16 & U17..U21 parameters cleanly for both WebGPU and WebGL2 backends.
 */
export function createFreestyleMaterial(
  targetLayer,
  { renderBackend = 'webgpu', element = null, chainIndex = 0, useVertexColors = false } = {}
) {
  const isWebGL2 = renderBackend === 'webgl2';
  const m = targetLayer?.material || {};
  const tex = targetLayer?.texture || {};
  const chainPalette = [0x18a595, 0x3b82f6, 0xf59e0b, 0xec4899, 0x8b5cf6, 0x10b981];

  let baseColor;
  if (useVertexColors) {
    baseColor = new THREE.Color(0xffffff);
  } else if (m.colorMode === 'cpk' && element && CPK_COLORS[element] !== undefined) {
    baseColor = new THREE.Color(CPK_COLORS[element]);
  } else if (m.colorMode === 'chain') {
    baseColor = new THREE.Color(chainPalette[Math.abs(chainIndex) % chainPalette.length]);
  } else {
    baseColor = new THREE.Color(m.albedo || '#cbd5e1');
  }

  const trans = Math.max(0, Math.min(1, Number(m.transmission ?? 0)));
  const opacity = Math.max(0.05, Math.min(1, Number(m.opacity ?? 1)));
  const sss = Math.max(0, Math.min(1, Number(m.sssStrength ?? 0)));
  const irid = Math.max(0, Math.min(1, Number(m.iridescence ?? 0)));
  const iridNm = Math.max(100, Math.min(900, Number(m.iridescenceThicknessNm ?? 400)));
  const aniso = Math.max(0, Math.min(1, Number(m.anisotropy ?? 0)));
  const anisoRad = ((Number(m.anisotropyRotationDeg ?? 0) || 0) * Math.PI) / 180;
  const emInt = Math.max(0, Math.min(4, Number(m.emissiveIntensity ?? 0)));
  const nrmStr = Math.max(0, Math.min(2, Number(m.normalStrength ?? 0.45)));

  // Pick procedural normal/roughness map matching Freestyle texture kind (or fine micro-grain when user dials Normal Strength directly)
  let texPair = null;
  if (tex.enabled && tex.kind && tex.kind !== 'none') {
    const texKey =
      tex.kind === 'velvet' || tex.kind === 'moss'
        ? 'velvet'
        : tex.kind === 'brushed' || tex.kind === 'wood' || tex.kind === 'scratches'
          ? 'brushed'
          : 'grain';
    texPair = getProceduralTexturePair(texKey, Math.max(0.5, Number(tex.scale ?? 2.2)));
  } else if (nrmStr > 0.01 && m.normalStrength !== undefined && Math.abs(nrmStr - 0.45) > 0.01) {
    texPair = getProceduralTexturePair('grain', 2.4);
  }

  // F04: On WebGL2, opaque subsurface materials (e.g., Honey Gel / organic-sss with volumetric transmission)
  // must stay on the opaque backlit SSS path rather than falling into translucent thin-film glass.
  const isWebGL2Sss =
    isWebGL2 &&
    (m.baseMaterialId === 'organic-sss' ||
      (sss > 0.12 && opacity >= 0.99 && m.presetId !== 'glass' && m.presetId !== 'ice' && m.presetId !== 'crystal'));
  const webglTrans = isWebGL2 && !isWebGL2Sss && (trans > 0.05 || opacity < 0.99);
  const effectiveOpacity = isWebGL2Sss
    ? 1.0
    : isWebGL2 && trans > 0.05
      ? Math.min(opacity, Math.max(0.18, 1.0 - trans * 0.72))
      : opacity;

  let webglSssColor = baseColor;
  let webglSssScatter = null;
  let webglSssLightCeramic = false;
  let webglSssSheen = Math.max(0, Math.min(1, Number(m.sheen ?? 0)));
  let webglSssSheenRough = Math.max(0, Math.min(1, Number(m.sheenRoughness ?? 0.6)));
  let webglSssSheenCol = new THREE.Color(m.sheenColor || '#ffffff');
  if (isWebGL2Sss) {
    const rawSssBase = !useVertexColors && m.rawAlbedo ? new THREE.Color(m.rawAlbedo) : baseColor.clone();
    const hsl = { h: 0, s: 0, l: 0 };
    rawSssBase.getHSL(hsl);
    webglSssLightCeramic = hsl.l > 0.62;
    webglSssScatter = new THREE.Color(m.attenuationColor || m.sssColor || '#e89c1a');
    if (!useVertexColors) {
      const sssTransVal = trans > 0.05 ? trans : Math.min(0.8, sss * 0.65);
      const coreTintWeight =
        m.attenuationColor || m.sssColor
          ? Math.min(0.76, Math.max(0.20, sssTransVal * 0.84))
          : (webglSssLightCeramic ? 0.14 : 0.08);
      webglSssColor = rawSssBase.clone().lerp(webglSssScatter, coreTintWeight);
    }
    if (webglSssSheen <= 0.01) {
      webglSssSheen = webglSssLightCeramic ? 0.72 : 0.62;
      webglSssSheenRough = webglSssLightCeramic ? 0.44 : 0.48;
      webglSssSheenCol = webglSssLightCeramic
        ? webglSssScatter.clone().lerp(new THREE.Color(0xfff1dc), 0.45)
        : rawSssBase.clone().lerp(new THREE.Color(0xffffff), 0.45);
    }
  }

  // U11: Honest thin-wall vs solid-volume mapping for WebGPU GLTFShadingModel (`isThinWall = thickness === 0 && attenuationDistance === Infinity`).
  // When thickness === 0, switch to true thin-wall mode (`attenuationDistance = Infinity`) with zero Beer-Lambert volume absorption.
  // When thickness > 0, enable solid volume and scale Beer-Lambert optical path distance smoothly around reference 2.0 Å so
  // thickness (0 vs 3 vs 8) and attenuationDistance both produce deterministic GPU material parameter changes.
  const requestedThick = Math.max(0, Math.min(8, Number(m.thickness ?? 0)));
  const isThinWallVolume = requestedThick <= 0.001 && sss <= 0.01;
  const baseAttenDist = Math.max(0.2, Math.min(20, Number(m.attenuationDistance ?? 4.5)));
  const effectiveAttenDist = isThinWallVolume
    ? Infinity
    : Math.max(0.15, Math.min(40, baseAttenDist * (2.0 / Math.max(0.2, requestedThick))));

  const opts = {
    color: isWebGL2Sss ? webglSssColor : baseColor,
    vertexColors: Boolean(useVertexColors),
    roughness: Math.max(0, Math.min(1, Number(m.roughness ?? 0.42))),
    metalness: Math.max(0, Math.min(1, Number(m.metalness ?? 0))),
    ior: Math.max(1.0, Math.min(2.5, Number(m.ior ?? 1.48))),
    transmission: isWebGL2 ? 0 : trans,
    transparent: isWebGL2Sss ? false : (webglTrans || opacity < 0.99),
    opacity: effectiveOpacity,
    thickness: isWebGL2 ? 0 : requestedThick,
    attenuationColor: new THREE.Color(m.attenuationColor || '#7dd3fc'),
    attenuationDistance: effectiveAttenDist,
    clearcoat: Math.max(0, Math.min(1, Number(m.clearcoat ?? 0))),
    clearcoatRoughness: Math.max(0, Math.min(1, Number(m.clearcoatRoughness ?? 0.2))),
    sheen: isWebGL2Sss ? webglSssSheen : Math.max(0, Math.min(1, Number(m.sheen ?? 0))),
    sheenRoughness: isWebGL2Sss ? webglSssSheenRough : Math.max(0, Math.min(1, Number(m.sheenRoughness ?? 0.6))),
    sheenColor: isWebGL2Sss ? webglSssSheenCol : new THREE.Color(m.sheenColor || '#ffffff'),
    anisotropy: aniso,
    anisotropyRotation: anisoRad,
    iridescence: irid,
    iridescenceIOR: Math.max(1.0, Math.min(2.4, Number(m.iridescenceIor ?? 1.42))),
    // U15: Without an iridescenceThicknessMap, WebGPU GLTFShadingModel reads iridescenceThicknessMaximum directly!
    // Setting both min & max to exact iridNm prevents +120 nm shift and 900 nm clamping above 780 nm.
    iridescenceThicknessMinimum: iridNm,
    iridescenceThicknessMaximum: iridNm,
    emissive: new THREE.Color(emInt > 0.001 ? (m.emissiveColor || m.albedo || '#00d4ff') : '#000000'),
    emissiveIntensity: emInt,
    flatShading: Boolean(m.flatShading),
    ...(texPair && nrmStr > 0.01
      ? {
          normalMap: texPair.normalMap,
          normalScale: new THREE.Vector2(nrmStr, nrmStr),
          roughnessMap: texPair.roughnessMap,
        }
      : {}),
  };

  const mat = new THREE.MeshPhysicalMaterial(opts);
  if (isWebGL2) {
    if (isWebGL2Sss) {
      const sssTransVal = trans > 0.05 ? trans : 0.48;
      applyWebGL2SubsurfaceShader(mat, {
        scatterColor: webglSssScatter || baseColor,
        strength: sssTransVal >= 0.6 ? 1.24 : (webglSssLightCeramic ? 0.88 : 0.96),
        distortion: 0.38,
        power: sssTransVal >= 0.6 ? 2.2 : 3.0,
        scale: sssTransVal >= 0.6 ? 1.45 : 0.95,
        ambient: sssTransVal >= 0.6 ? 0.36 : 0.16,
        wrap: 0.58,
      });
    } else if (webglTrans) {
      mat.depthWrite = false;
      applyWebGL2ThinFilmGlassShader(mat, {
        baseOpacity: effectiveOpacity,
        rimOpacity: Math.min(0.92, effectiveOpacity + 0.56),
        fresnelPower: 2.1,
        iridescence: irid,
        thicknessNm: iridNm,
        tintColor: m.attenuationColor || m.albedo || '#7dd3fc',
        tintStrength: 0.34,
      });
    }
  }
  // WebGPU KHR_materials_scatter volume SSS properties (read directly by WebGPUPathTracer!)
  if (!isWebGL2 && sss > 0.01) {
    mat.scatterStrength = sss;
    mat.multiscatterColor = new THREE.Color(m.sssColor || m.attenuationColor || '#ffd1b3');
    mat.scatterAnisotropy = Math.max(-0.9, Math.min(0.9, Number(m.scatterAnisotropy ?? 0.35)));
    if (mat.transmission < 0.05) {
      mat.transmission = Math.min(0.65, sss * 0.55);
      mat.thickness = Math.max(mat.thickness || 0, Number(m.sssRadius ?? 1.2) * 1.4);
      mat.attenuationColor = new THREE.Color(m.sssColor || '#ffd1b3');
      mat.attenuationDistance = Math.max(0.4, Number(m.sssRadius ?? 1.2));
    }
  }
  mat.userData = {
    ...(mat.userData || {}),
    kiteArtisticMaterial: true,
    kiteFreestyleMaterial: true,
    kiteTargetId: targetLayer?.id || 'proteinSurface',
    kitePresetId: m.presetId || 'custom',
    kiteThicknessMode: isThinWallVolume ? 'thin-wall' : 'solid-volume',
    kiteRequestedThickness: requestedThick,
    kiteEffectiveAttenuationDistance: mat.attenuationDistance,
    kiteIridescenceThicknessNm: iridNm,
  };
  return mat;
}
