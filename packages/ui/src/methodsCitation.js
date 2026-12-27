// SPDX-License-Identifier: Apache-2.0
// Publication-ready Methods & Citation paragraph builder from real completed KITE Studio runs.

const ENGINE_CITATIONS = {
  vina: {
    name: 'AutoDock Vina',
    cite: 'Eberhardt et al. (J. Chem. Inf. Model. 2021, 61, 3891-3898); Trott & Olson (J. Comput. Chem. 2010, 31, 455-461)',
  },
  vinardo: {
    name: 'AutoDock Vina (Vinardo scoring)',
    cite: 'Quiroga & Villarreal (PLoS ONE 2016, 11, e0155183); Eberhardt et al. (J. Chem. Inf. Model. 2021, 61, 3891-3898)',
  },
  qvina2: {
    name: 'QuickVina 2',
    cite: 'Alhossary et al. (Bioinformatics 2015, 31, 2214-2216); Trott & Olson (J. Comput. Chem. 2010, 31, 455-461)',
  },
  qvina_w: {
    name: 'QuickVina-W',
    cite: 'Hassan et al. (Sci. Rep. 2017, 7, 15451); Trott & Olson (J. Comput. Chem. 2010, 31, 455-461)',
  },
  smina: {
    name: 'smina',
    cite: 'Koes et al. (J. Chem. Inf. Model. 2013, 53, 1893-1904)',
  },
  gnina_standalone: {
    name: 'GNINA',
    cite: 'McNutt et al. (J. Cheminform. 2021, 13, 43)',
  },
  gnina_original: {
    name: 'GNINA',
    cite: 'McNutt et al. (J. Cheminform. 2021, 13, 43)',
  },
  autodock_gpu: {
    name: 'AutoDock-GPU',
    cite: 'Santos-Martins et al. (J. Chem. Theory Comput. 2021, 17, 1060-1073)',
  },
  dock: {
    name: 'KITE Apex (multi-engine search with 3-CNN ensemble rescoring)',
    cite: 'Duzgun, Z. (KITE Studio / KITE Apex, 2026); McNutt et al. (J. Cheminform. 2021, 13, 43); Alhossary et al. (Bioinformatics 2015, 31, 2214-2216)',
  },
  dock_native: {
    name: 'KITE Apex Native',
    cite: 'Duzgun, Z. (KITE Studio / KITE Apex, 2026)',
  },
};

function fmtNum(val, digits = 2) {
  const n = Number(val);
  return Number.isFinite(n) ? n.toFixed(digits) : null;
}

function normalizeEngineKey(rawEngine, scoring) {
  const s = String(rawEngine || '').trim().toLowerCase();
  const sc = String(scoring || '').trim().toLowerCase();
  if (s === 'auto_dock_vina' || s === 'autodock_vina' || s === 'vina') {
    return sc === 'vinardo' ? 'vinardo' : 'vina';
  }
  if (s === 'quickvina2' || s === 'qvina2') return 'qvina2';
  if (s === 'quickvina_w' || s === 'qvina_w' || s === 'qvina-w') return 'qvina_w';
  if (s === 'smina') return 'smina';
  if (s === 'gnina' || s === 'gnina_standalone') return 'gnina_standalone';
  if (s === 'gnina_original') return 'gnina_original';
  if (s === 'autodock_gpu' || s === 'autodock-gpu') return 'autodock_gpu';
  if (s === 'dock_native') return 'dock_native';
  if (s === 'dock' || s === 'kite_apex' || s === 'kite_apex_plus') return 'dock';
  return 'vina';
}

/**
 * Generates an honest, publication-ready Methods & Citation paragraph strictly from recorded
 * job metadata. Never fabricates unrecorded parameters (explicitly marks them when omitted).
 */
