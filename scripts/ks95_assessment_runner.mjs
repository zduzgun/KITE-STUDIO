// SPDX-License-Identifier: Apache-2.0
// KS-95 / KS-96 / KS-97 Canonical Studio Assessment Runner (uses ./studio_probe_contract.mjs).
// Runs all 21 Codex single-variable assessment rows + 7 extended KS-95 checks (28 rows total)
// on real captured { positive, cleared, restored } Studio probe snapshots and enforces 0 false-PASS.
//
// Single unambiguous CLI contract (KS-97):
//   node scripts/ks95_assessment_runner.mjs <positive.json> <cleared.json> <restored.json> <out.json> <expectAtoms> <expectLigandId>
//
// Rejects missing, extra, non-integer atom count, non-.json/numeric output path, input-overwrite
// output path, or blank ligand ID BEFORE writing any file (exit code 2).
// Passes expectLigandId explicitly into the canonical verifier so a mismatched expected ligand ID
// fails the positive baseline control (exit code 1).

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateStudioProbeSequence } from './studio_probe_contract.mjs';

export const CLI_USAGE =
  'Usage: node ks95_assessment_runner.mjs <positive.json> <cleared.json> <restored.json> <out.json> <expectAtoms> <expectLigandId>';

/**
 * Determines whether two paths refer to the exact same file on the active filesystem.
 * Never blindly lowercases paths across platforms (preserving case-sensitive Linux/folder semantics):
 *   1. Exact resolved path match.
 *   2. Real OS filesystem identity via statSync({ bigint: true }) (dev + non-zero ino),
 *      which catches Windows/macOS case-insensitive aliases, hard links, symlinks, junctions,
 *      and 8.3 short paths while keeping distinct files separate on case-sensitive filesystems.
 *   3. Canonical native realpath comparison (realpathSync.native) when both paths exist on disk
 *      (handles filesystems that report synthetic ino=0 while still querying OS canonical casing).
 */
export function pathsReferToSameFile(inputPath, outputPath) {
  const resolvedIn = resolve(inputPath);
  const resolvedOut = resolve(outputPath);
  if (resolvedIn === resolvedOut) {
    return { same: true, reason: 'exact_resolved_path' };
  }

  let inStat = null;
  try {
    inStat = statSync(resolvedIn, { bigint: true });
  } catch {
    return { same: false, reason: 'input_stat_unavailable' };
  }

  let outStat = null;
  try {
    outStat = statSync(resolvedOut, { bigint: true });
  } catch {
    // Target does not exist on this filesystem (including different case on a case-sensitive FS)
    return { same: false, reason: 'output_not_existing' };
  }

  if (inStat.ino !== 0n && outStat.ino !== 0n && inStat.dev === outStat.dev && inStat.ino === outStat.ino) {
    return {
      same: true,
      reason: 'same_filesystem_file_id',
      dev: inStat.dev.toString(),
      ino: inStat.ino.toString(),
    };
  }

  try {
    const realIn = realpathSync.native(resolvedIn);
    const realOut = realpathSync.native(resolvedOut);
    if (realIn === realOut) {
      return { same: true, reason: 'same_native_realpath', realPath: realIn };
    }
  } catch {
    // Fall through if realpath is unsupported on a virtual FS
  }

  return { same: false, reason: 'distinct_files' };
}

