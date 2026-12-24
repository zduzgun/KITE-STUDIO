// SPDX-License-Identifier: Apache-2.0
// Permanent Automated Regression Suite for Studio Render Dual-Mode Architecture,
// 01 · Fur & Wool 3D Fiber/Yarn Engine, and 12 Artistic Materials Catalog.
// Covers: MOD-01..MOD-06, FUR-01..FUR-02, ART-01..ART-12, DATA-01..DATA-02.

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
const uiArtMod = await import('../src/panels/studioArtisticPanel.js');

const {
  ARTISTIC_STYLES,
  LEGACY_CINEMATIC_PRESET_IDS,
  MATERIAL_SUBPRESETS,
  MATERIAL_TEXTURE_DEFINITIONS,
  NON_SCIENTIFIC_MATERIAL_IDS,
  SCIENTIFIC_BACKGROUND_IDS,
  SCIENTIFIC_LIGHTING_IDS,
  SCIENTIFIC_MATERIAL_OPTIONS,
  SCIENTIFIC_PUBLICATION_PRESETS,
  STUDIO_RENDER_MODES,
  applyArtisticStyleToAppearance,
  applyManualComponentOverrideInArtistic,
  applyScientificPresetToAppearance,
  createDefaultSceneAppearance,
  createScientificNeutralProfile,
  detectNonScientificOverridesInScientific,
  extractScientificAppearanceForMolstar,
  hasQuantitativeColorModeActive,
  isComponentMaterialScientific,
  isPresetScientificallyNeutral,
  normalizeArtisticProfile,
  normalizeSceneAppearance,
  recallLegacyCinematicInArtistic,
  resetArtisticModeInAppearance,
  resetScientificModeInAppearance,
  resolveArtisticGeometryBudget,
  resolveEffectiveStudioAppearance,
  resolveSceneAppearanceFromBookmark,
  switchStudioModeInAppearance,
} = sceneMod;

const {
  StudioEngine,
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
  collectVisualBondSegments,
  createArtisticMaterial,
  createComponentMaterial,
  parsePDB,
  resolveStudioEnvironment,
} = ptMod;

const {
  renderStudioModeCardsHtml,
  renderStudioModeSwitcherHtml,
} = uiArtMod;

const EXPECTED_ARTISTIC_STYLE_IDS = [
  'fur-wool',
  'frozen',
  'chocolate',
  'carved-wood',
  'soap-bubble',
  'living-moss',
  'porcelain',
  'crystal-cave',
  'neon',
  'plush',
  'lava',
  'origami',
];

function makeTestSphereGeometry() {
  const geo = new THREE.IcosahedronGeometry(6.0, 2);
  const count = geo.attributes.position.count;
  const cols = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    cols[i * 3] = 0.78;
    cols[i * 3 + 1] = 0.84;
    cols[i * 3 + 2] = 0.88;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return geo;
}

const SAMPLE_LIGAND_ATOMS = [
  { x: 0.0, y: 0.0, z: 0.0, elem: 'C', name: 'C1', resName: 'LIG', chain: 'A', resSeq: 1 },
  { x: 1.4, y: 0.0, z: 0.0, elem: 'C', name: 'C2', resName: 'LIG', chain: 'A', resSeq: 1 },
  { x: 2.1, y: 1.21, z: 0.0, elem: 'N', name: 'N3', resName: 'LIG', chain: 'A', resSeq: 1 },
  { x: 1.4, y: 2.42, z: 0.0, elem: 'C', name: 'C4', resName: 'LIG', chain: 'A', resSeq: 1 },
  { x: 0.0, y: 2.42, z: 0.0, elem: 'C', name: 'C5', resName: 'LIG', chain: 'A', resSeq: 1 },
  { x: -0.7, y: 1.21, z: 0.0, elem: 'C', name: 'C6', resName: 'LIG', chain: 'A', resSeq: 1 },
  { x: 3.45, y: 1.21, z: 0.1, elem: 'O', name: 'O7', resName: 'LIG', chain: 'A', resSeq: 1 },
];

const SAMPLE_EXPLICIT_BONDS = [
  { a: 0, b: 1, order: 2 },
  { a: 1, b: 2, order: 1 },
  { a: 2, b: 3, order: 2 },
  { a: 3, b: 4, order: 1 },
  { a: 4, b: 5, order: 2 },
  { a: 5, b: 0, order: 1 },
  { a: 2, b: 6, order: 1 },
];

