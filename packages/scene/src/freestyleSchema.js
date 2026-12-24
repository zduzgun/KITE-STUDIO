// SPDX-License-Identifier: Apache-2.0
// Artistic Freestyle Studio data model, control registry (U01..U53 + X01..X08),
// 1:1 Preset-to-Freestyle converter, Look JSON serialization/validation, and compact
// .kiteproj serialization helpers. Purely visual; zero scientific coordinate mutations.

import {
  ARTISTIC_STYLES,
  getArtisticStyleDef,
  normalizeArtisticProfile,
} from './artisticCatalog.js';

export const FREESTYLE_LOOK_SCHEMA_VERSION = 'kite-freestyle-look-v1';
export const FREESTYLE_DRAFT_VERSION = 1;

export const SLICE_MODE_OPTIONS = Object.freeze([
  { id: 'none', label: 'Off' },
  { id: 'view-plane', label: 'Camera Plane' },
  { id: 'view-slab', label: 'Camera Slab (2-Plane)' },
  { id: 'plane-x', label: 'X Plane' },
  { id: 'plane-y', label: 'Y Plane' },
  { id: 'plane-z', label: 'Z Plane' },
  { id: 'pocket-sphere', label: 'Pocket Sphere' },
]);

export const SLICE_MODE_LEGACY_ALIASES = Object.freeze({
  'x-plane': 'plane-x',
  'y-plane': 'plane-y',
  'z-plane': 'plane-z',
  slab: 'view-slab',
  sphere: 'pocket-sphere',
});

export function normalizeSliceMode(raw) {
  const key = String(raw ?? 'none').trim().toLowerCase();
  const mapped = SLICE_MODE_LEGACY_ALIASES[key] || key;
  return SLICE_MODE_OPTIONS.some((o) => o.id === mapped) ? mapped : 'none';
}

export const FREESTYLE_TARGET_IDS = Object.freeze([
  'proteinSurface',
  'cartoon',
  'chain',
  'selectedResidues',
  'pocket',
  'ligandAtoms',
  'ligandBonds',
  'crystalLigand',
  'metals',
  'hbonds',
]);

export const FREESTYLE_TARGET_META = Object.freeze({
  proteinSurface: Object.freeze({
    id: 'proteinSurface',
    label: 'Protein Surface',
    shortLabel: 'Surface',
    componentId: 'surface',
    supportsFiber: true,
    supportsYarn: false,
    supportsTexture: true,
  }),
  cartoon: Object.freeze({
    id: 'cartoon',
    label: 'Cartoon / Ribbon',
    shortLabel: 'Cartoon',
    componentId: 'cartoon',
    supportsFiber: false,
    supportsYarn: false,
    supportsTexture: true,
  }),
  chain: Object.freeze({
    id: 'chain',
    label: 'Per-Chain Override',
    shortLabel: 'Chains',
    componentId: 'cartoon',
    supportsFiber: false,
    supportsYarn: false,
    supportsTexture: true,
    isScopeLayer: true,
  }),
  selectedResidues: Object.freeze({
    id: 'selectedResidues',
    label: 'Selected Residues',
    shortLabel: 'Residues',
    componentId: 'pocket',
    supportsFiber: false,
    supportsYarn: false,
    supportsTexture: true,
    isScopeLayer: true,
  }),
  pocket: Object.freeze({
    id: 'pocket',
    label: 'Pocket Sticks',
    shortLabel: 'Pocket',
    componentId: 'pocket',
    supportsFiber: false,
    supportsYarn: false,
    supportsTexture: true,
  }),
  ligandAtoms: Object.freeze({
    id: 'ligandAtoms',
    label: 'Ligand Atoms',
    shortLabel: 'Lig Atoms',
    componentId: 'ligand',
    supportsFiber: true,
    supportsYarn: false,
    supportsTexture: true,
  }),
  ligandBonds: Object.freeze({
    id: 'ligandBonds',
    label: 'Ligand Bonds',
    shortLabel: 'Lig Bonds',
    componentId: 'ligand',
    supportsFiber: true,
    supportsYarn: true,
    supportsTexture: true,
  }),
  crystalLigand: Object.freeze({
    id: 'crystalLigand',
    label: 'Crystal Ligand',
    shortLabel: 'Crystal',
    componentId: 'crystalLigand',
    supportsFiber: false,
    supportsYarn: false,
    supportsTexture: true,
  }),
  metals: Object.freeze({
    id: 'metals',
    label: 'Metals & Ions',
    shortLabel: 'Metals',
    componentId: 'metals',
    supportsFiber: false,
    supportsYarn: false,
    supportsTexture: true,
  }),
  hbonds: Object.freeze({
    id: 'hbonds',
    label: 'H-Bonds & Contacts',
    shortLabel: 'H-Bonds',
    componentId: 'hbonds',
    supportsFiber: false,
    supportsYarn: false,
    supportsTexture: false,
  }),
});

export const FREESTYLE_MATERIAL_PRESETS = Object.freeze({
  custom: Object.freeze({
    id: 'custom',
    label: 'Custom PBR',
    albedo: '#cbd5e1',
    roughness: 0.42,
    metalness: 0.0,
    transmission: 0.0,
    ior: 1.48,
    thickness: 0.0,
    clearcoat: 0.08,
    clearcoatRoughness: 0.24,
    sheen: 0.0,
    sheenRoughness: 0.6,
    sheenColor: '#ffffff',
    anisotropy: 0.0,
    iridescence: 0.0,
    emissiveIntensity: 0.0,
    sssStrength: 0.0,
  }),
  gold: Object.freeze({
    id: 'gold',
    label: '24K Gold',
    albedo: '#f2be49',
    roughness: 0.14,
    metalness: 0.98,
    transmission: 0.0,
    ior: 1.5,
    thickness: 0.0,
    clearcoat: 0.35,
    clearcoatRoughness: 0.08,
    sheen: 0.0,
    sheenRoughness: 0.5,
    sheenColor: '#ffe8a3',
    anisotropy: 0.22,
    iridescence: 0.0,
    emissiveIntensity: 0.0,
    sssStrength: 0.0,
  }),
  chrome: Object.freeze({
    id: 'chrome',
    label: 'Mirror Chrome',
    albedo: '#e8eef5',
    roughness: 0.06,
    metalness: 1.0,
    transmission: 0.0,
    ior: 1.5,
    thickness: 0.0,
    clearcoat: 0.4,
    clearcoatRoughness: 0.04,
    sheen: 0.0,
    sheenRoughness: 0.5,
    sheenColor: '#ffffff',
    anisotropy: 0.3,
    iridescence: 0.0,
    emissiveIntensity: 0.0,
    sssStrength: 0.0,
  }),
  glass: Object.freeze({
    id: 'glass',
    label: 'Optical Glass',
    albedo: '#e2f4ff',
    roughness: 0.04,
    metalness: 0.0,
    transmission: 0.94,
    ior: 1.52,
    thickness: 2.4,
    attenuationColor: '#7dd3fc',
    attenuationDistance: 4.5,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    sheen: 0.0,
    sheenRoughness: 0.5,
    sheenColor: '#ffffff',
    anisotropy: 0.0,
    iridescence: 0.12,
    emissiveIntensity: 0.0,
    sssStrength: 0.0,
  }),
  ice: Object.freeze({
    id: 'ice',
    label: 'Glacial Ice',
    albedo: '#d8f3ff',
    roughness: 0.16,
    metalness: 0.0,
    transmission: 0.86,
    ior: 1.31,
    thickness: 3.4,
    attenuationColor: '#38bdf8',
    attenuationDistance: 4.2,
    clearcoat: 0.92,
    clearcoatRoughness: 0.07,
    sheen: 0.2,
    sheenRoughness: 0.6,
    sheenColor: '#e0f4ff',
    anisotropy: 0.0,
    iridescence: 0.15,
    emissiveIntensity: 0.0,
    sssStrength: 0.25,
    sssColor: '#bae6fd',
  }),
  porcelain: Object.freeze({
    id: 'porcelain',
    label: 'Glazed Porcelain',
    albedo: '#f6f8fc',
    roughness: 0.18,
    metalness: 0.0,
    transmission: 0.0,
    ior: 1.54,
    thickness: 0.0,
    clearcoat: 0.95,
    clearcoatRoughness: 0.05,
    sheen: 0.08,
    sheenRoughness: 0.45,
    sheenColor: '#ffffff',
    anisotropy: 0.0,
    iridescence: 0.0,
    emissiveIntensity: 0.0,
    sssStrength: 0.18,
    sssColor: '#ffe8d8',
  }),
  wood: Object.freeze({
    id: 'wood',
    label: 'Carved Walnut',
    albedo: '#8a552f',
    roughness: 0.44,
    metalness: 0.0,
    transmission: 0.0,
    ior: 1.48,
    thickness: 0.0,
    clearcoat: 0.28,
    clearcoatRoughness: 0.24,
    sheen: 0.1,
    sheenRoughness: 0.65,
    sheenColor: '#c99766',
    anisotropy: 0.25,
    iridescence: 0.0,
    emissiveIntensity: 0.0,
    sssStrength: 0.0,
  }),
  crystal: Object.freeze({
    id: 'crystal',
    label: 'Faceted Crystal',
    albedo: '#a78bfa',
    roughness: 0.04,
    metalness: 0.04,
    transmission: 0.84,
    ior: 1.72,
    thickness: 2.2,
    attenuationColor: '#7c3aed',
    attenuationDistance: 3.2,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    sheen: 0.0,
    sheenRoughness: 0.5,
    sheenColor: '#ede9fe',
    anisotropy: 0.0,
    iridescence: 0.35,
    emissiveIntensity: 0.0,
    sssStrength: 0.0,
    flatShading: true,
  }),
  moss: Object.freeze({
    id: 'moss',
    label: 'Velvet Moss',
    albedo: '#2f5e1e',
    roughness: 0.92,
    metalness: 0.0,
    transmission: 0.0,
    ior: 1.44,
    thickness: 0.0,
    clearcoat: 0.0,
    clearcoatRoughness: 0.6,
    sheen: 0.68,
    sheenRoughness: 0.58,
    sheenColor: '#a6e35f',
    anisotropy: 0.0,
    iridescence: 0.0,
    emissiveIntensity: 0.0,
    sssStrength: 0.14,
    sssColor: '#84cc16',
  }),
  lava: Object.freeze({
    id: 'lava',
    label: 'Volcanic Basalt',
    albedo: '#232024',
    roughness: 0.90,
    metalness: 0.05,
    transmission: 0.0,
    ior: 1.5,
    thickness: 0.0,
    clearcoat: 0.0,
    clearcoatRoughness: 0.5,
    sheen: 0.0,
    sheenRoughness: 0.7,
    sheenColor: '#ff5400',
    anisotropy: 0.0,
    iridescence: 0.0,
    emissiveColor: '#ff5400',
    emissiveIntensity: 0.0,
    sssStrength: 0.0,
  }),
  wool: Object.freeze({
    id: 'wool',
    label: 'Soft Wool',
    albedo: '#138a7e',
    roughness: 0.92,
    metalness: 0.0,
    transmission: 0.0,
    ior: 1.45,
    thickness: 0.0,
    clearcoat: 0.0,
    clearcoatRoughness: 0.6,
    sheen: 0.42,
    sheenRoughness: 0.66,
    sheenColor: '#7beee0',
    anisotropy: 0.0,
    iridescence: 0.0,
    emissiveIntensity: 0.0,
    sssStrength: 0.08,
    sssColor: '#38dec9',
  }),
  felt: Object.freeze({
    id: 'felt',
    label: 'Needle Felt',
    albedo: '#ff7a45',
    roughness: 0.89,
    metalness: 0.0,
    transmission: 0.0,
    ior: 1.45,
    thickness: 0.0,
    clearcoat: 0.0,
    clearcoatRoughness: 0.6,
    sheen: 0.48,
    sheenRoughness: 0.62,
    sheenColor: '#ffd2b5',
    anisotropy: 0.0,
    iridescence: 0.0,
    emissiveIntensity: 0.0,
    sssStrength: 0.06,
    sssColor: '#ffad82',
  }),
  yarn: Object.freeze({
    id: 'yarn',
    label: 'Spun Yarn',
    albedo: '#ff7540',
    roughness: 0.84,
    metalness: 0.0,
    transmission: 0.0,
    ior: 1.46,
    thickness: 0.0,
    clearcoat: 0.0,
    clearcoatRoughness: 0.6,
    sheen: 0.64,
    sheenRoughness: 0.56,
    sheenColor: '#ffd9c4',
    anisotropy: 0.35,
    iridescence: 0.0,
    emissiveIntensity: 0.0,
    sssStrength: 0.0,
  }),
  paper: Object.freeze({
    id: 'paper',
    label: 'Origami Paper',
    albedo: '#f2ece0',
    roughness: 0.94,
    metalness: 0.0,
    transmission: 0.0,
    ior: 1.44,
    thickness: 0.0,
    clearcoat: 0.0,
    clearcoatRoughness: 0.8,
    sheen: 0.14,
    sheenRoughness: 0.8,
    sheenColor: '#ffffff',
    anisotropy: 0.0,
    iridescence: 0.0,
    emissiveIntensity: 0.0,
    sssStrength: 0.12,
    sssColor: '#fff7e8',
    flatShading: true,
  }),
  chocolate: Object.freeze({
    id: 'chocolate',
    label: 'Tempered Chocolate',
    albedo: '#4b2413',
    roughness: 0.32,
    metalness: 0.0,
    transmission: 0.0,
    ior: 1.52,
    thickness: 0.0,
    clearcoat: 0.66,
    clearcoatRoughness: 0.15,
    sheen: 0.14,
    sheenRoughness: 0.58,
    sheenColor: '#8d5135',
    anisotropy: 0.0,
    iridescence: 0.0,
    emissiveIntensity: 0.0,
    sssStrength: 0.16,
    sssColor: '#7c3a1d',
  }),
  pearl: Object.freeze({
    id: 'pearl',
    label: 'Iridescent Pearl',
    albedo: '#eef4ff',
    roughness: 0.14,
    metalness: 0.08,
    transmission: 0.0,
    ior: 1.56,
    thickness: 0.0,
    clearcoat: 0.95,
    clearcoatRoughness: 0.06,
    sheen: 0.32,
    sheenRoughness: 0.38,
    sheenColor: '#e0f2fe',
    anisotropy: 0.0,
    iridescence: 0.92,
    iridescenceIor: 1.42,
    iridescenceThicknessNm: 420,
    emissiveIntensity: 0.0,
    sssStrength: 0.14,
    sssColor: '#f5d0fe',
  }),
  neon: Object.freeze({
    id: 'neon',
    label: 'Emissive Neon',
    albedo: '#00d4ff',
    roughness: 0.18,
    metalness: 0.0,
    transmission: 0.0,
    ior: 1.48,
    thickness: 0.0,
    clearcoat: 0.45,
    clearcoatRoughness: 0.1,
    sheen: 0.0,
    sheenRoughness: 0.5,
    sheenColor: '#67e8f9',
    anisotropy: 0.0,
    iridescence: 0.18,
    emissiveColor: '#00d4ff',
    emissiveIntensity: 1.45,
    sssStrength: 0.0,
  }),
});

export const FREESTYLE_MATERIAL_PRESET_LIST = Object.freeze(
  Object.values(FREESTYLE_MATERIAL_PRESETS)
);

export const FREESTYLE_TEXTURE_KINDS = Object.freeze([
  { id: 'none', label: 'None' },
  { id: 'noise', label: 'Perlin Noise' },
  { id: 'voronoi', label: 'Voronoi Cells' },
  { id: 'wood', label: '3D Wood Grain' },
  { id: 'velvet', label: 'Velvet Weave' },
  { id: 'grain', label: 'Micro-Grain' },
  { id: 'brushed', label: 'Brushed Metal' },
  { id: 'frost', label: 'Frost Rime' },
  { id: 'moss', label: 'Botanical Moss' },
  { id: 'crystal', label: 'Crystal Facets' },
  { id: 'lava', label: 'Lava Cracks' },
  { id: 'origami', label: 'Paper Fold' },
  { id: 'scratches', label: 'Micro-Scratches' },
  { id: 'micro-bump', label: 'Fine Bump' },
]);

