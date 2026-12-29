// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MD_FIGURE_LAYOUTS,
  MD_PUBLICATION_PRESETS,
  buildMdJournalReportHtml,
  buildMdPublicationTableDataset,
  composeMdJournalFigureSvg,
  computeMdSeriesStats,
  formatBooktabsLatex,
  formatDelimitedTable,
  formatMarkdownTable,
  formatWordBooktabsHtml,
  resolveDefaultMdPanelSlots,
} from '../src/mdPublicationReport.js';

const sampleSession = {
  session_id: 'md_hca2_100ns',
  title: 'hCA II + Acetazolamide',
  start_time_ps: 0,
  end_time_ps: 100000,
  frame_count: 4,
};

const sampleReport = {
  session_id: 'md_hca2_100ns',
  align_mode: 'backbone',
  analyzed_frames: 4,
  total_frames: 4,
  mean_backbone_rmsd_angstrom: 1.25,
  max_backbone_rmsd_angstrom: 1.8,
  mean_ligand_rmsd_angstrom: 0.65,
  max_ligand_rmsd_angstrom: 0.9,
  mean_rg_angstrom: 17.5,
  mean_sasa_angstrom2: 11200,
  mean_buried_sasa_angstrom2: 410,
  frames: [
    { frame_index: 0, time_ps: 0, backbone_rmsd_angstrom: 0.0, ligand_rmsd_angstrom: 0.0, rg_angstrom: 17.3, total_sasa_angstrom2: 11050, buried_sasa_angstrom2: 400, hbond_count: 2, metal_coord_count: 4 },
    { frame_index: 1, time_ps: 33000, backbone_rmsd_angstrom: 1.4, ligand_rmsd_angstrom: 0.8, rg_angstrom: 17.5, total_sasa_angstrom2: 11200, buried_sasa_angstrom2: 415, hbond_count: 3, metal_coord_count: 4 },
    { frame_index: 2, time_ps: 66000, backbone_rmsd_angstrom: 1.8, ligand_rmsd_angstrom: 0.9, rg_angstrom: 17.7, total_sasa_angstrom2: 11350, buried_sasa_angstrom2: 420, hbond_count: 2, metal_coord_count: 4 },
    { frame_index: 3, time_ps: 100000, backbone_rmsd_angstrom: 1.8, ligand_rmsd_angstrom: 0.9, rg_angstrom: 17.5, total_sasa_angstrom2: 11200, buried_sasa_angstrom2: 405, hbond_count: 3, metal_coord_count: 4 },
  ],
  rmsf: [
    { chain: 'A', res_seq: 94, res_name: 'HIS', code1: 'H', rmsf_angstrom: 0.48, is_pocket: true },
    { chain: 'A', res_seq: 199, res_name: 'THR', code1: 'T', rmsf_angstrom: 0.62, is_pocket: true },
    { chain: 'A', res_seq: 240, res_name: 'GLY', code1: 'G', rmsf_angstrom: 1.85, is_pocket: false },
  ],
  hbonds: [
    {
      protein_chain: 'A',
      protein_res_seq: 199,
      protein_res_name: 'THR',
      protein_atom: 'OG1',
      partner_label: 'AZM:B:1',
      partner_atom: 'N1',
      is_ligand_contact: true,
      occupancy_pct: 94.5,
      mean_distance_angstrom: 2.86,
    },
  ],
  metals: [
    {
      metal_label: 'ZN:Z:301',
      element: 'ZN',
      mean_coord_number: 4.0,
      donors: [
        { donor_label: 'HIS A:94', donor_atom: 'NE2', occupancy_pct: 100.0, mean_distance_angstrom: 2.08 },
      ],
    },
  ],
  interaction_timeline: {
    water_bridge_enabled: true,
    per_frame_total_contacts: [4, 5, 4, 5],
    residues: [
      { residue_key: 'A:199', chain: 'A', res_seq: 199, res_name: 'THR', any_contact_pct: 96.0, hbond_pct: 94.5, hydrophobic_pct: 12.0, metal_pct: 0, pi_stacking_pct: 0, water_bridge_pct: 15.0 },
      { residue_key: 'A:94', chain: 'A', res_seq: 94, res_name: 'HIS', any_contact_pct: 100.0, hbond_pct: 0, hydrophobic_pct: 25.0, metal_pct: 100.0, pi_stacking_pct: 42.0, water_bridge_pct: 0 },
    ],
  },
  dssp_timeline: {
    residue_labels: ['HIS A:94', 'THR A:199', 'GLY A:240'],
    residue_keys: ['A:94', 'A:199', 'A:240'],
    frame_indices: [0, 1, 2, 3],
    frame_times_ps: [0, 33000, 66000, 100000],
    matrix_codes: ['HHHH', 'EEEE', 'CCCC'],
    frame_summaries: [
      { frame_index: 0, time_ps: 0, helix_pct: 18.2, sheet_pct: 36.4, turn_pct: 14.0, coil_pct: 31.4 },
      { frame_index: 1, time_ps: 33000, helix_pct: 19.0, sheet_pct: 35.8, turn_pct: 14.2, coil_pct: 31.0 },
      { frame_index: 2, time_ps: 66000, helix_pct: 18.6, sheet_pct: 36.0, turn_pct: 13.8, coil_pct: 31.6 },
      { frame_index: 3, time_ps: 100000, helix_pct: 18.8, sheet_pct: 36.2, turn_pct: 14.0, coil_pct: 31.0 },
    ],
    mean_helix_pct: 18.65,
    mean_sheet_pct: 36.1,
    mean_turn_pct: 14.0,
    mean_coil_pct: 31.25,
    dynamic_residues: [],
  },
  clustering: {
    algorithm: 'GROMOS (Daura 1999)',
    cutoff_angstrom: 1.5,
    clusters: [
      { cluster_id: 1, size: 3, population_pct: 75.0, medoid_frame_index: 2, medoid_time_ps: 66000, mean_intra_rmsd_angstrom: 0.42 },
      { cluster_id: 2, size: 1, population_pct: 25.0, medoid_frame_index: 0, medoid_time_ps: 0, mean_intra_rmsd_angstrom: 0.0 },
    ],
  },
  pca_fel: {
    explained_variance_pct: [32.1, 18.4, 9.2],
    pc1_min: -3,
    pc1_max: 3,
    pc2_min: -3,
    pc2_max: 3,
    fel_grid_size: 2,
    max_delta_g_kcal_mol: 2.0,
    fel_grid_kcal_mol: [0.0, 0.8, 0.5, 1.9],
    basins: [
      { basin_id: 1, pc1: -1.2, pc2: -0.9, delta_g_kcal_mol: 0.0, population_pct: 68.5, representative_frame_index: 2, time_ps: 66000 },
    ],
    frames: [
      { frame_index: 0, time_ps: 0, pc1: -1.0, pc2: -0.8, cluster_id: 2 },
      { frame_index: 1, time_ps: 33000, pc1: -1.1, pc2: -0.9, cluster_id: 1 },
      { frame_index: 2, time_ps: 66000, pc1: -1.2, pc2: -0.9, cluster_id: 1 },
      { frame_index: 3, time_ps: 100000, pc1: -1.3, pc2: -1.0, cluster_id: 1 },
    ],
  },
};

