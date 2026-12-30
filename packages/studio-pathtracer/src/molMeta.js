// SPDX-License-Identifier: Apache-2.0
// Pure-JS molecular constants and built-in complex/preset definitions (zero Three.js imports).

import { STUDIO_STYLE_PRESETS } from '@kite-studio/scene';

export const VDW_RADII = {
  H: 1.2, C: 1.7, N: 1.55, O: 1.52, F: 1.47,
  P: 1.8, S: 1.8, CL: 1.75, BR: 1.85, I: 1.98,
  ZN: 1.39, MG: 1.73, FE: 1.56, CU: 1.4, CA: 1.97, MN: 1.61, CO: 1.52, NI: 1.63, CD: 1.58,
};

export const METAL_ELEMENTS = new Set([
  'ZN', 'MG', 'FE', 'CU', 'CA', 'MN', 'CO', 'NI', 'CD', 'FE2', 'CU1', '3CO', '3NI',
]);

export const CPK_COLORS = {
  C: 0x3b4452, N: 0x2b6cb0, O: 0xd9383a, S: 0xd4a017,
  F: 0x2ecc71, CL: 0x1abc9c, P: 0xe67e22, H: 0xe2e8f0,
};

export const PRESET_DEFINITIONS = STUDIO_STYLE_PRESETS;

export const COMPLEX_CONFIGS = {
  '2HYY': {
    file: './data/2HYY.pdb',
    ligandRes: 'STI',
    title: 'Human ABL1 Kinase + Imatinib (2HYY)',
    surfaceChainFilter: null,
    fullSurfaceChains: ['A'],
    cameraDir: [-0.389, 0.466, 0.795],
    cameraUp: [0.921, 0.229, 0.316],
    cameraDist: 88.0,
    targetUpShift: 3.4,
    targetRightShift: -4.8,
    carveMode: 'pocket_window',
    windowFrontOffset: 1.6,
    windowRadius: 10.8,
    rearSealOffset: -6.8,
    hideSingleChainRibbon: true,
    pocketRadius: 4.8,
  },
  '3HTB': {
    file: './data/3HTB.pdb',
    ligandRes: 'JZ4',
    title: 'T4 Lysozyme L99A + 2-Propylphenol (3HTB)',
    surfaceChainFilter: null,
    fullSurfaceChains: ['A'],
    cameraDir: [0.82, -0.25, 0.52],
    cameraUp: [0.0, 1.0, 0.0],
    cameraDist: 70.0,
    targetUpShift: 6.2,
    targetRightShift: 6.4,
    carveMode: 'pocket_window',
    windowFrontOffset: 2.0,
    windowRadius: 7.4,
    rearSealOffset: -5.4,
    hideSingleChainRibbon: true,
    pocketRadius: 4.6,
  },
  '4DFR': {
    file: './data/4DFR.pdb',
    ligandRes: 'MTX',
    title: 'E. coli DHFR + Methotrexate (4DFR)',
    surfaceChainFilter: null,
    fullSurfaceChains: ['B'],
    cameraDir: [0.481, -0.142, -0.865],
    cameraUp: [0.0, 1.0, 0.0],
    cameraDist: 76.0,
    targetUpShift: -2.2,
    targetRightShift: -4.4,
    carveMode: 'pocket_window',
    windowFrontOffset: 1.8,
    windowRadius: 9.2,
    rearSealOffset: -6.2,
    hideSingleChainRibbon: true,
    pocketRadius: 4.6,
  },
};
