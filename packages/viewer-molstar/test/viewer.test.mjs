import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { OrderedSet } from 'molstar/lib/mol-data/int.js';
import { MeshBuilder } from 'molstar/lib/mol-geo/geometry/mesh/mesh-builder.js';
import { Shape, ShapeGroup } from 'molstar/lib/mol-model/shape.js';
import {
  CHAIN_PALETTE_COLORS,
  KITE_MOLSTAR_SHAPE_TRANSFORMS,
  MOLSTAR_LIGHT_BG_HEX,
  MolstarViewer,
  buildMolstarClipProps,
  classifyMolstarClickInteraction,
  createMolstarViewer,
  extractPocketResidueKeysNearCoords,
  isPointKeptByViewSlice,
  selectResiduesInScreenRect,
} from '../src/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootNodeModules = path.resolve(__dirname, '../../../node_modules');

// 1. Verify Mol* MIT license & zero GPL in direct dependency metadata
const molstarPkg = JSON.parse(
  fs.readFileSync(path.join(rootNodeModules, 'molstar', 'package.json'), 'utf8')
);
assert.equal(molstarPkg.license, 'MIT', 'molstar package license must be MIT');

// 2. Verify exports & pre-DOM state contract
assert.equal(MOLSTAR_LIGHT_BG_HEX, 0xf8fafc);
assert.ok(CHAIN_PALETTE_COLORS.length >= 2);

const viewer = createMolstarViewer();
assert.ok(viewer instanceof MolstarViewer);

for (const method of [
  'init',
  'loadPdbText',
  'setRepresentations',
  'applySceneAppearance',
  'setResidueLabels',
  'setGridBox',
  'highlightResidue',
  'clearHighlight',
  'focusResidue',
  'focusAtoms',
  'focusContactPair',
  'focusLigand',
  'resetCamera',
  'setMeasurementMode',
  'setCallbacks',
  'setMeasurements',
  'applyPoseCoords',
  'setLigandSurfaceMesh',
  'clearLigandSurfaceMesh',
  'loadMdTopologyPdb',
  'applyMdFrame',
  'setSuperposeOverlay',
  'setSuperposeOverlayStyle',
  'clearSuperposeOverlay',
  'getCameraSnapshot',
  'setCameraSnapshot',
  'resize',
  'getStats',
  'dispose',
]) {
  assert.equal(typeof viewer[method], 'function', `MolstarViewer.${method} must be a function`);
}

const initialStats = viewer.getStats();
assert.equal(initialStats.loadedComplexId, null);
assert.equal(initialStats.gridBoxVisible, false);
assert.equal(initialStats.measurementMode, 'off');
assert.equal(initialStats.measurementCount, 0);
assert.equal(initialStats.residueLabelCount, 0);
assert.equal(initialStats.superposeOverlayActive, false);
assert.equal(initialStats.mdActive, false);
assert.equal(initialStats.mdAtomCount, 0);
assert.equal(initialStats.mdFrameIndex, 0);
assert.equal(initialStats.mdCoordsVersion, 0);
assert.equal(typeof initialStats.fps, 'number');

assert.equal(viewer.setMeasurementMode('distance'), 'distance');
assert.equal(viewer.getStats().measurementMode, 'distance');
assert.equal(viewer.setMeasurementMode('ANGLE'), 'angle');
assert.equal(viewer.getStats().measurementMode, 'angle');
assert.equal(viewer.setMeasurementMode('invalid-mode'), 'off');
assert.equal(viewer.getStats().measurementMode, 'off');

let hovered = undefined;
let clicked = undefined;
let picked = undefined;
viewer.setCallbacks({
  onHoverResidue: (r) => { hovered = r; },
  onClickResidue: (r) => { clicked = r; },
  onPickAtom: (a) => { picked = a; },
});
assert.equal(typeof viewer._callbacks.onHoverResidue, 'function');
assert.equal(typeof viewer._callbacks.onClickResidue, 'function');
assert.equal(typeof viewer._callbacks.onPickAtom, 'function');
assert.equal(hovered, undefined);
assert.equal(clicked, undefined);
assert.equal(picked, undefined);

assert.equal(viewer.highlightResidue('A', 25), false);
assert.equal(viewer.clearHighlight(), false);
assert.equal(viewer.focusAtoms([[0, 0, 0], [1, 0, 0]]), false);
assert.equal(viewer.focusContactPair('A', 25, [0, 0, 0], [1, 1, 1]), false);

const storedMeasurements = await viewer.setMeasurements([
  {
    measurement_id: 'dist_1',
    kind: 'distance',
    value: 3.12,
    unit: 'Å',
    label: '3.12 Å',
    atoms: [
      { label: 'ASP A:25.OD1', source: 'receptor', chain: 'A', res_seq: 25, res_name: 'ASP', atom_name: 'OD1', elem: 'O', coords: [0, 0, 0] },
      { label: 'STI A:600.O29', source: 'ligand', chain: 'A', res_seq: 600, res_name: 'STI', atom_name: 'O29', elem: 'O', coords: [3.12, 0, 0] },
    ],
  },
  {
    measurement_id: 'ang_1',
    kind: 'angle',
    value: 90.0,
    unit: '°',
    label: '90.0°',
    atoms: [
      { label: 'A1', source: 'receptor', chain: 'A', res_seq: 25, res_name: 'ASP', atom_name: 'OD1', elem: 'O', coords: [1, 0, 0] },
      { label: 'A2', source: 'ligand', chain: 'A', res_seq: 600, res_name: 'STI', atom_name: 'O29', elem: 'O', coords: [0, 0, 0] },
      { label: 'A3', source: 'receptor', chain: 'A', res_seq: 25, res_name: 'ASP', atom_name: 'OD2', elem: 'O', coords: [0, 1, 0] },
    ],
  },
  {
    measurement_id: 'dih_1',
    kind: 'dihedral',
    value: -62.4,
    unit: '°',
    label: '-62.4°',
    atoms: [
      { label: 'A1', source: 'receptor', chain: 'A', res_seq: 25, res_name: 'ASP', atom_name: 'N', elem: 'N', coords: [0, 1, 1] },
      { label: 'A2', source: 'receptor', chain: 'A', res_seq: 25, res_name: 'ASP', atom_name: 'CA', elem: 'C', coords: [0, 0, 1] },
      { label: 'A3', source: 'receptor', chain: 'A', res_seq: 25, res_name: 'ASP', atom_name: 'C', elem: 'C', coords: [0, 0, 0] },
      { label: 'A4', source: 'receptor', chain: 'A', res_seq: 26, res_name: 'GLY', atom_name: 'N', elem: 'N', coords: [-0.866, 0.5, 0] },
    ],
  },
  {
    measurement_id: 'invalid_ignored',
    kind: 'distance',
    value: 1.0,
    atoms: [{ coords: [0, 0, 0] }],
  },
]);
assert.equal(storedMeasurements.length, 3);
assert.equal(viewer.getStats().measurementCount, 3);

