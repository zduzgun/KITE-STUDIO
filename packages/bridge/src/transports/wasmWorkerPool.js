// SPDX-License-Identifier: Apache-2.0
// Zero-COOP-COEP Multi-Worker Browser WASM Screening Pool (v0.8.0 / v1.0.0).
//
// Uses standard Web Workers + `postMessage` + transferable `ArrayBuffer` (ZERO `SharedArrayBuffer`,
// ZERO COOP/COEP headers) so Cloudflare Pages & standard HTTPS hosts run parallel micro-batch
// browser docking cleanly with deterministic seed parity across 1, 2, and 4 workers.

/**
 * Selects an adaptive, memory-safe worker pool size (1..4) with automatic 1-worker fallback
 * on mobile/tablet browsers or low-RAM devices.
 */
export function selectAdaptiveWorkerCount({
  hardwareConcurrency = 4,
  deviceMemoryGb = 8,
  isMobileOrTablet = false,
  requestedWorkers = null,
  taskCount = 1,
} = {}) {
  if (taskCount <= 1) return 1;
  if (isMobileOrTablet) return 1;
  if (Number.isFinite(Number(deviceMemoryGb)) && Number(deviceMemoryGb) > 0 && Number(deviceMemoryGb) <= 4) {
    return 1;
  }
  const hw = Math.max(1, Math.min(4, Math.floor(Number(hardwareConcurrency) || 2)));
  const cap = requestedWorkers != null && Number.isFinite(Number(requestedWorkers))
    ? Math.max(1, Math.min(4, Math.floor(Number(requestedWorkers))))
    : hw;
  return Math.max(1, Math.min(cap, taskCount, 4));
}

/**
 * Computes a deterministic, well-mixed per-item 31-bit positive integer seed from
 * `(baseSeed, itemIndex)` using Murmur/SplitMix32 mixing so screening results are strictly
 * invariant to whether 1, 2, or 4 workers execute the batch and avoid correlated consecutive seeds.
 */
export function deterministicItemSeed(baseSeed, itemIndex) {
  const s = (Number.isFinite(Number(baseSeed)) ? Math.floor(Number(baseSeed)) : 42) >>> 0;
  const i = Math.max(0, Math.floor(Number(itemIndex) || 0)) >>> 0;
  let z = (s ^ Math.imul(i + 1, 0x9e3779b1)) >>> 0;
  z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
  z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
  z = (z ^ (z >>> 16)) >>> 0;
  // Keep positive 31-bit signed int range compatible with AutoDock Vina `--seed`
  return (z & 0x7fffffff) || 1;
}

/**
 * Creates a cancellable, zero-SharedArrayBuffer multi-worker task scheduler.
 * Accepts a `workerFactory(workerIndex)` returning a minimal Worker-compatible handle
 * (`{ postMessage(msg, transfer), onmessage, onerror, terminate() }`) so it works seamlessly
 * in both live browsers (real `new Worker(...)`) and Node unit tests (mock workers).
 */
