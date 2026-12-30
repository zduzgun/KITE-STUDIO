// SPDX-License-Identifier: Apache-2.0
// Reads full source text of modularized workbench / shell-tauri controllers for static invariant tests.

import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..', '..', '..');

function readDirJs(dir) {
  if (!fs.existsSync(dir)) return '';
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.js'))
    .sort()
    .map((f) => fs.readFileSync(path.join(dir, f), 'utf8'))
    .join('\n');
}

export function readWorkbenchAllSources() {
  const wbPath = path.join(ROOT, 'packages', 'ui', 'src', 'workbench.js');
  const ctrlDir = path.join(ROOT, 'packages', 'ui', 'src', 'controllers');
  return fs.readFileSync(wbPath, 'utf8') + '\n' + readDirJs(ctrlDir);
}

export function readShellMainAllSources() {
  const mainPath = path.join(ROOT, 'apps', 'shell-tauri', 'src', 'main.js');
  const ctrlDir = path.join(ROOT, 'apps', 'shell-tauri', 'src', 'controllers');
  return fs.readFileSync(mainPath, 'utf8') + '\n' + readDirJs(ctrlDir);
}