const sampleEnergy = {
  engine_label: 'Built-in Vina Empirical',
  mean_kcal_mol: -7.45,
  std_kcal_mol: 0.32,
  min_kcal_mol: -7.92,
  max_kcal_mol: -7.01,
  best_frame_index: 2,
  best_time_ps: 66000,
  points: [
    { frame_index: 0, time_ps: 0, score_kcal_mol: -7.01 },
    { frame_index: 2, time_ps: 66000, score_kcal_mol: -7.92 },
  ],
};

test('computeMdSeriesStats computes unbiased sample SD, min, max, and final accurately', () => {
  const st = computeMdSeriesStats([2, 4, 4, 4, 5, 5, 7, 9]);
  assert.ok(st);
  assert.equal(st.count, 8);
  assert.equal(st.mean, 5);
  assert.ok(Math.abs(st.sd - 2.1380899) < 1e-4);
  assert.equal(st.min, 2);
  assert.equal(st.max, 9);
  assert.equal(st.final, 9);
  assert.equal(computeMdSeriesStats([null, undefined, Number.NaN]), null);
});

test('buildMdPublicationTableDataset builds Summary, Contacts (SID & fallback), Clusters, and Compare Booktabs tables with LaTeX escaping', () => {
  const summary = buildMdPublicationTableDataset({
    tableKind: 'summary',
    session: sampleSession,
    report: sampleReport,
    energyReport: sampleEnergy,
  });
  assert.ok(summary.rows.some((r) => r.id === 'bb_rmsd'));
  assert.ok(summary.rows.some((r) => r.id === 'lig_rmsd'));
  assert.ok(summary.rows.some((r) => r.id === 'dssp_helix'));
  assert.ok(summary.rows.some((r) => r.id === 'binding_energy'));

  const latex = formatBooktabsLatex(summary, { boldBest: true });
  assert.match(latex, /\\toprule/);
  assert.match(latex, /\\midrule/);
  assert.match(latex, /\\bottomrule/);
  assert.ok(latex.includes('\\AA{}$^2$'), 'SASA unit Å² must escape cleanly to pdflatex');
  assert.ok(latex.includes('$\\alpha$-Helix'), 'DSSP alpha must escape cleanly');
  assert.ok(latex.includes('$\\beta$-Sheet'), 'DSSP beta must escape cleanly');
  assert.ok(latex.includes('$\\pm$'), 'Mean ± SD must escape cleanly');

  const wordHtml = formatWordBooktabsHtml(summary, { standaloneDocument: true });
  assert.ok(wordHtml.includes('border-top:2px solid #0f172a'));
  assert.ok(wordHtml.includes('Backbone RMSD'));

  const md = formatMarkdownTable(summary);
  assert.ok(md.includes('| Metric | Mean ± SD |'));

  const tsv = formatDelimitedTable(summary, { delimiter: '\t' });
  assert.ok(tsv.split('\n').length >= 10);

  // Contacts (SID mode)
  const contactsSid = buildMdPublicationTableDataset({
    tableKind: 'contacts',
    session: sampleSession,
    report: sampleReport,
  });
  assert.equal(contactsSid.rows.length, 2);
  const contactsLatex = formatBooktabsLatex(contactsSid);
  assert.ok(contactsLatex.includes('$\\pi$--$\\pi$'), 'π–π column must escape cleanly for pdflatex');

  // Contacts fallback when interaction_timeline absent
  const contactsFallback = buildMdPublicationTableDataset({
    tableKind: 'contacts',
    session: sampleSession,
    report: { ...sampleReport, interaction_timeline: null },
  });
  assert.equal(contactsFallback.rows.length, 2);
  assert.equal(contactsFallback.rows[0].cells.kind, 'Metal (ZN)');

  // Clusters + FEL Basins
  const clusters = buildMdPublicationTableDataset({
    tableKind: 'clusters',
    session: sampleSession,
    report: sampleReport,
  });
  assert.equal(clusters.rows.length, 3);
  assert.equal(clusters.rows[0].cells.state, 'Cluster #1');
  assert.equal(clusters.rows[2].cells.state, 'FEL Basin B1');

  // Compare
  const cmp = buildMdPublicationTableDataset({
    tableKind: 'compare',
    session: sampleSession,
    comparisonReport: {
      runs: [
        { run_id: 'apo', label: 'Apo', role: 'apo', mean_bb_rmsd: 1.72, std_bb_rmsd: 0.28 },
        { run_id: 'holo', label: 'Holo', role: 'holo', mean_bb_rmsd: 1.15, std_bb_rmsd: 0.19 },
      ],
    },
  });
  assert.equal(cmp.rows.length, 2);
  assert.ok(cmp.rows[1].boldKeys.has('bb_rmsd'), 'Lowest BB RMSD run should be bolded');
});

