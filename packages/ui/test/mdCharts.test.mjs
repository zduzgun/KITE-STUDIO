import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildMdOccupancyMap,
  computeRmsfHeatmapColors,
  renderMdContactsChartSvg,
  renderMdGeometrySeriesSvg,
  renderMdRgSasaChartSvg,
  renderMdRmsdChartSvg,
  renderMdRmsfChartSvg,
  renderMdSidChartSvg,
} from '../src/mdCharts.js';
import {
  buildMdPublicationFigureSvg,
  buildMdPublicationReportHtml,
  dccmCorrToHex,
  felEnergyToHex,
  renderMdBindingEnergyChartSvg,
  renderMdClustersChartSvg,
  renderMdComparisonChartSvg,
  renderMdDccmChartSvg,
  renderMdDsspChartSvg,
  renderMdPcaFelChartSvg,
  renderMdThermodynamicsChartSvg,
} from '../src/mdAdvancedCharts.js';
import { parseAtomSpecString } from '../src/panels/mdGeometryPanel.js';
import { renderInteractionDiagram2dSvg } from '../src/diagram2d.js';

const sampleReport = {
  session_id: 'md_test_1',
  align_mode: 'backbone',
  reference_frame: 0,
  analyzed_frames: 4,
  total_frames: 4,
  stride: 1,
  mean_backbone_rmsd_angstrom: 1.15,
  max_backbone_rmsd_angstrom: 1.85,
  mean_ligand_rmsd_angstrom: 0.72,
  max_ligand_rmsd_angstrom: 1.1,
  mean_rg_angstrom: 16.4,
  mean_sasa_angstrom2: 8420,
  mean_buried_sasa_angstrom2: 520,
  compute_ms: 12,
  frames: [
    { frame_index: 0, step: 0, time_ps: 0, backbone_rmsd_angstrom: 0.0, ligand_rmsd_angstrom: 0.0, rg_angstrom: 16.2, total_sasa_angstrom2: 8380, buried_sasa_angstrom2: 510, hbond_count: 2, metal_coord_count: 4 },
    { frame_index: 1, step: 500, time_ps: 1000, backbone_rmsd_angstrom: 1.1, ligand_rmsd_angstrom: 0.65, rg_angstrom: 16.3, total_sasa_angstrom2: 8410, buried_sasa_angstrom2: 525, hbond_count: 2, metal_coord_count: 4 },
    { frame_index: 2, step: 1000, time_ps: 2000, backbone_rmsd_angstrom: 1.65, ligand_rmsd_angstrom: 1.1, rg_angstrom: 16.6, total_sasa_angstrom2: 8490, buried_sasa_angstrom2: 530, hbond_count: 1, metal_coord_count: 4 },
    { frame_index: 3, step: 1500, time_ps: 3000, backbone_rmsd_angstrom: 1.85, ligand_rmsd_angstrom: 0.9, rg_angstrom: 16.5, total_sasa_angstrom2: 8400, buried_sasa_angstrom2: 515, hbond_count: 2, metal_coord_count: 3 },
  ],
  rmsf: [
    { chain: 'A', res_seq: 10, res_name: 'HIS', code1: 'H', rmsf_angstrom: 0.42, is_pocket: true },
    { chain: 'A', res_seq: 11, res_name: 'CYS', code1: 'C', rmsf_angstrom: 0.95, is_pocket: true },
    { chain: 'A', res_seq: 12, res_name: 'ALA', code1: 'A', rmsf_angstrom: 1.35, is_pocket: false },
  ],
  hbonds: [
    {
      protein_chain: 'A',
      protein_res_seq: 10,
      protein_res_name: 'HIS',
      protein_atom: 'NE2',
      partner_label: 'LIG:B:1',
      partner_atom: 'O1',
      is_ligand_contact: true,
      occupancy_pct: 92.5,
      mean_distance_angstrom: 2.84,
      active_frames: 4,
      total_frames: 4,
    },
  ],
  metals: [
    {
      metal_label: 'ZN:Z:201',
      element: 'ZN',
      mean_coord_number: 3.75,
      coord_numbers: [4, 4, 4, 3],
      donors: [
        {
          donor_label: 'CYS A:11',
          donor_atom: 'SG',
          occupancy_pct: 100.0,
          mean_distance_angstrom: 2.31,
          min_distance_angstrom: 2.25,
          max_distance_angstrom: 2.4,
        },
      ],
    },
  ],
};

