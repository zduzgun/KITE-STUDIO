#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Generates a CycloneDX 1.5 JSON Software Bill of Materials (SBOM) covering all Rust (Cargo)
// and JavaScript (npm) packages in KITE Studio.

import { spawnSync } from 'node:child_process';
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

function addComponent({ type = 'library', name, version, license, purl }) {
  const key = purl || `${name}@${version}`;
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
  components.push(entry);
}

// 1. Cargo workspace packages
const cargoRes = spawnSync('cargo', ['metadata', '--format-version', '1', '--offline'], {
  cwd: ROOT,
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
});
if (cargoRes.status === 0) {
  const meta = JSON.parse(cargoRes.stdout);
  for (const pkg of meta.packages || []) {
    addComponent({
      name: pkg.name,
      version: pkg.version,
      license: pkg.license || (pkg.license_file ? `FILE:${pkg.license_file}` : null),
      purl: `pkg:cargo/${pkg.name}@${pkg.version}`,
    });
  }
}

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
console.log(`[SBOM] Wrote CycloneDX 1.5 SBOM (${components.length} components) -> ${outPath}`);
