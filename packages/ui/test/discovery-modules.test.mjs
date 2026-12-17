// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  renderAlanineScanChartSvg,
  renderMdCrypticPocketsSvg,
  extractLivingSceneFromPdb,
  buildLivingFigureHtml,
} from '../src/index.js';
import { SCENE_COMPONENT_META, normalizeSceneAppearance } from '@kite-studio/scene';
import { normalizeMolecularSurfaceRequest } from '@kite-studio/bridge';

test('Module 1: renderAlanineScanChartSvg renders ranked hotspot bars with residue click metadata', () => {
  const svg = renderAlanineScanChartSvg({
    complex_id: '2HYY',
    hotspot_count: 2,
    rows: [
      {
        chain: 'A',
        res_seq: 315,
        wt_res_name: 'THR',
        mut_res_name: 'ALA',
        mutation_label: 'A:T315A',
        ddg_kcal_mol: 2.15,
        delta_hbond: 0.45,
        lost_contact_count: 2,
        is_hotspot: true,
      },
      {
        chain: 'A',
        res_seq: 318,
        wt_res_name: 'MET',
        mut_res_name: 'ALA',
        mutation_label: 'A:M318A',
        ddg_kcal_mol: 0.92,
        delta_hbond: 0.30,
        lost_contact_count: 1,
        is_hotspot: true,
      },
    ],
  });
  assert.ok(svg.includes('<svg'));
  assert.ok(svg.includes('A:T315A'));
  assert.ok(svg.includes('+2.15'));
  assert.ok(svg.includes('data-chain="A"'));
  assert.ok(svg.includes('data-res-seq="315"'));
});

test('Module 2: renderMdCrypticPocketsSvg renders dynamic volume opening timeline with clickable peak frame', () => {
  const html = renderMdCrypticPocketsSvg({
    session_id: 'md_1',
    sampled_frame_indices: [0, 200, 400, 600],
    sampled_times_ps: [0, 20000, 40000, 60000],
    cryptic_count: 1,
    tracked_pockets: [
      {
        pocket_id: 'MP1',
        label: 'Cryptic Pocket #1',
        is_cryptic: true,
        min_volume_angstrom3: 18,
        max_volume_angstrom3: 320,
        peak_druggability: 0.81,
        peak_frame_index: 400,
        volumes_by_sample: [18, 95, 320, 260],
      },
    ],
  });
  assert.ok(html.includes('MP1'));
  assert.ok(html.includes('Cryptic'));
  assert.ok(html.includes('data-frame="400"'));
  assert.ok(html.includes('<polyline'));
});

test('Module 5: ESP, MLP, and AlphaFold pLDDT surface modes are preserved across scene & bridge', () => {
  const allowed = SCENE_COMPONENT_META.surface.allowColorModes;
  assert.ok(allowed.includes('electrostatic'));
  assert.ok(allowed.includes('lipophilicity'));
  assert.ok(allowed.includes('plddt'));

  const app = normalizeSceneAppearance({
    components: { surface: { colorMode: 'electrostatic', visible: true } },
  });
  assert.equal(app.components.surface.colorMode, 'electrostatic');

  const reqEsp = normalizeMolecularSurfaceRequest({
    complex_id: '2HYY',
    scalar_field: 'electrostatic',
  });
  assert.equal(reqEsp.scalar_field, 'electrostatic');

  const reqDefault = normalizeMolecularSurfaceRequest({ complex_id: '2HYY' });
  assert.equal(reqDefault.scalar_field, undefined);
});

test('Module 6: buildLivingFigureHtml creates offline zero-CDN interactive 3D+2D Living Figure HTML', () => {
  const samplePdb = [
    'ATOM      1  N   THR A 315      13.500   7.406  16.518  1.00 50.45           N',
    'ATOM      2  CA  THR A 315      13.296   7.966  15.179  1.00 50.19           C',
    'ATOM      3  CB  THR A 315      13.498   9.509  15.116  1.00 50.06           C',
    'ATOM      4  OG1 THR A 315      14.889   9.816  15.321  1.00 48.07           O',
    'HETATM   10  N13 STI A 600      16.254  12.125  16.695  1.00 40.09           N',
    'HETATM   11  C14 STI A 600      15.346  12.271  17.710  1.00 42.83           C',
    'END',
  ].join('\n');

  const interactions = [
    {
      kind: 'HydrogenBond',
      chain: 'A',
      res_name: 'THR',
      res_seq: 315,
      protein_atom: 'OG1',
      ligand_atom: 'N13',
      distance_angstrom: 3.01,
    },
  ];
  const scene = extractLivingSceneFromPdb(samplePdb, { interactions, title: '2HYY Living' });
  assert.equal(scene.caTrace.length, 1);
  assert.equal(scene.ligandAtoms.length, 2);
  assert.equal(scene.ligandBonds.length, 1);
  assert.equal(scene.contactDashes.length, 1);

  const html = buildLivingFigureHtml({
    complexId: '2HYY',
    title: '2HYY ABL1 + Imatinib',
    sceneData: scene,
    diagram2dSvg: '<svg><g data-res-key="A:315"><text>Thr315</text></g></svg>',
    interactions,
    summaryPills: [{ label: 'Complex', value: '2HYY' }],
  });
  assert.ok(html.startsWith('<!DOCTYPE html>'));
  assert.ok(!html.includes('https://cdn.') && !html.includes('unpkg.com'));
  assert.ok(html.includes('lf-canvas'));
  assert.ok(html.includes('Thr315'));
  assert.ok(html.includes('focusResidue'));
});
