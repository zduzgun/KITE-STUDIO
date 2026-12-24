// SPDX-License-Identifier: Apache-2.0
// Artistic Visualization — Freestyle Studio expert workspace panel & controller.
// Covers all 53 core Freestyle controls (U01..U53) and 8 expert expansions (X01..X08)
// with coalesced Undo/Redo (100 steps), A/B compare, Look JSON I/O, search/pin/changed-only,
// Shift fine-step, double-click reset, and responsive wide/narrow layout support.

import {
  ARTISTIC_STYLES,
  FREESTYLE_CLASSIC_LOOKS,
  FREESTYLE_COMPOSITION_GUIDES,
  FREESTYLE_CONTROL_REGISTRY,
  FREESTYLE_FIBER_KINDS,
  FREESTYLE_HDRI_PRESETS,
  FREESTYLE_MATERIAL_PRESETS,
  FREESTYLE_MATERIAL_PRESET_LIST,
  FREESTYLE_TARGET_IDS,
  FREESTYLE_TARGET_META,
  FREESTYLE_TEXTURE_KINDS,
  FREESTYLE_TONE_MAPPING_OPTIONS,
  MATERIAL_SUBPRESETS,
  MATERIAL_TEXTURE_LIST,
  SLICE_MODE_OPTIONS,
  buildFreestyleShowcaseDraft,
  convertClassicSubPresetToFreestyleMaterial,
  createDefaultFreestyleTargetLayer,
  createFreestyleDraftFromAppearance,
  createNeutralFreestyleDraft,
  kelvinToHex,
  normalizeFreestyleDraft,
  normalizeSliceMode,
  parseFreestyleLookFile,
  serializeFreestyleLookFile,
} from '@kite-studio/scene';

const MAX_UNDO_STEPS = 100;

function escHtml(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function getByPath(obj, path) {
  let cur = obj;
  for (const part of String(path).split('.')) {
    if (cur == null || typeof cur !== 'object') return undefined;
    cur = cur[part];
  }
  return cur;
}

function setByPath(obj, path, value) {
  const parts = String(path).split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i += 1) {
    const p = parts[i];
    if (cur[p] == null || typeof cur[p] !== 'object') cur[p] = {};
    cur = cur[p];
  }
  cur[parts[parts.length - 1]] = value;
}

function renderRangeField({
  id,
  ctrlId,
  label,
  min,
  max,
  step,
  value,
  defaultVal,
  unit = '',
  span2 = false,
  searchTags = '',
}) {
  const numVal = Number.isFinite(Number(value)) ? Number(value) : Number(defaultVal ?? 0);
  const digits = Number(step) < 0.01 ? 3 : Number(step) < 0.1 ? 2 : Number(step) < 1 ? 1 : 0;
  return `
    <div class="kite-field kite-fs-ctrl${span2 ? ' span-2' : ''}" data-fs-ctrl="${escHtml(ctrlId)}" data-fs-tags="${escHtml(`${ctrlId} ${label} ${searchTags}`.toLowerCase())}" data-fs-default="${escHtml(defaultVal)}">
      <div class="kite-fs-field-head">
        <label for="${escHtml(id)}" title="Double-click slider to reset; hold Shift for fine adjustment">${escHtml(label)}</label>
        <div class="kite-fs-field-actions">
          <input id="${escHtml(id)}-num" class="kite-fs-num-input" type="number" min="${min}" max="${max}" step="${step}" value="${numVal.toFixed(digits)}" aria-label="${escHtml(label)} numeric" />
          ${unit ? `<span class="kite-fs-unit">${escHtml(unit)}</span>` : ''}
          <button type="button" class="kite-fs-pin-btn" data-fs-pin="${escHtml(ctrlId)}" title="Pin control to favorites" aria-pressed="false">☆</button>
        </div>
      </div>
      <input id="${escHtml(id)}" class="kite-range kite-fs-range" type="range" min="${min}" max="${max}" step="${step}" value="${numVal}" data-fs-default="${escHtml(defaultVal)}" />
    </div>
  `;
}

/**
 * Renders the 2nd-row Artistic sub-mode switcher (`Presets | Freestyle`) placed inside
 * `#studio-artistic-card` cleanly below the main Artistic header.
 */
export function renderArtisticSubModeSwitcherHtml({ subMode = 'presets' } = {}) {
  const isFs = subMode === 'freestyle';
  return `
    <div class="kite-fs-submode-bar" id="studio-artistic-submode-bar" role="tablist" aria-label="Artistic Workspace Mode">
      <button
        id="btn-art-submode-presets"
        type="button"
        class="kite-fs-submode-btn ${!isFs ? 'active' : ''}"
        role="tab"
        aria-selected="${!isFs ? 'true' : 'false'}"
        data-art-submode="presets"
      >Presets (12)</button>
      <button
        id="btn-art-submode-freestyle"
        type="button"
        class="kite-fs-submode-btn ${isFs ? 'active' : ''}"
        role="tab"
        aria-selected="${isFs ? 'true' : 'false'}"
        data-art-submode="freestyle"
      >Freestyle Studio</button>
    </div>
  `;
}

/**
 * Renders the complete Freestyle Studio workspace markup (hidden when `subMode === 'presets'`).
 */
