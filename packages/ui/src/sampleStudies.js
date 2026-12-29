// SPDX-License-Identifier: Apache-2.0
/**
 * Curated Zero-Install Sample Studies Gallery (`v0.4.1`).
 * Works identically offline on both `app.kitestudio.duzgunlab.com` (Browser Rust WASM) and Desktop,
 * loading bundled crystal complexes (`2HYY`, `4DFR`, `3HTB`) directly into guided scientific workflows
 * (including a 1-click Interactive Hit Triage & SAR Showcase on `2HYY` with transparent provenance).
 */

import { buildBatchTriageKey } from './hitTriage.js';

export const CURATED_SAMPLE_STUDIES = Object.freeze([
  {
    id: 'kinase-redock-2hyy',
    complexId: '2HYY',
    badge: 'Redocking · Pose Trust',
    title: 'ABL1 Kinase + Imatinib (2HYY)',
    subtitle: 'Vina 1.2.7 + prep-v2: 0.371 Å Top-1 · 7/7 PB-Valid · Hinge MET318 H-bond',
    targetTab: 'analyze',
    workflowMode: 'single',
    openPrepInspector: false,
    seedShowcaseBatch: false,
  },
  {
    id: 'fragment-cavity-3htb',
    complexId: '3HTB',
    badge: 'Buried Cavity · SASA',
    title: 'T4 Lysozyme + JZ4 (3HTB)',
    subtitle: 'Compact phenol fragment · 0.453 Å Top-1 · 192-pt FreeSASA & 2D pocket',
    targetTab: 'analyze',
    workflowMode: 'single',
    openPrepInspector: false,
    seedShowcaseBatch: false,
  },
  {
    id: 'antifolate-prep-4dfr',
    complexId: '4DFR',
    badge: 'pH 7.4 Ionization Audit',
    title: 'DHFR + Methotrexate (4DFR)',
    subtitle: 'Dicarboxylate Net -2 prep-v2 fix (6.94 → 1.27 Å) · Chemical Prep Inspector',
    targetTab: 'docking',
    workflowMode: 'single',
    openPrepInspector: true,
    seedShowcaseBatch: false,
  },
  {
    id: 'kinase-triage-showcase',
    complexId: '2HYY',
    badge: 'Hit Triage · SAR · Booktabs',
    title: 'ABL1 Virtual Screening & Hit Triage',
    subtitle: 'Curated 4-hit triage showcase (Keep/Review/Reject + Pose Trust + SAR + .kiteproj)',
    targetTab: 'docking',
    workflowMode: 'batch',
    openPrepInspector: false,
    seedShowcaseBatch: true,
  },
]);

export function getSampleStudyById(id) {
  return CURATED_SAMPLE_STUDIES.find((s) => s.id === id) || null;
}

/**
 * Builds an honest, transparently labeled curated 4-ligand Hit Triage showcase batch report on `2HYY`
 * so first-time Web App & Desktop visitors can immediately explore Keep/Review/Reject filtering,
 * Pose Trust badges, inline medicinal-chemistry notes, SAR scatter plots, LaTeX Booktabs tables,
 * and portable `.kiteproj` saving without uploading files first.
 */
