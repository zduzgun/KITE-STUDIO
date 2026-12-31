// SPDX-License-Identifier: Apache-2.0
/**
 * Deterministic MD Movie Director & Storyboard Engine.
 *
 * Automatically computes occlusion-free overview & active-site pocket cameras directly
 * from protein + ligand 3D coordinates, provides 6 battle-tested scientific movie scenarios,
 * and evaluates multi-shot animations identically across:
 *   1. Live 60–120 FPS Mol* real-time preview,
 *   2. Fast Mol* WebGL2 offline H.264 MP4 export, and
 *   3. WebGPU Path Tracer + Intel OIDN offline H.264 MP4 / PNG-ZIP export.
 */

export const MD_STORYBOARD_VERSION = 1;

export const MD_STORYBOARD_TEMPLATES = Object.freeze([
  {
    id: 'fly-in-dynamics',
    label: '1. Publication Fly-In & MD Dynamics',
    shortLabel: 'Fly-In & MD',
    description: 'Auto-framed full complex overview → Arc-Fly pocket zoom → full MD dynamics + RMSD → pull-back finale (10.0 s).',
  },
  {
    id: 'turntable-md',
    label: '2. 360° Full Complex Turntable + MD',
    shortLabel: '360° Turntable',
    description: 'Auto-framed full protein overview with continuous 360° presentation orbit synced across full MD (8.0 s).',
  },
  {
    id: 'active-site-focus',
    label: '3. Active-Site Pocket Focus & MD',
    shortLabel: 'Pocket Focus',
    description: 'Starts directly in unobstructed pocket view (+45° inspection sweep) → pocket MD dynamics → overview context (8.5 s).',
  },
  {
    id: 'rmsd-peak-slowmo',
    label: '4. RMSD Peak Slow-Motion (0.25×)',
    shortLabel: 'RMSD Slow-Mo',
    description: 'Auto-detects peak Ligand/Backbone RMSD event, flies into pocket for 0.25× slow-mo, then pulls back (9.5 s).',
  },
  {
    id: 'start-final-morph',
    label: '5. Start ↔ Final Conformation Morph',
    shortLabel: 'Start ↔ Final',
    description: 'Holds 0 ns initial pose → plays trajectory → holds final pose → Ping-Pong conformational comparison (8.5 s).',
  },
  {
    id: 'shell-to-core',
    label: '6. Glass Shell to Active-Site Reveal',
    shortLabel: 'Glass → Core',
    description: 'Translucent glass surface overview (+30° orbit) → clean surface reveal + Arc-Fly pocket dive → pocket MD (9.5 s).',
  },
]);

const VALID_MD_MODES = new Set(['hold', 'play', 'reverse', 'pingpong']);
const VALID_ORBITS = new Set(['none', 'rock', 'turntable', 'orbit-30', 'orbit-45', 'orbit-90']);
const VALID_TRANSITIONS = new Set(['arc', 'linear', 'cut']);
const VALID_EASINGS = new Set(['linear', 'ease-in-out', 'ease-out']);
const VALID_SLICE_MODES = new Set(['none', 'view-plane']);

