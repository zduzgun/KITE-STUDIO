#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Builds the 100% client-side Rust WASM KITE Studio Web Application into services/web-app/public.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, 'services', 'web-app', 'public');
const cargoTargetDir = process.env.CARGO_TARGET_DIR || path.join(rootDir, 'target');

function run(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, {
    cwd: opts.cwd || rootDir,
    env: { ...process.env, ...(opts.env || {}) },
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (res.status !== 0) {
    throw new Error(`Command failed (${res.status}): ${cmd} ${args.join(' ')}`);
  }
}

console.log('[build:web] 1/3 Compiling crates/kite-wasm (wasm32-unknown-unknown --release)...');
run('cargo', ['build', '-p', 'kite-wasm', '--target', 'wasm32-unknown-unknown', '--release']);

const wasmSrc = path.join(cargoTargetDir, 'wasm32-unknown-unknown', 'release', 'kite_wasm.wasm');
if (!fs.existsSync(wasmSrc)) {
  throw new Error(`Expected compiled WASM binary at ${wasmSrc}`);
}

console.log('[build:web] 2/3 Building Vite Web App bundle (VITE_KITE_WEB_WASM=1)...');
fs.mkdirSync(outDir, { recursive: true });
run('npm', ['--workspace=@kite-studio/shell-tauri', 'run', 'build'], {
  env: {
    VITE_KITE_WEB_WASM: '1',
    VITE_OUT_DIR: outDir,
  },
});

console.log('[build:web] 3/3 Staging kite_wasm.wasm & Cloudflare _headers...');
const wasmDestDir = path.join(outDir, 'wasm');
fs.mkdirSync(wasmDestDir, { recursive: true });
const wasmDest = path.join(wasmDestDir, 'kite_wasm.wasm');
fs.copyFileSync(wasmSrc, wasmDest);

const headersContent = `/wasm/*.wasm
  Content-Type: application/wasm
  Cache-Control: public, max-age=0, must-revalidate

/weights/*
  Cache-Control: public, max-age=86400

/assets/*
  Cache-Control: public, max-age=31536000, immutable

/index.html
  Cache-Control: public, max-age=0, must-revalidate

/sw.js
  Cache-Control: public, max-age=0, must-revalidate

/manifest.webmanifest
  Content-Type: application/manifest+json
  Cache-Control: public, max-age=0, must-revalidate
`;
fs.writeFileSync(path.join(outDir, '_headers'), headersContent, 'utf8');

const wasmSizeMb = (fs.statSync(wasmDest).size / (1024 * 1024)).toFixed(2);
console.log(`[build:web] Done! Output: ${outDir} (kite_wasm.wasm: ${wasmSizeMb} MB)`);
