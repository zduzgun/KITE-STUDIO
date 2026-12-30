// SPDX-License-Identifier: Apache-2.0
/**
 * Pure Publication Booktabs Table & Vector SAR / Score Chart Builder for KITE Studio Tab 1.
 * Supports Single Docking (Ranked Poses), Batch Virtual Screening (1×N), and
 * Multi-Protein Selectivity Matrix (M×N) with LaTeX (booktabs), Word/Rich HTML,
 * Markdown, TSV/CSV, and crisp vector SVG charts (Bars, SAR Scatter/Funnel, Heatmap).
 *
 * Pure JS, Zero GPL, deterministic and directly unit-testable in Node.
 */

import {
  buildBatchTriageKey,
  buildPoseTriageKey,
  formatTriageLabel,
  getTriageEntry,
  matchesTriageFilter,
} from './hitTriage.js';

function escapeHtmlStr(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeLatexStr(s) {
  return String(s ?? '')
    .replace(/\\/g, '\\textbackslash{}')
    .replace(/([&%$#_{}])/g, '\\$1')
    .replace(/~/g, '\\textasciitilde{}')
    .replace(/\^/g, '\\textasciicircum{}')
    .replace(/Å/g, '\\AA{}')
    .replace(/²/g, '$^2$')
    .replace(/Δ/g, '$\\Delta$')
    .replace(/α/g, '$\\alpha$')
    .replace(/β/g, '$\\beta$')
    .replace(/π/g, '$\\pi$')
    .replace(/ρ/g, '$\\rho$')
    .replace(/τ/g, '$\\tau$')
    .replace(/±/g, '$\\pm$')
    .replace(/−/g, '$-$')
    .replace(/–/g, '--');
}

function finiteOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function fmtNum(v, decimals = 2) {
  const n = finiteOrNull(v);
  return n === null ? '—' : n.toFixed(decimals);
}

/**
 * Computes Hopkins Ligand Efficiency `LE = -ΔG / N_heavy` (kcal/mol per heavy atom).
 * Returns `null` unless both binding energy `< 0` and heavy-atom count `> 0` are known.
 */
export function computeLigandEfficiency(affinityKcal, heavyAtoms) {
  const dg = finiteOrNull(affinityKcal);
  const ha = finiteOrNull(heavyAtoms);
  if (dg === null || ha === null || ha <= 0) return null;
  return Number(((-dg) / ha).toFixed(3));
}

/**
 * Builds a normalized tabular + plotting dataset from Single Docking, Batch Screening (1×N),
 * or Multi-Protein Matrix (M×N) results. Never fabricates missing columns or metrics.
 *
 * @param {{
 *   source?: 'single' | 'batch' | 'multi',
 *   complexId?: string,
 *   dockingResult?: object | null,
 *   batchReport?: object | null,
 *   multiReport?: object | null,
 *   ligandLibrary?: Array<object>,
 *   topN?: number | null,
 *   includeFailed?: boolean,
 * }} opts
 */
function resolveDatasetProvenanceTier(report) {
  const explicit = String(report?.provenance_tier || '').trim().toUpperCase();
  if (explicit === 'ILLUSTRATIVE' || explicit === 'REFERENCE' || explicit === 'LIVE') {
    return explicit;
  }
  if (String(report?.engine_mode || '').toLowerCase().startsWith('showcase:')) {
    return 'ILLUSTRATIVE';
  }
  return 'LIVE';
}

function formatProvenanceCaptionPrefix(tier) {
  if (tier === 'ILLUSTRATIVE') {
    return '[ILLUSTRATIVE TEACHING FIXTURE — NOT LIVE SCREENING DATA] ';
  }
  if (tier === 'REFERENCE') {
    return '[REFERENCE BENCHMARK DATA] ';
  }
  return '';
}

function formatPoseTrustCell(pt) {
  if (!pt || typeof pt !== 'object') return '—';
  const st = String(pt.status || 'valid').toLowerCase();
  const label = st === 'invalid' ? 'Invalid' : st === 'caution' ? 'Caution' : 'Valid';
  const passed = Number(pt.passed_checks ?? 0);
  const total = Number(pt.total_checks ?? 7);
  return `${label} (${passed}/${total})`;
}

export function buildDockingComparisonDataset({
  source = 'single',
  complexId = '',
  dockingResult = null,
  batchReport = null,
  multiReport = null,
  ligandLibrary = [],
  topN = null,
  includeFailed = false,
  onlyValidPoses = false,
  triageMap = null,
  triageFilter = 'all',
} = {}) {
  const libById = new Map();
  for (const item of ligandLibrary || []) {
    if (item?.ligand_id) libById.set(String(item.ligand_id), item);
  }
  const limit =
    topN !== null && topN !== undefined && Number(topN) > 0
      ? Math.max(1, Math.round(Number(topN)))
      : Infinity;

  if (source === 'multi') {
    const targets = Array.isArray(multiReport?.targets) ? multiReport.targets : [];
    const rawRows = Array.isArray(multiReport?.matrix_rows) ? multiReport.matrix_rows : [];
    const sliced = rawRows.slice(0, limit);
    const columns = [
      { key: 'ligand', label: 'Ligand', align: 'left' },
      { key: 'best_target', label: 'Best Target', align: 'left' },
      { key: 'delta', label: 'Δ (kcal/mol)', align: 'right' },
      ...targets.map((t) => ({
        key: `t:${t.complex_id}`,
        label: String(t.complex_id || 'Target'),
        align: 'right',
        isTargetCol: true,
        targetId: String(t.complex_id || ''),
      })),
    ];

    const rows = sliced.map((r, idx) => {
      const cellsMap = new Map();
      for (const c of r.cells || []) {
        if (c?.complex_id) cellsMap.set(String(c.complex_id), c);
      }
      const bestTarget = String(r.best_complex_id || '—');
      const deltaVal = finiteOrNull(r.selectivity_delta_kcal);
      const out = {
        id: String(r.ligand_id || `lig_${idx + 1}`),
        label: String(r.ligand_name || r.ligand_id || `Ligand ${idx + 1}`),
        bestTarget,
        deltaKcal: deltaVal,
        cells: {
          ligand: String(r.ligand_name || r.ligand_id || `Ligand ${idx + 1}`),
          best_target: bestTarget,
          delta: deltaVal !== null ? deltaVal.toFixed(2) : '—',
        },
        boldKeys: new Set(),
        matrixValues: {},
      };
      for (const t of targets) {
        const tid = String(t.complex_id || '');
        const cell = cellsMap.get(tid);
        const aff = finiteOrNull(cell?.best_affinity_kcal);
        out.cells[`t:${tid}`] = aff !== null ? aff.toFixed(2) : '—';
        out.matrixValues[tid] = aff;
        if (aff !== null && tid === bestTarget) {
          out.boldKeys.add(`t:${tid}`);
        }
      }
      return out;
    });

    const provenanceTier = resolveDatasetProvenanceTier(multiReport);
    const provPrefix = formatProvenanceCaptionPrefix(provenanceTier);
    return {
      source: 'multi',
      provenanceTier,
      title: `${provPrefix}Multi-Protein Docking Selectivity Matrix (${targets.length} targets × ${rows.length} ligands)`,
      caption: `${provPrefix}Multi-protein docking binding energies (kcal/mol) across ${targets.length} targets and ${rows.length} ligands generated by KITE Studio. Bold values indicate the highest-affinity target per ligand; Δ denotes selectivity margin between the best and second-best targets.`,
      latexLabel: 'tab:kite_multi_matrix',
      columns,
      rows,
      targets: targets.map((t) => String(t.complex_id || '')),
      defaultChartMode: 'heatmap',
      supportedCharts: ['heatmap', 'bar'],
    };
  }

  if (source === 'batch') {
    const rawRows = Array.isArray(batchReport?.results) ? batchReport.results : [];
    const batchCid = String(batchReport?.complex_id || complexId || '').toUpperCase();
    const filtered = rawRows.filter((r) => {
      if (!includeFailed && String(r?.status || '').toLowerCase() === 'failed') return false;
      if (onlyValidPoses) {
        const pt = r?.poses?.[0]?.pose_trust;
        if (pt && String(pt.status || '').toLowerCase() === 'invalid') return false;
      }
      if (triageFilter && triageFilter !== 'all') {
        const te = getTriageEntry(triageMap, buildBatchTriageKey(batchCid, r?.ligand_id));
        if (!matchesTriageFilter(te?.status, triageFilter)) return false;
      }
      return true;
    });
    const sliced = filtered.slice(0, limit);

    const hasCnn = sliced.some((r) => finiteOrNull(r?.best_cnn_score) !== null);
    const hasPk = sliced.some((r) => finiteOrNull(r?.best_cnn_affinity_pk) !== null);
    const hasBoltz = sliced.some((r) => finiteOrNull(r?.boltz2_hybrid_pk) !== null);
    const hasPoseTrust = sliced.some((r) => r?.poses?.[0]?.pose_trust != null);
    const hasTriage = sliced.some((r) => getTriageEntry(triageMap, buildBatchTriageKey(batchCid, r?.ligand_id)) != null);
    const hasTriageNotes = sliced.some((r) => {
      const te = getTriageEntry(triageMap, buildBatchTriageKey(batchCid, r?.ligand_id));
      return Boolean(te?.note && String(te.note).trim());
    });
    const hasMw = sliced.some((r) => {
      const lib = libById.get(String(r?.ligand_id || ''));
      return finiteOrNull(r?.mw ?? r?.molecular_weight ?? lib?.mw ?? lib?.molecular_weight) !== null;
    });
    const hasLe = sliced.some((r) => {
      const lib = libById.get(String(r?.ligand_id || ''));
      const ha = r?.heavy_atoms ?? r?.heavy_atom_count ?? r?.atom_count ?? lib?.atom_count ?? lib?.heavy_atoms ?? lib?.heavy_atom_count;
      return computeLigandEfficiency(r?.best_affinity_kcal, ha) !== null;
    });

    const columns = [
      { key: 'rank', label: 'Rank', align: 'right' },
      { key: 'ligand', label: 'Ligand', align: 'left' },
      { key: 'affinity', label: 'ΔG (kcal/mol)', align: 'right' },
      ...(hasLe ? [{ key: 'le', label: 'LE (kcal/mol/HA)', align: 'right' }] : []),
      ...(hasCnn ? [{ key: 'cnn', label: 'CNN Score', align: 'right' }] : []),
      ...(hasPk ? [{ key: 'pk', label: 'CNN pK', align: 'right' }] : []),
      ...(hasBoltz ? [{ key: 'boltz2_pk', label: 'Boltz-2 pK', align: 'right' }] : []),
      ...(hasMw ? [{ key: 'mw', label: 'MW (Da)', align: 'right' }] : []),
      ...(hasPoseTrust ? [{ key: 'pose_trust', label: 'Pose Trust', align: 'left' }] : []),
      ...(hasTriage ? [{ key: 'triage', label: 'Triage', align: 'left' }] : []),
      ...(hasTriageNotes ? [{ key: 'notes', label: 'Notes', align: 'left' }] : []),
      { key: 'engine', label: 'Engine', align: 'left' },
    ];

    let bestAffinity = Infinity;
    for (const r of sliced) {
      const a = finiteOrNull(r?.best_affinity_kcal);
      if (a !== null && a < bestAffinity) bestAffinity = a;
    }

    const rows = sliced.map((r, idx) => {
      const lib = libById.get(String(r?.ligand_id || ''));
      const aff = finiteOrNull(r?.best_affinity_kcal);
      const ha = finiteOrNull(r?.heavy_atoms ?? r?.heavy_atom_count ?? r?.atom_count ?? lib?.atom_count ?? lib?.heavy_atoms ?? lib?.heavy_atom_count);
      const mw = finiteOrNull(r?.mw ?? r?.molecular_weight ?? lib?.mw ?? lib?.molecular_weight);
      const le = computeLigandEfficiency(aff, ha);
      const cnn = finiteOrNull(r?.best_cnn_score);
      const pk = finiteOrNull(r?.best_cnn_affinity_pk);
      const b2 = finiteOrNull(r?.boltz2_hybrid_pk);
      const te = getTriageEntry(triageMap, buildBatchTriageKey(batchCid, r?.ligand_id));
      const boldKeys = new Set();
      if (aff !== null && Math.abs(aff - bestAffinity) < 1e-6) {
        boldKeys.add('affinity');
      }
      return {
        id: String(r.ligand_id || `batch_${idx + 1}`),
        label: String(r.ligand_name || r.ligand_id || `Ligand ${idx + 1}`),
        rank: Number(r.rank ?? idx + 1),
        affinityKcal: aff,
        le,
        mw,
        heavyAtoms: ha,
        cnnScore: cnn,
        cnnPk: pk,
        boltz2Pk: b2,
        triageStatus: te?.status || 'unreviewed',
        cells: {
          rank: String(r.rank ?? idx + 1),
          ligand: String(r.ligand_name || r.ligand_id || `Ligand ${idx + 1}`),
          affinity: fmtNum(aff, 2),
          le: fmtNum(le, 3),
          cnn: fmtNum(cnn, 3),
          pk: fmtNum(pk, 2),
          boltz2_pk: fmtNum(b2, 2),
          mw: fmtNum(mw, 1),
          pose_trust: formatPoseTrustCell(r?.poses?.[0]?.pose_trust),
          triage: formatTriageLabel(te?.status),
          notes: te?.note ? String(te.note) : '—',
          engine: String(r.best_source_engine || batchReport?.pipeline || 'vina'),
        },
        boldKeys,
      };
    });

    const targetLabel = batchReport?.complex_id || complexId || 'Receptor';
    const provenanceTier = resolveDatasetProvenanceTier(batchReport);
    const provPrefix = formatProvenanceCaptionPrefix(provenanceTier);
    return {
      source: 'batch',
      provenanceTier,
      title: `${targetLabel} Virtual Screening Comparison (${rows.length} ligands)`,
      caption: `${provPrefix}Ranked virtual screening docking scores against ${targetLabel} (${rows.length} ligands, KITE Studio). ${hasLe ? 'LE denotes Hopkins ligand efficiency (−ΔG / N_heavy).' : ''} Bold highlights the highest-affinity hit.`,
      latexLabel: `tab:kite_batch_${String(targetLabel).toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
      columns,
      rows,
      hasMw,
      hasLe,
      defaultChartMode: 'bar',
      supportedCharts: hasMw ? ['bar', 'scatter'] : ['bar'],
    };
  }

  // Default: Single Docking (Ranked Poses)
  const rawPoses = Array.isArray(dockingResult?.poses) ? dockingResult.poses : [];
  const singleCid = String(dockingResult?.complex_id || complexId || '').toUpperCase();
  const singleRunId = Number(dockingResult?.run_id || 0);
  const poses = rawPoses.filter((p, idx) => {
    if (onlyValidPoses && p?.pose_trust && String(p.pose_trust.status || '').toLowerCase() === 'invalid') {
      return false;
    }
    if (triageFilter && triageFilter !== 'all') {
      const te = getTriageEntry(triageMap, buildPoseTriageKey(singleCid, singleRunId, p?.pose_id ?? idx + 1));
      if (!matchesTriageFilter(te?.status, triageFilter)) return false;
    }
    return true;
  });
  const sliced = poses.slice(0, limit);
  const hasCnn = sliced.some((p) => finiteOrNull(p?.cnn_score) !== null);
  const hasPk = sliced.some((p) => finiteOrNull(p?.cnn_affinity_pk) !== null);
  const hasCrystalRmsd = sliced.some((p) => finiteOrNull(p?.crystal_rmsd_angstrom) !== null);
  const hasPoseTrust = sliced.some((p) => p?.pose_trust != null);
  const hasPoseTriage = sliced.some((p, idx) =>
    getTriageEntry(triageMap, buildPoseTriageKey(singleCid, singleRunId, p?.pose_id ?? idx + 1)) != null
  );
  const hasDistinctNative = sliced.some((p) => {
    const nat = finiteOrNull(p?.native_score);
    const aff = finiteOrNull(p?.affinity_kcal);
    return nat !== null && (aff === null || Math.abs(nat - aff) > 1e-3);
  });

  const columns = [
    { key: 'pose', label: 'Pose', align: 'right' },
    { key: 'engine', label: 'Engine', align: 'left' },
    { key: 'affinity', label: 'ΔG (kcal/mol)', align: 'right' },
    ...(hasCnn ? [{ key: 'cnn', label: 'CNN Score', align: 'right' }] : []),
    ...(hasPk ? [{ key: 'pk', label: 'CNN pK', align: 'right' }] : []),
    ...(hasDistinctNative ? [{ key: 'native', label: 'Native Score', align: 'right' }] : []),
    { key: 'rmsd', label: hasCrystalRmsd ? 'Crystal RMSD (Å)' : 'RMSD l.b. (Å)', align: 'right' },
    { key: 'hbonds', label: 'H-Bonds', align: 'right' },
    ...(hasPoseTrust ? [{ key: 'pose_trust', label: 'Pose Trust', align: 'left' }] : []),
    ...(hasPoseTriage ? [{ key: 'triage', label: 'Triage', align: 'left' }] : []),
  ];

  let bestAff = Infinity;
  for (const p of sliced) {
    const a = finiteOrNull(p?.affinity_kcal ?? p?.native_score);
    if (a !== null && a < bestAff) bestAff = a;
  }

  const rows = sliced.map((p, idx) => {
    const aff = finiteOrNull(p?.affinity_kcal ?? p?.native_score);
    const rmsd = hasCrystalRmsd
      ? finiteOrNull(p?.crystal_rmsd_angstrom)
      : finiteOrNull(p?.rmsd_lb ?? 0);
    const te = getTriageEntry(triageMap, buildPoseTriageKey(singleCid, singleRunId, p?.pose_id ?? idx + 1));
    const boldKeys = new Set();
    if (aff !== null && Math.abs(aff - bestAff) < 1e-6) {
      boldKeys.add('affinity');
    }
    if (hasCrystalRmsd && rmsd !== null && rmsd <= 2.0) {
      boldKeys.add('rmsd');
    }
    return {
      id: `pose_${p.pose_id ?? idx + 1}`,
      label: `Pose #${p.pose_id ?? idx + 1}`,
      poseId: Number(p.pose_id ?? idx + 1),
      affinityKcal: aff,
      rmsd,
      isCrystalRmsd: hasCrystalRmsd,
      cnnScore: finiteOrNull(p?.cnn_score),
      cnnPk: finiteOrNull(p?.cnn_affinity_pk),
      hbonds: Number(p.hbond_count ?? 0),
      triageStatus: te?.status || 'unreviewed',
      cells: {
        pose: `#${p.pose_id ?? idx + 1}`,
        engine: String(p.source_engine || dockingResult?.pipeline || 'vina'),
        affinity: fmtNum(aff, 2),
        cnn: fmtNum(p?.cnn_score, 3),
        pk: fmtNum(p?.cnn_affinity_pk, 2),
        native: fmtNum(p?.native_score, 2),
        rmsd: fmtNum(rmsd, 2),
        hbonds: String(p.hbond_count ?? 0),
        pose_trust: formatPoseTrustCell(p?.pose_trust),
        triage: formatTriageLabel(te?.status),
      },
      boldKeys,
    };
  });

  const targetLabel = dockingResult?.complex_id || complexId || 'Complex';
  const pipeLabel = dockingResult?.pipeline || 'AutoDock Vina';
  const provenanceTier = resolveDatasetProvenanceTier(dockingResult);
  const provPrefix = formatProvenanceCaptionPrefix(provenanceTier);
  return {
    source: 'single',
    provenanceTier,
    title: `${provPrefix}${targetLabel} Ranked Docking Poses (${rows.length} poses · ${pipeLabel})`,
    caption: `${provPrefix}Top ${rows.length} ranked docking poses for ${targetLabel} generated with ${pipeLabel} in KITE Studio. ${hasCrystalRmsd ? 'Crystal RMSD values ≤ 2.0 Å and lowest binding energy are highlighted in bold.' : 'Lowest binding energy is highlighted in bold.'}`,
    latexLabel: `tab:kite_poses_${String(targetLabel).toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
    columns,
    rows,
    hasCrystalRmsd,
    defaultChartMode: 'bar',
    supportedCharts: ['bar', 'scatter'],
  };
}

/**
 * Formats a normalized dataset into publication-ready LaTeX `booktabs` syntax.
 */
export function formatBooktabsLatex(
  dataset,
  { caption = null, label = null, boldBest = true } = {}
) {
  const cols = dataset?.columns || [];
  const rows = dataset?.rows || [];
  const colSpec = cols.map((c) => (c.align === 'right' ? 'r' : 'l')).join('');
  const provenanceTier = dataset?.provenanceTier || 'LIVE';
  const rawCap = String(caption ?? dataset?.caption ?? 'Docking results generated by KITE Studio.');
  const provPrefix = formatProvenanceCaptionPrefix(provenanceTier);
  const effectiveCap =
    provPrefix && !rawCap.startsWith(provPrefix) ? `${provPrefix}${rawCap}` : rawCap;
  const capText = escapeLatexStr(effectiveCap);
  const lblText = String(label || dataset?.latexLabel || 'tab:kite_docking').replace(/[^A-Za-z0-9:_-]/g, '_');

  const headerLine = cols.map((c) => `\\textbf{${escapeLatexStr(c.label)}}`).join(' & ') + ' \\\\';
  const bodyLines = rows.map((row) =>
    cols
      .map((c) => {
        const raw = String(row.cells?.[c.key] ?? '—');
        const esc = escapeLatexStr(raw);
        return boldBest && row.boldKeys?.has?.(c.key) ? `\\textbf{${esc}}` : esc;
      })
      .join(' & ') + ' \\\\'
  );

  const provComment =
    provenanceTier === 'ILLUSTRATIVE'
      ? '% KITE-PROVENANCE: ILLUSTRATIVE (Curated teaching fixture — do not cite as live screening output)'
      : provenanceTier === 'REFERENCE'
        ? '% KITE-PROVENANCE: REFERENCE (Precomputed benchmark reference dataset)'
        : null;

  return [
    '% Requires \\usepackage{booktabs}',
    ...(provComment ? [provComment] : []),
    '\\begin{table}[t]',
    '  \\centering',
    `  \\caption{${capText}}`,
    `  \\label{${lblText}}`,
    `  \\begin{tabular}{${colSpec}}`,
    '    \\toprule',
    `    ${headerLine}`,
    '    \\midrule',
    ...bodyLines.map((l) => `    ${l}`),
    '    \\bottomrule',
    '  \\end{tabular}',
    '\\end{table}',
  ].join('\n');
}

/**
 * Formats a normalized dataset into a clean Booktabs HTML table ready for direct copy/paste
 * into Microsoft Word, LibreOffice Writer, or Google Docs (and downloadable as `.html`).
 */
export function formatWordBooktabsHtml(
  dataset,
  { caption = null, boldBest = true, standaloneDocument = false } = {}
) {
  const cols = dataset?.columns || [];
  const rows = dataset?.rows || [];
  const provenanceTier = dataset?.provenanceTier || 'LIVE';
  const provPrefix = formatProvenanceCaptionPrefix(provenanceTier);
  const rawCap = String(caption ?? dataset?.caption ?? 'Docking results generated by KITE Studio.');
  const effectiveCap =
    provPrefix && !rawCap.startsWith(provPrefix) ? `${provPrefix}${rawCap}` : rawCap;
  const capText = escapeHtmlStr(effectiveCap);
  const provBannerHtml =
    provenanceTier === 'ILLUSTRATIVE'
      ? '<div style="margin:0 0 8px;padding:6px 10px;border:1px solid #d97706;background:#fffbeb;color:#92400e;font-size:9.5pt;font-family:Inter,system-ui,sans-serif;"><strong>PROVENANCE NOTICE (ILLUSTRATIVE):</strong> Curated teaching fixture — do not cite as live experimental or virtual-screening output.</div>'
      : provenanceTier === 'REFERENCE'
        ? '<div style="margin:0 0 8px;padding:6px 10px;border:1px solid #0284c7;background:#f0f9ff;color:#075985;font-size:9.5pt;font-family:Inter,system-ui,sans-serif;"><strong>PROVENANCE NOTICE (REFERENCE):</strong> Precomputed benchmark reference dataset.</div>'
        : '';

  const ths = cols
    .map(
      (c) =>
        `<th style="padding:6px 10px;text-align:${c.align === 'right' ? 'right' : 'left'};font-weight:700;border-top:2px solid #0f172a;border-bottom:1px solid #475569;color:#0f172a;white-space:nowrap;">${escapeHtmlStr(c.label)}</th>`
    )
    .join('');

  const trs = rows
    .map((row, rIdx) => {
      const isLast = rIdx === rows.length - 1;
      const borderBot = isLast ? 'border-bottom:2px solid #0f172a;' : 'border-bottom:1px solid #eef2f7;';
      const tds = cols
        .map((c) => {
          const val = escapeHtmlStr(row.cells?.[c.key] ?? '—');
          const isBold = boldBest && row.boldKeys?.has?.(c.key);
          const font = c.align === 'right' ? 'font-variant-numeric:tabular-nums;' : '';
          return `<td style="padding:5px 10px;text-align:${c.align === 'right' ? 'right' : 'left'};${borderBot}${font}${isBold ? 'font-weight:700;color:#0f172a;' : 'color:#1e293b;'}">${val}</td>`;
        })
        .join('');
      return `<tr>${tds}</tr>`;
    })
    .join('\n');

  const tableMarkup = `${provBannerHtml}<table style="border-collapse:collapse;width:100%;font-family:'Times New Roman',Georgia,serif;font-size:10.5pt;background:#ffffff;color:#0f172a;">
  <caption style="caption-side:top;text-align:left;font-size:10pt;color:#334155;margin-bottom:6px;line-height:1.4;"><strong>Table.</strong> ${capText}</caption>
  <thead><tr>${ths}</tr></thead>
  <tbody>
${trs}
  </tbody>
</table>`;

  if (!standaloneDocument) return tableMarkup;
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtmlStr(dataset?.title || 'KITE Studio Publication Table')}</title>
  <style>body{margin:28px;background:#ffffff;color:#0f172a;font-family:'Times New Roman',Georgia,serif;}</style>
</head>
<body>
${tableMarkup}
</body>
</html>`;
}

/**
 * Formats a normalized dataset into clean GitHub-Flavored Markdown table syntax.
 */
export function formatMarkdownTable(dataset, { boldBest = true } = {}) {
  const cols = dataset?.columns || [];
  const rows = dataset?.rows || [];
  if (!cols.length) return '';
  const provenanceTier = dataset?.provenanceTier || 'LIVE';
  const provHeader =
    provenanceTier === 'ILLUSTRATIVE'
      ? '> **PROVENANCE (ILLUSTRATIVE):** Curated teaching fixture — do not cite as live screening or simulation output.\n'
      : provenanceTier === 'REFERENCE'
        ? '> **PROVENANCE (REFERENCE):** Precomputed benchmark reference dataset.\n'
        : '';
  const head = `| ${cols.map((c) => c.label).join(' | ')} |`;
  const sep = `| ${cols.map((c) => (c.align === 'right' ? '---:' : ':---')).join(' | ')} |`;
  const body = rows.map(
    (row) =>
      `| ${cols
        .map((c) => {
          const v = String(row.cells?.[c.key] ?? '—').replace(/\|/g, '\\|');
          return boldBest && row.boldKeys?.has?.(c.key) ? `**${v}**` : v;
        })
        .join(' | ')} |`
  );
  return `${provHeader}${[head, sep, ...body].join('\n')}`;
}

/**
 * Formats a normalized dataset as clean TSV or CSV.
 */
export function formatDelimitedTable(dataset, { delimiter = '\t' } = {}) {
  const cols = dataset?.columns || [];
  const rows = dataset?.rows || [];
  const provenanceTier = dataset?.provenanceTier || 'LIVE';
  const esc = (v) => {
    const s = String(v ?? '');
    if (delimiter === ',' && /[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s.replace(/[\r\n\t]+/g, ' ');
  };
  const lines = [];
  if (provenanceTier === 'ILLUSTRATIVE') {
    lines.push('# provenance_tier=ILLUSTRATIVE; note=Curated teaching fixture - do not cite as live output');
  } else if (provenanceTier === 'REFERENCE') {
    lines.push('# provenance_tier=REFERENCE; note=Precomputed benchmark reference dataset');
  }
  lines.push(cols.map((c) => esc(c.label)).join(delimiter));
  for (const r of rows) {
    lines.push(cols.map((c) => esc(r.cells?.[c.key] ?? '')).join(delimiter));
  }
  return lines.join('\n');
}

function heatColor(t) {
  // Clean scientific cool-blue to deep-navy / teal scale (colorblind-safe, high contrast)
  const u = Math.max(0, Math.min(1, Number(t) || 0));
  const r = Math.round(236 - u * 212);
  const g = Math.round(244 - u * 135);
  const b = Math.round(252 - u * 54);
  return `rgb(${r},${g},${b})`;
}

/**
 * Renders a publication-ready standalone vector SVG chart for the active docking comparison dataset:
 * - `'bar'`: Ranked Binding Energy horizontal bars (`kcal/mol`)
 * - `'scatter'`: Batch SAR (`ΔG vs MW`, colored by LE with `LE = 0.30` line) or Single Pose Funnel (`ΔG vs RMSD` with `2.0 Å` line)
 * - `'heatmap'`: Multi-Protein Ligand × Target binding energy matrix heatmap
 */
export function renderDockingComparisonSvg(
  dataset,
  { chartMode = null, width = 760, height = null } = {}
) {
  const mode = chartMode || dataset?.defaultChartMode || 'bar';
  const rows = Array.isArray(dataset?.rows) ? dataset.rows : [];
  const W = Math.max(480, Math.round(Number(width) || 760));

  if (!rows.length) {
    const H = 220;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="background:#ffffff;font-family:'Segoe UI',system-ui,sans-serif;">
      <rect width="${W}" height="${H}" fill="#ffffff"/>
      <text x="${W / 2}" y="${H / 2}" text-anchor="middle" fill="#64748b" font-size="13">No docking results available to plot.</text>
    </svg>`;
  }

  // 1. Multi-Protein Selectivity Heatmap
  if (mode === 'heatmap' && dataset?.source === 'multi' && Array.isArray(dataset.targets) && dataset.targets.length > 0) {
    const targets = dataset.targets;
    const plotRows = rows.slice(0, 16);
    const labelW = 155;
    const rightPad = 24;
    const topPad = 68;
    const botPad = 48;
    const cellW = Math.max(58, Math.min(110, Math.floor((W - labelW - rightPad) / targets.length)));
    const cellH = 30;
    const svgW = Math.max(W, labelW + targets.length * cellW + rightPad);
    const svgH = topPad + plotRows.length * cellH + botPad;

    let minV = Infinity;
    let maxV = -Infinity;
    for (const r of plotRows) {
      for (const tid of targets) {
        const v = finiteOrNull(r.matrixValues?.[tid]);
        if (v !== null) {
          if (v < minV) minV = v;
          if (v > maxV) maxV = v;
        }
      }
    }
    if (!Number.isFinite(minV)) {
      minV = -12;
      maxV = -4;
    }
    const span = Math.max(0.5, maxV - minV);

    const provenanceTier = dataset?.provenanceTier || 'LIVE';
    const provPrefix = formatProvenanceCaptionPrefix(provenanceTier);
    const rawHmTitle = String(dataset.title || 'Multi-Protein Binding Matrix');
    const hmTitle =
      provPrefix && !rawHmTitle.startsWith(provPrefix) ? `${provPrefix}${rawHmTitle}` : rawHmTitle;
    const hmSub =
      provenanceTier === 'ILLUSTRATIVE'
        ? 'PROVENANCE: ILLUSTRATIVE TEACHING FIXTURE — Binding energy (kcal/mol; ★ = best target per ligand)'
        : provenanceTier === 'REFERENCE'
          ? 'PROVENANCE: REFERENCE BENCHMARK — Binding energy (kcal/mol; ★ = best target per ligand)'
          : 'Binding energy (kcal/mol; darker blue = stronger affinity; ★ = best target per ligand)';
    const parts = [
      `<rect width="${svgW}" height="${svgH}" fill="#ffffff"/>`,
      `<text x="20" y="26" fill="#0f172a" font-size="14" font-weight="700">${escapeHtmlStr(hmTitle)}</text>`,
      `<text x="20" y="42" fill="${provenanceTier === 'LIVE' ? '#64748b' : '#b45309'}" font-size="10.5">${escapeHtmlStr(hmSub)}</text>`,
    ];

    targets.forEach((tid, j) => {
      const cx = labelW + j * cellW + cellW * 0.5;
      parts.push(
        `<text x="${cx.toFixed(1)}" y="${topPad - 10}" text-anchor="middle" fill="#1e293b" font-size="11" font-weight="700">${escapeHtmlStr(tid)}</text>`
      );
    });

    plotRows.forEach((r, i) => {
      const y = topPad + i * cellH;
      const lbl = r.label.length > 20 ? `${r.label.slice(0, 19)}…` : r.label;
      parts.push(
        `<text x="${labelW - 10}" y="${(y + cellH * 0.5 + 4).toFixed(1)}" text-anchor="end" fill="#1e293b" font-size="11" font-weight="600">${escapeHtmlStr(lbl)}</text>`
      );
      targets.forEach((tid, j) => {
        const x = labelW + j * cellW;
        const v = finiteOrNull(r.matrixValues?.[tid]);
        const isBest = v !== null && tid === r.bestTarget;
        const t = v !== null ? (maxV - v) / span : 0;
        const bg = v !== null ? heatColor(t) : '#f8fafc';
        const txtCol = v !== null && t > 0.58 ? '#ffffff' : '#0f172a';
        parts.push(
          `<rect x="${x + 1}" y="${y + 1}" width="${cellW - 2}" height="${cellH - 2}" rx="3" fill="${bg}" stroke="${isBest ? '#0f172a' : '#e2e8f0'}" stroke-width="${isBest ? '1.6' : '0.8'}"/>`
        );
        parts.push(
          `<text x="${(x + cellW * 0.5).toFixed(1)}" y="${(y + cellH * 0.5 + 4).toFixed(1)}" text-anchor="middle" fill="${txtCol}" font-size="10.5" font-weight="${isBest ? '700' : '500'}" font-family="ui-monospace,Consolas,monospace">${v !== null ? `${v.toFixed(2)}${isBest ? ' ★' : ''}` : '—'}</text>`
        );
      });
    });

    const legY = svgH - 22;
    parts.push(
      `<text x="20" y="${legY}" fill="#475569" font-size="10">Range: ${minV.toFixed(2)} (strongest) to ${maxV.toFixed(2)} kcal/mol</text>`
    );

    return `<svg xmlns="http://www.w3.org/2000/svg" width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}" style="background:#ffffff;font-family:'Segoe UI',system-ui,sans-serif;">${parts.join('')}</svg>`;
  }

  // 2. Scatter Plot (Batch: ΔG vs MW + LE = 0.30 reference; Single: ΔG vs RMSD + 2.0 Å reference)
  if (mode === 'scatter' && (dataset?.source === 'batch' || dataset?.source === 'single')) {
    const H = Math.max(320, Number(height) || 370);
    const padL = 68;
    const padR = 30;
    const padT = 54;
    const padB = 52;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const isBatch = dataset.source === 'batch';
    const pts = rows
      .map((r) => ({
        label: r.label,
        x: isBatch ? finiteOrNull(r.mw) : finiteOrNull(r.rmsd),
        y: finiteOrNull(r.affinityKcal),
        le: finiteOrNull(r.le),
      }))
      .filter((p) => p.x !== null && p.y !== null);

    if (pts.length === 0) {
      return renderDockingComparisonSvg(dataset, { chartMode: 'bar', width: W });
    }

    const xVals = pts.map((p) => p.x);
    const yVals = pts.map((p) => p.y);
    const xMinRaw = isBatch ? Math.min(...xVals) * 0.9 : 0;
    const xMaxRaw = Math.max(...xVals, isBatch ? 500 : 3.0) * 1.08;
    const yMinRaw = Math.min(...yVals) - 0.8;
    const yMaxRaw = Math.max(...yVals, yMinRaw + 1.5) + 0.8;
    const xSpan = Math.max(1e-3, xMaxRaw - xMinRaw);
    const ySpan = Math.max(1e-3, yMaxRaw - yMinRaw);

    const sx = (v) => padL + ((v - xMinRaw) / xSpan) * plotW;
    // Lower ΔG (more negative = better) goes toward top of chart for immediate visual clarity!
    const sy = (v) => padT + ((v - yMinRaw) / ySpan) * plotH;

    const provenanceTier = dataset?.provenanceTier || 'LIVE';
    const provPrefix = formatProvenanceCaptionPrefix(provenanceTier);
    const baseScatterTitle = isBatch
      ? 'SAR Landscape: Binding Energy vs. Molecular Weight'
      : 'Docking Funnel: Binding Energy vs. RMSD';
    const scatterTitle =
      provPrefix && !baseScatterTitle.startsWith(provPrefix)
        ? `${provPrefix}${baseScatterTitle}`
        : baseScatterTitle;
    const baseScatterSub = isBatch
      ? 'Upper-left region = potent & lean hits (higher Hopkins Ligand Efficiency)'
      : 'Upper-left region = low-energy, low-RMSD native-like binding poses';
    const scatterSub =
      provenanceTier === 'ILLUSTRATIVE'
        ? `PROVENANCE: ILLUSTRATIVE TEACHING FIXTURE — ${baseScatterSub}`
        : provenanceTier === 'REFERENCE'
          ? `PROVENANCE: REFERENCE BENCHMARK — ${baseScatterSub}`
          : baseScatterSub;
    const parts = [
      `<rect width="${W}" height="${H}" fill="#ffffff"/>`,
      `<text x="20" y="24" fill="#0f172a" font-size="14" font-weight="700">${escapeHtmlStr(scatterTitle)}</text>`,
      `<text x="20" y="40" fill="${provenanceTier === 'LIVE' ? '#64748b' : '#b45309'}" font-size="10.5">${escapeHtmlStr(scatterSub)}</text>`,
      `<rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#fafbfd" stroke="#cbd5e1" stroke-width="1"/>`,
    ];

    // Gridlines & ticks (4 ticks per axis)
    for (let k = 0; k <= 4; k += 1) {
      const f = k / 4;
      const xv = xMinRaw + f * xSpan;
      const gx = sx(xv);
      parts.push(`<line x1="${gx.toFixed(1)}" y1="${padT}" x2="${gx.toFixed(1)}" y2="${padT + plotH}" stroke="#e2e8f0" stroke-width="0.8"/>`);
      parts.push(`<text x="${gx.toFixed(1)}" y="${padT + plotH + 16}" text-anchor="middle" fill="#475569" font-size="10" font-family="ui-monospace,Consolas,monospace">${isBatch ? Math.round(xv) : xv.toFixed(1)}</text>`);

      const yv = yMinRaw + f * ySpan;
      const gy = sy(yv);
      parts.push(`<line x1="${padL}" y1="${gy.toFixed(1)}" x2="${padL + plotW}" y2="${gy.toFixed(1)}" stroke="#e2e8f0" stroke-width="0.8"/>`);
      parts.push(`<text x="${padL - 8}" y="${(gy + 3.5).toFixed(1)}" text-anchor="end" fill="#475569" font-size="10" font-family="ui-monospace,Consolas,monospace">${yv.toFixed(1)}</text>`);
    }

    // Threshold line: 2.0 Å for Single Crystal RMSD, or LE = 0.30 kcal/mol/HA (~MW/13.3 heavy atoms) for Batch
    if (!isBatch && dataset.hasCrystalRmsd && 2.0 >= xMinRaw && 2.0 <= xMaxRaw) {
      const tx = sx(2.0);
      parts.push(`<line x1="${tx.toFixed(1)}" y1="${padT}" x2="${tx.toFixed(1)}" y2="${padT + plotH}" stroke="#0f766e" stroke-width="1.3" stroke-dasharray="5 4"/>`);
      parts.push(`<text x="${(tx + 5).toFixed(1)}" y="${padT + 14}" fill="#0f766e" font-size="10" font-weight="600">2.0 Å threshold</text>`);
    } else if (isBatch) {
      // Approximate LE = 0.30 line assuming ~13.3 Da per heavy atom: ΔG = -0.30 * (MW / 13.3)
      const yAtMin = -0.30 * (xMinRaw / 13.3);
      const yAtMax = -0.30 * (xMaxRaw / 13.3);
      const clY1 = Math.max(padT, Math.min(padT + plotH, sy(yAtMin)));
      const clY2 = Math.max(padT, Math.min(padT + plotH, sy(yAtMax)));
      parts.push(`<line x1="${padL}" y1="${clY1.toFixed(1)}" x2="${padL + plotW}" y2="${clY2.toFixed(1)}" stroke="#0f766e" stroke-width="1.2" stroke-dasharray="5 4"/>`);
      parts.push(`<text x="${padL + plotW - 6}" y="${Math.max(padT + 14, clY2 - 6).toFixed(1)}" text-anchor="end" fill="#0f766e" font-size="9.5" font-weight="600">LE ≈ 0.30 guide</text>`);
    }

    // Plot points (highlight top hit in primary blue)
    pts.forEach((p, idx) => {
      const cx = sx(p.x);
      const cy = sy(p.y);
      const isTop = idx === 0;
      const fill = isTop ? '#0b63ce' : p.le !== null && p.le >= 0.3 ? '#0f766e' : '#475569';
      parts.push(`<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${isTop ? 6 : 4.8}" fill="${fill}" fill-opacity="0.88" stroke="#ffffff" stroke-width="1.4"/>`);
      if (idx < 8) {
        const shortLbl = p.label.length > 14 ? `${p.label.slice(0, 13)}…` : p.label;
        parts.push(`<text x="${(cx + 8).toFixed(1)}" y="${(cy + 3.5).toFixed(1)}" fill="#0f172a" font-size="10" font-weight="${isTop ? '700' : '500'}">${escapeHtmlStr(shortLbl)}</text>`);
      }
    });

    // Axis titles
    parts.push(`<text x="${padL + plotW * 0.5}" y="${H - 12}" text-anchor="middle" fill="#1e293b" font-size="11.5" font-weight="600">${isBatch ? 'Molecular Weight (Da)' : dataset.hasCrystalRmsd ? 'Crystal Reference RMSD (Å)' : 'RMSD Lower Bound vs. Pose #1 (Å)'}</text>`);
    parts.push(`<text x="18" y="${padT + plotH * 0.5}" text-anchor="middle" fill="#1e293b" font-size="11.5" font-weight="600" transform="rotate(-90 18 ${(padT + plotH * 0.5).toFixed(1)})">Binding Energy ΔG (kcal/mol · better ↑)</text>`);

    return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="background:#ffffff;font-family:'Segoe UI',system-ui,sans-serif;">${parts.join('')}</svg>`;
  }

  // 3. Ranked Horizontal Bar Chart (works for Single Poses, Batch Ligands, AND Multi-Protein Best Scores)
  const plotItems = rows
    .slice(0, 15)
    .map((r) => {
      let val = finiteOrNull(r.affinityKcal);
      if (val === null && r.matrixValues) {
        const nums = Object.values(r.matrixValues).filter((x) => finiteOrNull(x) !== null);
        if (nums.length) val = Math.min(...nums);
      }
      return {
        label: r.label,
        val,
        sub:
          r.le !== null && r.le !== undefined
            ? `LE ${r.le.toFixed(2)}`
            : r.bestTarget && r.bestTarget !== '—'
              ? r.bestTarget
              : '',
      };
    })
    .filter((x) => x.val !== null);

  const labelW = 165;
  const rightPad = 185;
  const topPad = 56;
  const botPad = 36;
  const barH = 22;
  const barGap = 8;
  const svgH = Math.max(200, topPad + plotItems.length * (barH + barGap) + botPad);
  const plotW = Math.max(200, W - labelW - rightPad);

  const mags = plotItems.map((x) => Math.abs(x.val));
  const maxMag = Math.max(1, ...mags) * 1.08;

  const provenanceTier = dataset?.provenanceTier || 'LIVE';
  const provPrefix = formatProvenanceCaptionPrefix(provenanceTier);
  const rawTitle = String(dataset.title || 'Ranked Docking Scores');
  const chartTitle =
    provPrefix && !rawTitle.startsWith(provPrefix) ? `${provPrefix}${rawTitle}` : rawTitle;
  const subtitle =
    provenanceTier === 'ILLUSTRATIVE'
      ? 'PROVENANCE: ILLUSTRATIVE TEACHING FIXTURE — Binding energy magnitude (|ΔG| kcal/mol)'
      : provenanceTier === 'REFERENCE'
        ? 'PROVENANCE: REFERENCE BENCHMARK — Binding energy magnitude (|ΔG| kcal/mol)'
        : 'Binding energy magnitude (|ΔG| kcal/mol; longer bar = stronger predicted binding)';
  const parts = [
    `<rect width="${W}" height="${svgH}" fill="#ffffff"/>`,
    `<text x="20" y="25" fill="#0f172a" font-size="14" font-weight="700">${escapeHtmlStr(chartTitle)}</text>`,
    `<text x="20" y="41" fill="${provenanceTier === 'LIVE' ? '#64748b' : '#b45309'}" font-size="10.5">${escapeHtmlStr(subtitle)}</text>`,
  ];

  // Vertical reference ticks
  for (let k = 0; k <= 4; k += 1) {
    const f = k / 4;
    const gx = labelW + f * plotW;
    const tickVal = -f * maxMag;
    parts.push(`<line x1="${gx.toFixed(1)}" y1="${topPad - 4}" x2="${gx.toFixed(1)}" y2="${svgH - botPad}" stroke="#e2e8f0" stroke-width="0.9"/>`);
    parts.push(`<text x="${gx.toFixed(1)}" y="${svgH - botPad + 16}" text-anchor="middle" fill="#64748b" font-size="10" font-family="ui-monospace,Consolas,monospace">${k === 0 ? '0' : tickVal.toFixed(1)}</text>`);
  }

  plotItems.forEach((item, idx) => {
    const y = topPad + idx * (barH + barGap);
    const bw = Math.max(4, (Math.abs(item.val) / maxMag) * plotW);
    const isBest = idx === 0;
    const fill = isBest ? '#0b63ce' : idx < 3 ? '#2563eb' : '#64748b';
    const shortLbl = item.label.length > 22 ? `${item.label.slice(0, 21)}…` : item.label;
    parts.push(
      `<text x="${labelW - 10}" y="${(y + barH * 0.5 + 4).toFixed(1)}" text-anchor="end" fill="#0f172a" font-size="11" font-weight="${isBest ? '700' : '500'}">${escapeHtmlStr(shortLbl)}</text>`
    );
    parts.push(
      `<rect x="${labelW}" y="${y}" width="${bw.toFixed(1)}" height="${barH}" rx="4" fill="${fill}" fill-opacity="${isBest ? '0.94' : '0.82'}"/>`
    );
    const valStr = `${item.val.toFixed(2)} kcal/mol${item.sub ? ` (${item.sub})` : ''}`;
    parts.push(
      `<text x="${(labelW + bw + 7).toFixed(1)}" y="${(y + barH * 0.5 + 4).toFixed(1)}" fill="#0f172a" font-size="10.5" font-weight="${isBest ? '700' : '500'}" font-family="ui-monospace,Consolas,monospace">${escapeHtmlStr(valStr)}</text>`
    );
  });

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${svgH}" viewBox="0 0 ${W} ${svgH}" style="background:#ffffff;font-family:'Segoe UI',system-ui,sans-serif;">${parts.join('')}</svg>`;
}
