// SPDX-License-Identifier: Apache-2.0
// Authoritative tutorial scenario registry and static target inventory.

import { T0_QUICK_TOUR } from './t0QuickTour.js';
import { T1_LIVE_DOCKING } from './t1LiveDocking.js';
import { T2_PH74_CHEMISTRY } from './t2Ph74Chemistry.js';
import { T3_PUBLICATION_FIGURE } from './t3PublicationFigure.js';
import { T4_VIRTUAL_SCREENING } from './t4VirtualScreening.js';
import { T5_MD_TRAJECTORY } from './t5MdTrajectory.js';
import { T6_REPRODUCIBLE_SCIENCE } from './t6ReproducibleScience.js';

export const TUTORIAL_SCENARIOS = Object.freeze([
  T0_QUICK_TOUR,
  T1_LIVE_DOCKING,
  T2_PH74_CHEMISTRY,
  T3_PUBLICATION_FIGURE,
  T4_VIRTUAL_SCREENING,
  T5_MD_TRAJECTORY,
  T6_REPRODUCIBLE_SCIENCE,
]);

export function listTutorialScenarios() {
  return TUTORIAL_SCENARIOS;
}

export function getScenarioById(id) {
  const key = String(id || '').trim().toLowerCase();
  return (
    TUTORIAL_SCENARIOS.find(
      (s) => s.id.toLowerCase() === key || s.code.toLowerCase() === key
    ) || null
  );
}

/**
 * Strict allowlist parser for reviewer deep-links (e.g. `?tour=t2-ph74-chemistry` or `?tour=t5`).
 * Rejects any unrecognized or malformed query string by returning `null`.
 */
const TOUR_ALIASES = Object.freeze({
  't2-ph74': 't2-ph74-chemistry',
});

export function resolveAllowlistedTourId(raw) {
  const clean = String(raw || '').trim().toLowerCase();
  if (!clean || clean.length > 48 || !/^[a-z0-9-]+$/.test(clean)) return null;
  const canonical = TOUR_ALIASES[clean] || clean;
  const match = getScenarioById(canonical);
  return match ? match.id : null;
}

/**
 * Returns every unique static `data-tour-id` referenced across all registered tutorial scenarios
 * so `scripts/check_tour_targets.mjs` can enforce 100% template coverage in CI.
 */
export function collectScenarioTargetIds() {
  const out = new Set();
  for (const sc of TUTORIAL_SCENARIOS) {
    for (const step of sc.steps) {
      if (step.targetId) out.add(step.targetId);
      if (step.postTargetId) out.add(step.postTargetId);
    }
  }
  return Array.from(out);
}