function clamp(v, lo, hi) {
  return v <= lo ? lo : v >= hi ? hi : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function applyEasing(t, kind = 'ease-in-out') {
  const x = clamp(t, 0, 1);
  if (kind === 'linear') return x;
  if (kind === 'ease-out') return 1 - Math.pow(1 - x, 3);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function normalizeVec3(v, fallback = [0, 1, 0]) {
  const x = Number(v?.[0]);
  const y = Number(v?.[1]);
  const z = Number(v?.[2]);
  const len = Math.hypot(x, y, z);
  if (!Number.isFinite(len) || len < 1e-8) return [...fallback];
  return [x / len, y / len, z / len];
}

function copyVec3(v, fallback = [0, 0, 0]) {
  const x = Number(v?.[0]);
  const y = Number(v?.[1]);
  const z = Number(v?.[2]);
  return [
    Number.isFinite(x) ? x : fallback[0],
    Number.isFinite(y) ? y : fallback[1],
    Number.isFinite(z) ? z : fallback[2],
  ];
}

function dot3(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross3(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function orthogonalUp(viewDir) {
  const d = normalizeVec3(viewDir, [0, 0, 1]);
  const worldUp = Math.abs(d[1]) > 0.90 ? [0, 0, 1] : [0, 1, 0];
  const proj = dot3(worldUp, d);
  return normalizeVec3(
    [worldUp[0] - d[0] * proj, worldUp[1] - d[1] * proj, worldUp[2] - d[2] * proj],
    [0, 1, 0]
  );
}

function rotateAroundAxis(vec, axis, angleRad) {
  if (Math.abs(angleRad) < 1e-8) return [...vec];
  const [vx, vy, vz] = vec;
  const [kx, ky, kz] = axis;
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  const kv = kx * vx + ky * vy + kz * vz;
  const cx = ky * vz - kz * vy;
  const cy = kz * vx - kx * vz;
  const cz = kx * vy - ky * vx;
  return [
    vx * c + cx * s + kx * kv * (1 - c),
    vy * c + cy * s + ky * kv * (1 - c),
    vz * c + cz * s + kz * kv * (1 - c),
  ];
}

function slerpUnitVec3(a, b, t, fallbackAxis = [0, 1, 0]) {
  const ua = normalizeVec3(a, [0, 0, 1]);
  const ub = normalizeVec3(b, ua);
  const d = clamp(dot3(ua, ub), -1, 1);
  if (d > 0.9995) {
    return normalizeVec3(
      [lerp(ua[0], ub[0], t), lerp(ua[1], ub[1], t), lerp(ua[2], ub[2], t)],
      ua
    );
  }
  if (d < -0.9995) {
    let perp = cross3(ua, normalizeVec3(fallbackAxis, [0, 1, 0]));
    if (Math.hypot(...perp) < 1e-4) perp = cross3(ua, [1, 0, 0]);
    const axis = normalizeVec3(perp, [0, 1, 0]);
    return normalizeVec3(rotateAroundAxis(ua, axis, Math.PI * t), ua);
  }
  const theta = Math.acos(d);
  const sinT = Math.sin(theta);
  const wa = Math.sin((1 - t) * theta) / sinT;
  const wb = Math.sin(t * theta) / sinT;
  return normalizeVec3(
    [ua[0] * wa + ub[0] * wb, ua[1] * wa + ub[1] * wb, ua[2] * wa + ub[2] * wb],
    ua
  );
}

/**
 * Generates 26 canonical sphere directions + outward pocket vector and picks the
 * camera viewing direction that looks straight into the binding pocket with the
 * minimum number of occluding protein atoms along the line of sight.
 */
function findUnobstructedPocketDirection(proteinWorld, pocketCenter, proteinCenter) {
  const outward = normalizeVec3(
    [
      pocketCenter[0] - proteinCenter[0],
      pocketCenter[1] - proteinCenter[1],
      pocketCenter[2] - proteinCenter[2],
    ],
    [0.25, 0.15, 0.96]
  );

  // Build candidate directions: outward vector + 26 cube/octahedron unit vectors
  const candidates = [outward];
  for (let ix = -1; ix <= 1; ix++) {
    for (let iy = -1; iy <= 1; iy++) {
      for (let iz = -1; iz <= 1; iz++) {
        if (ix === 0 && iy === 0 && iz === 0) continue;
        candidates.push(normalizeVec3([ix, iy, iz]));
      }
    }
  }

  // Subsample protein atoms for fast deterministic scoring (~300-600 atoms)
  const stride = Math.max(1, Math.floor(proteinWorld.length / 450));
  const samples = [];
  for (let i = 0; i < proteinWorld.length; i += stride) {
    const a = proteinWorld[i];
    samples.push([
      a[0] - pocketCenter[0],
      a[1] - pocketCenter[1],
      a[2] - pocketCenter[2],
    ]);
  }

  let bestDir = outward;
  let bestScore = Infinity;

  for (const dir of candidates) {
    let occluders = 0;
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      const proj = s[0] * dir[0] + s[1] * dir[1] + s[2] * dir[2];
      if (proj <= 2.2) continue; // behind or right next to ligand
      const px = s[0] - dir[0] * proj;
      const py = s[1] - dir[1] * proj;
      const pz = s[2] - dir[2] * proj;
      const perp2 = px * px + py * py + pz * pz;
      if (perp2 < 30.25) {
        // Inside 5.5 A sightline cylinder in front of pocket
        occluders += perp2 < 9.0 ? 2.5 : 1.0;
      }
    }
    // Gentle bias toward looking from outside the protein toward the pocket mouth
    const alignBonus = dot3(dir, outward) * 1.4;
    const score = occluders - alignBonus;
    if (score < bestScore) {
      bestScore = score;
      bestDir = dir;
    }
  }
  return bestDir;
}

/**
 * Automatically derives optimal, unobstructed world-space starting cameras
 * (`overviewCamera`, `pocketCamera`, `sideCamera`) directly from parsed protein
 * and ligand coordinates — never relying on whatever random zoom the user left in 3D.
 *
 * Accepts either a `parsePDB()` result (with `proteinAtoms`, `ligandAtoms`, `metalAtoms`,
 * `originalCentroid`) or raw world-space atom arrays.
 */
export function computeAutoScenarioCameras(parsed, { fovDeg = 36 } = {}) {
  const safeFov = clamp(Number(fovDeg) || 36, 20, 60);
  const sinHalf = Math.sin(((safeFov * 0.5) * Math.PI) / 180);

  const oc = parsed?.originalCentroid;
  const ox = Number(oc?.x ?? oc?.[0] ?? 0) || 0;
  const oy = Number(oc?.y ?? oc?.[1] ?? 0) || 0;
  const oz = Number(oc?.z ?? oc?.[2] ?? 0) || 0;

  const toWorld = (list) =>
    (Array.isArray(list) ? list : [])
      .map((a) => [Number(a.x) + ox, Number(a.y) + oy, Number(a.z) + oz])
      .filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2]));

  const protWorld = toWorld(parsed?.proteinAtoms);
  const ligWorld = toWorld(parsed?.ligandAtoms);
  const metalWorld = toWorld(parsed?.metalAtoms);

  if (protWorld.length === 0 && ligWorld.length === 0) {
    const defCam = normalizeStoryboardCamera({
      position: [0, 0, 56],
      target: [0, 0, 0],
      up: [0, 1, 0],
      fovDeg: safeFov,
      projection: 'perspective',
    });
    return {
      hasLigand: false,
      proteinCenter: [0, 0, 0],
      pocketCenter: [0, 0, 0],
      proteinRadius: 22,
      ligandRadius: 6,
      overviewCamera: defCam,
      pocketCamera: makeOrbitedCamera(defCam, { zoomFactor: 0.55, yawDeg: 14 }),
      sideCamera: makeOrbitedCamera(defCam, { zoomFactor: 1.0, yawDeg: 75 }),
    };
  }

  // 1. Protein center & bounding radius
  const basisProt = protWorld.length > 0 ? protWorld : ligWorld;
  let pcx = 0, pcy = 0, pcz = 0;
  for (const p of basisProt) {
    pcx += p[0]; pcy += p[1]; pcz += p[2];
  }
  pcx /= basisProt.length;
  pcy /= basisProt.length;
  pcz /= basisProt.length;
  const proteinCenter = [pcx, pcy, pcz];

  let maxProtR = 14;
  for (const p of basisProt) {
    const r = Math.hypot(p[0] - pcx, p[1] - pcy, p[2] - pcz);
    if (r > maxProtR) maxProtR = r;
  }
  const proteinRadius = Math.max(14, maxProtR + 2.4);

  // 2. Ligand / active-site center & radius
  const hasLigand = ligWorld.length > 0;
  const pocketBasis = hasLigand ? ligWorld : metalWorld.length > 0 ? metalWorld : basisProt;
  let lcx = 0, lcy = 0, lcz = 0;
  for (const p of pocketBasis) {
    lcx += p[0]; lcy += p[1]; lcz += p[2];
  }
  lcx /= pocketBasis.length;
  lcy /= pocketBasis.length;
  lcz /= pocketBasis.length;
  const pocketCenter = [lcx, lcy, lcz];

  let ligandRadius = 6.0;
  if (hasLigand) {
    let maxLigR = 3.5;
    for (const p of ligWorld) {
      const r = Math.hypot(p[0] - lcx, p[1] - lcy, p[2] - lcz);
      if (r > maxLigR) maxLigR = r;
    }
    ligandRadius = clamp(maxLigR, 3.5, 14.0);
  }

  // 3. Find the clearest unobstructed viewing direction into the binding pocket
  let bestDir;
  if (hasLigand || metalWorld.length > 0) {
    bestDir = findUnobstructedPocketDirection(basisProt, pocketCenter, proteinCenter);
  } else {
    // Apo protein: face the widest frontal bounding-box plane
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of basisProt) {
      if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0];
      if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1];
      if (p[2] < minZ) minZ = p[2]; if (p[2] > maxZ) maxZ = p[2];
    }
    const sx = maxX - minX, sy = maxY - minY, sz = maxZ - minZ;
    bestDir = sz <= sx && sz <= sy ? [0, 0, 1] : sx <= sy ? [1, 0, 0] : [0, 1, 0];
  }

  const up = orthogonalUp(bestDir);

  // 4. Exact FOV-matched Overview & Pocket cameras
  // Overview fits 100% of protein bounding sphere cleanly inside 16:9 vertical FOV (~12% margin)
  const overviewDist = clamp((proteinRadius / sinHalf) * 1.12, 36, 260);
  const overviewCamera = {
    position: [
      proteinCenter[0] + bestDir[0] * overviewDist,
      proteinCenter[1] + bestDir[1] * overviewDist,
      proteinCenter[2] + bestDir[2] * overviewDist,
    ],
    target: [...proteinCenter],
    up: [...up],
    fovDeg: safeFov,
    projection: 'perspective',
  };

  // Pocket Close-Up looks directly into the unobstructed pocket mouth at ligand + 5 A shell with generous breathing room
  const pocketViewRadius = Math.max(7.6, ligandRadius + 5.0);
  const pocketDist = clamp((pocketViewRadius / sinHalf) * 1.14, 24, overviewDist * 0.65);
  const pocketDir = normalizeVec3(rotateAroundAxis(bestDir, up, (10 * Math.PI) / 180), bestDir);
  const pocketCamera = {
    position: [
      pocketCenter[0] + pocketDir[0] * pocketDist,
      pocketCenter[1] + pocketDir[1] * pocketDist,
      pocketCenter[2] + pocketDir[2] * pocketDist,
    ],
    target: [...pocketCenter],
    up: [...orthogonalUp(pocketDir)],
    fovDeg: safeFov,
    projection: 'perspective',
  };

  const sideCamera = makeOrbitedCamera(overviewCamera, { zoomFactor: 1.0, yawDeg: 75 });

  return {
    hasLigand,
    proteinCenter,
    pocketCenter,
    proteinRadius,
    ligandRadius,
    overviewDist,
    pocketDist,
    overviewCamera,
    pocketCamera,
    sideCamera,
  };
}