export function renderStudioFreestyleWorkspaceHtml({ initialDraft = null, visible = false } = {}) {
  const d = normalizeFreestyleDraft(initialDraft);
  const t = d.targets[d.activeTargetId] || d.targets.proteinSurface;
  const m = t.material;
  const tx = t.texture;
  const fb = t.fiber;
  const lt = d.lighting;
  const l0 = lt.lights[0] || { id: 'key', label: 'Key Light', enabled: true, color: '#fff8ec', kelvin: 5800, useKelvin: false, intensity: 1.85, size: 1.15, azimuthDeg: -36, elevationDeg: 42, distance: 1.0 };
  const co = d.cameraOptics;
  const rn = d.render;
  const pf = d.postFx;

  return `
    <div id="studio-freestyle-workspace" class="kite-fs-workspace" ${visible ? '' : 'style="display:none"'}>
      <!-- Entry, Draft & File I/O Bar (U49..U52) -->
      <div class="kite-fs-topbar">
        <div class="kite-fs-entry-row">
          <button id="fs-btn-use-current" class="kite-chip xs" type="button" title="Convert current Preset look 1:1 into Freestyle">Use Current Look</button>
          <button id="fs-btn-start-neutral" class="kite-chip xs" type="button" title="Start from a clean neutral canvas">Start Neutral</button>
          <button id="fs-btn-resume-draft" class="kite-chip xs" type="button" title="Resume saved Freestyle draft">Resume Draft</button>
          <select id="fs-showcase-select" class="kite-select-sm kite-fs-mini-select" aria-label="Load showcase or classic recipe" title="Load a showcase Freestyle or Classic SSS Studio look">
            <option value="">Examples &amp; Classics…</option>
            <optgroup label="Freestyle Showcases (4)">
              <option value="wool-gold">Wool &amp; Gold</option>
              <option value="ice-neon">Ice &amp; Neon</option>
              <option value="porcelain-wood">Porcelain &amp; Wood</option>
              <option value="moss-crystal">Moss &amp; Crystal</option>
            </optgroup>
            <optgroup label="Classic SSS &amp; Studio Looks (7)">
              ${FREESTYLE_CLASSIC_LOOKS.map((cl) => `<option value="${escHtml(cl.id)}">${escHtml(cl.label)}</option>`).join('')}
            </optgroup>
          </select>
        </div>

        <div id="fs-unsaved-banner" class="kite-art-notice warn" style="display:none;margin-top:4px;">
          <span id="fs-unsaved-text">You have unsaved Freestyle edits. Replace current draft?</span>
          <div style="display:flex;gap:4px;">
            <button id="fs-btn-unsaved-replace" class="kite-chip xs active" type="button">Replace</button>
            <button id="fs-btn-unsaved-keep" class="kite-chip xs" type="button">Keep Draft</button>
          </div>
        </div>

        <div id="fs-status-notice" class="kite-art-notice info" style="display:none;margin-top:4px;"></div>

        <div class="kite-fs-io-row">
          <div class="kite-fs-name-wrap">
            <input id="fs-look-name" class="kite-input-sm" type="text" value="${escHtml(d.name)}" aria-label="Freestyle look name" placeholder="Look name…" />
          </div>
          <button id="fs-btn-undo" class="kite-chip xs" type="button" disabled title="Undo (Ctrl+Z)">↶ Undo</button>
          <button id="fs-btn-redo" class="kite-chip xs" type="button" disabled title="Redo (Ctrl+Y)">↷ Redo</button>
          <button id="fs-btn-save-look" class="kite-chip xs active" type="button" title="Export portable Freestyle Look JSON (no coordinates/meshes)">Save Look</button>
          <button id="fs-btn-load-look" class="kite-chip xs" type="button" title="Import Freestyle Look JSON">Load Look</button>
          <input id="fs-input-load-look" type="file" accept=".json,.kitefreestyle.json" style="display:none" />
          <button id="fs-btn-wide-toggle" class="kite-chip xs" type="button" title="Toggle wider Freestyle inspector layout" aria-pressed="false">⇔ Wide</button>
        </div>

        <!-- A/B Compare & Search / Filter Row (U51, U53, X04, X07) -->
        <div class="kite-fs-search-row">
          <input id="fs-search-input" class="kite-input-sm" type="search" placeholder="Search 53+ controls (ior, curl, bloom, bounces…)" aria-label="Search Freestyle controls" />
          <button id="fs-filter-pinned" class="kite-chip xs" type="button" aria-pressed="false" title="Show only pinned favorite controls">★ Pinned</button>
          <button id="fs-filter-changed" class="kite-chip xs" type="button" aria-pressed="false" title="Show only modified controls">Changed</button>
          <button id="fs-btn-reset-all" class="kite-chip xs" type="button" title="Reset entire Freestyle workspace to neutral">Reset All</button>
        </div>

        <div class="kite-fs-ab-row">
          <span class="kite-fs-mini-label">A/B Compare</span>
          <button id="fs-btn-ab-save-a" class="kite-chip xs" type="button">Snap A</button>
          <button id="fs-btn-ab-save-b" class="kite-chip xs" type="button">Snap B</button>
          <select id="fs-ab-mode" class="kite-select-sm kite-fs-mini-select" aria-label="A/B Compare Mode">
            <option value="off">Off</option>
            <option value="split">Split Wipe</option>
            <option value="a">View A</option>
            <option value="b">View B</option>
          </select>
          <input id="fs-ab-split-slider" class="kite-range" type="range" min="0.05" max="0.95" step="0.01" value="0.50" style="width:70px;display:none;" aria-label="A/B split divider" />
          <span id="fs-ab-status" class="kite-fs-unit">No snapshots</span>
        </div>
      </div>

      <!-- Main Body: Collapsible Targets Tree + Expert Inspector Tabs -->
      <div class="kite-fs-body" id="fs-workspace-body">
        <!-- Targets & Layers Panel (U01..U06, X01, X02, X05) -->
        <div class="kite-fs-targets-col" id="fs-targets-col">
          <div class="kite-fs-col-head">
            <span class="kite-section-label" style="margin:0;">Targets &amp; Layers (10)</span>
            <div style="display:flex;gap:3px;">
              <button id="fs-btn-copy-layer" class="kite-chip xs" type="button" title="Copy active target style">Copy</button>
              <button id="fs-btn-paste-layer" class="kite-chip xs" type="button" disabled title="Paste copied style to active target">Paste</button>
              <button id="fs-btn-apply-selected" class="kite-chip xs" type="button" title="Apply active target style to all checked targets">Apply Sel</button>
              <button id="fs-btn-reset-layer" class="kite-chip xs" type="button" title="Reset active target layer">Reset</button>
            </div>
          </div>

          <div id="fs-target-list" class="kite-fs-target-list" role="listbox" aria-label="Freestyle Target Layers">
            ${FREESTYLE_TARGET_IDS.map((tid) => {
              const meta = FREESTYLE_TARGET_META[tid];
              const layer = d.targets[tid];
              const active = tid === d.activeTargetId;
              return `
                <div class="kite-fs-target-row ${active ? 'active' : ''}" data-fs-target-row="${escHtml(tid)}" role="option" aria-selected="${active ? 'true' : 'false'}">
                  <input type="checkbox" class="kite-fs-multi-cb" data-fs-multi="${escHtml(tid)}" ${d.selectedTargetIds.includes(tid) ? 'checked' : ''} title="Select target for multi-apply" />
                  <input type="checkbox" class="kite-fs-vis-cb" data-fs-vis="${escHtml(tid)}" ${layer.visible ? 'checked' : ''} title="Toggle ${escHtml(meta.label)} visibility" />
                  <button type="button" class="kite-fs-target-name" data-fs-select-target="${escHtml(tid)}">${escHtml(meta.label)}</button>
                  <span class="kite-fs-row-pills">
                    <button type="button" class="kite-fs-pill ${layer.solo ? 'on' : ''}" data-fs-solo="${escHtml(tid)}" title="Solo this target">S</button>
                    <button type="button" class="kite-fs-pill ${layer.locked ? 'on' : ''}" data-fs-lock="${escHtml(tid)}" title="Lock this target against edits & preset replacement">L</button>
                    <button type="button" class="kite-fs-pill ${layer.bypass ? 'on' : ''}" data-fs-bypass="${escHtml(tid)}" title="Bypass Freestyle shading on this target">B</button>
                    <button type="button" class="kite-fs-pill" data-fs-move-up="${escHtml(tid)}" title="Move layer up">↑</button>
                    <button type="button" class="kite-fs-pill" data-fs-move-down="${escHtml(tid)}" title="Move layer down">↓</button>
                  </span>
                </div>
              `;
            }).join('')}
          </div>

          <!-- X01 Per-Chain Scope Bar -->
          <div id="fs-chain-scope-box" class="kite-fs-scope-box" style="display:none">
            <div class="kite-fs-field-head">
              <span class="kite-section-label" style="margin:0;">Per-Chain Override (X01)</span>
              <button id="fs-btn-clear-chain" class="kite-chip xs" type="button">Clear Chain</button>
            </div>
            <div style="display:flex;gap:4px;margin-top:4px;">
              <select id="fs-chain-id-select" class="kite-select-sm" style="flex:1;"></select>
              <button id="fs-btn-apply-chain" class="kite-chip xs active" type="button">Save Chain Style</button>
            </div>
          </div>

          <!-- X02 Selected Residues Scope Bar -->
          <div id="fs-residue-scope-box" class="kite-fs-scope-box" style="display:none">
            <div class="kite-fs-field-head">
              <span class="kite-section-label" style="margin:0;">Selected Residues Mask (X02)</span>
              <span id="fs-res-scope-count" class="kite-badge">0 selected</span>
            </div>
            <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:4px;">
              <button id="fs-btn-sync-residues" class="kite-chip xs active" type="button">Sync Active Selection</button>
              <label class="kite-check-label" style="font-size:11px;">
                <input id="fs-res-invert" type="checkbox" ${d.residueScope?.mode === 'inverted' ? 'checked' : ''} />
                <span>Invert Mask</span>
              </label>
              <button id="fs-btn-clear-residues" class="kite-chip xs" type="button">Clear</button>
            </div>
          </div>

          <!-- Sub-layer Switches (U06) + Cavity Cutout + Replace Unlocked (X05) -->
          <div class="kite-fs-sublayer-row">
            <label class="kite-check-label" style="font-size:11px;"><input id="fs-sub-mat-on" type="checkbox" ${t.materialEnabled ? 'checked' : ''} /><span>Material</span></label>
            <label class="kite-check-label" style="font-size:11px;"><input id="fs-sub-tex-on" type="checkbox" ${tx.enabled ? 'checked' : ''} /><span>Texture</span></label>
            <label class="kite-check-label" style="font-size:11px;"><input id="fs-sub-fib-on" type="checkbox" ${fb.enabled ? 'checked' : ''} /><span>Fibers/Yarn</span></label>
          </div>
          <div class="kite-fs-sublayer-row" style="margin-top:4px;">
            <label class="kite-check-label" style="font-size:11px;" title="Carve a cutout window around the ligand to expose buried pockets (off by default to match the intact Scientific cavity)">
              <input id="fs-layer-carve-ligand" type="checkbox" ${co.carveLigandCavity ? 'checked' : ''} />
              <span>Expose ligand (carve cavity)</span>
            </label>
          </div>
          <div class="kite-fs-replace-row">
            <select id="fs-replace-preset-select" class="kite-select-sm" aria-label="Preset source for unlocked layers">
              ${ARTISTIC_STYLES.map((s) => `<option value="${escHtml(s.id)}">${escHtml(s.displayName)}</option>`).join('')}
            </select>
            <button id="fs-btn-replace-unlocked" class="kite-chip xs" type="button" title="Apply selected preset ONLY to unlocked target layers (X05)">Replace Unlocked</button>
          </div>
        </div>

        <!-- Right Expert Inspector Tabs (U07..U48) -->
        <div class="kite-fs-inspector-col" id="fs-inspector-col">
          <div class="kite-fs-group-tabs" id="fs-group-tabs" role="tablist" aria-label="Freestyle Parameter Groups">
            <button type="button" class="kite-chip xs active" data-fs-group="material" role="tab" aria-selected="true">Material</button>
            <button type="button" class="kite-chip xs" data-fs-group="texture" role="tab" aria-selected="false">Texture</button>
            <button type="button" class="kite-chip xs" data-fs-group="fiber" role="tab" aria-selected="false">Fibers/Yarn</button>
            <button type="button" class="kite-chip xs" data-fs-group="lighting" role="tab" aria-selected="false">Lighting</button>
            <button type="button" class="kite-chip xs" data-fs-group="camera" role="tab" aria-selected="false">Camera</button>
            <button type="button" class="kite-chip xs" data-fs-group="render" role="tab" aria-selected="false">Render/FX</button>
          </div>

          <div class="kite-fs-group-head">
            <span id="fs-active-target-label" class="kite-badge accent">${escHtml(FREESTYLE_TARGET_META[d.activeTargetId]?.label || 'Protein Surface')}</span>
            <span id="fs-locked-badge" class="kite-badge warn" style="display:none">Locked</span>
            <button id="fs-btn-reset-group" class="kite-chip xs" type="button">Reset Group</button>
          </div>

          <!-- GROUP 1: MATERIAL (U07..U16) -->
          <div class="kite-fs-pane active" data-fs-pane="material">
            <div class="kite-fs-ctrl" data-fs-ctrl="U07" data-fs-tags="u07 material preset gold glass chrome porcelain ice wood crystal moss lava wool felt yarn paper chocolate pearl neon honey beeswax sss jade quartz opal marble obsidian">
              <div class="kite-fs-field-head">
                <label>Material Preset (16 Artistic + 72 Classic Finishes)</label>
                <button type="button" class="kite-fs-pin-btn" data-fs-pin="U07" aria-pressed="false">☆</button>
              </div>
              <div class="kite-fs-mat-presets" id="fs-mat-preset-grid">
                ${FREESTYLE_MATERIAL_PRESET_LIST.map(
                  (p) => `<button type="button" class="kite-chip xs ${p.id === m.presetId ? 'active' : ''}" data-fs-mat-preset="${escHtml(p.id)}">${escHtml(p.label)}</button>`
                ).join('')}
              </div>
              <div class="kite-fs-subbox" style="margin-top:6px;">
                <div class="kite-fs-field-head" style="margin-bottom:4px;">
                  <label for="fs-classic-mat-family">Classic Library (72 Finishes)</label>
                  <select id="fs-classic-mat-family" class="kite-select-sm" style="max-width:170px;">
                    ${MATERIAL_TEXTURE_LIST.map((mf) => {
                      const cnt = (MATERIAL_SUBPRESETS[mf.id] || []).length;
                      return `<option value="${escHtml(mf.id)}" ${mf.id === 'organic-sss' ? 'selected' : ''}>${escHtml(mf.label)} (${cnt})</option>`;
                    }).join('')}
                  </select>
                </div>
                <div class="kite-classic-swatch-grid" id="fs-classic-subpreset-grid">
                  ${(MATERIAL_SUBPRESETS['organic-sss'] || []).map((sp) => {
                    const sw = sp.swatch || sp.color || '#ebd8be';
                    const ac = sp.accent || sw;
                    return `<button type="button" class="kite-classic-swatch-btn ${m.subPresetId === sp.id ? 'active' : ''}" data-fs-classic-mat="organic-sss" data-fs-classic-sub="${escHtml(sp.id)}" title="${escHtml(sp.label)}"><span class="kite-classic-swatch-dot" style="background:linear-gradient(135deg,${escHtml(sw)} 0%,${escHtml(ac)} 100%)"></span><span>${escHtml(sp.shortLabel || sp.label)}</span></button>`;
                  }).join('')}
                </div>
              </div>
            </div>

            <div class="kite-tune-grid" style="margin-top:6px;">
              <div class="kite-field kite-fs-ctrl" data-fs-ctrl="U08" data-fs-tags="u08 albedo color mode cpk chain uniform">
                <label for="fs-mat-colormode">Color Mode</label>
                <select id="fs-mat-colormode" class="kite-select-sm">
                  <option value="uniform">Uniform Albedo</option>
                  <option value="cpk">CPK Elements</option>
                  <option value="chain">By Chain</option>
                  <option value="secondary">Secondary Structure</option>
                  <option value="hydrophobicity">Hydrophobicity</option>
                  <option value="scientific">Scientific Inherit</option>
                </select>
              </div>
              <div class="kite-field kite-fs-ctrl" data-fs-ctrl="U08" data-fs-tags="u08 albedo color swatch">
                <label for="fs-mat-albedo">Albedo Color</label>
                <div style="display:flex;gap:6px;align-items:center;">
                  <input id="fs-mat-albedo" class="kite-color-swatch" type="color" value="${escHtml(m.albedo)}" />
                  <label class="kite-check-label" style="font-size:11px;"><input id="fs-mat-flat" type="checkbox" ${m.flatShading ? 'checked' : ''} /><span>Flat</span></label>
                </div>
              </div>

              ${renderRangeField({ id: 'fs-mat-opacity', ctrlId: 'U09', label: 'Opacity', min: 0.05, max: 1, step: 0.01, value: m.opacity, defaultVal: 1.0, searchTags: 'alpha transparency' })}
              ${renderRangeField({ id: 'fs-mat-roughness', ctrlId: 'U10', label: 'Roughness', min: 0, max: 1, step: 0.01, value: m.roughness, defaultVal: 0.42, searchTags: 'gloss matte' })}
              ${renderRangeField({ id: 'fs-mat-metalness', ctrlId: 'U10', label: 'Metalness', min: 0, max: 1, step: 0.01, value: m.metalness, defaultVal: 0.0, searchTags: 'metal gold chrome' })}
              ${renderRangeField({ id: 'fs-mat-transmission', ctrlId: 'U11', label: 'Transmission', min: 0, max: 1, step: 0.01, value: m.transmission, defaultVal: 0.0, searchTags: 'glass ice refraction' })}
              ${renderRangeField({ id: 'fs-mat-ior', ctrlId: 'U11', label: 'IOR', min: 1.0, max: 2.5, step: 0.01, value: m.ior, defaultVal: 1.48, searchTags: 'index refraction glass diamond' })}
              ${renderRangeField({ id: 'fs-mat-thickness', ctrlId: 'U11', label: 'Thickness (0=Thin)', min: 0, max: 8, step: 0.1, value: m.thickness, defaultVal: 0.0, unit: 'Å', searchTags: 'volume glass thin wall optical depth' })}
              <div class="kite-field kite-fs-ctrl" data-fs-ctrl="U11" data-fs-tags="u11 attenuation color absorption">
                <label for="fs-mat-atten-color">Attenuation Color</label>
                <input id="fs-mat-atten-color" class="kite-color-swatch" type="color" value="${escHtml(m.attenuationColor)}" />
              </div>
              ${renderRangeField({ id: 'fs-mat-atten-dist', ctrlId: 'U11', label: 'Atten. Dist', min: 0.2, max: 20, step: 0.2, value: m.attenuationDistance, defaultVal: 4.5, unit: 'Å', searchTags: 'absorption' })}
              ${renderRangeField({ id: 'fs-mat-clearcoat', ctrlId: 'U12', label: 'Clearcoat', min: 0, max: 1, step: 0.02, value: m.clearcoat, defaultVal: 0.0, searchTags: 'glaze lacquer enamel' })}
              ${renderRangeField({ id: 'fs-mat-clearcoat-rough', ctrlId: 'U12', label: 'Coat Rough', min: 0, max: 1, step: 0.02, value: m.clearcoatRoughness, defaultVal: 0.2, searchTags: 'glaze' })}
              ${renderRangeField({ id: 'fs-mat-sheen', ctrlId: 'U13', label: 'Sheen', min: 0, max: 1, step: 0.02, value: m.sheen, defaultVal: 0.0, searchTags: 'velvet wool fabric' })}
              ${renderRangeField({ id: 'fs-mat-sheen-rough', ctrlId: 'U13', label: 'Sheen Rough', min: 0, max: 1, step: 0.02, value: m.sheenRoughness, defaultVal: 0.6, searchTags: 'velvet' })}
              <div class="kite-field kite-fs-ctrl" data-fs-ctrl="U13" data-fs-tags="u13 sheen color">
                <label for="fs-mat-sheen-color">Sheen Color</label>
                <input id="fs-mat-sheen-color" class="kite-color-swatch" type="color" value="${escHtml(m.sheenColor)}" />
              </div>
              ${renderRangeField({ id: 'fs-mat-aniso', ctrlId: 'U14', label: 'Anisotropy', min: 0, max: 1, step: 0.02, value: m.anisotropy, defaultVal: 0.0, searchTags: 'brushed metal silk' })}
              ${renderRangeField({ id: 'fs-mat-aniso-rot', ctrlId: 'U14', label: 'Aniso Rot', min: 0, max: 360, step: 5, value: m.anisotropyRotationDeg, defaultVal: 0, unit: '°', searchTags: 'anisotropy direction' })}
              ${renderRangeField({ id: 'fs-mat-irid', ctrlId: 'U15', label: 'Iridescence', min: 0, max: 1, step: 0.02, value: m.iridescence, defaultVal: 0.0, searchTags: 'soap bubble pearl rainbow' })}
              ${renderRangeField({ id: 'fs-mat-irid-ior', ctrlId: 'U15', label: 'Irid IOR', min: 1.0, max: 2.4, step: 0.02, value: m.iridescenceIor, defaultVal: 1.42, searchTags: 'thin film' })}
              ${renderRangeField({ id: 'fs-mat-irid-nm', ctrlId: 'U15', label: 'Film Thick', min: 100, max: 900, step: 10, value: m.iridescenceThicknessNm, defaultVal: 400, unit: 'nm', searchTags: 'interference' })}
              <div class="kite-field kite-fs-ctrl" data-fs-ctrl="U16" data-fs-tags="u16 emissive neon glow color">
                <label for="fs-mat-emissive-color">Emissive Color</label>
                <input id="fs-mat-emissive-color" class="kite-color-swatch" type="color" value="${escHtml(m.emissiveColor)}" />
              </div>
              ${renderRangeField({ id: 'fs-mat-emissive-int', ctrlId: 'U16', label: 'Emissive Int', min: 0, max: 4, step: 0.05, value: m.emissiveIntensity, defaultVal: 0.0, searchTags: 'glow neon plasma' })}
              ${renderRangeField({ id: 'fs-mat-sss', ctrlId: 'U16', label: 'SSS Strength', min: 0, max: 1, step: 0.02, value: m.sssStrength, defaultVal: 0.0, searchTags: 'subsurface scatter wax jade' })}
              <div class="kite-field kite-fs-ctrl" data-fs-ctrl="U16" data-fs-tags="u16 sss scatter color">
                <label for="fs-mat-sss-color">SSS Color</label>
                <input id="fs-mat-sss-color" class="kite-color-swatch" type="color" value="${escHtml(m.sssColor)}" />
              </div>
              ${renderRangeField({ id: 'fs-mat-sss-rad', ctrlId: 'U16', label: 'SSS Radius', min: 0.1, max: 5, step: 0.1, value: m.sssRadius, defaultVal: 1.2, unit: 'Å', searchTags: 'subsurface' })}
              ${renderRangeField({ id: 'fs-mat-normal-str', ctrlId: 'U16', label: 'Normal/Bump', min: 0, max: 2, step: 0.05, value: m.normalStrength, defaultVal: 0.45, searchTags: 'bump micro detail' })}
            </div>
          </div>

          <!-- GROUP 2: TEXTURE & PROCEDURAL EFFECTS (U17..U21) -->
          <div class="kite-fs-pane" data-fs-pane="texture" style="display:none">
            <div class="kite-tune-grid">
              <div class="kite-field span-2 kite-fs-ctrl" data-fs-ctrl="U17" data-fs-tags="u17 procedural texture noise voronoi wood velvet grain lava moss">
                <div class="kite-fs-field-head">
                  <label class="kite-check-label"><input id="fs-tex-enabled" type="checkbox" ${tx.enabled ? 'checked' : ''} /><span>Enable Procedural Texture</span></label>
                  <button type="button" class="kite-fs-pin-btn" data-fs-pin="U17" aria-pressed="false">☆</button>
                </div>
                <select id="fs-tex-kind" class="kite-select-sm" style="margin-top:4px;">
                  ${FREESTYLE_TEXTURE_KINDS.map((k) => `<option value="${escHtml(k.id)}">${escHtml(k.label)}</option>`).join('')}
                </select>
              </div>
              ${renderRangeField({ id: 'fs-tex-scale', ctrlId: 'U18', label: 'Scale', min: 0.1, max: 12, step: 0.1, value: tx.scale, defaultVal: 2.2, searchTags: 'frequency tiling' })}
              ${renderRangeField({ id: 'fs-tex-rot', ctrlId: 'U18', label: 'Rotation', min: 0, max: 360, step: 5, value: tx.rotationDeg, defaultVal: 0, unit: '°', searchTags: 'angle' })}
              ${renderRangeField({ id: 'fs-tex-offx', ctrlId: 'U18', label: 'Offset X', min: -5, max: 5, step: 0.1, value: tx.offsetX, defaultVal: 0, searchTags: 'shift' })}
              ${renderRangeField({ id: 'fs-tex-offy', ctrlId: 'U18', label: 'Offset Y', min: -5, max: 5, step: 0.1, value: tx.offsetY, defaultVal: 0, searchTags: 'shift' })}
              <div class="kite-field kite-fs-ctrl" data-fs-ctrl="U19" data-fs-tags="u19 seed random deterministic">
                <label for="fs-tex-seed">Texture Seed</label>
                <div class="kite-fs-seed-row">
                  <input id="fs-tex-seed" class="kite-input-sm" type="number" min="0" max="999999" value="${tx.seed}" />
                  <button id="fs-btn-tex-seed-rand" class="kite-chip xs" type="button">🎲</button>
                </div>
              </div>
              <div class="kite-field kite-fs-ctrl" data-fs-ctrl="U19" data-fs-tags="u19 object space lock">
                <label>Coordinate Space</label>
                <label class="kite-check-label" style="margin-top:4px;"><input id="fs-tex-objspace" type="checkbox" ${tx.objectSpace ? 'checked' : ''} /><span>Object-Space Lock</span></label>
              </div>
              ${renderRangeField({ id: 'fs-tex-strength', ctrlId: 'U20', label: 'Strength', min: 0, max: 2, step: 0.05, value: tx.strength, defaultVal: 0.65, searchTags: 'intensity contrast' })}
              <div class="kite-field kite-fs-ctrl" data-fs-ctrl="U20" data-fs-tags="u20 blend mode multiply mix add overlay">
                <label for="fs-tex-blend">Blend Mode</label>
                <select id="fs-tex-blend" class="kite-select-sm">
                  <option value="mix">Mix</option>
                  <option value="multiply">Multiply</option>
                  <option value="add">Add</option>
                  <option value="overlay">Overlay</option>
                </select>
              </div>
              <div class="kite-field span-2 kite-fs-ctrl" data-fs-ctrl="U20" data-fs-tags="u20 color ramp gradient">
                <label>3-Stop Color Ramp (A / B / C)</label>
                <div style="display:flex;gap:8px;align-items:center;margin-top:3px;">
                  <input id="fs-tex-col-a" class="kite-color-swatch" type="color" value="${escHtml(tx.colorA)}" title="Ramp Low (A)" />
                  <input id="fs-tex-col-b" class="kite-color-swatch" type="color" value="${escHtml(tx.colorB)}" title="Ramp Mid (B)" />
                  <input id="fs-tex-col-c" class="kite-color-swatch" type="color" value="${escHtml(tx.colorC)}" title="Ramp High (C)" />
                </div>
              </div>
              <div class="kite-field kite-fs-ctrl" data-fs-ctrl="U21" data-fs-tags="u21 mask pocket ao curvature">
                <label for="fs-tex-mask">Mask Mode</label>
                <select id="fs-tex-mask" class="kite-select-sm">
                  <option value="all">Full Surface</option>
                  <option value="pocket-outside">Outside Pocket</option>
                  <option value="crevice-ao">Crevice / AO</option>
                  <option value="curvature">Curvature / Rim</option>
                </select>
              </div>
              ${renderRangeField({ id: 'fs-tex-mask-thr', ctrlId: 'U21', label: 'Mask Thr', min: 0, max: 1, step: 0.05, value: tx.maskThreshold, defaultVal: 0.45, searchTags: 'mask cutoff' })}
              ${renderRangeField({ id: 'fs-tex-scratch', ctrlId: 'U21', label: 'Micro-Scratches', min: 0, max: 1, step: 0.05, value: tx.scratchIntensity, defaultVal: 0.0, span2: true, searchTags: 'wear imperfections' })}
            </div>
          </div>

          <!-- GROUP 3: 3D FIBERS, FUR, FELT & YARN (U22..U31) -->
          <div class="kite-fs-pane" data-fs-pane="fiber" style="display:none">
            <div class="kite-tune-grid">
              <div class="kite-field span-2 kite-fs-ctrl" data-fs-ctrl="U22" data-fs-tags="u22 fiber kind fur felt yarn plush moss crystal frost">
                <div class="kite-fs-field-head">
                  <label class="kite-check-label"><input id="fs-fib-enabled" type="checkbox" ${fb.enabled ? 'checked' : ''} /><span>Enable 3D Fibers / Yarn / Protrusions</span></label>
                  <button type="button" class="kite-fs-pin-btn" data-fs-pin="U22" aria-pressed="false">☆</button>
                </div>
                <select id="fs-fib-kind" class="kite-select-sm" style="margin-top:4px;">
                  ${FREESTYLE_FIBER_KINDS.map((k) => `<option value="${escHtml(k.id)}">${escHtml(k.label)}</option>`).join('')}
                </select>
              </div>
              ${renderRangeField({ id: 'fs-fib-length', ctrlId: 'U22', label: 'Length', min: 0.05, max: 2.5, step: 0.05, value: fb.length, defaultVal: 0.68, unit: 'Å', searchTags: 'hair wool strand length' })}
              ${renderRangeField({ id: 'fs-fib-density', ctrlId: 'U23', label: 'Density', min: 0, max: 1.5, step: 0.05, value: fb.density, defaultVal: 0.9, unit: '×', searchTags: 'count strands zero' })}
              ${renderRangeField({ id: 'fs-fib-thickness', ctrlId: 'U24', label: 'Thickness', min: 0.015, max: 0.22, step: 0.005, value: fb.thickness, defaultVal: 0.068, unit: 'Å', searchTags: 'width radius' })}
              ${renderRangeField({ id: 'fs-fib-segments', ctrlId: 'U25', label: 'Segments', min: 2, max: 12, step: 1, value: fb.segments, defaultVal: 5, searchTags: 'smooth curve silhouette' })}
              ${renderRangeField({ id: 'fs-fib-bend', ctrlId: 'U26', label: 'Bend', min: 0, max: 1, step: 0.05, value: fb.bend, defaultVal: 0.45, searchTags: 'droop curve' })}
              ${renderRangeField({ id: 'fs-fib-curl', ctrlId: 'U26', label: 'Curl', min: 0, max: 1, step: 0.05, value: fb.curl, defaultVal: 0.44, searchTags: 'crimp wool wave' })}
              ${renderRangeField({ id: 'fs-fib-clumping', ctrlId: 'U27', label: 'Clumping', min: 0, max: 1, step: 0.05, value: fb.clumping, defaultVal: 0.48, searchTags: 'tufts gather' })}
              ${renderRangeField({ id: 'fs-fib-fuzziness', ctrlId: 'U27', label: 'Fuzziness', min: 0, max: 1, step: 0.05, value: fb.fuzziness, defaultVal: 0.36, searchTags: 'stray frizz halo' })}
              ${renderRangeField({ id: 'fs-fib-random', ctrlId: 'U28', label: 'Randomness', min: 0, max: 1, step: 0.05, value: fb.randomness, defaultVal: 0.35, searchTags: 'jitter chaos' })}
              ${renderRangeField({ id: 'fs-fib-align', ctrlId: 'U28', label: 'Surface Align', min: 0, max: 1, step: 0.05, value: fb.surfaceAlign, defaultVal: 0.22, searchTags: 'normal tangent comb' })}
              ${renderRangeField({ id: 'fs-fib-clearance', ctrlId: 'U24', label: 'Pocket Clear', min: 0, max: 8, step: 0.25, value: fb.pocketClearance, defaultVal: 4.5, unit: 'Å', searchTags: 'cavity opening' })}
              <div class="kite-field kite-fs-ctrl" data-fs-ctrl="U27" data-fs-tags="u27 fiber seed random deterministic">
                <label for="fs-fib-seed">Fiber Seed</label>
                <div class="kite-fs-seed-row">
                  <input id="fs-fib-seed" class="kite-input-sm" type="number" min="0" max="999999" value="${fb.seed ?? 42}" />
                  <button id="fs-btn-fib-seed-rand" class="kite-chip xs" type="button" title="Randomize fiber seed">🎲</button>
                </div>
              </div>
              <div class="kite-field kite-fs-ctrl" data-fs-ctrl="U29" data-fs-tags="u29 root tip color gradient">
                <label>Root / Tip Color</label>
                <div style="display:flex;gap:6px;align-items:center;margin-top:3px;">
                  <input id="fs-fib-root-col" class="kite-color-swatch" type="color" value="${escHtml(fb.rootColor)}" title="Fiber Root Color" />
                  <input id="fs-fib-tip-col" class="kite-color-swatch" type="color" value="${escHtml(fb.tipColor)}" title="Fiber Tip Color" />
                </div>
              </div>

              <!-- Yarn Bond Controls (U30) -->
              <div id="fs-yarn-subbox" class="kite-field span-2 kite-fs-subbox kite-fs-ctrl" data-fs-ctrl="U30" data-fs-tags="u30 yarn strands twist braided cpk blend bond">
                <div class="kite-fs-field-head">
                  <span class="kite-section-label" style="margin:0;">Yarn &amp; Bond Braiding (U30)</span>
                  <label class="kite-check-label" style="font-size:11px;"><input id="fs-yarn-braided" type="checkbox" ${fb.yarnBraided ? 'checked' : ''} /><span>Braided</span></label>
                </div>
                <div id="fs-yarn-target-note" class="kite-fs-note" style="display:none;margin-top:3px;color:#b45309;">Braided Yarn applies only to the Ligand Bonds target; select Ligand Bonds to edit yarn braiding.</div>
                <div class="kite-tune-grid" style="margin-top:6px;">
                  ${renderRangeField({ id: 'fs-yarn-strands', ctrlId: 'U30', label: 'Strands', min: 1, max: 12, step: 1, value: fb.yarnStrands, defaultVal: 3 })}
                  ${renderRangeField({ id: 'fs-yarn-twist', ctrlId: 'U30', label: 'Twist', min: 0, max: 4, step: 0.1, value: fb.yarnTwist, defaultVal: 2.0, unit: '/Å' })}
                  <div class="kite-field">
                    <label for="fs-yarn-dir">Twist Direction</label>
                    <select id="fs-yarn-dir" class="kite-select-sm">
                      <option value="1">Clockwise (+)</option>
                      <option value="-1">Counter-CW (-)</option>
                    </select>
                  </div>
                  ${renderRangeField({ id: 'fs-yarn-cpk', ctrlId: 'U30', label: 'CPK Blend', min: 0, max: 1, step: 0.05, value: fb.cpkBlend, defaultVal: 0.0 })}
                </div>
              </div>

              <!-- Wind Animation (U31) -->
              <div class="kite-field span-2 kite-fs-subbox kite-fs-ctrl" data-fs-ctrl="U31" data-fs-tags="u31 wind animation phase speed direction">
                <div class="kite-fs-field-head">
                  <label class="kite-check-label"><input id="fs-wind-enabled" type="checkbox" ${fb.wind?.enabled ? 'checked' : ''} /><span>Wind Animation (U31)</span></label>
                  <button id="fs-btn-wind-preview" class="kite-chip xs" type="button">Preview</button>
                </div>
                <div class="kite-tune-grid" style="margin-top:6px;">
                  ${renderRangeField({ id: 'fs-wind-strength', ctrlId: 'U31', label: 'Strength', min: 0, max: 1, step: 0.05, value: fb.wind?.strength ?? 0.35, defaultVal: 0.35 })}
                  ${renderRangeField({ id: 'fs-wind-speed', ctrlId: 'U31', label: 'Speed', min: 0.2, max: 3, step: 0.1, value: fb.wind?.speed ?? 1.0, defaultVal: 1.0, unit: 'Hz' })}
                  ${renderRangeField({ id: 'fs-wind-dir', ctrlId: 'U31', label: 'Direction', min: 0, max: 360, step: 5, value: fb.wind?.directionDeg ?? 35, defaultVal: 35, unit: '°' })}
                  ${renderRangeField({ id: 'fs-wind-phase', ctrlId: 'U31', label: 'Phase', min: 0, max: 10, step: 0.05, value: fb.wind?.phaseSec ?? 0, defaultVal: 0, unit: 's' })}
                </div>
              </div>
            </div>
          </div>

          <!-- GROUP 4: LIGHTING & ENVIRONMENT (U32..U36) -->
          <div class="kite-fs-pane" data-fs-pane="lighting" style="display:none">
            <div class="kite-fs-subbox kite-fs-ctrl" data-fs-ctrl="U32" data-fs-tags="u32 key fill rim accent light kelvin intensity azimuth elevation">
              <div class="kite-fs-field-head">
                <span class="kite-section-label" style="margin:0;">Studio Lights (${lt.lights.length})</span>
                <div style="display:flex;gap:4px;">
                  <button id="fs-btn-add-light" class="kite-chip xs" type="button">+ Accent</button>
                  <button id="fs-btn-del-light" class="kite-chip xs" type="button">Remove</button>
                </div>
              </div>
              <div id="fs-light-tabs" class="kite-chip-row compact" style="margin:6px 0;"></div>
              <div class="kite-tune-grid">
                <label class="kite-check-label"><input id="fs-light-enabled" type="checkbox" ${l0.enabled ? 'checked' : ''} /><span>Light Active</span></label>
                <div style="display:flex;gap:6px;align-items:center;">
                  <input id="fs-light-color" class="kite-color-swatch" type="color" value="${escHtml(l0.color)}" />
                  <label class="kite-check-label" style="font-size:11px;"><input id="fs-light-use-kelvin" type="checkbox" ${l0.useKelvin ? 'checked' : ''} /><span>Kelvin</span></label>
                </div>
                ${renderRangeField({ id: 'fs-light-kelvin', ctrlId: 'U32', label: 'Temp (K)', min: 1800, max: 12000, step: 100, value: l0.kelvin, defaultVal: 5800, unit: 'K' })}
                ${renderRangeField({ id: 'fs-light-intensity', ctrlId: 'U32', label: 'Intensity', min: 0, max: 6, step: 0.1, value: l0.intensity, defaultVal: 1.85 })}
                ${renderRangeField({ id: 'fs-light-size', ctrlId: 'U32', label: 'Size', min: 0.2, max: 3, step: 0.05, value: l0.size, defaultVal: 1.15 })}
                ${renderRangeField({ id: 'fs-light-dist', ctrlId: 'U32', label: 'Distance', min: 0.5, max: 2.5, step: 0.05, value: l0.distance, defaultVal: 1.0 })}
                ${renderRangeField({ id: 'fs-light-az', ctrlId: 'U32', label: 'Azimuth', min: -180, max: 180, step: 2, value: l0.azimuthDeg, defaultVal: -36, unit: '°' })}
                ${renderRangeField({ id: 'fs-light-el', ctrlId: 'U32', label: 'Elevation', min: -75, max: 85, step: 2, value: l0.elevationDeg, defaultVal: 42, unit: '°' })}
              </div>
            </div>

            <div class="kite-tune-grid" style="margin-top:6px;">
              <label class="kite-check-label kite-fs-ctrl" data-fs-ctrl="U33" data-fs-tags="u33 lock camera world lights"><input id="fs-light-lock-cam" type="checkbox" ${lt.lockToCamera ? 'checked' : ''} /><span>Lock Lights to Camera</span></label>
              <label class="kite-check-label kite-fs-ctrl" data-fs-ctrl="U34" data-fs-tags="u34 cast shadows"><input id="fs-light-shadows" type="checkbox" ${lt.castShadows ? 'checked' : ''} /><span>Cast Shadows</span></label>
              ${renderRangeField({ id: 'fs-light-shadow-str', ctrlId: 'U34', label: 'Shadow Str', min: 0, max: 1, step: 0.02, value: lt.shadowStrength, defaultVal: 0.54 })}
              ${renderRangeField({ id: 'fs-light-shadow-soft', ctrlId: 'U34', label: 'Shadow Soft', min: 0.2, max: 3, step: 0.05, value: lt.shadowSoftness, defaultVal: 1.0 })}
              ${renderRangeField({ id: 'fs-light-ao', ctrlId: 'U34', label: 'Ambient Occ', min: 0, max: 1, step: 0.02, value: lt.ambientOcclusion, defaultVal: 0.68, span2: true })}

              <!-- HDRI (U35) -->
              <div class="kite-field span-2 kite-fs-subbox kite-fs-ctrl" data-fs-ctrl="U35" data-fs-tags="u35 hdri environment rotation intensity hdr upload">
                <div class="kite-fs-field-head">
                  <span class="kite-section-label" style="margin:0;">HDRI Environment (U35)</span>
                  <label class="kite-check-label" style="font-size:11px;"><input id="fs-hdri-visible" type="checkbox" ${lt.hdriVisible ? 'checked' : ''} /><span>Show BG</span></label>
                </div>
                <div style="display:flex;gap:4px;margin-top:4px;min-width:0;max-width:100%;">
                  <select id="fs-hdri-preset" class="kite-select-sm" style="flex:1;min-width:0;">
                    ${FREESTYLE_HDRI_PRESETS.map((h) => `<option value="${escHtml(h.id)}">${escHtml(h.label)}</option>`).join('')}
                  </select>
                  <button id="fs-btn-load-hdri" class="kite-chip xs" type="button" title="Load local Radiance .hdr or equirectangular image">Load .hdr…</button>
                  <input id="fs-input-load-hdri" type="file" accept=".hdr,.png,.jpg,.jpeg,.webp" style="display:none" />
                </div>
                <div id="fs-hdri-custom-label" class="kite-fs-note" style="margin-top:3px;">${lt.hdriCustomName ? `Custom: ${escHtml(lt.hdriCustomName)}` : 'Built-in procedural studio HDRI'}</div>
                <div class="kite-tune-grid" style="margin-top:6px;">
                  ${renderRangeField({ id: 'fs-hdri-rot', ctrlId: 'U35', label: 'HDRI Rot', min: 0, max: 360, step: 5, value: lt.hdriRotationDeg, defaultVal: 0, unit: '°' })}
                  ${renderRangeField({ id: 'fs-hdri-int', ctrlId: 'U35', label: 'HDRI Int', min: 0, max: 3, step: 0.05, value: lt.hdriIntensity, defaultVal: 0.78 })}
                </div>
              </div>

              <!-- Background (U36) -->
              <div class="kite-field span-2 kite-fs-subbox kite-fs-ctrl" data-fs-ctrl="U36" data-fs-tags="u36 background solid gradient transparent hdri">
                <span class="kite-section-label" style="margin:0 0 4px 0;display:block;">Background (U36)</span>
                <div class="kite-tune-grid">
                  <div class="kite-field">
                    <label for="fs-bg-mode">Mode</label>
                    <select id="fs-bg-mode" class="kite-select-sm">
                      <option value="solid">Solid Color</option>
                      <option value="gradient">2-Stop Gradient</option>
                      <option value="transparent">Transparent Alpha</option>
                      <option value="hdri">HDRI Environment</option>
                    </select>
                  </div>
                  <div class="kite-field">
                    <label>Colors (Solid / Top / Bot)</label>
                    <div style="display:flex;gap:6px;align-items:center;margin-top:2px;">
                      <input id="fs-bg-solid" class="kite-color-swatch" type="color" value="${escHtml(lt.backgroundColor)}" title="Solid Color" />
                      <input id="fs-bg-grad-top" class="kite-color-swatch" type="color" value="${escHtml(lt.backgroundGradientTop)}" title="Gradient Top" />
                      <input id="fs-bg-grad-bot" class="kite-color-swatch" type="color" value="${escHtml(lt.backgroundGradientBottom)}" title="Gradient Bottom" />
                    </div>
                  </div>
                  ${renderRangeField({ id: 'fs-bg-grad-angle', ctrlId: 'U36', label: 'Grad Angle', min: 0, max: 360, step: 5, value: lt.backgroundGradientAngleDeg, defaultVal: 180, unit: '°', span2: true })}
                </div>
              </div>
            </div>
          </div>

          <!-- GROUP 5: CAMERA & OPTICS (U37..U41, X03) -->
          <div class="kite-fs-pane" data-fs-pane="camera" style="display:none">
            <div class="kite-chip-row compact" style="margin-bottom:6px;">
              <button id="fs-cam-full" class="kite-chip xs" type="button">Full View</button>
              <button id="fs-cam-pocket" class="kite-chip xs" type="button">Pocket View</button>
              <button id="fs-cam-reveal" class="kite-chip xs active" type="button" title="Find unobstructed open cavity direction (AR-03)">Reveal Pocket</button>
              <button id="fs-cam-restore" class="kite-chip xs" type="button" title="Restore camera before Reveal Pocket">Restore View</button>
              <button id="fs-cam-level" class="kite-chip xs" type="button">Level</button>
            </div>
            <div class="kite-tune-grid">
              <div class="kite-field kite-fs-ctrl" data-fs-ctrl="U37" data-fs-tags="u37 projection perspective orthographic">
                <label for="fs-cam-proj">Projection</label>
                <select id="fs-cam-proj" class="kite-select-sm">
                  <option value="perspective">Perspective</option>
                  <option value="orthographic">Orthographic</option>
                </select>
              </div>
              <div class="kite-field kite-fs-ctrl" data-fs-ctrl="U39" data-fs-tags="u39 composition guides thirds golden">
                <label for="fs-cam-guides">Composition Guides</label>
                <select id="fs-cam-guides" class="kite-select-sm">
                  ${FREESTYLE_COMPOSITION_GUIDES.map((g) => `<option value="${escHtml(g.id)}">${escHtml(g.label)}</option>`).join('')}
                </select>
              </div>
              ${renderRangeField({ id: 'fs-cam-fov', ctrlId: 'U37', label: 'FOV', min: 10, max: 120, step: 1, value: co.fovDeg, defaultVal: 36, unit: '°' })}
              ${renderRangeField({ id: 'fs-cam-ortho', ctrlId: 'U37', label: 'Ortho Scale', min: 6, max: 240, step: 1, value: co.orthoScale, defaultVal: 42, unit: 'Å' })}
              ${renderRangeField({ id: 'fs-cam-roll', ctrlId: 'U39', label: 'Camera Roll', min: -180, max: 180, step: 1, value: co.rollDeg, defaultVal: 0, unit: '°' })}
              <label class="kite-check-label kite-fs-ctrl" data-fs-ctrl="U39" data-fs-tags="u39 lock camera"><input id="fs-cam-lock" type="checkbox" ${co.cameraLocked ? 'checked' : ''} /><span>Lock Camera Orbit</span></label>
              <label class="kite-check-label kite-fs-ctrl span-2" data-fs-ctrl="U39" data-fs-tags="u39 expose ligand carve cavity cutout pocket window" title="Carve a cutout window around the ligand to expose buried binding pockets (off by default to match the intact Scientific cavity)"><input id="fs-cam-carve-ligand" type="checkbox" ${co.carveLigandCavity ? 'checked' : ''} /><span>Expose ligand (carve cavity cutout)</span></label>

              <!-- DoF & Click-to-Focus (U38) -->
              <div class="kite-field span-2 kite-fs-subbox kite-fs-ctrl" data-fs-ctrl="U38" data-fs-tags="u38 depth of field dof fstop focus click picker">
                <div class="kite-fs-field-head">
                  <label class="kite-check-label"><input id="fs-dof-enabled" type="checkbox" ${co.dofEnabled ? 'checked' : ''} /><span>Optical Depth of Field (U38)</span></label>
                  <div style="display:flex;gap:4px;">
                    <button id="fs-btn-click-focus" class="kite-chip xs" type="button" aria-pressed="false" title="Click anywhere on the 3D render to set focus plane">◎ Click-to-Focus</button>
                    <button id="fs-btn-auto-focus" class="kite-chip xs" type="button" title="Reset focus to orbit target">Auto</button>
                  </div>
                </div>
                <div class="kite-tune-grid" style="margin-top:6px;">
                  ${renderRangeField({ id: 'fs-dof-fstop', ctrlId: 'U38', label: 'f-Stop', min: 0.7, max: 22, step: 0.1, value: co.dofFStop, defaultVal: 5.6 })}
                  ${renderRangeField({ id: 'fs-dof-offset', ctrlId: 'U38', label: 'Focus Offset', min: -60, max: 60, step: 0.5, value: co.focusOffset, defaultVal: 0, unit: 'Å' })}
                </div>
                <div id="fs-focus-dist-readout" class="kite-fs-note" style="margin-top:3px;">${co.focusDistance != null ? `Pinned focus: ${Number(co.focusDistance).toFixed(2)} Å` : 'Focus: Auto (orbit target + offset)'}</div>
              </div>

              <!-- Slab & Slice (U40) -->
              <div class="kite-field span-2 kite-fs-subbox kite-fs-ctrl" data-fs-ctrl="U40" data-fs-tags="u40 clipping slab near far cross section slice">
                <div class="kite-fs-field-head">
                  <label class="kite-check-label"><input id="fs-slab-enabled" type="checkbox" ${co.slabEnabled ? 'checked' : ''} /><span>Near/Far Slab &amp; Slice (U40)</span></label>
                </div>
                <div class="kite-tune-grid" style="margin-top:6px;">
                  ${renderRangeField({ id: 'fs-slab-near', ctrlId: 'U40', label: 'Near', min: -120, max: 120, step: 0.5, value: co.slabNearOffset, defaultVal: -24, unit: 'Å' })}
                  ${renderRangeField({ id: 'fs-slab-far', ctrlId: 'U40', label: 'Far', min: -120, max: 120, step: 0.5, value: co.slabFarOffset, defaultVal: 24, unit: 'Å' })}
                  <div class="kite-field span-2">
                    <label for="fs-slice-mode">Cross-Section Slice</label>
                    <select id="fs-slice-mode" class="kite-select-sm">
                      ${SLICE_MODE_OPTIONS.map((o) => `<option value="${escHtml(o.id)}">${escHtml(o.label)}</option>`).join('')}
                    </select>
                  </div>
                  ${renderRangeField({ id: 'fs-slice-offset', ctrlId: 'U40', label: 'Slice Off', min: -50, max: 50, step: 0.5, value: co.sliceOffset, defaultVal: 0, unit: 'Å' })}
                  ${renderRangeField({ id: 'fs-slice-thick', ctrlId: 'U40', label: 'Thickness', min: 2, max: 60, step: 0.5, value: co.sliceThickness, defaultVal: 12, unit: 'Å' })}
                  <label class="kite-check-label" style="font-size:11px;"><input id="fs-slice-invert" type="checkbox" ${co.sliceInvert ? 'checked' : ''} /><span>Invert Cut</span></label>
                  <label class="kite-check-label" style="font-size:11px;"><input id="fs-slice-atoms" type="checkbox" ${co.sliceAffectAtoms ? 'checked' : ''} /><span>Slice Atoms</span></label>
                </div>
              </div>

              <!-- Depth Fog (U41) -->
              <div class="kite-field span-2 kite-fs-subbox kite-fs-ctrl" data-fs-ctrl="U41" data-fs-tags="u41 depth fog front back clear band color">
                <div class="kite-fs-field-head">
                  <label class="kite-check-label"><input id="fs-fog-enabled" type="checkbox" ${co.fogEnabled ? 'checked' : ''} /><span>Depth Fog (U41)</span></label>
                  <input id="fs-fog-color" class="kite-color-swatch" type="color" value="${escHtml(co.fogColor || lt.backgroundColor)}" title="Custom Fog Color" />
                </div>
                <div class="kite-tune-grid" style="margin-top:6px;">
                  ${renderRangeField({ id: 'fs-fog-front', ctrlId: 'U41', label: 'Front Fog', min: 0, max: 1, step: 0.05, value: co.fogFrontIntensity, defaultVal: 0.2 })}
                  ${renderRangeField({ id: 'fs-fog-back', ctrlId: 'U41', label: 'Back Fog', min: 0, max: 1, step: 0.05, value: co.fogBackIntensity, defaultVal: 0.55 })}
                  ${renderRangeField({ id: 'fs-fog-clear', ctrlId: 'U41', label: 'Clear Band', min: 1, max: 40, step: 0.5, value: co.fogClearHalfWidth, defaultVal: 8, unit: 'Å', span2: true })}
                </div>
              </div>

              <!-- Saved Camera Bookmarks (X03) -->
              <div class="kite-field span-2 kite-fs-subbox">
                <div class="kite-fs-field-head">
                  <span class="kite-section-label" style="margin:0;">Camera Bookmarks (X03)</span>
                  <button id="fs-btn-save-cam-bm" class="kite-chip xs" type="button">+ Save View</button>
                </div>
                <div id="fs-cam-bm-list" class="kite-chip-row compact" style="margin-top:4px;"></div>
              </div>
            </div>
          </div>

          <!-- GROUP 6: PATH TRACING, POST-FX & OUTPUT (U42..U48, X04, X06, X08) -->
          <div class="kite-fs-pane" data-fs-pane="render" style="display:none">
            <div class="kite-tune-grid">
              ${renderRangeField({ id: 'fs-pt-samples', ctrlId: 'U42', label: 'Samples', min: 1, max: 4096, step: 1, value: rn.samples, defaultVal: 96, unit: 'spp', searchTags: 'path tracing quality' })}
              ${renderRangeField({ id: 'fs-pt-bounces', ctrlId: 'U42', label: 'Max Bounces', min: 1, max: 16, step: 1, value: rn.maxBounces, defaultVal: 10 })}
              ${renderRangeField({ id: 'fs-pt-trans-bounces', ctrlId: 'U42', label: 'Transp Bounces', min: 1, max: 32, step: 1, value: rn.maxTransparentBounces, defaultVal: 16 })}
              ${renderRangeField({ id: 'fs-pt-sss-bounces', ctrlId: 'U42', label: 'SSS Bounces', min: 0, max: 256, step: 8, value: rn.maxSubsurfaceBounces, defaultVal: 128 })}
              ${renderRangeField({ id: 'fs-pt-clamp', ctrlId: 'U43', label: 'Indirect Clamp', min: 0, max: 32, step: 0.5, value: rn.clampIndirect, defaultVal: 8, searchTags: 'fireflies' })}
              ${renderRangeField({ id: 'fs-pt-glossy', ctrlId: 'U43', label: 'Glossy Filter', min: 0, max: 2, step: 0.05, value: rn.filterGlossyFactor, defaultVal: 0.8 })}
              ${renderRangeField({ id: 'fs-pt-scale', ctrlId: 'U43', label: 'Preview Scale', min: 0.25, max: 1, step: 0.05, value: rn.previewScale, defaultVal: 1.0, searchTags: 'interactive resolution' })}
              ${renderRangeField({ id: 'fs-pt-budget', ctrlId: 'U43', label: 'Frame Budget', min: 8, max: 60, step: 2, value: rn.adaptiveFrameBudgetMs, defaultVal: 18, unit: 'ms', searchTags: 'adaptive x06' })}
              <label class="kite-check-label kite-fs-ctrl" data-fs-ctrl="U43" data-fs-tags="u43 adaptive preview"><input id="fs-pt-adaptive" type="checkbox" ${rn.adaptivePreview ? 'checked' : ''} /><span>Adaptive Preview</span></label>
              <label class="kite-check-label kite-fs-ctrl" data-fs-ctrl="U44" data-fs-tags="u44 intel oidn denoise"><input id="fs-pt-oidn" type="checkbox" ${rn.oidnEnabled ? 'checked' : ''} /><span>Intel OIDN Denoise</span></label>
              <div class="kite-field kite-fs-ctrl" data-fs-ctrl="U44" data-fs-tags="u44 oidn compare before after split">
                <label for="fs-pt-oidn-mode">OIDN Compare</label>
                <select id="fs-pt-oidn-mode" class="kite-select-sm">
                  <option value="after">Denoised (After)</option>
                  <option value="before">Raw Path Trace (Before)</option>
                  <option value="split">Split Compare</option>
                </select>
              </div>
              ${renderRangeField({ id: 'fs-pt-oidn-split', ctrlId: 'U44', label: 'OIDN Split', min: 0.05, max: 0.95, step: 0.05, value: rn.oidnSplitPos, defaultVal: 0.5 })}

              <!-- Post-FX (U45..U47) -->
              <div class="kite-field span-2 kite-fs-subbox">
                <span class="kite-section-label" style="margin:0 0 4px 0;display:block;">Post-FX &amp; Color Grading (U45–U47)</span>
                <div class="kite-tune-grid">
                  <div class="kite-field span-2 kite-fs-ctrl" data-fs-ctrl="U45" data-fs-tags="u45 tone mapping agx aces neutral">
                    <label for="fs-fx-tonemap">Tone Mapping</label>
                    <select id="fs-fx-tonemap" class="kite-select-sm">
                      ${FREESTYLE_TONE_MAPPING_OPTIONS.map((o) => `<option value="${escHtml(o.id)}">${escHtml(o.label)}</option>`).join('')}
                    </select>
                  </div>
                  ${renderRangeField({ id: 'fs-fx-exposure', ctrlId: 'U46', label: 'Exposure', min: -3, max: 3, step: 0.05, value: pf.exposure, defaultVal: 0, unit: 'EV' })}
                  ${renderRangeField({ id: 'fs-fx-wb', ctrlId: 'U46', label: 'White Bal', min: 2500, max: 11000, step: 100, value: pf.whiteBalanceK, defaultVal: 6500, unit: 'K' })}
                  ${renderRangeField({ id: 'fs-fx-contrast', ctrlId: 'U46', label: 'Contrast', min: 0.5, max: 1.6, step: 0.02, value: pf.contrast, defaultVal: 1.0 })}
                  ${renderRangeField({ id: 'fs-fx-saturation', ctrlId: 'U46', label: 'Saturation', min: 0, max: 2, step: 0.02, value: pf.saturation, defaultVal: 1.0 })}
                  <label class="kite-check-label kite-fs-ctrl span-2" data-fs-ctrl="U47" data-fs-tags="u47 bloom glow"><input id="fs-fx-bloom-on" type="checkbox" ${pf.bloomEnabled ? 'checked' : ''} /><span>Enable Bloom</span></label>
                  ${renderRangeField({ id: 'fs-fx-bloom-int', ctrlId: 'U47', label: 'Bloom Int', min: 0, max: 1.5, step: 0.05, value: pf.bloomIntensity, defaultVal: 0.35 })}
                  ${renderRangeField({ id: 'fs-fx-bloom-thr', ctrlId: 'U47', label: 'Bloom Thr', min: 0.3, max: 1.5, step: 0.05, value: pf.bloomThreshold, defaultVal: 0.78 })}
                  ${renderRangeField({ id: 'fs-fx-vignette', ctrlId: 'U47', label: 'Vignette', min: 0, max: 1, step: 0.02, value: pf.vignetteIntensity, defaultVal: 0.0, span2: true })}
                </div>
              </div>

              <!-- Output & Auxiliary Passes (U48, X08) -->
              <div class="kite-field span-2 kite-fs-subbox kite-fs-ctrl" data-fs-ctrl="U48" data-fs-tags="u48 export png resolution dpi labels albedo normal depth x08">
                <span class="kite-section-label" style="margin:0 0 4px 0;display:block;">Output &amp; Aux Passes (U48 · X08)</span>
                <div class="kite-prep-grid">
                  <div class="kite-field"><label for="fs-out-w">Width (px)</label><input id="fs-out-w" class="kite-input-sm" type="number" min="640" max="8192" value="${pf.exportWidth}" /></div>
                  <div class="kite-field"><label for="fs-out-h">Height (px)</label><input id="fs-out-h" class="kite-input-sm" type="number" min="480" max="8192" value="${pf.exportHeight}" /></div>
                  <div class="kite-field"><label for="fs-out-dpi">DPI (pHYs)</label><input id="fs-out-dpi" class="kite-input-sm" type="number" min="72" max="600" value="${pf.exportDpi}" /></div>
                  <label class="kite-check-label" style="align-self:end;"><input id="fs-out-labels" type="checkbox" ${pf.includeLabels ? 'checked' : ''} /><span>Labels</span></label>
                </div>
                <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:6px;">
                  <label class="kite-check-label" style="font-size:11px;"><input id="fs-aux-albedo" type="checkbox" ${pf.exportAuxPasses?.albedo ? 'checked' : ''} /><span>Albedo</span></label>
                  <label class="kite-check-label" style="font-size:11px;"><input id="fs-aux-normal" type="checkbox" ${pf.exportAuxPasses?.normal ? 'checked' : ''} /><span>Normal</span></label>
                  <label class="kite-check-label" style="font-size:11px;"><input id="fs-aux-depth" type="checkbox" ${pf.exportAuxPasses?.depth ? 'checked' : ''} /><span>Depth</span></label>
                  <button id="fs-btn-export-png" class="kite-chip xs active" type="button">Export PNG</button>
                  <button id="fs-btn-export-aux" class="kite-chip xs" type="button">Export Aux</button>
                </div>
              </div>

              <!-- Named Variants (X04) -->
              <div class="kite-field span-2 kite-fs-subbox">
                <span class="kite-section-label" style="margin:0 0 4px 0;display:block;">Named Look Variants (X04)</span>
                <div style="display:flex;gap:4px;">
                  <input id="fs-variant-name" class="kite-input-sm" type="text" placeholder="Variant name…" style="flex:1;" />
                  <button id="fs-btn-save-variant" class="kite-chip xs" type="button">+ Save Variant</button>
                </div>
                <div id="fs-variant-list" class="kite-chip-row compact" style="margin-top:4px;"></div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Bottom Live Telemetry Strip (U53) -->
      <div class="kite-fs-telemetry" id="fs-telemetry-bar">
        <span id="fs-tel-backend">WebGPU</span>
        <span id="fs-tel-samples">0/96 spp</span>
        <span id="fs-tel-strands">0 strands</span>
        <span id="fs-tel-tris">0 tris</span>
        <span id="fs-tel-time">0 ms</span>
      </div>
    </div>
  `;
}

