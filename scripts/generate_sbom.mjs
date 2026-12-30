#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Generates a CycloneDX 1.5 JSON Software Bill of Materials (SBOM) covering ALL Rust Cargo
// workspaces (root + Tauri desktop shell), npm packages, and bundled binary artifacts with SHA-256 hashes.

import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const outPath = process.argv[2]
  ? path.resolve(process.argv[2])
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

// 3. Bundled binary & WebAssembly artifacts with SHA-256 digests when present
const artifactCandidates = [
  {
    name: 'kite-wasm-binary',
    version: rootPkg.version,
    license: 'Apache-2.0',
    relPath: 'packages/wasm-core/pkg/kite_wasm_bg.wasm',
  },
  {
    name: 'autodock-vina-bundled',
    version: '1.2.7',
    license: 'Apache-2.0',
    relPath: 'apps/shell-tauri/src-tauri/binaries/vina-aarch64-apple-darwin',
  },
  {
    name: 'autodock-vina-bundled-win',
    version: '1.2.7',
    license: 'Apache-2.0',
    relPath: 'apps/shell-tauri/src-tauri/binaries/vina-x86_64-pc-windows-msvc.exe',
  },
];
for (const art of artifactCandidates) {
  const abs = path.join(ROOT, art.relPath);
  if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
    const sha256 = crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex');
    addComponent({
      type: 'file',
      name: art.name,
      version: art.version,
      license: art.license,
      purl: `pkg:generic/${art.name}@${art.version}`,
      sha256,
    });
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
  },
  components,
};

fs.writeFileSync(outPath, JSON.stringify(bom, null, 2) + '\n', 'utf8');
console.log(`[SBOM] Wrote CycloneDX 1.5 SBOM (${components.length} components: Cargo root + Tauri + npm + artifacts) -> ${outPath}`);
