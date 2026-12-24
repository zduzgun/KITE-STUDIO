// SPDX-License-Identifier: Apache-2.0
// Permanent Automated Regression Suite for Artistic Visualization — Freestyle Studio Workspace.
// Covers: FS-01..FS-09, all 53 core controls (U01..U53), all 8 expert expansions (X01..X08),
// 1:1 Preset-to-Freestyle conversion, Look JSON portability/validation, .kiteproj compaction,
// RGBE .hdr parsing, alpha-safe Post-FX, and all 4 production Freestyle showcase looks.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import * as THREE from 'three';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'oidn-webgpu') {
      return { shortCircuit: true, url: 'kite-mock-oidn:///oidn-webgpu' };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === 'kite-mock-oidn:///oidn-webgpu') {
      return { shortCircuit: true, format: 'module', source: 'export async function initUNetFromURL() {}' };
    }
    return nextLoad(url, context);
  },
});

const sceneMod = await import('../../scene/src/index.js');
const ptMod = await import('../../studio-pathtracer/src/index.js');
const fsPanelMod = await import('../src/panels/studioFreestylePanel.js');

const {
  ARTISTIC_STYLES,
  FREESTYLE_CONTROL_REGISTRY,
  FREESTYLE_EXPERT_EXPANSIONS,
  FREESTYLE_FIBER_KINDS,
  FREESTYLE_LOOK_SCHEMA_VERSION,
  FREESTYLE_MATERIAL_PRESET_LIST,
  FREESTYLE_TARGET_IDS,
  FREESTYLE_TEXTURE_KINDS,
  applyArtisticStyleToAppearance,
  buildFreestyleShowcaseDraft,
  compactFreestyleDraftForProject,
  createFreestyleDraftFromAppearance,
  createNeutralFreestyleDraft,
  createScientificNeutralProfile,
  enterFreestyleModeInAppearance,
  extractScientificAppearanceForMolstar,
  normalizeFreestyleDraft,
  parseFreestyleLookFile,
  patchFreestyleDraftInAppearance,
  prepareSceneAppearanceForProjectSave,
  resolveArtisticGeometryBudget,
  resolveEffectiveStudioAppearance,
  resolveSceneAppearanceFromBookmark,
  serializeFreestyleLookFile,
  switchArtisticSubModeInAppearance,
  switchStudioModeInAppearance,
} = sceneMod;

const {
  applyFreestyleProceduralTextureToGeometry,
  applyFreestylePostFxToCanvas,
  buildBraidedYarnBondsGeometry,
  buildSurfaceFurGeometry,
  createFreestyleMaterial,
  createGradientBackgroundTexture,
  hasActiveFreestylePostFx,
  parseRgbeHdrBuffer,
  resolveStudioEnvironment,
} = ptMod;

const {
  renderArtisticSubModeSwitcherHtml,
  renderStudioFreestyleWorkspaceHtml,
} = fsPanelMod;

function makeSphere() {
  const geo = new THREE.IcosahedronGeometry(5.5, 2);
  const n = geo.attributes.position.count;
  const cols = new Float32Array(n * 3);
  cols.fill(0.8);
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return geo;
}

test('FS-01 & Registry Completeness: All 53 core controls (U01..U53), 10 targets, 17 material presets, 8 expert expansions (X01..X08)', () => {
  assert.equal(FREESTYLE_TARGET_IDS.length, 10, 'Freestyle must define all 10 targets');
  assert.equal(FREESTYLE_CONTROL_REGISTRY.length, 53, 'Freestyle registry must define exactly 53 core controls U01..U53');
  const ids = FREESTYLE_CONTROL_REGISTRY.map((c) => c.id);
  for (let i = 1; i <= 53; i += 1) {
    const id = `U${String(i).padStart(2, '0')}`;
    assert.ok(ids.includes(id), `Control ${id} must be registered in FREESTYLE_CONTROL_REGISTRY`);
  }
  assert.equal(FREESTYLE_EXPERT_EXPANSIONS.length, 8, 'Freestyle must define all 8 expert expansions X01..X08');
  for (let i = 1; i <= 8; i += 1) {
    assert.ok(FREESTYLE_EXPERT_EXPANSIONS.some((x) => x.id === `X0${i}`), `Expansion X0${i} must be registered`);
  }
  assert.ok(FREESTYLE_MATERIAL_PRESET_LIST.length >= 17, 'Custom + 16 artistic material presets required');
  assert.ok(FREESTYLE_TEXTURE_KINDS.length >= 14, 'At least 14 procedural texture kinds required');
  assert.ok(FREESTYLE_FIBER_KINDS.length >= 9, 'At least 9 fiber/protrusion kinds required');

  // Verify sub-mode switcher and workspace HTML markup render cleanly
  const switcherHtml = renderArtisticSubModeSwitcherHtml({ subMode: 'freestyle' });
  assert.ok(switcherHtml.includes('btn-art-submode-presets'));
  assert.ok(switcherHtml.includes('btn-art-submode-freestyle'));
  const wsHtml = renderStudioFreestyleWorkspaceHtml({ visible: true });
  assert.ok(wsHtml.includes('id="studio-freestyle-workspace"'));
  assert.ok(wsHtml.includes('id="fs-btn-save-look"'));
  assert.ok(wsHtml.includes('id="fs-btn-load-look"'));
  assert.ok(wsHtml.includes('id="fs-btn-undo"'));
  assert.ok(wsHtml.includes('id="fs-btn-redo"'));
  assert.ok(wsHtml.includes('id="fs-chain-scope-box"'), 'X01 per-chain scope box must exist');
  assert.ok(wsHtml.includes('id="fs-residue-scope-box"'), 'X02 selected residues mask box must exist');
  assert.ok(wsHtml.includes('id="fs-btn-replace-unlocked"'), 'X05 replace unlocked control must exist');
  assert.ok(wsHtml.includes('id="fs-btn-export-aux"'), 'X08 auxiliary pass export button must exist');
});

test('FS-02 & FS-03: 1:1 Preset-to-Freestyle conversion, Start Neutral, independent targets, solo/bypass/lock, and Scientific/Mol* isolation', () => {
  const sci = createScientificNeutralProfile();
  const furApp = applyArtisticStyleToAppearance(sci, 'fur-wool');
  const entered = enterFreestyleModeInAppearance(furApp, { entryMode: 'current-look' });
  assert.equal(entered.studioMode, 'artistic');
  assert.equal(entered.artisticProfile.subMode, 'freestyle');
  const fsDraft = entered.artisticProfile.freestyle;
  assert.ok(fsDraft);
  assert.equal(fsDraft.targets.proteinSurface.fiber.enabled, true, 'Fur & Wool -> Freestyle must preserve surface fibers');
  assert.equal(fsDraft.targets.proteinSurface.fiber.kind, 'fur');
  assert.equal(fsDraft.targets.ligandBonds.fiber.enabled, true, 'Fur & Wool -> Freestyle must preserve braided yarn bonds');
  assert.equal(fsDraft.targets.ligandBonds.fiber.kind, 'yarn');

  // Start Neutral produces clean texture-free, fiber-free canvas
  const neutral = createNeutralFreestyleDraft();
  assert.equal(neutral.targets.proteinSurface.fiber.enabled, false);
  assert.equal(neutral.targets.proteinSurface.texture.enabled, false);
  assert.equal(neutral.targets.ligandBonds.fiber.enabled, false);

  // Changing ligand target in Freestyle must NOT alter proteinSurface
  const editedDraft = normalizeFreestyleDraft({
    ...fsDraft,
    targets: {
      ...fsDraft.targets,
      ligandAtoms: {
        ...fsDraft.targets.ligandAtoms,
        material: { ...fsDraft.targets.ligandAtoms.material, presetId: 'gold', color: '#f5b83d', metalness: 1.0, roughness: 0.08 },
      },
    },
  });
  assert.equal(editedDraft.targets.proteinSurface.fiber.kind, 'fur');
  assert.equal(editedDraft.targets.ligandAtoms.material.presetId, 'gold');

  // Solo / bypass / visibility resolution
  const soloDraft = normalizeFreestyleDraft({
    ...editedDraft,
    targets: {
      ...editedDraft.targets,
      ligandAtoms: { ...editedDraft.targets.ligandAtoms, solo: true },
    },
  });
  const appSolo = patchFreestyleDraftInAppearance(entered, soloDraft, { markDirty: true });
  const effSolo = resolveEffectiveStudioAppearance(appSolo, { forEngine: true });
  assert.equal(effSolo.freestyleActive, true);
  assert.equal(effSolo.components.surface.visible, false, 'Non-solo surface must hide when ligandAtoms is soloed');
  assert.equal(effSolo.components.ligand.visible, true, 'Soloed ligand must stay visible');

  // Mol* and Scientific mode remain 100% clean even while Freestyle has extreme lighting/postFx/fibers
  const molstarClean = extractScientificAppearanceForMolstar(appSolo);
  assert.equal(molstarClean.studioMode, 'scientific');
  assert.equal(molstarClean.viewOptics.dofEnabled, false);
  const backToSci = switchStudioModeInAppearance(appSolo, 'scientific');
  assert.equal(backToSci.studioMode, 'scientific');
  assert.equal(backToSci.artisticProfile.freestyle.targets.ligandAtoms.material.presetId, 'gold', 'Freestyle draft must persist across Scientific round-trip');
});

