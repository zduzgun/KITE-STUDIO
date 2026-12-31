// SPDX-License-Identifier: Apache-2.0
// T6: Reproducible Science — KITE Script v2, Offline SMILES→3D & Signed .kiteproj (~2.5 min).
// 100% LIVE on both Desktop (Tauri v2) and Browser Rust WASM (`app.kitestudio.duzgunlab.com`).

export const T6_REPRODUCIBLE_SCIENCE = Object.freeze({
  id: 't6-reproducible-science',
  code: 'T6',
  complexId: '2HYY',
  durationSec: 150,
  localeKey: 't6',
  provenance: 'LIVE',
  nextScenarioId: 't7-md-movie',
  steps: [
    {
      id: 'load',
      targetId: 'topbar.complexSelect',
      provenance: 'LIVE',
      action: { type: 'loadComplex', complexId: '2HYY' },
      expect: { type: 'complexLoaded', complexId: '2HYY' },
      checkpoint: { tab: 'analyze', complexId: '2HYY', analyzeSection: 'view' },
    },
    {
      id: 'openScript',
      targetId: 'topbar.scriptConsole',
      postTargetId: 'script.consolePanel',
      provenance: 'LIVE',
      action: { type: 'openScriptConsole' },
      expect: { type: 'scriptConsoleOpen', open: true },
      checkpoint: { tab: 'analyze', complexId: '2HYY', scriptOpen: true },
    },
    {
      id: 'runSelection',
      targetId: 'script.runButton',
      provenance: 'LIVE',
      action: {
        type: 'runKiteScript',
        script: 'define pocket = byres (around 4.5 of ligand)\nselect pocket and protein\nzoom ligand',
      },
      expect: { type: 'hasScriptOutput' },
      checkpoint: { tab: 'analyze', complexId: '2HYY', scriptOpen: true },
    },
    {
      id: 'runDistance',
      targetId: 'script.runButton',
      provenance: 'LIVE',
      action: {
        type: 'runKiteScript',
        script: 'distance chain A and resn MET and resi 318 and name N, ligand and elem N',
      },
      expect: { type: 'hasScriptOutput' },
      checkpoint: { tab: 'analyze', complexId: '2HYY', scriptOpen: true },
    },
    {
      id: 'runSmiles3d',
      targetId: 'script.runButton',
      provenance: 'LIVE',
      expensive: true,
      action: {
        type: 'runKiteScript',
        script: 'smiles CC(=O)Oc1ccccc1C(=O)O Aspirin_Tutorial',
      },
      expect: { type: 'hasScriptOutput' },
      checkpoint: { tab: 'analyze', complexId: '2HYY', scriptOpen: true },
    },
    {
      id: 'closeScript',
      targetId: 'topbar.scriptConsole',
      provenance: 'LIVE',
      action: { type: 'closeScriptConsole' },
      expect: { type: 'scriptConsoleOpen', open: false },
      checkpoint: { tab: 'analyze', complexId: '2HYY', scriptOpen: false },
    },
    {
      id: 'methodsAudit',
      targetId: 'topbar.exportMenu',
      provenance: 'LIVE',
      action: { type: 'openMethodsWriter' },
      expect: { type: 'modalVisible', modal: 'methods' },
      checkpoint: { tab: 'analyze', complexId: '2HYY' },
    },
    {
      id: 'projectAudit',
      targetId: 'topbar.projectMenu',
      provenance: 'LIVE',
      action: { type: 'openProjectAudit' },
      expect: { type: 'modalVisible', modal: 'project' },
      checkpoint: { tab: 'analyze', complexId: '2HYY' },
    },
    {
      id: 'complete',
      targetId: 'topbar.projectMenu',
      provenance: 'LIVE',
      action: { type: 'closeModals' },
      challengeAction: { type: 'openScriptConsole' },
      expect: { type: 'complexLoaded', complexId: '2HYY' },
      checkpoint: { tab: 'analyze', complexId: '2HYY' },
    },
  ],
});
