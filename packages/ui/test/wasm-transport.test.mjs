// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { KiteBridge, WasmTransport } from '../../bridge/src/bridge.js';
import {
  buildPubchemSdfUrl,
  classifyPubchemQueryKind,
  desaltSmilesParent,
} from '../../bridge/src/transports/wasmTransport.js';
import { resolveInitialTab } from '../../../apps/shell-tauri/src/startup.js';

const repoRoot = path.resolve(import.meta.dirname, '..', '..', '..');
const targetDir = process.env.CARGO_TARGET_DIR || path.join(repoRoot, 'target');
const wasmPath = path.join(targetDir, 'wasm32-unknown-unknown', 'release', 'kite_wasm.wasm');

test('resolveInitialTab defaults wasm-local Web App to analyze while honoring explicit tab requests', () => {
  assert.equal(resolveInitialTab({ transportKind: 'wasm-local' }), 'analyze');
  assert.equal(resolveInitialTab({ transportKind: 'wasm-local', requestedTab: 'studio' }), 'studio');
  assert.equal(resolveInitialTab({ transportKind: 'wasm-local', requestedTab: 'md' }), 'md');
  assert.equal(resolveInitialTab({ transportKind: 'wasm-local', requestedTab: 'docking' }), 'docking');
  assert.equal(resolveInitialTab({ transportKind: 'tauri-ipc' }), 'docking');
});

