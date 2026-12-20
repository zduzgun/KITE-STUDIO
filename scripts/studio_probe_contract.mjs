// SPDX-License-Identifier: Apache-2.0
// Canonical Studio Render Observation & Verification Contract (KS-93 / KS-94 / KS-95 / KS-96).
// Single source of truth shared by permanent repository JS tests AND live desktop CDP acceptance scripts.
//
// Core guarantees:
//   1. Zero production debug API bloat: inspects real public window.__KITE_STUDIO__ APIs
//      (getState, getWorkContext) + read-only CDP [[Scopes]] on exportStudioPngDataUrl.
//   2. Strictly non-coercive observation across BOTH app and raw StudioEngine/bundle fields:
//      missing functions, non-object returns, missing or undefined required keys (app OR raw
//      engine/bundle), invalid field types, unreadable objects, missing StudioEngine/bundle,
//      or missing required sequence stages ALWAYS produce status='BLOCKED' with exact stage
//      and field path — NEVER coerced into null/0/false/[] or false-positive PASS.
//   3. Strict semantic verification: positive & restored external-ligand stages enforce exact
//      cross-channel pose/ligand identity (including non-empty workContextLigandId), atomCount ==
//      activePoseAtomsLen, coords == 3 * atoms, visible ligand group & visible real geometry
//      (posCount > 0), and external topology consistency; cleared stages enforce explicit null IDs,
//      pendingPosePresent === false, and zero residual pose metadata/coords/H-bonds/pocket/surface
//      meshes without mistaking valid receptor geometry or immutable crystal source atoms for stale
//      pose data.
//   4. Separate crystal expectation: evaluateCrystalStage() explicitly models genuine crystal
//      ligand rendering where poseId is null, crystalLigandAtomsLen > 0, activePoseAtomsLen === 0,
//      ligandGroupVisible === true, and real visible mesh vertices (posCount > 0) exist.

import { writeFileSync } from 'node:fs';

export const PROBE_SCHEMA_VERSION = 2;

