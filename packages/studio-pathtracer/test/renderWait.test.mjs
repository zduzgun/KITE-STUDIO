// SPDX-License-Identifier: Apache-2.0
// Regression tests for StudioEngine WebGPU completion reconciliation & occluded first-sample pump
// (Blok 1 / v1.0.0-alpha.1 macOS WKWebView Tab 3 Studio Render hardening).

import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// oidn-webgpu uses extensionless relative imports handled by Vite; stub it in raw Node tests.
const hooks = registerHooks({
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

const { StudioEngine } = await import('../src/studioEngine.js');

async function testWaitForRenderCompleteReconcilesMissedCompleteEvent() {
  const engine = new StudioEngine();
  engine.renderBackend = 'webgpu';
  engine.triangles = 42000;
  engine.complete = false;
  engine.oidnComplete = false;
  engine.useOidn = true;
  engine._cameraEpoch = 3;
  engine._ptRenderEpoch = 1; // diverged epoch that would previously drop one-shot 'complete'
  engine._pendingCameraSettle = false;
  engine.pathTracer = {
    scene: {},
    complete: true, // authoritative pathTracer already finished
    renderSample() {},
  };
  engine.denoiser = {
    complete: true,
  };

  const state = await engine.waitForRenderComplete({ timeoutMs: 500 });
  assert.equal(engine._ptRenderEpoch, engine._cameraEpoch, 'waitForRenderComplete must align _ptRenderEpoch');
  assert.equal(engine.complete, true, 'must reconcile engine.complete from pathTracer.complete');
  assert.equal(engine.oidnComplete, true, 'must reconcile engine.oidnComplete from denoiser.complete');
  assert.equal(state.complete, true);
}

async function testWaitForFirstSamplePumpsWhenRafStalled() {
  const engine = new StudioEngine();
  engine.renderBackend = 'webgpu';
  engine.triangles = 12000;
  engine.complete = false;
  engine.latestSamples = { avg: 0 };
  engine._lastRafTickAt = 0; // simulate occluded WKWebView with paused rAF
  let stepped = 0;
  engine.pathTracer = {
    scene: {},
    complete: false,
    _lastSampleCounts: { avg: 0 },
    renderSample() {
      stepped += 1;
      if (stepped >= 3) {
        this._lastSampleCounts = { avg: 1.5 };
        engine.latestSamples = { avg: 1.5 };
      }
    },
  };

  await engine.waitForFirstSample({
    minSamples: 1,
    timeoutMs: 1500,
    rafFallbackThresholdMs: 10,
    fallbackPumpIntervalMs: 10,
  });
  assert.ok(stepped >= 3, `expected >=3 fallback render pumps while rAF stalled, got ${stepped}`);
  assert.ok(engine.latestSamples.avg >= 1, 'must resolve once >=1 sample traced');
}

async function testResizeResetsWithoutCameraRayFnHandle() {
  const engine = new StudioEngine();
  engine.renderBackend = 'webgpu';
  engine.triangles = 25000;
  engine._cameraEpoch = 4;
  engine._ptRenderEpoch = 1;
  engine.complete = true;
  engine.oidnComplete = true;
  let resetCalled = false;
  let updateCameraCalled = false;
  engine.renderer = { setSize() {} };
  engine.camera = {};
  engine.pathTracer = {
    scene: {},
    _cameraRayFnHandle: null, // compiling right after setScene
    updateCamera() {
      updateCameraCalled = true;
    },
    reset() {
      resetCalled = true;
    },
  };

  engine.resize(1200, 900, { allowMovieOverride: true });
  assert.equal(engine._ptRenderEpoch, 4, 'resize must sync _ptRenderEpoch even before _cameraRayFnHandle is ready');
  assert.equal(engine.complete, false, 'resize must clear complete');
  assert.equal(engine.oidnComplete, false, 'resize must clear oidnComplete');
  assert.equal(resetCalled, true, 'resize must reset pathTracer');
  assert.equal(updateCameraCalled, false, 'must guard updateCamera when _cameraRayFnHandle is unset');
}

async function testWaitForRenderCompleteRejectsImmediatelyOnEmptyScene() {
  const engine = new StudioEngine();
  engine.renderBackend = 'webgpu';
  engine.triangles = 0;
  engine._sceneBusy = false;
  engine.pathTracer = { scene: {}, complete: false, renderSample() {} };

  const t0 = performance.now();
  await assert.rejects(
    engine.waitForRenderComplete({ timeoutMs: 30000 }),
    /no visible geometry to render/i,
    'waitForRenderComplete must reject immediately when triangles === 0 instead of spinning to timeoutMs'
  );
  assert.ok(performance.now() - t0 < 500, 'empty-scene rejection must be immediate');
}

async function testWaitForRenderCompleteRejectsWhenBusyBuildEndsEmpty() {
  const engine = new StudioEngine();
  engine.renderBackend = 'webgpu';
  engine.triangles = 0;
  engine._sceneBusy = true;
  engine.pathTracer = { scene: null, complete: false, renderSample() {} };

  setTimeout(() => {
    engine._sceneBusy = false;
  }, 30);

  const t0 = performance.now();
  await assert.rejects(
    engine.waitForRenderComplete({ timeoutMs: 30000, fallbackPumpIntervalMs: 10 }),
    /no visible geometry to render/i,
    'waitForRenderComplete must fail fast once a busy scene build finishes empty'
  );
  assert.ok(performance.now() - t0 < 1000, 'busy-to-empty rejection must not wait for timeoutMs');
}

async function testWaitForRenderCompleteRejectsOnWebgl2EmptyScene() {
  const engine = new StudioEngine();
  engine.renderBackend = 'webgl2';
  engine.triangles = 0;
  engine._sceneBusy = false;
  engine.pathTracer = null;

  const t0 = performance.now();
  await assert.rejects(
    engine.waitForRenderComplete({ timeoutMs: 30000 }),
    /no visible geometry to render/i,
    'WebGL2 fallback must reject identically to WebGPU when triangles === 0'
  );
  assert.ok(performance.now() - t0 < 500, 'WebGL2 empty-scene rejection must be immediate');
}

async function testWaitForRenderCompleteWebgl2WaitsForBusyThenRejectsEmpty() {
  const engine = new StudioEngine();
  engine.renderBackend = 'webgl2';
  engine.triangles = 0;
  engine._sceneBusy = true;
  engine.pathTracer = null;

  setTimeout(() => {
    engine._sceneBusy = false;
  }, 30);

  const t0 = performance.now();
  await assert.rejects(
    engine.waitForRenderComplete({ timeoutMs: 30000, fallbackPumpIntervalMs: 10 }),
    /no visible geometry to render/i,
    'WebGL2 waitForRenderComplete must wait while _sceneBusy is true and reject once finished empty'
  );
  const elapsed = performance.now() - t0;
  assert.ok(elapsed >= 20 && elapsed < 1000, `Expected 20..1000ms wait before empty reject, got ${elapsed}ms`);
}

async function testEvictCachedComplexDisposesGeometriesAndMaterials() {
  const engine = new StudioEngine();
  let disposedRibbon = 0;
  let disposedSurface = 0;
  let disposedHbond = 0;
  const fakeBundle = {
    ribbonsByChain: new Map([['A', { dispose: () => { disposedRibbon += 1; } }]]),
    surfaceCache: new Map([['ses', { geometry: { boundsTree: {}, dispose: () => { disposedSurface += 1; } } }]]),
    hbondGeometry: { dispose: () => { disposedHbond += 1; } },
  };
  engine.cachedBundles = new Map([['__md_movie__', fakeBundle]]);
  engine.complexKey = '__md_movie__';
  engine.triangles = 9000;
  engine.evictCachedComplex('__md_movie__');
  assert.equal(engine.cachedBundles.has('__md_movie__'), false);
  assert.equal(engine.complexKey, null);
  assert.equal(engine.triangles, 0);
  assert.equal(disposedRibbon, 1);
  assert.equal(disposedSurface, 1);
  assert.equal(disposedHbond, 1);
}

await testWaitForRenderCompleteReconcilesMissedCompleteEvent();
await testWaitForFirstSamplePumpsWhenRafStalled();
await testResizeResetsWithoutCameraRayFnHandle();
await testWaitForRenderCompleteRejectsImmediatelyOnEmptyScene();
await testWaitForRenderCompleteRejectsWhenBusyBuildEndsEmpty();
await testWaitForRenderCompleteRejectsOnWebgl2EmptyScene();
await testWaitForRenderCompleteWebgl2WaitsForBusyThenRejectsEmpty();
await testEvictCachedComplexDisposesGeometriesAndMaterials();
hooks.deregister?.();
console.log('[PASS] StudioEngine renderWait & epoch reconciliation regression tests passed (8/8)');
