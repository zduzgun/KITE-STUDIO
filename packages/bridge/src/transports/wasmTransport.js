// SPDX-License-Identifier: Apache-2.0
// Pure client-side Rust WebAssembly transport (`wasm-local`).
// Runs KITE Studio's compiled Rust core (`kite-proto`, `kite-md`, `kite-studio-core`)
// directly inside the browser with zero server uploads and zero external WASM dependencies.

import {
  FrameKind,
  decodeKiteFrame,
  decodeMeshChunkFrame,
  decodeTrajectoryFrame,
} from '../proto.js';
import {
  KiteErrorCode,
  KiteStudioError,
  MdAlignMode,
  MdExportKind,
  normalizeDockingSpec,
  normalizeMdAnalyzeRequest,
  normalizeMdBindingEnergyRequest,
  normalizeMdGeometrySeriesRequest,
  normalizeMeasureGeometryRequest,
  normalizeMultiProteinBatchSpec,
  normalizeSuperposeRequest,
  validateMeasureGeometryRequestClient,
  validateMultiProteinBatchSpecClient,
  validateSuperposeRequestClient,
} from '../dockingConfig.js';
import {
  decodeTopologyPayload,
  isAllowedExternalUrl,
  nextRequestId,
  normalizeCoordsArg,
  normalizeMolecularSurfaceRequest,
  toUint8Array,
} from '../bridgeUtils.js';

const BUILTIN_COMPLEX_IDS = ['2HYY', '3HTB', '4DFR'];
const FEEDBACK_ENDPOINT = 'https://kite-feedback.duzgunlab.com';
const FEEDBACK_ENDPOINT_HOST = 'kite-feedback.duzgunlab.com';
const DEFAULT_WASM_APP_VERSION = '1.0.0-beta.4';

const ALLOWED_FEEDBACK_RENDERERS = new Set(['webgpu', 'webgl2', 'unknown']);
const ALLOWED_FEEDBACK_TABS = new Set([
  'docking',
  'analyze',
  'studio',
  'md',
  'affinity',
  'welcome',
  'unknown',
]);
const ALLOWED_FEEDBACK_OPERATIONS = new Set([
  'startup',
  'dock',
  'batch_dock',
  'analyze',
  'render',
  'md',
  'affinity',
  'project',
  'engine_install',
  'update',
  'online_fetch',
  'unknown',
]);
const ALLOWED_FEEDBACK_ENGINES = new Set([
  'vina',
  'qvina2',
  'qvina_w',
  'smina',
  'gnina',
  'gnina_standalone',
  'autodock_gpu',
  'kite_apex',
  'kite_apex_plus',
  'kite_affinity',
  'boltz2',
  'boltz2_affinity',
  'blender',
]);
const ALLOWED_FEEDBACK_CATEGORIES = new Set([
  'academic',
  'commercial',
  'both',
  'education_personal',
]);
const ALLOWED_FEEDBACK_WORKFLOWS = new Set(['docking', 'analysis', 'studio', 'md', 'affinity']);

function detectCoarseBrowserOs() {
  const nav = typeof navigator !== 'undefined' ? navigator : null;
  const raw = String(nav?.userAgentData?.platform || nav?.platform || nav?.userAgent || '').toLowerCase();
  if (!raw) return 'Other';
  if (raw.includes('iphone') || raw.includes('ipad') || raw.includes('ipod') || raw.includes('ios')) {
    return 'iOS';
  }
  if (raw.includes('android')) return 'Android';
  if (raw.includes('mac') || raw.includes('darwin')) return 'macOS';
  if (raw.includes('win')) return 'Windows';
  if (raw.includes('linux') || raw.includes('x11') || raw.includes('cros')) return 'Linux';
  return 'Other';
}

function sanitizeFeedbackGpuVendor(raw) {
  const s = String(raw || '').toLowerCase();
  if (s.includes('apple')) return 'Apple';
  if (s.includes('nvidia')) return 'NVIDIA';
  if (s.includes('amd') || s.includes('radeon')) return 'AMD';
  if (s.includes('intel')) return 'Intel';
  if (s.includes('qualcomm') || s.includes('adreno')) return 'Qualcomm';
  return 'Unknown';
}

function sanitizeFeedbackSemver(raw) {
  const s = String(raw || '').trim();
  if (/^\d+\.\d+\.\d+(-[A-Za-z0-9.-]+)?$/.test(s) && s.length <= 32) return s;
  return DEFAULT_WASM_APP_VERSION;
}

function normalizeFeedbackIdempotencyKey(raw, prefix = 'bug') {
  const s = String(raw || '').trim();
  if (s.length >= 12 && s.length <= 64 && /^[A-Za-z0-9_-]+$/.test(s)) {
    return s;
  }
  const bytes = new Uint8Array(12);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return `${prefix}_${hex}`;
}

