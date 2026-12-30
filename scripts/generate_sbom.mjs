#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Generates a CycloneDX 1.5 JSON Software Bill of Materials (SBOM) covering ALL Rust Cargo
// workspaces (root + Tauri desktop shell), npm packages, and bundled binary artifacts with SHA-256 hashes.

import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const rawArgs = process.argv.slice(2);
const requireArtifacts = rawArgs.includes('--require-artifacts');
const requireAllPlatforms = rawArgs.includes('--require-all-platforms');
const positionalArgs = rawArgs.filter((a) => !a.startsWith('--'));
const outPath = positionalArgs[0]
  ? path.resolve(positionalArgs[0])
  : path.join(ROOT, 'sbom.cdx.json');

const rootPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const lock = JSON.parse(fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8'));

const components = [];
const seen = new Set();

function addComponent({ type = 'library', name, version, license, purl, sha256 = null }) {
  const key = purl || `${type}:${name}@${version}`;
  if (seen.has(key)) return;
  seen.add(key);
  const entry = {
    type,
    name,
    version: version || '0.0.0',
    purl,
  };
  if (license) {
    entry.licenses = [{ expression: String(license) }];
  }
  if (sha256) {
    entry.hashes = [{ alg: 'SHA-256', content: sha256 }];
  }
  components.push(entry);
}

function runCargoMetadataRequired(label, extraArgs = []) {
  for (const args of [
    ['metadata', '--format-version', '1', '--offline', ...extraArgs],
    ['metadata', '--format-version', '1', ...extraArgs],
  ]) {
    const res = spawnSync('cargo', args, {
      cwd: ROOT,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
    if (res.status === 0 && res.stdout) {
      return JSON.parse(res.stdout);
    }
  }
  console.error(`[SBOM][FAIL] cargo metadata failed for ${label}; refusing to emit incomplete SBOM.`);
  process.exit(1);
}

function ingestCargoMeta(meta) {
  for (const pkg of meta.packages || []) {
    addComponent({
      name: pkg.name,
      version: pkg.version,
      license: pkg.license || (pkg.license_file ? `FILE:${pkg.license_file}` : null),
      purl: `pkg:cargo/${pkg.name}@${pkg.version}`,
    });
  }
}

// 1. Root Rust workspace + Tauri desktop workspace (both REQUIRED)
ingestCargoMeta(runCargoMetadataRequired('root Cargo workspace'));
const tauriManifest = path.join(ROOT, 'apps', 'shell-tauri', 'src-tauri', 'Cargo.toml');
if (!fs.existsSync(tauriManifest)) {
  console.error(`[SBOM][FAIL] Missing Tauri Cargo.toml at ${tauriManifest}`);
  process.exit(1);
}
ingestCargoMeta(runCargoMetadataRequired('Tauri shell Cargo workspace', ['--manifest-path', tauriManifest]));

// 2. npm lockfile packages
for (const [pkgKey, meta] of Object.entries(lock.packages || {})) {
  if (!pkgKey || !meta || typeof meta !== 'object') continue;
  const name = meta.name || pkgKey.replace(/^node_modules\//, '');
  addComponent({
    name,
    version: meta.version || rootPkg.version,
    license: typeof meta.license === 'string' ? meta.license : null,
    purl: `pkg:npm/${encodeURIComponent(name)}@${meta.version || rootPkg.version}`,
  });
}

// 3. Staged bundled binary, WebAssembly, and resource-script artifacts with SHA-256 digests.
// Paths match `apps/shell-tauri/src-tauri/tauri.conf.json` (`resources/bin/`, `resources/scripts/`)
// and `scripts/build_web_app.mjs` (`services/web-app/public/wasm/kite_wasm.wasm`).
const isWindowsHost = process.platform === 'win32';
const artifactCandidates = [
  {
    name: 'kite-wasm-binary',
    version: rootPkg.version,
    license: 'Apache-2.0',
    relPaths: [
      'services/web-app/public/wasm/kite_wasm.wasm',
      'apps/shell-tauri/dist/wasm/kite_wasm.wasm',
      'packages/wasm-core/pkg/kite_wasm_bg.wasm',
    ],
    requiredOnHost: true,
    requiredInAllPlatforms: true,
  },
  {
    name: 'autodock-vina-bundled-unix',
    version: '1.2.7',
    license: 'Apache-2.0',
    relPaths: ['apps/shell-tauri/src-tauri/resources/bin/vina'],
    requiredOnHost: !isWindowsHost,
    requiredInAllPlatforms: true,
  },
  {
    name: 'autodock-vina-bundled-win',
    version: '1.2.7',
    license: 'Apache-2.0',
    relPaths: ['apps/shell-tauri/src-tauri/resources/bin/vina.exe'],
    requiredOnHost: isWindowsHost,
    requiredInAllPlatforms: true,
  },
  {
    name: 'kite-blender-bridge-script',
    version: rootPkg.version,
    license: 'Apache-2.0 OR MIT',
    relPaths: ['crates/kite-studio-core/scripts/kite_blender_bridge.py'],
    requiredOnHost: true,
    requiredInAllPlatforms: true,
    alwaysRequired: true,
  },
];

const foundArtifacts = [];
const missingArtifacts = [];
for (const art of artifactCandidates) {
  let matchedRel = null;
  let matchedAbs = null;
  for (const rel of art.relPaths) {
    const abs = path.join(ROOT, rel);
    if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
      matchedRel = rel;
      matchedAbs = abs;
      break;
    }
  }
  if (matchedAbs) {
    const sha256 = crypto.createHash('sha256').update(fs.readFileSync(matchedAbs)).digest('hex');
    addComponent({
      type: 'file',
      name: art.name,
      version: art.version,
      license: art.license,
      purl: `pkg:generic/${art.name}@${art.version}`,
      sha256,
    });
    foundArtifacts.push({ name: art.name, path: matchedRel, sha256 });
  } else {
    missingArtifacts.push({ name: art.name, expectedPaths: art.relPaths });
    const mustExist =
      art.alwaysRequired ||
      (requireAllPlatforms && art.requiredInAllPlatforms) ||
      (requireArtifacts && art.requiredOnHost);
    if (mustExist) {
      console.error(
        `[SBOM][FAIL] Required bundled artifact '${art.name}' missing (checked: ${art.relPaths.join(', ')}).`
      );
      process.exit(1);
    }
  }
}

components.sort((a, b) => (a.purl || a.name).localeCompare(b.purl || b.name));

const bom = {
  bomFormat: 'CycloneDX',
  specVersion: '1.5',
  version: 1,
  metadata: {
    timestamp: new Date().toISOString(),
    component: {
      type: 'application',
      name: 'kite-studio',
      version: rootPkg.version,
      licenses: [{ expression: 'Apache-2.0' }],
    },
    properties: [
      { name: 'kite:bundled-artifacts-hashed', value: String(foundArtifacts.length) },
      { name: 'kite:bundled-artifacts-missing', value: String(missingArtifacts.length) },
      ...foundArtifacts.map((a) => ({
        name: `kite:artifact:${a.name}`,
        value: `${a.path} (sha256:${a.sha256})`,
      })),
    ],
  },
  components,
};

fs.writeFileSync(outPath, JSON.stringify(bom, null, 2) + '\n', 'utf8');
console.log(
  `[SBOM] Wrote CycloneDX 1.5 SBOM (${components.length} components: Cargo root + Tauri + npm + ${foundArtifacts.length} bundled file artifact(s), missing=${missingArtifacts.length}) -> ${outPath}`
);
