import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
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
          if (norm.includes('/packages/ui/src/tutorial/')) {
            return 'kite-tutorial';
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