test('FS-04..FS-07: Procedural 3D textures, all 17 Freestyle materials, multi-light HDRI lighting, and 4 production showcase looks', () => {
  const sphere = makeSphere();
  const basePos = Float32Array.from(sphere.attributes.position.array);
  const testedTexKinds = ['noise', 'voronoi', 'wood', 'velvet', 'grain', 'brushed', 'frost', 'moss', 'crystal', 'lava', 'origami', 'scratches', 'micro-bump'];
  for (const kind of testedTexKinds) {
    const out = applyFreestyleProceduralTextureToGeometry(sphere, {
      enabled: true,
      kind,
      scale: 2.0,
      strength: 0.7,
      displacement: 0.25,
      blendMode: 'mix',
      rampStops: ['#203040', '#6080a0', '#e0f0ff'],
      seed: 123,
    });
    assert.ok(out && out.attributes.color && out.attributes.position.count === sphere.attributes.position.count, `Texture ${kind} must emit valid vertex colors & geometry`);
    out.dispose();
  }
  assert.deepEqual(Array.from(sphere.attributes.position.array), Array.from(basePos), 'Source geometry must NEVER be mutated by Freestyle textures');

  for (const preset of FREESTYLE_MATERIAL_PRESET_LIST) {
    const mat = createFreestyleMaterial({ presetId: preset.id, color: '#99bbdd', roughness: 0.35, metalness: 0.2, transmission: 0.4, sssStrength: 0.5 }, { isWebGPU: true });
    assert.ok(mat && mat.isMaterial, `Material preset ${preset.id} must build a Three.js material`);
    mat.dispose();
  }

  // All 4 production showcase looks build valid drafts, environments & geometries
  for (const lookId of ['wool-gold', 'ice-neon', 'porcelain-wood', 'moss-crystal']) {
    const draft = buildFreestyleShowcaseDraft(lookId);
    assert.ok(draft.name.length > 3);
    const app = patchFreestyleDraftInAppearance(
      enterFreestyleModeInAppearance(createScientificNeutralProfile(), { entryMode: 'neutral' }),
      draft,
      { markDirty: true }
    );
    const eff = resolveEffectiveStudioAppearance(app, { forEngine: true });
    assert.equal(eff.freestyleActive, true);
    const env = resolveStudioEnvironment(eff);
    assert.ok(Array.isArray(env.lights) && env.lights.length >= 1 && env.lights.length <= 6);
  }

  // Yarn twists & strand count + density=0 -> null
  const testAtoms = [
    { x: 0, y: 0, z: 0, elem: 'C' },
    { x: 1.5, y: 0, z: 0, elem: 'N' },
  ];
  const segs = [{ p1: testAtoms[0], p2: testAtoms[1], elem1: 'C', elem2: 'N', order: 1 }];
  const yarn = buildBraidedYarnBondsGeometry(segs, testAtoms, { enabled: true, density: 1, yarnStrands: 6, yarnTwist: 2.5, yarnTwistDir: -1, yarnBraided: true }, { seed: 42 });
  assert.ok(yarn && yarn.attributes.position.count > 40);
  yarn.dispose();
  assert.equal(buildSurfaceFurGeometry(sphere, [], { enabled: true, density: 0 }, { seed: 42 }), null, 'density=0 must emit 0 strands');
  sphere.dispose();
});

test('FS-08 & FS-09: Look JSON portability, zero coordinate leak, corrupt rejection, missing HDRI fallback, and .kiteproj compaction', () => {
  const draft = buildFreestyleShowcaseDraft('wool-gold');
  draft.lighting.hdriPreset = 'custom-file';
  draft.lighting.hdriCustomName = 'C:\\Users\\Demo\\missing-studio-dome.hdr';
  draft.lighting.hdriCustomDataUrl = 'data:application/octet-stream;base64,' + 'A'.repeat(600 * 1024);

  // Portable Look JSON strips large inline HDRI data URLs and NEVER contains coordinates, meshes, or personal paths
  const lookObj = serializeFreestyleLookFile(draft);
  const jsonText = JSON.stringify(lookObj);
  assert.ok(jsonText.includes(FREESTYLE_LOOK_SCHEMA_VERSION));
  assert.ok(!jsonText.includes('ATOM  '), 'Look JSON must never embed PDB coordinates');
  assert.ok(!jsonText.includes('positions'), 'Look JSON must never embed geometry buffers');
  assert.ok(!jsonText.includes('C:\\Users\\'), 'Look JSON must never embed local file paths');
  assert.equal(lookObj.look.lighting.hdriCustomName, 'missing-studio-dome.hdr', 'Only basename is retained');
  assert.equal(lookObj.look.lighting.hdriCustomDataUrl, null, 'Oversized custom HDRI data URL is stripped');

  // Loading Look JSON with missing custom HDRI data emits graceful warning and preserves all settings
  const parsed = parseFreestyleLookFile(jsonText);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.draft.name, draft.name);
  assert.equal(parsed.draft.targets.proteinSurface.fiber.kind, 'fur');
  assert.equal(parsed.draft.targets.proteinSurface.material.presetId, 'wool');
  assert.equal(parsed.draft.targets.ligandAtoms.material.presetId, 'gold');
  assert.ok(parsed.warnings.some((w) => w.includes('missing-studio-dome.hdr')), 'Missing custom HDRI must produce non-fatal fallback warning');

  // Corrupt JSON / wrong schema rejected cleanly
  assert.equal(parseFreestyleLookFile('{not valid json').ok, false);
  assert.equal(parseFreestyleLookFile(JSON.stringify({ schema: 'wrong-v99', look: {} })).ok, false);
  assert.equal(parseFreestyleLookFile(JSON.stringify({ schema: FREESTYLE_LOOK_SCHEMA_VERSION })).ok, false);

  // .kiteproj save compaction keeps Freestyle bookmark compact and restores Freestyle mode cleanly
  const entered = patchFreestyleDraftInAppearance(
    enterFreestyleModeInAppearance(createScientificNeutralProfile(), { entryMode: 'neutral' }),
    draft,
    { markDirty: true }
  );
  const hugeDraft = normalizeFreestyleDraft({
    ...draft,
    lighting: { ...draft.lighting, hdriCustomName: 'missing-studio-dome.hdr', hdriCustomDataUrl: 'data:application/octet-stream;base64,' + 'B'.repeat(90000) },
  });
  const compacted = compactFreestyleDraftForProject(hugeDraft);
  assert.equal(compacted.lighting.hdriCustomDataUrl, null, 'Oversized inline HDRI must be stripped from .kiteproj bookmark');
  assert.equal(compacted.lighting.hdriCustomName, 'missing-studio-dome.hdr');
  const savedApp = prepareSceneAppearanceForProjectSave(entered);
  const restored = resolveSceneAppearanceFromBookmark(createScientificNeutralProfile(), { scene_appearance: savedApp });
  assert.equal(restored.studioMode, 'artistic');
  assert.equal(restored.artisticProfile.subMode, 'freestyle');
  assert.equal(restored.artisticProfile.freestyle.name, draft.name);
});

