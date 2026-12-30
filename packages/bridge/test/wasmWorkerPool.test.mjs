// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  createBrowserWasmDockPool,
  createWasmWorkerPool,
  deterministicItemSeed,
  selectAdaptiveWorkerCount,
} from '../src/transports/wasmWorkerPool.js';
import { resolveWorkerLigandMatch } from '../src/transports/wasmLigandMatch.js';

function createDeterministicMockWorker(delayFn, { emitProgress = false } = {}) {
  let terminated = false;
  const worker = {
    onmessage: null,
    onerror: null,
    postMessage(msg) {
      const delay = delayFn(msg.taskIndex, msg.workerIndex);
      if (emitProgress) {
        setTimeout(() => {
          if (terminated) return;
          worker.onmessage?.({ data: { type: 'progress', taskIndex: msg.taskIndex, percent: 50 } });
        }, Math.max(1, Math.floor(delay / 2)));
      }
      setTimeout(() => {
        if (terminated) return;
        const affinity = Number(
          (-6.5 - ((msg.seed * 17 + msg.taskIndex * 31) % 350) / 100).toFixed(3)
        );
        worker.onmessage?.({
          data: {
            taskIndex: msg.taskIndex,
            result: {
              ligandId: msg.ligandId,
              seed: msg.seed,
              top1Kcal: affinity,
            },
          },
        });
      }, delay);
    },
    terminate() {
      terminated = true;
    },
  };
  return worker;
}

test('adaptive worker count enforces 1..4 cap and 1-worker mobile/low-RAM fallback', () => {
  assert.equal(selectAdaptiveWorkerCount({ hardwareConcurrency: 16, deviceMemoryGb: 16, taskCount: 20 }), 4);
  assert.equal(selectAdaptiveWorkerCount({ hardwareConcurrency: 8, deviceMemoryGb: 8, isMobileOrTablet: true, taskCount: 20 }), 1);
  assert.equal(selectAdaptiveWorkerCount({ hardwareConcurrency: 8, deviceMemoryGb: 4, taskCount: 20 }), 1);
  assert.equal(selectAdaptiveWorkerCount({ hardwareConcurrency: 8, deviceMemoryGb: 16, taskCount: 2 }), 2);
  const s0 = deterministicItemSeed(42, 0);
  const s1 = deterministicItemSeed(42, 1);
  assert.equal(s0, deterministicItemSeed(42, 0));
  assert.notEqual(s0, s1);
  assert.ok(s0 > 0 && s0 <= 0x7fffffff);
});

test('zero-COOP-COEP WASM worker pool guarantees identical deterministic results across 1, 2, and 4 workers', async () => {
  const tasks = Array.from({ length: 12 }, (_, i) => ({
    payload: { ligandId: `LIG_${String(i + 1).padStart(3, '0')}` },
  }));

  const runWith = async (nWorkers) => {
    const pool = createWasmWorkerPool({
      workerCount: nWorkers,
      workerFactory: () =>
        createDeterministicMockWorker((idx) => ((12 - idx) % 5) * 4 + 2, { emitProgress: true }),
    });
    return pool.runBatch(tasks, { baseSeed: 42 });
  };

  const r1 = await runWith(1);
  const r2 = await runWith(2);
  const r4 = await runWith(4);

  assert.equal(r1.length, 12);
  assert.deepEqual(r2, r1, '2-worker pool must match 1-worker output bit-for-bit');
  assert.deepEqual(r4, r1, '4-worker pool must match 1-worker output bit-for-bit');
});

test('worker pool rejects task payloads attempting to overwrite scheduler-assigned seed', async () => {
  const pool = createWasmWorkerPool({
    workerCount: 2,
    workerFactory: () => createDeterministicMockWorker(() => 2),
  });
  await assert.rejects(
    () => pool.runBatch([{ payload: { ligandId: 'L1', seed: 999999 } }], { baseSeed: 42 }),
    /conflicting seed/
  );
});

test('worker pool supports immediate clean cancellation without dangling workers', async () => {
  let terminatedCount = 0;
  const tasks = Array.from({ length: 20 }, (_, i) => ({ payload: { ligandId: `L${i}` } }));
  const pool = createWasmWorkerPool({
    workerCount: 2,
    workerFactory: () => {
      const w = createDeterministicMockWorker(() => 15);
      const origTerm = w.terminate;
      w.terminate = () => {
        terminatedCount += 1;
        origTerm();
      };
      return w;
    },
  });

  const batchPromise = pool.runBatch(tasks, {
    baseSeed: 42,
    onItemComplete: ({ completed }) => {
      if (completed >= 2) pool.cancel();
    },
  });
  const partial = await batchPromise;
  assert.ok(partial.length < 20, 'cancelled batch must stop early');
  assert.equal(terminatedCount, 2, 'all workers must be cleanly terminated');
});

