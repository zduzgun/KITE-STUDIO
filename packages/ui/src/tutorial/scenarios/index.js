// SPDX-License-Identifier: Apache-2.0
// Lightweight eager tutorial scenario metadata registry + lazy per-scenario loaders.
// Keeps scenario step definitions split into individual lazy chunks so a user loads
// only the single tour they launch while CI still audits all 8 scenarios.

const scenarioCache = new Map();

export const TUTORIAL_SCENARIO_META = Object.freeze([
  Object.freeze({
    id: 't0-quick-tour',
    code: 'T0',
    complexId: '3HTB',
    durationSec: 90,
    localeKey: 't0',
    provenance: 'LIVE',
    nextScenarioId: 't1-live-docking',
    load: () => import('./t0QuickTour.js').then((m) => m.T0_QUICK_TOUR),
  }),
  Object.freeze({
    id: 't1-live-docking',
    code: 'T1',
    complexId: '3HTB',
    durationSec: 150,
    localeKey: 't1',
    provenance: 'LIVE',
    nextScenarioId: 't2-ph74-chemistry',
    load: () => import('./t1LiveDocking.js').then((m) => m.T1_LIVE_DOCKING),
  }),
  Object.freeze({
    id: 't2-ph74-chemistry',
    code: 'T2',
    complexId: '4DFR',
    durationSec: 180,
    localeKey: 't2',
    provenance: 'LIVE',
    nextScenarioId: 't3-publication-figure',
    load: () => import('./t2Ph74Chemistry.js').then((m) => m.T2_PH74_CHEMISTRY),
  }),
  Object.freeze({
    id: 't3-publication-figure',
    code: 'T3',
    complexId: '2HYY',
    durationSec: 180,
    localeKey: 't3',
    provenance: 'LIVE',
    nextScenarioId: 't4-virtual-screening',
    load: () => import('./t3PublicationFigure.js').then((m) => m.T3_PUBLICATION_FIGURE),
  }),
  Object.freeze({
    id: 't4-virtual-screening',
    code: 'T4',
    complexId: '2HYY',
    durationSec: 180,
    localeKey: 't4',
    provenance: 'ILLUSTRATIVE',
    nextScenarioId: 't5-md-trajectory',
    load: () => import('./t4VirtualScreening.js').then((m) => m.T4_VIRTUAL_SCREENING),
  }),
  Object.freeze({
    id: 't5-md-trajectory',
    code: 'T5',
    complexId: '3HTB',
    durationSec: 180,
    localeKey: 't5',
    provenance: 'LIVE',
    nextScenarioId: 't6-reproducible-science',
    load: () => import('./t5MdTrajectory.js').then((m) => m.T5_MD_TRAJECTORY),
  }),
  Object.freeze({
    id: 't6-reproducible-science',
    code: 'T6',
    complexId: '2HYY',
    durationSec: 150,
    localeKey: 't6',
    provenance: 'LIVE',
    nextScenarioId: 't7-md-movie',
    load: () => import('./t6ReproducibleScience.js').then((m) => m.T6_REPRODUCIBLE_SCIENCE),
  }),
  Object.freeze({
    id: 't7-md-movie',
    code: 'T7',
    complexId: '3HTB',
    durationSec: 210,
    localeKey: 't7',
    provenance: 'LIVE',
    nextScenarioId: null,
    load: () => import('./t7MdMovie.js').then((m) => m.T7_MD_MOVIE),
  }),
]);

export const TUTORIAL_SCENARIOS = TUTORIAL_SCENARIO_META;

export function listTutorialScenarios() {
  return TUTORIAL_SCENARIO_META;
}

export function getScenarioMetaById(id) {
  const key = String(id || '').trim().toLowerCase();
  return (
    TUTORIAL_SCENARIO_META.find(
      (s) => s.id.toLowerCase() === key || s.code.toLowerCase() === key
    ) || null
  );
}

export function getScenarioById(id) {
  const meta = getScenarioMetaById(id);
  if (!meta) return null;
  return scenarioCache.get(meta.id) || meta;
}

export async function loadScenarioById(id) {
  const meta = getScenarioMetaById(id);
  if (!meta) return null;
  if (scenarioCache.has(meta.id)) {
    return scenarioCache.get(meta.id);
  }
  const sc = await meta.load();
  scenarioCache.set(meta.id, sc);
  return sc;
}

export async function loadAllScenarios() {
  return Promise.all(TUTORIAL_SCENARIO_META.map((m) => loadScenarioById(m.id)));
}

/**
 * Strict allowlist parser for reviewer deep-links (e.g. `?tour=t2-ph74-chemistry`, `?tour=t5`, `?tour=t7-md-movie`).
 * Rejects any unrecognized or malformed query string by returning `null`.
 */
const TOUR_ALIASES = Object.freeze({
  't2-ph74': 't2-ph74-chemistry',
  't7-movie': 't7-md-movie',
  'md-movie': 't7-md-movie',
});

export function resolveAllowlistedTourId(raw) {
  const clean = String(raw || '').trim().toLowerCase();
  if (!clean || clean.length > 48 || !/^[a-z0-9-]+$/.test(clean)) return null;
  const canonical = TOUR_ALIASES[clean] || clean;
  const match = getScenarioMetaById(canonical);
  return match ? match.id : null;
}

/**
 * Loads all registered tutorial scenarios and returns every unique static `data-tour-id`
 * referenced across them so `scripts/check_tour_targets.mjs` can enforce 100% template coverage in CI.
 */
export async function collectScenarioTargetIdsAsync() {
  const scenarios = await loadAllScenarios();
  const out = new Set();
  for (const sc of scenarios) {
    for (const step of sc.steps || []) {
      if (step.targetId) out.add(step.targetId);
      if (step.postTargetId) out.add(step.postTargetId);
    }
  }
  return Array.from(out);
}
