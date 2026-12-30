// SPDX-License-Identifier: Apache-2.0
// Zero-COOP-COEP Multi-Worker Browser WASM Screening Pool (v0.8.0).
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
 * Computes a deterministic per-item seed (`baseSeed + itemIndex`) so screening results are
 * strictly invariant to whether 1, 2, or 4 workers execute the batch.
 */
export function deterministicItemSeed(baseSeed, itemIndex) {
  const s = Number.isFinite(Number(baseSeed)) ? Math.floor(Number(baseSeed)) : 42;
  return s + Math.max(0, Math.floor(Number(itemIndex) || 0));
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
     * order and deterministic per-item seeds regardless of worker completion order.
     */
    async runBatch(tasks, { baseSeed = 42, onItemComplete = null } = {}) {
      cancelled = false;
      const list = Array.isArray(tasks) ? tasks : [];
      if (list.length === 0) return [];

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
                  const payload = {
                    taskIndex: idx,
                    workerIndex: wIdx,
                    seed: itemSeed,
                    ...(task?.payload || task),
                  };

                  worker.onmessage = (ev) => {
                    if (cancelled) {
                      resolve();
                      return;
                    }
                    const data = ev?.data ?? ev;
                    if (data && data.error) {
                      results[idx] = { ok: false, taskIndex: idx, seed: itemSeed, error: String(data.error) };
                    } else {
                      results[idx] = { ok: true, taskIndex: idx, seed: itemSeed, result: data?.result ?? data };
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