test('FS-06 & FS-07 Helpers: Pure-JS Radiance .hdr RGBE decoder, gradient texture, and alpha-safe Post-FX', () => {
  // Build a minimal valid uncompressed 2x2 Radiance .hdr buffer
  const header = '#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 2 +X 2\n';
  const hdrBytes = new Uint8Array(header.length + 2 * 2 * 4);
  for (let i = 0; i < header.length; i += 1) hdrBytes[i] = header.charCodeAt(i);
  // RGBE pixel: (128, 160, 192, 129) -> linear RGB > 0.5 with B > R
  for (let p = 0; p < 4; p += 1) {
    hdrBytes[header.length + p * 4 + 0] = 128;
    hdrBytes[header.length + p * 4 + 1] = 160;
    hdrBytes[header.length + p * 4 + 2] = 192;
    hdrBytes[header.length + p * 4 + 3] = 129;
  }
  const decodedTex = parseRgbeHdrBuffer(hdrBytes.buffer);
  assert.equal(decodedTex.image.width, 2);
  assert.equal(decodedTex.image.height, 2);
  assert.equal(decodedTex.image.data.length, 2 * 2 * 4);
  assert.ok(decodedTex.image.data[0] > 0.5 && decodedTex.image.data[2] > decodedTex.image.data[0], 'RGBE linear float decoding must preserve color ratios');
  decodedTex.dispose();
  assert.throws(() => parseRgbeHdrBuffer(new TextEncoder().encode('NOT_AN_HDR').buffer), /Invalid Radiance/i);

  // Gradient background texture builds valid 128x128 DataTexture
  const gradTex = createGradientBackgroundTexture('#102030', '#050a14', 45);
  assert.ok(gradTex && gradTex.image.width === 128 && gradTex.image.height === 128);
  gradTex.dispose();

  // Alpha-safe Post-FX: [0,0,0,0] background pixels MUST remain exact [0,0,0,0] even under strong Bloom + Vignette + WB!
  const w = 4;
  const h = 4;
  const pixels = new Uint8ClampedArray(w * h * 4);
  // Pixel (1,1) is opaque bright white; all other pixels are [0,0,0,0] transparent
  const mid = (1 * w + 1) * 4;
  pixels[mid] = 250;
  pixels[mid + 1] = 240;
  pixels[mid + 2] = 230;
  pixels[mid + 3] = 255;
  const fakeCanvas = {
    width: w,
    height: h,
    getContext() {
      return {
        getImageData: () => ({ data: pixels, width: w, height: h }),
        putImageData: (img) => {
          pixels.set(img.data);
        },
      };
    },
  };
  const postFx = {
    whiteBalanceK: 7600,
    tint: 0.3,
    contrast: 1.4,
    saturation: 1.5,
    bloomEnabled: true,
    bloomThreshold: 0.5,
    bloomIntensity: 1.2,
    bloomRadius: 1.0,
    vignetteStrength: 0.85,
    vignetteSoftness: 0.4,
  };
  assert.equal(hasActiveFreestylePostFx(postFx), true);
  assert.equal(applyFreestylePostFxToCanvas(fakeCanvas, postFx, { preserveTransparentAlpha: true }), true);
  // Corner transparent pixel (0,0) MUST stay strictly [0,0,0,0] (zero bloom/vignette fringe!)
  assert.deepEqual([pixels[0], pixels[1], pixels[2], pixels[3]], [0, 0, 0, 0], 'Transparent background pixel must remain exact [0,0,0,0]');
  // Opaque foreground pixel (1,1) stays opaque
  assert.equal(pixels[mid + 3], 255);
});

test('FS-03 / FS-09 / PERF-02 regressions: intact-cavity default + opt-in carveLigandCavity, chainOverrides shorthand, 4 showcase contracts, and >50k A^2 GPU budget clamp', () => {
  // 1. Freestyle defaults to intact Scientific cavity (surfaceCarve='none') and carves only when user checks Expose ligand (carveLigandCavity=true)
  const wg = buildFreestyleShowcaseDraft('wool-gold');
  assert.equal(wg.cameraOptics.carveLigandCavity, false, 'Freestyle must keep intact Scientific cavity by default');
  const appWg = patchFreestyleDraftInAppearance(
    enterFreestyleModeInAppearance(createScientificNeutralProfile(), { entryMode: 'neutral' }),
    wg,
    { markDirty: false }
  );
  const effWg = resolveEffectiveStudioAppearance(appWg, { forEngine: true });
  assert.equal(effWg.surfaceCarve, 'none', 'Freestyle default must match Scientific intact cavity (surfaceCarve=none)');

  const wgCarved = { ...wg, cameraOptics: { ...wg.cameraOptics, carveLigandCavity: true } };
  const appWgCarved = patchFreestyleDraftInAppearance(appWg, wgCarved, { markDirty: true });
  const effWgCarved = resolveEffectiveStudioAppearance(appWgCarved, { forEngine: true });
  assert.equal(effWgCarved.surfaceCarve, 'preset', 'Opt-in carveLigandCavity=true must activate pocket cutout (surfaceCarve=preset)');
  assert.equal(appWgCarved.artisticProfile.carveLigandCavity, true, 'carveLigandCavity must sync back to artisticProfile');

  const appWgUnchecked = patchFreestyleDraftInAppearance(appWgCarved, { ...wgCarved, cameraOptics: { ...wgCarved.cameraOptics, carveLigandCavity: false } }, { markDirty: true });
  assert.equal(resolveEffectiveStudioAppearance(appWgUnchecked, { forEngine: true }).surfaceCarve, 'none', 'Unchecking carveLigandCavity must cleanly restore intact cavity');

  const effWgOff = resolveEffectiveStudioAppearance({ ...appWgCarved, surfaceCarve: 'off' }, { forEngine: true });
  assert.equal(effWgOff.surfaceCarve, 'none', 'Explicit surfaceCarve=off must override to none');

  // 2. Exact showcase contracts (FS-09)
  assert.equal(wg.targets.proteinSurface.material.presetId, 'wool');
  assert.equal(wg.targets.ligandAtoms.material.presetId, 'gold');
  assert.equal(wg.targets.ligandBonds.material.presetId, 'glass');
  assert.equal(wg.targets.hbonds.visible, true);
  assert.equal(wg.lighting.backgroundMode, 'solid');
  assert.equal(wg.lighting.backgroundColor, '#05060a');
  assert.equal(wg.lighting.lights[2].color, '#a855f7');

  const pw = buildFreestyleShowcaseDraft('porcelain-wood');
  assert.equal(pw.targets.proteinSurface.material.presetId, 'porcelain');
  assert.equal(pw.targets.proteinSurface.texture.enabled, false);
  assert.equal(pw.targets.ligandAtoms.material.presetId, 'wood');
  assert.equal(pw.targets.ligandAtoms.texture.kind, 'wood');
  assert.equal(pw.targets.ligandBonds.material.presetId, 'gold');

  // 3. chainOverrides accepts both shorthand material objects and full target layers
  const dShort = normalizeFreestyleDraft({
    chainOverrides: { A: { albedo: '#e11d48', roughness: 0.15, metalness: 0.9 } },
  });
  assert.equal(dShort.chainOverrides.A.material.albedo, '#e11d48');
  assert.equal(dShort.chainOverrides.A.material.metalness, 0.9);
  const dFull = normalizeFreestyleDraft({
    chainOverrides: { B: { visible: true, material: { albedo: '#0ea5e9', roughness: 0.2 } } },
  });
  assert.equal(dFull.chainOverrides.B.material.albedo, '#0ea5e9');

  // 4. Large-surface (>50,000 A^2) budget clamp protects GPU stability with clear user notice
  const largeBudget = resolveArtisticGeometryBudget('final', {
    surfaceAreaApprox: 58000,
    maxStorageBufferBytes: 134217728,
    renderBackend: 'webgpu',
  });
  assert.equal(largeBudget.requestedQuality, 'final');
  assert.equal(largeBudget.appliedQuality, 'balanced');
  assert.ok(largeBudget.maxProteinStrands < 60000, 'Strand count must clamp on >50,000 A^2 surfaces');
  assert.ok(typeof largeBudget.notice === 'string' && largeBudget.notice.includes('Large protein surface'), 'Budget clamp must surface an explicit user notice');
});