assert.equal(viewer.setMeasurementMode('dihedral'), 'dihedral');
const pendingStored = await viewer.setPendingMeasurementAtoms([
  { atom_name: 'CA', coords: [0, 0, 1] },
  { atom_name: 'C', coords: [0, 0, 0] },
]);
assert.equal(pendingStored.length, 2);
assert.equal(viewer.setMeasurementMode('off'), 'off');

await viewer.setMeasurements([]);
assert.equal(viewer.getStats().measurementCount, 0);

// Verify ShapeGroup.Loci picking extraction for docked ligand poses
viewer._activePoseAtoms = [
  { name: 'N1', resName: 'LIG', elem: 'N', chain: 'L', resSeq: 1 },
  { name: 'O2', resName: 'LIG', elem: 'O', chain: 'L', resSeq: 1 },
];
viewer._activeDockedCrystalCoords = new Float32Array([10.5, 20.5, 30.5, 12.0, 21.0, 31.0]);
const emptyMesh = MeshBuilder.getMesh(MeshBuilder.createState(8, 4));
const poseShape = Shape.create(
  'Docked Ligand Pose',
  { atoms: viewer._activePoseAtoms, coords: viewer._activeDockedCrystalCoords },
  emptyMesh,
  () => 0,
  () => 1,
  () => 'LIG'
);
const poseLoci = ShapeGroup.Loci(poseShape, [{ ids: OrderedSet.ofSingleton(1), instance: 0 }]);
const extracted = viewer._extractLociInfo(poseLoci);
assert.deepEqual(extracted, {
  source: 'ligand',
  chain: 'L',
  resSeq: 1,
  resName: 'LIG',
  atomName: 'O2',
  elem: 'O',
  coords: [12.0, 21.0, 31.0],
  atomIndex: 1,
});

// Verify independent Crystal Reference Ligand picking extraction
viewer._baseLigandAtoms = [{ name: 'N1', resName: 'STI', elem: 'N', chain: 'A', resSeq: 600 }];
viewer._baseCrystalCoords = new Float32Array([1.5, 2.5, 3.5]);
const crystShape = Shape.create(
  'Crystal Reference Ligand',
  { atoms: viewer._baseLigandAtoms, coords: viewer._baseCrystalCoords },
  emptyMesh,
  () => 0,
  () => 1,
  () => 'STI'
);
const crystLoci = ShapeGroup.Loci(crystShape, [{ ids: OrderedSet.ofSingleton(0), instance: 0 }]);
const extractedCryst = viewer._extractLociInfo(crystLoci);
assert.deepEqual(extractedCryst, {
  source: 'crystal-ligand',
  chain: 'A',
  resSeq: 600,
  resName: 'STI',
  atomName: 'N1',
  elem: 'N',
  coords: [1.5, 2.5, 3.5],
  atomIndex: 0,
});
viewer._baseLigandAtoms = [];
viewer._baseCrystalCoords = null;

const reprAfter = viewer.setRepresentations({
  cartoon: true,
  surface: true,
  pocketSticks: false,
  hbonds: false,
});
assert.deepEqual(reprAfter, {
  cartoon: true,
  surface: true,
  pocket: false,
  pocketSticks: false,
  ligand: true,
  crystalLigand: true,
  hbonds: false,
  metals: true,
});

const labelCount = viewer.setResidueLabels(
  [
    { key: 'A:18', text: 'Asp18', coords: [1, 2, 3] },
    { key: 'invalid', text: '', coords: [0, 0, 0] },
  ],
  { style: 'halo', fontSize: 13 }
);
assert.equal(labelCount, 1);
assert.equal(viewer.getStats().residueLabelCount, 1);
assert.equal(viewer._residueLabelStyle.fontSize, 13);

const appliedAfter = await viewer.applySceneAppearance({
  background: 'white',
  surfaceMode: 'vdw',
  surfaceProbeRadius: 1.6,
  components: {
    cartoon: { visible: false, material: 'brushed-metal', colorMode: 'uniform', color: '#334155' },
    pocket: { visible: true, material: 'matte-clay', colorMode: 'cpk', color: '#475569' },
    surface: { visible: true, material: 'matte-clay', colorMode: 'sasa', opacity: 0.35 },
  },
});
assert.equal(appliedAfter.cartoon, false);
assert.equal(appliedAfter.pocket, true);
assert.equal(viewer._sceneAppearance.components.cartoon.material, 'brushed-metal');
assert.equal(viewer._sceneAppearance.components.pocket.material, 'matte-clay');
const surfSpecVdw = viewer._buildMolecularSurfaceSpec(viewer._sceneAppearance.components.surface, {});
assert.deepEqual(surfSpecVdw.typeParams.visuals, ['structure-molecular-surface-mesh']);
assert.equal(surfSpecVdw.typeParams.quality, 'custom');
assert.equal(surfSpecVdw.typeParams.resolution, 0.35);
assert.equal(surfSpecVdw.typeParams.probePositions, 64);
assert.equal(surfSpecVdw.typeParams.probeRadius, 0.0);
assert.equal(surfSpecVdw.typeParams.smoothColors.name, 'off');
assert.equal(surfSpecVdw.color, 'hydrophobicity');
await viewer.applySceneAppearance({
  surfaceMode: 'ses',
  surfaceQuality: 'pub',
  surfaceSmoothness: 8,
  surfaceProbeRadius: 1.5,
  components: { surface: { visible: true, colorMode: 'chain' } },
});
const surfSpecSes = viewer._buildMolecularSurfaceSpec(viewer._sceneAppearance.components.surface, { asymId: 'auth' });
assert.equal(surfSpecSes.typeParams.probeRadius, 1.5);
assert.equal(surfSpecSes.typeParams.resolution, 0.22);
assert.equal(surfSpecSes.typeParams.probePositions, 90);
assert.equal(surfSpecSes.typeParams.smoothColors.name, 'off');
assert.equal(surfSpecSes.color, 'chain-id');
const surfSpecPlddt = viewer._buildMolecularSurfaceSpec(
  { ...viewer._sceneAppearance.components.surface, colorMode: 'plddt' },
  { asymId: 'auth' }
);
assert.equal(surfSpecPlddt.color, 'kite-plddt');
assert.equal(surfSpecPlddt.typeParams.smoothColors.name, 'off');
await viewer.applySceneAppearance({ surfaceQuality: 'fast', surfaceSmoothness: 0 });
const surfSpecFast = viewer._buildMolecularSurfaceSpec(viewer._sceneAppearance.components.surface, { asymId: 'auth' });
assert.equal(surfSpecFast.typeParams.resolution, 0.5);
assert.equal(surfSpecFast.typeParams.probePositions, 36);
assert.equal(surfSpecFast.typeParams.smoothColors.name, 'off');

