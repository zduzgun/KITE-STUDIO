/**
 * @file Reusable Inline Engine Installer Card and Advanced Managed Engines panel
 * for Tab 1 (Docking Engine) and Tab 5 (Boltz-2 GPU Affinity).
 */

import {
  EngineId,
  EngineInstallState,
  isEngineReadyState,
} from '@kite-studio/bridge';

function escapeHtml(raw) {
  return String(raw ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function formatEngineBytes(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n >= 1024 * 1024 * 1024) return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} B`;
}

export function getEngineStatusDotClass(entry) {
  if (!entry) return 'unknown';
  switch (entry.state) {
    case EngineInstallState.Bundled:
    case EngineInstallState.Installed:
    case EngineInstallState.SystemPath:
    case EngineInstallState.CustomPath:
      return 'ready';
    case EngineInstallState.UpdateAvailable:
      return 'update';
    case EngineInstallState.AvailableToInstall:
    case EngineInstallState.AvailableViaWsl2:
      return 'installable';
    case EngineInstallState.Wsl2Required:
    case EngineInstallState.ManualDownloadOnly:
      return 'missing';
    case EngineInstallState.UnsupportedPlatform:
      return 'unsupported';
    default:
      return 'unknown';
  }
}

export function getEngineStateBadge(entry) {
  if (!entry) return { text: 'Unknown', cls: '' };
  switch (entry.state) {
    case EngineInstallState.Bundled:
      return { text: 'Bundled', cls: 'ok' };
    case EngineInstallState.Installed:
      return {
        text: entry.execution_mode === 'wsl2' ? 'Installed (WSL2)' : 'Installed',
        cls: 'ok',
      };
    case EngineInstallState.SystemPath:
      return { text: 'System PATH', cls: 'ok' };
    case EngineInstallState.CustomPath:
      return { text: 'Custom Path', cls: 'ok' };
    case EngineInstallState.UpdateAvailable:
      return { text: 'Update Available', cls: 'accent' };
    case EngineInstallState.AvailableToInstall:
      return { text: 'Ready to Install', cls: 'accent' };
    case EngineInstallState.AvailableViaWsl2:
      return { text: 'Install via WSL2', cls: 'accent' };
    case EngineInstallState.Wsl2Required:
      return { text: 'WSL2 Required', cls: 'warn' };
    case EngineInstallState.UnsupportedPlatform:
      return { text: 'Unsupported OS', cls: 'warn' };
    case EngineInstallState.ManualDownloadOnly:
    default:
      return { text: 'Not Installed', cls: 'warn' };
  }
}

const ALT_ENGINE_LABELS = Object.freeze({
  [EngineId.AutoDockVina]: 'Vina 1.2.7',
  [EngineId.QuickVina2]: 'QuickVina 2',
  [EngineId.QuickVinaW]: 'QuickVina-W',
  [EngineId.Smina]: 'smina',
  [EngineId.KiteApex]: 'KITE Apex',
});

/**
 * Renders the inline "Install <Motor>?" card shown directly beneath the engine selector
 * whenever a selected engine is not yet installed (or has an update available).
 */
export function renderInlineEngineInstallCardHtml(entry, progressState = null, opts = {}) {
  if (!entry) return '';
  const isReady = isEngineReadyState(entry.state);
  const isUpdate = entry.state === EngineInstallState.UpdateAvailable;
  const isInstalling = Boolean(progressState && progressState.active);
  if (isReady && !isUpdate && !isInstalling) {
    return '';
  }

  const isWebEdition = Boolean(opts.isWebEdition);
  const stateBadge = getEngineStateBadge(entry);
  const sizeLabel = formatEngineBytes(entry.download_size_bytes);
  const shaShort =
    typeof entry.sha256 === 'string' && entry.sha256.length >= 12
      ? entry.sha256.slice(0, 12)
      : null;
  const licenseCls = entry.is_permissive_license ? 'ok' : 'warn';

  const installBtnLabel = isUpdate
    ? `Update ${entry.short_label || entry.name}`
    : entry.requires_wsl2
      ? `Install ${entry.short_label || entry.name} (WSL2)`
      : `Install ${entry.short_label || entry.name}`;

  const altEngines = Array.isArray(entry.alternative_engines) ? entry.alternative_engines : [];
  const showAlternatives =
    entry.state === EngineInstallState.UnsupportedPlatform && altEngines.length > 0 && opts.allowAlternatives !== false;

  const pct = Math.max(0, Math.min(100, Number(progressState?.percent ?? 0)));
  const progressMsg = progressState?.message || 'Downloading verified engine binary...';
  const errorMsg = progressState?.error || '';

  return `
    <div class="kite-engine-install-card${entry.state === EngineInstallState.UnsupportedPlatform ? ' is-unsupported' : ''}" data-engine-install-card="${escapeHtml(entry.id)}">
      <div class="kite-eic-head">
        <div class="kite-eic-title-row">
          <span class="kite-engine-dot ${getEngineStatusDotClass(entry)}" aria-hidden="true"></span>
          <strong class="kite-eic-title">${escapeHtml(entry.name)}</strong>
          <span class="kite-mono-meta">v${escapeHtml(entry.version)}</span>
        </div>
        <span class="kite-badge ${stateBadge.cls}">${escapeHtml(stateBadge.text)}</span>
      </div>

      <div class="kite-eic-meta-pills">
        <span class="kite-badge ${licenseCls}" title="Upstream engine license (downloaded on demand; never bundled in KITE Studio)">${escapeHtml(entry.license)}</span>
        ${sizeLabel ? `<span class="kite-badge">${escapeHtml(sizeLabel)}</span>` : ''}
        ${
          shaShort
            ? `<span class="kite-badge accent mono" title="Verified SHA-256: ${escapeHtml(entry.sha256)}">SHA-256 ${escapeHtml(shaShort)}…</span>`
            : ''
        }
        ${
          entry.requires_wsl2
            ? `<span class="kite-badge ${entry.wsl2_available ? 'ok' : 'warn'}">${
                entry.wsl2_available
                  ? `WSL2 (${escapeHtml(entry.wsl2_distro || 'Ready')})`
                  : 'WSL2 Needed'
              }</span>`
            : ''
        }
      </div>

      <p class="kite-eic-desc">${escapeHtml(entry.description)}</p>
      ${
        entry.platform_note
          ? `<div class="kite-eic-note">${escapeHtml(entry.platform_note)}</div>`
          : ''
      }

      ${
        showAlternatives
          ? `<div class="kite-eic-alts">
               <span class="kite-mono-meta">Recommended here:</span>
               ${altEngines
                 .map((altId) => {
                   const altLbl = ALT_ENGINE_LABELS[altId] || altId;
                   return `<button type="button" class="kite-chip sm" data-eic-switch-alt="${escapeHtml(altId)}">${escapeHtml(altLbl)}</button>`;
                 })
                 .join('')}
             </div>`
          : ''
      }

      ${
        isInstalling
          ? `<div class="kite-eic-progress">
               <div class="kite-eic-progress-bar">
                 <div class="kite-eic-progress-fill" style="width:${pct}%"></div>
               </div>
               <div class="kite-eic-progress-meta">
                 <span class="kite-mono-meta">${escapeHtml(progressMsg)}</span>
                 <span class="kite-mono-meta">${pct}%</span>
               </div>
             </div>`
          : ''
      }

      ${
        errorMsg
          ? `<div class="kite-eic-error" role="alert">${escapeHtml(errorMsg)}</div>`
          : ''
      }

      <div class="kite-eic-actions">
        ${
          isInstalling
            ? `<button type="button" class="kite-btn sm danger" data-eic-cancel="${escapeHtml(entry.id)}">Cancel</button>`
            : `${
                entry.can_install && !isWebEdition
                  ? `<button type="button" class="kite-btn sm primary" data-eic-install="${escapeHtml(entry.id)}" data-eic-wsl2="${entry.requires_wsl2 ? '1' : '0'}">${escapeHtml(installBtnLabel)}</button>`
                  : ''
              }
               ${
                 !isWebEdition
                   ? `<button type="button" class="kite-btn sm soft" data-eic-browse="${escapeHtml(entry.id)}">Browse Existing…</button>`
                   : `<span class="kite-mono-meta">Desktop app required for local binary install</span>`
               }`
        }
      </div>
    </div>
  `;
}

/**
 * Renders the full Advanced -> Managed Engines list supporting Install, Update, Uninstall, and Browse.
 */
export function renderManagedEnginesListHtml(entries, progressMap = new Map(), opts = {}) {
  const list = Array.isArray(entries) ? entries : [];
  if (list.length === 0) {
    return `<div class="kite-mono-meta">No engine catalog loaded yet.</div>`;
  }
  const isWebEdition = Boolean(opts.isWebEdition);
  return `
    <div class="kite-managed-engines-list">
      ${list
        .map((entry) => {
          const prog = progressMap?.get?.(entry.id) || null;
          const isInstalling = Boolean(prog?.active);
          const badge = getEngineStateBadge(entry);
          const sizeLabel = formatEngineBytes(entry.download_size_bytes);
          const sourceText = entry.resolved_binary_path
            ? `${entry.source || 'ready'} · ${entry.resolved_binary_path}`
            : entry.platform_note || entry.license;
          return `
            <div class="kite-managed-engine-row" data-managed-engine="${escapeHtml(entry.id)}">
              <div class="kite-me-main">
                <div class="kite-me-top">
                  <span class="kite-engine-dot ${getEngineStatusDotClass(entry)}" aria-hidden="true"></span>
                  <span class="kite-me-name">${escapeHtml(entry.name)}</span>
                  <span class="kite-mono-meta">v${escapeHtml(entry.installed_version || entry.version)}</span>
                  <span class="kite-badge ${badge.cls}">${escapeHtml(badge.text)}</span>
                </div>
                <div class="kite-me-sub mono" title="${escapeHtml(sourceText)}">
                  ${escapeHtml(entry.license)}${sizeLabel ? ` · ${escapeHtml(sizeLabel)}` : ''}${
                    entry.resolved_binary_path ? ` · ${escapeHtml(entry.resolved_binary_path)}` : ''
                  }
                </div>
                ${
                  isInstalling
                    ? `<div class="kite-eic-progress" style="margin-top:4px;">
                         <div class="kite-eic-progress-bar">
                           <div class="kite-eic-progress-fill" style="width:${Math.max(0, Math.min(100, Number(prog.percent ?? 0)))}%"></div>
                         </div>
                         <div class="kite-eic-progress-meta">
                           <span class="kite-mono-meta">${escapeHtml(prog.message || 'Installing...')}</span>
                           <span class="kite-mono-meta">${Math.max(0, Math.min(100, Number(prog.percent ?? 0)))}%</span>
                         </div>
                       </div>`
                    : ''
                }
              </div>
              <div class="kite-me-actions">
                ${
                  isInstalling
                    ? `<button type="button" class="kite-btn sm danger" data-eic-cancel="${escapeHtml(entry.id)}">Cancel</button>`
                    : `${
                        entry.can_install && !isWebEdition
                          ? `<button type="button" class="kite-btn sm primary" data-eic-install="${escapeHtml(entry.id)}" data-eic-wsl2="${entry.requires_wsl2 ? '1' : '0'}">${
                              entry.state === EngineInstallState.UpdateAvailable ? 'Update' : 'Install'
                            }</button>`
                          : ''
                      }
                      ${
                        !isWebEdition
                          ? `<button type="button" class="kite-btn sm" data-eic-browse="${escapeHtml(entry.id)}" title="Select an existing local executable">Browse</button>`
                          : ''
                      }
                      ${
                        entry.state === EngineInstallState.CustomPath && !isWebEdition
                          ? `<button type="button" class="kite-btn sm" data-eic-clear-override="${escapeHtml(entry.id)}" title="Reset custom path override">Reset</button>`
                          : ''
                      }
                      ${
                        entry.can_uninstall && !isWebEdition
                          ? `<button type="button" class="kite-btn sm danger" data-eic-uninstall="${escapeHtml(entry.id)}" title="Remove user-installed engine binary">Uninstall</button>`
                          : ''
                      }`
                }
              </div>
            </div>
          `;
        })
        .join('')}
    </div>
  `;
}

/**
 * Attaches click delegation to any container rendering `renderInlineEngineInstallCardHtml`
 * or `renderManagedEnginesListHtml`.
 */
export function bindEngineInstallerActions(container, handlers = {}) {
  if (!container) return () => {};
  const onClick = (ev) => {
    const target = ev.target?.closest?.(
      '[data-eic-install], [data-eic-cancel], [data-eic-browse], [data-eic-uninstall], [data-eic-clear-override], [data-eic-switch-alt]'
    );
    if (!target || !container.contains(target)) return;
    if (target.dataset.eicInstall) {
      handlers.onInstall?.(target.dataset.eicInstall, {
        use_wsl2: target.dataset.eicWsl2 === '1',
      });
    } else if (target.dataset.eicCancel) {
      handlers.onCancel?.(target.dataset.eicCancel);
    } else if (target.dataset.eicBrowse) {
      handlers.onBrowse?.(target.dataset.eicBrowse);
    } else if (target.dataset.eicUninstall) {
      handlers.onUninstall?.(target.dataset.eicUninstall);
    } else if (target.dataset.eicClearOverride) {
      handlers.onClearOverride?.(target.dataset.eicClearOverride);
    } else if (target.dataset.eicSwitchAlt) {
      handlers.onSwitchAlternative?.(target.dataset.eicSwitchAlt);
    }
  };
  container.addEventListener('click', onClick);
  return () => container.removeEventListener('click', onClick);
}