export function normalizeStoryboardCamera(cam, fallback = null) {
  const fb = fallback || {
    position: [0, 0, 56],
    target: [0, 0, 0],
    up: [0, 1, 0],
    fovDeg: 36,
    projection: 'perspective',
  };
  if (!cam || typeof cam !== 'object') {
    return {
      position: [...fb.position],
      target: [...fb.target],
      up: [...fb.up],
      fovDeg: fb.fovDeg,
      projection: fb.projection,
    };
  }
  const fovRaw = Number(cam.fovDeg);
  return {
    position: copyVec3(cam.position, fb.position),
    target: copyVec3(cam.target, fb.target),
    up: normalizeVec3(cam.up, fb.up),
    fovDeg: Number.isFinite(fovRaw) ? clamp(fovRaw, 10, 90) : fb.fovDeg,
    projection: cam.projection === 'orthographic' ? 'orthographic' : 'perspective',
  };
}

export function interpolateStoryboardCamera(camA, camB, t, transition = 'arc') {
  const a = normalizeStoryboardCamera(camA);
  const b = normalizeStoryboardCamera(camB, a);
  const p = clamp(t, 0, 1);
  if (transition === 'cut' || p >= 1) return b;
  if (p <= 0) return a;

  const target = [
    lerp(a.target[0], b.target[0], p),
    lerp(a.target[1], b.target[1], p),
    lerp(a.target[2], b.target[2], p),
  ];
  const up = slerpUnitVec3(a.up, b.up, p, [0, 1, 0]);
  const fovDeg = lerp(a.fovDeg, b.fovDeg, p);

  if (transition === 'linear') {
    return {
      position: [
        lerp(a.position[0], b.position[0], p),
        lerp(a.position[1], b.position[1], p),
        lerp(a.position[2], b.position[2], p),
      ],
      target,
      up,
      fovDeg,
      projection: p < 0.5 ? a.projection : b.projection,
    };
  }

  const offA = [a.position[0] - a.target[0], a.position[1] - a.target[1], a.position[2] - a.target[2]];
  const offB = [b.position[0] - b.target[0], b.position[1] - b.target[1], b.position[2] - b.target[2]];
  const radA = Math.hypot(...offA) || 44;
  const radB = Math.hypot(...offB) || 44;
  const dirA = [offA[0] / radA, offA[1] / radA, offA[2] / radA];
  const dirB = [offB[0] / radB, offB[1] / radB, offB[2] / radB];
  const dir = slerpUnitVec3(dirA, dirB, p, up);
  const rad = lerp(radA, radB, p);

  return {
    position: [
      target[0] + dir[0] * rad,
      target[1] + dir[1] * rad,
      target[2] + dir[2] * rad,
    ],
    target,
    up,
    fovDeg,
    projection: p < 0.5 ? a.projection : b.projection,
  };
}

export function applyCameraOrbitToSnapshot(camera, orbit = 'none', progress01 = 0) {
  const cam = normalizeStoryboardCamera(camera);
  const p = clamp(progress01, 0, 1);
  let angleRad = 0;
  if (orbit === 'turntable') {
    angleRad = p * Math.PI * 2;
  } else if (orbit === 'rock') {
    angleRad = Math.sin(p * Math.PI * 2) * ((14 * Math.PI) / 180);
  } else if (orbit === 'orbit-30') {
    angleRad = p * ((30 * Math.PI) / 180);
  } else if (orbit === 'orbit-45') {
    angleRad = p * ((45 * Math.PI) / 180);
  } else if (orbit === 'orbit-90') {
    angleRad = p * ((90 * Math.PI) / 180);
  }
  if (Math.abs(angleRad) < 1e-8) return cam;

  const offset = [
    cam.position[0] - cam.target[0],
    cam.position[1] - cam.target[1],
    cam.position[2] - cam.target[2],
  ];
  const rot = rotateAroundAxis(offset, cam.up, angleRad);
  return {
    ...cam,
    position: [
      cam.target[0] + rot[0],
      cam.target[1] + rot[1],
      cam.target[2] + rot[2],
    ],
  };
}