/**
 * Full Freestyle Studio controller with coalesced 100-step Undo/Redo, A/B compare overlay,
 * composition guides overlay, click-to-focus, Shift fine-step, double-click reset,
 * Search/Pin/Changed-Only filters, and portable Look JSON I/O.
 */
export function createStudioFreestylePanelController({
  mount,
  getAppearance,
  getChainIds = () => ['A'],
  getSelectedResidues = () => [],
  getEngineState = () => null,
  captureCanvasDataUrl = () => null,
  captureCameraSnapshot = () => null,
  onApplyCameraSnapshot = null,
  onSwitchSubMode = null,
  onEnterFreestyle = null,
  onCommitDraft = null,
  onLoadCustomHdri = null,
  onToggleClickToFocus = null,
  onSetCameraRoll = null,
  onSetCameraGuides = null,
  onSetAbCompareOverlay = null,
  onFullView = null,
  onPocketView = null,
  onRevealPocket = null,
  onRestoreView = null,
  onLevelCamera = null,
  onExportPng = null,
  onExportAuxPasses = null,
  onStepWindPhase = null,
  onToggleWideInspector = null,
} = {}) {
  const q = (sel) => mount?.querySelector?.(sel) || null;
  const qAll = (sel) => (mount?.querySelectorAll ? [...mount.querySelectorAll(sel)] : []);

  let activeGroup = 'material';
  let activeLightIdx = 0;
  let copiedLayer = null;
  let pendingEntryAction = null;
  let undoStack = [];
  let redoStack = [];
  let dragBeforeSnap = null;
  let activeDragRangeId = null;
  let debounceTimer = null;
  let windPreviewTimer = null;
  let windPreviewRunning = false;
  let windPhase = 0;
  let filterPinnedOnly = false;
  let filterChangedOnly = false;
  let searchQuery = '';
  let abSnapA = null;
  let abSnapB = null;
  let abMode = 'off';
  let abSplitPos = 0.5;
  let clickFocusArmed = false;
  let wideModeActive = false;

  const getDraft = () => {
    const app = getAppearance?.();
    return normalizeFreestyleDraft(app?.artisticProfile?.freestyle);
  };

  const showNotice = (msg, kind = 'info') => {
    const el = q('#fs-status-notice');
    if (!el) return;
    if (!msg) {
      el.style.display = 'none';
      el.textContent = '';
      return;
    }
    el.className = `kite-art-notice ${kind}`;
    el.textContent = msg;
    el.style.display = '';
  };

  const updateUndoRedoButtons = () => {
    const btnU = q('#fs-btn-undo');
    const btnR = q('#fs-btn-redo');
    if (btnU) {
      btnU.disabled = undoStack.length === 0;
      btnU.title = `Undo (${undoStack.length} steps, Ctrl+Z)`;
    }
    if (btnR) {
      btnR.disabled = redoStack.length === 0;
      btnR.title = `Redo (${redoStack.length} steps, Ctrl+Y)`;
    }
  };

  const pushUndo = (beforeDraft) => {
    if (!beforeDraft) return;
    undoStack.push(deepClone(beforeDraft));
    if (undoStack.length > MAX_UNDO_STEPS) undoStack.shift();
    redoStack = [];
    updateUndoRedoButtons();
  };

  const emitDraft = (nextDraft, { recordUndo = true, beforeDraft = null, debounceMs = 0, markDirty = true } = {}) => {
    if (recordUndo) {
      pushUndo(beforeDraft || getDraft());
    }
    const run = () => {
      onCommitDraft?.(normalizeFreestyleDraft(nextDraft), { markDirty });
    };
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    if (debounceMs > 0) {
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        run();
      }, debounceMs);
    } else {
      run();
    }
  };

  const mutateDraft = (fn, opts = {}) => {
    const before = getDraft();
    const next = deepClone(before);
    const activeT = next.targets[next.activeTargetId];
    if (!opts.allowLocked && activeT?.locked && opts.targetScoped) {
      showNotice(`Target "${activeT.label}" is locked. Unlock it to modify its material/texture/fiber.`, 'warn');
      return;
    }
    const res = fn(next);
    if (res === false) return;
    emitDraft(next, { ...opts, beforeDraft: opts.beforeDraft || before });
  };

  const applyFilterVisibility = () => {
    const d = getDraft();
    const pinnedSet = new Set(d.pinnedControls || []);
    const qLower = searchQuery.trim().toLowerCase();
    for (const el of qAll('#studio-freestyle-workspace .kite-fs-ctrl')) {
      const cid = el.dataset.fsCtrl || '';
      const tags = el.dataset.fsTags || '';
      let show = true;
      if (qLower && !tags.includes(qLower)) show = false;
      if (filterPinnedOnly && !pinnedSet.has(cid)) show = false;
      if (filterChangedOnly && el.dataset.fsDefault !== undefined) {
        const range = el.querySelector('input[type="range"]');
        if (range && Math.abs(Number(range.value) - Number(el.dataset.fsDefault)) < 1e-4) {
          show = false;
        }
      }
      el.style.display = show ? '' : 'none';
    }
    // When searching or filtering pinned, show all panes so matches across any group appear cleanly
    const showAllPanes = Boolean(qLower || filterPinnedOnly || filterChangedOnly);
    for (const pane of qAll('#studio-freestyle-workspace [data-fs-pane]')) {
      pane.style.display = showAllPanes || pane.dataset.fsPane === activeGroup ? '' : 'none';
    }
  };

  const syncAbOverlay = () => {
    const sl = q('#fs-ab-split-slider');
    const st = q('#fs-ab-status');
    if (sl) sl.style.display = abMode === 'split' ? '' : 'none';
    if (st) {
      const aTag = abSnapA ? 'A✓' : 'A–';
      const bTag = abSnapB ? 'B✓' : 'B–';
      st.textContent = `${aTag} ${bTag}`;
    }
    onSetAbCompareOverlay?.({
      mode: abMode,
      snapA: abSnapA,
      snapB: abSnapB,
      splitPos: abSplitPos,
    });
  };

  const setNumericAndRange = (id, val, digits = 2) => {
    const r = q(`#${id}`);
    const n = q(`#${id}-num`);
    const num = Number(val);
    if (!Number.isFinite(num)) return;
    if (r && activeDragRangeId !== id) r.value = String(num);
    if (n && activeDragRangeId !== id && (typeof document === 'undefined' || document.activeElement !== n)) {
      n.value = num.toFixed(digits);
    }
  };

  const sync = (appearance, { engineState = null } = {}) => {
    const isArt = appearance?.studioMode === 'artistic';
    const subMode = appearance?.artisticProfile?.subMode === 'freestyle' ? 'freestyle' : 'presets';
    const isFs = isArt && subMode === 'freestyle';

    const btnPresets = q('#btn-art-submode-presets');
    const btnFs = q('#btn-art-submode-freestyle');
    if (btnPresets) {
      btnPresets.classList.toggle('active', !isFs);
      btnPresets.setAttribute('aria-selected', !isFs ? 'true' : 'false');
    }
    if (btnFs) {
      btnFs.classList.toggle('active', isFs);
      btnFs.setAttribute('aria-selected', isFs ? 'true' : 'false');
    }
    const ws = q('#studio-freestyle-workspace');
    if (ws) ws.style.display = isFs ? '' : 'none';

    const presetsBody = q('#studio-art-presets-body');
    if (presetsBody) presetsBody.style.display = isFs ? 'none' : '';

    if (!isFs) {
      if (windPreviewRunning) stopWindPreview();
      onSetCameraGuides?.('none');
      onSetAbCompareOverlay?.({ mode: 'off', snapA: null, snapB: null, splitPos: 0.5 });
      return;
    }

    const d = normalizeFreestyleDraft(appearance?.artisticProfile?.freestyle);
    const t = d.targets[d.activeTargetId] || d.targets.proteinSurface;
    const m = t.material;
    const tx = t.texture;
    const fb = t.fiber;
    const lt = d.lighting;
    if (activeLightIdx >= lt.lights.length) activeLightIdx = 0;
    const curL = lt.lights[activeLightIdx] || lt.lights[0];
    const co = d.cameraOptics;
    const rn = d.render;
    const pf = d.postFx;

    const nameEl = q('#fs-look-name');
    if (nameEl && nameEl.value !== d.name) nameEl.value = d.name;

    const resumeBtn = q('#fs-btn-resume-draft');
    if (resumeBtn) resumeBtn.disabled = !appearance?.artisticProfile?.freestyle;

    // Target rows (F07: sort by dense unique order & reorder DOM children so visual/DOM coords always match)
    const targetListEl = q('#fs-target-list');
    const orderedTids = [...FREESTYLE_TARGET_IDS].sort(
      (a, b) =>
        (Number(d.targets[a]?.order ?? 0) - Number(d.targets[b]?.order ?? 0)) ||
        (FREESTYLE_TARGET_IDS.indexOf(a) - FREESTYLE_TARGET_IDS.indexOf(b))
    );
    orderedTids.forEach((tid, sortedIdx) => {
      const layer = d.targets[tid];
      const row = q(`[data-fs-target-row="${tid}"]`);
      if (!row || !layer) return;
      row.classList.toggle('active', tid === d.activeTargetId);
      row.setAttribute('aria-selected', tid === d.activeTargetId ? 'true' : 'false');
      row.style.order = String(sortedIdx);
      if (targetListEl && row.parentElement === targetListEl) {
        targetListEl.appendChild(row);
      }
      const visCb = row.querySelector(`[data-fs-vis="${tid}"]`);
      if (visCb) visCb.checked = Boolean(layer.visible);
      const mulCb = row.querySelector(`[data-fs-multi="${tid}"]`);
      if (mulCb) mulCb.checked = d.selectedTargetIds.includes(tid);
      row.querySelector(`[data-fs-solo="${tid}"]`)?.classList.toggle('on', Boolean(layer.solo));
      row.querySelector(`[data-fs-lock="${tid}"]`)?.classList.toggle('on', Boolean(layer.locked));
      row.querySelector(`[data-fs-bypass="${tid}"]`)?.classList.toggle('on', Boolean(layer.bypass));
      const upBtn = row.querySelector(`[data-fs-move-up="${tid}"]`);
      if (upBtn) upBtn.disabled = sortedIdx === 0;
      const dnBtn = row.querySelector(`[data-fs-move-down="${tid}"]`);
      if (dnBtn) dnBtn.disabled = sortedIdx === orderedTids.length - 1;
    });

    // Scope boxes (X01 / X02)
    const chainBox = q('#fs-chain-scope-box');
    if (chainBox) {
      chainBox.style.display = d.activeTargetId === 'chain' ? '' : 'none';
      const sel = q('#fs-chain-id-select');
      if (sel) {
        const chains = getChainIds?.() || ['A'];
        const curVal = d.activeChainId || chains[0] || 'A';
        sel.innerHTML = chains
          .map((c) => `<option value="${escHtml(c)}" ${c === curVal ? 'selected' : ''}>Chain ${escHtml(c)}${d.chainOverrides?.[c] ? ' (styled)' : ''}</option>`)
          .join('');
      }
    }
    const resBox = q('#fs-residue-scope-box');
    if (resBox) {
      resBox.style.display = d.activeTargetId === 'selectedResidues' ? '' : 'none';
      const cnt = q('#fs-res-scope-count');
      if (cnt) cnt.textContent = `${(d.residueScope?.keys || []).length} selected`;
      const inv = q('#fs-res-invert');
      if (inv) inv.checked = d.residueScope?.mode === 'inverted';
    }

    const actLbl = q('#fs-active-target-label');
    if (actLbl) actLbl.textContent = FREESTYLE_TARGET_META[d.activeTargetId]?.label || d.activeTargetId;
    const lockBadge = q('#fs-locked-badge');
    if (lockBadge) lockBadge.style.display = t.locked ? '' : 'none';
    const pasteBtn = q('#fs-btn-paste-layer');
    if (pasteBtn) pasteBtn.disabled = !copiedLayer;

    const subMat = q('#fs-sub-mat-on');
    const subTex = q('#fs-sub-tex-on');
    const subFib = q('#fs-sub-fib-on');
    if (subMat) subMat.checked = t.materialEnabled !== false;
    if (subTex) subTex.checked = Boolean(tx.enabled);
    if (subFib) subFib.checked = Boolean(fb.enabled);

    // Material fields
    for (const btn of qAll('[data-fs-mat-preset]')) {
      btn.classList.toggle('active', btn.dataset.fsMatPreset === m.presetId && !m.subPresetId);
    }
    for (const btn of qAll('[data-fs-classic-sub]')) {
      btn.classList.toggle('active', Boolean(m.subPresetId) && btn.dataset.fsClassicSub === m.subPresetId);
    }
    if (q('#fs-mat-colormode')) q('#fs-mat-colormode').value = m.colorMode;
    if (q('#fs-mat-albedo')) q('#fs-mat-albedo').value = m.albedo;
    if (q('#fs-mat-flat')) q('#fs-mat-flat').checked = Boolean(m.flatShading);
    setNumericAndRange('fs-mat-opacity', m.opacity, 2);
    setNumericAndRange('fs-mat-roughness', m.roughness, 2);
    setNumericAndRange('fs-mat-metalness', m.metalness, 2);
    setNumericAndRange('fs-mat-transmission', m.transmission, 2);
    setNumericAndRange('fs-mat-ior', m.ior, 2);
    setNumericAndRange('fs-mat-thickness', m.thickness, 1);
    if (q('#fs-mat-atten-color')) q('#fs-mat-atten-color').value = m.attenuationColor;
    setNumericAndRange('fs-mat-atten-dist', m.attenuationDistance, 1);
    setNumericAndRange('fs-mat-clearcoat', m.clearcoat, 2);
    setNumericAndRange('fs-mat-clearcoat-rough', m.clearcoatRoughness, 2);
    setNumericAndRange('fs-mat-sheen', m.sheen, 2);
    setNumericAndRange('fs-mat-sheen-rough', m.sheenRoughness, 2);
    if (q('#fs-mat-sheen-color')) q('#fs-mat-sheen-color').value = m.sheenColor;
    setNumericAndRange('fs-mat-aniso', m.anisotropy, 2);
    setNumericAndRange('fs-mat-aniso-rot', m.anisotropyRotationDeg, 0);
    setNumericAndRange('fs-mat-irid', m.iridescence, 2);
    setNumericAndRange('fs-mat-irid-ior', m.iridescenceIor, 2);
    setNumericAndRange('fs-mat-irid-nm', m.iridescenceThicknessNm, 0);
    if (q('#fs-mat-emissive-color')) q('#fs-mat-emissive-color').value = m.emissiveColor;
    setNumericAndRange('fs-mat-emissive-int', m.emissiveIntensity, 2);
    setNumericAndRange('fs-mat-sss', m.sssStrength, 2);
    if (q('#fs-mat-sss-color')) q('#fs-mat-sss-color').value = m.sssColor;
    setNumericAndRange('fs-mat-sss-rad', m.sssRadius, 1);
    setNumericAndRange('fs-mat-normal-str', m.normalStrength, 2);

    // Texture fields
    if (q('#fs-tex-enabled')) q('#fs-tex-enabled').checked = Boolean(tx.enabled);
    if (q('#fs-tex-kind')) q('#fs-tex-kind').value = tx.kind;
    setNumericAndRange('fs-tex-scale', tx.scale, 1);
    setNumericAndRange('fs-tex-rot', tx.rotationDeg, 0);
    setNumericAndRange('fs-tex-offx', tx.offsetX, 1);
    setNumericAndRange('fs-tex-offy', tx.offsetY, 1);
    if (q('#fs-tex-seed')) q('#fs-tex-seed').value = String(tx.seed);
    if (q('#fs-tex-objspace')) q('#fs-tex-objspace').checked = Boolean(tx.objectSpace);
    setNumericAndRange('fs-tex-strength', tx.strength, 2);
    if (q('#fs-tex-blend')) q('#fs-tex-blend').value = tx.blendMode;
    if (q('#fs-tex-col-a')) q('#fs-tex-col-a').value = tx.colorA;
    if (q('#fs-tex-col-b')) q('#fs-tex-col-b').value = tx.colorB;
    if (q('#fs-tex-col-c')) q('#fs-tex-col-c').value = tx.colorC;
    if (q('#fs-tex-mask')) q('#fs-tex-mask').value = tx.maskMode;
    setNumericAndRange('fs-tex-mask-thr', tx.maskThreshold, 2);
    setNumericAndRange('fs-tex-scratch', tx.scratchIntensity, 2);

    // Fiber & Yarn fields
    if (q('#fs-fib-enabled')) q('#fs-fib-enabled').checked = Boolean(fb.enabled);
    const fibKindSel = q('#fs-fib-kind');
    if (fibKindSel) {
      fibKindSel.value = fb.kind;
      // U23: Conditionally disable Braided Yarn when active target is not ligandBonds and explain cleanly
      const yarnOpt = fibKindSel.querySelector('option[value="yarn"]');
      const isBondsTarget = d.activeTargetId === 'ligandBonds';
      if (yarnOpt) {
        yarnOpt.disabled = !isBondsTarget;
        yarnOpt.textContent = isBondsTarget ? 'Braided Yarn (Bonds)' : 'Braided Yarn (Ligand Bonds only)';
      }
    }
    const yarnNote = q('#fs-yarn-target-note');
    if (yarnNote) {
      yarnNote.style.display = d.activeTargetId === 'ligandBonds' ? 'none' : '';
    }
    if (q('#fs-fib-seed')) q('#fs-fib-seed').value = String(fb.seed ?? d.seed ?? 42);
    setNumericAndRange('fs-fib-length', fb.length, 2);
    setNumericAndRange('fs-fib-density', fb.density, 2);
    setNumericAndRange('fs-fib-thickness', fb.thickness, 3);
    setNumericAndRange('fs-fib-segments', fb.segments, 0);
    setNumericAndRange('fs-fib-bend', fb.bend, 2);
    setNumericAndRange('fs-fib-curl', fb.curl, 2);
    setNumericAndRange('fs-fib-clumping', fb.clumping, 2);
    setNumericAndRange('fs-fib-fuzziness', fb.fuzziness, 2);
    setNumericAndRange('fs-fib-random', fb.randomness, 2);
    setNumericAndRange('fs-fib-align', fb.surfaceAlign, 2);
    setNumericAndRange('fs-fib-clearance', fb.pocketClearance, 2);
    if (q('#fs-fib-root-col')) q('#fs-fib-root-col').value = fb.rootColor;
    if (q('#fs-fib-tip-col')) q('#fs-fib-tip-col').value = fb.tipColor;
    if (q('#fs-yarn-braided')) q('#fs-yarn-braided').checked = Boolean(fb.yarnBraided);
    setNumericAndRange('fs-yarn-strands', fb.yarnStrands, 0);
    setNumericAndRange('fs-yarn-twist', fb.yarnTwist, 1);
    if (q('#fs-yarn-dir')) q('#fs-yarn-dir').value = String(fb.yarnTwistDir < 0 ? -1 : 1);
    setNumericAndRange('fs-yarn-cpk', fb.cpkBlend, 2);
    if (q('#fs-wind-enabled')) q('#fs-wind-enabled').checked = Boolean(fb.wind?.enabled);
    setNumericAndRange('fs-wind-strength', fb.wind?.strength ?? 0.35, 2);
    setNumericAndRange('fs-wind-speed', fb.wind?.speed ?? 1.0, 1);
    setNumericAndRange('fs-wind-dir', fb.wind?.directionDeg ?? 35, 0);
    setNumericAndRange('fs-wind-phase', fb.wind?.phaseSec ?? 0, 2);

    // Lighting fields
    const lightTabs = q('#fs-light-tabs');
    if (lightTabs) {
      lightTabs.innerHTML = lt.lights
        .map(
          (l, idx) =>
            `<button type="button" class="kite-chip xs ${idx === activeLightIdx ? 'active' : ''}" data-fs-light-idx="${idx}">${escHtml(l.label || l.id)}${l.enabled ? '' : ' (off)'}</button>`
        )
        .join('');
    }
    if (curL) {
      if (q('#fs-light-enabled')) q('#fs-light-enabled').checked = Boolean(curL.enabled);
      if (q('#fs-light-color')) q('#fs-light-color').value = curL.color;
      if (q('#fs-light-use-kelvin')) q('#fs-light-use-kelvin').checked = Boolean(curL.useKelvin);
      setNumericAndRange('fs-light-kelvin', curL.kelvin, 0);
      setNumericAndRange('fs-light-intensity', curL.intensity, 1);
      setNumericAndRange('fs-light-size', curL.size, 2);
      setNumericAndRange('fs-light-dist', curL.distance, 2);
      setNumericAndRange('fs-light-az', curL.azimuthDeg, 0);
      setNumericAndRange('fs-light-el', curL.elevationDeg, 0);
    }
    if (q('#fs-btn-del-light')) q('#fs-btn-del-light').disabled = lt.lights.length <= 1;
    if (q('#fs-btn-add-light')) q('#fs-btn-add-light').disabled = lt.lights.length >= 6;
    if (q('#fs-light-lock-cam')) q('#fs-light-lock-cam').checked = Boolean(lt.lockToCamera);
    if (q('#fs-light-shadows')) q('#fs-light-shadows').checked = Boolean(lt.castShadows);
    setNumericAndRange('fs-light-shadow-str', lt.shadowStrength, 2);
    setNumericAndRange('fs-light-shadow-soft', lt.shadowSoftness, 2);
    setNumericAndRange('fs-light-ao', lt.ambientOcclusion, 2);
    if (q('#fs-hdri-preset')) q('#fs-hdri-preset').value = lt.hdriPreset;
    if (q('#fs-hdri-visible')) q('#fs-hdri-visible').checked = Boolean(lt.hdriVisible);
    if (q('#fs-hdri-custom-label')) {
      q('#fs-hdri-custom-label').textContent = lt.hdriCustomName
        ? `Custom HDRI: ${lt.hdriCustomName}`
        : `Preset HDRI: ${lt.hdriPreset}`;
    }
    setNumericAndRange('fs-hdri-rot', lt.hdriRotationDeg, 0);
    setNumericAndRange('fs-hdri-int', lt.hdriIntensity, 2);
    if (q('#fs-bg-mode')) q('#fs-bg-mode').value = lt.backgroundMode;
    if (q('#fs-bg-solid')) q('#fs-bg-solid').value = lt.backgroundColor;
    if (q('#fs-bg-grad-top')) q('#fs-bg-grad-top').value = lt.backgroundGradientTop;
    if (q('#fs-bg-grad-bot')) q('#fs-bg-grad-bot').value = lt.backgroundGradientBottom;
    setNumericAndRange('fs-bg-grad-angle', lt.backgroundGradientAngleDeg, 0);

    // Camera & Optics fields
    if (q('#fs-cam-proj')) q('#fs-cam-proj').value = co.projection;
    if (q('#fs-cam-guides')) q('#fs-cam-guides').value = co.guides;
    onSetCameraGuides?.(co.guides);
    setNumericAndRange('fs-cam-fov', co.fovDeg, 0);
    setNumericAndRange('fs-cam-ortho', co.orthoScale, 0);
    setNumericAndRange('fs-cam-roll', co.rollDeg, 0);
    if (q('#fs-cam-lock')) q('#fs-cam-lock').checked = Boolean(co.cameraLocked);
    if (q('#fs-cam-carve-ligand')) q('#fs-cam-carve-ligand').checked = Boolean(co.carveLigandCavity);
    if (q('#fs-layer-carve-ligand')) q('#fs-layer-carve-ligand').checked = Boolean(co.carveLigandCavity);
    if (q('#fs-dof-enabled')) q('#fs-dof-enabled').checked = Boolean(co.dofEnabled);
    setNumericAndRange('fs-dof-fstop', co.dofFStop, 1);
    setNumericAndRange('fs-dof-offset', co.focusOffset, 1);
    const fRead = q('#fs-focus-dist-readout');
    if (fRead) {
      fRead.textContent =
        co.focusDistance != null
          ? `Pinned focus: ${Number(co.focusDistance).toFixed(2)} Å`
          : 'Focus: Auto (orbit target + offset)';
    }
    if (q('#fs-slab-enabled')) q('#fs-slab-enabled').checked = Boolean(co.slabEnabled);
    setNumericAndRange('fs-slab-near', co.slabNearOffset, 1);
    setNumericAndRange('fs-slab-far', co.slabFarOffset, 1);
    if (q('#fs-slice-mode')) q('#fs-slice-mode').value = normalizeSliceMode(co.sliceMode);
    setNumericAndRange('fs-slice-offset', co.sliceOffset, 1);
    setNumericAndRange('fs-slice-thick', co.sliceThickness, 1);
    if (q('#fs-slice-invert')) q('#fs-slice-invert').checked = Boolean(co.sliceInvert);
    if (q('#fs-slice-atoms')) q('#fs-slice-atoms').checked = Boolean(co.sliceAffectAtoms);
    if (q('#fs-fog-enabled')) q('#fs-fog-enabled').checked = Boolean(co.fogEnabled);
    if (q('#fs-fog-color')) q('#fs-fog-color').value = co.fogColor || lt.backgroundColor;
    setNumericAndRange('fs-fog-front', co.fogFrontIntensity, 2);
    setNumericAndRange('fs-fog-back', co.fogBackIntensity, 2);
    setNumericAndRange('fs-fog-clear', co.fogClearHalfWidth, 1);

    const camBmList = q('#fs-cam-bm-list');
    if (camBmList) {
      camBmList.innerHTML = (co.savedCameras || []).length
        ? co.savedCameras
            .map(
              (bm, idx) =>
                `<span class="kite-fs-tag-chip"><button type="button" class="kite-chip xs" data-fs-cam-bm="${idx}">${escHtml(bm.name)}</button><button type="button" class="kite-fs-pill" data-fs-cam-bm-del="${idx}" title="Delete">×</button></span>`
            )
            .join('')
        : '<span class="kite-fs-unit">No saved camera views</span>';
    }

    // Render, Post-FX & Variants
    setNumericAndRange('fs-pt-samples', rn.samples, 0);
    setNumericAndRange('fs-pt-bounces', rn.maxBounces, 0);
    setNumericAndRange('fs-pt-trans-bounces', rn.maxTransparentBounces, 0);
    setNumericAndRange('fs-pt-sss-bounces', rn.maxSubsurfaceBounces, 0);
    setNumericAndRange('fs-pt-clamp', rn.clampIndirect, 1);
    setNumericAndRange('fs-pt-glossy', rn.filterGlossyFactor, 2);
    setNumericAndRange('fs-pt-scale', rn.previewScale, 2);
    setNumericAndRange('fs-pt-budget', rn.adaptiveFrameBudgetMs, 0);
    if (q('#fs-pt-adaptive')) q('#fs-pt-adaptive').checked = Boolean(rn.adaptivePreview);
    if (q('#fs-pt-oidn')) q('#fs-pt-oidn').checked = Boolean(rn.oidnEnabled);
    if (q('#fs-pt-oidn-mode')) q('#fs-pt-oidn-mode').value = rn.oidnCompareMode;
    setNumericAndRange('fs-pt-oidn-split', rn.oidnSplitPos, 2);
    if (q('#fs-fx-tonemap')) q('#fs-fx-tonemap').value = pf.toneMapping;
    setNumericAndRange('fs-fx-exposure', pf.exposure, 2);
    setNumericAndRange('fs-fx-wb', pf.whiteBalanceK, 0);
    setNumericAndRange('fs-fx-contrast', pf.contrast, 2);
    setNumericAndRange('fs-fx-saturation', pf.saturation, 2);
    if (q('#fs-fx-bloom-on')) q('#fs-fx-bloom-on').checked = Boolean(pf.bloomEnabled);
    setNumericAndRange('fs-fx-bloom-int', pf.bloomIntensity, 2);
    setNumericAndRange('fs-fx-bloom-thr', pf.bloomThreshold, 2);
    setNumericAndRange('fs-fx-vignette', pf.vignetteIntensity, 2);
    if (q('#fs-out-w')) q('#fs-out-w').value = String(pf.exportWidth);
    if (q('#fs-out-h')) q('#fs-out-h').value = String(pf.exportHeight);
    if (q('#fs-out-dpi')) q('#fs-out-dpi').value = String(pf.exportDpi);
    if (q('#fs-out-labels')) q('#fs-out-labels').checked = Boolean(pf.includeLabels);
    if (q('#fs-aux-albedo')) q('#fs-aux-albedo').checked = Boolean(pf.exportAuxPasses?.albedo);
    if (q('#fs-aux-normal')) q('#fs-aux-normal').checked = Boolean(pf.exportAuxPasses?.normal);
    if (q('#fs-aux-depth')) q('#fs-aux-depth').checked = Boolean(pf.exportAuxPasses?.depth);

    const varList = q('#fs-variant-list');
    if (varList) {
      varList.innerHTML = (d.variants || []).length
        ? d.variants
            .map(
              (v, idx) =>
                `<span class="kite-fs-tag-chip"><button type="button" class="kite-chip xs" data-fs-variant="${idx}">${escHtml(v.name)}</button><button type="button" class="kite-fs-pill" data-fs-variant-del="${idx}" title="Delete">×</button></span>`
            )
            .join('')
        : '<span class="kite-fs-unit">No saved variants yet</span>';
    }

    // Pinned buttons
    const pinnedSet = new Set(d.pinnedControls || []);
    for (const pBtn of qAll('#studio-freestyle-workspace [data-fs-pin]')) {
      const pinned = pinnedSet.has(pBtn.dataset.fsPin);
      pBtn.textContent = pinned ? '★' : '☆';
      pBtn.classList.toggle('pinned', pinned);
      pBtn.setAttribute('aria-pressed', pinned ? 'true' : 'false');
    }

    updateTelemetry(engineState || getEngineState?.());
    updateUndoRedoButtons();
    applyFilterVisibility();
  };

  const updateTelemetry = (st) => {
    if (!st) return;
    const b = q('#fs-tel-backend');
    const s = q('#fs-tel-samples');
    const stEl = q('#fs-tel-strands');
    const tr = q('#fs-tel-tris');
    const tm = q('#fs-tel-time');
    if (b) b.textContent = String(st.renderBackend || 'webgpu').toUpperCase();
    if (s) s.textContent = `${Math.round(Number(st.samples?.avg || 0))}/${st.targetSamples || 96} spp`;
    if (stEl) stEl.textContent = `${Number(st.artistic?.strandCount || 0).toLocaleString()} strands`;
    if (tr) tr.textContent = `${Number(st.triangles || 0).toLocaleString()} tris`;
    if (tm) tm.textContent = `${Math.round(Number(st.renderElapsedMs || 0))} ms`;
  };

  const stopWindPreview = ({ restoreFrozen = false } = {}) => {
    const wasRunning = windPreviewRunning || Boolean(windPreviewTimer);
    if (windPreviewTimer) {
      clearInterval(windPreviewTimer);
      windPreviewTimer = null;
    }
    windPreviewRunning = false;
    const btn = q('#fs-btn-wind-preview');
    if (btn) {
      btn.textContent = 'Preview';
      btn.classList.remove('active');
    }
    if (restoreFrozen && wasRunning) {
      onStepWindPhase?.(null);
    }
  };

  const requestEntryWithDirtyGuard = (actionFn, label) => {
    const app = getAppearance?.();
    const cur = app?.artisticProfile?.freestyle;
    if (cur?.dirty) {
      pendingEntryAction = actionFn;
      const b = q('#fs-unsaved-banner');
      const txt = q('#fs-unsaved-text');
      if (txt) txt.textContent = `Current Freestyle draft has unsaved edits. Replace with "${label}"?`;
      if (b) b.style.display = 'flex';
      return;
    }
    actionFn();
  };

  const bindRangePair = (
    id,
    getPathFn,
    { targetScoped = false, digits = 2, onAfter = null, extraMutate = null, debounceMs = 180 } = {}
  ) => {
    const rangeEl = q(`#${id}`);
    const numEl = q(`#${id}-num`);
    if (!rangeEl) return;
    const baseStep = Number(rangeEl.step) || 0.05;

    const readAndCommit = (rawVal, { final = false } = {}) => {
      const min = Number(rangeEl.min);
      const max = Number(rangeEl.max);
      let v = Number(rawVal);
      if (!Number.isFinite(v)) return;
      if (Number.isFinite(min)) v = Math.max(min, v);
      if (Number.isFinite(max)) v = Math.min(max, v);
      if (final || activeDragRangeId !== id) {
        rangeEl.value = String(v);
      }
      if (numEl && (typeof document === 'undefined' || document.activeElement !== numEl || final)) {
        numEl.value = v.toFixed(digits);
      }
      const before = final && dragBeforeSnap ? dragBeforeSnap : getDraft();
      if (final) {
        dragBeforeSnap = null;
        if (activeDragRangeId === id) activeDragRangeId = null;
      }
      mutateDraft(
        (d) => {
          const path = getPathFn(d);
          if (!path) return false;
          setByPath(d, path, v);
          extraMutate?.(d, v);
        },
        { targetScoped, recordUndo: final, beforeDraft: before, debounceMs: final ? 0 : debounceMs }
      );
      onAfter?.(v);
    };

    rangeEl.addEventListener('pointerdown', (ev) => {
      activeDragRangeId = id;
      dragBeforeSnap = getDraft();
      const desiredStep = ev.shiftKey ? String(Math.max(0.001, baseStep * 0.2)) : String(baseStep);
      if (rangeEl.step !== desiredStep) {
        rangeEl.step = desiredStep;
      }
    });
    rangeEl.addEventListener('input', () => readAndCommit(rangeEl.value, { final: false }));
    rangeEl.addEventListener('change', () => {
      if (activeDragRangeId === id) activeDragRangeId = null;
      rangeEl.step = String(baseStep);
      readAndCommit(rangeEl.value, { final: true });
    });
    rangeEl.addEventListener('dblclick', () => {
      activeDragRangeId = null;
      const def = Number(rangeEl.dataset.fsDefault);
      if (Number.isFinite(def)) readAndCommit(def, { final: true });
    });
    numEl?.addEventListener('change', () => {
      activeDragRangeId = null;
      dragBeforeSnap = getDraft();
      readAndCommit(numEl.value, { final: true });
    });
  };

  const onWindowPointerRelease = () => {
    activeDragRangeId = null;
  };
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('pointerup', onWindowPointerRelease, true);
    window.addEventListener('pointercancel', onWindowPointerRelease, true);
  }

  const bind = () => {
    q('#btn-art-submode-presets')?.addEventListener('click', () => onSwitchSubMode?.('presets'));
    q('#btn-art-submode-freestyle')?.addEventListener('click', () => onSwitchSubMode?.('freestyle'));

    q('#fs-btn-use-current')?.addEventListener('click', () =>
      requestEntryWithDirtyGuard(() => onEnterFreestyle?.('current-look'), 'Current Look')
    );
    q('#fs-btn-start-neutral')?.addEventListener('click', () =>
      requestEntryWithDirtyGuard(() => onEnterFreestyle?.('neutral'), 'Neutral Canvas')
    );
    q('#fs-btn-resume-draft')?.addEventListener('click', () => onEnterFreestyle?.('resume'));
    q('#fs-showcase-select')?.addEventListener('change', (ev) => {
      const val = ev.target.value;
      ev.target.value = '';
      if (!val) return;
      requestEntryWithDirtyGuard(() => {
        const built = buildFreestyleShowcaseDraft(val);
        emitDraft(built, { recordUndo: true, markDirty: false });
        showNotice(`Loaded showcase look "${built.name}" using Freestyle controls.`, 'ok');
      }, val);
    });

    q('#fs-btn-unsaved-replace')?.addEventListener('click', () => {
      const fn = pendingEntryAction;
      pendingEntryAction = null;
      const b = q('#fs-unsaved-banner');
      if (b) b.style.display = 'none';
      fn?.();
    });
    q('#fs-btn-unsaved-keep')?.addEventListener('click', () => {
      pendingEntryAction = null;
      const b = q('#fs-unsaved-banner');
      if (b) b.style.display = 'none';
    });

    q('#fs-look-name')?.addEventListener('change', (ev) => {
      mutateDraft((d) => {
        d.name = String(ev.target.value || 'Untitled Freestyle Look').trim() || 'Untitled Freestyle Look';
      });
    });

    const doUndo = () => {
      if (!undoStack.length) return;
      redoStack.push(deepClone(getDraft()));
      const prev = undoStack.pop();
      emitDraft(prev, { recordUndo: false, markDirty: true });
      updateUndoRedoButtons();
    };
    const doRedo = () => {
      if (!redoStack.length) return;
      undoStack.push(deepClone(getDraft()));
      const next = redoStack.pop();
      emitDraft(next, { recordUndo: false, markDirty: true });
      updateUndoRedoButtons();
    };
    q('#fs-btn-undo')?.addEventListener('click', doUndo);
    q('#fs-btn-redo')?.addEventListener('click', doRedo);

    // Keyboard Ctrl+Z / Ctrl+Y inside Freestyle workspace
    mount?.addEventListener?.('keydown', (ev) => {
      const app = getAppearance?.();
      if (app?.studioMode !== 'artistic' || app?.artisticProfile?.subMode !== 'freestyle') return;
      if (!(ev.ctrlKey || ev.metaKey)) return;
      const tag = String(ev.target?.tagName || '').toLowerCase();
      if (tag === 'input' && ev.target?.type === 'text') return;
      const k = String(ev.key || '').toLowerCase();
      if (k === 'z' && !ev.shiftKey) {
        ev.preventDefault();
        doUndo();
      } else if (k === 'y' || (k === 'z' && ev.shiftKey)) {
        ev.preventDefault();
        doRedo();
      }
    });

    // Save / Load Look JSON (U52)
    q('#fs-btn-save-look')?.addEventListener('click', () => {
      const d = getDraft();
      const payload = serializeFreestyleLookFile(d);
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const slug = (d.name || 'freestyle_look').toLowerCase().replace(/[^a-z0-9_-]+/g, '_');
      a.download = `${slug}.kitefreestyle.json`;
      a.href = url;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      mutateDraft((x) => { x.dirty = false; }, { recordUndo: false, markDirty: false });
      showNotice(`Saved Look "${payload.name}" (${payload.schema}, zero coordinates/meshes).`, 'ok');
    });
    q('#fs-btn-load-look')?.addEventListener('click', () => q('#fs-input-load-look')?.click());
    q('#fs-input-load-look')?.addEventListener('change', async (ev) => {
      const file = ev.target.files?.[0];
      ev.target.value = '';
      if (!file) return;
      try {
        const text = await file.text();
        const res = parseFreestyleLookFile(text);
        if (!res.ok) {
          showNotice(res.error || 'Failed to load Look JSON.', 'warn');
          return;
        }
        emitDraft(res.draft, { recordUndo: true, markDirty: false });
        const warnText = res.warnings.length ? ` Warning: ${res.warnings.join(' ')}` : '';
        showNotice(`Loaded Look "${res.draft.name}".${warnText}`, res.warnings.length ? 'warn' : 'ok');
      } catch (err) {
        showNotice(`Could not read Look file: ${err?.message || err}`, 'warn');
      }
    });

    q('#fs-btn-wide-toggle')?.addEventListener('click', () => {
      wideModeActive = !wideModeActive;
      const btn = q('#fs-btn-wide-toggle');
      if (btn) {
        btn.classList.toggle('active', wideModeActive);
        btn.setAttribute('aria-pressed', wideModeActive ? 'true' : 'false');
      }
      q('#studio-freestyle-workspace')?.classList.toggle('wide', wideModeActive);
      onToggleWideInspector?.(wideModeActive);
    });

    // Search, Pin, Changed-Only, Reset All
    q('#fs-search-input')?.addEventListener('input', (ev) => {
      searchQuery = String(ev.target.value || '');
      applyFilterVisibility();
    });
    q('#fs-filter-pinned')?.addEventListener('click', () => {
      filterPinnedOnly = !filterPinnedOnly;
      const btn = q('#fs-filter-pinned');
      btn?.classList.toggle('active', filterPinnedOnly);
      btn?.setAttribute('aria-pressed', filterPinnedOnly ? 'true' : 'false');
      applyFilterVisibility();
    });
    q('#fs-filter-changed')?.addEventListener('click', () => {
      filterChangedOnly = !filterChangedOnly;
      const btn = q('#fs-filter-changed');
      btn?.classList.toggle('active', filterChangedOnly);
      btn?.setAttribute('aria-pressed', filterChangedOnly ? 'true' : 'false');
      applyFilterVisibility();
    });
    q('#fs-btn-reset-all')?.addEventListener('click', () => {
      const fresh = createNeutralFreestyleDraft({ entryOrigin: 'neutral' });
      emitDraft(fresh, { recordUndo: true, markDirty: true });
      showNotice('Freestyle workspace reset to neutral defaults.', 'info');
    });

    // Pin buttons
    q('#studio-freestyle-workspace')?.addEventListener('click', (ev) => {
      const pinBtn = ev.target.closest?.('[data-fs-pin]');
      if (!pinBtn) return;
      const cid = pinBtn.dataset.fsPin;
      mutateDraft((d) => {
        const set = new Set(d.pinnedControls || []);
        if (set.has(cid)) set.delete(cid);
        else set.add(cid);
        d.pinnedControls = [...set];
      }, { recordUndo: false, markDirty: false });
    });

    // A/B Compare (U51)
    q('#fs-btn-ab-save-a')?.addEventListener('click', () => {
      const url = captureCanvasDataUrl?.();
      if (url) {
        abSnapA = url;
        syncAbOverlay();
        showNotice('Captured A snapshot for comparison.', 'ok');
      }
    });
    q('#fs-btn-ab-save-b')?.addEventListener('click', () => {
      const url = captureCanvasDataUrl?.();
      if (url) {
        abSnapB = url;
        if (abSnapA && abMode === 'off') {
          abMode = 'split';
          if (q('#fs-ab-mode')) q('#fs-ab-mode').value = 'split';
        }
        syncAbOverlay();
        showNotice('Captured B snapshot for comparison.', 'ok');
      }
    });
    q('#fs-ab-mode')?.addEventListener('change', (ev) => {
      abMode = ev.target.value || 'off';
      syncAbOverlay();
    });
    q('#fs-ab-split-slider')?.addEventListener('input', (ev) => {
      abSplitPos = Number(ev.target.value) || 0.5;
      syncAbOverlay();
    });

    // Target Tree delegated clicks (U01..U06)
    q('#fs-target-list')?.addEventListener('click', (ev) => {
      const selBtn = ev.target.closest?.('[data-fs-select-target]');
      if (selBtn) {
        mutateDraft((d) => { d.activeTargetId = selBtn.dataset.fsSelectTarget; }, { recordUndo: false, markDirty: false });
        return;
      }
      const soloBtn = ev.target.closest?.('[data-fs-solo]');
      if (soloBtn) {
        const tid = soloBtn.dataset.fsSolo;
        mutateDraft((d) => { d.targets[tid].solo = !d.targets[tid].solo; });
        return;
      }
      const lockBtn = ev.target.closest?.('[data-fs-lock]');
      if (lockBtn) {
        const tid = lockBtn.dataset.fsLock;
        mutateDraft((d) => { d.targets[tid].locked = !d.targets[tid].locked; });
        return;
      }
      const bypBtn = ev.target.closest?.('[data-fs-bypass]');
      if (bypBtn) {
        const tid = bypBtn.dataset.fsBypass;
        mutateDraft((d) => { d.targets[tid].bypass = !d.targets[tid].bypass; });
        return;
      }
      const upBtn = ev.target.closest?.('[data-fs-move-up]');
      if (upBtn) {
        const tid = upBtn.dataset.fsMoveUp;
        mutateDraft((d) => {
          const ordered = [...FREESTYLE_TARGET_IDS].sort(
            (a, b) =>
              (Number(d.targets[a]?.order ?? 0) - Number(d.targets[b]?.order ?? 0)) ||
              (FREESTYLE_TARGET_IDS.indexOf(a) - FREESTYLE_TARGET_IDS.indexOf(b))
          );
          const idx = ordered.indexOf(tid);
          if (idx <= 0) return false;
          [ordered[idx - 1], ordered[idx]] = [ordered[idx], ordered[idx - 1]];
          ordered.forEach((id, i) => { d.targets[id].order = i; });
        });
        return;
      }
      const dnBtn = ev.target.closest?.('[data-fs-move-down]');
      if (dnBtn) {
        const tid = dnBtn.dataset.fsMoveDown;
        mutateDraft((d) => {
          const ordered = [...FREESTYLE_TARGET_IDS].sort(
            (a, b) =>
              (Number(d.targets[a]?.order ?? 0) - Number(d.targets[b]?.order ?? 0)) ||
              (FREESTYLE_TARGET_IDS.indexOf(a) - FREESTYLE_TARGET_IDS.indexOf(b))
          );
          const idx = ordered.indexOf(tid);
          if (idx < 0 || idx >= ordered.length - 1) return false;
          [ordered[idx], ordered[idx + 1]] = [ordered[idx + 1], ordered[idx]];
          ordered.forEach((id, i) => { d.targets[id].order = i; });
        });
      }
    });
    q('#fs-target-list')?.addEventListener('change', (ev) => {
      const visCb = ev.target.closest?.('[data-fs-vis]');
      if (visCb) {
        const tid = visCb.dataset.fsVis;
        mutateDraft((d) => { d.targets[tid].visible = Boolean(visCb.checked); });
        return;
      }
      const mulCb = ev.target.closest?.('[data-fs-multi]');
      if (mulCb) {
        const tid = mulCb.dataset.fsMulti;
        mutateDraft((d) => {
          const set = new Set(d.selectedTargetIds || []);
          if (mulCb.checked) set.add(tid);
          else set.delete(tid);
          d.selectedTargetIds = [...set];
        }, { recordUndo: false, markDirty: false });
      }
    });

    // Copy / Paste / Apply Sel / Reset Layer / Replace Unlocked (U04, U05, X05)
    q('#fs-btn-copy-layer')?.addEventListener('click', () => {
      const d = getDraft();
      const t = d.targets[d.activeTargetId];
      if (!t) return;
      copiedLayer = deepClone({ material: t.material, texture: t.texture, fiber: t.fiber });
      if (q('#fs-btn-paste-layer')) q('#fs-btn-paste-layer').disabled = false;
      showNotice(`Copied material/texture/fiber from "${t.label}".`, 'ok');
    });
    q('#fs-btn-paste-layer')?.addEventListener('click', () => {
      if (!copiedLayer) return;
      mutateDraft((d) => {
        const t = d.targets[d.activeTargetId];
        t.material = deepClone(copiedLayer.material);
        t.texture = deepClone(copiedLayer.texture);
        t.fiber = deepClone(copiedLayer.fiber);
      }, { targetScoped: true });
    });
    q('#fs-btn-apply-selected')?.addEventListener('click', () => {
      mutateDraft((d) => {
        const src = d.targets[d.activeTargetId];
        if (!src) return false;
        let count = 0;
        for (const tid of d.selectedTargetIds || []) {
          const dst = d.targets[tid];
          if (!dst || tid === d.activeTargetId || dst.locked) continue;
          dst.material = deepClone(src.material);
          dst.texture = deepClone(src.texture);
          count += 1;
        }
        showNotice(`Applied "${src.label}" material & texture to ${count} unlocked target(s).`, 'ok');
      });
    });
    q('#fs-btn-reset-layer')?.addEventListener('click', () => {
      mutateDraft((d) => {
        const tid = d.activeTargetId;
        const idx = FREESTYLE_TARGET_IDS.indexOf(tid);
        d.targets[tid] = createDefaultFreestyleTargetLayer(tid, idx >= 0 ? idx : 0);
      }, { targetScoped: true });
    });
    q('#fs-btn-replace-unlocked')?.addEventListener('click', () => {
      const sid = q('#fs-replace-preset-select')?.value || 'fur-wool';
      const fakeApp = {
        ...getAppearance?.(),
        studioMode: 'artistic',
        artisticProfile: { styleId: sid, subMode: 'presets' },
      };
      const presetDraft = createFreestyleDraftFromAppearance(fakeApp);
      mutateDraft((d) => {
        let replaced = 0;
        for (const tid of FREESTYLE_TARGET_IDS) {
          if (d.targets[tid]?.locked) continue;
          d.targets[tid] = deepClone(presetDraft.targets[tid]);
          replaced += 1;
        }
        showNotice(`Replaced ${replaced} unlocked target(s) from preset "${sid}" (locked layers kept).`, 'ok');
      });
    });

    // X01 Per-Chain & X02 Selected Residues
    q('#fs-chain-id-select')?.addEventListener('change', (ev) => {
      mutateDraft((d) => { d.activeChainId = ev.target.value || null; }, { recordUndo: false, markDirty: false });
    });
    q('#fs-btn-apply-chain')?.addEventListener('click', () => {
      const cid = q('#fs-chain-id-select')?.value;
      if (!cid) return;
      mutateDraft((d) => {
        d.activeChainId = cid;
        d.targets.chain.visible = true;
        d.targets.cartoon.visible = true;
        d.chainOverrides[cid] = deepClone({ ...d.targets.chain, label: `Chain ${cid}`, visible: true });
      });
      showNotice(`Saved independent Freestyle material for Chain ${cid}.`, 'ok');
    });
    q('#fs-btn-clear-chain')?.addEventListener('click', () => {
      const cid = q('#fs-chain-id-select')?.value;
      if (!cid) return;
      mutateDraft((d) => { delete d.chainOverrides[cid]; });
    });
    q('#fs-btn-sync-residues')?.addEventListener('click', () => {
      const keys = getSelectedResidues?.() || [];
      mutateDraft((d) => {
        d.residueScope = { ...(d.residueScope || { mode: 'selected' }), keys: [...keys] };
        if (keys.length) {
          d.targets.selectedResidues.visible = true;
          d.targets.pocket.visible = true;
        }
      });
      showNotice(`Synced ${keys.length} selected residue(s) to Freestyle mask.`, 'ok');
    });
    q('#fs-res-invert')?.addEventListener('change', (ev) => {
      mutateDraft((d) => {
        d.residueScope = { ...(d.residueScope || { keys: [] }), mode: ev.target.checked ? 'inverted' : 'selected' };
      });
    });
    q('#fs-btn-clear-residues')?.addEventListener('click', () => {
      mutateDraft((d) => { d.residueScope = { mode: 'selected', keys: [] }; });
    });

    // Sub-layer toggles (U06)
    q('#fs-sub-mat-on')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.targets[d.activeTargetId].materialEnabled = Boolean(ev.target.checked); }, { targetScoped: true })
    );
    q('#fs-sub-tex-on')?.addEventListener('change', (ev) =>
      mutateDraft((d) => {
        const tx = d.targets[d.activeTargetId].texture;
        tx.enabled = Boolean(ev.target.checked);
        if (tx.enabled && tx.kind === 'none') tx.kind = 'noise';
      }, { targetScoped: true })
    );
    q('#fs-sub-fib-on')?.addEventListener('change', (ev) =>
      mutateDraft((d) => {
        const fb = d.targets[d.activeTargetId].fiber;
        fb.enabled = Boolean(ev.target.checked);
        if (fb.enabled && fb.kind === 'none') {
          fb.kind = d.activeTargetId === 'ligandBonds' ? 'yarn' : d.activeTargetId === 'ligandAtoms' ? 'felt' : 'fur';
        }
      }, { targetScoped: true })
    );

    // Group tabs & Reset Group
    q('#fs-group-tabs')?.addEventListener('click', (ev) => {
      const btn = ev.target.closest?.('[data-fs-group]');
      if (!btn) return;
      activeGroup = btn.dataset.fsGroup;
      for (const b of qAll('[data-fs-group]')) {
        const act = b.dataset.fsGroup === activeGroup;
        b.classList.toggle('active', act);
        b.setAttribute('aria-selected', act ? 'true' : 'false');
      }
      applyFilterVisibility();
    });
    q('#fs-btn-reset-group')?.addEventListener('click', () => {
      const neutral = createNeutralFreestyleDraft();
      mutateDraft((d) => {
        const tid = d.activeTargetId;
        if (activeGroup === 'material') d.targets[tid].material = deepClone(neutral.targets[tid].material);
        else if (activeGroup === 'texture') d.targets[tid].texture = deepClone(neutral.targets[tid].texture);
        else if (activeGroup === 'fiber') d.targets[tid].fiber = deepClone(neutral.targets[tid].fiber);
        else if (activeGroup === 'lighting') d.lighting = deepClone(neutral.lighting);
        else if (activeGroup === 'camera') d.cameraOptics = deepClone(neutral.cameraOptics);
        else if (activeGroup === 'render') {
          d.render = deepClone(neutral.render);
          d.postFx = deepClone(neutral.postFx);
        }
      }, { targetScoped: ['material', 'texture', 'fiber'].includes(activeGroup) });
    });

    // GROUP 1: MATERIAL (U07..U16)
    q('#fs-mat-preset-grid')?.addEventListener('click', (ev) => {
      const btn = ev.target.closest?.('[data-fs-mat-preset]');
      if (!btn) return;
      const pid = btn.dataset.fsMatPreset;
      const p = FREESTYLE_MATERIAL_PRESETS[pid];
      if (!p) return;
      mutateDraft((d) => {
        const m = d.targets[d.activeTargetId].material;
        Object.assign(m, {
          presetId: p.id,
          baseMaterialId: null,
          subPresetId: null,
          colorMode: 'uniform',
          albedo: p.albedo,
          roughness: p.roughness,
          metalness: p.metalness,
          transmission: p.transmission,
          ior: p.ior,
          thickness: p.thickness,
          attenuationColor: p.attenuationColor || m.attenuationColor,
          attenuationDistance: p.attenuationDistance ?? m.attenuationDistance,
          clearcoat: p.clearcoat,
          clearcoatRoughness: p.clearcoatRoughness,
          sheen: p.sheen,
          sheenRoughness: p.sheenRoughness,
          sheenColor: p.sheenColor,
          anisotropy: p.anisotropy,
          iridescence: p.iridescence,
          iridescenceIor: p.iridescenceIor ?? m.iridescenceIor,
          iridescenceThicknessNm: p.iridescenceThicknessNm ?? m.iridescenceThicknessNm,
          emissiveColor: p.emissiveColor || p.albedo,
          emissiveIntensity: p.emissiveIntensity ?? 0,
          sssStrength: p.sssStrength ?? 0,
          sssColor: p.sssColor || m.sssColor,
          flatShading: Boolean(p.flatShading),
        });
      }, { targetScoped: true });
    });
    const renderFsClassicSubGrid = (familyId) => {
      const grid = q('#fs-classic-subpreset-grid');
      if (!grid) return;
      const list = MATERIAL_SUBPRESETS[familyId] || MATERIAL_SUBPRESETS['organic-sss'] || [];
      grid.innerHTML = list
        .map((sp) => {
          const sw = sp.swatch || sp.color || '#ebd8be';
          const ac = sp.accent || sw;
          return `<button type="button" class="kite-classic-swatch-btn" data-fs-classic-mat="${escHtml(familyId)}" data-fs-classic-sub="${escHtml(sp.id)}" title="${escHtml(sp.label)}"><span class="kite-classic-swatch-dot" style="background:linear-gradient(135deg,${escHtml(sw)} 0%,${escHtml(ac)} 100%)"></span><span>${escHtml(sp.shortLabel || sp.label)}</span></button>`;
        })
        .join('');
    };
    q('#fs-classic-mat-family')?.addEventListener('change', (ev) => {
      renderFsClassicSubGrid(ev.target.value);
      sync(getAppearance?.());
    });
    q('#fs-classic-subpreset-grid')?.addEventListener('click', (ev) => {
      const btn = ev.target.closest?.('[data-fs-classic-sub]');
      if (!btn) return;
      const matId = btn.dataset.fsClassicMat;
      const subId = btn.dataset.fsClassicSub;
      if (!matId || !subId) return;
      const converted = convertClassicSubPresetToFreestyleMaterial(matId, subId);
      mutateDraft((d) => {
        const layer = d.targets[d.activeTargetId];
        if (!layer) return false;
        Object.assign(layer.material, converted.material, {
          presetId: 'custom',
          baseMaterialId: converted.materialId,
          subPresetId: converted.subPresetId,
        });
        if (converted.texture?.enabled) {
          Object.assign(layer.texture, converted.texture);
        } else {
          layer.texture.enabled = false;
          layer.texture.kind = 'none';
        }
        if (converted.disableSurfaceFibers && d.activeTargetId === 'proteinSurface') {
          layer.fiber.enabled = false;
        }
      }, { targetScoped: true });
      showNotice(`Applied classic finish "${converted.label}" to ${FREESTYLE_TARGET_META[getDraft().activeTargetId]?.label || 'target'}.`, 'ok');
    });
    q('#fs-mat-colormode')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.targets[d.activeTargetId].material.colorMode = ev.target.value; }, { targetScoped: true })
    );
    q('#fs-mat-albedo')?.addEventListener('input', (ev) =>
      mutateDraft((d) => {
        d.targets[d.activeTargetId].material.albedo = ev.target.value;
        d.targets[d.activeTargetId].material.colorMode = 'uniform';
      }, { targetScoped: true, recordUndo: false, debounceMs: 80 })
    );
    q('#fs-mat-albedo')?.addEventListener('change', (ev) =>
      mutateDraft((d) => {
        d.targets[d.activeTargetId].material.albedo = ev.target.value;
        d.targets[d.activeTargetId].material.colorMode = 'uniform';
      }, { targetScoped: true })
    );
    q('#fs-mat-flat')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.targets[d.activeTargetId].material.flatShading = Boolean(ev.target.checked); }, { targetScoped: true })
    );
    q('#fs-mat-atten-color')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.targets[d.activeTargetId].material.attenuationColor = ev.target.value; }, { targetScoped: true })
    );
    q('#fs-mat-sheen-color')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.targets[d.activeTargetId].material.sheenColor = ev.target.value; }, { targetScoped: true })
    );
    q('#fs-mat-emissive-color')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.targets[d.activeTargetId].material.emissiveColor = ev.target.value; }, { targetScoped: true })
    );
    q('#fs-mat-sss-color')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.targets[d.activeTargetId].material.sssColor = ev.target.value; }, { targetScoped: true })
    );

    const matPath = (field) => (d) => `targets.${d.activeTargetId}.material.${field}`;
    bindRangePair('fs-mat-opacity', matPath('opacity'), { targetScoped: true, digits: 2 });
    bindRangePair('fs-mat-roughness', matPath('roughness'), { targetScoped: true, digits: 2 });
    bindRangePair('fs-mat-metalness', matPath('metalness'), { targetScoped: true, digits: 2 });
    bindRangePair('fs-mat-transmission', matPath('transmission'), { targetScoped: true, digits: 2 });
    bindRangePair('fs-mat-ior', matPath('ior'), { targetScoped: true, digits: 2 });
    bindRangePair('fs-mat-thickness', matPath('thickness'), { targetScoped: true, digits: 1 });
    bindRangePair('fs-mat-atten-dist', matPath('attenuationDistance'), { targetScoped: true, digits: 1 });
    bindRangePair('fs-mat-clearcoat', matPath('clearcoat'), { targetScoped: true, digits: 2 });
    bindRangePair('fs-mat-clearcoat-rough', matPath('clearcoatRoughness'), { targetScoped: true, digits: 2 });
    bindRangePair('fs-mat-sheen', matPath('sheen'), { targetScoped: true, digits: 2 });
    bindRangePair('fs-mat-sheen-rough', matPath('sheenRoughness'), { targetScoped: true, digits: 2 });
    bindRangePair('fs-mat-aniso', matPath('anisotropy'), { targetScoped: true, digits: 2 });
    bindRangePair('fs-mat-aniso-rot', matPath('anisotropyRotationDeg'), { targetScoped: true, digits: 0 });
    bindRangePair('fs-mat-irid', matPath('iridescence'), { targetScoped: true, digits: 2 });
    bindRangePair('fs-mat-irid-ior', matPath('iridescenceIor'), { targetScoped: true, digits: 2 });
    bindRangePair('fs-mat-irid-nm', matPath('iridescenceThicknessNm'), { targetScoped: true, digits: 0 });
    bindRangePair('fs-mat-emissive-int', matPath('emissiveIntensity'), { targetScoped: true, digits: 2 });
    bindRangePair('fs-mat-sss', matPath('sssStrength'), { targetScoped: true, digits: 2 });
    bindRangePair('fs-mat-sss-rad', matPath('sssRadius'), { targetScoped: true, digits: 1 });
    bindRangePair('fs-mat-normal-str', matPath('normalStrength'), { targetScoped: true, digits: 2 });

    // GROUP 2: TEXTURE (U17..U21)
    q('#fs-tex-enabled')?.addEventListener('change', (ev) =>
      mutateDraft((d) => {
        const tx = d.targets[d.activeTargetId].texture;
        tx.enabled = Boolean(ev.target.checked);
        if (tx.enabled && tx.kind === 'none') tx.kind = 'noise';
      }, { targetScoped: true })
    );
    q('#fs-tex-kind')?.addEventListener('change', (ev) =>
      mutateDraft((d) => {
        const tx = d.targets[d.activeTargetId].texture;
        tx.kind = ev.target.value;
        tx.enabled = tx.kind !== 'none';
      }, { targetScoped: true })
    );
    q('#fs-tex-seed')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.targets[d.activeTargetId].texture.seed = Math.max(0, Math.round(Number(ev.target.value) || 0)); }, { targetScoped: true })
    );
    q('#fs-btn-tex-seed-rand')?.addEventListener('click', () =>
      mutateDraft((d) => { d.targets[d.activeTargetId].texture.seed = Math.floor(Math.random() * 99999); }, { targetScoped: true })
    );
    q('#fs-tex-objspace')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.targets[d.activeTargetId].texture.objectSpace = Boolean(ev.target.checked); }, { targetScoped: true })
    );
    q('#fs-tex-blend')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.targets[d.activeTargetId].texture.blendMode = ev.target.value; }, { targetScoped: true })
    );
    q('#fs-tex-col-a')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.targets[d.activeTargetId].texture.colorA = ev.target.value; }, { targetScoped: true })
    );
    q('#fs-tex-col-b')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.targets[d.activeTargetId].texture.colorB = ev.target.value; }, { targetScoped: true })
    );
    q('#fs-tex-col-c')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.targets[d.activeTargetId].texture.colorC = ev.target.value; }, { targetScoped: true })
    );
    q('#fs-tex-mask')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.targets[d.activeTargetId].texture.maskMode = ev.target.value; }, { targetScoped: true })
    );
    const texPath = (field) => (d) => `targets.${d.activeTargetId}.texture.${field}`;
    const autoEnableTex = (d) => {
      const tx = d.targets[d.activeTargetId]?.texture;
      if (tx) {
        tx.enabled = true;
        if (!tx.kind || tx.kind === 'none') tx.kind = 'noise';
      }
    };
    bindRangePair('fs-tex-scale', texPath('scale'), { targetScoped: true, digits: 1, debounceMs: 240, extraMutate: autoEnableTex });
    bindRangePair('fs-tex-rot', texPath('rotationDeg'), { targetScoped: true, digits: 0, debounceMs: 240, extraMutate: autoEnableTex });
    bindRangePair('fs-tex-offx', texPath('offsetX'), { targetScoped: true, digits: 1, debounceMs: 240, extraMutate: autoEnableTex });
    bindRangePair('fs-tex-offy', texPath('offsetY'), { targetScoped: true, digits: 1, debounceMs: 240, extraMutate: autoEnableTex });
    bindRangePair('fs-tex-strength', texPath('strength'), { targetScoped: true, digits: 2, debounceMs: 240, extraMutate: autoEnableTex });
    bindRangePair('fs-tex-mask-thr', texPath('maskThreshold'), { targetScoped: true, digits: 2, debounceMs: 240, extraMutate: autoEnableTex });
    bindRangePair('fs-tex-scratch', texPath('scratchIntensity'), { targetScoped: true, digits: 2, debounceMs: 240, extraMutate: autoEnableTex });

    // GROUP 3: FIBER & YARN (U22..U31)
    q('#fs-fib-enabled')?.addEventListener('change', (ev) =>
      mutateDraft((d) => {
        const fb = d.targets[d.activeTargetId].fiber;
        fb.enabled = Boolean(ev.target.checked);
        if (fb.enabled && fb.kind === 'none') fb.kind = d.activeTargetId === 'ligandBonds' ? 'yarn' : 'fur';
      }, { targetScoped: true })
    );
    q('#fs-fib-kind')?.addEventListener('change', (ev) =>
      mutateDraft((d) => {
        const fb = d.targets[d.activeTargetId].fiber;
        fb.kind = ev.target.value;
        fb.enabled = fb.kind !== 'none';
      }, { targetScoped: true })
    );
    q('#fs-fib-root-col')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.targets[d.activeTargetId].fiber.rootColor = ev.target.value; }, { targetScoped: true })
    );
    q('#fs-fib-tip-col')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.targets[d.activeTargetId].fiber.tipColor = ev.target.value; }, { targetScoped: true })
    );
    q('#fs-yarn-braided')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.targets[d.activeTargetId].fiber.yarnBraided = Boolean(ev.target.checked); }, { targetScoped: true })
    );
    q('#fs-yarn-dir')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.targets[d.activeTargetId].fiber.yarnTwistDir = Number(ev.target.value) < 0 ? -1 : 1; }, { targetScoped: true })
    );
    q('#fs-fib-seed')?.addEventListener('change', (ev) =>
      mutateDraft(
        (d) => {
          const fb = d.targets[d.activeTargetId].fiber;
          fb.seed = Math.max(0, Math.min(999999, Math.round(Number(ev.target.value) || 0)));
          fb.enabled = true;
          if (!fb.kind || fb.kind === 'none') fb.kind = d.activeTargetId === 'ligandBonds' ? 'yarn' : 'fur';
        },
        { targetScoped: true }
      )
    );
    q('#fs-btn-fib-seed-rand')?.addEventListener('click', () =>
      mutateDraft(
        (d) => {
          const fb = d.targets[d.activeTargetId].fiber;
          fb.seed = Math.floor(Math.random() * 999999);
          fb.enabled = true;
          if (!fb.kind || fb.kind === 'none') fb.kind = d.activeTargetId === 'ligandBonds' ? 'yarn' : 'fur';
        },
        { targetScoped: true }
      )
    );
    q('#fs-wind-enabled')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.targets[d.activeTargetId].fiber.wind.enabled = Boolean(ev.target.checked); }, { targetScoped: true })
    );
    q('#fs-btn-wind-preview')?.addEventListener('click', () => {
      if (windPreviewRunning) {
        stopWindPreview({ restoreFrozen: true });
        return;
      }
      // F03 (U28): Ensure at least one target has fiber + wind enabled so Play ALWAYS advances wind phase cleanly
      const curD = getDraft();
      const anyWindTarget = Object.values(curD.targets || {}).some(
        (t) => t && !t.bypass && !t.locked && t.fiber?.enabled && t.fiber?.wind?.enabled
      );
      if (!anyWindTarget) {
        mutateDraft(
          (d) => {
            const t = d.targets[d.activeTargetId];
            if (t?.fiber && !t.locked) {
              t.fiber.enabled = true;
              if (!t.fiber.kind || t.fiber.kind === 'none') {
                t.fiber.kind = d.activeTargetId === 'ligandBonds' ? 'yarn' : 'fur';
              }
              t.fiber.wind.enabled = true;
            }
          },
          { targetScoped: true }
        );
      }
      const startDraft = getDraft();
      const canAnimateAny = Object.values(startDraft.targets || {}).some(
        (t) => t && !t.bypass && !t.locked && t.fiber?.enabled && t.fiber?.wind?.enabled
      );
      if (!canAnimateAny) {
        showNotice('Active target is locked or bypassed — unlock it or enable wind on another target to preview.', 'warn');
        return;
      }
      const activeWind = startDraft.targets?.[startDraft.activeTargetId]?.fiber?.wind;
      windPhase = Number(activeWind?.phaseSec || 0);
      windPreviewRunning = true;
      const btn = q('#fs-btn-wind-preview');
      if (btn) {
        btn.textContent = 'Stop';
        btn.classList.add('active');
      }
      windPreviewTimer = setInterval(() => {
        windPhase = Math.round(((windPhase + 0.08) % 10.0) * 1000) / 1000;
        onStepWindPhase?.(windPhase);
      }, 80);
    });
    const fibPath = (field) => (d) => `targets.${d.activeTargetId}.fiber.${field}`;
    const autoEnableFib = (d) => {
      const fb = d.targets[d.activeTargetId]?.fiber;
      if (fb) {
        fb.enabled = true;
        if (!fb.kind || fb.kind === 'none') fb.kind = d.activeTargetId === 'ligandBonds' ? 'yarn' : 'fur';
      }
    };
    const autoEnableYarn = (d) => {
      const fb = d.targets[d.activeTargetId]?.fiber;
      if (fb) {
        fb.enabled = true;
        fb.kind = 'yarn';
      }
    };
    const autoEnableWind = (bumpPhase = false) => (d) => {
      autoEnableFib(d);
      const fb = d.targets[d.activeTargetId]?.fiber;
      if (fb?.wind) {
        fb.wind.enabled = true;
        if (bumpPhase && Math.abs(Number(fb.wind.phaseSec || 0)) < 0.01) {
          fb.wind.phaseSec = 0.65;
        }
      }
    };
    bindRangePair('fs-fib-length', fibPath('length'), { targetScoped: true, digits: 2, debounceMs: 260, extraMutate: autoEnableFib });
    bindRangePair('fs-fib-density', fibPath('density'), { targetScoped: true, digits: 2, debounceMs: 260, extraMutate: autoEnableFib });
    bindRangePair('fs-fib-thickness', fibPath('thickness'), { targetScoped: true, digits: 3, debounceMs: 260, extraMutate: autoEnableFib });
    bindRangePair('fs-fib-segments', fibPath('segments'), { targetScoped: true, digits: 0, debounceMs: 260, extraMutate: autoEnableFib });
    bindRangePair('fs-fib-bend', fibPath('bend'), { targetScoped: true, digits: 2, debounceMs: 260, extraMutate: autoEnableFib });
    bindRangePair('fs-fib-curl', fibPath('curl'), { targetScoped: true, digits: 2, debounceMs: 260, extraMutate: autoEnableFib });
    bindRangePair('fs-fib-clumping', fibPath('clumping'), { targetScoped: true, digits: 2, debounceMs: 260, extraMutate: autoEnableFib });
    bindRangePair('fs-fib-fuzziness', fibPath('fuzziness'), { targetScoped: true, digits: 2, debounceMs: 260, extraMutate: autoEnableFib });
    bindRangePair('fs-fib-random', fibPath('randomness'), { targetScoped: true, digits: 2, debounceMs: 260, extraMutate: autoEnableFib });
    bindRangePair('fs-fib-align', fibPath('surfaceAlign'), { targetScoped: true, digits: 2, debounceMs: 260, extraMutate: autoEnableFib });
    bindRangePair('fs-fib-clearance', fibPath('pocketClearance'), { targetScoped: true, digits: 2, debounceMs: 260, extraMutate: autoEnableFib });
    bindRangePair('fs-yarn-strands', fibPath('yarnStrands'), { targetScoped: true, digits: 0, debounceMs: 240, extraMutate: autoEnableYarn });
    bindRangePair('fs-yarn-twist', fibPath('yarnTwist'), { targetScoped: true, digits: 1, debounceMs: 240, extraMutate: autoEnableYarn });
    bindRangePair('fs-yarn-cpk', fibPath('cpkBlend'), { targetScoped: true, digits: 2, debounceMs: 240, extraMutate: autoEnableYarn });
    bindRangePair('fs-wind-strength', fibPath('wind.strength'), { targetScoped: true, digits: 2, debounceMs: 220, extraMutate: autoEnableWind(true) });
    bindRangePair('fs-wind-speed', fibPath('wind.speed'), { targetScoped: true, digits: 1, debounceMs: 220, extraMutate: autoEnableWind(true) });
    bindRangePair('fs-wind-dir', fibPath('wind.directionDeg'), { targetScoped: true, digits: 0, debounceMs: 220, extraMutate: autoEnableWind(true) });
    bindRangePair('fs-wind-phase', fibPath('wind.phaseSec'), { targetScoped: true, digits: 2, debounceMs: 140, extraMutate: autoEnableWind(false), onAfter: (v) => onStepWindPhase?.(v) });

    // GROUP 4: LIGHTING & ENVIRONMENT (U32..U36)
    q('#fs-light-tabs')?.addEventListener('click', (ev) => {
      const btn = ev.target.closest?.('[data-fs-light-idx]');
      if (!btn) return;
      activeLightIdx = parseInt(btn.dataset.fsLightIdx, 10) || 0;
      sync(getAppearance?.());
    });
    q('#fs-btn-add-light')?.addEventListener('click', () => {
      mutateDraft((d) => {
        if (d.lighting.lights.length >= 6) return false;
        const idx = d.lighting.lights.length + 1;
        d.lighting.lights.push({
          id: `accent${idx}`,
          label: `Accent ${idx - 3 > 0 ? idx - 3 : 1}`,
          enabled: true,
          color: '#ffffff',
          kelvin: 6500,
          useKelvin: false,
          intensity: 1.2,
          size: 1.0,
          azimuthDeg: ((idx * 70) % 360) - 180,
          elevationDeg: 28,
          distance: 1.08,
        });
        activeLightIdx = d.lighting.lights.length - 1;
      });
    });
    q('#fs-btn-del-light')?.addEventListener('click', () => {
      mutateDraft((d) => {
        if (d.lighting.lights.length <= 1) return false;
        d.lighting.lights.splice(activeLightIdx, 1);
        activeLightIdx = Math.max(0, Math.min(activeLightIdx, d.lighting.lights.length - 1));
      });
    });
    q('#fs-light-enabled')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { if (d.lighting.lights[activeLightIdx]) d.lighting.lights[activeLightIdx].enabled = Boolean(ev.target.checked); })
    );
    q('#fs-light-color')?.addEventListener('change', (ev) =>
      mutateDraft((d) => {
        const l = d.lighting.lights[activeLightIdx];
        if (l) { l.color = ev.target.value; l.useKelvin = false; }
      })
    );
    q('#fs-light-use-kelvin')?.addEventListener('change', (ev) =>
      mutateDraft((d) => {
        const l = d.lighting.lights[activeLightIdx];
        if (l) {
          l.useKelvin = Boolean(ev.target.checked);
          if (l.useKelvin) l.color = kelvinToHex(l.kelvin);
        }
      })
    );
    const lightPath = (field) => (d) => (d.lighting.lights[activeLightIdx] ? `lighting.lights.${activeLightIdx}.${field}` : null);
    bindRangePair('fs-light-kelvin', lightPath('kelvin'), {
      digits: 0,
      extraMutate: (d, k) => {
        const l = d.lighting.lights[activeLightIdx];
        if (l) {
          l.useKelvin = true;
          l.color = kelvinToHex(k);
        }
      },
    });
    bindRangePair('fs-light-intensity', lightPath('intensity'), { digits: 1 });
    bindRangePair('fs-light-size', lightPath('size'), { digits: 2 });
    bindRangePair('fs-light-dist', lightPath('distance'), { digits: 2 });
    bindRangePair('fs-light-az', lightPath('azimuthDeg'), { digits: 0 });
    bindRangePair('fs-light-el', lightPath('elevationDeg'), { digits: 0 });

    q('#fs-light-lock-cam')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.lighting.lockToCamera = Boolean(ev.target.checked); })
    );
    q('#fs-light-shadows')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.lighting.castShadows = Boolean(ev.target.checked); })
    );
    bindRangePair('fs-light-shadow-str', () => 'lighting.shadowStrength', { digits: 2 });
    bindRangePair('fs-light-shadow-soft', () => 'lighting.shadowSoftness', { digits: 2 });
    bindRangePair('fs-light-ao', () => 'lighting.ambientOcclusion', { digits: 2 });
    q('#fs-hdri-preset')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.lighting.hdriPreset = ev.target.value; })
    );
    q('#fs-hdri-visible')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.lighting.hdriVisible = Boolean(ev.target.checked); })
    );
    q('#fs-btn-load-hdri')?.addEventListener('click', () => q('#fs-input-load-hdri')?.click());
    q('#fs-input-load-hdri')?.addEventListener('change', async (ev) => {
      const file = ev.target.files?.[0];
      ev.target.value = '';
      if (!file) return;
      try {
        const dataUrl = await new Promise((resolve, reject) => {
          const fr = new FileReader();
          fr.onload = () => resolve(fr.result);
          fr.onerror = () => reject(new Error('Failed to read HDRI file'));
          fr.readAsDataURL(file);
        });
        await onLoadCustomHdri?.(String(dataUrl), file.name);
        mutateDraft((d) => {
          d.lighting.hdriPreset = 'custom-file';
          d.lighting.hdriCustomName = file.name;
          d.lighting.hdriCustomDataUrl = String(dataUrl);
        });
        showNotice(`Loaded custom HDRI "${file.name}".`, 'ok');
      } catch (err) {
        showNotice(`HDRI load failed: ${err?.message || err}`, 'warn');
      }
    });
    bindRangePair('fs-hdri-rot', () => 'lighting.hdriRotationDeg', { digits: 0 });
    bindRangePair('fs-hdri-int', () => 'lighting.hdriIntensity', { digits: 2 });
    q('#fs-bg-mode')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.lighting.backgroundMode = ev.target.value; })
    );
    q('#fs-bg-solid')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.lighting.backgroundColor = ev.target.value; })
    );
    q('#fs-bg-grad-top')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.lighting.backgroundGradientTop = ev.target.value; d.lighting.backgroundMode = 'gradient'; })
    );
    q('#fs-bg-grad-bot')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.lighting.backgroundGradientBottom = ev.target.value; d.lighting.backgroundMode = 'gradient'; })
    );
    bindRangePair('fs-bg-grad-angle', () => 'lighting.backgroundGradientAngleDeg', {
      digits: 0,
      extraMutate: (d) => { d.lighting.backgroundMode = 'gradient'; },
    });

    // GROUP 5: CAMERA & OPTICS (U37..U41, X03)
    q('#fs-cam-full')?.addEventListener('click', () => onFullView?.());
    q('#fs-cam-pocket')?.addEventListener('click', () => onPocketView?.());
    q('#fs-cam-reveal')?.addEventListener('click', () => onRevealPocket?.());
    q('#fs-cam-restore')?.addEventListener('click', () => onRestoreView?.());
    q('#fs-cam-level')?.addEventListener('click', () => onLevelCamera?.());
    q('#fs-cam-proj')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.cameraOptics.projection = ev.target.value; })
    );
    q('#fs-cam-guides')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.cameraOptics.guides = ev.target.value; onSetCameraGuides?.(ev.target.value); })
    );
    bindRangePair('fs-cam-fov', () => 'cameraOptics.fovDeg', { digits: 0 });
    bindRangePair('fs-cam-ortho', () => 'cameraOptics.orthoScale', {
      digits: 0,
      extraMutate: (d) => { d.cameraOptics.projection = 'orthographic'; },
    });
    bindRangePair('fs-cam-roll', () => 'cameraOptics.rollDeg', { digits: 0, onAfter: (v) => onSetCameraRoll?.(v) });
    q('#fs-cam-lock')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.cameraOptics.cameraLocked = Boolean(ev.target.checked); })
    );
    const onCarveToggle = (ev) => {
      const checked = Boolean(ev.target.checked);
      if (q('#fs-cam-carve-ligand')) q('#fs-cam-carve-ligand').checked = checked;
      if (q('#fs-layer-carve-ligand')) q('#fs-layer-carve-ligand').checked = checked;
      mutateDraft((d) => { d.cameraOptics.carveLigandCavity = checked; });
    };
    q('#fs-cam-carve-ligand')?.addEventListener('change', onCarveToggle);
    q('#fs-layer-carve-ligand')?.addEventListener('change', onCarveToggle);
    q('#fs-dof-enabled')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.cameraOptics.dofEnabled = Boolean(ev.target.checked); })
    );
    q('#fs-btn-click-focus')?.addEventListener('click', () => {
      clickFocusArmed = !clickFocusArmed;
      const btn = q('#fs-btn-click-focus');
      btn?.classList.toggle('active', clickFocusArmed);
      btn?.setAttribute('aria-pressed', clickFocusArmed ? 'true' : 'false');
      onToggleClickToFocus?.(clickFocusArmed, (hit) => {
        clickFocusArmed = false;
        btn?.classList.remove('active');
        btn?.setAttribute('aria-pressed', 'false');
        if (hit && Number.isFinite(hit.distance)) {
          mutateDraft((d) => {
            d.cameraOptics.dofEnabled = true;
            d.cameraOptics.focusDistance = hit.distance;
          });
          showNotice(`Focus locked at ${hit.distance.toFixed(2)} Å (${hit.objectName || 'surface'}).`, 'ok');
        }
      });
    });
    q('#fs-btn-auto-focus')?.addEventListener('click', () =>
      mutateDraft((d) => { d.cameraOptics.focusDistance = null; d.cameraOptics.focusOffset = 0; })
    );
    bindRangePair('fs-dof-fstop', () => 'cameraOptics.dofFStop', {
      digits: 1,
      extraMutate: (d) => { d.cameraOptics.dofEnabled = true; },
    });
    bindRangePair('fs-dof-offset', () => 'cameraOptics.focusOffset', {
      digits: 1,
      extraMutate: (d) => { d.cameraOptics.dofEnabled = true; },
    });
    q('#fs-slab-enabled')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.cameraOptics.slabEnabled = Boolean(ev.target.checked); })
    );
    bindRangePair('fs-slab-near', () => 'cameraOptics.slabNearOffset', {
      digits: 1,
      extraMutate: (d) => { d.cameraOptics.slabEnabled = true; },
    });
    bindRangePair('fs-slab-far', () => 'cameraOptics.slabFarOffset', {
      digits: 1,
      extraMutate: (d) => { d.cameraOptics.slabEnabled = true; },
    });
    q('#fs-slice-mode')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.cameraOptics.sliceMode = normalizeSliceMode(ev.target.value); })
    );
    bindRangePair('fs-slice-offset', () => 'cameraOptics.sliceOffset', {
      digits: 1,
      extraMutate: (d) => {
        if (normalizeSliceMode(d.cameraOptics.sliceMode) === 'none') {
          d.cameraOptics.sliceMode = 'view-plane';
        }
      },
    });
    bindRangePair('fs-slice-thick', () => 'cameraOptics.sliceThickness', {
      digits: 1,
      extraMutate: (d) => {
        if (normalizeSliceMode(d.cameraOptics.sliceMode) === 'none') {
          d.cameraOptics.sliceMode = 'view-slab';
        }
      },
    });
    q('#fs-slice-invert')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.cameraOptics.sliceInvert = Boolean(ev.target.checked); })
    );
    q('#fs-slice-atoms')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.cameraOptics.sliceAffectAtoms = Boolean(ev.target.checked); })
    );
    q('#fs-fog-enabled')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.cameraOptics.fogEnabled = Boolean(ev.target.checked); })
    );
    q('#fs-fog-color')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.cameraOptics.fogColor = ev.target.value; })
    );
    bindRangePair('fs-fog-front', () => 'cameraOptics.fogFrontIntensity', {
      digits: 2,
      extraMutate: (d) => { d.cameraOptics.fogEnabled = true; },
    });
    bindRangePair('fs-fog-back', () => 'cameraOptics.fogBackIntensity', {
      digits: 2,
      extraMutate: (d) => { d.cameraOptics.fogEnabled = true; },
    });
    bindRangePair('fs-fog-clear', () => 'cameraOptics.fogClearHalfWidth', {
      digits: 1,
      extraMutate: (d) => { d.cameraOptics.fogEnabled = true; },
    });

    // Camera bookmarks (X03)
    q('#fs-btn-save-cam-bm')?.addEventListener('click', () => {
      const snap = captureCameraSnapshot?.();
      if (!snap) return;
      mutateDraft((d) => {
        const list = Array.isArray(d.cameraOptics.savedCameras) ? d.cameraOptics.savedCameras : [];
        if (list.length >= 12) list.shift();
        list.push({
          id: `cam-${Date.now()}`,
          name: `View ${list.length + 1}`,
          ...snap,
          rollDeg: d.cameraOptics.rollDeg || 0,
        });
        d.cameraOptics.savedCameras = list;
      });
    });
    q('#fs-cam-bm-list')?.addEventListener('click', (ev) => {
      const del = ev.target.closest?.('[data-fs-cam-bm-del]');
      if (del) {
        const idx = parseInt(del.dataset.fsCamBmDel, 10);
        mutateDraft((d) => { d.cameraOptics.savedCameras.splice(idx, 1); });
        return;
      }
      const jmp = ev.target.closest?.('[data-fs-cam-bm]');
      if (jmp) {
        const idx = parseInt(jmp.dataset.fsCamBm, 10);
        const bm = getDraft().cameraOptics.savedCameras?.[idx];
        if (bm) onApplyCameraSnapshot?.(bm);
      }
    });

    // GROUP 6: RENDER, POST-FX, OUTPUT & VARIANTS (U42..U48, X04, X06, X08)
    bindRangePair('fs-pt-samples', () => 'render.samples', { digits: 0 });
    bindRangePair('fs-pt-bounces', () => 'render.maxBounces', { digits: 0 });
    bindRangePair('fs-pt-trans-bounces', () => 'render.maxTransparentBounces', { digits: 0 });
    bindRangePair('fs-pt-sss-bounces', () => 'render.maxSubsurfaceBounces', { digits: 0 });
    bindRangePair('fs-pt-clamp', () => 'render.clampIndirect', { digits: 1 });
    bindRangePair('fs-pt-glossy', () => 'render.filterGlossyFactor', { digits: 2 });
    bindRangePair('fs-pt-scale', () => 'render.previewScale', { digits: 2 });
    bindRangePair('fs-pt-budget', () => 'render.adaptiveFrameBudgetMs', { digits: 0 });
    q('#fs-pt-adaptive')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.render.adaptivePreview = Boolean(ev.target.checked); })
    );
    q('#fs-pt-oidn')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.render.oidnEnabled = Boolean(ev.target.checked); })
    );
    q('#fs-pt-oidn-mode')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.render.oidnCompareMode = ev.target.value; })
    );
    bindRangePair('fs-pt-oidn-split', () => 'render.oidnSplitPos', {
      digits: 2,
      debounceMs: 30,
      extraMutate: (d) => {
        d.render.oidnEnabled = true;
        d.render.oidnCompareMode = 'split';
      },
    });

    q('#fs-fx-tonemap')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.postFx.toneMapping = ev.target.value; })
    );
    bindRangePair('fs-fx-exposure', () => 'postFx.exposure', { digits: 2 });
    bindRangePair('fs-fx-wb', () => 'postFx.whiteBalanceK', { digits: 0, debounceMs: 30 });
    bindRangePair('fs-fx-contrast', () => 'postFx.contrast', { digits: 2, debounceMs: 30 });
    bindRangePair('fs-fx-saturation', () => 'postFx.saturation', { digits: 2, debounceMs: 30 });
    q('#fs-fx-bloom-on')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.postFx.bloomEnabled = Boolean(ev.target.checked); })
    );
    bindRangePair('fs-fx-bloom-int', () => 'postFx.bloomIntensity', {
      digits: 2,
      debounceMs: 40,
      extraMutate: (d) => { d.postFx.bloomEnabled = true; },
    });
    bindRangePair('fs-fx-bloom-thr', () => 'postFx.bloomThreshold', {
      digits: 2,
      debounceMs: 40,
      extraMutate: (d) => { d.postFx.bloomEnabled = true; },
    });
    bindRangePair('fs-fx-vignette', () => 'postFx.vignetteIntensity', { digits: 2, debounceMs: 30 });

    q('#fs-out-w')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.postFx.exportWidth = Math.max(640, Math.min(8192, Math.round(Number(ev.target.value) || 1920))); })
    );
    q('#fs-out-h')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.postFx.exportHeight = Math.max(480, Math.min(8192, Math.round(Number(ev.target.value) || 1080))); })
    );
    q('#fs-out-dpi')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.postFx.exportDpi = Math.max(72, Math.min(600, Math.round(Number(ev.target.value) || 300))); })
    );
    q('#fs-out-labels')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.postFx.includeLabels = Boolean(ev.target.checked); })
    );
    q('#fs-aux-albedo')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.postFx.exportAuxPasses.albedo = Boolean(ev.target.checked); })
    );
    q('#fs-aux-normal')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.postFx.exportAuxPasses.normal = Boolean(ev.target.checked); })
    );
    q('#fs-aux-depth')?.addEventListener('change', (ev) =>
      mutateDraft((d) => { d.postFx.exportAuxPasses.depth = Boolean(ev.target.checked); })
    );
    q('#fs-btn-export-png')?.addEventListener('click', () => {
      const pf = getDraft().postFx;
      onExportPng?.({
        width: pf.exportWidth,
        height: pf.exportHeight,
        dpi: pf.exportDpi,
        samples: getDraft().render.samples,
      });
    });
    q('#fs-btn-export-aux')?.addEventListener('click', () => {
      const pf = getDraft().postFx;
      const passes = Object.entries(pf.exportAuxPasses || {})
        .filter(([, on]) => on)
        .map(([k]) => k);
      onExportAuxPasses?.({
        width: Math.min(2048, pf.exportWidth),
        height: Math.min(2048, pf.exportHeight),
        passes: passes.length ? passes : ['albedo', 'normal', 'depth'],
      });
    });

    // Named Variants (X04)
    q('#fs-btn-save-variant')?.addEventListener('click', () => {
      const nameIn = q('#fs-variant-name');
      const vName = String(nameIn?.value || '').trim() || `Variant ${(getDraft().variants?.length || 0) + 1}`;
      if (nameIn) nameIn.value = '';
      mutateDraft((d) => {
        const snap = deepClone({
          targets: d.targets,
          lighting: { ...d.lighting, hdriCustomDataUrl: null },
          postFx: d.postFx,
        });
        d.variants = [...(d.variants || []).slice(-11), { id: `var-${Date.now()}`, name: vName, snapshot: snap }];
      });
    });
    q('#fs-variant-list')?.addEventListener('click', (ev) => {
      const del = ev.target.closest?.('[data-fs-variant-del]');
      if (del) {
        const idx = parseInt(del.dataset.fsVariantDel, 10);
        mutateDraft((d) => { d.variants.splice(idx, 1); });
        return;
      }
      const btn = ev.target.closest?.('[data-fs-variant]');
      if (btn) {
        const idx = parseInt(btn.dataset.fsVariant, 10);
        const v = getDraft().variants?.[idx];
        if (!v?.snapshot) return;
        mutateDraft((d) => {
          d.targets = deepClone(v.snapshot.targets);
          d.lighting = { ...d.lighting, ...deepClone(v.snapshot.lighting) };
          d.postFx = deepClone(v.snapshot.postFx);
        });
        showNotice(`Applied variant "${v.name}".`, 'ok');
      }
    });
  };

  const resetDocumentSession = () => {
    stopWindPreview();
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    undoStack = [];
    redoStack = [];
    dragBeforeSnap = null;
    activeDragRangeId = null;
    copiedLayer = null;
    pendingEntryAction = null;
    activeLightIdx = 0;
    abSnapA = null;
    abSnapB = null;
    abMode = 'off';
    abSplitPos = 0.5;
    if (clickFocusArmed) {
      clickFocusArmed = false;
      onToggleClickToFocus?.(false);
    }
    const cfBtn = q('#fs-btn-click-focus');
    if (cfBtn) cfBtn.classList.remove('active');
    const banner = q('#fs-unsaved-banner');
    if (banner) banner.style.display = 'none';
    const pasteBtn = q('#fs-btn-paste-layer');
    if (pasteBtn) pasteBtn.disabled = true;
    const abSel = q('#fs-ab-mode');
    if (abSel) abSel.value = 'off';
    const abSlider = q('#fs-ab-split-slider');
    if (abSlider) {
      abSlider.value = '0.50';
      abSlider.style.display = 'none';
    }
    const abStatus = q('#fs-ab-status');
    if (abStatus) abStatus.textContent = 'No snapshots';
    onSetAbCompareOverlay?.({ mode: 'off', snapA: null, snapB: null, splitPos: 0.5 });
    onSetCameraGuides?.('none');
    showNotice('');
    updateUndoRedoButtons();
  };

  return {
    bind,
    sync,
    resetDocumentSession,
    stopWindPreview,
    isWindPreviewRunning: () => windPreviewRunning,
    updateTelemetry,
    undo: () => q('#fs-btn-undo')?.click(),
    redo: () => q('#fs-btn-redo')?.click(),
    getHistoryCounts: () => ({ undo: undoStack.length, redo: redoStack.length }),
    getAbState: () => ({ hasA: Boolean(abSnapA), hasB: Boolean(abSnapB), mode: abMode, splitPos: abSplitPos }),
    getControlRegistry: () => FREESTYLE_CONTROL_REGISTRY,
    dispose: () => {
      resetDocumentSession();
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('pointerup', onWindowPointerRelease, true);
        window.removeEventListener('pointercancel', onWindowPointerRelease, true);
      }
    },
  };
}
