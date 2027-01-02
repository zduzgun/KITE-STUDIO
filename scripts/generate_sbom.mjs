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
const requireReleaseDigests = rawArgs.includes('--require-release-digests');
let releaseDigestsDir = null;
const positionalArgs = [];
for (let i = 0; i < rawArgs.length; i += 1) {
  const a = rawArgs[i];
  if (a === '--release-digests-dir' && rawArgs[i + 1]) {
    releaseDigestsDir = path.resolve(rawArgs[i + 1]);
    i += 1;
  } else if (a.startsWith('--release-digests-dir=')) {
    releaseDigestsDir = path.resolve(a.slice('--release-digests-dir='.length));
  } else if (!a.startsWith('--')) {
    positionalArgs.push(a);
  }
}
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
// When `--release-digests-dir <dir>` is supplied (GitHub Releases finalize job), distinct per-OS
// Vina + WASM digest manifests exported by each build runner are merged directly so macOS universal,
// Linux x64, and Windows x64 binaries each carry their own verified SHA-256 component.
const isWindowsHost = process.platform === 'win32';
const isMacHost = process.platform === 'darwin';
const isLinuxHost = process.platform === 'linux';

const foundArtifacts = [];
const missingArtifacts = [];
const ingestedFromManifests = new Set();

if (releaseDigestsDir) {
  if (!fs.existsSync(releaseDigestsDir) || !fs.statSync(releaseDigestsDir).isDirectory()) {
    console.error(`[SBOM][FAIL] Release digests directory not found: ${releaseDigestsDir}`);
    process.exit(1);
  }
  const collectJsonFiles = (dir) => {
    const out = [];
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) out.push(...collectJsonFiles(full));
      else if (ent.isFile() && ent.name.endsWith('.json')) out.push(full);
    }
    return out.sort();
  };
  for (const mf of collectJsonFiles(releaseDigestsDir)) {
    const rec = JSON.parse(fs.readFileSync(mf, 'utf8'));
    if (!rec?.name || !rec?.sha256 || !/^[0-9a-f]{64}$/i.test(String(rec.sha256))) {
      console.error(`[SBOM][FAIL] Invalid release digest manifest: ${mf}`);
      process.exit(1);
    }
    const sha = String(rec.sha256).toLowerCase();
    addComponent({
      type: 'file',
      name: String(rec.name),
      version: String(rec.version || rootPkg.version),
      license: String(rec.license || 'Apache-2.0'),
      purl: `pkg:generic/${rec.name}@${rec.version || rootPkg.version}`,
      sha256: sha,
    });
    foundArtifacts.push({
      name: String(rec.name),
      path: String(rec.relPath || path.basename(mf)),
      sha256: sha,
    });
    ingestedFromManifests.add(String(rec.name));
  }
}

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
    name: isMacHost ? 'autodock-vina-bundled-macos-universal' : 'autodock-vina-bundled-linux-x64',
    version: '1.2.7',
    license: 'Apache-2.0',
    relPaths: ['apps/shell-tauri/src-tauri/resources/bin/vina'],
    requiredOnHost: isMacHost || isLinuxHost,
    requiredInAllPlatforms: true,
  },
  {
    name: 'autodock-vina-bundled-windows-x64',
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

for (const art of artifactCandidates) {
  if (ingestedFromManifests.has(art.name)) continue;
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

if (requireReleaseDigests) {
  const requiredNames = [
    'autodock-vina-bundled-macos-universal',
    'autodock-vina-bundled-linux-x64',
    'autodock-vina-bundled-windows-x64',
    'kite-wasm-binary',
    'kite-blender-bridge-script',
  ];
  const presentNames = new Set(foundArtifacts.map((a) => a.name));
  const absent = requiredNames.filter((n) => !presentNames.has(n));
  if (absent.length > 0) {
    console.error(
      `[SBOM][FAIL] --require-release-digests missing required cross-platform artifact(s): ${absent.join(', ')}`
    );
    process.exit(1);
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