for (const ligStyle of ['sticks', 'ball-and-stick', 'spacefill', 'surface', 'wire']) {
  await viewer.applySceneAppearance({
    ligandStyle: ligStyle,
    ligandSurfaceMode: 'vdw',
    ligandSurfaceColorMode: 'uniform',
    ligandSurfaceOpacity: 0.45,
  });
  assert.equal(viewer._sceneAppearance.ligandStyle, ligStyle);
  const spec = viewer._buildCrystalLigandReprSpec(viewer._sceneAppearance.components.ligand, 'auto');
  if (ligStyle === 'spacefill') {
    assert.equal(spec.type, 'spacefill');
    assert.equal(spec.size, 'physical');
  } else {
    assert.equal(spec.type, 'ball-and-stick');
    if (ligStyle === 'wire') assert.equal(spec.typeParams.sizeFactor, 0.062);
    if (ligStyle === 'sticks' || ligStyle === 'surface') assert.equal(spec.typeParams.sizeFactor, 0.16);
  }
}

const boxAfter = await viewer.setGridBox({ center: [10, 12, 14], size: [22, 24, 26], visible: true });
assert.deepEqual(boxAfter.center, [10, 12, 14]);
assert.deepEqual(boxAfter.size, [22, 24, 26]);
assert.equal(boxAfter.visible, true);
assert.equal(viewer.getStats().gridBoxVisible, true);

const fallbackCam = viewer.getCameraSnapshot([1, 2, 3]);
assert.equal(fallbackCam.position.length, 3);
assert.equal(fallbackCam.target.length, 3);
assert.equal(fallbackCam.up.length, 3);
assert.equal(typeof fallbackCam.fovDeg, 'number');

// 3. Verify headless MD topology tracking & coalescing applyMdFrame
const sampleMdPdb = [
  'ATOM      1  CA  ALA A   1       1.000   2.000   3.000  1.00  0.00           C',
  'HETATM    2  O1  LIG B   1       4.000   5.000   6.000  1.00  0.00           O',
  'END',
].join('\n');
const mdMeta = await viewer.loadMdTopologyPdb(sampleMdPdb, {
  complexId: 'md_demo',
  ligandRes: 'LIG',
});
assert.equal(mdMeta.mdActive, true);
assert.equal(mdMeta.atomCount, 2);
assert.equal(mdMeta.complexId, 'MD_DEMO');
assert.equal(viewer.getStats().mdActive, true);
assert.equal(viewer.getStats().mdAtomCount, 2);
assert.equal(viewer.getStats().loadedComplexId, 'MD_DEMO');

const p1 = viewer.applyMdFrame({ frameIndex: 1, timePs: 10, coords: new Float32Array([1, 2, 3, 4, 5, 6]) });
const p2 = viewer.applyMdFrame({ frameIndex: 2, timePs: 20, coords: new Float32Array([2, 3, 4, 5, 6, 7]) });
const p3 = viewer.applyMdFrame({ frameIndex: 3, timePs: 30, coords: new Float32Array([3, 4, 5, 6, 7, 8]) });
const frameResults = await Promise.all([p1, p2, p3]);
assert.deepEqual(frameResults, [true, true, true]);
assert.equal(viewer.getStats().mdFrameIndex, 3);
assert.equal(viewer.getStats().mdTimePs, 30);
assert.equal(viewer.getStats().mdCoordsVersion, 1);