test('Freestyle 85-slider audit regressions: sliceMode aliases, gradient 0° vs 180°, Freestyle shadowStrength modulation, and step=1 samples', () => {
  // 1. All 5 Freestyle sliceMode aliases normalize cleanly into StudioEngine canonical modes
  const baseFs = enterFreestyleModeInAppearance(createScientificNeutralProfile(), { entryMode: 'neutral' });
  const pairs = [
    ['slab', 'view-slab'],
    ['x-plane', 'plane-x'],
    ['y-plane', 'plane-y'],
    ['z-plane', 'plane-z'],
    ['sphere', 'pocket-sphere'],
    ['view-plane', 'view-plane'],
  ];
  for (const [fsMode, canonical] of pairs) {
    const d = normalizeFreestyleDraft({ cameraOptics: { sliceMode: fsMode, sliceOffset: 6.5, sliceThickness: 18 } });
    const eff = resolveEffectiveStudioAppearance(patchFreestyleDraftInAppearance(baseFs, d, { markDirty: false }), { forEngine: true });
    assert.equal(eff.viewOptics.sliceMode, canonical, `Freestyle sliceMode "${fsMode}" must resolve to "${canonical}"`);
    assert.equal(eff.viewOptics.sliceOffset, 6.5);
    assert.equal(eff.viewOptics.sliceThickness, 18);
  }

  // 2. Gradient angle 0° must NOT coerce to 180° (0 || 180 regression) in both 2D and camera-basis WebGPU modes
  const g0 = ptMod.createGradientBackgroundTexture('#ff5522', '#002266', 0);
  const g180 = ptMod.createGradientBackgroundTexture('#ff5522', '#002266', 180);
  assert.notDeepEqual([...g0.image.data.slice(0, 16)], [...g180.image.data.slice(0, 16)], '0° gradient must differ from 180° gradient');
  g0.dispose();
  g180.dispose();

  const basis = { forward: new THREE.Vector3(0, 0, 1), right: new THREE.Vector3(1, 0, 0), up: new THREE.Vector3(0, 1, 0) };
  const gEq0 = ptMod.createGradientBackgroundTexture('#ff5522', '#002266', 0, basis);
  const gEq180 = ptMod.createGradientBackgroundTexture('#ff5522', '#002266', 180, basis);
  assert.notDeepEqual([...gEq0.image.data.slice(0, 32)], [...gEq180.image.data.slice(0, 32)], 'Camera-aligned WebGPU 0° gradient must differ from 180°');
  gEq0.dispose();
  gEq180.dispose();

  // 3. Freestyle shadowStrength must modulate envIntensity and key light contrast in resolveStudioEnvironment
  const dLowSh = normalizeFreestyleDraft({ lighting: { castShadows: true, shadowStrength: 0.0, hdriIntensity: 1.0 } });
  const dHighSh = normalizeFreestyleDraft({ lighting: { castShadows: true, shadowStrength: 1.0, hdriIntensity: 1.0 } });
  const envLow = ptMod.resolveStudioEnvironment(resolveEffectiveStudioAppearance(patchFreestyleDraftInAppearance(baseFs, dLowSh, { markDirty: false }), { forEngine: true }));
  const envHigh = ptMod.resolveStudioEnvironment(resolveEffectiveStudioAppearance(patchFreestyleDraftInAppearance(baseFs, dHighSh, { markDirty: false }), { forEngine: true }));
  assert.ok(envHigh.envIntensity < envLow.envIntensity * 0.65, `High shadowStrength must darken ambient fill (${envHigh.envIntensity} vs ${envLow.envIntensity})`);
  assert.ok(envHigh.lights[0].w < envLow.lights[0].w * 0.65, `High shadowStrength must tighten key light area (${envHigh.lights[0].w} vs ${envLow.lights[0].w})`);

  // 4. fs-pt-samples HTML uses step="1" so arbitrary sample counts don't round away
  const wsHtml = fsPanelMod.renderStudioFreestyleWorkspaceHtml({ initialDraft: createNeutralFreestyleDraft(), visible: true });
  assert.ok(wsHtml.includes('id="fs-pt-samples"'), 'fs-pt-samples slider must exist');
  assert.ok(!wsHtml.includes('id="fs-pt-samples" class="kite-range kite-fs-range" type="range" min="1" max="4096" step="8"'), 'fs-pt-samples must NOT snap by step=8');
});