function makeOrbitedCamera(baseCam, { pocketCenter = null, zoomFactor = 1.0, yawDeg = 0, pitchDeg = 0 } = {}) {
  const base = normalizeStoryboardCamera(baseCam);
  const tgt = pocketCenter && pocketCenter.length >= 3
    ? copyVec3(pocketCenter, base.target)
    : [...base.target];
  const off = [
    base.position[0] - base.target[0],
    base.position[1] - base.target[1],
    base.position[2] - base.target[2],
  ];
  const dist = Math.hypot(...off) || 48;
  let dir = [off[0] / dist, off[1] / dist, off[2] / dist];
  let up = [...base.up];

  if (Math.abs(yawDeg) > 1e-4) {
    dir = normalizeVec3(rotateAroundAxis(dir, up, (yawDeg * Math.PI) / 180), dir);
  }
  if (Math.abs(pitchDeg) > 1e-4) {
    const forward = [-dir[0], -dir[1], -dir[2]];
    let right = cross3(forward, up);
    if (Math.hypot(...right) < 1e-4) right = [1, 0, 0];
    right = normalizeVec3(right, [1, 0, 0]);
    const pitchRad = (pitchDeg * Math.PI) / 180;
    dir = normalizeVec3(rotateAroundAxis(dir, right, pitchRad), dir);
    up = normalizeVec3(rotateAroundAxis(up, right, pitchRad), up);
  }

  const nextDist = Math.max(16.0, dist * zoomFactor);
  return {
    ...base,
    target: tgt,
    up,
    position: [
      tgt[0] + dir[0] * nextDist,
      tgt[1] + dir[1] * nextDist,
      tgt[2] + dir[2] * nextDist,
    ],
  };
}

export function createStoryboardShot(raw = {}, { totalFrames = 1, fallbackCamera = null, index = 0 } = {}) {
  const maxIdx = Math.max(0, Math.round(Number(totalFrames) || 1) - 1);
  const mdMode = VALID_MD_MODES.has(raw.mdMode) ? raw.mdMode : 'hold';
  const startFrame = clamp(Math.round(Number(raw.startFrame ?? 0) || 0), 0, maxIdx);
  const endRaw = raw.endFrame == null ? (mdMode === 'hold' ? startFrame : maxIdx) : Number(raw.endFrame);
  const endFrame = clamp(Math.round(Number.isFinite(endRaw) ? endRaw : startFrame), 0, maxIdx);
  const durRaw = Number(raw.durationSec);
  const durationSec = Number.isFinite(durRaw) ? Math.round(clamp(durRaw, 0.3, 60) * 100) / 100 : 2.5;
  const surfaceVisible = Boolean(raw.surfaceVisible);
  const opRaw = Number(raw.surfaceOpacity);
  const surfaceOpacity = Number.isFinite(opRaw)
    ? Math.round(clamp(opRaw, 0, 1) * 100) / 100
    : surfaceVisible
      ? 0.35
      : 0.0;
  const sliceMode = VALID_SLICE_MODES.has(raw.sliceMode) ? raw.sliceMode : 'none';
  const sliceOffRaw = Number(raw.sliceOffset);
  const sliceOffset = Number.isFinite(sliceOffRaw) ? Math.round(clamp(sliceOffRaw, -80, 80) * 10) / 10 : 0;

  return {
    id: String(raw.id || `shot_${Date.now()}_${index + 1}`),
    label: String(raw.label || `Shot ${index + 1}`).trim().slice(0, 64),
    caption: String(raw.caption ?? '').trim().slice(0, 96),
    durationSec,
    easing: VALID_EASINGS.has(raw.easing) ? raw.easing : 'ease-in-out',
    mdMode,
    startFrame,
    endFrame: mdMode === 'hold' ? startFrame : endFrame,
    camera: normalizeStoryboardCamera(raw.camera, fallbackCamera),
    cameraOrbit: VALID_ORBITS.has(raw.cameraOrbit) ? raw.cameraOrbit : 'none',
    cameraTransition: VALID_TRANSITIONS.has(raw.cameraTransition) ? raw.cameraTransition : 'arc',
    surfaceVisible,
    surfaceOpacity,
    cartoonVisible: raw.cartoonVisible !== false,
    sliceMode,
    sliceOffset,
    showHud: raw.showHud !== false,
    showRmsdPlot: raw.showRmsdPlot !== false,
    thumbnail:
      typeof raw.thumbnail === 'string' && raw.thumbnail.startsWith('data:image/')
        ? raw.thumbnail
        : null,
  };
}

export function resolveConservativeProvenanceTier(...tiers) {
  let hasReference = false;
  for (const raw of tiers) {
    const t = String(raw || '').trim().toUpperCase();
    if (t === 'ILLUSTRATIVE') return 'ILLUSTRATIVE';
    if (t === 'REFERENCE') hasReference = true;
  }
  return hasReference ? 'REFERENCE' : 'LIVE';
}