function isPlainObject(v) {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function hasOwn(obj, key) {
  return isPlainObject(obj) && Object.prototype.hasOwnProperty.call(obj, key);
}

function isNullOrFiniteNumber(v) {
  return v === null || (typeof v === 'number' && Number.isFinite(v));
}

function isNullOrString(v) {
  return v === null || typeof v === 'string';
}

function isNonNegativeInt(v) {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0;
}

function isPositiveInt(v) {
  return typeof v === 'number' && Number.isInteger(v) && v > 0;
}

function makeDiag(stage, field, expected, actual, severity, message) {
  return { stage, field, expected, actual, severity, message };
}

/**
 * Explicitly distinguishes archived Tur 18 v1 snapshots (which pre-dated schemaVersion,
 * stage, apiCheck.blockedPaths, engine.pendingPosePresent, and engine.receptorMeshCount)
 * from modern Tur 19+ / v2 snapshots where pendingPosePresent is strictly mandatory.
 */
export function isLegacyTur18Snapshot(probe) {
  return (
    isPlainObject(probe) &&
    !hasOwn(probe, 'schemaVersion') &&
    !hasOwn(probe, 'stage') &&
    isPlainObject(probe.apiCheck) &&
    !hasOwn(probe.apiCheck, 'blockedPaths') &&
    isPlainObject(probe.engine) &&
    !hasOwn(probe.engine, 'receptorMeshCount')
  );
}

/**
 * Validates that a probe snapshot contains a complete, well-typed observation across
 * app (getState + getWorkContext) and StudioEngine (+ active complex bundle).
 * Never coerces missing/undefined fields to null, 0, false, or [].
 */
export function validateProbeSnapshot(
  probe,
  stage = 'stage',
  { requireStudioReady = true, requireEngine = true, allowLegacyTur18Schema = true } = {},
) {
  const diagnostics = [];
  const blockedPaths = [];
  const block = (field, expected, actual, message) => {
    const fullField = stage ? `${stage}.${field}` : field;
    blockedPaths.push(fullField);
    diagnostics.push(makeDiag(stage, fullField, expected, actual, 'BLOCKED', message));
  };

  if (!isPlainObject(probe)) {
    block('probe', 'probe snapshot object', probe === undefined ? 'undefined' : probe, `${stage} probe snapshot is missing`);
    return { status: 'BLOCKED', stage, blockedPaths, diagnostics, failures: diagnostics.map((d) => d.message) };
  }

  if (probe.status !== 'OK') {
    const subPaths = Array.isArray(probe.blockedPaths) && probe.blockedPaths.length > 0 ? probe.blockedPaths : ['status'];
    for (const sp of subPaths) {
      blockedPaths.push(stage ? `${stage}.${sp}` : sp);
    }
    diagnostics.push(
      makeDiag(
        stage,
        stage ? `${stage}.${subPaths[0]}` : subPaths[0],
        'OK',
        probe.status,
        'BLOCKED',
        `${stage} probe blocked [${subPaths.join(', ')}]: ${probe.reason || `status=${String(probe.status)}`}`,
      ),
    );
    return { status: 'BLOCKED', stage, blockedPaths, diagnostics, failures: diagnostics.map((d) => d.message) };
  }

  const legacyTur18 = allowLegacyTur18Schema && isLegacyTur18Snapshot(probe);

  if (probe.apiCheck !== undefined) {
    if (!isPlainObject(probe.apiCheck)) {
      block('apiCheck', 'object', typeof probe.apiCheck, `${stage} apiCheck is not an object`);
    } else {
      if (probe.apiCheck.hasGetState !== true) {
        block('apiCheck.hasGetState', true, probe.apiCheck.hasGetState, `${stage} window.__KITE_STUDIO__.getState is absent`);
      }
      if (probe.apiCheck.hasGetWorkContext !== true) {
        block('apiCheck.hasGetWorkContext', true, probe.apiCheck.hasGetWorkContext, `${stage} window.__KITE_STUDIO__.getWorkContext is absent`);
      }
    }
  }

  if (!isPlainObject(probe.app)) {
    block('app', 'plain object', probe.app === undefined ? 'undefined' : probe.app, `${stage} app observation object is missing`);
  } else {
    const app = probe.app;
    if (!hasOwn(app, 'activePoseId') || app.activePoseId === undefined) {
      block('app.activePoseId', 'null | finite number', 'missing/undefined', `${stage} app.activePoseId key is missing or undefined`);
    } else if (!isNullOrFiniteNumber(app.activePoseId)) {
      block('app.activePoseId', 'null | finite number', `${typeof app.activePoseId}:${String(app.activePoseId)}`, `${stage} app.activePoseId has invalid type`);
    }

    if (!hasOwn(app, 'workContextPoseId') || app.workContextPoseId === undefined) {
      block('app.workContextPoseId', 'null | finite number', 'missing/undefined', `${stage} app.workContextPoseId key is missing or undefined`);
    } else if (!isNullOrFiniteNumber(app.workContextPoseId)) {
      block('app.workContextPoseId', 'null | finite number', `${typeof app.workContextPoseId}:${String(app.workContextPoseId)}`, `${stage} app.workContextPoseId has invalid type`);
    }

    if (!hasOwn(app, 'studioReady') || typeof app.studioReady !== 'boolean') {
      block('app.studioReady', 'boolean', hasOwn(app, 'studioReady') ? typeof app.studioReady : 'missing', `${stage} app.studioReady key is missing or non-boolean`);
    } else if (requireStudioReady && app.studioReady !== true) {
      block('app.studioReady', true, app.studioReady, `${stage} Studio renderer is not ready (studioReady=false)`);
    }

    if (!hasOwn(app, 'workContextLigandId') || app.workContextLigandId === undefined) {
      block('app.workContextLigandId', 'null | string', 'missing/undefined', `${stage} app.workContextLigandId key is missing or undefined`);
    } else if (!isNullOrString(app.workContextLigandId)) {
      block('app.workContextLigandId', 'null | string', typeof app.workContextLigandId, `${stage} app.workContextLigandId has invalid type`);
    }

    if (!hasOwn(app, 'workContextComplexId') || app.workContextComplexId === undefined) {
      block('app.workContextComplexId', 'null | string', 'missing/undefined', `${stage} app.workContextComplexId key is missing or undefined`);
    } else if (!isNullOrString(app.workContextComplexId)) {
      block('app.workContextComplexId', 'null | string', typeof app.workContextComplexId, `${stage} app.workContextComplexId has invalid type`);
    }
  }

  if (requireEngine) {
    if (!isPlainObject(probe.engine) || probe.engine.exists !== true) {
      block('engine', 'live StudioEngine snapshot (exists=true)', probe.engine === undefined ? 'undefined' : probe.engine, `${stage} StudioEngine observation is unavailable`);
    } else {
      const e = probe.engine;
      if (!hasOwn(e, 'poseInfo') || e.poseInfo === undefined || (e.poseInfo !== null && !isPlainObject(e.poseInfo))) {
        block('engine.poseInfo', 'null | object', hasOwn(e, 'poseInfo') ? typeof e.poseInfo : 'missing', `${stage} engine.poseInfo is missing or invalid type`);
      }
      if (!hasOwn(e, 'activePoseMeta') || e.activePoseMeta === undefined || (e.activePoseMeta !== null && !isPlainObject(e.activePoseMeta))) {
        block('engine.activePoseMeta', 'null | object', hasOwn(e, 'activePoseMeta') ? typeof e.activePoseMeta : 'missing', `${stage} engine.activePoseMeta is missing or invalid type`);
      }
      if (!hasOwn(e, 'activeCenteredCoordsLen') || !isNonNegativeInt(e.activeCenteredCoordsLen)) {
        block('engine.activeCenteredCoordsLen', 'non-negative integer', hasOwn(e, 'activeCenteredCoordsLen') ? e.activeCenteredCoordsLen : 'missing', `${stage} engine.activeCenteredCoordsLen is missing or invalid`);
      }
      if (!hasOwn(e, 'activeLigandId') || e.activeLigandId === undefined || !isNullOrString(e.activeLigandId)) {
        block('engine.activeLigandId', 'null | string', hasOwn(e, 'activeLigandId') ? typeof e.activeLigandId : 'missing', `${stage} engine.activeLigandId is missing or invalid`);
      }
      if (!hasOwn(e, 'activeHasExternalTopology') || typeof e.activeHasExternalTopology !== 'boolean') {
        block('engine.activeHasExternalTopology', 'boolean', hasOwn(e, 'activeHasExternalTopology') ? typeof e.activeHasExternalTopology : 'missing', `${stage} engine.activeHasExternalTopology is missing or invalid`);
      }
      if (!hasOwn(e, 'ligandVisibleMeshCount') || !isNonNegativeInt(e.ligandVisibleMeshCount)) {
        block('engine.ligandVisibleMeshCount', 'non-negative integer', hasOwn(e, 'ligandVisibleMeshCount') ? e.ligandVisibleMeshCount : 'missing', `${stage} engine.ligandVisibleMeshCount is missing or invalid`);
      }
      if (!hasOwn(e, 'ligandGroupVisible') || typeof e.ligandGroupVisible !== 'boolean') {
        block('engine.ligandGroupVisible', 'boolean', hasOwn(e, 'ligandGroupVisible') ? typeof e.ligandGroupVisible : 'missing', `${stage} engine.ligandGroupVisible is missing or non-boolean`);
      }
      if (!hasOwn(e, 'ligandMeshDetails') || !Array.isArray(e.ligandMeshDetails)) {
        block('engine.ligandMeshDetails', 'mesh detail array', hasOwn(e, 'ligandMeshDetails') ? typeof e.ligandMeshDetails : 'missing', `${stage} engine.ligandMeshDetails is missing or non-array`);
      } else {
        for (let i = 0; i < e.ligandMeshDetails.length; i += 1) {
          const m = e.ligandMeshDetails[i];
          if (!isPlainObject(m) || typeof m.visible !== 'boolean' || !isNonNegativeInt(m.posCount)) {
            block(
              `engine.ligandMeshDetails[${i}]`,
              '{ visible: boolean, posCount: non-negative integer }',
              m,
              `${stage} engine.ligandMeshDetails[${i}] is malformed`,
            );
            break;
          }
        }
      }
      if (!hasOwn(e, 'pocketMeshCount') || !isNonNegativeInt(e.pocketMeshCount)) {
        block('engine.pocketMeshCount', 'non-negative integer', hasOwn(e, 'pocketMeshCount') ? e.pocketMeshCount : 'missing', `${stage} engine.pocketMeshCount is missing or invalid`);
      }
      if (!legacyTur18) {
        if (!hasOwn(e, 'pendingPosePresent') || typeof e.pendingPosePresent !== 'boolean') {
          block('engine.pendingPosePresent', 'boolean', hasOwn(e, 'pendingPosePresent') ? typeof e.pendingPosePresent : 'missing', `${stage} engine.pendingPosePresent is missing or non-boolean`);
        }
      } else if (hasOwn(e, 'pendingPosePresent') && typeof e.pendingPosePresent !== 'boolean') {
        block('engine.pendingPosePresent', 'boolean', typeof e.pendingPosePresent, `${stage} engine.pendingPosePresent has invalid type`);
      }

      if (!hasOwn(e, 'bundle') || !isPlainObject(e.bundle)) {
        block('engine.bundle', 'active complex bundle object', hasOwn(e, 'bundle') ? e.bundle : 'missing', `${stage} engine.bundle is missing or null`);
      } else {
        const b = e.bundle;
        for (const intKey of ['activePoseAtomsLen', 'activeLigandByElemSize', 'crystalLigandAtomsLen', 'hbondCount']) {
          if (!hasOwn(b, intKey) || !isNonNegativeInt(b[intKey])) {
            block(`engine.bundle.${intKey}`, 'non-negative integer', hasOwn(b, intKey) ? b[intKey] : 'missing', `${stage} engine.bundle.${intKey} is missing or invalid`);
          }
        }
        for (const boolKey of [
          'hbondFromPose',
          'hasHbondGeo',
          'hasActiveLigandSurfaceGeo',
          'suppressCrystalLigand',
          'typoActiveLigandAtomsPropPresent',
        ]) {
          if (!hasOwn(b, boolKey) || typeof b[boolKey] !== 'boolean') {
            block(`engine.bundle.${boolKey}`, 'boolean', hasOwn(b, boolKey) ? typeof b[boolKey] : 'missing', `${stage} engine.bundle.${boolKey} is missing or invalid`);
          }
        }
        if (!hasOwn(b, 'ligandSurfaceCacheKeys') || !Array.isArray(b.ligandSurfaceCacheKeys)) {
          block('engine.bundle.ligandSurfaceCacheKeys', 'string[]', hasOwn(b, 'ligandSurfaceCacheKeys') ? typeof b.ligandSurfaceCacheKeys : 'missing', `${stage} engine.bundle.ligandSurfaceCacheKeys is missing or non-array`);
        }
      }
    }
  }

  return {
    status: blockedPaths.length === 0 ? 'OK' : 'BLOCKED',
    stage,
    schemaMode: legacyTur18 ? 'legacy-tur18-v1' : 'v2',
    blockedPaths,
    diagnostics,
    failures: diagnostics.map((d) => d.message),
  };
}

/**
 * Inspects live StudioEngine internals via read-only CDP Runtime.getProperties ([[Scopes]])
 * plus real public window.__KITE_STUDIO__ APIs (getState, getWorkContext).
 * Strictly checks raw field presence & types inside the page BEFORE any conversion or CDP
 * JSON serialization so missing or undefined app/engine/bundle fields can NEVER silently turn
 * into null, 0, false, or [].
 */
export async function probeStudioState(
  cdp,
  { requireStudioEngine = true, requireStudioReady = true, stage = null, apiOverrideExpr = null } = {},
) {
  let apiCheck;
  try {
    apiCheck = await cdp.ev(`
      ${apiOverrideExpr ? apiOverrideExpr : ''}
      const hasK = typeof k === 'object' && k !== null;
      const hasGetState = hasK && typeof k.getState === 'function';
      const hasGetWorkContext = hasK && typeof k.getWorkContext === 'function';
      const hasExportPng = hasK && typeof k.exportStudioPngDataUrl === 'function';
      const legacyGetStudioState = hasK ? typeof k.getStudioState : 'undefined';
      const legacyGetActivePose = hasK ? typeof k.getActivePose : 'undefined';
      if (!hasGetState || !hasGetWorkContext) {
        return {
          status: 'BLOCKED',
          reason: 'Required window.__KITE_STUDIO__.getState / getWorkContext functions are absent',
          blockedPaths: [
            ...(!hasGetState ? ['window.__KITE_STUDIO__.getState'] : []),
            ...(!hasGetWorkContext ? ['window.__KITE_STUDIO__.getWorkContext'] : []),
          ],
          hasGetState,
          hasGetWorkContext,
          hasExportPng,
          legacyGetStudioState,
          legacyGetActivePose,
        };
      }
      const st = k.getState();
      const wc = k.getWorkContext();
      const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
      const own = (o, key) => isObj(o) && Object.prototype.hasOwnProperty.call(o, key);
      const blockedPaths = [];
      const blockedReasons = [];
      if (!isObj(st)) {
        blockedPaths.push('app.getState');
        blockedReasons.push('getState() did not return a plain object');
      }
      if (!isObj(wc)) {
        blockedPaths.push('app.getWorkContext');
        blockedReasons.push('getWorkContext() did not return a plain object');
      }
      if (isObj(st)) {
        if (!own(st, 'activePoseId') || st.activePoseId === undefined) {
          blockedPaths.push('app.activePoseId');
          blockedReasons.push('getState() omitted required key activePoseId');
        } else if (st.activePoseId !== null && (typeof st.activePoseId !== 'number' || !Number.isFinite(st.activePoseId))) {
          blockedPaths.push('app.activePoseId');
          blockedReasons.push('getState().activePoseId has invalid type: ' + typeof st.activePoseId);
        }
        if (!own(st, 'studioReady') || typeof st.studioReady !== 'boolean') {
          blockedPaths.push('app.studioReady');
          blockedReasons.push('getState() omitted boolean studioReady');
        }
      }
      if (isObj(wc)) {
        if (!own(wc, 'poseId') || wc.poseId === undefined) {
          blockedPaths.push('app.workContextPoseId');
          blockedReasons.push('getWorkContext() omitted required key poseId');
        } else if (wc.poseId !== null && (typeof wc.poseId !== 'number' || !Number.isFinite(wc.poseId))) {
          blockedPaths.push('app.workContextPoseId');
          blockedReasons.push('getWorkContext().poseId has invalid type: ' + typeof wc.poseId);
        }
        if (!own(wc, 'ligandId') || wc.ligandId === undefined) {
          blockedPaths.push('app.workContextLigandId');
          blockedReasons.push('getWorkContext() omitted required key ligandId');
        } else if (wc.ligandId !== null && typeof wc.ligandId !== 'string') {
          blockedPaths.push('app.workContextLigandId');
          blockedReasons.push('getWorkContext().ligandId has invalid type: ' + typeof wc.ligandId);
        }
        if (!own(wc, 'complexId') || wc.complexId === undefined) {
          blockedPaths.push('app.workContextComplexId');
          blockedReasons.push('getWorkContext() omitted required key complexId');
        } else if (wc.complexId !== null && typeof wc.complexId !== 'string') {
          blockedPaths.push('app.workContextComplexId');
          blockedReasons.push('getWorkContext().complexId has invalid type: ' + typeof wc.complexId);
        }
      }
      if (blockedPaths.length > 0) {
        return {
          status: 'BLOCKED',
          reason: blockedReasons.join('; '),
          blockedPaths,
          hasGetState,
          hasGetWorkContext,
          hasExportPng,
          legacyGetStudioState,
          legacyGetActivePose,
        };
      }
      const appScene = typeof k.getSceneAppearance === 'function' ? k.getSceneAppearance() : null;
      const dr = typeof k.getDockingResult === 'function' ? k.getDockingResult() : null;
      return {
        status: 'OK',
        blockedPaths: [],
        hasGetState,
        hasGetWorkContext,
        hasExportPng,
        legacyGetStudioState,
        legacyGetActivePose,
        app: {
          activeTab: own(st, 'activeTab') ? st.activeTab : null,
          complexKey: own(st, 'complexKey') ? st.complexKey : null,
          activePoseId: st.activePoseId,
          studioReady: st.studioReady,
          workContextPoseId: wc.poseId,
          workContextLigandId: wc.ligandId,
          workContextComplexId: wc.complexId,
          dockingResultLigandId: isObj(dr) && own(dr, 'ligand_id') ? dr.ligand_id : null,
          dockingResultPosesLen: isObj(dr) && Array.isArray(dr.poses) ? dr.poses.length : 0,
          ligandStyle: isObj(appScene) && own(appScene, 'ligandStyle') ? appScene.ligandStyle : null,
        },
      };
    `);
  } catch (err) {
    return {
      status: 'BLOCKED',
      schemaVersion: PROBE_SCHEMA_VERSION,
      stage,
      reason: `App CDP evaluation threw: ${String(err?.message || err)}`,
      blockedPaths: ['cdp.ev'],
      apiCheck: null,
      app: null,
      engine: null,
    };
  }

  if (!apiCheck || apiCheck.status !== 'OK') {
    return {
      status: 'BLOCKED',
      schemaVersion: PROBE_SCHEMA_VERSION,
      stage,
      reason: apiCheck?.reason || 'App probe failed',
      blockedPaths: Array.isArray(apiCheck?.blockedPaths) && apiCheck.blockedPaths.length > 0 ? apiCheck.blockedPaths : ['app'],
      apiCheck: apiCheck ?? null,
      app: null,
      engine: null,
    };
  }

  let engine = null;
  let engineBlockReason = null;
  const engineBlockedPaths = [];
  try {
    const props = async (objectId) =>
      cdp.rpc('Runtime.getProperties', { objectId, ownProperties: true, generatePreview: false });
    const fnEval = await cdp.rpc('Runtime.evaluate', {
      expression: 'window.__KITE_STUDIO__.exportStudioPngDataUrl',
      objectGroup: 'ks96_probe',
    });
    const fnObjId = fnEval?.result?.objectId;
    if (!fnObjId) {
      engineBlockReason = 'exportStudioPngDataUrl has no remote objectId';
      engineBlockedPaths.push('engine.exportStudioPngDataUrl');
    } else {
      const fnProps = await props(fnObjId);
      const scopesProp = (fnProps.internalProperties || []).find((x) => x.name === '[[Scopes]]');
      if (!scopesProp?.value?.objectId) {
        engineBlockReason = '[[Scopes]] internal property unavailable on exportStudioPngDataUrl';
        engineBlockedPaths.push('engine.scopes');
      } else {
        const scopeEntries = (await props(scopesProp.value.objectId)).result || [];
        let matchedEngineCandidate = false;
        for (const s of scopeEntries) {
          if (!s?.value?.objectId || /Global/.test(s.value.description || '')) continue;
          const vars = (await props(s.value.objectId)).result || [];
          const candidates = [
            ...vars.filter((z) => z.value?.objectId && z.value.type === 'object' && /engine|studio/i.test(z.name)),
            ...vars.filter((z) => z.value?.objectId && z.value.type === 'object' && !/engine|studio/i.test(z.name)),
          ];
          for (const z of candidates) {
            const call = await cdp.rpc('Runtime.callFunctionOn', {
              objectId: z.value.objectId,
              functionDeclaration: `function () {
                if (!(this && 'poseInfo' in this && typeof this.exportPngDataUrl === 'function' && this.cachedBundles)) {
                  return null;
                }
                const rawBlockedPaths = [];
                const rawBlockedReasons = [];
                const addBlock = (path, msg) => {
                  rawBlockedPaths.push(path);
                  rawBlockedReasons.push(msg);
                };
                const hasKey = (obj, key) => {
                  try {
                    return obj !== null && typeof obj === 'object' && (key in obj);
                  } catch {
                    return false;
                  }
                };
                const readField = (obj, key, path) => {
                  if (!hasKey(obj, key)) {
                    addBlock(path, path + ' is absent on live object');
                    return { ok: false, value: undefined };
                  }
                  let val;
                  try {
                    val = obj[key];
                  } catch (err) {
                    addBlock(path, path + ' threw on read: ' + String(err && err.message || err));
                    return { ok: false, value: undefined };
                  }
                  if (val === undefined) {
                    addBlock(path, path + ' is undefined');
                    return { ok: false, value: undefined };
                  }
                  return { ok: true, value: val };
                };

                if (typeof this.cachedBundles.get !== 'function') {
                  addBlock('engine.cachedBundles', 'engine.cachedBundles.get is not a function');
                  return { exists: true, blocked: true, blockedPaths: rawBlockedPaths, reason: rawBlockedReasons.join('; ') };
                }
                const complexKeyRes = readField(this, 'complexKey', 'engine.complexKey');
                if (complexKeyRes.ok && complexKeyRes.value !== null && typeof complexKeyRes.value !== 'string') {
                  addBlock('engine.complexKey', 'engine.complexKey has invalid type: ' + typeof complexKeyRes.value);
                }

                const B = complexKeyRes.ok ? this.cachedBundles.get(complexKeyRes.value) : null;

                // Validate all required raw StudioEngine fields BEFORE any conversion
                const poseInfoRes = readField(this, 'poseInfo', 'engine.poseInfo');
                if (poseInfoRes.ok && poseInfoRes.value !== null && (typeof poseInfoRes.value !== 'object' || Array.isArray(poseInfoRes.value))) {
                  addBlock('engine.poseInfo', 'engine.poseInfo has invalid type: ' + typeof poseInfoRes.value);
                }

                const coordsRes = readField(this, '_activeCenteredLigandCoords', 'engine._activeCenteredLigandCoords');
                if (coordsRes.ok && coordsRes.value !== null && !Array.isArray(coordsRes.value) && !ArrayBuffer.isView(coordsRes.value)) {
                  addBlock('engine._activeCenteredLigandCoords', 'engine._activeCenteredLigandCoords is neither null nor array/typed-array');
                }

                const metaRes = readField(this, '_activePoseMeta', 'engine._activePoseMeta');
                if (metaRes.ok && metaRes.value !== null && (typeof metaRes.value !== 'object' || Array.isArray(metaRes.value))) {
                  addBlock('engine._activePoseMeta', 'engine._activePoseMeta has invalid type: ' + typeof metaRes.value);
                }

                const pendingRes = readField(this, '_pendingPose', 'engine._pendingPose');
                if (pendingRes.ok && pendingRes.value !== null && typeof pendingRes.value !== 'object') {
                  addBlock('engine._pendingPose', 'engine._pendingPose has invalid type: ' + typeof pendingRes.value);
                }

                const ligIdRes = readField(this, '_activeLigandId', 'engine._activeLigandId');
                if (ligIdRes.ok && ligIdRes.value !== null && typeof ligIdRes.value !== 'string') {
                  addBlock('engine._activeLigandId', 'engine._activeLigandId has invalid type: ' + typeof ligIdRes.value);
                }

                const extTopoRes = readField(this, '_activeHasExternalTopology', 'engine._activeHasExternalTopology');
                if (extTopoRes.ok && typeof extTopoRes.value !== 'boolean') {
                  addBlock('engine._activeHasExternalTopology', 'engine._activeHasExternalTopology is non-boolean: ' + typeof extTopoRes.value);
                }

                const ligGroupRes = readField(this, 'activeLigandGroup', 'engine.activeLigandGroup');
                let ligKids = null;
                let ligGroupVisible = null;
                if (ligGroupRes.ok) {
                  const lg = ligGroupRes.value;
                  if (lg === null || typeof lg !== 'object') {
                    addBlock('engine.activeLigandGroup', 'engine.activeLigandGroup is null or non-object');
                  } else {
                    if (!hasKey(lg, 'visible') || typeof lg.visible !== 'boolean') {
                      addBlock('engine.activeLigandGroup.visible', 'engine.activeLigandGroup.visible is missing or non-boolean');
                    } else {
                      ligGroupVisible = lg.visible;
                    }
                    if (!hasKey(lg, 'children') || !Array.isArray(lg.children)) {
                      addBlock('engine.activeLigandGroup.children', 'engine.activeLigandGroup.children is missing or non-array');
                    } else {
                      ligKids = lg.children;
                    }
                  }
                }

                const sceneGroupRes = readField(this, 'activeSceneGroup', 'engine.activeSceneGroup');
                let sceneKids = null;
                if (sceneGroupRes.ok) {
                  const sg = sceneGroupRes.value;
                  if (sg === null || typeof sg !== 'object') {
                    addBlock('engine.activeSceneGroup', 'engine.activeSceneGroup is null or non-object');
                  } else if (!hasKey(sg, 'children') || !Array.isArray(sg.children)) {
                    addBlock('engine.activeSceneGroup.children', 'engine.activeSceneGroup.children is missing or non-array');
                  } else {
                    sceneKids = sg.children;
                  }
                }

                // Validate all required raw active bundle fields BEFORE any conversion
                let bundleSnapshot = null;
                if (!B || typeof B !== 'object') {
                  addBlock('engine.bundle', 'active complex bundle missing from cachedBundles');
                } else {
                  const poseAtomsRes = readField(B, 'activePoseAtoms', 'engine.bundle.activePoseAtoms');
                  if (poseAtomsRes.ok && poseAtomsRes.value !== null && !Array.isArray(poseAtomsRes.value)) {
                    addBlock('engine.bundle.activePoseAtoms', 'bundle.activePoseAtoms is neither null nor array');
                  }

                  const byElemRes = readField(B, 'activeLigandByElem', 'engine.bundle.activeLigandByElem');
                  if (
                    byElemRes.ok &&
                    byElemRes.value !== null &&
                    (typeof byElemRes.value !== 'object' ||
                      typeof byElemRes.value.size !== 'number' ||
                      !Number.isInteger(byElemRes.value.size) ||
                      byElemRes.value.size < 0)
                  ) {
                    addBlock('engine.bundle.activeLigandByElem', 'bundle.activeLigandByElem is neither null nor Map-like with non-negative integer size');
                  }

                  const hbondCountRes = readField(B, 'hbondCount', 'engine.bundle.hbondCount');
                  if (
                    hbondCountRes.ok &&
                    (typeof hbondCountRes.value !== 'number' ||
                      !Number.isInteger(hbondCountRes.value) ||
                      hbondCountRes.value < 0)
                  ) {
                    addBlock('engine.bundle.hbondCount', 'bundle.hbondCount is not a non-negative integer');
                  }

                  const hbondFromPoseRes = readField(B, 'hbondFromPose', 'engine.bundle.hbondFromPose');
                  if (hbondFromPoseRes.ok && typeof hbondFromPoseRes.value !== 'boolean') {
                    addBlock('engine.bundle.hbondFromPose', 'bundle.hbondFromPose is non-boolean: ' + typeof hbondFromPoseRes.value);
                  }

                  const hbondGeoRes = readField(B, 'hbondGeometry', 'engine.bundle.hbondGeometry');
                  if (hbondGeoRes.ok && hbondGeoRes.value !== null && typeof hbondGeoRes.value !== 'object') {
                    addBlock('engine.bundle.hbondGeometry', 'bundle.hbondGeometry is neither null nor object');
                  }

                  const surfGeoRes = readField(B, 'activeLigandSurfaceGeo', 'engine.bundle.activeLigandSurfaceGeo');
                  if (surfGeoRes.ok && surfGeoRes.value !== null && typeof surfGeoRes.value !== 'object') {
                    addBlock('engine.bundle.activeLigandSurfaceGeo', 'bundle.activeLigandSurfaceGeo is neither null nor object');
                  }

                  const surfCacheRes = readField(B, 'ligandSurfaceCache', 'engine.bundle.ligandSurfaceCache');
                  let surfCacheKeys = null;
                  if (surfCacheRes.ok) {
                    const sc = surfCacheRes.value;
                    if (sc === null || typeof sc !== 'object' || typeof sc.keys !== 'function' || typeof sc.size !== 'number') {
                      addBlock('engine.bundle.ligandSurfaceCache', 'bundle.ligandSurfaceCache is not a Map-like cache');
                    } else {
                      surfCacheKeys = [...sc.keys()];
                    }
                  }

                  const suppressRes = readField(B, 'suppressCrystalLigand', 'engine.bundle.suppressCrystalLigand');
                  if (suppressRes.ok && typeof suppressRes.value !== 'boolean') {
                    addBlock('engine.bundle.suppressCrystalLigand', 'bundle.suppressCrystalLigand is non-boolean: ' + typeof suppressRes.value);
                  }

                  const parsedRes = readField(B, 'parsed', 'engine.bundle.parsed');
                  let crystalLigandAtomsLen = null;
                  if (parsedRes.ok) {
                    const pr = parsedRes.value;
                    if (pr === null || typeof pr !== 'object' || !hasKey(pr, 'ligandAtoms') || !Array.isArray(pr.ligandAtoms)) {
                      addBlock('engine.bundle.parsed.ligandAtoms', 'bundle.parsed.ligandAtoms is missing or non-array');
                    } else {
                      crystalLigandAtomsLen = pr.ligandAtoms.length;
                    }
                  }

                  if (rawBlockedPaths.length === 0) {
                    const pa = poseAtomsRes.value;
                    const be = byElemRes.value;
                    bundleSnapshot = {
                      builtLigandStyle: hasKey(B, 'builtLigandStyle') && B.builtLigandStyle !== undefined ? B.builtLigandStyle : null,
                      activePoseAtomsLen: pa === null ? 0 : pa.length,
                      activePoseAtomsFirstElem: pa && pa.length > 0 && pa[0] && typeof pa[0].elem === 'string' ? pa[0].elem : null,
                      typoActiveLigandAtomsPropPresent: 'activeLigandAtoms' in B,
                      activeLigandByElemSize: be === null ? 0 : be.size,
                      crystalLigandAtomsLen,
                      suppressCrystalLigand: suppressRes.value,
                      hbondCount: hbondCountRes.value,
                      hbondFromPose: hbondFromPoseRes.value,
                      hasHbondGeo: hbondGeoRes.value !== null,
                      hasActiveLigandSurfaceGeo: surfGeoRes.value !== null,
                      ligandSurfaceCacheKeys: surfCacheKeys,
                    };
                  }
                }

                if (rawBlockedPaths.length > 0) {
                  return {
                    exists: true,
                    blocked: true,
                    blockedPaths: rawBlockedPaths,
                    reason: rawBlockedReasons.join('; '),
                  };
                }

                const pocketMeshes = sceneKids.filter(
                  (c) => c && c.visible !== false && (c?.userData?.kiteComponent === 'pocket' || c?.userData?.kiteComponent === 'pocketSticks'),
                );
                const receptorMeshes = sceneKids.filter(
                  (c) => c && c.visible !== false && ['ribbon', 'protein', 'receptorSurface', 'metals'].includes(c?.userData?.kiteComponent),
                );
                const meshDetails = [];
                for (let i = 0; i < ligKids.length; i += 1) {
                  const o = ligKids[i];
                  if (!o || typeof o !== 'object' || typeof o.visible !== 'boolean') {
                    addBlock('engine.activeLigandGroup.children[' + i + ']', 'ligand mesh child missing boolean visible');
                    break;
                  }
                  const posAttr = o.geometry && o.geometry.attributes && o.geometry.attributes.position;
                  const posCount = posAttr && typeof posAttr.count === 'number' && Number.isInteger(posAttr.count) && posAttr.count >= 0 ? posAttr.count : 0;
                  meshDetails.push({
                    visible: o.visible,
                    posCount,
                    comp: o.userData && typeof o.userData.kiteComponent === 'string' ? o.userData.kiteComponent : null,
                  });
                }
                if (rawBlockedPaths.length > 0) {
                  return {
                    exists: true,
                    blocked: true,
                    blockedPaths: rawBlockedPaths,
                    reason: rawBlockedReasons.join('; '),
                  };
                }
                const visibleLigMeshes = meshDetails.filter((m) => m.visible === true && m.posCount > 0);
                const metaVal = metaRes.value;
                return {
                  exists: true,
                  blocked: false,
                  renderBackend: hasKey(this, 'renderBackend') && this.renderBackend !== undefined ? this.renderBackend : null,
                  complexKey: complexKeyRes.value,
                  poseOpEpoch: hasKey(this, '_poseOpEpoch') && this._poseOpEpoch !== undefined ? this._poseOpEpoch : null,
                  pendingPosePresent: pendingRes.value !== null,
                  poseInfo: poseInfoRes.value === null ? null : { ...poseInfoRes.value },
                  activePoseMeta: metaVal === null ? null : {
                    runId: hasKey(metaVal, 'runId') && metaVal.runId !== undefined ? metaVal.runId : null,
                    poseId: hasKey(metaVal, 'poseId') && metaVal.poseId !== undefined ? metaVal.poseId : null,
                    ligandId: hasKey(metaVal, 'ligandId') && metaVal.ligandId !== undefined ? metaVal.ligandId : null,
                    hasTopology: Boolean(metaVal.ligandTopology),
                    topologyAtomCount: Array.isArray(metaVal.ligandTopology?.atoms) ? metaVal.ligandTopology.atoms.length : 0,
                  },
                  activeCenteredCoordsLen: coordsRes.value === null ? 0 : coordsRes.value.length,
                  activeLigandId: ligIdRes.value,
                  activeHasExternalTopology: extTopoRes.value,
                  ligandGroupChildrenCount: ligKids.length,
                  ligandGroupVisible: ligGroupVisible,
                  ligandVisibleMeshCount: visibleLigMeshes.length,
                  ligandMeshDetails: meshDetails,
                  pocketMeshCount: pocketMeshes.length,
                  receptorMeshCount: receptorMeshes.length,
                  bundle: bundleSnapshot,
                };
              }`,
              returnByValue: true,
              silent: true,
            });
            const val = call?.result?.value;
            if (val && val.exists === true) {
              matchedEngineCandidate = true;
              if (val.blocked === true) {
                engineBlockReason = val.reason || 'Required raw StudioEngine/bundle field missing or unreadable';
                if (Array.isArray(val.blockedPaths) && val.blockedPaths.length > 0) {
                  engineBlockedPaths.push(...val.blockedPaths);
                } else {
                  engineBlockedPaths.push('engine.raw');
                }
                engine = null;
              } else {
                const { blocked: _b, ...cleanEngine } = val;
                engine = cleanEngine;
              }
              break;
            }
          }
          if (matchedEngineCandidate) break;
        }
        if (!matchedEngineCandidate && !engine) {
          engineBlockReason = 'StudioEngine instance not found in exportStudioPngDataUrl [[Scopes]]';
          engineBlockedPaths.push('engine.instance');
        }
      }
    }
  } catch (err) {
    engineBlockReason = String(err?.message || err);
    engineBlockedPaths.push('engine.cdp');
  } finally {
    await cdp.rpc('Runtime.releaseObjectGroup', { objectGroup: 'ks96_probe' }).catch(() => {});
  }

  if (requireStudioEngine && !engine) {
    return {
      status: 'BLOCKED',
      schemaVersion: PROBE_SCHEMA_VERSION,
      stage,
      reason: engineBlockReason || 'StudioEngine probe unavailable',
      blockedPaths: engineBlockedPaths.length > 0 ? engineBlockedPaths : ['engine'],
      apiCheck,
      app: apiCheck.app,
      engine: null,
    };
  }

  const assembled = {
    status: 'OK',
    schemaVersion: PROBE_SCHEMA_VERSION,
    stage,
    apiCheck,
    app: apiCheck.app,
    engine,
  };

  // Final schema gate on the assembled snapshot (catches studioReady=false, malformed fields, etc.)
  const schema = validateProbeSnapshot(assembled, stage || 'probe', {
    requireStudioReady,
    requireEngine: requireStudioEngine,
    allowLegacyTur18Schema: false,
  });
  if (schema.status !== 'OK') {
    return {
      status: 'BLOCKED',
      schemaVersion: PROBE_SCHEMA_VERSION,
      stage,
      reason: schema.failures.join('; '),
      blockedPaths: schema.blockedPaths,
      apiCheck,
      app: apiCheck.app,
      engine,
    };
  }

  return assembled;
}

/**
 * Evaluates a single external/docked ligand pose stage (positive or restored).
 * Enforces exact cross-channel pose/ligand identity (including non-empty workContextLigandId),
 * atom/coord 3x match, visible group + real visible mesh vertices (posCount > 0),
 * and external topology preservation.
 */
export function evaluateExternalPoseStage(
  probe,
  stage = 'positive',
  {
    expectAtoms = null,
    expectLigandId = null,
    expectFirstElem = null,
    expectExternalTopology = true,
    expectPoseId = null,
    expectRunId = null,
    requireStudioReady = true,
    allowLegacyTur18Schema = true,
  } = {},
) {
  const schema = validateProbeSnapshot(probe, stage, { requireStudioReady, requireEngine: true, allowLegacyTur18Schema });
  if (schema.status !== 'OK') {
    return {
      status: 'BLOCKED',
      stage,
      blockedPaths: schema.blockedPaths,
      diagnostics: schema.diagnostics,
      failures: schema.failures,
    };
  }

  const diagnostics = [];
  const fail = (field, expected, actual, message) => {
    diagnostics.push(makeDiag(stage, `${stage}.${field}`, expected, actual, 'FAIL', message));
  };

  const a = probe.app;
  const e = probe.engine;
  const b = e.bundle;

  // 1. App + WorkContext pose IDs must be positive integers and identical
  if (!isPositiveInt(a.activePoseId)) {
    fail('app.activePoseId', '> 0 integer', a.activePoseId, `${stage} app.activePoseId=${String(a.activePoseId)} (expected positive integer)`);
  }
  if (!isPositiveInt(a.workContextPoseId)) {
    fail('app.workContextPoseId', '> 0 integer', a.workContextPoseId, `${stage} app.workContextPoseId=${String(a.workContextPoseId)} (expected positive integer)`);
  }
  if (isPositiveInt(a.activePoseId) && isPositiveInt(a.workContextPoseId) && a.activePoseId !== a.workContextPoseId) {
    fail(
      'app.workContextPoseId',
      a.activePoseId,
      a.workContextPoseId,
      `${stage} pose ID mismatch: app.activePoseId=${a.activePoseId} vs app.workContextPoseId=${a.workContextPoseId}`,
    );
  }
  if (expectPoseId != null && a.activePoseId !== expectPoseId) {
    fail('app.activePoseId', expectPoseId, a.activePoseId, `${stage} app.activePoseId=${String(a.activePoseId)} expected=${expectPoseId}`);
  }

  // 2. Engine poseInfo must exist and agree with app poseId + atomCount
  if (!isPlainObject(e.poseInfo)) {
    fail('engine.poseInfo', 'non-null poseInfo object', e.poseInfo, `${stage} engine.poseInfo is null`);
  } else {
    if (!isPositiveInt(e.poseInfo.poseId)) {
      fail('engine.poseInfo.poseId', '> 0 integer', e.poseInfo.poseId, `${stage} engine.poseInfo.poseId=${String(e.poseInfo.poseId)}`);
    } else if (isPositiveInt(a.activePoseId) && e.poseInfo.poseId !== a.activePoseId) {
      fail(
        'engine.poseInfo.poseId',
        a.activePoseId,
        e.poseInfo.poseId,
        `${stage} poseInfo.poseId=${e.poseInfo.poseId} != app.activePoseId=${a.activePoseId}`,
      );
    }
    if (!isPositiveInt(e.poseInfo.atomCount)) {
      fail('engine.poseInfo.atomCount', '> 0 integer', e.poseInfo.atomCount, `${stage} engine.poseInfo.atomCount=${String(e.poseInfo.atomCount)}`);
    } else if (e.poseInfo.atomCount !== b.activePoseAtomsLen) {
      fail(
        'engine.poseInfo.atomCount',
        b.activePoseAtomsLen,
        e.poseInfo.atomCount,
        `${stage} poseInfo.atomCount=${e.poseInfo.atomCount} != bundle.activePoseAtomsLen=${b.activePoseAtomsLen}`,
      );
    }
    if (expectRunId != null && e.poseInfo.runId !== expectRunId) {
      fail('engine.poseInfo.runId', expectRunId, e.poseInfo.runId, `${stage} poseInfo.runId=${String(e.poseInfo.runId)} expected=${expectRunId}`);
    }
  }

  // 3. Engine activePoseMeta, app.workContextLigandId, and engine.activeLigandId cross-checks
  if (!isPlainObject(e.activePoseMeta)) {
    fail('engine.activePoseMeta', 'non-null activePoseMeta object', e.activePoseMeta, `${stage} engine.activePoseMeta is null`);
  } else {
    if (!isPositiveInt(e.activePoseMeta.poseId)) {
      fail('engine.activePoseMeta.poseId', '> 0 integer', e.activePoseMeta.poseId, `${stage} activePoseMeta.poseId=${String(e.activePoseMeta.poseId)}`);
    } else if (isPositiveInt(a.activePoseId) && e.activePoseMeta.poseId !== a.activePoseId) {
      fail(
        'engine.activePoseMeta.poseId',
        a.activePoseId,
        e.activePoseMeta.poseId,
        `${stage} activePoseMeta.poseId=${e.activePoseMeta.poseId} != app.activePoseId=${a.activePoseId}`,
      );
    }
    if (typeof e.activePoseMeta.ligandId !== 'string' || !e.activePoseMeta.ligandId.trim()) {
      fail('engine.activePoseMeta.ligandId', 'non-empty string', e.activePoseMeta.ligandId, `${stage} activePoseMeta.ligandId is missing/empty`);
    } else if (expectLigandId != null && e.activePoseMeta.ligandId !== expectLigandId) {
      fail(
        'engine.activePoseMeta.ligandId',
        expectLigandId,
        e.activePoseMeta.ligandId,
        `${stage} activePoseMeta.ligandId="${e.activePoseMeta.ligandId}" != expected "${expectLigandId}"`,
      );
    }
    if (expectRunId != null && e.activePoseMeta.runId !== expectRunId) {
      fail('engine.activePoseMeta.runId', expectRunId, e.activePoseMeta.runId, `${stage} activePoseMeta.runId=${String(e.activePoseMeta.runId)} expected=${expectRunId}`);
    }
  }

  // app.workContextLigandId MUST be a non-empty string on external pose stages (null / "" / whitespace => FAIL)
  const hasValidWorkContextLigandId = typeof a.workContextLigandId === 'string' && a.workContextLigandId.trim().length > 0;
  if (!hasValidWorkContextLigandId) {
    fail(
      'app.workContextLigandId',
      expectLigandId || e.activeLigandId || 'non-empty ligand ID string',
      a.workContextLigandId,
      `${stage} app.workContextLigandId=${JSON.stringify(a.workContextLigandId)} (expected non-empty external ligand ID)`,
    );
  } else if (expectLigandId != null && a.workContextLigandId !== expectLigandId) {
    fail(
      'app.workContextLigandId',
      expectLigandId,
      a.workContextLigandId,
      `${stage} app.workContextLigandId="${a.workContextLigandId}" != expected "${expectLigandId}"`,
    );
  }

  if (typeof e.activeLigandId !== 'string' || !e.activeLigandId.trim()) {
    fail('engine.activeLigandId', 'non-empty string', e.activeLigandId, `${stage} engine.activeLigandId=${String(e.activeLigandId)}`);
  } else {
    if (isPlainObject(e.activePoseMeta) && typeof e.activePoseMeta.ligandId === 'string' && e.activeLigandId !== e.activePoseMeta.ligandId) {
      fail(
        'engine.activeLigandId',
        e.activePoseMeta.ligandId,
        e.activeLigandId,
        `${stage} engine.activeLigandId="${e.activeLigandId}" != activePoseMeta.ligandId="${e.activePoseMeta.ligandId}"`,
      );
    }
    if (hasValidWorkContextLigandId && e.activeLigandId !== a.workContextLigandId) {
      fail(
        'engine.activeLigandId',
        a.workContextLigandId,
        e.activeLigandId,
        `${stage} engine.activeLigandId="${e.activeLigandId}" != app.workContextLigandId="${a.workContextLigandId}"`,
      );
    }
    if (expectLigandId != null && e.activeLigandId !== expectLigandId) {
      fail(
        'engine.activeLigandId',
        expectLigandId,
        e.activeLigandId,
        `${stage} engine.activeLigandId="${e.activeLigandId}" != expected "${expectLigandId}"`,
      );
    }
  }

  // 4. Atom count, 3x coordinate length, and external topology consistency
  if (!isPositiveInt(b.activePoseAtomsLen)) {
    fail('engine.bundle.activePoseAtomsLen', '> 0 integer', b.activePoseAtomsLen, `${stage} activePoseAtomsLen=${b.activePoseAtomsLen}`);
  }
  if (expectAtoms != null && b.activePoseAtomsLen !== expectAtoms) {
    fail(
      'engine.bundle.activePoseAtomsLen',
      expectAtoms,
      b.activePoseAtomsLen,
      `${stage} activePoseAtomsLen=${b.activePoseAtomsLen} expected=${expectAtoms}`,
    );
  }
  const expectedCoordsLen = b.activePoseAtomsLen * 3;
  if (!(e.activeCenteredCoordsLen > 0) || e.activeCenteredCoordsLen !== expectedCoordsLen) {
    fail(
      'engine.activeCenteredCoordsLen',
      expectedCoordsLen,
      e.activeCenteredCoordsLen,
      `${stage} activeCenteredCoordsLen=${e.activeCenteredCoordsLen} != 3 * activePoseAtomsLen (${expectedCoordsLen})`,
    );
  }

  if (expectExternalTopology) {
    if (e.activeHasExternalTopology !== true) {
      fail(
        'engine.activeHasExternalTopology',
        true,
        e.activeHasExternalTopology,
        `${stage} activeHasExternalTopology=${String(e.activeHasExternalTopology)} (expected true for external ligand pose)`,
      );
    }
    if (isPlainObject(e.activePoseMeta)) {
      if (e.activePoseMeta.hasTopology !== true) {
        fail('engine.activePoseMeta.hasTopology', true, e.activePoseMeta.hasTopology, `${stage} activePoseMeta.hasTopology=${String(e.activePoseMeta.hasTopology)}`);
      }
      if (e.activePoseMeta.topologyAtomCount !== b.activePoseAtomsLen) {
        fail(
          'engine.activePoseMeta.topologyAtomCount',
          b.activePoseAtomsLen,
          e.activePoseMeta.topologyAtomCount,
          `${stage} topologyAtomCount=${String(e.activePoseMeta.topologyAtomCount)} != activePoseAtomsLen=${b.activePoseAtomsLen}`,
        );
      }
    }
  }

  if (expectFirstElem != null && b.activePoseAtomsFirstElem !== expectFirstElem) {
    fail(
      'engine.bundle.activePoseAtomsFirstElem',
      expectFirstElem,
      b.activePoseAtomsFirstElem,
      `${stage} activePoseAtomsFirstElem=${String(b.activePoseAtomsFirstElem)} expected=${expectFirstElem}`,
    );
  }

  // 5. Real visible ligand geometry required (group visible + visible mesh vertices > 0)
  if (!(e.ligandVisibleMeshCount > 0)) {
    fail('engine.ligandVisibleMeshCount', '> 0', e.ligandVisibleMeshCount, `${stage} ligandVisibleMeshCount=${e.ligandVisibleMeshCount}`);
  }
  if (e.ligandGroupVisible !== true) {
    fail('engine.ligandGroupVisible', true, e.ligandGroupVisible, `${stage} activeLigandGroup.visible=${String(e.ligandGroupVisible)}`);
  }
  const realVisible = e.ligandMeshDetails.filter((m) => m.visible === true && m.posCount > 0);
  if (realVisible.length === 0) {
    fail('engine.ligandMeshDetails', '>= 1 visible mesh with posCount > 0', e.ligandMeshDetails.length, `${stage} zero ligand meshes have visible vertices`);
  }
  if (b.typoActiveLigandAtomsPropPresent === true) {
    fail('engine.bundle.typoActiveLigandAtomsPropPresent', false, true, `${stage} legacy typo bundle.activeLigandAtoms property detected`);
  }

  return {
    status: diagnostics.length === 0 ? 'PASS' : 'FAIL',
    stage,
    blockedPaths: [],
    diagnostics,
    failures: diagnostics.map((d) => d.message),
  };
}

/**
 * Evaluates a cleared / failed / no-pose Studio stage.
 * Enforces explicit null pose IDs and zero residual pose metadata, coordinates, H-bonds,
 * pose-derived pocket meshes, active ligand meshes, and pose-tagged surface caches, while
 * never treating valid receptor geometry or immutable crystal source atoms as stale.
 */
export function evaluateClearedStage(
  probe,
  stage = 'cleared',
  { expectCrystalSuppressed = null, requireStudioReady = true, allowLegacyTur18Schema = true } = {},
) {
  const schema = validateProbeSnapshot(probe, stage, { requireStudioReady, requireEngine: true, allowLegacyTur18Schema });
  if (schema.status !== 'OK') {
    return {
      status: 'BLOCKED',
      stage,
      blockedPaths: schema.blockedPaths,
      diagnostics: schema.diagnostics,
      failures: schema.failures,
    };
  }

  const diagnostics = [];
  const fail = (field, expected, actual, message) => {
    diagnostics.push(makeDiag(stage, `${stage}.${field}`, expected, actual, 'FAIL', message));
  };

  const a = probe.app;
  const e = probe.engine;
  const b = e.bundle;

  if (a.activePoseId !== null) fail('app.activePoseId', null, a.activePoseId, `${stage} app.activePoseId=${String(a.activePoseId)}`);
  if (a.workContextPoseId !== null) fail('app.workContextPoseId', null, a.workContextPoseId, `${stage} app.workContextPoseId=${String(a.workContextPoseId)}`);
  if (e.poseInfo !== null) fail('engine.poseInfo', null, e.poseInfo, `${stage} poseInfo=${JSON.stringify(e.poseInfo)}`);
  if (e.activePoseMeta !== null) fail('engine.activePoseMeta', null, e.activePoseMeta, `${stage} activePoseMeta=${JSON.stringify(e.activePoseMeta)}`);
  if (e.activeCenteredCoordsLen !== 0) fail('engine.activeCenteredCoordsLen', 0, e.activeCenteredCoordsLen, `${stage} activeCenteredCoordsLen=${e.activeCenteredCoordsLen}`);
  if (e.activeLigandId !== null) fail('engine.activeLigandId', null, e.activeLigandId, `${stage} activeLigandId=${String(e.activeLigandId)}`);
  if (e.activeHasExternalTopology !== false) fail('engine.activeHasExternalTopology', false, e.activeHasExternalTopology, `${stage} activeHasExternalTopology=${String(e.activeHasExternalTopology)}`);
  if (schema.schemaMode !== 'legacy-tur18-v1' || hasOwn(e, 'pendingPosePresent')) {
    if (e.pendingPosePresent !== false) {
      fail('engine.pendingPosePresent', false, e.pendingPosePresent, `${stage} pendingPosePresent=${String(e.pendingPosePresent)}`);
    }
  }
  if (e.ligandVisibleMeshCount !== 0) fail('engine.ligandVisibleMeshCount', 0, e.ligandVisibleMeshCount, `${stage} ligandVisibleMeshCount=${e.ligandVisibleMeshCount}`);
  const staleVisible = e.ligandMeshDetails.filter((m) => m.visible === true && m.posCount > 0);
  if (staleVisible.length > 0) {
    fail('engine.ligandMeshDetails', 0, staleVisible.length, `${stage} ${staleVisible.length} visible ligand mesh(es) remained`);
  }
  if (e.pocketMeshCount !== 0) fail('engine.pocketMeshCount', 0, e.pocketMeshCount, `${stage} pocketMeshCount=${e.pocketMeshCount} (stale pose pocket meshes remained)`);

  if (b.activePoseAtomsLen !== 0) fail('engine.bundle.activePoseAtomsLen', 0, b.activePoseAtomsLen, `${stage} activePoseAtomsLen=${b.activePoseAtomsLen}`);
  if (b.activeLigandByElemSize !== 0) fail('engine.bundle.activeLigandByElemSize', 0, b.activeLigandByElemSize, `${stage} activeLigandByElemSize=${b.activeLigandByElemSize}`);
  if (b.hbondCount !== 0) fail('engine.bundle.hbondCount', 0, b.hbondCount, `${stage} hbondCount=${b.hbondCount}`);
  if (b.hasHbondGeo !== false) fail('engine.bundle.hasHbondGeo', false, b.hasHbondGeo, `${stage} hasHbondGeo=true (stale H-bond geometry remained)`);
  if (b.hbondFromPose !== false) fail('engine.bundle.hbondFromPose', false, b.hbondFromPose, `${stage} hbondFromPose=true (stale pose H-bond flag remained)`);
  if (b.hasActiveLigandSurfaceGeo !== false) fail('engine.bundle.hasActiveLigandSurfaceGeo', false, b.hasActiveLigandSurfaceGeo, `${stage} hasActiveLigandSurfaceGeo=true`);
  if (b.typoActiveLigandAtomsPropPresent !== false) fail('engine.bundle.typoActiveLigandAtomsPropPresent', false, true, `${stage} typo activeLigandAtoms property present on bundle`);

  const stalePoseSurfaceKeys = (b.ligandSurfaceCacheKeys || []).filter((k) => !String(k).includes('|crystal|'));
  if (stalePoseSurfaceKeys.length > 0) {
    fail(
      'engine.bundle.ligandSurfaceCacheKeys',
      'zero non-crystal surface cache keys',
      stalePoseSurfaceKeys,
      `${stage} stale pose surface cache keys remained: ${stalePoseSurfaceKeys.join(', ')}`,
    );
  }
  if (expectCrystalSuppressed === true && b.suppressCrystalLigand !== true) {
    fail('engine.bundle.suppressCrystalLigand', true, b.suppressCrystalLigand, `${stage} suppressCrystalLigand=${String(b.suppressCrystalLigand)} (expected true on crystal-bearing failed row)`);
  }

  return {
    status: diagnostics.length === 0 ? 'PASS' : 'FAIL',
    stage,
    blockedPaths: [],
    diagnostics,
    failures: diagnostics.map((d) => d.message),
  };
}

/**
 * Evaluates an intentional Crystal ligand view (e.g. 2HYY Crystal STI after "Switch to Crystal STI").
 * Explicitly allows null poseId and crystal geometry while requiring:
 *   - zero docked/external pose artifacts (activePoseAtomsLen=0, activeLigandByElemSize=0,
 *     activeCenteredCoordsLen=0, activeHasExternalTopology=false, hbondFromPose=false, poseInfo=null),
 *   - unsuppressed crystal source (suppressCrystalLigand=false, crystalLigandAtomsLen > 0),
 *   - visible ligand group (ligandGroupVisible=true) AND real visible mesh vertices (posCount > 0).
 */
export function evaluateCrystalStage(
  probe,
  stage = 'crystal',
  { expectCrystalAtoms = null, requireStudioReady = true, allowLegacyTur18Schema = true } = {},
) {
  const schema = validateProbeSnapshot(probe, stage, { requireStudioReady, requireEngine: true, allowLegacyTur18Schema });
  if (schema.status !== 'OK') {
    return {
      status: 'BLOCKED',
      stage,
      blockedPaths: schema.blockedPaths,
      diagnostics: schema.diagnostics,
      failures: schema.failures,
    };
  }

  const diagnostics = [];
  const fail = (field, expected, actual, message) => {
    diagnostics.push(makeDiag(stage, `${stage}.${field}`, expected, actual, 'FAIL', message));
  };

  const a = probe.app;
  const e = probe.engine;
  const b = e.bundle;

  if (a.activePoseId !== null) fail('app.activePoseId', null, a.activePoseId, `${stage} crystal stage should have activePoseId=null, got ${String(a.activePoseId)}`);
  if (a.workContextPoseId !== null) fail('app.workContextPoseId', null, a.workContextPoseId, `${stage} crystal stage should have workContextPoseId=null, got ${String(a.workContextPoseId)}`);
  if (e.poseInfo !== null) fail('engine.poseInfo', null, e.poseInfo, `${stage} crystal stage should have poseInfo=null`);
  if (e.activePoseMeta !== null) fail('engine.activePoseMeta', null, e.activePoseMeta, `${stage} crystal stage should have activePoseMeta=null`);
  if (e.activeCenteredCoordsLen !== 0) fail('engine.activeCenteredCoordsLen', 0, e.activeCenteredCoordsLen, `${stage} crystal stage should have activeCenteredCoordsLen=0`);
  if (e.activeLigandId !== null) fail('engine.activeLigandId', null, e.activeLigandId, `${stage} crystal stage should have activeLigandId=null, got ${String(e.activeLigandId)}`);
  if (e.activeHasExternalTopology !== false) fail('engine.activeHasExternalTopology', false, e.activeHasExternalTopology, `${stage} crystal stage should have activeHasExternalTopology=false`);
  if (schema.schemaMode !== 'legacy-tur18-v1' || hasOwn(e, 'pendingPosePresent')) {
    if (e.pendingPosePresent !== false) {
      fail('engine.pendingPosePresent', false, e.pendingPosePresent, `${stage} crystal stage should have pendingPosePresent=false`);
    }
  }
  if (b.activePoseAtomsLen !== 0) fail('engine.bundle.activePoseAtomsLen', 0, b.activePoseAtomsLen, `${stage} crystal stage should have activePoseAtomsLen=0, got ${b.activePoseAtomsLen}`);
  if (b.activeLigandByElemSize !== 0) fail('engine.bundle.activeLigandByElemSize', 0, b.activeLigandByElemSize, `${stage} crystal stage should have activeLigandByElemSize=0, got ${b.activeLigandByElemSize}`);
  if (b.hbondFromPose !== false) fail('engine.bundle.hbondFromPose', false, b.hbondFromPose, `${stage} crystal stage should have hbondFromPose=false`);
  if (b.suppressCrystalLigand !== false) fail('engine.bundle.suppressCrystalLigand', false, b.suppressCrystalLigand, `${stage} suppressCrystalLigand must be false for visible crystal`);
  if (!(b.crystalLigandAtomsLen > 0)) fail('engine.bundle.crystalLigandAtomsLen', '> 0', b.crystalLigandAtomsLen, `${stage} crystalLigandAtomsLen=${String(b.crystalLigandAtomsLen)}`);
  if (expectCrystalAtoms != null && b.crystalLigandAtomsLen !== expectCrystalAtoms) {
    fail('engine.bundle.crystalLigandAtomsLen', expectCrystalAtoms, b.crystalLigandAtomsLen, `${stage} crystalLigandAtomsLen=${b.crystalLigandAtomsLen} expected=${expectCrystalAtoms}`);
  }
  if (e.ligandGroupVisible !== true) fail('engine.ligandGroupVisible', true, e.ligandGroupVisible, `${stage} crystal activeLigandGroup.visible=${String(e.ligandGroupVisible)}`);
  if (!(e.ligandVisibleMeshCount > 0)) fail('engine.ligandVisibleMeshCount', '> 0', e.ligandVisibleMeshCount, `${stage} crystal ligandVisibleMeshCount=${e.ligandVisibleMeshCount}`);
  const realVisibleMeshes = e.ligandMeshDetails.filter((m) => m.visible === true && m.posCount > 0);
  if (realVisibleMeshes.length === 0) {
    fail(
      'engine.ligandMeshDetails',
      '>= 1 visible crystal mesh with posCount > 0',
      e.ligandMeshDetails.length,
      `${stage} crystal stage has zero visible meshes with positive vertex count`,
    );
  }

  return {
    status: diagnostics.length === 0 ? 'PASS' : 'FAIL',
    stage,
    blockedPaths: [],
    diagnostics,
    failures: diagnostics.map((d) => d.message),
  };
}

/**
 * Evaluates a mandatory 3-stage Studio transition:
 *   positive (valid external pose) -> cleared (failed / no-pose) -> restored (same valid external pose).
 *
 * All three stages are mandatory; missing any stage or any required observation path returns BLOCKED.
 * Any semantic contradiction within or across stages returns FAIL with structured diagnostics.
 */
export function evaluateStudioProbeSequence({
  positive,
  cleared,
  restored,
  expectPositiveAtoms = null,
  expectLigandId = null,
  expectFirstElem = null,
  expectExternalTopology = true,
  expectCrystalSuppressed = null,
  allowDifferentRestoredPose = false,
  requireStudioReady = true,
  allowLegacyTur18Schema = true,
} = {}) {
  const blockedPaths = [];
  const blockedDiags = [];

  for (const [stageName, snap] of [
    ['positive', positive],
    ['cleared', cleared],
    ['restored', restored],
  ]) {
    const chk = validateProbeSnapshot(snap, stageName, { requireStudioReady, requireEngine: true, allowLegacyTur18Schema });
    if (chk.status !== 'OK') {
      blockedPaths.push(...chk.blockedPaths);
      blockedDiags.push(...chk.diagnostics);
    }
  }

  if (blockedPaths.length > 0) {
    return {
      status: 'BLOCKED',
      stage: blockedDiags[0]?.stage || 'sequence',
      blockedPaths,
      diagnostics: blockedDiags,
      failures: blockedDiags.map((d) => d.message),
    };
  }

  const posRes = evaluateExternalPoseStage(positive, 'positive', {
    expectAtoms: expectPositiveAtoms,
    expectLigandId,
    expectFirstElem,
    expectExternalTopology,
    requireStudioReady,
    allowLegacyTur18Schema,
  });
  const clrRes = evaluateClearedStage(cleared, 'cleared', {
    expectCrystalSuppressed,
    requireStudioReady,
    allowLegacyTur18Schema,
  });
  const rstExpectedAtoms = expectPositiveAtoms ?? positive.engine.bundle.activePoseAtomsLen;
  const rstExpectedLigandId = expectLigandId ?? positive.engine.activeLigandId;
  const rstExpectedFirstElem = expectFirstElem ?? positive.engine.bundle.activePoseAtomsFirstElem;
  const rstRes = evaluateExternalPoseStage(restored, 'restored', {
    expectAtoms: rstExpectedAtoms,
    expectLigandId: allowDifferentRestoredPose ? expectLigandId : rstExpectedLigandId,
    expectFirstElem: allowDifferentRestoredPose ? expectFirstElem : rstExpectedFirstElem,
    expectExternalTopology,
    expectPoseId: allowDifferentRestoredPose ? null : positive.app.activePoseId,
    requireStudioReady,
    allowLegacyTur18Schema,
  });

  const diagnostics = [...posRes.diagnostics, ...clrRes.diagnostics, ...rstRes.diagnostics];

  // Cross-stage identity & geometry parity between positive and restored
  if (!allowDifferentRestoredPose) {
    if (restored.engine.activeCenteredCoordsLen !== positive.engine.activeCenteredCoordsLen) {
      diagnostics.push(
        makeDiag(
          'restored',
          'restored.engine.activeCenteredCoordsLen',
          positive.engine.activeCenteredCoordsLen,
          restored.engine.activeCenteredCoordsLen,
          'FAIL',
          `restored activeCenteredCoordsLen=${restored.engine.activeCenteredCoordsLen} != positive ${positive.engine.activeCenteredCoordsLen}`,
        ),
      );
    }
    if (restored.engine.bundle.activePoseAtomsLen !== positive.engine.bundle.activePoseAtomsLen) {
      diagnostics.push(
        makeDiag(
          'restored',
          'restored.engine.bundle.activePoseAtomsLen',
          positive.engine.bundle.activePoseAtomsLen,
          restored.engine.bundle.activePoseAtomsLen,
          'FAIL',
          `restored activePoseAtomsLen=${restored.engine.bundle.activePoseAtomsLen} != positive ${positive.engine.bundle.activePoseAtomsLen}`,
        ),
      );
    }
    if (restored.engine.activeHasExternalTopology !== positive.engine.activeHasExternalTopology) {
      diagnostics.push(
        makeDiag(
          'restored',
          'restored.engine.activeHasExternalTopology',
          positive.engine.activeHasExternalTopology,
          restored.engine.activeHasExternalTopology,
          'FAIL',
          `restored activeHasExternalTopology=${String(restored.engine.activeHasExternalTopology)} != positive ${String(positive.engine.activeHasExternalTopology)}`,
        ),
      );
    }
  }

  // Deduplicate identical field+message entries
  const seen = new Set();
  const uniqueDiags = [];
  for (const d of diagnostics) {
    const key = `${d.field}|${d.message}`;
    if (!seen.has(key)) {
      seen.add(key);
      uniqueDiags.push(d);
    }
  }

  return {
    status: uniqueDiags.length === 0 ? 'PASS' : 'FAIL',
    stage: uniqueDiags[0]?.stage || 'sequence',
    blockedPaths: [],
    diagnostics: uniqueDiags,
    failures: uniqueDiags.map((d) => d.message),
  };
}

/**
 * Captures Studio Render canvas PNG via exportStudioPngDataUrl (exact WebGPU/WebGL2 buffer) or canvas.toDataURL.
 */
export async function captureStudioCanvasPng(cdp, outPath) {
  const dataUrl = await cdp.ev(`
    if (typeof k.exportStudioPngDataUrl === 'function') {
      const u = await k.exportStudioPngDataUrl();
      if (u && u.includes(',')) return u;
    }
    const c = document.querySelector('#studio-canvas') || document.querySelector('#studio-viewport canvas');
    if (c) {
      try { return c.toDataURL('image/png'); } catch {}
    }
    return null;
  `);
  if (dataUrl && dataUrl.includes(',')) {
    writeFileSync(outPath, Buffer.from(dataUrl.split(',')[1], 'base64'));
    return true;
  }
  return false;
}
