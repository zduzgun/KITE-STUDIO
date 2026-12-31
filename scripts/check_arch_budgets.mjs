#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Hard CI Architectural & Bundle Budgets (`v1.0.0` release qualification gate).
//
// Enforces:
//   1. `packages/ui/src/workbench.js` <= 4,000 LOC
//   2. `apps/shell-tauri/src/main.js` <= 3,000 LOC
//   3. Complete eager web JS import graph <= 5.0 MiB (zero tutorial leakage)
//   4. Dual tutorial chunk budget (graph-discovered, independent of chunk filenames):
//      - Aggregate tutorial JS <= 150 KiB
//      - Max single-user cold-load path (core + 1 locale + 1 scenario) <= 110 KiB
//
// Pass `--require-dist` (enforced in CI) to fail closed when dist/index.html has not been built.

import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const REQUIRE_DIST = process.argv.includes('--require-dist');

const WORKBENCH_MAX_LOC = 4000;
const MAIN_MAX_LOC = 3000;
const EAGER_JS_MAX_BYTES = 5.0 * 1024 * 1024; // 5.0 MiB
const TUTORIAL_AGGREGATE_MAX_BYTES = 150 * 1024; // 150 KiB aggregate ceiling
const TUTORIAL_COLD_LOAD_MAX_BYTES = 110 * 1024; // 110 KiB single-user cold-load path (core + 1 locale + 1 scenario)
const TUTORIAL_CORE_WARN_BYTES = 60 * 1024;
const TUTORIAL_SINGLE_WARN_BYTES = 30 * 1024;

function walkJsFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === 'node_modules' || ent.name === 'dist' || ent.name === 'target' || ent.name === 'test') {
      continue;
    }
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      walkJsFiles(full, out);
    } else if (ent.isFile() && /\.(?:m?js|cjs)$/.test(ent.name)) {
      out.push(full);
    }
  }
  return out;
}