test('browser WASM dock pool adapter enforces wasmDockWorker wire contract (spec.seed, jobSeq, progress, structured errors)', async () => {
  function createDockContractWorker({ failLigandId = null, wrongJobSeq = false } = {}) {
    let terminated = false;
    const w = {
      onmessage: null,
      onerror: null,
      postMessage(msg) {
        assert.equal(msg.type, 'run');
        assert.ok(Number.isInteger(msg.jobSeq) && msg.jobSeq >= 1);
        assert.equal(msg.spec.seed, msg.seed, 'nested spec.seed must equal deterministic scheduler seed');
        setTimeout(() => {
          if (terminated) return;
          w.onmessage?.({ data: { type: 'progress', jobSeq: msg.jobSeq, event: { percent: 50 } } });
        }, 1);
        setTimeout(() => {
          if (terminated) return;
          const replySeq = wrongJobSeq ? msg.jobSeq + 99 : msg.jobSeq;
          if (failLigandId && msg.spec.ligand_id === failLigandId) {
            w.onmessage?.({
              data: {
                type: 'error',
                jobSeq: replySeq,
                error: {
                  code: 'UNSUPPORTED_ELEMENT',
                  message: 'Boron is unsupported in WASM Vina',
                  field: 'ligand',
                  detail: 'B',
                },
              },
            });
            return;
          }
          const kcal = Number((-7.0 - ((msg.spec.seed * 13) % 250) / 100).toFixed(3));
          w.onmessage?.({
            data: {
              type: 'result',
              jobSeq: replySeq,
              result: {
                ligand_id: msg.spec.ligand_id,
                seed_used: msg.spec.seed,
                top1_kcal: kcal,
              },
            },
          });
        }, 4);
      },
      terminate() {
        terminated = true;
      },
    };
    return w;
  }

  const items = [
    { ligandPayload: { filename: 'a.sdf', content: 'A' }, spec: { ligand_id: 'LIG_A' } },
    { ligandPayload: { filename: 'b.sdf', content: 'B' }, spec: { ligand_id: 'LIG_BORON' } },
    { ligandPayload: { filename: 'c.sdf', content: 'C' }, spec: { ligand_id: 'LIG_C' } },
  ];

  const pool1 = createBrowserWasmDockPool({
    wasmUrl: '/wasm/kite_wasm.wasm',
    receptorPayload: { id: '2HYY', content: 'ATOM...' },
    workerCount: 1,
    workerFactory: () => createDockContractWorker({ failLigandId: 'LIG_BORON' }),
  });
  const pool2 = createBrowserWasmDockPool({
    wasmUrl: '/wasm/kite_wasm.wasm',
    receptorPayload: { id: '2HYY', content: 'ATOM...' },
    workerCount: 2,
    workerFactory: () => createDockContractWorker({ failLigandId: 'LIG_BORON' }),
  });

  const r1 = await pool1.runDockBatch(items, { baseSeed: 42 });
  const r2 = await pool2.runDockBatch(items, { baseSeed: 42 });
  assert.deepEqual(r2, r1, '1-worker and 2-worker dock batches must match bit-for-bit');
  assert.equal(r1[0].ok, true);
  assert.equal(r1[0].result.seed_used, deterministicItemSeed(42, 0));
  assert.equal(r1[1].ok, false);
  assert.equal(r1[1].errorDetail.code, 'UNSUPPORTED_ELEMENT');
  assert.equal(r1[1].errorDetail.field, 'ligand');
  assert.equal(r1[2].ok, true);

  // Reject conflicting nested spec.seed
  await assert.rejects(
    () =>
      pool2.runDockBatch(
        [{ ligandPayload: { filename: 'x.sdf', content: 'X' }, spec: { ligand_id: 'X', seed: 777 } }],
        { baseSeed: 42 }
      ),
    /conflicting spec\.seed/
  );

  // Reject mismatched echoed jobSeq
  const badPool = createBrowserWasmDockPool({
    wasmUrl: '/wasm/kite_wasm.wasm',
    receptorPayload: { id: '2HYY', content: 'ATOM...' },
    workerCount: 1,
    workerFactory: () => createDockContractWorker({ wrongJobSeq: true }),
  });
  await assert.rejects(() => badPool.runDockBatch([items[0]], { baseSeed: 42 }), /unexpected jobSeq/);
});

