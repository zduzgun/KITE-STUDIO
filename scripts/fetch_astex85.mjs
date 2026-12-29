#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * Fetches the 85 public-domain RCSB PDB crystal structures defined in
 * `fixtures/bench_astex85/manifest.json` (Hartshorn et al., J. Med. Chem. 2007)
 * into a local benchmark cache directory (default: `/tmp/kite-astex85-cache`).
 *
 * Usage:
 *   node scripts/fetch_astex85.mjs [--out-dir /tmp/kite-astex85-cache] [--concurrency 8]
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const manifestPath = path.join(repoRoot, 'fixtures', 'bench_astex85', 'manifest.json');

let outDir = '/tmp/kite-astex85-cache';
let concurrency = 8;

const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i += 1) {
  if (argv[i] === '--out-dir' && argv[i + 1]) {
    outDir = path.resolve(argv[++i]);
  } else if (argv[i] === '--concurrency' && argv[i + 1]) {
    concurrency = Math.max(1, Math.min(16, Number(argv[++i]) || 8));
  }
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const complexes = Array.isArray(manifest.complexes) ? manifest.complexes : [];
if (complexes.length !== 85) {
  throw new Error(`Expected 85 Astex complexes in manifest, found ${complexes.length}`);
}

fs.mkdirSync(outDir, { recursive: true });

let nextIdx = 0;
let downloaded = 0;
let cached = 0;
const failures = [];

async function fetchOne(entry) {
  const pdbId = String(entry.complex_id).toUpperCase();
  const dest = path.join(outDir, `${pdbId}.pdb`);
  if (fs.existsSync(dest) && fs.statSync(dest).size > 1000) {
    cached += 1;
    return;
  }
  const url = `https://files.rcsb.org/download/${pdbId}.pdb`;
  let lastErr = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'KITE-Studio-Bench/0.4.0' },
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} for ${url}`);
      }
      const text = await res.text();
      if (!text.includes('ATOM  ')) {
        throw new Error(`Unexpected PDB payload for ${pdbId} (${text.length} bytes)`);
      }
      fs.writeFileSync(dest, text, 'utf8');
      downloaded += 1;
      return;
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 400 * attempt));
    }
  }
  failures.push({ pdbId, error: String(lastErr) });
}

async function worker() {
  while (nextIdx < complexes.length) {
    const idx = nextIdx++;
    await fetchOne(complexes[idx]);
  }
}

await Promise.all(Array.from({ length: concurrency }, () => worker()));

console.log(
  `Astex85 cache ready at ${outDir}: ${downloaded} downloaded, ${cached} cached, ${failures.length} failed (total ${complexes.length}).`
);
if (failures.length > 0) {
  console.error('Failures:', failures);
  process.exit(1);
}
