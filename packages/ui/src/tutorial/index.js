// SPDX-License-Identifier: Apache-2.0
// Sole lazy entry point for KITE Studio Guided Virtual-Cursor Tutorials.
// Must ONLY be loaded via dynamic `import(...)` so the eager JS bundle stays untouched.

export { createTutorialPlayer } from './engine.js';
export {
  TUTORIAL_SCENARIOS,
  listTutorialScenarios,
  getScenarioById,
  resolveAllowlistedTourId,
  collectScenarioTargetIds,
} from './scenarios/index.js';
export { EN_STRINGS } from './locales/en.js';
export { TR_STRINGS } from './locales/tr.js';
