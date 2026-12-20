// SPDX-License-Identifier: Apache-2.0
// KS-90: Canonical docking job fingerprinting & single-use stereo-H confirmation guard.
// Ensures a stale STEREO_DEFINING_H_LOSS confirmation prompt can NEVER relaunch an older job
// after ligand, receptor, engine/pipeline, profile, box, prep, Strip-H, coordinate mode,
// workflow mode, project, or content changes (including A -> B -> A, same-ID re-upload,
// programmatic DOM edits, delayed alerts, or double-clicks).

/**
 * Fast deterministic 64-bit (dual 32-bit FNV-1a) content hash for browser & Node.
 * Used to distinguish identically named receptors/ligands whose file content changed.
 * @param {string|null|undefined} text
 * @returns {string}
 */
export function hashTextFnv1a(text) {
  const s = String(text ?? '');
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    h1 ^= c & 0xff;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= (c >>> 8) ^ ((i + 1) & 0xff) ^ (c & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return `${s.length.toString(16)}:${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

function roundCoord(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 1e4) / 1e4 : null;
}

function canonicalizeValue(val) {
  if (val === null || val === undefined) return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (typeof val === 'boolean' || typeof val === 'string') return val;
  if (Array.isArray(val)) return val.map(canonicalizeValue);
  if (typeof val === 'object') {
    const out = {};
    for (const k of Object.keys(val).sort()) {
      if (val[k] === undefined) continue;
      out[k] = canonicalizeValue(val[k]);
    }
    return out;
  }
  return String(val);
}

/**
 * Computes a canonical fingerprint for a docking job's full effective context and parameters.
 * Any change in receptor, receptor content, ligand, ligand upload/content revision, workflow mode,
 * engine/pipeline, profile, box, prep/Strip-H/coord-mode, seed, prepared overrides, execution,
 * runtime, affinity, or project session epoch produces a distinct fingerprint.
 *
 * @param {object} spec Normalized DockingJobSpec
 * @param {object} [ctx] Live workbench context metadata
 * @returns {string}
 */
export function computeDockingJobFingerprint(spec = {}, ctx = {}) {
  const box = spec?.grid_box || spec?.gridBox || {};
  const prep = spec?.prep || {};
  const ligPrep = prep?.ligand || {};
  const flex = prep?.flexible_side_chains || {};
  const payload = {
    project_epoch: Number(ctx.projectEpoch ?? 0),
    complex_epoch: Number(ctx.complexEpoch ?? 0),
    complex_id: String(spec?.complex_id ?? ctx.complexId ?? '').trim().toUpperCase(),
    receptor_revision: String(ctx.receptorRevision ?? ''),
    workflow_mode: String(ctx.workflowMode ?? 'single'),
    ligand_id: spec?.ligand_id != null && String(spec.ligand_id).trim() !== ''
      ? String(spec.ligand_id).trim()
      : null,
    ligand_revision: String(ctx.ligandRevision ?? ''),
    selected_ligand_ids: Array.isArray(ctx.selectedLigandIds)
      ? ctx.selectedLigandIds.map((x) => String(x)).sort()
      : [],
    pipeline: String(spec?.pipeline ?? 'dock'),
    profile: String(spec?.profile ?? 'hop'),
    num_modes: Number(spec?.num_modes ?? 10),
    export_all_poses: Boolean(spec?.export_all_poses),
    exhaustiveness: Number(spec?.exhaustiveness ?? 8),
    seed: Number(spec?.seed ?? 0),
    grid_box: {
      center: Array.isArray(box.center) ? box.center.map(roundCoord) : null,
      size: Array.isArray(box.size) ? box.size.map(roundCoord) : null,
      padding_angstrom: roundCoord(box.padding_angstrom ?? box.paddingAngstrom ?? 4.0),
    },
    prep: {
      water_retention: prep.water_retention ?? null,
      cofactor_retention: prep.cofactor_retention ?? null,
      metal_retention: prep.metal_retention ?? null,
      protonation_mode: prep.protonation_mode ?? null,
      flexible_side_chains: canonicalizeValue(flex),
      ligand: canonicalizeValue({
        strip_explicit_h: Boolean(ligPrep.strip_explicit_h ?? true),
        assign_partial_charges: ligPrep.assign_partial_charges ?? null,
        allow_torsion_sampling: ligPrep.allow_torsion_sampling ?? null,
        coordinate_mode: ligPrep.coordinate_mode ?? 'preserve_original',
        allow_lossy_stereo_h_strip: Boolean(ligPrep.allow_lossy_stereo_h_strip ?? false),
        ...ligPrep,
      }),
    },
    search: canonicalizeValue(spec?.search ?? null),
    scoring: canonicalizeValue(spec?.scoring ?? null),
    runtime: canonicalizeValue(spec?.runtime ?? null),
    prepared_inputs: canonicalizeValue(spec?.prepared_inputs ?? null),
    execution: canonicalizeValue(spec?.execution ?? null),
    affinity: canonicalizeValue(spec?.affinity ?? null),
  };
  return JSON.stringify(payload);
}

/**
 * Stateful single-use controller binding a STEREO_DEFINING_H_LOSS prompt strictly to the exact
 * docking job that raised it. Invalidating on any UI/programmatic change increments `epoch`,
 * blocking A -> B -> A reuse, delayed confirmations, and double-clicks.
 */
export function createStereoConfirmController() {
  let epoch = 0;
  let tokenSeq = 0;
  let pending = null;

  return {
    /**
     * Arms a fresh single-use stereo confirmation prompt for one specific job fingerprint.
     */
    arm({ jobFingerprint, dockRev = 0, label = '', message = '' } = {}) {
      epoch += 1;
      tokenSeq += 1;
      const entry = {
        token: tokenSeq,
        epoch,
        dockRev,
        jobFingerprint: String(jobFingerprint ?? ''),
        label: String(label ?? ''),
        message: String(message ?? ''),
        consumed: false,
      };
      pending = entry;
      return { token: entry.token, epoch: entry.epoch };
    },

    /**
     * Invalidates any active prompt (and bumps `epoch` so A -> B -> A cannot resurrect it).
     * @returns {{ wasPending: boolean, reason: string, epoch: number }}
     */
    invalidate(reason = 'docking settings changed') {
      const wasPending = Boolean(pending && !pending.consumed);
      epoch += 1;
      if (pending) {
        pending.consumed = true;
      }
      pending = null;
      return { wasPending, reason: String(reason || 'docking settings changed'), epoch };
    },

    /**
     * Atomically verifies and consumes a confirmation attempt.
     * Returns `{ ok: true }` ONLY if the exact armed prompt is still current, unconsumed,
     * its epoch matches, its full live job fingerprint matches, and `isContextValid()` passes.
     */
    tryConsume({ token, currentFingerprint, isContextValid = () => true } = {}) {
      if (!pending || pending.consumed) {
        return {
          ok: false,
          reason: 'This stereo-H confirmation prompt has already been used or invalidated.',
        };
      }
      if (pending.token !== token || pending.epoch !== epoch) {
        pending.consumed = true;
        pending = null;
        return {
          ok: false,
          reason: 'Docking settings changed after the stereo-H warning was shown.',
        };
      }
      if (!isContextValid()) {
        pending.consumed = true;
        pending = null;
        return {
          ok: false,
          reason: 'The active receptor, project, or docking run changed after the warning was shown.',
        };
      }
      if (String(currentFingerprint ?? '') !== pending.jobFingerprint) {
        pending.consumed = true;
        pending = null;
        return {
          ok: false,
          reason: 'Current docking settings no longer match the job that triggered the stereo-H warning.',
        };
      }
      pending.consumed = true;
      const accepted = pending;
      pending = null;
      return { ok: true, entry: accepted };
    },

    hasPending() {
      return Boolean(pending && !pending.consumed);
    },

    getEpoch() {
      return epoch;
    },

    getPending() {
      return pending && !pending.consumed ? { ...pending } : null;
    },
  };
}
