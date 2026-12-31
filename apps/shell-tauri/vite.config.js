import path from 'node:path';
import { defineConfig } from 'vite';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..').replace(/\\/g, '/');

function normalizeModuleId(id) {
  const clean = String(id || '').replace(/^\0/, '').replace(/\\/g, '/');
  if (clean.startsWith(`${REPO_ROOT}/`)) {
    return clean.slice(REPO_ROOT.length + 1);
  }
  const idx = clean.indexOf('/packages/');
  if (idx >= 0) return clean.slice(idx + 1);
  const appIdx = clean.indexOf('/apps/');
  if (appIdx >= 0) return clean.slice(appIdx + 1);
  const nmIdx = clean.indexOf('/node_modules/');
  if (nmIdx >= 0) return clean.slice(nmIdx + 1);
  return clean;
}

function kiteChunkGraphPlugin() {
  return {
    name: 'kite-chunk-graph',
    generateBundle(_options, bundle) {
      const chunks = {};
      for (const [fileName, item] of Object.entries(bundle)) {
        if (item.type !== 'chunk') continue;
        const modules = Object.keys(item.modules || {})
          .map(normalizeModuleId)
          .sort();
        chunks[fileName] = {
          bytes: Buffer.byteLength(item.code || '', 'utf8'),
          isEntry: Boolean(item.isEntry),
          imports: [...(item.imports || [])].sort(),
          dynamicImports: [...(item.dynamicImports || [])].sort(),
          modules,
        };
      }
      this.emitFile({
        type: 'asset',
        fileName: '.kite-chunk-graph.json',
        source: JSON.stringify({ version: 1, chunks }, null, 2) + '\n',
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [kiteChunkGraphPlugin()],
  server: {
    port: 5180,
    strictPort: true,
    // Intentionally NO COOP/COEP headers to verify OIDN WebGPU works with crossOriginIsolated === false.
  },
  optimizeDeps: {
    exclude: ['oidn-webgpu'],
  },
  build: {
    license: { fileName: 'third-party-licenses.md' },
    target: 'esnext',
    outDir: process.env.VITE_OUT_DIR || 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 5000,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const norm = id.replace(/\\/g, '/');
          // Keep Vite's shared dynamic-import helper inside the eager UI chunk so Rolldown
          // never places it inside a lazy tutorial chunk (which would pull tutorial code eager).
          if (norm.includes('vite/preload-helper')) {
            return 'kite-ui';
          }
          if (norm.includes('/node_modules/molstar/') || norm.includes('/packages/viewer-molstar/')) {
            return 'vendor-molstar';
          }
          if (
            norm.includes('/node_modules/three/') ||
            norm.includes('/node_modules/three-gpu-pathtracer/') ||
            norm.includes('/node_modules/three-mesh-bvh/') ||
            norm.includes('/node_modules/oidn-webgpu/') ||
            norm.includes('/packages/studio-pathtracer/src/studioEngine.js') ||
            norm.includes('/packages/studio-pathtracer/src/webgl2StudioShaders.js') ||
            norm.includes('/packages/studio-pathtracer/src/materialTextures.js') ||
            norm.includes('/packages/studio-pathtracer/src/artisticEffects.js') ||
            norm.includes('/packages/studio-pathtracer/src/freestylePostFx.js')
          ) {
            return 'vendor-studio';
          }
          if (norm.includes('/packages/ui/src/tutorial/locales/en.js')) {
            return 'kite-tutorial-locale-en';
          }
          if (norm.includes('/packages/ui/src/tutorial/locales/tr.js')) {
            return 'kite-tutorial-locale-tr';
          }
          const tourMatch = norm.match(/\/packages\/ui\/src\/tutorial\/scenarios\/(t\d+)[A-Za-z0-9_-]*\.js$/);
          if (tourMatch) {
            return `kite-tutorial-${tourMatch[1]}`;
          }
          if (norm.includes('/packages/ui/src/tutorial/')) {
            return undefined;
          }
          if (
            norm.includes('/packages/ui/') ||
            norm.includes('/packages/studio-pathtracer/src/helpers.js') ||
            norm.includes('/packages/studio-pathtracer/src/molMeta.js') ||
            norm.includes('/packages/studio-pathtracer/src/blenderLookCatalog.js') ||
            norm.includes('/packages/studio-pathtracer/src/imageComposite.js') ||
            norm.includes('/packages/studio-pathtracer/src/mdMovie') ||
            norm.includes('/packages/studio-pathtracer/src/pngExport.js') ||
            norm.includes('/packages/studio-pathtracer/src/overlayLabels.js')
          ) {
            return 'kite-ui';
          }
          return undefined;
        },
      },
    },
  },
});