test('WASM worker ligand resolver prevents collision-suffix molecule swap on actual kite_wasm.wasm registry', async () => {
  const wasmPath = path.resolve(import.meta.dirname, '../../../services/web-app/public/wasm/kite_wasm.wasm');
  if (!fs.existsSync(wasmPath)) {
    // Still verify unit contract even if web-app WASM has not been staged yet
    const added = [
      { ligand_id: 'dup', formula: 'CO', fnv1a_hex: 'aaaa1111', heavy_atom_count: 2 },
      { ligand_id: 'dup_2', formula: 'CN', fnv1a_hex: 'bbbb2222', heavy_atom_count: 2 },
    ];
    assert.equal(
      resolveWorkerLigandMatch(
        added,
        { itemIndex: 0, expectedFnv1aHex: 'aaaa1111', expectedFormula: 'CO', expectedHeavyAtomCount: 2 },
        'dup_2'
      ),
      'dup'
    );
    return;
  }

  const bytes = fs.readFileSync(wasmPath);
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const ex = instance.exports;
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  function rpc(cmd, reqObj = {}) {
    ex.kite_set_epoch_ms(Date.now());
    const cmdBytes = enc.encode(cmd);
    const jsonBytes = enc.encode(JSON.stringify(reqObj));
    const cmdPtr = ex.kite_alloc(cmdBytes.length);
    const jsonPtr = ex.kite_alloc(jsonBytes.length);
    try {
      new Uint8Array(ex.memory.buffer).set(cmdBytes, cmdPtr);
      new Uint8Array(ex.memory.buffer).set(jsonBytes, jsonPtr);
      const rc = ex.kite_rpc(cmdPtr, cmdBytes.length, jsonPtr, jsonBytes.length, 0, 0);
      const out = new Uint8Array(ex.memory.buffer).subarray(
        ex.kite_res_json_ptr(),
        ex.kite_res_json_ptr() + ex.kite_res_json_len()
      );
      const parsed = JSON.parse(dec.decode(out) || '{}');
      assert.equal(rc, 0, `WASM RPC ${cmd} failed: ${JSON.stringify(parsed)}`);
      return parsed;
    } finally {
      ex.kite_dealloc(cmdPtr, cmdBytes.length);
      ex.kite_dealloc(jsonPtr, jsonBytes.length);
    }
  }

  const makeDiatomicSdf = (title, e1, e2) =>
    `${title}\n  KITE\n\n  2  1  0  0  0  0  0  0  0  0999 V2000\n` +
    `    0.0000    0.0000    0.0000 ${e1.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0\n` +
    `    1.3000    0.0000    0.0000 ${e2.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0\n` +
    `  1  2  1  0  0  0  0\nM  END\n$$$$\n`;

  // Replicate exact Codex P0-A collision:
  // 1. Main thread uploads 'dup' (C2), then uploads multi-record [CO, CN] -> main IDs: dup_2 (CO, idx 0), dup_3 (CN, idx 1)
  rpc('clear_ligands', {});
  const up1 = rpc('upload_ligands', { filename: 'first.sdf', content: makeDiatomicSdf('dup', 'C', 'C'), format: 'sdf' });
  assert.equal(up1.added[0].ligand_id, 'dup');
  const secondSdf = makeDiatomicSdf('dup', 'C', 'O') + makeDiatomicSdf('dup', 'C', 'N');
  const up2 = rpc('upload_ligands', { filename: 'second.sdf', content: secondSdf, format: 'sdf' });
  const mainCo = up2.added[0];
  assert.equal(mainCo.ligand_id, 'dup_2');
  assert.equal(mainCo.formula, 'CO');

  // 2. Worker clears registry and uploads only second.sdf -> worker IDs: dup (CO, idx 0), dup_2 (CN, idx 1)!
  rpc('clear_ligands', {});
  const workerUp = rpc('upload_ligands', { filename: 'second.sdf', content: secondSdf, format: 'sdf' });
  assert.equal(workerUp.added[0].ligand_id, 'dup');
  assert.equal(workerUp.added[0].formula, 'CO');
  assert.equal(workerUp.added[1].ligand_id, 'dup_2');
  assert.equal(workerUp.added[1].formula, 'CN');

  // 3. Authoritative itemIndex + digest check MUST select worker 'dup' (CO), NEVER 'dup_2' (CN)!
  const chosenId = resolveWorkerLigandMatch(
    workerUp.added,
    {
      itemIndex: 0,
      expectedFnv1aHex: mainCo.fnv1a_hex,
      expectedFormula: mainCo.formula,
      expectedHeavyAtomCount: mainCo.heavy_atom_count,
    },
    mainCo.ligand_id
  );
  assert.equal(chosenId, 'dup', 'must select worker record 0 (CO), not collision-shifted dup_2 (CN)');

  // 4. Negative checks: tampered digest and ambiguous multi-record upload without itemIndex MUST fail closed!
  assert.throws(
    () =>
      resolveWorkerLigandMatch(
        workerUp.added,
        { itemIndex: 0, expectedFnv1aHex: 'deadbeef', expectedFormula: 'CO', expectedHeavyAtomCount: 2 },
        'dup_2'
      ),
    /digest mismatch/
  );
  assert.throws(
    () => resolveWorkerLigandMatch(workerUp.added, {}, 'dup_2'),
    /Ambiguous multi-record WASM ligand upload/
  );
});