test(
  'WasmTransport executes compiled kite_wasm.wasm end-to-end across all core engines',
  { skip: !fs.existsSync(wasmPath) && 'kite_wasm.wasm not built in this environment' },
  async () => {
    const wasmBytes = new Uint8Array(fs.readFileSync(wasmPath));
    const bridge = new KiteBridge({
      wasmBytes,
      fixtureLoader: async (id) => fs.readFileSync(path.join(repoRoot, 'fixtures', `${id}.pdb`), 'utf8'),
    });
    assert.equal(bridge.transportKind, 'wasm-local');
    assert.ok(bridge.transport instanceof WasmTransport);

    const complexes = await bridge.listComplexes();
    assert.ok(complexes.some((c) => c.id === '2HYY'));

    const loaded = await bridge.loadComplexPdb('2HYY');
    assert.equal(loaded.parsedComplex.summary.id, '2HYY');
    assert.ok(loaded.parsedComplex.protein_atoms.length > 2000);

    const prep = await bridge.getReceptorPrep('2HYY');
    assert.ok(prep.protein_atoms > 2000);

    const box = await bridge.autoGridBox('2HYY', 4.0);
    assert.equal(box.center.length, 3);

    const interactions = await bridge.analyzeInteractions('2HYY');
    assert.ok(interactions.length > 10);

    const diag = await bridge.getInteractionDiagram2d('2HYY');
    assert.ok(diag.ligand_atoms.length > 20);

    const mc = await bridge.analyzeMedchem({ complex_id: '2HYY' });
    assert.ok(mc.admet.molecular_weight > 490 && mc.admet.molecular_weight < 496);

    const mut = await bridge.mutateResidue({
      complex_id: '2HYY',
      mutation: { chain: 'A', res_seq: 315, ins_code: '', target_res_name: 'ILE' },
    });
    assert.ok(mut.ddg_kcal_mol > 1.0, `Expected T315I resistance ddG > 1.0, got ${mut.ddg_kcal_mol}`);

    const surf = await bridge.computeMolecularSurface({
      complex_id: '2HYY',
      scope: 'ligand',
      mode: 'sas',
      grid_spacing_angstrom: 0.7,
    });
    assert.ok(surf.positions.length > 300);
    assert.ok(surf.metrics.total_sasa_angstrom2 > 100);

    const saved = await bridge.saveProject({ title: 'WASM Unit Archive' });
    assert.equal(saved.saved, true);
    assert.ok(saved.bytes.byteLength > 1000);
    const inspected = await bridge.inspectProject(saved.bytes);
    assert.equal(inspected.manifest.title, 'WASM Unit Archive');

    const mdSum = await bridge.uploadMdSession({
      topology_filename: '2HYY.pdb',
      topology_content: fs.readFileSync(path.join(repoRoot, 'fixtures', '2HYY.pdb'), 'utf8'),
    });
    assert.ok(mdSum.session_id.startsWith('md_2hyy'));
    assert.equal(mdSum.frame_count, 1);

    // Browser-native Pure-Rust WASM AutoDock Vina docking runs end-to-end with live progress!
    const caps = await bridge.getDockingCapabilities();
    assert.equal(caps.vina_available, true);
    assert.ok(caps.available_engines.includes('vina'));

    const box3htb = await bridge.autoGridBox('3HTB', 4.0);
    const progressEvents = [];
    const dockRes = await bridge.runDockingJob(
      {
        complex_id: '3HTB',
        grid_box: box3htb,
        pipeline: 'vina',
        exhaustiveness: 4,
        num_modes: 5,
        seed: 42,
      },
      { onProgress: (evt) => progressEvents.push(evt) }
    );
    assert.ok(progressEvents.length >= 4, `Expected live chunked progress events, got ${progressEvents.length}`);
    assert.ok(dockRes.poses.length >= 1, 'Expected docked poses from WASM Vina engine');
    assert.ok(
      dockRes.poses[0].affinity_kcal < -5.5,
      `Expected favorable 3HTB WASM affinity < -5.5 kcal/mol, got ${dockRes.poses[0].affinity_kcal}`
    );
    assert.ok(
      dockRes.best_crystal_rmsd_angstrom < 2.0,
      `Expected 3HTB redocking RMSD < 2.0 A, got ${dockRes.best_crystal_rmsd_angstrom}`
    );
    assert.ok(dockRes.artifacts?.poses_sdf?.includes('VINA_SCORE'));

    // Multi-ligand desktop batch screening still rejects honestly with structured error
    await assert.rejects(() => bridge.runBatchDocking({ complex_id: '2HYY', ligand_ids: [] }), /Desktop|kite-cli serve/i);

    // PubChem 3D fetch returns real added_count & ligand_ids from Rust UploadLigandsResponse (`up.added`),
    // replaces numeric CID title line with drug name, and tries desalted parent 3D before 2D fallback.
    const mini3dSdf = [
      '3062316',
      '  PubChem3D',
      '',
      '  3  2  0  0  0  0  0  0  0  0999 V2000',
      '    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
      '    1.5400    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
      '    2.2000    1.2000    0.5000 O   0  0  0  0  0  0  0  0  0  0  0  0',
      '  1  2  1  0  0  0  0',
      '  2  3  1  0  0  0  0',
      'M  END',
      '$$$$',
      '',
    ].join('\n');

    const prevFetch = globalThis.fetch;
    const requestedUrls = [];
    globalThis.fetch = async (url) => {
      const u = String(url);
      requestedUrls.push(u);
      // Simulate salt SMILES failing 3D, while desalted parent succeeds 3D
      if (u.includes('%5BNa%2B%5D') || u.includes('.[Na+]')) {
        return { ok: false, status: 404, text: async () => '' };
      }
      return { ok: true, status: 200, text: async () => mini3dSdf };
    };
    try {
      const repName = await bridge.fetchOnlineLigand({ query_kind: 'auto', query: 'Dasatinib' });
      assert.equal(repName.is_3d_conformer, true);
      assert.equal(repName.added_count, 1);
      assert.equal(repName.ligand_ids.length, 1);
      const libs1 = await bridge.listLigands();
      const added1 = libs1.find((l) => l.ligand_id === repName.ligand_ids[0]);
      assert.ok(added1, 'Fetched ligand must exist in WASM library');
      assert.equal(added1.name, 'Dasatinib', 'Numeric PubChem CID title must be replaced with drug name');

      const repSalt = await bridge.fetchOnlineLigand({
        query_kind: 'auto',
        query: 'CC(=O)Oc1ccccc1C(=O)O.[Na+]',
        label: 'AspirinNa',
      });
      assert.equal(repSalt.is_3d_conformer, true, 'Salt SMILES should fall back to desalted parent 3D');
      assert.equal(repSalt.added_count, 1);
      assert.equal(repSalt.ligand_ids.length, 1);
      assert.ok(
        requestedUrls.some((u) => u.includes('smiles=CC') && u.includes('record_type=3d') && !u.includes('Na')),
        'Must request desalted parent 3D URL'
      );
      const libs2 = await bridge.listLigands();
      const added2 = libs2.find((l) => l.ligand_id === repSalt.ligand_ids[0]);
      assert.equal(added2?.name, 'AspirinNa');
    } finally {
      globalThis.fetch = prevFetch;
    }
  }
);