export function parseAssessmentCliArgs(argv) {
  if (!Array.isArray(argv) || argv.length !== 6) {
    return {
      ok: false,
      error: `Expected exactly 6 arguments (<positive.json> <cleared.json> <restored.json> <out.json> <expectAtoms> <expectLigandId>), got ${Array.isArray(argv) ? argv.length : 0}.\n${CLI_USAGE}`,
    };
  }
  const [posPath, clrPath, rstPath, outPath, atomsRaw, ligandRaw] = argv;

  for (const [label, p] of [
    ['positive.json', posPath],
    ['cleared.json', clrPath],
    ['restored.json', rstPath],
  ]) {
    if (typeof p !== 'string' || !p.trim()) {
      return { ok: false, error: `Invalid ${label} path: empty.\n${CLI_USAGE}` };
    }
    if (!existsSync(p)) {
      return { ok: false, error: `Input ${label} does not exist: ${p}\n${CLI_USAGE}` };
    }
    let st;
    try {
      st = statSync(p);
    } catch (err) {
      return { ok: false, error: `Input ${label} is unreadable (${p}): ${String(err?.message || err)}\n${CLI_USAGE}` };
    }
    if (!st.isFile()) {
      return { ok: false, error: `Input ${label} is not a regular file: ${p}\n${CLI_USAGE}` };
    }
  }

  if (typeof outPath !== 'string' || !outPath.trim()) {
    return { ok: false, error: `Invalid <out.json> path: empty.\n${CLI_USAGE}` };
  }
  if (/^\d+$/.test(outPath.trim())) {
    return {
      ok: false,
      error: `Invalid <out.json> path "${outPath}": looks like an atom count instead of a .json output file path.\n${CLI_USAGE}`,
    };
  }
  if (!outPath.trim().toLowerCase().endsWith('.json')) {
    return {
      ok: false,
      error: `Invalid <out.json> path "${outPath}": output file path must end with .json.\n${CLI_USAGE}`,
    };
  }

  try {
    const outStat = statSync(resolve(outPath));
    if (outStat.isDirectory()) {
      return {
        ok: false,
        error: `Invalid <out.json> path "${outPath}": path is an existing directory.\n${CLI_USAGE}`,
      };
    }
  } catch {
    // Non-existent output target is normal
  }

  for (const [label, inPath] of [
    ['positive.json', posPath],
    ['cleared.json', clrPath],
    ['restored.json', rstPath],
  ]) {
    const sameCheck = pathsReferToSameFile(inPath, outPath);
    if (sameCheck.same) {
      return {
        ok: false,
        error: `Refusing to overwrite input ${label} (${inPath}) with <out.json> (${outPath}) [${sameCheck.reason}].\n${CLI_USAGE}`,
      };
    }
  }

  if (typeof atomsRaw !== 'string' || !/^[1-9]\d*$/.test(atomsRaw.trim())) {
    return {
      ok: false,
      error: `Invalid <expectAtoms> "${String(atomsRaw)}": must be a positive integer (e.g. 13 or 37).\n${CLI_USAGE}`,
    };
  }
  const expectPositiveAtoms = Number(atomsRaw.trim());
  if (!Number.isSafeInteger(expectPositiveAtoms) || expectPositiveAtoms <= 0) {
    return {
      ok: false,
      error: `Invalid <expectAtoms> "${atomsRaw}": not a safe positive integer.\n${CLI_USAGE}`,
    };
  }

  if (typeof ligandRaw !== 'string' || !ligandRaw.trim()) {
    return {
      ok: false,
      error: `Invalid <expectLigandId>: must be a non-empty ligand ID string (e.g. 5S8I_2LY_A_1501).\n${CLI_USAGE}`,
    };
  }
  const expectLigandId = ligandRaw.trim();
  if (expectLigandId.toLowerCase().endsWith('.json')) {
    return {
      ok: false,
      error: `Invalid <expectLigandId> "${expectLigandId}": looks like a file path rather than a ligand ID.\n${CLI_USAGE}`,
    };
  }

  return {
    ok: true,
    posPath,
    clrPath,
    rstPath,
    outPath,
    expectPositiveAtoms,
    expectLigandId,
  };
}

