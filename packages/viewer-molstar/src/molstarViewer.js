import {
  CRYSTAL_LIGAND_STYLE_OPTIONS,
  LIGAND_STYLE_OPTIONS,
  MATERIAL_TEXTURE_DEFINITIONS,
  centeredToCrystalCoords,
  clampGridBox,
  computeLigandCentroidFromPdb,
  createDefaultSceneAppearance,
  createDefaultViewOptics,
  crystalToStudioCamera,
  evaluateFrontBackFogFactor,
  extractLigandAtomsFromPdb,
  extractRepresentationsFromAppearance,
  gridBoxBounds,
  mergeRepresentationsIntoAppearance,
  normalizeResidueKey,
  normalizeResidueOverrides,
  normalizeSceneAppearance,
  normalizeViewOptics,
  parsedComplexToPdbText,
  parseResidueKey,
  resolveCartoonQualitySpec,
  resolveSurfaceQualitySpec,
  sampleLigandPolarityRgb,
  studioToCrystalCamera,
} from '@kite-studio/scene';

import { OrderedSet } from 'molstar/lib/mol-data/int.js';
import { Lines } from 'molstar/lib/mol-geo/geometry/lines/lines.js';
import { LinesBuilder } from 'molstar/lib/mol-geo/geometry/lines/lines-builder.js';
import { Mesh } from 'molstar/lib/mol-geo/geometry/mesh/mesh.js';
import { MeshBuilder } from 'molstar/lib/mol-geo/geometry/mesh/mesh-builder.js';
import { addSimpleCylinder, addFixedCountDashedCylinder } from 'molstar/lib/mol-geo/geometry/mesh/builder/cylinder.js';
import { addSphere } from 'molstar/lib/mol-geo/geometry/mesh/builder/sphere.js';
import { BoxCage } from 'molstar/lib/mol-geo/primitive/box.js';
import { Sphere3D } from 'molstar/lib/mol-math/geometry.js';
import { Mat4, Vec3, Vec4 } from 'molstar/lib/mol-math/linear-algebra.js';
import { EmptyLoci } from 'molstar/lib/mol-model/loci.js';
import { Shape, ShapeGroup } from 'molstar/lib/mol-model/shape.js';
import { Bond, Model, StructureElement, StructureProperties, StructureSelection, Time, Unit } from 'molstar/lib/mol-model/structure.js';
import { ModelSecondaryStructure } from 'molstar/lib/mol-model-formats/structure/property/secondary-structure.js';
import { InteractionsRepresentationProvider } from 'molstar/lib/mol-model-props/computed/representations/interactions.js';
import { SecondaryStructureProvider } from 'molstar/lib/mol-model-props/computed/secondary-structure.js';
import { InteractionTypeColorThemeProvider } from 'molstar/lib/mol-model-props/computed/themes/interaction-type.js';
import { presetStaticComponent } from 'molstar/lib/mol-plugin-state/builder/structure/representation-preset.js';
import { StructureSelectionQueries, StructureSelectionQuery } from 'molstar/lib/mol-plugin-state/helpers/structure-selection-query.js';
import { PluginStateObject as SO, PluginStateTransform } from 'molstar/lib/mol-plugin-state/objects.js';
import { StateTransforms } from 'molstar/lib/mol-plugin-state/transforms.js';
import { PluginBehaviors } from 'molstar/lib/mol-plugin/behavior.js';
import { setSubtreeVisibility } from 'molstar/lib/mol-plugin/behavior/static/state.js';
import { PluginCommands } from 'molstar/lib/mol-plugin/commands.js';
import { PluginContext } from 'molstar/lib/mol-plugin/context.js';
import { DefaultPluginSpec, PluginSpec } from 'molstar/lib/mol-plugin/spec.js';
import { MolScriptBuilder as MS } from 'molstar/lib/mol-script/language/builder.js';
import { Script } from 'molstar/lib/mol-script/script.js';
import { StateObjectRef, StateTransform, StateTransformer } from 'molstar/lib/mol-state/index.js';
import { Task } from 'molstar/lib/mol-task/index.js';
import { UUID } from 'molstar/lib/mol-util/index.js';
import { Color } from 'molstar/lib/mol-util/color/index.js';
import { Binding } from 'molstar/lib/mol-util/binding.js';
import { ButtonsType } from 'molstar/lib/mol-util/input/input-observer.js';
import { Material } from 'molstar/lib/mol-util/material.js';
import { now } from 'molstar/lib/mol-util/now.js';
import { ParamDefinition as PD } from 'molstar/lib/mol-util/param-definition.js';

// Scientific light-mode #f8fafc background & ChimeraX-inspired chain / CPK palettes
export const MOLSTAR_LIGHT_BG_HEX = 0xf8fafc;
export const CRYSTAL_REFERENCE_HEX = '#d97706';
export const REDOCKED_POSE_HEX = '#10b981';

export const CHAIN_PALETTE_COLORS = [
  Color(0x0f766e), // Chain A: ChimeraX slate-teal
  Color(0xc28e5c), // Chain B: warm sand
  Color(0x2563eb), // Chain C: cobalt blue
  Color(0x65a30d), // Chain D: olive sage
  Color(0x7c3aed), // Chain E: violet
  Color(0xdb2777), // Chain F: rose
];

const POSE_ELEMENT_COLORS = {
  C: Color(0xd97706),  // warm amber-gold carbon
  N: Color(0x2563eb),  // royal nitrogen blue
  O: Color(0xdc2626),  // crimson oxygen red
  S: Color(0xeab308),  // sulfur yellow-gold
  P: Color(0xea580c),  // phosphorus orange
  F: Color(0x16a34a),  // fluorine emerald
  CL: Color(0x0d9488), // chlorine teal
  BR: Color(0x991b1b), // bromine maroon
  I: Color(0x7e22ce),  // iodine purple
  HBOND: Color(0x0284c7), // cyan H-bond dash
};

const VDW_RADII = {
  C: 1.70, N: 1.55, O: 1.52, F: 1.47, P: 1.80, S: 1.80, CL: 1.75, BR: 1.85, I: 1.98,
};

const COV_RADII = {
  C: 0.76, N: 0.71, O: 0.66, F: 0.57, P: 1.07, S: 1.05, CL: 1.02, BR: 1.20, I: 1.39,
};

const SCIENTIFIC_MATERIAL = Material({ roughness: 0.28, metalness: 0.04 });
const SURFACE_MATERIAL = Material({ roughness: 0.42, metalness: 0.0 });
const LIGAND_POLARITY_COLORS = Array.from({ length: 64 }, (_, i) => {
  const [r, g, b] = sampleLigandPolarityRgb(i / 63);
  return Color.fromRgb(r, g, b);
});

const MEASUREMENT_DISTANCE_COLOR = Color(0x6d28d9);
const MEASUREMENT_ANGLE_COLOR = Color(0x0f766e);
const MEASUREMENT_DIHEDRAL_COLOR = Color(0xd97706);
const MEASUREMENT_PENDING_COLOR = Color(0x0284c7);
const METAL_RESIDUES = new Set(['ZN', 'MG', 'FE', 'CU', 'CA', 'MN', 'CO', 'NI', 'CD', 'FE2', 'CU1', '3CO', '3NI']);
const WATER_RESIDUES = new Set(['HOH', 'WAT', 'DOD']);

const PLDDT_NO_SCORE_COLOR = Color(0xaaaaaa);
const PLDDT_VERY_LOW_COLOR = Color(0xff7d45);
const PLDDT_LOW_COLOR = Color(0xffdb13);
const PLDDT_CONFIDENT_COLOR = Color(0x65cbf3);
const PLDDT_VERY_HIGH_COLOR = Color(0x0053d6);

function colorFromPlddtScore(score) {
  if (!Number.isFinite(score) || score < 0) return PLDDT_NO_SCORE_COLOR;
  if (score < 50) return PLDDT_VERY_LOW_COLOR;
  if (score < 70) return PLDDT_LOW_COLOR;
  if (score < 90) return PLDDT_CONFIDENT_COLOR;
  return PLDDT_VERY_HIGH_COLOR;
}

const KitePlddtColorThemeProvider = {
  name: 'kite-plddt',
  label: 'AlphaFold pLDDT Confidence',
  category: 'Validation',
  factory: (_ctx, props) => {
    const getUnitScore = (unit, element) => {
      if (!Unit.isAtomic(unit)) return -1;
      const bCol = unit.model.atomicConformation?.B_iso_or_equiv;
      return bCol && bCol.isDefined ? bCol.value(element) : -1;
    };
    return {
      factory: KitePlddtColorThemeProvider.factory,
      granularity: 'group',
      preferSmoothing: false,
      color: (location) => {
        if (StructureElement.Location.is(location)) {
          return colorFromPlddtScore(getUnitScore(location.unit, location.element));
        }
        if (Bond.isLocation(location)) {
          return colorFromPlddtScore(getUnitScore(location.aUnit, location.aUnit.elements[location.aIndex]));
        }
        return PLDDT_NO_SCORE_COLOR;
      },
      props,
      description: 'AlphaFold 4-band pLDDT confidence coloring from B-factor/pLDDT values.',
    };
  },
  getParams: () => ({}),
  defaultValues: {},
  isApplicable: (ctx) => Boolean(ctx.structure),
};

function parseHexColorInt(hexStr, fallback = 0x64748b) {
  if (typeof hexStr === 'number' && Number.isFinite(hexStr)) {
    return hexStr >>> 0;
  }
  const s = String(hexStr || '').trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(s)) {
    return parseInt(s, 16);
  }
  return fallback;
}

function toMolstarComponentMaterial(compSpec, fallback = SCIENTIFIC_MATERIAL) {
  if (!compSpec || typeof compSpec !== 'object') return fallback;
  const matDef = MATERIAL_TEXTURE_DEFINITIONS[compSpec.material];
  const roughness = Number.isFinite(Number(compSpec.roughness))
    ? Math.min(1, Math.max(0, Number(compSpec.roughness)))
    : matDef?.molstar?.roughness ?? fallback.roughness;
  const metalness = Number.isFinite(Number(compSpec.metalness))
    ? Math.min(1, Math.max(0, Number(compSpec.metalness)))
    : matDef?.molstar?.metalness ?? fallback.metalness;
  const bumpiness = matDef?.molstar?.bumpiness ?? 0.0;
  return Material({ roughness, metalness, bumpiness });
}

function normalizeMeasurementCoords(raw) {
  if (!raw || (!Array.isArray(raw) && !ArrayBuffer.isView(raw)) || raw.length < 3) {
    return null;
  }
  const x = Number(raw[0]);
  const y = Number(raw[1]);
  const z = Number(raw[2]);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
    return null;
  }
  return [x, y, z];
}

function normalizeMeasurementsList(measurements) {
  if (!Array.isArray(measurements)) return [];
  const normalized = [];
  for (let i = 0; i < measurements.length; i++) {
    const m = measurements[i];
    if (!m || typeof m !== 'object') continue;
    const rawKind = String(m.kind ?? 'distance').trim().toLowerCase();
    const kind =
      rawKind === 'dihedral' ? 'dihedral' : rawKind === 'angle' ? 'angle' : 'distance';
    const rawAtoms = Array.isArray(m.atoms) ? m.atoms : [];
    const reqCount = kind === 'dihedral' ? 4 : kind === 'angle' ? 3 : 2;
    if (rawAtoms.length < reqCount) continue;
    const atoms = [];
    let valid = true;
    for (let k = 0; k < reqCount; k++) {
      const a = rawAtoms[k];
      const coords = normalizeMeasurementCoords(a?.coords);
      if (!coords) {
        valid = false;
        break;
      }
      atoms.push({
        label: String(a.label || ''),
        source: String(a.source || 'receptor'),
        chain: String(a.chain || 'A'),
        res_seq: Number(a.res_seq ?? a.resSeq ?? 0),
        res_name: String(a.res_name ?? a.resName ?? ''),
        atom_name: String(a.atom_name ?? a.atomName ?? ''),
        elem: String(a.elem || 'C'),
        coords,
      });
    }
    if (!valid) continue;
    const value = Number(m.value);
    const unit = String(m.unit || (kind === 'distance' ? 'Å' : '°'));
    const label = String(
      m.label ||
        (Number.isFinite(value)
          ? kind === 'dihedral'
            ? (Math.abs(value) < 0.05 ? '0.0°' : `${value > 0 ? '+' : ''}${value.toFixed(1)}°`)
            : kind === 'angle'
              ? `${value.toFixed(1)}°`
              : `${value.toFixed(2)} Å`
          : '')
    );
    normalized.push({
      measurement_id: String(m.measurement_id || m.id || `${kind}_${i + 1}`),
      kind,
      value: Number.isFinite(value) ? value : 0,
      unit,
      label,
      atoms,
    });
  }
  return normalized;
}

function computeDihedralArcPoints(pA, pB, pC, pD, segments = 12) {
  const b1 = Vec3.sub(Vec3(), pC, pB);
  const b1Len = Vec3.magnitude(b1);
  const mid = Vec3.scale(Vec3(), Vec3.add(Vec3(), pB, pC), 0.5);
  if (b1Len <= 1e-4) {
    return { points: [], labelPos: mid };
  }
  const b1u = Vec3.scale(Vec3(), b1, 1 / b1Len);
  const b0 = Vec3.sub(Vec3(), pA, pB);
  const b2 = Vec3.sub(Vec3(), pD, pC);
  const v = Vec3.scaleAndAdd(Vec3(), b0, b1u, -Vec3.dot(b0, b1u));
  const w = Vec3.scaleAndAdd(Vec3(), b2, b1u, -Vec3.dot(b2, b1u));
  const vLen = Vec3.magnitude(v);
  const wLen = Vec3.magnitude(w);
  if (vLen <= 1e-4 || wLen <= 1e-4) {
    return { points: [], labelPos: mid };
  }
  const uV = Vec3.scale(Vec3(), v, 1 / vLen);
  const uW = Vec3.scale(Vec3(), w, 1 / wLen);
  const ortho = Vec3.cross(Vec3(), b1u, uV);
  const phi = Math.atan2(Vec3.dot(ortho, uW), Vec3.dot(uV, uW));
  const arcRadius = Math.max(0.55, Math.min(1.25, 0.42 * b1Len));
  const points = [];
  if (Math.abs(phi) > 1e-3) {
    for (let k = 0; k <= segments; k++) {
      const ang = (k / segments) * phi;
      const dir = Vec3.add(
        Vec3(),
        Vec3.scale(Vec3(), uV, Math.cos(ang)),
        Vec3.scale(Vec3(), ortho, Math.sin(ang))
      );
      points.push(Vec3.scaleAndAdd(Vec3(), mid, dir, arcRadius));
    }
  }
  const halfAng = 0.5 * phi;
  const midDir = Vec3.add(
    Vec3(),
    Vec3.scale(Vec3(), uV, Math.cos(halfAng)),
    Vec3.scale(Vec3(), ortho, Math.sin(halfAng))
  );
  const labelPos = Vec3.scaleAndAdd(Vec3(), mid, midDir, arcRadius + 0.42);
  return { points, labelPos };
}

function computeAngleArcPoints(pA, pB, pC, segments = 12) {
  const vA = Vec3.sub(Vec3(), pA, pB);
  const vC = Vec3.sub(Vec3(), pC, pB);
  const lenA = Vec3.magnitude(vA);
  const lenC = Vec3.magnitude(vC);
  if (lenA <= 1e-4 || lenC <= 1e-4) {
    return { points: [], arcRadius: 0, labelPos: Vec3.clone(pB) };
  }
  const uA = Vec3.scale(Vec3(), vA, 1 / lenA);
  const uC = Vec3.scale(Vec3(), vC, 1 / lenC);
  const arcRadius = Math.min(1.8, 0.42 * Math.min(lenA, lenC));
  const dot = Math.max(-1, Math.min(1, Vec3.dot(uA, uC)));
  const theta = Math.acos(dot);
  const sinTheta = Math.sin(theta);

  const bis = Vec3.add(Vec3(), uA, uC);
  const bisLen = Vec3.magnitude(bis);
  let ortho = null;
  if (sinTheta <= 1e-4 || bisLen <= 1e-4) {
    const refAxis = Math.abs(uA[0]) < 0.9 ? Vec3.create(1, 0, 0) : Vec3.create(0, 1, 0);
    ortho = Vec3.normalize(Vec3(), Vec3.cross(Vec3(), uA, refAxis));
  }

  const points = [];
  if (arcRadius > 0.02 && theta > 1e-4) {
    for (let k = 0; k <= segments; k++) {
      const t = k / segments;
      const dir = Vec3();
      if (sinTheta > 1e-4) {
        const wA = Math.sin((1 - t) * theta) / sinTheta;
        const wC = Math.sin(t * theta) / sinTheta;
        Vec3.scaleAndAdd(dir, Vec3.scale(Vec3(), uA, wA), uC, wC);
        Vec3.normalize(dir, dir);
      } else {
        const ang = t * Math.PI;
        Vec3.scaleAndAdd(dir, Vec3.scale(Vec3(), uA, Math.cos(ang)), ortho, Math.sin(ang));
        Vec3.normalize(dir, dir);
      }
      const pt = Vec3();
      Vec3.scaleAndAdd(pt, pB, dir, arcRadius);
      points.push(pt);
    }
  }

  const labelOffset = Math.min(1.6, Math.max(0.55, 0.35 * Math.min(lenA, lenC)));
  const labelDir = bisLen > 1e-4 ? Vec3.scale(Vec3(), bis, 1 / bisLen) : (ortho || Vec3.create(0, 1, 0));
  const labelPos = Vec3.scaleAndAdd(Vec3(), pB, labelDir, labelOffset);

  return { points, arcRadius, labelPos };
}

/**
 * Custom Mol* Shape Provider for 3D distance (purple dashed) & angle (emerald arms + 12-segment arc) overlays.
 */
const KiteMeasurementsShapeTransform = PluginStateTransform.BuiltIn({
  name: 'kite-measurements-3d',
  display: { name: 'KITE Geometry Measurements', description: '3D distance, angle, and dihedral geometry overlays' },
  from: SO.Root,
  to: SO.Shape.Provider,
  params: {
    measurements: PD.Value([], { isHidden: true }),
    pendingAtoms: PD.Value([], { isHidden: true }),
  },
})({
  canAutoUpdate() {
    return true;
  },
  apply({ params }) {
    return Task.create('KITE Geometry Measurements', async () => {
      return new SO.Shape.Provider({
        label: 'Geometry Measurements',
        data: {
          measurements: params.measurements || [],
          pendingAtoms: params.pendingAtoms || [],
        },
        params: Mesh.Params,
        getShape: (_, data, __, prev) => {
          const items = Array.isArray(data.measurements) ? data.measurements : [];
          const pending = Array.isArray(data.pendingAtoms) ? data.pendingAtoms : [];
          const state = MeshBuilder.createState(512, 256, prev?.geometry);
          const groupColors = [];
          const groupLabels = [];

          let minX = Infinity;
          let minY = Infinity;
          let minZ = Infinity;
          let maxX = -Infinity;
          let maxY = -Infinity;
          let maxZ = -Infinity;

          const includePt = (p) => {
            if (p[0] < minX) minX = p[0];
            if (p[0] > maxX) maxX = p[0];
            if (p[1] < minY) minY = p[1];
            if (p[1] > maxY) maxY = p[1];
            if (p[2] < minZ) minZ = p[2];
            if (p[2] > maxZ) maxZ = p[2];
          };

          for (let i = 0; i < items.length; i++) {
            const m = items[i];
            const isDihedral = m.kind === 'dihedral';
            const isAngle = m.kind === 'angle';
            groupColors.push(
              isDihedral
                ? MEASUREMENT_DIHEDRAL_COLOR
                : isAngle
                  ? MEASUREMENT_ANGLE_COLOR
                  : MEASUREMENT_DISTANCE_COLOR
            );
            groupLabels.push(m.label || (isDihedral ? 'Dihedral' : isAngle ? 'Angle' : 'Distance'));
            state.currentGroup = i;

            if (!isAngle && !isDihedral && m.atoms?.length >= 2) {
              const pA = Vec3.create(...m.atoms[0].coords);
              const pB = Vec3.create(...m.atoms[1].coords);
              includePt(pA);
              includePt(pB);
              addSphere(state, pA, 0.24, 2);
              addSphere(state, pB, 0.24, 2);
              const dist = Vec3.distance(pA, pB);
              if (dist > 1e-4) {
                const segCount = Math.max(4, Math.min(24, Math.round(dist * 2.2) & ~1));
                addFixedCountDashedCylinder(state, pA, pB, 1.0, segCount, false, {
                  radiusTop: 0.08,
                  radiusBottom: 0.08,
                  radialSegments: 10,
                  topCap: true,
                  bottomCap: true,
                });
              }
            } else if (isAngle && m.atoms?.length >= 3) {
              const pA = Vec3.create(...m.atoms[0].coords);
              const pB = Vec3.create(...m.atoms[1].coords);
              const pC = Vec3.create(...m.atoms[2].coords);
              includePt(pA);
              includePt(pB);
              includePt(pC);
              addSphere(state, pA, 0.24, 2);
              addSphere(state, pB, 0.24, 2);
              addSphere(state, pC, 0.24, 2);

              const armProps = {
                radiusTop: 0.065,
                radiusBottom: 0.065,
                radialSegments: 10,
                topCap: true,
                bottomCap: true,
              };
              if (Vec3.distance(pA, pB) > 1e-4) {
                addSimpleCylinder(state, pB, pA, armProps);
              }
              if (Vec3.distance(pC, pB) > 1e-4) {
                addSimpleCylinder(state, pB, pC, armProps);
              }

              const { points } = computeAngleArcPoints(pA, pB, pC, 12);
              if (points.length >= 2) {
                const arcProps = {
                  radiusTop: 0.055,
                  radiusBottom: 0.055,
                  radialSegments: 8,
                  topCap: true,
                  bottomCap: true,
                };
                for (let k = 0; k < points.length - 1; k++) {
                  if (Vec3.distance(points[k], points[k + 1]) > 1e-5) {
                    addSimpleCylinder(state, points[k], points[k + 1], arcProps);
                  }
                }
              }
            } else if (isDihedral && m.atoms?.length >= 4) {
              const pA = Vec3.create(...m.atoms[0].coords);
              const pB = Vec3.create(...m.atoms[1].coords);
              const pC = Vec3.create(...m.atoms[2].coords);
              const pD = Vec3.create(...m.atoms[3].coords);
              includePt(pA);
              includePt(pB);
              includePt(pC);
              includePt(pD);
              addSphere(state, pA, 0.23, 2);
              addSphere(state, pB, 0.26, 2);
              addSphere(state, pC, 0.26, 2);
              addSphere(state, pD, 0.23, 2);

              const outerProps = {
                radiusTop: 0.06,
                radiusBottom: 0.06,
                radialSegments: 10,
                topCap: true,
                bottomCap: true,
              };
              const axisProps = {
                radiusTop: 0.095,
                radiusBottom: 0.095,
                radialSegments: 12,
                topCap: true,
                bottomCap: true,
              };
              if (Vec3.distance(pA, pB) > 1e-4) addSimpleCylinder(state, pA, pB, outerProps);
              if (Vec3.distance(pB, pC) > 1e-4) addSimpleCylinder(state, pB, pC, axisProps);
              if (Vec3.distance(pC, pD) > 1e-4) addSimpleCylinder(state, pC, pD, outerProps);

              const { points } = computeDihedralArcPoints(pA, pB, pC, pD, 12);
              if (points.length >= 2) {
                const arcProps = {
                  radiusTop: 0.055,
                  radiusBottom: 0.055,
                  radialSegments: 8,
                  topCap: true,
                  bottomCap: true,
                };
                for (let k = 0; k < points.length - 1; k++) {
                  if (Vec3.distance(points[k], points[k + 1]) > 1e-5) {
                    addSimpleCylinder(state, points[k], points[k + 1], arcProps);
                  }
                }
              }
            }
          }

          if (pending.length > 0) {
            const pendGroup = groupColors.length;
            groupColors.push(MEASUREMENT_PENDING_COLOR);
            groupLabels.push('Pending Pick');
            state.currentGroup = pendGroup;
            const pts = [];
            for (const atom of pending) {
              const coords = normalizeMeasurementCoords(atom?.coords_override ?? atom?.coords);
              if (!coords) continue;
              const p = Vec3.create(...coords);
              includePt(p);
              addSphere(state, p, 0.29, 2);
              pts.push(p);
            }
            for (let k = 0; k < pts.length - 1; k++) {
              const dist = Vec3.distance(pts[k], pts[k + 1]);
              if (dist > 1e-4) {
                const segCount = Math.max(4, Math.min(20, Math.round(dist * 2.0) & ~1));
                addFixedCountDashedCylinder(state, pts[k], pts[k + 1], 1.0, segCount, false, {
                  radiusTop: 0.065,
                  radiusBottom: 0.065,
                  radialSegments: 8,
                  topCap: true,
                  bottomCap: true,
                });
              }
            }
          }

          const mesh = MeshBuilder.getMesh(state);
          if (Number.isFinite(minX)) {
            const cx = (minX + maxX) * 0.5;
            const cy = (minY + maxY) * 0.5;
            const cz = (minZ + maxZ) * 0.5;
            const rad = Math.max(2.0, Math.hypot(maxX - minX, maxY - minY, maxZ - minZ) * 0.5 + 1.0);
            mesh.setBoundingSphere(Sphere3D.create(Vec3.create(cx, cy, cz), rad));
          } else {
            mesh.setBoundingSphere(Sphere3D.create(Vec3.create(0, 0, 0), 1.0));
          }

          return Shape.create(
            'Geometry Measurements',
            data,
            mesh,
            (groupId) => groupColors[groupId] || MEASUREMENT_DISTANCE_COLOR,
            () => 1,
            (groupId) => groupLabels[groupId] || 'Measurement'
          );
        },
        geometryUtils: Mesh.Utils,
      }, { label: 'Geometry Measurements' });
    });
  },
});

/**
 * Unified custom Mol* Shape Provider for discovery overlays:
 * - In-Silico Point Mutation side-chain atoms & crimson steric-clash dashes
 * - Cryptic & Allosteric Pocket Hunter cavity alpha-spheres
 * - 3D Dynamic Pharmacophore feature spheres
 */
const KiteDiscoveryOverlayShapeTransform = PluginStateTransform.BuiltIn({
  name: 'kite-discovery-overlay-3d',
  display: { name: 'KITE Discovery Overlay', description: '3D mutation clashes, pocket cavities, and pharmacophore spheres' },
  from: SO.Root,
  to: SO.Shape.Provider,
  params: {
    label: PD.Text('Discovery Overlay', { isHidden: true }),
    spheres: PD.Value([], { isHidden: true }),
    cylinders: PD.Value([], { isHidden: true }),
    meshes: PD.Value([], { isHidden: true }),
  },
})({
  canAutoUpdate() {
    return true;
  },
  apply({ params }) {
    return Task.create(params.label || 'KITE Discovery Overlay', async () => {
      return new SO.Shape.Provider({
        label: params.label || 'Discovery Overlay',
        data: {
          spheres: params.spheres || [],
          cylinders: params.cylinders || [],
          meshes: params.meshes || [],
        },
        params: Mesh.Params,
        getShape: (_, data, __, prev) => {
          const spheres = Array.isArray(data.spheres) ? data.spheres : [];
          const cylinders = Array.isArray(data.cylinders) ? data.cylinders : [];
          const meshes = Array.isArray(data.meshes) ? data.meshes : [];
          const state = MeshBuilder.createState(512, 256, prev?.geometry);
          const groupColors = [];
          const groupLabels = [];
          let minX = Infinity;
          let minY = Infinity;
          let minZ = Infinity;
          let maxX = -Infinity;
          let maxY = -Infinity;
          let maxZ = -Infinity;

          const includePt = (p, pad = 0.5) => {
            if (p[0] - pad < minX) minX = p[0] - pad;
            if (p[0] + pad > maxX) maxX = p[0] + pad;
            if (p[1] - pad < minY) minY = p[1] - pad;
            if (p[1] + pad > maxY) maxY = p[1] + pad;
            if (p[2] - pad < minZ) minZ = p[2] - pad;
            if (p[2] + pad > maxZ) maxZ = p[2] + pad;
          };

          let groupIdx = 0;
          for (const s of spheres) {
            if (!Array.isArray(s?.coords) || s.coords.length < 3) continue;
            const p = Vec3.create(Number(s.coords[0]), Number(s.coords[1]), Number(s.coords[2]));
            const radius = Math.max(0.12, Math.min(4.5, Number(s.radius ?? 0.45)));
            includePt(p, radius);
            groupColors.push(typeof s.color === 'number' ? Color(s.color) : Color(0x7c3aed));
            groupLabels.push(String(s.label || 'Feature'));
            state.currentGroup = groupIdx++;
            addSphere(state, p, radius, radius >= 0.8 ? 3 : 2);
          }

          for (const c of cylinders) {
            if (!Array.isArray(c?.a) || !Array.isArray(c?.b)) continue;
            const pA = Vec3.create(Number(c.a[0]), Number(c.a[1]), Number(c.a[2]));
            const pB = Vec3.create(Number(c.b[0]), Number(c.b[1]), Number(c.b[2]));
            const dist = Vec3.distance(pA, pB);
            if (dist <= 1e-4) continue;
            includePt(pA, 0.25);
            includePt(pB, 0.25);
            groupColors.push(typeof c.color === 'number' ? Color(c.color) : Color(0xdc2626));
            groupLabels.push(String(c.label || 'Contact'));
            state.currentGroup = groupIdx++;
            const rad = Math.max(0.04, Math.min(0.3, Number(c.radius ?? 0.085)));
            if (c.dashed) {
              const segCount = Math.max(4, Math.min(20, Math.round(dist * 3.0) & ~1));
              addFixedCountDashedCylinder(state, pA, pB, 1.0, segCount, false, {
                radiusTop: rad,
                radiusBottom: rad,
                radialSegments: 10,
                topCap: true,
                bottomCap: true,
              });
            } else {
              addSimpleCylinder(state, pA, pB, {
                radiusTop: rad,
                radiusBottom: rad,
                radialSegments: 10,
                topCap: true,
                bottomCap: true,
              });
            }
          }

          for (const m of meshes) {
            const verts = m?.vertices;
            const inds = m?.indices;
            if (!Array.isArray(verts) || !Array.isArray(inds) || inds.length < 3) continue;
            groupColors.push(typeof m.color === 'number' ? Color(m.color) : Color(0x2563eb));
            groupLabels.push(String(m.label || 'Density Isosurface'));
            state.currentGroup = groupIdx++;
            const vA = Vec3();
            const vB = Vec3();
            const vC = Vec3();
            for (let t = 0; t + 2 < inds.length; t += 3) {
              const ia = inds[t] * 3;
              const ib = inds[t + 1] * 3;
              const ic = inds[t + 2] * 3;
              if (ic + 2 >= verts.length || ib + 2 >= verts.length || ia + 2 >= verts.length) continue;
              Vec3.set(vA, verts[ia], verts[ia + 1], verts[ia + 2]);
              Vec3.set(vB, verts[ib], verts[ib + 1], verts[ib + 2]);
              Vec3.set(vC, verts[ic], verts[ic + 1], verts[ic + 2]);
              includePt(vA, 0.2);
              includePt(vB, 0.2);
              includePt(vC, 0.2);
              MeshBuilder.addTriangle(state, vA, vB, vC);
            }
          }

          const mesh = MeshBuilder.getMesh(state);
          if (Number.isFinite(minX)) {
            const cx = (minX + maxX) * 0.5;
            const cy = (minY + maxY) * 0.5;
            const cz = (minZ + maxZ) * 0.5;
            const rad = Math.max(2.0, Math.hypot(maxX - minX, maxY - minY, maxZ - minZ) * 0.5 + 1.0);
            mesh.setBoundingSphere(Sphere3D.create(Vec3.create(cx, cy, cz), rad));
          } else {
            mesh.setBoundingSphere(Sphere3D.create(Vec3.create(0, 0, 0), 1.0));
          }

          return Shape.create(
            params.label || 'Discovery Overlay',
            data,
            mesh,
            (gid) => groupColors[gid] || Color(0x7c3aed),
            () => 1,
            (gid) => groupLabels[gid] || 'Discovery Feature'
          );
        },
        geometryUtils: Mesh.Utils,
      }, { label: params.label || 'Discovery Overlay' });
    });
  },
});

/**
 * Custom Mol* Lines Shape Provider for crisp 60 FPS Coot/PyMOL crystallographic electron density
 * chicken-wire contours (`2Fo-Fc` blue, `+Fo-Fc` green, `-Fo-Fc` red).
 */
const KiteDensityWireframeShapeTransform = PluginStateTransform.BuiltIn({
  name: 'kite-density-wireframe-3d',
  display: { name: 'KITE Density Wireframe', description: 'X-Ray / Cryo-EM CCP4/MRC chicken-wire contours' },
  from: SO.Root,
  to: SO.Shape.Provider,
  params: {
    label: PD.Text('Electron Density Wireframe', { isHidden: true }),
    layers: PD.Value([], { isHidden: true }),
  },
})({
  canAutoUpdate() {
    return true;
  },
  apply({ params }) {
    return Task.create(params.label || 'KITE Density Wireframe', async () => {
      return new SO.Shape.Provider({
        label: params.label || 'Electron Density Wireframe',
        data: { layers: params.layers || [] },
        params: Lines.Params,
        getShape: (_, data, __, prev) => {
          const layers = Array.isArray(data.layers) ? data.layers : [];
          let totalEdges = 0;
          for (const l of layers) {
            if (Array.isArray(l?.edge_coords)) totalEdges += Math.floor(l.edge_coords.length / 6);
          }
          const builder = LinesBuilder.create(Math.max(128, totalEdges), 1024, prev?.geometry);
          const groupColors = [];
          const groupLabels = [];
          let minX = Infinity;
          let minY = Infinity;
          let minZ = Infinity;
          let maxX = -Infinity;
          let maxY = -Infinity;
          let maxZ = -Infinity;

          let gid = 0;
          for (const l of layers) {
            const edges = l?.edge_coords;
            if (!Array.isArray(edges) || edges.length < 6) continue;
            groupColors.push(typeof l.color_hex === 'number' ? Color(l.color_hex) : Color(0x2563eb));
            groupLabels.push(String(l.label || 'Density Contour'));
            for (let i = 0; i + 5 < edges.length; i += 6) {
              const x1 = edges[i];
              const y1 = edges[i + 1];
              const z1 = edges[i + 2];
              const x2 = edges[i + 3];
              const y2 = edges[i + 4];
              const z2 = edges[i + 5];
              if (x1 < minX) minX = x1;
              if (x1 > maxX) maxX = x1;
              if (y1 < minY) minY = y1;
              if (y1 > maxY) maxY = y1;
              if (z1 < minZ) minZ = z1;
              if (z1 > maxZ) maxZ = z1;
              builder.add(x1, y1, z1, x2, y2, z2, gid);
            }
            gid++;
          }

          const lines = builder.getLines();
          if (Number.isFinite(minX)) {
            const cx = (minX + maxX) * 0.5;
            const cy = (minY + maxY) * 0.5;
            const cz = (minZ + maxZ) * 0.5;
            const rad = Math.max(2.0, Math.hypot(maxX - minX, maxY - minY, maxZ - minZ) * 0.5 + 1.0);
            lines.setBoundingSphere(Sphere3D.create(Vec3.create(cx, cy, cz), rad));
          } else {
            lines.setBoundingSphere(Sphere3D.create(Vec3.create(0, 0, 0), 1.0));
          }

          return Shape.create(
            params.label || 'Electron Density Wireframe',
            data,
            lines,
            (idx) => groupColors[idx] || Color(0x2563eb),
            () => 1.35,
            (idx) => groupLabels[idx] || 'Density Contour'
          );
        },
        geometryUtils: Lines.Utils,
      }, { label: params.label || 'Electron Density Wireframe' });
    });
  },
});

/**
 * Custom Mol* Shape Provider for the PyRx-style 3D Grid Box wireframe cage + corner nodes + center crosshair.
 */
const KiteGridBoxWireframeTransform = PluginStateTransform.BuiltIn({
  name: 'kite-grid-box-wireframe-3d',
  display: { name: 'KITE GridBox Wireframe', description: 'PyRx-style 3D docking grid box wireframe' },
  from: SO.Root,
  to: SO.Shape.Provider,
  params: {
    center: PD.Vec3(Vec3.create(0, 0, 0)),
    size: PD.Vec3(Vec3.create(20, 20, 20)),
  },
})({
  canAutoUpdate() {
    return true;
  },
  apply({ params }) {
    return Task.create('KITE GridBox Wireframe', async () => {
      return new SO.Shape.Provider({
        label: 'Docking Grid Box (Wireframe)',
        data: {
          center: [params.center[0], params.center[1], params.center[2]],
          size: [params.size[0], params.size[1], params.size[2]],
        },
        params: Mesh.Params,
        getShape: (_, data, __, prev) => {
          const bounds = gridBoxBounds({ center: data.center, size: data.size });
          const [sx, sy, sz] = bounds.size;
          const [cx, cy, cz] = bounds.center;
          const maxSpan = Math.max(sx, sy, sz, 12.0);
          const wireRadius = Math.min(0.20, Math.max(0.085, maxSpan * 0.0048));
          const cornerRadius = wireRadius * 1.85;

          const state = MeshBuilder.createState(512, 256, prev?.geometry);

          // Group 0: 12 box edges via BoxCage()
          state.currentGroup = 0;
          const scaleMat = Mat4.fromScaling(Mat4(), Vec3.create(sx, sy, sz));
          const transMat = Mat4.fromTranslation(Mat4(), Vec3.create(cx, cy, cz));
          const transform = Mat4.mul(Mat4(), transMat, scaleMat);
          MeshBuilder.addCage(state, transform, BoxCage(), wireRadius, 2, 14);

          // Group 1: 8 corner anchor spheres
          state.currentGroup = 1;
          for (const c of bounds.corners) {
            addSphere(state, Vec3.create(c[0], c[1], c[2]), cornerRadius, 2);
          }

          // Group 2: subtle center crosshair ticks
          state.currentGroup = 2;
          const tick = Math.min(1.3, maxSpan * 0.06);
          const cylProps = {
            radiusTop: wireRadius * 0.72,
            radiusBottom: wireRadius * 0.72,
            radialSegments: 10,
            topCap: true,
            bottomCap: true,
          };
          addSimpleCylinder(state, Vec3.create(cx - tick, cy, cz), Vec3.create(cx + tick, cy, cz), cylProps);
          addSimpleCylinder(state, Vec3.create(cx, cy - tick, cz), Vec3.create(cx, cy + tick, cz), cylProps);
          addSimpleCylinder(state, Vec3.create(cx, cy, cz - tick), Vec3.create(cx, cy, cz + tick), cylProps);

          const mesh = MeshBuilder.getMesh(state);
          const sphereRadius = Math.hypot(sx * 0.5, sy * 0.5, sz * 0.5) + cornerRadius + 0.5;
          mesh.setBoundingSphere(Sphere3D.create(Vec3.create(cx, cy, cz), sphereRadius));

          const wireColor = Color(0x0284c7);
          const cornerColor = Color(0x0369a1);
          const centerColor = Color(0x0ea5e9);

          return Shape.create(
            'Docking Grid Box',
            data,
            mesh,
            (groupId) => (groupId === 1 ? cornerColor : groupId === 2 ? centerColor : wireColor),
            () => 1,
            () => `Grid Box (${sx.toFixed(1)} × ${sy.toFixed(1)} × ${sz.toFixed(1)} Å)`
          );
        },
        geometryUtils: Mesh.Utils,
      }, { label: 'Docking Grid Box (Wireframe)' });
    });
  },
});

/**
 * Custom Mol* Shape Provider for the subtle translucent cyan faces of the PyRx 3D Grid Box.
 */
const KiteGridBoxFacesTransform = PluginStateTransform.BuiltIn({
  name: 'kite-grid-box-faces-3d',
  display: { name: 'KITE GridBox Faces', description: 'Translucent cyan faces for 3D docking grid box' },
  from: SO.Root,
  to: SO.Shape.Provider,
  params: {
    center: PD.Vec3(Vec3.create(0, 0, 0)),
    size: PD.Vec3(Vec3.create(20, 20, 20)),
  },
})({
  canAutoUpdate() {
    return true;
  },
  apply({ params }) {
    return Task.create('KITE GridBox Faces', async () => {
      return new SO.Shape.Provider({
        label: 'Docking Grid Box (Faces)',
        data: {
          center: [params.center[0], params.center[1], params.center[2]],
          size: [params.size[0], params.size[1], params.size[2]],
        },
        params: Mesh.Params,
        getShape: (_, data, __, prev) => {
          const bounds = gridBoxBounds({ center: data.center, size: data.size });
          const [cx, cy, cz] = bounds.center;
          const [sx, sy, sz] = bounds.size;
          const c = bounds.corners.map((pt) => Vec3.create(pt[0], pt[1], pt[2]));

          const state = MeshBuilder.createState(64, 32, prev?.geometry);
          state.currentGroup = 0;

          // 6 faces (12 outward-wound triangles):
          // corners order: 0:(min,min,min), 1:(max,min,min), 2:(max,max,min), 3:(min,max,min),
          //                4:(min,min,max), 5:(max,min,max), 6:(max,max,max), 7:(min,max,max)
          const quads = [
            [0, 3, 2, 1], // -Z
            [4, 5, 6, 7], // +Z
            [0, 1, 5, 4], // -Y
            [3, 7, 6, 2], // +Y
            [0, 4, 7, 3], // -X
            [1, 2, 6, 5], // +X
          ];
          for (const [q0, q1, q2, q3] of quads) {
            MeshBuilder.addTriangle(state, c[q0], c[q1], c[q2]);
            MeshBuilder.addTriangle(state, c[q0], c[q2], c[q3]);
          }

          const mesh = MeshBuilder.getMesh(state);
          const sphereRadius = Math.hypot(sx * 0.5, sy * 0.5, sz * 0.5) + 0.5;
          mesh.setBoundingSphere(Sphere3D.create(Vec3.create(cx, cy, cz), sphereRadius));

          const faceColor = Color(0x06b6d4);
          return Shape.create(
            'Docking Grid Box Volume',
            data,
            mesh,
            () => faceColor,
            () => 1,
            () => `Grid Box Volume (${(sx * sy * sz).toFixed(0)} Å³)`
          );
        },
        geometryUtils: Mesh.Utils,
      }, { label: 'Docking Grid Box (Faces)' });
    });
  },
});

/**
 * Custom Mol* Shape Provider for instant (<2 ms) docked ligand pose visualization + dynamic H-bond dashes.
 */
const KiteDockedPoseShapeTransform = PluginStateTransform.BuiltIn({
  name: 'kite-docked-pose-shape-3d',
  display: { name: 'KITE Docked Ligand Pose', description: 'Dynamic ball-and-stick docked pose overlay' },
  from: SO.Root,
  to: SO.Shape.Provider,
  params: {
    coords: PD.Value([], { isHidden: true }),
    atoms: PD.Value([], { isHidden: true }),
    bonds: PD.Value([], { isHidden: true }),
    polarReceptorAtoms: PD.Value([], { isHidden: true }),
    showLigand: PD.Boolean(true, { isHidden: true }),
    showHbonds: PD.Boolean(true, { isHidden: true }),
    hideLigandAtomsForSurface: PD.Boolean(false, { isHidden: true }),
    ligandStyle: PD.Text('ball-and-stick', { isHidden: true }),
    ligandColorMode: PD.Text('cpk', { isHidden: true }),
    ligandCarbonColor: PD.Value(0xd97706, { isHidden: true }),
    hbondColor: PD.Value(0x0284c7, { isHidden: true }),
    showReference: PD.Boolean(false, { isHidden: true }),
    referenceCoords: PD.Value([], { isHidden: true }),
    referenceCarbonColor: PD.Value(0xd97706, { isHidden: true }),
    crystalRmsd: PD.Value(null, { isHidden: true }),
  },
})({
  canAutoUpdate() {
    return true;
  },
  apply({ params }) {
    return Task.create('KITE Docked Pose Shape', async () => {
      return new SO.Shape.Provider({
        label: 'Docked Ligand Pose',
        data: params,
        params: Mesh.Params,
        getShape: (_, data, __, prev) => {
          const coords = data.coords || [];
          const atoms = data.atoms || [];
          const bonds = data.bonds || [];
          const polarReceptor = data.polarReceptorAtoms || [];
          const count = Math.min(atoms.length, Math.floor(coords.length / 3));
          const showLigand = data.showLigand !== false;
          const showHbonds = data.showHbonds !== false;
          const rawLigStyle = String(data.ligandStyle || 'ball-and-stick').trim().toLowerCase();
          const ligStyle = LIGAND_STYLE_OPTIONS.some((s) => s.id === rawLigStyle)
            ? rawLigStyle
            : rawLigStyle === 'full-sticks'
              ? 'sticks'
              : 'ball-and-stick';
          const drawLigandAtoms =
            showLigand && !(ligStyle === 'surface' && Boolean(data.hideLigandAtomsForSurface));
          const drawBonds = drawLigandAtoms && ligStyle !== 'spacefill';
          const uniformColorMode = data.ligandColorMode === 'uniform';
          const effectiveCarbonColor = Color(Number(data.ligandCarbonColor ?? 0xd97706));
          const hasCrystalRmsd =
            data.crystalRmsd != null && Number.isFinite(Number(data.crystalRmsd));
          const rmsdSuffix = hasCrystalRmsd
            ? ` · RMSD ${Number(data.crystalRmsd).toFixed(2)} Å`
            : '';
          const hbondColor = Color(Number(data.hbondColor ?? 0x0284c7));

          const state = MeshBuilder.createState(2048, 1024, prev?.geometry);
          const groupColors = [];
          const groupLabels = [];

          let minX = Infinity;
          let minY = Infinity;
          let minZ = Infinity;
          let maxX = -Infinity;
          let maxY = -Infinity;
          let maxZ = -Infinity;

          const sphereDetail = ligStyle === 'spacefill' ? 3 : ligStyle === 'wire' ? 1 : 2;
          const positions = new Array(count);
          for (let i = 0; i < count; i++) {
            const x = coords[i * 3];
            const y = coords[i * 3 + 1];
            const z = coords[i * 3 + 2];
            positions[i] = Vec3.create(x, y, z);
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
            if (z < minZ) minZ = z;
            if (z > maxZ) maxZ = z;

            const atom = atoms[i];
            const elem = atom.elem || 'C';
            let radius;
            if (ligStyle === 'sticks' || ligStyle === 'surface') {
              radius = 0.155;
            } else if (ligStyle === 'wire') {
              radius = 0.062;
            } else if (ligStyle === 'spacefill') {
              radius = VDW_RADII[elem] || 1.7;
            } else {
              radius = Math.max(0.28, (VDW_RADII[elem] || 1.7) * 0.27);
            }
            const groupId = groupColors.length;
            groupColors.push(
              uniformColorMode || elem === 'C'
                ? effectiveCarbonColor
                : POSE_ELEMENT_COLORS[elem] || effectiveCarbonColor
            );
            groupLabels.push(
              hasCrystalRmsd
                ? `Redocked: ${atom.resName} ${atom.name} (${elem})${rmsdSuffix}`
                : `${atom.resName} ${atom.name} (${elem})`
            );

            if (drawLigandAtoms) {
              state.currentGroup = groupId;
              addSphere(state, positions[i], radius, sphereDetail);
            }
          }

          if (drawLigandAtoms && drawBonds) {
            const bondR =
              ligStyle === 'sticks' || ligStyle === 'surface'
                ? 0.155
                : ligStyle === 'wire'
                  ? 0.062
                  : 0.14;
            const bondProps = {
              radiusTop: bondR,
              radiusBottom: bondR,
              radialSegments: ligStyle === 'wire' ? 8 : 12,
              topCap: true,
              bottomCap: true,
            };

            for (const [i, j] of bonds) {
              if (i >= count || j >= count) continue;
              const pa = positions[i];
              const pb = positions[j];
              const mid = Vec3.scale(Vec3(), Vec3.add(Vec3(), pa, pb), 0.5);
              state.currentGroup = i;
              addSimpleCylinder(state, pa, mid, bondProps);
              state.currentGroup = j;
              addSimpleCylinder(state, mid, pb, bondProps);
            }
          }

          // Dynamic H-bond dashes (2.4 - 3.5 A between docked ligand N/O and receptor N/O)
          if (showHbonds) {
            const hbondCandidates = [];
            for (let i = 0; i < count; i++) {
              const elem = atoms[i].elem;
              if (elem !== 'N' && elem !== 'O') continue;
              const lp = positions[i];
              for (let r = 0; r < polarReceptor.length; r++) {
                const rp = polarReceptor[r];
                const dx = lp[0] - rp.x;
                const dy = lp[1] - rp.y;
                const dz = lp[2] - rp.z;
                const d = Math.hypot(dx, dy, dz);
                if (d >= 2.4 && d <= 3.5) {
                  hbondCandidates.push({ lp, rp, d });
                }
              }
            }
            hbondCandidates.sort((a, b) => a.d - b.d);
            const topHbonds = hbondCandidates.slice(0, 12);
            if (topHbonds.length > 0) {
              const hbGroup = groupColors.length;
              groupColors.push(hbondColor);
              groupLabels.push('Docked Pose H-Bond');
              state.currentGroup = hbGroup;
              const dashProps = {
                radiusTop: 0.065,
                radiusBottom: 0.065,
                radialSegments: 10,
                topCap: true,
                bottomCap: true,
              };
              for (const hb of topHbonds) {
                addFixedCountDashedCylinder(
                  state,
                  hb.lp,
                  Vec3.create(hb.rp.x, hb.rp.y, hb.rp.z),
                  1.0,
                  6,
                  false,
                  dashProps
                );
              }
            }
          }

          const mesh = MeshBuilder.getMesh(state);
          if (count > 0) {
            const cx = (minX + maxX) * 0.5;
            const cy = (minY + maxY) * 0.5;
            const cz = (minZ + maxZ) * 0.5;
            const rad = Math.max(4.0, Math.hypot(maxX - minX, maxY - minY, maxZ - minZ) * 0.5 + 3.5);
            mesh.setBoundingSphere(Sphere3D.create(Vec3.create(cx, cy, cz), rad));
          } else {
            mesh.setBoundingSphere(Sphere3D.create(Vec3.create(0, 0, 0), 1.0));
          }

          return Shape.create(
            'Docked Ligand Pose',
            data,
            mesh,
            (groupId) => groupColors[groupId] || POSE_ELEMENT_COLORS.C,
            () => 1,
            (groupId) => groupLabels[groupId] || 'Docked Ligand'
          );
        },
        geometryUtils: Mesh.Utils,
      }, { label: 'Docked Ligand Pose' });
    });
  },
});

/**
 * Dedicated Mol* Shape Provider for the co-crystallized reference ligand during redocking
 * so it can be toggled, styled, colored, and textured completely independently of the docked pose.
 */
const KiteCrystalRefShapeTransform = PluginStateTransform.BuiltIn({
  name: 'kite-crystal-ref-shape-3d',
  display: { name: 'KITE Crystal Reference Ligand', description: 'Independent crystal reference ligand overlay' },
  from: SO.Root,
  to: SO.Shape.Provider,
  params: {
    coords: PD.Value([], { isHidden: true }),
    atoms: PD.Value([], { isHidden: true }),
    bonds: PD.Value([], { isHidden: true }),
    showCrystalLigand: PD.Boolean(true, { isHidden: true }),
    crystalLigandStyle: PD.Text('sticks', { isHidden: true }),
    colorMode: PD.Text('uniform', { isHidden: true }),
    carbonColor: PD.Value(0xd97706, { isHidden: true }),
  },
})({
  canAutoUpdate() {
    return true;
  },
  apply({ params }) {
    return Task.create('KITE Crystal Reference Ligand', async () => {
      return new SO.Shape.Provider({
        label: 'Crystal Reference Ligand',
        data: params,
        params: Mesh.Params,
        getShape: (_, data, __, prev) => {
          const coords = data.coords || [];
          const atoms = data.atoms || [];
          const bonds = data.bonds || [];
          const count = Math.min(atoms.length, Math.floor(coords.length / 3));
          const showCrystalLigand = data.showCrystalLigand !== false;
          const rawStyle = String(data.crystalLigandStyle || 'sticks').trim().toLowerCase();
          const style = CRYSTAL_LIGAND_STYLE_OPTIONS.some((s) => s.id === rawStyle)
            ? rawStyle
            : 'sticks';
          const drawBonds = style !== 'spacefill';
          const uniformColorMode = data.colorMode === 'uniform';
          const carbonCol = Color(Number(data.carbonColor ?? 0xd97706));

          const state = MeshBuilder.createState(1024, 512, prev?.geometry);
          const groupColors = [];
          const groupLabels = [];

          let minX = Infinity;
          let minY = Infinity;
          let minZ = Infinity;
          let maxX = -Infinity;
          let maxY = -Infinity;
          let maxZ = -Infinity;

          const sphereDetail =
            style === 'spacefill' ? 3 : style === 'wire' || style === 'sticks' ? 1 : 2;
          const positions = new Array(count);
          for (let i = 0; i < count; i++) {
            const x = coords[i * 3];
            const y = coords[i * 3 + 1];
            const z = coords[i * 3 + 2];
            positions[i] = Vec3.create(x, y, z);
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
            if (z < minZ) minZ = z;
            if (z > maxZ) maxZ = z;

            const atom = atoms[i];
            const elem = atom.elem || 'C';
            let radius;
            if (style === 'sticks') {
              radius = 0.095;
            } else if (style === 'full-sticks') {
              radius = 0.155;
            } else if (style === 'wire') {
              radius = 0.052;
            } else if (style === 'spacefill') {
              radius = VDW_RADII[elem] || 1.7;
            } else {
              radius = Math.max(0.28, (VDW_RADII[elem] || 1.7) * 0.27);
            }
            groupColors.push(
              uniformColorMode || elem === 'C'
                ? carbonCol
                : POSE_ELEMENT_COLORS[elem] || carbonCol
            );
            groupLabels.push(`Crystal Ref: ${atom.resName} ${atom.name} (${elem})`);
            if (showCrystalLigand) {
              state.currentGroup = i;
              addSphere(state, positions[i], radius, sphereDetail);
            }
          }

          if (showCrystalLigand && drawBonds && count > 0) {
            const bondR =
              style === 'sticks'
                ? 0.095
                : style === 'full-sticks'
                  ? 0.155
                  : style === 'wire'
                    ? 0.052
                    : 0.14;
            const bondProps = {
              radiusTop: bondR,
              radiusBottom: bondR,
              radialSegments: style === 'wire' ? 8 : style === 'sticks' ? 10 : 12,
              topCap: true,
              bottomCap: true,
            };
            for (const [i, j] of bonds) {
              if (i >= count || j >= count) continue;
              const pa = positions[i];
              const pb = positions[j];
              const mid = Vec3.scale(Vec3(), Vec3.add(Vec3(), pa, pb), 0.5);
              state.currentGroup = i;
              addSimpleCylinder(state, pa, mid, bondProps);
              state.currentGroup = j;
              addSimpleCylinder(state, mid, pb, bondProps);
            }
          }

          const mesh = MeshBuilder.getMesh(state);
          if (count > 0) {
            const cx = (minX + maxX) * 0.5;
            const cy = (minY + maxY) * 0.5;
            const cz = (minZ + maxZ) * 0.5;
            const rad = Math.max(4.0, Math.hypot(maxX - minX, maxY - minY, maxZ - minZ) * 0.5 + 3.5);
            mesh.setBoundingSphere(Sphere3D.create(Vec3.create(cx, cy, cz), rad));
          } else {
            mesh.setBoundingSphere(Sphere3D.create(Vec3.create(0, 0, 0), 1.0));
          }

          return Shape.create(
            'Crystal Reference Ligand',
            data,
            mesh,
            (groupId) => groupColors[groupId] || carbonCol,
            () => 1,
            (groupId) => groupLabels[groupId] || 'Crystal Reference Ligand'
          );
        },
        geometryUtils: Mesh.Utils,
      }, { label: 'Crystal Reference Ligand' });
    });
  },
});

/**
 * Custom Mol* Shape Provider for pure-Rust watertight ligand molecular surfaces (SES / vdW)
 * colored either smoothly by chemical polarity or uniformly by ligand color.
 */
const KiteLigandSurfaceTransform = PluginStateTransform.BuiltIn({
  name: 'kite-ligand-surface-3d',
  display: { name: 'KITE Ligand Surface', description: 'Pure-Rust EDT translucent ligand envelope' },
  from: SO.Root,
  to: SO.Shape.Provider,
  params: {
    positions: PD.Value([], { isHidden: true }),
    normals: PD.Value([], { isHidden: true }),
    indices: PD.Value([], { isHidden: true }),
    polarity: PD.Value([], { isHidden: true }),
    centroid: PD.Value([0, 0, 0], { isHidden: true }),
    colorMode: PD.Text('polarity', { isHidden: true }),
    uniformColor: PD.Value(0x10b981, { isHidden: true }),
  },
})({
  canAutoUpdate() {
    return true;
  },
  apply({ params }) {
    return Task.create('KITE Ligand Surface', async () => {
      return new SO.Shape.Provider({
        label: 'Ligand Surface',
        data: params,
        params: Mesh.Params,
        getShape: (_, data, __, prev) => {
          const rawPos = data.positions || [];
          const rawNorm = data.normals || [];
          const rawIdx = data.indices || [];
          const rawPol = data.polarity || [];
          const centroid = Array.isArray(data.centroid) && data.centroid.length >= 3
            ? data.centroid
            : [0, 0, 0];
          const cxOff = Number(centroid[0] || 0);
          const cyOff = Number(centroid[1] || 0);
          const czOff = Number(centroid[2] || 0);
          const vertCount = Math.floor(rawPos.length / 3);
          const triCount = Math.floor(rawIdx.length / 3);

          if (vertCount === 0 || triCount === 0) {
            const emptyMesh = Mesh.createEmpty(prev?.geometry);
            emptyMesh.setBoundingSphere(Sphere3D.create(Vec3.create(cxOff, cyOff, czOff), 1.0));
            return Shape.create(
              'KITE Ligand Surface',
              data,
              emptyMesh,
              () => Color(0xdde4ee),
              () => 1,
              () => 'Ligand Surface',
              undefined,
              1
            );
          }

          const crystalPos = new Float32Array(vertCount * 3);
          const normals = new Float32Array(vertCount * 3);
          const indices = rawIdx instanceof Uint32Array ? rawIdx : Uint32Array.from(rawIdx);
          const groups = new Float32Array(vertCount);
          const isUniform = data.colorMode === 'uniform';
          const uniformCol = Color(Number(data.uniformColor ?? 0x10b981));

          let minX = Infinity;
          let minY = Infinity;
          let minZ = Infinity;
          let maxX = -Infinity;
          let maxY = -Infinity;
          let maxZ = -Infinity;

          for (let vi = 0; vi < vertCount; vi++) {
            const o3 = vi * 3;
            const px = Number(rawPos[o3] || 0) + cxOff;
            const py = Number(rawPos[o3 + 1] || 0) + cyOff;
            const pz = Number(rawPos[o3 + 2] || 0) + czOff;
            crystalPos[o3] = px;
            crystalPos[o3 + 1] = py;
            crystalPos[o3 + 2] = pz;
            if (px < minX) minX = px;
            if (px > maxX) maxX = px;
            if (py < minY) minY = py;
            if (py > maxY) maxY = py;
            if (pz < minZ) minZ = pz;
            if (pz > maxZ) maxZ = pz;

            normals[o3] = Number(rawNorm[o3] ?? 0);
            normals[o3 + 1] = Number(rawNorm[o3 + 1] ?? 1);
            normals[o3 + 2] = Number(rawNorm[o3 + 2] ?? 0);

            if (isUniform) {
              groups[vi] = 0;
            } else {
              const pVal = Number(rawPol[vi]);
              const u = Number.isFinite(pVal) ? Math.min(1, Math.max(0, pVal)) : 0.5;
              groups[vi] = Math.min(63, Math.max(0, Math.round(u * 63)));
            }
          }

          const mesh = Mesh.create(
            crystalPos,
            indices,
            normals,
            groups,
            vertCount,
            triCount,
            prev?.geometry
          );
          const cx = (minX + maxX) * 0.5;
          const cy = (minY + maxY) * 0.5;
          const cz = (minZ + maxZ) * 0.5;
          const rad = Math.max(2.0, Math.hypot(maxX - minX, maxY - minY, maxZ - minZ) * 0.5 + 1.0);
          mesh.setBoundingSphere(Sphere3D.create(Vec3.create(cx, cy, cz), rad));

          const groupCount = isUniform ? 1 : 64;
          return Shape.create(
            'KITE Ligand Surface',
            data,
            mesh,
            isUniform
              ? () => uniformCol
              : (groupId) => LIGAND_POLARITY_COLORS[groupId] || LIGAND_POLARITY_COLORS[32],
            () => 1,
            () => 'Ligand Surface (EDT)',
            undefined,
            groupCount
          );
        },
        geometryUtils: Mesh.Utils,
      }, { label: 'Ligand Surface' });
    });
  },
});

/**
 * Extracts unique `{ chain, resSeq }` receptor residues within `cutoffAngstrom` of arbitrary
 * crystal-space flat ligand coordinates `[x0, y0, z0, ...]`. Used when a docked ligand pose
 * is applied onto an apo (ligand-free) receptor or shifted to a different pocket/radius.
 *
 * @param {string} pdbText
 * @param {Float32Array | number[]} flatCoords
 * @param {number} [cutoffAngstrom]
 * @param {string} [excludeLigandRes]
 * @returns {Array<{ chain: string, resSeq: number }>}
 */
export function extractPocketResidueKeysNearCoords(
  pdbText,
  flatCoords,
  cutoffAngstrom = 5.0,
  excludeLigandRes = ''
) {
  if (!pdbText || !flatCoords || flatCoords.length < 3) return [];
  const coordLen = Math.floor(flatCoords.length / 3) * 3;
  if (coordLen < 3) return [];

  const targetLig = String(excludeLigandRes || '').trim().toUpperCase();
  const waterNames = new Set(['HOH', 'WAT', 'SOL', 'DOD', 'TIP', 'TIP3', 'TIP4']);

  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  let validLigPoints = 0;
  for (let j = 0; j < coordLen; j += 3) {
    const x = Number(flatCoords[j]);
    const y = Number(flatCoords[j + 1]);
    const z = Number(flatCoords[j + 2]);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
    validLigPoints += 1;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  if (validLigPoints === 0) return [];

  const r = Math.max(0.5, Number(cutoffAngstrom) || 5.0);
  const r2 = r * r;
  minX -= r;
  minY -= r;
  minZ -= r;
  maxX += r;
  maxY += r;
  maxZ += r;

  const seen = new Map();
  const lines = String(pdbText).split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.startsWith('ATOM  ') && !line.startsWith('HETATM')) continue;
    const resName = line.slice(17, 20).trim().toUpperCase();
    if (!resName || waterNames.has(resName) || (targetLig && resName === targetLig)) continue;
    const x = parseFloat(line.slice(30, 38));
    const y = parseFloat(line.slice(38, 46));
    const z = parseFloat(line.slice(46, 54));
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
    if (x < minX || x > maxX || y < minY || y > maxY || z < minZ || z > maxZ) continue;

    const chain = line.slice(21, 22).trim();
    const resSeq = parseInt(line.slice(22, 26).trim(), 10);
    if (!Number.isFinite(resSeq)) continue;
    const key = `${chain}|${resSeq}`;
    if (seen.has(key)) continue;

    for (let j = 0; j < coordLen; j += 3) {
      const dx = x - flatCoords[j];
      const dy = y - flatCoords[j + 1];
      const dz = z - flatCoords[j + 2];
      if (dx * dx + dy * dy + dz * dz <= r2) {
        seen.set(key, { chain, resSeq });
        break;
      }
    }
  }

  return Array.from(seen.values()).sort((a, b) =>
    a.chain !== b.chain ? a.chain.localeCompare(b.chain) : a.resSeq - b.resSeq
  );
}

/**
 * Extracts unique `{ chain, resSeq }` pocket residues within `cutoffAngstrom` of
 * `ligandResName` once from Frame 0 PDB records so MD playback uses a static O(1)
 * residue-ID selection instead of re-evaluating spatial octree surroundings per frame.
 *
 * @param {string} pdbText
 * @param {string} [ligandResName]
 * @param {number} [cutoffAngstrom]
 * @returns {Array<{ chain: string, resSeq: number }>}
 */
function extractPocketResidueKeysFromPdb(pdbText, ligandResName = '', cutoffAngstrom = 5.0) {
  if (!pdbText) return [];
  const targetLig = String(ligandResName || '').trim().toUpperCase();
  if (!targetLig) return [];

  const waterNames = new Set(['HOH', 'WAT', 'SOL', 'DOD', 'TIP', 'TIP3', 'TIP4']);
  const ligCoords = [];
  const candidates = [];
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;

  const lines = String(pdbText).split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.startsWith('ATOM  ') && !line.startsWith('HETATM')) continue;
    const resName = line.slice(17, 20).trim().toUpperCase();
    if (!resName || waterNames.has(resName)) continue;
    const x = parseFloat(line.slice(30, 38));
    const y = parseFloat(line.slice(38, 46));
    const z = parseFloat(line.slice(46, 54));
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
    if (resName === targetLig) {
      ligCoords.push(x, y, z);
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (z < minZ) minZ = z;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      if (z > maxZ) maxZ = z;
    } else {
      const chain = line.slice(21, 22).trim();
      const resSeq = parseInt(line.slice(22, 26).trim(), 10);
      if (!Number.isFinite(resSeq)) continue;
      candidates.push({ chain, resSeq, x, y, z });
    }
  }

  if (ligCoords.length === 0 || candidates.length === 0) return [];
  const r = Math.max(0.5, Number(cutoffAngstrom) || 5.0);
  const r2 = r * r;
  minX -= r;
  minY -= r;
  minZ -= r;
  maxX += r;
  maxY += r;
  maxZ += r;

  const seen = new Map();
  for (let i = 0; i < candidates.length; i++) {
    const a = candidates[i];
    if (a.x < minX || a.x > maxX || a.y < minY || a.y > maxY || a.z < minZ || a.z > maxZ) {
      continue;
    }
    const key = `${a.chain}|${a.resSeq}`;
    if (seen.has(key)) continue;
    for (let j = 0; j < ligCoords.length; j += 3) {
      const dx = a.x - ligCoords[j];
      const dy = a.y - ligCoords[j + 1];
      const dz = a.z - ligCoords[j + 2];
      if (dx * dx + dy * dy + dz * dz <= r2) {
        seen.set(key, { chain: a.chain, resSeq: a.resSeq });
        break;
      }
    }
  }
  return Array.from(seen.values());
}

/**
 * Builds a static MolScript residue-ID selection expression from precomputed pocket keys.
 *
 * @param {Array<{ chain: string, resSeq: number }>} pocketKeys
 * @param {any} ligandExpr
 * @returns {any | null}
 */
function buildStaticPocketExpression(pocketKeys, ligandExpr) {
  if (!Array.isArray(pocketKeys) || pocketKeys.length === 0) return null;
  const byChain = new Map();
  for (const item of pocketKeys) {
    const chain = String(item.chain || '');
    let list = byChain.get(chain);
    if (!list) {
      list = [];
      byChain.set(chain, list);
    }
    list.push(item.resSeq);
  }
  const clauses = [];
  for (const [chain, seqList] of byChain.entries()) {
    const seqSet = MS.core.type.set(seqList);
    const seqTest = MS.core.set.has([
      seqSet,
      MS.struct.atomProperty.macromolecular.auth_seq_id(),
    ]);
    clauses.push(
      chain
        ? MS.core.logic.and([
            MS.core.rel.eq([MS.struct.atomProperty.macromolecular.auth_asym_id(), chain]),
            seqTest,
          ])
        : seqTest
    );
  }
  const residueTest = clauses.length === 1 ? clauses[0] : MS.core.logic.or(clauses);
  const baseExpr = MS.struct.generator.atomGroups({ 'residue-test': residueTest });
  return ligandExpr
    ? MS.struct.modifier.exceptBy({
        0: baseExpr,
        by: MS.struct.combinator.merge([ligandExpr, StructureSelectionQueries.water.expression]),
      })
    : baseExpr;
}

export const MOLSTAR_DOUBLE_CLICK_MS = 340;
export const MOLSTAR_DOUBLE_CLICK_PX = 10;
export const MOLSTAR_BOX_SELECT_DRAG_PX = 6;

/**
 * Pure 2D marquee rectangle selection helper over projected residue atom points.
 * Supports ChimeraX/3D-viewport bulk selection modes:
 * - `replace` (`Shift+Drag`): replaces selection with residues inside the rectangle.
 * - `add` (`Ctrl+Shift+Drag`): adds residues inside the rectangle to existing selection.
 * - `subtract` (`Alt+Shift+Drag`): removes residues inside the rectangle from existing selection.
 *
 * @param {Array<{ key: string, px: number, py: number }>} projectedPoints
 * @param {{ x0: number, y0: number, x1: number, y1: number }} rect
 * @param {{ existingKeys?: string[], mode?: 'replace' | 'add' | 'subtract' }} [opts]
 * @returns {{ boxedKeys: string[], nextSelectedKeys: string[], mode: 'replace' | 'add' | 'subtract' }}
 */
export function selectResiduesInScreenRect(
  projectedPoints = [],
  rect = { x0: 0, y0: 0, x1: 0, y1: 0 },
  { existingKeys = [], mode = 'replace' } = {}
) {
  const minX = Math.min(Number(rect?.x0 ?? 0), Number(rect?.x1 ?? 0));
  const maxX = Math.max(Number(rect?.x0 ?? 0), Number(rect?.x1 ?? 0));
  const minY = Math.min(Number(rect?.y0 ?? 0), Number(rect?.y1 ?? 0));
  const maxY = Math.max(Number(rect?.y0 ?? 0), Number(rect?.y1 ?? 0));
  const normMode = mode === 'add' || mode === 'subtract' ? mode : 'replace';

  const boxedKeys = [];
  const boxedSet = new Set();
  const boxedCounts = { total: 0, receptor: 0, ligand: 0, metal: 0 };
  for (let i = 0; i < projectedPoints.length; i += 1) {
    const pt = projectedPoints[i];
    if (!pt || !pt.key || boxedSet.has(pt.key)) continue;
    if (pt.px >= minX && pt.px <= maxX && pt.py >= minY && pt.py <= maxY) {
      boxedSet.add(pt.key);
      boxedKeys.push(pt.key);
      boxedCounts.total += 1;
      const knd = pt.kind === 'ligand' || pt.kind === 'crystal-ligand'
        ? 'ligand'
        : pt.kind === 'metal'
          ? 'metal'
          : 'receptor';
      boxedCounts[knd] += 1;
    }
  }

  const base = [];
  const baseSeen = new Set();
  for (const raw of Array.isArray(existingKeys) ? existingKeys : []) {
    const nk = normalizeResidueKey(raw) || String(raw || '').trim();
    if (nk && !baseSeen.has(nk)) {
      baseSeen.add(nk);
      base.push(nk);
    }
  }

  let nextSelectedKeys;
  if (normMode === 'add') {
    nextSelectedKeys = [...base];
    for (const k of boxedKeys) {
      if (!baseSeen.has(k)) {
        baseSeen.add(k);
        nextSelectedKeys.push(k);
      }
    }
  } else if (normMode === 'subtract') {
    nextSelectedKeys = base.filter((k) => !boxedSet.has(k));
  } else {
    nextSelectedKeys = [...boxedKeys];
  }

  return { boxedKeys, boxedCounts, nextSelectedKeys, mode: normMode };
}

const DISABLED_FOCUS_LOCI_BINDINGS = {
  clickCenterFocus: Binding.Empty,
  clickCenterFocusSelectMode: Binding.Empty,
  clickResetCameraOnEmpty: Binding.Empty,
  clickResetCameraOnEmptySelectMode: Binding.Empty,
};

const DISABLED_SELECT_LOCI_BINDINGS = {
  clickSelect: Binding.Empty,
  clickSelectOnly: Binding.Empty,
  clickToggle: Binding.Empty,
  clickToggleExtend: Binding.Empty,
  clickDeselect: Binding.Empty,
  clickDeselectAllOnEmpty: Binding.Empty,
};

function isSelectableEntityInfo(info) {
  return Boolean(
    info &&
      info.chain != null &&
      String(info.chain).trim() !== '' &&
      Number.isFinite(Number(info.resSeq))
  );
}

function clickTargetKey(info) {
  if (!info) return 'empty';
  if (info.source === 'ligand' || info.source === 'crystal-ligand') {
    return `ligand:${String(info.chain || 'A').trim()}:${Number(info.resSeq ?? 0)}`;
  }
  if (info.source === 'metal') return `metal:${info.chain || 'A'}:${info.resSeq ?? 0}:${info.atomName || ''}`;
  return `res:${String(info.chain || 'A').trim()}:${Number(info.resSeq)}`;
}

/**
 * Pure interaction classifier for Mol* 3D canvas clicks (ChimeraX / PyMOL ergonomics):
 * - Plain single Left-Click: passive inspect only (NEVER jumps camera, NEVER toggles selection),
 *   except when Measurement mode (`distance`/`angle`) is active (picks atom without moving camera).
 * - Double Left-Click: focuses residue, ligand, metal atom, or resets camera on empty canvas.
 * - Ctrl+Left-Click (Cmd on macOS): toggles persistent selection on ANY entity (residue, ligand, metal, cofactor)
 *   and clears selection when clicking empty canvas.
 * - Shift+Left-Click / Ctrl+Shift+Left-Click: range/toggle selection on any entity.
 * - Stationary Right-Click (right-drag panning never fires click): opens quick 3D context menu.
 */
export function classifyMolstarClickInteraction({
  button = ButtonsType.Flag.Primary,
  modifiers = null,
  info = null,
  measurementMode = 'off',
  nowMs = 0,
  lastPrimaryClick = null,
  clickPos = null,
} = {}) {
  const mods = {
    shift: Boolean(modifiers?.shift),
    ctrl: Boolean(modifiers?.ctrl || modifiers?.control || modifiers?.meta),
    alt: Boolean(modifiers?.alt),
  };

  if (button === ButtonsType.Flag.Secondary) {
    return {
      action: 'context-menu',
      modifiers: mods,
      nextLastPrimaryClick: null,
    };
  }

  if (button !== ButtonsType.Flag.Primary) {
    return {
      action: 'ignore',
      modifiers: mods,
      nextLastPrimaryClick: lastPrimaryClick,
    };
  }

  // Measurement atom picking takes precedence on primary click (camera remains steady).
  if (measurementMode && measurementMode !== 'off') {
    if (info && info.atomName && Array.isArray(info.coords)) {
      return {
        action: 'pick-atom',
        modifiers: mods,
        nextLastPrimaryClick: null,
      };
    }
    return {
      action: 'ignore',
      modifiers: mods,
      nextLastPrimaryClick: null,
    };
  }

  // Ctrl+Left-Click marks/selects ANY molecular entity (residue, ligand, metal, cofactor) without moving camera.
  if (mods.ctrl) {
    if (isSelectableEntityInfo(info)) {
      return {
        action: 'select-residue',
        modifiers: mods,
        nextLastPrimaryClick: null,
      };
    }
    if (!info) {
      return {
        action: 'clear-selection',
        modifiers: mods,
        nextLastPrimaryClick: null,
      };
    }
    return {
      action: 'inspect',
      modifiers: mods,
      nextLastPrimaryClick: null,
    };
  }

  if (mods.shift) {
    if (isSelectableEntityInfo(info)) {
      return {
        action: 'select-residue',
        modifiers: mods,
        nextLastPrimaryClick: null,
      };
    }
    return {
      action: 'ignore',
      modifiers: mods,
      nextLastPrimaryClick: null,
    };
  }

  // Plain Left-Click: detect Double-Click for camera focus; 1st click never moves camera or mutates selection.
  const tKey = clickTargetKey(info);
  const cx = Number(clickPos?.x ?? 0);
  const cy = Number(clickPos?.y ?? 0);
  const isDouble = Boolean(
    lastPrimaryClick &&
      lastPrimaryClick.targetKey === tKey &&
      Number(nowMs) - Number(lastPrimaryClick.timeMs) <= MOLSTAR_DOUBLE_CLICK_MS &&
      Math.hypot(cx - Number(lastPrimaryClick.x), cy - Number(lastPrimaryClick.y)) <= MOLSTAR_DOUBLE_CLICK_PX
  );

  if (isDouble) {
    if (!info) {
      return { action: 'reset-camera', modifiers: mods, nextLastPrimaryClick: null };
    }
    if (info.source === 'ligand' || info.source === 'crystal-ligand') {
      return { action: 'focus-ligand', modifiers: mods, nextLastPrimaryClick: null };
    }
    if (info.source === 'metal' && Array.isArray(info.coords)) {
      return { action: 'focus-atom', modifiers: mods, nextLastPrimaryClick: null };
    }
    if (info.chain != null && Number.isFinite(Number(info.resSeq))) {
      return { action: 'focus-residue', modifiers: mods, nextLastPrimaryClick: null };
    }
    return { action: 'reset-camera', modifiers: mods, nextLastPrimaryClick: null };
  }

  return {
    action: info ? 'inspect' : 'ignore',
    modifiers: mods,
    nextLastPrimaryClick: { timeMs: Number(nowMs), x: cx, y: cy, targetKey: tKey },
  };
}

function createKiteMolstarSpec() {
  const base = DefaultPluginSpec();
  return {
    ...base,
    behaviors: [
      PluginSpec.Behavior(PluginBehaviors.Representation.HighlightLoci, { mark: true }),
      PluginSpec.Behavior(PluginBehaviors.Representation.SelectLoci, {
        mark: true,
        bindings: DISABLED_SELECT_LOCI_BINDINGS,
      }),
      PluginSpec.Behavior(PluginBehaviors.Representation.DefaultLociLabelProvider),
      PluginSpec.Behavior(PluginBehaviors.Camera.FocusLoci, {
        bindings: DISABLED_FOCUS_LOCI_BINDINGS,
      }),
      PluginSpec.Behavior(PluginBehaviors.Camera.CameraAxisHelper),
      PluginSpec.Behavior(PluginBehaviors.Camera.CameraControls),
      PluginSpec.Behavior(PluginBehaviors.CustomProps.StructureInfo),
      PluginSpec.Behavior(PluginBehaviors.CustomProps.Interactions),
      PluginSpec.Behavior(PluginBehaviors.CustomProps.SecondaryStructure),
      PluginSpec.Behavior(PluginBehaviors.CustomProps.ValenceModel),
    ],
    canvas3d: {
      renderer: {
        backgroundColor: Color(MOLSTAR_LIGHT_BG_HEX),
      },
      camera: {
        helper: {
          axes: { name: 'off', params: {} },
        },
      },
    },
  };
}

function stripHtmlLabel(raw) {
  if (!raw) return '';
  return String(raw)
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatConciseHoverLabel(raw) {
  const clean = stripHtmlLabel(raw);
  if (!clean) return '';
  const parts = clean.split('|').map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 3) {
    const tail = parts.filter((p) => !/^Model\s+\d+$/i.test(p) && !/^Instance\s+/i.test(p));
    const concise = tail.slice(-3).join(' · ');
    return concise.length > 76 ? `${concise.slice(0, 73)}...` : concise;
  }
  return clean.length > 76 ? `${clean.slice(0, 73)}...` : clean;
}

function extractDownsampledReceptorCoords(pdbText, maxPoints = 8000, hiddenKeysSet = null) {
  if (typeof pdbText !== 'string' || !pdbText) return new Float32Array(0);
  const raw = [];
  for (const line of pdbText.split(/\r?\n/)) {
    const rec = line.slice(0, 6);
    if (rec !== 'ATOM  ') continue;
    const altLoc = line[16] || ' ';
    if (altLoc !== ' ' && altLoc !== 'A') continue;
    if (hiddenKeysSet && hiddenKeysSet.size > 0) {
      const chain = (line.slice(21, 22).trim() || 'A').toUpperCase();
      const resSeq = parseInt(line.slice(22, 26).trim(), 10);
      const ins = line.slice(26, 27).trim().toUpperCase();
      const k1 = `${chain}:${resSeq}`;
      const k2 = ins ? `${chain}:${resSeq}_${ins}` : k1;
      if (hiddenKeysSet.has(k1) || hiddenKeysSet.has(k2)) continue;
    }
    let elem = line.slice(76, 78).trim().toUpperCase();
    if (!elem) {
      const name = line.slice(12, 16).trim();
      elem = name.replace(/[^A-Za-z]/g, '')[0]?.toUpperCase() || 'C';
    }
    if (elem === 'H' || elem === 'D') continue;
    const x = parseFloat(line.slice(30, 38));
    const y = parseFloat(line.slice(38, 46));
    const z = parseFloat(line.slice(46, 54));
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
      raw.push(x, y, z);
    }
  }
  const atomCount = Math.floor(raw.length / 3);
  if (atomCount <= maxPoints) return Float32Array.from(raw);
  const stride = Math.max(1, Math.ceil(atomCount / maxPoints));
  const out = [];
  for (let i = 0; i < atomCount; i += stride) {
    out.push(raw[i * 3], raw[i * 3 + 1], raw[i * 3 + 2]);
  }
  return Float32Array.from(out);
}

function axisAngleDegFromUnitY(nx, ny, nz) {
  const len = Math.hypot(nx, ny, nz) || 1;
  const x = nx / len;
  const y = ny / len;
  const z = nz / len;
  // Cross product of unitY (0, 1, 0) with (x, y, z) = (z, 0, -x)
  const cx = z;
  const cy = 0;
  const cz = -x;
  const sinA = Math.hypot(cx, cz);
  const dot = Math.max(-1, Math.min(1, y));
  if (sinA < 1e-5) {
    return {
      axis: Vec3.create(1, 0, 0),
      angle: dot >= 0 ? 0 : 180,
    };
  }
  return {
    axis: Vec3.create(cx / sinA, cy, cz / sinA),
    angle: (Math.acos(dot) * 180) / Math.PI,
  };
}

/**
 * Converts a canonical `viewOptics` slice configuration into Mol* `Clip.Params` props.
 * Matches Rust SDF (`surface.rs`) and Three.js `molGeometry.js` slice sign semantics 1:1.
 *
 * @param {object} viewOptics
 * @param {number[]} [anchor=[0,0,0]]
 * @param {number[]} [camForward=[0,0,-1]]
 */
export function buildMolstarClipProps(viewOptics, anchor = [0, 0, 0], camForward = [0, 0, -1]) {
  const vo = normalizeViewOptics(viewOptics);
  if (vo.sliceMode === 'none') {
    return { variant: 'pixel', objects: [] };
  }

  const ax = Number(anchor?.[0] || 0);
  const ay = Number(anchor?.[1] || 0);
  const az = Number(anchor?.[2] || 0);

  const fx = Number(camForward?.[0] ?? 0);
  const fy = Number(camForward?.[1] ?? 0);
  const fz = Number(camForward?.[2] ?? -1);
  const fLen = Math.hypot(fx, fy, fz) || 1;
  // Point view normal back toward eye so sliceOffset = 0 cuts away foreground hemisphere
  const camEyeNormal = [-fx / fLen, -fy / fLen, -fz / fLen];

  let normal = camEyeNormal;
  if (vo.sliceMode === 'plane-x') normal = [1, 0, 0];
  else if (vo.sliceMode === 'plane-y') normal = [0, 1, 0];
  else if (vo.sliceMode === 'plane-z') normal = [0, 0, 1];

  const px = ax + normal[0] * vo.sliceOffset;
  const py = ay + normal[1] * vo.sliceOffset;
  const pz = az + normal[2] * vo.sliceOffset;

  if (vo.sliceMode === 'pocket-sphere') {
    const r = Math.max(2.0, Number(vo.sliceThickness || 12));
    // Mol* `sphereSD` computes size = scale * 0.5, so scale must equal diameter (2 * R)
    return {
      variant: 'pixel',
      objects: [
        {
          type: 'sphere',
          invert: Boolean(vo.sliceInvert),
          position: Vec3.create(px, py, pz),
          rotation: { axis: Vec3.create(1, 0, 0), angle: 0 },
          scale: Vec3.create(2 * r, 2 * r, 2 * r),
          transform: Mat4.identity(),
        },
      ],
    };
  }

  const rotation = axisAngleDegFromUnitY(normal[0], normal[1], normal[2]);
  if (vo.sliceMode === 'view-slab') {
    const thickness = Math.max(1.0, Number(vo.sliceThickness || 12));
    return {
      variant: 'pixel',
      objects: [
        {
          type: 'cube',
          invert: !vo.sliceInvert,
          position: Vec3.create(px, py, pz),
          rotation,
          scale: Vec3.create(2000, thickness, 2000),
          transform: Mat4.identity(),
        },
      ],
    };
  }

  return {
    variant: 'pixel',
    objects: [
      {
        type: 'plane',
        invert: Boolean(vo.sliceInvert),
        position: Vec3.create(px, py, pz),
        rotation,
        scale: Vec3.create(1, 1, 1),
        transform: Mat4.identity(),
      },
    ],
  };
}

function resolveViewSliceParams(viewOptics, anchor = [0, 0, 0], camForward = [0, 0, -1]) {
  const vo = normalizeViewOptics(viewOptics);
  if (!vo.sliceMode || vo.sliceMode === 'none') {
    return null;
  }
  const ax = Number(anchor?.[0] || 0);
  const ay = Number(anchor?.[1] || 0);
  const az = Number(anchor?.[2] || 0);
  const fx = Number(camForward?.[0] ?? 0);
  const fy = Number(camForward?.[1] ?? 0);
  const fz = Number(camForward?.[2] ?? -1);
  const fLen = Math.hypot(fx, fy, fz) || 1;
  let nx = -fx / fLen;
  let ny = -fy / fLen;
  let nz = -fz / fLen;
  if (vo.sliceMode === 'plane-x') {
    nx = 1;
    ny = 0;
    nz = 0;
  } else if (vo.sliceMode === 'plane-y') {
    nx = 0;
    ny = 1;
    nz = 0;
  } else if (vo.sliceMode === 'plane-z') {
    nx = 0;
    ny = 0;
    nz = 1;
  }
  const p0x = ax + nx * vo.sliceOffset;
  const p0y = ay + ny * vo.sliceOffset;
  const p0z = az + nz * vo.sliceOffset;
  const halfT = 0.5 * Math.max(1.0, Number(vo.sliceThickness || 12));
  const r = Math.max(2.0, Number(vo.sliceThickness || 12));
  return {
    mode: vo.sliceMode,
    invert: Boolean(vo.sliceInvert),
    nx,
    ny,
    nz,
    p0x,
    p0y,
    p0z,
    halfT,
    r2: r * r,
  };
}

function testViewSliceKeep(px, py, pz, params) {
  if (!params) return true;
  const dx = px - params.p0x;
  const dy = py - params.p0y;
  const dz = pz - params.p0z;
  if (params.mode === 'pocket-sphere') {
    const dist2 = dx * dx + dy * dy + dz * dz;
    return params.invert ? dist2 <= params.r2 : dist2 >= params.r2;
  }
  const d = dx * params.nx + dy * params.ny + dz * params.nz;
  if (params.mode === 'view-slab') {
    return params.invert ? Math.abs(d) >= params.halfT : Math.abs(d) <= params.halfT;
  }
  return params.invert ? d >= 0 : d <= 0;
}

/**
 * Tests whether a 3D crystal-space point survives the active `viewOptics` slice/cutaway.
 * Matches `buildMolstarClipProps`, Rust `surface.rs`, and `molGeometry.js` sign semantics.
 *
 * @param {number} px
 * @param {number} py
 * @param {number} pz
 * @param {object} viewOptics
 * @param {number[]} [anchor=[0,0,0]]
 * @param {number[]} [camForward=[0,0,-1]]
 * @returns {boolean}
 */
export function isPointKeptByViewSlice(px, py, pz, viewOptics, anchor = [0, 0, 0], camForward = [0, 0, -1]) {
  return testViewSliceKeep(px, py, pz, resolveViewSliceParams(viewOptics, anchor, camForward));
}

function extractPolarReceptorAtoms(pdbText) {
  const polar = [];
  if (typeof pdbText !== 'string') return polar;
  for (const line of pdbText.split(/\r?\n/)) {
    const rec = line.slice(0, 6).trim();
    if (rec !== 'ATOM') continue;
    const altLoc = line[16] || ' ';
    if (altLoc !== ' ' && altLoc !== 'A') continue;
    const name = line.slice(12, 16).trim();
    let elem = line.slice(76, 78).trim().toUpperCase();
    if (!elem) elem = name.replace(/[^A-Za-z]/g, '')[0]?.toUpperCase() || 'C';
    if (elem !== 'N' && elem !== 'O') continue;
    const x = parseFloat(line.slice(30, 38));
    const y = parseFloat(line.slice(38, 46));
    const z = parseFloat(line.slice(46, 54));
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
      polar.push({ x, y, z, elem });
    }
  }
  return polar;
}

function computeCovalentBonds(atoms) {
  const bonds = [];
  for (let i = 0; i < atoms.length; i++) {
    const a = atoms[i];
    const ra = COV_RADII[a.elem] || 0.76;
    for (let j = i + 1; j < atoms.length; j++) {
      const b = atoms[j];
      const rb = COV_RADII[b.elem] || 0.76;
      const dist = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
      if (dist > 0.55 && dist <= ra + rb + 0.44) {
        bonds.push([i, j]);
      }
    }
  }
  return bonds;
}

function countPdbAtomRecords(pdbText) {
  if (typeof pdbText !== 'string' || !pdbText) return 0;
  let count = 0;
  for (const line of pdbText.split(/\r?\n/)) {
    if (line.startsWith('ATOM  ') || line.startsWith('HETATM')) count += 1;
  }
  return count;
}

function buildMdModelFromFrame(baseModel, params) {
  const raw = params?.coords;
  if (!raw || raw.length < 3 || !baseModel?.atomicConformation) {
    return baseModel;
  }
  const atomCount = baseModel.atomicConformation.atomId?.rowCount || 0;
  if (atomCount <= 0) return baseModel;
  const n = Math.min(atomCount, Math.floor(raw.length / 3));
  const x = new Float32Array(atomCount);
  const y = new Float32Array(atomCount);
  const z = new Float32Array(atomCount);
  if (baseModel.atomicConformation.x) x.set(baseModel.atomicConformation.x);
  if (baseModel.atomicConformation.y) y.set(baseModel.atomicConformation.y);
  if (baseModel.atomicConformation.z) z.set(baseModel.atomicConformation.z);
  for (let i = 0; i < n; i++) {
    x[i] = raw[i * 3];
    y[i] = raw[i * 3 + 1];
    z[i] = raw[i * 3 + 2];
  }
  const timePs = Number(params.timePs || 0);
  const frameIndex = Math.max(0, Math.round(Number(params.frameIndex ?? 0)));
  const frame = {
    elementCount: atomCount,
    x,
    y,
    z,
    xyzOrdering: { isIdentity: true },
    time: Time(timePs, 'ps'),
  };
  const secStruct = ModelSecondaryStructure.Provider.get(baseModel);
  const nextModel = {
    ...baseModel,
    id: UUID.create22(),
    modelNum: frameIndex,
    atomicConformation: Model.getAtomicConformationFromFrame(baseModel, frame),
    _staticPropertyData: { ...(baseModel._staticPropertyData || {}) },
    _dynamicPropertyData: Object.create(null),
  };
  if (secStruct) {
    ModelSecondaryStructure.Provider.set(nextModel, secStruct);
  }
  return nextModel;
}

/**
 * Custom Mol* StateTransform updating a static MD solute Model's atomic coordinates in-place
 * while preserving chain/residue hierarchy and representations.
 */
const KiteMdFrameModelTransform = PluginStateTransform.BuiltIn({
  name: 'kite-md-frame-model',
  display: { name: 'KITE MD Frame Model', description: 'Applies frame XYZ coordinates to the active MD model' },
  from: SO.Molecule.Model,
  to: SO.Molecule.Model,
  params: {
    version: PD.Numeric(0, {}, { isHidden: true }),
    frameIndex: PD.Numeric(0, {}, { isHidden: true }),
    timePs: PD.Numeric(0, {}, { isHidden: true }),
    coords: PD.Value(null, { isHidden: true }),
  },
})({
  canAutoUpdate() {
    return true;
  },
  apply({ a, params }) {
    return Task.create('KITE MD Frame Model', async () => {
      const nextModel = buildMdModelFromFrame(a.data, params);
      const frameIndex = Math.max(0, Math.round(Number(params.frameIndex ?? 0)));
      return new SO.Molecule.Model(nextModel, {
        label: params.coords ? `${a.label || 'MD'} [f${frameIndex}]` : (a.label || 'MD Frame 0'),
      });
    });
  },
  update({ a, b, newParams }) {
    const nextModel = buildMdModelFromFrame(a.data, newParams);
    const frameIndex = Math.max(0, Math.round(Number(newParams.frameIndex ?? 0)));
    b.data = nextModel;
    b.label = newParams.coords ? `${a.label || 'MD'} [f${frameIndex}]` : (a.label || 'MD Frame 0');
    return StateTransformer.UpdateResult.Updated;
  },
});

/**
 * Lightweight, scientific light-mode WebGL2 Mol* viewer (Motor 1) for KITE Studio.
 * Mounts a crisp 60 FPS headless `PluginContext` + `Canvas3D` without bloated dark Mol* React panels.
 */
export class MolstarViewer {
  constructor() {
    this.plugin = null;
    this.containerEl = null;
    this.hostEl = null;
    this.canvasEl = null;
    this._fogOverlayCanvas = null;
    this._fogOverlayCtx = null;
    this._fogOverlayZBuf = null;
    this._fogOverlayImg = null;
    this._receptorFogCoords = new Float32Array(0);
    this.hoverBadgeEl = null;

    this._resizeObserver = null;
    this._labelSub = null;
    this._rafId = 0;
    this._fps = 60;
    this._frameCount = 0;
    this._lastFpsSampleMs = 0;
    this._disposed = false;
    this._opChain = Promise.resolve();

    this._loadedComplexId = null;
    this._ligandRes = null;
    this._ligandCentroid = [0, 0, 0];
    this._baseLigandAtoms = [];
    this._baseLigandBonds = [];
    this._baseCrystalCoords = null;
    this._polarReceptorAtoms = [];
    this._activeDockedCrystalCoords = null;
    this._hasCrystalReference = false;
    this._showCrystalReference = false;
    this._receptorFogCoords = new Float32Array(0);
    this._viewOptics = createDefaultViewOptics();
    this._fogOverlayCanvas = null;
    this._fogOverlayCtx = null;
    this._fogOverlayZBuf = null;
    this._fogOverlayImg = null;
    this._lastViewSliceForward = null;
    this._cameraMoveSettleTimer = null;
    this._cameraChangedSub = null;
    this._lastOrthoCamDist = null;
    this._suppressOrthoWheelSync = false;
    this._activeCrystalRmsd = null;

    this._sceneAppearance = createDefaultSceneAppearance();
    this._reprState = {
      cartoon: true,
      surface: false,
      pocket: true,
      pocketSticks: true,
      ligand: true,
      crystalLigand: true,
      hbonds: true,
      metals: true,
    };

    this._gridBoxState = {
      center: [0, 0, 0],
      size: [20, 20, 20],
      visible: false,
    };

    // Mol* state tree refs
    this._structureDataRef = null;
    this._structureRef = null;
    this._polymerCompRef = null;
    this._pocketCompRef = null;
    this._ligandCompRef = null;
    this._ionCompRef = null;
    this._cartoonReprRef = null;
    this._surfaceReprRef = null;
    this._pocketSticksReprRef = null;
    this._cartoonOverpaintRef = null;
    this._pocketOverpaintRef = null;
    this._surfaceOverpaintRef = null;
    this._crystalLigandOverpaintRef = null;
    this._ionsOverpaintRef = null;
    this._basePolymerExpr = null;
    this._basePocketExpr = null;
    this._baseLigandExpr = null;
    this._baseIonExpr = null;
    this._dockedPocketExpr = null;
    this._dockedPocketSig = '';
    this._dockedPocketKeys = [];
    this._rawLoadedPdbText = '';
    this._appliedOverridesSig = '';
    this._selectedResidues = [];
    this._selectableEntityMeta = new Map();
    this._crystalLigandReprRef = null;
    this._crystalLigandReprType = 'ball-and-stick';
    this._crystalInteractionsReprRef = null;
    this._ionsReprRef = null;

    this._ligandSurfaceProviderRef = null;
    this._ligandSurfaceReprRef = null;
    this._hasLigandSurfaceData = false;
    this._lastLigandMeshChunk = null;
    this._lastLigandSurfaceOptions = null;

    this._gridWireProviderRef = null;
    this._gridWireReprRef = null;
    this._gridFacesProviderRef = null;
    this._gridFacesReprRef = null;

    this._poseShapeProviderRef = null;
    this._poseShapeReprRef = null;
    this._crystalRefShapeProviderRef = null;
    this._crystalRefShapeReprRef = null;

    this._mdFrameModelRef = null;
    this._mdActive = false;
    this._mdAtomCount = 0;
    this._mdFrameIndex = 0;
    this._mdTimePs = 0;
    this._mdCoordsVersion = 0;
    this._pendingMdFrame = null;
    this._mdUpdating = false;
    this._mdUpdatePromise = null;

    this._measurementMode = 'off';
    this._measurements = [];
    this._pendingMeasureAtoms = [];
    this._callbacks = {};
    this._hoverSub = null;
    this._clickSub = null;
    this._didDrawSub = null;
    this._lastPrimaryClick = null;
    this._lastPointerClient = null;
    this._onCanvasPointerDown = null;
    this._onCanvasPointerUp = null;
    this._controlsHintEl = null;
    this._boxSelectEl = null;
    this._boxSelectBadgeEl = null;
    this._boxDrag = null;
    this._boxWindowCleanup = null;
    this._measureShapeProviderRef = null;
    this._measureShapeReprRef = null;
    this._discoveryOverlays = new Map();
    this._measureLabelLayerEl = null;
    this._residueLabels = [];
    this._residueLabelStyle = { style: 'halo', fontSize: 12, color: '#16202e' };
    this._residueLabelLayerEl = null;
    this._activePoseAtoms = null;
    this._activePoseBonds = null;

    this._superposeDataRef = null;
    this._superposeCartoonReprRef = null;
    this._superposeLigandReprRef = null;
    this._superposePdbText = null;
    this._superposeStyle = {
      visible: true,
      opacity: 0.88,
      colorHex: '#d97706',
      showLigand: true,
      label: 'Aligned Mobile',
    };
  }

  _enqueue(fn) {
    const run = this._opChain.then(() => fn());
    this._opChain = run.catch(() => {});
    return run;
  }

  /**
   * Mounts a crisp 60 FPS WebGL2 Mol* canvas inside `containerEl` with `ResizeObserver`.
   *
   * @param {HTMLElement | string} containerEl
   * @returns {Promise<this>}
   */
  async init(containerEl) {
    const target = typeof containerEl === 'string'
      ? document.querySelector(containerEl) || document.getElementById(containerEl)
      : containerEl;

    if (!target) {
      throw new Error('MolstarViewer.init requires a valid container HTMLElement');
    }
    if (this.plugin && !this._disposed) {
      if (this.containerEl !== target && this.hostEl) {
        target.appendChild(this.hostEl);
        this.containerEl = target;
        this.plugin.handleResize();
      }
      return this;
    }

    this._disposed = false;
    this.containerEl = target;

    const computedPos = typeof window !== 'undefined' && window.getComputedStyle
      ? window.getComputedStyle(target).position
      : '';
    if (computedPos === 'static' || !computedPos) {
      target.style.position = 'relative';
    }

    const hostEl = document.createElement('div');
    hostEl.className = 'kite-molstar-host';
    Object.assign(hostEl.style, {
      position: 'relative',
      width: '100%',
      height: '100%',
      minHeight: '240px',
      overflow: 'hidden',
      background: '#f8fafc',
      userSelect: 'none',
      webkitUserSelect: 'none',
    });

    const canvasEl = document.createElement('canvas');
    canvasEl.className = 'kite-molstar-canvas';
    Object.assign(canvasEl.style, {
      display: 'block',
      width: '100%',
      height: '100%',
      outline: 'none',
    });
    hostEl.appendChild(canvasEl);

    const fogOverlayCanvas = document.createElement('canvas');
    fogOverlayCanvas.className = 'kite-molstar-fog-overlay';
    Object.assign(fogOverlayCanvas.style, {
      position: 'absolute',
      inset: '0',
      width: '100%',
      height: '100%',
      pointerEvents: 'none',
      zIndex: '2',
      opacity: '0',
      filter: 'blur(7px)',
      transform: 'scale(1.02)',
    });
    hostEl.appendChild(fogOverlayCanvas);
    this._fogOverlayCanvas = fogOverlayCanvas;
    this._fogOverlayCtx = fogOverlayCanvas.getContext('2d', { willReadFrequently: false });

    const hoverBadgeEl = document.createElement('div');
    hoverBadgeEl.className = 'kite-molstar-hover-label';
    Object.assign(hoverBadgeEl.style, {
      position: 'absolute',
      left: '12px',
      bottom: '10px',
      padding: '4px 9px',
      borderRadius: '6px',
      background: 'rgba(255, 255, 255, 0.94)',
      border: '1px solid #d6dde8',
      boxShadow: '0 2px 6px rgba(15, 23, 42, 0.06)',
      color: '#16202e',
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
      fontSize: '11px',
      lineHeight: '1.35',
      pointerEvents: 'none',
      opacity: '0',
      transition: 'opacity 100ms ease',
      zIndex: '4',
      maxWidth: 'calc(100% - 24px)',
      whiteSpace: 'nowrap',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
    });
    hostEl.appendChild(hoverBadgeEl);

    const controlsHintEl = document.createElement('div');
    controlsHintEl.className = 'kite-molstar-controls-hint';
    controlsHintEl.textContent = 'Ctrl+Click: Select · Shift+Drag: Box Select · Dbl-Click: Focus · Right-Click: Menu';
    Object.assign(controlsHintEl.style, {
      position: 'absolute',
      right: '12px',
      bottom: '10px',
      padding: '3px 8px',
      borderRadius: '6px',
      background: 'rgba(255, 255, 255, 0.86)',
      border: '1px solid #d6dde8',
      color: '#475569',
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
      fontSize: '10.5px',
      lineHeight: '1.35',
      pointerEvents: 'none',
      zIndex: '4',
      whiteSpace: 'nowrap',
    });
    hostEl.appendChild(controlsHintEl);
    this._controlsHintEl = controlsHintEl;

    const boxSelectEl = document.createElement('div');
    boxSelectEl.className = 'kite-molstar-box-select';
    Object.assign(boxSelectEl.style, {
      position: 'absolute',
      left: '0px',
      top: '0px',
      width: '0px',
      height: '0px',
      border: '1.5px dashed #0b63ce',
      background: 'rgba(11, 99, 206, 0.14)',
      borderRadius: '4px',
      pointerEvents: 'none',
      display: 'none',
      zIndex: '6',
      boxSizing: 'border-box',
    });
    const boxSelectBadgeEl = document.createElement('div');
    boxSelectBadgeEl.className = 'kite-molstar-box-select-badge';
    Object.assign(boxSelectBadgeEl.style, {
      position: 'absolute',
      right: '4px',
      bottom: '4px',
      padding: '1px 6px',
      borderRadius: '4px',
      background: 'rgba(11, 99, 206, 0.92)',
      color: '#ffffff',
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
      fontSize: '10.5px',
      fontWeight: '600',
      lineHeight: '1.35',
      whiteSpace: 'nowrap',
      pointerEvents: 'none',
    });
    boxSelectEl.appendChild(boxSelectBadgeEl);
    hostEl.appendChild(boxSelectEl);
    this._boxSelectEl = boxSelectEl;
    this._boxSelectBadgeEl = boxSelectBadgeEl;

    const residueLabelLayerEl = document.createElement('div');
    residueLabelLayerEl.className = 'kite-molstar-residue-labels';
    Object.assign(residueLabelLayerEl.style, {
      position: 'absolute',
      inset: '0',
      pointerEvents: 'none',
      overflow: 'hidden',
      zIndex: '4',
    });
    hostEl.appendChild(residueLabelLayerEl);

    const measureLabelLayerEl = document.createElement('div');
    measureLabelLayerEl.className = 'kite-molstar-measure-labels';
    Object.assign(measureLabelLayerEl.style, {
      position: 'absolute',
      inset: '0',
      pointerEvents: 'none',
      overflow: 'hidden',
      zIndex: '5',
    });
    hostEl.appendChild(measureLabelLayerEl);

    target.appendChild(hostEl);
    this.hostEl = hostEl;
    this.canvasEl = canvasEl;
    this.hoverBadgeEl = hoverBadgeEl;
    this._residueLabelLayerEl = residueLabelLayerEl;
    this._measureLabelLayerEl = measureLabelLayerEl;

    const plugin = new PluginContext(createKiteMolstarSpec());
    await plugin.init();
    if (!plugin.representation.structure.themes.colorThemeRegistry.has(KitePlddtColorThemeProvider)) {
      plugin.representation.structure.themes.colorThemeRegistry.add(KitePlddtColorThemeProvider);
    }
    const ok = await plugin.initViewerAsync(canvasEl, hostEl);
    if (!ok || !plugin.canvas3d) {
      plugin.dispose();
      throw new Error('MolstarViewer failed to initialize WebGL2 Canvas3D');
    }

    this.plugin = plugin;
    this._installViewOpticsCameraHook();

    // Configure bright scientific light-mode canvas (#f8fafc) & crisp ChimeraX shading
    const initVo = normalizeViewOptics(this._viewOptics);
    const backFogOnInit = initVo.fogEnabled && initVo.fogBackIntensity > 0.005;
    await PluginCommands.Canvas3D.SetSettings(plugin, {
      settings: {
        renderer: {
          ...plugin.canvas3d.props.renderer,
          backgroundColor: Color(MOLSTAR_LIGHT_BG_HEX),
        },
        camera: {
          ...plugin.canvas3d.props.camera,
          mode: initVo.projection === 'orthographic' ? 'orthographic' : 'perspective',
          fov: initVo.fovDeg,
          helper: { axes: { name: 'off', params: {} } },
        },
        cameraFog: backFogOnInit
          ? { name: 'on', params: { intensity: Math.max(1, Math.min(100, Math.round(initVo.fogBackIntensity * 100))) } }
          : { name: 'off', params: {} },
        postprocessing: {
          ...plugin.canvas3d.props.postprocessing,
          occlusion: { name: 'off', params: {} },
          shadow: { name: 'off', params: {} },
          dof: initVo.dofEnabled
            ? {
                name: 'on',
                params: {
                  blurSize: 9,
                  blurSpread: Math.max(0.4, Math.min(3.0, 2.8 / Math.max(0.7, initVo.dofFStop))),
                  inFocus: initVo.focusOffset,
                  PPM: 24.0,
                  center: 'camera-target',
                  mode: 'plane',
                },
              }
            : { name: 'off', params: {} },
          outline: {
            name: 'on',
            params: {
              scale: 1.0,
              threshold: 0.35,
              color: Color(0x334155),
              includeTransparent: false,
            },
          },
        },
      },
    });

    plugin.managers.interactivity.setProps({
      granularity: this._measurementMode === 'off' ? 'residue' : 'element',
    });

    this._labelSub = plugin.behaviors.labels.highlight.subscribe(({ labels }) => {
      if (!this.hoverBadgeEl) return;
      const text = (labels || []).map(formatConciseHoverLabel).filter(Boolean).join(' · ');
      if (text) {
        this.hoverBadgeEl.textContent = text;
        this.hoverBadgeEl.style.opacity = '1';
      } else {
        this.hoverBadgeEl.style.opacity = '0';
      }
    });

    this._hoverSub = plugin.behaviors.interaction.hover.subscribe((ev) => {
      if (this._disposed) return;
      const info = this._extractLociInfo(ev?.current?.loci);
      if (info) {
        this._callbacks.onHoverResidue?.({
          chain: info.chain,
          resSeq: info.resSeq,
          resName: info.resName,
          source: info.source,
        });
      } else {
        this._callbacks.onHoverResidue?.(null);
      }
    });

    this._onCanvasPointerDown = (ev) => {
      this._callbacks.onDismissContextMenu?.();
      if (
        this._disposed ||
        !ev ||
        ev.button !== 0 ||
        !ev.shiftKey ||
        this._measurementMode !== 'off' ||
        !this.plugin?.canvas3d ||
        !this.hostEl
      ) {
        return;
      }
      // Capture Shift+Left-Drag for ChimeraX-style rectangle box selection without orbiting/rolling camera.
      ev.preventDefault();
      ev.stopPropagation();
      this._startBoxSelectDrag(ev);
    };
    this._onCanvasPointerUp = (ev) => {
      this._lastPointerClient = { x: Number(ev?.clientX ?? 0), y: Number(ev?.clientY ?? 0) };
    };
    canvasEl.addEventListener('pointerdown', this._onCanvasPointerDown, { capture: true });
    canvasEl.addEventListener('pointerup', this._onCanvasPointerUp, { passive: true });

    this._clickSub = plugin.behaviors.interaction.click.subscribe((ev) => {
      if (this._disposed) return;
      const info = this._extractLociInfo(ev?.current?.loci);
      const clickPos = this._lastPointerClient || {
        x: Number(ev?.page?.[0] ?? 0),
        y: Number(ev?.page?.[1] ?? 0),
      };
      const decision = classifyMolstarClickInteraction({
        button: ev?.button ?? ButtonsType.Flag.Primary,
        modifiers: ev?.modifiers || null,
        info,
        measurementMode: this._measurementMode,
        nowMs: typeof performance !== 'undefined' ? performance.now() : Date.now(),
        lastPrimaryClick: this._lastPrimaryClick,
        clickPos,
      });
      this._lastPrimaryClick = decision.nextLastPrimaryClick;

      switch (decision.action) {
        case 'pick-atom':
          if (info?.atomName && Array.isArray(info.coords)) {
            this._callbacks.onPickAtom?.({
              source: info.source,
              chain: info.chain,
              resSeq: info.resSeq,
              resName: info.resName,
              atomName: info.atomName,
              elem: info.elem,
              coords: info.coords,
              atomIndex: info.atomIndex ?? null,
            });
          }
          break;
        case 'select-residue':
          if (info) {
            this._callbacks.onSelectResidue?.({
              chain: info.chain,
              resSeq: info.resSeq,
              resName: info.resName,
              insCode: info.insCode || '',
              atomName: info.atomName || '',
              source: info.source,
              modifiers: decision.modifiers,
            });
          }
          break;
        case 'clear-selection':
          this._callbacks.onClearSelection?.();
          break;
        case 'focus-residue':
          if (info) {
            this.focusResidue(info.chain, info.resSeq);
            this._callbacks.onDoubleClickResidue?.({
              chain: info.chain,
              resSeq: info.resSeq,
              resName: info.resName,
              insCode: info.insCode || '',
              atomName: info.atomName || '',
              source: info.source,
            });
          }
          break;
        case 'focus-ligand':
          this.focusLigand();
          this._callbacks.onDoubleClickLigand?.(info || null);
          break;
        case 'focus-atom':
          if (info && Array.isArray(info.coords)) {
            this.focusAtoms([info.coords]);
            this._callbacks.onDoubleClickResidue?.(info);
          }
          break;
        case 'reset-camera':
          this.resetCamera();
          this._callbacks.onDoubleClickEmpty?.();
          break;
        case 'context-menu':
          this._callbacks.onContextMenu?.({
            info: info || null,
            clientX: clickPos.x,
            clientY: clickPos.y,
            modifiers: decision.modifiers,
          });
          break;
        case 'inspect':
          if (info) {
            this._callbacks.onClickResidue?.({
              chain: info.chain,
              resSeq: info.resSeq,
              resName: info.resName,
              insCode: info.insCode || '',
              atomName: info.atomName || '',
              source: info.source,
              modifiers: decision.modifiers,
              intent: 'inspect',
            });
          }
          break;
        default:
          break;
      }
    });

    this._didDrawSub = plugin.canvas3d.didDraw.subscribe(() => {
      if (!this._disposed) {
        this._renderResidueLabels();
        this._renderMeasurementLabels();
        this._renderFrontFogOverlay();
      }
    });

    this._cameraChangedSub = plugin.canvas3d.camera.changed.subscribe(() => {
      if (this._disposed) return;
      this._scheduleViewSliceRefresh();
      this._callbacks.onCameraChanged?.();
    });

    if (typeof ResizeObserver === 'function') {
      this._resizeObserver = new ResizeObserver((entries) => {
        if (this._disposed || !this.plugin) return;
        for (const entry of entries) {
          const { width, height } = entry.contentRect;
          if (width > 0 && height > 0) {
            this.plugin.handleResize();
            this.plugin.canvas3d?.requestDraw(true);
            this._renderResidueLabels();
            this._renderMeasurementLabels();
          }
        }
      });
      this._resizeObserver.observe(target);
      this._resizeObserver.observe(hostEl);
    }

    this._startFpsMonitor();
    plugin.handleResize();
    if (this._measurements.length > 0) {
      await this._syncMeasurementsShape();
    }
    this._renderResidueLabels();
    return this;
  }

  _flushCanvasSync() {
    if (!this.plugin?.canvas3d || this._disposed) return;
    this.plugin.canvas3d.syncVisibility();
    // Stay strictly on PluginAnimationLoop's `properTimeT` clock so subsequent
    // camera.transition.apply() calls never compute negative normalized `t`.
    const syncTime = Number.isFinite(this.plugin.animationLoop?.properTimeT)
      ? this.plugin.animationLoop.properTimeT
      : (Number.isFinite(this.plugin.canvas3d.camera?.transition?.t)
          ? this.plugin.canvas3d.camera.transition.t
          : now());
    this.plugin.canvas3d.tick(syncTime, { isSynchronous: true, updateControls: false });
    this.plugin.canvas3d.requestDraw();
    this._renderResidueLabels();
    this._renderMeasurementLabels();
    this._renderFrontFogOverlay();
  }

  _startFpsMonitor() {
    if (typeof requestAnimationFrame !== 'function') return;
    this._frameCount = 0;
    this._lastFpsSampleMs = performance.now();

    const tick = (now) => {
      if (this._disposed) return;
      this._frameCount++;
      const elapsed = now - this._lastFpsSampleMs;
      if (elapsed >= 500) {
        const instantFps = (this._frameCount * 1000) / elapsed;
        this._fps = Math.round(this._fps * 0.35 + instantFps * 0.65);
        this._frameCount = 0;
        this._lastFpsSampleMs = now;
      }
      this._rafId = requestAnimationFrame(tick);
    };
    this._rafId = requestAnimationFrame(tick);
  }

  /**
   * Parses PDB text, creates ChimeraX-style cartoon polymer (Chain A slate-teal, Chain B warm sand),
   * ball-and-stick ligand, 5 Å pocket residue sticks, and built-in non-covalent interactions,
   * focuses smoothly on the binding site, and returns `{ ligandCentroid }`.
   *
   * @param {string | { pdbText?: string, parsedComplex?: object }} pdbInput
   * @param {{ complexId?: string, ligandRes?: string, title?: string }} [meta]
   * @returns {Promise<{ ligandCentroid: [number, number, number], complexId: string, ligandRes: string, ligandAtomCount: number }>}
   */
  async loadPdbText(pdbInput, meta = {}) {
    return this._enqueue(async () => {
      return this._loadStructurePdbInternal(pdbInput, meta, { mdMode: false });
    });
  }

  /**
   * Removes the active structure, overlays, GridBox, measurements, labels, and cached coordinates
   * so the 3D Mol* viewport returns to a clean empty canvas.
   */
  async clearScene() {
    if (this._disposed) return;
    await this._enqueue(async () => {
      this._superposePdbText = null;
      this._loadedComplexId = null;
      this._ligandRes = '';
      this._ligandCentroid = [0, 0, 0];
      this._baseLigandAtoms = [];
      this._baseLigandBonds = [];
      this._baseCrystalCoords = null;
      this._polarReceptorAtoms = [];
      this._activePoseAtoms = null;
      this._activePoseBonds = null;
      this._hasCrystalReference = false;
      this._receptorFogCoords = new Float32Array(0);
      if (this._fogOverlayCtx && this._fogOverlayCanvas) {
        this._fogOverlayCtx.clearRect(
          0,
          0,
          this._fogOverlayCanvas.width,
          this._fogOverlayCanvas.height
        );
      }
      if (this.hoverBadgeEl) {
        this.hoverBadgeEl.style.display = 'none';
      }
      if (!this.plugin || this._disposed) return;
      await this._removeStructureSubtree();
      await this._hideDockedPoseOverlay();
      this.plugin.canvas3d?.requestDraw(true);
    });
    await this.clearDiscoveryOverlays().catch(() => {});
    await this.setGridBox({ center: [0, 0, 0], size: [20, 20, 20], visible: false }).catch(() => {});
    this._pendingMeasureAtoms = [];
    await this.setMeasurements([]).catch(() => {});
    this.setResidueLabels([], {});
  }

  /**
   * Loads an MD solute topology PDB into Mol* with a reactive `KiteMdFrameModelTransform`
   * so binary trajectory frames update atomic coordinates without rebuilding the state tree.
   * Safe to invoke headless before `init()` (tracks MD state for testing/state handoff).
   *
   * @param {string} pdbText
   * @param {object} [meta]
   */
  async loadMdTopologyPdb(pdbText, meta = {}) {
    const rawPdb = typeof pdbText === 'string' ? pdbText : String(pdbText || '');
    if (!rawPdb.trim()) {
      throw new Error('MolstarViewer.loadMdTopologyPdb received empty PDB text');
    }

    if (!this.plugin || this._disposed) {
      const requestedLigandRes = meta.ligandRes ? String(meta.ligandRes).trim().toUpperCase() : '';
      const ligandAtoms = extractLigandAtomsFromPdb(rawPdb, requestedLigandRes);
      const resolvedLigandRes = requestedLigandRes || ligandAtoms[0]?.resName || '';
      const resolvedComplexId = meta.complexId ? String(meta.complexId).toUpperCase() : 'MD_SESSION';
      const ligandCentroid = computeLigandCentroidFromPdb(rawPdb, resolvedLigandRes);
      this._loadedComplexId = resolvedComplexId;
      this._ligandRes = resolvedLigandRes;
      this._ligandCentroid = ligandCentroid;
      this._mdFrameModelRef = null;
      this._mdActive = true;
      this._mdAtomCount = Number(meta.atomCount ?? countPdbAtomRecords(rawPdb));
      this._mdFrameIndex = 0;
      this._mdTimePs = 0;
      this._mdCoordsVersion = 0;
      this._pendingMdFrame = null;
      return {
        ligandCentroid: [...ligandCentroid],
        complexId: resolvedComplexId,
        ligandRes: resolvedLigandRes,
        ligandAtomCount: ligandAtoms.length,
        mdActive: true,
        atomCount: this._mdAtomCount,
      };
    }

    return this._enqueue(async () => {
      return this._loadStructurePdbInternal(rawPdb, meta, { mdMode: true });
    });
  }

  /**
   * Streams binary MD XYZ coordinates into the loaded `KiteMdFrameModelTransform`, coalescing
   * overlapping seeks/playback ticks so only the latest requested frame commits to Mol*.
   *
   * @param {{ frameIndex?: number, timePs?: number, coords: Float32Array | number[] }} framePayload
   * @returns {Promise<boolean>}
   */
  async applyMdFrame(framePayload = {}) {
    const rawCoords = framePayload?.coords;
    if (!rawCoords || rawCoords.length < 3 || this._disposed) return false;
    const coords = rawCoords instanceof Float32Array ? rawCoords : Float32Array.from(rawCoords);
    const frameIndex = Math.max(0, Math.round(Number(framePayload.frameIndex ?? 0)));
    const timePs = Number(framePayload.timePs ?? 0);

    this._pendingMdFrame = { frameIndex, timePs, coords };
    if (this._mdUpdating && this._mdUpdatePromise) {
      return this._mdUpdatePromise;
    }

    this._mdUpdating = true;
    this._mdUpdatePromise = (async () => {
      try {
        await Promise.resolve();
        while (this._pendingMdFrame && !this._disposed) {
          const next = this._pendingMdFrame;
          this._pendingMdFrame = null;
          this._mdFrameIndex = next.frameIndex;
          this._mdTimePs = next.timePs;
          this._mdCoordsVersion += 1;
          if (this._viewOptics?.fogEnabled && this._viewOptics.fogFrontIntensity > 0.005) {
            const totalAtoms = Math.floor(next.coords.length / 3);
            if (totalAtoms > 0) {
              const stride = Math.max(1, Math.ceil(totalAtoms / 8000));
              const sampleLen = Math.ceil(totalAtoms / stride) * 3;
              const buf = new Float32Array(sampleLen);
              let outIdx = 0;
              for (let a = 0; a < totalAtoms && outIdx + 2 < sampleLen; a += stride) {
                buf[outIdx++] = next.coords[a * 3];
                buf[outIdx++] = next.coords[a * 3 + 1];
                buf[outIdx++] = next.coords[a * 3 + 2];
              }
              this._receptorFogCoords = buf.subarray(0, outIdx);
            }
          }

          if (this.plugin && this._mdFrameModelRef && this.plugin.state.data.cells.has(this._mdFrameModelRef)) {
            const commitVersion = this._mdCoordsVersion;
            await this._enqueue(async () => {
              if (!this.plugin || this._disposed || !this._mdFrameModelRef) return;
              const state = this.plugin.state.data;
              if (!state.cells.has(this._mdFrameModelRef)) return;
              const update = this.plugin.build();
              update.to(this._mdFrameModelRef).update({
                version: commitVersion,
                frameIndex: next.frameIndex,
                timePs: next.timePs,
                coords: next.coords,
              });
              await update.commit({
                revertOnError: false,
                doNotUpdateCurrent: true,
                doNotLogTiming: true,
              });
              this.plugin.canvas3d?.requestDraw(false);
            });
          }
        }
        return true;
      } finally {
        this._mdUpdating = false;
        this._mdUpdatePromise = null;
      }
    })();

    return this._mdUpdatePromise;
  }

  async _loadStructurePdbInternal(pdbInput, meta = {}, { mdMode = false } = {}) {
      if (!this.plugin || this._disposed) {
        throw new Error('MolstarViewer.loadPdbText called before init()');
      }

      let rawPdb = '';
      if (typeof pdbInput === 'string') {
        rawPdb = pdbInput;
      } else if (pdbInput && typeof pdbInput === 'object') {
        rawPdb = typeof pdbInput.pdbText === 'string' && pdbInput.pdbText
          ? pdbInput.pdbText
          : parsedComplexToPdbText(pdbInput.parsedComplex || pdbInput);
      }

      if (!rawPdb || !rawPdb.trim()) {
        throw new Error('MolstarViewer.loadPdbText received empty PDB text');
      }

      const plugin = this.plugin;
      const requestedLigandRes = meta.ligandRes ? String(meta.ligandRes).trim().toUpperCase() : '';
      const ligandAtoms = extractLigandAtomsFromPdb(rawPdb, requestedLigandRes);
      const resolvedLigandRes = requestedLigandRes || ligandAtoms[0]?.resName || '';
      const resolvedComplexId = meta.complexId
        ? String(meta.complexId).toUpperCase()
        : (mdMode ? 'MD_SESSION' : 'COMPLEX');
      const ligandCentroid = computeLigandCentroidFromPdb(rawPdb, resolvedLigandRes);

      // Remove previous structure & overlay subtrees & reset docked pose overlay
      this._superposePdbText = null;
      await this._removeStructureSubtree();
      await this._hideDockedPoseOverlay();
      if (!mdMode && meta && Number.isFinite(Number(meta.mdFrameIndex))) {
        this._mdFrameIndex = Math.max(0, Math.round(Number(meta.mdFrameIndex)));
        if (Number.isFinite(Number(meta.mdTimePs))) {
          this._mdTimePs = Number(meta.mdTimePs);
        }
      }

      this._loadedComplexId = resolvedComplexId;
      this._ligandRes = resolvedLigandRes;
      this._ligandCentroid = ligandCentroid;
      this._baseLigandAtoms = ligandAtoms;
      this._baseLigandBonds = computeCovalentBonds(ligandAtoms);
      this._baseCrystalCoords = Float32Array.from(ligandAtoms.flatMap((a) => [a.x, a.y, a.z]));
      this._polarReceptorAtoms = extractPolarReceptorAtoms(rawPdb);
      this._rawLoadedPdbText = rawPdb;
      const roInit = normalizeResidueOverrides(this._sceneAppearance?.residueOverrides);
      this._receptorFogCoords = extractDownsampledReceptorCoords(
        rawPdb,
        8000,
        roInit.hidden.length ? new Set(roInit.hidden) : null
      );
      this._activeDockedCrystalCoords = null;
      this._suppressCrystalLigand = false;
      this._showCrystalReference = false;
      this._activeCrystalRmsd = null;

      // Load PDB data -> Trajectory -> Model -> (optional MD frame transform) -> Structure
      const dataNode = await plugin.builders.data.rawData(
        { data: rawPdb, label: meta.title || resolvedComplexId },
        { state: { isGhost: true } }
      );
      this._structureDataRef = dataNode.ref;

      const trajectory = await plugin.builders.structure.parseTrajectory(dataNode, 'pdb');
      const model = await plugin.builders.structure.createModel(trajectory);
      const modelProps = await plugin.builders.structure.insertModelProperties(model);
      let modelSelector = modelProps || model;

      if (mdMode) {
        const mdModelNode = await plugin
          .build()
          .to(modelSelector)
          .apply(
            KiteMdFrameModelTransform,
            {
              version: 0,
              frameIndex: 0,
              timePs: 0,
              coords: null,
            },
            { state: { isGhost: true } }
          )
          .commit();
        this._mdFrameModelRef = mdModelNode.ref;
        this._mdActive = true;
        this._mdAtomCount = Number(
          meta.atomCount ??
            mdModelNode.obj?.data?.atomicConformation?.atomId?.rowCount ??
            countPdbAtomRecords(rawPdb)
        );
        this._mdFrameIndex = 0;
        this._mdTimePs = 0;
        this._mdCoordsVersion = 0;
        this._pendingMdFrame = null;
        modelSelector = mdModelNode;
      }

      const structure = await plugin.builders.structure.createStructure(modelSelector, {
        name: 'model',
        params: {},
      });
      let mdStructureProps = null;
      if (mdMode) {
        this._mdSecStruct = null;
        const baseModelCell = StateObjectRef.resolveAndCheck(plugin.state.data, modelProps || model);
        const mdModelCell = StateObjectRef.resolveAndCheck(plugin.state.data, modelSelector);
        const structureObj = StateObjectRef.resolveAndCheck(plugin.state.data, structure)?.obj?.data;
        const baseModelObj = baseModelCell?.obj?.data;
        if (baseModelObj && structureObj) {
          await plugin.runTask(
            Task.create('KITE MD Frame0 DSSP', async (ctx) => {
              await SecondaryStructureProvider.attach(
                { runtime: ctx, assetManager: plugin.managers.asset },
                structureObj
              );
            })
          );
          const ssMap = SecondaryStructureProvider.get(structureObj)?.value;
          const resCount = baseModelObj.atomicHierarchy?.residues?._rowCount || 0;
          if (ssMap && ssMap.size > 0 && resCount > 0) {
            const type = new Uint32Array(resCount);
            const key = new Int32Array(resCount);
            const elements = [{ kind: 'none' }];
            let filledAny = false;
            for (const unit of structureObj.units) {
              if (!Unit.isAtomic(unit)) continue;
              const unitSS = ssMap.get(unit.invariantId) ?? ssMap.get(unit.id);
              if (!unitSS) continue;
              const baseElemIdx = elements.length;
              for (let ei = 0; ei < unitSS.elements.length; ei++) {
                elements.push(unitSS.elements[ei]);
              }
              for (let rI = 0; rI < resCount; rI++) {
                const uIdx = unitSS.getIndex(rI);
                if (uIdx >= 0) {
                  type[rI] = unitSS.type[uIdx];
                  key[rI] = baseElemIdx + unitSS.key[uIdx];
                  filledAny = true;
                }
              }
            }
            if (filledAny && elements.length > 1) {
              const mergedSecStruct = {
                type,
                key,
                elements,
                getIndex: (rI) => (rI >= 0 && rI < resCount ? rI : -1),
              };
              this._mdSecStruct = mergedSecStruct;
              ModelSecondaryStructure.Provider.set(baseModelObj, mergedSecStruct);
              if (mdModelCell?.obj?.data) {
                ModelSecondaryStructure.Provider.set(mdModelCell.obj.data, mergedSecStruct);
              }
              for (const m of structureObj.models || [structureObj.model]) {
                if (m) ModelSecondaryStructure.Provider.set(m, mergedSecStruct);
              }
              mdStructureProps = await plugin
                .build()
                .to(structure)
                .apply(
                  StateTransforms.Model.CustomStructureProperties,
                  {
                    autoAttach: [SecondaryStructureProvider.descriptor.name],
                    properties: {
                      [SecondaryStructureProvider.descriptor.name]: {
                        type: { name: 'model', params: {} },
                      },
                    },
                  },
                  { state: { isGhost: true } }
                )
                .commit({ revertOnError: false });
            }
          }
        }
      }
      const structureProps = mdMode ? mdStructureProps : await plugin.builders.structure.insertStructureProperties(structure);
      const structureSelector = structureProps || structure;
      this._structureRef = structureSelector.ref;

      const structureCell = StateObjectRef.resolveAndCheck(plugin.state.data, structureSelector);
      if (!structureCell) {
        throw new Error(`Failed to resolve Mol* Structure cell for ${resolvedComplexId}`);
      }

      // Build ligand expression (targeted to resolvedLigandRes if present, else generic ligand query)
      const ligandExpr = resolvedLigandRes
        ? MS.struct.generator.atomGroups({
            'residue-test': MS.core.rel.eq([
              MS.struct.atomProperty.macromolecular.auth_comp_id(),
              resolvedLigandRes,
            ]),
          })
        : StructureSelectionQueries.ligand.expression;

      const ligandQuery = StructureSelectionQuery(`Ligand (${resolvedLigandRes || 'auto'})`, ligandExpr);

      // In MD mode, resolve pocket residue IDs statically from Frame 0 so Mol* never re-evaluates
      // a 5 A spatial octree around the ligand on every trajectory frame.
      const staticPocketExpr = mdMode
        ? buildStaticPocketExpression(
            extractPocketResidueKeysFromPdb(rawPdb, resolvedLigandRes, 5.0),
            ligandExpr
          )
        : null;

      // Surrounding pocket residues within 5.0 A of the ligand (whole residues, excluding ligand & waters)
      const pocketExpr =
        staticPocketExpr ||
        MS.struct.modifier.exceptBy({
          0: MS.struct.modifier.includeSurroundings({
            0: ligandExpr,
            radius: 5.0,
            'as-whole-residues': true,
          }),
          by: MS.struct.combinator.merge([
            ligandExpr,
            StructureSelectionQueries.water.expression,
          ]),
        });

      const roLoad = normalizeResidueOverrides(this._sceneAppearance?.residueOverrides);
      const structureDataObj = structureCell.obj?.data || null;
      let resolvedBaseLigandExpr = ligandExpr;
      if (structureDataObj && (ligandAtoms.length > 0 || resolvedLigandRes)) {
        const testLigSel = Script.getStructureSelection(ligandExpr, structureDataObj);
        if (StructureSelection.isEmpty(testLigSel)) {
          resolvedBaseLigandExpr = StructureSelectionQueries.ligand.expression;
        }
      }
      this._basePolymerExpr = StructureSelectionQueries.polymer.expression;
      this._baseLigandExpr = resolvedBaseLigandExpr;
      this._baseIonExpr = StructureSelectionQueries.ion.expression;
      this._basePocketExpr = ligandAtoms.length > 0 || resolvedLigandRes ? pocketExpr : null;
      this._dockedPocketExpr = null;
      this._dockedPocketSig = '';
      this._dockedPocketKeys = [];

      const effPolymerExpr = this._buildPolymerExprWithOverrides(roLoad);
      const effPocketExpr = this._buildPocketExprWithOverrides(roLoad);
      const effLigandExpr = this._buildLigandExprWithOverrides(roLoad);
      const effIonExpr = this._buildIonExprWithOverrides(roLoad);

      const polymerNode = await plugin
        .build()
        .to(structureCell)
        .apply(
          StateTransforms.Model.StructureComponent,
          {
            type: { name: 'expression', params: effPolymerExpr },
            nullIfEmpty: false,
            label: 'Polymer',
          },
          { tags: ['kite-polymer-comp'] }
        )
        .commit({ revertOnError: true });
      const polymerComp = polymerNode?.isOk ? polymerNode : await presetStaticComponent(plugin, structureCell, 'polymer');

      let ionComp = null;
      const hasIonsInStructure = structureDataObj
        ? !StructureSelection.isEmpty(Script.getStructureSelection(this._baseIonExpr, structureDataObj))
        : false;
      if (hasIonsInStructure) {
        const ionNode = await plugin
          .build()
          .to(structureCell)
          .apply(
            StateTransforms.Model.StructureComponent,
            {
              type: { name: 'expression', params: effIonExpr },
              nullIfEmpty: false,
              label: 'Ions / Metals',
            },
            { tags: ['kite-ion-comp'] }
          )
          .commit({ revertOnError: true });
        ionComp = ionNode?.isOk ? ionNode : await presetStaticComponent(plugin, structureCell, 'ion');
      } else {
        ionComp = await presetStaticComponent(plugin, structureCell, 'ion');
      }
      let ligandComp = null;
      if (ligandAtoms.length > 0 || resolvedLigandRes) {
        const ligNode = await plugin
          .build()
          .to(structureCell)
          .apply(
            StateTransforms.Model.StructureComponent,
            {
              type: { name: 'expression', params: effLigandExpr },
              nullIfEmpty: false,
              label: `Ligand (${resolvedLigandRes || 'auto'})`,
            },
            { tags: ['kite-ligand-comp'] }
          )
          .commit({ revertOnError: true });
        ligandComp = ligNode?.isOk ? ligNode : null;
        if (!ligandComp) {
          ligandComp = await plugin.builders.structure.tryCreateComponentFromSelection(
            structureCell,
            ligandQuery,
            `ligand-${resolvedLigandRes || 'main'}`
          );
        }
        if (!ligandComp) {
          ligandComp = await presetStaticComponent(plugin, structureCell, 'ligand');
        }
      }
      let pocketComp = null;
      if (!mdMode || Boolean(staticPocketExpr) || roLoad.sticks.length > 0) {
        const pocketNode = await plugin
          .build()
          .to(structureCell)
          .apply(
            StateTransforms.Model.StructureComponent,
            {
              type: { name: 'expression', params: effPocketExpr },
              nullIfEmpty: false,
              label: 'Binding Pocket (5 Å)',
            },
            { tags: ['kite-pocket-comp'] }
          )
          .commit({ revertOnError: true });
        pocketComp = pocketNode?.isOk ? pocketNode : null;
      }

      this._polymerCompRef = polymerComp?.ref || null;
      this._pocketCompRef = pocketComp?.ref || null;
      this._ligandCompRef = ligandComp?.ref || null;
      this._ionCompRef = ionComp?.ref || null;

      const reprBuilder = plugin.builders.structure.representation;
      const chainColorParams = {
        asymId: 'auth',
        palette: {
          name: 'colors',
          params: {
            list: {
              kind: 'set',
              colors: CHAIN_PALETTE_COLORS,
            },
          },
        },
      };

      const compSpec = this._sceneAppearance?.components || createDefaultSceneAppearance().components;
      const update = plugin.build();

      if (polymerComp) {
        const cartoonSel = reprBuilder.buildRepresentation(
          update,
          polymerComp,
          this._buildCartoonReprSpec(compSpec.cartoon, chainColorParams, { mdMode }),
          {
            tag: 'kite-cartoon',
            initialState: { isHidden: !this._reprState.cartoon },
          }
        );
        this._cartoonReprRef = cartoonSel.ref;

        if (!mdMode || this._reprState.surface) {
          const surfaceSel = reprBuilder.buildRepresentation(
            update,
            polymerComp,
            this._buildMolecularSurfaceSpec(compSpec.surface, chainColorParams),
            {
              tag: 'kite-surface',
              initialState: { isHidden: !this._reprState.surface },
            }
          );
          this._surfaceReprRef = surfaceSel.ref;
        } else {
          this._surfaceReprRef = null;
        }
      }

      if (pocketComp) {
        const pocketUniform = compSpec.pocket?.colorMode === 'uniform';
        const pocketCol = Color(parseHexColorInt(compSpec.pocket?.color, 0x64748b));
        const atomClip = this._buildCurrentClipProps(false);
        const pocketSel = reprBuilder.buildRepresentation(
          update,
          pocketComp,
          {
            type: 'ball-and-stick',
            typeParams: {
              material: toMolstarComponentMaterial(compSpec.pocket),
              sizeFactor: 0.14,
              sizeAspectRatio: 0.9,
              quality: mdMode ? 'lower' : 'auto',
              ignoreHydrogens: mdMode,
              clip: atomClip,
              solidInterior: true,
            },
            color: pocketUniform ? 'uniform' : 'element-symbol',
            colorParams: pocketUniform
              ? { value: pocketCol }
              : { carbonColor: { name: 'uniform', params: { value: pocketCol } } },
          },
          {
            tag: 'kite-pocket-sticks',
            initialState: { isHidden: !this._reprState.pocketSticks },
          }
        );
        this._pocketSticksReprRef = pocketSel.ref;
      }

      if (ligandComp) {
        const ligSpec = this._buildCrystalLigandReprSpec(
          compSpec.ligand,
          mdMode ? 'lower' : 'auto'
        );
        const ligSel = reprBuilder.buildRepresentation(
          update,
          ligandComp,
          ligSpec,
          {
            tag: 'kite-crystal-ligand',
            initialState: { isHidden: !this._reprState.ligand },
          }
        );
        this._crystalLigandReprRef = ligSel.ref;
        this._crystalLigandReprType = ligSpec.type;

        if (!mdMode) {
          const interSel = reprBuilder.buildRepresentation(
            update,
            ligandComp,
            {
              type: InteractionsRepresentationProvider,
              typeParams: {
                material: toMolstarComponentMaterial(compSpec.hbonds),
                includeParent: true,
                parentDisplay: 'between',
              },
              color: InteractionTypeColorThemeProvider,
            },
            {
              tag: 'kite-crystal-interactions',
              initialState: { isHidden: !this._reprState.hbonds },
            }
          );
          this._crystalInteractionsReprRef = interSel.ref;
        } else {
          this._crystalInteractionsReprRef = null;
        }
      }

      if (ionComp) {
        const metalUniform = compSpec.metals?.colorMode === 'uniform';
        const metalCol = Color(parseHexColorInt(compSpec.metals?.color, 0x94a3b8));
        const ionSel = reprBuilder.buildRepresentation(
          update,
          ionComp,
          {
            type: 'ball-and-stick',
            typeParams: {
              material: toMolstarComponentMaterial(compSpec.metals),
              sizeFactor: 0.46,
              quality: mdMode ? 'lower' : 'auto',
            },
            color: metalUniform ? 'uniform' : 'element-symbol',
            colorParams: metalUniform
              ? { value: metalCol }
              : { carbonColor: { name: 'uniform', params: { value: metalCol } } },
          },
          {
            tag: 'kite-ions',
            initialState: { isHidden: !this._reprState.metals },
          }
        );
        this._ionsReprRef = ionSel?.ref || null;
      }

      await update.commit({ revertOnError: true });
      this._rebuildSelectableEntityMeta();
      await this._syncOverpaintTransforms(roLoad);
      this._appliedOverridesSig = JSON.stringify(roLoad);

      // 1st synchronous tick commits meshes & populates boundingSphereVisible; focus queues cameraReset; 2nd tick resolves camera.transition & draws synchronously
      this._flushCanvasSync();
      this._focusBindingSiteImmediate(0, 11.5);
      this._flushCanvasSync();
      if (this._selectedResidues.length > 0) {
        this._syncSelectedResiduesVisual();
      }

      return {
        ligandCentroid: [...ligandCentroid],
        complexId: resolvedComplexId,
        ligandRes: resolvedLigandRes,
        ligandAtomCount: ligandAtoms.length,
        mdActive: mdMode,
        atomCount: mdMode ? this._mdAtomCount : undefined,
      };
  }

  async _removeStructureSubtree() {
    await this._removeSuperposeSubtree();
    this._mdFrameModelRef = null;
    this._mdActive = false;
    this._mdSecStruct = null;
    this._mdAtomCount = 0;
    this._mdFrameIndex = 0;
    this._mdTimePs = 0;
    this._mdCoordsVersion = 0;
    this._pendingMdFrame = null;
    if (!this.plugin || !this._structureDataRef) return;
    const ref = this._structureDataRef;
    this._structureDataRef = null;
    this._structureRef = null;
    this._polymerCompRef = null;
    this._pocketCompRef = null;
    this._ligandCompRef = null;
    this._ionCompRef = null;
    this._cartoonReprRef = null;
    this._surfaceReprRef = null;
    this._pocketSticksReprRef = null;
    this._cartoonOverpaintRef = null;
    this._pocketOverpaintRef = null;
    this._surfaceOverpaintRef = null;
    this._crystalLigandOverpaintRef = null;
    this._ionsOverpaintRef = null;
    this._basePolymerExpr = null;
    this._basePocketExpr = null;
    this._baseLigandExpr = null;
    this._baseIonExpr = null;
    this._dockedPocketExpr = null;
    this._dockedPocketSig = '';
    this._dockedPocketKeys = [];
    this._rawLoadedPdbText = '';
    this._appliedOverridesSig = '';
    this._selectableEntityMeta?.clear?.();
    this._crystalLigandReprRef = null;
    this._crystalLigandReprType = 'ball-and-stick';
    this._crystalInteractionsReprRef = null;
    this._ionsReprRef = null;

    if (
      this._ligandSurfaceProviderRef &&
      this.plugin.state.data.cells.has(this._ligandSurfaceProviderRef)
    ) {
      await PluginCommands.State.RemoveObject(this.plugin, {
        state: this.plugin.state.data,
        ref: this._ligandSurfaceProviderRef,
        removeParentGhosts: true,
      });
    }
    this._ligandSurfaceProviderRef = null;
    this._ligandSurfaceReprRef = null;
    this._hasLigandSurfaceData = false;
    this._lastLigandMeshChunk = null;
    this._lastLigandSurfaceOptions = null;

    if (this.plugin.state.data.cells.has(ref)) {
    await PluginCommands.State.RemoveObject(this.plugin, {
      state: this.plugin.state.data,
      ref,
      removeParentGhosts: true,
    });
  }
  }

  async _removeSuperposeSubtree() {
    if (!this.plugin || !this._superposeDataRef) return;
    const ref = this._superposeDataRef;
    this._superposeDataRef = null;
    this._superposeCartoonReprRef = null;
    this._superposeLigandReprRef = null;

    if (this.plugin.state.data.cells.has(ref)) {
      await PluginCommands.State.RemoveObject(this.plugin, {
        state: this.plugin.state.data,
        ref,
        removeParentGhosts: true,
      });
    }
  }

  /**
   * Loads a rigidly aligned mobile PDB structure as an independent translucent overlay
   * alongside the active reference structure without hijacking the camera.
   *
   * @param {string} alignedPdbText
   * @param {{ colorHex?: string, opacity?: number, visible?: boolean, showLigand?: boolean, label?: string }} [options]
   */
  async setSuperposeOverlay(alignedPdbText, options = {}) {
    const rawText = typeof alignedPdbText === 'string' ? alignedPdbText : '';
    if (!rawText.trim()) {
      await this.clearSuperposeOverlay();
      return false;
    }

    const colorHex = options.colorHex || this._superposeStyle.colorHex || '#d97706';
    const rawOpacity = Number(options.opacity ?? this._superposeStyle.opacity ?? 0.88);
    const opacity = Number.isFinite(rawOpacity) ? Math.min(1, Math.max(0.15, rawOpacity)) : 0.88;
    const visible = options.visible !== false;
    const showLigand = options.showLigand !== false;
    const label = options.label || 'Aligned Mobile';

    this._superposeStyle = { visible, opacity, colorHex, showLigand, label };
    this._superposePdbText = rawText;

    return this._enqueue(async () => {
      if (!this.plugin || this._disposed) {
        return false;
      }

      await this._removeSuperposeSubtree();
      const plugin = this.plugin;

      const dataNode = await plugin.builders.data.rawData(
        { data: rawText, label },
        { state: { isGhost: true } }
      );
      this._superposeDataRef = dataNode.ref;

      const trajectory = await plugin.builders.structure.parseTrajectory(dataNode, 'pdb');
      const model = await plugin.builders.structure.createModel(trajectory);
      const modelProps = await plugin.builders.structure.insertModelProperties(model);
      const structure = await plugin.builders.structure.createStructure(modelProps || model, {
        name: 'model',
        params: {},
      });
      const structureProps = await plugin.builders.structure.insertStructureProperties(structure);
      const structureSelector = structureProps || structure;
      const structureCell = StateObjectRef.resolveAndCheck(plugin.state.data, structureSelector);
      if (!structureCell) {
        await this._removeSuperposeSubtree();
        return false;
      }

      const polymerComp = await presetStaticComponent(plugin, structureCell, 'polymer');
      const ligandComp = showLigand ? await presetStaticComponent(plugin, structureCell, 'ligand') : null;

      const reprBuilder = plugin.builders.structure.representation;
      const accentColor = Color(parseHexColorInt(colorHex, 0xd97706));
      const update = plugin.build();

      if (polymerComp) {
        const cSel = reprBuilder.buildRepresentation(
          update,
          polymerComp,
          {
            type: 'cartoon',
            typeParams: { material: SCIENTIFIC_MATERIAL, alpha: opacity, quality: 'auto' },
            color: 'uniform',
            colorParams: { value: accentColor },
          },
          {
            tag: 'kite-superpose-cartoon',
            initialState: { isHidden: !visible },
          }
        );
        this._superposeCartoonReprRef = cSel.ref;
      }

      if (ligandComp) {
        const lSel = reprBuilder.buildRepresentation(
          update,
          ligandComp,
          {
            type: 'ball-and-stick',
            typeParams: {
              material: SCIENTIFIC_MATERIAL,
              alpha: opacity,
              sizeFactor: 0.24,
              sizeAspectRatio: 0.86,
            },
            color: 'element-symbol',
            colorParams: { carbonColor: { name: 'uniform', params: { value: accentColor } } },
          },
          {
            tag: 'kite-superpose-ligand',
            initialState: { isHidden: !visible },
          }
        );
        this._superposeLigandReprRef = lSel.ref;
      }

      await update.commit({ revertOnError: true });
      this._flushCanvasSync();
      return true;
    });
  }

  /**
   * Updates superpose overlay visibility, opacity, or tint color without losing alignment state.
   * @param {{ visible?: boolean, opacity?: number, colorHex?: string }} [style]
   */
  async setSuperposeOverlayStyle(style = {}) {
    const prev = this._superposeStyle;
    const rawOpacity = style.opacity !== undefined ? Number(style.opacity) : prev.opacity;
    const opacity = Number.isFinite(rawOpacity) ? Math.min(1, Math.max(0.15, rawOpacity)) : prev.opacity;
    const colorHex = style.colorHex || prev.colorHex;
    const visible = style.visible !== undefined ? Boolean(style.visible) : prev.visible;
    const needsRebuild =
      Math.abs(opacity - prev.opacity) > 1e-4 ||
      String(colorHex).toLowerCase() !== String(prev.colorHex).toLowerCase();

    this._superposeStyle = {
      ...prev,
      visible,
      opacity,
      colorHex,
    };

    if (!this.plugin || this._disposed || !this._superposePdbText) {
      return { ...this._superposeStyle };
    }

    if (needsRebuild) {
      await this.setSuperposeOverlay(this._superposePdbText, this._superposeStyle);
      return { ...this._superposeStyle };
    }

    return this._enqueue(async () => {
      if (!this.plugin || this._disposed) return { ...this._superposeStyle };
      const state = this.plugin.state.data;
      if (this._superposeCartoonReprRef && state.cells.has(this._superposeCartoonReprRef)) {
        setSubtreeVisibility(state, this._superposeCartoonReprRef, !visible);
      }
      if (this._superposeLigandReprRef && state.cells.has(this._superposeLigandReprRef)) {
        setSubtreeVisibility(state, this._superposeLigandReprRef, !visible);
      }
      this._flushCanvasSync();
      return { ...this._superposeStyle };
    });
  }

  /**
   * Removes the superpose overlay subtree and clears cached aligned PDB text.
   */
  async clearSuperposeOverlay() {
    this._superposePdbText = null;
    return this._enqueue(async () => {
      if (!this.plugin || this._disposed) return false;
      await this._removeSuperposeSubtree();
      this._flushCanvasSync();
      return true;
    });
  }

  _getCurrentStructureData() {
    if (!this.plugin || !this._structureRef) return null;
    const cell = this.plugin.state.data.cells.get(this._structureRef);
    return cell?.obj?.data || null;
  }

  _focusBindingSiteImmediate(durationMs = 240, extraRadius = 8.5) {
    if (!this.plugin) return false;
    const structureData = this._getCurrentStructureData();
    if (!structureData) return false;

    if (this._ligandRes) {
      const sel = Script.getStructureSelection(
        (Q) =>
          Q.struct.modifier.includeSurroundings({
            0: Q.struct.generator.atomGroups({
              'residue-test': Q.core.rel.eq([
                Q.struct.atomProperty.macromolecular.auth_comp_id(),
                this._ligandRes,
              ]),
            }),
            radius: 5.0,
            'as-whole-residues': true,
          }),
        structureData
      );
      const loci = StructureSelection.toLociWithSourceUnits(sel);
      if (!StructureSelection.isEmpty(sel)) {
        this.plugin.managers.camera.focusLoci(loci, {
          durationMs,
          extraRadius,
        });
        return true;
      }
    }

    this.plugin.managers.camera.reset(undefined, durationMs);
    return true;
  }

  _syncVisibilityFromReprState() {
    if (!this.plugin || this._disposed) return;
    const state = this.plugin.state.data;
    const ro = normalizeResidueOverrides(this._sceneAppearance?.residueOverrides);
    const hiddenSet = new Set(ro.hidden);
    const dockedActive = Boolean(this._activeDockedCrystalCoords);
    const dockedMeta = dockedActive ? this._getActiveDockedLigandMeta() : null;
    const crystalMeta = this._getCrystalRefLigandMeta();
    const isDockedHidden = Boolean(dockedMeta && hiddenSet.has(dockedMeta.key));
    const isCrystalHidden = Boolean(crystalMeta && hiddenSet.has(crystalMeta.key));
    const activeLigHidden = dockedActive ? isDockedHidden : isCrystalHidden;

    if (this._cartoonReprRef && state.cells.has(this._cartoonReprRef)) {
      setSubtreeVisibility(state, this._cartoonReprRef, !this._reprState.cartoon);
    }
    if (this._surfaceReprRef && state.cells.has(this._surfaceReprRef)) {
      setSubtreeVisibility(state, this._surfaceReprRef, !this._reprState.surface);
    }
    if (this._pocketSticksReprRef && state.cells.has(this._pocketSticksReprRef)) {
      setSubtreeVisibility(state, this._pocketSticksReprRef, !this._reprState.pocketSticks);
    }
    if (this._ionsReprRef && state.cells.has(this._ionsReprRef)) {
      setSubtreeVisibility(state, this._ionsReprRef, !this._reprState.metals);
    }

    const hideCrystal = Boolean(this._suppressCrystalLigand);
    const showLigSurf = Boolean(
      this._reprState.ligand &&
        !activeLigHidden &&
        (!hideCrystal || dockedActive) &&
        this._sceneAppearance?.ligandStyle === 'surface' &&
        this._hasLigandSurfaceData
    );
    if (dockedActive) {
      if (this._poseShapeReprRef && state.cells.has(this._poseShapeReprRef)) {
        const showPoseLig = Boolean(this._reprState.ligand && !isDockedHidden);
        const showPoseHb = Boolean(this._reprState.hbonds && !isDockedHidden);
        setSubtreeVisibility(state, this._poseShapeReprRef, !showPoseLig && !showPoseHb);
      }
      if (this._crystalRefShapeReprRef && state.cells.has(this._crystalRefShapeReprRef)) {
        const showCrystalRef = Boolean(
          this._hasCrystalReference &&
            this._showCrystalReference &&
            this._reprState.crystalLigand &&
            !isCrystalHidden
        );
        setSubtreeVisibility(state, this._crystalRefShapeReprRef, !showCrystalRef);
      }
      if (this._crystalLigandReprRef && state.cells.has(this._crystalLigandReprRef)) {
        setSubtreeVisibility(state, this._crystalLigandReprRef, true);
      }
      if (this._crystalInteractionsReprRef && state.cells.has(this._crystalInteractionsReprRef)) {
        setSubtreeVisibility(state, this._crystalInteractionsReprRef, true);
      }
    } else {
      if (this._poseShapeReprRef && state.cells.has(this._poseShapeReprRef)) {
        setSubtreeVisibility(state, this._poseShapeReprRef, true);
      }
      if (this._crystalRefShapeReprRef && state.cells.has(this._crystalRefShapeReprRef)) {
        setSubtreeVisibility(state, this._crystalRefShapeReprRef, true);
      }
      if (this._crystalLigandReprRef && state.cells.has(this._crystalLigandReprRef)) {
        setSubtreeVisibility(state, this._crystalLigandReprRef, hideCrystal || !this._reprState.ligand || showLigSurf);
      }
      if (this._crystalInteractionsReprRef && state.cells.has(this._crystalInteractionsReprRef)) {
        setSubtreeVisibility(state, this._crystalInteractionsReprRef, hideCrystal || !this._reprState.hbonds || isCrystalHidden);
      }
    }
    if (this._ligandSurfaceReprRef && state.cells.has(this._ligandSurfaceReprRef)) {
      setSubtreeVisibility(state, this._ligandSurfaceReprRef, !showLigSurf);
    }
    this._flushCanvasSync();
  }

  async _syncDiscoveryLayer(key, { label, spheres = [], cylinders = [], meshes = [], alpha = 0.85 } = {}) {
    if (!this.plugin || this._disposed) return;
    const plugin = this.plugin;
    const state = plugin.state.data;
    const entry = this._discoveryOverlays.get(key) || { providerRef: null, reprRef: null };
    const hasExisting =
      entry.providerRef &&
      state.cells.has(entry.providerRef) &&
      entry.reprRef &&
      state.cells.has(entry.reprRef);

    if (spheres.length === 0 && cylinders.length === 0 && meshes.length === 0) {
      if (hasExisting) {
        setSubtreeVisibility(state, entry.reprRef, true);
      }
      plugin.canvas3d?.requestDraw(true);
      return;
    }

    const payload = { label: label || key, spheres, cylinders, meshes };
    if (!hasExisting) {
      const builder = plugin.build();
      const providerNode = builder
        .to(StateTransform.RootRef)
        .apply(KiteDiscoveryOverlayShapeTransform, payload, { state: { isGhost: true } });
      const reprNode = providerNode.apply(StateTransforms.Representation.ShapeRepresentation3D, {
        alpha,
        material: SCIENTIFIC_MATERIAL,
        doubleSided: true,
      });
      this._discoveryOverlays.set(key, {
        providerRef: providerNode.ref,
        reprRef: reprNode.ref,
      });
      await builder.commit({ revertOnError: true });
    } else {
      const builder = plugin.build();
      builder.to(entry.providerRef).update(payload);
      await builder.commit({ revertOnError: true });
      setSubtreeVisibility(state, entry.reprRef, false);
    }
    this._flushCanvasSync();
  }

  async _syncDensityWireframeLayer(key, { label, layers = [], alpha = 0.9 } = {}) {
    if (!this.plugin || this._disposed) return;
    const plugin = this.plugin;
    const state = plugin.state.data;
    const entry = this._discoveryOverlays.get(key) || { providerRef: null, reprRef: null };
    const hasExisting =
      entry.providerRef &&
      state.cells.has(entry.providerRef) &&
      entry.reprRef &&
      state.cells.has(entry.reprRef);

    const nonEmpty = (Array.isArray(layers) ? layers : []).filter(
      (l) => Array.isArray(l?.edge_coords) && l.edge_coords.length >= 6
    );
    if (nonEmpty.length === 0) {
      if (hasExisting) {
        setSubtreeVisibility(state, entry.reprRef, true);
      }
      plugin.canvas3d?.requestDraw(true);
      return;
    }

    const payload = { label: label || 'Electron Density Wireframe', layers: nonEmpty };
    if (!hasExisting) {
      const builder = plugin.build();
      const providerNode = builder
        .to(StateTransform.RootRef)
        .apply(KiteDensityWireframeShapeTransform, payload, { state: { isGhost: true } });
      const reprNode = providerNode.apply(StateTransforms.Representation.ShapeRepresentation3D, {
        alpha,
        sizeFactor: 1.5,
      });
      this._discoveryOverlays.set(key, {
        providerRef: providerNode.ref,
        reprRef: reprNode.ref,
      });
      await builder.commit({ revertOnError: true });
    } else {
      const builder = plugin.build();
      builder.to(entry.providerRef).update(payload);
      await builder.commit({ revertOnError: true });
      setSubtreeVisibility(state, entry.reprRef, false);
    }
    this._flushCanvasSync();
  }

  async setMutationOverlay(report) {
    return this._enqueue(async () => {
      if (!report) {
        await this._syncDiscoveryLayer('mutation', { label: 'Point Mutation Overlay', spheres: [], cylinders: [] });
        return;
      }
      const spheres = [];
      const cylinders = [];
      const atoms = Array.isArray(report.mutated_atoms) ? report.mutated_atoms : [];
      const elemColor = (el) => {
        const u = String(el || 'C').toUpperCase();
        if (u === 'O') return 0xef4444;
        if (u === 'N') return 0x2563eb;
        if (u === 'S') return 0xd97706;
        return 0x7c3aed; // distinct violet carbons for mutant side-chain preview
      };
      for (const a of atoms) {
        spheres.push({
          coords: a.coords,
          radius: 0.34,
          color: elemColor(a.elem),
          label: `${report.short_label || 'Mutant'} · ${a.atom_name}`,
        });
      }
      // Covalent bonds between mutated side-chain heavy atoms (<= 1.95 A)
      for (let i = 0; i < atoms.length; i++) {
        for (let j = i + 1; j < atoms.length; j++) {
          const a = atoms[i].coords;
          const b = atoms[j].coords;
          const d = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
          if (d > 0.6 && d <= 1.95) {
            cylinders.push({
              a,
              b,
              radius: 0.13,
              color: 0x7c3aed,
              dashed: false,
              label: `${report.short_label || 'Mutant'} side chain`,
            });
          }
        }
      }
      for (const c of report.clashes || []) {
        cylinders.push({
          a: c.atom_a_coords,
          b: c.atom_b_coords,
          radius: 0.10,
          color: 0xdc2626,
          dashed: true,
          label: `Clash ${c.protein_atom} ↔ ${c.partner_label} (${Number(c.distance_angstrom || 0).toFixed(2)} Å)`,
        });
      }
      await this._syncDiscoveryLayer('mutation', {
        label: `Mutation ${report.short_label || ''}`,
        spheres,
        cylinders,
        alpha: 0.92,
      });
    });
  }

  async clearMutationOverlay() {
    return this.setMutationOverlay(null);
  }

  async setPocketOverlay(pockets = []) {
    return this._enqueue(async () => {
      const spheres = [];
      const list = Array.isArray(pockets) ? pockets : [];
      for (const p of list) {
        const dScore = Number(p.druggability_score ?? 0);
        const color = dScore >= 0.65 ? 0x10b981 : dScore >= 0.4 ? 0x0b63ce : 0x64748b;
        const pts = Array.isArray(p.alpha_spheres) && p.alpha_spheres.length > 0
          ? p.alpha_spheres
          : (Array.isArray(p.center) ? [{ coords: p.center, radius: 1.8 }] : []);
        for (const s of pts) {
          spheres.push({
            coords: s.coords || s,
            radius: Number(s.radius ?? 1.25),
            color,
            label: `Pocket #${p.rank} · Drug ${dScore.toFixed(2)} · ${Math.round(Number(p.volume_angstrom3 || 0))} Å³`,
          });
        }
      }
      await this._syncDiscoveryLayer('pockets', {
        label: 'Pocket Hunter Cavities',
        spheres,
        cylinders: [],
        alpha: 0.44,
      });
    });
  }

  async setPharmacophoreOverlay(features = []) {
    return this._enqueue(async () => {
      const colorMap = {
        hbd: 0x06b6d4,
        hba: 0xf43f5e,
        aromatic: 0x8b5cf6,
        hydrophobic: 0xf59e0b,
        cationic: 0x2563eb,
        anionic: 0xdc2626,
        halogen: 0x10b981,
        metal: 0x14b8a6,
      };
      const spheres = (Array.isArray(features) ? features : []).map((f) => ({
        coords: f.coords,
        radius: Number(f.tolerance_angstrom ?? 1.2),
        color: colorMap[String(f.kind || '').toLowerCase()] ?? 0x0b63ce,
        label: `${String(f.kind || 'FEAT').toUpperCase()} · ${f.label || ''} (${Math.round(Number(f.weight ?? 1) * 100)}%)`,
      }));
      await this._syncDiscoveryLayer('pharmacophore', {
        label: '3D Pharmacophore Features',
        spheres,
        cylinders: [],
        alpha: 0.42,
      });
    });
  }

  async setDensityOverlay(report, { style = 'wireframe', show2fofc = true, showFofc = true, showPeaks = true } = {}) {
    return this._enqueue(async () => {
      if (!report) {
        await this._syncDensityWireframeLayer('density-wire', { layers: [] });
        await this._syncDiscoveryLayer('density-surf', { label: 'Density Surface', meshes: [] });
        await this._syncDiscoveryLayer('density-peaks', { label: 'Fo-Fc Peaks', spheres: [] });
        return;
      }

      const activeContours = [];
      if (show2fofc && report.contour_2fofc) activeContours.push(report.contour_2fofc);
      if (showFofc && report.contour_fofc_pos) activeContours.push(report.contour_fofc_pos);
      if (showFofc && report.contour_fofc_neg) activeContours.push(report.contour_fofc_neg);

      if (style === 'surface') {
        await this._syncDensityWireframeLayer('density-wire', { layers: [] });
        const meshes = activeContours
          .filter((c) => Array.isArray(c.vertices) && Array.isArray(c.indices) && c.indices.length >= 3)
          .map((c) => ({
            vertices: c.vertices,
            indices: c.indices,
            color: c.color_hex ?? 0x2563eb,
            label: c.label || 'Density Isosurface',
          }));
        await this._syncDiscoveryLayer('density-surf', {
          label: 'Electron Density Surface',
          meshes,
          alpha: 0.34,
        });
      } else {
        await this._syncDiscoveryLayer('density-surf', { label: 'Density Surface', meshes: [] });
        await this._syncDensityWireframeLayer('density-wire', {
          label: 'Electron Density Wireframe',
          layers: activeContours,
          alpha: 0.92,
        });
      }

      const peakSpheres = showPeaks && Array.isArray(report.diff_peaks)
        ? report.diff_peaks.map((pk) => ({
            coords: pk.coords,
            radius: 0.42,
            color: pk.kind === 'negative_clash' ? 0xdc2626 : 0x16a34a,
            label: `${pk.kind === 'negative_clash' ? '-Fo-Fc Clash' : '+Fo-Fc Unmodeled'} (${Number(pk.sigma).toFixed(1)}σ) near ${pk.nearest_label}`,
          }))
        : [];
      await this._syncDiscoveryLayer('density-peaks', {
        label: 'Fo-Fc Difference Peaks',
        spheres: peakSpheres,
        alpha: 0.85,
      });
    });
  }

  async setHydrositeOverlay(sites = [], { showUnhappy = true, showHappy = true, showNeutral = false } = {}) {
    return this._enqueue(async () => {
      const list = Array.isArray(sites) ? sites : [];
      const spheres = [];
      for (const s of list) {
        const cls = String(s.classification || '');
        if (cls === 'unhappy_displaceable' && !showUnhappy) continue;
        if (cls === 'happy_structural' && !showHappy) continue;
        if (cls === 'neutral' && !showNeutral) continue;
        const color =
          cls === 'unhappy_displaceable'
            ? 0xdc2626
            : cls === 'happy_structural'
              ? 0x0b63ce
              : 0xd97706;
        const isThermo = Boolean(s.is_thermodynamic_estimate);
        const dg = Number(s.delta_g_kcal_mol ?? 0);
        const sc = Number(s.site_score ?? 0);
        const metricLabel = isThermo
          ? `ΔG ${dg >= 0 ? '+' : ''}${dg.toFixed(2)} kcal/mol`
          : `Score ${sc >= 0 ? '+' : ''}${sc.toFixed(2)} (static)`;
        spheres.push({
          coords: s.coords,
          radius: Math.max(0.55, Math.min(1.15, Number(s.radius ?? 0.82))),
          color,
          label: `${s.site_id || 'W'} · ${metricLabel} (${cls.replace('_', ' ')})`,
        });
      }
      await this._syncDiscoveryLayer('hydrosite', {
        label: 'HydroSite Pocket Waters',
        spheres,
        cylinders: [],
        alpha: 0.72,
      });
    });
  }

  async setStrainOverlay(torsions = []) {
    return this._enqueue(async () => {
      const list = Array.isArray(torsions) ? torsions : [];
      const cylinders = [];
      for (const t of list) {
        if (!Array.isArray(t.atom_a_coords) || !Array.isArray(t.atom_b_coords)) continue;
        const sev = String(t.severity || 'relaxed');
        const color = sev === 'strained' ? 0xdc2626 : sev === 'moderate' ? 0xf59e0b : 0x10b981;
        const radius = sev === 'strained' ? 0.16 : sev === 'moderate' ? 0.125 : 0.095;
        cylinders.push({
          a: t.atom_a_coords,
          b: t.atom_b_coords,
          radius,
          color,
          dashed: false,
          label: `${t.bond_label || 'Torsion'} · ${Number(t.dihedral_deg ?? 0).toFixed(0)}° (${Number(t.strain_kcal_mol ?? 0).toFixed(2)} kcal/mol, ${sev})`,
        });
      }
      await this._syncDiscoveryLayer('strain', {
        label: 'Conformational Torsion Strain',
        spheres: [],
        cylinders,
        alpha: 0.92,
      });
    });
  }

  async clearDiscoveryOverlays() {
    return this._enqueue(async () => {
      for (const key of ['mutation', 'pockets', 'pharmacophore', 'density-surf', 'density-peaks', 'hydrosite', 'strain']) {
        await this._syncDiscoveryLayer(key, { label: key, spheres: [], cylinders: [], meshes: [] });
      }
      await this._syncDensityWireframeLayer('density-wire', { layers: [] });
    });
  }

  /**
   * Toggles protein cartoon, molecular surface, pocket residue sticks, ligand, H-bonds, metals,
   * and optional ligand representation style (`ligandStyle`, `ligandSurfaceMode`, etc.) cleanly.
   *
   * @param {{ cartoon?: boolean, surface?: boolean, pocket?: boolean, pocketSticks?: boolean, ligand?: boolean, hbonds?: boolean, metals?: boolean, ligandStyle?: string }} [flags]
   */
  setRepresentations(flags = {}) {
    const prev = this._sceneAppearance;
    this._sceneAppearance = mergeRepresentationsIntoAppearance(this._sceneAppearance, flags);
    this._reprState = extractRepresentationsFromAppearance(this._sceneAppearance);
    if (this._hasCrystalReference && prev?.components?.crystalLigand?.visible !== this._reprState.crystalLigand) {
      this._showCrystalReference = Boolean(this._reprState.crystalLigand);
    }
    this._syncVisibilityFromReprState();

    const styleChanged =
      prev?.ligandStyle !== this._sceneAppearance.ligandStyle ||
      prev?.crystalLigandStyle !== this._sceneAppearance.crystalLigandStyle ||
      prev?.ligandSurfaceColorMode !== this._sceneAppearance.ligandSurfaceColorMode ||
      prev?.ligandSurfaceOpacity !== this._sceneAppearance.ligandSurfaceOpacity;

    if (this.plugin && !this._disposed) {
      if (this._mdActive && this._polymerCompRef) {
        const hasSurfaceNode = Boolean(
          this._surfaceReprRef && this.plugin.state.data.cells.has(this._surfaceReprRef)
        );
        if (this._reprState.surface !== hasSurfaceNode || styleChanged) {
          void this.applySceneAppearance(this._sceneAppearance);
        }
      } else if (styleChanged && this._ligandCompRef && !this._activeDockedCrystalCoords) {
        void this.applySceneAppearance(this._sceneAppearance);
      }
    }

    if (
      this.plugin &&
      !this._disposed &&
      this._activeDockedCrystalCoords &&
      ((this._poseShapeProviderRef && this.plugin.state.data.cells.has(this._poseShapeProviderRef)) ||
        (this._crystalRefShapeProviderRef &&
          this.plugin.state.data.cells.has(this._crystalRefShapeProviderRef)))
    ) {
      this._enqueue(() => this._updatePoseShapeAppearance());
    }
    this._renderFrontFogOverlay();

    return { ...this._reprState };
  }

  _getEffectiveLigandColorInt(ligComp = this._sceneAppearance?.components?.ligand) {
    return parseHexColorInt(ligComp?.color, 0xd97706);
  }

  _buildCrystalLigandReprSpec(ligCompSpec, reprQuality = 'auto') {
    const style = String(this._sceneAppearance?.ligandStyle || 'ball-and-stick').trim().toLowerCase();
    const ligUniform = ligCompSpec?.colorMode === 'uniform';
    const ligCol = Color(parseHexColorInt(ligCompSpec?.color, 0xd97706));
    const color = ligUniform ? 'uniform' : 'element-symbol';
    const colorParams = ligUniform
      ? { value: ligCol }
      : { carbonColor: { name: 'uniform', params: { value: ligCol } } };
    const material = toMolstarComponentMaterial(ligCompSpec);
    const atomClip = this._buildCurrentClipProps(false);

    if (style === 'spacefill') {
      return {
        type: 'spacefill',
        typeParams: {
          material,
          sizeFactor: 1.0,
          quality: reprQuality,
          clip: atomClip,
          solidInterior: true,
        },
        size: 'physical',
        color,
        colorParams,
      };
    }
    if (style === 'sticks' || style === 'surface') {
      return {
        type: 'ball-and-stick',
        typeParams: {
          material,
          sizeFactor: 0.16,
          sizeAspectRatio: 1.0,
          multipleBonds: 'off',
          aromaticBonds: false,
          quality: reprQuality,
          clip: atomClip,
          solidInterior: true,
        },
        size: 'uniform',
        sizeParams: { value: 1.0 },
        color,
        colorParams,
      };
    }
    if (style === 'wire') {
      return {
        type: 'ball-and-stick',
        typeParams: {
          material,
          sizeFactor: 0.062,
          sizeAspectRatio: 1.0,
          multipleBonds: 'off',
          aromaticBonds: false,
          quality: reprQuality,
          clip: atomClip,
          solidInterior: true,
        },
        size: 'uniform',
        sizeParams: { value: 1.0 },
        color,
        colorParams,
      };
    }
    return {
      type: 'ball-and-stick',
      typeParams: {
        material,
        sizeFactor: 0.30,
        sizeAspectRatio: 0.86,
        quality: reprQuality,
        clip: atomClip,
        solidInterior: true,
      },
      color,
      colorParams,
    };
  }

  async _applyLigandSurfacePayload(meshChunk, options = {}) {
    if (!this.plugin || this._disposed) return false;
    const plugin = this.plugin;
    const state = plugin.state.data;
    const centroid = Array.isArray(options.centroid) && options.centroid.length >= 3
      ? options.centroid
      : this._ligandCentroid;
    const ligComp = this._sceneAppearance?.components?.ligand;
    const rawColorMode = options.colorMode ?? this._sceneAppearance?.ligandSurfaceColorMode ?? 'polarity';
    const colorMode = ligComp?.colorMode === 'uniform' ? 'uniform' : rawColorMode;
    const uniformColor = parseHexColorInt(
      options.uniformColor ?? this._getEffectiveLigandColorInt(),
      0x10b981
    );
    const defaultSurfOp = Math.min(
      Number(ligComp?.opacity ?? 1.0),
      Number(this._sceneAppearance?.ligandSurfaceOpacity ?? 1.0)
    );
    const rawOpacity = Number(options.opacity ?? defaultSurfOp);
    const opacity = Number.isFinite(rawOpacity) ? Math.min(1.0, Math.max(0.10, rawOpacity)) : 1.0;
    const ligMaterial = toMolstarComponentMaterial(ligComp);
    const transBackfaces = opacity < 0.99 ? 'on' : 'off';

    const payload = {
      positions: meshChunk.positions,
      normals: meshChunk.normals,
      indices: meshChunk.indices,
      polarity: meshChunk.vertexSasa || [],
      centroid: [Number(centroid[0] || 0), Number(centroid[1] || 0), Number(centroid[2] || 0)],
      colorMode,
      uniformColor,
    };

    const hasExisting =
      this._ligandSurfaceProviderRef &&
      state.cells.has(this._ligandSurfaceProviderRef) &&
      this._ligandSurfaceReprRef &&
      state.cells.has(this._ligandSurfaceReprRef);

    const surfaceClip = this._buildCurrentClipProps(true);
    const builder = plugin.build();
    if (!hasExisting) {
      const provider = builder
        .to(StateTransform.RootRef)
        .apply(KiteLigandSurfaceTransform, payload, { state: { isGhost: true } });
      const repr = provider.apply(StateTransforms.Representation.ShapeRepresentation3D, {
        alpha: opacity,
        material: ligMaterial,
        doubleSided: true,
        transparentBackfaces: transBackfaces,
        clip: surfaceClip,
        solidInterior: true,
      });
      this._ligandSurfaceProviderRef = provider.ref;
      this._ligandSurfaceReprRef = repr.ref;
    } else {
      builder.to(this._ligandSurfaceProviderRef).update(payload);
      builder.to(this._ligandSurfaceReprRef).update({
        alpha: opacity,
        material: ligMaterial,
        doubleSided: true,
        transparentBackfaces: transBackfaces,
        clip: surfaceClip,
        solidInterior: true,
      });
    }
    this._hasLigandSurfaceData = true;
    await builder.commit({ revertOnError: true });
    if (this._activeDockedCrystalCoords) {
      await this._updatePoseShapeAppearance();
    } else {
      this._syncVisibilityFromReprState();
    }
    return true;
  }

  /**
   * Renders a pure-Rust watertight ligand molecular surface (`MeshChunk`) in Mol*.
   * Offsets centered Rust coordinates by `centroid` into crystal PDB space.
   *
   * @param {object | null} meshChunk
   * @param {{ centroid?: number[], colorMode?: 'polarity'|'uniform', uniformColor?: string|number, opacity?: number }} [options]
   * @returns {Promise<boolean>}
   */
  async setLigandSurfaceMesh(meshChunk, options = {}) {
    this._lastLigandMeshChunk = meshChunk || null;
    this._lastLigandSurfaceOptions = { ...options };
    return this._enqueue(async () => {
      if (!meshChunk || !meshChunk.positions?.length || !meshChunk.indices?.length) {
        this._hasLigandSurfaceData = false;
        this._syncVisibilityFromReprState();
        return false;
      }
      return this._applyLigandSurfacePayload(meshChunk, options);
    });
  }

  /**
   * Hides and clears cached ligand molecular surface data from Mol*.
   */
  async clearLigandSurfaceMesh() {
    this._lastLigandMeshChunk = null;
    this._lastLigandSurfaceOptions = null;
    return this._enqueue(async () => {
      this._hasLigandSurfaceData = false;
      if (
        this.plugin &&
        !this._disposed &&
        this._ligandSurfaceReprRef &&
        this.plugin.state.data.cells.has(this._ligandSurfaceReprRef)
      ) {
        setSubtreeVisibility(this.plugin.state.data, this._ligandSurfaceReprRef, true);
        if (this._activeDockedCrystalCoords) {
          await this._updatePoseShapeAppearance();
        } else {
          this._syncVisibilityFromReprState();
        }
        this._flushCanvasSync();
      }
      return true;
    });
  }

  async _updatePoseShapeAppearance() {
    if (!this.plugin || this._disposed || !this._activeDockedCrystalCoords) {
      return;
    }
    const state = this.plugin.state.data;
    const comp = this._sceneAppearance?.components || {};
    const ro = normalizeResidueOverrides(this._sceneAppearance?.residueOverrides);
    const hiddenSet = new Set(ro.hidden);
    const dockedMeta = this._getActiveDockedLigandMeta();
    const crystalMeta = this._getCrystalRefLigandMeta();
    const isDockedHidden = Boolean(dockedMeta && hiddenSet.has(dockedMeta.key));
    const isCrystalHidden = Boolean(crystalMeta && hiddenSet.has(crystalMeta.key));
    const dockedColorOverride = dockedMeta && !isDockedHidden ? ro.colors?.[dockedMeta.key] : null;
    const crystalColorOverride = crystalMeta && !isCrystalHidden ? ro.colors?.[crystalMeta.key] : null;
    const builder = this.plugin.build();
    let didQueue = false;

    if (this._poseShapeProviderRef && state.cells.has(this._poseShapeProviderRef)) {
      const shapePayload = {
        coords: Array.from(this._activeDockedCrystalCoords),
        atoms: this._activePoseAtoms || this._baseLigandAtoms || [],
        bonds: this._activePoseBonds || this._baseLigandBonds || [],
        polarReceptorAtoms: this._polarReceptorAtoms,
        showLigand: Boolean(this._reprState.ligand && !isDockedHidden),
        showHbonds: Boolean(this._reprState.hbonds && !isDockedHidden),
        hideLigandAtomsForSurface: Boolean(
          this._hasLigandSurfaceData && this._sceneAppearance?.ligandStyle === 'surface'
        ),
        ligandStyle: this._sceneAppearance?.ligandStyle || 'ball-and-stick',
        ligandColorMode: dockedColorOverride ? 'uniform' : (comp.ligand?.colorMode || 'cpk'),
        ligandCarbonColor: dockedColorOverride
          ? parseHexColorInt(dockedColorOverride, 0xd97706)
          : parseHexColorInt(comp.ligand?.color, 0xd97706),
        hbondColor: parseHexColorInt(comp.hbonds?.color, 0x0284c7),
        crystalRmsd: this._activeCrystalRmsd,
      };
      builder.to(this._poseShapeProviderRef).update(shapePayload);
      if (this._poseShapeReprRef && state.cells.has(this._poseShapeReprRef)) {
        builder.to(this._poseShapeReprRef).update({
          alpha: comp.ligand?.opacity ?? 1.0,
          material: toMolstarComponentMaterial(comp.ligand),
          quality: 'high',
        });
      }
      didQueue = true;
    }

    if (
      this._hasCrystalReference &&
      this._crystalRefShapeProviderRef &&
      state.cells.has(this._crystalRefShapeProviderRef)
    ) {
      const crystalPayload = {
        coords: this._baseCrystalCoords ? Array.from(this._baseCrystalCoords) : [],
        atoms: this._baseLigandAtoms || [],
        bonds: this._baseLigandBonds || [],
        showCrystalLigand: Boolean(this._showCrystalReference && this._reprState.crystalLigand && !isCrystalHidden),
        crystalLigandStyle: this._sceneAppearance?.crystalLigandStyle || 'sticks',
        colorMode: crystalColorOverride ? 'uniform' : (comp.crystalLigand?.colorMode || 'uniform'),
        carbonColor: crystalColorOverride
          ? parseHexColorInt(crystalColorOverride, 0xd97706)
          : parseHexColorInt(comp.crystalLigand?.color, 0xd97706),
      };
      builder.to(this._crystalRefShapeProviderRef).update(crystalPayload);
      if (this._crystalRefShapeReprRef && state.cells.has(this._crystalRefShapeReprRef)) {
        builder.to(this._crystalRefShapeReprRef).update({
          alpha: comp.crystalLigand?.opacity ?? 1.0,
          material: toMolstarComponentMaterial(comp.crystalLigand),
          quality: 'high',
        });
      }
      didQueue = true;
    }

    if (didQueue) {
      await builder.commit({ revertOnError: true });
    }
    this._syncVisibilityFromReprState();
    this._syncSelectedResiduesVisual();
  }

  /**
   * Toggles visibility of the co-crystallized reference ligand overlay during redocking.
   *
   * @param {boolean} visible
   * @returns {Promise<boolean>}
   */
  async setShowCrystalReference(visible) {
    return this._enqueue(async () => {
      const nextVis = Boolean(visible);
      this._sceneAppearance = normalizeSceneAppearance({
        ...this._sceneAppearance,
        components: {
          ...this._sceneAppearance.components,
          crystalLigand: {
            ...this._sceneAppearance.components?.crystalLigand,
            visible: nextVis,
          },
        },
      });
      this._reprState = extractRepresentationsFromAppearance(this._sceneAppearance);
      if (!this.plugin || this._disposed || !this._activeDockedCrystalCoords) {
        this._showCrystalReference = nextVis && this._hasCrystalReference;
        return false;
      }
      const poseAtoms = this._activePoseAtoms || this._baseLigandAtoms || [];
      const canShowRef =
        this._hasCrystalReference ||
        (poseAtoms === this._baseLigandAtoms &&
          Boolean(this._baseCrystalCoords && this._baseCrystalCoords.length >= poseAtoms.length * 3));
      this._hasCrystalReference = canShowRef;
      this._showCrystalReference = nextVis && canShowRef;
      await this._updatePoseShapeAppearance();
      return true;
    });
  }

  _buildCartoonReprSpec(cartoonComp, chainColorParams, { mdMode = false } = {}) {
    const cartoonUniform = cartoonComp?.colorMode === 'uniform';
    const atomClip = this._buildCurrentClipProps(false);
    const qual = resolveCartoonQualitySpec(this._sceneAppearance?.cartoonQuality);
    const smoothRaw = Number(this._sceneAppearance?.cartoonSmoothness);
    const smoothLevel = Number.isFinite(smoothRaw) ? Math.max(0, Math.min(10, Math.round(smoothRaw))) : 5;
    const linearSegments = Math.min(44, Math.max(2, qual.molstarLinear + Math.round(smoothLevel * 0.8)));
    const rawRadial = qual.molstarRadial + Math.round(smoothLevel * 0.6) * 2;
    const radialSegments = Math.min(54, Math.max(6, rawRadial % 2 === 0 ? rawRadial : rawRadial + 1));
    const helixProfile = smoothLevel <= 2 ? 'square' : smoothLevel >= 7 ? 'elliptical' : 'rounded';
    const typeParams = mdMode
      ? {
          material: toMolstarComponentMaterial(cartoonComp),
          quality: 'lower',
          clip: atomClip,
          solidInterior: true,
        }
      : {
          material: toMolstarComponentMaterial(cartoonComp),
          quality: 'custom',
          detail: qual.molstarDetail,
          linearSegments,
          radialSegments,
          helixProfile,
          clip: atomClip,
          solidInterior: true,
        };
    return {
      type: 'cartoon',
      typeParams,
      color: cartoonUniform ? 'uniform' : 'chain-id',
      colorParams: cartoonUniform
        ? { value: Color(parseHexColorInt(cartoonComp?.color, 0x0f766e)) }
        : chainColorParams,
    };
  }

  _buildMolecularSurfaceSpec(surfComp, chainColorParams) {
    const surfaceMode = this._sceneAppearance?.surfaceMode || 'ses';
    const qual = resolveSurfaceQualitySpec(this._sceneAppearance?.surfaceQuality);
    const smoothVal = Number(this._sceneAppearance?.surfaceSmoothness);
    const smoothLevel = Number.isFinite(smoothVal) ? Math.max(0, Math.min(10, Math.round(smoothVal))) : 6;
    const probePositions =
      smoothLevel > 5
        ? Math.min(90, qual.molstarProbePositions + (smoothLevel - 5) * 4)
        : qual.molstarProbePositions;
    const rawProbe = Number(this._sceneAppearance?.surfaceProbeRadius);
    const probeRadius = Number.isFinite(rawProbe) ? Math.max(0.8, Math.min(2.0, rawProbe)) : 1.4;
    const colorMode = surfComp?.colorMode || 'chain';
    const isUniform = colorMode === 'uniform';
    const isSasa = colorMode === 'sasa';
    const opacity = Number.isFinite(Number(surfComp?.opacity)) ? Number(surfComp.opacity) : 0.30;

    let color = 'chain-id';
    let colorParams = chainColorParams;
    if (isUniform) {
      color = 'uniform';
      colorParams = { value: Color(parseHexColorInt(surfComp?.color, 0xeef3f8)) };
    } else if (colorMode === 'electrostatic') {
      color = 'residue-charge';
      colorParams = {};
    } else if (isSasa || colorMode === 'lipophilicity') {
      color = 'hydrophobicity';
      colorParams = {};
    } else if (colorMode === 'plddt') {
      color = 'kite-plddt';
      colorParams = {};
    }

    return {
      type: 'molecular-surface',
      typeParams: {
        visuals: ['structure-molecular-surface-mesh'],
        material: toMolstarComponentMaterial(surfComp, SURFACE_MATERIAL),
        alpha: opacity,
        quality: 'custom',
        resolution: qual.molstarResolution,
        probePositions,
        probeRadius: surfaceMode === 'vdw' ? 0.0 : probeRadius,
        // Disable Mol*'s RGB volume-texture color smoothing (`tColorGrid`), which renders solid black
        // on WebGL2/ANGLE for group-colored themes (plddt/electrostatic/lipophilicity/sasa/chain).
        smoothColors: { name: 'off', params: {} },
        doubleSided: true,
        clip: this._buildCurrentClipProps(true),
        solidInterior: true,
      },
      color,
      colorParams,
    };
  }

  /**
   * Synchronizes component visibility, materials (roughness/metalness/bumpiness), surface opacity,
   * and colors from a canonical `SceneAppearance` state into Mol*.
   *
   * @param {object} appearance
   */
  async applySceneAppearance(appearance) {
    this._sceneAppearance = normalizeSceneAppearance(appearance);
    this._viewOptics = normalizeViewOptics(this._sceneAppearance.viewOptics);
    this._reprState = extractRepresentationsFromAppearance(this._sceneAppearance);

    return this._enqueue(async () => {
      if (!this.plugin || this._disposed) {
        return { ...this._reprState };
      }

      const plugin = this.plugin;
      const state = plugin.state.data;
      const compSpec = this._sceneAppearance.components;
      const reprBuilder = plugin.builders.structure.representation;
      const atomClip = this._buildCurrentClipProps(false);
      const chainColorParams = {
        asymId: 'auth',
        palette: {
          name: 'colors',
          params: {
            list: {
              kind: 'set',
              colors: CHAIN_PALETTE_COLORS,
            },
          },
        },
      };

      const isMd = Boolean(this._mdActive);
      const reprQuality = isMd ? 'lower' : 'auto';
      const ligSpec = (this._ligandCompRef && state.cells.has(this._ligandCompRef))
        ? this._buildCrystalLigandReprSpec(compSpec.ligand, reprQuality)
        : null;
      if (
        ligSpec &&
        this._crystalLigandReprRef &&
        state.cells.has(this._crystalLigandReprRef) &&
        this._crystalLigandReprType !== ligSpec.type
      ) {
        await plugin.build().delete(this._crystalLigandReprRef).commit({ revertOnError: true });
        this._crystalLigandReprRef = null;
      }

      const update = plugin.build();
      let hasUpdates = false;

      if (this._polymerCompRef && state.cells.has(this._polymerCompRef)) {
        const cartoonSel = reprBuilder.buildRepresentation(
          update,
          this._polymerCompRef,
          this._buildCartoonReprSpec(compSpec.cartoon, chainColorParams, { mdMode: isMd }),
          { tag: 'kite-cartoon', initialState: { isHidden: !this._reprState.cartoon } }
        );
        this._cartoonReprRef = cartoonSel?.ref || this._cartoonReprRef;

        if (!isMd || this._reprState.surface) {
          const surfaceSel = reprBuilder.buildRepresentation(
            update,
            this._polymerCompRef,
            this._buildMolecularSurfaceSpec(compSpec.surface, chainColorParams),
            { tag: 'kite-surface', initialState: { isHidden: !this._reprState.surface } }
          );
          this._surfaceReprRef = surfaceSel?.ref || this._surfaceReprRef;
        } else if (this._surfaceReprRef && state.cells.has(this._surfaceReprRef)) {
          update.delete(this._surfaceReprRef);
          this._surfaceReprRef = null;
        }
        hasUpdates = true;
      }

      if (this._pocketCompRef && state.cells.has(this._pocketCompRef)) {
        const pocketUniform = compSpec.pocket.colorMode === 'uniform';
        const pocketCol = Color(parseHexColorInt(compSpec.pocket.color, 0x64748b));
        const pocketSel = reprBuilder.buildRepresentation(
          update,
          this._pocketCompRef,
          {
            type: 'ball-and-stick',
            typeParams: {
              material: toMolstarComponentMaterial(compSpec.pocket),
              sizeFactor: 0.14,
              sizeAspectRatio: 0.9,
              quality: reprQuality,
              ignoreHydrogens: isMd,
              clip: atomClip,
              solidInterior: true,
            },
            color: pocketUniform ? 'uniform' : 'element-symbol',
            colorParams: pocketUniform
              ? { value: pocketCol }
              : { carbonColor: { name: 'uniform', params: { value: pocketCol } } },
          },
          { tag: 'kite-pocket-sticks', initialState: { isHidden: !this._reprState.pocketSticks } }
        );
        this._pocketSticksReprRef = pocketSel?.ref || this._pocketSticksReprRef;
        hasUpdates = true;
      }

      if (ligSpec && this._ligandCompRef && state.cells.has(this._ligandCompRef)) {
        const ligSel = reprBuilder.buildRepresentation(
          update,
          this._ligandCompRef,
          ligSpec,
          {
            tag: 'kite-crystal-ligand',
            initialState: { isHidden: Boolean(this._activeDockedCrystalCoords) || !this._reprState.ligand },
          }
        );
        this._crystalLigandReprRef = ligSel?.ref || this._crystalLigandReprRef;
        this._crystalLigandReprType = ligSpec.type;

        if (!isMd) {
          const interSel = reprBuilder.buildRepresentation(
            update,
            this._ligandCompRef,
            {
              type: InteractionsRepresentationProvider,
              typeParams: {
                material: toMolstarComponentMaterial(compSpec.hbonds),
                includeParent: true,
                parentDisplay: 'between',
              },
              color: InteractionTypeColorThemeProvider,
            },
            { tag: 'kite-crystal-interactions', initialState: { isHidden: !this._reprState.hbonds } }
          );
          this._crystalInteractionsReprRef = interSel?.ref || this._crystalInteractionsReprRef;
        } else if (this._crystalInteractionsReprRef && state.cells.has(this._crystalInteractionsReprRef)) {
          update.delete(this._crystalInteractionsReprRef);
          this._crystalInteractionsReprRef = null;
        }
        hasUpdates = true;
      }

      if (this._ionCompRef && state.cells.has(this._ionCompRef)) {
        const metalUniform = compSpec.metals.colorMode === 'uniform';
        const metalCol = Color(parseHexColorInt(compSpec.metals.color, 0x94a3b8));
        const ionSel = reprBuilder.buildRepresentation(
          update,
          this._ionCompRef,
          {
            type: 'ball-and-stick',
            typeParams: {
              material: toMolstarComponentMaterial(compSpec.metals),
              sizeFactor: 0.46,
              quality: reprQuality,
            },
            color: metalUniform ? 'uniform' : 'element-symbol',
            colorParams: metalUniform
              ? { value: metalCol }
              : { carbonColor: { name: 'uniform', params: { value: metalCol } } },
          },
          { tag: 'kite-ions', initialState: { isHidden: !this._reprState.metals } }
        );
        this._ionsReprRef = ionSel?.ref || this._ionsReprRef;
        hasUpdates = true;
      }

      if (hasUpdates) {
        await update.commit({ revertOnError: true });
      }
      if (this._hasCrystalReference) {
        this._showCrystalReference = Boolean(this._reprState.crystalLigand);
      }
      if (this._activeDockedCrystalCoords) {
        await this._syncDockedPocketComponent(this._activeDockedCrystalCoords);
        await this._updatePoseShapeAppearance();
      } else {
        this._syncVisibilityFromReprState();
      }
      if (
        this._lastLigandMeshChunk &&
        this._sceneAppearance.ligandStyle === 'surface' &&
        this._reprState.ligand
      ) {
        await this._applyLigandSurfacePayload(
          this._lastLigandMeshChunk,
          this._lastLigandSurfaceOptions || {}
        );
      }
      const nextRo = normalizeResidueOverrides(this._sceneAppearance.residueOverrides);
      const nextRoSig = JSON.stringify(nextRo);
      if (nextRoSig !== this._appliedOverridesSig) {
        await this._applyResidueOverridesInternal(nextRo, { skipAppearanceSync: true });
      }
      await this._syncCanvasViewOpticsSettings(this._viewOptics);
      this._renderFrontFogOverlay();
      return { ...this._reprState };
    });
  }

  /**
   * Displays formatted residue labels (e.g. `Asp18`) projected at crystal coordinates in Mol*.
   *
   * @param {Array<{ key?: string, text: string, coords: number[] }>} [labels]
   * @param {{ style?: 'halo' | 'pill', fontSize?: number, color?: string }} [styleConfig]
   */
  setResidueLabels(labels = [], styleConfig = {}) {
    const clean = [];
    if (Array.isArray(labels)) {
      for (const lbl of labels) {
        const text = String(lbl?.text || '').trim();
        const coords = normalizeMeasurementCoords(lbl?.coords);
        if (!text || !coords) continue;
        clean.push({
          key: String(lbl?.key || text),
          text,
          coords,
        });
      }
    }
    this._residueLabels = clean;
    this._residueLabelStyle = {
      style: styleConfig?.style === 'pill' ? 'pill' : 'halo',
      fontSize: Number.isFinite(Number(styleConfig?.fontSize))
        ? Math.min(20, Math.max(9, Math.round(Number(styleConfig.fontSize))))
        : 12,
      color: String(styleConfig?.color || '#16202e'),
    };
    this._renderResidueLabels();
    return this._residueLabels.length;
  }

  _renderResidueLabels() {
    const layer = this._residueLabelLayerEl;
    if (!layer) return;

    const items = this._residueLabels;
    if (!this.plugin?.canvas3d || this._disposed || items.length === 0) {
      for (let i = 0; i < layer.children.length; i++) {
        layer.children[i].style.display = 'none';
      }
      return;
    }

    const hostW = this.hostEl?.clientWidth || this.canvasEl?.clientWidth || 0;
    const hostH = this.hostEl?.clientHeight || this.canvasEl?.clientHeight || 0;
    const camera = this.plugin.canvas3d.camera;
    const vp = camera?.viewport;
    if (hostW <= 0 || hostH <= 0 || !vp || vp.width <= 0 || vp.height <= 0) {
      for (let i = 0; i < layer.children.length; i++) {
        layer.children[i].style.display = 'none';
      }
      return;
    }

    while (layer.children.length < items.length) {
      const el = document.createElement('div');
      el.className = 'kite-molstar-residue-label';
      Object.assign(el.style, {
        position: 'absolute',
        left: '0',
        top: '0',
        fontFamily: '"Segoe UI", system-ui, -apple-system, sans-serif',
        fontWeight: '700',
        lineHeight: '1.25',
        whiteSpace: 'nowrap',
        pointerEvents: 'none',
        display: 'none',
      });
      layer.appendChild(el);
    }
    for (let i = items.length; i < layer.children.length; i++) {
      layer.children[i].style.display = 'none';
    }

    const ro = normalizeResidueOverrides(this._sceneAppearance?.residueOverrides);
    const hiddenSet = new Set(ro.hidden);
    const projected = Vec4();
    const { style: styleKind, fontSize, color } = this._residueLabelStyle;

    for (let i = 0; i < items.length; i++) {
      const lbl = items[i];
      const el = layer.children[i];
      const normLblKey = normalizeResidueKey(lbl.key);
      if (hiddenSet.size > 0 && normLblKey && hiddenSet.has(normLblKey)) {
        el.style.display = 'none';
        continue;
      }
      const worldPos = Vec3.create(...lbl.coords);
      camera.project(projected, worldPos);
      if (
        projected[3] <= 0 ||
        !Number.isFinite(projected[0]) ||
        !Number.isFinite(projected[1]) ||
        projected[2] < 0 ||
        projected[2] > 1
      ) {
        el.style.display = 'none';
        continue;
      }

      const px = ((projected[0] - vp.x) / vp.width) * hostW;
      const py = ((vp.y + vp.height - projected[1]) / vp.height) * hostH;
      if (!Number.isFinite(px) || !Number.isFinite(py) || px < -80 || px > hostW + 80 || py < -40 || py > hostH + 40) {
        el.style.display = 'none';
        continue;
      }

      el.textContent = lbl.text;
      el.style.fontSize = `${fontSize}px`;
      el.style.color = color;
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
        el.style.borderRadius = '0';
        el.style.padding = '0';
        el.style.boxShadow = 'none';
        el.style.textShadow =
          '0 0 3px #ffffff, 1px 0 2px #ffffff, -1px 0 2px #ffffff, 0 1px 2px #ffffff, 0 -1px 2px #ffffff';
      }
      el.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px) translate(-50%, -135%)`;
      el.style.display = 'block';
    }
  }

  /**
   * Captures the current Mol* WebGL canvas as a PNG data URL, optionally compositing
   * projected 3D contacting residue labels directly into the exported image.
   *
   * @param {{ includeLabels?: boolean, backgroundHex?: string }} [options]
   * @returns {string | null}
   */
  exportPngDataUrl({ includeLabels = true, backgroundHex = '#ffffff' } = {}) {
    if (!this.canvasEl || this._disposed) return null;
    this._flushCanvasSync?.();
    const outW = this.canvasEl.width || 0;
    const outH = this.canvasEl.height || 0;
    if (outW <= 0 || outH <= 0) return null;

    const items = includeLabels ? this._residueLabels || [] : [];
    const camera = this.plugin?.canvas3d?.camera;
    const vp = camera?.viewport;
    if (!includeLabels || items.length === 0 || !camera || !vp || vp.width <= 0 || vp.height <= 0 || typeof document === 'undefined') {
      return this.canvasEl.toDataURL('image/png');
    }

    const off = document.createElement('canvas');
    off.width = outW;
    off.height = outH;
    const ctx = off.getContext('2d');
    if (!ctx) return this.canvasEl.toDataURL('image/png');

    ctx.fillStyle = backgroundHex || '#ffffff';
    ctx.fillRect(0, 0, outW, outH);
    ctx.drawImage(this.canvasEl, 0, 0, outW, outH);

    const hostW = this.hostEl?.clientWidth || this.canvasEl.clientWidth || outW;
    const dpr = Math.max(1, outW / Math.max(1, hostW));
    const ro = normalizeResidueOverrides(this._sceneAppearance?.residueOverrides);
    const hiddenSet = new Set(ro.hidden);
    const { style: styleKind, fontSize, color } = this._residueLabelStyle || {
      style: 'pill',
      fontSize: 12,
      color: '#16202e',
    };
    const scaledFont = Math.round(fontSize * dpr);
    ctx.font = `700 ${scaledFont}px "Segoe UI", system-ui, -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const projected = Vec4();
    const placedBoxes = [];

    for (const lbl of items) {
      const normLblKey = normalizeResidueKey(lbl.key);
      if (hiddenSet.size > 0 && normLblKey && hiddenSet.has(normLblKey)) continue;
      camera.project(projected, Vec3.create(...lbl.coords));
      if (
        projected[3] <= 0 ||
        !Number.isFinite(projected[0]) ||
        !Number.isFinite(projected[1]) ||
        projected[2] < 0 ||
        projected[2] > 1
      ) {
        continue;
      }
      const px = ((projected[0] - vp.x) / vp.width) * outW;
      let py = ((vp.y + vp.height - projected[1]) / vp.height) * outH - scaledFont * 1.15;
      if (!Number.isFinite(px) || !Number.isFinite(py) || px < 16 || px > outW - 16 || py < 12 || py > outH - 12) {
        continue;
      }

      const textW = ctx.measureText(lbl.text).width;
      const padX = Math.round(6 * dpr);
      const padY = Math.round(3 * dpr);
      const boxW = textW + padX * 2;
      const boxH = scaledFont + padY * 2;

      // Simple vertical de-overlap so nearby pocket residue labels stay readable
      for (let attempt = 0; attempt < 4; attempt += 1) {
        const overlaps = placedBoxes.some(
          (b) => Math.abs(b.x - px) < (b.w + boxW) * 0.48 && Math.abs(b.y - py) < (b.h + boxH) * 0.52
        );
        if (!overlaps) break;
        py -= boxH * 0.9;
      }
      if (py < boxH * 0.6 || py > outH - boxH * 0.6) continue;
      placedBoxes.push({ x: px, y: py, w: boxW, h: boxH });

      if (styleKind === 'pill') {
        const rx = px - boxW / 2;
        const ry = py - boxH / 2;
        const rad = boxH / 2;
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(rx + rad, ry);
        ctx.lineTo(rx + boxW - rad, ry);
        ctx.quadraticCurveTo(rx + boxW, ry, rx + boxW, ry + rad);
        ctx.quadraticCurveTo(rx + boxW, ry + boxH, rx + boxW - rad, ry + boxH);
        ctx.lineTo(rx + rad, ry + boxH);
        ctx.quadraticCurveTo(rx, ry + boxH, rx, ry + rad);
        ctx.quadraticCurveTo(rx, ry, rx + rad, ry);
        ctx.closePath();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
        ctx.fill();
        ctx.lineWidth = Math.max(1, dpr);
        ctx.strokeStyle = '#c2ccda';
        ctx.stroke();
        ctx.restore();
        ctx.fillStyle = color;
        ctx.fillText(lbl.text, px, py + 0.5 * dpr);
      } else {
        ctx.lineJoin = 'round';
        ctx.lineWidth = Math.max(3, 3.5 * dpr);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.96)';
        ctx.strokeText(lbl.text, px, py);
        ctx.fillStyle = color;
        ctx.fillText(lbl.text, px, py);
      }
    }
    return off.toDataURL('image/png');
  }

  /**
   * Renders or updates a crisp PyRx-style 3D wireframe + translucent cyan GridBox directly inside Mol*
   * in crystal Angstrom coordinates without reloading the PDB.
   *
   * @param {{ center?: number[], size?: number[], visible?: boolean }} [boxSpec]
   * @returns {Promise<{ center: [number, number, number], size: [number, number, number], visible: boolean }>}
   */
  async setGridBox(boxSpec = {}) {
    const merged = {
      center: boxSpec.center ?? this._gridBoxState.center,
      size: boxSpec.size ?? this._gridBoxState.size,
    };
    const clamped = clampGridBox(merged);
    const visible = typeof boxSpec.visible === 'boolean' ? boxSpec.visible : true;

    this._gridBoxState = {
      center: clamped.center,
      size: clamped.size,
      visible,
    };

    return this._enqueue(async () => {
      if (!this.plugin || this._disposed) {
        return { ...this._gridBoxState };
      }

      const plugin = this.plugin;
      const state = plugin.state.data;
      const { center, size, visible: isVis } = this._gridBoxState;
      const shapeParams = {
        center: Vec3.create(center[0], center[1], center[2]),
        size: Vec3.create(size[0], size[1], size[2]),
      };

      const hasExisting =
        this._gridWireProviderRef &&
        state.cells.has(this._gridWireProviderRef) &&
        this._gridFacesProviderRef &&
        state.cells.has(this._gridFacesProviderRef);

      if (!hasExisting) {
        if (!isVis) {
          return { ...this._gridBoxState };
        }
        const builder = plugin.build();
        const wireNode = builder
          .to(StateTransform.RootRef)
          .apply(KiteGridBoxWireframeTransform, shapeParams, { state: { isGhost: true } });
        const wireRepr = wireNode.apply(StateTransforms.Representation.ShapeRepresentation3D, {
          alpha: 0.96,
          material: SCIENTIFIC_MATERIAL,
          doubleSided: true,
        });

        const facesNode = builder
          .to(StateTransform.RootRef)
          .apply(KiteGridBoxFacesTransform, shapeParams, { state: { isGhost: true } });
        const facesRepr = facesNode.apply(StateTransforms.Representation.ShapeRepresentation3D, {
          alpha: 0.13,
          doubleSided: true,
          ignoreLight: true,
          transparentBackfaces: 'on',
        });

        this._gridWireProviderRef = wireNode.ref;
        this._gridWireReprRef = wireRepr.ref;
        this._gridFacesProviderRef = facesNode.ref;
        this._gridFacesReprRef = facesRepr.ref;

        await builder.commit({ revertOnError: true });
      } else {
        if (isVis) {
          const builder = plugin.build();
          builder.to(this._gridWireProviderRef).update(shapeParams);
          builder.to(this._gridFacesProviderRef).update(shapeParams);
          await builder.commit({ revertOnError: true });
        }
        if (this._gridWireReprRef && state.cells.has(this._gridWireReprRef)) {
          setSubtreeVisibility(state, this._gridWireReprRef, !isVis);
        }
        if (this._gridFacesReprRef && state.cells.has(this._gridFacesReprRef)) {
          setSubtreeVisibility(state, this._gridFacesReprRef, !isVis);
        }
      }

      this._flushCanvasSync();
      return { ...this._gridBoxState };
    });
  }

  _getResidueLoci(chain, resSeq) {
    if (!this.plugin || this._disposed) return null;
    const structureData = this._getCurrentStructureData();
    if (!structureData) return null;

    const targetChain = String(chain || 'A').trim();
    const targetSeq = Number(resSeq);
    if (!Number.isFinite(targetSeq)) return null;

    let sel = Script.getStructureSelection(
      (Q) =>
        Q.struct.generator.atomGroups({
          'chain-test': Q.core.rel.eq([
            Q.struct.atomProperty.macromolecular.auth_asym_id(),
            targetChain,
          ]),
          'residue-test': Q.core.rel.eq([
            Q.struct.atomProperty.macromolecular.auth_seq_id(),
            targetSeq,
          ]),
        }),
      structureData
    );

    if (StructureSelection.isEmpty(sel)) {
      sel = Script.getStructureSelection(
        (Q) =>
          Q.struct.generator.atomGroups({
            'chain-test': Q.core.rel.eq([
              Q.struct.atomProperty.macromolecular.label_asym_id(),
              targetChain,
            ]),
            'residue-test': Q.core.rel.eq([
              Q.struct.atomProperty.macromolecular.label_seq_id(),
              targetSeq,
            ]),
          }),
        structureData
      );
    }

    if (StructureSelection.isEmpty(sel)) {
      return null;
    }

    return StructureSelection.toLociWithSourceUnits(sel);
  }

  /**
   * Builds a MolScript expression matching the provided canonical residue keys (`"CHAIN:RESSEQ"`).
   */
  _buildResidueSetExpression(resKeys = []) {
    const byChain = new Map();
    for (const raw of resKeys || []) {
      const p = parseResidueKey(raw);
      if (!p) continue;
      let list = byChain.get(p.chain);
      if (!list) {
        list = [];
        byChain.set(p.chain, list);
      }
      list.push(p.resSeq);
    }
    if (byChain.size === 0) {
      return MS.struct.generator.atomGroups({
        'residue-test': MS.core.rel.eq([1, 0]),
      });
    }
    const clauses = [];
    for (const [chain, seqList] of byChain.entries()) {
      const uniqSeq = [...new Set(seqList)];
      const seqSet = MS.core.type.set(uniqSeq);
      const seqTest = MS.core.set.has([
        seqSet,
        MS.struct.atomProperty.macromolecular.auth_seq_id(),
      ]);
      const chainMatch = MS.core.logic.or([
        MS.core.rel.eq([MS.struct.atomProperty.macromolecular.auth_asym_id(), chain]),
        MS.core.logic.and([
          MS.core.rel.eq([MS.struct.atomProperty.macromolecular.auth_asym_id(), '']),
          MS.core.rel.eq([MS.struct.atomProperty.macromolecular.label_asym_id(), chain]),
        ]),
      ]);
      clauses.push(MS.core.logic.and([chainMatch, seqTest]));
    }
    const residueTest = clauses.length === 1 ? clauses[0] : MS.core.logic.or(clauses);
    return MS.struct.generator.atomGroups({ 'residue-test': residueTest });
  }

  _buildPolymerExprWithOverrides(overrides) {
    const base = this._basePolymerExpr || StructureSelectionQueries.polymer.expression;
    const ro = normalizeResidueOverrides(overrides);
    if (ro.hidden.length === 0) return base;
    return MS.struct.modifier.exceptBy({
      0: base,
      by: this._buildResidueSetExpression(ro.hidden),
    });
  }

  _buildLigandExprWithOverrides(overrides) {
    const base = this._baseLigandExpr || StructureSelectionQueries.ligand.expression;
    const ro = normalizeResidueOverrides(overrides);
    if (ro.hidden.length === 0) return base;
    return MS.struct.modifier.exceptBy({
      0: base,
      by: this._buildResidueSetExpression(ro.hidden),
    });
  }

  _buildIonExprWithOverrides(overrides) {
    const base = this._baseIonExpr || StructureSelectionQueries.ion.expression;
    const ro = normalizeResidueOverrides(overrides);
    if (ro.hidden.length === 0) return base;
    return MS.struct.modifier.exceptBy({
      0: base,
      by: this._buildResidueSetExpression(ro.hidden),
    });
  }

  _getActiveDockedLigandMeta() {
    if (!this._activeDockedCrystalCoords || this._activeDockedCrystalCoords.length < 3) return null;
    const atoms = this._activePoseAtoms || this._baseLigandAtoms || [];
    if (!atoms.length) return null;
    const first = atoms[0];
    const fallbackChain = this._baseLigandAtoms?.[0]?.chain || 'L';
    const fallbackResSeq = Number.isFinite(Number(this._baseLigandAtoms?.[0]?.resSeq))
      ? Number(this._baseLigandAtoms[0].resSeq)
      : 1;
    const chain = String(first.chain || fallbackChain).trim() || 'L';
    const resSeq = Number.isFinite(Number(first.resSeq)) ? Number(first.resSeq) : fallbackResSeq;
    const resName = String(first.resName || this._ligandRes || 'LIG').trim() || 'LIG';
    const key = normalizeResidueKey(`${chain}:${resSeq}`);
    if (!key) return null;
    const coords = this._activeDockedCrystalCoords;
    const n = Math.min(atoms.length, Math.floor(coords.length / 3));
    let sx = 0;
    let sy = 0;
    let sz = 0;
    for (let i = 0; i < n; i += 1) {
      sx += coords[i * 3];
      sy += coords[i * 3 + 1];
      sz += coords[i * 3 + 2];
    }
    const centroid = n > 0 ? [sx / n, sy / n, sz / n] : [...(this._ligandCentroid || [0, 0, 0])];
    return { key, chain, res_seq: resSeq, resSeq, res_name: resName, resName, source: 'ligand', coords: centroid };
  }

  _getCrystalRefLigandMeta() {
    if (!this._baseLigandAtoms?.length) return null;
    const first = this._baseLigandAtoms[0];
    const chain = String(first.chain || 'B').trim() || 'B';
    const resSeq = Number.isFinite(Number(first.resSeq)) ? Number(first.resSeq) : 1;
    const resName = String(first.resName || this._ligandRes || 'LIG').trim() || 'LIG';
    const key = normalizeResidueKey(`${chain}:${resSeq}`);
    if (!key) return null;
    const coords = this._baseCrystalCoords;
    const n = coords ? Math.min(this._baseLigandAtoms.length, Math.floor(coords.length / 3)) : 0;
    let sx = 0;
    let sy = 0;
    let sz = 0;
    for (let i = 0; i < n; i += 1) {
      sx += coords[i * 3];
      sy += coords[i * 3 + 1];
      sz += coords[i * 3 + 2];
    }
    const centroid = n > 0 ? [sx / n, sy / n, sz / n] : [...(this._ligandCentroid || [0, 0, 0])];
    return { key, chain, res_seq: resSeq, resSeq, res_name: resName, resName, source: 'crystal-ligand', coords: centroid };
  }

  _rebuildSelectableEntityMeta() {
    const map = new Map();
    const structureData = this._getCurrentStructureData();
    if (structureData && Array.isArray(structureData.units)) {
      const accum = new Map();
      const loc = StructureElement.Location.create(structureData);
      for (const unit of structureData.units) {
        if (!Unit.isAtomic(unit)) continue;
        loc.unit = unit;
        const elements = unit.elements;
        for (let i = 0; i < elements.length; i += 1) {
          loc.element = elements[i];
          const elemSym = String(StructureProperties.atom.type_symbol(loc) || '').trim().toUpperCase();
          if (elemSym === 'H' || elemSym === 'D') continue;
          const entityType = StructureProperties.entity.type(loc);
          const resName = String(
            StructureProperties.residue.label_comp_id(loc) ||
              StructureProperties.residue.auth_comp_id(loc) ||
              'UNK'
          ).trim();
          const upperRes = resName.toUpperCase();
          if (WATER_RESIDUES.has(upperRes)) continue;
          const chain = String(
            StructureProperties.chain.auth_asym_id(loc) ||
              StructureProperties.chain.label_asym_id(loc) ||
              'A'
          ).trim() || 'A';
          const authSeq = StructureProperties.residue.auth_seq_id(loc);
          const labelSeq = StructureProperties.residue.label_seq_id(loc);
          const resSeq = Number.isFinite(authSeq) ? authSeq : labelSeq;
          if (!Number.isFinite(resSeq)) continue;
          const key = normalizeResidueKey(`${chain}:${resSeq}`);
          if (!key) continue;

          let source = 'receptor';
          if (METAL_RESIDUES.has(upperRes) || (entityType === 'non-polymer' && METAL_RESIDUES.has(elemSym))) {
            source = 'metal';
          } else if (
            (this._ligandRes && upperRes === this._ligandRes) ||
            entityType === 'non-polymer'
          ) {
            source = 'ligand';
          }

          const x = StructureProperties.atom.x(loc);
          const y = StructureProperties.atom.y(loc);
          const z = StructureProperties.atom.z(loc);
          let acc = accum.get(key);
          if (!acc) {
            acc = { key, chain, res_seq: resSeq, resSeq, res_name: resName, resName, source, sx: 0, sy: 0, sz: 0, count: 0 };
            accum.set(key, acc);
          }
          if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
            acc.sx += x;
            acc.sy += y;
            acc.sz += z;
            acc.count += 1;
          }
        }
      }
      for (const [k, acc] of accum.entries()) {
        map.set(k, {
          key: acc.key,
          chain: acc.chain,
          res_seq: acc.res_seq,
          resSeq: acc.resSeq,
          res_name: acc.res_name,
          resName: acc.resName,
          source: acc.source,
          coords: acc.count > 0 ? [acc.sx / acc.count, acc.sy / acc.count, acc.sz / acc.count] : [0, 0, 0],
        });
      }
    }

    const crystalMeta = this._getCrystalRefLigandMeta();
    if (crystalMeta && !map.has(crystalMeta.key)) {
      map.set(crystalMeta.key, { ...crystalMeta, source: 'ligand' });
    }
    const dockedMeta = this._getActiveDockedLigandMeta();
    if (dockedMeta) {
      map.set(dockedMeta.key, dockedMeta);
    }
    this._selectableEntityMeta = map;
    return map;
  }

  getSelectableEntityMeta(rawKey) {
    const k = normalizeResidueKey(rawKey);
    if (!k) return null;
    if (!this._selectableEntityMeta || this._selectableEntityMeta.size === 0) {
      this._rebuildSelectableEntityMeta();
    }
    return this._selectableEntityMeta?.get(k) || null;
  }

  getSelectableEntities() {
    if (!this._selectableEntityMeta || this._selectableEntityMeta.size === 0) {
      this._rebuildSelectableEntityMeta();
    }
    return Array.from(this._selectableEntityMeta?.values() || []);
  }

  _buildPocketExprWithOverrides(overrides) {
    const ro = normalizeResidueOverrides(overrides);
    let expr = this._dockedPocketExpr || this._basePocketExpr || null;
    if (ro.sticks.length > 0) {
      const sticksExpr = this._buildResidueSetExpression(ro.sticks);
      expr = expr ? MS.struct.combinator.merge([expr, sticksExpr]) : sticksExpr;
    }
    if (!expr) {
      return MS.struct.generator.atomGroups({
        'residue-test': MS.core.rel.eq([1, 0]),
      });
    }
    const excludeKeys = [...new Set([...ro.hidden, ...ro.hiddenSticks])];
    if (excludeKeys.length > 0) {
      expr = MS.struct.modifier.exceptBy({
        0: expr,
        by: this._buildResidueSetExpression(excludeKeys),
      });
    }
    return expr;
  }

  _getResidueSetLoci(resKeys = []) {
    const structureData = this._getCurrentStructureData();
    if (!structureData || !Array.isArray(resKeys) || resKeys.length === 0) return null;
    const expr = this._buildResidueSetExpression(resKeys);
    const sel = Script.getStructureSelection(expr, structureData);
    if (StructureSelection.isEmpty(sel)) return null;
    return StructureSelection.toLociWithSourceUnits(sel);
  }

  _syncSelectedResiduesVisual() {
    if (!this.plugin || this._disposed) return false;
    const selects = this.plugin.managers?.interactivity?.lociSelects;
    if (!selects) return false;
    selects.deselectAll();
    if (this._selectedResidues.length > 0) {
      const selectedSet = new Set(this._selectedResidues);
      const state = this.plugin.state.data;
      const loci = this._getResidueSetLoci(this._selectedResidues);
      if (loci && !StructureElement.Loci.isEmpty(loci)) {
        selects.select({ loci }, false);
      }

      const dockedMeta = this._getActiveDockedLigandMeta();
      const crystalMeta = this._getCrystalRefLigandMeta();
      if (dockedMeta && selectedSet.has(dockedMeta.key) && this._poseShapeReprRef && state.cells.has(this._poseShapeReprRef)) {
        const poseRepr = state.cells.get(this._poseShapeReprRef)?.obj?.data?.repr;
        const baseLoci = poseRepr?.getAllLoci?.()?.[0];
        if (baseLoci && Shape.isLoci(baseLoci)) {
          const atomCount = (this._activePoseAtoms || this._baseLigandAtoms || []).length;
          const poseLoci = atomCount > 0
            ? ShapeGroup.Loci(baseLoci.shape, [{ ids: OrderedSet.ofBounds(0, atomCount), instance: 0 }])
            : baseLoci;
          selects.select({ loci: poseLoci }, false);
        }
      }
      if (
        this._hasCrystalReference &&
        this._showCrystalReference &&
        crystalMeta &&
        selectedSet.has(crystalMeta.key) &&
        this._crystalRefShapeReprRef &&
        state.cells.has(this._crystalRefShapeReprRef)
      ) {
        const refRepr = state.cells.get(this._crystalRefShapeReprRef)?.obj?.data?.repr;
        const refLoci = refRepr?.getAllLoci?.()?.[0];
        if (refLoci) {
          selects.select({ loci: refLoci }, false);
        }
      }
      const activeLigKey = dockedMeta?.key || crystalMeta?.key;
      if (
        activeLigKey &&
        selectedSet.has(activeLigKey) &&
        this._hasLigandSurfaceData &&
        this._sceneAppearance?.ligandStyle === 'surface' &&
        this._ligandSurfaceReprRef &&
        state.cells.has(this._ligandSurfaceReprRef)
      ) {
        const surfRepr = state.cells.get(this._ligandSurfaceReprRef)?.obj?.data?.repr;
        const surfLoci = surfRepr?.getAllLoci?.()?.[0];
        if (surfLoci) {
          selects.select({ loci: surfLoci }, false);
        }
      }
    }
    this._flushCanvasSync();
    return true;
  }

  /**
   * Returns a copy of the currently persistently selected canonical residue keys (`["A:25", ...]`).
   */
  getSelectedResidues() {
    return [...this._selectedResidues];
  }

  /**
   * Replaces the persistent multi-residue 3D selection highlight in Mol* (`lociSelects`),
   * unaffected by hover events (`lociHighlights`).
   */
  setSelectedResidues(resKeys = []) {
    const clean = [];
    const seen = new Set();
    for (const raw of Array.isArray(resKeys) ? resKeys : []) {
      const k = normalizeResidueKey(raw);
      if (k && !seen.has(k)) {
        seen.add(k);
        clean.push(k);
      }
    }
    this._selectedResidues = clean;
    this._syncSelectedResiduesVisual();
    return [...this._selectedResidues];
  }

  /**
   * Smoothly focuses Mol* camera on one or more canonical entity keys (residues, ligands, docked poses, metals).
   */
  focusResidues(resKeys = []) {
    if (!this.plugin || this._disposed) return false;
    const rawTargets = Array.isArray(resKeys) && resKeys.length > 0 ? resKeys : this._selectedResidues;
    const targetKeys = rawTargets.map((k) => normalizeResidueKey(k)).filter(Boolean);
    if (targetKeys.length === 0) return false;

    const dockedMeta = this._getActiveDockedLigandMeta();
    const includesDockedLig = Boolean(
      dockedMeta &&
        this._activeDockedCrystalCoords?.length >= 3 &&
        targetKeys.includes(dockedMeta.key)
    );
    const nonDockedKeys = includesDockedLig
      ? targetKeys.filter((k) => k !== dockedMeta.key)
      : targetKeys;

    if (includesDockedLig && nonDockedKeys.length === 0) {
      return this.focusLigand({ durationMs: 260, extraRadius: 4.5 });
    }

    const loci = this._getResidueSetLoci(includesDockedLig ? nonDockedKeys : targetKeys);
    if (includesDockedLig) {
      const pts = [];
      const coords = this._activeDockedCrystalCoords;
      const n = Math.floor(coords.length / 3);
      for (let i = 0; i < n; i += 1) {
        pts.push([coords[i * 3], coords[i * 3 + 1], coords[i * 3 + 2]]);
      }
      if (loci && !StructureElement.Loci.isEmpty(loci)) {
        const boundary = StructureElement.Loci.getBoundary(loci);
        if (boundary?.sphere?.center) {
          const c = boundary.sphere.center;
          const r = Math.max(0, Number(boundary.sphere.radius) || 0);
          pts.push([c[0] - r, c[1], c[2]], [c[0] + r, c[1], c[2]], [c[0], c[1] - r, c[2]], [c[0], c[1] + r, c[2]], [c[0], c[1], c[2] - r], [c[0], c[1], c[2] + r]);
        }
      }
      return this.focusAtoms(pts);
    }

    if (!loci || StructureElement.Loci.isEmpty(loci)) return false;
    this.plugin.managers.camera.focusLoci(loci, {
      durationMs: 260,
      extraRadius: 4.5,
    });
    this._flushCanvasSync();
    return true;
  }

  async _syncOverpaintTransforms(overrides) {
    if (!this.plugin || this._disposed) return;
    const structureData = this._getCurrentStructureData();
    if (!structureData) return;
    const state = this.plugin.state.data;
    const ro = normalizeResidueOverrides(overrides);
    const hiddenSet = new Set(ro.hidden);

    const byColor = new Map();
    for (const [k, hex] of Object.entries(ro.colors || {})) {
      if (hiddenSet.has(k)) continue;
      let list = byColor.get(hex);
      if (!list) {
        list = [];
        byColor.set(hex, list);
      }
      list.push(k);
    }

    const layers = [];
    for (const [hex, keys] of byColor.entries()) {
      const expr = this._buildResidueSetExpression(keys);
      const sel = Script.getStructureSelection(expr, structureData);
      if (StructureSelection.isEmpty(sel)) continue;
      const bundle = StructureElement.Bundle.fromSelection(sel);
      layers.push({
        bundle,
        color: Color(parseHexColorInt(hex, 0x0f766e)),
        clear: false,
      });
    }

    const reprTargets = [
      ['_cartoonReprRef', '_cartoonOverpaintRef'],
      ['_pocketSticksReprRef', '_pocketOverpaintRef'],
      ['_surfaceReprRef', '_surfaceOverpaintRef'],
      ['_crystalLigandReprRef', '_crystalLigandOverpaintRef'],
      ['_ionsReprRef', '_ionsOverpaintRef'],
    ];
    const builder = this.plugin.build();
    let queued = false;
    for (const [reprProp, ovProp] of reprTargets) {
      const reprRef = this[reprProp];
      if (!reprRef || !state.cells.has(reprRef)) {
        this[ovProp] = null;
        continue;
      }
      const existingOv = this[ovProp];
      if (existingOv && state.cells.has(existingOv)) {
        builder.to(existingOv).update({ layers });
        queued = true;
      } else if (layers.length > 0) {
        const node = builder
          .to(reprRef)
          .apply(StateTransforms.Representation.OverpaintStructureRepresentation3DFromBundle, {
            layers,
          });
        this[ovProp] = node.ref;
        queued = true;
      }
    }
    if (queued) {
      await builder.commit({ revertOnError: true });
    }
  }

  async _applyResidueOverridesInternal(overrides = {}, { skipAppearanceSync = false } = {}) {
    const ro = normalizeResidueOverrides(overrides);
    if (!skipAppearanceSync) {
      this._sceneAppearance = normalizeSceneAppearance({
        ...this._sceneAppearance,
        residueOverrides: ro,
      });
    }
    if (this._rawLoadedPdbText) {
      this._receptorFogCoords = extractDownsampledReceptorCoords(
        this._rawLoadedPdbText,
        8000,
        ro.hidden.length ? new Set(ro.hidden) : null
      );
    }
    if (!this.plugin || this._disposed) {
      this._appliedOverridesSig = JSON.stringify(ro);
      return ro;
    }

    const state = this.plugin.state.data;
    const structureData = this._getCurrentStructureData();
    if (structureData) {
      const polyExpr = this._buildPolymerExprWithOverrides(ro);
      const pocketExpr = this._buildPocketExprWithOverrides(ro);
      const ligExpr = this._buildLigandExprWithOverrides(ro);
      const ionExpr = this._buildIonExprWithOverrides(ro);
      const compBuilder = this.plugin.build();
      let hasCompUpdates = false;
      if (this._polymerCompRef && state.cells.has(this._polymerCompRef)) {
        compBuilder.to(this._polymerCompRef).update({
          type: { name: 'expression', params: polyExpr },
          nullIfEmpty: false,
          label: 'Polymer',
        });
        hasCompUpdates = true;
      }
      if (this._pocketCompRef && state.cells.has(this._pocketCompRef)) {
        compBuilder.to(this._pocketCompRef).update({
          type: { name: 'expression', params: pocketExpr },
          nullIfEmpty: false,
          label: 'Binding Pocket (5 Å)',
        });
        hasCompUpdates = true;
      }
      if (this._ligandCompRef && state.cells.has(this._ligandCompRef)) {
        compBuilder.to(this._ligandCompRef).update({
          type: { name: 'expression', params: ligExpr },
          nullIfEmpty: false,
          label: `Ligand (${this._ligandRes || 'auto'})`,
        });
        hasCompUpdates = true;
      }
      if (this._ionCompRef && state.cells.has(this._ionCompRef)) {
        compBuilder.to(this._ionCompRef).update({
          type: { name: 'expression', params: ionExpr },
          nullIfEmpty: false,
          label: 'Ions / Metals',
        });
        hasCompUpdates = true;
      }
      if (hasCompUpdates) {
        await compBuilder.commit({ revertOnError: true });
      }
      await this._syncOverpaintTransforms(ro);
      if (this._activeDockedCrystalCoords) {
        await this._updatePoseShapeAppearance();
      } else {
        this._syncVisibilityFromReprState();
        this._syncSelectedResiduesVisual();
      }
      this._renderResidueLabels();
      this._renderFrontFogOverlay();
      this._flushCanvasSync();
    }
    this._appliedOverridesSig = JSON.stringify(ro);
    return ro;
  }

  getResidueOverrides() {
    return normalizeResidueOverrides(this._sceneAppearance?.residueOverrides);
  }

  async setResidueOverrides(overrides = {}) {
    return this._enqueue(() => this._applyResidueOverridesInternal(overrides));
  }

  /**
   * Highlights a specific receptor residue `(chain, resSeq)` without moving the camera.
   *
   * @param {string} chain
   * @param {number} resSeq
   * @returns {boolean}
   */
  highlightResidue(chain, resSeq) {
    const loci = this._getResidueLoci(chain, resSeq);
    if (!loci) return false;
    this.plugin.managers.interactivity.lociHighlights.highlightOnly({ loci });
    this.plugin.canvas3d?.requestDraw(true);
    return true;
  }

  /**
   * Clears any active residue or atom highlight.
   *
   * @returns {boolean}
   */
  clearHighlight() {
    if (!this.plugin || this._disposed) return false;
    this.plugin.managers.interactivity.lociHighlights.highlightOnly({ loci: EmptyLoci });
    this.plugin.canvas3d?.requestDraw(true);
    return true;
  }

  /**
   * Smoothly focuses camera and highlights a specific receptor residue `(chain, resSeq)`.
   *
   * @param {string} chain
   * @param {number} resSeq
   * @returns {boolean}
   */
  focusResidue(chain, resSeq) {
    const loci = this._getResidueLoci(chain, resSeq);
    if (!loci) return false;

    this.plugin.managers.interactivity.lociHighlights.highlightOnly({ loci });
    this.plugin.managers.camera.focusLoci(loci, {
      durationMs: 260,
      extraRadius: 4.5,
    });
    this.plugin.canvas3d?.requestDraw(true);
    return true;
  }

  /**
   * Projects ALL visible, non-hidden heavy atoms across every rendered entity in the 3D scene
   * (polymer residues, pocket sticks, crystal ligand, docked ligand pose, crystal reference overlay,
   * metals/ions, cofactors) into host-relative CSS pixel coordinates for 60+ FPS `Shift+Drag` marquee selection.
   */
  _projectSelectableResiduesToHost() {
    if (!this.plugin?.canvas3d || this._disposed) return [];
    const state = this.plugin.state.data;

    const hostW = this.hostEl?.clientWidth || this.canvasEl?.clientWidth || 0;
    const hostH = this.hostEl?.clientHeight || this.canvasEl?.clientHeight || 0;
    const camera = this.plugin.canvas3d.camera;
    const vp = camera?.viewport;
    if (hostW <= 0 || hostH <= 0 || !vp || vp.width <= 0 || vp.height <= 0) return [];

    const ro = normalizeResidueOverrides(this._sceneAppearance?.residueOverrides);
    const hiddenSet = new Set(ro.hidden);
    const vo = normalizeViewOptics(this._viewOptics);
    const camPos = camera.position;
    const camTarget = camera.target;
    const fx = camTarget[0] - camPos[0];
    const fy = camTarget[1] - camPos[1];
    const fz = camTarget[2] - camPos[2];
    const flen = Math.hypot(fx, fy, fz) || 1;
    const sliceParams = resolveViewSliceParams(vo, this._ligandCentroid || [0, 0, 0], [fx / flen, fy / flen, fz / flen]);

    const projected = Vec4();
    const worldPos = Vec3();
    const out = [];

    const pushProjected = (key, x, y, z, kind) => {
      if (!key || (hiddenSet.size > 0 && hiddenSet.has(key))) return;
      if (sliceParams && !testViewSliceKeep(x, y, z, sliceParams)) return;
      Vec3.set(worldPos, x, y, z);
      camera.project(projected, worldPos);
      if (
        projected[3] <= 0 ||
        !Number.isFinite(projected[0]) ||
        !Number.isFinite(projected[1]) ||
        projected[2] < 0 ||
        projected[2] > 1
      ) {
        return;
      }
      const px = ((projected[0] - vp.x) / vp.width) * hostW;
      const py = ((vp.y + vp.height - projected[1]) / vp.height) * hostH;
      if (Number.isFinite(px) && Number.isFinite(py)) {
        out.push({ key, px, py, kind });
      }
    };

    const projectStructureObj = (structObj, kindHint) => {
      if (!structObj || !Array.isArray(structObj.units)) return;
      const loc = StructureElement.Location.create(structObj);
      for (const unit of structObj.units) {
        if (!Unit.isAtomic(unit)) continue;
        loc.unit = unit;
        const elements = unit.elements;
        for (let i = 0; i < elements.length; i += 1) {
          loc.element = elements[i];
          const elemSym = String(StructureProperties.atom.type_symbol(loc) || '').trim().toUpperCase();
          if (elemSym === 'H' || elemSym === 'D') continue;
          const resName = String(
            StructureProperties.residue.label_comp_id(loc) ||
              StructureProperties.residue.auth_comp_id(loc) ||
              ''
          ).trim().toUpperCase();
          if (WATER_RESIDUES.has(resName)) continue;
          const chain = String(
            StructureProperties.chain.auth_asym_id(loc) ||
              StructureProperties.chain.label_asym_id(loc) ||
              'A'
          ).trim() || 'A';
          const authSeq = StructureProperties.residue.auth_seq_id(loc);
          const labelSeq = StructureProperties.residue.label_seq_id(loc);
          const resSeq = Number.isFinite(authSeq) ? authSeq : labelSeq;
          if (!Number.isFinite(resSeq)) continue;
          const key = normalizeResidueKey(`${chain}:${resSeq}`);
          const x = StructureProperties.atom.x(loc);
          const y = StructureProperties.atom.y(loc);
          const z = StructureProperties.atom.z(loc);
          pushProjected(key, x, y, z, kindHint);
        }
      }
    };

    const dockedActive = Boolean(this._activeDockedCrystalCoords && this._activeDockedCrystalCoords.length >= 3);

    // 1. Visible polymer / pocket residues
    if (this._reprState.cartoon || this._reprState.surface) {
      const polyStruct = this._polymerCompRef ? state.cells.get(this._polymerCompRef)?.obj?.data : null;
      projectStructureObj(polyStruct, 'receptor');
    } else if (this._reprState.pocketSticks) {
      const pocketStruct = this._pocketCompRef ? state.cells.get(this._pocketCompRef)?.obj?.data : null;
      projectStructureObj(pocketStruct, 'receptor');
    }

    // 2. Visible crystal ligand / cofactors (when not replaced by docked pose)
    if (!dockedActive && this._reprState.ligand && this._ligandCompRef) {
      const ligStruct = state.cells.get(this._ligandCompRef)?.obj?.data || null;
      projectStructureObj(ligStruct, 'ligand');
    }

    // 3. Visible metals / ions
    if (this._reprState.metals && this._ionCompRef) {
      const ionStruct = state.cells.get(this._ionCompRef)?.obj?.data || null;
      projectStructureObj(ionStruct, 'metal');
    }

    // 4. Visible docked ligand pose overlay
    if (dockedActive && this._reprState.ligand) {
      const dockedMeta = this._getActiveDockedLigandMeta();
      if (dockedMeta && !hiddenSet.has(dockedMeta.key)) {
        const coords = this._activeDockedCrystalCoords;
        const n = Math.floor(coords.length / 3);
        for (let i = 0; i < n; i += 1) {
          pushProjected(dockedMeta.key, coords[i * 3], coords[i * 3 + 1], coords[i * 3 + 2], 'ligand');
        }
      }
    }

    // 5. Visible crystal reference ligand overlay during redocking
    if (
      dockedActive &&
      this._hasCrystalReference &&
      this._showCrystalReference &&
      this._reprState.crystalLigand &&
      this._baseCrystalCoords?.length >= 3
    ) {
      const refMeta = this._getCrystalRefLigandMeta();
      if (refMeta && !hiddenSet.has(refMeta.key)) {
        const coords = this._baseCrystalCoords;
        const n = Math.floor(coords.length / 3);
        for (let i = 0; i < n; i += 1) {
          pushProjected(refMeta.key, coords[i * 3], coords[i * 3 + 1], coords[i * 3 + 2], 'ligand');
        }
      }
    }

    return out;
  }

  _cancelBoxSelectDrag() {
    if (this._boxWindowCleanup) {
      this._boxWindowCleanup();
      this._boxWindowCleanup = null;
    }
    this._boxDrag = null;
    if (this._boxSelectEl) {
      this._boxSelectEl.style.display = 'none';
    }
  }

  _startBoxSelectDrag(downEv) {
    this._cancelBoxSelectDrag();
    const hostRect = this.hostEl.getBoundingClientRect();
    const clampX = (cx) => Math.max(0, Math.min(cx - hostRect.left, hostRect.width));
    const clampY = (cy) => Math.max(0, Math.min(cy - hostRect.top, hostRect.height));
    const startHostX = clampX(downEv.clientX);
    const startHostY = clampY(downEv.clientY);

    const drag = {
      startClientX: downEv.clientX,
      startClientY: downEv.clientY,
      startHostX,
      startHostY,
      curHostX: startHostX,
      curHostY: startHostY,
      active: false,
      ctrl: Boolean(downEv.ctrlKey || downEv.metaKey),
      alt: Boolean(downEv.altKey),
      projected: null,
    };
    this._boxDrag = drag;

    const resolveMode = (ev) => {
      const alt = Boolean(ev?.altKey ?? drag.alt);
      const ctrl = Boolean(ev?.ctrlKey || ev?.metaKey || drag.ctrl);
      if (alt) return 'subtract';
      if (ctrl) return 'add';
      return 'replace';
    };

    const renderMarquee = (ev) => {
      if (!this._boxSelectEl) return;
      const minX = Math.min(drag.startHostX, drag.curHostX);
      const minY = Math.min(drag.startHostY, drag.curHostY);
      const w = Math.abs(drag.curHostX - drag.startHostX);
      const h = Math.abs(drag.curHostY - drag.startHostY);
      const mode = resolveMode(ev);
      const isSub = mode === 'subtract';
      this._boxSelectEl.style.display = 'block';
      this._boxSelectEl.style.left = `${Math.round(minX)}px`;
      this._boxSelectEl.style.top = `${Math.round(minY)}px`;
      this._boxSelectEl.style.width = `${Math.round(w)}px`;
      this._boxSelectEl.style.height = `${Math.round(h)}px`;
      this._boxSelectEl.style.borderColor = isSub ? '#e11d48' : '#0b63ce';
      this._boxSelectEl.style.background = isSub ? 'rgba(225, 29, 72, 0.13)' : 'rgba(11, 99, 206, 0.14)';
      if (this._boxSelectBadgeEl) {
        const res = selectResiduesInScreenRect(
          drag.projected || [],
          { x0: drag.startHostX, y0: drag.startHostY, x1: drag.curHostX, y1: drag.curHostY },
          { existingKeys: this._selectedResidues, mode }
        );
        const counts = res.boxedCounts || { total: res.boxedKeys.length, receptor: res.boxedKeys.length, ligand: 0, metal: 0 };
        const parts = [];
        if (counts.receptor > 0 || (counts.ligand === 0 && counts.metal === 0)) {
          parts.push(`${counts.receptor} res`);
        }
        if (counts.ligand > 0) {
          parts.push(counts.ligand === 1 ? 'Lig' : `${counts.ligand} Lig`);
        }
        if (counts.metal > 0) {
          parts.push(counts.metal === 1 ? 'Ion' : `${counts.metal} Ion`);
        }
        const prefix = mode === 'add' ? '+' : mode === 'subtract' ? '−' : '';
        const modeTag = mode === 'add' ? ' (Add)' : mode === 'subtract' ? ' (Remove)' : '';
        this._boxSelectBadgeEl.textContent = `${prefix}${parts.join(' + ')}${modeTag}`;
        this._boxSelectBadgeEl.style.background = isSub ? 'rgba(225, 29, 72, 0.92)' : 'rgba(11, 99, 206, 0.92)';
      }
    };

    const onMove = (ev) => {
      if (this._boxDrag !== drag) return;
      ev.preventDefault();
      drag.curHostX = clampX(ev.clientX);
      drag.curHostY = clampY(ev.clientY);
      const dist = Math.hypot(ev.clientX - drag.startClientX, ev.clientY - drag.startClientY);
      if (!drag.active && dist >= MOLSTAR_BOX_SELECT_DRAG_PX) {
        drag.active = true;
        drag.projected = this._projectSelectableResiduesToHost();
      }
      if (drag.active) {
        renderMarquee(ev);
      }
    };

    const onUp = (ev) => {
      if (this._boxDrag !== drag) return;
      ev.preventDefault();
      const wasActive = drag.active;
      const projected = drag.projected || [];
      const finalX = clampX(ev.clientX);
      const finalY = clampY(ev.clientY);
      const mode = resolveMode(ev);
      this._cancelBoxSelectDrag();

      if (wasActive) {
        const res = selectResiduesInScreenRect(
          projected,
          { x0: drag.startHostX, y0: drag.startHostY, x1: finalX, y1: finalY },
          { existingKeys: this._selectedResidues, mode }
        );
        this._callbacks.onBoxSelectResidues?.({
          boxedKeys: res.boxedKeys,
          selectedKeys: res.nextSelectedKeys,
          mode: res.mode,
        });
      } else if (this.plugin?.canvas3d && this.canvasEl) {
        // Stationary Shift+Click (< 6 px drag): fall back to entity pick for range/toggle selection.
        const cRect = this.canvasEl.getBoundingClientRect();
        const ox = (ev.clientX || 0) - cRect.left;
        const oy = (ev.clientY || 0) - cRect.top;
        const pick = this.plugin.canvas3d.identify([ox, oy]);
        const picked = pick ? this.plugin.canvas3d.getLoci(pick.id) : null;
        const info = picked ? this._extractLociInfo(picked.loci) : null;
        if (isSelectableEntityInfo(info)) {
          this._callbacks.onSelectResidue?.({
            chain: info.chain,
            resSeq: info.resSeq,
            resName: info.resName,
            insCode: info.insCode || '',
            atomName: info.atomName || '',
            source: info.source,
            modifiers: { shift: true, ctrl: Boolean(ev.ctrlKey || ev.metaKey || drag.ctrl), alt: Boolean(ev.altKey || drag.alt) },
          });
        }
      }
    };

    const onCancel = () => {
      if (this._boxDrag === drag) this._cancelBoxSelectDrag();
    };

    const onKeyDown = (ev) => {
      if (ev?.key === 'Escape' && this._boxDrag === drag) {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        this._cancelBoxSelectDrag();
      }
    };

    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onCancel, true);
    window.addEventListener('blur', onCancel);
    window.addEventListener('keydown', onKeyDown, true);
    this._boxWindowCleanup = () => {
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onCancel, true);
      window.removeEventListener('blur', onCancel);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }

  /**
   * Smoothly resets the Mol* camera to frame the entire loaded complex without altering representations.
   *
   * @param {{ durationMs?: number }} [opts]
   * @returns {boolean}
   */
  resetCamera({ durationMs = 260 } = {}) {
    if (!this.plugin || this._disposed) return false;
    const dur = Number.isFinite(Number(durationMs)) ? Math.max(0, Number(durationMs)) : 260;
    try {
      PluginCommands.Camera.Reset(this.plugin, { durationMs: dur });
      this.plugin.canvas3d?.requestDraw(true);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Smoothly focuses the camera on an array of `[x, y, z]` crystal coordinates.
   *
   * @param {Array<number[]>} coordsList
   * @returns {boolean}
   */
  focusAtoms(coordsList) {
    if (!this.plugin || this._disposed || !Array.isArray(coordsList) || coordsList.length === 0) {
      return false;
    }
    const pts = [];
    for (const item of coordsList) {
      const pt = normalizeMeasurementCoords(item);
      if (pt) pts.push(pt);
    }
    if (pts.length === 0) return false;

    let sx = 0;
    let sy = 0;
    let sz = 0;
    for (const [x, y, z] of pts) {
      sx += x;
      sy += y;
      sz += z;
    }
    const cx = sx / pts.length;
    const cy = sy / pts.length;
    const cz = sz / pts.length;

    let maxR = 0;
    for (const [x, y, z] of pts) {
      const r = Math.hypot(x - cx, y - cy, z - cz);
      if (r > maxR) maxR = r;
    }
    const rad = Math.max(2.5, maxR);
    this.plugin.managers.camera.focusSphere(
      Sphere3D.create(Vec3.create(cx, cy, cz), rad),
      { durationMs: 260, extraRadius: 4.0 }
    );
    this.plugin.canvas3d?.requestDraw(true);
    return true;
  }

  /**
   * Highlights the interacting receptor residue and focuses the camera on the 2D->3D contact atom pair.
   *
   * @param {string} chain
   * @param {number} resSeq
   * @param {number[] | null} proteinCoords3d
   * @param {number[] | null} ligandCoords3d
   * @returns {boolean}
   */
  focusContactPair(chain, resSeq, proteinCoords3d, ligandCoords3d) {
    if (!this.plugin || this._disposed) return false;
    const pPt = normalizeMeasurementCoords(proteinCoords3d);
    const lPt = normalizeMeasurementCoords(ligandCoords3d);
    const loci = this._getResidueLoci(chain, resSeq);
    if (loci) {
      this.plugin.managers.interactivity.lociHighlights.highlightOnly({ loci });
    }
    if (pPt && lPt) {
      this.focusAtoms([pPt, lPt]);
      return true;
    }
    return loci ? this.focusResidue(chain, resSeq) : false;
  }

  /**
   * Switches Mol* picking granularity between `'residue'` (`off`) and `'element'` (`distance`/`angle`/`dihedral`).
   *
   * @param {'off' | 'distance' | 'angle' | 'dihedral'} mode
   * @returns {'off' | 'distance' | 'angle' | 'dihedral'}
   */
  setMeasurementMode(mode = 'off') {
    const raw = String(mode ?? 'off').trim().toLowerCase();
    const normalized =
      raw === 'distance' || raw === 'angle' || raw === 'dihedral' ? raw : 'off';
    this._measurementMode = normalized;
    if (normalized === 'off' && this._pendingMeasureAtoms.length > 0) {
      this._pendingMeasureAtoms = [];
      void this._enqueue(() => this._syncMeasurementsShape());
    }
    if (this.plugin && !this._disposed) {
      this.plugin.managers.interactivity.setProps({
        granularity: normalized === 'off' ? 'residue' : 'element',
      });
    }
    return this._measurementMode;
  }

  /**
   * Highlights currently picked (in-progress) measurement atoms in 3D before the measurement completes.
   *
   * @param {Array<object>} [atoms]
   */
  async setPendingMeasurementAtoms(atoms = []) {
    this._pendingMeasureAtoms = Array.isArray(atoms) ? [...atoms] : [];
    return this._enqueue(async () => {
      if (!this.plugin || this._disposed) {
        return [...this._pendingMeasureAtoms];
      }
      await this._syncMeasurementsShape();
      return [...this._pendingMeasureAtoms];
    });
  }

  /**
   * Registers interaction callbacks `{ onHoverResidue, onClickResidue, onPickAtom }`.
   *
   * @param {{ onHoverResidue?: Function, onClickResidue?: Function, onPickAtom?: Function }} [callbacks]
   */
  setCallbacks(callbacks = {}) {
    this._callbacks = callbacks && typeof callbacks === 'object' ? { ...callbacks } : {};
  }

  _extractLociInfo(loci) {
    if (!loci) return null;

    if (ShapeGroup.isLoci(loci) || Shape.isLoci(loci)) {
      const shapeName = loci.shape?.name;
      if (shapeName === 'KITE Ligand Surface') {
        const meta = this._getActiveDockedLigandMeta() || this._getCrystalRefLigandMeta();
        if (!meta) return null;
        return {
          source: 'ligand',
          chain: meta.chain,
          resSeq: meta.resSeq,
          resName: meta.resName,
          atomName: '',
          elem: '',
          coords: [...(meta.coords || this._ligandCentroid || [0, 0, 0])],
          atomIndex: 0,
        };
      }
      if (shapeName !== 'Docked Ligand Pose' && shapeName !== 'Crystal Reference Ligand') {
        return null;
      }
      let groupId = null;
      if (ShapeGroup.isLoci(loci) && loci.groups?.length > 0 && !OrderedSet.isEmpty(loci.groups[0].ids)) {
        groupId = OrderedSet.getAt(loci.groups[0].ids, 0);
      }
      if (groupId === null || !Number.isInteger(groupId) || groupId < 0) {
        return null;
      }
      if (shapeName === 'Crystal Reference Ligand') {
        const refAtoms = this._baseLigandAtoms?.length
          ? this._baseLigandAtoms
          : loci.shape.sourceData?.atoms || [];
        const refCoords =
          this._baseCrystalCoords?.length >= refAtoms.length * 3
            ? this._baseCrystalCoords
            : loci.shape.sourceData?.coords || [];
        if (groupId >= refAtoms.length || (groupId * 3 + 2) >= refCoords.length) {
          return null;
        }
        const refAtom = refAtoms[groupId];
        return {
          source: 'crystal-ligand',
          chain: refAtom.chain || 'B',
          resSeq: Number.isFinite(refAtom.resSeq) ? refAtom.resSeq : 1,
          resName: refAtom.resName || this._ligandRes || 'LIG',
          atomName: refAtom.name || `${refAtom.elem || 'C'}${groupId + 1}`,
          elem: refAtom.elem || 'C',
          coords: [
            Number(refCoords[groupId * 3]),
            Number(refCoords[groupId * 3 + 1]),
            Number(refCoords[groupId * 3 + 2]),
          ],
          atomIndex: groupId,
        };
      }
      const atoms = this._activePoseAtoms || loci.shape.sourceData?.atoms || [];
      const coords = this._activeDockedCrystalCoords || loci.shape.sourceData?.coords || [];
      if (groupId >= atoms.length || (groupId * 3 + 2) >= coords.length) {
        return null;
      }
      const atom = atoms[groupId];
      const fallbackResSeq = this._baseLigandAtoms[0]?.resSeq ?? 1;
      const fallbackChain = this._baseLigandAtoms[0]?.chain || 'L';
      return {
        source: 'ligand',
        chain: atom.chain || fallbackChain,
        resSeq: Number.isFinite(atom.resSeq) ? atom.resSeq : fallbackResSeq,
        resName: atom.resName || this._ligandRes || 'LIG',
        atomName: atom.name || `${atom.elem || 'C'}${groupId + 1}`,
        elem: atom.elem || 'C',
        coords: [
          Number(coords[groupId * 3]),
          Number(coords[groupId * 3 + 1]),
          Number(coords[groupId * 3 + 2]),
        ],
        atomIndex: groupId,
      };
    }

    const targetLoci = Bond.isLoci(loci) && !Bond.isLociEmpty(loci)
      ? Bond.toFirstStructureElementLoci(loci)
      : loci;

    if (!StructureElement.Loci.is(targetLoci) || StructureElement.Loci.isEmpty(targetLoci)) {
      return null;
    }
    const loc = StructureElement.Loci.getFirstLocation(targetLoci);
    if (!loc || !Unit.isAtomic(loc.unit)) {
      return null;
    }

    const chain = String(
      StructureProperties.chain.auth_asym_id(loc) ||
      StructureProperties.chain.label_asym_id(loc) ||
      'A'
    ).trim() || 'A';
    const authSeq = StructureProperties.residue.auth_seq_id(loc);
    const labelSeq = StructureProperties.residue.label_seq_id(loc);
    const resSeq = Number.isFinite(authSeq) ? authSeq : labelSeq;
    const insCode = String(StructureProperties.residue.pdbx_PDB_ins_code(loc) || '').trim();
    const resName = String(
      StructureProperties.residue.label_comp_id(loc) ||
      StructureProperties.residue.auth_comp_id(loc) ||
      'UNK'
    ).trim();
    const atomName = String(
      StructureProperties.atom.label_atom_id(loc) ||
      StructureProperties.atom.auth_atom_id(loc) ||
      ''
    ).trim();
    const elem = String(StructureProperties.atom.type_symbol(loc) || '').trim().toUpperCase();
    const x = StructureProperties.atom.x(loc);
    const y = StructureProperties.atom.y(loc);
    const z = StructureProperties.atom.z(loc);
    const sourceIndex = StructureProperties.atom.sourceIndex(loc);
    const entityType = StructureProperties.entity.type(loc);

    const upperRes = resName.toUpperCase();
    let source = 'receptor';
    if (METAL_RESIDUES.has(upperRes) || (entityType === 'non-polymer' && METAL_RESIDUES.has(elem))) {
      source = 'metal';
    } else if (
      (this._ligandRes && upperRes === this._ligandRes) ||
      (entityType === 'non-polymer' && !WATER_RESIDUES.has(upperRes))
    ) {
      source = 'ligand';
    }

    return {
      source,
      chain,
      resSeq,
      insCode,
      resName,
      atomName,
      elem,
      coords: [x, y, z],
      atomIndex: Number.isInteger(sourceIndex) ? sourceIndex : loc.element,
    };
  }

  /**
   * Renders 3D geometry measurements (purple distance dashes, emerald angle arms + 12-segment arcs)
   * and projects crystal-coordinate HUD pills over the Mol* viewport.
   *
   * @param {Array<object>} [measurements]
   * @returns {Promise<Array<object>>}
   */
  async setMeasurements(measurements = []) {
    this._measurements = normalizeMeasurementsList(measurements);
    return this._enqueue(async () => {
      if (!this.plugin || this._disposed) {
        return [...this._measurements];
      }
      await this._syncMeasurementsShape();
      return [...this._measurements];
    });
  }

  async _syncMeasurementsShape() {
    if (!this.plugin || this._disposed) return;
    const plugin = this.plugin;
    const state = plugin.state.data;
    const items = this._measurements;
    const pending = this._pendingMeasureAtoms;
    const hasExisting =
      this._measureShapeProviderRef &&
      state.cells.has(this._measureShapeProviderRef) &&
      this._measureShapeReprRef &&
      state.cells.has(this._measureShapeReprRef);

    if (items.length === 0 && pending.length === 0) {
      if (hasExisting) {
        setSubtreeVisibility(state, this._measureShapeReprRef, true);
      }
      this._renderMeasurementLabels();
      plugin.canvas3d?.requestDraw(true);
      return;
    }

    const payload = { measurements: items, pendingAtoms: pending };
    if (!hasExisting) {
      const builder = plugin.build();
      const providerNode = builder
        .to(StateTransform.RootRef)
        .apply(KiteMeasurementsShapeTransform, payload, { state: { isGhost: true } });
      const reprNode = providerNode.apply(StateTransforms.Representation.ShapeRepresentation3D, {
        alpha: 0.96,
        material: SCIENTIFIC_MATERIAL,
        doubleSided: true,
      });
      this._measureShapeProviderRef = providerNode.ref;
      this._measureShapeReprRef = reprNode.ref;
      await builder.commit({ revertOnError: true });
    } else {
      const builder = plugin.build();
      builder.to(this._measureShapeProviderRef).update(payload);
      await builder.commit({ revertOnError: true });
      setSubtreeVisibility(state, this._measureShapeReprRef, false);
    }

    this._flushCanvasSync();
  }

  async _syncDiscoveryLayer(key, { label, spheres = [], cylinders = [], meshes = [], alpha = 0.85 } = {}) {
    if (!this.plugin || this._disposed) return;
    const plugin = this.plugin;
    const state = plugin.state.data;
    const entry = this._discoveryOverlays.get(key) || { providerRef: null, reprRef: null };
    const hasExisting =
      entry.providerRef &&
      state.cells.has(entry.providerRef) &&
      entry.reprRef &&
      state.cells.has(entry.reprRef);

    if (spheres.length === 0 && cylinders.length === 0 && meshes.length === 0) {
      if (hasExisting) {
        setSubtreeVisibility(state, entry.reprRef, true);
      }
      plugin.canvas3d?.requestDraw(true);
      return;
    }

    const payload = { label: label || key, spheres, cylinders, meshes };
    if (!hasExisting) {
      const builder = plugin.build();
      const providerNode = builder
        .to(StateTransform.RootRef)
        .apply(KiteDiscoveryOverlayShapeTransform, payload, { state: { isGhost: true } });
      const reprNode = providerNode.apply(StateTransforms.Representation.ShapeRepresentation3D, {
        alpha,
        material: SCIENTIFIC_MATERIAL,
        doubleSided: true,
      });
      this._discoveryOverlays.set(key, {
        providerRef: providerNode.ref,
        reprRef: reprNode.ref,
      });
      await builder.commit({ revertOnError: true });
    } else {
      const builder = plugin.build();
      builder.to(entry.providerRef).update(payload);
      await builder.commit({ revertOnError: true });
      setSubtreeVisibility(state, entry.reprRef, false);
    }
    this._flushCanvasSync();
  }

  async _syncDensityWireframeLayer(key, { label, layers = [], alpha = 0.9 } = {}) {
    if (!this.plugin || this._disposed) return;
    const plugin = this.plugin;
    const state = plugin.state.data;
    const entry = this._discoveryOverlays.get(key) || { providerRef: null, reprRef: null };
    const hasExisting =
      entry.providerRef &&
      state.cells.has(entry.providerRef) &&
      entry.reprRef &&
      state.cells.has(entry.reprRef);

    const nonEmpty = (Array.isArray(layers) ? layers : []).filter(
      (l) => Array.isArray(l?.edge_coords) && l.edge_coords.length >= 6
    );
    if (nonEmpty.length === 0) {
      if (hasExisting) {
        setSubtreeVisibility(state, entry.reprRef, true);
      }
      plugin.canvas3d?.requestDraw(true);
      return;
    }

    const payload = { label: label || 'Electron Density Wireframe', layers: nonEmpty };
    if (!hasExisting) {
      const builder = plugin.build();
      const providerNode = builder
        .to(StateTransform.RootRef)
        .apply(KiteDensityWireframeShapeTransform, payload, { state: { isGhost: true } });
      const reprNode = providerNode.apply(StateTransforms.Representation.ShapeRepresentation3D, {
        alpha,
        sizeFactor: 1.5,
      });
      this._discoveryOverlays.set(key, {
        providerRef: providerNode.ref,
        reprRef: reprNode.ref,
      });
      await builder.commit({ revertOnError: true });
    } else {
      const builder = plugin.build();
      builder.to(entry.providerRef).update(payload);
      await builder.commit({ revertOnError: true });
      setSubtreeVisibility(state, entry.reprRef, false);
    }
    this._flushCanvasSync();
  }

  async setMutationOverlay(report) {
    return this._enqueue(async () => {
      if (!report) {
        await this._syncDiscoveryLayer('mutation', { label: 'Point Mutation Overlay', spheres: [], cylinders: [] });
        return;
      }
      const spheres = [];
      const cylinders = [];
      const atoms = Array.isArray(report.mutated_atoms) ? report.mutated_atoms : [];
      const elemColor = (el) => {
        const u = String(el || 'C').toUpperCase();
        if (u === 'O') return 0xef4444;
        if (u === 'N') return 0x2563eb;
        if (u === 'S') return 0xd97706;
        return 0x7c3aed; // distinct violet carbons for mutant side-chain preview
      };
      for (const a of atoms) {
        spheres.push({
          coords: a.coords,
          radius: 0.34,
          color: elemColor(a.elem),
          label: `${report.short_label || 'Mutant'} · ${a.atom_name}`,
        });
      }
      // Covalent bonds between mutated side-chain heavy atoms (<= 1.95 A)
      for (let i = 0; i < atoms.length; i++) {
        for (let j = i + 1; j < atoms.length; j++) {
          const a = atoms[i].coords;
          const b = atoms[j].coords;
          const d = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
          if (d > 0.6 && d <= 1.95) {
            cylinders.push({
              a,
              b,
              radius: 0.13,
              color: 0x7c3aed,
              dashed: false,
              label: `${report.short_label || 'Mutant'} side chain`,
            });
          }
        }
      }
      for (const c of report.clashes || []) {
        cylinders.push({
          a: c.atom_a_coords,
          b: c.atom_b_coords,
          radius: 0.10,
          color: 0xdc2626,
          dashed: true,
          label: `Clash ${c.protein_atom} ↔ ${c.partner_label} (${Number(c.distance_angstrom || 0).toFixed(2)} Å)`,
        });
      }
      await this._syncDiscoveryLayer('mutation', {
        label: `Mutation ${report.short_label || ''}`,
        spheres,
        cylinders,
        alpha: 0.92,
      });
    });
  }

  async clearMutationOverlay() {
    return this.setMutationOverlay(null);
  }

  async setPocketOverlay(pockets = []) {
    return this._enqueue(async () => {
      const spheres = [];
      const list = Array.isArray(pockets) ? pockets : [];
      for (const p of list) {
        const dScore = Number(p.druggability_score ?? 0);
        const color = dScore >= 0.65 ? 0x10b981 : dScore >= 0.4 ? 0x0b63ce : 0x64748b;
        const pts = Array.isArray(p.alpha_spheres) && p.alpha_spheres.length > 0
          ? p.alpha_spheres
          : (Array.isArray(p.center) ? [{ coords: p.center, radius: 1.8 }] : []);
        for (const s of pts) {
          spheres.push({
            coords: s.coords || s,
            radius: Number(s.radius ?? 1.25),
            color,
            label: `Pocket #${p.rank} · Drug ${dScore.toFixed(2)} · ${Math.round(Number(p.volume_angstrom3 || 0))} Å³`,
          });
        }
      }
      await this._syncDiscoveryLayer('pockets', {
        label: 'Pocket Hunter Cavities',
        spheres,
        cylinders: [],
        alpha: 0.44,
      });
    });
  }

  async setPharmacophoreOverlay(features = []) {
    return this._enqueue(async () => {
      const colorMap = {
        hbd: 0x06b6d4,
        hba: 0xf43f5e,
        aromatic: 0x8b5cf6,
        hydrophobic: 0xf59e0b,
        cationic: 0x2563eb,
        anionic: 0xdc2626,
        halogen: 0x10b981,
        metal: 0x14b8a6,
      };
      const spheres = (Array.isArray(features) ? features : []).map((f) => ({
        coords: f.coords,
        radius: Number(f.tolerance_angstrom ?? 1.2),
        color: colorMap[String(f.kind || '').toLowerCase()] ?? 0x0b63ce,
        label: `${String(f.kind || 'FEAT').toUpperCase()} · ${f.label || ''} (${Math.round(Number(f.weight ?? 1) * 100)}%)`,
      }));
      await this._syncDiscoveryLayer('pharmacophore', {
        label: '3D Pharmacophore Features',
        spheres,
        cylinders: [],
        alpha: 0.42,
      });
    });
  }

  async setDensityOverlay(report, { style = 'wireframe', show2fofc = true, showFofc = true, showPeaks = true } = {}) {
    return this._enqueue(async () => {
      if (!report) {
        await this._syncDensityWireframeLayer('density-wire', { layers: [] });
        await this._syncDiscoveryLayer('density-surf', { label: 'Density Surface', meshes: [] });
        await this._syncDiscoveryLayer('density-peaks', { label: 'Fo-Fc Peaks', spheres: [] });
        return;
      }

      const activeContours = [];
      if (show2fofc && report.contour_2fofc) activeContours.push(report.contour_2fofc);
      if (showFofc && report.contour_fofc_pos) activeContours.push(report.contour_fofc_pos);
      if (showFofc && report.contour_fofc_neg) activeContours.push(report.contour_fofc_neg);

      if (style === 'surface') {
        await this._syncDensityWireframeLayer('density-wire', { layers: [] });
        const meshes = activeContours
          .filter((c) => Array.isArray(c.vertices) && Array.isArray(c.indices) && c.indices.length >= 3)
          .map((c) => ({
            vertices: c.vertices,
            indices: c.indices,
            color: c.color_hex ?? 0x2563eb,
            label: c.label || 'Density Isosurface',
          }));
        await this._syncDiscoveryLayer('density-surf', {
          label: 'Electron Density Surface',
          meshes,
          alpha: 0.34,
        });
      } else {
        await this._syncDiscoveryLayer('density-surf', { label: 'Density Surface', meshes: [] });
        await this._syncDensityWireframeLayer('density-wire', {
          label: 'Electron Density Wireframe',
          layers: activeContours,
          alpha: 0.92,
        });
      }

      const peakSpheres = showPeaks && Array.isArray(report.diff_peaks)
        ? report.diff_peaks.map((pk) => ({
            coords: pk.coords,
            radius: 0.42,
            color: pk.kind === 'negative_clash' ? 0xdc2626 : 0x16a34a,
            label: `${pk.kind === 'negative_clash' ? '-Fo-Fc Clash' : '+Fo-Fc Unmodeled'} (${Number(pk.sigma).toFixed(1)}σ) near ${pk.nearest_label}`,
          }))
        : [];
      await this._syncDiscoveryLayer('density-peaks', {
        label: 'Fo-Fc Difference Peaks',
        spheres: peakSpheres,
        alpha: 0.85,
      });
    });
  }

  async setHydrositeOverlay(sites = [], { showUnhappy = true, showHappy = true, showNeutral = false } = {}) {
    return this._enqueue(async () => {
      const list = Array.isArray(sites) ? sites : [];
      const spheres = [];
      for (const s of list) {
        const cls = String(s.classification || '');
        if (cls === 'unhappy_displaceable' && !showUnhappy) continue;
        if (cls === 'happy_structural' && !showHappy) continue;
        if (cls === 'neutral' && !showNeutral) continue;
        const color =
          cls === 'unhappy_displaceable'
            ? 0xdc2626
            : cls === 'happy_structural'
              ? 0x0b63ce
              : 0xd97706;
        const isThermo = Boolean(s.is_thermodynamic_estimate);
        const dg = Number(s.delta_g_kcal_mol ?? 0);
        const sc = Number(s.site_score ?? 0);
        const metricLabel = isThermo
          ? `ΔG ${dg >= 0 ? '+' : ''}${dg.toFixed(2)} kcal/mol`
          : `Score ${sc >= 0 ? '+' : ''}${sc.toFixed(2)} (static)`;
        spheres.push({
          coords: s.coords,
          radius: Math.max(0.55, Math.min(1.15, Number(s.radius ?? 0.82))),
          color,
          label: `${s.site_id || 'W'} · ${metricLabel} (${cls.replace('_', ' ')})`,
        });
      }
      await this._syncDiscoveryLayer('hydrosite', {
        label: 'HydroSite Pocket Waters',
        spheres,
        cylinders: [],
        alpha: 0.72,
      });
    });
  }

  async setStrainOverlay(torsions = []) {
    return this._enqueue(async () => {
      const list = Array.isArray(torsions) ? torsions : [];
      const cylinders = [];
      for (const t of list) {
        if (!Array.isArray(t.atom_a_coords) || !Array.isArray(t.atom_b_coords)) continue;
        const sev = String(t.severity || 'relaxed');
        const color = sev === 'strained' ? 0xdc2626 : sev === 'moderate' ? 0xf59e0b : 0x10b981;
        const radius = sev === 'strained' ? 0.16 : sev === 'moderate' ? 0.125 : 0.095;
        cylinders.push({
          a: t.atom_a_coords,
          b: t.atom_b_coords,
          radius,
          color,
          dashed: false,
          label: `${t.bond_label || 'Torsion'} · ${Number(t.dihedral_deg ?? 0).toFixed(0)}° (${Number(t.strain_kcal_mol ?? 0).toFixed(2)} kcal/mol, ${sev})`,
        });
      }
      await this._syncDiscoveryLayer('strain', {
        label: 'Conformational Torsion Strain',
        spheres: [],
        cylinders,
        alpha: 0.92,
      });
    });
  }

  async clearDiscoveryOverlays() {
    return this._enqueue(async () => {
      for (const key of ['mutation', 'pockets', 'pharmacophore', 'density-surf', 'density-peaks', 'hydrosite', 'strain']) {
        await this._syncDiscoveryLayer(key, { label: key, spheres: [], cylinders: [], meshes: [] });
      }
      await this._syncDensityWireframeLayer('density-wire', { layers: [] });
    });
  }

  _renderMeasurementLabels() {
    const layer = this._measureLabelLayerEl;
    if (!layer) return;

    const items = this._measurements;
    if (!this.plugin?.canvas3d || this._disposed || items.length === 0) {
      for (let i = 0; i < layer.children.length; i++) {
        layer.children[i].style.display = 'none';
      }
      return;
    }

    const hostW = this.hostEl?.clientWidth || this.canvasEl?.clientWidth || 0;
    const hostH = this.hostEl?.clientHeight || this.canvasEl?.clientHeight || 0;
    const camera = this.plugin.canvas3d.camera;
    const vp = camera?.viewport;
    if (hostW <= 0 || hostH <= 0 || !vp || vp.width <= 0 || vp.height <= 0) {
      for (let i = 0; i < layer.children.length; i++) {
        layer.children[i].style.display = 'none';
      }
      return;
    }

    while (layer.children.length < items.length) {
      const pill = document.createElement('div');
      pill.className = 'kite-molstar-measure-pill';
      Object.assign(pill.style, {
        position: 'absolute',
        left: '0',
        top: '0',
        padding: '2px 7px',
        borderRadius: '999px',
        background: 'rgba(255, 255, 255, 0.95)',
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
        fontSize: '11px',
        fontWeight: '600',
        lineHeight: '1.35',
        boxShadow: '0 2px 6px rgba(15, 23, 42, 0.12)',
        whiteSpace: 'nowrap',
        pointerEvents: 'none',
        display: 'none',
      });
      layer.appendChild(pill);
    }
    for (let i = items.length; i < layer.children.length; i++) {
      layer.children[i].style.display = 'none';
    }

    const projected = Vec4();
    for (let i = 0; i < items.length; i++) {
      const m = items[i];
      const pill = layer.children[i];
      let worldPos = null;

      if (m.kind === 'dihedral' && m.atoms.length >= 4) {
        const pA = Vec3.create(...m.atoms[0].coords);
        const pB = Vec3.create(...m.atoms[1].coords);
        const pC = Vec3.create(...m.atoms[2].coords);
        const pD = Vec3.create(...m.atoms[3].coords);
        worldPos = computeDihedralArcPoints(pA, pB, pC, pD, 12).labelPos;
      } else if (m.kind === 'angle' && m.atoms.length >= 3) {
        const pA = Vec3.create(...m.atoms[0].coords);
        const pB = Vec3.create(...m.atoms[1].coords);
        const pC = Vec3.create(...m.atoms[2].coords);
        worldPos = computeAngleArcPoints(pA, pB, pC, 12).labelPos;
      } else if (m.atoms.length >= 2) {
        const a = m.atoms[0].coords;
        const b = m.atoms[1].coords;
        worldPos = Vec3.create(
          (a[0] + b[0]) * 0.5,
          (a[1] + b[1]) * 0.5,
          (a[2] + b[2]) * 0.5
        );
      }

      if (!worldPos) {
        pill.style.display = 'none';
        continue;
      }

      camera.project(projected, worldPos);
      if (
        projected[3] <= 0 ||
        !Number.isFinite(projected[0]) ||
        !Number.isFinite(projected[1]) ||
        projected[2] < 0 ||
        projected[2] > 1
      ) {
        pill.style.display = 'none';
        continue;
      }

      const px = ((projected[0] - vp.x) / vp.width) * hostW;
      const py = ((vp.y + vp.height - projected[1]) / vp.height) * hostH;
      if (!Number.isFinite(px) || !Number.isFinite(py) || px < -80 || px > hostW + 80 || py < -40 || py > hostH + 40) {
        pill.style.display = 'none';
        continue;
      }

      const isDihedral = m.kind === 'dihedral';
      const isAngle = m.kind === 'angle';
      const accent = isDihedral ? '#b45309' : isAngle ? '#0f766e' : '#6d28d9';
      pill.textContent = m.label;
      pill.style.color = accent;
      pill.style.border = `1px solid ${accent}`;
      pill.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px) translate(-50%, -50%)`;
      pill.style.display = 'block';
    }
  }

  /**
   * Smoothly focuses camera on the active docked pose or crystal ligand.
   *
   * @returns {boolean}
   */
  focusLigand({ durationMs = 260, extraRadius = 5.5 } = {}) {
    if (!this.plugin || this._disposed) return false;
    const dur = Number.isFinite(Number(durationMs)) ? Math.max(0, Number(durationMs)) : 260;
    const pad = Number.isFinite(Number(extraRadius)) ? Math.max(1.0, Number(extraRadius)) : 5.5;

    if (this._activeDockedCrystalCoords && this._activeDockedCrystalCoords.length >= 3) {
      const coords = this._activeDockedCrystalCoords;
      const n = Math.floor(coords.length / 3);
      let sx = 0;
      let sy = 0;
      let sz = 0;
      for (let i = 0; i < n; i++) {
        sx += coords[i * 3];
        sy += coords[i * 3 + 1];
        sz += coords[i * 3 + 2];
      }
      const cx = sx / n;
      const cy = sy / n;
      const cz = sz / n;
      let maxR = 2.0;
      for (let i = 0; i < n; i++) {
        const r = Math.hypot(coords[i * 3] - cx, coords[i * 3 + 1] - cy, coords[i * 3 + 2] - cz);
        if (r > maxR) maxR = r;
      }
      this.plugin.managers.interactivity.lociHighlights.highlightOnly({ loci: EmptyLoci });
      this.plugin.managers.camera.focusSphere(
        Sphere3D.create(Vec3.create(cx, cy, cz), maxR),
        { durationMs: dur, extraRadius: pad }
      );
      this.plugin.canvas3d?.requestDraw(true);
      return true;
    }

    const structureData = this._getCurrentStructureData();
    if (!structureData) return false;

    const sel = this._ligandRes
      ? Script.getStructureSelection(
          (Q) =>
            Q.struct.generator.atomGroups({
              'residue-test': Q.core.rel.eq([
                Q.struct.atomProperty.macromolecular.auth_comp_id(),
                this._ligandRes,
              ]),
            }),
          structureData
        )
      : Script.getStructureSelection(
          () => StructureSelectionQueries.ligand.expression,
          structureData
        );

    if (StructureSelection.isEmpty(sel)) {
      return this._focusBindingSiteImmediate(dur);
    }

    const loci = StructureSelection.toLociWithSourceUnits(sel);
    this.plugin.managers.interactivity.lociHighlights.highlightOnly({ loci });
    this.plugin.managers.camera.focusLoci(loci, {
      durationMs: dur,
      extraRadius: pad,
    });
    this.plugin.canvas3d?.requestDraw(true);
    return true;
  }

  async _syncDockedPocketComponent(crystalCoords, { force = false } = {}) {
    const cutoff = Math.max(0.5, Number(this._sceneAppearance?.pocketRadius) || 5.0);
    if (crystalCoords && crystalCoords.length >= 3 && this._rawLoadedPdbText) {
      const keys = extractPocketResidueKeysNearCoords(
        this._rawLoadedPdbText,
        crystalCoords,
        cutoff,
        this._ligandRes
      );
      const nextSig = `${cutoff.toFixed(2)}|${keys.map((k) => `${k.chain}:${k.resSeq}`).join(',')}`;
      if (!force && nextSig === this._dockedPocketSig && (keys.length === 0 || this._dockedPocketExpr)) {
        return false;
      }
      this._dockedPocketKeys = keys;
      this._dockedPocketSig = nextSig;
      this._dockedPocketExpr =
        keys.length > 0 ? buildStaticPocketExpression(keys, this._baseLigandExpr) : null;
    } else {
      if (
        !force &&
        !this._dockedPocketExpr &&
        !this._dockedPocketSig &&
        this._dockedPocketKeys.length === 0
      ) {
        return false;
      }
      this._dockedPocketKeys = [];
      this._dockedPocketSig = '';
      this._dockedPocketExpr = null;
    }

    if (!this.plugin || this._disposed) return true;
    const state = this.plugin.state.data;
    if (!this._pocketCompRef || !state.cells.has(this._pocketCompRef)) {
      return false;
    }
    const ro = normalizeResidueOverrides(this._sceneAppearance?.residueOverrides);
    const effPocketExpr = this._buildPocketExprWithOverrides(ro);
    const labelR = Number.isFinite(cutoff) ? `${cutoff.toFixed(1).replace(/\.0$/, '')} Å` : '5 Å';
    const builder = this.plugin.build();
    builder.to(this._pocketCompRef).update({
      type: { name: 'expression', params: effPocketExpr },
      nullIfEmpty: false,
      label: `Binding Pocket (${labelR})`,
    });
    await builder.commit({ revertOnError: true });
    await this._syncOverpaintTransforms(ro);
    return true;
  }

  async _hideDockedPoseOverlay({ suppressCrystal = false } = {}) {
    this._activeDockedCrystalCoords = null;
    this._activePoseAtoms = null;
    this._activePoseBonds = null;
    this._suppressCrystalLigand = Boolean(suppressCrystal);
    this._hasCrystalReference = false;
    this._showCrystalReference = false;
    this._activeCrystalRmsd = null;
    await this._syncDockedPocketComponent(null);
    this._rebuildSelectableEntityMeta();
    if (!this.plugin) return;
    this._syncVisibilityFromReprState();
    this._syncSelectedResiduesVisual();
  }

  /**
   * Immediately visualizes a selected docking pose inside Mol* by converting centered flat XYZ coordinates
   * to crystal PDB space and updating the 3D ball-and-stick + H-bond shape overlay (<2 ms).
   * Pass `null` to restore the original crystal ligand representation.
   *
   * @param {Float32Array | number[] | null} centeredCoordsFloat32Array
   * @param {number[]} [ligandCentroid]
   * @param {{ atoms?: Array<{ name?: string, resName?: string, res_name?: string, elem?: string }>, bonds?: Array<[number, number]> } | null} [ligandTopology]
   * @returns {Promise<boolean>}
   */
  async applyPoseCoords(
    centeredCoordsFloat32Array,
    ligandCentroid = this._ligandCentroid,
    ligandTopology = null,
    poseOptions = {}
  ) {
    return this._enqueue(async () => {
      if (!this.plugin || this._disposed) return false;
      const plugin = this.plugin;
      const state = plugin.state.data;

      if (!centeredCoordsFloat32Array || centeredCoordsFloat32Array.length < 3) {
        await this._hideDockedPoseOverlay({ suppressCrystal: Boolean(poseOptions?.suppressCrystal) });
        plugin.canvas3d?.requestDraw(true);
        return true;
      }
      this._suppressCrystalLigand = false;

      const poseAtomCount = Math.floor(centeredCoordsFloat32Array.length / 3);
      const hasExternalTopology = Boolean(
        ligandTopology &&
          Array.isArray(ligandTopology.atoms) &&
          ligandTopology.atoms.length === poseAtomCount &&
          poseAtomCount > 0
      );
      const canUseCrystalTopology =
        !hasExternalTopology &&
        !poseOptions?.isExternalLigand &&
        Array.isArray(this._baseLigandAtoms) &&
        this._baseLigandAtoms.length === poseAtomCount &&
        poseAtomCount > 0;
      const atoms = hasExternalTopology
        ? ligandTopology.atoms.map((a, idx) => ({
            name: a.name || a.atom_name || `${a.elem || 'C'}${idx + 1}`,
            resName: a.resName || a.res_name || 'LIG',
            elem: String(a.elem || 'C').trim().toUpperCase() || 'C',
            chain: a.chain || 'L',
            resSeq: Number.isFinite(Number(a.resSeq ?? a.res_seq)) ? Number(a.resSeq ?? a.res_seq) : 1,
          }))
        : canUseCrystalTopology
          ? this._baseLigandAtoms
          : Array.from({ length: poseAtomCount }, (_, idx) => ({
              name: `C${idx + 1}`,
              resName: 'LIG',
              elem: 'C',
              chain: 'L',
              resSeq: 1,
            }));

      if (atoms.length === 0) {
        return false;
      }

      const canShowRef =
        !hasExternalTopology &&
        !poseOptions?.isExternalLigand &&
        canUseCrystalTopology &&
        Boolean(this._baseCrystalCoords && this._baseCrystalCoords.length >= atoms.length * 3);
      this._hasCrystalReference =
        canShowRef && Boolean(poseOptions?.isRedock ?? poseOptions?.showCrystalReference ?? false);
      this._showCrystalReference =
        this._hasCrystalReference &&
        (poseOptions?.showCrystalReference !== undefined
          ? Boolean(poseOptions.showCrystalReference)
          : Boolean(this._reprState.crystalLigand));
      this._activeCrystalRmsd =
        poseOptions?.crystalRmsd != null && Number.isFinite(Number(poseOptions.crystalRmsd))
          ? Number(poseOptions.crystalRmsd)
          : null;

      const centroid = Array.isArray(ligandCentroid) && ligandCentroid.length >= 3
        ? ligandCentroid
        : this._ligandCentroid;
      const crystalCoords = centeredToCrystalCoords(centeredCoordsFloat32Array, centroid);
      this._activeDockedCrystalCoords = crystalCoords;
      this._activePoseAtoms = atoms;
      await this._syncDockedPocketComponent(crystalCoords);

      let bonds;
      if (hasExternalTopology) {
        const validExtBonds = Array.isArray(ligandTopology.bonds)
          ? ligandTopology.bonds.filter(
              (b) =>
                Array.isArray(b) &&
                b.length >= 2 &&
                Number.isInteger(b[0]) &&
                Number.isInteger(b[1]) &&
                b[0] >= 0 &&
                b[1] >= 0 &&
                b[0] < poseAtomCount &&
                b[1] < poseAtomCount &&
                b[0] !== b[1]
            )
          : [];
        if (validExtBonds.length > 0) {
          bonds = validExtBonds;
        } else {
          const atomsWithCoords = atoms.map((a, idx) => ({
            ...a,
            x: crystalCoords[idx * 3] ?? 0,
            y: crystalCoords[idx * 3 + 1] ?? 0,
            z: crystalCoords[idx * 3 + 2] ?? 0,
          }));
          bonds = computeCovalentBonds(atomsWithCoords);
        }
      } else if (canUseCrystalTopology) {
        bonds = this._baseLigandBonds;
      } else {
        // Never apply mismatched crystal ligand bond indices onto an external ligand pose.
        const atomsWithCoords = atoms.map((a, idx) => ({
          ...a,
          x: crystalCoords[idx * 3] ?? 0,
          y: crystalCoords[idx * 3 + 1] ?? 0,
          z: crystalCoords[idx * 3 + 2] ?? 0,
        }));
        bonds = computeCovalentBonds(atomsWithCoords);
      }
      this._activePoseBonds = bonds;

      // Hide static crystal ligand + static crystal interactions while docked pose is displayed
      if (this._crystalLigandReprRef && state.cells.has(this._crystalLigandReprRef)) {
        setSubtreeVisibility(state, this._crystalLigandReprRef, true);
      }
      if (this._crystalInteractionsReprRef && state.cells.has(this._crystalInteractionsReprRef)) {
        setSubtreeVisibility(state, this._crystalInteractionsReprRef, true);
      }

      const compSpec = this._sceneAppearance?.components || {};
      const roPose = normalizeResidueOverrides(this._sceneAppearance?.residueOverrides);
      const hiddenPoseSet = new Set(roPose.hidden);
      const dockedMeta = this._getActiveDockedLigandMeta();
      const crystalMeta = this._getCrystalRefLigandMeta();
      const isDockedHidden = Boolean(dockedMeta && hiddenPoseSet.has(dockedMeta.key));
      const isCrystalHidden = Boolean(crystalMeta && hiddenPoseSet.has(crystalMeta.key));
      const dockedColorOverride = dockedMeta && !isDockedHidden ? roPose.colors?.[dockedMeta.key] : null;
      const crystalColorOverride = crystalMeta && !isCrystalHidden ? roPose.colors?.[crystalMeta.key] : null;
      const shapePayload = {
        coords: Array.from(crystalCoords),
        atoms,
        bonds,
        polarReceptorAtoms: this._polarReceptorAtoms,
        showLigand: Boolean(this._reprState.ligand && !isDockedHidden),
        showHbonds: Boolean(this._reprState.hbonds && !isDockedHidden),
        hideLigandAtomsForSurface: Boolean(
          this._hasLigandSurfaceData && this._sceneAppearance?.ligandStyle === 'surface'
        ),
        ligandStyle: this._sceneAppearance?.ligandStyle || 'ball-and-stick',
        ligandColorMode: dockedColorOverride ? 'uniform' : (compSpec.ligand?.colorMode || 'cpk'),
        ligandCarbonColor: dockedColorOverride
          ? parseHexColorInt(dockedColorOverride, 0xd97706)
          : parseHexColorInt(compSpec.ligand?.color, 0xd97706),
        hbondColor: parseHexColorInt(compSpec.hbonds?.color, 0x0284c7),
        crystalRmsd: this._activeCrystalRmsd,
      };

      const hasOverlay =
        this._poseShapeProviderRef &&
        state.cells.has(this._poseShapeProviderRef) &&
        this._poseShapeReprRef &&
        state.cells.has(this._poseShapeReprRef);

      const atomClip = this._buildCurrentClipProps(false);
      if (!hasOverlay) {
        const builder = plugin.build();
        const poseProvider = builder
          .to(StateTransform.RootRef)
          .apply(KiteDockedPoseShapeTransform, shapePayload, { state: { isGhost: true } });
        const poseRepr = poseProvider.apply(StateTransforms.Representation.ShapeRepresentation3D, {
          alpha: compSpec.ligand?.opacity ?? 1.0,
          material: toMolstarComponentMaterial(compSpec.ligand),
          quality: 'high',
          clip: atomClip,
          solidInterior: true,
        });
        this._poseShapeProviderRef = poseProvider.ref;
        this._poseShapeReprRef = poseRepr.ref;
        await builder.commit({ revertOnError: true });
      } else {
        const builder = plugin.build();
        builder.to(this._poseShapeProviderRef).update(shapePayload);
        builder.to(this._poseShapeReprRef).update({
          alpha: compSpec.ligand?.opacity ?? 1.0,
          material: toMolstarComponentMaterial(compSpec.ligand),
          quality: 'high',
          clip: atomClip,
          solidInterior: true,
        });
        await builder.commit({ revertOnError: true });
      }

      if (this._hasCrystalReference) {
        const crystalPayload = {
          coords: this._baseCrystalCoords ? Array.from(this._baseCrystalCoords) : [],
          atoms: this._baseLigandAtoms || [],
          bonds: this._baseLigandBonds || [],
          showCrystalLigand: Boolean(this._showCrystalReference && this._reprState.crystalLigand && !isCrystalHidden),
          crystalLigandStyle: this._sceneAppearance?.crystalLigandStyle || 'sticks',
          colorMode: crystalColorOverride ? 'uniform' : (compSpec.crystalLigand?.colorMode || 'uniform'),
          carbonColor: crystalColorOverride
            ? parseHexColorInt(crystalColorOverride, 0xd97706)
            : parseHexColorInt(compSpec.crystalLigand?.color, 0xd97706),
        };
        const hasCrystalOverlay =
          this._crystalRefShapeProviderRef &&
          state.cells.has(this._crystalRefShapeProviderRef) &&
          this._crystalRefShapeReprRef &&
          state.cells.has(this._crystalRefShapeReprRef);
        const cBuilder = plugin.build();
        if (!hasCrystalOverlay) {
          const cProvider = cBuilder
            .to(StateTransform.RootRef)
            .apply(KiteCrystalRefShapeTransform, crystalPayload, { state: { isGhost: true } });
          const cRepr = cProvider.apply(StateTransforms.Representation.ShapeRepresentation3D, {
            alpha: compSpec.crystalLigand?.opacity ?? 1.0,
            material: toMolstarComponentMaterial(compSpec.crystalLigand),
            quality: 'high',
            clip: atomClip,
            solidInterior: true,
          });
          this._crystalRefShapeProviderRef = cProvider.ref;
          this._crystalRefShapeReprRef = cRepr.ref;
        } else {
          cBuilder.to(this._crystalRefShapeProviderRef).update(crystalPayload);
          cBuilder.to(this._crystalRefShapeReprRef).update({
            alpha: compSpec.crystalLigand?.opacity ?? 1.0,
            material: toMolstarComponentMaterial(compSpec.crystalLigand),
            quality: 'high',
            clip: atomClip,
            solidInterior: true,
          });
        }
        await cBuilder.commit({ revertOnError: true });
      }
      this._rebuildSelectableEntityMeta();
      this._syncVisibilityFromReprState();
      this._syncSelectedResiduesVisual();

      this._flushCanvasSync();
      return true;
    });
  }

  _getCameraBasis() {
    const cam = this.plugin?.canvas3d?.camera;
    if (!cam?.state) {
      return {
        position: [0, 0, 42],
        target: [...(this._ligandCentroid || [0, 0, 0])],
        up: [0, 1, 0],
        forward: [0, 0, -1],
        right: [1, 0, 0],
        dist: 42,
      };
    }
    const pos = [cam.state.position[0], cam.state.position[1], cam.state.position[2]];
    const target = [cam.state.target[0], cam.state.target[1], cam.state.target[2]];
    let fx = target[0] - pos[0];
    let fy = target[1] - pos[1];
    let fz = target[2] - pos[2];
    const dist = Math.hypot(fx, fy, fz) || 1;
    fx /= dist;
    fy /= dist;
    fz /= dist;
    const upRaw = [cam.state.up[0], cam.state.up[1], cam.state.up[2]];
    // right = normalize(forward x upRaw)
    let rx = fy * upRaw[2] - fz * upRaw[1];
    let ry = fz * upRaw[0] - fx * upRaw[2];
    let rz = fx * upRaw[1] - fy * upRaw[0];
    const rLen = Math.hypot(rx, ry, rz) || 1;
    rx /= rLen;
    ry /= rLen;
    rz /= rLen;
    // orthogonal up = right x forward
    const ux = ry * fz - rz * fy;
    const uy = rz * fx - rx * fz;
    const uz = rx * fy - ry * fx;
    return {
      position: pos,
      target,
      up: [ux, uy, uz],
      forward: [fx, fy, fz],
      right: [rx, ry, rz],
      dist,
    };
  }

  _getActiveSliceCenter() {
    if (this._activeDockedCrystalCoords && this._activeDockedCrystalCoords.length >= 3) {
      const coords = this._activeDockedCrystalCoords;
      const n = Math.floor(coords.length / 3);
      let sx = 0;
      let sy = 0;
      let sz = 0;
      for (let i = 0; i < n; i += 1) {
        sx += coords[i * 3];
        sy += coords[i * 3 + 1];
        sz += coords[i * 3 + 2];
      }
      if (n > 0) return [sx / n, sy / n, sz / n];
    }
    return this._ligandCentroid || [0, 0, 0];
  }

  _buildCurrentClipProps(isSurface = true) {
    const vo = normalizeViewOptics(this._viewOptics);
    if (vo.sliceMode === 'none') {
      return { variant: 'pixel', objects: [] };
    }
    if (!isSurface && !vo.sliceAffectAtoms) {
      return { variant: 'pixel', objects: [] };
    }
    const { forward } = this._getCameraBasis();
    return buildMolstarClipProps(vo, this._getActiveSliceCenter(), forward);
  }

  async flushViewOpticsClip() {
    if (this._cameraMoveSettleTimer) {
      clearTimeout(this._cameraMoveSettleTimer);
      this._cameraMoveSettleTimer = null;
    }
    if (this._disposed || !this.plugin) return false;
    return this._enqueue(() => this._applyViewOpticsClipToRepresentations());
  }

  _installViewOpticsCameraHook() {
    const camera = this.plugin?.canvas3d?.camera;
    if (!camera || camera._kiteOpticsHooked) return;
    camera._kiteOpticsHooked = true;
    const origUpdate = camera.update.bind(camera);
    const prevCustomProj = Mat4.clone(camera.projection);
    const prevCustomView = Mat4.clone(camera.view);
    let hasCustomPrev = false;

    camera.update = () => {
      const vo = normalizeViewOptics(this._viewOptics);
      const customActive =
        vo.slabEnabled ||
        vo.projection === 'orthographic' ||
        (vo.fogEnabled && vo.fogBackIntensity > 0.005);

      if (!customActive) {
        hasCustomPrev = false;
        this._lastOrthoCamDist = null;
        return origUpdate();
      }

      const origChangedNext = camera.changed.next;
      camera.changed.next = () => {};
      try {
        origUpdate();
      } finally {
        camera.changed.next = origChangedNext;
      }

      if (camera.state.radiusMax === 0) return false;
      const dist = Vec3.distance(camera.state.position, camera.state.target);
      const scale = camera.scale || 1;

      if (vo.projection === 'orthographic') {
        if (
          this._lastOrthoCamDist !== null &&
          this._lastOrthoCamDist > 0 &&
          !this._suppressOrthoWheelSync &&
          Math.abs(dist - this._lastOrthoCamDist) > 1e-3
        ) {
          const ratio = dist / this._lastOrthoCamDist;
          const nextOrtho = Math.max(6, Math.min(240, Math.round(vo.orthoScale * ratio * 10) / 10));
          if (Math.abs(nextOrtho - vo.orthoScale) >= 0.05) {
            this._viewOptics = { ...vo, orthoScale: nextOrtho };
            if (this._sceneAppearance?.viewOptics) {
              this._sceneAppearance.viewOptics.orthoScale = nextOrtho;
            }
            this._callbacks.onViewOpticsSync?.({ ...this._viewOptics });
          }
        }
        this._lastOrthoCamDist = dist;
        const vpH = Math.max(1, camera.viewport?.height || 1);
        camera.zoom = vpH / (Math.max(4, this._viewOptics.orthoScale) * scale);
      } else {
        this._lastOrthoCamDist = null;
      }

      const activeVo = normalizeViewOptics(this._viewOptics);
      const focusDist = Math.max(0.5, dist + activeVo.focusOffset);

      if (activeVo.slabEnabled) {
        const nearOff = Math.min(activeVo.slabNearOffset, activeVo.slabFarOffset - 0.5);
        const farOff = Math.max(activeVo.slabFarOffset, nearOff + 0.5);
        camera.near = Math.max(0.2, (dist + nearOff) * scale);
        camera.far = Math.max(camera.near + 0.5, (dist + farOff) * scale);
      }

      if (activeVo.fogEnabled && activeVo.fogBackIntensity > 0.005) {
        const scaledFocus = focusDist * scale;
        const clearHalf = Math.max(0.5, activeVo.fogClearHalfWidth) * scale;
        camera.fogNear = Math.max(camera.near, scaledFocus + clearHalf);
        camera.fogFar = Math.max(
          camera.fogNear + 1.5,
          activeVo.slabEnabled ? camera.far : scaledFocus + clearHalf + 32.0 * scale
        );
      }

      const vpW = Math.max(1, camera.viewport?.width || 1);
      const vpH = Math.max(1, camera.viewport?.height || 1);
      const { near, far, viewOffset } = camera;
      if (camera.state.mode === 'orthographic') {
        const halfW = vpW / (2 * camera.zoom);
        const halfH = vpH / (2 * camera.zoom);
        let left = -halfW;
        let right = halfW;
        let top = halfH;
        let bottom = -halfH;
        if (viewOffset?.enabled) {
          const zoomW = camera.zoom / (viewOffset.width / viewOffset.fullWidth);
          const zoomH = camera.zoom / (viewOffset.height / viewOffset.fullHeight);
          const scaleW = vpW / viewOffset.width;
          const scaleH = vpH / viewOffset.height;
          left += scaleW * (viewOffset.offsetX / zoomW);
          right = left + scaleW * (viewOffset.width / zoomW);
          top -= scaleH * (viewOffset.offsetY / zoomH);
          bottom = top - scaleH * (viewOffset.height / zoomH);
        }
        Mat4.ortho(camera.projection, left, right, top, bottom, near, far);
      } else {
        const aspect = vpW / vpH;
        let top = near * Math.tan(0.5 * camera.state.fov);
        let height = 2 * top;
        let width = aspect * height;
        let left = -0.5 * width;
        if (viewOffset?.enabled) {
          left += (viewOffset.offsetX * width) / viewOffset.fullWidth;
          top -= (viewOffset.offsetY * height) / viewOffset.fullHeight;
          width *= viewOffset.width / viewOffset.fullWidth;
          height *= viewOffset.height / viewOffset.fullHeight;
        }
        Mat4.perspective(camera.projection, left, left + width, top, top - height, near, far);
      }

      Mat4.mul(camera.projectionView, camera.projection, camera.view);
      Mat4.tryInvert(camera.inverseProjectionView, camera.projectionView);
      Mat4.copy(camera.prevProjection, camera.projection);
      Mat4.copy(camera.prevView, camera.view);

      const changed =
        !hasCustomPrev ||
        !Mat4.areEqual(camera.projection, prevCustomProj, 1e-5) ||
        !Mat4.areEqual(camera.view, prevCustomView, 1e-5);
      hasCustomPrev = true;
      Mat4.copy(prevCustomProj, camera.projection);
      Mat4.copy(prevCustomView, camera.view);

      if (changed) {
        camera.changed.next();
      }
      return changed;
    };
  }

  _scheduleViewSliceRefresh() {
    const vo = this._viewOptics;
    if (!vo || (vo.sliceMode !== 'view-plane' && vo.sliceMode !== 'view-slab' && vo.sliceMode !== 'pocket-sphere')) {
      return;
    }
    const { forward } = this._getCameraBasis();
    if (this._lastViewSliceForward) {
      const dot =
        forward[0] * this._lastViewSliceForward[0] +
        forward[1] * this._lastViewSliceForward[1] +
        forward[2] * this._lastViewSliceForward[2];
      if (dot > 0.999) return;
    }
    if (this._cameraMoveSettleTimer) {
      clearTimeout(this._cameraMoveSettleTimer);
    }
    this._cameraMoveSettleTimer = setTimeout(() => {
      this._cameraMoveSettleTimer = null;
      if (this._disposed || !this.plugin) return;
      this._enqueue(() => this._applyViewOpticsClipToRepresentations());
    }, 90);
  }

  async _syncCanvasViewOpticsSettings(vo) {
    if (!this.plugin?.canvas3d || this._disposed) return;
    const plugin = this.plugin;
    const backFogOn = vo.fogEnabled && vo.fogBackIntensity > 0.005;
    this._suppressOrthoWheelSync = true;
    try {
      await PluginCommands.Canvas3D.SetSettings(plugin, {
        settings: {
          camera: {
            ...plugin.canvas3d.props.camera,
            mode: vo.projection === 'orthographic' ? 'orthographic' : 'perspective',
            fov: vo.fovDeg,
            helper: { axes: { name: 'off', params: {} } },
          },
          cameraFog: backFogOn
            ? { name: 'on', params: { intensity: Math.max(1, Math.min(100, Math.round(vo.fogBackIntensity * 100))) } }
            : { name: 'off', params: {} },
          postprocessing: {
            ...plugin.canvas3d.props.postprocessing,
            dof: vo.dofEnabled
              ? {
                  name: 'on',
                  params: {
                    blurSize: 9,
                    blurSpread: Math.max(0.4, Math.min(3.0, 2.8 / Math.max(0.7, vo.dofFStop))),
                    inFocus: vo.focusOffset,
                    PPM: 24.0,
                    center: 'camera-target',
                    mode: 'plane',
                  },
                }
              : { name: 'off', params: {} },
          },
        },
      });
      this._lastOrthoCamDist = vo.projection === 'orthographic' ? this._getCameraBasis().dist : null;
      plugin.canvas3d.requestDraw(true);
    } finally {
      this._suppressOrthoWheelSync = false;
    }
  }

  async _applyViewOpticsClipToRepresentations() {
    if (!this.plugin || this._disposed) return false;
    const state = this.plugin.state.data;
    const vo = normalizeViewOptics(this._viewOptics);
    const { forward } = this._getCameraBasis();
    this._lastViewSliceForward = [...forward];

    const surfaceClip = this._buildCurrentClipProps(true);
    const atomClip = this._buildCurrentClipProps(false);

    const structReprs = [
      { ref: this._surfaceReprRef, clip: surfaceClip },
      { ref: this._cartoonReprRef, clip: atomClip },
      { ref: this._pocketSticksReprRef, clip: atomClip },
      { ref: this._crystalLigandReprRef, clip: atomClip },
    ];
    const shapeReprs = [
      { ref: this._ligandSurfaceReprRef, clip: surfaceClip },
      { ref: this._poseShapeReprRef, clip: atomClip },
      { ref: this._crystalRefShapeReprRef, clip: atomClip },
    ];

    const builder = this.plugin.build();
    let changed = false;

    for (const item of structReprs) {
      if (!item.ref || !state.cells.has(item.ref)) continue;
      const cell = state.cells.get(item.ref);
      const oldParams = cell?.transform?.params;
      if (!oldParams?.type?.params) continue;
      builder.to(item.ref).update({
        ...oldParams,
        type: {
          ...oldParams.type,
          params: {
            ...oldParams.type.params,
            clip: item.clip,
            solidInterior: true,
          },
        },
      });
      changed = true;
    }

    for (const item of shapeReprs) {
      if (!item.ref || !state.cells.has(item.ref)) continue;
      const cell = state.cells.get(item.ref);
      const oldParams = cell?.transform?.params || {};
      builder.to(item.ref).update({
        ...oldParams,
        clip: item.clip,
        solidInterior: true,
      });
      changed = true;
    }

    if (changed) {
      await builder.commit({
        revertOnError: false,
        doNotUpdateCurrent: Boolean(this._mdActive),
        doNotLogTiming: Boolean(this._mdActive),
      });
      this.plugin.canvas3d?.requestDraw(true);
    }
    return changed;
  }

  /**
   * Updates Chimera-style View, Clipping Slab, Depth Fog, DoF, Projection, and Capped Slice
   * synchronously on Canvas3D and queues representation clip updates only when slice state changes.
   *
   * @param {object} [patchOrFull]
   * @param {{ replace?: boolean, skipClipSync?: boolean }} [options]
   */
  async setViewOptics(patchOrFull = {}, options = {}) {
    const prevVo = normalizeViewOptics(this._viewOptics);
    const nextRaw = options.replace ? patchOrFull : { ...prevVo, ...(patchOrFull || {}) };
    const nextVo = normalizeViewOptics(nextRaw);

    this._viewOptics = nextVo;
    this._sceneAppearance = normalizeSceneAppearance({
      ...this._sceneAppearance,
      viewOptics: nextVo,
    });

    const clipChanged =
      prevVo.sliceMode !== nextVo.sliceMode ||
      Math.abs(prevVo.sliceOffset - nextVo.sliceOffset) > 1e-4 ||
      Math.abs(prevVo.sliceThickness - nextVo.sliceThickness) > 1e-4 ||
      prevVo.sliceInvert !== nextVo.sliceInvert ||
      prevVo.sliceAffectAtoms !== nextVo.sliceAffectAtoms;

    if (this.plugin?.canvas3d && !this._disposed) {
      await this._syncCanvasViewOpticsSettings(nextVo);
      this._renderFrontFogOverlay();
      if (clipChanged && !options.skipClipSync) {
        await this._enqueue(() => this._applyViewOpticsClipToRepresentations());
      }
    }
    return { ...this._viewOptics };
  }

  getViewOptics() {
    return { ...this._viewOptics };
  }

  _renderFrontFogOverlay() {
    const canvas = this._fogOverlayCanvas;
    const ctx = this._fogOverlayCtx;
    if (!canvas || !ctx || this._disposed) return;

    const vo = normalizeViewOptics(this._viewOptics);
    if (!vo.fogEnabled || vo.fogFrontIntensity <= 0.005 || !this.plugin?.canvas3d) {
      canvas.style.opacity = '0';
      if (canvas.width > 0 && canvas.height > 0) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
      return;
    }

    const cw = Math.max(1, this.hostEl?.clientWidth || canvas.clientWidth || 640);
    const ch = Math.max(1, this.hostEl?.clientHeight || canvas.clientHeight || 400);
    const w = Math.max(96, Math.min(340, Math.round(cw * 0.25)));
    const h = Math.max(64, Math.min(240, Math.round(ch * 0.25)));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      this._fogOverlayZBuf = new Float32Array(w * h);
      this._fogOverlayImg = ctx.createImageData(w, h);
    }

    const zBuf = this._fogOverlayZBuf;
    zBuf.fill(Infinity);
    const img = this._fogOverlayImg;
    const data = img.data;
    data.fill(0);

    const cam = this.plugin.canvas3d.camera;
    const m = cam.projectionView;
    const { position: camPos, forward: fwd, dist: camDist } = this._getCameraBasis();

    const nearOff = Math.min(vo.slabNearOffset, vo.slabFarOffset - 0.5);
    const farOff = Math.max(vo.slabFarOffset, nearOff + 0.5);
    const nearDepth = vo.slabEnabled ? Math.max(0.2, camDist + nearOff) : Math.max(0.2, camDist + vo.focusOffset - vo.fogClearHalfWidth - 28.0);
    const farDepth = vo.slabEnabled ? Math.max(nearDepth + 0.5, camDist + farOff) : camDist + vo.focusOffset + vo.fogClearHalfWidth + 32.0;
    const focusDepth = Math.max(0.5, camDist + vo.focusOffset);
    const frontCut = focusDepth - vo.fogClearHalfWidth;
    const splatRadiusPx = vo.projection === 'orthographic'
      ? Math.max(3, Math.min(42, Math.round((3.4 * h) / Math.max(4, vo.orthoScale))))
      : Math.max(3, Math.min(42, Math.round((3.4 * h) / Math.max(6, 2 * Math.tan((vo.fovDeg * Math.PI) / 360) * camDist))));

    const sliceParams = resolveViewSliceParams(vo, this._ligandCentroid || [0, 0, 0], fwd);

    const splatPoints = (coordsArr, isFlat3, rPx, applySlice) => {
      const len = isFlat3 ? coordsArr.length : coordsArr.length * 3;
      const activeSlice = applySlice ? sliceParams : null;
      for (let i = 0; i < len; i += 3) {
        const px = isFlat3 ? coordsArr[i] : coordsArr[i / 3].x;
        const py = isFlat3 ? coordsArr[i + 1] : coordsArr[i / 3].y;
        const pz = isFlat3 ? coordsArr[i + 2] : coordsArr[i / 3].z;
        if (activeSlice && !testViewSliceKeep(px, py, pz, activeSlice)) continue;
        const eyeDepth =
          (px - camPos[0]) * fwd[0] +
          (py - camPos[1]) * fwd[1] +
          (pz - camPos[2]) * fwd[2];
        if (eyeDepth <= 0.1) continue;
        if (vo.slabEnabled && (eyeDepth < nearDepth || eyeDepth > farDepth)) continue;

        const cwClip = m[3] * px + m[7] * py + m[11] * pz + m[15];
        if (cwClip <= 1e-4) continue;
        const ndcX = (m[0] * px + m[4] * py + m[8] * pz + m[12]) / cwClip;
        const ndcY = (m[1] * px + m[5] * py + m[9] * pz + m[13]) / cwClip;
        if (ndcX < -1.1 || ndcX > 1.1 || ndcY < -1.1 || ndcY > 1.1) continue;

        const sx = Math.round((ndcX * 0.5 + 0.5) * (w - 1));
        const sy = Math.round((0.5 - ndcY * 0.5) * (h - 1));
        const x0 = Math.max(0, sx - rPx);
        const x1 = Math.min(w - 1, sx + rPx);
        const y0 = Math.max(0, sy - rPx);
        const y1 = Math.min(h - 1, sy + rPx);
        const r2 = rPx * rPx;

        for (let yy = y0; yy <= y1; yy++) {
          const dy = yy - sy;
          const rowOff = yy * w;
          for (let xx = x0; xx <= x1; xx++) {
            const dx = xx - sx;
            if (dx * dx + dy * dy <= r2) {
              const idx = rowOff + xx;
              if (eyeDepth < zBuf[idx]) {
                zBuf[idx] = eyeDepth;
              }
            }
          }
        }
      }
    };

    const showReceptorFog = Boolean(this._reprState.cartoon || this._reprState.surface);
    if (showReceptorFog && this._receptorFogCoords?.length >= 3) {
      const clipReceptorFog = Boolean(sliceParams && (vo.sliceAffectAtoms || !this._reprState.cartoon));
      splatPoints(this._receptorFogCoords, true, splatRadiusPx, clipReceptorFog);
    } else if (!showReceptorFog && this._reprState.pocketSticks && this._polarReceptorAtoms?.length) {
      splatPoints(this._polarReceptorAtoms, false, Math.max(2, splatRadiusPx - 1), Boolean(sliceParams && vo.sliceAffectAtoms));
    }
    const ligAtoms = this._activePoseAtoms?.length ? this._activePoseAtoms : this._baseLigandAtoms;
    if (this._reprState.ligand && ligAtoms?.length) {
      const clipLigFog = Boolean(
        sliceParams && (vo.sliceAffectAtoms || this._sceneAppearance?.ligandStyle === 'surface')
      );
      splatPoints(ligAtoms, false, Math.max(2, splatRadiusPx - 1), clipLigFog);
    }

    let hasFogPixels = false;
    for (let i = 0; i < zBuf.length; i++) {
      const z = zBuf[i];
      if (!Number.isFinite(z) || z >= frontCut) continue;
      const alpha = evaluateFrontBackFogFactor(z, {
        focusDepth,
        clearHalfWidth: vo.fogClearHalfWidth,
        nearDepth,
        farDepth,
        frontIntensity: vo.fogFrontIntensity,
        backIntensity: 0,
      });
      if (alpha > 0.004) {
        const p = i * 4;
        data[p] = 248;
        data[p + 1] = 250;
        data[p + 2] = 252;
        data[p + 3] = Math.min(255, Math.round(alpha * 255));
        hasFogPixels = true;
      }
    }

    ctx.putImageData(img, 0, 0);
    canvas.style.opacity = hasFogPixels ? '1' : '0';
  }

  getSideViewDepthProfile() {
    const vo = normalizeViewOptics(this._viewOptics);
    const { target, up, forward, dist: camDist } = this._getCameraBasis();
    const points = [];

    const ligAtoms = this._activePoseAtoms?.length ? this._activePoseAtoms : this._baseLigandAtoms;
    const ligCount = Array.isArray(ligAtoms) ? ligAtoms.length : 0;
    const ligStride = Math.max(1, Math.ceil(ligCount / 90));
    for (let i = 0; i < ligCount; i += ligStride) {
      const a = ligAtoms[i];
      const dx = a.x - target[0];
      const dy = a.y - target[1];
      const dz = a.z - target[2];
      points.push([
        Math.round((dx * forward[0] + dy * forward[1] + dz * forward[2]) * 100) / 100,
        Math.round((dx * up[0] + dy * up[1] + dz * up[2]) * 100) / 100,
        1,
      ]);
    }

    const rec = this._receptorFogCoords;
    if (rec && rec.length >= 3) {
      const recCount = Math.floor(rec.length / 3);
      const stride = Math.max(1, Math.ceil(recCount / 260));
      for (let i = 0; i < recCount; i += stride) {
        const idx = i * 3;
        const dx = rec[idx] - target[0];
        const dy = rec[idx + 1] - target[1];
        const dz = rec[idx + 2] - target[2];
        points.push([
          Math.round((dx * forward[0] + dy * forward[1] + dz * forward[2]) * 100) / 100,
          Math.round((dx * up[0] + dy * up[1] + dz * up[2]) * 100) / 100,
          0,
        ]);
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
    const { target, forward } = this._getCameraBasis();
    const ligAtoms = this._activePoseAtoms?.length ? this._activePoseAtoms : this._baseLigandAtoms;
    const cent = this._ligandCentroid || target;

    let minRelZ = Infinity;
    let maxRelZ = -Infinity;

    if (Array.isArray(ligAtoms) && ligAtoms.length > 0) {
      for (const a of ligAtoms) {
        const z = (a.x - target[0]) * forward[0] + (a.y - target[1]) * forward[1] + (a.z - target[2]) * forward[2];
        if (z < minRelZ) minRelZ = z;
        if (z > maxRelZ) maxRelZ = z;
      }
    }

    const rec = this._receptorFogCoords;
    if (rec && rec.length >= 3) {
      for (let i = 0; i < rec.length; i += 3) {
        const dxC = rec[i] - cent[0];
        const dyC = rec[i + 1] - cent[1];
        const dzC = rec[i + 2] - cent[2];
        if (dxC * dxC + dyC * dyC + dzC * dzC <= 36.0) {
          const z = (rec[i] - target[0]) * forward[0] + (rec[i + 1] - target[1]) * forward[1] + (rec[i + 2] - target[2]) * forward[2];
          if (z < minRelZ) minRelZ = z;
          if (z > maxRelZ) maxRelZ = z;
        }
      }
    }

    if (!Number.isFinite(minRelZ) || !Number.isFinite(maxRelZ)) {
      minRelZ = -4.0;
      maxRelZ = 4.0;
    }

    const slabNearOffset = Math.max(-180, Math.min(175, Math.round((minRelZ - pad) * 10) / 10));
    const slabFarOffset = Math.max(
      slabNearOffset + 2.0,
      Math.min(180, Math.round((maxRelZ + pad) * 10) / 10)
    );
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

  /**
   * Returns the current Mol* camera converted into StudioEngine's ligand-centered coordinate frame.
   *
   * @param {number[]} [ligandCentroid]
   * @returns {{ position: [number, number, number], target: [number, number, number], up: [number, number, number], fovDeg: number, projection: string, orthoScale: number }}
   */
  getCameraSnapshot(ligandCentroid = this._ligandCentroid) {
    const vo = normalizeViewOptics(this._viewOptics);
    if (!this.plugin?.canvas3d) {
      return {
        position: [0, 0, 42],
        target: [0, 0, 0],
        up: [0, 1, 0],
        fovDeg: vo.fovDeg,
        projection: vo.projection,
        orthoScale: vo.orthoScale,
      };
    }

    const snap = this.plugin.canvas3d.camera.getSnapshot();
    const fovDeg = Number.isFinite(snap.fov) && snap.fov > 0
      ? (snap.fov * 180) / Math.PI
      : vo.fovDeg;

    return {
      ...crystalToStudioCamera(
        {
          position: [snap.position[0], snap.position[1], snap.position[2]],
          target: [snap.target[0], snap.target[1], snap.target[2]],
          up: [snap.up[0], snap.up[1], snap.up[2]],
          fovDeg,
        },
        ligandCentroid || this._ligandCentroid
      ),
      projection: snap.mode === 'orthographic' ? 'orthographic' : vo.projection,
      orthoScale: vo.orthoScale,
    };
  }

  /**
   * Restores a StudioEngine ligand-centered camera snapshot inside Mol*'s crystal coordinate frame.
   *
   * @param {{ position: number[], target: number[], up?: number[], fovDeg?: number, projection?: string, orthoScale?: number }} studioCam
   * @param {number[]} [ligandCentroid]
   * @returns {boolean}
   */
  setCameraSnapshot(studioCam, ligandCentroid = this._ligandCentroid) {
    if (!this.plugin?.canvas3d || !studioCam) return false;

    const crystalCam = studioToCrystalCamera(
      studioCam,
      ligandCentroid || this._ligandCentroid
    );
    const [px, py, pz] = crystalCam.position;
    const [tx, ty, tz] = crystalCam.target;
    const [ux, uy, uz] = crystalCam.up;
    const nextVo = normalizeViewOptics({
      ...this._viewOptics,
      projection: studioCam.projection ?? this._viewOptics.projection,
      fovDeg: studioCam.fovDeg ?? crystalCam.fovDeg ?? this._viewOptics.fovDeg,
      orthoScale: studioCam.orthoScale ?? this._viewOptics.orthoScale,
    });
    this._viewOptics = nextVo;
    if (this._sceneAppearance) {
      this._sceneAppearance = normalizeSceneAppearance({
        ...this._sceneAppearance,
        viewOptics: nextVo,
      });
    }

    const fovRad = (nextVo.fovDeg * Math.PI) / 180;
    const dist = Math.hypot(px - tx, py - ty, pz - tz);
    this._suppressOrthoWheelSync = true;
    try {
      this._lastOrthoCamDist = nextVo.projection === 'orthographic' ? dist : null;
      // Cancel any in-flight Mol* transition so durationMs=0 snaps instantaneously
      // (Mol*'s CameraTransitionManager.apply ignores durationMs<=0 while inTransition===true)
      const camTrans = this.plugin.canvas3d?.camera?.transition;
      if (camTrans?.inTransition) {
        camTrans.finish(this.plugin.canvas3d.camera.state);
      }
      this.plugin.managers.camera.setSnapshot(
        {
          mode: nextVo.projection === 'orthographic' ? 'orthographic' : 'perspective',
          position: Vec3.create(px, py, pz),
          target: Vec3.create(tx, ty, tz),
          up: Vec3.create(ux, uy, uz),
          fov: fovRad,
          radius: Math.max(4.0, dist * 0.45),
        },
        0
      );
      this._flushCanvasSync();
    } finally {
      this._suppressOrthoWheelSync = false;
    }
    return true;
  }

  /**
   * Force canvas layout recalculation (useful immediately after switching tabs).
   */
  resize() {
    if (!this.plugin || this._disposed) return;
    this.plugin.handleResize();
    this.plugin.canvas3d?.requestDraw(true);
    this._renderResidueLabels();
    this._renderMeasurementLabels();
  }

  getStats() {
    return {
      fps: this._fps,
      loadedComplexId: this._loadedComplexId,
      ligandRes: this._ligandRes,
      ligandCentroid: [...this._ligandCentroid],
      gridBoxVisible: Boolean(this._gridBoxState.visible),
      gridBox: {
        center: [...this._gridBoxState.center],
        size: [...this._gridBoxState.size],
        visible: Boolean(this._gridBoxState.visible),
      },
      representations: { ...this._reprState },
      dockedPoseActive: Boolean(this._activeDockedCrystalCoords),
      superposeOverlayActive: Boolean(this._superposeDataRef),
      measurementMode: this._measurementMode,
      measurementCount: this._measurements.length,
      residueLabelCount: this._residueLabels.length,
      mdActive: Boolean(this._mdActive),
      mdAtomCount: this._mdAtomCount,
      mdFrameIndex: this._mdFrameIndex,
      mdTimePs: this._mdTimePs,
      mdCoordsVersion: this._mdCoordsVersion,
      viewOptics: { ...this._viewOptics },
      selectedResidues: [...this._selectedResidues],
      residueOverrides: normalizeResidueOverrides(this._sceneAppearance?.residueOverrides),
    };
  }

  /**
   * Cleanly disposes WebGL2 context, observers, subscriptions, and DOM host elements.
   */
  dispose() {
    if (this._disposed) return;
    this._disposed = true;

    if (this._rafId && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this._rafId);
      this._rafId = 0;
    }
    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
      this._resizeObserver = null;
    }
    if (this._labelSub) {
      this._labelSub.unsubscribe();
      this._labelSub = null;
    }
    if (this._hoverSub) {
      this._hoverSub.unsubscribe();
      this._hoverSub = null;
    }
    if (this._clickSub) {
      this._clickSub.unsubscribe();
      this._clickSub = null;
    }
    if (this._didDrawSub) {
      this._didDrawSub.unsubscribe();
      this._didDrawSub = null;
    }
    if (this._cameraChangedSub) {
      this._cameraChangedSub.unsubscribe();
      this._cameraChangedSub = null;
    }
    if (this._cameraMoveSettleTimer) {
      clearTimeout(this._cameraMoveSettleTimer);
      this._cameraMoveSettleTimer = null;
    }
    if (this.plugin) {
      try {
        this.plugin.dispose();
      } catch {
        // ignore teardown errors
      }
      this.plugin = null;
    }
    this._cancelBoxSelectDrag();
    if (this.canvasEl && this._onCanvasPointerDown) {
      this.canvasEl.removeEventListener('pointerdown', this._onCanvasPointerDown, { capture: true });
      this._onCanvasPointerDown = null;
    }
    if (this.canvasEl && this._onCanvasPointerUp) {
      this.canvasEl.removeEventListener('pointerup', this._onCanvasPointerUp);
      this._onCanvasPointerUp = null;
    }
    this._lastPrimaryClick = null;
    this._lastPointerClient = null;
    this._controlsHintEl = null;
    this._boxSelectEl = null;
    this._boxSelectBadgeEl = null;
    if (this.hostEl && this.hostEl.parentElement) {
      this.hostEl.parentElement.removeChild(this.hostEl);
    }
    this.hostEl = null;
    this.canvasEl = null;
    this._fogOverlayCanvas = null;
    this._fogOverlayCtx = null;
    this._fogOverlayZBuf = null;
    this._fogOverlayImg = null;
    this._receptorFogCoords = new Float32Array(0);
    this.hoverBadgeEl = null;
    this._residueLabelLayerEl = null;
    this._measureLabelLayerEl = null;
    this.containerEl = null;
    this._callbacks = {};
    this._activePoseAtoms = null;
    this._activePoseBonds = null;
    this._residueLabels = [];
    this._measureShapeProviderRef = null;
    this._measureShapeReprRef = null;
    this._discoveryOverlays?.clear();
    this._selectableEntityMeta?.clear?.();
    this._superposeDataRef = null;
    this._superposeCartoonReprRef = null;
    this._superposeLigandReprRef = null;
    this._superposePdbText = null;
    this._mdFrameModelRef = null;
    this._mdActive = false;
    this._pendingMdFrame = null;
  }
}

export const KITE_MOLSTAR_SHAPE_TRANSFORMS = Object.freeze({
  measurements: KiteMeasurementsShapeTransform,
  discoveryOverlay: KiteDiscoveryOverlayShapeTransform,
  densityWireframe: KiteDensityWireframeShapeTransform,
  gridBoxWireframe: KiteGridBoxWireframeTransform,
  gridBoxFaces: KiteGridBoxFacesTransform,
  dockedPose: KiteDockedPoseShapeTransform,
  crystalRef: KiteCrystalRefShapeTransform,
  ligandSurface: KiteLigandSurfaceTransform,
});

export function createMolstarViewer() {
  return new MolstarViewer();
}

export default MolstarViewer;