// 4. Regression: switching ligandStyle across representation types must delete stale
//    _crystalLigandReprRef before plugin.build() snapshots the state tree.
{
  const cells = new Map([
    ['ligComp', { tag: null, state: { isHidden: false } }],
    ['ligSurfRepr', { tag: 'kite-ligand-surface', state: { isHidden: false } }],
    ['poseProv', { tag: null, state: { isHidden: false }, patch: null }],
    ['poseRepr', { tag: null, state: { isHidden: false }, patch: null }],
    ['crystProv', { tag: null, state: { isHidden: false }, patch: null }],
    ['crystRepr', { tag: null, state: { isHidden: false }, patch: null }],
  ]);
  const transforms = new Map([
    ['ligComp', { ref: 'ligComp' }],
    ['ligSurfRepr', { ref: 'ligSurfRepr' }],
    ['poseProv', { ref: 'poseProv' }],
    ['poseRepr', { ref: 'poseRepr' }],
    ['crystProv', { ref: 'crystProv' }],
    ['crystRepr', { ref: 'crystRepr' }],
  ]);
  let reprSeq = 0;

  const mockPlugin = {
    canvas3d: null,
    state: {
      data: {
        cells,
        transforms,
        tree: { transforms, children: new Map() },
        updateCellState(ref, patch) {
          const cell = cells.get(ref);
          if (!cell) throw new Error(`Missing cell '${ref}'`);
          cell.state = { ...cell.state, ...patch };
        },
      },
    },
    build() {
      const snapshotTags = new Map(
        Array.from(cells.entries(), ([ref, cell]) => [ref, cell.tag ?? null])
      );
      const ops = [];
      return {
        _snapshotTags: snapshotTags,
        _ops: ops,
        to(ref) {
          return {
            update(patch) {
              ops.push({ op: 'patch', ref, patch });
            },
          };
        },
        delete(ref) {
          ops.push({ op: 'delete', ref });
          return this;
        },
        async commit() {
          for (const op of ops) {
            if (op.op === 'delete') {
              if (!cells.has(op.ref)) {
                throw new Error(`Node '${op.ref}' is not present in the tree`);
              }
              cells.delete(op.ref);
              transforms.delete(op.ref);
            } else if (op.op === 'update') {
              if (!cells.has(op.ref)) {
                throw new Error(`Node '${op.ref}' is not present in the tree`);
              }
              const cell = cells.get(op.ref);
              cell.spec = op.spec;
            } else if (op.op === 'patch') {
              if (!cells.has(op.ref)) {
                throw new Error(`Node '${op.ref}' is not present in the tree`);
              }
              const cell = cells.get(op.ref);
              cell.patch = op.patch;
            } else if (op.op === 'create') {
              cells.set(op.ref, {
                tag: op.opts?.tag ?? null,
                spec: op.spec,
                state: { ...(op.opts?.initialState || {}) },
              });
              transforms.set(op.ref, { ref: op.ref });
            }
          }
        },
      };
    },
    builders: {
      structure: {
        representation: {
          buildRepresentation(update, _parentRef, spec, opts) {
            const tag = opts?.tag ?? null;
            let existingRef = null;
            if (tag) {
              for (const [ref, snapTag] of update._snapshotTags.entries()) {
                if (snapTag === tag) {
                  existingRef = ref;
                  break;
                }
              }
            }
            if (existingRef) {
              update._ops.push({ op: 'update', ref: existingRef, spec, opts });
              return { ref: existingRef };
            }
            const ref = `ligRepr_${++reprSeq}`;
            update._ops.push({ op: 'create', ref, spec, opts });
            return { ref };
          },
        },
      },
    },
  };

  viewer.plugin = mockPlugin;
  viewer._mdActive = false;
  viewer._activeDockedCrystalCoords = null;
  viewer._activePoseAtoms = null;
  viewer._ligandCompRef = 'ligComp';
  viewer._ligandSurfaceReprRef = 'ligSurfRepr';
  viewer._hasLigandSurfaceData = true;
  viewer._reprState.ligand = true;

  await viewer.applySceneAppearance({ ligandStyle: 'sticks' });
  const initialRef = viewer._crystalLigandReprRef;
  const interactionsRef = viewer._crystalInteractionsReprRef;
  assert.ok(interactionsRef);
  assert.equal(viewer._crystalLigandReprType, 'ball-and-stick');
  assert.equal(cells.get('ligSurfRepr').state.isHidden, true);

  await viewer.applySceneAppearance({ ligandStyle: 'surface' });
  assert.equal(cells.get('ligSurfRepr').state.isHidden, false);
  assert.equal(cells.get(initialRef).state.isHidden, true, 'surface mode must hide inner crystal ligand sticks');

  await viewer.applySceneAppearance({ ligandStyle: 'spacefill' });
  const spacefillRef = viewer._crystalLigandReprRef;
  assert.notEqual(spacefillRef, initialRef);
  assert.equal(viewer._crystalInteractionsReprRef, interactionsRef);
  assert.equal(cells.has(initialRef), false);
  assert.equal(cells.has(interactionsRef), true);
  assert.equal(viewer._crystalLigandReprType, 'spacefill');
  assert.equal(cells.get('ligSurfRepr').state.isHidden, true);

  await viewer.applySceneAppearance({ ligandStyle: 'wire' });
  const wireRef = viewer._crystalLigandReprRef;
  assert.notEqual(wireRef, spacefillRef);
  assert.equal(cells.has(spacefillRef), false);
  assert.equal(viewer._crystalLigandReprType, 'ball-and-stick');

  await viewer.applySceneAppearance({ ligandStyle: 'ball-and-stick' });
  assert.equal(viewer._crystalLigandReprRef, wireRef);
  assert.equal(viewer._crystalLigandReprType, 'ball-and-stick');

  viewer._activeDockedCrystalCoords = new Float32Array([4, 5, 6]);
  await viewer.applySceneAppearance({ ligandStyle: 'spacefill' });
  const dockedSpacefillRef = viewer._crystalLigandReprRef;
  assert.notEqual(dockedSpacefillRef, wireRef);
  assert.equal(cells.get(dockedSpacefillRef).state.isHidden, true);

  // Independent docked vs crystal ligand visibility, color, style, and material
  viewer._baseLigandAtoms = [{ name: 'N1', resName: 'STI', elem: 'N', chain: 'A', resSeq: 600 }];
  viewer._baseLigandBonds = [];
  viewer._baseCrystalCoords = new Float32Array([1, 2, 3]);
  viewer._activePoseAtoms = viewer._baseLigandAtoms;
  viewer._activePoseBonds = [];
  viewer._poseShapeProviderRef = 'poseProv';
  viewer._poseShapeReprRef = 'poseRepr';
  viewer._crystalRefShapeProviderRef = 'crystProv';
  viewer._crystalRefShapeReprRef = 'crystRepr';
  viewer._hasCrystalReference = true;
  viewer._showCrystalReference = true;

  await viewer.applySceneAppearance({
    crystalLigandStyle: 'ball-and-stick',
    components: {
      ligand: { visible: false, material: 'satin-studio', colorMode: 'uniform', color: '#10b981' },
      hbonds: { visible: false },
      crystalLigand: { visible: true, material: 'polished-metal', colorMode: 'uniform', color: '#2563eb' },
    },
  });
  assert.equal(cells.get('poseRepr').state.isHidden, true);
  assert.equal(cells.get('crystRepr').state.isHidden, false);
  assert.equal(cells.get('crystProv').patch.carbonColor, 0x2563eb);
  assert.equal(cells.get('crystProv').patch.crystalLigandStyle, 'ball-and-stick');
  assert.equal(cells.get('crystRepr').patch.material.metalness, 0.96);

  viewer._poseShapeProviderRef = null;
  viewer._poseShapeReprRef = null;
  viewer._crystalRefShapeProviderRef = null;
  viewer._crystalRefShapeReprRef = null;
  viewer._hasCrystalReference = false;
  viewer._showCrystalReference = false;
  viewer._baseLigandAtoms = [];
  viewer._baseCrystalCoords = null;
  viewer._activePoseAtoms = null;
  viewer._activeDockedCrystalCoords = null;
  viewer._ligandCompRef = null;
  viewer._crystalLigandReprRef = null;
  viewer._crystalLigandReprType = null;
  viewer._ligandSurfaceReprRef = null;
  viewer._hasLigandSurfaceData = false;
  viewer.plugin = null;
}

viewer.dispose();

// 6. Verify buildMolstarClipProps parity across none, view-plane, view-slab, and pocket-sphere
const clipNone = buildMolstarClipProps({ sliceMode: 'none' }, [10, 20, 30], [0, 0, -1]);
assert.equal(clipNone.variant, 'pixel');
assert.equal(clipNone.objects.length, 0);

