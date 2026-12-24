// SPDX-License-Identifier: Apache-2.0
// Studio Render dual-mode switcher (Scientific Visualization vs Artistic Visualization)
// and 12-style Artistic Materials gallery + Fur & Wool / style-specific inspector controller.

import {
  ARTISTIC_QUALITY_LIST,
  ARTISTIC_STYLES,
  ARTISTIC_TARGET_IDS,
  ARTISTIC_TARGET_META,
  CLASSIC_STUDIO_ARTISTIC_PRESETS,
  FUR_CONTROL_SPECS,
  MATERIAL_SUBPRESETS,
  MATERIAL_TEXTURE_LIST,
  createDefaultTargetSettings,
  detectNonScientificOverridesInScientific,
  getArtisticStyleDef,
  hasQuantitativeColorModeActive,
  normalizeArtisticProfile,
} from '@kite-studio/scene';
import {
  renderArtisticSubModeSwitcherHtml,
  renderStudioFreestyleWorkspaceHtml,
} from './studioFreestylePanel.js';

const THUMB_BASE = './artistic-thumbs';

function buildFallbackSwatchStyle(swatches) {
  const c0 = swatches?.[0] || '#18A595';
  const c1 = swatches?.[1] || '#FF9A6E';
  const c2 = swatches?.[2] || '#0B1A36';
  return `background: radial-gradient(circle at 68% 36%, ${c1} 0%, ${c1} 19%, transparent 21%), radial-gradient(circle at 46% 52%, ${c0} 0%, ${c0} 42%, ${c2} 84%);`;
}

/**
 * Renders the sticky dual-mode radio switcher placed at the very top of `#panel-studio`
 * before the first settings card.
 */
export function renderStudioModeSwitcherHtml({ escapeHtml, initialMode = 'scientific' } = {}) {
  const esc = escapeHtml || ((s) => String(s ?? ''));
  const isArt = initialMode === 'artistic';
  return `
    <div class="kite-studio-mode-bar" id="studio-mode-bar">
      <div class="kite-studio-mode-head">
        <span class="kite-studio-mode-heading">Studio Render</span>
        <span class="kite-badge ${isArt ? 'accent' : 'ok'}" id="studio-mode-badge">${isArt ? 'Artistic' : 'Scientific'}</span>
      </div>
      <div class="kite-studio-mode-group" id="studio-mode-radiogroup" role="radiogroup" aria-label="Studio Render Visualization Mode">
        <button
          id="btn-studio-mode-scientific"
          class="kite-studio-mode-btn ${!isArt ? 'active' : ''}"
          type="button"
          role="radio"
          aria-checked="${!isArt ? 'true' : 'false'}"
          tabindex="${!isArt ? '0' : '-1'}"
          data-studio-mode="scientific"
        >
          <span class="kite-studio-mode-dot" aria-hidden="true">${!isArt ? '●' : '○'}</span>
          <span class="kite-studio-mode-text">${esc('Scientific Visualization')}</span>
        </button>
        <button
          id="btn-studio-mode-artistic"
          class="kite-studio-mode-btn ${isArt ? 'active' : ''}"
          type="button"
          role="radio"
          aria-checked="${isArt ? 'true' : 'false'}"
          tabindex="${isArt ? '0' : '-1'}"
          data-studio-mode="artistic"
        >
          <span class="kite-studio-mode-dot" aria-hidden="true">${isArt ? '●' : '○'}</span>
          <span class="kite-studio-mode-text">${esc('Artistic Visualization')}</span>
        </button>
      </div>
    </div>
  `;
}

/**
 * Renders the Scientific Visualization compact status & reset card (shown only in Scientific mode)
 * and the Artistic Visualization 12-style gallery & Fur/Material controls card (shown only in Artistic mode).
 */