export function normalizeMdStoryboard(raw = {}, { totalFrames = 1, fallbackCamera = null } = {}) {
  const shotsRaw = Array.isArray(raw?.shots) ? raw.shots : [];
  let prevCam = fallbackCamera;
  const shots = shotsRaw.map((s, idx) => {
    const shot = createStoryboardShot(s, { totalFrames, fallbackCamera: prevCam, index: idx });
    prevCam = shot.camera;
    return shot;
  });
  const totalDurationSec = Math.round(
    shots.reduce((acc, s) => acc + s.durationSec, 0) * 100
  ) / 100;
  const rawTier = String(raw?.provenanceTier || raw?.provenance_tier || '').trim().toUpperCase();
  const provenanceTier =
    rawTier === 'ILLUSTRATIVE' || rawTier === 'REFERENCE' || rawTier === 'LIVE' ? rawTier : null;
  const rawAlign = raw?.alignMode ?? raw?.align_mode ?? null;
  const alignMode = rawAlign && typeof rawAlign === 'string' && rawAlign.trim() ? rawAlign.trim() : null;
  const rawRef = raw?.referenceFrame ?? raw?.reference_frame;
  const referenceFrame =
    rawRef !== null && rawRef !== undefined && rawRef !== '' && Number.isInteger(Number(rawRef)) && Number(rawRef) >= 0
      ? Number(rawRef)
      : null;
  return {
    version: MD_STORYBOARD_VERSION,
    title: String(raw?.title || 'MD Scenario').trim().slice(0, 96),
    templateId: raw?.templateId ? String(raw.templateId) : null,
    autoFramed: Boolean(raw?.autoFramed),
    ...(provenanceTier ? { provenanceTier } : {}),
    ...(alignMode ? { alignMode } : {}),
    ...(referenceFrame !== null ? { referenceFrame } : {}),
    shots,
    totalDurationSec,
  };
}

export function detectMdKeyMoments(mdReport, totalFrames = 1) {
  const maxIdx = Math.max(0, Math.round(Number(totalFrames) || 1) - 1);
  const moments = [];
  const frames = Array.isArray(mdReport?.frames) ? mdReport.frames : [];
  if (frames.length > 0) {
    let peakLig = null;
    let peakBb = null;
    let maxHb = null;
    for (const f of frames) {
      const idx = clamp(Number(f.frame_index ?? 0) || 0, 0, maxIdx);
      const tNs = Number(f.time_ps ?? 0) / 1000;
      const lig = f.ligand_rmsd_angstrom != null ? Number(f.ligand_rmsd_angstrom) : null;
      const bb = f.backbone_rmsd_angstrom != null ? Number(f.backbone_rmsd_angstrom) : null;
      const hb = f.hbond_count != null ? Number(f.hbond_count) : null;
      if (lig != null && Number.isFinite(lig) && (!peakLig || lig > peakLig.val)) {
        peakLig = { frameIndex: idx, val: lig, timeNs: tNs };
      }
      if (bb != null && Number.isFinite(bb) && (!peakBb || bb > peakBb.val)) {
        peakBb = { frameIndex: idx, val: bb, timeNs: tNs };
      }
      if (hb != null && Number.isFinite(hb) && (!maxHb || hb > maxHb.val)) {
        maxHb = { frameIndex: idx, val: hb, timeNs: tNs };
      }
    }
    if (peakLig) {
      moments.push({
        id: 'peak-ligand-rmsd',
        label: `Peak Lig RMSD (${peakLig.val.toFixed(2)} Å)`,
        frameIndex: peakLig.frameIndex,
        timeNs: peakLig.timeNs,
      });
    }
    if (peakBb && (!peakLig || Math.abs(peakBb.frameIndex - peakLig.frameIndex) > Math.max(2, maxIdx * 0.04))) {
      moments.push({
        id: 'peak-bb-rmsd',
        label: `Peak BB RMSD (${peakBb.val.toFixed(2)} Å)`,
        frameIndex: peakBb.frameIndex,
        timeNs: peakBb.timeNs,
      });
    }
    if (maxHb && maxHb.val > 0) {
      moments.push({
        id: 'max-hbonds',
        label: `Max H-Bonds (${maxHb.val})`,
        frameIndex: maxHb.frameIndex,
        timeNs: maxHb.timeNs,
      });
    }
  }
  if (moments.length === 0 && maxIdx > 2) {
    moments.push({
      id: 'midpoint',
      label: `Midpoint (#${Math.round(maxIdx * 0.5) + 1})`,
      frameIndex: Math.round(maxIdx * 0.5),
      timeNs: null,
    });
  }
  return moments;
}

/**
 * Generates one of the 6 battle-tested, automatically protein+ligand-framed
 * scientific director scenarios.
 */
