// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createBrowserWasmDockPool,
  createWasmWorkerPool,
  deterministicItemSeed,
  selectAdaptiveWorkerCount,
} from '../src/transports/wasmWorkerPool.js';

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