export function renderStudioModeCardsHtml({ escapeHtml, initialAppearance = null } = {}) {
  const esc = escapeHtml || ((s) => String(s ?? ''));
  const mode = initialAppearance?.studioMode === 'artistic' ? 'artistic' : 'scientific';
  const profile = normalizeArtisticProfile(initialAppearance?.artisticProfile);
  const style = getArtisticStyleDef(profile.styleId);
  const charCtrl = style.characteristicControl;
  const charVal = profile.styleParams?.[charCtrl.key] ?? charCtrl.defaultValue;

  return `
    <section class="kite-card kite-sci-mode-card" id="studio-scientific-mode-card" ${mode === 'scientific' ? '' : 'style="display:none"'}>
      <div class="kite-card-header">
        <span class="kite-card-title">Scientific Visualization Profile</span>
        <button id="btn-reset-scientific-mode" class="kite-chip xs" type="button" title="Reset only Scientific Visualization materials and neutral lighting">Reset Scientific</button>
      </div>
      <div class="kite-cap-info" id="studio-sci-mode-desc">
        Texture-free neutral shading, pure white illumination, zero artistic fibers, SSS, glass, or tint bias. Quantitative scales (SASA, ESP, MLP, pLDDT, CPK) and labels remain protected.
      </div>
      <div id="studio-sci-quant-notice" class="kite-art-notice ok" style="display:none;margin-top:6px;">
        <strong>Quantitative Color Protection:</strong> Specular glare, procedural grain, colored lighting, and depth fog are suppressed so identical numeric values render identically.
      </div>
      <div id="studio-sci-legacy-override-banner" class="kite-art-notice warn" style="display:none;margin-top:6px;">
        <span id="studio-sci-legacy-override-text">Project contains artistic styling; displayed neutrally in Scientific mode.</span>
        <div style="display:flex;gap:4px;flex-shrink:0;">
          <button id="btn-sci-switch-to-artistic" class="kite-chip xs active" type="button">Switch to Artistic</button>
          <button id="btn-sci-clean-reset" class="kite-chip xs" type="button">Reset to Scientific</button>
        </div>
      </div>
    </section>

    <section class="kite-card kite-art-mode-card" id="studio-artistic-card" ${mode === 'artistic' ? '' : 'style="display:none"'}>
      <div class="kite-card-header kite-art-card-header">
        <span class="kite-card-title" id="studio-art-card-title">${profile.subMode === 'freestyle' ? 'Artistic Freestyle Studio' : 'Artistic Materials (12)'}</span>
        <div class="kite-art-header-actions">
          <span class="kite-badge accent kite-art-active-badge" id="studio-art-active-badge">${esc(profile.subMode === 'freestyle' ? 'Freestyle' : style.displayName)}</span>
          <button id="btn-reset-artistic-mode" class="kite-chip xs" type="button" title="Reset only Artistic Visualization settings back to 01 · Fur & Wool">Reset Artistic</button>
        </div>
      </div>

      ${renderArtisticSubModeSwitcherHtml({ subMode: profile.subMode })}
      ${renderStudioFreestyleWorkspaceHtml({ initialDraft: profile.freestyle, visible: profile.subMode === 'freestyle' })}

      <div id="studio-art-presets-body" ${profile.subMode === 'freestyle' ? 'style="display:none"' : ''}>
      <div id="studio-art-empty-notice" class="kite-art-notice warn" style="display:none">
        No molecular structure loaded yet. Open a PDB/CIF file or choose a sample structure to render this artistic look.
      </div>
      <div id="studio-art-hidden-ligand-notice" class="kite-art-notice info" style="display:none">
        <span>Ligand is currently hidden in this scene.</span>
        <button id="btn-art-show-ligand" class="kite-chip xs active" type="button">Show ligand</button>
      </div>
      <div id="studio-art-budget-notice" class="kite-art-notice warn" style="display:none"></div>
      <div id="studio-art-legacy-recall-row" class="kite-art-notice info" style="display:none">
        <span id="studio-art-legacy-recall-text">Saved legacy cinematic look available from this project.</span>
        <button id="btn-art-recall-legacy" class="kite-chip xs" type="button">Recall Legacy Look</button>
      </div>

      <div class="kite-art-gallery" id="studio-art-gallery" role="listbox" aria-label="Artistic Material Styles">
        ${ARTISTIC_STYLES.map((s) => {
          const active = s.id === profile.styleId && !profile.legacyPresetId;
          return `
            <button
              type="button"
              class="kite-art-card ${active ? 'active' : ''}"
              data-art-style="${esc(s.id)}"
              role="option"
              aria-selected="${active ? 'true' : 'false'}"
              title="${esc(`${s.displayName} — ${s.tagline}`)}"
            >
              <span class="kite-art-thumb-wrap" style="${buildFallbackSwatchStyle(s.swatches)}">
                <img
                  class="kite-art-thumb"
                  src="${THUMB_BASE}/${esc(s.thumbnailFile)}"
                  alt="${esc(s.displayName)}"
                  loading="lazy"
                  onerror="this.style.display='none'"
                />
                <span class="kite-art-num">${String(s.order).padStart(2, '0')}</span>
              </span>
              <span class="kite-art-card-name">${esc(s.shortTitle)}</span>
            </button>
          `;
        }).join('')}
      </div>

      <div class="kite-art-summary" id="studio-art-summary">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
          <div class="kite-art-summary-title" id="studio-art-summary-title">${esc(style.displayName)}</div>
          <button id="btn-art-edit-in-freestyle" class="kite-chip xs active" type="button" title="Convert this Preset 1:1 into Artistic Freestyle Studio for full manual control">Edit in Freestyle &#8599;</button>
        </div>
        <div class="kite-art-summary-desc" id="studio-art-summary-desc">${esc(style.distinguishingFeature)}</div>
        <div class="kite-art-summary-meta" id="studio-art-summary-meta">Artistic palette (decorative, non-quantitative) · Quality: Balanced</div>
      </div>

      <div class="kite-art-classic-box" id="studio-art-classic-library">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:5px;">
          <span class="kite-section-label" style="margin:0;">Classic Studio Looks (6) &amp; Material Library (72)</span>
          <span class="kite-badge" id="studio-art-classic-badge">SSS · Glass · Metal · Stone</span>
        </div>
        <div class="kite-classic-swatch-grid" id="studio-art-classic-looks-grid" aria-label="Classic Studio Looks">
          ${CLASSIC_STUDIO_ARTISTIC_PRESETS.map((cp) => {
            const active = profile.legacyPresetId === cp.id;
            return `<button type="button" class="kite-classic-swatch-btn ${active ? 'active' : ''}" data-art-classic-look="${esc(cp.id)}" title="${esc(cp.label)}"><span class="kite-classic-swatch-dot" style="background:linear-gradient(135deg,${esc(cp.swatch)} 0%,${esc(cp.accent)} 100%)"></span><span>${esc(cp.shortLabel)}</span></button>`;
          }).join('')}
        </div>
        <div class="kite-prep-grid" style="margin-top:6px;">
          <div class="kite-field">
            <label for="studio-art-classic-target">Apply Finish To</label>
            <select id="studio-art-classic-target" class="kite-select-sm">
              <option value="surface" selected>Protein Surface</option>
              <option value="ligand">Ligand</option>
              <option value="cartoon">Protein Cartoon</option>
              <option value="pocket">Pocket Residues</option>
            </select>
          </div>
          <div class="kite-field">
            <label for="studio-art-classic-family">Material Family (12 · 72 Finishes)</label>
            <select id="studio-art-classic-family" class="kite-select-sm">
              ${MATERIAL_TEXTURE_LIST.map((m) => {
                const cnt = (MATERIAL_SUBPRESETS[m.id] || []).length;
                return `<option value="${esc(m.id)}" ${m.id === 'organic-sss' ? 'selected' : ''}>${esc(m.label)} (${cnt})</option>`;
              }).join('')}
            </select>
          </div>
        </div>
        <div class="kite-classic-swatch-grid" id="studio-art-classic-sub-grid" style="margin-top:6px;" aria-label="Classic Material Finishes">
          ${(MATERIAL_SUBPRESETS['organic-sss'] || []).map((sp) => {
            const sw = sp.swatch || sp.color || '#ebd8be';
            const ac = sp.accent || sw;
            return `<button type="button" class="kite-classic-swatch-btn" data-art-classic-mat="organic-sss" data-art-classic-sub="${esc(sp.id)}" title="${esc(sp.label)}"><span class="kite-classic-swatch-dot" style="background:linear-gradient(135deg,${esc(sw)} 0%,${esc(ac)} 100%)"></span><span>${esc(sp.shortLabel || sp.label)}</span></button>`;
          }).join('')}
        </div>
      </div>

      <div class="kite-art-primary-box">
        <div class="kite-field" id="studio-art-char-field">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
            <label for="studio-art-char-slider" id="studio-art-char-label">${esc(charCtrl.label)} (<span id="studio-art-char-val">${charVal}${esc(charCtrl.unit)}</span>)</label>
            <button id="btn-art-char-reset" class="kite-chip xs" type="button" title="Reset characteristic parameter">Reset</button>
          </div>
          <input
            id="studio-art-char-slider"
            class="kite-range"
            type="range"
            min="${charCtrl.min}"
            max="${charCtrl.max}"
            step="${charCtrl.step}"
            value="${charVal}"
          />
        </div>

        <div class="kite-prep-grid" style="margin-top:6px;">
          <div class="kite-field">
            <label for="studio-art-quality">Detail Quality</label>
            <select id="studio-art-quality" class="kite-select-sm">
              ${ARTISTIC_QUALITY_LIST.map(
                (q) =>
                  `<option value="${esc(q.id)}" ${q.id === profile.quality ? 'selected' : ''}>${esc(q.label)} (${esc(q.estimatedCost)})</option>`
              ).join('')}
            </select>
          </div>
          <div class="kite-field">
            <label for="studio-art-seed">Visual Seed</label>
            <div style="display:flex;gap:4px;">
              <input id="studio-art-seed" class="kite-input-sm" type="number" min="0" max="999999" step="1" value="${profile.seed}" style="width:100%;" />
              <button id="btn-art-seed-rand" class="kite-chip xs" type="button" title="Pick new deterministic seed">🎲</button>
            </div>
          </div>
        </div>

        <div class="kite-check-row" style="margin-top:6px;display:flex;flex-wrap:wrap;gap:8px;justify-content:space-between;">
          <label class="kite-check-label">
            <input id="studio-art-override-vis" type="checkbox" checked />
            <span>Override component visibility on style change</span>
          </label>
          <label class="kite-check-label">
            <input id="studio-art-show-labels" type="checkbox" ${profile.includeLabels ? 'checked' : ''} />
            <span>Show real data labels</span>
          </label>
          <label class="kite-check-label" title="Carve a cutout window around the ligand to expose buried binding pockets (off by default to keep the exact Scientific cavity)">
            <input id="studio-art-carve-ligand" type="checkbox" ${profile.carveLigandCavity ? 'checked' : ''} />
            <span>Expose ligand (carve cavity)</span>
          </label>
        </div>
      </div>

      <div class="kite-art-targets-box" id="studio-art-targets-box">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:6px;">
          <span class="kite-section-label" style="margin:0;">Target Layers</span>
          <label class="kite-check-label" style="font-size:11px;gap:4px;" title="Synchronize fiber & density edits across Protein Surface and Ligand Atoms">
            <input id="studio-art-link-targets" type="checkbox" ${profile.linkTargets ? 'checked' : ''} />
            <span>Link targets</span>
          </label>
        </div>
        <div class="kite-art-target-tabs" id="studio-art-target-tabs" role="tablist" aria-label="Artistic Target Layer">
          ${ARTISTIC_TARGET_IDS.map((tid, idx) => {
            const meta = ARTISTIC_TARGET_META[tid];
            return `<button type="button" class="kite-chip sm ${idx === 0 ? 'active' : ''}" data-art-target="${esc(tid)}" role="tab" aria-selected="${idx === 0 ? 'true' : 'false'}">${esc(meta.label)}</button>`;
          }).join('')}
        </div>
        <div class="kite-art-target-editor" id="studio-art-target-editor">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin:6px 0;">
            <label class="kite-check-label">
              <input id="studio-art-target-enabled" type="checkbox" checked />
              <span id="studio-art-target-enabled-label">Enable Artistic Effect on Protein Surface</span>
            </label>
            <button id="btn-art-target-reset" class="kite-chip xs" type="button">Reset Target</button>
          </div>
          <div class="kite-prep-grid">
            <div class="kite-field">
              <label for="studio-art-target-colormode">Color Source</label>
              <select id="studio-art-target-colormode" class="kite-select-sm">
                <option value="artistic">Artistic Palette</option>
                <option value="scientific">Scientific Color (CPK / Scale)</option>
              </select>
            </div>
            <div class="kite-field">
              <label>Root / Tip Color</label>
              <div style="display:flex;gap:6px;align-items:center;">
                <input id="studio-art-root-color" class="kite-color-swatch" type="color" value="${esc(profile.targets.proteinSurface.rootColor)}" title="Root Color" />
                <input id="studio-art-tip-color" class="kite-color-swatch" type="color" value="${esc(profile.targets.proteinSurface.tipColor)}" title="Tip Color" />
              </div>
            </div>
          </div>
        </div>
      </div>

      <details class="kite-art-advanced" id="studio-art-advanced">
        <summary class="kite-art-advanced-summary">Advanced Fiber, Yarn, Wind &amp; Camera Optics</summary>
        <div class="kite-tune-grid" style="margin-top:8px;">
          <div class="kite-field" id="art-adv-length-wrap">
            <label for="art-fur-length">Fiber Length (<span id="art-fur-length-val">0.68</span> Å)</label>
            <input id="art-fur-length" class="kite-range" type="range" min="${FUR_CONTROL_SPECS.fiberLength.min}" max="${FUR_CONTROL_SPECS.fiberLength.max}" step="${FUR_CONTROL_SPECS.fiberLength.step}" value="${profile.targets.proteinSurface.fiberLength}" />
          </div>
          <div class="kite-field" id="art-adv-density-wrap">
            <label for="art-fur-density">Density (<span id="art-fur-density-val">0.92</span>×)</label>
            <input id="art-fur-density" class="kite-range" type="range" min="${FUR_CONTROL_SPECS.density.min}" max="${FUR_CONTROL_SPECS.density.max}" step="${FUR_CONTROL_SPECS.density.step}" value="${profile.targets.proteinSurface.density}" />
          </div>
          <div class="kite-field" id="art-adv-thickness-wrap">
            <label for="art-fur-thickness">Thickness (<span id="art-fur-thickness-val">0.068</span> Å)</label>
            <input id="art-fur-thickness" class="kite-range" type="range" min="${FUR_CONTROL_SPECS.thickness.min}" max="${FUR_CONTROL_SPECS.thickness.max}" step="${FUR_CONTROL_SPECS.thickness.step}" value="${profile.targets.proteinSurface.thickness}" />
          </div>
          <div class="kite-field" id="art-adv-curl-wrap">
            <label for="art-fur-curl">Curl (<span id="art-fur-curl-val">0.44</span>)</label>
            <input id="art-fur-curl" class="kite-range" type="range" min="${FUR_CONTROL_SPECS.curl.min}" max="${FUR_CONTROL_SPECS.curl.max}" step="${FUR_CONTROL_SPECS.curl.step}" value="${profile.targets.proteinSurface.curl}" />
          </div>
          <div class="kite-field" id="art-adv-clumping-wrap">
            <label for="art-fur-clumping">Clumping (<span id="art-fur-clumping-val">0.48</span>)</label>
            <input id="art-fur-clumping" class="kite-range" type="range" min="${FUR_CONTROL_SPECS.clumping.min}" max="${FUR_CONTROL_SPECS.clumping.max}" step="${FUR_CONTROL_SPECS.clumping.step}" value="${profile.targets.proteinSurface.clumping}" />
          </div>
          <div class="kite-field" id="art-adv-fuzziness-wrap">
            <label for="art-fur-fuzziness">Fuzziness (<span id="art-fur-fuzziness-val">0.36</span>)</label>
            <input id="art-fur-fuzziness" class="kite-range" type="range" min="${FUR_CONTROL_SPECS.fuzziness.min}" max="${FUR_CONTROL_SPECS.fuzziness.max}" step="${FUR_CONTROL_SPECS.fuzziness.step}" value="${profile.targets.proteinSurface.fuzziness}" />
          </div>
          <div class="kite-field span-2" id="art-adv-yarntwist-wrap">
            <label for="art-yarn-twist">Yarn Twist (<span id="art-yarn-twist-val">1.4</span> turns/Å)</label>
            <input id="art-yarn-twist" class="kite-range" type="range" min="${FUR_CONTROL_SPECS.yarnTwist.min}" max="${FUR_CONTROL_SPECS.yarnTwist.max}" step="${FUR_CONTROL_SPECS.yarnTwist.step}" value="${profile.targets.ligandBonds.yarnTwist}" />
          </div>
        </div>

        <div class="kite-art-subbox">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
            <label class="kite-check-label">
              <input id="art-wind-enabled" type="checkbox" ${profile.wind.enabled ? 'checked' : ''} />
              <span>Wind Animation (static frames stay frozen)</span>
            </label>
            <button id="btn-art-wind-preview" class="kite-chip xs" type="button" ${profile.wind.enabled ? '' : 'disabled'}>Preview Wind</button>
          </div>
          <div class="kite-tune-grid" id="art-wind-controls" style="margin-top:6px;">
            <div class="kite-field">
              <label for="art-wind-strength">Strength (<span id="art-wind-strength-val">${profile.wind.strength.toFixed(2)}</span>)</label>
              <input id="art-wind-strength" class="kite-range" type="range" min="0" max="1" step="0.05" value="${profile.wind.strength}" />
            </div>
            <div class="kite-field">
              <label for="art-wind-speed">Speed (<span id="art-wind-speed-val">${profile.wind.speed.toFixed(1)}</span> Hz)</label>
              <input id="art-wind-speed" class="kite-range" type="range" min="0.2" max="3.0" step="0.1" value="${profile.wind.speed}" />
            </div>
            <div class="kite-field">
              <label for="art-wind-dir">Direction (<span id="art-wind-dir-val">${Math.round(profile.wind.directionDeg)}</span>°)</label>
              <input id="art-wind-dir" class="kite-range" type="range" min="0" max="360" step="5" value="${Math.round(profile.wind.directionDeg)}" />
            </div>
            <div class="kite-field">
              <label for="art-wind-phase">Frame Phase (<span id="art-wind-phase-val">${profile.wind.phaseSec.toFixed(2)}</span> s)</label>
              <input id="art-wind-phase" class="kite-range" type="range" min="0" max="4" step="0.05" value="${profile.wind.phaseSec}" />
            </div>
          </div>
        </div>

        <div class="kite-art-subbox">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
            <label class="kite-check-label">
              <input id="art-dof-enabled" type="checkbox" ${profile.dofEnabled ? 'checked' : ''} />
              <span>Cinematic Depth of Field (Artistic only)</span>
            </label>
          </div>
          <div class="kite-field" style="margin-top:4px;">
            <label for="art-dof-fstop">Aperture (<span id="art-dof-fstop-val">f/${profile.dofFStop.toFixed(1)}</span>)</label>
            <input id="art-dof-fstop" class="kite-range" type="range" min="1.4" max="16" step="0.2" value="${profile.dofFStop}" ${profile.dofEnabled ? '' : 'disabled'} />
          </div>
        </div>
      </details>
      </div>
    </section>
  `;
}