test('WasmTransport PubChem query classifier, URL builder, and desalt helper match Rust online_hub parity', () => {
  assert.equal(classifyPubchemQueryKind('auto', '5291'), 'cid');
  assert.equal(classifyPubchemQueryKind('auto', 'Imatinib'), 'name');
  assert.equal(classifyPubchemQueryKind('auto', 'c1ccccc1'), 'smiles');
  assert.equal(classifyPubchemQueryKind('auto', 'CC(=O)Oc1ccccc1C(=O)O'), 'smiles');
  assert.equal(classifyPubchemQueryKind('auto', '(R)-ibuprofen'), 'name');
  assert.equal(classifyPubchemQueryKind('auto', 'N-(2-chloro-6-methylphenyl)acetamide'), 'name');
  assert.equal(desaltSmilesParent('CC(=O)Oc1ccccc1C(=O)O.[Na+]'), 'CC(=O)Oc1ccccc1C(=O)O');
  assert.equal(desaltSmilesParent('c1ccccc1'), null);
  assert.equal(
    buildPubchemSdfUrl('smiles', 'C/C=C/C#N', true),
    'https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/smiles/SDF?smiles=C%2FC%3DC%2FC%23N&record_type=3d'
  );
});

test('WasmTransport._ensureWasm clears cached failure on transient network error and falls back from instantiateStreaming', async () => {
  const { WasmTransport } = await import('../../bridge/src/transports/wasmTransport.js');
  // Minimal valid empty WASM module header (\0asm v1)
  const minimalWasm = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);
  const prevFetch = globalThis.fetch;
  const prevStream = WebAssembly.instantiateStreaming;
  let fetchCalls = 0;
  let streamCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls += 1;
    if (fetchCalls === 1) {
      throw new TypeError('Load failed');
    }
    return {
      ok: true,
      status: 200,
      headers: { get: () => 'application/wasm' },
      arrayBuffer: async () => minimalWasm.buffer.slice(0),
    };
  };
  WebAssembly.instantiateStreaming = async () => {
    streamCalls += 1;
    throw new TypeError('Safari streaming compile rejected');
  };
  try {
    const tr = new WasmTransport('./wasm/kite_wasm.wasm');
    await assert.rejects(
      () => tr._ensureWasm(),
      (err) => err?.code === 'NETWORK_TIMEOUT'
    );
    assert.equal(tr._exportsPromise, null, 'failed WASM load must clear cached promise so retries recover');
    const exportsObj = await tr._ensureWasm();
    assert.ok(exportsObj && typeof exportsObj === 'object', 'retry must succeed via ArrayBuffer fallback');
    assert.equal(streamCalls, 1, 'should attempt instantiateStreaming once then fall back');
    assert.equal(fetchCalls, 3, '1 failed initial fetch + 1 streaming fetch + 1 fallback ArrayBuffer fetch');
  } finally {
    globalThis.fetch = prevFetch;
    WebAssembly.instantiateStreaming = prevStream;
  }
});