function sanitizeFeedbackErrorCode(raw) {
  const s = String(raw || '').trim().toUpperCase();
  if (!s) return null;
  if (/^[A-Z0-9_]{3,64}$/.test(s)) return s;
  return 'UNCLASSIFIED';
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function uint8ToBase64(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < u8.length; i += chunkSize) {
    const slice = u8.subarray(i, Math.min(i + chunkSize, u8.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function classifyPubchemQueryKind(rawKind, query) {
  const rk = String(rawKind || '').trim().toLowerCase();
  if (rk === 'cid' || rk === 'name' || rk === 'smiles') return rk;
  const q = String(query || '').trim();
  if (!q) return 'name';
  if (/^\d+$/.test(q)) return 'cid';
  if (
    !/\s/.test(q) &&
    !q.startsWith('(+)-') &&
    !q.startsWith('(-)-') &&
    !q.startsWith('(±)-') &&
    !q.startsWith('(R)-') &&
    !q.startsWith('(S)-') &&
    !q.startsWith('N-(') &&
    !q.startsWith('2-(') &&
    (q.includes('=') ||
      q.includes('#') ||
      q.includes('[') ||
      q.includes('@') ||
      (q.includes('(') && q.includes(')') && /[cCNO]/.test(q) && !q.includes('-')) ||
      (q.includes('c') && q.includes('1')))
  ) {
    return 'smiles';
  }
  return 'name';
}

export function desaltSmilesParent(smiles) {
  const trimmed = String(smiles || '').trim();
  if (!trimmed.includes('.')) return null;
  let best = '';
  for (const raw of trimmed.split('.')) {
    const frag = raw.trim();
    if (frag.length > best.length) best = frag;
  }
  return best.length > 0 && best.length < trimmed.length ? best : null;
}

export function buildPubchemSdfUrl(kind, query, record3d) {
  const q = String(query || '').trim();
  const enc = encodeURIComponent(q);
  if (kind === 'smiles') {
    return record3d
      ? `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/smiles/SDF?smiles=${enc}&record_type=3d`
      : `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/smiles/SDF?smiles=${enc}`;
  }
  return record3d
    ? `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/${kind}/${enc}/SDF?record_type=3d`
    : `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/${kind}/${enc}/SDF`;
}

function triggerBrowserDownload(filename, mimeType, bytes) {
  if (
    typeof document === 'undefined' ||
    typeof document.createElement !== 'function' ||
    typeof Blob === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return false;
  }
  const u8 = toUint8Array(bytes);
  const blob = new Blob([u8], { type: mimeType || 'application/octet-stream' });
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = String(filename || 'kite_export.bin');
  document.body?.appendChild?.(a);
  a.click();
  a.remove?.();
  setTimeout(() => URL.revokeObjectURL(href), 1500);
  return true;
}

function desktopRequiredError(feature, detail = null) {
  return new KiteStudioError({
    code: KiteErrorCode.UnavailableKiteBinary,
    message: `${feature} requires KITE Studio Desktop or a local kite-cli serve engine.`,
    detail:
      detail ||
      'Download KITE Studio Desktop at https://kitestudio.duzgunlab.com/#download or connect a local daemon via ?daemon=http://127.0.0.1:PORT.',
  });
}

export class WasmTransport {
  constructor(wasmSource = './wasm/kite_wasm.wasm', options = {}) {
    this.kind = 'wasm-local';
    this._wasmSource = wasmSource;
    this._fixtureLoader = options.fixtureLoader || null;
    this._dataBaseUrl = options.dataBaseUrl || './data';
    this._exportsPromise = null;
    this._seededFixtures = new Set();
    this._allBuiltinsPromise = null;
    this._rawPdbText = new Map();
    this._rawReceptorMeta = new Map();
    this._rawLigandUploads = new Map();
    this._dockWorker = null;
    this._activeDockAbort = null;
    this._dockJobSeq = 0;
    this._activeStreamStop = null;
  }

  async _ensureWasm() {
    if (this._exportsPromise) return this._exportsPromise;
    const loadPromise = (async () => {
      try {
        let instance;
        if (this._wasmSource instanceof Uint8Array || this._wasmSource instanceof ArrayBuffer) {
          const res = await WebAssembly.instantiate(this._wasmSource, {});
          instance = res.instance || res;
        } else {
          const url = String(this._wasmSource);
          const fetchWasm = async () => {
            try {
              return await fetch(url, { cache: 'no-cache' });
            } catch (err) {
              throw new KiteStudioError({
                code: 'NETWORK_TIMEOUT',
                message: `Network error while downloading KITE Studio WebAssembly engine: ${err?.message || err}`,
                detail: url,
              });
            }
          };
          const resp = await fetchWasm();
          if (!resp.ok) {
            throw new KiteStudioError({
              code: KiteErrorCode.InternalError,
              message: `Failed to load KITE Studio WebAssembly engine (${resp.status})`,
              detail: url,
            });
          }
          if (
            typeof WebAssembly.instantiateStreaming === 'function' &&
            (resp.headers?.get?.('content-type') || '').includes('application/wasm')
          ) {
            try {
              const res = await WebAssembly.instantiateStreaming(resp, {});
              instance = res.instance;
            } catch (_streamErr) {
              // Safari/iOS WebKit can reject instantiateStreaming on transient or SW-proxied responses;
              // fall back to full ArrayBuffer download + WebAssembly.instantiate.
              const retryResp = await fetchWasm();
              if (!retryResp.ok) {
                throw new KiteStudioError({
                  code: KiteErrorCode.InternalError,
                  message: `Failed to load KITE Studio WebAssembly engine (${retryResp.status})`,
                  detail: url,
                });
              }
              const bytes = await retryResp.arrayBuffer();
              const res = await WebAssembly.instantiate(bytes, {});
              instance = res.instance;
            }
          } else {
            const bytes = await resp.arrayBuffer();
            const res = await WebAssembly.instantiate(bytes, {});
            instance = res.instance;
          }
        }
        return instance.exports;
      } catch (err) {
        // Clear cached rejection so transient mobile network / WebKit glitches can recover on retry.
        if (this._exportsPromise === loadPromise) {
          this._exportsPromise = null;
        }
        throw err;
      }
    })();
    this._exportsPromise = loadPromise;
    return loadPromise;
  }

  async _rpc(cmd, reqObj = {}, binBytes = null) {
    const ex = await this._ensureWasm();
    const t0 = performance.now();
    ex.kite_set_epoch_ms(Date.now());

    const cmdBytes = textEncoder.encode(String(cmd));
    const jsonBytes = textEncoder.encode(JSON.stringify(reqObj ?? {}));
    const binU8 = binBytes ? toUint8Array(binBytes) : null;
    const binLen = binU8 ? binU8.byteLength : 0;

    const cmdPtr = ex.kite_alloc(cmdBytes.length);
    const jsonPtr = ex.kite_alloc(jsonBytes.length);
    const binPtr = binLen > 0 ? ex.kite_alloc(binLen) : 0;

    try {
      const memIn = new Uint8Array(ex.memory.buffer);
      memIn.set(cmdBytes, cmdPtr);
      memIn.set(jsonBytes, jsonPtr);
      if (binLen > 0) {
        memIn.set(binU8, binPtr);
      }

      const rc = ex.kite_rpc(cmdPtr, cmdBytes.length, jsonPtr, jsonBytes.length, binPtr, binLen);
      const memOut = new Uint8Array(ex.memory.buffer);
      const jPtr = ex.kite_res_json_ptr();
      const jLen = ex.kite_res_json_len();
      const bPtr = ex.kite_res_bin_ptr();
      const bLen = ex.kite_res_bin_len();

      const jsonStr = jLen > 0 ? textDecoder.decode(memOut.subarray(jPtr, jPtr + jLen)) : '{}';
      const outBin = bLen > 0 ? memOut.slice(bPtr, bPtr + bLen) : new Uint8Array(0);
      const parsed = JSON.parse(jsonStr);
      const elapsedMs = Math.max(0, Math.round(performance.now() - t0));

      if (rc !== 0) {
        throw new KiteStudioError({
          code: parsed?.code || KiteErrorCode.InternalError,
          message: parsed?.message || `WASM RPC ${cmd} failed`,
          field: parsed?.field || null,
          detail: parsed?.detail || null,
        });
      }

      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && parsed.compute_ms === 0) {
        parsed.compute_ms = elapsedMs;
      }

      return { data: parsed, bin: outBin, elapsedMs };
    } finally {
      ex.kite_dealloc(cmdPtr, cmdBytes.length);
      ex.kite_dealloc(jsonPtr, jsonBytes.length);
      if (binLen > 0) {
        ex.kite_dealloc(binPtr, binLen);
      }
    }
  }

  async _fetchBuiltinPdb(id) {
    const key = String(id || '').toUpperCase();
    if (this._rawPdbText.has(key)) return this._rawPdbText.get(key);
    let text;
    if (typeof this._fixtureLoader === 'function') {
      text = await this._fixtureLoader(key);
    } else {
      const url = `${this._dataBaseUrl}/${encodeURIComponent(key)}.pdb`;
      const resp = await fetch(url);
      if (!resp.ok) {
        throw new KiteStudioError({
          code: KiteErrorCode.ComplexNotFound,
          message: `Built-in reference structure ${key} could not be loaded (${resp.status})`,
        });
      }
      text = await resp.text();
    }
    this._rawPdbText.set(key, text);
    return text;
  }

  async _ensureBuiltinSeeded(id) {
    const key = String(id || '').toUpperCase();
    if (!BUILTIN_COMPLEX_IDS.includes(key) || this._seededFixtures.has(key)) return;
    const text = await this._fetchBuiltinPdb(key);
    const meta = {
      filename: `${key}.pdb`,
      content: text,
      id: key,
      format: 'pdb',
      preferred_ligand_res: null,
    };
    await this._rpc('upload_receptor', meta);
    this._rawReceptorMeta.set(key, meta);
    this._seededFixtures.add(key);
  }

  async _ensureAllBuiltinsSeeded() {
    if (this._allBuiltinsPromise) return this._allBuiltinsPromise;
    this._allBuiltinsPromise = Promise.all(
      BUILTIN_COMPLEX_IDS.map((id) => this._ensureBuiltinSeeded(id).catch(() => null))
    );
    return this._allBuiltinsPromise;
  }

  async getManifest() {
    const { data } = await this._rpc('get_manifest');
    if (data?.version) {
      this._manifestVersion = sanitizeFeedbackSemver(data.version);
    }
    return { ...data, transport: 'wasm-local', browser_only: true };
  }

  async listComplexes() {
    await this._ensureAllBuiltinsSeeded();
    const { data } = await this._rpc('list_complexes');
    return data;
  }

  async getRawPdbText(id) {
    const key = String(id || '').toUpperCase();
    if (this._rawPdbText.has(key)) {
      return this._rawPdbText.get(key);
    }
    if (BUILTIN_COMPLEX_IDS.includes(key)) {
      return this._fetchBuiltinPdb(key);
    }
    const { data } = await this._rpc('get_raw_pdb_text', { id });
    if (data?.text) {
      this._rawPdbText.set(key, data.text);
      return data.text;
    }
    return null;
  }

  async loadComplexPdb(id) {
    await this._ensureBuiltinSeeded(id);
    const requestId = nextRequestId();
    const t0 = performance.now();
    const { bin } = await this._rpc('load_complex_frame', { id, request_id: Number(requestId) });
    return decodeTopologyPayload(id, bin, performance.now() - t0);
  }

  async uploadReceptor({ filename, content, id = null, format = null, preferred_ligand_res = null }) {
    const payload = {
      filename,
      content,
      id: id ?? null,
      format: format ?? null,
      preferred_ligand_res: preferred_ligand_res ?? null,
    };
    const { data } = await this._rpc('upload_receptor', payload);
    const resolvedId = String(data?.summary?.id || id || '').toUpperCase();
    if (resolvedId && content) {
      this._rawPdbText.set(resolvedId, content);
      this._rawReceptorMeta.set(resolvedId, { ...payload, id: resolvedId });
    }
    return data;
  }

  async uploadLigands({ filename, content, format = null }) {
    const { data } = await this._rpc('upload_ligands', {
      filename,
      content,
      format: format ?? null,
    });
    if (Array.isArray(data?.added) && content) {
      data.added.forEach((item, idx) => {
        if (item?.ligand_id) {
          this._rawLigandUploads.set(item.ligand_id, {
            filename: filename || `${item.name || item.ligand_id}.sdf`,
            content,
            format: format ?? null,
            itemIndex: idx,
            expectedFnv1aHex: item.fnv1a_hex ?? null,
            expectedFormula: item.formula ?? null,
            expectedHeavyAtomCount: Number.isInteger(item.heavy_atom_count)
              ? item.heavy_atom_count
              : null,
          });
        }
      });
    }
    return data;
  }

  async listLigands() {
    const { data } = await this._rpc('list_ligands');
    return data;
  }

  async removeLigand(ligandId) {
    const id = String(ligandId || '');
    const { data } = await this._rpc('remove_ligand', { ligand_id: id });
    this._rawLigandUploads.delete(id);
    return Boolean(data?.removed);
  }

  async clearLigands() {
    const { data } = await this._rpc('clear_ligands');
    this._rawLigandUploads.clear();
    return Number(data?.cleared || 0);
  }

  async resetWorkspace() {
    const { data } = await this._rpc('reset_workspace');
    this._rawPdbText.clear();
    this._rawReceptorMeta.clear();
    this._rawLigandUploads.clear();
    this._seededFixtures.clear();
    this._allBuiltinsPromise = null;
    return typeof data === 'object' && data !== null ? data : { epoch: Number(data || 1) };
  }

  async getReceptorPrep(id, prepConfig = null, gridBox = null) {
    await this._ensureBuiltinSeeded(id);
    const { data } = await this._rpc('get_receptor_prep', {
      id,
      prep_config: prepConfig ?? null,
      grid_box: gridBox && Array.isArray(gridBox.center) && Array.isArray(gridBox.size) ? gridBox : null,
    });
    return data;
  }

  async autoGridBox(id, padding = 4.0) {
    await this._ensureBuiltinSeeded(id);
    const { data } = await this._rpc('auto_grid_box', { id, padding: Number(padding) || 4.0 });
    return data;
  }

  async wholeReceptorGridBox(id, padding = 4.0) {
    await this._ensureBuiltinSeeded(id);
    const { data } = await this._rpc('whole_receptor_grid_box', { id, padding: Number(padding) || 4.0 });
    return data;
  }

  async setGridBox(id, gridBox) {
    await this._ensureBuiltinSeeded(id);
    const { data } = await this._rpc('set_grid_box', { id, grid_box: gridBox });
    return data;
  }

  async resolveCampaign(spec) {
    await this._ensureAllBuiltinsSeeded();
    const normalized = normalizeMultiProteinBatchSpec(spec);
    validateMultiProteinBatchSpecClient(normalized);
    const { data } = await this._rpc('resolve_campaign', normalized);
    return data;
  }

  // ── Tab 2: Analyze & 3D (Full Compiled Rust WASM Parity) ──────────────────

  async analyzeInteractions(id, centeredCoords = null, ligandId = null, options = null) {
    await this._ensureBuiltinSeeded(id);
    const ligandTargetMode = options?.ligandTargetMode ?? options?.ligand_target_mode ?? null;
    const { data } = await this._rpc('analyze_interactions', {
      id,
      ligand_id: ligandId ?? null,
      centered_ligand_coords: normalizeCoordsArg(centeredCoords),
      ligand_target_mode: ligandTargetMode,
    });
    return data;
  }

  async getComplexSequence(id, options = {}) {
    await this._ensureBuiltinSeeded(id);
    const ligandId = options?.ligandId ?? options?.ligand_id ?? null;
    const centeredCoords = options?.centeredCoords ?? options?.centeredLigandCoords ?? null;
    const ligandTargetMode = options?.ligandTargetMode ?? options?.ligand_target_mode ?? null;
    const { data } = await this._rpc('get_complex_sequence', {
      id,
      ligand_id: ligandId ?? null,
      centered_ligand_coords: normalizeCoordsArg(centeredCoords),
      ligand_target_mode: ligandTargetMode,
    });
    return data;
  }

  async getInteractionDiagram2d(id, options = {}) {
    await this._ensureBuiltinSeeded(id);
    const ligandId = options?.ligandId ?? options?.ligand_id ?? null;
    const centeredCoords = options?.centeredCoords ?? options?.centeredLigandCoords ?? null;
    const ligandTargetMode = options?.ligandTargetMode ?? options?.ligand_target_mode ?? null;
    const { data } = await this._rpc('get_interaction_diagram_2d', {
      id,
      ligand_id: ligandId ?? null,
      centered_ligand_coords: normalizeCoordsArg(centeredCoords),
      ligand_target_mode: ligandTargetMode,
    });
    return data;
  }

  async measureGeometry(req) {
    if (req?.complex_id) await this._ensureBuiltinSeeded(req.complex_id);
    const normalized = normalizeMeasureGeometryRequest(req);
    validateMeasureGeometryRequestClient(normalized);
    const { data } = await this._rpc('measure_geometry', normalized);
    return data;
  }

  async superposeComplexes(req) {
    if (req?.reference_id) await this._ensureBuiltinSeeded(req.reference_id);
    if (req?.mobile_id) await this._ensureBuiltinSeeded(req.mobile_id);
    const normalized = normalizeSuperposeRequest(req);
    validateSuperposeRequestClient(normalized);
    const { data } = await this._rpc('superpose_complexes', normalized);
    return data;
  }

  async mutateResidue(req) {
    if (req?.complex_id) await this._ensureBuiltinSeeded(req.complex_id);
    const { data } = await this._rpc('mutate_residue', req);
    return data;
  }

  async runAlanineScan(req) {
    if (req?.complex_id) await this._ensureBuiltinSeeded(req.complex_id);
    const { data } = await this._rpc('run_alanine_scan', req);
    return data;
  }

  async discoverPockets(req) {
    if (req?.complex_id) await this._ensureBuiltinSeeded(req.complex_id);
    const { data } = await this._rpc('discover_pockets', req);
    return data;
  }

  async trackMdCrypticPockets(req) {
    const { data } = await this._rpc('track_md_cryptic_pockets', req);
    return data;
  }

  async analyzeMedchem(req) {
    if (req?.complex_id) await this._ensureBuiltinSeeded(req.complex_id);
    const { data } = await this._rpc('analyze_medchem', req);
    return data;
  }

  async mutateLigandRgroup(req) {
    if (req?.complex_id) await this._ensureBuiltinSeeded(req.complex_id);
    const { data } = await this._rpc('mutate_ligand_rgroup', req);
    return data;
  }

  async exportMdMedoidsToEnsemble(req) {
    const { data } = await this._rpc('export_md_medoids_to_ensemble', req);
    return data;
  }

  async extractPharmacophore(req) {
    if (req?.complex_id) await this._ensureBuiltinSeeded(req.complex_id);
    const { data } = await this._rpc('extract_pharmacophore', req);
    return data;
  }

  async screenPharmacophoreLibrary(req) {
    const { data } = await this._rpc('screen_pharmacophore_library', req);
    return data;
  }

  async analyzeHydrosite(req) {
    if (req?.complex_id) await this._ensureBuiltinSeeded(req.complex_id);
    const { data } = await this._rpc('analyze_hydrosite', req);
    return data;
  }

  async analyzePoseStrain(req) {
    if (req?.complex_id) await this._ensureBuiltinSeeded(req.complex_id);
    const { data } = await this._rpc('analyze_pose_strain', req);
    return data;
  }

  async analyzeProtonationSensitivity(req) {
    if (req?.complex_id) await this._ensureBuiltinSeeded(req.complex_id);
    const { data } = await this._rpc('analyze_protonation_sensitivity', req);
    return data;
  }

  async computeMolecularSurface(req) {
    if (req?.complex_id) await this._ensureBuiltinSeeded(req.complex_id);
    const normalized = normalizeMolecularSurfaceRequest(req);
    const requestId = nextRequestId();
    const { bin } = await this._rpc('compute_molecular_surface', {
      request: normalized,
      request_id: Number(requestId),
    });
    return decodeMeshChunkFrame(bin, { verifyChecksum: true });
  }

  async comparePoses(req) {
    if (req?.complex_id) await this._ensureBuiltinSeeded(req.complex_id);
    const { data } = await this._rpc('compare_poses', req);
    return data;
  }

  // ── Live Browser CORS Online DB Hub (RCSB, AlphaFold, PubChem, ChEMBL, PDBe) ──

  async fetchOnlineStructure(req = {}) {
    const t0 = performance.now();
    const src = String(req?.source || 'rcsb_pdb').trim().toLowerCase();
    const rawQuery = String(req?.query || '').trim();
    if (!rawQuery) {
      throw new KiteStudioError({
        code: KiteErrorCode.InvalidDockingConfig,
        field: 'query',
        message: 'Enter a 4-letter PDB ID (e.g. 2HYY) or UniProt accession (e.g. P00519).',
      });
    }

    if (src === 'alphafold' || src === 'afdb') {
      const acc = rawQuery.toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      const metaUrl = `https://alphafold.ebi.ac.uk/api/prediction/${encodeURIComponent(acc)}`;
      const metaResp = await fetch(metaUrl);
      if (!metaResp.ok) {
        throw new KiteStudioError({
          code: KiteErrorCode.ComplexNotFound,
          message: `AlphaFold DB prediction not found for ${acc} (HTTP ${metaResp.status}).`,
        });
      }
      const arr = await metaResp.json();
      const first = Array.isArray(arr) ? arr[0] : arr;
      const pdbUrl = first?.pdbUrl || first?.cifUrl;
      if (!pdbUrl) {
        throw new KiteStudioError({
          code: KiteErrorCode.ComplexNotFound,
          message: `AlphaFold DB returned no downloadable structure URL for ${acc}.`,
        });
      }
      const structResp = await fetch(pdbUrl);
      if (!structResp.ok) {
        throw new KiteStudioError({
          code: KiteErrorCode.ComplexNotFound,
          message: `Failed to download AlphaFold structure (${structResp.status}).`,
        });
      }
      const content = await structResp.text();
      const isCif = /\.cif(\?|$)/i.test(pdbUrl);
      const id = `AF_${acc}`;
      const uploaded = await this.uploadReceptor({
        filename: isCif ? `${id}.cif` : `${id}.pdb`,
        content,
        id,
        format: isCif ? 'mmcif' : 'pdb',
      });
      return {
        source: 'alphafold',
        resolved_id: uploaded.summary.id,
        title: first?.uniprotDescription || uploaded.summary.title || `AlphaFold ${acc}`,
        source_url: pdbUrl,
        is_alphafold: true,
        summary: uploaded.summary,
        compute_ms: Math.max(1, Math.round(performance.now() - t0)),
      };
    }

    // Default: RCSB PDB (try .pdb first, fall back to .cif for large structures)
    const pdbId = rawQuery.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (pdbId.length !== 4) {
      throw new KiteStudioError({
        code: KiteErrorCode.InvalidDockingConfig,
        field: 'query',
        message: `Expected a 4-character RCSB PDB ID (got "${rawQuery}").`,
      });
    }
    let sourceUrl = `https://files.rcsb.org/download/${pdbId}.pdb`;
    let format = 'pdb';
    let resp = await fetch(sourceUrl);
    if (!resp.ok) {
      sourceUrl = `https://files.rcsb.org/download/${pdbId}.cif`;
      format = 'mmcif';
      resp = await fetch(sourceUrl);
    }
    if (!resp.ok) {
      throw new KiteStudioError({
        code: KiteErrorCode.ComplexNotFound,
        message: `RCSB PDB entry ${pdbId} could not be fetched (HTTP ${resp.status}).`,
      });
    }
    const content = await resp.text();
    const uploaded = await this.uploadReceptor({
      filename: format === 'mmcif' ? `${pdbId}.cif` : `${pdbId}.pdb`,
      content,
      id: pdbId,
      format,
    });
    return {
      source: 'rcsb_pdb',
      resolved_id: uploaded.summary.id,
      title: uploaded.summary.title || pdbId,
      source_url: sourceUrl,
      is_alphafold: false,
      summary: uploaded.summary,
      compute_ms: Math.max(1, Math.round(performance.now() - t0)),
    };
  }

  async fetchOnlineLigand(req = {}) {
    const t0 = performance.now();
    const query = String(req?.query || '').trim();
    if (!query) {
      throw new KiteStudioError({
        code: KiteErrorCode.InvalidDockingConfig,
        field: 'query',
        message: 'Enter a PubChem compound name, CID, or SMILES.',
      });
    }
    const rawKind = String(req?.query_kind || '').trim().toLowerCase();
    const isAuto = rawKind !== 'cid' && rawKind !== 'smiles' && rawKind !== 'name';
    const kind = classifyPubchemQueryKind(rawKind, query);

    const tryFetchSdf = async (k, qStr, record3d) => {
      const url = buildPubchemSdfUrl(k, qStr, record3d);
      const resp = await fetch(url);
      if (!resp.ok) {
        return { ok: false, status: resp.status, url };
      }
      const txt = await resp.text();
      if (!txt.includes('V2000') && !txt.includes('V3000')) {
        return { ok: false, status: 422, url, reason: 'PubChem response did not contain a V2000/V3000 SDF block' };
      }
      return { ok: true, txt, url };
    };

    const parentSmiles = kind === 'smiles' ? desaltSmilesParent(query) : null;
    let fetched = null;
    let lastErrStatus = 404;

    // 1) Prefer 3D conformer; for salt SMILES try desalted parent 3D before falling back to flat 2D
    const r1 = await tryFetchSdf(kind, query, true);
    if (r1.ok) {
      fetched = { sdfText: r1.txt, is3d: true, sourceUrl: r1.url };
    } else {
      lastErrStatus = r1.status;
      if (parentSmiles) {
        const rSalt3d = await tryFetchSdf('smiles', parentSmiles, true);
        if (rSalt3d.ok) {
          fetched = { sdfText: rSalt3d.txt, is3d: true, sourceUrl: rSalt3d.url };
        }
      }
    }

    // 2) If `auto` guessed `smiles` on a chemical name like `(2R)-...` and 3D failed, retry `name` 3D first
    if (!fetched && isAuto && kind === 'smiles') {
      const rName3d = await tryFetchSdf('name', query, true);
      if (rName3d.ok) {
        fetched = { sdfText: rName3d.txt, is3d: true, sourceUrl: rName3d.url };
      }
    }

    // 3) Last resort: 2D SDF fallback (desalted parent for salt SMILES, then primary kind / auto-name)
    if (!fetched) {
      if (parentSmiles) {
        const rSalt2d = await tryFetchSdf('smiles', parentSmiles, false);
        if (rSalt2d.ok) {
          fetched = { sdfText: rSalt2d.txt, is3d: false, sourceUrl: rSalt2d.url };
        }
      }
      if (!fetched) {
        const r2d = await tryFetchSdf(kind, query, false);
        if (r2d.ok) {
          fetched = { sdfText: r2d.txt, is3d: false, sourceUrl: r2d.url };
        } else {
          lastErrStatus = r2d.status;
          if (isAuto && kind === 'smiles') {
            const rName2d = await tryFetchSdf('name', query, false);
            if (rName2d.ok) {
              fetched = { sdfText: rName2d.txt, is3d: false, sourceUrl: rName2d.url };
            }
          }
        }
      }
    }

    if (!fetched) {
      throw new KiteStudioError({
        code: KiteErrorCode.LigandNotFound,
        message: `PubChem returned HTTP ${lastErrStatus} for "${query}".`,
      });
    }

    // Replace numeric PubChem CID title line with human-friendly label when provided or queried by name
    let sdfText = fetched.sdfText;
    const explicitLabel = String(req?.label || '').trim();
    const titleOverride = explicitLabel || (kind === 'name' ? query : '');
    if (titleOverride) {
      const nlIdx = sdfText.indexOf('\n');
      if (nlIdx >= 0) {
        sdfText = `${titleOverride}${sdfText.slice(nlIdx)}`;
      }
    }

    const safeStem = String(explicitLabel || query)
      .replace(/[^A-Za-z0-9._-]+/g, '_')
      .slice(0, 40) || 'pubchem_lig';
    const up = await this.uploadLigands({
      filename: `${safeStem}.sdf`,
      content: sdfText,
      format: 'sdf',
    });
    const addedItems = Array.isArray(up?.added)
      ? up.added
      : Array.isArray(up?.ligands)
        ? up.ligands
        : [];
    const ligandIds = addedItems.map((l) => l?.ligand_id || l?.id).filter(Boolean);
    return {
      query,
      source_url: fetched.sourceUrl,
      is_3d_conformer: fetched.is3d,
      added_count: Number(up?.added_count ?? addedItems.length),
      ligand_ids: ligandIds,
      compute_ms: Math.max(1, Math.round(performance.now() - t0)),
    };
  }

  async searchChemblActives(req = {}) {
    const t0 = performance.now();
    const query = String(req?.query || '').trim();
    const limit = Math.max(1, Math.min(50, Number(req?.limit || 12)));
    if (!query) {
      throw new KiteStudioError({
        code: KiteErrorCode.InvalidDockingConfig,
        field: 'query',
        message: 'Enter a target gene name or ChEMBL target ID (e.g. ABL1 or CHEMBL1862).',
      });
    }
    let targetId = '';
    let targetName = query;
    let organism = '';
    if (/^CHEMBL\d+$/i.test(query)) {
      const tid = query.toUpperCase();
      const tResp = await fetch(
        `https://www.ebi.ac.uk/chembl/api/data/target/${encodeURIComponent(tid)}.json?only=target_chembl_id,pref_name,organism,target_type`
      );
      if (tResp.ok) {
        const tJson = await tResp.json();
        targetId = tJson?.target_chembl_id || tid;
        targetName = tJson?.pref_name || tid;
        organism = tJson?.organism || '';
      } else {
        targetId = tid;
      }
    } else {
      const sResp = await fetch(
        `https://www.ebi.ac.uk/chembl/api/data/target/search.json?q=${encodeURIComponent(query)}&limit=15&only=target_chembl_id,pref_name,organism,target_type`
      );
      if (!sResp.ok) {
        throw new KiteStudioError({
          code: KiteErrorCode.InternalError,
          message: `ChEMBL target search failed (HTTP ${sResp.status}).`,
        });
      }
      const sJson = await sResp.json();
      const targets = Array.isArray(sJson?.targets) ? sJson.targets : [];
      const best =
        targets.find((t) => /single protein/i.test(t?.target_type || '') && /homo sapiens/i.test(t?.organism || '')) ||
        targets.find((t) => /single protein/i.test(t?.target_type || '')) ||
        targets[0];
      if (!best?.target_chembl_id) {
        throw new KiteStudioError({
          code: KiteErrorCode.ComplexNotFound,
          message: `No ChEMBL target matched "${query}".`,
        });
      }
      targetId = best.target_chembl_id;
      targetName = best.pref_name || targetId;
      organism = best.organism || '';
    }

    const actUrl =
      `https://www.ebi.ac.uk/chembl/api/data/activity.json?target_chembl_id=${encodeURIComponent(targetId)}` +
      `&standard_type__in=IC50,Ki,Kd&pchembl_value__gte=6.0&standard_relation=%3D&order_by=-pchembl_value&limit=${Math.min(100, limit * 3)}` +
      `&only=molecule_chembl_id,molecule_pref_name,canonical_smiles,standard_type,standard_value,standard_units,pchembl_value`;
    const actResp = await fetch(actUrl);
    if (!actResp.ok) {
      throw new KiteStudioError({
        code: KiteErrorCode.InternalError,
        message: `ChEMBL bioactivity query failed (HTTP ${actResp.status}).`,
      });
    }
    const actJson = await actResp.json();
    const seen = new Set();
    const compounds = [];
    for (const item of Array.isArray(actJson?.activities) ? actJson.activities : []) {
      const mid = String(item?.molecule_chembl_id || '').trim();
      const smi = String(item?.canonical_smiles || '').trim();
      const pchembl = Number(item?.pchembl_value);
      if (!mid || !smi || !Number.isFinite(pchembl) || seen.has(mid)) continue;
      seen.add(mid);
      const rawVal = Number(item?.standard_value);
      const units = String(item?.standard_units || 'nM');
      const valNm =
        Number.isFinite(rawVal) && units === 'nM'
          ? rawVal
          : Number.isFinite(rawVal) && units === 'uM'
            ? rawVal * 1000
            : Math.pow(10, 9 - pchembl);
      compounds.push({
        molecule_chembl_id: mid,
        pref_name: item?.molecule_pref_name || mid,
        standard_type: item?.standard_type || 'IC50',
        standard_value_nm: Number(valNm.toFixed(2)),
        pchembl_value: Number(pchembl.toFixed(2)),
        canonical_smiles: smi,
      });
      if (compounds.length >= limit) break;
    }
    compounds.sort((a, b) => b.pchembl_value - a.pchembl_value);
    return {
      query,
      target_chembl_id: targetId,
      target_name: targetName,
      organism,
      compounds,
      compute_ms: Math.max(1, Math.round(performance.now() - t0)),
    };
  }

  async loadDensityMap(req = {}) {
    if (req?.complex_id) await this._ensureBuiltinSeeded(req.complex_id);
    const payload = { ...(req || {}) };
    const sourceKind = String(payload.source_kind || 'pdbe_auto').trim().toLowerCase();
    if (
      (sourceKind === 'pdbe_auto' || sourceKind === 'pdbe' || sourceKind === 'auto' || sourceKind === '') &&
      !payload.map_base64
    ) {
      const pdb4 = String(payload.pdb_id || payload.complex_id || '')
        .trim()
        .toLowerCase()
        .slice(0, 4);
      if (!/^[a-z0-9]{4}$/.test(pdb4)) {
        throw new KiteStudioError({
          code: KiteErrorCode.InvalidDockingConfig,
          field: 'pdb_id',
          message: `PDBe density auto-fetch requires a 4-character PDB ID (got "${pdb4}").`,
        });
      }
      const url2fofc = `https://www.ebi.ac.uk/pdbe/coordinates/files/${pdb4}.ccp4`;
      const resp2fofc = await fetch(url2fofc);
      if (!resp2fofc.ok) {
        throw new KiteStudioError({
          code: KiteErrorCode.ComplexNotFound,
          message: `PDBe 2Fo-Fc electron density map unavailable for ${pdb4.toUpperCase()} (HTTP ${resp2fofc.status}).`,
        });
      }
      const mapBytes = new Uint8Array(await resp2fofc.arrayBuffer());
      payload.source_kind = 'local_ccp4';
      payload.map_base64 = uint8ToBase64(mapBytes);
      payload.map_filename = `${pdb4}.ccp4`;

      try {
        const diffResp = await fetch(`https://www.ebi.ac.uk/pdbe/coordinates/files/${pdb4}_diff.ccp4`);
        if (diffResp.ok) {
          const diffBytes = new Uint8Array(await diffResp.arrayBuffer());
          payload.diff_map_base64 = uint8ToBase64(diffBytes);
          payload.diff_map_filename = `${pdb4}_diff.ccp4`;
        }
      } catch {
        // Difference map is optional
      }
    }
    const { data } = await this._rpc('load_density_map', payload);
    return data;
  }

  async recontourDensityMap(req) {
    const { data } = await this._rpc('recontour_density_map', req);
    return data;
  }

  // ── Tab 4: In-Memory Rust MD Trajectory Analysis ──────────────────────────

  async pickMdFile() {
    // Returning null signals workbench.js to open the native browser <input type="file"> picker.
    return null;
  }

  async openMdSession() {
    throw new KiteStudioError({
      code: KiteErrorCode.InvalidDockingConfig,
      message: 'In the browser Web App, pick local .gro/.pdb and .xtc/.dcd files via the file buttons (processed 100% locally in browser memory).',
    });
  }

  async uploadMdSession(req) {
    const keepRaw = req?.keep_pocket_waters_angstrom ?? req?.keepPocketWatersAngstrom ?? null;
    const keepPocket =
      keepRaw != null && Number.isFinite(Number(keepRaw)) && Number(keepRaw) > 0
        ? Number(keepRaw)
        : null;
    const rawBin = req?.trajectory_bytes ?? req?.trajectoryBytes ?? null;
    const payload = {
      topology_filename: String(req?.topology_filename ?? req?.topologyFilename ?? 'topology.pdb'),
      topology_content: String(req?.topology_content ?? req?.topologyContent ?? ''),
      trajectory_filename: req?.trajectory_filename ?? req?.trajectoryFilename ?? null,
      trajectory_base64: rawBin ? null : (req?.trajectory_base64 ?? req?.trajectoryBase64 ?? null),
      strip_solvent: req?.strip_solvent ?? req?.stripSolvent ?? true,
      ligand_res: req?.ligand_res ?? req?.ligandRes ?? null,
      keep_pocket_waters_angstrom: keepPocket,
    };
    const { data } = await this._rpc('upload_md_session', payload, rawBin);
    return data;
  }

  async listMdSessions() {
    const { data } = await this._rpc('list_md_sessions');
    return data;
  }

  async closeMdSession(sessionId) {
    const { data } = await this._rpc('close_md_session', { session_id: String(sessionId || '') });
    return Boolean(data?.closed);
  }

  async getMdTopologyPdb(sessionId) {
    const { data } = await this._rpc('get_md_topology_pdb', { session_id: String(sessionId || '') });
    return String(data?.pdb || '');
  }

  async getMdFrame(
    sessionId,
    frameIndex = 0,
    alignMode = MdAlignMode.Ca,
    smoothWindow = 0,
    referenceFrame = null
  ) {
    const requestId = nextRequestId();
    const smooth = Math.max(0, Math.min(15, Math.trunc(Number(smoothWindow) || 0)));
    const refOpt =
      referenceFrame !== null && referenceFrame !== undefined && Number.isFinite(Number(referenceFrame))
        ? Math.max(0, Math.trunc(Number(referenceFrame)))
        : null;
    const { bin } = await this._rpc('get_md_frame', {
      session_id: String(sessionId || ''),
      frame_index: Number(frameIndex) || 0,
      align_mode: String(alignMode || MdAlignMode.Ca),
      smooth_window: smooth,
      reference_frame: refOpt,
      request_id: Number(requestId),
    });
    return decodeTrajectoryFrame(bin, { verifyChecksum: true });
  }

  async analyzeMdTrajectory(req) {
    const normalized = normalizeMdAnalyzeRequest(req);
    const { data } = await this._rpc('analyze_md_trajectory', normalized);
    return data;
  }

  async computeMdGeometrySeries(req) {
    const normalized = normalizeMdGeometrySeriesRequest(req);
    const { data } = await this._rpc('compute_md_geometry_series', normalized);
    return data;
  }

  async scoreMdBindingEnergy(req) {
    const normalized = normalizeMdBindingEnergyRequest(req);
    const { data } = await this._rpc('score_md_binding_energy', normalized);
    return data;
  }

  async parseMdThermodynamics(req) {
    const { data } = await this._rpc('parse_md_thermodynamics', req || {});
    return data;
  }

  async compareMdReports(req) {
    const { data } = await this._rpc('compare_md_reports', req || {});
    return data;
  }

  async exportMdCsv(sessionId, kind = MdExportKind.TimeSeries, opts = null) {
    const k = Object.values(MdExportKind).includes(kind) ? kind : MdExportKind.TimeSeries;
    const expectedRev =
      opts?.expectedReportRevision != null && Number.isFinite(Number(opts.expectedReportRevision))
        ? Math.max(0, Math.trunc(Number(opts.expectedReportRevision)))
        : null;
    const { data, bin } = await this._rpc('export_md_csv', {
      session_id: String(sessionId || ''),
      kind: k,
      expected_report_revision: expectedRev,
    });
    const isPdb = k === MdExportKind.ClusterMedoidsPdb;
    return {
      filename: data?.filename || (isPdb ? `${sessionId}_cluster_medoids.pdb` : `${sessionId}_${k}.csv`),
      mimeType: data?.mime || (isPdb ? 'chemical/x-pdb; charset=utf-8' : 'text/csv; charset=utf-8'),
      bytes: bin,
    };
  }

  async snapshotMdFrameToComplex(sessionId, frameIndex = 0, alignMode = MdAlignMode.Ca, opts = {}) {
    const { data } = await this._rpc('snapshot_md_frame_to_complex', {
      session_id: String(sessionId || ''),
      frame_index: Number(frameIndex) || 0,
      align_mode: String(alignMode || MdAlignMode.Ca),
      ephemeral: Boolean(opts?.ephemeral),
    });
    return data;
  }

  // ── Projects (.kiteproj Archives in Browser Memory) ───────────────────────

  async _toProjectBytes(fileOrBytes) {
    if (fileOrBytes && typeof fileOrBytes.arrayBuffer === 'function') {
      return new Uint8Array(await fileOrBytes.arrayBuffer());
    }
    return toUint8Array(fileOrBytes);
  }

  async getProjectAudit() {
    const { data } = await this._rpc('get_project_audit');
    return data;
  }

  async saveProject(req = {}) {
    const { data: summary, bin: bytes } = await this._rpc('save_project', req || {});
    const safeTitle = String(req?.title || summary?.title || 'kite_project')
      .replace(/[^A-Za-z0-9._-]+/g, '_')
      .slice(0, 48) || 'kite_project';
    const filename = safeTitle.endsWith('.kiteproj') ? safeTitle : `${safeTitle}.kiteproj`;
    const payloadBytes = toUint8Array(bytes);
    const ok = triggerBrowserDownload(filename, 'application/vnd.kite-studio.project+zip', payloadBytes);
    if (!ok) {
      return {
        saved: false,
        persisted_confirmed: false,
        cancelled: false,
        save_outcome: 'failed',
        bytes_written: 0,
        path: filename,
        summary,
        error: 'Browser download initiation failed.',
      };
    }
    return {
      saved: true,
      persisted_confirmed: false,
      cancelled: false,
      save_outcome: 'browser_download_started',
      bytes_written: payloadBytes.byteLength,
      path: filename,
      summary,
      bytes: payloadBytes,
    };
  }

  async inspectProject(fileOrBytes) {
    const bytes = await this._toProjectBytes(fileOrBytes);
    const { data } = await this._rpc('inspect_project', {}, bytes);
    return data;
  }

  async loadProject(fileOrBytes = null) {
    const bytes = await this._toProjectBytes(fileOrBytes);
    if (!bytes.byteLength) {
      throw new KiteStudioError({
        code: KiteErrorCode.InvalidProjectArchive,
        message: 'Select a .kiteproj archive file to open.',
      });
    }
    const { data: response } = await this._rpc('load_project', {}, bytes);
    this._rawPdbText.clear();
    return {
      loaded: true,
      cancelled: false,
      path: fileOrBytes?.name || 'project.kiteproj',
      response,
    };
  }

  // ── Tab 5 Affinity Stats & Browser File Export / Feedback ─────────────────

  async evaluateAffinityBenchmark(req) {
    const { data } = await this._rpc('evaluate_affinity_benchmark', req);
    return data;
  }

  async saveExportedFile({ filename, bytes, mimeType = 'application/octet-stream' } = {}) {
    const payloadBytes = toUint8Array(bytes);
    const ok = triggerBrowserDownload(filename, mimeType, payloadBytes);
    return {
      saved: ok,
      persisted_confirmed: false,
      cancelled: false,
      save_outcome: ok ? 'browser_download_started' : 'failed',
      bytes_written: ok ? payloadBytes.byteLength : 0,
      path: filename || 'export.bin',
      ...(ok ? {} : { error: 'Browser download initiation failed.' }),
    };
  }

  async openExternalUrl(url) {
    if (!isAllowedExternalUrl(url)) {
      throw new KiteStudioError({
        code: KiteErrorCode.InvalidDockingConfig,
        field: 'url',
        message: 'Only https:// external links are permitted.',
      });
    }
    if (typeof window !== 'undefined' && typeof window.open === 'function') {
      window.open(url, '_blank', 'noopener,noreferrer');
      return true;
    }
    return false;
  }

  async _resolveFeedbackAppVersion() {
    if (this._manifestVersion) return this._manifestVersion;
    try {
      const m = await this.getManifest();
      if (m?.version) {
        this._manifestVersion = sanitizeFeedbackSemver(m.version);
        return this._manifestVersion;
      }
    } catch {
      // Fallback to compiled web app version if worker is not initialized yet.
    }
    return DEFAULT_WASM_APP_VERSION;
  }

  async getOfflinePolicyStatus() {
    return {
      offline_enforced: false,
      source: 'browser',
      policy_path: null,
      feedback_endpoint_configured: true,
      feedback_endpoint_host: FEEDBACK_ENDPOINT_HOST,
      previous_crash_detected: false,
      previous_crash_version: null,
    };
  }

  async previewSanitizedDiagnostics(req = {}) {
    const appVersion = await this._resolveFeedbackAppVersion();
    const rawRenderer = String(req?.renderer || 'unknown').trim().toLowerCase();
    const renderer = ALLOWED_FEEDBACK_RENDERERS.has(rawRenderer) ? rawRenderer : 'unknown';
    const rawTab = String(req?.active_tab ?? req?.activeTab ?? 'unknown').trim().toLowerCase();
    const activeTab = ALLOWED_FEEDBACK_TABS.has(rawTab) ? rawTab : 'unknown';
    const rawOp = String(req?.operation || 'unknown').trim().toLowerCase();
    const operation = ALLOWED_FEEDBACK_OPERATIONS.has(rawOp) ? rawOp : 'unknown';
    const rawEngine = req?.engine ? String(req.engine).trim().toLowerCase() : '';
    const engine = ALLOWED_FEEDBACK_ENGINES.has(rawEngine) ? rawEngine : null;
    const errorCode = sanitizeFeedbackErrorCode(req?.error_code ?? req?.errorCode ?? null);

    const diag = {
      schema: 1,
      app_version: appVersion,
      os: detectCoarseBrowserOs(),
      os_major: 'browser',
      arch: 'wasm32',
      renderer,
      gpu_vendor: sanitizeFeedbackGpuVendor(req?.gpu_vendor ?? req?.gpuVendor),
      active_tab: activeTab,
      operation,
      engine,
      error_code: errorCode,
    };
    if (req?.include_installed_engines) {
      diag.installed_engines = ['vina'];
    }
    return diag;
  }

  async submitBugReport(req = {}) {
    const appVersion = await this._resolveFeedbackAppVersion();
    const includeDiag = req?.include_diagnostics !== false;
    const diagnostics = includeDiag ? await this.previewSanitizedDiagnostics(req) : null;
    const description = String(req?.description || '').trim().slice(0, 4000);
    const contactEmail = String(req?.contact_email || '').trim().slice(0, 160);
    if (!description && !diagnostics?.error_code) {
      throw new KiteStudioError({
        code: KiteErrorCode.InvalidDockingConfig,
        message: 'Description or structured error code is required.',
      });
    }
    const wirePayload = {
      schema: 1,
      app_version: appVersion,
      description,
      idempotency_key: normalizeFeedbackIdempotencyKey(req?.idempotency_key, 'bug'),
    };
    if (contactEmail) {
      wirePayload.contact_email = contactEmail;
    }
    if (diagnostics) {
      wirePayload.diagnostics = diagnostics;
    }

    const resp = await fetch(`${FEEDBACK_ENDPOINT}/v1/bug`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(wirePayload),
    });
    const body = await resp.json().catch(() => null);
    if (!resp.ok || !body || body.ok !== true) {
      const detail = body?.error ? `: ${body.error}` : '';
      throw new KiteStudioError({
        code: KiteErrorCode.InternalError,
        message: `Feedback server returned HTTP ${resp.status}${detail || ' (missing valid JSON acknowledgement)'}.`,
      });
    }
    const receiptId = typeof body.receipt_id === 'string' ? body.receipt_id.trim() : '';
    if (!receiptId) {
      throw new KiteStudioError({
        code: KiteErrorCode.InternalError,
        message: 'Feedback server acknowledged request without a valid receipt_id.',
      });
    }
    return {
      submitted: true,
      receipt_id: receiptId,
      deduplicated: Boolean(body.deduplicated),
      endpoint_host: FEEDBACK_ENDPOINT_HOST,
      diagnostics_included: Boolean(diagnostics),
    };
  }

  async submitUsageSurvey(req = {}) {
    const appVersion = await this._resolveFeedbackAppVersion();
    const usageCategory = String(req?.usage_category || '').trim().toLowerCase();
    if (!ALLOWED_FEEDBACK_CATEGORIES.has(usageCategory)) {
      throw new KiteStudioError({
        code: KiteErrorCode.InvalidDockingConfig,
        message: 'Invalid usage survey category.',
      });
    }
    const institution = String(req?.institution || '').trim().slice(0, 160);
    const country = String(req?.country || '').trim().slice(0, 80);
    const workflows = Array.isArray(req?.primary_workflows)
      ? Array.from(
          new Set(
            req.primary_workflows
              .map((w) => String(w || '').trim().toLowerCase())
              .filter((w) => ALLOWED_FEEDBACK_WORKFLOWS.has(w))
          )
        )
      : [];
    const wirePayload = {
      schema: 1,
      app_version: appVersion,
      usage_category: usageCategory,
      idempotency_key: normalizeFeedbackIdempotencyKey(req?.idempotency_key, 'surv'),
    };
    if (institution) wirePayload.institution = institution;
    if (country) wirePayload.country = country;
    if (workflows.length > 0) wirePayload.primary_workflows = workflows;

    const resp = await fetch(`${FEEDBACK_ENDPOINT}/v1/survey`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(wirePayload),
    });
    const body = await resp.json().catch(() => null);
    if (!resp.ok || !body || body.ok !== true) {
      const detail = body?.error ? `: ${body.error}` : '';
      throw new KiteStudioError({
        code: KiteErrorCode.InternalError,
        message: `Survey server returned HTTP ${resp.status}${detail || ' (missing valid JSON acknowledgement)'}.`,
      });
    }
    const receiptId = typeof body.receipt_id === 'string' ? body.receipt_id.trim() : '';
    if (!receiptId) {
      throw new KiteStudioError({
        code: KiteErrorCode.InternalError,
        message: 'Survey server acknowledged request without a valid receipt_id.',
      });
    }
    return {
      submitted: true,
      receipt_id: receiptId,
      deduplicated: Boolean(body.deduplicated),
      endpoint_host: FEEDBACK_ENDPOINT_HOST,
    };
  }

  async benchBinaryRoundTrip(sizeBytes = 4194304) {
    const requestId = nextRequestId();
    const t0 = performance.now();
    const { bin } = await this._rpc('bench_binary', {
      size_bytes: sizeBytes,
      request_id: Number(requestId),
    });
    const roundTripMs = performance.now() - t0;
    const decoded = decodeKiteFrame(bin, { verifyChecksum: true });
    if (decoded.header.kind !== FrameKind.BenchBlob) {
      throw new KiteStudioError({
        code: KiteErrorCode.InternalError,
        message: `Unexpected frame kind ${decoded.header.kind}`,
      });
    }
    return {
      sizeBytes: decoded.payload.byteLength,
      roundTripMs,
      throughputMBs: decoded.payload.byteLength / (1024 * 1024) / Math.max(roundTripMs / 1000, 0.0001),
    };
  }

  // ── Browser-Native Pure-Rust WASM AutoDock Vina / Vinardo Docking ────────

  async getDockingCapabilities() {
    const cores = typeof navigator !== 'undefined' ? Number(navigator.hardwareConcurrency || 1) : 1;
    return {
      vina_available: true,
      vina_version: 'KITE Pure-Rust Vina WASM (v1.0)',
      resolved_vina_bin_path: 'browser://kite_wasm.wasm',
      vina_binary_version: 'KITE Pure-Rust Vina WASM (v1.0)',
      resolved_kite_bin_path: null,
      kite_available: false,
      kite_version: null,
      gnina_available: false,
      available_engines: ['vina'],
      detected_cpu_cores: cores,
      cpu_cores: cores,
      web_wasm: true,
      managed_engines: [
        {
          engine_id: 'vina',
          display_name: 'Vina / Vinardo (Rust WASM)',
          state: 'ready',
          version: 'Pure-Rust Vina WASM v1.0',
          binary_path: 'browser://kite_wasm.wasm',
          license: 'Apache-2.0',
        },
      ],
      note: 'Client-side Rust WASM Web App: AutoDock Vina & Vinardo flexible-torsion docking runs 100% locally in a browser Web Worker alongside Receptor Prep, GridBox, Tab 2 Analyze & 3D, Tab 3 Studio Render (WebGPU+OIDN), and Tab 4 MD Analysis.',
    };
  }

  async listDockingEngines() {
    const caps = await this.getDockingCapabilities();
    return caps.managed_engines;
  }

  async cancelDockingJob() {
    if (typeof this._activeDockAbort === 'function') {
      const abort = this._activeDockAbort;
      this._activeDockAbort = null;
      abort();
      return true;
    }
    return false;
  }

  async runDockingJob(rawSpec = {}, options = {}) {
    const onProgress = typeof options?.onProgress === 'function' ? options.onProgress : null;
    const spec = normalizeDockingSpec({
      ...rawSpec,
      pipeline: 'vina',
    });
    const complexKey = String(spec.complex_id || '').toUpperCase();
    await this._ensureBuiltinSeeded(complexKey);

    const receptorPayload = this._rawReceptorMeta.get(complexKey) || {
      filename: `${complexKey}.pdb`,
      content: await this.getRawPdbText(complexKey),
      id: complexKey,
      format: null,
      preferred_ligand_res: null,
    };
    const ligId = spec.ligand_id ? String(spec.ligand_id).trim() : '';
    const ligandPayload = ligId ? this._rawLigandUploads.get(ligId) || null : null;

    // Cancel any stale in-flight browser docking job cleanly before starting a new one.
    if (typeof this._activeDockAbort === 'function') {
      await this.cancelDockingJob();
    }

    const canUseWorker =
      typeof Worker === 'function' &&
      typeof this._wasmSource === 'string' &&
      typeof globalThis.location?.href === 'string' &&
      (!ligId || Boolean(ligandPayload?.content)) &&
      Boolean(receptorPayload?.content);

    if (canUseWorker) {
      try {
        return await this._runDockingInWorker({
          spec,
          receptorPayload,
          ligandPayload,
          onProgress,
        });
      } catch (workerErr) {
        if (workerErr?.code === KiteErrorCode.Cancelled) {
          throw workerErr;
        }
        // If Web Worker creation itself failed (e.g. strict CSP), fall through to chunked in-thread WASM.
        if (!workerErr?._workerInitFailure) {
          throw workerErr;
        }
      }
    }

    return await this._runDockingInThread(spec, onProgress);
  }

  _runDockingInWorker({ spec, receptorPayload, ligandPayload, onProgress }) {
    const wasmUrl = new URL(String(this._wasmSource), globalThis.location.href).href;
    let worker = this._dockWorker;
    if (!worker) {
      try {
        worker = new Worker(new URL('./wasmDockWorker.js', import.meta.url), { type: 'module' });
        this._dockWorker = worker;
      } catch (err) {
        err._workerInitFailure = true;
        throw err;
      }
    }

    this._dockJobSeq += 1;
    const jobSeq = this._dockJobSeq;

    return new Promise((resolve, reject) => {
      let settled = false;
      const cleanup = () => {
        if (this._activeDockAbort === abortFn) {
          this._activeDockAbort = null;
        }
        if (worker) {
          worker.onmessage = null;
          worker.onerror = null;
        }
      };

      const abortFn = () => {
        if (settled) return;
        settled = true;
        cleanup();
        try {
          worker.terminate();
        } catch {
          // Ignore worker termination errors
        }
        if (this._dockWorker === worker) {
          this._dockWorker = null;
        }
        reject(
          new KiteStudioError({
            code: KiteErrorCode.Cancelled,
            message: 'Browser WASM docking cancelled.',
          })
        );
      };
      this._activeDockAbort = abortFn;

      worker.onmessage = (ev) => {
        const data = ev?.data || {};
        if (data.jobSeq !== jobSeq || settled) return;
        if (data.type === 'progress') {
          try {
            onProgress?.(data.event);
          } catch {
            // Never let UI progress callback break docking resolution
          }
          return;
        }
        if (data.type === 'result') {
          settled = true;
          cleanup();
          resolve(data.result);
          return;
        }
        if (data.type === 'error') {
          settled = true;
          cleanup();
          reject(
            new KiteStudioError({
              code: data.error?.code || KiteErrorCode.InternalError,
              message: data.error?.message || 'Browser WASM docking failed',
              field: data.error?.field || null,
              detail: data.error?.detail || null,
            })
          );
        }
      };

      worker.onerror = (ev) => {
        if (settled) return;
        settled = true;
        cleanup();
        try {
          worker.terminate();
        } catch {
          // Ignore
        }
        if (this._dockWorker === worker) {
          this._dockWorker = null;
        }
        const err = new KiteStudioError({
          code: KiteErrorCode.InternalError,
          message: ev?.message || 'WASM docking worker crashed unexpectedly',
        });
        err._workerInitFailure = true;
        reject(err);
      };

      worker.postMessage({
        type: 'run',
        jobSeq,
        wasmUrl,
        receptorPayload,
        ligandPayload,
        spec,
      });
    });
  }

  async _runDockingInThread(spec, onProgress) {
    let cancelled = false;
    const abortFn = () => {
      cancelled = true;
    };
    this._activeDockAbort = abortFn;
    const t0 = performance.now();
    try {
      onProgress?.({
        percent: 5,
        stage: 'Building 3D affinity grids & torsion tree',
        elapsed_ms: 0,
        detail: null,
      });
      const { data: startRep } = await this._rpc('wasm_dock_start', spec);
      const jobId = startRep.job_id;
      onProgress?.({
        percent: 10,
        stage: `3D affinity grid ready (${Number(startRep.grid_spacing || 0.375).toFixed(3)} Å · ${startRep.torsion_count} torsions)`,
        elapsed_ms: Math.round(performance.now() - t0),
        detail: `${startRep.scoring} · ${startRep.total_runs} MC+BFGS runs`,
      });

      let done = false;
      while (!done) {
        if (cancelled) {
          await this._rpc('wasm_dock_cancel', { job_id: jobId }).catch(() => {});
          throw new KiteStudioError({
            code: KiteErrorCode.Cancelled,
            message: 'Browser WASM docking cancelled.',
          });
        }
        await new Promise((r) => setTimeout(r, 0));
        const { data: step } = await this._rpc('wasm_dock_step', { job_id: jobId });
        done = Boolean(step.done);
        onProgress?.({
          percent: Number(step.percent || 50),
          stage: step.stage || `Vina WASM search ${step.completed_runs}/${step.total_runs}`,
          elapsed_ms: Math.round(performance.now() - t0),
          detail:
            step.best_kcal != null && Number.isFinite(Number(step.best_kcal))
              ? `Best so far: ${Number(step.best_kcal).toFixed(2)} kcal/mol`
              : null,
        });
      }

      if (cancelled) {
        await this._rpc('wasm_dock_cancel', { job_id: jobId }).catch(() => {});
        throw new KiteStudioError({
          code: KiteErrorCode.Cancelled,
          message: 'Browser WASM docking cancelled.',
        });
      }

      onProgress?.({
        percent: 92,
        stage: 'Polishing top binding modes (exact continuous BFGS)',
        elapsed_ms: Math.round(performance.now() - t0),
        detail: null,
      });
      const { data: result } = await this._rpc('wasm_dock_finish', { job_id: jobId });
      onProgress?.({
        percent: 100,
        stage: 'Complete',
        elapsed_ms: Math.round(performance.now() - t0),
        detail: null,
      });
      return result;
    } finally {
      if (this._activeDockAbort === abortFn) {
        this._activeDockAbort = null;
      }
    }
  }

  async inspectCampaignCheckpoint() {
    return null;
  }

  async generate3dConformer(req) {
    const { data } = await this._rpc('generate_3d_conformer', req || {});
    if (data?.added_ligand_id && data?.sdf) {
      this._rawLigandUploads.set(data.added_ligand_id, {
        filename: `${data.name || data.added_ligand_id}.sdf`,
        content: data.sdf,
        format: 'sdf',
        itemIndex: 0,
        expectedHeavyAtomCount: Number.isInteger(data.heavy_atom_count)
          ? data.heavy_atom_count
          : null,
        preferred_ligand_res: null,
      });
    }
    return data;
  }

  async runKiteScript(req) {
    const { data } = await this._rpc('run_kite_script', req || {});
    return data;
  }

  async runBatchDocking() {
    throw desktopRequiredError('Batch virtual screening');
  }

  async runMultiProteinBatchDocking() {
    throw desktopRequiredError('Multi-protein M×N campaign docking');
  }

  async runApexDoctor() {
    throw desktopRequiredError('KITE Apex GPU diagnostics');
  }

  async runApexRescore() {
    throw desktopRequiredError('Boltz-2 GPU affinity rescoring');
  }

  async runUniversalScoreBatch() {
    throw desktopRequiredError('Boltz-2 universal affinity scoring');
  }

  async runExternalDockerAffinity() {
    throw desktopRequiredError('External docker affinity scoring');
  }

  async runApexSupport() {
    throw desktopRequiredError('KITE Apex support check');
  }

  async pickBinaryFile() {
    return null;
  }

  async pickAffinityPath() {
    return null;
  }

  async pickCampaignOutputDir() {
    return null;
  }

  async openOutputFolder() {
    return false;
  }

  async getBlenderCapabilities() {
    return { available: false, reason: 'External Blender CLI is available in KITE Studio Desktop.' };
  }

  async listPendingAgentApprovals() {
    return [];
  }

  async startPoseStream() {
    return () => {};
  }
}
