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

export function getEngineModelSetupNeeds(entry, pipeline = null) {
  const empty = {
    needsSetup: false,
    needsMmff94: false,
    needsCnn: false,
    assets: null,
  };
  if (!entry || entry.id !== EngineId.KiteApex || !isEngineReadyState(entry.state)) {
    return empty;
  }
  const assets = entry.runtime_assets;
  if (!assets || !assets.requires_external_models) {
    return empty;
  }
  const pipe = String(pipeline || 'dock');
  if (pipe === 'dock_native') {
    return { ...empty, assets };
  }
  const needsMmff94 = pipe === 'dock' && !assets.mmff94_ready;
  const needsCnn = (pipe === 'dock' || pipe === 'gnina_original') && !assets.cnn_models_ready;
  return {
    needsSetup: needsMmff94 || needsCnn,
    needsMmff94,
    needsCnn,
    assets,
  };
}

export function getEngineStatusDotClass(entry, opts = {}) {
  if (!entry) return 'unknown';
  if (opts?.pipeline && getEngineModelSetupNeeds(entry, opts.pipeline).needsSetup) {
    return 'missing';
  }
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
  dock_native: 'KITE Native',
});

/**
 * Renders the inline "Install <Motor>?" (or KITE Apex runtime models) card shown directly
 * beneath the engine selector whenever a selected engine is not yet installed, has an update,
 * or requires external runtime data files (MMFF94 / 3-CNN ONNX weights).
 */