/**
 * Binds all Studio Mode Switcher & Artistic Materials gallery/control events cleanly,
 * with slider debouncing (fast preview -> single final rebuild on release) and clean teardown.
 */
export function createStudioArtisticPanelController({
  mount,
  getAppearance,
  onSwitchMode,
  onSelectStyle,
  onPatchArtisticProfile,
  onResetScientific,
  onResetArtistic,
  onShowHiddenLigand,
  onRecallLegacyCinematic,
  onSelectClassicPreset,
  onApplyClassicSubPreset,
  onEditInFreestyle,
  onStepWindPhase,
} = {}) {
  let activeTarget = 'proteinSurface';
  let debounceTimer = null;
  let windPreviewTimer = null;
  let windPreviewRunning = false;
  let windPreviewPhase = 0;
  let lastEngineArtisticStats = null;
  let hasStructureState = true;
  let hasLigandAtomsState = true;

  const q = (sel) => mount?.querySelector?.(sel) || null;
  const qAll = (sel) => (mount?.querySelectorAll ? [...mount.querySelectorAll(sel)] : []);

  const btnSci = q('#btn-studio-mode-scientific');
  const btnArt = q('#btn-studio-mode-artistic');
  const modeBadge = q('#studio-mode-badge');
  const sciCard = q('#studio-scientific-mode-card');
  const artCard = q('#studio-artistic-card');
  const artBadge = q('#studio-art-active-badge');
  const btnResetSci = q('#btn-reset-scientific-mode');
  const sciQuantNotice = q('#studio-sci-quant-notice');
  const sciLegacyBanner = q('#studio-sci-legacy-override-banner');
  const sciLegacyText = q('#studio-sci-legacy-override-text');
  const btnSciSwitchToArt = q('#btn-sci-switch-to-artistic');
  const btnSciCleanReset = q('#btn-sci-clean-reset');
  const btnResetArt = q('#btn-reset-artistic-mode');
  const emptyNotice = q('#studio-art-empty-notice');
  const hiddenLigNotice = q('#studio-art-hidden-ligand-notice');
  const btnShowLig = q('#btn-art-show-ligand');
  const budgetNotice = q('#studio-art-budget-notice');
  const legacyRow = q('#studio-art-legacy-recall-row');
  const legacyText = q('#studio-art-legacy-recall-text');
  const btnLegacyRecall = q('#btn-art-recall-legacy');

  const summaryTitle = q('#studio-art-summary-title');
  const summaryDesc = q('#studio-art-summary-desc');
  const summaryMeta = q('#studio-art-summary-meta');

  const charLabel = q('#studio-art-char-label');
  const charSlider = q('#studio-art-char-slider');
  const btnCharReset = q('#btn-art-char-reset');
  const qualitySelect = q('#studio-art-quality');
  const seedInput = q('#studio-art-seed');
  const btnSeedRand = q('#btn-art-seed-rand');
  const overrideVisCb = q('#studio-art-override-vis');
  const showLabelsCb = q('#studio-art-show-labels');
  const carveLigandCb = q('#studio-art-carve-ligand');

  const linkTargetsCb = q('#studio-art-link-targets');
  const targetEnabledCb = q('#studio-art-target-enabled');
  const targetEnabledLabel = q('#studio-art-target-enabled-label');
  const btnTargetReset = q('#btn-art-target-reset');
  const targetColorMode = q('#studio-art-target-colormode');
  const rootColorInput = q('#studio-art-root-color');
  const tipColorInput = q('#studio-art-tip-color');

  const furLength = q('#art-fur-length');
  const furLengthVal = q('#art-fur-length-val');
  const furDensity = q('#art-fur-density');
  const furDensityVal = q('#art-fur-density-val');
  const furThickness = q('#art-fur-thickness');
  const furThicknessVal = q('#art-fur-thickness-val');
  const furCurl = q('#art-fur-curl');
  const furCurlVal = q('#art-fur-curl-val');
  const furClumping = q('#art-fur-clumping');
  const furClumpingVal = q('#art-fur-clumping-val');
  const furFuzziness = q('#art-fur-fuzziness');
  const furFuzzinessVal = q('#art-fur-fuzziness-val');
  const yarnTwist = q('#art-yarn-twist');
  const yarnTwistVal = q('#art-yarn-twist-val');

  const windEnabledCb = q('#art-wind-enabled');
  const btnWindPreview = q('#btn-art-wind-preview');
  const windStrength = q('#art-wind-strength');
  const windStrengthVal = q('#art-wind-strength-val');
  const windSpeed = q('#art-wind-speed');
  const windSpeedVal = q('#art-wind-speed-val');
  const windDir = q('#art-wind-dir');
  const windDirVal = q('#art-wind-dir-val');
  const windPhase = q('#art-wind-phase');
  const windPhaseVal = q('#art-wind-phase-val');

  const dofEnabledCb = q('#art-dof-enabled');
  const dofFStop = q('#art-dof-fstop');
  const dofFStopVal = q('#art-dof-fstop-val');

  const stopWindPreview = ({ restoreFrozen = false } = {}) => {
    const wasRunning = windPreviewRunning || Boolean(windPreviewTimer);
    if (windPreviewTimer) {
      clearInterval(windPreviewTimer);
      windPreviewTimer = null;
    }
    windPreviewRunning = false;
    if (btnWindPreview) {
      btnWindPreview.textContent = 'Preview Wind';
      btnWindPreview.classList.remove('active');
    }
    if (restoreFrozen && wasRunning) {
      const saved = Number(getAppearance?.()?.artisticProfile?.wind?.phaseSec || 0);
      if (windPhase) windPhase.value = saved.toFixed(2);
      if (windPhaseVal) windPhaseVal.textContent = saved.toFixed(2);
      onStepWindPhase?.(null);
    }
  };

  const commitPatch = (mutatorFn, { debounceMs = 0 } = {}) => {
    const run = () => {
      const app = getAppearance?.();
      const cur = normalizeArtisticProfile(app?.artisticProfile);
      const next = mutatorFn(cur);
      if (next) {
        onPatchArtisticProfile?.(next);
      }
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

  const sync = (appearance, { engineArtistic = null, hasStructure = undefined, hasLigandAtoms = undefined } = {}) => {
    if (engineArtistic !== null) lastEngineArtisticStats = engineArtistic;
    if (hasStructure !== undefined) hasStructureState = Boolean(hasStructure);
    if (hasLigandAtoms !== undefined) hasLigandAtomsState = Boolean(hasLigandAtoms);

    const mode = appearance?.studioMode === 'artistic' ? 'artistic' : 'scientific';
    const isArt = mode === 'artistic';
    const profile = normalizeArtisticProfile(appearance?.artisticProfile);
    const style = getArtisticStyleDef(profile.styleId);

    if (!isArt && windPreviewRunning) stopWindPreview();

    if (btnSci) {
      btnSci.classList.toggle('active', !isArt);
      btnSci.setAttribute('aria-checked', !isArt ? 'true' : 'false');
      btnSci.setAttribute('tabindex', !isArt ? '0' : '-1');
      const dot = btnSci.querySelector('.kite-studio-mode-dot');
      if (dot) dot.textContent = !isArt ? '●' : '○';
    }
    if (btnArt) {
      btnArt.classList.toggle('active', isArt);
      btnArt.setAttribute('aria-checked', isArt ? 'true' : 'false');
      btnArt.setAttribute('tabindex', isArt ? '0' : '-1');
      const dot = btnArt.querySelector('.kite-studio-mode-dot');
      if (dot) dot.textContent = isArt ? '●' : '○';
    }
    if (modeBadge) {
      modeBadge.textContent = isArt ? 'Artistic' : 'Scientific';
      modeBadge.className = `kite-badge ${isArt ? 'accent' : 'ok'}`;
    }
    if (sciCard) sciCard.style.display = isArt ? 'none' : '';
    if (artCard) artCard.style.display = isArt ? '' : 'none';

    if (!isArt) {
      if (sciQuantNotice) {
        const quantOn = hasQuantitativeColorModeActive(appearance);
        sciQuantNotice.style.display = quantOn ? '' : 'none';
      }
      if (sciLegacyBanner) {
        const legacyDiag = detectNonScientificOverridesInScientific(appearance);
        sciLegacyBanner.style.display = legacyDiag.hasOverrides ? 'flex' : 'none';
        if (legacyDiag.hasOverrides && sciLegacyText) {
          sciLegacyText.textContent = `Artistic styling stored (${legacyDiag.reasons.slice(0, 2).join(', ')}). Displayed neutrally in Scientific mode.`;
        }
      }
      return;
    }

    const artTitle = q('#studio-art-card-title');
    if (artTitle) {
      artTitle.textContent = profile.subMode === 'freestyle' ? 'Artistic Freestyle Studio' : 'Artistic Materials (12)';
    }
    const activeClassicLook = profile.legacyPresetId
      ? CLASSIC_STUDIO_ARTISTIC_PRESETS.find((cp) => cp.id === profile.legacyPresetId) || null
      : null;
    const activeClassicSurfOv = !activeClassicLook && profile.manualComponentOverrides?.surface?.subPresetId
      ? profile.manualComponentOverrides.surface
      : null;
    const activeClassicSurfMeta = activeClassicSurfOv
      ? (MATERIAL_SUBPRESETS[activeClassicSurfOv.material] || []).find((sp) => sp.id === activeClassicSurfOv.subPresetId) || null
      : null;

    if (artBadge) {
      artBadge.textContent =
        profile.subMode === 'freestyle'
          ? `Freestyle · ${profile.freestyle?.name || 'Custom'}`
          : activeClassicLook
            ? `Classic · ${activeClassicLook.shortLabel}`
            : activeClassicSurfMeta
              ? `Classic · ${activeClassicSurfMeta.shortLabel || activeClassicSurfMeta.label}`
              : profile.legacyPresetId
                ? `Legacy · ${profile.legacyPresetId}`
                : style.displayName;
    }

    // Gallery active state
    for (const btn of qAll('[data-art-style]')) {
      const active = btn.dataset.artStyle === style.id && !profile.legacyPresetId && !profile.manualComponentOverrides?.surface?.subPresetId;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    }
    for (const btn of qAll('[data-art-classic-look]')) {
      btn.classList.toggle('active', btn.dataset.artClassicLook === profile.legacyPresetId);
    }
    const classicTargetSel = q('#studio-art-classic-target');
    const activeClassicCid = classicTargetSel?.value || 'surface';
    const activeSubOv = profile.manualComponentOverrides?.[activeClassicCid];
    for (const btn of qAll('[data-art-classic-sub]')) {
      const match =
        Boolean(activeSubOv?.subPresetId) &&
        btn.dataset.artClassicMat === activeSubOv.material &&
        btn.dataset.artClassicSub === activeSubOv.subPresetId;
      btn.classList.toggle('active', match);
    }

    // Notices
    if (emptyNotice) emptyNotice.style.display = hasStructureState ? 'none' : '';
    const ligVis = Boolean(profile.componentVisibility?.ligand);
    if (hiddenLigNotice) {
      hiddenLigNotice.style.display = hasStructureState && hasLigandAtomsState && !ligVis ? 'flex' : 'none';
    }
    if (budgetNotice) {
      const note = lastEngineArtisticStats?.budgetNotice || null;
      budgetNotice.textContent = note || '';
      budgetNotice.style.display = note ? '' : 'none';
    }
    if (legacyRow) {
      const hasLegacy = Boolean(profile.legacyCinematicBackup?.presetId);
      legacyRow.style.display = hasLegacy ? 'flex' : 'none';
      if (hasLegacy && legacyText) {
        legacyText.textContent = `Legacy project preset "${profile.legacyCinematicBackup.presetId}" preserved.`;
      }
    }

    if (summaryTitle) {
      summaryTitle.textContent = activeClassicLook
        ? `Classic Look · ${activeClassicLook.shortLabel}`
        : activeClassicSurfMeta
          ? `Classic Finish · ${activeClassicSurfMeta.label}`
          : style.displayName;
    }
    if (summaryDesc) {
      summaryDesc.textContent = activeClassicLook
        ? activeClassicLook.label
        : activeClassicSurfMeta
          ? `${activeClassicSurfOv.material} material applied to Protein Surface (click Edit in Freestyle for full volumetric/PBR fine-tuning).`
          : style.distinguishingFeature;
    }
    if (summaryMeta) {
      const strands = (activeClassicLook || activeClassicSurfMeta) ? 0 : Number(lastEngineArtisticStats?.strandCount || 0);
      const qApplied = lastEngineArtisticStats?.appliedQuality || profile.quality;
      const strandText = strands > 0 ? ` · ${strands.toLocaleString()} strands` : '';
      summaryMeta.textContent = `Artistic palette (non-quantitative) · Quality: ${qApplied}${strandText}`;
    }

    // Characteristic control
    const ctrl = style.characteristicControl;
    const rawVal = profile.styleParams?.[ctrl.key] ?? ctrl.defaultValue;
    if (charSlider) {
      charSlider.min = String(ctrl.min);
      charSlider.max = String(ctrl.max);
      charSlider.step = String(ctrl.step);
      charSlider.value = String(rawVal);
    }
    if (charLabel) {
      const disp = ctrl.unit === '%' ? `${Math.round(rawVal * 100)}%` : `${Number(rawVal).toFixed(ctrl.step < 0.1 ? 2 : ctrl.step < 1 ? 1 : 0)}${ctrl.unit ? ` ${ctrl.unit}` : ''}`;
      charLabel.innerHTML = `${ctrl.label} (<span id="studio-art-char-val">${disp}</span>)`;
    }

    if (qualitySelect) qualitySelect.value = profile.quality;
    if (seedInput) seedInput.value = String(profile.seed);
    if (showLabelsCb) showLabelsCb.checked = Boolean(profile.includeLabels);
    if (carveLigandCb) carveLigandCb.checked = Boolean(profile.carveLigandCavity);
    if (linkTargetsCb) linkTargetsCb.checked = Boolean(profile.linkTargets);

    // Target tabs & editor
    for (const tBtn of qAll('[data-art-target]')) {
      const sel = tBtn.dataset.artTarget === activeTarget;
      tBtn.classList.toggle('active', sel);
      tBtn.setAttribute('aria-selected', sel ? 'true' : 'false');
    }
    const tObj = profile.targets[activeTarget] || profile.targets.proteinSurface;
    const tMeta = ARTISTIC_TARGET_META[activeTarget] || ARTISTIC_TARGET_META.proteinSurface;
    if (targetEnabledCb) targetEnabledCb.checked = Boolean(tObj.enabled);
    if (targetEnabledLabel) targetEnabledLabel.textContent = `Enable Artistic Effect on ${tMeta.label}`;
    if (targetColorMode) targetColorMode.value = tObj.colorSource === 'scientific' ? 'scientific' : 'artistic';
    if (rootColorInput) {
      rootColorInput.value = tObj.rootColor || '#18a595';
      rootColorInput.disabled = tObj.colorSource === 'scientific';
    }
    if (tipColorInput) {
      tipColorInput.value = tObj.tipColor || '#26c4b1';
      tipColorInput.disabled = tObj.colorSource === 'scientific';
    }

    // Advanced Fur/Fiber controls (clearly disabled with reason when irrelevant!)
    const isFiberStyle = style.effectKind === 'fur-wool' || style.effectKind === 'plush';
    const isFiberTarget = activeTarget === 'proteinSurface' || activeTarget === 'ligandAtoms';
    const fibersApplicable = isFiberStyle && isFiberTarget && Boolean(tObj.enabled);
    const yarnApplicable = style.effectKind === 'fur-wool' && Boolean(profile.targets.ligandBonds.enabled);

    const setRangeState = (inputEl, valEl, val, enabled, reason, digits = 2) => {
      if (inputEl) {
        if (val !== undefined) inputEl.value = String(val);
        inputEl.disabled = !enabled;
        inputEl.title = enabled ? '' : reason;
      }
      if (valEl && val !== undefined) {
        valEl.textContent = Number(val).toFixed(digits);
      }
    };
    const fibSrc = isFiberTarget ? tObj : profile.targets.proteinSurface;
    const fibReason = !isFiberStyle
      ? `Fiber controls apply to Fur & Wool and Plush (active: ${style.shortTitle})`
      : !isFiberTarget
        ? 'Fiber controls apply to Protein Surface and Ligand Atoms; use Yarn Twist for Ligand Bonds'
        : `Enable artistic effect on ${tMeta.label} first`;
    setRangeState(furLength, furLengthVal, fibSrc.fiberLength, fibersApplicable, fibReason, 2);
    setRangeState(furDensity, furDensityVal, fibSrc.density, fibersApplicable, fibReason, 2);
    setRangeState(furThickness, furThicknessVal, fibSrc.thickness, fibersApplicable, fibReason, 3);
    setRangeState(furCurl, furCurlVal, fibSrc.curl, fibersApplicable, fibReason, 2);
    setRangeState(furClumping, furClumpingVal, fibSrc.clumping, fibersApplicable && activeTarget === 'proteinSurface', !fibersApplicable ? fibReason : 'Clumping applies to Protein Surface wool tufts', 2);
    setRangeState(furFuzziness, furFuzzinessVal, fibSrc.fuzziness, fibersApplicable, fibReason, 2);
    setRangeState(
      yarnTwist,
      yarnTwistVal,
      profile.targets.ligandBonds.yarnTwist,
      yarnApplicable,
      style.effectKind !== 'fur-wool' ? 'Yarn Twist applies to Fur & Wool braided bonds' : 'Enable Ligand Bonds first',
      1
    );

    const windOn = Boolean(profile.wind?.enabled) && isFiberStyle;
    if (windEnabledCb) {
      windEnabledCb.checked = Boolean(profile.wind?.enabled);
      windEnabledCb.disabled = !isFiberStyle;
      windEnabledCb.title = isFiberStyle ? '' : 'Wind applies to 3D fiber styles (Fur & Wool, Plush)';
    }
    if (btnWindPreview) btnWindPreview.disabled = !windOn;
    setRangeState(windStrength, windStrengthVal, profile.wind?.strength ?? 0.35, windOn, 'Enable Wind first', 2);
    setRangeState(windSpeed, windSpeedVal, profile.wind?.speed ?? 1.0, windOn, 'Enable Wind first', 1);
    setRangeState(windDir, windDirVal, profile.wind?.directionDeg ?? 35, windOn, 'Enable Wind first', 0);
    setRangeState(windPhase, windPhaseVal, profile.wind?.phaseSec ?? 0, windOn, 'Enable Wind first', 2);

    if (dofEnabledCb) dofEnabledCb.checked = Boolean(profile.dofEnabled);
    if (dofFStop) {
      dofFStop.value = String(profile.dofFStop ?? 5.6);
      dofFStop.disabled = !profile.dofEnabled;
    }
    if (dofFStopVal) dofFStopVal.textContent = `f/${Number(profile.dofFStop ?? 5.6).toFixed(1)}`;
  };

  const bind = () => {
    const handleModeClick = (targetMode) => {
      const cur = getAppearance?.();
      if ((cur?.studioMode || 'scientific') === targetMode) {
        return; // MOD-02: clicking already-active mode is an exact no-op
      }
      onSwitchMode?.(targetMode);
    };
    btnSci?.addEventListener('click', () => handleModeClick('scientific'));
    btnArt?.addEventListener('click', () => handleModeClick('artistic'));

    const modeGroup = q('#studio-mode-radiogroup');
    modeGroup?.addEventListener('keydown', (ev) => {
      if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown') {
        ev.preventDefault();
        btnArt?.focus();
        handleModeClick('artistic');
      } else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp') {
        ev.preventDefault();
        btnSci?.focus();
        handleModeClick('scientific');
      } else if (ev.key === 'Home') {
        ev.preventDefault();
        btnSci?.focus();
        handleModeClick('scientific');
      } else if (ev.key === 'End') {
        ev.preventDefault();
        btnArt?.focus();
        handleModeClick('artistic');
      }
    });

    btnResetSci?.addEventListener('click', () => onResetScientific?.());
    btnSciSwitchToArt?.addEventListener('click', () => {
      // AR-05: When switching from a legacy-project Scientific override banner, recall THIS project's
      // own legacyCinematicBackup instead of leaking a prior session's legacy preset!
      const cur = getAppearance?.();
      if (cur?.artisticProfile?.legacyCinematicBackup?.presetId) {
        onRecallLegacyCinematic?.();
      } else {
        onSwitchMode?.('artistic');
      }
    });
    q('#btn-art-edit-in-freestyle')?.addEventListener('click', () => onEditInFreestyle?.());
    btnSciCleanReset?.addEventListener('click', () => onResetScientific?.());
    btnResetArt?.addEventListener('click', () => {
      stopWindPreview();
      onResetArtistic?.();
    });
    btnShowLig?.addEventListener('click', () => onShowHiddenLigand?.());
    btnLegacyRecall?.addEventListener('click', () => onRecallLegacyCinematic?.());

    for (const btn of qAll('[data-art-style]')) {
      btn.addEventListener('click', () => {
        const sid = btn.dataset.artStyle;
        if (!sid) return;
        stopWindPreview();
        onSelectStyle?.(sid, { overrideVisibility: Boolean(overrideVisCb?.checked ?? true) });
      });
    }

    // Classic Studio Looks (6) & Classic Material Library (72 finishes across 12 families)
    for (const btn of qAll('[data-art-classic-look]')) {
      btn.addEventListener('click', () => {
        const pid = btn.dataset.artClassicLook;
        if (!pid) return;
        stopWindPreview();
        onSelectClassicPreset?.(pid);
      });
    }
    const renderClassicSubGrid = (familyId) => {
      const grid = q('#studio-art-classic-sub-grid');
      if (!grid) return;
      const list = MATERIAL_SUBPRESETS[familyId] || MATERIAL_SUBPRESETS['organic-sss'] || [];
      grid.innerHTML = list
        .map((sp) => {
          const sw = sp.swatch || sp.color || '#ebd8be';
          const ac = sp.accent || sw;
          const lbl = String(sp.shortLabel || sp.label).replace(/&/g, '&amp;').replace(/</g, '&lt;');
          const ttl = String(sp.label || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;');
          return `<button type="button" class="kite-classic-swatch-btn" data-art-classic-mat="${familyId}" data-art-classic-sub="${sp.id}" title="${ttl}"><span class="kite-classic-swatch-dot" style="background:linear-gradient(135deg,${sw} 0%,${ac} 100%)"></span><span>${lbl}</span></button>`;
        })
        .join('');
    };
    q('#studio-art-classic-family')?.addEventListener('change', (ev) => {
      renderClassicSubGrid(ev.target.value);
      sync(getAppearance?.());
    });
    q('#studio-art-classic-target')?.addEventListener('change', () => {
      sync(getAppearance?.());
    });
    q('#studio-art-classic-sub-grid')?.addEventListener('click', (ev) => {
      const btn = ev.target.closest?.('[data-art-classic-sub]');
      if (!btn) return;
      const matId = btn.dataset.artClassicMat;
      const subId = btn.dataset.artClassicSub;
      const cid = q('#studio-art-classic-target')?.value || 'surface';
      if (!matId || !subId) return;
      stopWindPreview();
      onApplyClassicSubPreset?.(cid, matId, subId);
    });

    charSlider?.addEventListener('input', () => {
      const app = getAppearance?.();
      const prof = normalizeArtisticProfile(app?.artisticProfile);
      const ctrl = getArtisticStyleDef(prof.styleId).characteristicControl;
      const v = Number(charSlider.value);
      const valEl = q('#studio-art-char-val');
      if (valEl) {
        valEl.textContent = ctrl.unit === '%' ? `${Math.round(v * 100)}%` : `${v.toFixed(ctrl.step < 0.1 ? 2 : ctrl.step < 1 ? 1 : 0)}${ctrl.unit ? ` ${ctrl.unit}` : ''}`;
      }
      commitPatch((cur) => {
        const next = { ...cur, styleParams: { ...cur.styleParams, [ctrl.key]: v } };
        if (ctrl.key === 'fiberLength') {
          next.targets = {
            ...cur.targets,
            proteinSurface: { ...cur.targets.proteinSurface, fiberLength: v },
            ...(cur.linkTargets
              ? { ligandAtoms: { ...cur.targets.ligandAtoms, fiberLength: Math.max(0.15, v * 0.5) } }
              : {}),
          };
        }
        return next;
      }, { debounceMs: 120 });
    });
    charSlider?.addEventListener('change', () => {
      const app = getAppearance?.();
      const prof = normalizeArtisticProfile(app?.artisticProfile);
      const ctrl = getArtisticStyleDef(prof.styleId).characteristicControl;
      const v = Number(charSlider.value);
      commitPatch((cur) => {
        const next = { ...cur, styleParams: { ...cur.styleParams, [ctrl.key]: v } };
        if (ctrl.key === 'fiberLength') {
          next.targets = {
            ...cur.targets,
            proteinSurface: { ...cur.targets.proteinSurface, fiberLength: v },
            ...(cur.linkTargets
              ? { ligandAtoms: { ...cur.targets.ligandAtoms, fiberLength: Math.max(0.15, v * 0.5) } }
              : {}),
          };
        }
        return next;
      });
    });

    btnCharReset?.addEventListener('click', () => {
      commitPatch((cur) => {
        const ctrl = getArtisticStyleDef(cur.styleId).characteristicControl;
        const next = { ...cur, styleParams: { ...cur.styleParams, [ctrl.key]: ctrl.defaultValue } };
        if (ctrl.key === 'fiberLength') {
          next.targets = {
            ...cur.targets,
            proteinSurface: { ...cur.targets.proteinSurface, fiberLength: ctrl.defaultValue },
          };
        }
        return next;
      });
    });

    qualitySelect?.addEventListener('change', () => {
      commitPatch((cur) => ({ ...cur, quality: qualitySelect.value }));
    });
    seedInput?.addEventListener('change', () => {
      commitPatch((cur) => ({ ...cur, seed: Math.max(0, Math.min(999999, Math.trunc(Number(seedInput.value) || 0))) }));
    });
    btnSeedRand?.addEventListener('click', () => {
      const nextSeed = Math.floor(Math.random() * 999900) + 1;
      commitPatch((cur) => ({ ...cur, seed: nextSeed }));
    });
    showLabelsCb?.addEventListener('change', () => {
      commitPatch((cur) => ({ ...cur, includeLabels: Boolean(showLabelsCb.checked) }));
    });
    carveLigandCb?.addEventListener('change', () => {
      commitPatch((cur) => ({ ...cur, carveLigandCavity: Boolean(carveLigandCb.checked) }));
    });
    linkTargetsCb?.addEventListener('change', () => {
      commitPatch((cur) => ({ ...cur, linkTargets: Boolean(linkTargetsCb.checked) }));
    });

    for (const tBtn of qAll('[data-art-target]')) {
      tBtn.addEventListener('click', () => {
        activeTarget = tBtn.dataset.artTarget || 'proteinSurface';
        sync(getAppearance?.());
      });
    }

    targetEnabledCb?.addEventListener('change', () => {
      commitPatch((cur) => ({
        ...cur,
        targets: {
          ...cur.targets,
          [activeTarget]: { ...cur.targets[activeTarget], enabled: Boolean(targetEnabledCb.checked) },
        },
      }));
    });
    btnTargetReset?.addEventListener('click', () => {
      commitPatch((cur) => ({
        ...cur,
        targets: {
          ...cur.targets,
          [activeTarget]: createDefaultTargetSettings(activeTarget, cur.styleId),
        },
      }));
    });
    targetColorMode?.addEventListener('change', () => {
      const modeVal = targetColorMode.value === 'scientific' ? 'scientific' : 'artistic';
      commitPatch((cur) => ({
        ...cur,
        targets: {
          ...cur.targets,
          [activeTarget]: { ...cur.targets[activeTarget], colorSource: modeVal },
        },
      }));
    });
    rootColorInput?.addEventListener('change', () => {
      commitPatch((cur) => ({
        ...cur,
        targets: {
          ...cur.targets,
          [activeTarget]: { ...cur.targets[activeTarget], rootColor: rootColorInput.value },
        },
      }));
    });
    tipColorInput?.addEventListener('change', () => {
      commitPatch((cur) => ({
        ...cur,
        targets: {
          ...cur.targets,
          [activeTarget]: { ...cur.targets[activeTarget], tipColor: tipColorInput.value },
        },
      }));
    });

    const bindFiberSlider = (el, valEl, key, digits = 2) => {
      const applyVal = (debounceMs) => {
        const v = Number(el.value);
        if (valEl) valEl.textContent = v.toFixed(digits);
        commitPatch((cur) => {
          const tid = activeTarget === 'ligandBonds' ? 'proteinSurface' : activeTarget;
          const nextTargets = {
            ...cur.targets,
            [tid]: { ...cur.targets[tid], [key]: v },
          };
          if (cur.linkTargets) {
            const other = tid === 'proteinSurface' ? 'ligandAtoms' : 'proteinSurface';
            nextTargets[other] = {
              ...cur.targets[other],
              [key]: key === 'fiberLength' ? (other === 'ligandAtoms' ? Math.max(0.15, v * 0.5) : Math.min(1.8, v * 2.0)) : v,
            };
          }
          const nextStyleParams = key === 'fiberLength' && tid === 'proteinSurface'
            ? { ...cur.styleParams, fiberLength: v }
            : cur.styleParams;
          return { ...cur, targets: nextTargets, styleParams: nextStyleParams };
        }, { debounceMs });
      };
      el?.addEventListener('input', () => applyVal(130));
      el?.addEventListener('change', () => applyVal(0));
    };

    bindFiberSlider(furLength, furLengthVal, 'fiberLength', 2);
    bindFiberSlider(furDensity, furDensityVal, 'density', 2);
    bindFiberSlider(furThickness, furThicknessVal, 'thickness', 3);
    bindFiberSlider(furCurl, furCurlVal, 'curl', 2);
    bindFiberSlider(furClumping, furClumpingVal, 'clumping', 2);
    bindFiberSlider(furFuzziness, furFuzzinessVal, 'fuzziness', 2);

    const bindYarnTwist = (debounceMs) => {
      const v = Number(yarnTwist.value);
      if (yarnTwistVal) yarnTwistVal.textContent = v.toFixed(1);
      commitPatch((cur) => ({
        ...cur,
        targets: {
          ...cur.targets,
          ligandBonds: { ...cur.targets.ligandBonds, yarnTwist: v },
        },
      }), { debounceMs });
    };
    yarnTwist?.addEventListener('input', () => bindYarnTwist(130));
    yarnTwist?.addEventListener('change', () => bindYarnTwist(0));

    windEnabledCb?.addEventListener('change', () => {
      if (!windEnabledCb.checked) stopWindPreview();
      commitPatch((cur) => ({ ...cur, wind: { ...cur.wind, enabled: Boolean(windEnabledCb.checked) } }));
    });
    const bindWindSlider = (el, valEl, key, digits = 2) => {
      const run = (debounceMs) => {
        const v = Number(el.value);
        if (valEl) valEl.textContent = v.toFixed(digits);
        commitPatch((cur) => ({ ...cur, wind: { ...cur.wind, [key]: v } }), { debounceMs });
      };
      el?.addEventListener('input', () => run(130));
      el?.addEventListener('change', () => run(0));
    };
    bindWindSlider(windStrength, windStrengthVal, 'strength', 2);
    bindWindSlider(windSpeed, windSpeedVal, 'speed', 1);
    bindWindSlider(windDir, windDirVal, 'directionDeg', 0);
    windPhase?.addEventListener('input', () => {
      const v = Number(windPhase.value);
      if (windPhaseVal) windPhaseVal.textContent = v.toFixed(2);
      onStepWindPhase?.(v);
    });
    windPhase?.addEventListener('change', () => {
      const v = Number(windPhase.value);
      commitPatch((cur) => ({ ...cur, wind: { ...cur.wind, phaseSec: v } }));
    });
    btnWindPreview?.addEventListener('click', () => {
      if (windPreviewRunning) {
        stopWindPreview({ restoreFrozen: true });
        return;
      }
      windPreviewRunning = true;
      windPreviewPhase = Number(windPhase?.value || 0);
      btnWindPreview.textContent = 'Stop Wind';
      btnWindPreview.classList.add('active');
      windPreviewTimer = setInterval(() => {
        windPreviewPhase = (windPreviewPhase + 0.12) % 4.0;
        if (windPhase) windPhase.value = windPreviewPhase.toFixed(2);
        if (windPhaseVal) windPhaseVal.textContent = windPreviewPhase.toFixed(2);
        onStepWindPhase?.(windPreviewPhase);
      }, 280);
    });

    dofEnabledCb?.addEventListener('change', () => {
      commitPatch((cur) => ({ ...cur, dofEnabled: Boolean(dofEnabledCb.checked) }));
    });
    dofFStop?.addEventListener('input', () => {
      const v = Number(dofFStop.value);
      if (dofFStopVal) dofFStopVal.textContent = `f/${v.toFixed(1)}`;
      commitPatch((cur) => ({ ...cur, dofFStop: v }), { debounceMs: 120 });
    });
    dofFStop?.addEventListener('change', () => {
      commitPatch((cur) => ({ ...cur, dofFStop: Number(dofFStop.value) }));
    });
  };

  const resetDocumentSession = () => {
    stopWindPreview();
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
  };

  const dispose = () => {
    resetDocumentSession();
  };

  return {
    bind,
    sync,
    resetDocumentSession,
    stopWindPreview,
    isWindPreviewRunning: () => windPreviewRunning,
    dispose,
    getActiveTarget: () => activeTarget,
    setActiveTarget: (tid) => {
      if (ARTISTIC_TARGET_IDS.includes(tid)) {
        activeTarget = tid;
        sync(getAppearance?.());
      }
    },
  };
}
