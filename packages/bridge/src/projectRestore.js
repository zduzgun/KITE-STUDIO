// SPDX-License-Identifier: Apache-2.0
// Deterministic project-open MD session & view restoration planner (KS-79).

const EPHEMERAL_MD_RE = /^MD_/i;

function isEphemeralMdId(id) {
  return typeof id === 'string' && EPHEMERAL_MD_RE.test(id.trim());
}

/**
 * Resolves how restored MD sessions inside a `.kiteproj` archive should be attached
 * on project open without hijacking a permanent receptor view (`KS-79`).
 *
 * Rules:
 * - Docking (`docking`) and Affinity (`affinity`) tabs NEVER enter active MD preview mode (`KS-33`).
 * - Tab `md` ALWAYS activates the restored MD session view when a session exists.
 * - On `analyze` or `studio`:
 *   - If `bookmark.md_view_active` is explicitly boolean (`true` / `false`), honor it strictly.
 *   - For legacy archives without `md_view_active`, default to PASSIVE (`activateView = false`)
 *     whenever a permanent `active_complex` is bookmarked, preventing background MD sessions
 *     from overriding permanent structures (`FEPDB` / `FE B:161` / HydroSite).
 * - `active_md_report` is bound ONLY when its `session_id` matches the resolved target session
 *   and was not mismatched against an explicit missing `active_md_session_id`.
 * - `initialFrameIndex` is clamped to `[0, frame_count - 1]` (or `0` when unknown).
 */
export function resolveProjectMdRestorePlan(bookmark, restoredMdSessions, targetTab = 'docking') {
  const sessions = Array.isArray(restoredMdSessions)
    ? restoredMdSessions.filter((s) => s && typeof s.session_id === 'string' && s.session_id.trim())
    : [];

  if (sessions.length === 0) {
    return {
      shouldAttachMd: false,
      targetSession: null,
      activateView: false,
      initialFrameIndex: 0,
      allowReportAttach: false,
      explicitIdMismatch: false,
    };
  }

  const bm = bookmark && typeof bookmark === 'object' ? bookmark : null;
  const requestedMdId =
    typeof bm?.active_md_session_id === 'string' && bm.active_md_session_id.trim()
      ? bm.active_md_session_id.trim()
      : null;

  let targetSession = null;
  let explicitIdMismatch = false;
  if (requestedMdId) {
    targetSession = sessions.find((s) => s.session_id === requestedMdId) || null;
    if (!targetSession) {
      explicitIdMismatch = true;
      // Keep the first restored session passively reachable in Tab 4, but never auto-activate it
      // or bind an unrelated active_md_report from a different session.
      targetSession = sessions[0];
    }
  } else {
    targetSession = sessions[0];
  }

  const tab = String(targetTab || bm?.active_tab || 'docking').toLowerCase();
  const hasPermanentComplex =
    typeof bm?.active_complex === 'string' &&
    bm.active_complex.trim().length > 0 &&
    !isEphemeralMdId(bm.active_complex);

  let activateView = false;
  if (tab === 'docking' || tab === 'affinity') {
    activateView = false;
  } else if (tab === 'md') {
    activateView = !explicitIdMismatch && Boolean(targetSession);
  } else if (tab === 'analyze' || tab === 'studio') {
    if (explicitIdMismatch) {
      activateView = false;
    } else if (typeof bm?.md_view_active === 'boolean') {
      activateView = bm.md_view_active && Boolean(targetSession);
    } else {
      // Legacy archive without explicit md_view_active: never hijack a permanent receptor!
      activateView = !hasPermanentComplex && Boolean(requestedMdId) && Boolean(targetSession);
    }
  }

  const totalFrames = Math.max(1, Math.round(Number(targetSession?.frame_count) || 1));
  const rawFrame =
    !explicitIdMismatch && bm?.active_md_frame_index != null
      ? Number(bm.active_md_frame_index)
      : 0;
  const initialFrameIndex = Number.isFinite(rawFrame)
    ? Math.max(0, Math.min(totalFrames - 1, Math.round(rawFrame)))
    : 0;

  return {
    shouldAttachMd: Boolean(targetSession),
    targetSession,
    activateView,
    initialFrameIndex,
    allowReportAttach: !explicitIdMismatch,
    explicitIdMismatch,
  };
}