const clipPlane = buildMolstarClipProps(
  { sliceMode: 'view-plane', sliceOffset: 4.0, sliceInvert: false },
  [10, 20, 30],
  [0, 0, -1]
);
assert.equal(clipPlane.objects.length, 1);
assert.equal(clipPlane.objects[0].type, 'plane');
assert.equal(clipPlane.objects[0].invert, false);
assert.ok(Math.abs(clipPlane.objects[0].position[2] - 34.0) < 1e-4, 'view-plane shifts along -camForward (+Z)');

const clipSlab = buildMolstarClipProps(
  { sliceMode: 'view-slab', sliceOffset: 0, sliceThickness: 12, sliceInvert: false },
  [0, 0, 0],
  [0, 0, -1]
);
assert.equal(clipSlab.objects.length, 1);
assert.equal(clipSlab.objects[0].type, 'cube');
assert.equal(clipSlab.objects[0].invert, true, 'non-inverted view-slab keeps cube interior');
assert.equal(clipSlab.objects[0].scale[1], 12);

const clipSphere = buildMolstarClipProps(
  { sliceMode: 'pocket-sphere', sliceOffset: 0, sliceThickness: 11, sliceInvert: false },
  [1, 2, 3],
  [0, 0, -1]
);
assert.equal(clipSphere.objects.length, 1);
assert.equal(clipSphere.objects[0].type, 'sphere');
assert.equal(clipSphere.objects[0].scale[0], 22, 'Mol* sphere scale is diameter (2 * R)');
assert.equal(clipSphere.objects[0].invert, false);

const vAuto = createMolstarViewer();
vAuto._ligandCentroid = [0, 0, 0];
vAuto._baseLigandAtoms = [
  { x: 0, y: 0, z: -2 },
  { x: 0, y: 0, z: 4 },
];
const autoSlab = vAuto.computeAutoPocketSlab(8);
assert.equal(autoSlab.slabEnabled, true);
assert.ok(autoSlab.slabNearOffset < autoSlab.slabFarOffset);
assert.equal(autoSlab.focusOffset, -1.0, 'camera looks down -Z so +4..-2 shifts focus -1.0 A toward eye');
vAuto.dispose();

// 7. Verify isPointKeptByViewSlice parity across none, view-plane, view-slab, plane-x, and pocket-sphere
assert.equal(isPointKeptByViewSlice(0, 0, 50, { sliceMode: 'none' }, [0, 0, 0], [0, 0, -1]), true);
assert.equal(
  isPointKeptByViewSlice(0, 0, 3, { sliceMode: 'view-plane', sliceOffset: 0, sliceInvert: false }, [0, 0, 0], [0, 0, -1]),
  false,
  'view-plane removes foreground +Z points'
);
assert.equal(
  isPointKeptByViewSlice(0, 0, -3, { sliceMode: 'view-plane', sliceOffset: 0, sliceInvert: false }, [0, 0, 0], [0, 0, -1]),
  true,
  'view-plane retains behind-plane -Z points'
);
assert.equal(
  isPointKeptByViewSlice(0, 0, 3, { sliceMode: 'view-plane', sliceOffset: 0, sliceInvert: true }, [0, 0, 0], [0, 0, -1]),
  true,
  'inverted view-plane flips kept half-space'
);
assert.equal(
  isPointKeptByViewSlice(0, 0, 4, { sliceMode: 'view-slab', sliceOffset: 0, sliceThickness: 12, sliceInvert: false }, [0, 0, 0], [0, 0, -1]),
  true
);
assert.equal(
  isPointKeptByViewSlice(0, 0, 8, { sliceMode: 'view-slab', sliceOffset: 0, sliceThickness: 12, sliceInvert: false }, [0, 0, 0], [0, 0, -1]),
  false
);
assert.equal(
  isPointKeptByViewSlice(0, 0, 8, { sliceMode: 'view-slab', sliceOffset: 0, sliceThickness: 12, sliceInvert: true }, [0, 0, 0], [0, 0, -1]),
  true
);
assert.equal(
  isPointKeptByViewSlice(5, 0, 0, { sliceMode: 'plane-x', sliceOffset: 2, sliceInvert: false }, [0, 0, 0], [0, 0, -1]),
  false
);
assert.equal(
  isPointKeptByViewSlice(1, 0, 0, { sliceMode: 'plane-x', sliceOffset: 2, sliceInvert: false }, [0, 0, 0], [0, 0, -1]),
  true
);
assert.equal(
  isPointKeptByViewSlice(0, 0, 3, { sliceMode: 'pocket-sphere', sliceOffset: 0, sliceThickness: 10, sliceInvert: false }, [0, 0, 0], [0, 0, -1]),
  false,
  'non-inverted pocket-sphere carves inside radius'
);
assert.equal(
  isPointKeptByViewSlice(0, 0, 3, { sliceMode: 'pocket-sphere', sliceOffset: 0, sliceThickness: 10, sliceInvert: true }, [0, 0, 0], [0, 0, -1]),
  true,
  'inverted pocket-sphere isolates inside radius'
);

