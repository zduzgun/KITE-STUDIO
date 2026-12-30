import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');

const ALLOW_DISJUNCT_TERMS = new Set([
  'apache-2.0',
  'mit',
  'bsd-2-clause',
  'bsd-3-clause',
  'bsd-1-clause',
  'isc',
  'zlib',
  'cc0-1.0',
  'mpl-2.0',
  'unicode-3.0',
  'unicode-dfs-2016',
  'bsl-1.0',
  'unlicense',
  'blueoak-1.0.0',
  'cdla-permissive-2.0',
  '0bsd',
  'python-2.0',
  'cc-by-4.0',
  'artistic-2.0',
  'bzip2-1.0.6',
  'wtfpl',
  'mit-0',
  'openssl',
]);

const ALLOW_SPDX_EXCEPTIONS = new Set([
  'llvm-exception',
  'unicode-dfs-2016',
]);

// Explicitly reviewed non-SPDX license_file entries pinned by SHA-256 of the actual license file.
// Empty by default so unreviewed `FILE:` entries (including `FILE:LICENSE` or `FILE:GPL-3.0`) ALWAYS fail closed.
const REVIEWED_LICENSE_FILE_SHA256 = new Map();

const COPYLEFT_RE = /^(?:A?GPL|LGPL|EUPL|SSPL|BUSL|OSL|CC-BY-NC|CC-BY-SA)(?:-[0-9.+]+)?(?:-or-later|-only)?$/i;

function tokenizeSpdx(expr) {
  const tokens = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (ch === '(' || ch === ')') {
      tokens.push(ch);
      i += 1;
      continue;
    }
    let j = i;
    while (j < expr.length && !/[\s()]/.test(expr[j])) j += 1;
    tokens.push(expr.slice(i, j));
    i = j;
  }
  return tokens;
}

/**
 * Strict recursive-descent SPDX expression evaluator (`OR`, `AND`, `WITH`, parentheses).
 * Requires complete token consumption, balanced parentheses, recognized OSI-permissive
 * identifiers (`ALLOW_DISJUNCT_TERMS`), and reviewed exceptions (`ALLOW_SPDX_EXCEPTIONS`).
 * Rejects malformed syntax, unknown licenses, copyleft terms (`GPL`/`LGPL`/`AGPL`/`EUPL`/`SSPL`/
 * `BUSL`/`OSL`), and unreviewed exceptions.
 */
export function isPermissiveSatisfiable(licenseExpr) {
  if (!licenseExpr || typeof licenseExpr !== 'string') return false;
  const trimmed = licenseExpr.trim();
  if (!trimmed) return false;
  const normalized = trimmed.replace(/\s*\/\s*/g, ' OR ');
  const tokens = tokenizeSpdx(normalized);
  if (tokens.length === 0) return false;
  let pos = 0;
  let syntaxError = false;

  function parseOr() {
    let val = parseAnd();
    while (!syntaxError && pos < tokens.length && tokens[pos].toUpperCase() === 'OR') {
      pos += 1;
      const rhs = parseAnd();
      val = val || rhs;
    }
    return val;
  }

  function parseAnd() {
    let val = parsePrimary();
    while (!syntaxError && pos < tokens.length && tokens[pos].toUpperCase() === 'AND') {
      pos += 1;
      const rhs = parsePrimary();
      val = val && rhs;
    }
    return val;
  }

  function parsePrimary() {
    if (pos >= tokens.length) {
      syntaxError = true;
      return false;
    }
    const tok = tokens[pos];
    if (tok === '(') {
      pos += 1;
      const inner = parseOr();
      if (pos >= tokens.length || tokens[pos] !== ')') {
        syntaxError = true;
        return false;
      }
      pos += 1;
      return inner;
    }
    if (tok === ')' || /^(?:AND|OR|WITH)$/i.test(tok)) {
      syntaxError = true;
      return false;
    }
    const id = tokens[pos++];
    // Consume optional `WITH <reviewed-exception>`
    if (pos < tokens.length && tokens[pos].toUpperCase() === 'WITH') {
      pos += 1;
      if (pos >= tokens.length || tokens[pos] === '(' || tokens[pos] === ')') {
        syntaxError = true;
        return false;
      }
      const exc = tokens[pos++].toLowerCase();
      if (!ALLOW_SPDX_EXCEPTIONS.has(exc)) {
        return false;
      }
    }
    if (COPYLEFT_RE.test(id)) return false;
    if (id.startsWith('FILE:')) return false;
    return ALLOW_DISJUNCT_TERMS.has(id.toLowerCase());
  }

  const ok = parseOr();
  if (syntaxError || pos !== tokens.length) return false;
  return ok;
}

