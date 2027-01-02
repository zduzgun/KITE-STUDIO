#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Verifies that all Rust, Tauri, npm, Python (PEP 440 normalized), CITATION.cff,
// and UI/Bridge fallback version declarations agree with the canonical workspace SemVer,
// and optionally match a release git tag (`--tag vX.Y.Z[-pre.N]`).

import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
let expectedTag = null;
for (let i = 0; i < args.length; i += 1) {
  if (args[i] === '--tag' && args[i + 1]) {
    expectedTag = args[i + 1].trim();
    i += 1;
  } else if (args[i].startsWith('--tag=')) {
    expectedTag = args[i].slice('--tag='.length).trim();
  }
}

function readUtf8(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function readJsonVersion(rel) {
  const data = JSON.parse(readUtf8(rel));
  return String(data.version || '').trim();
}

function readRegexCapture(rel, regex, label) {
  const txt = readUtf8(rel);
  const m = txt.match(regex);
  if (!m || !m[1]) {
    throw new Error(`Could not extract ${label} from ${rel}`);
  }
  return m[1].trim();
}

/**
 * Converts SemVer 2.0.0 (`1.0.0`, `1.0.0-alpha.4`, `1.0.0-beta.5`, `1.0.0-rc.1`)
 * into canonical PEP 440 (`1.0.0`, `1.0.0a4`, `1.0.0b5`, `1.0.0rc1`).
 */
function semverToPep440(semver) {
  const clean = String(semver || '').trim().replace(/^v/i, '');
  const m = clean.match(/^(\d+\.\d+\.\d+)(?:-(alpha|beta|rc)\.(\d+))?$/);
  if (!m) {
    throw new Error(`Unsupported SemVer for PEP 440 normalization: '${semver}'`);
  }
  const [, base, preKind, preNum] = m;
  if (!preKind) return base;
  const map = { alpha: 'a', beta: 'b', rc: 'rc' };
  return `${base}${map[preKind]}${preNum}`;
}

const canonical = readJsonVersion('package.json');
if (!/^\d+\.\d+\.\d+(?:-(?:alpha|beta|rc)\.\d+)?$/.test(canonical)) {
  console.error(`[VERSION][FAIL] Root package.json has invalid SemVer: '${canonical}'`);
  process.exit(1);
}

const expectedPep440 = semverToPep440(canonical);
const failures = [];

function checkEq(label, actual, expected = canonical) {
  if (actual !== expected) {
    failures.push(`${label}: got '${actual}', expected '${expected}'`);
  }
}

if (expectedTag) {
  const tagNoV = expectedTag.replace(/^v/, '');
  if (!expectedTag.startsWith('v')) {
    failures.push(`--tag '${expectedTag}': must start with 'v'`);
  }
  checkEq(`git tag (${expectedTag})`, tagNoV, canonical);
}

// 1. JSON manifests
for (const rel of [
  'apps/shell-tauri/package.json',
  'apps/shell-tauri/src-tauri/tauri.conf.json',
  'packages/bridge/package.json',
  'packages/scene/package.json',
  'packages/studio-pathtracer/package.json',
  'packages/ui/package.json',
  'packages/viewer-molstar/package.json',
]) {
  checkEq(rel, readJsonVersion(rel));
}

// 2. Rust manifests
checkEq(
  'Cargo.toml [workspace.package]',
  readRegexCapture('Cargo.toml', /\[workspace\.package\][\s\S]*?^version\s*=\s*"([^"]+)"/m, 'workspace.package.version')
);
checkEq(
  'apps/shell-tauri/src-tauri/Cargo.toml',
  readRegexCapture('apps/shell-tauri/src-tauri/Cargo.toml', /\[package\][\s\S]*?^version\s*=\s*"([^"]+)"/m, 'tauri package.version')
);

// 3. Python client manifests (PEP 440 normalized)
checkEq(
  'packages/python-kitestudio/pyproject.toml (PEP 440)',
  readRegexCapture('packages/python-kitestudio/pyproject.toml', /^version\s*=\s*"([^"]+)"/m, 'pyproject version'),
  expectedPep440
);
checkEq(
  'packages/python-kitestudio/kitestudio/__init__.py (PEP 440)',
  readRegexCapture('packages/python-kitestudio/kitestudio/__init__.py', /^__version__\s*=\s*"([^"]+)"/m, '__version__'),
  expectedPep440
);

// 4. CITATION.cff
checkEq(
  'CITATION.cff',
  readRegexCapture('CITATION.cff', /^version:\s*"?([^"\r\n]+)"?/m, 'CITATION.cff version')
);

// 5. Key runtime UI/Bridge fallback constants
checkEq(
  'packages/bridge/src/transports/wasmTransport.js (DEFAULT_WASM_APP_VERSION)',
  readRegexCapture(
    'packages/bridge/src/transports/wasmTransport.js',
    /const DEFAULT_WASM_APP_VERSION\s*=\s*'([^']+)'/,
    'DEFAULT_WASM_APP_VERSION'
  )
);
checkEq(
  'packages/bridge/src/bridge.js (app_version fallback)',
  readRegexCapture('packages/bridge/src/bridge.js', /app_version:\s*'([^']+)'/, 'bridge app_version')
);
checkEq(
  'packages/ui/src/panels/appUpdateModal.js (currentVersion default)',
  readRegexCapture(
    'packages/ui/src/panels/appUpdateModal.js',
    /let currentVersion\s*=\s*'([^']+)'/,
    'appUpdateModal currentVersion'
  )
);
checkEq(
  'packages/ui/src/methodsCitation.js (appVersion default)',
  readRegexCapture(
    'packages/ui/src/methodsCitation.js',
    /appVersion\s*=\s*'([^']+)'/,
    'methodsCitation appVersion'
  )
);
checkEq(
  'packages/ui/src/panels/bugReportModal.js (app_version fallback)',
  readRegexCapture(
    'packages/ui/src/panels/bugReportModal.js',
    /app_version:\s*'([^']+)'/,
    'bugReportModal app_version'
  )
);
checkEq(
  'packages/ui/src/workbench.js (appVer fallback)',
  readRegexCapture(
    'packages/ui/src/workbench.js',
    /currentVersion\s*\|\|\s*'([^']+)'/,
    'workbench appVer'
  )
);

if (failures.length > 0) {
  console.error(`[VERSION][FAIL] Found ${failures.length} version mismatch(es) against canonical '${canonical}' (PEP 440 '${expectedPep440}'):`);
  for (const f of failures) {
    console.error(`  - ${f}`);
  }
  process.exit(1);
}

console.log(
  `[VERSION][PASS] All 17 Rust/Tauri/npm/Python/CITATION/UI version declarations match canonical '${canonical}' (PEP 440 '${expectedPep440}'${expectedTag ? `, tag '${expectedTag}'` : ''}).`
);
