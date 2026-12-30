import { spawnSync } from 'node:child_process';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');

const TEST_FILES = [
  'packages/bridge/test/proto.test.mjs',
  'packages/bridge/test/dockingConfig.test.mjs',
  'packages/bridge/test/wasmWorkerPool.test.mjs',
  'packages/scene/test/scene.test.mjs',
  'packages/studio-pathtracer/test/studioAppearance.test.mjs',
  'packages/studio-pathtracer/test/overlayLabels.test.mjs',
  'packages/studio-pathtracer/test/blenderStudio.test.mjs',
  'packages/studio-pathtracer/test/mdMovie.test.mjs',
  'packages/studio-pathtracer/test/renderWait.test.mjs',
  'packages/ui/test/diagram2d.test.mjs',
  'packages/ui/test/publication-figure.test.mjs',
  'packages/ui/test/docking-report-table.test.mjs',
  'packages/ui/test/hit-triage-and-gallery.test.mjs',
  'packages/ui/test/md-publication-report.test.mjs',
  'packages/ui/test/affinity-publication-report.test.mjs',
  'packages/ui/test/docking-ui.test.mjs',
  'packages/ui/test/engine-installer.test.mjs',
  'packages/ui/test/round3-integrity.test.mjs',
  'packages/ui/test/round4-integrity.test.mjs',
  'packages/ui/test/round6-integrity.test.mjs',
  'packages/ui/test/round7-integrity.test.mjs',
  'packages/ui/test/round8-integrity.test.mjs',
  'packages/ui/test/round9-integrity.test.mjs',
  'packages/ui/test/round10-integrity.test.mjs',
  'packages/ui/test/round11-integrity.test.mjs',
  'packages/ui/test/round12-hydrosite.test.mjs',
  'packages/ui/test/round14-density.test.mjs',
  'packages/ui/test/round15-density-md.test.mjs',
  'packages/ui/test/round16-claude-sinama.test.mjs',
  'packages/ui/test/round17-tur16-nihai.test.mjs',
  'packages/ui/test/round18-tur17-fixes.test.mjs',
  'packages/ui/test/studio-artistic-modes.test.mjs',
  'packages/ui/test/studio-freestyle.test.mjs',
  'packages/ui/test/copilot.test.mjs',
  'packages/ui/test/app-updater.test.mjs',
  'packages/ui/test/feedback-survey-methods.test.mjs',
  'packages/ui/test/tutorial-engine.test.mjs',
  'packages/ui/test/mdCharts.test.mjs',
  'packages/viewer-molstar/test/viewer.test.mjs',
  'packages/viewer-molstar/test/xtc-parity.test.mjs',
  'services/feedback-worker/test/worker.test.mjs',
];

let passed = 0;
for (const rel of TEST_FILES) {
  console.log(`\n=== Running ${rel} ===`);
  const res = spawnSync(process.execPath, [path.join(ROOT, rel)], {
    cwd: ROOT,
    stdio: 'inherit',
  });
  if (res.status !== 0) {
    console.error(`\n[FAIL] ${rel} exited with status ${res.status ?? res.signal}`);
    process.exit(res.status ?? 1);
  }
  passed += 1;
}

console.log(`\n[PASS] All ${passed}/${TEST_FILES.length} JavaScript test suites passed.`);