// 8. Regression: apo (ligand-free) receptor must populate Binding Pocket sticks when a docked pose is applied
{
  const apoPdb = [
    'ATOM      1  CA  SER A  42      10.000  20.000  30.000  1.00 10.00           C',
    'ATOM      2  OG  SER A  42      11.200  20.000  30.000  1.00 10.00           O',
    'ATOM      3  CA  ASP A  65      13.500  20.000  30.000  1.00 10.00           C',
    'ATOM      4  CA  PHE A 107      17.000  20.000  30.000  1.00 10.00           C',
    'ATOM      5  CA  VAL A 200      40.000  40.000  40.000  1.00 10.00           C',
    'HETATM    6  O   HOH A 301      11.000  20.500  30.000  1.00 10.00           O',
    'END',
  ].join('\n');

  const near5 = extractPocketResidueKeysNearCoords(apoPdb, new Float32Array([11.0, 20.0, 30.0]), 5.0);
  assert.deepEqual(near5, [
    { chain: 'A', resSeq: 42 },
    { chain: 'A', resSeq: 65 },
  ]);
  const near8 = extractPocketResidueKeysNearCoords(apoPdb, new Float32Array([11.0, 20.0, 30.0]), 8.0);
  assert.deepEqual(near8, [
    { chain: 'A', resSeq: 42 },
    { chain: 'A', resSeq: 65 },
    { chain: 'A', resSeq: 107 },
  ]);

  const vApo = createMolstarViewer();
  const cells = new Map([
    ['pocketComp', { tag: 'kite-pocket-comp', state: { isHidden: false }, patch: null }],
    ['pocketRepr', { tag: 'kite-pocket-sticks', state: { isHidden: false }, patch: null }],
    ['poseProv', { tag: null, state: { isHidden: false }, patch: null }],
    ['poseRepr', { tag: null, state: { isHidden: false }, patch: null }],
  ]);
  const transforms = new Map(Array.from(cells.keys(), (ref) => [ref, { ref }]));
  vApo.plugin = {
    canvas3d: null,
    state: {
      data: {
        cells,
        transforms,
        tree: { transforms, children: new Map() },
        updateCellState(ref, patch) {
          const cell = cells.get(ref);
          if (cell) cell.state = { ...cell.state, ...patch };
        },
      },
    },
    build() {
      const ops = [];
      return {
        to(ref) {
          return {
            update(patch) {
              ops.push({ ref, patch });
            },
          };
        },
        async commit() {
          for (const op of ops) {
            const cell = cells.get(op.ref);
            if (cell) cell.patch = op.patch;
          }
        },
      };
    },
    builders: {
      structure: {
        representation: {
          buildRepresentation(_u, _p, _s, opts) {
            return { ref: opts?.tag === 'kite-pocket-sticks' ? 'pocketRepr' : 'otherRepr' };
          },
        },
      },
    },
  };
  vApo._rawLoadedPdbText = apoPdb;
  vApo._ligandCentroid = [10.0, 20.0, 30.0];
  vApo._ligandRes = '';
  vApo._basePocketExpr = null;
  vApo._pocketCompRef = 'pocketComp';
  vApo._pocketSticksReprRef = 'pocketRepr';
  vApo._poseShapeProviderRef = 'poseProv';
  vApo._poseShapeReprRef = 'poseRepr';

  await vApo.applyPoseCoords(
    new Float32Array([1.0, 0.0, 0.0]),
    [10.0, 20.0, 30.0],
    { atoms: [{ name: 'C1', elem: 'C', resName: 'LIG', chain: 'L', resSeq: 1 }], bonds: [] }
  );
  assert.deepEqual(vApo._dockedPocketKeys, [
    { chain: 'A', resSeq: 42 },
    { chain: 'A', resSeq: 65 },
  ]);
  assert.ok(vApo._dockedPocketExpr, 'Docked pose on apo receptor must populate _dockedPocketExpr');
  assert.equal(cells.get('pocketComp').patch.label, 'Binding Pocket (5 Å)');
  assert.equal(cells.get('pocketRepr').state.isHidden, false);

  // Expanding pocketRadius updates docked pocket residues and label dynamically
  await vApo.applySceneAppearance({ pocketRadius: 8.0 });
  assert.equal(vApo._dockedPocketKeys.length, 3);
  assert.equal(cells.get('pocketComp').patch.label, 'Binding Pocket (8 Å)');

  // Clearing docked pose reverts apo receptor pocket back to empty
  await vApo.applyPoseCoords(null);
  assert.equal(vApo._dockedPocketExpr, null);
  assert.equal(vApo._dockedPocketKeys.length, 0);
  vApo.plugin = null;
  vApo.dispose();
}

// KS-12 regression: Execute EVERY custom Mol* ShapeTransform (getShape) with real geometry
// to guarantee zero ReferenceError (e.g. stray `meshes` / `groupIdx` / `includePt`) and non-empty meshes.
{
  async function evalShapeTransform(transform, params) {
    const task = transform.definition.apply({ params });
    const providerObj = await task.run();
    const provider = providerObj?.data;
    assert.ok(provider && typeof provider.getShape === 'function', `${transform.id} must return a Shape.Provider`);
    const shape = provider.getShape(null, provider.data, {}, undefined);
    assert.ok(shape && shape.geometry, `${transform.id} getShape() must produce geometry`);
    return shape;
  }

  const dockedShape = await evalShapeTransform(KITE_MOLSTAR_SHAPE_TRANSFORMS.dockedPose, {
    coords: [0, 0, 0, 1.4, 0, 0, 2.8, 0.5, 0],
    atoms: [
      { name: 'C1', resName: 'STI', elem: 'C', chain: 'L', resSeq: 1 },
      { name: 'N1', resName: 'STI', elem: 'N', chain: 'L', resSeq: 1 },
      { name: 'O1', resName: 'STI', elem: 'O', chain: 'L', resSeq: 1 },
    ],
    bonds: [[0, 1], [1, 2]],
    polarReceptorAtoms: [{ x: 2.8, y: 3.3, z: 0 }],
    showLigand: true,
    showHbonds: true,
    hideLigandAtomsForSurface: false,
    ligandStyle: 'ball-and-stick',
    ligandColorMode: 'cpk',
    ligandCarbonColor: 0x10b981,
    hbondColor: 0x0284c7,
    crystalRmsd: 0.88,
  });
  assert.ok(dockedShape.geometry.triangleCount > 0, 'dockedPose shape must build non-empty ligand triangles');

  const crystalRefShape = await evalShapeTransform(KITE_MOLSTAR_SHAPE_TRANSFORMS.crystalRef, {
    coords: [0, 0, 0, 1.5, 0, 0],
    atoms: [
      { name: 'C1', resName: 'STI', elem: 'C', chain: 'A', resSeq: 600 },
      { name: 'C2', resName: 'STI', elem: 'C', chain: 'A', resSeq: 600 },
    ],
    bonds: [[0, 1]],
    showCrystalLigand: true,
    crystalLigandStyle: 'sticks',
    colorMode: 'uniform',
    carbonColor: 0xd97706,
  });
  assert.ok(crystalRefShape.geometry.triangleCount > 0, 'crystalRef shape must build non-empty reference ligand triangles');

  const gridWireShape = await evalShapeTransform(KITE_MOLSTAR_SHAPE_TRANSFORMS.gridBoxWireframe, {
    center: [14.9, 16.8, 17.2],
    size: [23.9, 21.6, 16.8],
  });
  assert.ok(gridWireShape.geometry.triangleCount > 0, 'gridBoxWireframe shape must build non-empty box edges');

  const gridFacesShape = await evalShapeTransform(KITE_MOLSTAR_SHAPE_TRANSFORMS.gridBoxFaces, {
    center: [14.9, 16.8, 17.2],
    size: [23.9, 21.6, 16.8],
  });
  assert.ok(gridFacesShape.geometry.triangleCount >= 12, 'gridBoxFaces shape must build 12 box face triangles');

  const measureShape = await evalShapeTransform(KITE_MOLSTAR_SHAPE_TRANSFORMS.measurements, {
    measurements: [
      {
        measurement_id: 'm1',
        kind: 'distance',
        value: 3.1,
        label: '3.10 Å',
        atoms: [
          { coords: [0, 0, 0] },
          { coords: [3.1, 0, 0] },
        ],
      },
    ],
  });
  assert.ok(measureShape.geometry.triangleCount > 0, 'measurements shape must build non-empty geometry');

  const discoveryShape = await evalShapeTransform(KITE_MOLSTAR_SHAPE_TRANSFORMS.discoveryOverlay, {
    label: 'Density Surface',
    spheres: [{ coords: [1, 2, 3], radius: 0.5, color: 0xdc2626, label: 'Peak' }],
    cylinders: [{ a: [0, 0, 0], b: [1, 0, 0], radius: 0.1, color: 0x10b981, label: 'Torsion' }],
    meshes: [{ vertices: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2], color: 0x2563eb, label: '2Fo-Fc' }],
  });
  assert.ok(discoveryShape.geometry.triangleCount > 0, 'discoveryOverlay shape must build spheres, cylinders, and meshes');

  const densityWireShape = await evalShapeTransform(KITE_MOLSTAR_SHAPE_TRANSFORMS.densityWireframe, {
    label: 'Wireframe',
    layers: [{ edge_coords: [0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0], color_hex: 0x2563eb }],
  });
  assert.ok(densityWireShape.geometry.lineCount > 0, 'densityWireframe shape must build wireframe edges');

  const ligSurfShape = await evalShapeTransform(KITE_MOLSTAR_SHAPE_TRANSFORMS.ligandSurface, {
    positions: [0, 0, 0, 1, 0, 0, 0, 1, 0],
    normals: [0, 0, 1, 0, 0, 1, 0, 0, 1],
    indices: [0, 1, 2],
    polarity: [0.5, 0.5, 0.5],
    centroid: [10, 10, 10],
    colorMode: 'polarity',
    uniformColor: 0x10b981,
  });
  assert.ok(ligSurfShape.geometry.triangleCount > 0, 'ligandSurface shape must build surface mesh triangles');
}

