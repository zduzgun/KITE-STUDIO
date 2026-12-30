// SPDX-License-Identifier: Apache-2.0
/**
 * Interactive Hit Triage state, filtering, CSV export, and `.kiteproj` persistence helpers (`v0.4.1`).
 * Supports Keep / Review / Reject / Unreviewed decisions + medicinal-chemistry notes across
 * Single Docking poses, Batch Screening (1×N), and Multi-Protein Matrix campaigns.
 */

export const TRIAGE_STATUSES = Object.freeze(['unreviewed', 'keep', 'review', 'reject']);

export function normalizeTriageStatus(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'keep' || s === 'review' || s === 'reject') return s;
  return 'unreviewed';
}

export function buildBatchTriageKey(complexId, ligandId) {
  const c = String(complexId || 'complex').trim().toUpperCase();
  const l = String(ligandId || '').trim();
  return `batch:${c}:${l}`;
}

export function buildPoseTriageKey(complexId, runId, poseId) {
  const c = String(complexId || 'complex').trim().toUpperCase();
  const r = Number(runId || 0);
  const p = Number(poseId || 0);
  return `pose:${c}:${r}:${p}`;
}

export function normalizeTriageEntry(raw, fallbackKey = '') {
  if (!raw || typeof raw !== 'object') return null;
  const key = String(raw.key || fallbackKey || '').trim();
  if (!key) return null;
  const status = normalizeTriageStatus(raw.status);
  const note = String(raw.note ?? '').trim().slice(0, 600);
  if (status === 'unreviewed' && !note) return null;
  return {
    key,
    complex_id: String(raw.complex_id || '').trim().toUpperCase(),
    ligand_id: String(raw.ligand_id || '').trim(),
    ligand_name: raw.ligand_name ? String(raw.ligand_name).trim() : null,
    pose_id:
      raw.pose_id !== null && raw.pose_id !== undefined && Number.isFinite(Number(raw.pose_id))
        ? Number(raw.pose_id)
        : null,
    status,
    note,
    updated_at_ms: Number.isFinite(Number(raw.updated_at_ms))
      ? Math.max(0, Math.round(Number(raw.updated_at_ms)))
      : Date.now(),
  };
}

/**
 * Normalizes any plain object or Map of triage entries into a clean plain object keyed by `key`.
 */
export function normalizeTriageMap(rawMap) {
  const out = {};
  if (!rawMap) return out;
  const pairs =
    rawMap instanceof Map ? Array.from(rawMap.entries()) : Object.entries(rawMap);
  for (const [k, v] of pairs) {
    const entry = normalizeTriageEntry(v, k);
    if (entry) {
      out[entry.key] = entry;
    }
  }
  return out;
}

/**
 * Updates one triage entry immutably; removes the entry cleanly if status returns to `unreviewed` with no note.
 */
export function setTriageDecision(triageMap, {
  key,
  complexId = '',
  ligandId = '',
  ligandName = null,
  poseId = null,
  status,
  note,
  nowMs = Date.now(),
} = {}) {
  const next = normalizeTriageMap(triageMap);
  const cleanKey = String(key || '').trim();
  if (!cleanKey) return next;
  const prev = next[cleanKey] || null;
  const nextStatus =
    status !== undefined ? normalizeTriageStatus(status) : prev?.status || 'unreviewed';
  const nextNote =
    note !== undefined ? String(note ?? '').trim().slice(0, 600) : prev?.note || '';

  if (nextStatus === 'unreviewed' && !nextNote) {
    delete next[cleanKey];
    return next;
  }
  next[cleanKey] = {
    key: cleanKey,
    complex_id: String(complexId || prev?.complex_id || '').trim().toUpperCase(),
    ligand_id: String(ligandId || prev?.ligand_id || '').trim(),
    ligand_name: ligandName ?? prev?.ligand_name ?? null,
    pose_id:
      poseId !== null && poseId !== undefined && Number.isFinite(Number(poseId))
        ? Number(poseId)
        : prev?.pose_id ?? null,
    status: nextStatus,
    note: nextNote,
    updated_at_ms: Number.isFinite(Number(nowMs)) ? Math.round(Number(nowMs)) : Date.now(),
  };
  return next;
}

export function getTriageEntry(triageMap, key) {
  if (!triageMap || !key) return null;
  return triageMap[String(key)] || null;
}

export function formatTriageLabel(status) {
  const s = normalizeTriageStatus(status);
  if (s === 'keep') return 'Keep';
  if (s === 'review') return 'Review';
  if (s === 'reject') return 'Reject';
  return 'Unreviewed';
}