test('mdCharts renders empty states gracefully when report is null', () => {
  for (const fn of [
    renderMdRmsdChartSvg,
    renderMdRmsfChartSvg,
    renderMdRgSasaChartSvg,
    renderMdContactsChartSvg,
  ]) {
    const svg = fn(null, { width: 640, height: 180 });
    assert.ok(svg.startsWith('<svg '), 'Expected SVG root tag');
    assert.ok(svg.includes('width="640" height="180" viewBox="0 0 640 180"'));
    assert.ok(svg.includes('#ffffff'));
  }
});

test('renderMdRmsdChartSvg renders ns axis for >2000 ps, cursor line, ligand curve, and clickable frame columns', () => {
  const svg = renderMdRmsdChartSvg(sampleReport, { activeFrame: 2, width: 760, height: 188 });
  assert.ok(svg.includes('data-md-chart="rmsd"'));
  assert.ok(svg.includes('viewBox="0 0 760 188"'));
  assert.ok(svg.includes('3.00 ns'), 'Expected ns unit scaling when max time > 2000 ps');
  assert.ok(svg.includes('Backbone'));
  assert.ok(svg.includes('Ligand'));
  assert.ok(svg.includes('data-md-cursor="true"'));
  assert.ok(svg.includes('data-md-frame="0"'));
  assert.ok(svg.includes('data-md-frame="2"'));
  assert.ok(svg.includes('data-md-frame="3"'));
});

test('renderMdRmsfChartSvg highlights pocket residues and exposes residue click attributes', () => {
  const svg = renderMdRmsfChartSvg(sampleReport, { selectedResKey: 'A:11', width: 720, height: 180 });
  assert.ok(svg.includes('data-md-chart="rmsf"'));
  assert.ok(svg.includes('Per-Residue Cα RMSF'));
  assert.ok(svg.includes('Pocket 5 Å'));
  assert.ok(svg.includes('data-md-res="A:10" data-md-chain="A" data-md-resseq="10"'));
  assert.ok(svg.includes('data-md-res="A:11" data-md-chain="A" data-md-resseq="11"'));
  assert.ok(svg.includes('3 res'));
});

test('renderMdRgSasaChartSvg renders dual Rg & SASA polylines and active frame cursor', () => {
  const svg = renderMdRgSasaChartSvg(sampleReport, { activeFrame: 1 });
  assert.ok(svg.includes('data-md-chart="rg_sasa"'));
  assert.ok(svg.includes('Radius of Gyration'));
  assert.ok(svg.includes('SASA'));
  assert.ok(svg.includes('data-md-cursor="true"'));
  assert.ok(svg.includes('data-md-frame="1"'));
});

test('renderMdContactsChartSvg renders both H-bond and metal donor occupancy bars with clickable residue targets', () => {
  const svg = renderMdContactsChartSvg(sampleReport);
  assert.ok(svg.includes('data-md-chart="contacts"'));
  assert.ok(svg.includes('H-Bond &amp; Metal Coordination Occupancy'));
  assert.ok(svg.includes('HIS A:10.NE2'));
  assert.ok(svg.includes('ZN:Z:201'));
  assert.ok(svg.includes('data-md-res="A:10"'));
  assert.ok(svg.includes('data-md-res="A:11"'));
});

