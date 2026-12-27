// SPDX-License-Identifier: Apache-2.0
// KS-91: Pure helpers for failed / 0-pose batch screening row state isolation,
// accessible error disclosure, and honest Mol* / Studio pose pill labels.

/**
 * Returns true ONLY when a batch screening row succeeded and produced at least one docked pose.
 * @param {object|null|undefined} row
 * @returns {boolean}
 */
export function isBatchRowPoseAvailable(row) {
  if (!row || typeof row !== 'object') return false;
  const status = String(row.status || '').toLowerCase();
  if (status === 'failed' || status === 'error' || status === 'cancelled') return false;
  return Array.isArray(row.poses) && row.poses.length > 0;
}

/**
 * Formats accessible error details for a selected failed or zero-pose batch screening row.
 * Preserves the exact backend `row.error` text (e.g., stereo-defining H bond identifiers such as `N1=C9`).
 * @param {object|null|undefined} row
 * @returns {{ hasError: boolean, title: string, message: string, statusLabel: string }}
 */
export function formatBatchRowErrorDetail(row) {
  if (!row || typeof row !== 'object' || isBatchRowPoseAvailable(row)) {
    return { hasError: false, title: '', message: '', statusLabel: '' };
  }
  const name = String(row.ligand_name || row.ligand_id || 'Ligand').trim();
  const status = String(row.status || '').toLowerCase();
  const rawErr = String(row.error || '').trim();
  if (status === 'failed' || status === 'error' || rawErr.length > 0) {
    return {
      hasError: true,
      title: `${name} — Batch Docking Failed (0 poses)`,
      message:
        rawErr ||
        'Docking failed before producing any valid poses. No 3D pose or protein-ligand interactions are shown for this row.',
      statusLabel: 'Failed',
    };
  }
  if (status === 'cancelled') {
    return {
      hasError: true,
      title: `${name} — Batch Docking Cancelled (0 poses)`,
      message: 'This ligand row was cancelled before docking completed. No 3D pose or interactions are available.',
      statusLabel: 'Cancelled',
    };
  }
  return {
    hasError: true,
    title: `${name} — No Docked Poses (0 poses)`,
    message: 'Docking completed without producing any valid poses for this ligand. No 3D pose or interactions are available.',
    statusLabel: '0 Poses',
  };
}

/**
 * Computes the honest pose label shown in the Mol* viewport pill and Studio metadata.
 * Prevents imaginary `Crystal Pose` badges on apo receptors or failed / 0-pose batch rows (`KS-91`).
 * @param {object} opts
 * @returns {string}
 */
export function resolveMolstarPosePillLabel({
  activePose = null,
  scoreSummary = null,
  rmsdStr = '',
  activeBatchRowFailed = null,
  hasCrystalLigand = false,
} = {}) {
  if (activePose) {
    const compact = scoreSummary?.compactPill ? `${scoreSummary.compactPill}${rmsdStr}` : '';
    return compact
      ? `Pose #${activePose.pose_id} (${compact})`
      : `Pose #${activePose.pose_id}`;
  }
  if (activeBatchRowFailed) {
    const label = String(
      activeBatchRowFailed.ligand_name || activeBatchRowFailed.ligand_id || 'Row'
    ).trim();
    return `No Pose (${label} · ${activeBatchRowFailed.statusLabel || 'Failed'})`;
  }
  return hasCrystalLigand ? 'Crystal Pose' : 'Apo Receptor';
}

/**
 * Canonical Rust `LigandTargetMode` wire values (`KS-92`).
 * Explicitly separates failed/no-pose rows, true apo receptors, intentional crystal selection,
 * docked/redocked poses, and library ligands without parsing human-readable labels.
 */
export const LIGAND_TARGET_MODES = Object.freeze({
  AUTO: 'auto',
  CRYSTAL: 'crystal',
  COFACTOR: 'cofactor',
  POSE: 'pose',
  LIBRARY: 'library',
  NONE: 'none',
  APO: 'apo',
});

/**
 * Resolves the structured ligand target contract for Analyze & 3D requests (`KS-92`).
 * Never silently falls back to bound crystal ligand when a failed/0-pose batch row is active.
 */
