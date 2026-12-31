#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// CI Static Tour Target Registry Validator.
// Renders `workbenchTemplate.js` in Node for BOTH Desktop (`tauri-ipc`) and Web App (`wasm-local`),
// verifying every semantic `data-tour-id` referenced by registered tutorial scenarios exists, is
// unique, and is not statically hidden on either target platform.

import { mountWorkbenchShellTemplate } from '../packages/ui/src/controllers/workbenchTemplate.js';
import { renderMdMovieCardHtml } from '../packages/ui/src/panels/mdMoviePanel.js';
import { renderMdStoryboardDockHtml } from '../packages/ui/src/panels/mdStoryboardPanel.js';
import { renderProjectTopbarControlsHtml } from '../packages/ui/src/panels/projectPanel.js';
import { renderScriptConsoleHtml } from '../packages/ui/src/panels/scriptConsolePanel.js';
import { renderTab5InspectorHtml } from '../packages/ui/src/panels/tab5AffinityPanel.js';
import { CURATED_SAMPLE_STUDIES, CURATED_TEACHING_LABS } from '../packages/ui/src/sampleStudies.js';
import {
  TUTORIAL_SCENARIOS,
  collectScenarioTargetIdsAsync,
} from '../packages/ui/src/tutorial/scenarios/index.js';

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderVariantHtml(transportKind) {
  const isWebEdition = transportKind === 'vite-static';
  const isWasmWeb = transportKind === 'wasm-local';
  const isBrowserWeb = isWebEdition || isWasmWeb;
  const mount = { innerHTML: '' };

  const base = {
    mount,
    transportKind,
    isWebEdition,
    isWasmWeb,
    isBrowserWeb,
    hideHud: false,
    desktopOnly: isWebEdition ? ' hidden' : '',
    nativeDesktopOnly: isBrowserWeb ? ' hidden' : '',
    badge: { cls: 'ok', text: isWasmWeb ? 'WASM' : 'Desktop' },
    escapeHtml,
    initialComplex: '2HYY',
    initialPreset: 'active-scene',
    initialWelcomeScene: { id: 'default', svg: '<svg></svg>', caption: 'Test' },
    WELCOME_SCENES: [{ id: 'default', model: 'KITE', title: 'Default', caption: 'Test', svg: '<svg></svg>' }],
    complexes: [{ id: '2HYY', title: '2HYY' }, { id: '3HTB', title: '3HTB' }],
    presets: [{ id: 'active-scene', label: 'Active Scene' }],
    SCIENTIFIC_PUBLICATION_PRESETS: [{ id: 'sci-journal-white', label: 'Journal White (Print)' }],
    CURATED_SAMPLE_STUDIES,
    CURATED_TEACHING_LABS,
    renderProjectTopbarControlsHtml,
    renderScriptConsoleHtml,
    renderTab5InspectorHtml,
    renderMdMovieCardHtml,
    renderMdStoryboardDockHtml,
    DIAGRAM_2D_THEME_LIST: [{ id: 'pastel', label: 'Pastel', subtitle: 'Pastel' }],
    diagram2dThemeId: 'pastel',
    LIGAND_STYLE_OPTIONS: [{ id: 'sticks', label: 'Sticks' }],
    CRYSTAL_LIGAND_STYLE_OPTIONS: [{ id: 'sticks', label: 'Sticks' }],
    LIGAND_SURFACE_MODE_OPTIONS: [{ id: 'off', label: 'Off' }],
    LIGAND_SURFACE_COLOR_OPTIONS: [{ id: 'element', label: 'Element' }],
    SURFACE_MODE_OPTIONS: [{ id: 'off', label: 'Off' }, { id: 'ses', label: 'SES' }],
    SURFACE_QUALITY_OPTIONS: [{ id: 'high', label: 'High' }],
    CARTOON_QUALITY_OPTIONS: [{ id: 'high', label: 'High' }],
    MATERIAL_TEXTURE_LIST: [{ id: 'satin', label: 'Satin' }],
    RESIDUE_LABEL_FORMATS: [{ id: 'title3_num', label: 'Met318' }],
    SCENE_COMPONENT_IDS: ['protein', 'surface', 'pocket', 'ligand', 'crystalLigand'],
    SCENE_COMPONENT_META: {
      protein: { label: 'Protein', allowColorModes: ['solid'] },
      surface: { label: 'Surface', allowColorModes: ['solid', 'hydrophobicity', 'electrostatic'] },
      pocket: { label: 'Pocket', allowColorModes: ['element', 'solid'] },
      ligand: { label: 'Ligand', allowColorModes: ['element', 'solid'] },
      crystalLigand: { label: 'Crystal', allowColorModes: ['solid'] },
    },
    COMPONENT_COLOR_MODE_LABELS: { solid: 'Solid', element: 'Element', hydrophobicity: 'Hydrophobicity', electrostatic: 'Electrostatic' },
    STUDIO_BACKGROUND_OPTIONS: [{ id: 'white', label: 'White' }],
    STUDIO_LIGHTING_OPTIONS: [{ id: 'studio', label: 'Studio' }],
    DEFAULT_RESIDUE_LABEL_CONFIG: { format: 'title3_num', fontSize: 12, color: '#16202e' },
    activeReferenceComplexId: '2HYY',
    activeTuneComponent: 'pocket',
    complexInventoryState: [],
    defaultMobileComplex: '2HYY',
    sceneAppearanceState: {
      studioMode: 'scientific',
      ligandStyle: 'sticks',
      surfaceMode: 'off',
      surfaceQuality: 'high',
      surfaceProbeRadius: 1.4,
      surfaceSmoothness: 6,
      cartoonQuality: 'high',
      cartoonSmoothness: 5,
      background: 'white',
      lighting: 'studio',
      components: {
        protein: { visible: true, color: '#2b7a78', material: 'satin', colorMode: 'solid', opacity: 1 },
        surface: { visible: false, color: '#e2d4be', material: 'satin', colorMode: 'solid', opacity: 0.65 },
        pocket: { visible: true, color: '#475569', material: 'satin', colorMode: 'element', opacity: 1 },
        ligand: { visible: true, color: '#10b981', material: 'satin', colorMode: 'element', opacity: 1 },
        crystalLigand: { visible: false, color: '#f59e0b', material: 'satin', colorMode: 'solid', opacity: 0.7 },
      },
    },
  };

  const ctx = new Proxy(base, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (typeof prop === 'string' && prop.startsWith('render')) {
        return () => '';
      }
      return '';
    },
  });

  mountWorkbenchShellTemplate(ctx);
  return mount.innerHTML;
}

