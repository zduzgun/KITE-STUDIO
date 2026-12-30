#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Hard CI Architectural & Bundle Budgets (`v1.0.0` release qualification gate).
//
// Enforces:
//   1. `packages/ui/src/workbench.js` <= 4,000 LOC
//   2. `apps/shell-tauri/src/main.js` <= 3,000 LOC
//   3. Complete eager web JS import graph (HTML script + modulepreload + transitive static imports) <= 5.0 MiB
//
// Pass `--require-dist` (enforced in CI) to fail closed when dist/index.html has not been built.

import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const REQUIRE_DIST = process.argv.includes('--require-dist');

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
const evaluated = ['workbench.js LOC', 'main.js LOC'];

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
  evaluated.push('complete eager JS import graph');
  const distDir = path.dirname(distIndex);
  const html = fs.readFileSync(distIndex, 'utf8');
  const initialRefs = new Set();
  for (const m of html.matchAll(/(?:src|href)="(\.\/assets\/[^"]+\.js)"/g)) {
    initialRefs.add(path.resolve(distDir, m[1]));
  }
  if (initialRefs.size === 0) {
    failures.push(`No eager JS script/modulepreload tags found in ${distIndex}`);
  }

  // Recursively trace static ES imports across eager chunks (dynamic `import(...)` stays lazy!)
  const visited = new Set();
  const queue = [...initialRefs];
  while (queue.length > 0) {
    const abs = queue.shift();
    if (visited.has(abs)) continue;
    visited.add(abs);
    if (!fs.existsSync(abs)) {
      failures.push(`Referenced eager JS asset missing on disk: ${path.relative(ROOT, abs)}`);
      continue;
    }
    const code = fs.readFileSync(abs, 'utf8');
    // Match static `import ... from "./chunk.js"` and `import "./chunk.js"`
    for (const m of code.matchAll(/\bimport(?:\s+[^'"]*?\s+from)?\s*["'](\.\.?\/[^"']+\.js)["']/g)) {
      const target = path.resolve(path.dirname(abs), m[1]);
      if (!visited.has(target)) queue.push(target);
    }
  }

  let eagerBytes = 0;
  for (const abs of [...visited].sort()) {
    if (!fs.existsSync(abs)) continue;
    const sz = fs.statSync(abs).size;
    eagerBytes += sz;
    console.log(`  eager JS: ./${path.relative(distDir, abs)} (${(sz / (1024 * 1024)).toFixed(2)} MiB)`);
  }
  const eagerMib = eagerBytes / (1024 * 1024);
  console.log(`[arch-budget] total eager JS (${visited.size} chunk(s)): ${eagerMib.toFixed(2)} / 5.00 MiB`);
  if (eagerBytes > EAGER_JS_MAX_BYTES) {
    failures.push(`Eager JS import graph ${eagerMib.toFixed(2)} MiB exceeds 5.00 MiB budget`);
  }
} else if (REQUIRE_DIST) {
  failures.push('dist/index.html is missing (--require-dist enforced); run npm run build first');
} else {
  console.log('[arch-budget] dist/index.html not present (bundle check skipped; pass --require-dist in CI)');
}

if (failures.length > 0) {
  console.error('\n[FAIL] Architectural budget violations:\n - ' + failures.join('\n - '));
  process.exit(1);
}
console.log(`\n[PASS] Architectural budgets satisfied (evaluated: ${evaluated.join(', ')}).`);