export const FREESTYLE_FIBER_KINDS = Object.freeze([
  { id: 'none', label: 'None' },
  { id: 'fur', label: '3D Wool / Fur Strands' },
  { id: 'felt', label: 'Needle-Felted Fibers' },
  { id: 'yarn', label: 'Twisted Braided Yarn' },
  { id: 'plush', label: 'Combed Plush Pile' },
  { id: 'moss', label: '3D Moss Cushions' },
  { id: 'crystal', label: '3D Crystal Clusters' },
  { id: 'frost', label: '3D Frost Rime' },
  { id: 'stitches', label: 'Fabric Stitches' },
]);

export const FREESTYLE_HDRI_PRESETS = Object.freeze([
  { id: 'studio-soft', label: 'Studio Softbox', engineHdri: 'sculpted-studio' },
  { id: 'dark-jewel', label: 'Dark Jewel Rim', engineHdri: 'dark-jewel' },
  { id: 'warm-studio', label: 'Warm Gallery', engineHdri: 'warm-studio' },
  { id: 'light-lab', label: 'Bright Daylight Lab', engineHdri: 'light-lab' },
  { id: 'cool-rim', label: 'Glacial Rim Light', engineHdri: 'soft-depth' },
  { id: 'dramatic-noir', label: 'Dramatic Noir', engineHdri: 'dark-jewel' },
  { id: 'custom-file', label: 'Custom Local HDRI (.hdr / image)', engineHdri: 'custom-file' },
]);

export const FREESTYLE_COMPOSITION_GUIDES = Object.freeze([
  { id: 'none', label: 'Off' },
  { id: 'thirds', label: 'Rule of Thirds' },
  { id: 'golden', label: 'Golden Ratio (φ)' },
  { id: 'center-cross', label: 'Center Crosshair' },
  { id: 'safe-frame', label: 'Print Safe Frame' },
]);

export const FREESTYLE_TONE_MAPPING_OPTIONS = Object.freeze([
  { id: 'agx', label: 'AgX (Filmic Neutral)' },
  { id: 'aces', label: 'ACES Filmic' },
  { id: 'neutral', label: 'Neutral Linear' },
]);