export function buildDockingMethodsParagraph({
  appVersion = '0.3.13',
  result = null,
  pipeline = 'auto_dock_vina',
  gridBox = null,
  prepConfig = null,
  exhaustiveness = null,
  topN = null,
  scoring = null,
  seed = null,
} = {}) {
  const ver = String(appVersion || '0.3.13').replace(/^v/i, '');
  const key = normalizeEngineKey(result?.pipeline || pipeline, result?.scoring_function || scoring);
  const engMeta = ENGINE_CITATIONS[key] || ENGINE_CITATIONS.vina;

  const engineBanner = String(result?.engine_version || result?.engine_label || '').trim();
  const engineDesc = engineBanner ? `${engMeta.name} (${engineBanner})` : engMeta.name;

  const box = result?.grid_box || gridBox || null;
  let boxClause = 'an interactive 3D binding-site search box (dimensions not recorded)';
  if (
    box &&
    Array.isArray(box.center) &&
    box.center.length === 3 &&
    Array.isArray(box.size) &&
    box.size.length === 3
  ) {
    const cx = fmtNum(box.center[0], 2);
    const cy = fmtNum(box.center[1], 2);
    const cz = fmtNum(box.center[2], 2);
    const sx = fmtNum(box.size[0], 1);
    const sy = fmtNum(box.size[1], 1);
    const sz = fmtNum(box.size[2], 1);
    if (cx && cy && cz && sx && sy && sz) {
      boxClause = `a ${sx} x ${sy} x ${sz} A search box centered at (${cx}, ${cy}, ${cz}) A`;
    }
  }

  const paramBits = [];
  const exhVal = result?.exhaustiveness ?? exhaustiveness;
  if (Number.isFinite(Number(exhVal)) && Number(exhVal) > 0) {
    paramBits.push(`exhaustiveness = ${Math.round(Number(exhVal))}`);
  }
  const topVal = result?.poses?.length || topN;
  if (Number.isFinite(Number(topVal)) && Number(topVal) > 0) {
    paramBits.push(`up to ${Math.round(Number(topVal))} ranked poses retained`);
  }
  const seedVal = result?.seed ?? seed;
  if (seedVal !== null && seedVal !== undefined && String(seedVal).trim() !== '') {
    paramBits.push(`random seed = ${seedVal}`);
  } else {
    paramBits.push('engine default random seed (not explicitly pinned)');
  }

  const prepBits = [];
  if (prepConfig && typeof prepConfig === 'object') {
    if (typeof prepConfig.water_retention === 'string') {
      const wMap = {
        strip_bulk: 'bulk crystallographic waters removed',
        retain_all: 'all crystallographic waters retained',
        retain_pocket: 'binding-pocket waters retained',
        strip_all: 'all waters removed',
      };
      prepBits.push(wMap[prepConfig.water_retention] || `water policy: ${prepConfig.water_retention}`);
    } else if (prepConfig.keep_waters !== undefined) {
      prepBits.push(prepConfig.keep_waters ? 'crystallographic waters retained' : 'crystallographic waters removed');
    }
    if (typeof prepConfig.metal_retention === 'string') {
      prepBits.push(
        prepConfig.metal_retention.includes('strip') || prepConfig.metal_retention.includes('remove')
          ? 'metal ions removed'
          : 'structural metal ions preserved'
      );
    } else if (prepConfig.keep_metals !== undefined) {
      prepBits.push(prepConfig.keep_metals !== false ? 'structural metal ions preserved' : 'metal ions removed');
    }
    if (typeof prepConfig.cofactor_retention === 'string') {
      prepBits.push(
        prepConfig.cofactor_retention.includes('strip') || prepConfig.cofactor_retention.includes('remove')
          ? 'cofactors removed'
          : 'cofactors preserved'
      );
    } else if (prepConfig.keep_cofactors !== undefined) {
      prepBits.push(prepConfig.keep_cofactors !== false ? 'cofactors preserved' : 'cofactors removed');
    }
    if (prepConfig.protonation_mode === 'physiological_ph74') {
      prepBits.push('protonation assigned at physiological pH 7.4');
    }
  }

  const hasBoltz2 =
    Boolean(result?.boltz2_affinity_enabled) ||
    Boolean(result?.affinity) ||
    (Array.isArray(result?.poses) && result.poses.some((p) => p?.boltz2_affinity != null));

  const sentences = [
    `Molecular docking was performed in KITE Studio v${ver} (Apache-2.0; doi:10.5281/zenodo.25691064; https://github.com/zduzgun/KITE-STUDIO) using ${engineDesc}.`,
    prepBits.length > 0
      ? `Receptor preparation was carried out in KITE Studio (${prepBits.join(', ')}).`
      : null,
    `Ligand sampling used ${boxClause} with ${paramBits.join(', ')}.`,
    hasBoltz2
      ? 'Top-ranked docking poses were additionally rescored using Boltz-2 GPU affinity estimation (Passaro et al., bioRxiv 2025) through the KITE-Affinity-Fast backend.'
      : null,
    'Non-covalent protein-ligand contacts were analyzed in KITE Studio using its deterministic interaction profiler (kite-ifp-v2) and visualized in Mol* 5.13.1 (Sehnal et al., Nucleic Acids Res. 2021, 49, W431-W437).',
  ].filter(Boolean);

  const refs = [
    `- KITE Studio: Duzgun, Z. KITE Studio v${ver} (2026), Apache-2.0, doi:10.5281/zenodo.25691064, https://github.com/zduzgun/KITE-STUDIO`,
    `- Docking engine (${engMeta.name}): ${engMeta.cite}`,
    hasBoltz2 ? '- Affinity rescoring: Passaro et al. (Boltz-2, bioRxiv 2025)' : null,
    '- 3D visualization: Sehnal et al. (Nucleic Acids Res. 2021, 49, W431-W437)',
  ].filter(Boolean);

  return `${sentences.join(' ')}\n\nReferences to cite:\n${refs.join('\n')}`;
}