export function createWasmWorkerPool({
  workerFactory,
  workerCount = 2,
} = {}) {
  if (typeof workerFactory !== 'function') {
    throw new Error('createWasmWorkerPool requires a workerFactory(index) function');
  }
  const count = Math.max(1, Math.min(4, Math.floor(Number(workerCount) || 1)));
  let cancelled = false;
  let activeWorkers = [];
  let pendingResolvers = [];

  function terminateAll() {
    for (const w of activeWorkers) {
      try {
        w?.terminate?.();
      } catch {
        // ignore termination errors
      }
    }
    activeWorkers = [];
    const resolvers = pendingResolvers;
    pendingResolvers = [];
    for (const fn of resolvers) {
      try {
        fn();
      } catch {
        // ignore
      }
    }
  }

  return {
    get workerCount() {
      return count;
    },
    cancel() {
      cancelled = true;
      terminateAll();
    },
    /**
     * Executes `tasks` across up to `workerCount` independent workers, preserving exact input
     * order and deterministic scheduler-assigned per-item seeds regardless of worker completion
     * order. Rejects tasks attempting to override scheduler-owned `seed` with a conflicting value.
     */
    async runBatch(tasks, { baseSeed = 42, onItemComplete = null } = {}) {
      cancelled = false;
      const list = Array.isArray(tasks) ? tasks : [];
      if (list.length === 0) return [];

      // Pre-validate every task payload before spawning workers (supports both generic tasks and
      // production `wasmDockWorker.js` `{ type: 'run', spec: {...} }` tasks).
      for (let i = 0; i < list.length; i += 1) {
        const raw = list[i]?.payload || list[i];
        const expectedSeed = deterministicItemSeed(baseSeed, i);
        if (raw && typeof raw === 'object') {
          if (raw.seed != null && Number(raw.seed) !== expectedSeed) {
            throw new Error(
              `WASM pool task[${i}] supplied conflicting seed (${raw.seed}); scheduler enforces deterministic seed ${expectedSeed}`
            );
          }
          if (
            raw.spec &&
            typeof raw.spec === 'object' &&
            raw.spec.seed != null &&
            Number(raw.spec.seed) !== expectedSeed
          ) {
            throw new Error(
              `WASM pool task[${i}] supplied conflicting spec.seed (${raw.spec.seed}); scheduler enforces deterministic seed ${expectedSeed}`
            );
          }
        }
      }

      const effectiveWorkers = Math.max(1, Math.min(count, list.length));
      const results = new Array(list.length);
      let nextIdx = 0;
      let completedCount = 0;

      const workers = [];
      for (let wIdx = 0; wIdx < effectiveWorkers; wIdx += 1) {
        workers.push(workerFactory(wIdx));
      }
      activeWorkers = workers;

      try {
        await Promise.all(
          workers.map(
            (worker, wIdx) =>
              new Promise((resolve, reject) => {
                pendingResolvers.push(resolve);
                const dispatchNext = () => {
                  if (cancelled) {
                    resolve();
                    return;
                  }
                  if (nextIdx >= list.length) {
                    resolve();
                    return;
                  }
                  const idx = nextIdx++;
                  const task = list[idx];
                  const itemSeed = deterministicItemSeed(baseSeed, idx);
                  const transfer = Array.isArray(task?.transfer) ? task.transfer : [];
                  // Scheduler-owned metadata (`taskIndex`, `workerIndex`, `seed`) ALWAYS wins last
                  const userPayload = task?.payload && typeof task.payload === 'object'
                    ? task.payload
                    : task && typeof task === 'object'
                      ? task
                      : {};
                  const isDockWorkerContract =
                    userPayload.type === 'run' || (userPayload.spec && typeof userPayload.spec === 'object');
                  const expectedJobSeq = idx + 1;
                  const payload = isDockWorkerContract
                    ? {
                        ...userPayload,
                        type: 'run',
                        jobSeq: expectedJobSeq,
                        taskIndex: idx,
                        workerIndex: wIdx,
                        seed: itemSeed,
                        spec: {
                          ...(userPayload.spec && typeof userPayload.spec === 'object' ? userPayload.spec : {}),
                          seed: itemSeed,
                        },
                      }
                    : {
                        ...userPayload,
                        taskIndex: idx,
                        workerIndex: wIdx,
                        seed: itemSeed,
                      };

                  worker.onmessage = (ev) => {
                    if (cancelled) {
                      resolve();
                      return;
                    }
                    const data = ev?.data ?? ev;
                    // Ignore non-terminal worker progress updates so they never double-advance `nextIdx`
                    if (data && data.type === 'progress') {
                      return;
                    }
                    if (
                      data &&
                      typeof data === 'object' &&
                      data.taskIndex != null &&
                      Number(data.taskIndex) !== idx
                    ) {
                      reject(
                        new Error(
                          `WASM pool worker ${wIdx} replied for unexpected taskIndex=${data.taskIndex} (expected ${idx})`
                        )
                      );
                      return;
                    }
                    if (
                      isDockWorkerContract &&
                      data &&
                      typeof data === 'object' &&
                      (data.jobSeq == null || Number(data.jobSeq) !== expectedJobSeq)
                    ) {
                      reject(
                        new Error(
                          `WASM pool worker ${wIdx} replied for unexpected jobSeq=${data.jobSeq} (expected ${expectedJobSeq})`
                        )
                      );
                      return;
                    }
                    if (data && (data.type === 'error' || data.error)) {
                      const errObj = data.error && typeof data.error === 'object' ? data.error : null;
                      results[idx] = {
                        ok: false,
                        taskIndex: idx,
                        jobSeq: isDockWorkerContract ? expectedJobSeq : undefined,
                        seed: itemSeed,
                        error: errObj?.message ? String(errObj.message) : String(data.error || 'Worker error'),
                        errorDetail: errObj
                          ? {
                              code: errObj.code || 'INTERNAL_ERROR',
                              message: errObj.message || 'Worker error',
                              field: errObj.field ?? null,
                              detail: errObj.detail ?? null,
                            }
                          : null,
                      };
                    } else if (isDockWorkerContract && data && data.type !== 'result') {
                      reject(
                        new Error(
                          `WASM pool worker ${wIdx} sent unexpected message type=${String(data.type)} for jobSeq=${expectedJobSeq}`
                        )
                      );
                      return;
                    } else {
                      results[idx] = {
                        ok: true,
                        taskIndex: idx,
                        jobSeq: isDockWorkerContract ? expectedJobSeq : undefined,
                        seed: itemSeed,
                        result: data?.result ?? data,
                      };
                    }
                    completedCount += 1;
                    if (typeof onItemComplete === 'function') {
                      try {
                        onItemComplete({
                          completed: completedCount,
                          total: list.length,
                          taskIndex: idx,
                          entry: results[idx],
                        });
                      } catch {
                        // progress callback errors must not abort batch
                      }
                    }
                    dispatchNext();
                  };

                  worker.onerror = (err) => {
                    if (cancelled) {
                      resolve();
                      return;
                    }
                    reject(new Error(`WASM pool worker ${wIdx} failed: ${err?.message || String(err)}`));
                  };

                  worker.postMessage(payload, transfer);
                };

                dispatchNext();
              })
          )
        );
      } finally {
        terminateAll();
      }

      if (cancelled) {
        return results.filter(Boolean);
      }
      return results;
    },
  };
}