test('MOD-01 & Catalog Invariants: Scientific neutral default, 12 base materials & 72 sub-presets preserved, 12 unique artistic styles', () => {
  assert.equal(Object.keys(MATERIAL_TEXTURE_DEFINITIONS).length, 12, '12 base materials must stay intact');
  const totalSubPresets = Object.values(MATERIAL_SUBPRESETS).reduce((acc, arr) => acc + (Array.isArray(arr) ? arr.length : 0), 0);
  assert.equal(totalSubPresets, 72, '72 sub-presets must stay intact');
  assert.deepEqual(STUDIO_RENDER_MODES.map((m) => m.id), ['scientific', 'artistic']);
  assert.equal(ARTISTIC_STYLES.length, 12, 'Exactly 12 artistic styles required');
  assert.deepEqual(
    ARTISTIC_STYLES.map((s) => s.id),
    EXPECTED_ARTISTIC_STYLE_IDS,
    '12 artistic styles must be in canonical 01..12 order'
  );
  assert.equal(new Set(ARTISTIC_STYLES.map((s) => s.id)).size, 12);

  for (const style of ARTISTIC_STYLES) {
    assert.ok(style.displayName && style.displayName.includes('·'), `${style.id} needs numbered displayName`);
    assert.ok(style.characteristicControl?.key, `${style.id} needs an editable characteristic control`);
    assert.ok(Array.isArray(style.lightRig?.lights) && style.lightRig.lights.length === 3, `${style.id} needs coordinated 3-point lightRig`);
    assert.ok(style.capabilities?.webgpu, `${style.id} must declare WebGPU support`);
    assert.ok(style.capabilities?.webgl2, `${style.id} must declare WebGL2 capability note`);
    assert.ok(style.capabilities?.glb, `${style.id} must declare GLB capability note`);
    assert.ok(style.capabilities?.blender, `${style.id} must declare Blender disclosure note`);
  }

  const sci = createScientificNeutralProfile(createDefaultSceneAppearance());
  assert.equal(sci.studioMode, 'scientific');
  assert.equal(sci.scientificNeutralGuard, true);
  assert.equal(sci.viewOptics.dofEnabled, false);
  const eff = resolveEffectiveStudioAppearance(sci, { forEngine: true });
  assert.equal(eff.effectiveStudioMode, 'scientific');
  assert.equal(eff.artisticActive, false);
  assert.equal(eff.scientificScalesAllowed, true);
  assert.equal(eff.viewOptics.dofEnabled, false);
  for (const [cid, comp] of Object.entries(eff.components)) {
    assert.ok(
      isComponentMaterialScientific(comp),
      `Component ${cid} must remain scientifically neutral in Scientific mode (got ${comp.material})`
    );
  }
});

test('MOD-02 & MOD-03: First Artistic click activates Fur & Wool immediately, double-click is idempotent, round-trip & resets stay isolated, Mol* stays clean', () => {
  let app = createScientificNeutralProfile(createDefaultSceneAppearance());
  app = normalizeSceneAppearance({
    ...app,
    background: 'white',
    includeLabels: true,
    components: {
      ...app.components,
      cartoon: { ...app.components.cartoon, visible: true, colorMode: 'uniform', color: '#2b6cb0' },
      pocket: { ...app.components.pocket, visible: true },
      ligand: { ...app.components.ligand, visible: false },
    },
  });

  // First click on Artistic Visualization -> immediately 01 · Fur & Wool, surface ON, hidden ligand RESPECTED
  const art1 = switchStudioModeInAppearance(app, 'artistic');
  assert.equal(art1.studioMode, 'artistic');
  assert.equal(art1.artisticProfile.styleId, 'fur-wool');
  const effArt1 = resolveEffectiveStudioAppearance(art1, { forEngine: true });
  assert.equal(effArt1.artisticActive, true);
  assert.equal(effArt1.activeArtisticStyleId, 'fur-wool');
  assert.equal(effArt1.scientificScalesAllowed, false);
  assert.equal(effArt1.components.surface.visible, true, 'Fur & Wool must activate protein surface immediately');
  assert.equal(effArt1.components.ligand.visible, false, 'Hidden ligand must NOT be auto-unhidden (MOD-02/§4)');
  assert.equal(effArt1.backgroundHex, '#0b1a36');

  // Customize Artistic parameters and re-click Artistic (double-click idempotence)
  const artEdited = normalizeSceneAppearance({
    ...art1,
    artisticProfile: {
      ...art1.artisticProfile,
      styleId: 'carved-wood',
      seed: 777,
      targets: {
        ...art1.artisticProfile.targets,
        proteinSurface: { ...art1.artisticProfile.targets.proteinSurface, fiberLength: 1.05 },
      },
    },
  });
  const artReclicked = switchStudioModeInAppearance(artEdited, 'artistic');
  assert.equal(artReclicked.artisticProfile.styleId, 'carved-wood');
  assert.equal(artReclicked.artisticProfile.seed, 777);
  assert.equal(artReclicked.artisticProfile.targets.proteinSurface.fiberLength, 1.05);

  // Mol* extraction must NEVER receive Artistic palette, background, or DoF
  const molstarApp = extractScientificAppearanceForMolstar(artReclicked);
  assert.equal(molstarApp.studioMode, 'scientific');
  assert.equal(molstarApp.background, 'white');
  assert.equal(molstarApp.components.cartoon.color, '#2b6cb0');
  assert.equal(molstarApp.components.cartoon.visible, true);
  assert.equal(molstarApp.viewOptics.dofEnabled, false);

  // Switch back Artistic -> Scientific: exact Scientific settings restored, Artistic edits kept in background
  const sciBack = switchStudioModeInAppearance(artReclicked, 'scientific');
  assert.equal(sciBack.studioMode, 'scientific');
  assert.equal(sciBack.background, 'white');
  assert.equal(sciBack.includeLabels, true);
  assert.equal(sciBack.components.cartoon.color, '#2b6cb0');
  assert.equal(sciBack.components.pocket.visible, true);
  assert.equal(sciBack.components.ligand.visible, false);
  assert.equal(sciBack.artisticProfile.styleId, 'carved-wood');
  assert.equal(sciBack.artisticProfile.seed, 777);

  // Reset Scientific only must NOT wipe Artistic customizations
  const sciResetOnly = resetScientificModeInAppearance(sciBack);
  assert.equal(sciResetOnly.studioMode, 'scientific');
  assert.equal(sciResetOnly.artisticProfile.styleId, 'carved-wood');
  assert.equal(sciResetOnly.artisticProfile.seed, 777);

  // Reset Artistic only must NOT wipe Scientific customizations
  const artResetOnly = resetArtisticModeInAppearance(artReclicked, 'fur-wool');
  assert.equal(artResetOnly.artisticProfile.styleId, 'fur-wool');
  assert.equal(artResetOnly.scientificSnapshot.components.cartoon.color, '#2b6cb0');
});