test('composeMdJournalFigureSvg supports all layouts, Nature 300/600 DPI dimensions, panel swapping, and embedded Booktabs plate', () => {
  assert.ok(MD_PUBLICATION_PRESETS.nature_600.dpi === 600);
  assert.ok(MD_FIGURE_LAYOUTS.core_4_table.hasSummaryTable);

  const slots6 = resolveDefaultMdPanelSlots('full_6', { report: sampleReport, energyReport: sampleEnergy });
  assert.equal(slots6.length, 6);
  assert.equal(slots6[5], 'binding_energy');

  const fig300 = composeMdJournalFigureSvg({
    session: sampleSession,
    report: sampleReport,
    energyReport: sampleEnergy,
    presetId: 'nature_300',
    layout: 'full_6',
    labelStyle: 'upper',
  });
  assert.equal(fig300.widthMm, 180);
  assert.equal(fig300.dpi, 300);
  assert.equal(fig300.pixelWidth, 2126);
  assert.ok(fig300.svg.startsWith('<svg '));
  assert.ok(fig300.svg.includes('>A<') && fig300.svg.includes('>F<'));
  assert.ok(!fig300.svg.includes('NaN'));

  const fig600Table = composeMdJournalFigureSvg({
    session: sampleSession,
    report: sampleReport,
    energyReport: sampleEnergy,
    presetId: 'nature_600',
    layout: 'core_4_table',
    panelSlots: ['rmsd', 'rmsf', 'rg_sasa', 'dssp'],
    labelStyle: 'lower',
  });
  assert.equal(fig600Table.pixelWidth, 4252);
  assert.equal(fig600Table.dpi, 600);
  assert.ok(fig600Table.svg.includes('data-md-pub-panel="booktabs_summary"'));
  assert.ok(fig600Table.svg.includes('data-md-pub-panel="dssp"'));
  assert.ok(fig600Table.svg.includes('>a<') && fig600Table.svg.includes('>e<'));

  const html = buildMdJournalReportHtml({
    session: sampleSession,
    report: sampleReport,
    energyReport: sampleEnergy,
    layout: 'core_4',
  });
  assert.ok(html.includes('<!DOCTYPE html>'));
  assert.ok(html.includes('Table 1. Trajectory &amp; Convergence Summary'));
  assert.ok(html.includes('Table 3. GROMOS Conformational Clusters'));
});
