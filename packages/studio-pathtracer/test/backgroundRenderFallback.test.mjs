// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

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

const { StudioEngine } = await import('../src/index.js');

function createMockWebgpuEngine({ targetSamples = 4, useOidn = true } = {}) {
  const engine = new StudioEngine();
  engine.renderBackend = 'webgpu';
  engine.triangles = 1200;
  engine.maxSamples = targetSamples;
  engine.useOidn = useOidn;
  engine.complete = false;
  engine.oidnComplete = false;
  engine.oidnError = null;
  engine.latestSamples = null;
  engine._sceneBusy = false;
  engine._deviceLost = false;
  engine._disposed = false;
  engine._recoveringPromise = null;
  engine._lastRafTickAt = 0;

  let renderedSamples = 0;
  let renderToCalls = 0;
  engine.denoiser = useOidn ? { complete: false } : null;
  engine.pathTracer = {
    scene: { isScene: true },
    renderSample() {
      renderedSamples += 1;
      engine.latestSamples = { min: renderedSamples, max: renderedSamples, avg: renderedSamples };
      if (renderedSamples >= targetSamples) {
        engine.complete = true;
        if (useOidn && renderedSamples >= targetSamples + 1) {
          engine.denoiser.complete = true;
          engine.oidnComplete = true;
        }
      }
    },
    renderTo() {
      renderToCalls += 1;
    },
  };
  return {
    engine,
    getRenderedSamples: () => renderedSamples,
    getRenderToCalls: () => renderToCalls,
  };
}

test('waitForRenderComplete pumps WebGPU samples and OIDN when requestAnimationFrame is stalled (occluded window)', async () => {
  const { engine, getRenderedSamples } = createMockWebgpuEngine({ targetSamples: 4, useOidn: true });

  const state = await engine.waitForRenderComplete({
    timeoutMs: 2000,
    rafFallbackThresholdMs: 10,
    fallbackPumpIntervalMs: 5,
  });

  assert.equal(state.complete, true);
  assert.equal(engine.oidnComplete, true);
  assert.equal(getRenderedSamples(), 5);
  assert.ok(engine._renderTickCount >= 5);
});

test('waitForRenderComplete does not double-pump when foreground requestAnimationFrame stays fresh', async () => {
  const { engine, getRenderedSamples } = createMockWebgpuEngine({ targetSamples: 3, useOidn: false });
  let rafTicks = 0;

  // Simulate an active foreground rAF keeping _lastRafTickAt continuously fresh.
  const rafSim = setInterval(() => {
    rafTicks += 1;
    engine._lastRafTickAt = performance.now();
    if (rafTicks >= 3) {
      engine.complete = true;
      engine.latestSamples = { min: 3, max: 3, avg: 3 };
    }
  }, 8);

  try {
    engine._lastRafTickAt = performance.now();
    const state = await engine.waitForRenderComplete({
      timeoutMs: 2000,
      rafFallbackThresholdMs: 120,
      fallbackPumpIntervalMs: 5,
    });
    assert.equal(state.complete, true);
    assert.equal(getRenderedSamples(), 0, 'Fallback pump must not invoke renderSample while rAF is active');
  } finally {
    clearInterval(rafSim);
  }
});

test('waitForRenderComplete cleans up fallback pump cleanly on AbortSignal cancellation', async () => {
  const { engine, getRenderedSamples } = createMockWebgpuEngine({ targetSamples: 500, useOidn: false });
  const ac = new AbortController();

  const promise = engine.waitForRenderComplete({
    timeoutMs: 5000,
    signal: ac.signal,
    cancelMessage: 'Export cancelled by user',
    rafFallbackThresholdMs: 5,
    fallbackPumpIntervalMs: 5,
  });

  await new Promise((r) => setTimeout(r, 25));
  ac.abort();

  await assert.rejects(promise, /Export cancelled by user/);
  const countAtCancel = getRenderedSamples();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(getRenderedSamples(), countAtCancel, 'No fallback ticks may fire after cancellation');
});

test('exportPngDataUrl traces one fresh sample when occluded scene has zero samples, and none once populated', () => {
  const { engine, getRenderedSamples, getRenderToCalls } = createMockWebgpuEngine({
    targetSamples: 4,
    useOidn: false,
  });
  engine.canvas = {
    width: 640,
    height: 480,
    toDataURL: () => 'data:image/png;base64,iVBORw0KGgo=',
  };
  engine._renderStudioFogOverlay = () => {};

  const first = engine.exportPngDataUrl();
  assert.equal(first, 'data:image/png;base64,iVBORw0KGgo=');
  assert.equal(getRenderedSamples(), 1, 'Expected 1 fallback sample when latestSamples was 0');
  assert.equal(getRenderToCalls(), 1);

  const second = engine.exportPngDataUrl();
  assert.equal(second, 'data:image/png;base64,iVBORw0KGgo=');
  assert.equal(getRenderedSamples(), 1, 'Must not force extra samples once frame already has samples');
  assert.equal(getRenderToCalls(), 2);
});