function collectStaticImportTargets(absFile) {
  const code = fs.readFileSync(absFile, 'utf8');
  const out = [];
  for (const m of code.matchAll(/\bimport(?:\s+[^'"]*?\s+from)?\s*["'](\.\.?\/[^"']+\.js)["']/g)) {
    out.push(path.resolve(path.dirname(absFile), m[1]));
  }
  return out;
}

function collectDynamicImportTargets(absFile) {
  const code = fs.readFileSync(absFile, 'utf8');
  const out = [];
  // Match `import("./foo.js")` as well as Vite's preload helper `() => import("./foo.js")` and string tables
  for (const m of code.matchAll(/["'](\.\.?\/(?:assets\/)?[A-Za-z0-9._-]+\.js)["']/g)) {
    const resolved = path.resolve(path.dirname(absFile), m[1]);
    if (fs.existsSync(resolved)) {
      out.push(resolved);
    }
  }
  return out;
}

// Enforce lazy-only boundary: no file outside packages/ui/src/tutorial/ may statically import it
const tutorialRoot = path.join(ROOT, 'packages', 'ui', 'src', 'tutorial');
const staticTutorialViolations = [];
for (const scanDir of [path.join(ROOT, 'packages'), path.join(ROOT, 'apps')]) {
  for (const filePath of walkJsFiles(scanDir)) {
    if (filePath.startsWith(tutorialRoot)) continue;
    const src = fs.readFileSync(filePath, 'utf8');
    if (/\b(?:import|export)\s+[^;\n]*from\s*["'][^"']*(?:\/tutorial(?:\/|$)|@kite-studio\/ui\/tutorial)["']/.test(src)) {
      staticTutorialViolations.push(path.relative(ROOT, filePath));
    }
  }
}

function countLines(relPath) {
  const full = path.join(ROOT, relPath);
  const text = fs.readFileSync(full, 'utf8');
  return text.split('\n').length;
}

const wbLoc = countLines('packages/ui/src/workbench.js');
const mainLoc = countLines('apps/shell-tauri/src/main.js');

const failures = [];
const evaluated = ['workbench.js LOC', 'main.js LOC', 'tutorial lazy-import boundary'];
if (staticTutorialViolations.length > 0) {
  failures.push(
    `Static import of lazy tutorial module forbidden outside tutorial/: ${staticTutorialViolations.join(', ')}`
  );
}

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
    for (const target of collectStaticImportTargets(abs)) {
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

  // Authoritative Module-Graph Dual Lazy Tutorial Invariants:
  // Consume Rollup/Rolldown's emitted `.kite-chunk-graph.json` so chunk classification is driven
  // strictly by source module paths (`packages/ui/src/tutorial/...`) and is 100% immune to chunk renames.
  const graphPath = path.join(distDir, '.kite-chunk-graph.json');
  const assetsDir = path.join(distDir, 'assets');
  let chunkGraph = null;
  if (fs.existsSync(graphPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(graphPath, 'utf8'));
      if (parsed && parsed.chunks && typeof parsed.chunks === 'object') {
        chunkGraph = parsed.chunks;
      }
    } catch (err) {
      failures.push(`Failed to parse ${path.relative(ROOT, graphPath)}: ${err?.message || err}`);
    }
  } else if (REQUIRE_DIST) {
    failures.push(
      `Bundler module graph missing at ${path.relative(ROOT, graphPath)}; rebuild dist with kite-chunk-graph plugin.`
    );
  }

  evaluated.push('dual lazy tutorial budget (module-graph aggregate <= 150 KiB & cold-load <= 110 KiB)');
  if (chunkGraph) {
    // Cross-verify eager static closure via bundler chunk.imports too
    const eagerRelNames = new Set(
      [...visited].map((abs) => path.relative(distDir, abs).replace(/\\/g, '/'))
    );
    const eagerQueue = [...eagerRelNames];
    while (eagerQueue.length > 0) {
      const rel = eagerQueue.shift();
      const meta = chunkGraph[rel];
      if (!meta) continue;
      for (const imp of meta.imports || []) {
        if (!eagerRelNames.has(imp)) {
          eagerRelNames.add(imp);
          eagerQueue.push(imp);
        }
      }
    }

    const isTutorialModule = (m) => /(?:^|\/)packages\/ui\/src\/tutorial\//.test(m);
    const isLocaleModule = (m) => /(?:^|\/)packages\/ui\/src\/tutorial\/locales\/(en|tr)\.js$/.test(m);
    const isScenarioModule = (m) =>
      /(?:^|\/)packages\/ui\/src\/tutorial\/scenarios\/t\d+[A-Za-z0-9_-]*\.js$/.test(m);

    const tutorialChunkNames = new Set();
    for (const [relName, meta] of Object.entries(chunkGraph)) {
      const mods = Array.isArray(meta.modules) ? meta.modules : [];
      if (mods.some(isTutorialModule)) {
        tutorialChunkNames.add(relName);
      }
    }
    // Include any non-eager helper chunks statically imported by tutorial chunks
    const extraQueue = [...tutorialChunkNames];
    while (extraQueue.length > 0) {
      const rel = extraQueue.shift();
      const meta = chunkGraph[rel];
      if (!meta) continue;
      for (const imp of meta.imports || []) {
        if (!eagerRelNames.has(imp) && !tutorialChunkNames.has(imp) && chunkGraph[imp]) {
          tutorialChunkNames.add(imp);
          extraQueue.push(imp);
        }
      }
    }

    if (tutorialChunkNames.size === 0) {
      failures.push(`Expected lazy tutorial chunk(s) in ${path.relative(ROOT, graphPath)}`);
    } else {
      let aggregateBytes = 0;
      const coreChunks = [];
      const localeChunks = [];
      const scenarioChunks = [];

      for (const relName of [...tutorialChunkNames].sort()) {
        const abs = path.join(distDir, relName);
        const sz = fs.existsSync(abs) ? fs.statSync(abs).size : Number(chunkGraph[relName]?.bytes || 0);
        aggregateBytes += sz;
        if (eagerRelNames.has(relName)) {
          failures.push(`Lazy tutorial module leaked into eager import graph: ${relName}`);
        }
        const mods = (chunkGraph[relName]?.modules || []).filter(isTutorialModule);
        if (mods.length > 0 && mods.every(isLocaleModule)) {
          localeChunks.push({ relName, sz });
        } else if (mods.length > 0 && mods.every(isScenarioModule)) {
          scenarioChunks.push({ relName, sz });
        } else {
          coreChunks.push({ relName, sz });
        }
      }

      const coreBytes = coreChunks.reduce((a, c) => a + c.sz, 0);
      if (coreBytes === 0) {
        failures.push('Tutorial core entry chunk was not discovered in module graph (coreBytes === 0).');
      }
      if (localeChunks.length < 2) {
        failures.push(`Expected >= 2 lazy locale chunks (en, tr), found ${localeChunks.length}`);
      }
      if (scenarioChunks.length < 8) {
        failures.push(`Expected >= 8 lazy scenario chunks (T0–T7), found ${scenarioChunks.length}`);
      }
      const maxLocaleBytes = localeChunks.reduce((m, c) => Math.max(m, c.sz), 0);
      const maxScenarioBytes = scenarioChunks.reduce((m, c) => Math.max(m, c.sz), 0);
      const coldLoadBytes = coreBytes + maxLocaleBytes + maxScenarioBytes;
      const maxSingleChild = Math.max(maxLocaleBytes, maxScenarioBytes);

      const aggKib = aggregateBytes / 1024;
      const coldKib = coldLoadBytes / 1024;
      const coreKib = coreBytes / 1024;

      console.log(
        `[arch-budget] lazy tutorial aggregate (${tutorialChunkNames.size} module-graph chunk(s): ${coreChunks.length} core, ${localeChunks.length} locale, ${scenarioChunks.length} scenario): ${aggKib.toFixed(1)} / ${(TUTORIAL_AGGREGATE_MAX_BYTES / 1024).toFixed(0)} KiB (outside eager graph)`
      );
      console.log(
        `[arch-budget] lazy tutorial max cold-load path (core ${coreKib.toFixed(1)} KiB + max locale ${(maxLocaleBytes / 1024).toFixed(1)} KiB + max scenario ${(maxScenarioBytes / 1024).toFixed(1)} KiB): ${coldKib.toFixed(1)} / ${(TUTORIAL_COLD_LOAD_MAX_BYTES / 1024).toFixed(0)} KiB`
      );
      if (coreBytes > TUTORIAL_CORE_WARN_BYTES) {
        console.warn(
          `  [advisory] tutorial core (${coreKib.toFixed(1)} KiB) exceeds soft target ${(TUTORIAL_CORE_WARN_BYTES / 1024).toFixed(0)} KiB`
        );
      }
      if (maxSingleChild > TUTORIAL_SINGLE_WARN_BYTES) {
        console.warn(
          `  [advisory] largest tutorial locale/scenario chunk (${(maxSingleChild / 1024).toFixed(1)} KiB) exceeds soft target ${(TUTORIAL_SINGLE_WARN_BYTES / 1024).toFixed(0)} KiB`
        );
      }
      if (aggregateBytes > TUTORIAL_AGGREGATE_MAX_BYTES) {
        failures.push(
          `Lazy tutorial aggregate ${aggKib.toFixed(1)} KiB exceeds ${(TUTORIAL_AGGREGATE_MAX_BYTES / 1024).toFixed(0)} KiB ceiling`
        );
      }
      if (coldLoadBytes > TUTORIAL_COLD_LOAD_MAX_BYTES) {
        failures.push(
          `Lazy tutorial single-user cold-load path ${coldKib.toFixed(1)} KiB exceeds ${(TUTORIAL_COLD_LOAD_MAX_BYTES / 1024).toFixed(0)} KiB budget`
        );
      }
    }
  } else if (fs.existsSync(assetsDir)) {
    failures.push(`Bundler module graph missing at ${path.relative(ROOT, graphPath)}`);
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