const requiredTargets = await collectScenarioTargetIdsAsync();
const failures = [];

for (const variant of ['tauri-ipc', 'wasm-local']) {
  const html = renderVariantHtml(variant);
  const counts = new Map();
  const hiddenIds = new Set();

  for (const m of html.matchAll(/<([a-z0-9-]+)\b([^>]*\bdata-tour-id="([^"]+)"[^>]*)>/gi)) {
    const attrs = m[2];
    const id = m[3];
    counts.set(id, (counts.get(id) || 0) + 1);
    if (/\bhidden\b/.test(attrs)) {
      hiddenIds.add(id);
    }
  }

  for (const [id, cnt] of counts.entries()) {
    if (cnt > 1) {
      failures.push(`[${variant}] Duplicate data-tour-id="${id}" (${cnt} occurrences)`);
    }
  }

  for (const reqId of requiredTargets) {
    if (!counts.has(reqId)) {
      failures.push(`[${variant}] Missing required tutorial target data-tour-id="${reqId}"`);
    } else if (hiddenIds.has(reqId)) {
      failures.push(`[${variant}] Required tutorial target data-tour-id="${reqId}" has hidden attribute`);
    }
  }

  // Verify Welcome Guided Tour buttons are rendered and visible on both Desktop & Web App
  for (const sc of TUTORIAL_SCENARIOS) {
    if (!html.includes(`data-welcome-tour="${sc.id}"`)) {
      failures.push(`[${variant}] Welcome screen missing launch button for data-welcome-tour="${sc.id}"`);
    }
  }

  console.log(
    `[tour-targets] ${variant}: ${counts.size} registered data-tour-id targets, ${requiredTargets.length}/${requiredTargets.length} scenario targets checked`
  );
}

if (failures.length > 0) {
  console.error('\n[FAIL] Tutorial target validation failed:\n - ' + failures.join('\n - '));
  process.exit(1);
}

console.log(
  `\n[PASS] All ${requiredTargets.length} tutorial targets across ${TUTORIAL_SCENARIOS.length} scenarios verified unique and visible on Desktop & Web App.`
);