export function resolveAnalyzeLigandTargetState({
  activePose = null,
  activeBatchRowFailed = null,
  activeBatchLigandId = null,
  activeAnalyzeLigandTarget = 'pose',
  isRedock = false,
  crystalLigandResName = null,
  mdActiveViewMode = false,
} = {}) {
  const crystalRes = crystalLigandResName ? String(crystalLigandResName).trim() : '';
  const hasCrystal = crystalRes.length > 0;
  const mdActive = Boolean(mdActiveViewMode);

  // 1. Intentional Crystal comparison on a redocked complex
  if (activeAnalyzeLigandTarget === 'crystal' && isRedock && !activeBatchRowFailed) {
    return {
      mode: 'crystal',
      ligand_target_mode: LIGAND_TARGET_MODES.CRYSTAL,
      ligand_id: null,
      centered_ligand_coords: null,
      target_label: `Crystal ${crystalRes || 'Ligand'}`,
      has_valid_ligand: true,
      requires_target_selection: false,
      block_reason: null,
      md_active: mdActive,
    };
  }

  // 2. Active docked / redocked pose with explicit centered coordinates
  if (activePose?.coords_centered && !activeBatchRowFailed) {
    const rank = Number(activePose.rank ?? activePose.pose_id ?? 1);
    const targetLabel = isRedock
      ? `Redocked Pose #${rank}`
      : activeBatchLigandId
        ? `${activeBatchLigandId} · Pose #${rank}`
        : `Docked Pose #${rank}`;
    return {
      mode: isRedock ? 'redocked' : 'docked',
      ligand_target_mode: LIGAND_TARGET_MODES.POSE,
      ligand_id: activeBatchLigandId || null,
      centered_ligand_coords: Array.from(activePose.coords_centered),
      target_label: targetLabel,
      has_valid_ligand: true,
      requires_target_selection: false,
      block_reason: null,
      md_active: mdActive,
    };
  }

  // 3. Failed or 0-pose batch row: NEVER fall back to bound crystal ligand!
  if (activeBatchRowFailed) {
    const rowName = String(
      activeBatchRowFailed.ligand_name || activeBatchRowFailed.ligand_id || 'Row'
    ).trim();
    const statusLabel = String(activeBatchRowFailed.statusLabel || 'Failed').trim();
    const crystalHint = hasCrystal
      ? ` Select a completed batch pose or explicitly switch to Crystal ${crystalRes} first.`
      : ' Select a completed batch pose or load a valid ligand first.';
    return {
      mode: 'no_pose',
      ligand_target_mode: LIGAND_TARGET_MODES.NONE,
      ligand_id: null,
      centered_ligand_coords: null,
      target_label: `No Pose (${rowName} · ${statusLabel})`,
      has_valid_ligand: false,
      requires_target_selection: true,
      block_reason: `No active pose for ${rowName} (${statusLabel}).${crystalHint}`,
      md_active: mdActive,
    };
  }

  // 4. Registered library ligand selected without pose coordinates
  if (activeBatchLigandId) {
    return {
      mode: 'library',
      ligand_target_mode: LIGAND_TARGET_MODES.LIBRARY,
      ligand_id: activeBatchLigandId,
      centered_ligand_coords: null,
      target_label: `Library Ligand (${activeBatchLigandId})`,
      has_valid_ligand: true,
      requires_target_selection: false,
      block_reason: null,
      md_active: mdActive,
    };
  }

  // 5. Intentional bound crystal ligand on a crystal-bearing complex
  if (hasCrystal) {
    return {
      mode: 'crystal',
      ligand_target_mode: LIGAND_TARGET_MODES.CRYSTAL,
      ligand_id: null,
      centered_ligand_coords: null,
      target_label: `Crystal ${crystalRes}`,
      has_valid_ligand: true,
      requires_target_selection: false,
      block_reason: null,
      md_active: mdActive,
    };
  }

  // 6. Genuine apo receptor (no bound ligand)
  return {
    mode: 'apo',
    ligand_target_mode: LIGAND_TARGET_MODES.APO,
    ligand_id: null,
    centered_ligand_coords: null,
    target_label: 'Apo Receptor',
    has_valid_ligand: false,
    requires_target_selection: false,
    block_reason: null,
    md_active: mdActive,
  };
}
