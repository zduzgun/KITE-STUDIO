// SPDX-License-Identifier: Apache-2.0
// Authoritative tutorial scenario registry and static target inventory.

import { T0_QUICK_TOUR } from './t0QuickTour.js';
import { T1_LIVE_DOCKING } from './t1LiveDocking.js';

export const TUTORIAL_SCENARIOS = Object.freeze([T0_QUICK_TOUR, T1_LIVE_DOCKING]);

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