export function buildCuratedTriageShowcaseStudy() {
  const complexId = '2HYY';
  const makeTrust = (status, passed, failedNames = []) => ({
    status,
    passed_checks: passed,
    total_checks: 7,
    severe_failures: status === 'invalid' ? failedNames.length || 1 : 0,
    warnings: status === 'caution' ? failedNames.length || 1 : 0,
    checks: [
      { id: 'bond_lengths', label: 'Bond Lengths', passed: !failedNames.includes('bond_lengths'), severity: failedNames.includes('bond_lengths') ? 'fail' : 'pass', detail: 'Within covalent tolerance' },
      { id: 'bond_angles', label: 'Bond Angles', passed: !failedNames.includes('bond_angles'), severity: failedNames.includes('bond_angles') ? 'fail' : 'pass', detail: 'Valence geometry intact' },
      { id: 'ring_planarity', label: 'Aromatic Ring Planarity', passed: !failedNames.includes('ring_planarity'), severity: failedNames.includes('ring_planarity') ? 'fail' : 'pass', detail: 'Planar rings <= 0.25 A' },
      { id: 'internal_clash', label: 'Intramolecular Clash', passed: !failedNames.includes('internal_clash'), severity: failedNames.includes('internal_clash') ? 'fail' : 'pass', detail: 'No severe internal overlap' },
      { id: 'protein_clash', label: 'Protein Steric Clash', passed: !failedNames.includes('protein_clash'), severity: failedNames.includes('protein_clash') ? 'fail' : 'pass', detail: failedNames.includes('protein_clash') ? 'Short contact with THR315 gatekeeper (1.82 A)' : 'Clean pocket packing' },
      { id: 'cofactor_metal_clash', label: 'Cofactor / Metal Clash', passed: true, severity: 'pass', detail: 'No cofactor clash' },
      { id: 'chirality_preserved', label: 'Chirality Preserved', passed: true, severity: 'pass', detail: 'Stereochemistry preserved' },
    ],
  });

  const batchReport = {
    batch_id: 'showcase_2hyy_triage_v041',
    complex_id: complexId,
    status: 'completed',
    engine_mode: 'showcase:vina_prep_v2',
    pipeline: 'vina',
    binary_version: 'AutoDock Vina v1.2.7 (Curated Showcase Study)',
    scoring_function: 'vina_empirical',
    seed: 42,
    total_ligands: 4,
    completed_ligands: 4,
    failed_ligands: 0,
    resumed_ligands: 0,
    elapsed_ms: 1420,
    results: [
      {
        rank: 1,
        ligand_id: 'DEMO_STI_01',
        ligand_name: 'Imatinib (Reference)',
        source_file: 'curated_kinase_showcase.sdf',
        format: 'sdf',
        status: 'completed',
        heavy_atom_count: 37,
        rotatable_bonds: 7,
        molecular_weight: 493.6,
        best_affinity_kcal: -11.42,
        best_ligand_efficiency: 0.309,
        best_hbond_count: 4,
        best_source_engine: 'vina',
        pose_count: 1,
        elapsed_ms: 340,
        poses: [
          {
            pose_id: 1,
            affinity_kcal: -11.42,
            rmsd_lb: 0.0,
            rmsd_ub: 0.0,
            ligand_efficiency: 0.309,
            hbond_count: 4,
            coords_centered: [],
            source_engine: 'vina',
            engine_rank: 1,
            consensus_score: -11.42,
            crystal_rmsd_angstrom: 0.371,
            pose_trust: makeTrust('valid', 7),
          },
        ],
      },
      {
        rank: 2,
        ligand_id: 'DEMO_NIL_02',
        ligand_name: 'Nilotinib_analog_CF3',
        source_file: 'curated_kinase_showcase.sdf',
        format: 'sdf',
        status: 'completed',
        heavy_atom_count: 39,
        rotatable_bonds: 6,
        molecular_weight: 529.5,
        best_affinity_kcal: -10.86,
        best_ligand_efficiency: 0.278,
        best_hbond_count: 3,
        best_source_engine: 'vina',
        pose_count: 1,
        elapsed_ms: 360,
        poses: [
          {
            pose_id: 1,
            affinity_kcal: -10.86,
            rmsd_lb: 0.0,
            rmsd_ub: 0.0,
            ligand_efficiency: 0.278,
            hbond_count: 3,
            coords_centered: [],
            source_engine: 'vina',
            engine_rank: 1,
            consensus_score: -10.86,
            pose_trust: makeTrust('valid', 7),
          },
        ],
      },
      {
        rank: 3,
        ligand_id: 'DEMO_DAS_03',
        ligand_name: 'Thiazole_amide_lead3',
        source_file: 'curated_kinase_showcase.sdf',
        format: 'sdf',
        status: 'completed',
        heavy_atom_count: 33,
        rotatable_bonds: 7,
        molecular_weight: 488.0,
        best_affinity_kcal: -9.54,
        best_ligand_efficiency: 0.289,
        best_hbond_count: 3,
        best_source_engine: 'vina',
        pose_count: 1,
        elapsed_ms: 350,
        poses: [
          {
            pose_id: 1,
            affinity_kcal: -9.54,
            rmsd_lb: 0.0,
            rmsd_ub: 0.0,
            ligand_efficiency: 0.289,
            hbond_count: 3,
            coords_centered: [],
            source_engine: 'vina',
            engine_rank: 1,
            consensus_score: -9.54,
            pose_trust: makeTrust('caution', 6, ['bond_angles']),
          },
        ],
      },
      {
        rank: 4,
        ligand_id: 'DEMO_DEC_04',
        ligand_name: 'Steric_clash_decoy4',
        source_file: 'curated_kinase_showcase.sdf',
        format: 'sdf',
        status: 'completed',
        heavy_atom_count: 36,
        rotatable_bonds: 9,
        molecular_weight: 512.4,
        best_affinity_kcal: -8.95,
        best_ligand_efficiency: 0.249,
        best_hbond_count: 1,
        best_source_engine: 'vina',
        pose_count: 1,
        elapsed_ms: 370,
        poses: [
          {
            pose_id: 1,
            affinity_kcal: -8.95,
            rmsd_lb: 0.0,
            rmsd_ub: 0.0,
            ligand_efficiency: 0.249,
            hbond_count: 1,
            coords_centered: [],
            source_engine: 'vina',
            engine_rank: 1,
            consensus_score: -8.95,
            pose_trust: makeTrust('invalid', 6, ['protein_clash']),
          },
        ],
      },
    ],
  };

  const now = Date.now();
  const triageMap = {
    [buildBatchTriageKey(complexId, 'DEMO_STI_01')]: {
      key: buildBatchTriageKey(complexId, 'DEMO_STI_01'),
      complex_id: complexId,
      ligand_id: 'DEMO_STI_01',
      ligand_name: 'Imatinib (Reference)',
      pose_id: 1,
      status: 'keep',
      note: 'MET318 hinge + GLU286/ASP381 DFG-out H-bonds intact; 7/7 PB-Valid.',
      updated_at_ms: now,
    },
    [buildBatchTriageKey(complexId, 'DEMO_NIL_02')]: {
      key: buildBatchTriageKey(complexId, 'DEMO_NIL_02'),
      complex_id: complexId,
      ligand_id: 'DEMO_NIL_02',
      ligand_name: 'Nilotinib_analog_CF3',
      pose_id: 1,
      status: 'keep',
      note: 'Strong CF3 hydrophobic back-pocket fill; prioritize for assay.',
      updated_at_ms: now,
    },
    [buildBatchTriageKey(complexId, 'DEMO_DAS_03')]: {
      key: buildBatchTriageKey(complexId, 'DEMO_DAS_03'),
      complex_id: complexId,
      ligand_id: 'DEMO_DAS_03',
      ligand_name: 'Thiazole_amide_lead3',
      pose_id: 1,
      status: 'review',
      note: 'Check amide torsion strain (6/7 Pose Trust caution) in Tab 2 3D.',
      updated_at_ms: now,
    },
    [buildBatchTriageKey(complexId, 'DEMO_DEC_04')]: {
      key: buildBatchTriageKey(complexId, 'DEMO_DEC_04'),
      complex_id: complexId,
      ligand_id: 'DEMO_DEC_04',
      ligand_name: 'Steric_clash_decoy4',
      pose_id: 1,
      status: 'reject',
      note: 'Rejected: Pose Trust protein steric clash with gatekeeper THR315.',
      updated_at_ms: now,
    },
  };

  return { batchReport, triageMap };
}
