// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {
  computeMeasurement3DGeometry,
  computeLeaderSegment,
  buildStudioOverlayLayout,
  drawStudioOverlayToCanvas2D,
} from '../src/overlayLabels.js';

// 1. Distance 3D vector geometry
const distGeom = computeMeasurement3DGeometry({
  measurement_id: 'dist_1',
  kind: 'distance',
  label: '2.85 Å',
  atoms: [{ coords: [0, 0, 0] }, { coords: [2.85, 0, 0] }],
});
assert.equal(distGeom.kind, 'distance');
assert.equal(distGeom.lines.length, 1);
assert.equal(distGeom.lines[0].dashed, true);
assert.deepEqual(distGeom.labelAnchor, [1.425, 0, 0]);

// 2. Angle 3D vector geometry + arc
const angGeom = computeMeasurement3DGeometry(
  {
    measurement_id: 'ang_1',
    kind: 'angle',
    label: '90.0°',
    atoms: [{ coords: [2, 0, 0] }, { coords: [0, 0, 0] }, { coords: [0, 2, 0] }],
  },
  10
);
assert.equal(angGeom.kind, 'angle');
assert.equal(angGeom.lines.length, 2);
assert.equal(angGeom.arc.length, 11);
assert.ok(angGeom.labelAnchor[0] > 0.3 && angGeom.labelAnchor[1] > 0.3);

// 3. Dihedral 4-point 3D torsion geometry + heavy central axis + torsion arc
const dihGeom = computeMeasurement3DGeometry(
  {
    measurement_id: 'dih_1',
    kind: 'dihedral',
    label: '+90.0°',
    atoms: [
      { coords: [0, 1, 1] },
      { coords: [0, 0, 1] },
      { coords: [0, 0, 0] },
      { coords: [1, 0, 0] },
    ],
  },
  12
);
assert.equal(dihGeom.kind, 'dihedral');
assert.equal(dihGeom.atoms.length, 4);
assert.equal(dihGeom.lines.length, 3);
assert.ok(dihGeom.lines[1].weight > dihGeom.lines[0].weight, 'central torsion bond B-C should be heavier');
assert.equal(dihGeom.arc.length, 13);
// Midpoint of B-C is (0, 0, 0.5); arc points should lie in z = 0.5 plane
for (const pt of dihGeom.arc) {
  assert.ok(Math.abs(pt[2] - 0.5) < 1e-6);
}

// 4. Leader line clips cleanly at label box border
const leader = computeLeaderSegment(100, 100, 200, 100, 40, 20, 2);
assert.ok(leader);
assert.equal(leader.x1, 100);
assert.equal(leader.y1, 100);
assert.ok(leader.x2 > 170 && leader.x2 < 185, `expected leader to terminate near box edge, got ${leader.x2}`);
assert.equal(computeLeaderSegment(100, 100, 104, 102, 40, 20, 2), null);

// 5. WYSIWYG collision resolution + custom dragged offsets scaling for high-res PNG export
const projectLinear = ([x, y]) => ({ x: 400 + x * 40, y: 300 - y * 40 });
const layout1x = buildStudioOverlayLayout({
  residueLabels: [
    { key: 'A:318', text: 'Met318', coords: [0, 0, 0] },
    { key: 'A:319', text: 'Thr319', coords: [0.05, 0, 0] },
  ],
  measurements: [
    {
      measurement_id: 'dist_hb',
      kind: 'distance',
      value: 2.85,
      label: '2.85 Å',
      atoms: [{ coords: [0, 0, 0] }, { coords: [2.85, 0, 0] }],
    },
    {
      measurement_id: 'dih_chi',
      kind: 'dihedral',
      value: -62.4,
      label: '-62.4°',
      atoms: [
        { coords: [-2, 1, 1] },
        { coords: [-2, 0, 1] },
        { coords: [-2, 0, 0] },
        { coords: [-1, 0, 0] },
      ],
    },
  ],
  projectCoord: projectLinear,
  width: 800,
  height: 600,
  fontSize: 12,
  style: 'halo',
  labelOffsets: { 'A:318': [45, -38] },
  dpr: 1,
});

assert.equal(layout1x.measurementVectors.length, 2);
assert.equal(layout1x.measurementItems.length, 2);
assert.equal(layout1x.residueItems.length, 2);

const met318 = layout1x.residueItems.find((r) => r.key === 'A:318');
const thr319 = layout1x.residueItems.find((r) => r.key === 'A:319');
assert.equal(met318.isCustomOffset, true);
assert.equal(met318.x, 445);
assert.equal(met318.y, 262);
assert.ok(met318.leader, 'dragged residue label should emit a crisp leader line');
assert.ok(
  Math.abs(met318.x - thr319.x) > 10 || Math.abs(met318.y - thr319.y) > 10,
  'auto-placed label should not collide with dragged label'
);

// 2x High-Res scaling preserves proportional custom offset
const layout2x = buildStudioOverlayLayout({
  residueLabels: [{ key: 'A:318', text: 'Met318', coords: [0, 0, 0] }],
  measurements: [],
  projectCoord: ([x, y]) => ({ x: 800 + x * 80, y: 600 - y * 80 }),
  width: 1600,
  height: 1200,
  fontSize: 12,
  style: 'pill',
  labelOffsets: { 'A:318': [45, -38] },
  dpr: 2,
  offsetScaleX: 2,
  offsetScaleY: 2,
});
assert.equal(layout2x.residueItems[0].x, 890);
assert.equal(layout2x.residueItems[0].y, 524);

// 6. Canvas2D publication renderer emits dashed lines, arcs, dots, leaders, and pills without errors
const calls = { setLineDash: 0, stroke: 0, fill: 0, fillText: [], strokeText: [], arc: 0 };
const mockCtx = {
  save() {},
  restore() {},
  beginPath() {},
  moveTo() {},
  lineTo() {},
  arc() { calls.arc += 1; },
  rect() {},
  roundRect() {},
  setLineDash(arr) { if (Array.isArray(arr) && arr.length) calls.setLineDash += 1; },
  stroke() { calls.stroke += 1; },
  fill() { calls.fill += 1; },
  fillText(t) { calls.fillText.push(t); },
  strokeText(t) { calls.strokeText.push(t); },
  measureText(t) { return { width: String(t).length * 7 }; },
};

drawStudioOverlayToCanvas2D(mockCtx, layout1x, { style: 'halo', fontSize: 12, textColor: '#16202e', dpr: 2 });
assert.ok(calls.setLineDash >= 1, 'distance measurement must use dashed strokes in Studio PNG export');
assert.ok(calls.arc >= 6, 'atom anchor dots and leader anchors must be drawn');
assert.ok(calls.fillText.includes('Met318'));
assert.ok(calls.fillText.includes('2.85 Å'));
assert.ok(calls.fillText.includes('-62.4°'));

console.log('[PASS] Studio overlay vector geometry, WYSIWYG layout, drag offsets, and Canvas2D export verified.');
