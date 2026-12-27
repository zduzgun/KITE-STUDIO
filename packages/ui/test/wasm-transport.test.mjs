// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { KiteBridge, WasmTransport } from '../../bridge/src/bridge.js';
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

    // Desktop-only docking rejects honestly with structured error
    await assert.rejects(() => bridge.runDockingJob({ complex_id: '2HYY' }), /Desktop|kite-cli serve/i);
  }
);