export function isNonPermissiveLicense(licenseExpr) {
  if (!licenseExpr || typeof licenseExpr !== 'string') return true;
  const trimmed = licenseExpr.trim();
  if (!trimmed) return true;
  return !isPermissiveSatisfiable(trimmed);
}

// Backwards-compatible alias kept for callers importing `isCopyleftOnly`.
export function isCopyleftOnly(licenseExpr) {
  if (!licenseExpr || typeof licenseExpr !== 'string') return false;
  const trimmed = licenseExpr.trim();
  if (!trimmed) return false;
  return !isPermissiveSatisfiable(trimmed);
}

function isReviewedLicenseFile(pkg) {
  if (!pkg?.license_file || !pkg?.manifest_path) return false;
  const key = `${pkg.name}@${pkg.version}:${pkg.license_file}`;
  const expectedSha = REVIEWED_LICENSE_FILE_SHA256.get(key);
  if (!expectedSha) return false;
  const filePath = path.resolve(path.dirname(pkg.manifest_path), pkg.license_file);
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) return false;
  const actualSha = crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
  return actualSha === expectedSha;
}

function runCargoMetadata(extraArgs = []) {
  // Always request complete multi-target dependency metadata (never silently narrow via `--filter-platform`).
  const offlineRes = spawnSync('cargo', ['metadata', '--format-version', '1', '--offline', ...extraArgs], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (offlineRes.status === 0 && offlineRes.stdout) {
    return { data: JSON.parse(offlineRes.stdout), mode: 'offline-all-targets' };
  }
  const onlineRes = spawnSync('cargo', ['metadata', '--format-version', '1', ...extraArgs], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (onlineRes.status === 0 && onlineRes.stdout) {
    return { data: JSON.parse(onlineRes.stdout), mode: 'online-all-targets' };
  }
  throw new Error(
    `cargo metadata failed for complete all-target dependency resolution (${extraArgs.join(' ')}):\n${offlineRes.stderr || ''}\n${onlineRes.stderr || ''}`
  );
}

function auditCargo(label, extraArgs = []) {
  const { data, mode } = runCargoMetadata(extraArgs);
  const nonPermissiveViolations = [];
  const missingLicenses = [];

  for (const pkg of data.packages || []) {
    const lic = pkg.license || (pkg.license_file ? `FILE:${pkg.license_file}` : '');
    if (!lic) {
      missingLicenses.push(`${pkg.name}@${pkg.version}`);
      continue;
    }
    if (!pkg.license && pkg.license_file && isReviewedLicenseFile(pkg)) {
      continue;
    }
    if (isNonPermissiveLicense(lic)) {
      nonPermissiveViolations.push({ name: `${pkg.name}@${pkg.version}`, license: lic });
    }
  }

  console.log(
    `[Cargo: ${label}] packages=${(data.packages || []).length}, mode=${mode}, nonPermissive=${nonPermissiveViolations.length}, missing=${missingLicenses.length}`
  );
  if (nonPermissiveViolations.length > 0) {
    console.error('  Non-permissive / unreviewed license violations:', nonPermissiveViolations);
  }
  if (missingLicenses.length > 0) {
    console.error('  Missing licenses:', missingLicenses);
  }
  return { gplViolations: nonPermissiveViolations, missingLicenses };
}

function auditNpm() {
  const lockPath = path.join(ROOT, 'package-lock.json');
  const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
  const entries = Object.entries(lock.packages || {});
  const gplViolations = [];
  const missingLicenses = [];
  let checked = 0;

  for (const [pkgKey, meta] of entries) {
    if (!meta || typeof meta !== 'object') continue;
    let lic = meta.license;
    if (!lic && meta.link && meta.resolved) {
      const targetPkgJson = path.join(ROOT, meta.resolved, 'package.json');
      if (fs.existsSync(targetPkgJson)) {
        lic = JSON.parse(fs.readFileSync(targetPkgJson, 'utf8')).license;
      }
    }
    if (pkgKey === '' && !lic) {
      lic = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).license;
    }
    checked += 1;
    const label = pkgKey || '<root>';
    if (!lic) {
      missingLicenses.push(label);
      continue;
    }
    const licStr = typeof lic === 'string' ? lic : JSON.stringify(lic);
    if (isCopyleftOnly(licStr)) {
      gplViolations.push({ name: `${label}@${meta.version || 'workspace'}`, license: licStr });
    }
  }

  console.log(
    `[npm: package-lock.json] packages=${checked}, nonPermissive=${gplViolations.length}, missing=${missingLicenses.length}`
  );
  if (gplViolations.length > 0) {
    console.error('  Non-permissive / unreviewed license violations:', gplViolations);
  }
  if (missingLicenses.length > 0) {
    console.error('  Missing licenses:', missingLicenses);
  }
  return { gplViolations, missingLicenses };
}

function walkFiles(dir, exts, skipDirs = new Set(['node_modules', 'dist', 'target', 'test', 'fixtures'])) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!skipDirs.has(entry.name)) {
        results.push(...walkFiles(path.join(dir, entry.name), exts, skipDirs));
      }
    } else if (entry.isFile() && exts.some((ext) => entry.name.endsWith(ext))) {
      results.push(path.join(dir, entry.name));
    }
  }
  return results;
}