/**
 * Production adapter binding `createWasmWorkerPool` directly to the `wasmDockWorker.js` wire
 * contract (`{ type: 'run', jobSeq, wasmUrl, receptorPayload, ligandPayload, spec: { ..., seed } }`).
 * Accepts an optional `workerFactory` override for deterministic testing without a browser DOM.
 */
export function createBrowserWasmDockPool({
  workerUrl = null,
  workerFactory = null,
  wasmUrl,
  receptorPayload,
  workerCount = 2,
} = {}) {
  const factory =
    typeof workerFactory === 'function'
      ? workerFactory
      : () => {
          if (typeof Worker !== 'function') {
            throw new Error('Web Worker API unavailable in this environment');
          }
          const url = workerUrl || new URL('./wasmDockWorker.js', import.meta.url);
          return new Worker(url, { type: 'module' });
        };

  const pool = createWasmWorkerPool({ workerFactory: factory, workerCount });
  return {
    get workerCount() {
      return pool.workerCount;
    },
    cancel() {
      pool.cancel();
    },
    async runDockBatch(items, { baseSeed = 42, onItemComplete = null } = {}) {
      const tasks = (Array.isArray(items) ? items : []).map((item) => ({
        payload: {
          type: 'run',
          wasmUrl,
          receptorPayload,
          ligandPayload: item.ligandPayload,
          spec: item.spec || {},
        },
        transfer: item.transfer || [],
      }));
      return pool.runBatch(tasks, { baseSeed, onItemComplete });
    },
  };
}
