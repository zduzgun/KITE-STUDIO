#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Writes a single cross-platform SHA-256 digest manifest JSON for release SBOM assembly.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const [name, version, license, relPath, outPath] = process.argv.slice(2);
if (!name || !version || !license || !relPath || !outPath) {
  console.error('Usage: node scripts/write_release_digest.mjs <name> <version> <license> <relPath> <outPath>');
  process.exit(1);
}

const ROOT = path.resolve(import.meta.dirname, '..');
const absIn = path.resolve(ROOT, relPath);
if (!fs.existsSync(absIn) || !fs.statSync(absIn).isFile()) {
  console.error(`[DIGEST][FAIL] Artifact file not found: ${absIn}`);
  process.exit(1);
}

const sha256 = crypto.createHash('sha256').update(fs.readFileSync(absIn)).digest('hex');
const absOut = path.resolve(ROOT, outPath);
fs.mkdirSync(path.dirname(absOut), { recursive: true });
fs.writeFileSync(
  absOut,
  JSON.stringify({ name, version, license, relPath, sha256 }, null, 2) + '\n',
  'utf8'
);
console.log(`[DIGEST] ${name}@${version} -> sha256:${sha256} (${absOut})`);
