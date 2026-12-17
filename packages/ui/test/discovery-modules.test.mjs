// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  renderAlanineScanChartSvg,
  renderMdCrypticPocketsSvg,
  extractLivingSceneFromPdb,
  buildLivingFigureHtml,
  renderDensityStudioCardHtml,
  renderDensityReportHtml,
  renderHydrositeCardHtml,
  renderHydroSiteChartSvg,
  renderHydrositeReportHtml,
  renderTrustShieldCardHtml,
  renderPoseStrainReportHtml,
  renderProtonationReportHtml,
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

test('Module 7 (v0.3.0): Density Studio card and RSCC/Fo-Fc validation renderer', () => {
  const card = renderDensityStudioCardHtml();
  assert.ok(card.includes('density-fetch-pdbe-btn'));
  assert.ok(card.includes('density-sigma-2fofc'));

  const html = renderDensityReportHtml({
    complex_id: '2HYY',
    map_source: 'PDBe X-Ray (2HYY)',
    has_diff_map: true,
    grid_dims: [80, 96, 120],
    ligand_rscc: 0.94,
    ligand_rsr: 0.11,
    mean_sigma_2fofc: 2.15,
    unsupported_atom_count: 0,
    total_heavy_atoms: 37,
    verdict: 'excellent',
    verdict_summary: 'Strong experimental support.',
    pose_scores: [
      { label: 'Active / Crystal Ligand', rscc: 0.94, mean_sigma_2fofc: 2.15, unsupported_atom_count: 0, verdict: 'excellent' },
      { label: 'Pose #1 (-10.8)', rscc: 0.89, mean_sigma_2fofc: 1.92, unsupported_atom_count: 1, verdict: 'excellent' },
    ],
    atom_supports: [
      { atom_name: 'N13', elem: 'N', sigma_2fofc: 2.4, sigma_fofc: 0.3, edia_score: 1.05, status: 'strong' },
    ],
    diff_peaks: [
      { kind: 'positive_unmodeled', sigma: 3.6, nearest_label: 'Ligand:C29', distance_angstrom: 2.1 },
    ],
    compute_ms: 42,
  });
  assert.ok(html.includes('0.94'));
  assert.ok(html.includes('POSE DENSITY COMPARISON'));
  assert.ok(html.includes('N13'));
  assert.ok(html.includes('+3.6σ'));
});

test('Module 8 (v0.3.0): HydroSite GIST card, ΔG SVG bar chart, and R-group advisor', () => {
  const card = renderHydrositeCardHtml();
  assert.ok(card.includes('hydrosite-run-btn'));

  const report = {
    mode: 'crystal_probe_grid',
    frames_analyzed: 1,
    waters_sampled: 12,
    crystal_waters_found: 12,
    unhappy_count: 3,
    happy_count: 4,
    neutral_count: 2,
    displaced_gain_kcal_mol: 5.4,
    remaining_opportunity_kcal_mol: 3.1,
    top_rgroup_opportunities: ['Grow from C14 (2.9 Å) → displace W1 (ΔG = +2.4 kcal/mol)'],
    sites: [
      {
        site_id: 'W1',
        delta_g_kcal_mol: 2.4,
        delta_h_kcal_mol: 1.2,
        minus_t_delta_s_kcal_mol: 1.2,
        classification: 'unhappy_displaceable',
        is_crystal_water: false,
        displaced_by_ligand: false,
        rgroup_target_atom: 'C14',
        hbond_partners: [],
      },
      {
        site_id: 'W2',
        delta_g_kcal_mol: -2.8,
        delta_h_kcal_mol: -4.1,
        minus_t_delta_s_kcal_mol: 1.3,
        classification: 'happy_structural',
        is_crystal_water: true,
        displaced_by_ligand: false,
        hbond_partners: ['A:THR315'],
      },
    ],
    compute_ms: 28,
  };
  const svg = renderHydroSiteChartSvg(report);
  assert.ok(svg.includes('<svg') && svg.includes('W1') && svg.includes('W2'));
  const html = renderHydrositeReportHtml(report);
  assert.ok(html.includes('MEDCHEM R-GROUP DISPLACEMENT ADVISOR'));
  assert.ok(html.includes('Grow C14'));
});

test('Module 9 (v0.3.0): Trust Shield strain & assay-pH protonation/tautomer renderer', () => {
  const card = renderTrustShieldCardHtml();
  assert.ok(card.includes('trust-run-strain-btn'));
  assert.ok(card.includes('trust-run-ph-btn'));

  const strainHtml = renderPoseStrainReportHtml({
    total_strain_kcal_mol: 4.15,
    torsion_strain_kcal_mol: 3.8,
    bond_angle_strain_kcal_mol: 0.25,
    intramolecular_clash_kcal_mol: 0.1,
    strained_torsion_count: 1,
    trust_badge: 'caution',
    summary: 'Moderate conformational strain.',
    torsions: [
      { bond_label: 'C12-N13', barrier_type: 'sp2-sp2-amide', dihedral_deg: 55, nearest_ideal_deg: 0, strain_kcal_mol: 2.9, severity: 'strained' },
    ],
    pose_summaries: [
      { label: 'Active Pose', total_strain_kcal_mol: 4.15, strained_torsion_count: 1, trust_badge: 'caution' },
    ],
    compute_ms: 4,
  });
  assert.ok(strainHtml.includes('C12-N13'));
  assert.ok(strainHtml.includes('4.15'));

  const phHtml = renderProtonationReportHtml({
    assay_ph: 7.4,
    dominant_ligand_charge: 1,
    ambiguous_site_count: 2,
    max_score_swing_kcal_mol: 1.45,
    rank_flip_risk: 'high',
    summary: 'High pH/tautomer sensitivity at pH 7.4.',
    ionizable_sites: [
      { site_label: 'Ligand N4 (Aliphatic Amine)', estimated_pka: 8.2, fraction_protonated: 0.86, dominant_state: 'protonated (+1)', is_ambiguous_at_ph: true },
    ],
    scenarios: [
      { label: 'Dominant pH 7.4 state (q=+1)', boltzmann_weight_pct: 68, vina_score_kcal_mol: -10.4, delta_score_kcal_mol: 0, flipped_contacts: ['+ Salt bridge: N4 ↔ A:ASP381'], verdict: 'dominant' },
    ],
    compute_ms: 6,
  });
  assert.ok(phHtml.includes('High Rank-Flip Risk'));
  assert.ok(phHtml.includes('Aliphatic Amine'));
  assert.ok(phHtml.includes('A:ASP381'));
});