function auditBlenderBridgeCompliance() {
  const violations = [];
  const bridgeRel = 'crates/kite-studio-core/scripts/kite_blender_bridge.py';
  const bridgeAbs = path.join(ROOT, bridgeRel);

  if (!fs.existsSync(bridgeAbs)) {
    violations.push(`Missing Blender bridge script: ${bridgeRel}`);
  } else {
    const bridgeSrc = fs.readFileSync(bridgeAbs, 'utf8');
    if (!bridgeSrc.startsWith('# SPDX-License-Identifier: Apache-2.0 OR MIT')) {
      violations.push(`${bridgeRel} must start with '# SPDX-License-Identifier: Apache-2.0 OR MIT'`);
    }
    const pyCheck = spawnSync(
      'python',
      [
        '-c',
        `import ast, sys
tree = ast.parse(open(sys.argv[1], encoding="utf-8").read())
bad = []
for node in ast.walk(tree):
    if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in ("exec","eval","compile","__import__"):
        bad.append(f"call:{node.func.id}:{node.lineno}")
    elif isinstance(node, ast.Import) and any(a.name == "importlib" or a.name.startswith("importlib.") for a in node.names):
        bad.append(f"import:importlib:{node.lineno}")
    elif isinstance(node, ast.ImportFrom) and (node.module or "").startswith("importlib"):
        bad.append(f"from:importlib:{node.lineno}")
if bad:
    print(",".join(bad))
    sys.exit(2)`,
        bridgeAbs,
      ],
      { cwd: ROOT, encoding: 'utf8' }
    );
    if (pyCheck.status === 2) {
      violations.push(`Forbidden R4 dynamic evaluation in ${bridgeRel}: ${pyCheck.stdout.trim()}`);
    } else if (pyCheck.status !== 0) {
      const noDoc = bridgeSrc
        .replace(/"""[\s\S]*?"""/g, '')
        .replace(/'''[\s\S]*?'''/g, '')
        .replace(/#.*$/gm, '');
      if (/\b(?:exec|eval|compile|__import__)\s*\(/.test(noDoc) || /\bimportlib\b/.test(noDoc)) {
        violations.push(`Forbidden R4 dynamic evaluation pattern detected in ${bridgeRel}`);
      }
    }
  }

  const tauriConfPath = path.join(ROOT, 'apps/shell-tauri/src-tauri/tauri.conf.json');
  const tauriConf = JSON.parse(fs.readFileSync(tauriConfPath, 'utf8'));
  const resMap = tauriConf?.bundle?.resources || {};
  const expectedSourceKey = '../../../crates/kite-studio-core/scripts/kite_blender_bridge.py';
  if (resMap[expectedSourceKey] !== 'resources/scripts/kite_blender_bridge.py') {
    violations.push(
      `tauri.conf.json bundle.resources must map ${expectedSourceKey} -> resources/scripts/kite_blender_bridge.py`
    );
  }

  const resRoot = path.join(ROOT, 'apps/shell-tauri/src-tauri/resources');
  if (fs.existsSync(resRoot)) {
    const stack = [resRoot];
    while (stack.length > 0) {
      const cur = stack.pop();
      for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
        const lower = entry.name.toLowerCase();
        const full = path.join(cur, entry.name);
        if (lower.startsWith('blender') || lower.startsWith('bpy') || lower.startsWith('cycles')) {
          violations.push(`Forbidden bundled Blender/bpy/Cycles artifact in desktop resources: ${full}`);
        }
        if (entry.isDirectory()) stack.push(full);
      }
    }
  }

  const codeFiles = [
    ...walkFiles(path.join(ROOT, 'crates'), ['.rs', '.py']),
    ...walkFiles(path.join(ROOT, 'packages'), ['.js', '.mjs']),
    ...walkFiles(path.join(ROOT, 'apps'), ['.rs', '.js', '.mjs']),
  ];
  for (const file of codeFiles) {
    const rel = path.relative(ROOT, file).replace(/\\/g, '/');
    if (rel === bridgeRel) continue;
    const raw = fs.readFileSync(file, 'utf8');
    const codeLines = raw
      .split(/\r?\n/)
      .filter((ln) => {
        const t = ln.trim();
        return !(t.startsWith('//') || t.startsWith('#'));
      })
      .join('\n');
    if (/\bimport\s+bpy\b|\bfrom\s+bpy\s+import\b|--python-expr/.test(codeLines)) {
      violations.push(`Forbidden host-side bpy / --python-expr reference in ${rel}`);
    }
  }

  console.log(
    `[Blender R1-R7 & Bundle Boundary] checked=${codeFiles.length + 1} files, violations=${violations.length}`
  );
  if (violations.length > 0) {
    console.error('  Blender bridge compliance violations:', violations);
  }
  return violations;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  const wsRes = auditCargo('workspace');
  const tauriRes = auditCargo('shell-tauri', ['--manifest-path', 'apps/shell-tauri/src-tauri/Cargo.toml']);
  const npmRes = auditNpm();
  const blenderViolations = auditBlenderBridgeCompliance();

  const totalGpl = wsRes.gplViolations.length + tauriRes.gplViolations.length + npmRes.gplViolations.length;
  const totalMissing = wsRes.missingLicenses.length + tauriRes.missingLicenses.length + npmRes.missingLicenses.length;

  if (totalGpl > 0 || totalMissing > 0 || blenderViolations.length > 0) {
    console.error(
      `\n[FAIL] Permissive-only SPDX & Blender boundary audit failed (nonPermissive=${totalGpl}, missing=${totalMissing}, blenderViolations=${blenderViolations.length}).`
    );
    process.exit(1);
  }

  console.log(
    '\n[PASS] Strict permissive-only SPDX (zero-GPL, no unreviewed FILE:/unknown licenses) and Blender R1-R7 boundary audit passed across Cargo workspace, Tauri desktop, npm, and bridge script.'
  );
}