export function renderInlineEngineInstallCardHtml(entry, progressState = null, opts = {}) {
  if (!entry) return '';
  const isReady = isEngineReadyState(entry.state);
  const isUpdate = entry.state === EngineInstallState.UpdateAvailable;
  const isInstalling = Boolean(progressState && progressState.active);
  const isWebEdition = Boolean(opts.isWebEdition);
  const modelNeeds = getEngineModelSetupNeeds(entry, opts.pipeline);

  if (isReady && !isUpdate && !isInstalling && modelNeeds.needsSetup) {
    const assets = modelNeeds.assets;
    const found = Number(assets?.cnn_models_found ?? 0);
    const required = Number(assets?.cnn_models_required ?? 3);
    const missingList = Array.isArray(assets?.missing_cnn_models) ? assets.missing_cnn_models : [];
    const errorMsg = progressState?.error || '';
    const busyMsg = progressState?.message || '';
    const mmffBusy = Boolean(opts.mmffPreparing);
    return `
      <div class="kite-engine-install-card" data-engine-install-card="${escapeHtml(entry.id)}" data-engine-models-card="1">
        <div class="kite-eic-head">
          <div class="kite-eic-title-row">
            <span class="kite-engine-dot missing" aria-hidden="true"></span>
            <strong class="kite-eic-title">KITE Apex 3-CNN Models</strong>
            <span class="kite-mono-meta">v${escapeHtml(entry.installed_version || entry.version)}</span>
          </div>
          <span class="kite-badge warn">Models Needed</span>
        </div>

        <div class="kite-eic-meta-pills">
          <span class="kite-badge ${assets.mmff94_ready ? 'ok' : 'warn'}">${
            assets.mmff94_ready ? 'MMFF94: Ready' : 'MMFF94: Missing'
          }</span>
          <span class="kite-badge ${assets.cnn_models_ready ? 'ok' : 'warn'}">GNINA ONNX: ${found}/${required}</span>
          <span class="kite-badge ok">KITE Native: Ready</span>
        </div>

        <p class="kite-eic-desc">${
          modelNeeds.needsCnn
            ? 'Classic KITE Apex 3-CNN modes require the 3 local GNINA v1.3.3 opset-17 ONNX models (not bundled with the binary per MODELS.md). KITE Native runs immediately without ONNX weights.'
            : 'All 3 GNINA ONNX models are verified. Prepare the local RDKit MMFF94 parameter file to unlock KITE Apex docking.'
        }</p>
        ${
          modelNeeds.needsCnn && missingList.length > 0
            ? `<div class="kite-eic-note mono">Expected: ${escapeHtml(missingList.join(', '))}</div>`
            : ''
        }
        ${busyMsg ? `<div class="kite-eic-note">${escapeHtml(busyMsg)}</div>` : ''}
        ${errorMsg ? `<div class="kite-eic-error" role="alert">${escapeHtml(errorMsg)}</div>` : ''}

        <div class="kite-eic-actions">
          ${
            modelNeeds.needsMmff94 && !isWebEdition
              ? `<button type="button" class="kite-btn sm ${modelNeeds.needsCnn ? 'soft' : 'primary'}" data-eic-prepare-mmff94="kite_apex"${mmffBusy ? ' disabled' : ''}>${
                  mmffBusy ? 'Preparing MMFF94…' : 'Prepare MMFF94'
                }</button>`
              : ''
          }
          ${
            modelNeeds.needsCnn && !isWebEdition
              ? `<button type="button" class="kite-btn sm primary" data-eic-link-models="kite_apex">Link Models Folder…</button>`
              : ''
          }
          <button type="button" class="kite-btn sm soft" data-eic-switch-alt="dock_native">Use KITE Native</button>
        </div>
      </div>
    `;
  }

  if (isReady && !isUpdate && !isInstalling) {
    return '';
  }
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
    (entry.state === EngineInstallState.UnsupportedPlatform ||
      entry.state === EngineInstallState.ManualDownloadOnly ||
      entry.state === EngineInstallState.Wsl2Required) &&
    altEngines.length > 0 &&
    opts.allowAlternatives !== false;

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
                  : !isWebEdition && entry.state !== EngineInstallState.UnsupportedPlatform
                    ? `<button type="button" class="kite-btn sm soft" data-eic-refresh-registry="${escapeHtml(entry.id)}"${opts.registryRefreshing ? ' disabled' : ''}>${opts.registryRefreshing ? 'Checking Repo…' : 'Check Repo Updates'}</button>`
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
 * Infers which managed docking/affinity engine is missing from a backend error string
 * (such as `[UNAVAILABLE_KITE_BINARY] ...`) so the UI can replace raw red error text
 * with an actionable Install / Setup bar. Returns `null` for non-engine errors.
 */
export function inferMissingEngineIdFromError(errorMsg, fallbackEngineId = null) {
  const msg = String(errorMsg || '').trim();
  if (!msg) return null;
  if (
    /Cannot read MMFF94 data|KITE_MMFF94_DATA|Cannot read CNN model|KITE_CNN_MODEL_DIR|prepare_mmff94_data\.py/i.test(
      msg
    )
  ) {
    return EngineId.KiteApex;
  }
  const isMissingBinary =
    /UNAVAILABLE_KITE_BINARY/i.test(msg) ||
    /unavailable KITE binary/i.test(msg) ||
    /executable found/i.test(msg) ||
    /binary not found/i.test(msg) ||
    /AutoGrid4 executable not found/i.test(msg) ||
    /failed to launch .* binary/i.test(msg);
  if (!isMissingBinary) return null;

  if (/autodock[-_\s]?gpu|autogrid4/i.test(msg)) return EngineId.AutoDockGpu;
  if (/boltz[-_\s]?2|kite-affinity/i.test(msg)) return EngineId.Boltz2Affinity;
  if (/kite[-_\s]?apex|`kite`|KITE_BIN_PATH|kite-apex-aff|kite-apex-plus-aff/i.test(msg)) {
    return EngineId.KiteApex;
  }
  if (/gnina/i.test(msg)) return EngineId.GninaStandalone;
  if (/smina/i.test(msg)) return EngineId.Smina;
  if (/qvina[-_\s]?w|quickvina[-_\s]?w/i.test(msg)) return EngineId.QuickVinaW;
  if (/qvina2|quickvina\s*2/i.test(msg)) return EngineId.QuickVina2;
  if (/autodock\s+vina|\bvina\b/i.test(msg)) return EngineId.AutoDockVina;
  return fallbackEngineId || null;
}

/**
 * Computes the smart primary Tab 1 button label & action mode based on the active
 * engine's installation state so uninstalled repo-installable engines present a direct
 * "Install <Engine>" primary CTA instead of failing with an error.
 */
export function getPrimaryDockButtonMeta(
  entry,
  progressState = null,
  defaultRunLabel = 'Run Docking',
  opts = {}
) {
  const shortLabel = entry?.short_label || entry?.name || 'Engine';
  if (progressState?.active) {
    const pct = Math.max(0, Math.min(100, Number(progressState.percent ?? 0)));
    return {
      mode: 'installing',
      disabled: true,
      label: `Installing ${shortLabel}… ${pct}%`,
    };
  }
  if (
    opts.isWebEdition ||
    !entry ||
    isEngineReadyState(entry.state) ||
    entry.state === EngineInstallState.UpdateAvailable
  ) {
    if (!opts.isWebEdition && entry) {
      const modelNeeds = getEngineModelSetupNeeds(entry, opts.pipeline);
      if (modelNeeds.needsCnn) {
        return {
          mode: 'link_models',
          disabled: false,
          label: 'Link KITE Apex Models Folder…',
        };
      }
      if (modelNeeds.needsMmff94) {
        return {
          mode: 'prepare_mmff94',
          disabled: Boolean(opts.mmffPreparing),
          label: opts.mmffPreparing ? 'Preparing MMFF94…' : 'Prepare KITE MMFF94 Data',
        };
      }
    }
    return {
      mode: 'run',
      disabled: false,
      label: defaultRunLabel,
    };
  }
  if (entry.can_install) {
    const sizeLabel = formatEngineBytes(entry.download_size_bytes);
    const label = entry.requires_wsl2
      ? `Install ${shortLabel} (WSL2)${sizeLabel ? ` · ${sizeLabel}` : ''}`
      : `Install ${shortLabel}${sizeLabel ? ` (${sizeLabel})` : ''}`;
    return {
      mode: 'install',
      disabled: false,
      label,
    };
  }
  if (entry.state === EngineInstallState.Wsl2Required) {
    return {
      mode: 'setup',
      disabled: false,
      label: `Set Up ${shortLabel} (WSL2)…`,
    };
  }
  if (entry.state === EngineInstallState.UnsupportedPlatform) {
    return {
      mode: 'setup',
      disabled: false,
      label: `${shortLabel} Options (Not Built for This OS)`,
    };
  }
  return {
    mode: 'setup',
    disabled: false,
    label: `Install / Link ${shortLabel}…`,
  };
}

/**
 * Renders the bottom-of-viewport actionable engine banner that replaces raw red
 * `[UNAVAILABLE_KITE_BINARY]` text whenever an uninstalled engine is invoked.
 */
function formatEngineSourceLabel(entry) {
  const raw = String(entry?.homepage_url || '').trim();
  if (!raw) return 'its official upstream release';
  try {
    const u = new URL(raw);
    const cleanedPath = u.pathname.replace(/\/+$/, '');
    return cleanedPath ? `${u.host}${cleanedPath}` : u.host;
  } catch {
    return raw.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  }
}

export function renderBottomEngineActionBannerHtml(entry, progressState = null, opts = {}) {
  if (!entry) return '';
  const isWebEdition = Boolean(opts.isWebEdition);
  const isReady = isEngineReadyState(entry.state);
  const isInstalling = Boolean(progressState && progressState.active);
  const justInstalled = Boolean(opts.justInstalled && isReady && !isInstalling);
  const stateBadge = getEngineStateBadge(entry);
  const sizeLabel = formatEngineBytes(entry.download_size_bytes);
  const shortLabel = entry.short_label || entry.name;
  const pct = Math.max(0, Math.min(100, Number(progressState?.percent ?? 0)));
  const progressMsg = progressState?.message || `Installing ${shortLabel}...`;
  const errorMsg = progressState?.error || '';
  const altEngines = Array.isArray(entry.alternative_engines) ? entry.alternative_engines : [];
  const visibleAlts = altEngines.filter((id) => id !== entry.id).slice(0, 3);

  const installBtnLabel = entry.requires_wsl2
    ? `Install ${shortLabel} (WSL2)`
    : `Install ${shortLabel}${sizeLabel ? ` (${sizeLabel})` : ''}`;

  const sourceLabel = formatEngineSourceLabel(entry);
  let summaryText = '';
  if (justInstalled) {
    summaryText = `${entry.name} is installed and SHA-256 verified. Ready to run docking.`;
  } else if (entry.can_install) {
    summaryText = `${entry.name} is not installed yet. Install the SHA-256 verified official package directly from ${sourceLabel}.`;
  } else if (entry.platform_note) {
    summaryText = entry.platform_note;
  } else {
    summaryText = `${entry.name} is not installed yet. Check for verified catalog updates or link an existing local executable from ${sourceLabel}.`;
  }

  return `
    <div class="kite-eab-inner${justInstalled ? ' is-ready' : ''}" data-engine-action-banner="${escapeHtml(entry.id)}">
      <div class="kite-eab-body">
        <div class="kite-eab-title-row">
          <span class="kite-engine-dot ${getEngineStatusDotClass(entry)}" aria-hidden="true"></span>
          <strong class="kite-eab-title">${escapeHtml(entry.name)}</strong>
          <span class="kite-mono-meta">v${escapeHtml(entry.installed_version || entry.version)}</span>
          <span class="kite-badge ${stateBadge.cls}">${escapeHtml(justInstalled ? 'Installed' : stateBadge.text)}</span>
          <span class="kite-badge ${entry.is_permissive_license ? 'ok' : 'warn'}">${escapeHtml(entry.license)}</span>
          ${sizeLabel && !justInstalled ? `<span class="kite-badge">${escapeHtml(sizeLabel)}</span>` : ''}
        </div>
        <div class="kite-eab-desc">${escapeHtml(summaryText)}</div>
        ${
          isInstalling
            ? `<div class="kite-eic-progress" style="margin-top:4px;max-width:460px;">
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
            ? `<div class="kite-eic-error" role="alert" style="margin-top:4px;">${escapeHtml(errorMsg)}</div>`
            : ''
        }
        ${
          opts.registryStatusText && !isInstalling && !justInstalled
            ? `<div class="kite-mono-meta" style="margin-top:3px;">${escapeHtml(opts.registryStatusText)}</div>`
            : ''
        }
      </div>
      <div class="kite-eab-actions">
        ${
          isInstalling
            ? `<button type="button" class="kite-btn sm danger" data-eic-cancel="${escapeHtml(entry.id)}">Cancel</button>`
            : justInstalled
              ? `<button type="button" class="kite-btn sm primary" data-eic-run-now="${escapeHtml(entry.id)}">Run ${escapeHtml(shortLabel)}</button>`
              : `${
                  entry.can_install && !isWebEdition
                    ? `<button type="button" class="kite-btn sm primary" data-eic-install="${escapeHtml(entry.id)}" data-eic-wsl2="${entry.requires_wsl2 ? '1' : '0'}">${escapeHtml(installBtnLabel)}</button>`
                    : !isWebEdition && entry.state !== EngineInstallState.UnsupportedPlatform
                      ? `<button type="button" class="kite-btn sm primary" data-eic-refresh-registry="${escapeHtml(entry.id)}"${opts.registryRefreshing ? ' disabled' : ''}>${opts.registryRefreshing ? 'Checking Repo…' : 'Check Repo Updates'}</button>`
                      : ''
                }
                 ${
                   !isWebEdition
                     ? `<button type="button" class="kite-btn sm soft" data-eic-browse="${escapeHtml(entry.id)}">Browse Existing…</button>`
                     : ''
                 }
                 ${
                   visibleAlts.length > 0 && !entry.can_install
                     ? visibleAlts
                         .map((altId) => {
                           const altLbl = ALT_ENGINE_LABELS[altId] || altId;
                           return `<button type="button" class="kite-chip sm" data-eic-switch-alt="${escapeHtml(altId)}">Use ${escapeHtml(altLbl)}</button>`;
                         })
                         .join('')
                     : ''
                 }`
        }
        <button type="button" class="kite-btn sm kite-eab-close" data-eic-dismiss-banner="1" title="Dismiss" aria-label="Dismiss">&times;</button>
      </div>
    </div>
  `;
}

/**
 * Attaches click delegation to any container rendering `renderInlineEngineInstallCardHtml`,
 * `renderManagedEnginesListHtml`, or `renderBottomEngineActionBannerHtml`.
 */
export function bindEngineInstallerActions(container, handlers = {}) {
  if (!container) return () => {};
  const onClick = (ev) => {
    const target = ev.target?.closest?.(
      '[data-eic-install], [data-eic-cancel], [data-eic-browse], [data-eic-uninstall], [data-eic-clear-override], [data-eic-switch-alt], [data-eic-refresh-registry], [data-eic-prepare-mmff94], [data-eic-link-models], [data-eic-dismiss-banner], [data-eic-run-now]'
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
    } else if (target.dataset.eicRefreshRegistry) {
      handlers.onRefreshRegistry?.(target.dataset.eicRefreshRegistry);
    } else if (target.dataset.eicPrepareMmff94) {
      handlers.onPrepareKiteMmff94?.();
    } else if (target.dataset.eicLinkModels) {
      handlers.onLinkKiteModels?.();
    } else if (target.dataset.eicDismissBanner) {
      handlers.onDismissBanner?.();
    } else if (target.dataset.eicRunNow) {
      handlers.onRunNow?.(target.dataset.eicRunNow);
    }
  };
  container.addEventListener('click', onClick);
  return () => container.removeEventListener('click', onClick);
}
