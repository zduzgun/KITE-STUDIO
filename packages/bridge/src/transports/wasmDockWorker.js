// SPDX-License-Identifier: Apache-2.0
// Dedicated ES-module Web Worker for KITE Studio's client-side Pure-Rust WASM
// AutoDock Vina / Vinardo docking engine. Keeps Mol* 3D at 60-120 FPS and streams
// per-run progress updates with instant termination-based cancel and zero SharedArrayBuffer.

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

let cachedWasmUrl = null;
let cachedExportsPromise = null;
let loadedReceptorKey = null;

async function ensureWasm(wasmUrl) {
  if (cachedExportsPromise && cachedWasmUrl === wasmUrl) {
    return cachedExportsPromise;
  }
  cachedWasmUrl = wasmUrl;
  loadedReceptorKey = null;
  cachedExportsPromise = (async () => {
    const resp = await fetch(wasmUrl, { cache: 'no-cache' });
    if (!resp.ok) {
      throw new Error(`Failed to fetch kite_wasm.wasm inside docking worker (HTTP ${resp.status})`);
    }
    let instance;
    if (
      typeof WebAssembly.instantiateStreaming === 'function' &&
      (resp.headers?.get?.('content-type') || '').includes('application/wasm')
    ) {
      const res = await WebAssembly.instantiateStreaming(resp, {});
      instance = res.instance;
    } else {
      const bytes = await resp.arrayBuffer();
      const res = await WebAssembly.instantiate(bytes, {});
      instance = res.instance;
    }
    return instance.exports;
  })();
  return cachedExportsPromise;
}

function rpc(ex, cmd, reqObj = {}) {
  ex.kite_set_epoch_ms(Date.now());
  const cmdBytes = textEncoder.encode(String(cmd));
  const jsonBytes = textEncoder.encode(JSON.stringify(reqObj ?? {}));
  const cmdPtr = ex.kite_alloc(cmdBytes.length);
  const jsonPtr = ex.kite_alloc(jsonBytes.length);
  try {
    const memIn = new Uint8Array(ex.memory.buffer);
    memIn.set(cmdBytes, cmdPtr);
    memIn.set(jsonBytes, jsonPtr);
    const rc = ex.kite_rpc(cmdPtr, cmdBytes.length, jsonPtr, jsonBytes.length, 0, 0);
    const memOut = new Uint8Array(ex.memory.buffer);
    const jPtr = ex.kite_res_json_ptr();
    const jLen = ex.kite_res_json_len();
    const jsonStr = jLen > 0 ? textDecoder.decode(memOut.subarray(jPtr, jPtr + jLen)) : '{}';
    const parsed = JSON.parse(jsonStr);
    if (rc !== 0) {
      const err = new Error(parsed?.message || `WASM worker RPC ${cmd} failed`);
      err.code = parsed?.code || 'INTERNAL_ERROR';
      err.field = parsed?.field || null;
      err.detail = parsed?.detail || null;
      throw err;
    }
    return parsed;
  } finally {
    ex.kite_dealloc(cmdPtr, cmdBytes.length);
    ex.kite_dealloc(jsonPtr, jsonBytes.length);
  }
}

self.onmessage = async (event) => {
  const msg = event?.data || {};
  if (msg.type !== 'run') return;

  const { jobSeq, wasmUrl, receptorPayload, ligandPayload, spec } = msg;
  const startedMs = Date.now();
  try {
    self.postMessage({
      type: 'progress',
      jobSeq,
      event: {
        percent: 2,
        stage: 'Initializing Pure-Rust Vina WASM worker',
        elapsed_ms: 0,
        detail: null,
      },
    });

    const ex = await ensureWasm(wasmUrl);

    if (receptorPayload?.content) {
      const recKey = `${receptorPayload.id || ''}::${receptorPayload.filename || ''}::${receptorPayload.content.length}::${receptorPayload.preferred_ligand_res || ''}`;
      if (loadedReceptorKey !== recKey) {
        rpc(ex, 'upload_receptor', {
          filename: receptorPayload.filename || `${receptorPayload.id || 'receptor'}.pdb`,
          content: receptorPayload.content,
          id: receptorPayload.id ?? null,
          format: receptorPayload.format ?? null,
          preferred_ligand_res: receptorPayload.preferred_ligand_res ?? null,
        });
        loadedReceptorKey = recKey;
      }
    }

    const effectiveSpec = { ...spec };
    rpc(ex, 'clear_ligands', {});
    if (ligandPayload?.content) {
      const up = rpc(ex, 'upload_ligands', {
        filename: ligandPayload.filename || 'ligand.sdf',
        content: ligandPayload.content,
        format: ligandPayload.format ?? null,
      });
      const added = Array.isArray(up?.added) ? up.added : [];
      if (added.length > 0) {
        const exact = added.find((it) => it.ligand_id === spec.ligand_id);
        const byIdx =
          Number.isInteger(ligandPayload.itemIndex) && added[ligandPayload.itemIndex]
            ? added[ligandPayload.itemIndex]
            : null;
        effectiveSpec.ligand_id = (exact || byIdx || added[0]).ligand_id;
      }
    }

    self.postMessage({
      type: 'progress',
      jobSeq,
      event: {
        percent: 6,
        stage: 'Building 3D affinity grids & torsion tree',
        elapsed_ms: Math.max(0, Date.now() - startedMs),
        detail: null,
      },
    });

    const startRep = rpc(ex, 'wasm_dock_start', effectiveSpec);
    const jobId = startRep.job_id;
    self.postMessage({
      type: 'progress',
      jobSeq,
      event: {
        percent: 10,
        stage: `3D affinity grid ready (${Number(startRep.grid_spacing || 0.375).toFixed(3)} Å · ${startRep.torsion_count} torsions)`,
        elapsed_ms: Math.max(0, Date.now() - startedMs),
        detail: `${startRep.scoring} · ${startRep.total_runs} MC+BFGS runs`,
      },
    });

    let done = false;
    while (!done) {
      const step = rpc(ex, 'wasm_dock_step', { job_id: jobId });
      done = Boolean(step.done);
      self.postMessage({
        type: 'progress',
        jobSeq,
        event: {
          percent: Number(step.percent || 50),
          stage: step.stage || `Vina WASM search ${step.completed_runs}/${step.total_runs}`,
          elapsed_ms: Math.max(0, Date.now() - startedMs),
          detail:
            step.best_kcal != null && Number.isFinite(Number(step.best_kcal))
              ? `Best so far: ${Number(step.best_kcal).toFixed(2)} kcal/mol`
              : null,
        },
      });
    }

    self.postMessage({
      type: 'progress',
      jobSeq,
      event: {
        percent: 92,
        stage: 'Polishing top binding modes (exact continuous BFGS)',
        elapsed_ms: Math.max(0, Date.now() - startedMs),
        detail: null,
      },
    });

    const result = rpc(ex, 'wasm_dock_finish', { job_id: jobId });
    // Restore original ligand_id if main-thread registry had a collision suffix
    if (spec.ligand_id && result) {
      result.ligand_id = spec.ligand_id;
    }
    self.postMessage({
      type: 'progress',
      jobSeq,
      event: {
        percent: 100,
        stage: 'Complete',
        elapsed_ms: Math.max(0, Date.now() - startedMs),
        detail: null,
      },
    });
    self.postMessage({ type: 'result', jobSeq, result });
  } catch (err) {
    self.postMessage({
      type: 'error',
      jobSeq,
      error: {
        code: err?.code || 'INTERNAL_ERROR',
        message: err?.message || String(err),
        field: err?.field || null,
        detail: err?.detail || null,
      },
    });
  }
};
