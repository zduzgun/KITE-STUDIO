// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';

import {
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