test('MOD-04 & MOD-05: Scientific blocks non-scientific materials/presets; legacy .kiteproj opens in Scientific and preserves cinematic recall under Artistic', () => {
  for (const legacyId of LEGACY_CINEMATIC_PRESET_IDS) {
    assert.equal(isPresetScientificallyNeutral(legacyId), false, `${legacyId} must not be classified as scientifically neutral`);
  }
  assert.equal(isPresetScientificallyNeutral('active-scene'), true);
  assert.equal(isPresetScientificallyNeutral('nature-figure'), true);

  // Scientific guard scrubs any injected cinematic materials / DoF
  const pollutedSci = createScientificNeutralProfile({
    ...createDefaultSceneAppearance(),
    studioMode: 'scientific',
    viewOptics: { dofEnabled: true },
    components: {
      ...createDefaultSceneAppearance().components,
      surface: { visible: true, material: 'frosted-glass', metalness: 0.95, colorMode: 'sasa' },
      ligand: { visible: true, material: 'iridescent-pearl', metalness: 0.9, colorMode: 'cpk' },
    },
  });
  const effPolluted = resolveEffectiveStudioAppearance(pollutedSci, { forEngine: true });
  assert.equal(effPolluted.artisticActive, false);
  assert.equal(effPolluted.viewOptics.dofEnabled, false);
  assert.ok(!NON_SCIENTIFIC_MATERIAL_IDS.includes(effPolluted.components.surface.material));
  assert.ok(!NON_SCIENTIFIC_MATERIAL_IDS.includes(effPolluted.components.ligand.material));
  assert.equal(effPolluted.components.surface.colorMode, 'sasa', 'Scientific data color mode (SASA) must survive neutrality guard');

  // Legacy .kiteproj without studioMode opens in Scientific AND backs up legacy cinematic preset for Artistic recall
  const baseArt = switchStudioModeInAppearance(createScientificNeutralProfile(), 'artistic');
  const legacyBookmark = {
    studio_preset: 'chimerax-porcelain',
    scene_appearance: {
      presetId: 'chimerax-porcelain',
      background: 'obsidian',
      components: {
        surface: { visible: true, material: 'organic-sss', color: '#f2eadc' },
        ligand: { visible: true, material: 'polished-metal', color: '#f2b84b' },
      },
    },
  };
  const loadedLegacy = resolveSceneAppearanceFromBookmark(baseArt, legacyBookmark);
  assert.equal(loadedLegacy.studioMode, 'scientific');
  assert.equal(loadedLegacy.scientificNeutralGuard, true);
  assert.equal(loadedLegacy.artisticProfile.legacyCinematicBackup?.presetId, 'chimerax-porcelain');

  // Null bookmark from an old archive while previously in Artistic resets cleanly to Scientific
  const loadedNull = resolveSceneAppearanceFromBookmark(baseArt, null);
  assert.equal(loadedNull.studioMode, 'scientific');
  assert.equal(loadedNull.scientificNeutralGuard, true);

  // Recalling legacy cinematic runs strictly under Artistic Visualization
  const recalled = recallLegacyCinematicInArtistic(loadedLegacy);
  assert.equal(recalled.studioMode, 'artistic');
  const effRecalled = resolveEffectiveStudioAppearance(recalled, { forEngine: true });
  assert.equal(effRecalled.effectiveStudioMode, 'artistic');
  assert.equal(effRecalled.activeLegacyCinematicId, 'chimerax-porcelain');

  // Saved Artistic .kiteproj restores exact Artistic style & parameters
  const savedArtBookmark = {
    scene_appearance: applyArtisticStyleToAppearance(createScientificNeutralProfile(), 'origami'),
  };
  const restoredArt = resolveSceneAppearanceFromBookmark(createScientificNeutralProfile(), savedArtBookmark);
  assert.equal(restoredArt.studioMode, 'artistic');
  assert.equal(restoredArt.artisticProfile.styleId, 'origami');

  // Corrupted / malformed Artistic JSON sanitizes safely without throwing
  const sanitized = normalizeArtisticProfile({
    styleId: 'nonexistent-style-999',
    quality: 'ultra-fake',
    seed: Number.NaN,
    targets: {
      proteinSurface: { density: -50, fiberLength: Infinity, rootColor: 'not-a-hex' },
    },
    wind: { enabled: 'yes', strength: 99, speed: -2 },
  });
  assert.equal(sanitized.styleId, 'fur-wool');
  assert.equal(sanitized.quality, 'balanced');
  assert.ok(Number.isFinite(sanitized.seed));
  assert.ok(sanitized.targets.proteinSurface.density >= 0 && sanitized.targets.proteinSurface.density <= 1.5);
  assert.ok(sanitized.targets.proteinSurface.fiberLength >= 0.12 && sanitized.targets.proteinSurface.fiberLength <= 2.2);
  assert.match(sanitized.targets.proteinSurface.rootColor, /^#[0-9a-f]{6}$/i);
});

test('FUR-01 & FUR-02: Seeded object-space determinism, zero-density cleanup, continuous braided yarn bonds, independent targets, and non-mutating Wind', () => {
  const sphereGeo = makeTestSphereGeometry();
  const origPosSnapshot = Float32Array.from(sphereGeo.attributes.position.array);
  const budget = resolveArtisticGeometryBudget('preview');

  const furA = buildSurfaceFurGeometry(sphereGeo, SAMPLE_LIGAND_ATOMS, { density: 0.9, fiberLength: 0.7 }, { budget, seed: 42 });
  const furB = buildSurfaceFurGeometry(sphereGeo, SAMPLE_LIGAND_ATOMS, { density: 0.9, fiberLength: 0.7 }, { budget, seed: 42 });
  const furC = buildSurfaceFurGeometry(sphereGeo, SAMPLE_LIGAND_ATOMS, { density: 0.9, fiberLength: 0.7 }, { budget, seed: 1337 });
  assert.ok(furA && furA.userData.kiteStrandCount > 0, 'Fur geometry must produce 3D strands');
  assert.deepEqual(Array.from(furA.attributes.position.array), Array.from(furB.attributes.position.array), 'Same seed must produce identical object-space strands');
  assert.notDeepEqual(Array.from(furA.attributes.position.array), Array.from(furC.attributes.position.array), 'Different seed must alter strand distribution');

  // Density = 0 or enabled = false produces zero residual strand geometry
  assert.equal(buildSurfaceFurGeometry(sphereGeo, SAMPLE_LIGAND_ATOMS, { density: 0 }, { budget, seed: 42 }), null);
  assert.equal(buildSurfaceFurGeometry(sphereGeo, SAMPLE_LIGAND_ATOMS, { enabled: false, density: 1.0 }, { budget, seed: 42 }), null);

  // Fiber length low vs high measurably changes bounding radius
  const furShort = buildSurfaceFurGeometry(sphereGeo, [], { density: 0.8, fiberLength: 0.2 }, { budget, seed: 42 });
  const furLong = buildSurfaceFurGeometry(sphereGeo, [], { density: 0.8, fiberLength: 1.6 }, { budget, seed: 42 });
  assert.ok(furLong.boundingSphere.radius > furShort.boundingSphere.radius + 0.5, 'Fiber Length must measurably extend silhouette');

  // Wind updates tip positions smoothly without mutating root vertices or scientific input geometry
  const furWind = buildSurfaceFurGeometry(
    sphereGeo,
    [],
    { density: 0.6, fiberLength: 0.8 },
    { budget, seed: 42, wind: { enabled: true, directionDeg: 35, strength: 0.6, speed: 1.2, phaseSec: 0 } }
  );
  const posT0 = Float32Array.from(furWind.attributes.position.array);
  const changed = applyWindPhaseToGeometry(furWind, { enabled: true, directionDeg: 35, strength: 0.6, speed: 1.2, phaseSec: 0.75 });
  assert.equal(changed, true);
  assert.notDeepEqual(Array.from(furWind.attributes.position.array), Array.from(posT0), 'Wind phase advance must move strand tips');
  assert.deepEqual(Array.from(sphereGeo.attributes.position.array), Array.from(origPosSnapshot), 'Original molecular surface geometry must NEVER be mutated');

  // Continuous pre-merge bond segments (zero midpoint seam, preserves explicit bond orders 1 & 2)
  const segments = collectVisualBondSegments(SAMPLE_LIGAND_ATOMS, {
    sameResidueOnly: false,
    explicitBonds: SAMPLE_EXPLICIT_BONDS,
  });
  assert.equal(segments.length, SAMPLE_EXPLICIT_BONDS.length, 'Continuous bond segments must match canonical bond count (no midpoint split)');
  assert.equal(segments.filter((s) => s.order === 2).length, 3, 'Double bonds must preserve order=2');

  const yarnGeo = buildBraidedYarnBondsGeometry(segments, SAMPLE_LIGAND_ATOMS, { density: 1.0, yarnTwist: 2.2 }, { budget, seed: 42 });
  assert.ok(yarnGeo && yarnGeo.attributes.position.count > 100, 'Braided yarn geometry must produce twisted continuous plies');
  assert.equal(yarnGeo.userData.kiteBondCount, segments.length);
  assert.equal(buildBraidedYarnBondsGeometry(segments, SAMPLE_LIGAND_ATOMS, { enabled: false }, { budget, seed: 42 }), null);

  // Felted ligand atoms respect scientific (CPK) vs artistic color sources and target disabling
  const feltArt = buildLigandFeltGeometry(SAMPLE_LIGAND_ATOMS, segments, { colorSource: 'artistic', density: 0.9 }, { budget, seed: 42 });
  const feltSci = buildLigandFeltGeometry(SAMPLE_LIGAND_ATOMS, segments, { colorSource: 'scientific', density: 0.9 }, { budget, seed: 42 });
  assert.ok(feltArt && feltSci);
  assert.notDeepEqual(Array.from(feltArt.attributes.color.array), Array.from(feltSci.attributes.color.array), 'Scientific vs Artistic ligand color source must differ');
  assert.equal(buildLigandFeltGeometry([], [], { density: 1.0 }, { budget, seed: 42 }), null, 'Apo / empty ligand must produce zero felt strands');

  for (const g of [sphereGeo, furA, furB, furC, furShort, furLong, furWind, yarnGeo, feltArt, feltSci]) {
    g.dispose();
  }
});

test('ART-01..ART-12 & DATA-01/DATA-02: All 12 Artistic styles build valid materials/geometries and preserve real PDB fixture coordinates intact', () => {
  const pdb3htb = readFileSync(new URL('../../../fixtures/3HTB.pdb', import.meta.url), 'utf8');
  const parsed = parsePDB(pdb3htb);
  const ligSnapshot = parsed.ligandAtoms.map((a) => [a.x, a.y, a.z, a.elem]);
  const sphereGeo = makeTestSphereGeometry();
  const budget = resolveArtisticGeometryBudget('preview');
  const ligSegs = collectVisualBondSegments(parsed.ligandAtoms, { sameResidueOnly: false });
  assert.ok(parsed.ligandAtoms.length > 0 && ligSegs.length > 0, '3HTB fixture must contain real JZ4 ligand atoms and bonds');

  for (const style of ARTISTIC_STYLES) {
    const app = applyArtisticStyleToAppearance(createScientificNeutralProfile(), style.id);
    const eff = resolveEffectiveStudioAppearance(app, { forEngine: true });
    assert.equal(eff.activeArtisticStyleId, style.id);
    assert.equal(eff.artisticActive, true);

    const matSurface = createArtisticMaterial(style.id, 'surface', { profile: app.artisticProfile, renderBackend: 'webgpu' });
    const matLig = createArtisticMaterial(style.id, 'ligandAtoms', { profile: app.artisticProfile, renderBackend: 'webgpu' });
    const matBond = createArtisticMaterial(style.id, 'ligandBonds', { profile: app.artisticProfile, renderBackend: 'webgpu' });
    assert.ok(matSurface && matLig && matBond, `${style.id} must build valid WebGPU surface, ligand, and bond materials`);
    matSurface.dispose();
    matLig.dispose();
    matBond.dispose();

    // Exercise style-specific bespoke geometry builders
    if (style.effectKind === 'carved-wood') {
      const g = buildCarvedWoodSurfaceGeometry(sphereGeo, app.artisticProfile.targets.proteinSurface, { grainScale: 1.4, seed: 42 });
      assert.ok(g && g.attributes.color, `${style.id} wood geometry must generate object-space vertex colors`);
      g.dispose();
    } else if (style.effectKind === 'origami') {
      const g = buildOrigamiSurfaceGeometry(sphereGeo, app.artisticProfile.targets.proteinSurface, { foldScale: 1.5, seed: 42 });
      const ligO = buildOrigamiLigandGeometries(parsed.ligandAtoms, ligSegs, { foldScale: 1.5, colorSource: 'artistic' });
      assert.ok(g && ligO.atomsGeo && ligO.bondsGeo, `${style.id} origami geometry must generate faceted surface + polyhedral ligand + ribbon bonds`);
      g.dispose();
      ligO.atomsGeo.dispose();
      ligO.bondsGeo.dispose();
    } else if (style.effectKind === 'lava') {
      const layers = buildLavaSurfaceLayers(sphereGeo, app.artisticProfile.targets.proteinSurface, { crackGlow: 1.2, seed: 42 });
      assert.ok(layers.crustGeo && layers.magmaGeo, `${style.id} lava must split cooled crust and glowing magma veins`);
      layers.crustGeo.dispose();
      layers.magmaGeo.dispose();
    } else if (['frozen', 'living-moss', 'crystal-cave', 'plush'].includes(style.effectKind)) {
      const g = buildSurfaceProtrusionGeometry(sphereGeo, parsed.ligandAtoms, style.effectKind, {
        paramValue: style.characteristicControl.defaultValue,
        budget,
        seed: 42,
      });
      assert.ok(g && g.attributes.position.count > 0, `${style.id} protrusion must generate 3D geometry`);
      g.dispose();
    }
    if (style.effectKind === 'plush') {
      const g = buildPlushAtomStitchesGeometry(parsed.ligandAtoms, { seamColor: '#fff5f8' });
      assert.ok(g && g.attributes.position.count > 0, 'Plush stitched atoms must generate stitch seam loops');
      g.dispose();
    }
  }

  // DATA-01: Real PDB ligand coordinates & elements completely untouched after all 12 artistic builds
  assert.deepEqual(
    parsed.ligandAtoms.map((a) => [a.x, a.y, a.z, a.elem]),
    ligSnapshot,
    'Artistic visual generation must NEVER mutate real molecular coordinates'
  );
  sphereGeo.dispose();
});

test('MOD-06: Studio Mode Switcher HTML enforces exact labels, radiogroup ARIA semantics, and 12 gallery cards in order', () => {
  const switcherHtml = renderStudioModeSwitcherHtml('scientific');
  assert.ok(switcherHtml.includes('id="studio-mode-bar"'));
  assert.ok(switcherHtml.includes('id="studio-mode-radiogroup"'));
  assert.ok(switcherHtml.includes('role="radiogroup"'));
  assert.ok(switcherHtml.includes('Scientific Visualization'));
  assert.ok(switcherHtml.includes('Artistic Visualization'));
  assert.ok(switcherHtml.includes('data-studio-mode="scientific"'));
  assert.ok(switcherHtml.includes('data-studio-mode="artistic"'));
  assert.ok(switcherHtml.includes('aria-checked="true"'));

  const cardsHtml = renderStudioModeCardsHtml({ initialAppearance: createScientificNeutralProfile() });
  assert.ok(cardsHtml.includes('id="studio-art-carve-ligand"'), 'Artistic Presets must render Expose ligand (carve cavity) checkbox');
  assert.ok(cardsHtml.includes('id="fs-layer-carve-ligand"'), 'Freestyle Layers must render Expose ligand (carve cavity) checkbox');
  assert.ok(cardsHtml.includes('id="fs-cam-carve-ligand"'), 'Freestyle Camera must render Expose ligand (carve cavity) checkbox');
  for (const style of ARTISTIC_STYLES) {
    assert.ok(cardsHtml.includes(`data-art-style="${style.id}"`), `Gallery missing card for ${style.id}`);
    assert.ok(cardsHtml.includes(style.shortTitle), `Gallery missing shortTitle for ${style.id}`);
  }

  // Artistic defaults to exact same intact cavity as Scientific (surfaceCarve='none'); opt-in carveLigandCavity enables cutout
  const defaultArt = applyArtisticStyleToAppearance(createScientificNeutralProfile(), 'porcelain');
  assert.equal(defaultArt.artisticProfile.carveLigandCavity, false);
  assert.equal(resolveEffectiveStudioAppearance(defaultArt, { forEngine: true }).surfaceCarve, 'none');
  const carvedArt = normalizeSceneAppearance({
    ...defaultArt,
    artisticProfile: { ...defaultArt.artisticProfile, carveLigandCavity: true },
  });
  assert.equal(resolveEffectiveStudioAppearance(carvedArt, { forEngine: true }).surfaceCarve, 'preset');
  const switchedCarved = applyArtisticStyleToAppearance(carvedArt, 'fur-wool');
  assert.equal(switchedCarved.artisticProfile.carveLigandCavity, true, 'Opt-in cavity carve choice must persist across style switches');
  assert.equal(resolveEffectiveStudioAppearance(switchedCarved, { forEngine: true }).surfaceCarve, 'preset');
  assert.ok(cardsHtml.includes('Reset Scientific'));
  assert.ok(cardsHtml.includes('Reset Artistic'));
  assert.ok(cardsHtml.includes('studio-art-advanced'));
  assert.ok(cardsHtml.includes('btn-art-show-ligand'));
  assert.ok(cardsHtml.includes('studio-sci-quant-notice'));
  assert.ok(cardsHtml.includes('studio-sci-legacy-override-banner'));
});

test('Scientific Curation: 3 texture-free neutral shaders, Quantitative Color Protection, 6 Publication Presets, white-light lock & transparent alpha preservation', () => {
  // Exactly 3 neutral shaders in Scientific; 9 decorative materials belong to Artistic
  assert.deepEqual(
    SCIENTIFIC_MATERIAL_OPTIONS.map((m) => m.id),
    ['matte-clay', 'satin-studio', 'glossy-enamel']
  );
  assert.equal(NON_SCIENTIFIC_MATERIAL_IDS.length, 9);
  for (const dec of ['porcelain', 'brushed-metal', 'velvet-matte', 'micro-grain', 'organic-sss', 'frosted-glass', 'polished-metal', 'iridescent-pearl', 'emissive-glow']) {
    assert.ok(NON_SCIENTIFIC_MATERIAL_IDS.includes(dec), `${dec} must be excluded from Scientific`);
  }
  assert.deepEqual(SCIENTIFIC_BACKGROUND_IDS, ['white', 'light-studio', 'slate-dark']);
  assert.deepEqual(SCIENTIFIC_LIGHTING_IDS, ['light-lab', 'soft-depth', 'flat-color']);
  assert.equal(SCIENTIFIC_PUBLICATION_PRESETS.length, 6);

  // Texture-free & zero-metalness enforcement in Scientific (even for matte-clay and metals!)
  const sciNeutral = createScientificNeutralProfile(createDefaultSceneAppearance());
  const effSci = resolveEffectiveStudioAppearance(sciNeutral, { forEngine: true });
  for (const [cid, comp] of Object.entries(effSci.components)) {
    assert.equal(comp.metalness, 0, `${cid} must have metalness=0 in Scientific`);
    assert.equal(comp.scientificNoTexture, true, `${cid} must be texture-free in Scientific`);
  }
  const sciMatteThree = createComponentMaterial(effSci.components.surface, { componentId: 'surface' });
  assert.equal(sciMatteThree.normalMap, null, 'Scientific Matte Diffuse must NOT attach procedural grain normalMap');
  assert.equal(sciMatteThree.roughnessMap, null, 'Scientific Matte Diffuse must NOT attach procedural grain roughnessMap');
  assert.equal(sciMatteThree.metalness, 0);
  sciMatteThree.dispose();

  // Quantitative Color Protection (SASA/ESP/MLP/pLDDT): disables fog, clearcoat, glare & colored light
  const quantApp = applyScientificPresetToAppearance(sciNeutral, 'sci-quantitative-map', { applyVisibility: true });
  assert.equal(quantApp.lighting, 'flat-color');
  assert.equal(quantApp.castShadows, false);
  assert.equal(hasQuantitativeColorModeActive(quantApp), true);
  const effQuant = resolveEffectiveStudioAppearance(
    { ...quantApp, viewOptics: { ...quantApp.viewOptics, fogEnabled: true } },
    { forEngine: true }
  );
  assert.equal(effQuant.quantitativeColorProtectionActive, true);
  assert.equal(effQuant.viewOptics.fogEnabled, false, 'Quantitative Color Protection must suppress fog');
  assert.equal(effQuant.components.surface.materialProfile.clearcoat, 0);
  assert.ok(effQuant.components.surface.roughness >= 0.76);
  for (const l of effQuant.lightRig.lights) {
    assert.equal(l.color, '#ffffff', 'Scientific lights must lock to pure white');
  }

  // All 6 Scientific Publication Presets preserve Artistic profile untouched
  const withArtEdits = normalizeSceneAppearance({
    ...sciNeutral,
    artisticProfile: { ...sciNeutral.artisticProfile, styleId: 'lava', seed: 515 },
  });
  for (const preset of SCIENTIFIC_PUBLICATION_PRESETS) {
    const applied = applyScientificPresetToAppearance(withArtEdits, preset.id, { applyVisibility: true });
    assert.equal(applied.studioMode, 'scientific');
    assert.equal(applied.presetId, preset.id);
    assert.equal(applied.artisticProfile.styleId, 'lava');
    assert.equal(applied.artisticProfile.seed, 515);
  }

  // Honest legacy artistic disclosure: clean default has NO warning; polluted/legacy project DOES
  assert.equal(detectNonScientificOverridesInScientific(sciNeutral).hasOverrides, false);
  const legacyPolluted = normalizeSceneAppearance({
    ...createDefaultSceneAppearance(),
    studioMode: 'scientific',
    lighting: 'warm-studio',
    components: {
      ...createDefaultSceneAppearance().components,
      surface: { visible: true, material: 'porcelain', color: '#ffffff' },
    },
  });
  const diag = detectNonScientificOverridesInScientific(legacyPolluted);
  assert.equal(diag.hasOverrides, true);
  assert.ok(diag.reasons.length >= 2);

  // Transparent background preserved through normalizeSceneAppearance + resolveEffectiveStudioAppearance + resolveStudioEnvironment
  const sciTrans = resolveEffectiveStudioAppearance({ ...sciNeutral, background: 'transparent' }, { forEngine: true });
  assert.equal(sciTrans.background, 'transparent');
  assert.equal(resolveStudioEnvironment(sciTrans).transparent, true);
  const artTransBase = switchStudioModeInAppearance(sciNeutral, 'artistic');
  const artTrans = resolveEffectiveStudioAppearance(
    {
      ...artTransBase,
      background: 'transparent',
      artisticProfile: { ...artTransBase.artisticProfile, background: 'transparent' },
    },
    { forEngine: true }
  );
  assert.equal(artTrans.background, 'transparent');
  assert.equal(resolveStudioEnvironment(artTrans).transparent, true);

  // New pure-white scientific lighting environments ('soft-depth' & 'flat-color')
  const softEnv = resolveStudioEnvironment({ ...sciNeutral, lighting: 'soft-depth' });
  assert.equal(softEnv.hdri, 'soft-depth');
  assert.ok(softEnv.lights.every((l) => l.color === 0xffffff));
  const flatEnv = resolveStudioEnvironment({ ...sciNeutral, lighting: 'flat-color', castShadows: false, shadowStrength: 0 });
  assert.equal(flatEnv.hdri, 'flat-color');
  assert.ok(flatEnv.lights.every((l) => l.color === 0xffffff));
});

test('AR-01..AR-08 Regressions: Quantitative Fog Protection, Manual Lab Overrides, Open-Pocket Camera, Legacy Isolation, Blender Banner & Material Polish', () => {
  // AR-01: Quantitative Color Protection suppresses effective fog across all 4 scales while preserving stored setting
  for (const scale of ['sasa', 'electrostatic', 'lipophilicity', 'plddt']) {
    const sciQuant = normalizeSceneAppearance({
      ...createScientificNeutralProfile(),
      viewOptics: { fogEnabled: true, fogStrength: 0.9, fogStart: 0.1, fogEnd: 0.8 },
      components: {
        ...createScientificNeutralProfile().components,
        surface: { visible: true, material: 'smooth-matte', colorMode: scale, opacity: 1.0 },
      },
    });
    const eff = resolveEffectiveStudioAppearance(sciQuant, { forEngine: true });
    assert.equal(eff.quantitativeColorProtectionActive, true, `AR-01: ${scale} must activate quantitative protection`);
    assert.equal(eff.viewOptics.fogEnabled, false, `AR-01: ${scale} must suppress effective fog`);
    assert.equal(sciQuant.viewOptics.fogEnabled, true, 'AR-01: stored viewOptics.fogEnabled must remain intact');
  }
  // Positive control: non-quantitative uniform color allows fog normally
  const sciUniformFog = normalizeSceneAppearance({
    ...createScientificNeutralProfile(),
    viewOptics: { fogEnabled: true, fogStrength: 0.7 },
    components: {
      ...createScientificNeutralProfile().components,
      surface: { visible: true, material: 'smooth-matte', colorMode: 'uniform', color: '#cbd5e1', opacity: 1.0 },
    },
  });
  const effUniform = resolveEffectiveStudioAppearance(sciUniformFog, { forEngine: true });
  assert.equal(effUniform.quantitativeColorProtectionActive, false);
  assert.equal(effUniform.viewOptics.fogEnabled, true, 'AR-01 positive control: fog must remain ON when unprotected');

  // AR-02: Manual Component Lab edits in Artistic Presets override preset material + custom background resolves cleanly
  let artApp = applyArtisticStyleToAppearance(createScientificNeutralProfile(), 'fur-wool');
  artApp = applyManualComponentOverrideInArtistic(artApp, 'ligand', {
    material: 'polished-metal',
    subPreset: 'gold-24k',
    color: '#ffd166',
    roughness: 0.08,
    metalness: 0.98,
    opacity: 0.88,
  });
  artApp = normalizeSceneAppearance({
    ...artApp,
    background: 'custom',
    backgroundHex: '#132a44',
    artisticProfile: { ...artApp.artisticProfile, background: 'custom', backgroundHex: '#132a44' },
  });
  const effArtManual = resolveEffectiveStudioAppearance(artApp, { forEngine: true });
  assert.equal(effArtManual.components.ligand.hasManualOverride, true, 'AR-02: manual Lab edit must flag hasManualOverride');
  assert.equal(effArtManual.components.ligand.material, 'polished-metal');
  assert.equal(effArtManual.components.ligand.subPreset, 'gold-24k');
  assert.equal(effArtManual.components.ligand.roughness, 0.08);
  assert.equal(effArtManual.components.ligand.metalness, 0.98);
  assert.equal(effArtManual.background, 'custom');
  assert.equal(effArtManual.backgroundHex, '#132a44');

  // AR-03: Pure geometric 48-direction open-pocket solver on real 3HTB & 2HYY + apo fallback
  const dummyEng = new StudioEngine();
  for (const pdbName of ['3HTB.pdb', '2HYY.pdb']) {
    const pdb = readFileSync(new URL(`../../../fixtures/${pdbName}`, import.meta.url), 'utf8');
    const parsed = parsePDB(pdb);
    const res = dummyEng.computeOpenPocketDirection({ parsed }, { preferredDir: [0, 0, 1] });
    assert.equal(res.available, true, `AR-03: ${pdbName} must find an open pocket viewing direction`);
    assert.equal(res.direction.length, 3);
    const norm = Math.hypot(res.direction[0], res.direction[1], res.direction[2]);
    assert.ok(Math.abs(norm - 1) < 1e-4, 'AR-03: direction must be unit length');
    assert.ok(
      res.occlusionAfter <= res.occlusionBefore + 1e-6,
      `AR-03: ${pdbName} direction occlusion (${res.occlusionAfter}) must not exceed current (${res.occlusionBefore})`
    );
  }
  const apoRes = dummyEng.computeOpenPocketDirection({ parsed: { proteinAtoms: [{ x: 0, y: 0, z: 0 }], ligandAtoms: [] } });
  assert.equal(apoRes.available, false);

  // AR-05: Sequential legacy .kiteproj isolation (waxy-sss -> Reset Scientific -> chimerax-porcelain -> Artistic)
  const baseSci = createScientificNeutralProfile();
  const proj1 = resolveSceneAppearanceFromBookmark(baseSci, {
    studio_preset: 'waxy-sss',
    scene_appearance: { presetId: 'waxy-sss', background: 'obsidian' },
  });
  assert.equal(proj1.artisticProfile.legacyCinematicBackup?.presetId, 'waxy-sss');
  const proj1Reset = resetScientificModeInAppearance(proj1);
  const proj2 = resolveSceneAppearanceFromBookmark(proj1Reset, {
    studio_preset: 'chimerax-porcelain',
    scene_appearance: { presetId: 'chimerax-porcelain', background: 'slate' },
  });
  assert.equal(proj2.studioMode, 'scientific');
  assert.equal(proj2.artisticProfile.legacyCinematicBackup?.presetId, 'chimerax-porcelain', 'AR-05: proj2 must carry chimerax-porcelain');
  assert.equal(proj2.artisticProfile.legacyPresetId, null, 'AR-05: proj2 must NOT leak proj1 legacyPresetId');
  const proj2Recalled = recallLegacyCinematicInArtistic(proj2);
  assert.equal(proj2Recalled.artisticProfile.legacyPresetId, 'chimerax-porcelain');
  // Clean modern project loaded right after proj2 must have ZERO legacy backup leak
  const proj3Clean = resolveSceneAppearanceFromBookmark(proj2Recalled, {
    scene_appearance: createScientificNeutralProfile(),
  });
  assert.equal(proj3Clean.artisticProfile.legacyCinematicBackup, null);
  assert.equal(proj3Clean.artisticProfile.legacyPresetId, null);

  // AR-06: Persistent Blender artistic disclosure banner exists separately from transient footer note
  const blenderSrc = readFileSync(new URL('../../../apps/shell-tauri/src/blenderRenderWindow.js', import.meta.url), 'utf8');
  assert.ok(blenderSrc.includes('id="blender-artistic-disclosure"'), 'AR-06: permanent disclosure banner DOM must exist');
  assert.ok(blenderSrc.includes('id="blender-artistic-disclosure-text"'), 'AR-06: permanent disclosure text element must exist');

  // AR-08 / F05: Smooth 6-8 segment Fur, rounded multi-lobe Moss, high-contrast cyan-ice Lava ligand
  assert.equal(resolveArtisticGeometryBudget('preview').segmentsPerStrand, 3);
  assert.equal(resolveArtisticGeometryBudget('balanced').segmentsPerStrand, 6);
  assert.equal(resolveArtisticGeometryBudget('final').segmentsPerStrand, 8);
  const sphereGeo = makeTestSphereGeometry();
  const smoothFur = buildSurfaceFurGeometry(sphereGeo, [], { density: 0.5, fiberLength: 0.8 }, { budget: resolveArtisticGeometryBudget('balanced'), seed: 42 });
  assert.equal(smoothFur.userData.kiteSegmentsPerStrand, 6, 'AR-08/F05: Balanced Fur must use 6 segments/strand');
  const smoothFelt = buildLigandFeltGeometry(SAMPLE_LIGAND_ATOMS, SAMPLE_EXPLICIT_BONDS, { density: 0.7 }, { budget: resolveArtisticGeometryBudget('balanced'), seed: 42 });
  assert.ok(smoothFelt.userData.kiteSegmentsPerStrand >= 5, 'AR-08/F05: Balanced Ligand Felt must use >=5 segments/strand');
  const lushMoss = buildSurfaceProtrusionGeometry(sphereGeo, [], 'living-moss', { paramValue: 0.75, budget: resolveArtisticGeometryBudget('preview'), seed: 42 });
  assert.ok(lushMoss && lushMoss.attributes.position.count > 1000, 'AR-08: Living Moss must emit multi-lobe botanical clusters');
  const lavaLigMat = createArtisticMaterial('lava', 'ligandAtom', { color: '#ff6600' }, { isWebGPU: true });
  assert.ok(lavaLigMat.color.b > lavaLigMat.color.r * 0.95, 'AR-08: Lava ligand atoms must contrast against warm magma with cool cyan/ice hue');
  for (const g of [sphereGeo, smoothFur, smoothFelt, lushMoss]) g.dispose();
  lavaLigMat.dispose();
});