export function buildMdStoryboardFromTemplate(
  templateId = 'fly-in-dynamics',
  {
    totalFrames = 100,
    autoCameras = null,
    baseCamera = null,
    pocketCenter = null,
    mdReport = null,
    title = 'MD Trajectory',
  } = {}
) {
  const maxIdx = Math.max(0, Math.round(Number(totalFrames) || 1) - 1);
  const overviewCam = normalizeStoryboardCamera(autoCameras?.overviewCamera || baseCamera);
  const pocketCam = normalizeStoryboardCamera(
    autoCameras?.pocketCamera ||
      makeOrbitedCamera(overviewCam, { pocketCenter, zoomFactor: 0.54, yawDeg: 14 })
  );
  const cleanTitle =
    String(title || 'MD Trajectory')
      .replace(/\s+t=\s*[\d.]+\s*(?:step=\s*\d+)?/i, '')
      .trim() || 'MD Trajectory';
  const shortTitle = cleanTitle.slice(0, 34);
  const autoFramed = Boolean(autoCameras?.overviewCamera);

  if (templateId === 'turntable-md') {
    return normalizeMdStoryboard(
      {
        title: `${shortTitle} · 360° Turntable`,
        templateId,
        autoFramed,
        shots: [
          {
            id: 'shot_turn_1',
            label: '1. 360° Full Complex Orbit',
            caption: `${shortTitle} · 360° MD Dynamics`,
            durationSec: 8.0,
            mdMode: 'play',
            startFrame: 0,
            endFrame: maxIdx,
            camera: overviewCam,
            cameraOrbit: 'turntable',
            cameraTransition: 'arc',
            surfaceVisible: false,
            surfaceOpacity: 0,
            showHud: true,
            showRmsdPlot: true,
          },
        ],
      },
      { totalFrames, fallbackCamera: overviewCam }
    );
  }

  if (templateId === 'active-site-focus') {
    const moments = detectMdKeyMoments(mdReport, totalFrames);
    const hb = moments.find((m) => m.id === 'max-hbonds');
    const focusIdx = hb ? clamp(hb.frameIndex, 0, maxIdx) : 0;
    const focusCap = hb ? `Active-Site Spotlight · ${hb.label}` : `${shortTitle} · Active-Site Pocket`;
    return normalizeMdStoryboard(
      {
        title: `${shortTitle} · Pocket Focus`,
        templateId,
        autoFramed,
        shots: [
          {
            id: 'shot_pocket_1',
            label: '1. Active-Site Inspection',
            caption: focusCap,
            durationSec: 2.2,
            mdMode: 'hold',
            startFrame: focusIdx,
            endFrame: focusIdx,
            camera: pocketCam,
            cameraOrbit: 'orbit-45',
            cameraTransition: 'arc',
            surfaceVisible: false,
            surfaceOpacity: 0,
            showHud: true,
            showRmsdPlot: false,
          },
          {
            id: 'shot_pocket_2',
            label: '2. Pocket MD Dynamics',
            caption: `${shortTitle} · Pocket MD Dynamics`,
            durationSec: 4.8,
            mdMode: 'play',
            startFrame: 0,
            endFrame: maxIdx,
            camera: pocketCam,
            cameraOrbit: 'rock',
            cameraTransition: 'arc',
            surfaceVisible: false,
            surfaceOpacity: 0,
            showHud: true,
            showRmsdPlot: true,
          },
          {
            id: 'shot_pocket_3',
            label: '3. Full Complex Context',
            caption: `${shortTitle} · Full Complex Overview`,
            durationSec: 1.5,
            mdMode: 'hold',
            startFrame: maxIdx,
            endFrame: maxIdx,
            camera: overviewCam,
            cameraOrbit: 'none',
            cameraTransition: 'arc',
            surfaceVisible: false,
            surfaceOpacity: 0,
            showHud: true,
            showRmsdPlot: true,
          },
        ],
      },
      { totalFrames, fallbackCamera: pocketCam }
    );
  }

  if (templateId === 'rmsd-peak-slowmo') {
    const moments = detectMdKeyMoments(mdReport, totalFrames);
    const peak = moments[0] || { frameIndex: Math.round(maxIdx * 0.5), timeNs: null };
    const halfWin = Math.max(2, Math.round(maxIdx * 0.08));
    const slowStart = clamp(peak.frameIndex - halfWin, 0, maxIdx);
    const slowEnd = clamp(peak.frameIndex + halfWin, slowStart, maxIdx);
    const peakTag = peak.timeNs != null ? ` (~${peak.timeNs.toFixed(1)} ns)` : '';
    return normalizeMdStoryboard(
      {
        title: `${shortTitle} · RMSD Slow-Mo`,
        templateId,
        autoFramed,
        shots: [
          {
            id: 'shot_slowmo_1',
            label: '1. Pre-Event Approach',
            caption: `${shortTitle} · Pre-Event Dynamics`,
            durationSec: 2.5,
            mdMode: slowStart > 0 ? 'play' : 'hold',
            startFrame: 0,
            endFrame: slowStart,
            camera: overviewCam,
            cameraOrbit: 'orbit-30',
            cameraTransition: 'arc',
            surfaceVisible: false,
            surfaceOpacity: 0,
            showHud: true,
            showRmsdPlot: true,
          },
          {
            id: 'shot_slowmo_2',
            label: '2. Peak RMSD Slow-Mo (0.25×)',
            caption: `Slow-Mo (0.25×) · Peak RMSD${peakTag}`,
            durationSec: 4.5,
            mdMode: slowEnd > slowStart ? 'play' : 'hold',
            startFrame: slowStart,
            endFrame: slowEnd,
            camera: pocketCam,
            cameraOrbit: 'rock',
            cameraTransition: 'arc',
            surfaceVisible: false,
            surfaceOpacity: 0,
            showHud: true,
            showRmsdPlot: true,
          },
          {
            id: 'shot_slowmo_3',
            label: '3. Post-Event Equilibration',
            caption: `${shortTitle} · Equilibration`,
            durationSec: 2.5,
            mdMode: maxIdx > slowEnd ? 'play' : 'hold',
            startFrame: slowEnd,
            endFrame: maxIdx,
            camera: overviewCam,
            cameraOrbit: 'none',
            cameraTransition: 'arc',
            surfaceVisible: false,
            surfaceOpacity: 0,
            showHud: true,
            showRmsdPlot: true,
          },
        ],
      },
      { totalFrames, fallbackCamera: overviewCam }
    );
  }

  if (templateId === 'start-final-morph') {
    return normalizeMdStoryboard(
      {
        title: `${shortTitle} · Start ↔ Final`,
        templateId,
        autoFramed,
        shots: [
          {
            id: 'shot_sf_1',
            label: '1. Initial Pose (0 ns)',
            caption: `${shortTitle} · Initial State`,
            durationSec: 1.5,
            mdMode: 'hold',
            startFrame: 0,
            endFrame: 0,
            camera: pocketCam,
            cameraOrbit: 'none',
            cameraTransition: 'arc',
            surfaceVisible: false,
            surfaceOpacity: 0,
            showHud: true,
            showRmsdPlot: true,
          },
          {
            id: 'shot_sf_2',
            label: '2. Forward Evolution',
            caption: `${shortTitle} · Trajectory Evolution`,
            durationSec: 2.5,
            mdMode: 'play',
            startFrame: 0,
            endFrame: maxIdx,
            camera: pocketCam,
            cameraOrbit: 'none',
            cameraTransition: 'arc',
            surfaceVisible: false,
            surfaceOpacity: 0,
            showHud: true,
            showRmsdPlot: true,
          },
          {
            id: 'shot_sf_3',
            label: '3. Final Equilibrated Pose',
            caption: `${shortTitle} · Equilibrated State`,
            durationSec: 1.5,
            mdMode: 'hold',
            startFrame: maxIdx,
            endFrame: maxIdx,
            camera: pocketCam,
            cameraOrbit: 'orbit-30',
            cameraTransition: 'arc',
            surfaceVisible: false,
            surfaceOpacity: 0,
            showHud: true,
            showRmsdPlot: true,
          },
          {
            id: 'shot_sf_4',
            label: '4. Final ↔ Start Ping-Pong',
            caption: 'Direct Final ↔ Start Comparison',
            durationSec: 3.0,
            mdMode: 'pingpong',
            startFrame: maxIdx,
            endFrame: 0,
            camera: pocketCam,
            cameraOrbit: 'rock',
            cameraTransition: 'arc',
            surfaceVisible: false,
            surfaceOpacity: 0,
            showHud: true,
            showRmsdPlot: true,
          },
        ],
      },
      { totalFrames, fallbackCamera: pocketCam }
    );
  }

  if (templateId === 'shell-to-core') {
    return normalizeMdStoryboard(
      {
        title: `${shortTitle} · Glass to Core`,
        templateId,
        autoFramed,
        shots: [
          {
            id: 'shot_glass_1',
            label: '1. Glass Surface Overview',
            caption: `${shortTitle} · Surface Envelope`,
            durationSec: 2.5,
            mdMode: 'hold',
            startFrame: 0,
            endFrame: 0,
            camera: overviewCam,
            cameraOrbit: 'orbit-30',
            cameraTransition: 'arc',
            surfaceVisible: true,
            surfaceOpacity: 0.35,
            showHud: true,
            showRmsdPlot: false,
          },
          {
            id: 'shot_glass_2',
            label: '2. Reveal & Pocket Dive',
            caption: 'Active-Site Core Reveal',
            durationSec: 2.0,
            mdMode: 'hold',
            startFrame: 0,
            endFrame: 0,
            camera: pocketCam,
            cameraOrbit: 'none',
            cameraTransition: 'arc',
            surfaceVisible: false,
            surfaceOpacity: 0.0,
            showHud: true,
            showRmsdPlot: false,
          },
          {
            id: 'shot_glass_3',
            label: '3. Active-Site MD Dynamics',
            caption: `${shortTitle} · Pocket MD Dynamics`,
            durationSec: 5.0,
            mdMode: 'play',
            startFrame: 0,
            endFrame: maxIdx,
            camera: pocketCam,
            cameraOrbit: 'rock',
            cameraTransition: 'arc',
            surfaceVisible: false,
            surfaceOpacity: 0.0,
            showHud: true,
            showRmsdPlot: true,
          },
        ],
      },
      { totalFrames, fallbackCamera: overviewCam }
    );
  }

  // Default: 'fly-in-dynamics' (1. Publication Fly-In & MD Dynamics)
  return normalizeMdStoryboard(
    {
      title: `${shortTitle} · Fly-In Showcase`,
      templateId: 'fly-in-dynamics',
      autoFramed,
      shots: [
        {
          id: 'shot_pub_1',
          label: '1. Full Complex Overview',
          caption: `${shortTitle} · Full Complex Overview`,
          durationSec: 2.0,
          mdMode: 'hold',
          startFrame: 0,
          endFrame: 0,
          camera: overviewCam,
          cameraOrbit: 'orbit-30',
          cameraTransition: 'arc',
          surfaceVisible: false,
          surfaceOpacity: 0.0,
          showHud: true,
          showRmsdPlot: false,
        },
        {
          id: 'shot_pub_2',
          label: '2. Arc-Fly Pocket Zoom',
          caption: 'Active-Site Pocket Approach',
          durationSec: 2.0,
          mdMode: 'hold',
          startFrame: 0,
          endFrame: 0,
          camera: pocketCam,
          cameraOrbit: 'none',
          cameraTransition: 'arc',
          surfaceVisible: false,
          surfaceOpacity: 0.0,
          showHud: true,
          showRmsdPlot: false,
        },
        {
          id: 'shot_pub_3',
          label: '3. Pocket MD Dynamics',
          caption: `${shortTitle} · Pocket MD Dynamics`,
          durationSec: 4.5,
          mdMode: 'play',
          startFrame: 0,
          endFrame: maxIdx,
          camera: pocketCam,
          cameraOrbit: 'rock',
          cameraTransition: 'arc',
          surfaceVisible: false,
          surfaceOpacity: 0.0,
          showHud: true,
          showRmsdPlot: true,
        },
        {
          id: 'shot_pub_4',
          label: '4. Final Complex Finale',
          caption: 'Final Equilibrated Conformation',
          durationSec: 1.5,
          mdMode: 'hold',
          startFrame: maxIdx,
          endFrame: maxIdx,
          camera: overviewCam,
          cameraOrbit: 'none',
          cameraTransition: 'arc',
          surfaceVisible: false,
          surfaceOpacity: 0.0,
          showHud: true,
          showRmsdPlot: true,
        },
      ],
    },
    { totalFrames, fallbackCamera: overviewCam }
  );
}

