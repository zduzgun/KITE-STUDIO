#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Hard CI Architectural & Bundle Budgets (`v1.0.0` release qualification gate).
//
// Enforces:
//   1. `packages/ui/src/workbench.js` <= 4,000 LOC
//   2. `apps/shell-tauri/src/main.js` <= 3,000 LOC
//   3. Initial eager web JS payload (script + modulepreload in dist/index.html) <= 5.0 MB

import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');

const WORKBENCH_MAX_LOC = 4000;
const MAIN_MAX_LOC = 3000;
const EAGER_JS_MAX_BYTES = 5.0 * 1024 * 1024; // 5.0 MiB

function countLines(relPath) {
  const full = path.join(ROOT, relPath);
  const text = fs.readFileSync(full, 'utf8');
  return text.split('\n').length;
}

const wbLoc = countLines('packages/ui/src/workbench.js');
const mainLoc = countLines('apps/shell-tauri/src/main.js');

const failures = [];
console.log(`[arch-budget] packages/ui/src/workbench.js: ${wbLoc} / ${WORKBENCH_MAX_LOC} LOC`);
if (wbLoc > WORKBENCH_MAX_LOC) {
  failures.push(`workbench.js LOC ${wbLoc} exceeds budget ${WORKBENCH_MAX_LOC}`);
}

console.log(`[arch-budget] apps/shell-tauri/src/main.js: ${mainLoc} / ${MAIN_MAX_LOC} LOC`);
if (mainLoc > MAIN_MAX_LOC) {
  failures.push(`main.js LOC ${mainLoc} exceeds budget ${MAIN_MAX_LOC}`);
}

const distIndex = [
  path.join(ROOT, 'apps', 'shell-tauri', 'dist', 'index.html'),
  path.join(ROOT, 'services', 'web-app', 'public', 'index.html'),
].find((p) => fs.existsSync(p));

if (distIndex) {
  const distDir = path.dirname(distIndex);
  const html = fs.readFileSync(distIndex, 'utf8');
  const eagerRefs = new Set();
  for (const m of html.matchAll(/(?:src|href)="(\.\/assets\/[^"]+\.js)"/g)) {
    eagerRefs.add(m[1]);
  }
  let eagerBytes = 0;
  for (const rel of eagerRefs) {
    const abs = path.join(distDir, rel.replace(/^\.\//, ''));
    if (fs.existsSync(abs)) {
      const sz = fs.statSync(abs).size;
      eagerBytes += sz;
      console.log(`  eager JS: ${rel} (${(sz / (1024 * 1024)).toFixed(2)} MiB)`);
    }
  }
  const eagerMib = eagerBytes / (1024 * 1024);
  console.log(`[arch-budget] total eager JS: ${eagerMib.toFixed(2)} / 5.00 MiB`);
  if (eagerBytes > EAGER_JS_MAX_BYTES) {
    failures.push(`Eager JS preload ${eagerMib.toFixed(2)} MiB exceeds 5.00 MiB budget`);
  }
} else {
  console.log('[arch-budget] dist/index.html not present (skipping bundle check; run npm run build first)');
}

if (failures.length > 0) {
  console.error('\n[FAIL] Architectural budget violations:\n - ' + failures.join('\n - '));
  process.exit(1);
}
console.log('\n[PASS] All KITE Studio v1.0.0 architectural and bundle budgets satisfied.');