export function runKs95AssessmentOnSnapshots({ positive, cleared, restored, expectPositiveAtoms, expectLigandId }) {
  const contractBytes = readFileSync(new URL('./studio_probe_contract.mjs', import.meta.url));
  const contractSha256 = createHash('sha256').update(contractBytes).digest('hex');

  const orig = {
    positive,
    cleared,
    restored,
    expectPositiveAtoms: expectPositiveAtoms !== undefined ? expectPositiveAtoms : (positive?.engine?.bundle?.activePoseAtomsLen ?? null),
    expectLigandId: expectLigandId !== undefined ? expectLigandId : (positive?.engine?.activeLigandId ?? null),
  };

  const atoms = orig.expectPositiveAtoms;
  const wrongAtoms = atoms === 37 ? 13 : 37;
  const wrongCoords = atoms === 37 ? 39 : 111;

  const rows = [];
  const runRow = (name, field, after, expected = 'FAIL', mutateCustom = null) => {
    const sample = structuredClone(orig);
    let before = null;
    if (mutateCustom) {
      before = mutateCustom(sample);
    } else if (field) {
      let ptr = sample;
      const parts = field.split('.');
      for (const p of parts.slice(0, -1)) ptr = ptr[p];
      const key = parts.at(-1);
      before = Object.prototype.hasOwnProperty.call(ptr, key) ? ptr[key] : '<missing>';
      ptr[key] = after;
    }
    const res = evaluateStudioProbeSequence(sample);
    rows.push({
      name,
      field,
      before,
      after,
      expected,
      status: res.status,
      stage: res.stage,
      blockedPaths: res.blockedPaths,
      failures: res.failures,
      correct: res.status === expected,
      falsePass: expected !== 'PASS' && res.status === 'PASS',
    });
  };

  // Exact 21 rows matching Codex tur1889c5/boundary/assessment.mjs
  runRow('01_baseline_clean', '', null, 'PASS');
  runRow('02_positive_blocked', 'positive.status', 'BLOCKED', 'BLOCKED');
  runRow('03_cleared_blocked', 'cleared.status', 'BLOCKED', 'BLOCKED');
  runRow('04_restored_blocked', 'restored.status', 'BLOCKED', 'BLOCKED');
  runRow('05_cleared_stale_coords', 'cleared.engine.activeCenteredCoordsLen', 39, 'FAIL');
  runRow('06_cleared_stale_atoms', 'cleared.engine.bundle.activePoseAtomsLen', 13, 'FAIL');
  runRow('07_cleared_visible_mesh', 'cleared.engine.ligandVisibleMeshCount', 1, 'FAIL');
  runRow('08_cleared_hbond_count', 'cleared.engine.bundle.hbondCount', 4, 'FAIL');
  runRow('09_cleared_hasHbondGeo', 'cleared.engine.bundle.hasHbondGeo', true, 'FAIL');
  runRow('10_cleared_hbondFromPose', 'cleared.engine.bundle.hbondFromPose', true, 'FAIL');
  runRow('11_cleared_pocketMeshCount', 'cleared.engine.pocketMeshCount', 7, 'FAIL');
  runRow('12_positive_workContextPoseId_mismatch', 'positive.app.workContextPoseId', 24, 'FAIL');
  runRow('13_positive_coords_mismatch', 'positive.engine.activeCenteredCoordsLen', wrongCoords, 'FAIL');
  runRow('14_restored_workContextPoseId_null', 'restored.app.workContextPoseId', null, 'FAIL');
  runRow('15_restored_workContextPoseId_mismatch', 'restored.app.workContextPoseId', 45, 'FAIL');
  runRow('16_restored_poseInfo_null', 'restored.engine.poseInfo', null, 'FAIL');
  runRow('17_restored_coords_mismatch', 'restored.engine.activeCenteredCoordsLen', wrongCoords, 'FAIL');
  runRow('18_restored_atoms_mismatch', 'restored.engine.bundle.activePoseAtomsLen', wrongAtoms, 'FAIL');
  runRow('19_restored_ligandId_swap', 'restored.engine.activeLigandId', 'STI', 'FAIL');
  runRow('20_restored_activePoseMeta_null', 'restored.engine.activePoseMeta', null, 'FAIL');
  runRow('21_restored_externalTopology_false', 'restored.engine.activeHasExternalTopology', false, 'FAIL');

  // Extended KS-95 missing-key, undefined, wrong-type, missing-bundle, missing-stage, 0-coord checks
  runRow('22_cleared_missing_activePoseId_key', 'cleared.app.activePoseId', '<deleted>', 'BLOCKED', (s) => {
    const b = s.cleared.app.activePoseId;
    delete s.cleared.app.activePoseId;
    return b;
  });
  runRow('23_cleared_missing_workContextPoseId_key', 'cleared.app.workContextPoseId', '<deleted>', 'BLOCKED', (s) => {
    const b = s.cleared.app.workContextPoseId;
    delete s.cleared.app.workContextPoseId;
    return b;
  });
  runRow('24_cleared_both_keys_missing_engine_visible', 'cleared.app', '{studioReady:true}', 'BLOCKED', (s) => {
    const b = s.cleared.app;
    s.cleared.app = { studioReady: true };
    return b;
  });
  runRow('25_cleared_wrong_type_activePoseId', 'cleared.app.activePoseId', '1', 'BLOCKED');
  runRow('26_cleared_missing_bundle', 'cleared.engine.bundle', null, 'BLOCKED');
  runRow('27_missing_restored_stage', 'restored', null, 'BLOCKED');
  runRow('28_restored_zero_coords', 'restored.engine.activeCenteredCoordsLen', 0, 'FAIL');

  const wrong = rows.filter((r) => !r.correct).map((r) => `${r.name}:${r.field}`);
  const falsePasses = rows.filter((r) => r.falsePass).map((r) => `${r.name}:${r.field}`);
  const codex21Rows = rows.slice(0, 21);
  const codex21Wrong = codex21Rows.filter((r) => !r.correct).map((r) => r.field);
  const codex21FalsePasses = codex21Rows.filter((r) => r.falsePass).map((r) => r.field);

  return {
    contract_sha256: contractSha256,
    expect_atoms: orig.expectPositiveAtoms,
    expect_ligand_id: orig.expectLigandId,
    total_rows: rows.length,
    wrong_count: wrong.length,
    false_pass_count: falsePasses.length,
    codex_21_total: codex21Rows.length,
    codex_21_wrong_count: codex21Wrong.length,
    codex_21_false_pass_count: codex21FalsePasses.length,
    wrong,
    falsePasses,
    rows,
  };
}