test('Faz A MD: SID stacked+heatmap SVG, geometry CV + histogram SVG, 3D RMSF colors, atom parser & 2D % occupancy', () => {
  const sidReport = {
    ...sampleReport,
    interaction_timeline: {
      water_bridge_enabled: true,
      per_frame_total_contacts: [3, 4, 2, 3],
      residues: [
        {
          residue_key: 'A:10',
          chain: 'A',
          res_seq: 10,
          res_name: 'HIS',
          code1: 'H',
          hbond_pct: 75.0,
          hydrophobic_pct: 50.0,
          salt_bridge_pct: 0,
          pi_stacking_pct: 25.0,
          halogen_bond_pct: 0,
          metal_pct: 100.0,
          water_bridge_pct: 50.0,
          any_contact_pct: 100.0,
          total_fraction: 3.0,
          dominant_kind: 'metal',
          mean_min_distance_angstrom: 2.15,
          timeline_bitmasks: [1 | 32 | 64, 1 | 2 | 32, 32 | 8, 1 | 32 | 64],
        },
      ],
    },
  };

  const sidSvg = renderMdSidChartSvg(sidReport, { activeFrame: 2, selectedResKey: 'A:10' });
  assert.ok(sidSvg.includes('data-md-chart="sid"'));
  assert.ok(sidSvg.includes('HIS A:10'));
  assert.ok(sidSvg.includes('Water Br.'));
  assert.ok(sidSvg.includes('data-md-res="A:10"'));
  assert.ok(sidSvg.includes('data-md-frame="2"'));

  const occMap = buildMdOccupancyMap(sidReport);
  assert.equal(occMap.get('A:10')?.metalPct, 100.0);
  assert.equal(occMap.get('A:10')?.waterPct, 50.0);

  // 2D diagram % occupancy annotation
  const miniDiagram = {
    complex_id: 'TEST',
    ligand_res: 'LIG',
    ligand_atoms: [
      { index: 0, name: 'C1', elem: 'C', x: 0, y: 0, coords_3d: [0, 0, 0] },
      { index: 1, name: 'O1', elem: 'O', x: 1.4, y: 0, coords_3d: [1.4, 0, 0] },
    ],
    ligand_bonds: [{ a: 0, b: 1, order: 'single' }],
    residues: [
      {
        key: 'A:10',
        chain: 'A',
        res_seq: 10,
        res_name: 'HIS',
        ca_x: 4.5,
        ca_y: 0.5,
        tip_x: 3.2,
        tip_y: 0.2,
        tip_elem: 'N',
        min_distance_angstrom: 2.8,
        sidechain_atoms: [],
        sidechain_bonds: [],
      },
    ],
    contacts: [
      {
        id: 'c1',
        residue_key: 'A:10',
        kind: 'hydrogen_bond',
        protein_atom: 'NE2',
        ligand_atom: 'O1',
        ligand_atom_index: 1,
        target_x: 1.4,
        target_y: 0,
        distance_angstrom: 2.8,
      },
    ],
  };
  const d2Svg = renderInteractionDiagram2dSvg(miniDiagram, { mdOccupancyMap: occMap, distanceMode: 'all' });
  assert.ok(d2Svg.includes('Dist: Å · MD %'));
  assert.ok(d2Svg.includes('100%'));
  assert.ok(d2Svg.includes('75%'));

  // 3D RMSF heatmap color mapping
  const hm = computeRmsfHeatmapColors(sampleReport);
  assert.equal(hm.residueCount, 3);
  assert.match(hm.colors['A:10'], /^#[0-9a-f]{6}$/);
  assert.notEqual(hm.colors['A:10'], hm.colors['A:12']);

  // Custom CV Geometry SVG & atom spec parser
  const parsedAtoms = parseAtomSpecString('A:199:OG1, LIG:O1; ZN:262:ZN, #15');
  assert.equal(parsedAtoms.length, 4);
  assert.deepEqual(parsedAtoms[0], { chain: 'A', res_seq: 199, atom_name: 'OG1' });
  assert.deepEqual(parsedAtoms[1], { res_name: 'LIG', atom_name: 'O1' });
  assert.deepEqual(parsedAtoms[3], { solute_index: 15 });

  const geoSvg = renderMdGeometrySeriesSvg(
    {
      label: 'Ligand Torsion τ1',
      kind: 'dihedral',
      unit: '°',
      mean: 175.0,
      std_dev: 12.0,
      min: -178.0,
      max: 179.0,
      median: 174.0,
      points: [
        { frame_index: 0, time_ps: 0, value: 175 },
        { frame_index: 1, time_ps: 5000, value: -176 },
        { frame_index: 2, time_ps: 10000, value: 178 },
      ],
      histogram: [
        { bin_start: -180, bin_end: -165, count: 1, fraction: 0.33 },
        { bin_start: 165, bin_end: 180, count: 2, fraction: 0.67 },
      ],
    },
    { activeFrame: 1 }
  );
  assert.ok(geoSvg.includes('data-md-chart="geometry"'));
  assert.ok(geoSvg.includes('Distribution'));
  assert.ok(geoSvg.includes('data-md-frame="1"'));
});

test('Faz B & C MD: PCA/FEL, GROMOS Clusters, DCCM, DSSP, Binding Energy, Thermodynamics, Compare & Pub Report', () => {
  const fullReport = {
    ...sampleReport,
    pca_fel: {
      explained_variance_pct: [28.4, 15.2, 7.1],
      pc1_min: -5.0,
      pc1_max: 5.0,
      pc2_min: -4.0,
      pc2_max: 4.0,
      fel_grid_size: 4,
      temperature_k: 300,
      max_delta_g_kcal_mol: 2.5,
      fel_grid_kcal_mol: [
        0.0, 0.4, 1.2, null,
        0.5, 0.2, 0.9, 1.8,
        1.1, 0.8, 0.1, 0.7,
        null, 1.5, 0.6, 1.4,
      ],
      basins: [
        { basin_id: 1, pc1: -2.0, pc2: -1.5, delta_g_kcal_mol: 0.0, population_pct: 55.0, representative_frame_index: 1, time_ps: 1000 },
        { basin_id: 2, pc1: 2.0, pc2: 1.5, delta_g_kcal_mol: 0.35, population_pct: 32.0, representative_frame_index: 3, time_ps: 3000 },
      ],
      frames: [
        { frame_index: 0, time_ps: 0, pc1: -2.2, pc2: -1.3, pc3: 0.1, cluster_id: 1 },
        { frame_index: 1, time_ps: 1000, pc1: -2.0, pc2: -1.5, pc3: 0.2, cluster_id: 1 },
        { frame_index: 2, time_ps: 2000, pc1: 1.5, pc2: 1.2, pc3: -0.1, cluster_id: 2 },
        { frame_index: 3, time_ps: 3000, pc1: 2.0, pc2: 1.5, pc3: -0.2, cluster_id: 2 },
      ],
    },
    clustering: {
      algorithm: 'GROMOS (Daura 1999)',
      cutoff_angstrom: 1.5,
      total_frames: 4,
      sampled_frames: 4,
      clusters: [
        { cluster_id: 1, size: 2, population_pct: 50.0, medoid_frame_index: 1, medoid_time_ps: 1000, mean_intra_rmsd_angstrom: 0.45 },
        { cluster_id: 2, size: 2, population_pct: 50.0, medoid_frame_index: 3, medoid_time_ps: 3000, mean_intra_rmsd_angstrom: 0.55 },
      ],
      frame_cluster_ids: [1, 1, 2, 2],
    },
    dccm: {
      grid_size: 3,
      residue_labels: ['HIS A:10', 'GLU A:11', 'ALA A:12'],
      residue_keys: ['A:10', 'A:11', 'A:12'],
      matrix: [1.0, 0.72, -0.58, 0.72, 1.0, -0.2, -0.58, -0.2, 1.0],
      top_correlated: [{ res_i_label: 'HIS A:10', res_j_label: 'GLU A:11', res_i_key: 'A:10', res_j_key: 'A:11', corr: 0.72 }],
      top_anticorrelated: [{ res_i_label: 'HIS A:10', res_j_label: 'ALA A:12', res_i_key: 'A:10', res_j_key: 'A:12', corr: -0.58 }],
    },
    dssp_timeline: {
      residue_labels: ['HIS A:10', 'GLU A:11', 'ALA A:12'],
      residue_keys: ['A:10', 'A:11', 'A:12'],
      frame_indices: [0, 1, 2, 3],
      frame_times_ps: [0, 1000, 2000, 3000],
      matrix_codes: ['HHHH', 'EEEE', 'CTTC'],
      frame_summaries: [
        { frame_index: 0, time_ps: 0, helix_pct: 33.3, sheet_pct: 33.3, turn_pct: 0, coil_pct: 33.4 },
        { frame_index: 1, time_ps: 1000, helix_pct: 33.3, sheet_pct: 33.3, turn_pct: 33.4, coil_pct: 0 },
        { frame_index: 2, time_ps: 2000, helix_pct: 33.3, sheet_pct: 33.3, turn_pct: 33.4, coil_pct: 0 },
        { frame_index: 3, time_ps: 3000, helix_pct: 33.3, sheet_pct: 33.3, turn_pct: 0, coil_pct: 33.4 },
      ],
      mean_helix_pct: 33.3,
      mean_sheet_pct: 33.3,
      mean_turn_pct: 16.7,
      mean_coil_pct: 16.7,
      dynamic_residues: [
        { residue_key: 'A:12', res_name: 'ALA', chain: 'A', res_seq: 12, helix_pct: 0, sheet_pct: 0, turn_pct: 50, coil_pct: 50, transitions: 2 },
      ],
    },
  };

  assert.match(felEnergyToHex(0.2, 2.5), /^#[0-9a-f]{6}$/);
  assert.match(dccmCorrToHex(-0.7), /^#[0-9a-f]{6}$/);
  assert.match(dccmCorrToHex(0.8), /^#[0-9a-f]{6}$/);

  const pcaSvg = renderMdPcaFelChartSvg(fullReport, { activeFrame: 1 });
  assert.ok(pcaSvg.includes('data-md-chart="pca_fel"'));
  assert.ok(pcaSvg.includes('B1'));
  assert.ok(pcaSvg.includes('data-md-frame="1"'));

  const clSvg = renderMdClustersChartSvg(fullReport, { activeFrame: 1 });
  assert.ok(clSvg.includes('data-md-chart="clusters"'));
  assert.ok(clSvg.includes('Cluster #1'));

  const dccmSvg = renderMdDccmChartSvg(fullReport);
  assert.ok(dccmSvg.includes('data-md-chart="dccm"'));
  assert.ok(dccmSvg.includes('+0.72') && dccmSvg.includes('-0.58'));

  const dsspSvg = renderMdDsspChartSvg(fullReport, { activeFrame: 1 });
  assert.ok(dsspSvg.includes('data-md-chart="dssp"'));
  assert.ok(dsspSvg.includes('2 flips'));

  const enRep = {
    session_id: 'md_test_1',
    engine_label: 'Built-in Vina Empirical',
    mean_kcal_mol: -6.2,
    std_kcal_mol: 0.4,
    min_kcal_mol: -6.8,
    max_kcal_mol: -5.7,
    best_frame_index: 2,
    best_time_ps: 2000,
    points: [
      { frame_index: 0, time_ps: 0, score_kcal_mol: -5.7, gauss1: -2.0, gauss2: -1.5, repulsion: 0.5, hydrophobic: -1.2, hbond: -1.0, metal_term: -0.5 },
      { frame_index: 2, time_ps: 2000, score_kcal_mol: -6.8, gauss1: -2.4, gauss2: -1.6, repulsion: 0.4, hydrophobic: -1.4, hbond: -1.2, metal_term: -0.6 },
    ],
  };
  const enSvg = renderMdBindingEnergyChartSvg(enRep, { activeFrame: 2 });
  assert.ok(enSvg.includes('data-md-chart="binding_energy"'));
  assert.ok(enSvg.includes('-6.80') || enSvg.includes('-6.8'));

  const thSvg = renderMdThermodynamicsChartSvg({
    filename: 'energy.xvg',
    format: 'xvg',
    frame_count: 3,
    times_ps: [0, 1000, 2000],
    series: [{ name: 'Temperature', unit: 'K', mean: 300, std_dev: 1.5, min: 298, max: 302, values: [298, 300, 302] }],
  });
  assert.ok(thSvg.includes('data-md-chart="thermodynamics"'));
  assert.ok(thSvg.includes('Temperature'));

  const cmpSvg = renderMdComparisonChartSvg({
    runs: [
      { run_id: 'apo', label: 'Apo', role: 'apo', mean_bb_rmsd: 1.6, std_bb_rmsd: 0.3 },
      { run_id: 'holo', label: 'Holo', role: 'holo', mean_bb_rmsd: 1.1, std_bb_rmsd: 0.2 },
    ],
    rmsd_ensemble: [
      { time_ps: 0, mean: 0.5, std_dev: 0.1, min: 0.4, max: 0.6 },
      { time_ps: 5000, mean: 1.4, std_dev: 0.25, min: 1.1, max: 1.7 },
    ],
    delta_rmsf_base_label: 'Apo',
    delta_rmsf_target_label: 'Holo',
    delta_rmsf: [
      { residue_key: 'A:10', chain: 'A', res_seq: 10, res_name: 'HIS', base_rmsf: 1.5, target_rmsf: 0.8, delta_rmsf: -0.7, is_pocket: true },
      { residue_key: 'A:11', chain: 'A', res_seq: 11, res_name: 'GLU', base_rmsf: 0.9, target_rmsf: 1.4, delta_rmsf: 0.5, is_pocket: false },
    ],
  });
  assert.ok(cmpSvg.includes('data-md-chart="compare"'));
  assert.ok(cmpSvg.includes('Stabilized'));

  const pubSvg = buildMdPublicationFigureSvg({ session: { title: 'hCA II 100ns' }, report: fullReport, energyReport: enRep });
  assert.ok(pubSvg.includes('<svg') && pubSvg.includes('hCA II 100ns') && pubSvg.includes('>F<'));

  const pubHtml = buildMdPublicationReportHtml({ session: { title: 'hCA II 100ns' }, report: fullReport, energyReport: enRep });
  assert.ok(pubHtml.includes('<!DOCTYPE html>') && pubHtml.includes('GROMOS RMSD Conformational Clusters'));
});
