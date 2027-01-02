// SPDX-License-Identifier: Apache-2.0
// Workbench HTML shell template mounted into #app.

export function mountWorkbenchShellTemplate($c) {
  $c.mount.innerHTML = `
    <div class="kite-shell ${$c.hideHud ? 'hud-hidden' : ''}${$c.isWebEdition ? ' kite-web-edition' : ''}${$c.isWasmWeb ? ' kite-wasm-web' : ''}">
      <header class="kite-topbar">
        <div class="kite-brand">
          <span class="kite-logo" aria-hidden="true"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="24" height="24"><defs><linearGradient id="ks-topbar-tile" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#16325F"/><stop offset="1" stop-color="#0B1A36"/></linearGradient></defs><rect width="1024" height="1024" rx="241.73" fill="url(#ks-topbar-tile)"/><path d="M385.51 597.47A106.68 106.68 0 0 0 354.27 672.9A172.61 172.61 0 0 1 181.66 845.51" fill="none" stroke="#9DB2D6" stroke-width="21.8" stroke-linecap="round"/><circle cx="303.71" cy="794.95" r="46.17" fill="#FF9A6E"/><circle cx="181.66" cy="845.51" r="28.53" fill="#FFFFFF"/><path d="M399.42 583.56A21.8 21.8 0 0 1 393.62 563.14L487.19 166.75A21.8 21.8 0 0 1 508.4 149.96L811.22 149.96A21.8 21.8 0 0 1 826.63 156.35L828.05 157.76L400.83 584.98Z" fill="#FFFFFF"/><path d="M826.63 156.35A21.8 21.8 0 0 1 833.02 171.76L833.02 247.11A92.33 92.33 0 0 0 833.02 431.78L833.02 474.57A21.8 21.8 0 0 1 816.23 495.79L419.84 589.36A21.8 21.8 0 0 1 399.42 583.56Z" fill="#18A595"/><path d="M849.08 296.78L790.35 339.45L849.08 382.11" fill="none" stroke="#FF9A6E" stroke-width="13.47" stroke-linecap="round" stroke-linejoin="round"/><circle cx="790.35" cy="339.45" r="21.8" fill="#FF9A6E"/><circle cx="849.08" cy="296.78" r="21.8" fill="#FF9A6E"/><circle cx="849.08" cy="382.11" r="21.8" fill="#FF9A6E"/></svg></span>
          <span class="kite-title">KITE Studio</span>
          <span class="kite-badge ${$c.badge.cls}${$c.transportKind === 'tauri-ipc' ? ' kite-badge-desktop-quiet' : ''}" id="transport-badge"${$c.isBrowserWeb ? ' title="All files and analyses run locally in your browser via compiled Rust WebAssembly. Zero data leaves your device."' : ''}>${$c.badge.text}</span>
          ${$c.renderAppUpdateTopbarChipHtml({ desktopOnly: $c.nativeDesktopOnly })}
          ${$c.isWasmWeb ? '<a class="kite-site-link" data-web-ext-link="1" href="https://kitestudio.duzgunlab.com" target="_blank" rel="noopener">&larr; Desktop &amp; Docs</a>' : $c.isWebEdition ? '<a class="kite-site-link" href="../">&larr; kite.assayhub.app</a>' : ''}
        </div>

        <nav class="kite-tabbar" role="tablist" aria-label="Workbench Modes">
          <button class="kite-tab" role="tab" data-tab="docking" id="tab-btn-docking" data-tour-id="topbar.tabDocking">
            <span class="kite-tab-num">1</span>
            <span>Docking</span>
          </button>
          <button class="kite-tab" role="tab" data-tab="analyze" id="tab-btn-analyze" data-tour-id="topbar.tabAnalyze">
            <span class="kite-tab-num">2</span>
            <span>Analyze &amp; 3D</span>
          </button>
          <button class="kite-tab" role="tab" data-tab="studio" id="tab-btn-studio" data-tour-id="topbar.tabStudio">
            <span class="kite-tab-num">3</span>
            <span>Studio Render</span>
          </button>
          <button class="kite-tab" role="tab" data-tab="md" id="tab-btn-md" data-tour-id="topbar.tabMd">
            <span class="kite-tab-num">4</span>
            <span>MD Analysis</span>
          </button>
          <button class="kite-tab" role="tab" data-tab="affinity" id="tab-btn-affinity" data-tour-id="topbar.tabAffinity">
            <span class="kite-tab-num">5</span>
            <span>Affinity</span>
          </button>
        </nav>

        <div class="kite-toolbar-controls">
          <select id="complex-select" data-tour-id="topbar.complexSelect" class="kite-select" aria-label="Protein-Ligand Complex">
            ${$c.complexes
              .map(
                (c) =>
                  `<option value="${$c.escapeHtml(c.id)}" ${c.id === $c.initialComplex ? 'selected' : ''}>${$c.escapeHtml(c.title || c.id)}</option>`
              )
              .join('')}
          </select>

          <button id="btn-topbar-clear-scene" class="kite-btn sm kite-clear-scene-btn" type="button" title="Clear Scene — remove all loaded PDBs, ligands, docking poses, MD sessions &amp; overlays" aria-label="Clear Scene">
            <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 4h11"/><path d="M5.5 4V2.8A.8.8 0 0 1 6.3 2h3.4a.8.8 0 0 1 .8.8V4"/><path d="M4 4l.7 9.1a1 1 0 0 0 1 .9h4.6a1 1 0 0 0 1-.9L12 4"/><path d="M6.8 7v4"/><path d="M9.2 7v4"/></svg>
            <span class="kite-clear-scene-label">Clear</span>
          </button>

          ${$c.renderProjectTopbarControlsHtml({ desktopOnly: $c.desktopOnly })}
          <button id="btn-online-db" class="kite-btn"${$c.desktopOnly} type="button" title="Fetch structures &amp; ligands directly from RCSB PDB, AlphaFold DB, PubChem 3D, or ChEMBL">Online DB</button>
          <button id="btn-script-console-toggle" data-tour-id="topbar.scriptConsole" class="kite-btn sm"${$c.desktopOnly} type="button" aria-pressed="false" title="Toggle KITE Script selection language &amp; command console (Ctrl+\`)">&gt;_ Script</button>

          <div id="ai-menu-wrap" class="kite-topbar-menu-wrap"${$c.nativeDesktopOnly}>
            <button id="btn-ai-menu" data-topbar-menu-trigger="ai-menu-pop" class="kite-btn kite-topbar-menu-trigger kite-ai-menu-trigger"${$c.nativeDesktopOnly} type="button" aria-haspopup="menu" aria-expanded="false" title="AI Assistant (Ctrl+K) &amp; local MCP AI Bridge"><span class="kite-ai-status-dot" aria-hidden="true"></span><span>✦ AI</span><span class="kite-caret" aria-hidden="true">▾</span></button>
            <div id="ai-menu-pop" class="kite-topbar-menu align-right" role="menu" hidden>
              <button id="btn-copilot-chat" data-testid="topbar-copilot-btn" class="kite-topbar-menu-item kite-copilot-top-btn"${$c.nativeDesktopOnly} role="menuitem" type="button" aria-pressed="false" title="Toggle integrated AI Assistant bottom chat bar (Ctrl+K)">✦ AI Assistant</button>
              <div class="kite-topbar-menu-sep" role="separator"></div>
              <button id="btn-ai-bridge" class="kite-topbar-menu-item kite-ai-bridge-btn"${$c.nativeDesktopOnly} role="menuitem" type="button" aria-pressed="false" title="Toggle local AI Harness &amp; MCP Assistant Bridge (defaults OFF)">AI Bridge: OFF</button>
            </div>
          </div>
          <div class="kite-topbar-menu-wrap">
            <button id="btn-export-menu" data-tour-id="topbar.exportMenu" data-topbar-menu-trigger="export-menu-pop" class="kite-btn primary kite-topbar-menu-trigger" type="button" aria-haspopup="menu" aria-expanded="false" title="Export high-resolution Studio PNG or 3D .glb scene">Export <span class="kite-caret" aria-hidden="true">▾</span></button>
            <div id="export-menu-pop" class="kite-topbar-menu align-right" role="menu" hidden>
              <button id="btn-png" class="kite-topbar-menu-item" role="menuitem" type="button" title="Configure &amp; export true high-resolution Studio PNG (1080p, 4K, 300/600 DPI)">
                <span class="kite-menu-item-title">PNG Export…</span>
                <span class="kite-menu-item-sub">1080p, 4K &amp; 300/600 DPI Studio image</span>
              </button>
              <button id="btn-pub-figure" class="kite-topbar-menu-item" role="menuitem" type="button" title="Compose multi-panel 3D Studio + 2D Pocket Diagram journal figure (300/600 DPI PNG or TIFF)">
                <span class="kite-menu-item-title">Publication Figure (A | B)…</span>
                <span class="kite-menu-item-sub">Multi-panel 3D + 2D journal plate (PNG/TIFF)</span>
              </button>
              <button id="btn-glb" class="kite-topbar-menu-item" role="menuitem" type="button" title="Export molecular scene as .glb">
                <span class="kite-menu-item-title">Export .glb</span>
                <span class="kite-menu-item-sub">3D scene for Blender &amp; glTF viewers</span>
              </button>
              <div class="kite-topbar-menu-sep" role="separator"></div>
              <button id="btn-methods-writer" class="kite-topbar-menu-item" role="menuitem" type="button" title="Auto-draft publication Materials &amp; Methods with inline citations and complete BibTeX/RIS references">
                <span class="kite-menu-item-title">Methods &amp; Citations…</span>
                <span class="kite-menu-item-sub">Inline refs + complete BibTeX / RIS bibliography</span>
              </button>
            </div>
          </div>
          ${$c.renderBugReportTopbarBtnHtml()}
        </div>
      </header>

      <div class="kite-workspace" id="kite-workspace">
        <aside class="kite-inspector" id="kite-inspector">
          <div class="kite-mobile-sheet-header" id="mobile-sheet-header">
            <span class="kite-mobile-sheet-grab" aria-hidden="true"></span>
            <span class="kite-mobile-sheet-title" id="mobile-sheet-title">3D &amp; Interaction Controls</span>
            <button id="btn-mobile-sheet-close" class="kite-btn sm" type="button" aria-label="Close controls sheet">Done &times;</button>
          </div>
          <!-- TAB 1: DOCKING (PyRx workflow) -->
          <div class="kite-tab-panel" data-panel="docking" id="panel-docking">
            <div class="kite-dock-mode-bar" id="dock-workflow-mode-bar" role="tablist" aria-label="Docking Workflow Mode">
              <button id="btn-dock-mode-single" class="kite-dock-mode-btn active" type="button" role="tab" aria-selected="true">Single Docking</button>
              <button id="btn-dock-mode-batch" data-tour-id="docking.modeBatch" class="kite-dock-mode-btn"${$c.desktopOnly} type="button" role="tab" aria-selected="false">Batch Docking <span class="kite-dock-mode-pill" id="dock-mode-batch-pill">0</span></button>
            </div>
            <div class="kite-wizard-entry-bar" id="batch-wizard-launch-row" style="display:none;"${$c.nativeDesktopOnly}>
              <button id="btn-open-batch-wizard" class="kite-btn soft sm kite-wizard-entry-btn" type="button" title="Step-by-step guided multi-protein batch docking wizard">&#10022; Setup Wizard</button>
              <span class="kite-wizard-entry-hint">Proteins &rarr; Pockets &rarr; Ligand Groups &rarr; Preflight</span>
            </div>
            ${$c.renderBatchWizardOverlayHtml()}

            <section class="kite-card" id="card-dock-inputs">
              <div class="kite-card-header">
                <span class="kite-card-title-group"><span class="kite-step-num" aria-hidden="true">1</span><span class="kite-card-title" id="dock-inputs-title">Receptor &amp; Target Ligand</span></span>
                <span class="kite-badge" id="ligand-lib-badge">0 ligands</span>
              </div>
              <div class="kite-upload-actions">
                <button id="btn-upload-receptor" class="kite-btn soft sm" type="button">Upload Receptor</button>
                <input id="input-receptor-file" type="file" accept=".pdb,.cif,.mmcif" multiple style="display:none" />
                <button id="btn-upload-ligands" class="kite-btn soft sm" type="button">Add Ligands</button>
                <input id="input-ligand-files" type="file" accept=".sdf,.mol2" multiple style="display:none" />
                <button id="btn-clear-ligands" class="kite-btn sm" type="button" disabled>Clear</button>
              </div>
              <div id="dropzone-files" class="kite-dropzone" tabindex="0">Drop .pdb / .cif receptor or .sdf / .mol2 ligands here</div>
              <div class="kite-quick-lig-box" id="dock-quick-ligand-box">
                <div class="kite-quick-lig-head">
                  <label class="kite-quick-lig-label" for="dock-quick-ligand-input">Quick Fetch 3D (PDB ID, AlphaFold, Drug, CID, or SMILES)</label>
                </div>
                <div class="kite-quick-lig-row">
                  <input
                    id="dock-quick-ligand-input"
                    class="kite-text-input"
                    type="text"
                    placeholder="3sre, P00519, Dasatinib, 5291, or SMILES"
                    autocomplete="off"
                    spellcheck="false"
                    aria-label="Fetch 3D receptor (PDB or AlphaFold ID) or ligand (drug name, PubChem CID, or SMILES)"
                  />
                  <button id="btn-dock-quick-ligand-fetch" class="kite-btn primary sm" type="button" title="Fetch 3D receptor from RCSB PDB / AlphaFold DB or 3D ligand from PubChem (separate multiple queries with ;)">Fetch 3D</button>
                </div>
                <div class="kite-quick-lig-presets" aria-label="Quick PDB and PubChem 3D examples">
                  <span class="kite-quick-lig-hint">Try:</span>
                  <button type="button" class="kite-chip xs" data-quick-lig="1M17" title="Fetch EGFR 1M17 receptor from RCSB PDB">1M17</button>
                  <button type="button" class="kite-chip xs" data-quick-lig="Dasatinib" title="Fetch Dasatinib 3D SDF from PubChem">Dasatinib</button>
                  <button type="button" class="kite-chip xs" data-quick-lig="Imatinib" title="Fetch Imatinib 3D SDF from PubChem">Imatinib</button>
                  <button type="button" class="kite-chip xs" data-quick-lig="Osimertinib" title="Fetch Osimertinib 3D SDF from PubChem">Osimertinib</button>
                  <button type="button" class="kite-chip xs" data-quick-lig="Acetazolamide" title="Fetch Acetazolamide 3D SDF from PubChem">Acetazolamide</button>
                  <button type="button" class="kite-chip xs" id="btn-dock-open-online-hub" title="Open Online DB Hub (RCSB PDB, AlphaFold DB, PubChem 3D, ChEMBL Actives)">More DBs&hellip;</button>
                </div>
                <div id="dock-quick-ligand-status" class="kite-quick-lig-status" role="status" aria-live="polite" style="display:none;"></div>
              </div>
              <div id="dock-single-ligand-row" style="margin-top:6px;">
                <div class="kite-field">
                  <label for="dock-ligand-select">Target Ligand</label>
                  <select id="dock-ligand-select" class="kite-select-sm">
                    <option value="">Bound Crystal Ligand</option>
                  </select>
                </div>
              </div>
              ${$c.renderImportAssignBarHtml()}
              <div class="kite-table-wrap" id="ligand-lib-table-wrap" style="display:none;">
                <table class="kite-table" id="ligand-lib-table">
                  <thead>
                    <tr>
                      <th class="chk"><input id="ligand-select-all" type="checkbox" checked aria-label="Select all ligands" /></th>
                      <th>Ligand</th>
                      <th>Fmt</th>
                      <th class="num">Atoms/Rot</th>
                      <th class="num">MW</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody id="ligand-lib-tbody">
                    <tr><td colspan="6" class="kite-empty-row">Add .sdf or .mol2 ligands for batch virtual screening.</td></tr>
                  </tbody>
                </table>
              </div>
            </section>

            <section class="kite-card" id="card-dock-prep" data-tour-id="docking.prepCard" data-prep-collapsed="0">
              <div class="kite-card-header">
                <span class="kite-card-title">Receptor &amp; Ligand Prep</span>
                <div class="kite-header-actions">
                  <span class="kite-badge" id="prep-status-badge">Inspecting...</span>
                  <button id="btn-prep-details-toggle" class="kite-chip xs" type="button" aria-expanded="true" title="Show or hide receptor preparation details">Hide</button>
                </div>
              </div>
              <div id="prep-compact-summary" class="kite-prep-compact-line">Waiting for Rust receptor inspection...</div>
              <div id="prep-card-body" class="kite-prep-card-body">
              <div class="kite-kv-grid">
                <span class="kite-kv-k">protein heavy atoms</span>
                <span class="kite-kv-v" id="prep-protein-atoms">—</span>
                <span class="kite-kv-k">bound ligand atoms</span>
                <span class="kite-kv-v" id="prep-ligand-atoms">—</span>
                <span class="kite-kv-k">crystal waters (HOH)</span>
                <span class="kite-kv-v" id="prep-water-count">—</span>
                <span class="kite-kv-k">metals / cofactors</span>
                <span class="kite-kv-v" id="prep-metals">None</span>
              </div>
              <div class="kite-callout" id="prep-callout">Waiting for Rust receptor inspection...</div>
              <div id="prep-het-decisions" style="margin-top:6px;display:none;"></div>
              <div id="prep-chemical-audit" data-tour-id="docking.prepChemicalAudit" style="margin-top:6px;display:none;"></div>

              <details id="prep-advanced-details" data-tour-id="docking.prepOptions" class="kite-details" style="margin-top:6px;">
                <summary>Prep Options (Waters, Metals, Coords, pH, Flex)</summary>
                <div class="kite-prep-details">
                  <div class="kite-prep-grid">
                    <div class="kite-field">
                      <label for="prep-water-mode">Waters (HOH)</label>
                      <select id="prep-water-mode" class="kite-select-sm">
                        <option value="strip_bulk" selected>Strip Bulk</option>
                        <option value="retain_bridging">Retain Bridging</option>
                        <option value="retain_all">Retain All</option>
                      </select>
                    </div>
                    <div class="kite-field">
                      <label for="prep-cofactor-mode">Cofactors</label>
                      <select id="prep-cofactor-mode" class="kite-select-sm">
                        <option value="retain_all" selected>Retain All</option>
                        <option value="retain_pocket_only">Pocket Only</option>
                        <option value="strip_all">Strip All</option>
                      </select>
                    </div>
                    <div class="kite-field">
                      <label for="prep-metal-mode">Metals</label>
                      <select id="prep-metal-mode" class="kite-select-sm">
                        <option value="retain_and_coordinate" selected>Retain &amp; Coord</option>
                        <option value="retain_passive">Retain Passive</option>
                        <option value="strip_all">Strip All</option>
                      </select>
                    </div>
                    <div class="kite-field">
                      <label for="prep-protonation-mode">Protonation</label>
                      <select id="prep-protonation-mode" data-tour-id="docking.protonationSelect" class="kite-select-sm">
                        <option value="physiological_ph74" selected>pH 7.4 (Rule-Based)</option>
                        <option value="crystal_as_is">Crystal As-Is</option>
                        <option value="acidic_ph55">Acidic pH 5.5 (Rule-Based)</option>
                        <option value="basic_ph85">Basic pH 8.5 (Rule-Based)</option>
                      </select>
                    </div>
                    <div class="kite-field">
                      <label for="prep-flex-mode">Flex Side Chains</label>
                      <select id="prep-flex-mode" class="kite-select-sm">
                        <option value="rigid" selected>Rigid</option>
                        <option value="pocket_polar_auto">Pocket Polar Auto</option>
                        <option value="explicit_residues">Explicit Residues</option>
                      </select>
                    </div>
                    <div class="kite-field">
                      <label for="prep-flex-residues">Flex Residues</label>
                      <input id="prep-flex-residues" class="kite-text-input mono" type="text" placeholder="A:25, B:82" disabled />
                    </div>
                    <div id="prep-flex-capability-note" class="kite-callout warn" style="display:none;grid-column:1 / -1;font-size:10px;line-height:1.35;margin-top:2px;"></div>
                    <div class="kite-field" style="grid-column:1 / -1;">
                      <label for="prep-lig-coord-mode">Ligand Coords</label>
                      <select id="prep-lig-coord-mode" class="kite-select-sm" title="Controls whether input ligand Cartesian coordinates are kept unchanged or shifted to the GridBox center before docking">
                        <option value="preserve_original" selected>Preserve Original (0 &Aring; shift)</option>
                        <option value="center_in_grid_box">Center in Grid Box</option>
                        <option value="auto_center_if_outside_box">Auto-Center if Outside Box</option>
                      </select>
                    </div>
                  </div>
                  <div class="kite-check-row">
                    <label class="kite-check-label" title="Engine-aware explicit hydrogen handling">
                      <input id="prep-lig-strip-h" type="checkbox" checked />
                      <span>Strip H</span>
                    </label>
                    <label class="kite-check-label">
                      <input id="prep-lig-charges" type="checkbox" checked />
                      <span>Partial Charges</span>
                    </label>
                    <label class="kite-check-label">
                      <input id="prep-lig-torsion" type="checkbox" checked />
                      <span>Torsions</span>
                    </label>
                  </div>
                  <div class="kite-muted" id="prep-lig-strip-h-note" style="font-size:10px;line-height:1.35;margin-top:4px;">
                    KITE Apex requires heavy-atom SDF: unchecking Strip H rejects ligands containing explicit H instead of silently stripping; stereo-defining H (e.g. C=N–H) blocks by default unless confirmed.
                  </div>
                  <label class="kite-check-label" style="margin-top:4px;font-size:10.5px;color:#92400e;" title="Explicit opt-in required to proceed when stripping explicit H removes E/Z or wedged stereo definition; recorded in RunManifest">
                    <input id="prep-lig-allow-lossy-stereo-h" type="checkbox" />
                    <span>Allow lossy stereo-H strip (logged in RunManifest)</span>
                  </label>
                  <div class="kite-summary-meta" id="prep-summary-meta">Waters kept: — · Flex res: none · Rot. bonds: —</div>
                </div>
              </details>
              <div id="dock-stereo-confirm-box" class="kite-callout warn" style="display:none;margin-top:6px;"></div>
              </div>
            </section>

            <section class="kite-card" id="card-dock-gridbox">
              <div class="kite-card-header">
                <span class="kite-card-title-group"><span class="kite-step-num" aria-hidden="true">2</span><span class="kite-card-title">3D Grid Box (&Aring;)</span></span>
                <button id="btn-gridbox-toggle" class="kite-btn sm active" type="button">Box: Visible</button>
              </div>
              <div class="kite-action-row">
                <button id="btn-autobox" data-tour-id="docking.autoBox" class="kite-btn soft sm" type="button">Auto-Box Ligand</button>
                <button id="btn-blindbox" class="kite-btn soft sm" type="button" title="Enclose whole receptor for blind docking">Whole-Receptor (Blind)</button>
                <input id="gridbox-padding" class="kite-num-input" type="number" step="0.5" min="1" max="40" value="4.0" title="Padding (&Aring;) around ligand/receptor" />
              </div>
              <div class="kite-mono-meta" id="gridbox-summary-line" style="margin-top:5px;">Center (0.0, 0.0, 0.0) &middot; Size 20.0 &times; 20.0 &times; 20.0 &Aring;</div>

              <details id="gridbox-coords-details" class="kite-details" style="margin-top:6px;">
                <summary>Fine-Tune Coordinates &amp; Export</summary>
                <div class="kite-action-row" style="margin-bottom:6px;">
                  <button id="btn-export-box-json" class="kite-btn sm" type="button">Export box.json</button>
                  <button id="btn-export-config-txt" class="kite-btn sm" type="button">Export config.txt</button>
                </div>

                <div class="kite-gridbox-section">
                  <div class="kite-gridbox-group-label">Center (Crystal &Aring;)</div>
                  <div class="kite-axis-row">
                    <span class="kite-axis-label x">X</span>
                    <input id="gb-cx-range" class="kite-range" type="range" min="-80" max="80" step="0.2" value="0" />
                    <input id="gb-cx-num" class="kite-num-input" type="number" step="0.2" value="0.0" />
                  </div>
                  <div class="kite-axis-row">
                    <span class="kite-axis-label y">Y</span>
                    <input id="gb-cy-range" class="kite-range" type="range" min="-80" max="80" step="0.2" value="0" />
                    <input id="gb-cy-num" class="kite-num-input" type="number" step="0.2" value="0.0" />
                  </div>
                  <div class="kite-axis-row">
                    <span class="kite-axis-label z">Z</span>
                    <input id="gb-cz-range" class="kite-range" type="range" min="-80" max="80" step="0.2" value="0" />
                    <input id="gb-cz-num" class="kite-num-input" type="number" step="0.2" value="0.0" />
                  </div>

                  <div class="kite-gridbox-group-label">Dimensions (Size &Aring;, up to 200 &Aring;)</div>
                  <div class="kite-axis-row">
                    <span class="kite-axis-label x">X</span>
                    <input id="gb-sx-range" class="kite-range" type="range" min="12" max="150" step="0.5" value="20" />
                    <input id="gb-sx-num" class="kite-num-input" type="number" min="12" max="200" step="0.5" value="20.0" />
                  </div>
                  <div class="kite-axis-row">
                    <span class="kite-axis-label y">Y</span>
                    <input id="gb-sy-range" class="kite-range" type="range" min="12" max="150" step="0.5" value="20" />
                    <input id="gb-sy-num" class="kite-num-input" type="number" min="12" max="200" step="0.5" value="20.0" />
                  </div>
                  <div class="kite-axis-row">
                    <span class="kite-axis-label z">Z</span>
                    <input id="gb-sz-range" class="kite-range" type="range" min="12" max="150" step="0.5" value="20" />
                    <input id="gb-sz-num" class="kite-num-input" type="number" min="12" max="200" step="0.5" value="20.0" />
                  </div>
                </div>
              </details>
            </section>

            ${$c.isWebEdition ? `
              <section class="kite-card highlight" id="web-docking-guide">
                <h2 class="kite-web-guide-title">Desktop App or Local Companion Required for Docking Execution</h2>
                <p class="kite-hint">Prepare your files and define or export the search box here. Use KITE Studio Desktop or a connected local companion to run docking, batch screening and engine diagnostics.</p>
              </section>
            ` : ''}
            <div id="card-dock-engine-home" style="display:none;" aria-hidden="true"></div>
            <section class="kite-card" id="card-dock-engine" data-tour-id="docking.engineCard"${$c.desktopOnly}>
              <div class="kite-card-header">
                <span class="kite-card-title-group"><span class="kite-step-num" aria-hidden="true">3</span><span class="kite-card-title" id="dock-engine-title">${$c.isWasmWeb ? 'Browser Docking (Rust WASM)' : 'Docking Engine'}</span></span>
                <div class="kite-header-actions">
                  <button id="btn-dock-toggle-all-engines" class="kite-chip xs"${$c.nativeDesktopOnly} type="button" style="display:none;" aria-expanded="false" title="Show or hide uninstalled docking engines">+ More</button>
                  <span class="kite-badge ${$c.isWasmWeb ? 'ok' : 'accent'}" id="dock-engine-badge">${$c.isWasmWeb ? 'Vina WASM' : 'KITE Apex'}</span>
                </div>
              </div>

              <div class="kite-chip-row compact" id="dock-engine-chips"${$c.nativeDesktopOnly} style="display:${$c.isBrowserWeb ? 'none' : 'grid'};grid-template-columns:1fr 1fr;gap:4px;margin-bottom:6px;">
                <button class="kite-chip sm kite-chip-engine active" data-dock-pipeline="dock" type="button"><span class="kite-engine-dot unknown" data-engine-dot="kite_apex" aria-hidden="true"></span><span>KITE Apex</span></button>
                <button class="kite-chip sm kite-chip-engine" data-dock-pipeline="dock_native" type="button"><span class="kite-engine-dot unknown" data-engine-dot="kite_apex" aria-hidden="true"></span><span>KITE Native</span></button>
                <button class="kite-chip sm kite-chip-engine" data-dock-pipeline="gnina_original" type="button"><span class="kite-engine-dot unknown" data-engine-dot="kite_apex" aria-hidden="true"></span><span>GNINA (KITE)</span></button>
                <button class="kite-chip sm kite-chip-engine" data-dock-pipeline="vina" type="button"><span class="kite-engine-dot unknown" data-engine-dot="vina" aria-hidden="true"></span><span>Vina 1.2.7</span></button>
                <button class="kite-chip sm kite-chip-engine" data-dock-pipeline="qvina2" type="button"><span class="kite-engine-dot unknown" data-engine-dot="qvina2" aria-hidden="true"></span><span>QuickVina 2</span></button>
                <button class="kite-chip sm kite-chip-engine" data-dock-pipeline="qvina_w" type="button"><span class="kite-engine-dot unknown" data-engine-dot="qvina_w" aria-hidden="true"></span><span>QuickVina-W</span></button>
                <button class="kite-chip sm kite-chip-engine" data-dock-pipeline="smina" type="button"><span class="kite-engine-dot unknown" data-engine-dot="smina" aria-hidden="true"></span><span>smina</span></button>
                <button class="kite-chip sm kite-chip-engine" data-dock-pipeline="gnina_standalone" type="button"><span class="kite-engine-dot unknown" data-engine-dot="gnina_standalone" aria-hidden="true"></span><span>GNINA v1.3</span></button>
                <button class="kite-chip sm kite-chip-engine" data-dock-pipeline="autodock_gpu" type="button" style="grid-column:1 / -1;"><span class="kite-engine-dot unknown" data-engine-dot="autodock_gpu" aria-hidden="true"></span><span>AutoDock-GPU (OpenCL / CUDA)</span></button>
              </div>
              <div id="dock-engine-installer-slot"></div>
              <select id="dock-pipeline-select" class="kite-select-sm" style="display:none;" aria-hidden="true">
                <option value="dock" selected>KITE Apex Ensemble (dock)</option>
                <option value="dock_native">Native Search Only (dock-native)</option>
                <option value="gnina_original">GNINA v1.3.3 Original (gnina-original)</option>
                <option value="vina">AutoDock Vina v1.2.7 (vina)</option>
                <option value="qvina2">QuickVina 2 (qvina2)</option>
                <option value="qvina_w">QuickVina-W (qvina_w)</option>
                <option value="smina">smina (smina)</option>
                <option value="gnina_standalone">GNINA v1.3 Standalone (gnina_standalone)</option>
                <option value="autodock_gpu">AutoDock-GPU (autodock_gpu)</option>
              </select>

              <div id="dock-mode-preset-section">
                <div class="kite-section-label">Mode Preset (dock)</div>
                <div class="kite-chip-row compact" id="dock-profile-chips">
                  <button class="kite-chip sm" data-dock-profile="hop" type="button">Hop</button>
                  <button class="kite-chip sm" data-dock-profile="cruise" type="button">Cruise</button>
                  <button class="kite-chip sm" data-dock-profile="soar" type="button">Soar</button>
                  <button class="kite-chip sm active" data-dock-profile="apex" type="button">Apex</button>
                  <button class="kite-chip sm" data-dock-profile="apex_plus" type="button">Apex+</button>
                </div>
                <div class="kite-section-label" id="dock-comp-section-label" style="margin-top:6px;">Search Components (Click Toggle · Dbl-Click Solo)</div>
                <div class="kite-chip-row compact kite-comp-pill-row" id="dock-component-chips">
                  <button class="kite-chip sm active" data-dock-comp="kite3" aria-pressed="true" type="button" title="KITE3 grid+L-BFGS physical search — Click to toggle · Double-click (or Shift+click) to solo">KITE3</button>
                  <button class="kite-chip sm active" data-dock-comp="qvina2" aria-pressed="true" type="button" title="QVina2 Monte Carlo + BFGS — Click to toggle · Double-click (or Shift+click) to solo">QVina2</button>
                  <button class="kite-chip sm active" data-dock-comp="gnina" aria-pressed="true" type="button" title="GNINA physics search — Click to toggle · Double-click (or Shift+click) to solo">GNINA</button>
                  <button class="kite-chip sm active" data-dock-comp="kite_ga" aria-pressed="true" type="button" title="KITE-GA ChemPLP genetic search — Click to toggle · Double-click (or Shift+click) to solo">KITE-GA</button>
                  <button class="kite-chip sm" data-dock-comp="kite2" aria-pressed="false" type="button" title="KITE2 Boltz-2 diffusion generator (Apex+) — Click to toggle · Double-click (or Shift+click) to solo">KITE2 (Apex+)</button>
                </div>
              </div>
              <div class="kite-gen-row">
                <span>Active Generators</span>
                <span class="kite-badge accent mono" id="dock-active-generators">kite3 + qvina2 + gnina + kite_ga</span>
              </div>

              <div id="dock-scorer-section" class="kite-scorer-section"${$c.nativeDesktopOnly}>
                <div class="kite-section-label">Pose Scorer &amp; Affinity</div>
                <div class="kite-chip-row compact kite-scorer-row" id="dock-scorer-chips">
                  <button class="kite-chip sm active" data-dock-scorer="base" id="btn-dock-scorer-base" type="button">3-CNN Ensemble</button>
                  <button class="kite-chip sm" data-dock-scorer="vinardo" id="btn-dock-scorer-vinardo" type="button" style="display:none;">Vinardo</button>
                  <button class="kite-chip sm" data-dock-scorer="boltz2_hybrid" id="btn-dock-scorer-boltz-hybrid" type="button">+ Boltz-2 Hybrid</button>
                  <button class="kite-chip sm" data-dock-scorer="boltz2_standard" id="btn-dock-scorer-boltz-std" type="button">+ Boltz-2 Std</button>
                </div>
              </div>

              <div id="dock-vina-controls" style="display:none;margin-top:4px;margin-bottom:6px;">
                <div class="kite-param-grid ${$c.isWasmWeb ? 'two' : 'three'}">
                  <div class="kite-field">
                    <label for="dock-vina-scoring-select">Vina Scoring</label>
                    <select id="dock-vina-scoring-select" class="kite-select-sm">
                      <option value="vina_empirical" selected>Vina</option>
                      <option value="vinardo">Vinardo</option>
                    </select>
                  </div>
                  <div class="kite-field">
                    <label for="dock-exhaustiveness-input">Exhaustiveness</label>
                    <input id="dock-exhaustiveness-input" data-tour-id="docking.exhaustiveness" type="number" min="1" max="64" value="8" />
                  </div>
                  <div class="kite-field"${$c.nativeDesktopOnly}>
                    <label for="dock-threads-select">CPUs / Job</label>
                    <select id="dock-threads-select" class="kite-select-sm" title="CPU threads per Vina job (0 = Auto)">
                      <option value="0" selected>Auto</option>
                      <option value="1">1 CPU</option>
                      <option value="2">2 CPUs</option>
                      <option value="4">4 CPUs</option>
                      <option value="8">8 CPUs</option>
                      <option value="16">16 CPUs</option>
                    </select>
                  </div>
                </div>
              </div>

              <div id="dock-adgpu-controls" style="display:none;margin-top:4px;margin-bottom:6px;">
                <div class="kite-param-grid two" style="margin-bottom:5px;">
                  <div class="kite-field">
                    <label for="dock-adgpu-devnum-select">OpenCL / CUDA Device</label>
                    <select id="dock-adgpu-devnum-select" class="kite-select-sm" title="1-indexed OpenCL/CUDA device number (--devnum)">
                      <option value="1" selected>GPU Device #1 (Default)</option>
                      <option value="2">GPU Device #2</option>
                      <option value="3">GPU Device #3</option>
                      <option value="4">GPU Device #4</option>
                    </select>
                  </div>
                  <div class="kite-field">
                    <label for="dock-adgpu-nrun-input">LGA Runs (<code>--nrun</code>)</label>
                    <input id="dock-adgpu-nrun-input" type="number" min="1" max="1000" value="20" />
                  </div>
                </div>
                <div class="kite-field">
                  <label for="dock-autogrid-bin-path">AutoGrid4 Binary Override (optional)</label>
                  <div style="display:flex;gap:4px;align-items:center;">
                    <input id="dock-autogrid-bin-path" class="kite-text-input mono" style="flex:1;min-width:0;" type="text" placeholder="Auto-detect autogrid4 next to AutoDock-GPU or PATH" />
                    <button id="btn-browse-autogrid-bin" class="kite-btn sm"${$c.desktopOnly} type="button" title="Browse for autogrid4 executable">Browse</button>
                  </div>
                </div>
              </div>

              <div class="kite-param-grid ${$c.isWasmWeb ? 'two' : 'three'}" style="margin-bottom:6px;">
                <div class="kite-field">
                  <label for="dock-modes-input">Top N Poses</label>
                  <input id="dock-modes-input" type="number" min="1" max="${$c.isWasmWeb ? '20' : '500'}" value="${$c.isWasmWeb ? '9' : '10'}" />
                </div>
                ${$c.isWasmWeb ? `
                <div class="kite-field">
                  <label for="dock-wasm-seed-input">RNG Seed</label>
                  <input id="dock-wasm-seed-input" type="number" min="0" value="42" title="Deterministic RNG seed for reproducible Vina WASM docking (0 = default 42)" />
                </div>
                ` : ''}
                <div class="kite-field" id="dock-cnn-device-field">
                  <label for="dock-device-select">CNN Device</label>
                  <select id="dock-device-select" class="kite-select-sm">
                    <option value="auto" selected>Auto (CUDA/CPU)</option>
                    <option value="cpu">CPU</option>
                    <option value="cuda">CUDA</option>
                  </select>
                </div>
                <div class="kite-field" id="dock-cpu-budget-field">
                  <label for="dock-resources-select">CPU Budget</label>
                  <select id="dock-resources-select" class="kite-select-sm">
                    <option value="60">60%</option>
                    <option value="80" selected>80% (Balanced)</option>
                    <option value="100">100% (Max)</option>
                  </select>
                </div>
              </div>

              <div id="dock-batch-tuning-wrap" style="display:none;">
                <div class="kite-param-grid three" style="margin-bottom:6px;">
                  <div class="kite-field" id="dock-batch-jobs-field">
                    <label for="batch-jobs-select">Parallel Jobs</label>
                    <select id="batch-jobs-select" class="kite-select-sm" title="Parallel ligand jobs (--jobs)">
                      <option value="" selected>Auto</option>
                      <option value="1">1 job</option>
                      <option value="2">2 jobs</option>
                      <option value="3">3 jobs</option>
                      <option value="4">4 jobs</option>
                    </select>
                  </div>
                  <div class="kite-field" id="dock-seed-field">
                    <label for="dock-seed-input" id="dock-seed-label">Ref Seed</label>
                    <input id="dock-seed-input" type="number" min="0" value="42" />
                    <span class="kite-mono-meta" id="dock-seed-hint" style="display:none;font-size:10px;">Engine-managed (CLI ignores --seed)</span>
                  </div>
                  <div class="kite-field">
                    <label for="dock-timeout-input">Timeout (s)</label>
                    <input id="dock-timeout-input" type="number" min="5" max="7200" value="600" />
                  </div>
                </div>
                <div class="kite-batch-plan-pill" id="dock-batch-engine-summary">Batch Plan: KITE Apex (apex) &middot; Auto &middot; 80% CPU &middot; Top 10</div>
              </div>

              ${$c.renderAffinityConfigHtml()}

              <details id="dock-advanced-details" class="kite-details"${$c.nativeDesktopOnly}>
                <summary>Advanced Engine, Paths &amp; Diagnostics</summary>
                <div class="kite-mono-meta" id="dock-cap-info" style="margin-bottom:6px;">Probing docking binaries...</div>
                <details id="dock-managed-engines-details" class="kite-details" style="margin-bottom:6px;">
                  <summary>Managed Engines (Install / Update / Uninstall)</summary>
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:6px;">
                    <span class="kite-mono-meta" id="dock-registry-refresh-status">Pinned manifest v1</span>
                    <button id="btn-refresh-engine-registry" class="kite-btn sm soft"${$c.desktopOnly} type="button" title="Fetch verified SHA-256 upstream &amp; KITE engine catalog">Check Registry Updates</button>
                  </div>
                  <div id="dock-managed-engines-slot"></div>
                </details>
                ${$c.renderTierCapabilitiesHtml()}

                <div class="kite-check-row" style="margin-bottom:6px;align-items:center;justify-content:space-between;">
                  <label class="kite-check-label">
                    <input id="dock-all-poses-chk" type="checkbox" />
                    <span>All Pool (<code>--output-poses all</code>)</span>
                  </label>
                  <label class="kite-check-label">
                    <input id="dock-use-calibration" type="checkbox" />
                    <span>Use Host Calibration</span>
                  </label>
                </div>
                <div class="kite-field" id="dock-calibration-wrap" style="margin-bottom:6px;display:none;">
                  <label for="dock-calibration-path">Calibration JSON Path (optional override)</label>
                  <input id="dock-calibration-path" class="kite-text-input mono" type="text" placeholder="Leave blank for cached host calibration" />
                </div>

                <div class="kite-prep-grid" style="margin-bottom:6px;">
                  <div class="kite-field">
                    <label for="dock-pocket-format">Pocket File</label>
                    <select id="dock-pocket-format" class="kite-select-sm">
                      <option value="box_json" selected>box.json</option>
                      <option value="config_txt">config.txt</option>
                    </select>
                  </div>
                  <div class="kite-field" id="dock-vina-bin-field">
                    <label for="dock-vina-bin-path">Vina Binary Override</label>
                    <div style="display:flex;gap:4px;align-items:center;">
                      <input id="dock-vina-bin-path" class="kite-text-input mono" style="flex:1;min-width:0;" type="text" placeholder="Auto (Vina v1.2.7)" />
                      <button id="btn-browse-vina-bin" class="kite-btn sm" type="button" title="Browse for vina executable">Browse</button>
                    </div>
                  </div>
                </div>

                <div id="dock-kite-bin-section">
                  <div class="kite-prep-grid" style="margin-bottom:6px;">
                    <div class="kite-field">
                      <label for="dock-discovered-bin">Discovered KITE Binary</label>
                      <select id="dock-discovered-bin" class="kite-select-sm">
                        <option value="">Auto-resolve default</option>
                      </select>
                    </div>
                    <div class="kite-field">
                      <label for="dock-kite-bin-path">KITE Path / bin Override</label>
                      <div style="display:flex;gap:4px;align-items:center;">
                        <input id="dock-kite-bin-path" class="kite-text-input mono" style="flex:1;min-width:0;" type="text" placeholder="Optional kite.exe or ...\bin dir" />
                        <button id="btn-browse-kite-bin" class="kite-btn sm" type="button" title="Browse for kite executable">Browse</button>
                      </div>
                    </div>
                  </div>

                  <div class="kite-action-row" style="margin-bottom:6px;">
                    <button id="btn-apex-doctor" class="kite-btn sm soft" type="button">Doctor</button>
                    <button id="btn-apex-calibrate" class="kite-btn sm soft" type="button">Calibrate Host</button>
                    <button id="btn-apex-cite" class="kite-btn sm" type="button">Citations</button>
                    <button id="btn-apex-licenses" class="kite-btn sm" type="button">Licenses</button>
                  </div>
                  <details id="apex-diag-details" class="kite-details" style="display:none">
                    <summary id="apex-diag-summary">CLI Diagnostics</summary>
                    <div id="apex-diag-output" class="kite-diag-box"></div>
                  </details>
                </div>

                <details id="dock-prepared-details" class="kite-details">
                  <summary>Prepared PDBQT &amp; Reference Overrides</summary>
                  <div class="kite-callout" id="dock-gnina-pdbqt-hint" style="margin-bottom:6px;display:none;">gnina-original: optional prepared Vina receptor .pdbqt override (or auto-generated from receptor).</div>
                  <div class="kite-inline-file-row">
                    <span>Vina Receptor .pdbqt</span>
                    <div>
                      <span class="kite-badge" id="pi-vina-rec-badge">Auto</span>
                      <button id="btn-pi-vina-rec" class="kite-btn sm" type="button">Upload</button>
                      <button id="btn-pi-vina-rec-clear" class="kite-btn sm" type="button">Clear</button>
                      <input id="pi-vina-rec-input" type="file" accept=".pdbqt" style="display:none" />
                    </div>
                  </div>
                  <div class="kite-inline-file-row">
                    <span>Vina Ligand .pdbqt</span>
                    <div>
                      <span class="kite-badge" id="pi-vina-lig-badge">Auto</span>
                      <button id="btn-pi-vina-lig" class="kite-btn sm" type="button">Upload</button>
                      <button id="btn-pi-vina-lig-clear" class="kite-btn sm" type="button">Clear</button>
                      <input id="pi-vina-lig-input" type="file" accept=".pdbqt" style="display:none" />
                    </div>
                  </div>
                  <div class="kite-inline-file-row">
                    <span>GA Receptor .pdbqt</span>
                    <div>
                      <span class="kite-badge" id="pi-ga-rec-badge">Auto</span>
                      <button id="btn-pi-ga-rec" class="kite-btn sm" type="button">Upload</button>
                      <button id="btn-pi-ga-rec-clear" class="kite-btn sm" type="button">Clear</button>
                      <input id="pi-ga-rec-input" type="file" accept=".pdbqt" style="display:none" />
                    </div>
                  </div>
                  <div class="kite-inline-file-row">
                    <span>GNINA Ref .sdf</span>
                    <div>
                      <span class="kite-badge" id="pi-gnina-ref-badge">None</span>
                      <button id="btn-pi-gnina-ref" class="kite-btn sm" type="button">Upload</button>
                      <button id="btn-pi-gnina-ref-clear" class="kite-btn sm" type="button">Clear</button>
                      <input id="pi-gnina-ref-input" type="file" accept=".sdf" style="display:none" />
                    </div>
                  </div>
                  <div class="kite-inline-file-row">
                    <span>GA Ref .sdf</span>
                    <div>
                      <span class="kite-badge" id="pi-ga-ref-badge">None</span>
                      <button id="btn-pi-ga-ref" class="kite-btn sm" type="button">Upload</button>
                      <button id="btn-pi-ga-ref-clear" class="kite-btn sm" type="button">Clear</button>
                      <input id="pi-ga-ref-input" type="file" accept=".sdf" style="display:none" />
                    </div>
                  </div>
                  <label class="kite-check-label" style="margin-top:4px;">
                    <input id="dock-pass-cnn-pdb" type="checkbox" checked />
                    <span>Pass <code>--cnn-receptor-pdb</code> in gnina-original</span>
                  </label>
                </details>

                <details id="dock-env-details" class="kite-details">
                  <summary>Advanced Runtime Environment</summary>
                  <div class="kite-prep-grid">
                    <div class="kite-field">
                      <label for="dock-ort-dylib">ORT_DYLIB_PATH</label>
                      <input id="dock-ort-dylib" class="kite-text-input mono" type="text" placeholder="onnxruntime.dll / .so" />
                    </div>
                    <div class="kite-field">
                      <label for="dock-cuda-devices">CUDA_VISIBLE_DEVICES</label>
                      <input id="dock-cuda-devices" class="kite-text-input mono" type="text" placeholder="e.g. 0" />
                    </div>
                    <div class="kite-field">
                      <label for="dock-cnn-model-dir">KITE_CNN_MODEL_DIR</label>
                      <input id="dock-cnn-model-dir" class="kite-text-input mono" type="text" placeholder="Optional ONNX models dir" />
                    </div>
                    <div class="kite-field">
                      <label for="dock-mmff94-data">KITE_MMFF94_DATA</label>
                      <input id="dock-mmff94-data" class="kite-text-input mono" type="text" placeholder="Optional MMFF94 params" />
                    </div>
                  </div>
                </details>

                <details id="diag-3cnn-details" class="kite-details">
                  <summary>
                    <span>3-CNN Rescoring &amp; Voxel Diagnostics</span>
                    <span class="kite-badge" id="apex-score-badge">Ready</span>
                  </summary>
                  <div class="kite-inline-file-row">
                    <span>Poses .sdf (or active ligand)</span>
                    <div>
                      <span class="kite-badge" id="diag-poses-sdf-badge">Current</span>
                      <button id="btn-diag-poses-sdf" class="kite-btn sm" type="button">Upload .sdf</button>
                      <button id="btn-diag-poses-clear" class="kite-btn sm" type="button">Reset</button>
                      <input id="diag-poses-sdf-input" type="file" accept=".sdf" style="display:none" />
                    </div>
                  </div>
                  <div class="kite-inline-file-row">
                    <span>Optional Receptor .pdbqt</span>
                    <div>
                      <span class="kite-badge" id="diag-rec-pdbqt-badge">PDB</span>
                      <button id="btn-diag-rec-pdbqt" class="kite-btn sm" type="button">Upload .pdbqt</button>
                      <button id="btn-diag-rec-clear" class="kite-btn sm" type="button">Reset</button>
                      <input id="diag-rec-pdbqt-input" type="file" accept=".pdbqt" style="display:none" />
                    </div>
                  </div>
                  <div class="kite-action-row" style="margin-bottom:6px;">
                    <button id="btn-apex-score" class="kite-btn soft sm" type="button">3-CNN Score</button>
                    <button id="btn-apex-score-ref" class="kite-btn soft sm" type="button">Score Reference</button>
                    <button id="btn-apex-type-raw" class="kite-btn sm" type="button">28-Ch Voxel Typing</button>
                  </div>
                  <details id="diag-verify-details" class="kite-details">
                    <summary>Verify Score Parity (<code>verify-scores</code>)</summary>
                    <div class="kite-field" style="margin-bottom:5px;">
                      <label for="diag-expected-json">Reference Score JSON</label>
                      <textarea id="diag-expected-json" class="kite-textarea-sm" placeholder="Paste reference kite score JSON..."></textarea>
                    </div>
                    <div class="kite-field" style="margin-bottom:5px;">
                      <label for="diag-actual-json">Candidate Score JSON (defaults to latest Score output)</label>
                      <textarea id="diag-actual-json" class="kite-textarea-sm" placeholder="Paste candidate kite score JSON..."></textarea>
                    </div>
                    <div class="kite-action-row">
                      <input id="diag-score-tol" class="kite-num-input" type="number" step="0.0001" min="0" value="0.0001" title="Max score/affinity tolerance" />
                      <button id="btn-apex-verify-scores" class="kite-btn soft sm" type="button">Verify Parity</button>
                    </div>
                  </details>
                  <div id="apex-score-results" class="kite-mono-meta">Run 3-CNN Score or 28-Ch Voxel Typing without re-docking.</div>
                </details>
              </details>

              <div id="dock-single-run-wrap">
                <div style="display:flex;gap:6px;align-items:center;">
                  <button id="btn-run-docking" data-tour-id="docking.runButton" class="kite-btn primary lg" style="flex:1 1 auto;" type="button">${$c.isWasmWeb ? 'Run AutoDock Vina (WASM)' : 'Run KITE Apex Docking'}</button>
                  <button id="btn-cancel-docking" class="kite-btn lg" type="button" style="display:none;" title="Cancel running docking job">Cancel</button>
                </div>
                <div class="kite-dock-progress" id="dock-progress-panel" style="display:none">
                  <div class="kite-dock-progress-head">
                    <span class="kite-dock-progress-stage" id="dock-progress-stage">Starting KITE Apex CLI...</span>
                    <span class="kite-dock-progress-meta">
                      <strong id="dock-progress-pct">0%</strong>
                      <span id="dock-progress-elapsed">0.0s</span>
                    </span>
                  </div>
                  <div class="kite-dock-progress-track">
                    <div class="kite-dock-progress-fill" id="dock-progress-fill" style="width:0%"></div>
                  </div>
                  <div class="kite-dock-progress-note" id="dock-progress-note" style="display:none"></div>
                  <div class="kite-dock-progress-steps" id="dock-progress-steps"></div>
                </div>
              </div>
            </section>

            <section class="kite-card" id="card-dock-batch" style="display:none;"${$c.desktopOnly}>
              <div class="kite-card-header">
                <span class="kite-card-title">Batch Virtual Screening</span>
                <span class="kite-badge" id="batch-status-badge">Idle</span>
              </div>
              <div class="kite-batch-mode-tabs"${$c.nativeDesktopOnly} role="tablist" aria-label="Screening Mode">
                <button id="btn-batch-mode-single" class="kite-batch-mode-btn active" type="button" role="tab" aria-selected="true">Single Protein (1&times;N)</button>
                <button id="btn-batch-mode-multi" class="kite-batch-mode-btn" type="button" role="tab" aria-selected="false">Multi-Protein Matrix (M&times;N)</button>
              </div>
              <div id="batch-single-pane">
                <div class="kite-action-row"${$c.nativeDesktopOnly}>
                  <button id="btn-run-batch" class="kite-btn primary sm" type="button" disabled>Screen Library (0)</button>
                  <button id="btn-cancel-batch" class="kite-btn sm" type="button" disabled>Cancel</button>
                </div>
                <div id="batch-progress-wrap" class="kite-progress-wrap">
                  <div id="batch-progress-fill" class="kite-progress-fill" style="width:0%"></div>
                </div>
                <div class="kite-summary-meta" id="batch-status-text">${$c.isWasmWeb ? 'Explore Interactive Hit Triage &amp; Booktabs via the curated showcase study or a Desktop .kiteproj (multi-core batch screening runs in Desktop).' : 'Select ligands above to run batch virtual screening.'}</div>
                <details id="batch-checkpoint-details" class="kite-details"${$c.nativeDesktopOnly} style="margin-top:6px;">
                  <summary style="font-size:11px;font-weight:600;color:#334155;">Crash-Safe Checkpoint &amp; Resume</summary>
                  <div style="display:flex;flex-direction:column;gap:5px;padding-top:6px;">
                    <div style="display:flex;gap:4px;align-items:center;">
                      <input id="batch-checkpoint-dir" class="kite-text-input" type="text" placeholder="Optional checkpoint folder (writes campaign_checkpoint.json)" aria-label="Crash-safe campaign checkpoint folder" style="flex:1;font-size:11px;" />
                      <button id="btn-batch-checkpoint-browse" class="kite-btn sm"${$c.desktopOnly} type="button" title="Choose campaign checkpoint folder">Browse&hellip;</button>
                      <button id="btn-batch-checkpoint-inspect" class="kite-btn sm" type="button" title="Inspect existing campaign_checkpoint.json in this folder">Inspect</button>
                    </div>
                    <label class="kite-check-label" style="font-size:11px;">
                      <input id="chk-batch-resume-checkpoint" type="checkbox" checked />
                      <span>Resume from existing checkpoint (skip completed ligands if protocol matches)</span>
                    </label>
                    <div id="batch-checkpoint-summary" class="kite-summary-meta" style="display:none;padding:4px 7px;border:1px solid #bfdbfe;background:#eff6ff;color:#1e3a8a;border-radius:5px;font-size:10.5px;"></div>
                  </div>
                </details>
                <div class="kite-action-row"${$c.nativeDesktopOnly} style="margin-top:6px;">
                  <label class="kite-inline-num-label" for="batch-rescore-top-n">Top N</label>
                  <input id="batch-rescore-top-n" class="kite-num-input" style="width:56px;" type="number" min="1" max="500" value="10" title="Stage B top N screening hits to rescore on Boltz-2 GPU" />
                  <button id="btn-batch-rescore-top" class="kite-btn soft sm" type="button" disabled>Rescore Top-N (GPU)</button>
                </div>
                <div class="kite-action-row" style="margin-top:6px;">
                  <button id="btn-export-csv" class="kite-btn sm"${$c.nativeDesktopOnly} type="button" disabled>CSV</button>
                  <button id="btn-export-affinity-csv" class="kite-btn sm"${$c.nativeDesktopOnly} type="button" disabled>Affinity CSV</button>
                  <button id="btn-export-xlsx" class="kite-btn sm"${$c.nativeDesktopOnly} type="button" disabled>Excel .xlsx</button>
                  <button id="btn-batch-pub-table" data-tour-id="docking.batchPubTableBtn" class="kite-btn soft sm" type="button" disabled title="Open Booktabs Publication Table (LaTeX / Word / Markdown) &amp; SAR Chart">Pub Table &amp; SAR&hellip;</button>
                  <button id="btn-export-triage-csv" data-tour-id="docking.batchTriageCsvBtn" class="kite-btn sm" type="button" disabled title="Export currently filtered triaged hits (with Keep/Review/Reject status, notes, and Pose Trust) as CSV">Triage CSV</button>
                </div>
                <div id="batch-triage-bar" data-tour-id="docking.batchTriageBar" class="kite-triage-bar" style="display:none;">
                  <div class="kite-triage-filters" role="group" aria-label="Hit Triage Filter">
                    <button type="button" class="kite-chip xs active" data-triage-filter="all" id="btn-triage-filter-all">All (0)</button>
                    <button type="button" class="kite-chip xs" data-triage-filter="keep" id="btn-triage-filter-keep">Keep (0)</button>
                    <button type="button" class="kite-chip xs" data-triage-filter="review" id="btn-triage-filter-review">Review (0)</button>
                    <button type="button" class="kite-chip xs" data-triage-filter="reject" id="btn-triage-filter-reject">Reject (0)</button>
                  </div>
                  <label class="kite-check-label" style="font-size:10.5px;margin:0;" title="Show only PoseBusters-valid poses (hide invalid steric/geometry clashes)">
                    <input id="chk-batch-triage-pbvalid" type="checkbox" />
                    <span>PB-Valid</span>
                  </label>
                </div>
                <div class="kite-table-wrap">
                  <table class="kite-table" id="batch-results-table" data-tour-id="docking.batchResultsTable">
                    <thead>
                      <tr>
                        <th>Rank</th>
                        <th>Ligand</th>
                        <th class="num">CNN</th>
                        <th class="num">pK</th>
                        <th class="num">kcal/mol</th>
                        <th>Trust</th>
                        <th>Triage</th>
                        <th>Src</th>
                      </tr>
                    </thead>
                    <tbody id="batch-results-tbody">
                      <tr><td colspan="8" class="kite-empty-row">No batch screening results yet.</td></tr>
                    </tbody>
                  </table>
                </div>
                <div id="batch-triage-note-bar" class="kite-triage-note-bar" style="display:none;">
                  <div class="kite-triage-note-head">
                    <span id="batch-triage-note-title" style="font-weight:700;color:#1e293b;">Hit Note</span>
                    <span class="kite-mono-meta" style="font-size:10px;color:#64748b;">Shortcuts: K=Keep · R=Review · X=Reject</span>
                  </div>
                  <div style="display:flex;gap:5px;align-items:center;">
                    <input id="batch-triage-note-input" class="kite-text-input" type="text" maxlength="600" placeholder="Add medicinal-chemistry triage note (saved in .kiteproj &amp; Booktabs)..." style="flex:1;font-size:11px;" />
                    <button id="btn-batch-triage-note-save" class="kite-btn soft sm" type="button">Save</button>
                  </div>
                </div>
                <div id="batch-row-error-detail" class="kite-batch-row-error" role="alert" aria-live="polite" style="display:none;margin-top:6px;padding:7px 9px;border:1px solid #fecaca;background:#fef2f2;color:#991b1b;border-radius:6px;font-size:11px;line-height:1.45;"></div>
              </div>
              <div id="batch-multi-pane" style="display:none;">
                <div class="kite-multi-toolbar">
                  <button id="btn-multi-add-receptors" class="kite-btn soft sm" type="button">+ Add Proteins</button>
                  <button id="btn-multi-open-wizard" class="kite-btn sm" type="button" title="Open step-by-step Batch Setup Wizard">&#10022; Wizard</button>
                  <button id="btn-multi-clear-receptors" class="kite-btn sm" type="button" title="Clear target protein list" disabled>Clear</button>
                  <label class="kite-multi-select-all-lbl">
                    <input id="multi-target-select-all" type="checkbox" />
                    <span>All</span>
                  </label>
                  <span class="kite-badge" id="multi-target-count-badge">0 proteins</span>
                </div>
                <div class="kite-table-wrap kite-multi-targets-wrap">
                  <table class="kite-table kite-multi-targets-table" id="multi-targets-table">
                    <thead>
                      <tr>
                        <th class="chk"></th>
                        <th>Protein</th>
                        <th>Pocket</th>
                        <th>Box</th>
                        <th>Ligands</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody id="multi-targets-tbody">
                      <tr><td colspan="6" class="kite-empty-row">No target proteins added. Click + Add Proteins to load .pdb / .cif receptors.</td></tr>
                    </tbody>
                  </table>
                </div>
                <div id="multi-target-ligand-picker" class="kite-multi-lig-picker" style="display:none;">
                  <div class="kite-multi-lig-picker-head">
                    <span class="kite-multi-lig-picker-title" id="multi-lig-picker-title">Ligands</span>
                    <span class="kite-badge" id="multi-lig-picker-badge">Shared</span>
                    <button id="btn-multi-lig-picker-close" class="kite-icon-btn" type="button" title="Close ligand selector">&times;</button>
                  </div>
                  <div class="kite-multi-lig-picker-modes">
                    <button id="btn-multi-lig-mode-shared" class="kite-chip sm active" type="button">Use Shared</button>
                    <button id="btn-multi-lig-mode-custom" class="kite-chip sm" type="button">Custom</button>
                    <button id="btn-multi-lig-select-all" class="kite-btn sm" type="button" title="Select all library ligands for this protein">All</button>
                    <button id="btn-multi-lig-select-none" class="kite-btn sm" type="button" title="Clear ligand selection for this protein">None</button>
                  </div>
                  <input id="multi-lig-picker-search" class="kite-text-input" type="text" placeholder="Filter ligands..." aria-label="Filter ligands for protein" />
                  <div id="multi-lig-picker-list" class="kite-multi-lig-picker-list"></div>
                </div>
                <div class="kite-action-row" style="margin-top:6px;">
                  <button id="btn-run-multi-batch" class="kite-btn primary sm" type="button" disabled>Screen Matrix (0×0)</button>
                  <button id="btn-cancel-multi-batch" class="kite-btn sm" type="button" disabled>Cancel</button>
                </div>
                <div id="multi-progress-wrap" class="kite-progress-wrap">
                  <div id="multi-progress-fill" class="kite-progress-fill" style="width:0%"></div>
                </div>
                <div class="kite-summary-meta" id="multi-status-text">Select target proteins and ligands to screen each protein in its own pocket.</div>
                <div class="kite-action-row" style="margin-top:6px;">
                  <button id="btn-export-multi-csv" class="kite-btn sm" type="button" disabled>Matrix CSV</button>
                  <button id="btn-export-multi-xlsx" class="kite-btn sm" type="button" disabled>Excel .xlsx (3 Sheets)</button>
                  <button id="btn-export-multi-bundle" class="kite-btn soft sm" type="button" disabled title="Export full folder with Top-1 PDB complexes, single SDF ligands, data tables, 2D/3D figures, and HTML report">Output Folder&hellip;</button>
                  <button id="btn-multi-pub-table" class="kite-btn soft sm" type="button" disabled title="Open Multi-Protein Booktabs Table (LaTeX / Word) &amp; Selectivity Heatmap">Pub Table &amp; Heatmap&hellip;</button>
                </div>
                <div id="multi-bundle-status-bar" class="kite-bundle-status-bar" style="display:none;">
                  <span id="multi-bundle-status-text"></span>
                  <button id="btn-multi-open-bundle-dir" class="kite-btn sm" type="button" style="display:none;">Open Folder</button>
                </div>
                <div class="kite-matrix-wrap" id="multi-matrix-wrap">
                  <table class="kite-table kite-matrix-table" id="multi-matrix-table">
                    <thead id="multi-matrix-thead">
                      <tr>
                        <th class="kite-matrix-sticky">Ligand</th>
                        <th>Best</th>
                        <th class="num">Δ</th>
                      </tr>
                    </thead>
                    <tbody id="multi-matrix-tbody">
                      <tr><td colspan="3" class="kite-empty-row">No multi-protein matrix results yet.</td></tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </section>

            <section class="kite-card" id="card-dock-results" data-tour-id="docking.resultsCard"${$c.desktopOnly}>
              <div class="kite-card-header">
                <span class="kite-card-title">Docking Results (Ranked)</span>
                <div class="kite-header-actions">
                  <button id="btn-dock-pub-table" class="kite-btn sm soft" type="button" disabled title="Open Ranked Pose Comparison, SAR/RMSD Chart &amp; LaTeX / Word Booktabs Table">Pub Table &amp; Chart&hellip;</button>
                  <button id="btn-copy-dock-methods" class="kite-btn sm soft" type="button" disabled title="Open Methods &amp; Citations Writer (inline refs + complete BibTeX/RIS references)">Methods &amp; Refs&hellip;</button>
                  <span class="kite-badge" id="dock-poses-badge">0 poses</span>
                </div>
              </div>
              <div class="kite-summary-meta" id="dock-run-meta" style="margin-top:0;margin-bottom:4px;">${$c.isWasmWeb ? 'Ready · Run Pure-Rust Vina / Vinardo docking directly in your browser (Web Worker).' : 'Ready · Run KITE Apex CLI to inspect CNN scores &amp; poses.'}</div>
              <div class="kite-callout warn" id="dock-fallback-banner" style="display:none;margin-bottom:6px;"></div>
              <div class="kite-breakdown-row" id="dock-pool-counts" style="margin-bottom:6px;"></div>
              <div class="kite-redock-bar" id="dock-redock-bar" style="display:none;">
                <div class="kite-redock-legend" id="dock-redock-legend">
                  <span class="kite-redock-swatch-wrap">
                    <input type="color" id="dock-crystal-color" class="kite-mini-color-swatch" value="${$c.escapeHtml($c.sceneAppearanceState.components.crystalLigand.color)}" title="Crystal reference ligand color" aria-label="Crystal Ligand Color" />
                    <span id="dock-redock-crystal-label">Crystal</span>
                  </span>
                  <span class="kite-redock-swatch-wrap">
                    <input type="color" id="dock-pose-color" class="kite-mini-color-swatch" value="${$c.escapeHtml($c.sceneAppearanceState.components.ligand.color)}" title="Redocked ligand color" aria-label="Redocked Ligand Color" />
                    <span id="dock-redock-pose-label">Redocked #1</span>
                  </span>
                </div>
                <div class="kite-redock-controls">
                  <span class="kite-badge" id="dock-redock-rmsd">—</span>
                  <select id="dock-ligand-style-select" class="kite-select-sm kite-dock-lig-style" aria-label="Ligand 3D Style" title="Ligand 3D representation style">
                    ${$c.LIGAND_STYLE_OPTIONS.map(
                      (opt) =>
                        `<option value="${$c.escapeHtml(opt.id)}" ${opt.id === $c.sceneAppearanceState.ligandStyle ? 'selected' : ''}>${$c.escapeHtml(opt.label)}</option>`
                    ).join('')}
                  </select>
                  <button type="button" class="kite-chip sm active" id="btn-toggle-crystal-overlay" data-tour-id="docking.crystalOverlay" aria-pressed="true" title="Show crystal reference ligand alongside redocked pose">Crystal Overlay</button>
                </div>
              </div>
              <div class="kite-table-wrap">
                <table class="kite-table" id="dock-poses-table" data-tour-id="docking.posesTable">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th title="Search engine that generated this pose">Src</th>
                      <th class="num" title="Mean 3-CNN pose probability score (0–1, higher is better)">CNN</th>
                      <th class="num" title="Mean 3-CNN predicted binding affinity (pK = −log10 Kd; ΔG_CNN ≈ −1.364 × pK kcal/mol)">pK</th>
                      <th class="num" title="Engine-specific native docking score (kcal/mol for Vina/QVina/GNINA; dimensionless ChemPLP for KITE-GA)">Native</th>
                      <th class="num" id="dock-rmsd-th" title="RMSD lower-bound relative to top-ranked Pose #1 (Å)">RMSD</th>
                      <th class="num" title="Hydrogen bonds detected for this pose">H-B</th>
                      <th title="PoseBusters-inspired physical &amp; chemical pose validity (7 checks: bond lengths, angles, ring flatness, internal/protein/metal clashes, chirality)">Trust</th>
                    </tr>
                  </thead>
                  <tbody id="dock-poses-tbody">
                    <tr><td colspan="8" class="kite-empty-row">Run docking to generate ranked binding poses.</td></tr>
                  </tbody>
                </table>
              </div>
              <div class="kite-breakdown-row" id="dock-pose-breakdown" data-tour-id="docking.poseBreakdown"></div>
              ${$c.renderDockingAffinityResultsHtml()}
              <div class="kite-artifacts-bar" id="dock-artifacts-bar"></div>
              <div id="dock-next-step-bar" class="kite-next-step-bar" style="display:none;">
                <span class="kite-next-step-label">Next step</span>
                <div class="kite-next-step-actions">
                  <button id="btn-dock-next-contacts" data-tour-id="docking.nextContacts" class="kite-btn soft sm" type="button">Inspect Contacts &amp; 2D &rarr;</button>
                  <button id="btn-dock-next-studio" class="kite-btn primary sm" type="button">Studio Render &rarr;</button>
                </div>
              </div>
            </section>
            ${$c.isWasmWeb ? `
              <section class="kite-card" id="web-docking-guide">
                <div class="kite-card-header">
                  <span class="kite-card-title">Desktop Multi-Core &amp; GPU Engines</span>
                  <span class="kite-badge">Optional</span>
                </div>
                <p class="kite-hint" style="margin-top:0;">
                  Single-ligand <strong>AutoDock Vina / Vinardo</strong> docking runs 100% locally in your browser above. For multi-core Batch Screening, KITE Apex+, GNINA 3-CNN, AutoDock-GPU, or Boltz-2 GPU affinity, use KITE Studio Desktop or connect a local <code>kite-cli serve</code> engine:
                </p>
                <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;">
                  <a id="btn-web-download-desktop" class="kite-btn soft sm" data-web-ext-link="1" href="https://github.com/zduzgun/KITE-STUDIO/releases/tag/v1.0.0-rc.2" target="_blank" rel="noopener" style="text-decoration:none;">Download Desktop v1.0 RC2 &rarr;</a>
                  <a id="btn-web-open-portal" class="kite-btn sm" data-web-ext-link="1" href="https://kitestudio.duzgunlab.com/#download" target="_blank" rel="noopener" style="text-decoration:none;">Portal &amp; Docs</a>
                </div>
                <details class="kite-details" style="margin-top:8px;">
                  <summary>Connect Local Engine (<code>kite-cli serve</code>)</summary>
                  <div class="kite-form-stack" style="margin-top:6px;">
                    <label class="kite-field">
                      <span>Local Daemon URL</span>
                      <input id="web-local-daemon-url" class="kite-text-input mono" type="url" value="http://127.0.0.1:4242" placeholder="http://127.0.0.1:4242" />
                    </label>
                    <label class="kite-field">
                      <span>Session Token (optional)</span>
                      <input id="web-local-daemon-token" class="kite-text-input mono" type="password" placeholder="Optional bearer token" />
                    </label>
                    <button id="btn-web-connect-daemon" class="kite-btn soft sm" type="button">Connect Local Engine</button>
                  </div>
                </details>
              </section>
            ` : ''}
          </div>

          <!-- TAB 2: ANALYZE & 3D (ChimeraX / Mol* workflow) -->
          <div class="kite-tab-panel" data-panel="analyze" id="panel-analyze" data-analyze-section="view">
            ${$c.isWebEdition ? `
              <section class="kite-card">
                <div class="kite-card-header">
                  <span class="kite-card-title">Local Structure</span>
                  <button id="btn-analyze-upload-receptor" class="kite-btn soft sm" type="button">Open .pdb / .mmCIF</button>
                </div>
                <p class="kite-hint">File contents stay in this browser. The diagram uses browser-calculated contacts.</p>
              </section>
            ` : ''}
            <div class="kite-subtab-bar" id="analyze-section-bar" role="tablist" aria-label="Analyze Sections">
              <button type="button" class="kite-subtab-btn active" role="tab" aria-selected="true" data-analyze-tab="view">View</button>
              <button type="button" class="kite-subtab-btn" role="tab" aria-selected="false" data-analyze-tab="contacts" data-tour-id="analyze.contactsSubtab">Contacts <span class="kite-subtab-pill" id="analyze-contacts-tab-pill">0</span></button>
              <button type="button" class="kite-subtab-btn" role="tab" aria-selected="false" data-analyze-tab="validate"${$c.desktopOnly}>Validate</button>
              <button type="button" class="kite-subtab-btn" role="tab" aria-selected="false" data-analyze-tab="explore"${$c.isWebEdition ? ' hidden' : ''}>Explore</button>
            </div>
            <section class="kite-card highlight" data-analyze-group="view">
              <div class="kite-card-header">
                <span class="kite-card-title">Publication Handoff</span>
                <div class="kite-header-actions">
                  <button type="button" class="kite-chip sm active" id="btn-analyze-crystal-overlay" aria-pressed="true" style="display:none;" title="Show crystal reference ligand alongside redocked pose">Crystal Overlay</button>
                  <span class="kite-badge accent" id="analyze-pose-badge">Crystal Pose</span>
                </div>
              </div>
              <button id="btn-send-to-studio" class="kite-btn primary lg" type="button">
                Send View to Studio Render &rarr;
              </button>
              <div class="kite-analyze-target-bar" id="analyze-ligand-target-bar" style="display:none;">
                <span class="kite-mini-label" style="margin-bottom:0;">Analysis Target</span>
                <div class="kite-chip-row compact" role="group" aria-label="Analysis Target Ligand">
                  <button type="button" class="kite-chip sm active" id="btn-analyze-target-pose" data-analyze-target="pose" aria-pressed="true">Redocked #1</button>
                  <button type="button" class="kite-chip sm" id="btn-analyze-target-crystal" data-analyze-target="crystal" aria-pressed="false">Crystal</button>
                </div>
              </div>
              <p class="kite-hint">
                Copies exact Mol* camera framing &amp; active ligand pose into the WebGPU Path Tracer + Intel OIDN renderer.
              </p>
            </section>

            <section class="kite-card" data-analyze-group="view">
              <div class="kite-card-header">
                <span class="kite-card-title">3D Representation</span>
                <button id="btn-focus-ligand" data-tour-id="analyze.focusLigand" class="kite-btn sm" type="button">Focus Ligand</button>
              </div>
              <div class="kite-chip-row compact">
                <button class="kite-btn sm soft" id="btn-view-pocket-focus" data-view-shortcut="pocket-focus" type="button">Pocket Focus</button>
                <button class="kite-btn sm" id="btn-view-full-complex" data-view-shortcut="full-complex" type="button">Full Complex</button>
                <button class="kite-btn sm" id="btn-view-surface-pocket" data-view-shortcut="surface-pocket" type="button">Surface + Pocket</button>
              </div>
              <div class="kite-chip-row">
                <button class="kite-chip active" data-rep="cartoon" id="rep-cartoon" type="button">Cartoon</button>
                <button class="kite-chip" data-rep="surface" id="rep-surface" type="button">Surface</button>
                <button class="kite-chip active" data-rep="pocketSticks" id="rep-pocket" type="button">Pocket Sticks</button>
                <button class="kite-chip active" data-rep="ligand" id="rep-ligand" type="button">Ligand</button>
                <button class="kite-chip active" data-rep="crystalLigand" id="rep-crystal-ligand" type="button" style="display:none;">Crystal Ligand</button>
                <button class="kite-chip active" data-rep="hbonds" id="rep-hbonds" type="button">H-Bonds</button>
                <button class="kite-chip active" data-rep="metals" id="rep-metals" type="button">Metals</button>
              </div>
              <div class="kite-ligand-style-wrap">
                <span class="kite-mini-label" id="analyze-ligand-style-label">Ligand Style</span>
                <div class="kite-chip-row compact" id="ligand-style-row" role="group" aria-label="Ligand 3D Style">
                  ${$c.LIGAND_STYLE_OPTIONS.map(
                    (opt) =>
                      `<button class="kite-chip sm${opt.id === $c.sceneAppearanceState.ligandStyle ? ' active' : ''}" data-ligand-style="${$c.escapeHtml(opt.id)}" type="button">${$c.escapeHtml(opt.shortLabel)}</button>`
                  ).join('')}
                </div>
                <div class="kite-ligand-surface-controls" id="ligand-surface-controls" style="display:${$c.sceneAppearanceState.ligandStyle === 'surface' ? 'grid' : 'none'};">
                  <div class="kite-field">
                    <label for="ligand-surface-mode">Envelope</label>
                    <select id="ligand-surface-mode" class="kite-select-sm">
                      ${$c.LIGAND_SURFACE_MODE_OPTIONS.map(
                        (m) =>
                          `<option value="${$c.escapeHtml(m.id)}" ${m.id === $c.sceneAppearanceState.ligandSurfaceMode ? 'selected' : ''}>${$c.escapeHtml(m.label)}</option>`
                      ).join('')}
                    </select>
                  </div>
                  <div class="kite-field">
                    <label for="ligand-surface-colormode">Coloring</label>
                    <select id="ligand-surface-colormode" class="kite-select-sm">
                      ${$c.LIGAND_SURFACE_COLOR_OPTIONS.map(
                        (c) =>
                          `<option value="${$c.escapeHtml(c.id)}" ${c.id === $c.sceneAppearanceState.ligandSurfaceColorMode ? 'selected' : ''}>${$c.escapeHtml(c.label)}</option>`
                      ).join('')}
                    </select>
                  </div>
                  <div class="kite-field">
                    <label for="ligand-surface-opacity">Opacity (<span id="ligand-surface-opacity-val">${Math.round(Number($c.sceneAppearanceState.ligandSurfaceOpacity ?? 1.0) * 100)}%</span>)</label>
                    <input id="ligand-surface-opacity" class="kite-range" type="range" min="0.10" max="1.00" step="0.05" value="${Number($c.sceneAppearanceState.ligandSurfaceOpacity ?? 1.0).toFixed(2)}" />
                  </div>
                </div>
                <div class="kite-ligand-appear-row" id="analyze-ligand-appearance">
                  <div class="kite-field">
                    <label for="analyze-ligand-material">Texture</label>
                    <select id="analyze-ligand-material" class="kite-select-sm">
                      ${$c.MATERIAL_TEXTURE_LIST.map(
                        (m) =>
                          `<option value="${$c.escapeHtml(m.id)}" ${m.id === $c.sceneAppearanceState.components.ligand.material ? 'selected' : ''}>${$c.escapeHtml(m.label)}</option>`
                      ).join('')}
                    </select>
                  </div>
                  <div class="kite-field">
                    <label for="analyze-ligand-colormode">Coloring</label>
                    <select id="analyze-ligand-colormode" class="kite-select-sm">
                      <option value="cpk" ${$c.sceneAppearanceState.components.ligand.colorMode === 'cpk' ? 'selected' : ''}>CPK</option>
                      <option value="uniform" ${$c.sceneAppearanceState.components.ligand.colorMode === 'uniform' ? 'selected' : ''}>Uniform</option>
                    </select>
                  </div>
                  <div class="kite-field kite-color-field">
                    <label for="analyze-ligand-color">Color</label>
                    <input type="color" id="analyze-ligand-color" class="kite-color-swatch" value="${$c.escapeHtml($c.sceneAppearanceState.components.ligand.color)}" title="Active ligand color" />
                  </div>
                </div>
                <div class="kite-crystal-appear-wrap" id="analyze-crystal-appearance" style="display:none;">
                  <span class="kite-mini-label" id="analyze-crystal-style-label">Crystal Reference</span>
                  <div class="kite-ligand-appear-row crystal">
                    <div class="kite-field">
                      <label for="analyze-crystal-style">Style</label>
                      <select id="analyze-crystal-style" class="kite-select-sm">
                        ${$c.CRYSTAL_LIGAND_STYLE_OPTIONS.map(
                          (opt) =>
                            `<option value="${$c.escapeHtml(opt.id)}" ${opt.id === $c.sceneAppearanceState.crystalLigandStyle ? 'selected' : ''}>${$c.escapeHtml(opt.label)}</option>`
                        ).join('')}
                      </select>
                    </div>
                    <div class="kite-field">
                      <label for="analyze-crystal-material">Texture</label>
                      <select id="analyze-crystal-material" class="kite-select-sm">
                        ${$c.MATERIAL_TEXTURE_LIST.map(
                          (m) =>
                            `<option value="${$c.escapeHtml(m.id)}" ${m.id === $c.sceneAppearanceState.components.crystalLigand.material ? 'selected' : ''}>${$c.escapeHtml(m.label)}</option>`
                        ).join('')}
                      </select>
                    </div>
                    <div class="kite-field">
                      <label for="analyze-crystal-colormode">Coloring</label>
                      <select id="analyze-crystal-colormode" class="kite-select-sm">
                        <option value="uniform" ${$c.sceneAppearanceState.components.crystalLigand.colorMode === 'uniform' ? 'selected' : ''}>Uniform</option>
                        <option value="cpk" ${$c.sceneAppearanceState.components.crystalLigand.colorMode === 'cpk' ? 'selected' : ''}>CPK</option>
                      </select>
                    </div>
                    <div class="kite-field kite-color-field">
                      <label for="analyze-crystal-color">Color</label>
                      <input type="color" id="analyze-crystal-color" class="kite-color-swatch" value="${$c.escapeHtml($c.sceneAppearanceState.components.crystalLigand.color)}" title="Crystal reference ligand color" />
                    </div>
                  </div>
                </div>
              </div>
              <div class="kite-surface-row">
                <div class="kite-field">
                  <label for="surface-mode-select">Surface Model</label>
                  <select id="surface-mode-select" data-tour-id="analyze.surfaceMode" class="kite-select-sm">
                    ${$c.SURFACE_MODE_OPTIONS.map(
                      (m) =>
                        `<option value="${$c.escapeHtml(m.id)}" ${m.id === $c.sceneAppearanceState.surfaceMode ? 'selected' : ''}>${$c.escapeHtml(m.label)}</option>`
                    ).join('')}
                  </select>
                </div>
                    <div class="kite-field">
                      <label for="surface-quality-select">Resolution</label>
                      <select id="surface-quality-select" class="kite-select-sm">
                        ${$c.SURFACE_QUALITY_OPTIONS.map(
                          (q) =>
                            `<option value="${$c.escapeHtml(q.id)}" ${q.id === ($c.sceneAppearanceState.surfaceQuality || 'high') ? 'selected' : ''}>${$c.escapeHtml(q.label)}</option>`
                        ).join('')}
                      </select>
                    </div>
                    <div class="kite-field">
                      <label for="surface-probe-input">Probe (&Aring;)</label>
                      <input id="surface-probe-input" type="number" min="0.8" max="2.0" step="0.1" value="${$c.sceneAppearanceState.surfaceProbeRadius.toFixed(1)}" />
                    </div>
                  </div>
                  <div class="kite-field" style="margin-top:6px;">
                    <label for="surface-colormode-select">Surface Coloring</label>
                    <select id="surface-colormode-select" class="kite-select-sm" aria-label="Molecular Surface Coloring">
                      ${$c.SCENE_COMPONENT_META.surface.allowColorModes
                        .map(
                          (m) =>
                            `<option value="${$c.escapeHtml(m)}" ${m === $c.sceneAppearanceState.components.surface.colorMode ? 'selected' : ''}>${$c.escapeHtml($c.COMPONENT_COLOR_MODE_LABELS[m] || m)}</option>`
                        )
                        .join('')}
                    </select>
                  </div>
                  <div class="kite-field kite-smooth-row">
                    <label for="surface-smooth-input">Smoothness (<span id="surface-smooth-val">${Number($c.sceneAppearanceState.surfaceSmoothness ?? 6)}</span>)</label>
                    <input id="surface-smooth-input" class="kite-range" type="range" min="0" max="10" step="1" value="${Number($c.sceneAppearanceState.surfaceSmoothness ?? 6)}" />
                  </div>
                  <div class="kite-sasa-readout" id="surface-sasa-readout"${$c.desktopOnly}>Surface standby · SES (Connolly) 1.4 &Aring; · High (0.35 &Aring;) · Smooth 6</div>
                  <div class="kite-prep-grid" style="margin-top:8px;padding-top:8px;border-top:1px solid #e2e8f0;">
                    <div class="kite-field">
                      <label for="cartoon-quality-select">Cartoon Resolution</label>
                      <select id="cartoon-quality-select" class="kite-select-sm">
                        ${$c.CARTOON_QUALITY_OPTIONS.map(
                          (q) =>
                            `<option value="${$c.escapeHtml(q.id)}" ${q.id === ($c.sceneAppearanceState.cartoonQuality || 'high') ? 'selected' : ''}>${$c.escapeHtml(q.label)}</option>`
                        ).join('')}
                      </select>
                    </div>
                    <div class="kite-field">
                      <label for="cartoon-smooth-input">Cartoon Smooth (<span id="cartoon-smooth-val">${Number($c.sceneAppearanceState.cartoonSmoothness ?? 5)}</span>)</label>
                      <input id="cartoon-smooth-input" class="kite-range" type="range" min="0" max="10" step="1" value="${Number($c.sceneAppearanceState.cartoonSmoothness ?? 5)}" />
                    </div>
                  </div>
                  ${$c.isWebEdition ? '<p class="kite-hint">Mol* surface preview. Rust EDT surfaces and quantitative SASA are desktop only.</p>' : ''}
            </section>

            ${$c.renderResidueSelectionCardHtml({ escapeHtml: $c.escapeHtml })}

            <section class="kite-card" id="residue-labels-card" data-analyze-group="view">
              <div class="kite-card-header">
                <span class="kite-card-title">Residue Labels</span>
                <span class="kite-badge" id="res-labels-badge">Off</span>
              </div>
              <div class="kite-chip-row compact">
                <button class="kite-chip sm active" id="btn-rlabel-off" data-rlabel-scope="off" type="button">Off</button>
                <button class="kite-chip sm" id="btn-rlabel-interacting" data-rlabel-scope="interacting" type="button">Contacts</button>
                <button class="kite-chip sm" id="btn-rlabel-pocket" data-rlabel-scope="pocket" type="button">Pocket 5&Aring;</button>
                <button class="kite-chip sm" id="btn-rlabel-pinned" data-rlabel-scope="pinned" type="button">Pinned</button>
              </div>
              <div class="kite-label-grid">
                <div class="kite-field">
                  <label for="res-label-format">Format</label>
                  <select id="res-label-format" class="kite-select-sm">
                    ${$c.RESIDUE_LABEL_FORMATS.map(
                      (f) =>
                        `<option value="${$c.escapeHtml(f.id)}" ${f.id === $c.DEFAULT_RESIDUE_LABEL_CONFIG.format ? 'selected' : ''}>${$c.escapeHtml(f.label)}</option>`
                    ).join('')}
                  </select>
                </div>
                <div class="kite-field">
                  <label for="res-label-style">Style</label>
                  <select id="res-label-style" class="kite-select-sm">
                    <option value="halo" selected>Halo Text</option>
                    <option value="pill">Badge Pill</option>
                  </select>
                </div>
                <div class="kite-field">
                  <label for="res-label-size">Size</label>
                  <input id="res-label-size" type="number" min="9" max="20" value="12" />
                </div>
              </div>
              <div class="kite-custom-tpl-wrap" id="res-label-custom-wrap" style="display:none">
                <div class="kite-field">
                  <label for="res-label-custom-template">Template ({Res}, {RES}, {1}, {num}, {chain})</label>
                  <input id="res-label-custom-template" class="kite-text-input mono" type="text" value="{Res}{num}" placeholder="{Res}{num}" />
                </div>
              </div>
              <div class="kite-check-row" style="margin-top:6px;align-items:center;justify-content:space-between;">
                <label class="kite-check-label">
                  <input id="res-label-studio-sync" type="checkbox" checked />
                  <span>Show in Studio &amp; PNG</span>
                </label>
                <div class="kite-label-pin-btns">
                  <button id="btn-rlabel-pin-selected" class="kite-btn sm soft" type="button">Pin Selected</button>
                  <button id="btn-rlabel-clear-pinned" class="kite-btn sm" type="button">Clear Pins</button>
                </div>
              </div>
            </section>

            ${$c.renderViewOpticsCardHtml({ prefix: 'analyze', escapeHtml: $c.escapeHtml, initialOptics: $c.sceneAppearanceState.viewOptics })}

            <section class="kite-card" data-analyze-group="view">
              <div class="kite-card-header">
                <span class="kite-card-title">Geometry Measurements</span>
                <div style="display:flex;align-items:center;gap:4px;">
                  <span class="kite-badge" id="measurements-count-badge">0</span>
                  <button class="kite-chip xs" id="btn-measure-export-csv" type="button" title="Copy measurement table as CSV for publication tables" disabled>Copy CSV</button>
                </div>
              </div>
              <div class="kite-chip-row">
                <button class="kite-chip active" id="btn-measure-off" data-measure-mode="off" type="button">Inspect</button>
                <button class="kite-chip" id="btn-measure-dist" data-measure-mode="distance" type="button">Distance 2pt</button>
                <button class="kite-chip" id="btn-measure-angle" data-measure-mode="angle" type="button">Angle 3pt</button>
                <button class="kite-chip" id="btn-measure-dihedral" data-measure-mode="dihedral" type="button">Dihedral 4pt</button>
                <button class="kite-btn sm" id="btn-measure-clear" type="button">Clear</button>
              </div>
              <div class="kite-measure-banner" id="measure-pending-banner">Inspect mode · Select Distance 2pt, Angle 3pt, or Dihedral 4pt to pick atoms in 3D or below.</div>
              <div class="kite-measure-manual" id="measure-manual-row">
                <select id="measure-atom-a" class="kite-select-sm" aria-label="Atom A"></select>
                <select id="measure-atom-b" class="kite-select-sm" aria-label="Atom B"></select>
                <select id="measure-atom-c" class="kite-select-sm" aria-label="Atom C" disabled style="display:none"></select>
                <select id="measure-atom-d" class="kite-select-sm" aria-label="Atom D" disabled style="display:none"></select>
                <button id="btn-measure-add" class="kite-btn soft sm" type="button" disabled>Measure</button>
              </div>
              <div class="kite-table-wrap">
                <table class="kite-table" id="measurements-table">
                  <thead>
                    <tr>
                      <th>Type</th>
                      <th>Atoms</th>
                      <th class="num">Value</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody id="measurements-tbody">
                    <tr><td colspan="4" class="kite-empty-row">No geometry measurements yet. Pick atoms in 3D or select below.</td></tr>
                  </tbody>
                </table>
              </div>
            </section>

            ${$c.isWebEdition ? '<p class="kite-hint" data-analyze-group="validate">Structural superposition is desktop only.</p>' : ''}
            <section class="kite-card" id="superpose-card" data-analyze-group="validate"${$c.desktopOnly}>
              <div class="kite-card-header">
                <span class="kite-card-title">Structural Alignment (Superpose)</span>
                <span class="kite-badge" id="superpose-badge">Idle</span>
              </div>
              <div class="kite-superpose-ref-row">
                <span class="kite-kv-k">Ref</span>
                <span class="kite-badge accent" id="superpose-ref-label">${$c.escapeHtml($c.activeReferenceComplexId)}</span>
                <div class="kite-superpose-mobile-wrap">
                  <select id="superpose-mobile-select" class="kite-select-sm" aria-label="Mobile Complex">
                    ${$c.complexInventoryState
                      .map(
                        (c) =>
                          `<option value="${$c.escapeHtml(c.id)}" ${c.id === $c.defaultMobileComplex ? 'selected' : ''}>${$c.escapeHtml(c.title || c.id)}</option>`
                      )
                      .join('')}
                  </select>
                  <button id="btn-superpose-upload-mobile" class="kite-btn sm" type="button" title="Upload mobile .pdb or .cif">+ PDB/CIF</button>
                  <input id="superpose-mobile-file-input" type="file" accept=".pdb,.ent,.cif,.mmcif" style="display:none" />
                </div>
              </div>
              <div class="kite-prep-grid">
                <div class="kite-field">
                  <label for="superpose-mode-select">Mode</label>
                  <select id="superpose-mode-select" class="kite-select-sm">
                    <option value="ca_sequence" selected>C&#945; Sequence (BLOSUM62)</option>
                    <option value="backbone">Backbone (N, CA, C, O)</option>
                    <option value="pocket_5a">Binding Pocket (5 &Aring;)</option>
                  </select>
                </div>
                <div class="kite-field">
                  <label for="superpose-prune-cutoff">Prune (&Aring;)</label>
                  <input id="superpose-prune-cutoff" type="number" min="0.5" max="20" step="0.5" value="2.0" />
                </div>
                <div class="kite-field">
                  <label for="superpose-ref-chain">Ref Chain</label>
                  <input id="superpose-ref-chain" class="kite-text-input" type="text" maxlength="8" placeholder="Auto" />
                </div>
                <div class="kite-field">
                  <label for="superpose-mob-chain">Mob Chain</label>
                  <input id="superpose-mob-chain" class="kite-text-input" type="text" maxlength="8" placeholder="Auto" />
                </div>
              </div>
              <div class="kite-check-row" style="margin-top:6px;">
                <label class="kite-check-label">
                  <input id="superpose-prune-check" type="checkbox" checked />
                  <span>Iterative ChimeraX Outlier Pruning</span>
                </label>
              </div>
              <div class="kite-action-row" style="margin-top:6px;">
                <button id="btn-superpose-run" class="kite-btn primary sm" type="button">Align &amp; Overlay</button>
                <button id="btn-superpose-clear" class="kite-btn sm" type="button" disabled>Clear Overlay</button>
                <button id="btn-superpose-export-pdb" class="kite-btn sm" type="button" disabled>Export .pdb</button>
              </div>
              <div class="kite-superpose-overlay-row" id="superpose-overlay-controls" style="display:none">
                <label class="kite-check-label">
                  <input id="superpose-overlay-visible" type="checkbox" checked />
                  <span>Overlay</span>
                </label>
                <input id="superpose-overlay-color" class="kite-color-swatch" type="color" value="#d97706" title="Aligned Mobile Color" />
                <input id="superpose-overlay-opacity" class="kite-range" type="range" min="0.2" max="1" step="0.05" value="0.88" aria-label="Overlay Opacity" />
                <span class="kite-mono-meta" id="superpose-overlay-opacity-val">0.88</span>
              </div>
              <div class="kite-superpose-metrics" id="superpose-metrics" style="display:none"></div>
              <div class="kite-hint" id="superpose-status" style="margin-top:6px;">Select a mobile structure and click Align &amp; Overlay to inspect 3D fit.</div>
              <div id="superpose-pairs-wrap" style="display:none">
                <div class="kite-superpose-pairs-head">
                  <span class="kite-section-label">Residue C&#945; Deviations</span>
                  <button id="superpose-sort-dev" class="kite-chip sm active" type="button">Highest &Delta;</button>
                </div>
                <div class="kite-table-wrap">
                  <table class="kite-table" id="superpose-pairs-table">
                    <thead>
                      <tr>
                        <th>Ref</th>
                        <th>Mob</th>
                        <th class="num">&Delta; (&Aring;)</th>
                        <th>Fit</th>
                      </tr>
                    </thead>
                    <tbody id="superpose-pairs-tbody"></tbody>
                  </table>
                </div>
              </div>
            </section>

            ${$c.isWebEdition ? '' : $c.renderMutationLabCardHtml()}
            ${$c.isWebEdition ? '' : $c.renderPocketHunterCardHtml()}
            ${$c.isWebEdition ? '' : $c.renderMedchemLabCardHtml()}
            ${$c.isWebEdition ? '' : $c.renderPharmacophoreCardHtml()}
            ${$c.isWebEdition ? '' : $c.renderDensityStudioCardHtml()}
            ${$c.isWebEdition ? '' : $c.renderHydrositeCardHtml()}
            ${$c.isWebEdition ? '' : $c.renderTrustShieldCardHtml()}

            <section class="kite-card" data-analyze-group="contacts">
              <div class="kite-card-header">
                <span class="kite-card-title" title="KITE geometric criteria: H-Bond 2.2–3.6 Å (D–H···A ≥ 100° or R–D···A ≥ 85° cone); Salt Bridge ≤ 5.5 Å (Asp/Glu vs Lys/Arg; His treated neutral by default at pH 7.4); Hydrophobic apolar C–C ≤ 4.0 Å; π-Stack ≤ 5.5 Å (offset ≤ 2.0 Å); Halogen C–X···A ≤ 4.0 Å (≥ 135°); Metal ≤ 2.8 Å (Zn/Mg/Fe/Cu/Ca/Mn/Co/Ni/Cd).">Rust Interactions Table</span>
                <span class="kite-badge ok" id="interactions-count-badge">0 contacts</span>
              </div>
              <div class="kite-muted" style="font-size:10px;line-height:1.35;margin-bottom:6px">
                H-Bond: 2.2–3.6 Å (≥100° D–H···A / ≥85° R–D···A) · Salt: 1.5–5.5 Å (Lys/Arg vs Asp/Glu; His neutral at pH 7.4) · Metal: ≤2.8 Å (Zn/Mg/Fe/Cu/Ca/Mn/Co/Ni/Cd).
              </div>
              <details id="interactions-rules-details" class="kite-details" style="margin:0 0 6px 0;">
                <summary>Rules &amp; exceptions</summary>
                <ul style="margin:4px 0 0 14px;padding:0;font-size:10px;line-height:1.4;color:#334155">
                  <li><strong>Hydrogen Bonds (2.2–3.6 &Aring;):</strong> Protein N/O (or Cys SG) paired with ligand N/O. Uses <strong>D–H&middot;&middot;&middot;A &ge; 100&deg;</strong> when explicit H atoms are present or when virtual H positions are constructed for degree-2/3 donors; uses the fallback cone <strong>R–D&middot;&middot;&middot;A &ge; 85&deg;</strong> for rotatable single-neighbor donors without explicit H. Donors with 0 heavy neighbors skip the directional angle check.</li>
                  <li><strong>H-Bond metal exclusions:</strong> Atom pairs co-coordinating the same metal ion (shared-metal coordination sphere) and metal-bound His ND1/NE2 atoms are excluded from H-bonds.</li>
                  <li><strong>Salt Bridges (1.5–5.5 &Aring; between charge-group centroids):</strong> Protein anionic Asp/Glu carboxylates (OD1/OD2, OE1/OE2) and cationic Lys NZ / Arg NH1, NH2, NE paired against opposite ligand charged groups. <strong>His is assumed neutral by default at pH 7.4</strong> (histidine protonation is not measured from coordinates; tools such as PLIP treat protonatable His as positively charged).</li>
                  <li><strong>Metal Coordination (&le; 2.8 &Aring;):</strong> Supported catalytic/structural ions: ZN, MG, FE, CU, CA, MN, CO, NI, CD (unsupported heavy metals raise a preparation warning).</li>
                  <li><strong>Other contacts:</strong> Hydrophobic apolar C–C &le; 4.0 &Aring; (excluding &pi;-stacked ring pairs); &pi;-Stacking &le; 5.5 &Aring; (plane offset &le; 2.0 &Aring;, angle &le; 30&deg; parallel or &ge; 60&deg; T-shaped); Halogen C–X&middot;&middot;&middot;A &le; 4.0 &Aring; (&ge; 135&deg;).</li>
                </ul>
              </details>
              <div class="kite-chip-row" id="interaction-filter-row">
                <button class="kite-chip active" data-ifilter="ALL" type="button">All</button>
                <button class="kite-chip" data-ifilter="HydrogenBond" type="button">H-Bond</button>
                <button class="kite-chip" data-ifilter="HalogenBond" type="button">Halogen</button>
                <button class="kite-chip" data-ifilter="Hydrophobic" type="button">Hydroph.</button>
                <button class="kite-chip" data-ifilter="SaltBridge" type="button">Salt</button>
                <button class="kite-chip" data-ifilter="PiStacking" type="button">&pi;-Stack</button>
                <button class="kite-chip" data-ifilter="MetalCoordination" type="button">Metal</button>
              </div>
              <div class="kite-table-wrap tall">
                <table class="kite-table" id="interactions-table" data-tour-id="analyze.interactionsTable">
                  <thead>
                    <tr>
                      <th>Type</th>
                      <th>Residue</th>
                      <th>Atoms</th>
                      <th class="num">Dist (&Aring;)</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody id="interactions-tbody">
                    <tr><td colspan="5" class="kite-empty-row">Loading deterministic Rust contacts...</td></tr>
                  </tbody>
                </table>
              </div>
              <p class="kite-hint">Click any row to focus in 3D · Use pin or ruler icons to add publication labels &amp; 3D dashed distances.</p>
            </section>

            <section class="kite-card" id="diagram-2d-card" data-tour-id="analyze.diagram2dCard" data-analyze-group="contacts">
              <div class="kite-card-header">
                <span class="kite-card-title">2D Pocket Interaction Diagram</span>
                <span class="kite-badge" id="diagram-2d-badge">Standby</span>
              </div>
              <div class="kite-d2-theme-row" id="diagram-2d-themes" role="group" aria-label="2D Pastel Themes">
                ${$c.DIAGRAM_2D_THEME_LIST.map(
                  (t) =>
                    `<button type="button" class="kite-chip kite-d2-theme-btn ${t.id === $c.diagram2dThemeId ? 'active' : ''}" data-d2-theme="${$c.escapeHtml(t.id)}" title="${$c.escapeHtml(t.subtitle)}">${$c.escapeHtml(t.label)}</button>`
                ).join('')}
              </div>
              <div class="kite-d2-toolbar">
                <div class="kite-d2-seg-group" id="diagram-2d-dist-mode" role="group" aria-label="Distance Mode">
                  <button type="button" class="kite-chip sm kite-d2-dist-btn" data-d2-dist="off">Off</button>
                  <button type="button" class="kite-chip sm kite-d2-dist-btn active" data-d2-dist="polar">Polar</button>
                  <button type="button" class="kite-chip sm kite-d2-dist-btn" data-d2-dist="all">All</button>
                </div>
                <details class="kite-d2-layers-menu" id="diagram-2d-layers-menu">
                  <summary class="kite-btn sm">Layers ▾</summary>
                  <div class="kite-d2-layers-panel">
                    <label class="kite-d2-check">
                      <input id="diagram-2d-layer-ribbon" type="checkbox" checked />
                      <span>Backbone ribbon</span>
                    </label>
                    <label class="kite-d2-check">
                      <input id="diagram-2d-layer-links" type="checkbox" />
                      <span>Pocket links</span>
                    </label>
                    <label class="kite-d2-check">
                      <input id="diagram-2d-layer-solvent" type="checkbox" />
                      <span>Solvent halo</span>
                    </label>
                  </div>
                </details>
                <div class="kite-d2-actions">
                  <button id="btn-diagram-2d-print85" class="kite-btn sm" type="button" aria-pressed="false" title="85 mm single-column publication preview">85 mm</button>
                  <button id="btn-diagram-2d-expand" class="kite-btn sm" type="button" aria-expanded="false">Expand 2D</button>
                  <button id="btn-diagram-2d-svg" class="kite-btn sm" type="button">.svg</button>
                  <button id="btn-diagram-2d-png" class="kite-btn sm" type="button">.png</button>
                </div>
              </div>
              <div class="kite-d2-status" id="diagram-2d-status">Click a residue or contact edge to focus in 3D and pin distances.</div>
              <div class="kite-d2-stage" id="diagram-2d-host"></div>
            </section>

            ${$c.renderPoseComparisonCardHtml()}
          </div>

          <!-- TAB 3: STUDIO RENDER (WebGPU Path Tracer + OIDN) -->
          <div class="kite-tab-panel" data-panel="studio" id="panel-studio">
            ${$c.renderStudioModeSwitcherHtml({ escapeHtml: $c.escapeHtml, initialMode: $c.sceneAppearanceState.studioMode })}
            ${$c.renderStudioModeCardsHtml({ escapeHtml: $c.escapeHtml, initialAppearance: $c.sceneAppearanceState })}

            <section class="kite-card" id="studio-style-presets-card" data-tour-id="studio.presetsCard">
              <div class="kite-card-header">
                <span class="kite-card-title" id="studio-presets-card-title">Scientific Figure Presets</span>
                <span class="kite-badge accent" id="preset-badge">${$c.escapeHtml($c.initialPreset)}</span>
              </div>
              <div class="kite-preset-list" id="inspector-presets">
                ${$c.presets
                  .map(
                    (p) =>
                      `<button class="kite-preset-item ${p.id === $c.initialPreset ? 'active' : ''}" data-preset="${$c.escapeHtml(p.id)}" data-preset-orig-label="${$c.escapeHtml(p.label)}">${$c.escapeHtml(p.id === 'active-scene' ? 'Active Scene' : p.label)}</button>`
                  )
                  .join('')}
                ${$c.SCIENTIFIC_PUBLICATION_PRESETS.filter((p) => p.id !== 'active-scene')
                  .map(
                    (p) =>
                      `<button class="kite-preset-item ${p.id === $c.initialPreset ? 'active' : ''}" data-preset="${$c.escapeHtml(p.id)}" data-preset-orig-label="${$c.escapeHtml(p.label)}" title="${$c.escapeHtml(p.summary)}">${$c.escapeHtml(p.label)}</button>`
                  )
                  .join('')}
              </div>
              <div class="kite-check-row" style="margin-top:8px;">
                <label class="kite-check-label">
                  <input id="studio-preset-apply-vis" type="checkbox" />
                  <span>Override component visibility</span>
                </label>
              </div>
            </section>

            <section class="kite-card highlight" id="card-studio-scene-sync">
              <div class="kite-card-header">
                <span class="kite-card-title">Active Scene &amp; Camera Sync</span>
                <span class="kite-badge" id="studio-sync-badge">Default View</span>
              </div>
              <div class="kite-action-row">
                <button id="btn-sync-from-molstar" class="kite-btn soft" type="button">Sync Camera &amp; Active Scene</button>
                <button id="btn-level-studio-camera" class="kite-btn sm" type="button" title="Align camera horizon upright without moving target or distance">Level</button>
              </div>
              <div class="kite-action-row" style="margin-top:4px;">
                <button id="btn-studio-full-view" class="kite-btn sm" type="button" title="Frame entire protein cleanly with margin">Full View</button>
                <button id="btn-studio-pocket-view" class="kite-btn sm" type="button" title="Focus Studio camera onto ligand binding pocket">Pocket View</button>
                <button id="btn-studio-reveal-pocket" class="kite-btn soft sm" type="button" title="Automatically find an unobstructed open-pocket view of the ligand (AR-03)">Reveal Pocket</button>
                <button id="btn-studio-restore-cam" class="kite-btn sm" type="button" style="display:none" title="Restore camera angle from before Reveal Pocket">Restore View</button>
              </div>
              <div id="studio-reveal-notice" class="kite-art-notice warn" style="display:none;margin-top:6px;">
                <span id="studio-reveal-notice-text" style="flex:1;min-width:0;"></span>
                <button id="btn-studio-reveal-expose-ligand" class="kite-chip xs active" type="button">Expose ligand (carve cavity)</button>
                <button id="btn-studio-reveal-dismiss" class="kite-chip xs" type="button" title="Dismiss notice">×</button>
              </div>
              <div class="kite-prep-grid" style="margin-top:6px;">
                <div class="kite-field">
                  <label for="studio-bg-select">Background</label>
                  <div style="display:flex;gap:4px;align-items:center;">
                    <select id="studio-bg-select" class="kite-select-sm" style="flex:1;">
                      ${$c.STUDIO_BACKGROUND_OPTIONS.map(
                        (b) =>
                          `<option value="${$c.escapeHtml(b.id)}" ${b.id === $c.sceneAppearanceState.background ? 'selected' : ''}>${$c.escapeHtml(b.label)}</option>`
                      ).join('')}
                      <option value="custom" ${$c.sceneAppearanceState.background === 'custom' ? 'selected' : ''}>Custom Artistic Color</option>
                    </select>
                    <input id="studio-bg-custom-color" class="kite-color-swatch" type="color" value="${$c.escapeHtml($c.sceneAppearanceState.backgroundHex || '#0b1a36')}" title="Custom Background Color" style="display:none;flex-shrink:0;" />
                  </div>
                </div>
                <div class="kite-field">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
                    <label for="studio-lighting-select" style="margin:0;">Lighting</label>
                    <button id="btn-toggle-light-rig" type="button" class="kite-chip xs" title="Open or close interactive 3-Point Light Dome controls" aria-expanded="false">☀ 3-Point Dome</button>
                  </div>
                  <select id="studio-lighting-select" class="kite-select-sm">
                    ${$c.STUDIO_LIGHTING_OPTIONS.map(
                      (l) =>
                        `<option value="${$c.escapeHtml(l.id)}" ${l.id === $c.sceneAppearanceState.lighting ? 'selected' : ''}>${$c.escapeHtml(l.label)}</option>`
                    ).join('')}
                  </select>
                </div>
              </div>
              <div class="kite-prep-grid" style="margin-top:6px;">
                <div class="kite-field">
                  <label for="studio-ao-slider">Ambient Occlusion (<span id="studio-ao-val">${Math.round(($c.sceneAppearanceState.ambientOcclusion ?? 0.62) * 100)}%</span>)</label>
                  <input id="studio-ao-slider" type="range" min="0" max="1" step="0.05" value="${($c.sceneAppearanceState.ambientOcclusion ?? 0.62).toFixed(2)}" />
                </div>
                <div class="kite-field" style="gap:4px;">
                  <label class="kite-check-label" style="margin-top:2px;">
                    <input id="studio-cast-shadows" type="checkbox" ${$c.sceneAppearanceState.castShadows !== false ? 'checked' : ''} />
                    <span>Cast Shadows</span>
                  </label>
                  <label for="studio-shadow-strength" style="font-size:11px;color:#475569;">Shadow Strength (<span id="studio-shadow-strength-val">${Math.round(($c.sceneAppearanceState.shadowStrength ?? 0.50) * 100)}%</span>)</label>
                  <input id="studio-shadow-strength" class="kite-range" type="range" min="0" max="1" step="0.05" value="${($c.sceneAppearanceState.shadowStrength ?? 0.50).toFixed(2)}" ${$c.sceneAppearanceState.castShadows === false ? 'disabled' : ''} />
                </div>
              </div>
              <div class="kite-check-row" style="margin-top:4px;">
                <label class="kite-check-label">
                  <input id="studio-include-labels" type="checkbox" checked />
                  <span>Include Residue &amp; Measurement Labels</span>
                </label>
              </div>
              <div class="kite-studio-annot-bar" id="studio-annotations-quick">
                <div class="kite-studio-annot-head">
                  <div class="kite-chip-row compact" style="margin:0;">
                    <button class="kite-chip xs active" data-studio-rlabel-scope="off" type="button">Off</button>
                    <button class="kite-chip xs" data-studio-rlabel-scope="interacting" type="button">Contacts</button>
                    <button class="kite-chip xs" data-studio-rlabel-scope="pocket" type="button">Pocket</button>
                    <button class="kite-chip xs" data-studio-rlabel-scope="pinned" type="button">Pinned</button>
                  </div>
                  <span class="kite-badge" id="studio-annot-summary">0 labels</span>
                </div>
                <div class="kite-studio-annot-grid">
                  <div class="kite-field">
                    <label for="studio-rlabel-style">Label Style</label>
                    <select id="studio-rlabel-style" class="kite-select-sm">
                      <option value="halo" selected>Halo Text</option>
                      <option value="pill">Badge Pill</option>
                    </select>
                  </div>
                  <div class="kite-field">
                    <label for="studio-rlabel-size">Size</label>
                    <input id="studio-rlabel-size" type="number" min="9" max="20" value="12" />
                  </div>
                  <button id="btn-studio-reset-label-offsets" class="kite-btn sm" type="button" title="Reset all manually dragged label positions" disabled>Reset Drag</button>
                </div>
                <p class="kite-studio-annot-tip">Drag any label or measurement badge on canvas to reposition · Double-click to reset.</p>
              </div>
              ${$c.renderManualLightRigHtml({ escapeHtml: $c.escapeHtml, initialAppearance: $c.sceneAppearanceState })}
              <div id="studio-browser-handoff-box" style="display:none;margin-top:8px;padding-top:8px;border-top:1px solid #d6dde8;">
                <div style="font-size:11px;color:#475569;margin-bottom:6px;line-height:1.35;">
                  WebGPU Path Tracer + Intel OIDN requires Chromium/Edge on Linux. Launch full GPU raytracing using this shared local session:
                </div>
                <div class="kite-action-row">
                  <button id="btn-open-browser-studio" class="kite-btn primary sm" type="button">Open WebGPU Studio in Browser &#8599;</button>
                </div>
                <div id="studio-browser-url-row" style="display:none;margin-top:6px;">
                  <div style="display:flex;gap:4px;align-items:center;">
                    <input id="studio-browser-url-input" class="kite-text-input mono" type="text" readonly aria-label="Local WebGPU Studio URL" style="font-size:10px;padding:3px 6px;" />
                    <button id="btn-copy-browser-url" class="kite-chip sm" type="button">Copy</button>
                  </div>
                  <div id="studio-browser-status" style="font-size:11px;color:#0f766e;margin-top:4px;"></div>
                </div>
              </div>
            </section>

            <section class="kite-card" id="component-materials-card">
              <div class="kite-card-header">
                <span class="kite-card-title" id="comp-mat-card-title">Representation &amp; Coloring</span>
                <div style="display:flex;align-items:center;gap:6px;">
                  <span class="kite-badge accent" id="comp-mat-badge">${$c.SCENE_COMPONENT_IDS.length} layers</span>
                  <button id="btn-comp-mat-lab-toggle" class="kite-chip xs" type="button" style="display:none" aria-expanded="false">Expand Lab</button>
                </div>
              </div>
              <div id="comp-mat-card-body">
              <div class="kite-comp-list" id="comp-mat-list">
                ${$c.SCENE_COMPONENT_IDS.map((cid) => {
                  const meta = $c.SCENE_COMPONENT_META[cid];
                  const c = $c.sceneAppearanceState.components[cid];
                  const hasMultiColorModes = Array.isArray(meta.allowColorModes) && meta.allowColorModes.length > 1;
                  return `
                    <div class="kite-comp-row" data-comp-row="${cid}">
                      <div class="kite-comp-row-top">
                        <label class="kite-comp-vis-wrap" title="Toggle ${$c.escapeHtml(meta.label)}">
                          <input type="checkbox" data-comp-vis="${cid}" ${c.visible ? 'checked' : ''} />
                          <span class="kite-comp-name">${$c.escapeHtml(meta.label)}</span>
                        </label>
                        <div class="kite-comp-row-right">
                          <input type="color" class="kite-color-swatch" data-comp-color="${cid}" value="${$c.escapeHtml(c.color)}" title="${$c.escapeHtml(meta.label)} color" />
                          <button type="button" class="kite-chip sm ${cid === $c.activeTuneComponent ? 'active' : ''}" data-comp-tune="${cid}">Tune</button>
                        </div>
                      </div>
                      <div class="kite-comp-row-controls${hasMultiColorModes ? ' has-color-mode' : ''}">
                        <select class="kite-select-sm kite-comp-mat" data-comp-mat="${cid}" aria-label="${$c.escapeHtml(meta.label)} texture" title="${$c.escapeHtml(meta.label)} material finish">
                          ${$c.MATERIAL_TEXTURE_LIST.map(
                            (m) =>
                              `<option value="${$c.escapeHtml(m.id)}" ${m.id === c.material ? 'selected' : ''}>${$c.escapeHtml(m.label)}</option>`
                          ).join('')}
                        </select>
                        ${hasMultiColorModes ? `
                        <select class="kite-select-sm kite-comp-colormode" data-comp-colormode="${cid}" aria-label="${$c.escapeHtml(meta.label)} coloring" title="${$c.escapeHtml(meta.label)} color scheme (e.g. Electrostatic, Hydrophobic/Hydrophilic, SASA, Chain)">
                          ${meta.allowColorModes
                            .map(
                              (m) =>
                                `<option value="${$c.escapeHtml(m)}" ${m === c.colorMode ? 'selected' : ''}>${$c.escapeHtml($c.COMPONENT_COLOR_MODE_LABELS[m] || m)}</option>`
                            )
                            .join('')}
                        </select>
                        ` : ''}
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>
              <div class="kite-tune-panel" id="comp-tune-panel" data-tune-open="0">
                <div class="kite-tune-panel-head">
                  <div class="kite-section-label" id="comp-tune-title" style="margin:0;">Pocket Residues · Satin Studio</div>
                  <button type="button" class="kite-chip xs" id="btn-comp-tune-close" title="Hide material fine-tuning sliders">Done &times;</button>
                </div>
                <div class="kite-tune-subpresets" id="comp-tune-subpresets" style="margin:6px 0 10px 0;padding:8px;border:1px solid #d6dde8;border-radius:8px;background:#f8fafc;">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:6px;">
                    <span class="kite-section-label" id="comp-tune-subpreset-title" style="margin:0;">Real-World Finishes</span>
                    <label class="kite-check-label" style="font-size:11px;gap:4px;" title="Also apply this real-world finish's characteristic tint color">
                      <input id="comp-tune-apply-color" type="checkbox" checked />
                      <span>Apply tint</span>
                    </label>
                  </div>
                  <div class="kite-field" style="margin-bottom:6px;">
                    <select id="comp-tune-subpreset-select" class="kite-select-sm" aria-label="Material Sub-Preset"></select>
                  </div>
                  <div class="kite-chip-row compact" id="comp-tune-subpreset-chips" style="flex-wrap:wrap;gap:4px;"></div>
                </div>
                <div class="kite-tune-grid">
                  <div class="kite-field span-2">
                    <label for="comp-tune-colormode">Color Mode</label>
                    <select id="comp-tune-colormode" class="kite-select-sm">
                      <option value="cpk" selected>CPK Elements</option>
                      <option value="uniform">Uniform Color</option>
                    </select>
                  </div>
                  <div class="kite-field">
                    <label for="comp-tune-roughness">Roughness (<span id="comp-tune-roughness-val">0.34</span>)</label>
                    <input id="comp-tune-roughness" class="kite-range" type="range" min="0" max="1" step="0.02" value="0.34" />
                  </div>
                  <div class="kite-field" id="comp-tune-metalness-field">
                    <label for="comp-tune-metalness">Metalness (<span id="comp-tune-metalness-val">0.04</span>)</label>
                    <input id="comp-tune-metalness" class="kite-range" type="range" min="0" max="1" step="0.02" value="0.04" />
                  </div>
                  <div class="kite-field">
                    <label for="comp-tune-opacity">Opacity (<span id="comp-tune-opacity-val">1.00</span>)</label>
                    <input id="comp-tune-opacity" class="kite-range" type="range" min="0.05" max="1" step="0.05" value="1.00" />
                  </div>
                  <div class="kite-field" id="comp-tune-scale-field">
                    <label for="comp-tune-scale">Tex Scale (<span id="comp-tune-scale-val">1.5</span>)</label>
                    <input id="comp-tune-scale" class="kite-range" type="range" min="0.25" max="8" step="0.25" value="1.5" />
                  </div>
                  <div class="kite-field span-2" id="comp-tune-ior-field" style="display:none">
                    <label for="comp-tune-ior">IOR · Refractive Index (<span id="comp-tune-ior-val">1.24 · Lab Glass</span>)</label>
                    <input id="comp-tune-ior" class="kite-range" type="range" min="1.00" max="2.40" step="0.02" value="1.24" />
                  </div>
                </div>
                <div class="kite-tune-surface-geom" id="comp-tune-glass-optics" style="display:none">
                  <div class="kite-section-label">Glass Optics &amp; Fresnel Falloff</div>
                  <div class="kite-tune-grid">
                    <div class="kite-field">
                      <label for="comp-tune-fresnel">Fresnel Falloff (<span id="comp-tune-fresnel-val">72%</span>)</label>
                      <input id="comp-tune-fresnel" class="kite-range" type="range" min="0" max="1" step="0.02" value="0.72" />
                    </div>
                    <div class="kite-field">
                      <label for="comp-tune-transmission">Transmission (<span id="comp-tune-transmission-val">94%</span>)</label>
                      <input id="comp-tune-transmission" class="kite-range" type="range" min="0" max="1" step="0.02" value="0.94" />
                    </div>
                    <div class="kite-field">
                      <label for="comp-tune-thickness">Volume (<span id="comp-tune-thickness-val">Thin-Wall</span>)</label>
                      <input id="comp-tune-thickness" class="kite-range" type="range" min="0" max="6" step="0.2" value="0.0" />
                    </div>
                    <div class="kite-field">
                      <label for="comp-tune-dispersion">Prism Dispersion (<span id="comp-tune-dispersion-val">0.00</span>)</label>
                      <input id="comp-tune-dispersion" class="kite-range" type="range" min="0" max="3" step="0.05" value="0.00" />
                    </div>
                  </div>
                </div>
                <div class="kite-tune-surface-geom" id="comp-tune-cartoon-geom" style="display:none">
                  <div class="kite-section-label">Cartoon Geometry &amp; Smoothness</div>
                  <div class="kite-prep-grid">
                    <div class="kite-field">
                      <label for="studio-cartoon-quality">Resolution</label>
                      <select id="studio-cartoon-quality" class="kite-select-sm">
                        ${$c.CARTOON_QUALITY_OPTIONS.map(
                          (q) =>
                            `<option value="${$c.escapeHtml(q.id)}" ${q.id === ($c.sceneAppearanceState.cartoonQuality || 'high') ? 'selected' : ''}>${$c.escapeHtml(q.label)}</option>`
                        ).join('')}
                      </select>
                    </div>
                    <div class="kite-field">
                      <label for="studio-cartoon-smooth">Smoothness (<span id="studio-cartoon-smooth-val">${Number($c.sceneAppearanceState.cartoonSmoothness ?? 5)}</span>)</label>
                      <input id="studio-cartoon-smooth" class="kite-range" type="range" min="0" max="10" step="1" value="${Number($c.sceneAppearanceState.cartoonSmoothness ?? 5)}" />
                    </div>
                  </div>
                  <div class="kite-sasa-readout" id="studio-cartoon-readout">Ribbon · High (Smooth) · 8&times;20 segs · Smooth 5</div>
                </div>
                <div class="kite-tune-surface-geom" id="comp-tune-surface-geom" style="display:none">
                  <div class="kite-section-label">Surface Geometry &amp; Smoothness</div>
                  <div class="kite-surface-row">
                    <div class="kite-field">
                      <label for="studio-surface-mode">Surface Model</label>
                      <select id="studio-surface-mode" class="kite-select-sm">
                        ${$c.SURFACE_MODE_OPTIONS.map(
                          (m) =>
                            `<option value="${$c.escapeHtml(m.id)}" ${m.id === $c.sceneAppearanceState.surfaceMode ? 'selected' : ''}>${$c.escapeHtml(m.label)}</option>`
                        ).join('')}
                      </select>
                    </div>
                    <div class="kite-field">
                      <label for="studio-surface-quality">Resolution</label>
                      <select id="studio-surface-quality" class="kite-select-sm">
                        ${$c.SURFACE_QUALITY_OPTIONS.map(
                          (q) =>
                            `<option value="${$c.escapeHtml(q.id)}" ${q.id === ($c.sceneAppearanceState.surfaceQuality || 'high') ? 'selected' : ''}>${$c.escapeHtml(q.label)}</option>`
                        ).join('')}
                      </select>
                    </div>
                    <div class="kite-field">
                      <label for="studio-surface-probe">Probe (&Aring;)</label>
                      <input id="studio-surface-probe" type="number" min="0.8" max="2.0" step="0.1" value="${$c.sceneAppearanceState.surfaceProbeRadius.toFixed(1)}" />
                    </div>
                  </div>
                  <div class="kite-field" style="margin-top:6px;">
                    <label for="studio-surface-colormode">Surface Coloring</label>
                    <select id="studio-surface-colormode" class="kite-select-sm" aria-label="Studio Molecular Surface Coloring">
                      ${$c.SCENE_COMPONENT_META.surface.allowColorModes
                        .map(
                          (m) =>
                            `<option value="${$c.escapeHtml(m)}" ${m === $c.sceneAppearanceState.components.surface.colorMode ? 'selected' : ''}>${$c.escapeHtml($c.COMPONENT_COLOR_MODE_LABELS[m] || m)}</option>`
                        )
                        .join('')}
                    </select>
                  </div>
                  <div class="kite-field kite-smooth-row">
                    <label for="studio-surface-smooth">Smoothness (<span id="studio-surface-smooth-val">${Number($c.sceneAppearanceState.surfaceSmoothness ?? 6)}</span>)</label>
                    <input id="studio-surface-smooth" class="kite-range" type="range" min="0" max="10" step="1" value="${Number($c.sceneAppearanceState.surfaceSmoothness ?? 6)}" />
                  </div>
                  <div class="kite-sasa-readout" id="studio-surface-readout"${$c.desktopOnly}>Surface standby · SES (Connolly) 1.4 &Aring; · High (0.35 &Aring;) · Smooth 6</div>
                  ${$c.isWebEdition ? '<p class="kite-hint">Browser surface preview. Rust EDT surfaces and quantitative SASA are desktop only.</p>' : ''}
                </div>
                <div class="kite-tune-surface-geom" id="comp-tune-ligand-geom" style="display:none">
                  <div class="kite-section-label">Ligand Geometry &amp; Surface</div>
                  <div class="kite-prep-grid">
                    <div class="kite-field">
                      <label for="studio-ligand-style">Ligand Style</label>
                      <select id="studio-ligand-style" class="kite-select-sm">
                        ${$c.LIGAND_STYLE_OPTIONS.map(
                          (opt) =>
                            `<option value="${$c.escapeHtml(opt.id)}" ${opt.id === $c.sceneAppearanceState.ligandStyle ? 'selected' : ''}>${$c.escapeHtml(opt.label)}</option>`
                        ).join('')}
                      </select>
                    </div>
                    <div class="kite-field">
                      <label for="studio-ligand-surface-mode">Envelope Model</label>
                      <select id="studio-ligand-surface-mode" class="kite-select-sm">
                        ${$c.LIGAND_SURFACE_MODE_OPTIONS.map(
                          (m) =>
                            `<option value="${$c.escapeHtml(m.id)}" ${m.id === $c.sceneAppearanceState.ligandSurfaceMode ? 'selected' : ''}>${$c.escapeHtml(m.label)}</option>`
                        ).join('')}
                      </select>
                    </div>
                    <div class="kite-field">
                      <label for="studio-ligand-surface-colormode">Surface Color</label>
                      <select id="studio-ligand-surface-colormode" class="kite-select-sm">
                        ${$c.LIGAND_SURFACE_COLOR_OPTIONS.map(
                          (c) =>
                            `<option value="${$c.escapeHtml(c.id)}" ${c.id === $c.sceneAppearanceState.ligandSurfaceColorMode ? 'selected' : ''}>${$c.escapeHtml(c.label)}</option>`
                        ).join('')}
                      </select>
                    </div>
                    <div class="kite-field">
                      <label for="studio-ligand-surface-opacity">Surface Opacity (<span id="studio-ligand-surface-opacity-val">${Math.round(Number($c.sceneAppearanceState.ligandSurfaceOpacity ?? 1.0) * 100)}%</span>)</label>
                      <input id="studio-ligand-surface-opacity" class="kite-range" type="range" min="0.10" max="1.00" step="0.05" value="${Number($c.sceneAppearanceState.ligandSurfaceOpacity ?? 1.0).toFixed(2)}" />
                    </div>
                  </div>
                </div>
                <div class="kite-tune-surface-geom" id="comp-tune-crystal-geom" style="display:none">
                  <div class="kite-section-label">Crystal Reference Geometry</div>
                  <div class="kite-field">
                    <label for="studio-crystal-ligand-style">Crystal Ligand Style</label>
                    <select id="studio-crystal-ligand-style" class="kite-select-sm">
                      ${$c.CRYSTAL_LIGAND_STYLE_OPTIONS.map(
                        (opt) =>
                          `<option value="${$c.escapeHtml(opt.id)}" ${opt.id === $c.sceneAppearanceState.crystalLigandStyle ? 'selected' : ''}>${$c.escapeHtml(opt.label)}</option>`
                      ).join('')}
                    </select>
                  </div>
                </div>
              </div>
              </div>
            </section>

            ${$c.renderViewOpticsCardHtml({ prefix: 'studio', escapeHtml: $c.escapeHtml, initialOptics: $c.sceneAppearanceState.viewOptics, collapsible: true })}

            <section class="kite-card" id="blender-bridge-card" data-studio-card-collapsed="1"${$c.nativeDesktopOnly}>
              <div class="kite-card-header">
                <span class="kite-card-title">External Render with Blender (Cycles / EEVEE)</span>
                <div class="kite-header-actions">
                  <span class="kite-badge" id="blender-status-badge">Detecting…</span>
                  <button id="btn-blender-card-toggle" class="kite-chip xs" type="button" aria-expanded="false" title="Expand or collapse external Blender Cycles/EEVEE bridge">Expand &#9662;</button>
                </div>
              </div>
              <div class="kite-studio-collapsible-body" id="blender-card-body">
              <div class="kite-cap-info" id="blender-path-info">Probing installed Blender executables...</div>
              <div class="kite-blender-path-row">
                <input id="blender-bin-path" class="kite-text-input mono" type="text" placeholder="Auto-detect blender.exe or browse..." aria-label="Blender executable path" />
                <button id="btn-browse-blender-bin" class="kite-btn sm" type="button">Browse…</button>
                <button id="btn-detect-blender" class="kite-btn sm" type="button">Detect</button>
              </div>
              <div class="kite-cap-info" id="blender-card-desc" style="margin-top:6px;">
                Export neutral publication geometry, ambient occlusion, shadows &amp; DPI print framing to KITE&#8217;s external Blender Cycles/EEVEE render window.
              </div>
              <div class="kite-action-row" style="margin-top:8px;">
                <button id="btn-open-blender-studio" class="kite-btn primary sm" type="button" title="Stage scene geometry &amp; camera and open KITE Render with Blender window">Render with Blender&#8230; &#8599;</button>
                <button id="btn-blender-open-viewport" class="kite-btn soft sm" type="button" title="Open synced .blend scene directly in external Blender GUI">Open in Blender GUI</button>
              </div>
              <div class="kite-dock-progress" id="blender-progress-box" style="display:none">
                <div class="kite-dock-progress-head">
                  <span class="kite-dock-progress-stage" id="blender-progress-stage">Staging .glb for external Blender...</span>
                  <span class="kite-dock-progress-meta" id="blender-progress-pct">0%</span>
                </div>
                <div class="kite-dock-progress-track">
                  <div class="kite-dock-progress-fill" id="blender-progress-fill" style="width:0%"></div>
                </div>
              </div>
              </div>
            </section>

            <details class="kite-studio-diag-drawer" id="studio-diagnostics-drawer">
              <summary class="kite-studio-diag-summary">
                <span>Diagnostics (Developer)</span>
                <span class="kite-badge">Pose · IPC · GPU</span>
              </summary>
              <div class="kite-studio-diag-body">
            <section class="kite-card">
              <div class="kite-card-header">
                <span class="kite-card-title">Live Rust Pose Stream (30 Hz)</span>
                <span class="kite-badge" id="pose-status-badge">Idle</span>
              </div>
              <div class="kite-action-row">
                <button id="btn-pose-stream" class="kite-btn primary">Start Pose Stream</button>
                <input id="pose-count-input" class="kite-input-sm" type="number" min="5" max="600" value="60" title="Pose frame count" />
              </div>
              <div class="kite-kv-grid">
                <span class="kite-kv-k">run_id / pose_id</span>
                <span class="kite-kv-v" id="pose-id-val">—</span>
                <span class="kite-kv-k">score (kcal/mol)</span>
                <span class="kite-kv-v" id="pose-score-val">—</span>
                <span class="kite-kv-k">coalesced / applied</span>
                <span class="kite-kv-v" id="pose-stats-val">—</span>
                <span class="kite-kv-k">update latency</span>
                <span class="kite-kv-v" id="pose-latency-val">—</span>
              </div>
            </section>

            <section class="kite-card">
              <div class="kite-card-header">
                <span class="kite-card-title">4 MiB Binary IPC Bench</span>
                <span class="kite-badge" id="bench-status-badge">Ready</span>
              </div>
              <div class="kite-action-row">
                <button id="btn-ipc-bench" class="kite-btn">Run 4 MiB Binary IPC Bench</button>
              </div>
              <div class="kite-kv-grid">
                <span class="kite-kv-k">round-trip (target &lt;10ms)</span>
                <span class="kite-kv-v" id="bench-ms-val">—</span>
                <span class="kite-kv-k">throughput</span>
                <span class="kite-kv-v" id="bench-rate-val">—</span>
                <span class="kite-kv-k">FNV-1a checksum</span>
                <span class="kite-kv-v" id="bench-crc-val">—</span>
              </div>
            </section>

            <section class="kite-card">
              <div class="kite-card-header">
                <span class="kite-card-title">WebGPU + OIDN Diagnostics</span>
                <span class="kite-badge ok" id="oidn-badge">OIDN Ready</span>
              </div>
              <div class="kite-feature-row" id="webgpu-features-row">
                <span class="kite-badge">Detecting GPU...</span>
              </div>
              <div class="kite-field" style="margin:6px 0 8px 0;">
                <label for="diag-studio-backend-pref" style="font-size:11px;color:#475569;">Studio Engine Preference</label>
                <div style="display:flex;gap:6px;align-items:center;margin-top:3px;">
                  <select id="diag-studio-backend-pref" class="kite-select-sm" style="flex:1;min-width:0;">
                    <option value="auto">Auto (WebGPU Path Tracer -&gt; Three.js WebGL2 Studio)</option>
                    <option value="webgl2">Universal Three.js WebGL2 Studio (60 FPS · All GPUs)</option>
                  </select>
                  <button id="btn-apply-studio-backend" class="kite-btn soft xs" type="button" title="Reload Studio with selected render backend">Apply</button>
                </div>
              </div>
              <div class="kite-kv-grid">
                <span class="kite-kv-k">adapter</span>
                <span class="kite-kv-v" id="diag-adapter">—</span>
                <span class="kite-kv-k">vendor / arch</span>
                <span class="kite-kv-v" id="diag-vendor">—</span>
                <span class="kite-kv-k">maxStorageBuffer</span>
                <span class="kite-kv-v" id="diag-storage">—</span>
                <span class="kite-kv-k">maxWorkgroupStorage</span>
                <span class="kite-kv-v" id="diag-workgroup">—</span>
                <span class="kite-kv-k">maxTex2D</span>
                <span class="kite-kv-v" id="diag-tex2d">—</span>
                <span class="kite-kv-k">crossOriginIsolated</span>
                <span class="kite-kv-v" id="diag-coi">—</span>
                <span class="kite-kv-k">triangles</span>
                <span class="kite-kv-v" id="diag-tris">—</span>
                <span class="kite-kv-k">geom / bvh init</span>
                <span class="kite-kv-v" id="diag-init-ms">—</span>
                <span class="kite-kv-k">samples / spp&middot;s&#8315;&sup1;</span>
                <span class="kite-kv-v" id="diag-spp">—</span>
                <span class="kite-kv-k">render + OIDN</span>
                <span class="kite-kv-v" id="diag-elapsed">—</span>
                <span class="kite-kv-k">deviceLostCount</span>
                <span class="kite-kv-v" id="diag-devlost">0</span>
              </div>
            </section>
              </div>
            </details>
            <div id="studio-sticky-export-bar" class="kite-studio-sticky-export">
              <button type="button" id="btn-studio-sticky-export-png" class="kite-btn primary sm">Export Publication PNG&hellip;</button>
              <button type="button" id="btn-studio-sticky-pub-figure" class="kite-btn soft sm" title="Compose multi-panel 3D Studio + 2D Diagram journal figure (300/600 DPI PNG/TIFF)">Figure A|B&hellip;</button>
            </div>
          </div>

          <!-- TAB 4: MD ANALYSIS (Phase 3 - Rust Trajectory Streaming & Analytics) -->
          <div class="kite-tab-panel" data-panel="md" id="panel-md">
            ${$c.isWebEdition ? `
              <section class="kite-card highlight" id="web-md-guide">
                <h2 class="kite-web-guide-title">Desktop App Required for MD Trajectory Streaming</h2>
                <p class="kite-hint">Open .xtc and .dcd trajectories in KITE Studio Desktop to stream frames and run analysis with the Rust kite-md backend.</p>
              </section>
            ` : ''}
            <div${$c.desktopOnly} class="kite-md-controls">
            <section class="kite-card">
              <div class="kite-card-header">
                <span class="kite-card-title-group"><span class="kite-step-num" aria-hidden="true">1</span><span class="kite-card-title">Trajectory Session Loader</span></span>
                <span class="kite-badge" id="md-session-badge">Standby</span>
              </div>
              <div class="kite-upload-actions">
                <button id="btn-md-pick-topo" class="kite-btn soft sm" type="button">Topology .gro/.pdb</button>
                <input id="input-md-topo-file" type="file" accept=".gro,.pdb,.cif,.mmcif" style="display:none" />
                <button id="btn-md-pick-traj" class="kite-btn soft sm" type="button">Trajectory .xtc/.dcd</button>
                <input id="input-md-traj-file" type="file" accept=".xtc,.dcd,.pdb" style="display:none" />
              </div>
              <div class="kite-form-stack">
                <label class="kite-field">
                  <span>Topology Path / File</span>
                  <input id="md-topo-path" class="kite-text-input mono" type="text" placeholder="e.g. complex.gro or topology.pdb" />
                </label>
                <label class="kite-field">
                  <span>Trajectory Path / File (optional for multi-MODEL PDB)</span>
                  <input id="md-traj-path" class="kite-text-input mono" type="text" placeholder="e.g. md_fit.xtc or traj.dcd" />
                </label>
                <label class="kite-field">
                  <span>Ligand Residue Name (optional)</span>
                  <input id="md-ligand-res-input" class="kite-text-input mono" type="text" placeholder="Auto-detect non-solvent HETATM (e.g. LIG)" />
                </label>
              </div>
              <div class="kite-check-row" style="margin-top:8px;">
                <label class="kite-check"><input id="md-strip-solvent" type="checkbox" checked /> <span>Strip SOL/ions</span></label>
                <label class="kite-check"><input id="md-unwrap-pbc" type="checkbox" checked /> <span>Unwrap PBC</span></label>
                <label class="kite-check" title="Retain water molecules within 5 Å of ligand in Frame 0 for 3D visualization"><input id="md-keep-pocket-waters" type="checkbox" /> <span>Keep pocket HOH (5 Å)</span></label>
              </div>
              <div class="kite-action-row" style="margin-top:10px;">
                <button id="btn-md-open" class="kite-btn primary" type="button">Open Trajectory</button>
                <button id="btn-md-close" class="kite-btn" type="button" disabled>Close</button>
              </div>
              <div class="kite-md-meta-box" id="md-session-meta" data-tour-id="md.sessionMeta">No trajectory session loaded.</div>
            </section>

            <section class="kite-card">
              <div class="kite-card-header">
                <span class="kite-card-title-group"><span class="kite-step-num" aria-hidden="true">2</span><span class="kite-card-title">Trajectory Analytics</span></span>
                <span class="kite-badge" id="md-analyze-badge">Idle</span>
              </div>
              <div class="kite-form-grid-2">
                <label class="kite-field">
                  <span>Align Mode</span>
                  <select id="md-align-select" class="kite-select-sm">
                    <option value="backbone" selected>Backbone (N,CA,C)</option>
                    <option value="ca">Cα Only</option>
                    <option value="none">Unaligned</option>
                  </select>
                </label>
                <label class="kite-field">
                  <span>Stride</span>
                  <input id="md-stride" class="kite-text-input mono" type="number" min="1" step="1" value="1" />
                </label>
              </div>
              <details id="md-advanced-params-details" class="kite-details" style="margin-top:8px;">
                <summary>Frame Range &amp; Cutoffs (3.5 &Aring; &middot; 2.8 &Aring; &middot; 300 K)</summary>
                <div class="kite-form-grid-2" style="margin-top:6px;">
                  <label class="kite-field">
                    <span>Reference (0-based)</span>
                    <input id="md-ref-frame" class="kite-text-input mono" type="number" min="0" step="1" value="0" title="0-based reference frame index (0 = Frame 1)" />
                  </label>
                  <label class="kite-field">
                    <span>SASA Max Frames</span>
                    <input id="md-sasa-samples" class="kite-text-input mono" type="number" min="5" max="500" step="1" value="40" title="Valid integer range: 5–500 frames" />
                  </label>
                  <label class="kite-field">
                    <span>Start (0-based incl.)</span>
                    <input id="md-start-frame" class="kite-text-input mono" type="number" min="0" step="1" value="0" title="0-based inclusive start frame index" />
                  </label>
                  <label class="kite-field">
                    <span>End (0-based excl.)</span>
                    <input id="md-end-frame" class="kite-text-input mono" type="number" min="1" step="1" placeholder="End (all)" title="0-based exclusive end frame index [start, end); leave blank for all remaining frames" />
                  </label>
                  <label class="kite-field">
                    <span>H-Bond Cutoff (Å)</span>
                    <input id="md-hbond-cutoff" class="kite-text-input mono" type="number" min="2.0" max="6.0" step="any" value="3.5" title="Valid range: 2.0–6.0 Å" />
                  </label>
                  <label class="kite-field">
                    <span>Metal Cutoff (Å)</span>
                    <input id="md-metal-cutoff" class="kite-text-input mono" type="number" min="1.8" max="4.5" step="any" value="2.8" title="Valid range: 1.8–4.5 Å" />
                  </label>
                  <label class="kite-field">
                    <span>Cluster Cutoff (Å)</span>
                    <input id="md-cluster-cutoff" class="kite-text-input mono" type="number" min="0.2" max="10.0" step="any" value="1.5" title="Valid range: 0.2–10.0 Å" />
                  </label>
                  <label class="kite-field">
                    <span>FEL Temp (K)</span>
                    <input id="md-fel-temp" class="kite-text-input mono" type="number" min="50" max="1000" step="any" value="300" title="Valid range: 50–1000 K (e.g. 298 or 300 K)" />
                  </label>
                </div>
                <div class="kite-check-row" style="margin-top:8px;">
                  <label class="kite-check"><input id="md-compute-sasa" type="checkbox" checked /> <span>Shrake-Rupley SASA &amp; ΔSASA</span></label>
                </div>
              </details>
              <div id="md-param-feedback" class="kite-md-param-feedback" role="status" aria-live="polite" style="display:none;"></div>
              <div class="kite-action-row" style="margin-top:10px;">
                <button id="btn-md-analyze" data-tour-id="md.analyzeButton" class="kite-btn primary" type="button" disabled>Run Trajectory Analytics</button>
              </div>
              <div class="kite-kpi-grid" id="md-kpi-grid" data-tour-id="md.kpiGrid">
                <div class="kite-kpi"><span class="k">Backbone RMSD</span><span class="v" id="md-kpi-bb">—</span></div>
                <div class="kite-kpi"><span class="k">Ligand RMSD</span><span class="v" id="md-kpi-lig">—</span></div>
                <div class="kite-kpi"><span class="k">Mean Rg</span><span class="v" id="md-kpi-rg">—</span></div>
                <div class="kite-kpi"><span class="k">Mean SASA / ΔSASA</span><span class="v" id="md-kpi-sasa">—</span></div>
                <div class="kite-kpi"><span class="k">Top H-Bond %</span><span class="v" id="md-kpi-hb">—</span></div>
                <div class="kite-kpi"><span class="k">Mean Metal CN</span><span class="v" id="md-kpi-metal">—</span></div>
              </div>
            </section>

            <section class="kite-card">
              <div class="kite-card-header">
                <span class="kite-card-title">Contacts &amp; Metal Coordination</span>
              </div>
              <div class="kite-table-wrap">
                <table class="kite-table" id="md-hbonds-table" data-tour-id="md.hbondsTable">
                  <thead>
                    <tr>
                      <th>Protein</th>
                      <th>Partner</th>
                      <th class="num">Occ %</th>
                      <th class="num">Dist</th>
                    </tr>
                  </thead>
                  <tbody id="md-hbonds-tbody">
                    <tr><td colspan="4" class="kite-empty">Load a topology and trajectory to inspect persistent H-bonds.</td></tr>
                  </tbody>
                </table>
              </div>
              <div id="md-metals-list" class="kite-md-metals-list">
                <div class="kite-md-metal-empty">Load a topology and trajectory to inspect metal coordination.</div>
              </div>
            </section>

            <section class="kite-card">
              <div class="kite-card-header">
                <span class="kite-card-title-group"><span class="kite-step-num" aria-hidden="true">3</span><span class="kite-card-title">Export &amp; Studio Handoff</span></span>
              </div>
              <div class="kite-action-row">
                <button id="btn-md-pub-studio" data-tour-id="md.pubStudioBtn" class="kite-btn sm primary" type="button" disabled title="Open MD Publication Studio: 300/600 DPI multi-panel PNG/TIFF/SVG figures &amp; LaTeX/Word Booktabs summary tables">Pub Figure &amp; Booktabs…</button>
                <button id="btn-md-export-pub-html" class="kite-btn sm soft" type="button" disabled title="Self-contained printable HTML publication report">Pub Report .html</button>
                <button id="btn-md-export-pub-png" class="kite-btn sm soft" type="button" disabled title="Composite 6-panel A–F 300 DPI PNG">Pub Figure .png</button>
                <button id="btn-md-export-pub-svg" class="kite-btn sm soft" type="button" disabled title="Composite 6-panel A–F publication vector figure">Pub Figure .svg</button>
              </div>
              <div class="kite-action-row" style="margin-top:6px;">
                <button id="btn-md-send-studio" class="kite-btn primary sm" type="button" disabled>Send Frame to Studio Render</button>
                <button id="btn-md-open-analyze" class="kite-btn sm" type="button" disabled>Inspect Frame in Analyze &amp; 3D</button>
                <button id="btn-md-send-ensemble" class="kite-btn sm primary" type="button" disabled title="Export top GROMOS cluster medoids as aligned conformations into Tab 1 Multi-Protein Ensemble Docking Matrix">→ Ensemble Docking Matrix</button>
              </div>
              <details id="md-raw-exports-details" class="kite-details" style="margin-top:8px;">
                <summary>Raw Data Tables &amp; Coordinates (9 CSV / PDB / SVG)</summary>
                <div class="kite-md-export-grid" style="margin-top:6px;">
                  <button id="btn-md-export-ts" class="kite-btn sm" type="button" disabled>Time-Series .csv</button>
                  <button id="btn-md-export-rmsf" class="kite-btn sm" type="button" disabled>RMSF .csv</button>
                  <button id="btn-md-export-hbonds" class="kite-btn sm" type="button" disabled>H-Bonds .csv</button>
                  <button id="btn-md-export-metals" class="kite-btn sm" type="button" disabled>Metals .csv</button>
                  <button id="btn-md-export-sid" class="kite-btn sm" type="button" disabled>SID Timeline .csv</button>
                  <button id="btn-md-export-medoids" class="kite-btn sm" type="button" disabled title="Export top GROMOS conformational cluster medoids as multi-MODEL PDB">Medoids .pdb</button>
                  <button id="btn-md-export-pca" class="kite-btn sm" type="button" disabled>PCA .csv</button>
                  <button id="btn-md-export-dssp" class="kite-btn sm" type="button" disabled>DSSP .csv</button>
                  <button id="btn-md-export-chart-svg" class="kite-btn sm" type="button" disabled>Active Chart .svg</button>
                </div>
              </details>
            </section>
            ${$c.renderMdMovieCardHtml()}
            </div>
          </div>

          <!-- TAB 5: AFFINITY (Boltz-2 GPU Affinity, Universal Rescore, kite2 Diffusion & Benchmark) -->
          <div class="kite-tab-panel" data-panel="affinity" id="panel-affinity">
            ${$c.renderTab5InspectorHtml({ isWebEdition: $c.isBrowserWeb, desktopOnly: $c.nativeDesktopOnly })}
          </div>
        </aside>
        <div
          id="kite-inspector-resizer"
          class="kite-inspector-resizer"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize left inspector panel"
          aria-valuemin="280"
          aria-valuemax="760"
          aria-valuenow="376"
          tabindex="0"
          title="Drag to resize left panel (double-click to reset)"
        ></div>

        <main class="kite-viewport-wrap">
          <!-- Shared Mol* Viewport (Tab 1 Docking + Tab 2 Analyze & 3D — single WebGL2 context!) -->
          <div class="kite-viewport-pane" id="pane-molstar" data-tour-id="analyze.viewport3d">
            <div id="sequence-strip-bar" class="kite-seq-bar">
              <div class="kite-seq-header">
                <div class="kite-seq-controls">
                  <span class="kite-seq-title">Sequence</span>
                  <select id="seq-chain-select" class="kite-select-sm kite-seq-chain-select" aria-label="Sequence Chain">
                    <option value="ALL">All Chains</option>
                  </select>
                  <button id="btn-seq-pocket-only" class="kite-chip sm" type="button" aria-pressed="false">Pocket 5Å</button>
                  <input id="seq-search-input" class="kite-text-input mono kite-seq-search" type="text" placeholder="Filter res (25, ASP)..." aria-label="Filter sequence residues" />
                </div>
                <div class="kite-seq-meta">
                  <span class="kite-badge" id="seq-status-badge">0 res · 0 pocket</span>
                  <div class="kite-seq-legend">
                    <span class="kite-seq-legend-item"><i class="kite-seq-bar-swatch helix"></i>H</span>
                    <span class="kite-seq-legend-item"><i class="kite-seq-bar-swatch sheet"></i>E</span>
                    <span class="kite-seq-legend-item"><i class="kite-seq-pocket-dot"></i>Pocket</span>
                  </div>
                  <button id="btn-seq-toggle" class="kite-btn sm" type="button" aria-expanded="true">Hide</button>
                </div>
              </div>
              <div class="kite-seq-body" id="sequence-residues" role="list" aria-label="Residue Sequence Strip">
                <span class="kite-seq-empty">Loading sequence...</span>
              </div>
            </div>
            <div class="kite-molstar-stage">
              <div id="molstar-host"></div>
              <div class="kite-viewport-top-actions">
                <button type="button" class="kite-sideview-pill-btn" id="btn-molstar-sideview" aria-pressed="false" title="Toggle Chimera-style interactive Side View Slab &amp; Depth Fog HUD">Side View</button>
                <div class="kite-viewport-pill" id="molstar-pill">Initializing Mol*...</div>
              </div>
              <div class="kite-md-rmsf-colorbar" id="md-rmsf-colorbar" style="display:none;" aria-label="3D RMSF Flexibility Heatmap Legend">
                <span class="kite-md-cb-title">RMSF (3D)</span>
                <span class="kite-md-cb-val mono" id="md-rmsf-cb-min">0.4 Å</span>
                <span class="kite-md-cb-bar"></span>
                <span class="kite-md-cb-val mono" id="md-rmsf-cb-max">2.8 Å</span>
              </div>
              <div class="kite-sideview-mount" id="molstar-sideview-mount"></div>
              <div class="kite-viewport-legend" id="molstar-legend">
                <span><i class="kite-legend-dot" style="background:#0f766e;"></i>Chain A</span>
                <span><i class="kite-legend-dot" style="background:#c28b4e;"></i>Chain B</span>
                <span><i class="kite-legend-dot" style="background:#0b63ce;"></i>Ligand</span>
                <span><i class="kite-legend-dot" style="background:#0284c7;"></i>Grid Box</span>
              </div>
              <div class="kite-d2-dock" id="diagram-2d-dock" style="display:none">
                <div
                  class="kite-d2-dock-resizer"
                  id="diagram-2d-dock-resizer"
                  role="separator"
                  aria-orientation="horizontal"
                  aria-label="Resize 2D diagram panel"
                  tabindex="0"
                  title="Drag up to enlarge 2D diagram (double-click to expand/reset)"
                >
                  <span class="kite-d2-dock-grip" aria-hidden="true"></span>
                </div>
                <div class="kite-d2-dock-head">
                  <div class="kite-d2-dock-title-wrap">
                    <span class="kite-card-title">2D Pocket Interaction Diagram · Expanded View</span>
                    <span class="kite-d2-dock-status" id="diagram-2d-dock-status"></span>
                  </div>
                  <div class="kite-d2-dock-actions">
                    <div class="kite-d2-theme-row compact" id="diagram-2d-dock-themes">
                      ${$c.DIAGRAM_2D_THEME_LIST.map(
                        (t) =>
                          `<button type="button" class="kite-chip sm kite-d2-theme-btn ${t.id === $c.diagram2dThemeId ? 'active' : ''}" data-d2-theme="${$c.escapeHtml(t.id)}">${$c.escapeHtml(t.label)}</button>`
                      ).join('')}
                    </div>
                    <div class="kite-d2-seg-group" id="diagram-2d-dock-dist-mode" role="group" aria-label="Distance Mode">
                      <button type="button" class="kite-chip sm kite-d2-dist-btn" data-d2-dist="off">Off</button>
                      <button type="button" class="kite-chip sm kite-d2-dist-btn active" data-d2-dist="polar">Polar</button>
                      <button type="button" class="kite-chip sm kite-d2-dist-btn" data-d2-dist="all">All</button>
                    </div>
                    <div class="kite-d2-inline-layers">
                      <label class="kite-d2-check">
                        <input id="diagram-2d-dock-layer-ribbon" type="checkbox" checked />
                        <span>Ribbon</span>
                      </label>
                      <label class="kite-d2-check">
                        <input id="diagram-2d-dock-layer-links" type="checkbox" />
                        <span>Links</span>
                      </label>
                      <label class="kite-d2-check">
                        <input id="diagram-2d-dock-layer-solvent" type="checkbox" />
                        <span>Solvent</span>
                      </label>
                    </div>
                    <button id="btn-diagram-2d-dock-print85" class="kite-btn sm" type="button" aria-pressed="false" title="85 mm single-column publication preview">85 mm</button>
                    <button id="btn-diagram-2d-dock-svg" class="kite-btn sm" type="button">.svg</button>
                    <button id="btn-diagram-2d-dock-png" class="kite-btn sm" type="button">.png</button>
                    <button id="btn-diagram-2d-dock-close" class="kite-btn sm" type="button">Close</button>
                  </div>
                </div>
                <div class="kite-d2-dock-stage" id="diagram-2d-dock-host"></div>
              </div>
              <div class="kite-md-dock" id="md-workbench-dock" style="display:none">
                <div
                  class="kite-md-dock-resizer"
                  id="md-dock-resizer"
                  role="separator"
                  aria-orientation="horizontal"
                  aria-label="Resize MD timeline and analytics panel"
                  tabindex="0"
                  title="Drag up to enlarge MD charts (double-click to expand/reset)"
                >
                  <span class="kite-d2-dock-grip" aria-hidden="true"></span>
                </div>
                <div class="kite-md-transport">
                  <div class="kite-md-transport-left">
                    <button id="btn-md-play" class="kite-btn primary sm" type="button" disabled>Play</button>
                    <button id="btn-md-prev" class="kite-btn sm" type="button" disabled>Prev</button>
                    <button id="btn-md-next" class="kite-btn sm" type="button" disabled>Next</button>
                  </div>
                  <input id="md-frame-slider" data-tour-id="md.frameSlider" class="kite-md-slider" type="range" min="0" max="0" value="0" aria-label="MD Trajectory Frame" disabled />
                  <div class="kite-md-transport-right">
                    <span class="kite-md-frame-readout" id="md-frame-readout">Frame 0 / 0 · 0.0 ps</span>
                    <label class="kite-md-smooth-ctl" title="VMD-style trajectory coordinate smoothing window (frames)">
                      <span>Smooth</span>
                      <input id="md-smooth-input" type="range" min="0" max="10" step="1" value="0" aria-label="Trajectory smooth window" />
                      <strong id="md-smooth-value">0</strong>
                    </label>
                    <select id="md-step-select" class="kite-select-sm" aria-label="Playback step stride">
                      <option value="1" selected>1x</option>
                      <option value="2">2x</option>
                      <option value="5">5x</option>
                      <option value="10">10x</option>
                    </select>
                    <select id="md-fps-select" class="kite-select-sm" aria-label="Playback FPS">
                      <option value="10">10 fps</option>
                      <option value="15">15 fps</option>
                      <option value="24" selected>24 fps</option>
                      <option value="30">30 fps</option>
                      <option value="60">60 fps</option>
                    </select>
                    <label class="kite-check compact"><input id="md-loop-check" type="checkbox" checked /> <span>Loop</span></label>
                    <label class="kite-check compact"><input id="md-live-align-check" type="checkbox" checked /> <span>Align</span></label>
                  </div>
                </div>
                <div class="kite-md-chart-bar">
                  <div class="kite-md-chart-tabs" id="md-chart-tabs" data-tour-id="md.chartTabs" role="tablist">
                    <button type="button" class="kite-chip sm kite-md-chart-tab active" data-md-chart="rmsd" title="Backbone &amp; Ligand RMSD">RMSD</button>
                    <button type="button" class="kite-chip sm kite-md-chart-tab" data-md-chart="rmsf" title="Per-Residue Cα RMSF">RMSF</button>
                    <button type="button" class="kite-chip sm kite-md-chart-tab" data-md-chart="rg_sasa" title="Radius of Gyration &amp; SASA">Rg/SASA</button>
                    <button type="button" class="kite-chip sm kite-md-chart-tab" data-md-chart="contacts" title="7-Class Maestro SID Interaction Fraction &amp; Timeline">SID</button>
                    <button type="button" class="kite-chip sm kite-md-chart-tab" data-md-chart="diagram2d" title="2D Pocket Diagram Annotated with % MD Occupancy">2D %</button>
                    <button type="button" class="kite-chip sm kite-md-chart-tab" data-md-chart="geometry" title="Custom Distance / Angle / Dihedral Monitor">CV</button>
                    <button type="button" class="kite-chip sm kite-md-chart-tab" data-md-chart="pca_fel" title="Cα PCA &amp; 2D Boltzmann Free Energy Landscape">PCA/FEL</button>
                    <button type="button" class="kite-chip sm kite-md-chart-tab" data-md-chart="clusters" title="GROMOS RMSD Conformational Clustering &amp; Medoids">Clusters</button>
                    <button type="button" class="kite-chip sm kite-md-chart-tab" data-md-chart="dccm" title="Dynamic Cross-Correlation Matrix (C_ij)">DCCM</button>
                    <button type="button" class="kite-chip sm kite-md-chart-tab" data-md-chart="dssp" title="Kabsch–Sander DSSP Secondary Structure Timeline">DSSP</button>
                    <button type="button" class="kite-chip sm kite-md-chart-tab" data-md-chart="energy" title="Trajectory Binding Energy (ΔG) &amp; GROMACS .edr/.xvg">Energy</button>
                    <button type="button" class="kite-chip sm kite-md-chart-tab" data-md-chart="compare" title="Multi-Replica &amp; Apo-vs-Holo Ensemble Mean ± SD + ΔRMSF">Compare</button>
                    <button type="button" class="kite-chip sm kite-md-chart-tab kite-md-storyboard-tab" data-md-chart="storyboard" data-tour-id="md.storyboardTab" title="MD Movie Storyboard &amp; Video Export">✦ Movie</button>
                  </div>
                  <div class="kite-md-chart-right">
                    <button type="button" class="kite-chip sm kite-md-rmsf-btn" id="btn-md-rmsf-3d" data-tour-id="md.rmsf3dBtn" aria-pressed="false" disabled title="Color 3D protein cartoon by per-residue RMSF flexibility (blue rigid → red flexible)">3D RMSF</button>
                    <span class="kite-md-chart-note" id="md-chart-note">Click any time column to seek frame or residue bar to focus 3D.</span>
                  </div>
                </div>
                <div class="kite-md-chart-host" id="md-chart-host"></div>
                <div class="kite-md-subdock-host" id="md-geometry-host" style="display:none;">
                  ${$c.renderMdGeometryDockHtml()}
                </div>
                <div class="kite-md-subdock-host" id="md-2d-occupancy-host" style="display:none;">
                  ${$c.renderMd2dOccupancyDockHtml()}
                </div>
                <div class="kite-md-subdock-host" id="md-energy-host" style="display:none;">
                  ${$c.renderMdEnergyDockHtml()}
                </div>
                <div class="kite-md-subdock-host" id="md-compare-host" style="display:none;">
                  ${$c.renderMdCompareDockHtml()}
                </div>
                <div class="kite-md-storyboard-host" id="md-storyboard-host" style="display:none;">
                  ${$c.renderMdStoryboardDockHtml()}
                </div>
              </div>
              <div id="md-storyboard-caption-banner" class="kite-md-caption-banner" style="display:none;opacity:0;"></div>
            </div>
            ${$c.renderTab5WorkbenchDockHtml()}
          </div>

          <!-- WebGPU Studio Render Viewport (Tab 3 Studio Render) -->
          <div class="kite-viewport-pane" id="pane-studio" data-tour-id="studio.viewport">
            <canvas id="viewport"></canvas>
            <div id="studio-ab-overlay" class="kite-studio-ab-overlay" style="display:none">
              <img id="studio-ab-img-a" class="kite-studio-ab-img" alt="Compare snapshot A" />
              <img id="studio-ab-img-b" class="kite-studio-ab-img" alt="Compare snapshot B" />
              <div id="studio-ab-divider" class="kite-studio-ab-divider"></div>
              <span id="studio-ab-label-a" class="kite-studio-ab-tag left">A</span>
              <span id="studio-ab-label-b" class="kite-studio-ab-tag right">B</span>
            </div>
            <svg id="studio-guides-overlay" class="kite-studio-guides-overlay" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" style="display:none"></svg>
            <div id="studio-label-layer" class="kite-studio-label-layer"></div>
            <div class="kite-viewport-top-actions">
              <button type="button" class="kite-sideview-pill-btn" id="btn-studio-sideview" aria-pressed="false" title="Toggle Chimera-style interactive Side View Slab &amp; Depth Fog HUD">Side View</button>
              <div class="kite-viewport-pill" id="viewport-pill">Studio Render standby</div>
            </div>
            <div class="kite-sideview-mount" id="studio-sideview-mount"></div>
          </div>

          <div class="kite-viewport-pane" id="pane-md"></div>

          ${$c.renderCrashRecoveryBannerHtml()}

          <div class="kite-welcome-overlay is-paused" id="kite-welcome-overlay" style="display:none">
            <div class="kite-welcome-inner">
              <div class="kite-welcome-art" id="kite-welcome-art">${$c.initialWelcomeScene.svg}</div>
              ${
                $c.WELCOME_SCENES.length > 1
                  ? `<div class="kite-welcome-switcher" id="kite-welcome-switcher" role="radiogroup" aria-label="Welcome animation scene">
                ${$c.WELCOME_SCENES.map(
                  (s) =>
                    `<button type="button" role="radio" class="kite-welcome-scene-btn${s.id === $c.initialWelcomeScene.id ? ' active' : ''}" data-welcome-scene="${s.id}" aria-checked="${s.id === $c.initialWelcomeScene.id ? 'true' : 'false'}" title="${$c.escapeHtml(s.caption)}"><span class="kite-welcome-scene-dot"></span><span>${$c.escapeHtml(s.model)}</span><span class="kite-welcome-scene-tag">${$c.escapeHtml(s.title)}</span></button>`
                ).join('')}
              </div>
              <p class="kite-welcome-scene-caption" id="kite-welcome-scene-caption">${$c.escapeHtml($c.initialWelcomeScene.caption)}</p>`
                  : ''
              }
              <h2 class="kite-welcome-title">KITE Studio</h2>
              <p class="kite-welcome-sub">
                Drop a structure (<code>.pdb</code> / <code>.cif</code>), ligand library (<code>.sdf</code> / <code>.mol2</code>), or project (<code>.kiteproj</code>) here - or open a file to begin.
              </p>
              <div class="kite-welcome-actions">
                <button id="btn-welcome-open-receptor" class="kite-btn primary" type="button">Open Structure (.pdb / .cif)</button>
                <button id="btn-welcome-online-db" class="kite-btn soft" type="button" title="Search and download structures from RCSB PDB, AlphaFold DB, PubChem, or ChEMBL">Fetch PDB / AlphaFold</button>
                <button id="btn-welcome-open-project" class="kite-btn"${$c.desktopOnly} type="button">Open Project (.kiteproj)</button>
                <button id="btn-welcome-add-ligands" class="kite-btn" type="button">Add Ligands (.sdf / .mol2)</button>
                ${$c.renderBugReportWelcomeBtnHtml()}
              </div>
              ${$c.renderUsageSurveyWelcomeCardHtml()}
              <div class="kite-welcome-samples" id="kite-welcome-study-gallery">
                <div class="kite-welcome-tour-banner" id="kite-welcome-tour-banner"${$c.desktopOnly}>
                  <div class="kite-welcome-tour-copy">
                    <span class="kite-welcome-tour-eyebrow">Guided Virtual-Cursor Tours · Zero Setup · Offline &amp; WASM</span>
                    <strong>New to KITE Studio? Click Next &rarr; while the guided cursor runs real workflows.</strong>
                  </div>
                  <div class="kite-welcome-tour-actions">
                    <button type="button" class="kite-btn primary sm" id="btn-welcome-tour-t0" data-testid="btn-welcome-tour-t0" data-welcome-tour="t0-quick-tour">&#9654; 90s Quick Tour (T0)</button>
                    <button type="button" class="kite-btn soft sm" id="btn-welcome-tour-t1" data-testid="btn-welcome-tour-t1" data-welcome-tour="t1-live-docking">&#9654; Live Vina Docking (T1)</button>
                    <button type="button" class="kite-btn xs" id="btn-welcome-tour-t2" data-testid="btn-welcome-tour-t2" data-welcome-tour="t2-ph74-chemistry">&#9654; pH 7.4 (T2)</button>
                    <button type="button" class="kite-btn xs" id="btn-welcome-tour-t3" data-testid="btn-welcome-tour-t3" data-welcome-tour="t3-publication-figure">&#9654; Pub Figure (T3)</button>
                    <button type="button" class="kite-btn xs" id="btn-welcome-tour-t4" data-testid="btn-welcome-tour-t4" data-welcome-tour="t4-virtual-screening">&#9654; Triage &amp; Affinity (T4)</button>
                    <button type="button" class="kite-btn xs" id="btn-welcome-tour-t5" data-testid="btn-welcome-tour-t5" data-welcome-tour="t5-md-trajectory">&#9654; MD Trajectory (T5)</button>
                    <button type="button" class="kite-btn xs" id="btn-welcome-tour-t6" data-testid="btn-welcome-tour-t6" data-welcome-tour="t6-reproducible-science">&#9654; Script &amp; .kiteproj (T6)</button>
                    <button type="button" class="kite-btn xs" id="btn-welcome-tour-t7" data-testid="btn-welcome-tour-t7" data-welcome-tour="t7-md-movie">&#9654; MD Movie (T7)</button>
                  </div>
                </div>
                <div class="kite-welcome-samples-head">Zero-Install Sample Studies (1-Click · Offline &amp; Browser WASM):</div>
                <div class="kite-welcome-study-grid">
                  ${$c.CURATED_SAMPLE_STUDIES.map((st) => {
                    const sampleAttr = !st.seedShowcaseBatch ? ` data-welcome-sample="${$c.escapeHtml(st.complexId)}"` : '';
                    return `<div class="kite-study-card-wrap">
                      <button type="button" class="kite-study-card" data-welcome-study="${$c.escapeHtml(st.id)}"${sampleAttr}>
                        <span class="kite-study-badge">${$c.escapeHtml(st.badge)}</span>
                        <strong class="kite-study-title">${$c.escapeHtml(st.title)}</strong>
                        <span class="kite-study-sub">${$c.escapeHtml(st.subtitle)}</span>
                      </button>
                      ${st.guidedTourId ? `<button type="button" class="kite-study-guide-pill" data-welcome-tour="${$c.escapeHtml(st.guidedTourId)}" title="Run guided virtual-cursor walkthrough on this study">&#9654; Guide</button>` : ''}
                    </div>`;
                  }).join('')}
                </div>
                <details class="kite-welcome-labs" id="kite-welcome-teaching-labs" style="margin-top:10px;">
                  <summary style="cursor:pointer;font-size:12px;font-weight:600;color:#1b4f9c;">Zero-Install Classroom Teaching Labs (5 Extended Exercises · Loads Starter KITE Script)</summary>
                  <div class="kite-welcome-study-grid" style="margin-top:8px;">
                    ${$c.CURATED_TEACHING_LABS.map((lab) => `<button type="button" class="kite-study-card" data-welcome-study="${$c.escapeHtml(lab.id)}">
                      <span class="kite-study-badge">${$c.escapeHtml(lab.badge)} · ${lab.durationMins} min</span>
                      <strong class="kite-study-title">${$c.escapeHtml(lab.title)}</strong>
                      <span class="kite-study-sub">${$c.escapeHtml(lab.objective)}</span>
                    </button>`).join('')}
                  </div>
                </details>
              </div>
              <section class="kite-welcome-community" id="kite-welcome-community" aria-label="Welcome note, scientific validation, and contributors">
                <div class="kite-welcome-community-head">
                  <span class="kite-welcome-badge">Active Development · Apache-2.0 · Zero-GPL</span>
                  <div class="kite-welcome-links">
                    <button type="button" class="kite-welcome-link-btn" data-welcome-external-url="https://github.com/zduzgun/KITE-STUDIO/issues" title="Share feedback, ideas, or bug reports on GitHub Issues">Feedback &amp; Issues</button>
                    <button type="button" class="kite-welcome-link-btn" data-welcome-external-url="https://github.com/zduzgun/KITE-STUDIO/blob/main/docs/08_SCIENTIFIC_VALIDATION_REPORT.md" title="Read the full scientific validation report (Stages 1-12 and External Phases V1-V4.3)">Full Validation Report</button>
                    <button type="button" class="kite-welcome-link-btn" data-welcome-external-url="https://github.com/zduzgun/KITE-STUDIO/blob/main/CONTRIBUTING.md" title="Contribution guidelines, CLA, and DCO sign-off">Contribute</button>
                  </div>
                </div>
                <p class="kite-welcome-letter">
                  <strong>Thank you for using KITE Studio.</strong> This workbench is under active development, and module-level scientific validation benchmarks are summarized below. Ideas, bug reports, and critical feedback are warmly welcomed - every perspective helps strengthen the platform. Community contributors are credited on this welcome screen and, depending on the scope of their contribution, recognized in the <strong>Acknowledgments</strong> or invited as <strong>co-authors</strong> (under standard academic authorship criteria) on future publications.
                </p>
                <details class="kite-welcome-validation" id="kite-welcome-validation">
                  <summary>Module Scientific Validation Summary (Stages 1-12 + External Phases V1-V4.3 · CASF-2016, LIT-PCBA, Cryo-EM &amp; 1.0 ns MD)</summary>
                  <div class="kite-welcome-val-wrap">
                    <table class="kite-welcome-val-table">
                      <thead>
                        <tr>
                          <th>Module</th>
                          <th>Reference Standard</th>
                          <th>Verified Benchmark Parity</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td><strong>MedChem 2D/3D &amp; Enrichment</strong></td>
                          <td>RDKit 2026.09.3 (60 FDA + 15 LIT-PCBA Murcko + 10k HTS)</td>
                          <td>60/60 formula &amp; rings · cLogP/TPSA r = 1.000 · StrictRdkitMurcko 99.89% (13/15 exact) · 10k enrichment 5 ms (|ΔEF1%| = 0, |ΔBEDROC| = 10⁻⁶)</td>
                        </tr>
                        <tr>
                          <td><strong>Density Studio &amp; Cryo-EM</strong></td>
                          <td>wwPDB X-ray (24) + N = 50 EMDB/PDB Cryo-EM (1.79-4.20 Å)</td>
                          <td>X-ray RSCC Med |Δ| = 0.0145 · Cryo-EM decoy 50/50 (100%) · 3D FFT FSC ρ = +0.9424 (9/9 vs numpy ≤ 4.8×10⁻⁵ Å) · Q-score N = 50: ρ = -0.794, r = -0.665 (PARTIAL/MIXED; N = 49 aligned sensitivity r = -0.862; 5/5 Python ≤ 4×10⁻⁵)</td>
                        </tr>
                        <tr>
                          <td><strong>Surface SASA &amp; Contacts (IFP)</strong></td>
                          <td>C++ FreeSASA (30) &amp; PLIP 3.0.2 (30 + PB100 held-out)</td>
                          <td>Total SASA Med 0.11% (r = 0.999999) · Buried ΔSASA 1.14% · Hydrophobic F1 0.903 · π-Stack F1 0.897 · H-Bond F1 0.800 · 9-metal unified set</td>
                        </tr>
                        <tr>
                          <td><strong>MD &amp; Superpose</strong></td>
                          <td>MDTraj 1.11.1 (N = 10 explicit-solvent MD, 4,753 frames) &amp; Biopython 1.89</td>
                          <td>RMSD r = 0.99991 (0.0008 Å) · RMSF/Rg/PCA/DCCM r = 1.00000 · DSSP Q3 = 99.48% · Explicit-H H-Bonds r = 0.991-0.996 · Metal ZN 100.0% CN · Superpose <span class="kite-welcome-nowrap">Max |ΔRMSD| &lt; 10⁻⁶ Å</span></td>
                        </tr>
                        <tr>
                          <td><strong>Discovery (Beta) &amp; HydroSite</strong></td>
                          <td>6 × 1.0 ns OpenMM TIP3P (n = 27 blind HOH) + PB100 &amp; Platinum</td>
                          <td>HydroSite blind HOH vs 1,000x cavity nulls: EF 2.57-3.77× at ≤1.0 Å (p ≤ 0.002) · Exact-O 1.0 Å sphere 120f parity r = 0.9999 (144/144) · Pocket Hunter Top-3 74% · Trust Shield clash 100/100</td>
                        </tr>
                        <tr>
                          <td><strong>Receptor &amp; Ligand Prep</strong></td>
                          <td>Meeko 0.9.0 (150 lig + 25 rec, 51,998 atoms), PROPKA 3.5.1 (30) &amp; Exp. pKa (50)</td>
                          <td>Ligand SDF+H AD4 100.0% · Receptor AD4 99.75% / polar-HD 99.80% (0 unexplained) · PROPKA3 98.95% whole / 92.44% pocket · Exp. pKa 45/50 (90.0%)</td>
                        </tr>
                        <tr>
                          <td><strong>Docking, WASM &amp; Pose Trust</strong></td>
                          <td>Astex85 (85), CASF-2016 (280/285 scored), LIT-PCBA (25,131 cpds), Cross-Dock (40) &amp; PoseBusters 0.7.1</td>
                          <td>Astex85 C++ Vina 74.12% (92.9% PB, 1U4D 28/28) · Pure-Rust WASM engine: Vina 67.06% (−7.06 pp, 22.8× native Rust) / Vinardo 77.65% (21.5× native Rust; 5/5 compiled WASM parity) · CASF 280/285 Rust↔Vina r = 0.99755 · LIT-PCBA EF1% = 4.60× · Cross-Dock ensemble +12.5 pp Top-5 · Structural HOH +35.0 pp · Congeneric MCS +16.33 pp (p &lt; 0.05)</td>
                        </tr>
                        <tr>
                          <td><strong>Offline 3D Conformers, Scale &amp; KITE Script</strong></td>
                          <td>30 Atomic-Res Macrocycles (12-20 rings) + 10,000 Unique LIT-PCBA SDF</td>
                          <td>Macrocycles 29/30 (96.7%) PoseBusters valid, 30/30 zero chiral flips (3.9× faster than RDKit) · 10k SDF stream index 104 ms / 3.47 MiB RSS · Live 2k crash-resume 1.23 GiB RSS</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </details>
                <details class="kite-welcome-validation kite-welcome-citations" id="kite-welcome-citations">
                  <summary>Citation Guide - Which Papers to Cite for Each Module &amp; Engine</summary>
                  <div class="kite-welcome-cite-bar">
                    <span>When publishing work produced with KITE Studio, please cite the ChemRxiv preprint together with each upstream engine, method, or database used in your workflow:</span>
                    <div class="kite-welcome-links">
                      <button type="button" class="kite-welcome-link-btn" id="btn-welcome-copy-bibtex" title="Copy KITE Studio ChemRxiv BibTeX entry to clipboard">Copy BibTeX</button>
                      <button type="button" class="kite-welcome-link-btn" data-welcome-external-url="https://doi.org/10.26434/chemrxiv.15015297/v1" title="Open the KITE Studio 1.0 preprint on ChemRxiv">ChemRxiv Preprint</button>
                      <button type="button" class="kite-welcome-link-btn" data-welcome-external-url="https://github.com/zduzgun/KITE-STUDIO/blob/main/CITATION.cff" title="Open full CITATION.cff metadata on GitHub">CITATION.cff</button>
                    </div>
                  </div>
                  <div class="kite-welcome-val-wrap">
                    <table class="kite-welcome-val-table">
                      <thead>
                        <tr>
                          <th>If You Use</th>
                          <th>Please Cite</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td><strong>KITE Studio (All Workflows)</strong></td>
                          <td>Düzgün, Z. <em>KITE Studio 1.0 for molecular docking and analysis of protein-ligand structures and trajectories</em>, <em>ChemRxiv</em> (2026), <a class="kite-doi-link" href="https://doi.org/10.26434/chemrxiv.15015297/v1" data-ref-external-url="https://doi.org/10.26434/chemrxiv.15015297/v1" target="_blank" rel="noopener"><code>doi:10.26434/chemrxiv.15015297/v1</code></a> (<a class="kite-doi-link" href="https://github.com/zduzgun/KITE-STUDIO" data-ref-external-url="https://github.com/zduzgun/KITE-STUDIO" target="_blank" rel="noopener"><code>github.com/zduzgun/KITE-STUDIO</code></a>)</td>
                        </tr>
                        <tr>
                          <td><strong>Built-In Docking (Vina / Vinardo)</strong></td>
                          <td>AutoDock Vina: <a class="kite-doi-link" href="https://doi.org/10.1021/acs.jcim.1c00203" data-ref-external-url="https://doi.org/10.1021/acs.jcim.1c00203" target="_blank" rel="noopener">Eberhardt <em>et al.</em> (<em>JCIM</em> 2021)</a>; <a class="kite-doi-link" href="https://doi.org/10.1002/jcc.21334" data-ref-external-url="https://doi.org/10.1002/jcc.21334" target="_blank" rel="noopener">Trott &amp; Olson (<em>J. Comput. Chem.</em> 2010)</a>; Vinardo: <a class="kite-doi-link" href="https://doi.org/10.1371/journal.pone.0155183" data-ref-external-url="https://doi.org/10.1371/journal.pone.0155183" target="_blank" rel="noopener">Quiroga &amp; Villarreal (<em>PLoS ONE</em> 2016)</a>; <a class="kite-doi-link" href="https://doi.org/10.1016/0040-4020(80)80168-2" data-ref-external-url="https://doi.org/10.1016/0040-4020(80)80168-2" target="_blank" rel="noopener">Gasteiger–Marsili PEOE (<em>Tetrahedron</em> 1980)</a></td>
                        </tr>
                        <tr>
                          <td><strong>Pose Trust Validation (7 Physical Checks)</strong></td>
                          <td><a class="kite-doi-link" href="https://doi.org/10.1039/D3SC04185A" data-ref-external-url="https://doi.org/10.1039/D3SC04185A" target="_blank" rel="noopener">Buttenschoen <em>et al.</em> (<em>Chem. Sci.</em> 2024, PoseBusters)</a>; <a class="kite-doi-link" href="https://doi.org/10.1021/jm061277y" data-ref-external-url="https://doi.org/10.1021/jm061277y" target="_blank" rel="noopener">Hartshorn <em>et al.</em> (<em>J. Med. Chem.</em> 2007, Astex Diverse Set)</a></td>
                        </tr>
                        <tr>
                          <td><strong>External KITE Apex (KITE3 / KITE-GA / QVina2 / GNINA / Boltz-2)</strong></td>
                          <td>KITE Apex / KITE3 / KITE-GA: Düzgün, Z. (2026, manuscript &amp; citation forthcoming); AutoDock Vina (base for QVina2 &amp; GNINA): <a class="kite-doi-link" href="https://doi.org/10.1002/jcc.21334" data-ref-external-url="https://doi.org/10.1002/jcc.21334" target="_blank" rel="noopener">Trott &amp; Olson (<em>J. Comput. Chem.</em> 2010)</a>; QuickVina 2: <a class="kite-doi-link" href="https://doi.org/10.1093/bioinformatics/btv082" data-ref-external-url="https://doi.org/10.1093/bioinformatics/btv082" target="_blank" rel="noopener">Alhossary <em>et al.</em> (<em>Bioinformatics</em> 2015)</a>; smina &amp; GNINA: <a class="kite-doi-link" href="https://doi.org/10.1021/ci300604z" data-ref-external-url="https://doi.org/10.1021/ci300604z" target="_blank" rel="noopener">Koes <em>et al.</em> (<em>JCIM</em> 2013)</a>, <a class="kite-doi-link" href="https://doi.org/10.1186/s13321-021-00522-2" data-ref-external-url="https://doi.org/10.1186/s13321-021-00522-2" target="_blank" rel="noopener">McNutt <em>et al.</em> (<em>J. Cheminform.</em> 2021)</a>; Boltz-2: <a class="kite-doi-link" href="https://doi.org/10.1101/2025.06.14.659707" data-ref-external-url="https://doi.org/10.1101/2025.06.14.659707" target="_blank" rel="noopener">Passaro <em>et al.</em> (<em>bioRxiv</em> 2025)</a></td>
                        </tr>
                        <tr>
                          <td><strong>3D Viewer (Mol*)</strong></td>
                          <td><a class="kite-doi-link" href="https://doi.org/10.1093/nar/gkab314" data-ref-external-url="https://doi.org/10.1093/nar/gkab314" target="_blank" rel="noopener">Sehnal <em>et al.</em> (<em>Nucleic Acids Res.</em> 2021, W431-W437)</a></td>
                        </tr>
                        <tr>
                          <td><strong>Surface &amp; SASA (EDT / 192-pt)</strong></td>
                          <td><a class="kite-doi-link" href="https://doi.org/10.1016/0022-2836(73)90011-9" data-ref-external-url="https://doi.org/10.1016/0022-2836(73)90011-9" target="_blank" rel="noopener">Shrake &amp; Rupley (<em>J. Mol. Biol.</em> 1973)</a>; <a class="kite-doi-link" href="https://doi.org/10.1371/journal.pone.0008140" data-ref-external-url="https://doi.org/10.1371/journal.pone.0008140" target="_blank" rel="noopener">Xu &amp; Zhang (<em>PLoS ONE</em> 2009, EDTSurf)</a>; <a class="kite-doi-link" href="https://doi.org/10.1021/j100785a001" data-ref-external-url="https://doi.org/10.1021/j100785a001" target="_blank" rel="noopener">Bondi (1964)</a> / <a class="kite-doi-link" href="https://doi.org/10.1021/jp8111556" data-ref-external-url="https://doi.org/10.1021/jp8111556" target="_blank" rel="noopener">Mantina <em>et al.</em> (2009)</a></td>
                        </tr>
                        <tr>
                          <td><strong>Superpose &amp; Sequence</strong></td>
                          <td><a class="kite-doi-link" href="https://doi.org/10.1107/S0567739476001873" data-ref-external-url="https://doi.org/10.1107/S0567739476001873" target="_blank" rel="noopener">Kabsch (1976)</a>; <a class="kite-doi-link" href="https://doi.org/10.1364/JOSAA.4.000629" data-ref-external-url="https://doi.org/10.1364/JOSAA.4.000629" target="_blank" rel="noopener">Horn (1987)</a>; <a class="kite-doi-link" href="https://doi.org/10.1016/0022-2836(70)90057-4" data-ref-external-url="https://doi.org/10.1016/0022-2836(70)90057-4" target="_blank" rel="noopener">Needleman &amp; Wunsch (1970)</a>; <a class="kite-doi-link" href="https://doi.org/10.1073/pnas.89.22.10915" data-ref-external-url="https://doi.org/10.1073/pnas.89.22.10915" target="_blank" rel="noopener">Henikoff &amp; Henikoff (1992, BLOSUM62)</a></td>
                        </tr>
                        <tr>
                          <td><strong>MedChem, Density &amp; Cryo-EM</strong></td>
                          <td><a class="kite-doi-link" href="https://doi.org/10.1021/ci990307l" data-ref-external-url="https://doi.org/10.1021/ci990307l" target="_blank" rel="noopener">Wildman &amp; Crippen (1999, cLogP)</a>; <a class="kite-doi-link" href="https://doi.org/10.1021/jm000942e" data-ref-external-url="https://doi.org/10.1021/jm000942e" target="_blank" rel="noopener">Ertl <em>et al.</em> (2000, TPSA)</a>; <a class="kite-doi-link" href="https://doi.org/10.1107/S0567739468000550" data-ref-external-url="https://doi.org/10.1107/S0567739468000550" target="_blank" rel="noopener">Cromer &amp; Mann (1968, scattering form factors)</a>; <a class="kite-doi-link" href="https://doi.org/10.1038/s41592-020-0731-1" data-ref-external-url="https://doi.org/10.1038/s41592-020-0731-1" target="_blank" rel="noopener">Pintilie <em>et al.</em> (<em>Nat. Methods</em> 2020, Cryo-EM Q-score)</a></td>
                        </tr>
                        <tr>
                          <td><strong>MD Analysis (DSSP / Clustering)</strong></td>
                          <td><a class="kite-doi-link" href="https://doi.org/10.1002/bip.360221211" data-ref-external-url="https://doi.org/10.1002/bip.360221211" target="_blank" rel="noopener">Kabsch &amp; Sander (<em>Biopolymers</em> 1983, DSSP)</a>; <a class="kite-doi-link" href="https://doi.org/10.1002/(SICI)1521-3773(19990115)38:1/2%3C236::AID-ANIE236%3E3.0.CO;2-M" data-ref-external-url="https://doi.org/10.1002/(SICI)1521-3773(19990115)38:1/2%3C236::AID-ANIE236%3E3.0.CO;2-M" target="_blank" rel="noopener">Daura <em>et al.</em> (<em>Angew. Chem. Int. Ed.</em> 1999, GROMOS)</a>; plus <a class="kite-doi-link" href="https://doi.org/10.1016/j.softx.2015.06.001" data-ref-external-url="https://doi.org/10.1016/j.softx.2015.06.001" target="_blank" rel="noopener">GROMACS</a> if analyzing <code>.gro</code>/<code>.xtc</code></td>
                        </tr>
                        <tr>
                          <td><strong>Studio Render &amp; Online DBs</strong></td>
                          <td><a class="kite-doi-link" href="https://www.openimagedenoise.org/" data-ref-external-url="https://www.openimagedenoise.org/" target="_blank" rel="noopener">Intel OIDN</a> &amp; Three.js (<code>three-gpu-pathtracer</code>); <a class="kite-doi-link" href="https://www.blender.org/" data-ref-external-url="https://www.blender.org/" target="_blank" rel="noopener">Blender Foundation</a> (if external Cycles); plus source <a class="kite-doi-link" href="https://doi.org/10.1093/nar/28.1.235" data-ref-external-url="https://doi.org/10.1093/nar/28.1.235" target="_blank" rel="noopener">RCSB PDB / wwPDB</a>, PDBe, <a class="kite-doi-link" href="https://doi.org/10.1093/nar/gkad1011" data-ref-external-url="https://doi.org/10.1093/nar/gkad1011" target="_blank" rel="noopener">AlphaFold DB</a>, <a class="kite-doi-link" href="https://doi.org/10.1093/nar/gkac956" data-ref-external-url="https://doi.org/10.1093/nar/gkac956" target="_blank" rel="noopener">PubChem</a>, or <a class="kite-doi-link" href="https://doi.org/10.1093/nar/gkad1004" data-ref-external-url="https://doi.org/10.1093/nar/gkad1004" target="_blank" rel="noopener">ChEMBL</a> records</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </details>
                <div class="kite-welcome-contributors" id="kite-welcome-contributors">
                  <div><strong>Lead Author:</strong> Zekeriya Düzgün (Giresun University)</div>
                  <div><strong>Contributors:</strong> Open to community contributors - merged contributors are listed here and credited in future publications (Acknowledgments or co-authorship based on contribution scope).</div>
                </div>
              </section>
            </div>
          </div>

          <div class="kite-error-banner" id="error-banner"></div>
          ${$c.renderScriptConsoleHtml()}
          <div id="copilot-floating-approvals" class="kite-copilot-floating-approvals"></div>
          <div id="copilot-dock-host" class="kite-copilot-dock-host"></div>
        </main>
      </div>
      <div class="kite-mobile-sheet-backdrop" id="mobile-sheet-backdrop" hidden></div>
      <nav class="kite-mobile-bottom-bar" id="kite-mobile-bottom-bar" aria-label="Mobile Viewer Navigation">
        <button class="kite-mobile-nav-btn" type="button" data-mobile-tab="docking" aria-pressed="false">Dock</button>
        <button class="kite-mobile-nav-btn" type="button" data-mobile-tab="analyze" aria-pressed="false">3D</button>
        <button class="kite-mobile-nav-btn" type="button" data-mobile-tab="studio" aria-pressed="false">Render</button>
        <button class="kite-mobile-nav-btn" type="button" data-mobile-tab="md" aria-pressed="false">MD</button>
        <button id="btn-mobile-controls-sheet" class="kite-mobile-nav-btn kite-mobile-controls-btn" type="button" aria-expanded="false" aria-controls="kite-inspector">Controls &#9652;</button>
      </nav>
      ${$c.renderProjectModalHtml({ desktopOnly: $c.desktopOnly })}
      ${$c.renderAppUpdateModalHtml({ desktopOnly: $c.nativeDesktopOnly })}
      ${$c.renderBugReportModalHtml({ desktopOnly: $c.nativeDesktopOnly, privateSendOnly: $c.desktopOnly })}
      ${$c.renderUsageSurveyModalHtml({ desktopOnly: $c.desktopOnly })}
      ${$c.renderStudioPngModalHtml()}
      ${$c.renderPublicationFigureModalHtml()}
      ${$c.renderDockingTableModalHtml()}
      ${$c.renderMdPubStudioModalHtml()}
      ${$c.renderAffinityPubStudioModalHtml()}
      ${$c.renderMethodsWriterModalHtml()}
      ${$c.renderOnlineHubModalHtml()}
      <div id="copilot-modal-host"></div>
    </div>
  `;
  return {};
}