function clampNum(v, min, max, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function normHex(v, fallback = '#18a595') {
  if (typeof v === 'string') {
    const s = v.trim();
    if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toLowerCase();
    if (/^#[0-9a-fA-F]{3}$/.test(s)) {
      return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`.toLowerCase();
    }
  }
  return String(fallback || '#18a595').toLowerCase();
}

function freestyleKelvinToHex(kelvin = 6500) {
  const k = clampNum(kelvin, 1800, 12000, 6500) / 100;
  let r;
  let g;
  let b;
  if (k <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(Math.max(1, k)) - 161.1195681661;
    b = k <= 19 ? 0 : 138.5177312231 * Math.log(Math.max(1, k - 10)) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(k - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(k - 60, -0.0755148492);
    b = 255;
  }
  const toHex = (c) => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function createDefaultFreestyleMaterial(presetId = 'custom', overrides = {}) {
  const p = FREESTYLE_MATERIAL_PRESETS[presetId] || FREESTYLE_MATERIAL_PRESETS.custom;
  return {
    presetId: p.id,
    baseMaterialId: overrides.baseMaterialId || null,
    subPresetId: overrides.subPresetId || null,
    rawAlbedo: overrides.rawAlbedo ? normHex(overrides.rawAlbedo, '#cbd5e1') : null,
    colorMode: overrides.colorMode || 'uniform', // uniform | cpk | chain | secondary | hydrophobicity | scientific
    albedo: normHex(overrides.albedo ?? p.albedo, '#cbd5e1'),
    opacity: clampNum(overrides.opacity ?? 1.0, 0.05, 1.0, 1.0),
    roughness: clampNum(overrides.roughness ?? p.roughness, 0.0, 1.0, 0.42),
    metalness: clampNum(overrides.metalness ?? p.metalness, 0.0, 1.0, 0.0),
    transmission: clampNum(overrides.transmission ?? p.transmission, 0.0, 1.0, 0.0),
    ior: clampNum(overrides.ior ?? p.ior, 1.0, 2.5, 1.48),
    thickness: clampNum(overrides.thickness ?? p.thickness, 0.0, 8.0, 0.0),
    attenuationColor: normHex(overrides.attenuationColor ?? p.attenuationColor, '#7dd3fc'),
    attenuationDistance: clampNum(overrides.attenuationDistance ?? p.attenuationDistance ?? 4.5, 0.2, 20.0, 4.5),
    clearcoat: clampNum(overrides.clearcoat ?? p.clearcoat, 0.0, 1.0, 0.0),
    clearcoatRoughness: clampNum(overrides.clearcoatRoughness ?? p.clearcoatRoughness, 0.0, 1.0, 0.2),
    sheen: clampNum(overrides.sheen ?? p.sheen, 0.0, 1.0, 0.0),
    sheenRoughness: clampNum(overrides.sheenRoughness ?? p.sheenRoughness, 0.0, 1.0, 0.6),
    sheenColor: normHex(overrides.sheenColor ?? p.sheenColor, '#ffffff'),
    anisotropy: clampNum(overrides.anisotropy ?? p.anisotropy, 0.0, 1.0, 0.0),
    anisotropyRotationDeg: clampNum(overrides.anisotropyRotationDeg ?? 0, 0, 360, 0),
    iridescence: clampNum(overrides.iridescence ?? p.iridescence, 0.0, 1.0, 0.0),
    iridescenceIor: clampNum(overrides.iridescenceIor ?? p.iridescenceIor ?? 1.42, 1.0, 2.4, 1.42),
    iridescenceThicknessNm: clampNum(overrides.iridescenceThicknessNm ?? p.iridescenceThicknessNm ?? 400, 100, 900, 400),
    emissiveColor: normHex(overrides.emissiveColor ?? p.emissiveColor ?? p.albedo, '#00d4ff'),
    emissiveIntensity: clampNum(overrides.emissiveIntensity ?? p.emissiveIntensity ?? 0.0, 0.0, 4.0, 0.0),
    sssStrength: clampNum(overrides.sssStrength ?? p.sssStrength ?? 0.0, 0.0, 1.0, 0.0),
    sssColor: normHex(overrides.sssColor ?? p.sssColor, '#ffd1b3'),
    sssRadius: clampNum(overrides.sssRadius ?? 1.2, 0.1, 5.0, 1.2),
    scatterAnisotropy: clampNum(overrides.scatterAnisotropy ?? p.scatterAnisotropy ?? 0.32, -0.9, 0.9, 0.32),
    normalStrength: clampNum(overrides.normalStrength ?? 0.45, 0.0, 2.0, 0.45),
    flatShading: Boolean(overrides.flatShading ?? p.flatShading ?? false),
  };
}

export function createDefaultFreestyleTexture(overrides = {}) {
  return {
    enabled: Boolean(overrides.enabled ?? false),
    kind: typeof overrides.kind === 'string' && FREESTYLE_TEXTURE_KINDS.some((k) => k.id === overrides.kind) ? overrides.kind : 'none',
    scale: clampNum(overrides.scale ?? 2.2, 0.1, 12.0, 2.2),
    rotationDeg: clampNum(overrides.rotationDeg ?? 0, 0, 360, 0),
    offsetX: clampNum(overrides.offsetX ?? 0, -5, 5, 0),
    offsetY: clampNum(overrides.offsetY ?? 0, -5, 5, 0),
    seed: Math.round(clampNum(overrides.seed ?? 42, 0, 999999, 42)),
    objectSpace: overrides.objectSpace !== false,
    strength: clampNum(overrides.strength ?? 0.65, 0.0, 2.0, 0.65),
    colorA: normHex(overrides.colorA, '#1e3a5f'),
    colorB: normHex(overrides.colorB, '#18a595'),
    colorC: normHex(overrides.colorC, '#f8fafc'),
    blendMode: ['multiply', 'mix', 'add', 'overlay'].includes(overrides.blendMode) ? overrides.blendMode : 'mix',
    maskMode: ['all', 'pocket-outside', 'crevice-ao', 'curvature'].includes(overrides.maskMode) ? overrides.maskMode : 'all',
    maskThreshold: clampNum(overrides.maskThreshold ?? 0.45, 0.0, 1.0, 0.45),
    scratchIntensity: clampNum(overrides.scratchIntensity ?? 0.0, 0.0, 1.0, 0.0),
  };
}

export function createDefaultFreestyleFiber(targetId = 'proteinSurface', overrides = {}) {
  const isBonds = targetId === 'ligandBonds';
  const isAtoms = targetId === 'ligandAtoms';
  return {
    enabled: Boolean(overrides.enabled ?? false),
    kind:
      typeof overrides.kind === 'string' && FREESTYLE_FIBER_KINDS.some((k) => k.id === overrides.kind)
        ? overrides.kind
        : isBonds
          ? 'yarn'
          : isAtoms
            ? 'felt'
            : 'fur',
    length: clampNum(overrides.length ?? (isAtoms ? 0.24 : 0.68), 0.05, 2.5, isAtoms ? 0.24 : 0.68),
    density: clampNum(overrides.density ?? (isBonds ? 1.0 : 0.9), 0.0, 1.5, isBonds ? 1.0 : 0.9),
    thickness: clampNum(overrides.thickness ?? (isAtoms ? 0.044 : isBonds ? 0.088 : 0.068), 0.015, 0.22, 0.068),
    segments: Math.round(clampNum(overrides.segments ?? 5, 2, 12, 5)),
    seed: Math.round(clampNum(overrides.seed ?? 42, 0, 999999, 42)),
    bend: clampNum(overrides.bend ?? 0.45, 0.0, 1.0, 0.45),
    curl: clampNum(overrides.curl ?? (isAtoms ? 0.72 : 0.44), 0.0, 1.0, 0.44),
    clumping: clampNum(overrides.clumping ?? 0.48, 0.0, 1.0, 0.48),
    fuzziness: clampNum(overrides.fuzziness ?? 0.36, 0.0, 1.0, 0.36),
    randomness: clampNum(overrides.randomness ?? 0.35, 0.0, 1.0, 0.35),
    surfaceAlign: clampNum(overrides.surfaceAlign ?? 0.22, 0.0, 1.0, 0.22),
    rootColor: normHex(overrides.rootColor, isBonds || isAtoms ? '#e05624' : '#0a5850'),
    tipColor: normHex(overrides.tipColor, isBonds || isAtoms ? '#ffad82' : '#38dec9'),
    yarnStrands: Math.round(clampNum(overrides.yarnStrands ?? 3, 1, 12, 3)),
    yarnTwist: clampNum(overrides.yarnTwist ?? 2.0, 0.0, 4.0, 2.0),
    yarnTwistDir: Number(overrides.yarnTwistDir) < 0 ? -1 : 1,
    yarnBraided: overrides.yarnBraided !== false,
    cpkBlend: clampNum(overrides.cpkBlend ?? 0.0, 0.0, 1.0, 0.0),
    pocketClearance: clampNum(overrides.pocketClearance ?? 4.5, 0.0, 8.0, 4.5),
    wind: {
      enabled: Boolean(overrides.wind?.enabled ?? false),
      strength: clampNum(overrides.wind?.strength ?? 0.35, 0.0, 1.0, 0.35),
      speed: clampNum(overrides.wind?.speed ?? 1.0, 0.2, 3.0, 1.0),
      directionDeg: ((clampNum(overrides.wind?.directionDeg ?? 35, -360, 720, 35) % 360) + 360) % 360,
      phaseSec: clampNum(overrides.wind?.phaseSec ?? 0.0, 0.0, 10.0, 0.0),
    },
  };
}

export function createDefaultFreestyleTargetLayer(targetId, idx = 0, overrides = {}) {
  const meta = FREESTYLE_TARGET_META[targetId] || FREESTYLE_TARGET_META.proteinSurface;
  const defaultVisible =
    targetId === 'proteinSurface' ||
    targetId === 'ligandAtoms' ||
    targetId === 'ligandBonds' ||
    targetId === 'metals';
  const defaultMatPreset =
    targetId === 'metals' ? 'chrome' : targetId === 'ligandAtoms' || targetId === 'ligandBonds' ? 'custom' : 'custom';
  const defaultColorMode =
    targetId === 'ligandAtoms' || targetId === 'ligandBonds' || targetId === 'pocket' || targetId === 'metals'
      ? 'cpk'
      : targetId === 'cartoon'
        ? 'chain'
        : 'uniform';
  return {
    id: meta.id,
    label: overrides.label || meta.label,
    visible: overrides.visible !== undefined ? Boolean(overrides.visible) : defaultVisible,
    locked: Boolean(overrides.locked ?? false),
    solo: Boolean(overrides.solo ?? false),
    bypass: Boolean(overrides.bypass ?? false),
    order: Number.isFinite(Number(overrides.order)) ? Math.trunc(Number(overrides.order)) : idx,
    materialEnabled: overrides.materialEnabled !== false,
    material: createDefaultFreestyleMaterial(overrides.material?.presetId || defaultMatPreset, {
      colorMode: defaultColorMode,
      ...(overrides.material || {}),
    }),
    texture: createDefaultFreestyleTexture(overrides.texture || {}),
    fiber: createDefaultFreestyleFiber(meta.id, overrides.fiber || {}),
  };
}

export function createDefaultFreestyleLighting(overrides = {}) {
  const defLights = [
    { id: 'key', label: 'Key Light', enabled: true, color: '#fff8ec', kelvin: 5800, useKelvin: false, intensity: 1.85, size: 1.15, azimuthDeg: -36, elevationDeg: 42, distance: 1.0 },
    { id: 'fill', label: 'Fill Light', enabled: true, color: '#dceeff', kelvin: 7400, useKelvin: false, intensity: 0.62, size: 1.55, azimuthDeg: 52, elevationDeg: 8, distance: 1.12 },
    { id: 'rim', label: 'Rim Light', enabled: true, color: '#bfe6ff', kelvin: 8200, useKelvin: false, intensity: 1.55, size: 1.0, azimuthDeg: 146, elevationDeg: 34, distance: 1.05 },
  ];
  const rawLights = Array.isArray(overrides.lights) && overrides.lights.length > 0 ? overrides.lights : defLights;
  const lights = rawLights.slice(0, 6).map((l, idx) => {
    const dl = defLights[idx] || {
      id: `accent${idx - 2}`,
      label: `Accent ${idx - 2}`,
      enabled: true,
      color: '#ffffff',
      kelvin: 6500,
      useKelvin: false,
      intensity: 1.0,
      size: 1.0,
      azimuthDeg: (idx * 65) % 360 - 180,
      elevationDeg: 25,
      distance: 1.1,
    };
    const useKelvin = Boolean(l?.useKelvin);
    const kelvin = Math.round(clampNum(l?.kelvin ?? dl.kelvin, 1800, 12000, dl.kelvin));
    return {
      id: typeof l?.id === 'string' && l.id.trim() ? l.id.trim() : dl.id,
      label: typeof l?.label === 'string' && l.label.trim() ? l.label.trim() : dl.label,
      enabled: l?.enabled !== undefined ? Boolean(l.enabled) : dl.enabled,
      color: useKelvin ? freestyleKelvinToHex(kelvin) : normHex(l?.color, dl.color),
      kelvin,
      useKelvin,
      intensity: clampNum(l?.intensity ?? dl.intensity, 0.0, 6.0, dl.intensity),
      size: clampNum(l?.size ?? dl.size, 0.2, 3.0, dl.size),
      webglScale: clampNum(l?.webglScale ?? 1.0, 0.05, 25.0, 1.0),
      azimuthDeg: clampNum(l?.azimuthDeg ?? l?.azimuth ?? dl.azimuthDeg, -180, 180, dl.azimuthDeg),
      elevationDeg: clampNum(l?.elevationDeg ?? l?.elevation ?? dl.elevationDeg, -75, 85, dl.elevationDeg),
      distance: clampNum(l?.distance ?? dl.distance, 0.5, 2.5, dl.distance),
    };
  });
  return {
    lights,
    lockToCamera: overrides.lockToCamera !== false,
    castShadows: overrides.castShadows !== false,
    shadowStrength: clampNum(overrides.shadowStrength ?? 0.54, 0.0, 1.0, 0.54),
    shadowSoftness: clampNum(overrides.shadowSoftness ?? 1.0, 0.2, 3.0, 1.0),
    ambientOcclusion: clampNum(overrides.ambientOcclusion ?? 0.68, 0.0, 1.0, 0.68),
    hdriPreset:
      typeof overrides.hdriPreset === 'string' && FREESTYLE_HDRI_PRESETS.some((h) => h.id === overrides.hdriPreset)
        ? overrides.hdriPreset
        : 'studio-soft',
    hdriCustomName: typeof overrides.hdriCustomName === 'string' && overrides.hdriCustomName ? overrides.hdriCustomName : null,
    hdriCustomDataUrl: typeof overrides.hdriCustomDataUrl === 'string' && overrides.hdriCustomDataUrl ? overrides.hdriCustomDataUrl : null,
    hdriRotationDeg: ((clampNum(overrides.hdriRotationDeg ?? 0, -360, 720, 0) % 360) + 360) % 360,
    hdriIntensity: clampNum(overrides.hdriIntensity ?? 0.78, 0.0, 3.0, 0.78),
    hdriVisible: Boolean(overrides.hdriVisible ?? false),
    backgroundMode: ['solid', 'gradient', 'transparent', 'hdri'].includes(overrides.backgroundMode)
      ? overrides.backgroundMode
      : 'solid',
    backgroundColor: normHex(overrides.backgroundColor, '#0b1a36'),
    backgroundGradientTop: normHex(overrides.backgroundGradientTop, '#0f274a'),
    backgroundGradientBottom: normHex(overrides.backgroundGradientBottom, '#050b18'),
    backgroundGradientAngleDeg: ((clampNum(overrides.backgroundGradientAngleDeg ?? 180, -360, 720, 180) % 360) + 360) % 360,
  };
}

export function createDefaultFreestyleCameraOptics(overrides = {}) {
  return {
    projection: overrides.projection === 'orthographic' ? 'orthographic' : 'perspective',
    fovDeg: clampNum(overrides.fovDeg ?? 36, 10, 120, 36),
    orthoScale: clampNum(overrides.orthoScale ?? 42, 6, 240, 42),
    dofEnabled: Boolean(overrides.dofEnabled ?? false),
    focusDistance:
      overrides.focusDistance != null && Number.isFinite(Number(overrides.focusDistance))
        ? clampNum(overrides.focusDistance, 0.5, 400, null)
        : null,
    focusOffset: clampNum(overrides.focusOffset ?? 0, -60, 60, 0),
    dofFStop: clampNum(overrides.dofFStop ?? 5.6, 0.7, 22.0, 5.6),
    rollDeg: clampNum(overrides.rollDeg ?? 0, -180, 180, 0),
    cameraLocked: Boolean(overrides.cameraLocked ?? false),
    carveLigandCavity: Boolean(overrides.carveLigandCavity ?? false),
    guides: FREESTYLE_COMPOSITION_GUIDES.some((g) => g.id === overrides.guides) ? overrides.guides : 'none',
    slabEnabled: Boolean(overrides.slabEnabled ?? false),
    slabNearOffset: clampNum(overrides.slabNearOffset ?? -24, -120, 120, -24),
    slabFarOffset: clampNum(overrides.slabFarOffset ?? 24, -120, 120, 24),
    sliceMode: normalizeSliceMode(overrides.sliceMode),
    sliceOffset: clampNum(overrides.sliceOffset ?? 0, -50, 50, 0),
    sliceThickness: clampNum(overrides.sliceThickness ?? 12, 2, 60, 12),
    sliceInvert: Boolean(overrides.sliceInvert ?? false),
    sliceAffectAtoms: Boolean(overrides.sliceAffectAtoms ?? false),
    fogEnabled: Boolean(overrides.fogEnabled ?? false),
    fogFrontIntensity: clampNum(overrides.fogFrontIntensity ?? 0.2, 0.0, 1.0, 0.2),
    fogBackIntensity: clampNum(overrides.fogBackIntensity ?? 0.55, 0.0, 1.0, 0.55),
    fogClearHalfWidth: clampNum(overrides.fogClearHalfWidth ?? 8.0, 1.0, 40.0, 8.0),
    fogColor: overrides.fogColor ? normHex(overrides.fogColor, '#0b1a36') : null,
    savedCameras: Array.isArray(overrides.savedCameras)
      ? overrides.savedCameras.slice(0, 12).filter((c) => c && Array.isArray(c.position) && Array.isArray(c.target))
      : [],
  };
}

export function createDefaultFreestyleRender(overrides = {}) {
  return {
    samples: Math.round(clampNum(overrides.samples ?? 96, 1, 4096, 96)),
    maxBounces: Math.round(clampNum(overrides.maxBounces ?? 10, 1, 16, 10)),
    maxTransparentBounces: Math.round(clampNum(overrides.maxTransparentBounces ?? 16, 1, 32, 16)),
    maxSubsurfaceBounces: Math.round(clampNum(overrides.maxSubsurfaceBounces ?? 128, 0, 256, 128)),
    clampIndirect: clampNum(overrides.clampIndirect ?? 8.0, 0.0, 32.0, 8.0),
    filterGlossyFactor: clampNum(overrides.filterGlossyFactor ?? 0.8, 0.0, 2.0, 0.8),
    previewScale: clampNum(overrides.previewScale ?? 1.0, 0.25, 1.0, 1.0),
    adaptivePreview: overrides.adaptivePreview !== false,
    adaptiveFrameBudgetMs: Math.round(clampNum(overrides.adaptiveFrameBudgetMs ?? 18, 8, 60, 18)),
    oidnEnabled: overrides.oidnEnabled !== false,
    oidnCompareMode: ['after', 'before', 'split'].includes(overrides.oidnCompareMode) ? overrides.oidnCompareMode : 'after',
    oidnSplitPos: clampNum(overrides.oidnSplitPos ?? 0.5, 0.05, 0.95, 0.5),
  };
}

export function createDefaultFreestylePostFx(overrides = {}) {
  return {
    toneMapping: ['agx', 'aces', 'neutral'].includes(overrides.toneMapping) ? overrides.toneMapping : 'agx',
    exposure: clampNum(overrides.exposure ?? 0.0, -3.0, 3.0, 0.0),
    whiteBalanceK: Math.round(clampNum(overrides.whiteBalanceK ?? 6500, 2500, 11000, 6500)),
    contrast: clampNum(overrides.contrast ?? 1.0, 0.5, 1.6, 1.0),
    saturation: clampNum(overrides.saturation ?? 1.0, 0.0, 2.0, 1.0),
    bloomEnabled: Boolean(overrides.bloomEnabled ?? false),
    bloomIntensity: clampNum(overrides.bloomIntensity ?? 0.35, 0.0, 1.5, 0.35),
    bloomThreshold: clampNum(overrides.bloomThreshold ?? 0.78, 0.3, 1.5, 0.78),
    vignetteIntensity: clampNum(overrides.vignetteIntensity ?? 0.0, 0.0, 1.0, 0.0),
    includeLabels: Boolean(overrides.includeLabels ?? false),
    exportWidth: Math.round(clampNum(overrides.exportWidth ?? 1920, 640, 8192, 1920)),
    exportHeight: Math.round(clampNum(overrides.exportHeight ?? 1080, 480, 8192, 1080)),
    exportDpi: Math.round(clampNum(overrides.exportDpi ?? 300, 72, 600, 300)),
    exportFormat: overrides.exportFormat === 'webp' ? 'webp' : 'png',
    exportAuxPasses: {
      albedo: Boolean(overrides.exportAuxPasses?.albedo ?? false),
      normal: Boolean(overrides.exportAuxPasses?.normal ?? false),
      depth: Boolean(overrides.exportAuxPasses?.depth ?? false),
    },
  };
}

export function createNeutralFreestyleDraft(overrides = {}) {
  const targets = {};
  FREESTYLE_TARGET_IDS.forEach((tid, idx) => {
    targets[tid] = createDefaultFreestyleTargetLayer(tid, idx, overrides.targets?.[tid] || {});
  });
  // F07: Enforce strictly unique, dense 0..N-1 layer ordering so neighbor swaps are always deterministic
  const orderedIds = [...FREESTYLE_TARGET_IDS].sort(
    (a, b) =>
      (Number(targets[a].order) - Number(targets[b].order)) ||
      (FREESTYLE_TARGET_IDS.indexOf(a) - FREESTYLE_TARGET_IDS.indexOf(b))
  );
  orderedIds.forEach((tid, denseIdx) => {
    targets[tid].order = denseIdx;
  });
  return {
    version: FREESTYLE_DRAFT_VERSION,
    name: typeof overrides.name === 'string' && overrides.name.trim() ? overrides.name.trim() : 'Untitled Freestyle Look',
    entryOrigin: ['current-look', 'neutral', 'preset', 'loaded-look'].includes(overrides.entryOrigin)
      ? overrides.entryOrigin
      : 'neutral',
    sourceStyleId: typeof overrides.sourceStyleId === 'string' ? overrides.sourceStyleId : null,
    dirty: Boolean(overrides.dirty ?? false),
    quality: ['preview', 'balanced', 'final'].includes(overrides.quality) ? overrides.quality : 'balanced',
    seed: Math.round(clampNum(overrides.seed ?? 42, 0, 999999, 42)),
    activeTargetId: FREESTYLE_TARGET_IDS.includes(overrides.activeTargetId) ? overrides.activeTargetId : 'proteinSurface',
    selectedTargetIds: Array.isArray(overrides.selectedTargetIds)
      ? overrides.selectedTargetIds.filter((id) => FREESTYLE_TARGET_IDS.includes(id))
      : ['proteinSurface'],
    targets,
    chainOverrides:
      overrides.chainOverrides && typeof overrides.chainOverrides === 'object' && !Array.isArray(overrides.chainOverrides)
        ? Object.fromEntries(
            Object.entries(overrides.chainOverrides).map(([cid, layer]) => {
              const rawLayer = layer && typeof layer === 'object' ? layer : {};
              // Accept both full Freestyle target layers ({ material: { albedo, ... } }) and flat material shorthand ({ albedo, roughness, ... })
              const normalizedInput =
                rawLayer.material || rawLayer.texture || rawLayer.fiber
                  ? { ...rawLayer, label: `Chain ${cid}` }
                  : {
                      visible: true,
                      label: `Chain ${cid}`,
                      material: { colorMode: 'uniform', ...rawLayer },
                    };
              return [String(cid), createDefaultFreestyleTargetLayer('chain', 2, normalizedInput)];
            })
          )
        : {},
    activeChainId: typeof overrides.activeChainId === 'string' && overrides.activeChainId ? overrides.activeChainId : null,
    residueScope: {
      mode: overrides.residueScope?.mode === 'inverted' ? 'inverted' : 'selected',
      keys: Array.isArray(overrides.residueScope?.keys)
        ? overrides.residueScope.keys.map((k) => String(k).trim()).filter(Boolean)
        : [],
    },
    lighting: createDefaultFreestyleLighting(overrides.lighting || {}),
    cameraOptics: createDefaultFreestyleCameraOptics(overrides.cameraOptics || {}),
    render: createDefaultFreestyleRender(overrides.render || {}),
    postFx: createDefaultFreestylePostFx(overrides.postFx || {}),
    variants: Array.isArray(overrides.variants) ? overrides.variants.slice(0, 12) : [],
    pinnedControls: Array.isArray(overrides.pinnedControls) ? overrides.pinnedControls.slice(0, 24) : [],
  };
}

export function normalizeFreestyleDraft(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return createNeutralFreestyleDraft();
  }
  return createNeutralFreestyleDraft(raw);
}

/**
 * 1:1 Preset-to-Freestyle converter (`Edit in Freestyle` / `Use current look`).
 * Copies the active Artistic style's exact surface/ligand/bond material, texture, fiber/yarn,
 * lighting rig, background, camera optics, and quality so entering Freestyle produces a
 * visually faithful starting frame without unexpected jumps.
 */
export function createFreestyleDraftFromAppearance(appearance) {
  const profile = normalizeArtisticProfile(appearance?.artisticProfile);
  const style = getArtisticStyleDef(profile.styleId);
  const ek = style.effectKind;
  const surfT = profile.targets?.proteinSurface || {};
  const atomT = profile.targets?.ligandAtoms || {};
  const bondT = profile.targets?.ligandBonds || {};
  const compVis = profile.componentVisibility || style.defaultVisibility || {};
  const vo = appearance?.viewOptics || {};

  const presetMap = {
    'fur-wool': { surf: 'wool', atom: 'felt', bond: 'yarn', tex: 'velvet', fibS: 'fur', fibA: 'felt', fibB: 'yarn' },
    frozen: { surf: 'ice', atom: 'neon', bond: 'neon', tex: 'frost', fibS: 'frost', fibA: 'none', fibB: 'none' },
    chocolate: { surf: 'chocolate', atom: 'porcelain', bond: 'chocolate', tex: 'grain', fibS: 'none', fibA: 'none', fibB: 'none' },
    'carved-wood': { surf: 'wood', atom: 'gold', bond: 'gold', tex: 'wood', fibS: 'none', fibA: 'none', fibB: 'none' },
    'soap-bubble': { surf: 'pearl', atom: 'glass', bond: 'glass', tex: 'none', fibS: 'none', fibA: 'none', fibB: 'none' },
    'living-moss': { surf: 'moss', atom: 'moss', bond: 'moss', tex: 'moss', fibS: 'moss', fibA: 'none', fibB: 'none' },
    porcelain: { surf: 'porcelain', atom: 'porcelain', bond: 'porcelain', tex: 'none', fibS: 'none', fibA: 'none', fibB: 'none' },
    'crystal-cave': { surf: 'crystal', atom: 'glass', bond: 'glass', tex: 'crystal', fibS: 'crystal', fibA: 'none', fibB: 'none' },
    neon: { surf: 'glass', atom: 'neon', bond: 'neon', tex: 'none', fibS: 'none', fibA: 'none', fibB: 'none' },
    plush: { surf: 'wool', atom: 'felt', bond: 'yarn', tex: 'velvet', fibS: 'plush', fibA: 'felt', fibB: 'none' },
    lava: { surf: 'lava', atom: 'neon', bond: 'neon', tex: 'lava', fibS: 'none', fibA: 'none', fibB: 'none' },
    origami: { surf: 'paper', atom: 'paper', bond: 'paper', tex: 'origami', fibS: 'none', fibA: 'none', fibB: 'none' },
  };
  const m = presetMap[ek] || presetMap['fur-wool'];

  const base = createNeutralFreestyleDraft({
    name: `${style.shortTitle} (Freestyle)`,
    entryOrigin: 'current-look',
    sourceStyleId: style.id,
    dirty: false,
    quality: profile.quality,
    seed: profile.seed,
  });

  const scaleAttenForThick = (rawDist, rawThick) => {
    const t = Number(rawThick ?? 0);
    const d = Number(rawDist ?? 4.5);
    if (!Number.isFinite(d)) return 4.5;
    if (!Number.isFinite(t) || t <= 0.001) return clampNum(d, 0.2, 20.0, 4.5);
    return clampNum(d * (t / 2.0), 0.2, 20.0, d);
  };

  // Protein Surface
  const surfThick = style.surfaceBase?.thickness ?? 0.0;
  base.targets.proteinSurface = createDefaultFreestyleTargetLayer('proteinSurface', 0, {
    visible: compVis.surface !== false,
    material: {
      presetId: m.surf,
      colorMode: surfT.colorSource === 'scientific' ? 'scientific' : 'uniform',
      albedo: style.surfaceBase?.color || surfT.tipColor || '#138a7e',
      roughness: style.surfaceBase?.roughness ?? 0.65,
      metalness: style.surfaceBase?.metalness ?? 0.0,
      transmission: style.surfaceBase?.transmission ?? 0.0,
      ior: style.surfaceBase?.ior ?? 1.48,
      thickness: surfThick,
      attenuationColor: style.surfaceBase?.attenuationColor || '#38bdf8',
      attenuationDistance: scaleAttenForThick(style.surfaceBase?.attenuationDistance ?? 4.5, surfThick),
      clearcoat: style.surfaceBase?.clearcoat ?? 0.0,
      clearcoatRoughness: style.surfaceBase?.clearcoatRoughness ?? 0.2,
      sheen: style.surfaceBase?.sheen ?? 0.0,
      sheenRoughness: style.surfaceBase?.sheenRoughness ?? 0.65,
      sheenColor: style.surfaceBase?.sheenColor || '#ffffff',
      iridescence: style.surfaceBase?.iridescence ?? (ek === 'soap-bubble' ? 1.0 : 0.0),
      iridescenceIor: style.surfaceBase?.iridescenceIOR ?? 1.48,
      iridescenceThicknessNm: profile.styleParams?.filmThicknessNm ?? 420,
      sssStrength: style.surfaceBase?.sssStrength ?? 0.0,
      flatShading: Boolean(style.surfaceBase?.flatShading),
    },
    texture: {
      enabled: m.tex !== 'none' && surfT.enabled !== false,
      kind: m.tex,
      scale: ek === 'carved-wood' ? (profile.styleParams?.woodGrainScale ?? 1.15) * 2.0 : 2.6,
      seed: profile.seed,
      objectSpace: true,
      strength: ek === 'lava' ? (profile.styleParams?.lavaCrackGlow ?? 1.35) : 0.72,
      colorA: surfT.rootColor || style.surfaceBase?.rootColor || '#0a5850',
      colorB: style.surfaceBase?.color || '#138a7e',
      colorC: surfT.tipColor || style.surfaceBase?.tipColor || '#38dec9',
    },
    fiber: {
      enabled: m.fibS !== 'none' && surfT.enabled !== false,
      kind: m.fibS,
      length: surfT.fiberLength ?? 0.68,
      density:
        ek === 'living-moss' || ek === 'frozen' || ek === 'crystal-cave'
          ? (style.characteristicControl?.key && Number.isFinite(Number(profile.styleParams?.[style.characteristicControl.key]))
              ? Number(profile.styleParams[style.characteristicControl.key])
              : (surfT.density ?? 0.75))
          : ek === 'plush'
            ? Math.min(1.5, Number(profile.styleParams?.plushSeamDensity ?? 0.72) * 1.15)
            : (surfT.density ?? 0.92),
      thickness: surfT.thickness ?? 0.068,
      segments: profile.quality === 'preview' ? 3 : profile.quality === 'final' ? 8 : 6,
      seed: profile.seed,
      curl: surfT.curl ?? 0.44,
      clumping: surfT.clumping ?? 0.48,
      fuzziness: surfT.fuzziness ?? 0.36,
      rootColor: surfT.rootColor || style.surfaceBase?.rootColor || '#0a5850',
      tipColor: surfT.tipColor || style.surfaceBase?.tipColor || '#38dec9',
      wind: { ...(profile.wind || {}) },
    },
  });

  // If user applied a Classic Material Sub-Preset (e.g., Honey Gel SSS, Celadon Jade, 24K Gold) onto surface/ligand,
  // carry its full volumetric SSS / PBR material profile 1:1 into Freestyle!
  const manSurf = profile.manualComponentOverrides?.surface;
  const blendHexLocal = (hexA, hexB, t) => {
    const k = Math.max(0, Math.min(1, Number(t) || 0));
    const p = (h, fb) => {
      const c = String(h || fb).replace(/^#/, '');
      if (!/^[0-9a-fA-F]{6}$/.test(c)) return p(fb, '#ebd8be');
      return [parseInt(c.slice(0, 2), 16), parseInt(c.slice(2, 4), 16), parseInt(c.slice(4, 6), 16)];
    };
    const [ar, ag, ab] = p(hexA, '#ebd8be');
    const [br, bg, bb] = p(hexB, '#ffffff');
    const th = (v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0');
    return `#${th(ar + (br - ar) * k)}${th(ag + (bg - ag) * k)}${th(ab + (bb - ab) * k)}`;
  };
  if (manSurf && typeof manSurf === 'object') {
    const sssP = manSurf.sssProfile || null;
    const matP = manSurf.materialProfile || null;
    const rawCol = manSurf.color || '#ebd8be';
    const lift = manSurf.material === 'organic-sss' && Number.isFinite(Number(sssP?.albedoLift)) ? Number(sssP.albedoLift) : 0;
    const liftedAlbedo = lift > 0 ? blendHexLocal(rawCol, '#fffaf2', lift) : rawCol;
    const attenHex = sssP?.attenuationColor || matP?.attenuationColor || rawCol;
    const multiHex = sssP?.multiscatterColor || (manSurf.material === 'organic-sss' ? blendHexLocal(rawCol, attenHex, 0.38) : attenHex);
    const manThick = sssP?.thickness ?? matP?.thickness ?? (manSurf.material === 'organic-sss' ? 5.2 : 0.0);
    const manAtten = sssP?.attenuationDistance ?? matP?.attenuationDistance ?? (manSurf.material === 'organic-sss' ? 1.95 : 3.6);
    base.targets.proteinSurface = createDefaultFreestyleTargetLayer('proteinSurface', 0, {
      visible: compVis.surface !== false,
      material: {
        presetId: 'custom',
        baseMaterialId: manSurf.material || null,
        subPresetId: manSurf.subPresetId || null,
        rawAlbedo: rawCol,
        colorMode: manSurf.colorMode === 'chain' ? 'chain' : 'uniform',
        albedo: liftedAlbedo,
        roughness: manSurf.roughness ?? 0.34,
        metalness: manSurf.metalness ?? 0.0,
        opacity: manSurf.opacity ?? 1.0,
        transmission: sssP?.transmission ?? matP?.transmission ?? (manSurf.material === 'organic-sss' ? 0.48 : 0.0),
        ior: sssP?.ior ?? matP?.ior ?? (manSurf.material === 'organic-sss' ? 1.38 : 1.48),
        thickness: manThick,
        attenuationColor: attenHex,
        attenuationDistance: scaleAttenForThick(manAtten, manThick),
        clearcoat: sssP?.clearcoat ?? matP?.clearcoat ?? (manSurf.material === 'organic-sss' ? 0.12 : 0.0),
        clearcoatRoughness: sssP?.clearcoatRoughness ?? matP?.clearcoatRoughness ?? (manSurf.material === 'organic-sss' ? 0.34 : 0.12),
        sheen: matP?.sheen ?? 0.0,
        sheenRoughness: matP?.sheenRoughness ?? 0.55,
        anisotropy: matP?.anisotropy ?? 0.0,
        iridescence: sssP?.iridescence ?? matP?.iridescence ?? 0.0,
        iridescenceIor: sssP?.iridescenceIOR ?? matP?.iridescenceIOR ?? 1.42,
        iridescenceThicknessNm: sssP?.iridescenceThicknessMaximum ?? matP?.iridescenceThicknessMaximum ?? 420,
        emissiveColor: manSurf.material === 'emissive-glow' ? rawCol : '#000000',
        emissiveIntensity: matP?.emissiveIntensity ?? 0.0,
        sssStrength: sssP?.scatterStrength ?? (manSurf.material === 'organic-sss' ? 0.90 : 0.0),
        sssColor: multiHex,
        sssRadius: manAtten,
        scatterAnisotropy: sssP?.scatterAnisotropy ?? 0.36,
      },
      texture: { enabled: false, kind: 'none' },
      fiber: { enabled: false, kind: 'none', density: 0, seed: profile.seed },
    });
    if (manSurf.subPresetId) {
      base.name = `${manSurf.subPresetId} (Freestyle)`;
    }
  }

  // Ligand Atoms
  const atomThick = style.ligandAtomsBase?.thickness ?? 0.0;
  base.targets.ligandAtoms = createDefaultFreestyleTargetLayer('ligandAtoms', 5, {
    visible: compVis.ligand !== false,
    material: {
      presetId: m.atom,
      colorMode: atomT.colorSource === 'scientific' ? 'cpk' : 'uniform',
      albedo: style.ligandAtomsBase?.color || atomT.tipColor || '#ff7a45',
      roughness: style.ligandAtomsBase?.roughness ?? 0.35,
      metalness: style.ligandAtomsBase?.metalness ?? 0.0,
      transmission: style.ligandAtomsBase?.transmission ?? 0.0,
      ior: style.ligandAtomsBase?.ior ?? 1.48,
      thickness: atomThick,
      attenuationColor: style.ligandAtomsBase?.attenuationColor || '#67e8f9',
      attenuationDistance: scaleAttenForThick(style.ligandAtomsBase?.attenuationDistance ?? 3.4, atomThick),
      clearcoat: style.ligandAtomsBase?.clearcoat ?? 0.0,
      clearcoatRoughness: style.ligandAtomsBase?.clearcoatRoughness ?? 0.12,
      sheen: style.ligandAtomsBase?.sheen ?? 0.0,
      sheenRoughness: style.ligandAtomsBase?.sheenRoughness ?? 0.6,
      sheenColor: style.ligandAtomsBase?.sheenColor || '#ffd2b5',
      iridescence: style.ligandAtomsBase?.iridescence ?? 0.0,
      iridescenceIor: style.ligandAtomsBase?.iridescenceIOR ?? 1.34,
      iridescenceThicknessNm: ek === 'soap-bubble' ? (profile.styleParams?.filmThicknessNm ?? 420) : 400,
      emissiveColor: style.ligandAtomsBase?.emissive || style.ligandAtomsBase?.color || '#00d4ff',
      emissiveIntensity: style.ligandAtomsBase?.emissiveIntensity ?? 0.0,
      sssStrength: style.ligandAtomsBase?.sssStrength ?? 0.0,
      flatShading: Boolean(style.ligandAtomsBase?.flatShading || ek === 'origami' || ek === 'crystal-cave'),
    },
    ...(ek === 'origami'
      ? {
          texture: {
            enabled: true,
            kind: 'origami',
            scale: profile.styleParams?.origamiFoldScale ?? 1.0,
            seed: profile.seed,
            objectSpace: true,
          },
        }
      : {}),
    fiber: {
      enabled: m.fibA !== 'none' && atomT.enabled !== false,
      kind: m.fibA,
      length: atomT.fiberLength ?? 0.22,
      density: atomT.density ?? 0.88,
      thickness: atomT.thickness ?? 0.044,
      segments: Math.min(5, Math.max(3, (profile.quality === 'preview' ? 3 : profile.quality === 'final' ? 8 : 6) - 1)),
      seed: profile.seed,
      curl: atomT.curl ?? 0.72,
      clumping: atomT.clumping ?? 0.45,
      fuzziness: atomT.fuzziness ?? 0.36,
      rootColor: atomT.rootColor || style.ligandAtomsBase?.rootColor || '#e05624',
      tipColor: atomT.tipColor || style.ligandAtomsBase?.tipColor || '#ffad82',
      wind: { ...(profile.wind || {}) },
    },
  });

  // Ligand Bonds
  const bondThick = style.ligandBondsBase?.thickness ?? 0.0;
  base.targets.ligandBonds = createDefaultFreestyleTargetLayer('ligandBonds', 6, {
    visible: compVis.ligand !== false,
    material: {
      presetId: m.bond,
      colorMode: bondT.colorSource === 'scientific' ? 'cpk' : 'uniform',
      albedo: style.ligandBondsBase?.color || bondT.rootColor || '#ff7540',
      roughness: style.ligandBondsBase?.roughness ?? 0.35,
      metalness: style.ligandBondsBase?.metalness ?? 0.0,
      transmission: style.ligandBondsBase?.transmission ?? 0.0,
      ior: style.ligandBondsBase?.ior ?? 1.48,
      thickness: bondThick,
      attenuationColor: style.ligandBondsBase?.attenuationColor || style.ligandAtomsBase?.attenuationColor || '#67e8f9',
      attenuationDistance: scaleAttenForThick(style.ligandBondsBase?.attenuationDistance ?? 3.4, bondThick),
      clearcoat: style.ligandBondsBase?.clearcoat ?? 0.0,
      clearcoatRoughness: style.ligandBondsBase?.clearcoatRoughness ?? 0.12,
      sheen: style.ligandBondsBase?.sheen ?? 0.0,
      sheenColor: style.ligandBondsBase?.sheenColor || '#ffd9c4',
      iridescence: style.ligandBondsBase?.iridescence ?? 0.0,
      iridescenceIor: style.ligandBondsBase?.iridescenceIOR ?? 1.34,
      iridescenceThicknessNm: ek === 'soap-bubble' ? (profile.styleParams?.filmThicknessNm ?? 420) : 400,
      emissiveColor: style.ligandBondsBase?.emissive || style.ligandBondsBase?.color || '#00d4ff',
      emissiveIntensity: style.ligandBondsBase?.emissiveIntensity ?? 0.0,
      sssStrength: style.ligandBondsBase?.sssStrength ?? 0.0,
      flatShading: Boolean(style.ligandBondsBase?.flatShading || ek === 'origami'),
    },
    ...(ek === 'origami'
      ? {
          texture: {
            enabled: true,
            kind: 'origami',
            scale: profile.styleParams?.origamiFoldScale ?? 1.0,
            seed: profile.seed,
            objectSpace: true,
          },
        }
      : {}),
    fiber: {
      enabled: m.fibB !== 'none' && bondT.enabled !== false,
      kind: m.fibB,
      density: bondT.density ?? 1.0,
      thickness: bondT.thickness ?? 0.088,
      seed: profile.seed,
      yarnStrands: bondT.yarnStrands ?? 3,
      yarnTwist: bondT.yarnTwist ?? 2.2,
      yarnTwistDir: 1,
      yarnBraided: true,
      cpkBlend: bondT.colorSource === 'scientific' ? 1.0 : 0.0,
      rootColor: bondT.rootColor || style.ligandBondsBase?.color || '#ff7540',
      tipColor: bondT.tipColor || style.ligandBondsBase?.secondaryColor || '#ffb58c',
    },
  });

  base.targets.cartoon.visible = Boolean(compVis.cartoon);
  base.targets.pocket.visible = Boolean(compVis.pocket);
  base.targets.crystalLigand.visible = Boolean(compVis.crystalLigand);
  base.targets.metals.visible = compVis.metals !== false;
  base.targets.hbonds.visible = Boolean(compVis.hbonds);
  base.targets.chain.visible = false;
  base.targets.selectedResidues.visible = false;

  // F04: Exact 1:1 Lighting, HDRI, Shadow & Tone-Mapping transfer matching resolveStudioEnvironment(Presets)
  const lightingId = profile.lighting || style.lighting || 'dark-jewel';
  const hasManualSurf = Boolean(manSurf && typeof manSurf === 'object');
  const basePresetsEnvMap = {
    'light-lab': {
      hdriPreset: 'light-lab',
      envIntensity: 1.12,
      toneMapping: 'neutral',
      exposure: 1.04,
      lights: [
        { azimuthDeg: 37.4, elevationDeg: 40.3, distance: 1.0, color: '#ffffff', intensity: 5.5, w: 28 },
        { azimuthDeg: -51.8, elevationDeg: 24.2, distance: 1.0, color: '#f4f8ff', intensity: 3.4, w: 24 },
        { azimuthDeg: -142.4, elevationDeg: -23.1, distance: 1.0, color: '#f8fafc', intensity: 2.8, w: 22 },
      ],
    },
    'sculpted-studio': {
      hdriPreset: 'studio-soft',
      envIntensity: 0.56,
      toneMapping: 'neutral',
      exposure: 1.08,
      lights: [
        { azimuthDeg: 61.9, elevationDeg: 43.3, distance: 1.0, color: '#fff8ef', intensity: 28.0, w: 8 },
        { azimuthDeg: -145.5, elevationDeg: 24.8, distance: 1.0, color: '#ffcfa0', intensity: 18.0, w: 15 },
        { azimuthDeg: -51.3, elevationDeg: 20.0, distance: 1.0, color: '#e2eeff', intensity: 3.6, w: 24 },
      ],
    },
    'warm-studio': {
      hdriPreset: 'warm-studio',
      envIntensity: 0.96,
      toneMapping: 'aces',
      exposure: 1.0,
      lights: [
        { azimuthDeg: 43.0, elevationDeg: 38.0, distance: 1.0, color: '#fff8f0', intensity: 4.8, w: 20 },
        { azimuthDeg: -148.6, elevationDeg: 18.3, distance: 1.0, color: '#ff8a47', intensity: 14.0, w: 26 },
        { azimuthDeg: -42.7, elevationDeg: -18.7, distance: 1.0, color: '#cfe4ff', intensity: 2.5, w: 20 },
      ],
    },
    'dark-jewel': {
      hdriPreset: 'dark-jewel',
      envIntensity: 1.18,
      toneMapping: 'aces',
      exposure: 1.08,
      lights: [
        { azimuthDeg: 45.0, elevationDeg: 38.9, distance: 1.0, color: '#eef7ff', intensity: 8.0, w: 20 },
        { azimuthDeg: -142.6, elevationDeg: 20.5, distance: 1.0, color: '#7dd3fc', intensity: 12.0, w: 26 },
        { azimuthDeg: -33.7, elevationDeg: -39.8, distance: 1.0, color: '#ffd2b3', intensity: 4.5, w: 20 },
      ],
    },
  };
  const envSpec = basePresetsEnvMap[lightingId] || basePresetsEnvMap['dark-jewel'];
  const effBaseEnvInt =
    !hasManualSurf && Number.isFinite(Number(style.envIntensity))
      ? Number(style.envIntensity)
      : envSpec.envIntensity;
  const effExposure =
    !hasManualSurf && Number.isFinite(Number(style.exposure))
      ? Number(style.exposure)
      : envSpec.exposure;
  const castShadows = profile.castShadows !== false;
  const shadowStrength = Number.isFinite(Number(profile.shadowStrength))
    ? Math.max(0, Math.min(1, Number(profile.shadowStrength)))
    : Number.isFinite(Number(style.shadowStrength))
      ? Math.max(0, Math.min(1, Number(style.shadowStrength)))
      : 0.54;
  // Compute exact Presets shadow multipliers (materialTextures.js lines 805-811)
  const pEffStr = castShadows ? shadowStrength : 0.0;
  const pT = (pEffStr - 0.5) * 2.0;
  const pEnvMult = pT >= 0 ? 1.0 - 0.64 * pT : 1.0 + 0.32 * (-pT);
  const pKeySizeMult = pT >= 0 ? 1.0 - 0.48 * pT : 1.0 + 0.65 * (-pT);
  const pKeyFluxMult = pT >= 0 ? 1.0 + 0.80 * pT : 1.0 - 0.60 * (-pT);
  const pKeyRadMult = pKeyFluxMult / (pKeySizeMult * pKeySizeMult);
  const pFillMult = pT >= 0 ? 1.0 - 0.65 * pT : 1.0 + 0.25 * (-pT);

  // Compute Freestyle forward shadow multipliers (materialTextures.js lines 890-895) so we invert them cleanly
  const fT = (pEffStr - 0.54) / 0.54;
  const fEnvMult = fT >= 0 ? Math.max(0.28, 1.0 - 0.62 * fT) : 1.0 + 0.42 * (-fT);
  const fKeySizeMult = fT >= 0 ? Math.max(0.42, 1.0 - 0.46 * fT) : 1.0 + 0.58 * (-fT);
  const fKeyFluxMult = fT >= 0 ? 1.0 + 0.52 * fT : Math.max(0.55, 1.0 - 0.38 * (-fT));
  const fFillMult = fT >= 0 ? Math.max(0.28, 1.0 - 0.58 * fT) : 1.0 + 0.32 * (-fT);

  const activeRigLights =
    profile.lightRig?.enabled && Array.isArray(profile.lightRig.lights) && profile.lightRig.lights.length > 0
      ? profile.lightRig.lights
      : !hasManualSurf && style.lightRig?.enabled && Array.isArray(style.lightRig.lights)
        ? style.lightRig.lights
        : null;

  const matchedLights = envSpec.lights.map((baseL, idx) => {
    const rl = activeRigLights?.[idx] || null;
    const modW = idx === 0 ? baseL.w * pKeySizeMult : baseL.w;
    const modInt = idx === 0 ? baseL.intensity * pKeyRadMult : baseL.intensity * pFillMult;
    const rlSize = rl ? Math.max(0.35, Math.min(2.5, Number(rl.size) || 1.0)) : 1.0;
    const rlInt = rl ? Math.max(0.0, Math.min(3.0, Number(rl.intensity) ?? 1.0)) : 1.0;
    const enabled = rl ? rl.enabled !== false && rlInt > 0.0001 : true;
    const targetW = modW * rlSize;
    const targetRad = enabled ? (modInt * rlInt) / (rlSize * rlSize) : 0;

    // Invert Freestyle light equations so resolveStudioEnvironment produces IDENTICAL w & radiance
    const fsBaseW = idx === 0 ? 18 : 22;
    const fsBaseRad = idx === 0 ? 11.5 : 8.5;
    const fsSizeScale = targetW / fsBaseW;
    const fsSize = clampNum(idx === 0 ? fsSizeScale / fKeySizeMult : fsSizeScale, 0.2, 3.0, 1.0);
    const actualSizeScale = idx === 0 ? fsSize * fKeySizeMult : fsSize;
    const neededIntScale = enabled
      ? (targetRad / fsBaseRad) * Math.max(0.12, actualSizeScale * actualSizeScale)
      : 0;
    const fsIntensity = clampNum(
      idx === 0 ? neededIntScale / fKeyFluxMult : neededIntScale / fFillMult,
      0.0,
      6.0,
      1.2
    );

    return {
      id: rl?.id || (idx === 0 ? 'key' : idx === 1 ? 'fill' : 'rim'),
      label: idx === 0 ? 'Key Light' : idx === 1 ? 'Fill Light' : 'Rim Light',
      enabled,
      color: rl?.color || baseL.color,
      intensity: Math.round(fsIntensity * 1000) / 1000,
      size: Math.round(fsSize * 1000) / 1000,
      // F04: Preserve exact 1:1 WebGL2 directional flux parity with Presets (compensating fsBaseW vs baseL.w area ratio).
      webglScale: Math.round(Math.pow(fsBaseW / Math.max(1, baseL.w), 2) * 10000) / 10000,
      azimuthDeg: rl?.azimuthDeg ?? rl?.azimuth ?? baseL.azimuthDeg,
      elevationDeg: rl?.elevationDeg ?? rl?.elevation ?? baseL.elevationDeg,
      distance: rl?.distance ?? baseL.distance ?? 1.0,
    };
  });

  const matchedHdriInt = clampNum((effBaseEnvInt * pEnvMult) / Math.max(0.1, fEnvMult), 0.0, 3.0, 0.78);
  base.lighting = createDefaultFreestyleLighting({
    lights: matchedLights,
    lockToCamera: true,
    castShadows,
    shadowStrength,
    ambientOcclusion: profile.ambientOcclusion ?? style.ambientOcclusion ?? 0.72,
    hdriPreset: envSpec.hdriPreset,
    hdriIntensity: Math.round(matchedHdriInt * 1000) / 1000,
    backgroundMode:
      appearance?.background === 'transparent' || profile.background === 'transparent'
        ? 'transparent'
        : 'solid',
    backgroundColor: profile.backgroundHex || style.backgroundHex || '#0b1a36',
  });

  // Camera & Optics
  base.cameraOptics = createDefaultFreestyleCameraOptics({
    projection: vo.projection || 'perspective',
    fovDeg: vo.fovDeg ?? 36,
    orthoScale: vo.orthoScale ?? 42,
    dofEnabled: Boolean(profile.dofEnabled),
    carveLigandCavity: Boolean(profile.carveLigandCavity),
    focusOffset: vo.focusOffset ?? 0,
    dofFStop: profile.dofFStop ?? vo.dofFStop ?? 5.6,
    slabEnabled: Boolean(vo.slabEnabled),
    slabNearOffset: vo.slabNearOffset ?? -24,
    slabFarOffset: vo.slabFarOffset ?? 24,
    sliceMode: vo.sliceMode || 'none',
    sliceOffset: vo.sliceOffset ?? 0,
    sliceThickness: vo.sliceThickness ?? 12,
    sliceInvert: Boolean(vo.sliceInvert),
    sliceAffectAtoms: Boolean(vo.sliceAffectAtoms),
    fogEnabled: Boolean(vo.fogEnabled),
    fogFrontIntensity: vo.fogFrontIntensity ?? 0.2,
    fogBackIntensity: vo.fogBackIntensity ?? 0.55,
    fogClearHalfWidth: vo.fogClearHalfWidth ?? 8.0,
  });

  // Post-FX: exact toneMapping & exposure matching Presets resolveStudioEnvironment
  base.postFx = createDefaultFreestylePostFx({
    toneMapping: envSpec.toneMapping,
    exposure: Math.round(Math.log2(Math.max(0.25, effExposure)) * 1000) / 1000,
    includeLabels: Boolean(profile.includeLabels),
  });

  return base;
}

/**
 * Serializes a Freestyle Look to a clean, versioned, portable JSON object (`kite-freestyle-look-v1`).
 * Strictly omits coordinates, meshes, logs, and personal absolute paths.
 */
export function serializeFreestyleLookFile(draft, { name = null, description = '' } = {}) {
  const norm = normalizeFreestyleDraft(draft);
  const lightingCopy = { ...norm.lighting };
  // Never embed oversized binary data or personal paths inside portable look JSON
  if (lightingCopy.hdriCustomDataUrl && lightingCopy.hdriCustomDataUrl.length > 512 * 1024) {
    lightingCopy.hdriCustomDataUrl = null;
  }
  if (lightingCopy.hdriCustomName) {
    lightingCopy.hdriCustomName = String(lightingCopy.hdriCustomName).split(/[\\/]/).pop();
  }
  const cleanLook = {
    version: FREESTYLE_DRAFT_VERSION,
    quality: norm.quality,
    seed: norm.seed,
    activeTargetId: norm.activeTargetId,
    targets: norm.targets,
    chainOverrides: norm.chainOverrides,
    residueScope: norm.residueScope,
    lighting: lightingCopy,
    cameraOptics: {
      ...norm.cameraOptics,
      savedCameras: [],
    },
    render: norm.render,
    postFx: norm.postFx,
  };
  return {
    schema: FREESTYLE_LOOK_SCHEMA_VERSION,
    name: String(name || norm.name || 'Freestyle Look').trim() || 'Freestyle Look',
    description: String(description || '').trim(),
    createdAt: new Date().toISOString(),
    look: cleanLook,
  };
}

/**
 * Validates and loads a Freestyle Look JSON string or object gracefully.
 * Rejects malformed/corrupt inputs cleanly with descriptive errors; warns on missing custom HDRI.
 */
export function parseFreestyleLookFile(rawTextOrObj) {
  let parsed = rawTextOrObj;
  if (typeof rawTextOrObj === 'string') {
    const trimmed = rawTextOrObj.trim();
    if (!trimmed) {
      return { ok: false, draft: null, warnings: [], error: 'Look file is empty.' };
    }
    try {
      parsed = JSON.parse(trimmed);
    } catch (err) {
      return {
        ok: false,
        draft: null,
        warnings: [],
        error: `Corrupt Look JSON: ${err?.message || 'invalid JSON syntax'}.`,
      };
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, draft: null, warnings: [], error: 'Look file root must be a JSON object.' };
  }
  if (parsed.schema !== FREESTYLE_LOOK_SCHEMA_VERSION) {
    return {
      ok: false,
      draft: null,
      warnings: [],
      error: `Unsupported or missing Look schema "${String(parsed.schema || 'none')}" (expected "${FREESTYLE_LOOK_SCHEMA_VERSION}").`,
    };
  }
  if (!parsed.look || typeof parsed.look !== 'object' || Array.isArray(parsed.look)) {
    return { ok: false, draft: null, warnings: [], error: 'Look file is missing a valid "look" object.' };
  }
  if (!parsed.look.targets || typeof parsed.look.targets !== 'object' || Array.isArray(parsed.look.targets)) {
    return { ok: false, draft: null, warnings: [], error: 'Look file is missing valid "look.targets" definitions.' };
  }
  const warnings = [];
  const rawLighting = parsed.look.lighting || {};
  if (rawLighting.hdriPreset === 'custom-file' && !rawLighting.hdriCustomDataUrl) {
    warnings.push(
      `Custom HDRI "${rawLighting.hdriCustomName || 'external .hdr'}" is not embedded; fell back to Studio Softbox HDRI.`
    );
  }
  const normalized = normalizeFreestyleDraft({
    ...parsed.look,
    name: typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name.trim() : parsed.look.name || 'Imported Freestyle Look',
    entryOrigin: 'loaded-look',
    dirty: false,
    lighting: {
      ...rawLighting,
      ...(rawLighting.hdriPreset === 'custom-file' && !rawLighting.hdriCustomDataUrl
        ? { hdriPreset: 'studio-soft' }
        : {}),
    },
  });
  return {
    ok: true,
    draft: normalized,
    meta: {
      schema: parsed.schema,
      name: normalized.name,
      description: typeof parsed.description === 'string' ? parsed.description : '',
      createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : null,
    },
    warnings,
    error: null,
  };
}

/**
 * Strips bulky or redundant fields before storing inside `.kiteproj` so `SceneAppearance`
 * remains compact (well under HTTP header limits) while preserving 100% of visual edits.
 */
export function compactFreestyleDraftForProject(rawDraft) {
  if (!rawDraft || typeof rawDraft !== 'object') return null;
  const norm = normalizeFreestyleDraft(rawDraft);
  const neutral = createNeutralFreestyleDraft();
  const compactTargets = {};
  for (const tid of FREESTYLE_TARGET_IDS) {
    const t = norm.targets[tid];
    const nt = neutral.targets[tid];
    if (JSON.stringify(t) !== JSON.stringify(nt)) {
      compactTargets[tid] = t;
    }
  }
  const lighting = { ...norm.lighting };
  if (lighting.hdriCustomDataUrl && lighting.hdriCustomDataUrl.length > 2048) {
    lighting.hdriCustomDataUrl = null;
  }
  return {
    version: FREESTYLE_DRAFT_VERSION,
    name: norm.name,
    entryOrigin: norm.entryOrigin,
    sourceStyleId: norm.sourceStyleId,
    quality: norm.quality,
    seed: norm.seed,
    activeTargetId: norm.activeTargetId,
    targets: compactTargets,
    ...(Object.keys(norm.chainOverrides || {}).length ? { chainOverrides: norm.chainOverrides } : {}),
    ...(norm.residueScope?.keys?.length ? { residueScope: norm.residueScope } : {}),
    lighting,
    cameraOptics: {
      ...norm.cameraOptics,
      savedCameras: (norm.cameraOptics.savedCameras || []).slice(0, 4),
    },
    render: norm.render,
    postFx: norm.postFx,
  };
}

export const FREESTYLE_CLASSIC_LOOKS = Object.freeze([
  Object.freeze({ id: 'honey-gel-sss', label: 'Honey Gel SSS & 24K Gold (Classic)' }),
  Object.freeze({ id: 'warm-beeswax-sss', label: 'Warm Beeswax SSS (Classic)' }),
  Object.freeze({ id: 'celadon-jade-sss', label: 'Celadon Jade SSS & Copper (Classic)' }),
  Object.freeze({ id: 'rose-quartz-sss', label: 'Rose Quartz SSS & Pearl (Classic)' }),
  Object.freeze({ id: 'waxy-coral-sss', label: 'Waxy Coral SSS & Gold (Classic)' }),
  Object.freeze({ id: 'frosted-crystal-glass', label: 'Frosted Crystal Glass & Chrome (Classic)' }),
  Object.freeze({ id: 'obsidian-gold-ruby', label: 'Obsidian Glaze & 24K Gold (Classic)' }),
]);

/**
 * Builds the 4 signature showcase Freestyle looks + 7 Classic Volumetric SSS / Studio looks
 * using ONLY genuine Freestyle parameters.
 */
export function buildFreestyleShowcaseDraft(recipeId) {
  const id = String(recipeId || '').trim().toLowerCase();
  if (id === 'honey-gel-sss') {
    const d = createNeutralFreestyleDraft({ name: 'Honey Gel SSS & Gold', entryOrigin: 'neutral', quality: 'balanced', seed: 501 });
    d.targets.proteinSurface = createDefaultFreestyleTargetLayer('proteinSurface', 0, {
      visible: true,
      material: {
        presetId: 'custom', baseMaterialId: 'organic-sss', subPresetId: 'translucent-honey-gel',
        colorMode: 'uniform', albedo: '#f9f0e0', roughness: 0.10, metalness: 0.0,
        transmission: 0.88, ior: 1.36, thickness: 5.8, attenuationColor: '#d99b52', attenuationDistance: 3.6,
        clearcoat: 1.0, clearcoatRoughness: 0.03, sssStrength: 0.58, sssColor: '#eccea5', sssRadius: 3.6, scatterAnisotropy: 0.55,
      },
      texture: { enabled: false, kind: 'none' },
      fiber: { enabled: false, kind: 'none', density: 0 },
    });
    d.targets.ligandAtoms = createDefaultFreestyleTargetLayer('ligandAtoms', 5, {
      visible: true,
      material: { presetId: 'gold', colorMode: 'uniform', albedo: '#eab308', roughness: 0.12, metalness: 0.96, clearcoat: 0.45 },
    });
    d.targets.ligandBonds = createDefaultFreestyleTargetLayer('ligandBonds', 6, {
      visible: true,
      material: { presetId: 'gold', colorMode: 'uniform', albedo: '#d97706', roughness: 0.16, metalness: 0.94 },
    });
    d.lighting = createDefaultFreestyleLighting({
      hdriPreset: 'light-lab', hdriIntensity: 1.05, backgroundMode: 'solid', backgroundColor: '#f8fafc',
      ambientOcclusion: 0.42, shadowStrength: 0.48,
      lights: [
        { id: 'key', label: 'Key Light', enabled: true, color: '#fffaf0', intensity: 1.9, size: 1.35, azimuthDeg: -34, elevationDeg: 44, distance: 1.0 },
        { id: 'fill', label: 'Fill Light', enabled: true, color: '#eef6ff', intensity: 0.78, size: 1.65, azimuthDeg: 58, elevationDeg: 14, distance: 1.1 },
        { id: 'rim', label: 'Rim Light', enabled: true, color: '#ffd9a0', intensity: 1.95, size: 1.15, azimuthDeg: 148, elevationDeg: 28, distance: 1.0 },
      ],
    });
    d.postFx = createDefaultFreestylePostFx({ toneMapping: 'neutral', exposure: 0.06, contrast: 1.03, saturation: 1.05 });
    return d;
  }
  if (id === 'warm-beeswax-sss') {
    const d = createNeutralFreestyleDraft({ name: 'Warm Beeswax SSS', entryOrigin: 'neutral', quality: 'balanced', seed: 502 });
    d.targets.proteinSurface = createDefaultFreestyleTargetLayer('proteinSurface', 0, {
      visible: true,
      material: {
        presetId: 'custom', baseMaterialId: 'organic-sss', subPresetId: 'warm-beeswax',
        colorMode: 'uniform', albedo: '#eeddc6', roughness: 0.34, metalness: 0.0,
        transmission: 0.64, ior: 1.44, thickness: 5.5, attenuationColor: '#c27d3b', attenuationDistance: 2.0,
        clearcoat: 0.35, clearcoatRoughness: 0.22, sssStrength: 0.95, sssColor: '#dcb68d', sssRadius: 2.0, scatterAnisotropy: 0.38,
      },
      texture: { enabled: false, kind: 'none' },
      fiber: { enabled: false, kind: 'none', density: 0 },
    });
    d.targets.ligandAtoms = createDefaultFreestyleTargetLayer('ligandAtoms', 5, {
      visible: true,
      material: { presetId: 'porcelain', colorMode: 'cpk', albedo: '#0ea5e9', roughness: 0.14, clearcoat: 0.92 },
    });
    d.targets.ligandBonds = createDefaultFreestyleTargetLayer('ligandBonds', 6, {
      visible: true,
      material: { presetId: 'porcelain', colorMode: 'cpk', albedo: '#0ea5e9', roughness: 0.16, clearcoat: 0.85 },
    });
    d.lighting = createDefaultFreestyleLighting({
      hdriPreset: 'light-lab', hdriIntensity: 0.96, backgroundMode: 'solid', backgroundColor: '#ffffff', ambientOcclusion: 0.62,
    });
    d.postFx = createDefaultFreestylePostFx({ toneMapping: 'neutral', exposure: 0.04 });
    return d;
  }
  if (id === 'celadon-jade-sss') {
    const d = createNeutralFreestyleDraft({ name: 'Celadon Jade SSS & Copper', entryOrigin: 'neutral', quality: 'balanced', seed: 503 });
    d.targets.proteinSurface = createDefaultFreestyleTargetLayer('proteinSurface', 0, {
      visible: true,
      material: {
        presetId: 'custom', baseMaterialId: 'organic-sss', subPresetId: 'celadon-jade-porcelain',
        colorMode: 'uniform', albedo: '#eaf2ed', roughness: 0.20, metalness: 0.0,
        transmission: 0.62, ior: 1.46, thickness: 5.4, attenuationColor: '#6da38b', attenuationDistance: 2.6,
        clearcoat: 0.86, clearcoatRoughness: 0.07, sssStrength: 0.88, sssColor: '#b7d2c5', sssRadius: 2.6, scatterAnisotropy: 0.40,
      },
      texture: { enabled: false, kind: 'none' },
      fiber: { enabled: false, kind: 'none', density: 0 },
    });
    d.targets.ligandAtoms = createDefaultFreestyleTargetLayer('ligandAtoms', 5, {
      visible: true,
      material: { presetId: 'gold', colorMode: 'uniform', albedo: '#d07742', roughness: 0.16, metalness: 0.94, clearcoat: 0.3 },
    });
    d.targets.ligandBonds = createDefaultFreestyleTargetLayer('ligandBonds', 6, {
      visible: true,
      material: { presetId: 'gold', colorMode: 'uniform', albedo: '#b86232', roughness: 0.20, metalness: 0.92 },
    });
    d.lighting = createDefaultFreestyleLighting({
      hdriPreset: 'light-lab', hdriIntensity: 1.06, backgroundMode: 'solid', backgroundColor: '#f8fafc', ambientOcclusion: 0.55,
    });
    d.postFx = createDefaultFreestylePostFx({ toneMapping: 'neutral', exposure: 0.06, contrast: 1.02, saturation: 1.04 });
    return d;
  }
  if (id === 'rose-quartz-sss') {
    const d = createNeutralFreestyleDraft({ name: 'Rose Quartz SSS & Pearl', entryOrigin: 'neutral', quality: 'balanced', seed: 504 });
    d.targets.proteinSurface = createDefaultFreestyleTargetLayer('proteinSurface', 0, {
      visible: true,
      material: {
        presetId: 'custom', baseMaterialId: 'organic-sss', subPresetId: 'rose-quartz-gel',
        colorMode: 'uniform', albedo: '#f8ece6', roughness: 0.16, metalness: 0.0,
        transmission: 0.74, ior: 1.42, thickness: 5.4, attenuationColor: '#d98e7c', attenuationDistance: 2.9,
        clearcoat: 0.90, clearcoatRoughness: 0.06, sssStrength: 0.82, sssColor: '#ecc5bc', sssRadius: 2.9, scatterAnisotropy: 0.44,
      },
      texture: { enabled: false, kind: 'none' },
      fiber: { enabled: false, kind: 'none', density: 0 },
    });
    d.targets.ligandAtoms = createDefaultFreestyleTargetLayer('ligandAtoms', 5, {
      visible: true,
      material: { presetId: 'pearl', colorMode: 'uniform', albedo: '#f5eefc', roughness: 0.12, iridescence: 0.92, clearcoat: 0.96 },
    });
    d.targets.ligandBonds = createDefaultFreestyleTargetLayer('ligandBonds', 6, {
      visible: true,
      material: { presetId: 'gold', colorMode: 'uniform', albedo: '#e4a492', roughness: 0.16, metalness: 0.92 },
    });
    d.lighting = createDefaultFreestyleLighting({
      hdriPreset: 'light-lab', hdriIntensity: 1.04, backgroundMode: 'solid', backgroundColor: '#faf7f5', ambientOcclusion: 0.52,
    });
    d.postFx = createDefaultFreestylePostFx({ toneMapping: 'neutral', exposure: 0.06, contrast: 1.02, saturation: 1.04 });
    return d;
  }
  if (id === 'waxy-coral-sss') {
    const d = createNeutralFreestyleDraft({ name: 'Waxy Coral SSS & Gold', entryOrigin: 'neutral', quality: 'balanced', seed: 505 });
    d.targets.proteinSurface = createDefaultFreestyleTargetLayer('proteinSurface', 0, {
      visible: true,
      material: {
        presetId: 'custom', baseMaterialId: 'organic-sss', subPresetId: 'warm-beeswax',
        colorMode: 'uniform', albedo: '#d64530', roughness: 0.30, metalness: 0.0,
        transmission: 0.58, ior: 1.44, thickness: 5.2, attenuationColor: '#a82a18', attenuationDistance: 2.4,
        clearcoat: 0.42, clearcoatRoughness: 0.18, sssStrength: 0.90, sssColor: '#ff7048', sssRadius: 2.4, scatterAnisotropy: 0.42,
      },
      texture: { enabled: false, kind: 'none' },
      fiber: { enabled: false, kind: 'none', density: 0 },
    });
    d.targets.ligandAtoms = createDefaultFreestyleTargetLayer('ligandAtoms', 5, {
      visible: true,
      material: { presetId: 'gold', colorMode: 'uniform', albedo: '#e2ad44', roughness: 0.12, metalness: 0.96 },
    });
    d.targets.ligandBonds = createDefaultFreestyleTargetLayer('ligandBonds', 6, {
      visible: true,
      material: { presetId: 'gold', colorMode: 'uniform', albedo: '#d49a30', roughness: 0.16, metalness: 0.94 },
    });
    d.targets.hbonds = createDefaultFreestyleTargetLayer('hbonds', 9, {
      visible: true,
      material: { presetId: 'neon', colorMode: 'uniform', albedo: '#38bdf8', emissiveColor: '#38bdf8', emissiveIntensity: 1.6 },
    });
    d.lighting = createDefaultFreestyleLighting({
      hdriPreset: 'warm-studio', hdriIntensity: 0.85, backgroundMode: 'solid', backgroundColor: '#161b23',
    });
    return d;
  }
  if (id === 'frosted-crystal-glass') {
    const d = createNeutralFreestyleDraft({ name: 'Frosted Crystal Glass & Chrome', entryOrigin: 'neutral', quality: 'balanced', seed: 506 });
    d.targets.proteinSurface = createDefaultFreestyleTargetLayer('proteinSurface', 0, {
      visible: true,
      material: {
        presetId: 'glass', baseMaterialId: 'frosted-glass', subPresetId: 'optical-ice-crystal',
        colorMode: 'uniform', albedo: '#e0f2fe', roughness: 0.04, metalness: 0.0,
        transmission: 0.97, ior: 1.31, thickness: 2.4, attenuationColor: '#93c5fd', attenuationDistance: 12.0,
        clearcoat: 0.96, clearcoatRoughness: 0.02,
      },
      texture: { enabled: false, kind: 'none' },
      fiber: { enabled: false, kind: 'none', density: 0 },
    });
    d.targets.ligandAtoms = createDefaultFreestyleTargetLayer('ligandAtoms', 5, {
      visible: true,
      material: { presetId: 'gold', colorMode: 'uniform', albedo: '#e89862', roughness: 0.14, metalness: 0.94 },
    });
    d.targets.ligandBonds = createDefaultFreestyleTargetLayer('ligandBonds', 6, {
      visible: true,
      material: { presetId: 'chrome', colorMode: 'uniform', albedo: '#e2e8f0', roughness: 0.08, metalness: 0.98 },
    });
    d.lighting = createDefaultFreestyleLighting({
      hdriPreset: 'dark-jewel', hdriIntensity: 1.05, backgroundMode: 'solid', backgroundColor: '#0c1118',
    });
    return d;
  }
  if (id === 'obsidian-gold-ruby') {
    const d = createNeutralFreestyleDraft({ name: 'Obsidian Glaze & 24K Gold', entryOrigin: 'neutral', quality: 'balanced', seed: 507 });
    d.targets.proteinSurface = createDefaultFreestyleTargetLayer('proteinSurface', 0, {
      visible: true,
      material: {
        presetId: 'porcelain', baseMaterialId: 'porcelain', subPresetId: 'kintsugi-obsidian-glaze',
        colorMode: 'uniform', albedo: '#202631', roughness: 0.14, metalness: 0.08,
        clearcoat: 0.96, clearcoatRoughness: 0.04,
      },
      texture: { enabled: false, kind: 'none' },
      fiber: { enabled: false, kind: 'none', density: 0 },
    });
    d.targets.ligandAtoms = createDefaultFreestyleTargetLayer('ligandAtoms', 5, {
      visible: true,
      material: { presetId: 'porcelain', colorMode: 'uniform', albedo: '#f43f5e', roughness: 0.12, metalness: 0.42, clearcoat: 0.96 },
    });
    d.targets.ligandBonds = createDefaultFreestyleTargetLayer('ligandBonds', 6, {
      visible: true,
      material: { presetId: 'gold', colorMode: 'uniform', albedo: '#e5b454', roughness: 0.14, metalness: 0.96 },
    });
    d.targets.hbonds = createDefaultFreestyleTargetLayer('hbonds', 9, {
      visible: true,
      material: { presetId: 'neon', colorMode: 'uniform', albedo: '#fbbf24', emissiveColor: '#fbbf24', emissiveIntensity: 1.6 },
    });
    d.lighting = createDefaultFreestyleLighting({
      hdriPreset: 'dark-jewel', hdriIntensity: 1.0, backgroundMode: 'solid', backgroundColor: '#0c1118',
    });
    return d;
  }
  if (id === 'wool-gold') {
    const d = createNeutralFreestyleDraft({ name: 'Wool & Gold', entryOrigin: 'neutral', quality: 'balanced', seed: 101 });
    d.targets.proteinSurface = createDefaultFreestyleTargetLayer('proteinSurface', 0, {
      visible: true,
      material: { presetId: 'wool', colorMode: 'uniform', albedo: '#0c6b62', roughness: 0.94, sheen: 0.34, sheenColor: '#38dec9' },
      texture: { enabled: true, kind: 'velvet', scale: 3.0, strength: 0.65, colorA: '#053833', colorB: '#0c6b62', colorC: '#1fb5a3' },
      fiber: { enabled: true, kind: 'fur', length: 0.85, density: 0.95, thickness: 0.068, segments: 6, bend: 0.5, curl: 0.48, clumping: 0.52, fuzziness: 0.38, rootColor: '#053b35', tipColor: '#30e3cf' },
    });
    d.targets.ligandAtoms = createDefaultFreestyleTargetLayer('ligandAtoms', 5, {
      visible: true,
      material: { presetId: 'gold', colorMode: 'uniform', albedo: '#f7c948', roughness: 0.10, metalness: 0.98, clearcoat: 0.55, anisotropy: 0.25 },
      fiber: { enabled: false, kind: 'none', density: 0 },
    });
    d.targets.ligandBonds = createDefaultFreestyleTargetLayer('ligandBonds', 6, {
      visible: true,
      material: {
        presetId: 'glass',
        colorMode: 'uniform',
        albedo: '#d8f6ff',
        roughness: 0.03,
        metalness: 0.0,
        transmission: 0.94,
        ior: 1.56,
        thickness: 1.4,
        attenuationColor: '#38bdf8',
        attenuationDistance: 3.0,
        clearcoat: 1.0,
        clearcoatRoughness: 0.03,
      },
      fiber: { enabled: false, kind: 'none', density: 0 },
    });
    d.targets.hbonds = createDefaultFreestyleTargetLayer('hbonds', 9, {
      visible: true,
      material: { presetId: 'neon', colorMode: 'uniform', albedo: '#38bdf8', emissiveColor: '#38bdf8', emissiveIntensity: 1.85, roughness: 0.15 },
    });
    d.lighting = createDefaultFreestyleLighting({
      hdriPreset: 'dark-jewel',
      hdriIntensity: 0.68,
      backgroundMode: 'solid',
      backgroundColor: '#05060a',
      backgroundGradientTop: '#0d0c18',
      backgroundGradientBottom: '#030306',
      lights: [
        { id: 'key', label: 'Key Light', enabled: true, color: '#ffe5bd', intensity: 2.15, size: 1.25, azimuthDeg: -34, elevationDeg: 40, distance: 1.0 },
        { id: 'fill', label: 'Fill Light', enabled: true, color: '#2ea0a6', intensity: 0.44, size: 1.65, azimuthDeg: 54, elevationDeg: -6, distance: 1.15 },
        { id: 'rim', label: 'Rim Light', enabled: true, color: '#a855f7', intensity: 3.2, size: 1.0, azimuthDeg: 142, elevationDeg: 32, distance: 1.02 },
      ],
    });
    d.postFx = createDefaultFreestylePostFx({ toneMapping: 'agx', exposure: 0.02, contrast: 1.06, saturation: 1.1, bloomEnabled: true, bloomIntensity: 0.22, bloomThreshold: 0.84, vignetteIntensity: 0.14 });
    return d;
  }

  if (id === 'ice-neon') {
    const d = createNeutralFreestyleDraft({ name: 'Ice & Neon', entryOrigin: 'neutral', quality: 'balanced', seed: 202 });
    d.targets.proteinSurface = createDefaultFreestyleTargetLayer('proteinSurface', 0, {
      visible: true,
      material: { presetId: 'ice', colorMode: 'uniform', albedo: '#b8e8ff', roughness: 0.14, transmission: 0.86, ior: 1.31, thickness: 3.2, attenuationColor: '#0284c7', attenuationDistance: 3.8, clearcoat: 0.92, clearcoatRoughness: 0.05 },
      texture: { enabled: true, kind: 'frost', scale: 2.6, strength: 0.45, colorA: '#0c4a6e', colorB: '#38bdf8', colorC: '#e0f2fe' },
      fiber: { enabled: true, kind: 'frost', density: 0.62, length: 0.25, rootColor: '#bae6fd', tipColor: '#ffffff' },
    });
    d.targets.ligandAtoms = createDefaultFreestyleTargetLayer('ligandAtoms', 5, {
      visible: true,
      material: { presetId: 'neon', colorMode: 'uniform', albedo: '#00f0ff', emissiveColor: '#00e5ff', emissiveIntensity: 1.9, roughness: 0.14, clearcoat: 0.6 },
    });
    d.targets.ligandBonds = createDefaultFreestyleTargetLayer('ligandBonds', 6, {
      visible: true,
      material: { presetId: 'neon', colorMode: 'uniform', albedo: '#ff2e97', emissiveColor: '#ff2e97', emissiveIntensity: 1.85, roughness: 0.16 },
    });
    d.lighting = createDefaultFreestyleLighting({
      hdriPreset: 'cool-rim',
      hdriIntensity: 0.58,
      backgroundMode: 'gradient',
      backgroundColor: '#061224',
      backgroundGradientTop: '#0d2240',
      backgroundGradientBottom: '#030812',
      lights: [
        { id: 'key', label: 'Key Light', enabled: true, color: '#cfefff', intensity: 1.15, size: 1.15, azimuthDeg: -38, elevationDeg: 44, distance: 1.05 },
        { id: 'fill', label: 'Fill Light', enabled: true, color: '#4778d6', intensity: 0.45, size: 1.5, azimuthDeg: 56, elevationDeg: -10, distance: 1.12 },
        { id: 'rim', label: 'Rim Light', enabled: true, color: '#7dd3fc', intensity: 1.45, size: 1.05, azimuthDeg: 152, elevationDeg: 32, distance: 1.05 },
      ],
    });
    d.postFx = createDefaultFreestylePostFx({ toneMapping: 'aces', exposure: -0.18, bloomEnabled: true, bloomIntensity: 0.26, bloomThreshold: 0.84, vignetteIntensity: 0.2 });
    return d;
  }

  if (id === 'porcelain-wood') {
    const d = createNeutralFreestyleDraft({ name: 'Porcelain & Wood', entryOrigin: 'neutral', quality: 'balanced', seed: 303 });
    d.targets.proteinSurface = createDefaultFreestyleTargetLayer('proteinSurface', 0, {
      visible: true,
      material: { presetId: 'porcelain', colorMode: 'uniform', albedo: '#f5f6fa', roughness: 0.15, ior: 1.54, clearcoat: 0.96, clearcoatRoughness: 0.04, sssStrength: 0.22, sssColor: '#ffe7d9' },
      texture: { enabled: false, kind: 'none' },
      fiber: { enabled: false, kind: 'none', density: 0 },
    });
    d.targets.ligandAtoms = createDefaultFreestyleTargetLayer('ligandAtoms', 5, {
      visible: true,
      material: { presetId: 'wood', colorMode: 'uniform', albedo: '#8c5328', roughness: 0.36, clearcoat: 0.34, clearcoatRoughness: 0.2, anisotropy: 0.28 },
      texture: { enabled: true, kind: 'wood', scale: 2.6, strength: 0.92, colorA: '#3e1e0d', colorB: '#8c5328', colorC: '#d49a60' },
    });
    d.targets.ligandBonds = createDefaultFreestyleTargetLayer('ligandBonds', 6, {
      visible: true,
      material: { presetId: 'gold', colorMode: 'uniform', albedo: '#e0ab43', roughness: 0.20, metalness: 0.96, clearcoat: 0.35, clearcoatRoughness: 0.16, anisotropy: 0.35 },
      texture: { enabled: false, kind: 'none' },
    });
    d.lighting = createDefaultFreestyleLighting({
      hdriPreset: 'warm-studio',
      hdriIntensity: 0.88,
      backgroundMode: 'gradient',
      backgroundColor: '#e8edf5',
      backgroundGradientTop: '#f8fafc',
      backgroundGradientBottom: '#d8e0ec',
      lights: [
        { id: 'key', label: 'Key Light', enabled: true, color: '#fff7eb', intensity: 1.75, size: 1.25, azimuthDeg: -34, elevationDeg: 46, distance: 1.0 },
        { id: 'fill', label: 'Fill Light', enabled: true, color: '#dce8f8', intensity: 0.72, size: 1.65, azimuthDeg: 56, elevationDeg: 14, distance: 1.1 },
        { id: 'rim', label: 'Rim Light', enabled: true, color: '#ffffff', intensity: 1.45, size: 1.05, azimuthDeg: 148, elevationDeg: 32, distance: 1.0 },
      ],
    });
    d.postFx = createDefaultFreestylePostFx({ toneMapping: 'agx', exposure: 0.04, contrast: 1.04, saturation: 1.04 });
    return d;
  }

  // Default: moss-crystal
  const d = createNeutralFreestyleDraft({ name: 'Moss & Crystal', entryOrigin: 'neutral', quality: 'balanced', seed: 404 });
  d.targets.proteinSurface = createDefaultFreestyleTargetLayer('proteinSurface', 0, {
    visible: true,
    material: { presetId: 'moss', colorMode: 'uniform', albedo: '#234a16', roughness: 0.94, sheen: 0.48, sheenColor: '#84cc16' },
    texture: { enabled: true, kind: 'moss', scale: 2.8, strength: 0.78, colorA: '#12290b', colorB: '#2a581a', colorC: '#5d9b2c' },
    fiber: { enabled: true, kind: 'moss', density: 0.92, length: 0.62, rootColor: '#132b0c', tipColor: '#84cc16' },
  });
  d.targets.ligandAtoms = createDefaultFreestyleTargetLayer('ligandAtoms', 5, {
    visible: true,
    material: { presetId: 'crystal', colorMode: 'uniform', albedo: '#e9d5ff', roughness: 0.03, transmission: 0.88, ior: 2.15, thickness: 2.2, attenuationColor: '#a855f7', attenuationDistance: 2.4, iridescence: 0.65, clearcoat: 1.0, flatShading: true },
  });
  d.targets.ligandBonds = createDefaultFreestyleTargetLayer('ligandBonds', 6, {
    visible: true,
    material: { presetId: 'crystal', colorMode: 'uniform', albedo: '#c4b5fd', roughness: 0.04, transmission: 0.76, ior: 1.95, thickness: 1.5, attenuationColor: '#7c3aed', clearcoat: 1.0, flatShading: true },
  });
  d.lighting = createDefaultFreestyleLighting({
    hdriPreset: 'dark-jewel',
    hdriIntensity: 0.86,
    backgroundMode: 'gradient',
    backgroundColor: '#0e1712',
    backgroundGradientTop: '#16281c',
    backgroundGradientBottom: '#070c09',
    lights: [
      { id: 'key', label: 'Key Light', enabled: true, color: '#f4ffe8', intensity: 1.85, size: 1.05, azimuthDeg: -36, elevationDeg: 44, distance: 1.0 },
      { id: 'fill', label: 'Fill Light', enabled: true, color: '#a78bfa', intensity: 0.65, size: 1.4, azimuthDeg: 58, elevationDeg: -6, distance: 1.1 },
      { id: 'rim', label: 'Rim Light', enabled: true, color: '#e9d5ff', intensity: 2.05, size: 0.9, azimuthDeg: 150, elevationDeg: 34, distance: 1.0 },
    ],
  });
  d.postFx = createDefaultFreestylePostFx({ toneMapping: 'agx', exposure: 0.06, contrast: 1.06, saturation: 1.1, vignetteIntensity: 0.18 });
  return d;
}

/**
 * Authoritative machine-readable registry of all 53 core Freestyle controls (U01..U53)
 * and 8 expert expansion groups (X01..X08). Drives UI search, defaults, verification matrix,
 * and documentation generation without drift.
 */
export const FREESTYLE_CONTROL_REGISTRY = Object.freeze([
  // Targets & Layers (U01..U06)
  { id: 'U01', group: 'Targets & Layers', label: 'Target Layer Selector', path: 'activeTargetId', unit: '', type: 'enum', range: FREESTYLE_TARGET_IDS.join('|'), defaultValue: 'proteinSurface', engine: 'StudioEngine per-target mesh/material resolver', backends: 'WebGPU, WebGL2, GLB' },
  { id: 'U02', group: 'Targets & Layers', label: 'Target Layer Visibility', path: 'targets.*.visible', unit: '', type: 'boolean', range: 'true|false', defaultValue: 'true (surface/ligand/metals)', engine: 'Scene group component inclusion', backends: 'WebGPU, WebGL2, GLB, Blender' },
  { id: 'U03', group: 'Targets & Layers', label: 'Layer Lock / Solo / Bypass', path: 'targets.*.locked|solo|bypass', unit: '', type: 'boolean', range: 'true|false', defaultValue: 'false', engine: 'Effective target filter & mutation guard', backends: 'WebGPU, WebGL2' },
  { id: 'U04', group: 'Targets & Layers', label: 'Apply to Selection (Multi-Target)', path: 'selectedTargetIds', unit: '', type: 'action', range: '1..10 targets', defaultValue: '[proteinSurface]', engine: 'Batch target material/texture propagator', backends: 'WebGPU, WebGL2' },
  { id: 'U05', group: 'Targets & Layers', label: 'Copy / Paste / Reset Layer', path: 'targets.*', unit: '', type: 'action', range: 'clipboard', defaultValue: 'n/a', engine: 'Layer deep-clone & reset', backends: 'WebGPU, WebGL2' },
  { id: 'U06', group: 'Targets & Layers', label: 'Sub-Layer Switches & Order', path: 'targets.*.materialEnabled|texture.enabled|fiber.enabled|order', unit: '', type: 'boolean|int', range: '0..9', defaultValue: 'mat=true, tex/fib=false', engine: 'Independent material/texture/fiber stack', backends: 'WebGPU, WebGL2' },

  // Material & Shading (U07..U16)
  { id: 'U07', group: 'Material', label: 'Material Preset (16 Artistic + 12x72 PBR)', path: 'targets.*.material.presetId', unit: '', type: 'enum', range: '16 artistic + custom + 12x72', defaultValue: 'custom', engine: 'MeshPhysicalMaterial preset loader', backends: 'WebGPU, WebGL2, GLB' },
  { id: 'U08', group: 'Material', label: 'Albedo Color & Color Mode', path: 'targets.*.material.albedo|colorMode', unit: 'hex', type: 'color|enum', range: 'uniform|cpk|chain|secondary|hydrophobicity|scientific', defaultValue: '#cbd5e1 / uniform', engine: 'MeshPhysicalMaterial.color & vertex colors', backends: 'WebGPU, WebGL2, GLB' },
  { id: 'U09', group: 'Material', label: 'Opacity', path: 'targets.*.material.opacity', unit: '', type: 'number', range: '0.05..1.0', defaultValue: 1.0, engine: 'MeshPhysicalMaterial.opacity/transparent', backends: 'WebGPU, WebGL2, GLB' },
  { id: 'U10', group: 'Material', label: 'Roughness & Metalness', path: 'targets.*.material.roughness|metalness', unit: '', type: 'number', range: '0.0..1.0', defaultValue: '0.42 / 0.0', engine: 'MeshPhysicalMaterial.roughness & metalness', backends: 'WebGPU, WebGL2, GLB' },
  { id: 'U11', group: 'Material', label: 'Transmission, IOR, Thickness & Attenuation', path: 'targets.*.material.transmission|ior|thickness|attenuationColor|attenuationDistance', unit: 'Å', type: 'number|color', range: 'T 0..1, IOR 1..2.5, Th 0..8, Dist 0.2..20', defaultValue: '0 / 1.48 / 0 / #7dd3fc / 4.5', engine: 'WebGPU dielectric volume refraction (WebGL2 alpha fallback)', backends: 'WebGPU full; WebGL2 translucent approx' },
  { id: 'U12', group: 'Material', label: 'Clearcoat & Clearcoat Roughness', path: 'targets.*.material.clearcoat|clearcoatRoughness', unit: '', type: 'number', range: '0.0..1.0', defaultValue: '0.0 / 0.2', engine: 'MeshPhysicalMaterial.clearcoat*', backends: 'WebGPU, WebGL2, GLB' },
  { id: 'U13', group: 'Material', label: 'Sheen Intensity, Roughness & Color', path: 'targets.*.material.sheen|sheenRoughness|sheenColor', unit: 'hex', type: 'number|color', range: '0.0..1.0', defaultValue: '0.0 / 0.6 / #ffffff', engine: 'MeshPhysicalMaterial.sheen*', backends: 'WebGPU, WebGL2, GLB' },
  { id: 'U14', group: 'Material', label: 'Anisotropy & Rotation', path: 'targets.*.material.anisotropy|anisotropyRotationDeg', unit: '°', type: 'number', range: '0..1, 0..360°', defaultValue: '0.0 / 0°', engine: 'MeshPhysicalMaterial.anisotropy & anisotropyRotation', backends: 'WebGPU full; WebGL2 directional approx' },
  { id: 'U15', group: 'Material', label: 'Iridescence, IOR & Film Thickness', path: 'targets.*.material.iridescence|iridescenceIor|iridescenceThicknessNm', unit: 'nm', type: 'number', range: '0..1, IOR 1..2.4, 100..900 nm', defaultValue: '0.0 / 1.42 / 400 nm', engine: 'MeshPhysicalMaterial.iridescence*', backends: 'WebGPU full; WebGL2 thin-film approx' },
  { id: 'U16', group: 'Material', label: 'Emission, SSS & Normal/Bump Strength', path: 'targets.*.material.emissiveColor|emissiveIntensity|sssStrength|sssColor|sssRadius|normalStrength', unit: 'Å', type: 'number|color', range: 'Em 0..4, SSS 0..1, Rad 0.1..5, Nrm 0..2', defaultValue: '0 / 0 / 1.2 / 0.45', engine: 'MeshPhysicalMaterial emissive, scatterStrength/multiscatterColor, normalScale', backends: 'WebGPU full GI+SSS; WebGL2 direct emissive+tint' },

  // Procedural Textures & Effects (U17..U21)
  { id: 'U17', group: 'Texture & Effects', label: 'Procedural Texture Kind', path: 'targets.*.texture.kind', unit: '', type: 'enum', range: FREESTYLE_TEXTURE_KINDS.map((k) => k.id).join('|'), defaultValue: 'none', engine: 'Object-space 3D procedural vertex/normal/roughness generator', backends: 'WebGPU, WebGL2, GLB (baked)' },
  { id: 'U18', group: 'Texture & Effects', label: 'Texture Scale, Rotation & Offset', path: 'targets.*.texture.scale|rotationDeg|offsetX|offsetY', unit: '°', type: 'number', range: 'Scale 0.1..12, Rot 0..360°, Off -5..5', defaultValue: '2.2 / 0° / 0,0', engine: 'Procedural 3D coordinate & UV transform', backends: 'WebGPU, WebGL2' },
  { id: 'U19', group: 'Texture & Effects', label: 'Texture Seed & Object-Space Lock', path: 'targets.*.texture.seed|objectSpace', unit: '', type: 'int|boolean', range: '0..999999, true|false', defaultValue: '42 / true', engine: 'Deterministic Mulberry32/hash3i coordinate sampling', backends: 'WebGPU, WebGL2' },
  { id: 'U20', group: 'Texture & Effects', label: 'Color Ramp (A/B/C), Strength & Blend', path: 'targets.*.texture.colorA|colorB|colorC|strength|blendMode', unit: 'hex', type: 'color|number|enum', range: '0..2, multiply|mix|add|overlay', defaultValue: '#1e3a5f/#18a595/#f8fafc, 0.65, mix', engine: '3-stop procedural ramp & vertex/albedo compositor', backends: 'WebGPU, WebGL2' },
  { id: 'U21', group: 'Texture & Effects', label: 'Masking & Micro-Scratches', path: 'targets.*.texture.maskMode|maskThreshold|scratchIntensity', unit: '', type: 'enum|number', range: 'all|pocket-outside|crevice-ao|curvature, 0..1', defaultValue: 'all / 0.45 / 0.0', engine: 'Pocket/AO/curvature procedural mask + scratch normal perturbation', backends: 'WebGPU, WebGL2' },

  // 3D Fiber, Fur, Felt & Yarn (U22..U31)
  { id: 'U22', group: 'Fiber & Yarn', label: 'Fiber / Protrusion Kind & Length', path: 'targets.*.fiber.kind|length', unit: 'Å', type: 'enum|number', range: '0.05..2.5 Å', defaultValue: 'fur / 0.68 Å', engine: 'buildSurfaceFurGeometry / buildLigandFeltGeometry / protrusions', backends: 'WebGPU, WebGL2, GLB (baked)' },
  { id: 'U23', group: 'Fiber & Yarn', label: 'Fiber Density', path: 'targets.*.fiber.density', unit: '×', type: 'number', range: '0.0..1.5 (0 = 0 strands)', defaultValue: 0.9, engine: 'Area-weighted CDF strand count with GPU budget clamp', backends: 'WebGPU, WebGL2' },
  { id: 'U24', group: 'Fiber & Yarn', label: 'Fiber Thickness & Pocket Clearance', path: 'targets.*.fiber.thickness|pocketClearance', unit: 'Å', type: 'number', range: '0.015..0.22 Å, 0..8 Å', defaultValue: '0.068 Å / 4.5 Å', engine: 'Tapered ribbon width & pocket repulsion radius', backends: 'WebGPU, WebGL2' },
  { id: 'U25', group: 'Fiber & Yarn', label: 'Strand Curve Segments', path: 'targets.*.fiber.segments', unit: 'segs', type: 'int', range: '2..12', defaultValue: 5, engine: 'Multi-segment smooth curved strand tessellation', backends: 'WebGPU, WebGL2' },
  { id: 'U26', group: 'Fiber & Yarn', label: 'Bend & Curl', path: 'targets.*.fiber.bend|curl', unit: '', type: 'number', range: '0.0..1.0', defaultValue: '0.45 / 0.44', engine: 'Quadratic bend droop & sinusoidal helical crimp', backends: 'WebGPU, WebGL2' },
  { id: 'U27', group: 'Fiber & Yarn', label: 'Clumping, Fuzziness & Fiber Seed', path: 'targets.*.fiber.clumping|fuzziness|seed', unit: '', type: 'number|int', range: '0.0..1.0, seed 0..999999', defaultValue: '0.48 / 0.36 / 42', engine: '3D spatial voxel tuft attractors, stray hair ratio & deterministic fiber seed', backends: 'WebGPU, WebGL2' },
  { id: 'U28', group: 'Fiber & Yarn', label: 'Randomness & Surface Alignment', path: 'targets.*.fiber.randomness|surfaceAlign', unit: '', type: 'number', range: '0.0..1.0', defaultValue: '0.35 / 0.22', engine: 'Per-strand jitter & normal-vs-tangent combing factor', backends: 'WebGPU, WebGL2' },
  { id: 'U29', group: 'Fiber & Yarn', label: 'Root-to-Tip Color Gradient', path: 'targets.*.fiber.rootColor|tipColor', unit: 'hex', type: 'color', range: '#rrggbb', defaultValue: '#0a5850 -> #38dec9', engine: 'Per-vertex linear root-to-tip fiber color interpolation', backends: 'WebGPU, WebGL2, GLB' },
  { id: 'U30', group: 'Fiber & Yarn', label: 'Yarn Strands, Twist, Direction, Braid & CPK Blend', path: 'targets.ligandBonds.fiber.yarnStrands|yarnTwist|yarnTwistDir|yarnBraided|cpkBlend', unit: 'turns/Å', type: 'number|int|boolean', range: '1..12 strands, 0..4 turns/Å, ±1, 0..1 CPK', defaultValue: '3 / 2.0 / +1 / true / 0.0', engine: 'buildBraidedYarnBondsGeometry continuous helical tubes', backends: 'WebGPU, WebGL2, GLB' },
  { id: 'U31', group: 'Fiber & Yarn', label: 'Wind Animation (Enable, Strength, Speed, Dir, Phase)', path: 'targets.*.fiber.wind.*', unit: 'Hz / ° / s', type: 'boolean|number', range: 'Str 0..1, Spd 0.2..3, Dir 0..360°, Phase 0..10s', defaultValue: 'off / 0.35 / 1.0 / 35° / 0s', engine: 'Non-root vertex sinusoidal wind phase deformation', backends: 'WebGPU, WebGL2' },

  // Lighting & Environment (U32..U36)
  { id: 'U32', group: 'Lighting & Environment', label: 'Multi-Light Studio Rig (Key/Fill/Rim + Accents)', path: 'lighting.lights[*]', unit: 'K / °', type: 'array', range: '1..6 lights, 1800..12000K, Int 0..6, Size 0.2..3', defaultValue: 'Key/Fill/Rim', engine: 'ShapedAreaLight (WebGPU) / DirectionalLight (WebGL2)', backends: 'WebGPU full area lights; WebGL2 directional' },
  { id: 'U33', group: 'Lighting & Environment', label: 'Light Frame Lock (Camera vs World)', path: 'lighting.lockToCamera', unit: '', type: 'boolean', range: 'true|false', defaultValue: true, engine: 'StudioEngine.lightsPinnedToWorld sync', backends: 'WebGPU, WebGL2' },
  { id: 'U34', group: 'Lighting & Environment', label: 'Shadows (On, Strength, Softness) & AO', path: 'lighting.castShadows|shadowStrength|shadowSoftness|ambientOcclusion', unit: '', type: 'boolean|number', range: '0..1, Soft 0.2..3, AO 0..1', defaultValue: 'on / 0.54 / 1.0 / 0.68', engine: 'visibleToShadowRays, area light size & cavity AO bake', backends: 'WebGPU, WebGL2' },
  { id: 'U35', group: 'Lighting & Environment', label: 'HDRI Environment, Custom .hdr Upload, Rotation & Intensity', path: 'lighting.hdriPreset|hdriCustomName|hdriRotationDeg|hdriIntensity|hdriVisible', unit: '°', type: 'enum|file|number|boolean', range: '0..360°, Int 0..3', defaultValue: 'studio-soft / 0° / 0.78 / hidden', engine: 'Equirectangular RGBE/image HDRI loader + environmentRotation', backends: 'WebGPU full; WebGL2 PMREM' },
  { id: 'U36', group: 'Lighting & Environment', label: 'Background Mode (Solid/Gradient/Transparent/HDRI)', path: 'lighting.backgroundMode|backgroundColor|backgroundGradientTop|backgroundGradientBottom|backgroundGradientAngleDeg', unit: 'hex / °', type: 'enum|color|number', range: 'solid|gradient|transparent|hdri', defaultValue: 'solid / #0b1a36', engine: 'Scene background texture/color & transparent alpha clear', backends: 'WebGPU, WebGL2, PNG alpha' },

  // Camera & Optics (U37..U41)
  { id: 'U37', group: 'Camera & Optics', label: 'Projection, FOV & Ortho Scale', path: 'cameraOptics.projection|fovDeg|orthoScale', unit: '° / Å', type: 'enum|number', range: 'FOV 10..120°, Ortho 6..240 Å', defaultValue: 'perspective / 36° / 42 Å', engine: 'PerspectiveCamera / OrthographicCamera sync', backends: 'WebGPU, WebGL2, Blender' },
  { id: 'U38', group: 'Camera & Optics', label: 'Depth of Field, Click-to-Focus & Aperture f-Stop', path: 'cameraOptics.dofEnabled|focusDistance|focusOffset|dofFStop', unit: 'Å / f', type: 'boolean|number', range: 'Offset -60..60 Å, f/0.7..22', defaultValue: 'off / 0 Å / f/5.6', engine: 'PhysicalCamera focusDistance & fStop + Raycaster click-pick', backends: 'WebGPU true optical DoF; WebGL2 focus stored' },
  { id: 'U39', group: 'Camera & Optics', label: 'Camera Roll, Lock, Guides, Cavity Cutout & Reveal Pocket', path: 'cameraOptics.rollDeg|cameraLocked|carveLigandCavity|guides', unit: '°', type: 'number|boolean|enum', range: '-180..180°, off/on, none|thirds|golden|center-cross|safe-frame', defaultValue: '0° / unlocked / intact cavity / none', engine: 'Camera up-vector roll, OrbitControls lock, opt-in ligand cavity cutout, SVG guide overlay', backends: 'WebGPU, WebGL2' },
  { id: 'U40', group: 'Camera & Optics', label: 'Near/Far Clipping Slab & Capped Slice', path: 'cameraOptics.slabEnabled|slabNearOffset|slabFarOffset|sliceMode|sliceOffset|sliceThickness|sliceInvert|sliceAffectAtoms', unit: 'Å', type: 'boolean|enum|number', range: 'Slab ±120 Å, Slice ±50 Å', defaultValue: 'off / none', engine: 'ViewOptics slab & capped cross-section plane clipper', backends: 'WebGPU, WebGL2' },
  { id: 'U41', group: 'Camera & Optics', label: 'Depth Fog (Front, Back, Clear Band & Color)', path: 'cameraOptics.fogEnabled|fogFrontIntensity|fogBackIntensity|fogClearHalfWidth|fogColor', unit: 'Å / hex', type: 'boolean|number|color', range: '0..1, Band 1..40 Å', defaultValue: 'off / 0.2 / 0.55 / 8 Å', engine: 'WebGL depth-fog overlay composited in viewport & PNG', backends: 'WebGPU, WebGL2' },

  // Path Tracing & Render Engine (U42..U44)
  { id: 'U42', group: 'Path Tracing', label: 'Samples & Bounce Limits (Max/Transparent/SSS)', path: 'render.samples|maxBounces|maxTransparentBounces|maxSubsurfaceBounces', unit: 'spp', type: 'int', range: 'Spp 1..4096, B 1..16, TB 1..32, SSS 0..256', defaultValue: '96 / 10 / 16 / 128', engine: 'WebGPUPathTracer maxSamples, maxBounces, maxTransparentBounces, maxSubsurfaceBounces', backends: 'WebGPU (WebGL2 stores for export/handoff)' },
  { id: 'U43', group: 'Path Tracing', label: 'Indirect Clamp, Glossy Filter & Adaptive Preview', path: 'render.clampIndirect|filterGlossyFactor|previewScale|adaptivePreview|adaptiveFrameBudgetMs', unit: 'ms', type: 'number|boolean', range: 'Clamp 0..32, Gloss 0..2, Scale 0.25..1, 8..60ms', defaultValue: '8 / 0.8 / 1.0 / on / 18ms', engine: 'WebGPUPathTracer clampIndirect, filterGlossyFactor, renderScale, dynamicLowRes, targetFrameTime', backends: 'WebGPU' },
  { id: 'U44', group: 'Path Tracing', label: 'Intel OIDN Denoise & Before/After/Split Compare', path: 'render.oidnEnabled|oidnCompareMode|oidnSplitPos', unit: '', type: 'boolean|enum|number', range: 'after|before|split, 0.05..0.95', defaultValue: 'on / after / 0.5', engine: 'OIDNDenoiser enable + pre-denoise snapshot split overlay', backends: 'WebGPU' },

  // Post-FX & Output (U45..U48)
  { id: 'U45', group: 'Post-FX & Output', label: 'Tone Mapping', path: 'postFx.toneMapping', unit: '', type: 'enum', range: 'agx|aces|neutral', defaultValue: 'agx', engine: 'renderer.toneMapping (AgX / ACESFilmic / Neutral)', backends: 'WebGPU, WebGL2' },
  { id: 'U46', group: 'Post-FX & Output', label: 'Exposure EV, White Balance, Contrast & Saturation', path: 'postFx.exposure|whiteBalanceK|contrast|saturation', unit: 'EV / K', type: 'number', range: 'EV -3..3, WB 2500..11000K, Con 0.5..1.6, Sat 0..2', defaultValue: '0 EV / 6500K / 1.0 / 1.0', engine: 'Renderer exposure + pixel-accurate display & PNG grading pass', backends: 'WebGPU, WebGL2' },
  { id: 'U47', group: 'Post-FX & Output', label: 'Bloom & Vignette', path: 'postFx.bloomEnabled|bloomIntensity|bloomThreshold|vignetteIntensity', unit: '', type: 'boolean|number', range: 'Bloom 0..1.5 (Thr 0.3..1.5), Vig 0..1', defaultValue: 'off / 0.35 / 0.78 / 0.0', engine: 'Bright-pass separable bloom + radial vignette (alpha-safe)', backends: 'WebGPU, WebGL2' },
  { id: 'U48', group: 'Post-FX & Output', label: 'PNG Resolution, DPI (pHYs), Labels & Aux Passes', path: 'postFx.exportWidth|exportHeight|exportDpi|includeLabels|exportAuxPasses', unit: 'px / DPI', type: 'int|boolean', range: '640..8192 px, 72..600 DPI, Albedo/Normal/Depth', defaultValue: '1920x1080 @ 300 DPI', engine: 'High-res Studio PNG + pHYs DPI + real Albedo/Normal/Depth pass renderer', backends: 'WebGPU, WebGL2' },

  // Workflow, History & Look I/O (U49..U53)
  { id: 'U49', group: 'Workflow & I/O', label: 'Freestyle Entry (Current Look / Neutral / Resume)', path: 'entryOrigin', unit: '', type: 'action', range: 'current-look|neutral|resume', defaultValue: 'current-look', engine: '1:1 snapshot converter with unsaved draft prompt', backends: 'All' },
  { id: 'U50', group: 'Workflow & I/O', label: 'Undo / Redo Stack (100 Steps)', path: 'workflow.history', unit: 'steps', type: 'action', range: '0..100 (Ctrl+Z / Ctrl+Y)', defaultValue: '0', engine: 'Coalesced drag-commit history stack', backends: 'All' },
  { id: 'U51', group: 'Workflow & I/O', label: 'A/B Compare Snapshot & Split Wipe', path: 'workflow.abCompare', unit: '', type: 'action', range: 'off|split|toggle', defaultValue: 'off', engine: 'Canvas frame capture & interactive split divider', backends: 'WebGPU, WebGL2' },
  { id: 'U52', group: 'Workflow & I/O', label: 'Save / Load Look JSON & Named Variants', path: 'variants', unit: '', type: 'file|array', range: 'kite-freestyle-look-v1, up to 12 variants', defaultValue: '[]', engine: 'serializeFreestyleLookFile / parseFreestyleLookFile', backends: 'All' },
  { id: 'U53', group: 'Workflow & I/O', label: 'Search, Pin Favorites, Changed-Only & Telemetry', path: 'pinnedControls', unit: '', type: 'ui', range: 'search/filter/pin/reset', defaultValue: '[]', engine: 'FREESTYLE_CONTROL_REGISTRY live filter & engine diagnostics', backends: 'All' },
]);

export const FREESTYLE_EXPERT_EXPANSIONS = Object.freeze([
  { id: 'X01', label: 'Per-Chain Material & Color Overrides', path: 'chainOverrides' },
  { id: 'X02', label: 'Selected Residue Mask & Invert Selection', path: 'residueScope' },
  { id: 'X03', label: 'Saved Camera Bookmarks (Per-Look Framing)', path: 'cameraOptics.savedCameras' },
  { id: 'X04', label: 'Named Look Variants & A/B Compare', path: 'variants' },
  { id: 'X05', label: 'Replace Unlocked Layers from Preset', path: 'targets.*.locked' },
  { id: 'X06', label: 'Live Path-Tracing Adaptive Preview & Budget', path: 'render.adaptivePreview|adaptiveFrameBudgetMs|previewScale' },
  { id: 'X07', label: 'Search, Pin Favorites, Shift Fine-Step & Double-Click Reset', path: 'pinnedControls' },
  { id: 'X08', label: 'Auxiliary Render Pass Export (Albedo, Normal, Depth)', path: 'postFx.exportAuxPasses' },
]);
