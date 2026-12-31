// SPDX-License-Identifier: Apache-2.0
// Privacy-safe, bounded, strictly in-memory tutorial diagnostic ring buffer.
// Never persisted to disk/localStorage and never auto-uploaded; attached ONLY when
// the user explicitly clicks "Send Privately" and inspects the allowlist preview.

const MAX_RING_EVENTS = 50;
const ALLOWED_KINDS = new Set([
  'tour_started',
  'step_completed',
  'target_missing',
  'expect_failed',
  'step_error',
  'tour_exited',
  'reset_failed',
]);

const ring = [];

function sanitizeToken(val, maxLen = 48) {
  const s = String(val ?? '').trim();
  if (!s) return null;
  const clean = s.replace(/[^A-Za-z0-9._:-]+/g, '').slice(0, maxLen);
  return clean || null;
}

function durationBucket(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n) || n < 0) return null;
  if (n < 250) return '<250ms';
  if (n < 1000) return '250ms-1s';
  if (n < 5000) return '1s-5s';
  if (n < 15000) return '5s-15s';
  return '>15s';
}

function classifyFailure(evt) {
  if (evt?.kind === 'target_missing') return 'target_missing';
  if (evt?.kind === 'expect_failed') return sanitizeToken(evt?.expect?.type, 32) || 'expect_failed';
  if (evt?.kind === 'reset_failed') return 'reset_failed';
  if (evt?.kind === 'step_error') {
    const raw = String(evt?.error || '').toLowerCase();
    if (/cancel|abort/.test(raw)) return 'cancelled';
    if (/timeout|timed out/.test(raw)) return 'timeout';
    if (/webgpu|webgl|device lost/.test(raw)) return 'gpu_backend';
    if (/fetch|network|404|500/.test(raw)) return 'asset_load';
    return 'command_error';
  }
  return null;
}

export function recordTutorialDiagnostic(evt = {}) {
  const kind = sanitizeToken(evt?.kind, 32);
  if (!kind || !ALLOWED_KINDS.has(kind)) return null;
  const entry = {
    kind,
    scenario: sanitizeToken(evt?.scenarioId || evt?.scenario, 40),
    step: sanitizeToken(evt?.stepId, 40),
    target: sanitizeToken(evt?.targetId, 48),
    dur: durationBucket(evt?.durationMs),
    fail: classifyFailure(evt),
  };
  ring.push(entry);
  if (ring.length > MAX_RING_EVENTS) {
    ring.splice(0, ring.length - MAX_RING_EVENTS);
  }
  return entry;
}

export function getTutorialDiagnosticsSnapshot() {
  return ring.map((e) => ({ ...e }));
}

export function clearTutorialDiagnostics() {
  ring.length = 0;
}