const isCliMain =
  process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));

if (isCliMain) {
  const parsed = parseAssessmentCliArgs(process.argv.slice(2));
  if (!parsed.ok) {
    console.error(`KS97_CLI_USAGE_ERROR: ${parsed.error}`);
    process.exit(2);
  }
  let pos;
  let clrRaw;
  let rst;
  try {
    pos = JSON.parse(readFileSync(parsed.posPath, 'utf8'));
    clrRaw = JSON.parse(readFileSync(parsed.clrPath, 'utf8'));
    rst = JSON.parse(readFileSync(parsed.rstPath, 'utf8'));
  } catch (err) {
    console.error(`KS97_CLI_JSON_ERROR: Failed to parse input snapshot JSON: ${String(err?.message || err)}`);
    process.exit(2);
  }
  const clr = clrRaw && clrRaw.real && clrRaw.real.status ? clrRaw.real : clrRaw;
  const summary = runKs95AssessmentOnSnapshots({
    positive: pos,
    cleared: clr,
    restored: rst,
    expectPositiveAtoms: parsed.expectPositiveAtoms,
    expectLigandId: parsed.expectLigandId,
  });
  const outDir = dirname(resolve(parsed.outPath));
  if (outDir && !existsSync(outDir)) {
    mkdirSync(outDir, { recursive: true });
  }
  writeFileSync(parsed.outPath, JSON.stringify(summary, null, 2), 'utf8');
  console.log(
    'KS95_ASSESSMENT_SUMMARY',
    JSON.stringify({
      out: parsed.outPath,
      expect_atoms: summary.expect_atoms,
      expect_ligand_id: summary.expect_ligand_id,
      total: summary.total_rows,
      wrong: summary.wrong_count,
      false_pass: summary.false_pass_count,
      codex_21_wrong: summary.codex_21_wrong_count,
      codex_21_false_pass: summary.codex_21_false_pass_count,
    }),
  );
  if (summary.wrong_count > 0 || summary.false_pass_count > 0) {
    process.exit(1);
  }
}