test('Classic Library (72 Material Finishes + 6 Studio Looks + 7 Classic Freestyle Looks) integration & Honey Gel SSS fidelity', () => {
  // 1. All 72 classic material sub-presets across all 12 families convert cleanly to Freestyle materials
  let count = 0;
  for (const mf of sceneMod.MATERIAL_TEXTURE_LIST) {
    const subs = sceneMod.MATERIAL_SUBPRESETS[mf.id] || [];
    for (const sp of subs) {
      const conv = sceneMod.convertClassicSubPresetToFreestyleMaterial(mf.id, sp.id);
      assert.equal(conv.materialId, mf.id);
      assert.equal(conv.subPresetId, sp.id);
      assert.match(conv.material.albedo, /^#[0-9a-f]{6}$/);
      count += 1;
    }
  }
  assert.equal(count, 72, 'All 72 classic material sub-presets must be preserved and convertible');

  // 2. Translucent Honey Gel SSS preserves exact volumetric transmission, clearcoat, scatter, and light-lab backdrop
  const honeyArt = sceneMod.applyClassicSubPresetInArtistic(createScientificNeutralProfile(), 'surface', 'organic-sss', 'translucent-honey-gel');
  const effHoney = resolveEffectiveStudioAppearance(honeyArt, { forEngine: true });
  assert.equal(effHoney.studioMode, 'artistic');
  assert.equal(effHoney.surfaceCarve, 'none', 'Classic finishes must default to intact Scientific cavity');
  assert.equal(effHoney.components.surface.material, 'organic-sss');
  assert.equal(effHoney.components.surface.subPresetId, 'translucent-honey-gel');
  assert.equal(effHoney.components.surface.sssProfile.transmission, 0.88);
  assert.equal(effHoney.components.surface.sssProfile.clearcoat, 1.0);
  assert.equal(effHoney.components.surface.sssProfile.scatterAnisotropy, 0.55);
  assert.equal(effHoney.lighting, 'light-lab');

  // 3. Edit in Freestyle transfers Honey Gel SSS 1:1 with Neutral toneMapping + lifted luminous multiscatter
  const honeyFs = createFreestyleDraftFromAppearance(honeyArt);
  assert.equal(honeyFs.targets.proteinSurface.material.subPresetId, 'translucent-honey-gel');
  assert.equal(honeyFs.targets.proteinSurface.material.transmission, 0.88);
  assert.equal(honeyFs.targets.proteinSurface.material.scatterAnisotropy, 0.55);
  assert.equal(honeyFs.targets.proteinSurface.fiber.enabled, false);
  assert.equal(honeyFs.postFx.toneMapping, 'neutral', 'Bright light-lab SSS transfer must keep Neutral tone mapping');
  assert.notEqual(
    honeyFs.targets.proteinSurface.material.sssColor.toLowerCase(),
    '#d99b52',
    'Multiscatter color must use luminous 0.38 blend rather than raw dark attenuationColor'
  );

  // 4. All 7 Classic Freestyle Looks & all 6 Classic Studio Looks build cleanly
  assert.equal(sceneMod.FREESTYLE_CLASSIC_LOOKS.length, 7);
  for (const cl of sceneMod.FREESTYLE_CLASSIC_LOOKS) {
    const d = buildFreestyleShowcaseDraft(cl.id);
    assert.ok(d && d.name && d.targets.proteinSurface.visible, `Classic Freestyle look "${cl.id}" must build cleanly`);
  }
  assert.equal(buildFreestyleShowcaseDraft('celadon-jade-sss').postFx.toneMapping, 'neutral');
  assert.equal(sceneMod.CLASSIC_STUDIO_ARTISTIC_PRESETS.length, 6);
  for (const cp of sceneMod.CLASSIC_STUDIO_ARTISTIC_PRESETS) {
    const app = sceneMod.recallLegacyCinematicInArtistic(createScientificNeutralProfile(), cp.id);
    const eff = resolveEffectiveStudioAppearance(app, { forEngine: true });
    assert.equal(eff.activeLegacyCinematicId, cp.id);
    assert.equal(eff.surfaceCarve, 'none', `Classic studio preset "${cp.id}" must respect intact cavity default`);
  }
  // Switching from Honey Gel (light-studio) to Obsidian & Gold MUST restore dark obsidian backdrop & dark-jewel lighting
  const obsAfterHoney = sceneMod.recallLegacyCinematicInArtistic(honeyArt, 'gold-obsidian');
  const effObs = resolveEffectiveStudioAppearance(obsAfterHoney, { forEngine: true });
  assert.equal(effObs.background, 'obsidian', 'Gold on Obsidian must override previous light-studio background');
  assert.equal(effObs.lighting, 'dark-jewel', 'Gold on Obsidian must restore dark-jewel lighting');
  assert.equal(effObs.components.surface.visible, true, 'Gold on Obsidian must show obsidian glaze surface');

  // 5. Freestyle UI HTML exposes Classic Library selector + Honey Gel swatch + 7 Classic looks
  const wsHtml = fsPanelMod.renderStudioFreestyleWorkspaceHtml({ initialDraft: createNeutralFreestyleDraft(), visible: true });
  assert.ok(wsHtml.includes('id="fs-classic-mat-family"'));
  assert.ok(wsHtml.includes('data-fs-classic-sub="translucent-honey-gel"'));
  assert.ok(wsHtml.includes('value="honey-gel-sss"'));
});

test('Rev.6 F01..F11 & Partial Audit Regressions: Document isolation, canonical sliceMode, wind, Honey transfer, Moss 0%, objectSpace, order swap, Obsidian #0c1118, Reveal occlusion, U11/U15/U17/U21/U23/U27/X08/DATA-02', async () => {
  // F01: resetArtisticStateForNewDocument wipes Freestyle name/masks/variants/HDRI & residue overrides cleanly
  const dirty3htb = patchFreestyleDraftInAppearance(
    enterFreestyleModeInAppearance(createScientificNeutralProfile(), { entryMode: 'neutral' }),
    {
      name: 'CodexOnly3HTB',
      residueScope: { mode: 'selected', keys: ['A:99', 'A:102', 'A:111'] },
      lighting: { hdriCustomDataUrl: 'data:application/octet-stream;base64,QUFB' },
      variants: [{ id: 'v1', name: 'VarA', snapshot: {} }],
    },
    { markDirty: true }
  );
  const isolated = sceneMod.resetArtisticStateForNewDocument(dirty3htb);
  assert.equal(isolated.studioMode, 'scientific');
  assert.equal(isolated.artisticProfile.freestyle, null, 'F01: new document must clear prior Freestyle draft');
  assert.deepEqual(isolated.residueOverrides.hidden, []);
  const freshAfter = enterFreestyleModeInAppearance(isolated, { entryMode: 'current-look' });
  assert.notEqual(freshAfter.artisticProfile.freestyle.name, 'CodexOnly3HTB');
  assert.deepEqual(freshAfter.artisticProfile.freestyle.residueScope.keys, []);
  assert.equal(freshAfter.artisticProfile.freestyle.lighting.hdriCustomDataUrl, null);

  // F02: Single canonical 7-mode slice list + backward-compatible legacy alias mapping
  assert.deepEqual(
    sceneMod.SLICE_MODE_OPTIONS.map((o) => o.id),
    ['none', 'view-plane', 'view-slab', 'plane-x', 'plane-y', 'plane-z', 'pocket-sphere']
  );
  const legacyMap = [
    ['x-plane', 'plane-x'],
    ['y-plane', 'plane-y'],
    ['z-plane', 'plane-z'],
    ['slab', 'view-slab'],
    ['sphere', 'pocket-sphere'],
    ['view-plane', 'view-plane'],
    ['none', 'none'],
  ];
  for (const [legacy, canonical] of legacyMap) {
    assert.equal(sceneMod.normalizeSliceMode(legacy), canonical);
    const d = normalizeFreestyleDraft({ cameraOptics: { sliceMode: legacy } });
    assert.equal(d.cameraOptics.sliceMode, canonical, `F02: draft must store canonical "${canonical}"`);
    const roundtrip = parseFreestyleLookFile(serializeFreestyleLookFile(d));
    assert.equal(roundtrip.ok, true);
    assert.equal(roundtrip.draft.cameraOptics.sliceMode, canonical);
  }
  const wsHtml = fsPanelMod.renderStudioFreestyleWorkspaceHtml({ initialDraft: createNeutralFreestyleDraft(), visible: true });
  for (const opt of sceneMod.SLICE_MODE_OPTIONS) {
    assert.ok(wsHtml.includes(`value="${opt.id}"`), `F02: #fs-slice-mode must contain canonical option "${opt.id}"`);
  }
  assert.ok(!wsHtml.includes('<option value="x-plane"'), 'F02: #fs-slice-mode must not emit legacy x-plane value');
  assert.ok(!wsHtml.includes('<option value="slab"'), 'F02: #fs-slice-mode must not emit legacy slab value');

  // F04: Honey Gel Presets -> Freestyle preserves organic-sss, #f8fafc, Neutral, exact light-lab key light (#fffaf2, NOT #ffe1b5)
  const honeyArt = sceneMod.applyClassicSubPresetInArtistic(createScientificNeutralProfile(), 'surface', 'organic-sss', 'translucent-honey-gel');
  const effHoneyPresets = resolveEffectiveStudioAppearance(honeyArt, { forEngine: true });
  const envHoneyPresets = resolveStudioEnvironment(effHoneyPresets);
  const honeyFsApp = enterFreestyleModeInAppearance(honeyArt, { entryMode: 'current-look' });
  const effHoneyFs = resolveEffectiveStudioAppearance(honeyFsApp, { forEngine: true });
  const envHoneyFs = resolveStudioEnvironment(effHoneyFs);
  assert.equal(effHoneyFs.components.surface.material, 'organic-sss', 'F04: Honey Gel Freestyle transfer must stay organic-sss (not frosted-glass)');
  assert.equal(effHoneyFs.components.surface.subPresetId, 'translucent-honey-gel');
  assert.equal(honeyFsApp.artisticProfile.freestyle.lighting.backgroundColor.toLowerCase(), '#f8fafc');
  assert.equal(honeyFsApp.artisticProfile.freestyle.postFx.toneMapping, 'neutral');
  assert.equal(envHoneyFs.lights[0].color, envHoneyPresets.lights[0].color, 'F04: Honey Gel key light color must match Presets 1:1');
  assert.equal(honeyFsApp.artisticProfile.freestyle.lighting.lights[0].color.toLowerCase(), '#ffffff');
  // Warm-studio preset (Fur & Wool) must preserve its warm key light color 1:1 on Presets -> Freestyle transfer
  const furArt = applyArtisticStyleToAppearance(createScientificNeutralProfile(), 'fur-wool');
  const envFurPresets = resolveStudioEnvironment(resolveEffectiveStudioAppearance(furArt, { forEngine: true }));
  const furFsApp = enterFreestyleModeInAppearance(furArt, { entryMode: 'current-look' });
  const envFurFs = resolveStudioEnvironment(resolveEffectiveStudioAppearance(furFsApp, { forEngine: true }));
  assert.equal(envFurFs.lights[0].color, envFurPresets.lights[0].color, 'F04: Fur & Wool warm key light color must transfer 1:1 into Freestyle');
  // Fur 0.68 precision step (0.01 instead of 0.05)
  const furStyle = ARTISTIC_STYLES.find((s) => s.id === 'fur-wool');
  assert.equal(furStyle.characteristicControl.step, 0.01, 'F04: Fur fiberLength step must be 0.01 to preserve exact 0.68');
  // Soap Bubble ligand & Origami ligand transfer
  const soapFs = createFreestyleDraftFromAppearance(applyArtisticStyleToAppearance(createScientificNeutralProfile(), 'soap-bubble'));
  assert.ok(soapFs.targets.ligandAtoms.material.transmission >= 0.9, 'F04: Soap Bubble Freestyle transfer must keep dielectric ligand transmission');
  assert.ok(soapFs.targets.ligandAtoms.material.iridescence >= 0.6, 'F04: Soap Bubble Freestyle transfer must keep iridescent ligand film');
  const origamiFs = createFreestyleDraftFromAppearance(applyArtisticStyleToAppearance(createScientificNeutralProfile(), 'origami'));
  assert.equal(origamiFs.targets.ligandAtoms.texture.kind, 'origami', 'F04: Origami Freestyle transfer must tag ligand folded geometry');

  // F05: Explicit 0% protrusion produces ZERO geometry (null) across all 4 styles + Living Moss monotonic scaling + Lava smooth iso-contour
  const sphere = makeSphere();
  const budget = resolveArtisticGeometryBudget('balanced');
  for (const kind of ['living-moss', 'crystal-cave', 'frozen', 'plush']) {
    const zeroGeo = ptMod.buildSurfaceProtrusionGeometry(sphere, [], kind, { paramValue: 0, budget, seed: 42 });
    assert.equal(zeroGeo, null, `F05: ${kind} at paramValue=0 MUST emit 0 triangles (null), not default fallback`);
  }
  const mossCounts = [0, 0.05, 0.15, 0.35, 0.75, 1.0].map((v) => {
    const g = ptMod.buildSurfaceProtrusionGeometry(sphere, [], 'living-moss', { paramValue: v, budget, seed: 42 });
    const count = g ? g.attributes.position.count : 0;
    g?.dispose();
    return count;
  });
  assert.equal(mossCounts[0], 0, 'F05: Moss 0% must have 0 vertices');
  assert.ok(mossCounts[1] > 0 && mossCounts[2] > mossCounts[1] && mossCounts[3] > mossCounts[2] && mossCounts[4] > mossCounts[3],
    `F05: Moss density must scale monotonically: ${mossCounts.join(' -> ')}`);
  assert.ok(mossCounts[5] >= mossCounts[4] && mossCounts[5] > mossCounts[0], 'F05: Moss 100% must exceed 0%');

  // F06 (U19): True objectSpace vs worldSpace sampling under non-identity model transform
  // Validate THROUGH normalizeFreestyleDraft so schema-canonical texture kinds (wood, voronoi, origami, lava) are exercised end-to-end.
  const matRotTrans = new THREE.Matrix4()
    .makeRotationFromEuler(new THREE.Euler(0.95, 1.3, 0.45))
    .setPosition(14.5, -9.2, 6.8);
  for (const kind of ['wood', 'voronoi']) {
    const normObjDraft = normalizeFreestyleDraft({
      targets: {
        proteinSurface: {
          texture: { enabled: true, kind, scale: 2.2, strength: 0.9, contrast: 1.3, seed: 77, objectSpace: true, colorA: '#ff3322', colorB: '#1144ee', colorC: '#f8fafc' },
        },
      },
    });
    const normWorldDraft = normalizeFreestyleDraft({
      targets: {
        proteinSurface: {
          texture: { enabled: true, kind, scale: 2.2, strength: 0.9, contrast: 1.3, seed: 77, objectSpace: false, colorA: '#ff3322', colorB: '#1144ee', colorC: '#f8fafc' },
        },
      },
    });
    assert.equal(normObjDraft.targets.proteinSurface.texture.kind, kind, `F06: ${kind} must survive draft normalization`);
    const sObjId = applyFreestyleProceduralTextureToGeometry(sphere, normObjDraft.targets.proteinSurface.texture, [], { modelMatrix: new THREE.Matrix4() });
    const sObjXform = applyFreestyleProceduralTextureToGeometry(sphere, normObjDraft.targets.proteinSurface.texture, [], { modelMatrix: matRotTrans });
    const sWorldId = applyFreestyleProceduralTextureToGeometry(sphere, normWorldDraft.targets.proteinSurface.texture, [], { modelMatrix: new THREE.Matrix4() });
    const sWorldXform = applyFreestyleProceduralTextureToGeometry(sphere, normWorldDraft.targets.proteinSurface.texture, [], { modelMatrix: matRotTrans });
    const sWorldRepeat = applyFreestyleProceduralTextureToGeometry(sphere, normWorldDraft.targets.proteinSurface.texture, [], { modelMatrix: matRotTrans });
    assert.deepEqual(
      Array.from(sObjId.attributes.color.array),
      Array.from(sObjXform.attributes.color.array),
      `F06 (${kind}): objectSpace=true must be invariant under model rotation/translation`
    );
    assert.notDeepEqual(
      Array.from(sWorldId.attributes.color.array),
      Array.from(sWorldXform.attributes.color.array),
      `F06 (${kind}): objectSpace=false (world space) must change pattern coordinates under model rotation/translation`
    );
    assert.deepEqual(
      Array.from(sWorldXform.attributes.color.array),
      Array.from(sWorldRepeat.attributes.color.array),
      `F06 (${kind}): same seed & transform must repeat deterministically`
    );
    for (const g of [sObjId, sObjXform, sWorldId, sWorldXform, sWorldRepeat]) g.dispose();
  }
  // F06 (Origami & Lava special texture paths): respect objectSpace=false under modelMatrix too
  const origObjId = applyFreestyleProceduralTextureToGeometry(sphere, { enabled: true, kind: 'origami', scale: 2.2, seed: 77, objectSpace: true, colorA: '#d5cbb9', colorC: '#f6f1e6' }, [], { modelMatrix: new THREE.Matrix4() });
  const origObjXform = applyFreestyleProceduralTextureToGeometry(sphere, { enabled: true, kind: 'origami', scale: 2.2, seed: 77, objectSpace: true, colorA: '#d5cbb9', colorC: '#f6f1e6' }, [], { modelMatrix: matRotTrans });
  const origWorldId = applyFreestyleProceduralTextureToGeometry(sphere, { enabled: true, kind: 'origami', scale: 2.2, seed: 77, objectSpace: false, colorA: '#d5cbb9', colorC: '#f6f1e6' }, [], { modelMatrix: new THREE.Matrix4() });
  const origWorldXform = applyFreestyleProceduralTextureToGeometry(sphere, { enabled: true, kind: 'origami', scale: 2.2, seed: 77, objectSpace: false, colorA: '#d5cbb9', colorC: '#f6f1e6' }, [], { modelMatrix: matRotTrans });
  assert.deepEqual(Array.from(origObjId.attributes.position.array), Array.from(origObjXform.attributes.position.array), 'F06 (origami): objectSpace=true invariant');
  assert.notDeepEqual(Array.from(origWorldId.attributes.position.array), Array.from(origWorldXform.attributes.position.array), 'F06 (origami): objectSpace=false must move facet field with world transform');
  for (const g of [origObjId, origObjXform, origWorldId, origWorldXform]) g.dispose();

  const lavaObjId = ptMod.buildLavaSurfaceLayers(sphere, { rootColor: '#171518', tipColor: '#ff5400' }, { seed: 77, objectSpace: true, modelMatrix: new THREE.Matrix4() });
  const lavaObjXform = ptMod.buildLavaSurfaceLayers(sphere, { rootColor: '#171518', tipColor: '#ff5400' }, { seed: 77, objectSpace: true, modelMatrix: matRotTrans });
  const lavaWorldId = ptMod.buildLavaSurfaceLayers(sphere, { rootColor: '#171518', tipColor: '#ff5400' }, { seed: 77, objectSpace: false, modelMatrix: new THREE.Matrix4() });
  const lavaWorldXform = ptMod.buildLavaSurfaceLayers(sphere, { rootColor: '#171518', tipColor: '#ff5400' }, { seed: 77, objectSpace: false, modelMatrix: matRotTrans });
  assert.deepEqual(Array.from(lavaObjId.crustGeo.attributes.color.array), Array.from(lavaObjXform.crustGeo.attributes.color.array), 'F06 (lava): objectSpace=true invariant');
  assert.notDeepEqual(Array.from(lavaWorldId.crustGeo.attributes.color.array), Array.from(lavaWorldXform.crustGeo.attributes.color.array), 'F06 (lava): objectSpace=false must move cracks with world transform');
  for (const r of [lavaObjId, lavaObjXform, lavaWorldId, lavaWorldXform]) { r.crustGeo?.dispose(); r.magmaGeo?.dispose(); }

  // F06: StudioEngine.setModelTransform accepts both { position } and { translation }
  const engF06 = new ptMod.StudioEngine();
  const resPos = await engF06.setModelTransform({ position: [12, -8, 6], rotationDeg: [35, 65, 20] });
  assert.deepEqual(resPos.translation, [12, -8, 6], 'F06: setModelTransform must honor position alias');
  assert.deepEqual(resPos.position, [12, -8, 6]);
  const resTrans = await engF06.setModelTransform({ translation: [-3, 4, -5], rotationDeg: [10, 20, 30] });
  assert.deepEqual(resTrans.translation, [-3, 4, -5], 'F06: setModelTransform must honor translation');

  // F07 (U05): Target layer orders normalize to dense unique 0..N-1 (no duplicate ranks)
  const dupOrderDraft = normalizeFreestyleDraft({
    targets: {
      pocket: { order: 4 },
      ligandAtoms: { order: 4 },
    },
  });
  const orders = FREESTYLE_TARGET_IDS.map((tid) => dupOrderDraft.targets[tid].order);
  assert.equal(new Set(orders).size, FREESTYLE_TARGET_IDS.length, 'F07: all target orders must be strictly unique');
  assert.deepEqual([...orders].sort((a, b) => a - b), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);

  // F08 (MOD-06): Narrow-panel wrapping & zero overflow CSS guards exist (including multi-word notes & seed rows)
  const css = readFileSync(new URL('../src/styles/theme.css', import.meta.url), 'utf8');
  assert.ok(css.includes('.kite-art-card-header') && css.includes('min-width: 0;'));
  assert.ok(css.includes('.kite-art-header-actions') && css.includes('flex-wrap: wrap;'));
  assert.ok(css.includes('.kite-fs-io-row'));
  assert.ok(css.includes('.kite-fs-note') && css.includes('white-space: normal;') && css.includes('overflow-wrap: anywhere;'), 'F08: .kite-fs-note must wrap multi-word notices cleanly');
  assert.ok(css.includes('.kite-fs-seed-row'), 'F08: .kite-fs-seed-row must guard narrow numeric+dice rows');
  assert.ok(wsHtml.includes('id="fs-yarn-target-note" class="kite-fs-note"'), 'F08: #fs-yarn-target-note must use wrapping .kite-fs-note instead of nowrap .kite-fs-unit');
  assert.ok(wsHtml.includes('id="fs-hdri-custom-label" class="kite-fs-note"'), 'F08: #fs-hdri-custom-label must use wrapping .kite-fs-note');
  assert.ok(wsHtml.includes('id="fs-focus-dist-readout" class="kite-fs-note"'), 'F08: #fs-focus-dist-readout must use wrapping .kite-fs-note');

  // F09 (AR-03): Closed opaque surface mesh reports honest surfaceOccluded + suggestCarveCavity without auto-carving
  const engF09 = new ptMod.StudioEngine();
  const closedShell = new THREE.SphereGeometry(8.0, 24, 16);
  const closedMesh = new THREE.Mesh(closedShell, new THREE.MeshPhysicalMaterial({ color: '#cccccc', opacity: 1.0, transparent: false }));
  closedMesh.userData = { kiteComponent: 'surface' };
  engF09.activeSceneGroup = new THREE.Group();
  engF09.activeSceneGroup.add(closedMesh);
  engF09.activeSceneGroup.updateMatrixWorld(true);
  const occlRes = engF09.computeOpenPocketDirection(
    {
      parsed: {
        proteinAtoms: [{ x: 8, y: 0, z: 0 }, { x: -8, y: 0, z: 0 }],
        ligandAtoms: [{ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }],
      },
      surfaceMesh: closedMesh,
      surfaceOpacity: 1.0,
      surfaceTransmission: 0.0,
      surfaceVisible: true,
    },
    { preferredDir: [0, 0, 1] }
  );
  assert.equal(occlRes.available, true);
  assert.equal(occlRes.surfaceOccluded, true, 'F09: enclosed opaque surface must report surfaceOccluded=true');
  assert.equal(occlRes.suggestCarveCavity, true, 'F09: enclosed opaque surface must offer opt-in carve suggestion');
  assert.ok(occlRes.visibleRatioAfter < 0.1, `F09: enclosed ligand visibleRatioAfter must be ~0, got ${occlRes.visibleRatioAfter}`);
  closedShell.dispose();
  closedMesh.material.dispose();

  // F10: Unified Obsidian background hex #0c1118 across catalog, classic studio preset, Freestyle look & StudioEngine
  const obsOpt = sceneMod.STUDIO_BACKGROUND_OPTIONS.find((b) => b.id === 'obsidian');
  assert.equal(obsOpt.hex.toLowerCase(), '#0c1118');
  const obsAfterHoney = sceneMod.recallLegacyCinematicInArtistic(honeyArt, 'gold-obsidian');
  const obsEnv = resolveStudioEnvironment(resolveEffectiveStudioAppearance(obsAfterHoney, { forEngine: true }));
  assert.equal(obsEnv.bgColor, 0x0c1118, 'F10: Obsidian runtime bgColor must be exact 0x0c1118');
  assert.equal(buildFreestyleShowcaseDraft('obsidian-gold-ruby').lighting.backgroundColor.toLowerCase(), '#0c1118');
  assert.ok(!readFileSync(new URL('../../studio-pathtracer/src/studioEngine.js', import.meta.url), 'utf8').toLowerCase().includes('0d1118'), 'F10: studioEngine.js must not hardcode legacy 0x0d1118');

  // U11: Thickness 0 -> thin-wall (attenuationDistance = Infinity); 3 vs 8 -> solid volume distinct attenuationDistance
  const matT0 = createFreestyleMaterial({ material: { transmission: 0.9, thickness: 0, attenuationDistance: 4.0, attenuationColor: '#d99b52' } }, { renderBackend: 'webgpu' });
  const matT3 = createFreestyleMaterial({ material: { transmission: 0.9, thickness: 3.0, attenuationDistance: 4.0, attenuationColor: '#d99b52' } }, { renderBackend: 'webgpu' });
  const matT8 = createFreestyleMaterial({ material: { transmission: 0.9, thickness: 8.0, attenuationDistance: 4.0, attenuationColor: '#d99b52' } }, { renderBackend: 'webgpu' });
  assert.equal(matT0.attenuationDistance, Infinity, 'U11: thickness=0 must map to WebGPU thin-wall (attenuationDistance=Infinity)');
  assert.equal(matT0.userData.kiteThicknessMode, 'thin-wall');
  assert.ok(Number.isFinite(matT3.attenuationDistance) && Number.isFinite(matT8.attenuationDistance));
  assert.ok(matT3.attenuationDistance > matT8.attenuationDistance, 'U11: larger thickness (8) must tighten optical attenuationDistance vs thickness (3)');
  for (const m of [matT0, matT3, matT8]) m.dispose();

  // U15: Iridescence thickness nm maps directly to iridescenceThicknessMinimum === iridescenceThicknessMaximum === nm
  const matIrid240 = createFreestyleMaterial({ material: { iridescence: 0.9, iridescenceIor: 1.4, iridescenceThicknessNm: 240 } }, { renderBackend: 'webgpu' });
  const matIrid620 = createFreestyleMaterial({ material: { iridescence: 0.9, iridescenceIor: 1.4, iridescenceThicknessNm: 620 } }, { renderBackend: 'webgpu' });
  assert.equal(matIrid240.iridescenceThicknessMinimum, 240);
  assert.equal(matIrid240.iridescenceThicknessMaximum, 240);
  assert.equal(matIrid620.iridescenceThicknessMinimum, 620);
  assert.equal(matIrid620.iridescenceThicknessMaximum, 620);
  matIrid240.dispose();
  matIrid620.dispose();

  // U17: Crystal vs Voronoi and Grain vs Velvet produce genuinely distinct vertex color patterns
  const sCrys = applyFreestyleProceduralTextureToGeometry(sphere, { enabled: true, kind: 'crystal', scale: 2.0, strength: 0.9, contrast: 1.3, seed: 42, colorA: '#38bdf8', colorB: '#1e1b4b' });
  const sVoro = applyFreestyleProceduralTextureToGeometry(sphere, { enabled: true, kind: 'voronoi', scale: 2.0, strength: 0.9, contrast: 1.3, seed: 42, colorA: '#38bdf8', colorB: '#1e1b4b' });
  const sGrain = applyFreestyleProceduralTextureToGeometry(sphere, { enabled: true, kind: 'grain', scale: 2.0, strength: 0.9, contrast: 1.3, seed: 42, colorA: '#e2e8f0', colorB: '#334155' });
  const sVelv = applyFreestyleProceduralTextureToGeometry(sphere, { enabled: true, kind: 'velvet', scale: 2.0, strength: 0.9, contrast: 1.3, seed: 42, colorA: '#e2e8f0', colorB: '#334155' });
  assert.notDeepEqual(Array.from(sCrys.attributes.color.array), Array.from(sVoro.attributes.color.array), 'U17: Crystal must differ from Voronoi');
  assert.notDeepEqual(Array.from(sGrain.attributes.color.array), Array.from(sVelv.attributes.color.array), 'U17: Grain must differ from Velvet');
  for (const g of [sCrys, sVoro, sGrain, sVelv]) g.dispose();

  // U21: Pocket-outside, Crevice-AO, and Curvature masks apply distinct selective weights
  const bumped = sphere.clone();
  const bPos = bumped.attributes.position;
  for (let i = 0; i < bPos.count; i += 1) {
    const x = bPos.getX(i);
    const y = bPos.getY(i);
    const z = bPos.getZ(i);
    const scale = 1.0 + 0.16 * Math.sin(x * 0.85) * Math.cos(y * 0.85);
    bPos.setXYZ(i, x * scale, y * scale, z * scale);
  }
  bumped.computeVertexNormals();
  const maskBase = { enabled: true, kind: 'wood', scale: 2.0, strength: 1.0, contrast: 1.4, seed: 11, colorA: '#ff0000', colorB: '#0000ff', colorC: '#ffffff' };
  const ligRef = [{ x: 5.0, y: 0, z: 0 }];
  const mNone = applyFreestyleProceduralTextureToGeometry(bumped, { ...maskBase, maskMode: 'all' }, ligRef);
  const mOut = applyFreestyleProceduralTextureToGeometry(bumped, { ...maskBase, maskMode: 'pocket-outside' }, ligRef);
  const mCrev = applyFreestyleProceduralTextureToGeometry(bumped, { ...maskBase, maskMode: 'crevice-ao' }, ligRef);
  const mCurv = applyFreestyleProceduralTextureToGeometry(bumped, { ...maskBase, maskMode: 'curvature' }, ligRef);
  assert.notDeepEqual(Array.from(mOut.attributes.color.array), Array.from(mNone.attributes.color.array), 'U21: pocket-outside mask must modulate texture');
  assert.notDeepEqual(Array.from(mCrev.attributes.color.array), Array.from(mNone.attributes.color.array), 'U21: crevice-ao mask must modulate texture');
  assert.notDeepEqual(Array.from(mCurv.attributes.color.array), Array.from(mNone.attributes.color.array), 'U21: curvature mask must modulate texture');
  assert.notDeepEqual(Array.from(mCrev.attributes.color.array), Array.from(mCurv.attributes.color.array), 'U21: crevice-ao and curvature masks must differ');
  for (const g of [bumped, mNone, mOut, mCrev, mCurv]) g.dispose();

  // U23 & U27: Fur vs Felt distinct geometry, Yarn note present, and independent fiber.seed changes strands deterministically
  const gFur = buildSurfaceFurGeometry(sphere, [], { density: 0.45, fiberLength: 0.75 }, { budget, seed: 42, feltMode: false });
  const gFelt = buildSurfaceFurGeometry(sphere, [], { density: 0.45, fiberLength: 0.75 }, { budget, seed: 42, feltMode: true });
  const gSeedB = buildSurfaceFurGeometry(sphere, [], { density: 0.45, fiberLength: 0.75 }, { budget, seed: 1337, feltMode: false });
  const gSeedARepeat = buildSurfaceFurGeometry(sphere, [], { density: 0.45, fiberLength: 0.75 }, { budget, seed: 42, feltMode: false });
  assert.notDeepEqual(Array.from(gFur.attributes.position.array), Array.from(gFelt.attributes.position.array), 'U23: Fur and Felt must produce distinct fiber geometry');
  assert.notDeepEqual(Array.from(gFur.attributes.position.array), Array.from(gSeedB.attributes.position.array), 'U27: Different fiber seed must produce distinct strand placement');
  assert.deepEqual(Array.from(gFur.attributes.position.array), Array.from(gSeedARepeat.attributes.position.array), 'U27: Same fiber seed must repeat deterministically');
  assert.ok(wsHtml.includes('id="fs-yarn-target-note"'), 'U23: Yarn target guidance notice must exist in Freestyle UI');
  assert.ok(wsHtml.includes('id="fs-fib-seed"'), 'U27: Fiber seed control must exist in Freestyle UI');
  for (const g of [sphere, gFur, gFelt, gSeedB, gSeedARepeat]) g.dispose();

  // F11 & DATA-02 & X08 source contract guards
  const engineSrc = readFileSync(new URL('../../studio-pathtracer/src/studioEngine.js', import.meta.url), 'utf8');
  assert.ok(engineSrc.includes('_needsPresentFrame'), 'F11: StudioEngine must gate idle RAF renderSample calls');
  assert.ok(engineSrc.includes('_exportingHighRes'), 'F11: StudioEngine must skip redundant OIDN before-snapshot during high-res export');
  assert.ok(engineSrc.includes('setDenoiser?.(next ? this.denoiser : null)'), 'U45/F05: setUseOidn must genuinely attach/detach WebGPUPathTracer denoiser');
  const postFxSrc = readFileSync(new URL('../../studio-pathtracer/src/freestylePostFx.js', import.meta.url), 'utf8');
  assert.ok(engineSrc.includes('depthMeta') && postFxSrc.includes('depthMeta') && postFxSrc.includes('depthPreview'), 'X08: Auxiliary passes must preserve raw depth scale and emit depthMeta + depthPreview');
  const molstarSrc = readFileSync(new URL('../../viewer-molstar/src/molstarViewer.js', import.meta.url), 'utf8');
  assert.ok(molstarSrc.includes('meta.mdFrameIndex'), 'DATA-02: MolstarViewer must preserve explicit mdFrameIndex metadata on MD snapshot loads');
});