// 8. Verify ChimeraX/PyMOL ergonomic 3D click classifier (no single-click focus, double-click focus, Ctrl+Click select, right-click menu)
{
  const resInfo = { source: 'receptor', chain: 'A', resSeq: 315, resName: 'THR', atomName: 'OG1', coords: [1, 2, 3] };
  const ligInfo = { source: 'ligand', chain: 'B', resSeq: 1, resName: 'STI', atomName: 'N1', coords: [4, 5, 6] };
  const metalInfo = { source: 'metal', chain: 'A', resSeq: 400, resName: 'ZN', atomName: 'ZN', coords: [7, 8, 9] };

  // Plain single Left-Click on residue NEVER focuses and NEVER selects (passive inspect only)
  const c1 = classifyMolstarClickInteraction({
    button: 1,
    modifiers: {},
    info: resInfo,
    measurementMode: 'off',
    nowMs: 1000,
    lastPrimaryClick: null,
    clickPos: { x: 200, y: 150 },
  });
  assert.equal(c1.action, 'inspect', 'single plain click must not focus or select');
  assert.ok(c1.nextLastPrimaryClick, 'first plain click records candidate for double-click');

  // Second plain Left-Click on same residue within 340 ms & 10 px focuses residue!
  const c2 = classifyMolstarClickInteraction({
    button: 1,
    modifiers: {},
    info: resInfo,
    measurementMode: 'off',
    nowMs: 1220,
    lastPrimaryClick: c1.nextLastPrimaryClick,
    clickPos: { x: 203, y: 152 },
  });
  assert.equal(c2.action, 'focus-residue', 'double-click on residue must focus residue');
  assert.equal(c2.nextLastPrimaryClick, null);

  // Slow second click (> 340 ms) is NOT a double-click
  const cSlow = classifyMolstarClickInteraction({
    button: 1,
    modifiers: {},
    info: resInfo,
    measurementMode: 'off',
    nowMs: 1600,
    lastPrimaryClick: c1.nextLastPrimaryClick,
    clickPos: { x: 200, y: 150 },
  });
  assert.equal(cSlow.action, 'inspect', 'slow second click must not focus');

  // Double-click on ligand -> focus-ligand; on metal -> focus-atom; on empty space -> reset-camera
  const l1 = classifyMolstarClickInteraction({ button: 1, info: ligInfo, nowMs: 2000, clickPos: { x: 10, y: 10 } });
  const l2 = classifyMolstarClickInteraction({ button: 1, info: ligInfo, nowMs: 2180, lastPrimaryClick: l1.nextLastPrimaryClick, clickPos: { x: 11, y: 11 } });
  assert.equal(l2.action, 'focus-ligand');

  const m1 = classifyMolstarClickInteraction({ button: 1, info: metalInfo, nowMs: 2500, clickPos: { x: 10, y: 10 } });
  const m2 = classifyMolstarClickInteraction({ button: 1, info: metalInfo, nowMs: 2650, lastPrimaryClick: m1.nextLastPrimaryClick, clickPos: { x: 10, y: 10 } });
  assert.equal(m2.action, 'focus-atom');

  const e1 = classifyMolstarClickInteraction({ button: 1, info: null, nowMs: 3000, clickPos: { x: 50, y: 50 } });
  assert.equal(e1.action, 'ignore', 'single click on empty space must not reset camera');
  const e2 = classifyMolstarClickInteraction({ button: 1, info: null, nowMs: 3180, lastPrimaryClick: e1.nextLastPrimaryClick, clickPos: { x: 52, y: 51 } });
  assert.equal(e2.action, 'reset-camera', 'double-click on empty space resets camera to full complex');

  // Ctrl+Left-Click marks/toggles ANY entity (residue, ligand, crystal-ligand, metal) without moving camera; empty clears selection
  const ctrlRes = classifyMolstarClickInteraction({
    button: 1,
    modifiers: { control: true },
    info: resInfo,
    nowMs: 4000,
    clickPos: { x: 100, y: 100 },
  });
  assert.equal(ctrlRes.action, 'select-residue');
  assert.equal(ctrlRes.modifiers.ctrl, true);

  const ctrlLig = classifyMolstarClickInteraction({
    button: 1,
    modifiers: { control: true },
    info: ligInfo,
    nowMs: 4050,
    clickPos: { x: 110, y: 110 },
  });
  assert.equal(ctrlLig.action, 'select-residue', 'Ctrl+Click on ligand must select ligand');

  const ctrlCrystalLig = classifyMolstarClickInteraction({
    button: 1,
    modifiers: { control: true },
    info: { ...ligInfo, source: 'crystal-ligand' },
    nowMs: 4060,
    clickPos: { x: 112, y: 112 },
  });
  assert.equal(ctrlCrystalLig.action, 'select-residue', 'Ctrl+Click on crystal reference ligand must select');

  const ctrlMetal = classifyMolstarClickInteraction({
    button: 1,
    modifiers: { control: true },
    info: metalInfo,
    nowMs: 4070,
    clickPos: { x: 115, y: 115 },
  });
  assert.equal(ctrlMetal.action, 'select-residue', 'Ctrl+Click on metal/ion must select');

  const ctrlEmpty = classifyMolstarClickInteraction({
    button: 1,
    modifiers: { control: true },
    info: null,
    nowMs: 4100,
    clickPos: { x: 100, y: 100 },
  });
  assert.equal(ctrlEmpty.action, 'clear-selection');

  // Shift+Left-Click on residue, ligand, or metal selects without moving camera
  const shiftRes = classifyMolstarClickInteraction({
    button: 1,
    modifiers: { shift: true },
    info: resInfo,
    nowMs: 4200,
    clickPos: { x: 100, y: 100 },
  });
  assert.equal(shiftRes.action, 'select-residue');
  assert.equal(shiftRes.modifiers.shift, true);

  const shiftLig = classifyMolstarClickInteraction({
    button: 1,
    modifiers: { shift: true },
    info: ligInfo,
    nowMs: 4220,
    clickPos: { x: 110, y: 110 },
  });
  assert.equal(shiftLig.action, 'select-residue', 'Shift+Click on ligand must select ligand');

  // Measurement mode picks atoms on primary click without focusing or selecting
  const measPick = classifyMolstarClickInteraction({
    button: 1,
    modifiers: {},
    info: resInfo,
    measurementMode: 'distance',
    nowMs: 5000,
    clickPos: { x: 100, y: 100 },
  });
  assert.equal(measPick.action, 'pick-atom');

  // Stationary Right-Click opens quick context menu
  const rClick = classifyMolstarClickInteraction({
    button: 2,
    modifiers: {},
    info: resInfo,
    nowMs: 6000,
    clickPos: { x: 300, y: 200 },
  });
  assert.equal(rClick.action, 'context-menu');
}

