// SPDX-License-Identifier: Apache-2.0
// Sole lazy entry point for KITE Studio Guided Virtual-Cursor Tutorials.
// Must ONLY be loaded via dynamic `import(...)` so the eager JS bundle stays untouched.
// Locales (`en`/`tr`) and individual scenarios (`T0`–`T7`) are loaded lazily on demand.

export { createTutorialPlayer } from './engine.js';
export {
  TUTORIAL_SCENARIO_META,
  TUTORIAL_SCENARIOS,
  listTutorialScenarios,
  getScenarioMetaById,
  getScenarioById,
  loadScenarioById,
  loadAllScenarios,
  resolveAllowlistedTourId,
  collectScenarioTargetIdsAsync,
} from './scenarios/index.js';
export { loadLocaleStrings, getCachedLocaleStrings } from './locales/index.js';
export {
  recordTutorialDiagnostic,
  getTutorialDiagnosticsSnapshot,
  clearTutorialDiagnostics,
} from './diagnostics.js';