function evaluateShotCamera(shot, prevEndCam, localSec, durationSec) {
  const localP = durationSec > 1e-6 ? clamp(localSec / durationSec, 0, 1) : 1;
  const easedP = applyEasing(localP, shot.easing);
  if (!prevEndCam || shot.cameraTransition === 'cut') {
    return applyCameraOrbitToSnapshot(shot.camera, shot.cameraOrbit, easedP);
  }
  const isPureFlyHold = shot.mdMode === 'hold' && shot.cameraOrbit === 'none';
  if (isPureFlyHold) {
    return interpolateStoryboardCamera(prevEndCam, shot.camera, easedP, shot.cameraTransition);
  }
  // Smoothly blend into target camera over first lead-in, then apply orbit smoothly without wobble
  const transitionDur = Math.min(durationSec * 0.35, 1.0);
  const flyP = transitionDur > 1e-4 ? applyEasing(clamp(localSec / transitionDur, 0, 1), shot.easing) : 1;
  const baseCam = interpolateStoryboardCamera(prevEndCam, shot.camera, flyP, shot.cameraTransition);
  const orbitP = localSec <= transitionDur
    ? 0
    : clamp((localSec - transitionDur) / Math.max(1e-4, durationSec - transitionDur), 0, 1);
  return applyCameraOrbitToSnapshot(baseCam, shot.cameraOrbit, orbitP);
}

/**
 * Evaluates a normalized storyboard at exact playback time `timeSec` (0 .. totalDurationSec).
 * Pure & deterministic with zero-seam shot chaining and discrete per-shot surface switching
 * so Mol* live preview stays silky smooth (60-120 FPS) without mid-shot mesh rebuild stalls.
 */