export function summarizeTriageCounts(rows, triageMap, keyFn) {
  const counts = {
    total: 0,
    keep: 0,
    review: 0,
    reject: 0,
    unreviewed: 0,
    pbValid: 0,
  };
  for (const row of rows || []) {
    counts.total += 1;
    const entry = getTriageEntry(triageMap, keyFn(row));
    const st = normalizeTriageStatus(entry?.status);
    counts[st] += 1;
    const pt = row?.poses?.[0]?.pose_trust || row?.pose_trust || null;
    if (!pt || String(pt.status || 'valid').toLowerCase() !== 'invalid') {
      counts.pbValid += 1;
    }
  }
  return counts;
}

export function matchesTriageFilter(status, filterMode) {
  const mode = String(filterMode || 'all').toLowerCase();
  const st = normalizeTriageStatus(status);
  if (mode === 'all' || !mode) return true;
  if (mode === 'keep_review') return st === 'keep' || st === 'review';
  return st === mode;
}

export function filterRowsByTriage(rows, triageMap, keyFn, {
  triageFilter = 'all',
  onlyValidPoses = false,
} = {}) {
  return (rows || []).filter((row) => {
    const entry = getTriageEntry(triageMap, keyFn(row));
    if (!matchesTriageFilter(entry?.status, triageFilter)) return false;
    if (onlyValidPoses) {
      const pt = row?.poses?.[0]?.pose_trust || row?.pose_trust || null;
      if (pt && String(pt.status || '').toLowerCase() === 'invalid') return false;
    }
    return true;
  });
}

function escapeCsvCell(val) {
  const s = String(val ?? '');
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * Generates an RFC-4180 CSV export of triaged batch hits (e.g. Kept hits with notes & Pose Trust).
 */
export function buildBatchTriageCsv(
  rows,
  triageMap,
  { complexId = '', provenanceTier = 'LIVE', provenanceNote = '' } = {}
) {
  const headers = [
    'rank',
    'complex_id',
    'ligand_id',
    'ligand_name',
    'triage_status',
    'triage_note',
    'affinity_kcal',
    'ligand_efficiency',
    'cnn_score',
    'cnn_affinity_pk',
    'boltz2_hybrid_pk',
    'hbond_count',
    'pose_trust',
    'source_engine',
    'source_file',
  ];
  const tier = String(provenanceTier || 'LIVE').trim().toUpperCase();
  const lines = [];
  if (tier === 'ILLUSTRATIVE' || tier === 'REFERENCE') {
    const note =
      String(provenanceNote || '').trim() ||
      (tier === 'ILLUSTRATIVE'
        ? 'Curated illustrative teaching fixture — not live screening output'
        : 'Reference benchmark dataset');
    lines.push(`# provenance_tier=${tier}; note=${note.replace(/[\r\n]+/g, ' ')}`);
  }
  lines.push(headers.join(','));
  const cid = String(complexId || '').toUpperCase();
  for (const r of rows || []) {
    const key = buildBatchTriageKey(cid, r.ligand_id);
    const entry = getTriageEntry(triageMap, key);
    const pt = r?.poses?.[0]?.pose_trust || null;
    const ptText = pt
      ? `${pt.status || 'valid'} (${pt.passed_checks ?? 0}/${pt.total_checks ?? 7})`
      : '';
    const cells = [
      r.rank ?? '',
      cid,
      r.ligand_id ?? '',
      r.ligand_name ?? '',
      formatTriageLabel(entry?.status),
      entry?.note ?? '',
      r.best_affinity_kcal != null ? Number(r.best_affinity_kcal).toFixed(3) : '',
      r.best_ligand_efficiency != null ? Number(r.best_ligand_efficiency).toFixed(3) : '',
      r.best_cnn_score != null ? Number(r.best_cnn_score).toFixed(4) : '',
      r.best_cnn_affinity_pk != null ? Number(r.best_cnn_affinity_pk).toFixed(3) : '',
      r.boltz2_hybrid_pk != null ? Number(r.boltz2_hybrid_pk).toFixed(3) : '',
      r.best_hbond_count ?? '',
      ptText,
      r.best_source_engine ?? '',
      r.source_file ?? '',
    ];
    lines.push(cells.map(escapeCsvCell).join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

/**
 * Serializes UI hit-triage map into the exact `ProjectSaveRequest.hit_triage` wire format.
 */
export function serializeTriageForProject(triageMap) {
  const clean = normalizeTriageMap(triageMap);
  const out = {};
  for (const [k, v] of Object.entries(clean)) {
    const rec = {
      key: v.key,
      complex_id: v.complex_id,
      ligand_id: v.ligand_id,
      status: v.status,
      note: v.note,
      updated_at_ms: v.updated_at_ms,
    };
    if (v.ligand_name) rec.ligand_name = v.ligand_name;
    if (v.pose_id !== null && v.pose_id !== undefined) rec.pose_id = v.pose_id;
    out[k] = rec;
  }
  return out;
}

export function deserializeTriageFromProject(manifestHitTriage) {
  return normalizeTriageMap(manifestHitTriage);
}