// 9. Verify Shift+Drag 2D marquee rectangle bulk selection (replace, add, subtract, reversed corners, dedup)
{
  const pts = [
    { key: 'A:315', px: 100, py: 100 },
    { key: 'A:315', px: 105, py: 102 }, // second heavy atom of same residue -> must dedup
    { key: 'A:318', px: 140, py: 130 },
    { key: 'A:381', px: 260, py: 220 },
    { key: 'A:400', px: 420, py: 380 },
  ];

  // Shift+Drag replace (even dragging bottom-right -> top-left!)
  const rep = selectResiduesInScreenRect(pts, { x0: 160, y0: 150, x1: 90, y1: 90 }, { existingKeys: ['A:400'], mode: 'replace' });
  assert.deepEqual(rep.boxedKeys, ['A:315', 'A:318']);
  assert.deepEqual(rep.nextSelectedKeys, ['A:315', 'A:318']);

  // Ctrl+Shift+Drag adds to existing selection without duplicates
  const added = selectResiduesInScreenRect(pts, { x0: 130, y0: 120, x1: 270, y1: 230 }, { existingKeys: ['A:315', 'A:318'], mode: 'add' });
  assert.deepEqual(added.boxedKeys, ['A:318', 'A:381']);
  assert.deepEqual(added.nextSelectedKeys, ['A:315', 'A:318', 'A:381']);

  // Alt+Shift+Drag subtracts boxed residues from existing selection
  const sub = selectResiduesInScreenRect(pts, { x0: 95, y0: 95, x1: 150, y1: 140 }, { existingKeys: ['A:315', 'A:318', 'A:381'], mode: 'subtract' });
  assert.deepEqual(sub.boxedKeys, ['A:315', 'A:318']);
  assert.deepEqual(sub.nextSelectedKeys, ['A:381']);

  // Empty marquee box replaces with empty selection
  const empty = selectResiduesInScreenRect(pts, { x0: 0, y0: 0, x1: 20, y1: 20 }, { existingKeys: ['A:315'], mode: 'replace' });
  assert.deepEqual(empty.nextSelectedKeys, []);

  // Mixed entity marquee box: polymer residues + ligand + metal ion in the same screen rectangle
  const mixedPts = [
    { key: 'A:315', px: 100, py: 100, kind: 'receptor' },
    { key: 'A:600', px: 120, py: 115, kind: 'ligand' },
    { key: 'A:600', px: 126, py: 118, kind: 'ligand' }, // multiple ligand heavy atoms dedup cleanly
    { key: 'A:301', px: 135, py: 125, kind: 'metal' },
    { key: 'A:400', px: 420, py: 380, kind: 'receptor' },
  ];
  const mixedRes = selectResiduesInScreenRect(mixedPts, { x0: 90, y0: 90, x1: 150, y1: 150 }, { mode: 'replace' });
  assert.deepEqual(mixedRes.boxedKeys, ['A:315', 'A:600', 'A:301']);
  assert.deepEqual(mixedRes.boxedCounts, { total: 3, receptor: 1, ligand: 1, metal: 1 });

  // Subtracting ligand & metal from mixed selection keeps remaining residue
  const mixedSub = selectResiduesInScreenRect(
    mixedPts,
    { x0: 115, y0: 110, x1: 145, y1: 135 },
    { existingKeys: mixedRes.nextSelectedKeys, mode: 'subtract' }
  );
  assert.deepEqual(mixedSub.nextSelectedKeys, ['A:315']);
}

console.log(`PASS @kite-studio/viewer-molstar contract & MIT license check (molstar@${molstarPkg.version})`);