export function evaluateStoryboardAtTime(storyboard, timeSec = 0) {
  const shots = Array.isArray(storyboard?.shots) ? storyboard.shots : [];
  if (shots.length === 0) return null;

  let cursor = 0;
  const spans = [];
  let prevEndCam = null;
  for (let i = 0; i < shots.length; i++) {
    const s = shots[i];
    const startSec = cursor;
    const dur = Math.max(0.1, Number(s.durationSec) || 2.0);
    const endSec = startSec + dur;
    const endCam = evaluateShotCamera(s, prevEndCam, dur, dur);
    spans.push({
      index: i,
      shot: s,
      prevEndCam,
      startSec,
      endSec,
      durationSec: dur,
    });
    prevEndCam = endCam;
    cursor = endSec;
  }

  const totalDurationSec = cursor;
  const clampedT = clamp(Number(timeSec) || 0, 0, totalDurationSec);
  let active = spans[spans.length - 1];
  for (const sp of spans) {
    if (clampedT <= sp.endSec + 1e-9) {
      active = sp;
      break;
    }
  }

  const localSec = clamp(clampedT - active.startSec, 0, active.durationSec);
  const localP = active.durationSec > 1e-6 ? clamp(localSec / active.durationSec, 0, 1) : 1;
  const shot = active.shot;

  const camera = evaluateShotCamera(shot, active.prevEndCam, localSec, active.durationSec);

  let mdFrameIndex = shot.startFrame;
  if (shot.mdMode === 'play') {
    mdFrameIndex = Math.round(lerp(shot.startFrame, shot.endFrame, localP));
  } else if (shot.mdMode === 'reverse') {
    mdFrameIndex = Math.round(lerp(shot.endFrame, shot.startFrame, localP));
  } else if (shot.mdMode === 'pingpong') {
    const tri = localP <= 0.5 ? localP * 2 : (1 - localP) * 2;
    mdFrameIndex = Math.round(lerp(shot.startFrame, shot.endFrame, tri));
  }

  // Discrete per-shot surface state (avoids expensive per-frame molecular surface rebuild stalls!)
  const surfaceVisible = Boolean(shot.surfaceVisible && shot.surfaceOpacity > 0.015);
  const surfaceOpacity = surfaceVisible ? clamp(Number(shot.surfaceOpacity) || 0.35, 0.08, 1.0) : 0;

  let captionAlpha = 0;
  if (shot.caption) {
    const fadeSec = Math.min(0.32, active.durationSec * 0.25);
    if (localSec < fadeSec) {
      captionAlpha = clamp(localSec / Math.max(1e-4, fadeSec), 0, 1);
    } else if (active.durationSec - localSec < fadeSec) {
      captionAlpha = clamp((active.durationSec - localSec) / Math.max(1e-4, fadeSec), 0, 1);
    } else {
      captionAlpha = 1;
    }
  }

  return {
    timeSec: clampedT,
    totalDurationSec,
    progress01: totalDurationSec > 1e-6 ? clamp(clampedT / totalDurationSec, 0, 1) : 1,
    shotIndex: active.index,
    shotCount: shots.length,
    shotId: shot.id,
    shotLabel: shot.label,
    localProgress01: localP,
    mdFrameIndex,
    camera,
    surfaceVisible,
    surfaceOpacity,
    cartoonVisible: shot.cartoonVisible !== false,
    sliceMode: shot.sliceMode || 'none',
    sliceOffset: Number(shot.sliceOffset ?? 0) || 0,
    caption: shot.caption || '',
    captionAlpha: Math.round(captionAlpha * 1000) / 1000,
    showHud: shot.showHud !== false,
    showRmsdPlot: shot.showRmsdPlot !== false,
  };
}

export function planStoryboardFrames(storyboard, { fps = 24, totalFrames = 1 } = {}) {
  const norm = normalizeMdStoryboard(storyboard, { totalFrames });
  const safeFps = clamp(Math.round(Number(fps) || 24), 5, 60);
  const frameCount = Math.max(1, Math.round(norm.totalDurationSec * safeFps));
  const schedule = new Array(frameCount);
  const uniqueMdFrames = new Set();

  for (let k = 0; k < frameCount; k += 1) {
    const t = frameCount > 1 ? (k / (frameCount - 1)) * norm.totalDurationSec : 0;
    const ev = evaluateStoryboardAtTime(norm, t);
    schedule[k] = { outputIndex: k, ...ev };
    uniqueMdFrames.add(ev.mdFrameIndex);
  }

  return {
    storyboard: norm,
    fps: safeFps,
    frameCount,
    durationSec: Math.round((frameCount / safeFps) * 100) / 100,
    uniqueMdFrameCount: uniqueMdFrames.size,
    schedule,
  };
}

export function serializeMdStoryboard(storyboard, opts = {}) {
  const norm = normalizeMdStoryboard(storyboard, { totalFrames: 100000 });
  const provenanceTier = resolveConservativeProvenanceTier(
    opts?.provenanceTier,
    storyboard?.provenanceTier,
    storyboard?.provenance_tier,
    norm.provenanceTier
  );
  const alignMode = opts?.alignMode || norm.alignMode || null;
  const referenceFrame =
    opts?.referenceFrame !== undefined && opts?.referenceFrame !== null && Number.isInteger(Number(opts.referenceFrame))
      ? Number(opts.referenceFrame)
      : norm.referenceFrame ?? null;
  const provenanceDisclosure =
    provenanceTier === 'ILLUSTRATIVE'
      ? 'Generated from an illustrative teaching MD trajectory (not live simulation data).'
      : provenanceTier === 'REFERENCE'
        ? 'Generated from a reference benchmark MD trajectory.'
        : 'Generated from a locally computed MD trajectory session.';
  return JSON.stringify(
    {
      format: 'kite-md-storyboard',
      version: MD_STORYBOARD_VERSION,
      title: norm.title,
      templateId: norm.templateId,
      autoFramed: norm.autoFramed,
      provenance_tier: provenanceTier,
      provenance_disclosure: provenanceDisclosure,
      ...(alignMode ? { align_mode: alignMode } : {}),
      ...(referenceFrame !== null ? { reference_frame: referenceFrame } : {}),
      shots: norm.shots.map(({ thumbnail: _thumb, ...rest }) => rest),
    },
    null,
    2
  );
}

export function parseMdStoryboardJson(jsonText, { totalFrames = 1, fallbackCamera = null } = {}) {
  const parsed = typeof jsonText === 'string' ? JSON.parse(jsonText) : jsonText;
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.shots) || parsed.shots.length === 0) {
    throw new Error('Invalid KITE MD storyboard JSON: expected non-empty "shots" array.');
  }
  return normalizeMdStoryboard(parsed, { totalFrames, fallbackCamera });
}
