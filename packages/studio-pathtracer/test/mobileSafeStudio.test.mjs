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

const { StudioEngine, detectMobileStudioProfile } = await import('../src/index.js');

test('detectMobileStudioProfile classifies phone, tablet, and desktop profiles accurately', () => {
  const iphone = detectMobileStudioProfile({
    navigator: {
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
      maxTouchPoints: 5,
    },
    innerWidth: 390,
    innerHeight: 844,
    matchMedia: () => ({ matches: true }),
  });
  assert.equal(iphone.tier, 'phone');
  assert.equal(iphone.isMobile, true);
  assert.equal(iphone.preferMobileSafeWebGL2, true);
  assert.equal(iphone.disableComposer, true);
  assert.equal(iphone.disableFogOverlayContext, true);
  assert.equal(iphone.disableShadowMap, false);
  assert.equal(iphone.shadowMapSize, 512);
  assert.equal(iphone.maxPixelRatio, 1.5);
  assert.equal(iphone.antialias, true);

  const androidPhone = detectMobileStudioProfile({
    navigator: {
      userAgent:
        'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Mobile Safari/537.36',
      maxTouchPoints: 5,
    },
    innerWidth: 412,
    innerHeight: 915,
  });
  assert.equal(androidPhone.tier, 'phone');
  assert.equal(androidPhone.preferMobileSafeWebGL2, true);

  const ipadDesktopUa = detectMobileStudioProfile({
    navigator: {
      userAgent:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15',
      maxTouchPoints: 5,
    },
    innerWidth: 1024,
    innerHeight: 1366,
  });
  assert.equal(ipadDesktopUa.tier, 'tablet');
  assert.equal(ipadDesktopUa.isMobile, true);
  assert.equal(ipadDesktopUa.preferMobileSafeWebGL2, true);
  assert.equal(ipadDesktopUa.disableComposer, true);
  assert.equal(ipadDesktopUa.shadowMapSize, 1024);
  assert.equal(ipadDesktopUa.maxPixelRatio, 1.5);

  const desktopMac = detectMobileStudioProfile({
    navigator: {
      userAgent:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36',
      maxTouchPoints: 0,
    },
    innerWidth: 1440,
    innerHeight: 900,
    matchMedia: () => ({ matches: false }),
  });
  assert.equal(desktopMac.tier, 'desktop');
  assert.equal(desktopMac.isMobile, false);
  assert.equal(desktopMac.preferMobileSafeWebGL2, false);
  assert.equal(desktopMac.disableComposer, false);
  assert.equal(desktopMac.shadowMapSize, 2048);
  assert.equal(desktopMac.maxPixelRatio, 2);
  assert.equal(desktopMac.antialias, true);
});

function createFakeCanvasHarness() {
  const children = [];
  const makeCanvas = (id = 'viewport') => {
    const el = {
      id,
      width: 0,
      height: 0,
      clientWidth: 390,
      clientHeight: 360,
      style: {},
      parentElement: null,
      getBoundingClientRect: () => ({ width: 390, height: 360 }),
      addEventListener() {},
      removeEventListener() {},
      cloneNode() {
        return makeCanvas(id);
      },
    };
    return el;
  };

  const parent = {
    children,
    appendChild(node) {
      node.parentElement = parent;
      children.push(node);
      return node;
    },
    insertBefore(node, ref) {
      node.parentElement = parent;
      const idx = children.indexOf(ref);
      if (idx >= 0) children.splice(idx, 0, node);
      else children.push(node);
      return node;
    },
    replaceChild(next, prev) {
      const idx = children.indexOf(prev);
      next.parentElement = parent;
      if (idx >= 0) children[idx] = next;
      else children.push(next);
      prev.parentElement = null;
      return prev;
    },
  };

  const canvas = makeCanvas('viewport');
  parent.appendChild(canvas);
  return { parent, canvas };
}

function createFakeWebGLRenderer() {
  let pr = 1;
  return {
    shadowMap: { enabled: true, type: 0 },
    localClippingEnabled: false,
    outputColorSpace: '',
    setPixelRatio(v) {
      pr = v;
    },
    getPixelRatio() {
      return pr;
    },
    setSize() {},
    getContext() {
      return null;
    },
    render() {},
    dispose() {},
  };
}

test('StudioEngine.init uses Mobile Safe WebGL2 PBR on phones without WebGPU/OIDN or fog context', async () => {
  const { canvas } = createFakeCanvasHarness();
  const phoneProfile = detectMobileStudioProfile({
    navigator: {
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) Mobile/15E148 Safari/604.1',
      maxTouchPoints: 5,
    },
    innerWidth: 390,
    innerHeight: 844,
  });

  const engine = new StudioEngine();
  let webgpuCalled = false;
  engine._initWebgpuRendererCore = async () => {
    webgpuCalled = true;
    return 'should not run on phone';
  };
  let receivedCanvas = null;
  let fakeRenderer = null;

  await engine.init({
    canvas,
    mobileProfile: phoneProfile,
    webglRendererFactory: async ({ canvas: c }) => {
      receivedCanvas = c;
      fakeRenderer = createFakeWebGLRenderer();
      return fakeRenderer;
    },
  });

  assert.equal(webgpuCalled, false, 'Phone must bypass WebGPU initialization entirely');
  assert.equal(engine.renderBackend, 'webgl2');
  assert.equal(engine.useOidn, false);
  assert.equal(engine.denoiser, null);
  assert.equal(engine._fogOverlayCanvas, null, 'Phone must skip creating a 3rd WebGL fog overlay context');
  assert.equal(engine._webglComposerMods, null, 'Phone must skip heavy GTAO/Bloom EffectComposer');
  assert.equal(fakeRenderer.shadowMap.enabled, true, 'Phone uses lightweight 512px soft shadow map');
  assert.equal(engine.gpuDiagnostics.mobileProfile, 'phone');
  assert.equal(engine.gpuDiagnostics.architecture, 'Mobile Safe WebGL2 PBR');
  assert.equal(receivedCanvas, canvas);

  engine.dispose();
});

test('StudioEngine.init swaps to a fresh <canvas> before WebGL2 fallback when WebGPU fails mid-init', async () => {
  const { parent, canvas: initialCanvas } = createFakeCanvasHarness();
  const desktopProfile = detectMobileStudioProfile({
    navigator: {
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/136.0.0.0',
      maxTouchPoints: 0,
    },
    innerWidth: 1440,
    innerHeight: 900,
  });

  const engine = new StudioEngine();
  engine._initWebgpuRendererCore = async () => 'Simulated WebGPU init failure after context acquisition';

  let callbackCanvas = null;
  let webglCanvas = null;

  await engine.init({
    canvas: initialCanvas,
    mobileProfile: desktopProfile,
    onCanvasReplaced: (next) => {
      callbackCanvas = next;
    },
    webglRendererFactory: async ({ canvas: c }) => {
      webglCanvas = c;
      return createFakeWebGLRenderer();
    },
  });

  assert.equal(engine.renderBackend, 'webgl2');
  assert.notEqual(webglCanvas, initialCanvas, 'WebGL2 fallback must receive a fresh unpoisoned <canvas>');
  assert.equal(callbackCanvas, webglCanvas, 'onCanvasReplaced must notify caller with the swapped <canvas>');
  assert.equal(engine.canvas, webglCanvas);
  assert.equal(parent.children[0], webglCanvas, 'Swapped <canvas> must replace the original node in DOM parent');

  engine.dispose();
});
