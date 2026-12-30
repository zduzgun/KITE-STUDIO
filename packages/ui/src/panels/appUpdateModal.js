// SPDX-License-Identifier: Apache-2.0
// Pure-DOM GitHub Releases update chip & SHA-256-verified installer modal.

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatSize(bytes) {
  const n = Number(bytes || 0);
  if (!Number.isFinite(n) || n <= 0) return '—';
  if (n >= 1024 * 1024 * 1024) return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GiB`;
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MiB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KiB`;
  return `${n} B`;
}

function formatPublishedDate(iso) {
  const raw = String(iso || '').trim();
  if (!raw) return '';
  const m = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : raw;
}

function shortSha(hex, len = 16) {
  const s = String(hex || '').trim();
  if (!s) return 'Not published in SHA256SUMS.txt';
  return s.length > len ? `${s.slice(0, len)}...` : s;
}

export function renderAppUpdateTopbarChipHtml({ desktopOnly = '', currentVersion = '1.0.0-alpha.4' } = {}) {
  const ver = String(currentVersion || '1.0.0-alpha.4').replace(/^v/i, '');
  return `<button id="btn-app-update" data-testid="topbar-app-update-btn" class="kite-update-chip"${desktopOnly} type="button" title="Check for KITE Studio updates on GitHub Releases">v${escapeHtml(ver)}</button>`;
}

export function renderAppUpdateModalHtml({ desktopOnly = '' } = {}) {
  return `
      <div id="app-update-modal" class="kite-modal-backdrop"${desktopOnly} style="display:none" role="dialog" aria-modal="true" aria-labelledby="app-update-modal-title">
        <div class="kite-modal-dialog kite-update-modal-dialog">
          <div class="kite-modal-header">
            <div class="kite-modal-title-wrap">
              <h2 id="app-update-modal-title" class="kite-modal-title">KITE Studio Updates</h2>
              <span class="kite-badge" id="app-update-status-badge">Not Checked</span>
            </div>
            <button id="btn-close-app-update-modal" class="kite-btn sm" type="button" aria-label="Close Updates Dialog">Close</button>
          </div>

          <div class="kite-modal-body">
            <section class="kite-card">
              <div class="kite-card-header">
                <span class="kite-card-title">Release Status</span>
                <button id="btn-app-update-recheck" class="kite-btn sm soft" type="button">Check Again</button>
              </div>
              <div class="kite-kv-grid">
                <span class="kite-kv-k">installed version</span>
                <span class="kite-kv-v mono" id="app-update-current-ver">v1.0.0-alpha.4</span>
                <span class="kite-kv-k">latest GitHub release</span>
                <span class="kite-kv-v mono" id="app-update-latest-ver">—</span>
                <span class="kite-kv-k">target platform</span>
                <span class="kite-kv-v mono" id="app-update-platform">—</span>
                <span class="kite-kv-k">published</span>
                <span class="kite-kv-v mono" id="app-update-published">—</span>
              </div>
              <div id="app-update-summary-callout" class="kite-callout" style="margin-top:8px;">
                Checks official <code>zduzgun/KITE-STUDIO</code> GitHub Releases directly over HTTPS with zero telemetry.
              </div>
              <div class="kite-update-prefs-row" style="margin-top:8px;">
                <label class="kite-check-inline" for="app-update-auto-check">
                  <input id="app-update-auto-check" type="checkbox" checked />
                  <span id="app-update-auto-check-label">Check for updates on launch</span>
                </label>
                <span id="app-update-skipped-hint" class="kite-muted" style="font-size:11px;display:none;"></span>
              </div>
            </section>

            <section class="kite-card" id="app-update-notes-card" style="display:none;">
              <div class="kite-card-header">
                <span class="kite-card-title" id="app-update-release-title">Release Notes</span>
              </div>
              <pre id="app-update-release-notes" class="kite-update-notes"></pre>
            </section>

            <section class="kite-card" id="app-update-download-card">
              <div class="kite-card-header">
                <span class="kite-card-title">Verified Installer Download</span>
                <span class="kite-badge" id="app-update-sha-badge">SHA-256 Ready</span>
              </div>
              <div class="kite-field" style="margin-bottom:8px;">
                <label for="app-update-asset-select">Installer package for this OS</label>
                <select id="app-update-asset-select" class="kite-select-sm" disabled>
                  <option value="">Check for updates to load release packages...</option>
                </select>
              </div>
              <div class="kite-kv-grid" style="margin-bottom:8px;">
                <span class="kite-kv-k">package size</span>
                <span class="kite-kv-v mono" id="app-update-asset-size">—</span>
                <span class="kite-kv-k">expected SHA-256</span>
                <span class="kite-kv-v mono" id="app-update-asset-sha">—</span>
              </div>
              <div class="kite-action-row">
                <button id="btn-app-update-download" class="kite-btn primary sm" type="button" disabled>Download &amp; Verify</button>
                <button id="btn-app-update-open" class="kite-btn sm ok" type="button" style="display:none;">Open Installer</button>
                <button id="btn-app-update-reveal" class="kite-btn sm" type="button" style="display:none;">Reveal Folder</button>
                <button id="btn-app-update-github" class="kite-btn sm" type="button">View on GitHub</button>
              </div>
              <div id="app-update-download-status" class="kite-callout" style="margin-top:8px;display:none;"></div>
            </section>
          </div>

          <div id="app-update-startup-footer" class="kite-update-startup-footer" style="display:none;">
            <span class="kite-update-startup-hint" id="app-update-startup-hint">A newer release is available. Choose <strong>Update Now</strong>, <strong>Skip This Version</strong>, or <strong>Later</strong> to continue.</span>
            <div class="kite-update-startup-actions">
              <button id="btn-app-update-skip" class="kite-btn sm" type="button">Skip This Version</button>
              <button id="btn-app-update-later" class="kite-btn" type="button">Later</button>
              <button id="btn-app-update-now" class="kite-btn primary" type="button">Update Now</button>
            </div>
          </div>
        </div>
      </div>`;
}

export function bindAppUpdateModal({
  mount,
  transportKind,
  storage = globalThis.localStorage,
  onCheckAppUpdate,
  onDownloadAppUpdate,
  onOpenDownloadedUpdate,
  onOpenOutputFolder,
  onOpenExternalUrl,
}) {
  const AUTO_CHECK_KEY = 'kite.update.autoCheck';
  const SKIPPED_VER_KEY = 'kite.update.skippedVersion';

  const chipBtn = mount.querySelector('#btn-app-update');
  const modal = mount.querySelector('#app-update-modal');
  const closeBtn = mount.querySelector('#btn-close-app-update-modal');
  const recheckBtn = mount.querySelector('#btn-app-update-recheck');
  const statusBadge = mount.querySelector('#app-update-status-badge');
  const currentVerEl = mount.querySelector('#app-update-current-ver');
  const latestVerEl = mount.querySelector('#app-update-latest-ver');
  const platformEl = mount.querySelector('#app-update-platform');
  const publishedEl = mount.querySelector('#app-update-published');
  const summaryCallout = mount.querySelector('#app-update-summary-callout');
  const autoCheckCb = mount.querySelector('#app-update-auto-check');
  const autoCheckLabel = mount.querySelector('#app-update-auto-check-label');
  const skippedHintEl = mount.querySelector('#app-update-skipped-hint');
  const notesCard = mount.querySelector('#app-update-notes-card');
  const releaseTitleEl = mount.querySelector('#app-update-release-title');
  const releaseNotesEl = mount.querySelector('#app-update-release-notes');
  const shaBadge = mount.querySelector('#app-update-sha-badge');
  const assetSelect = mount.querySelector('#app-update-asset-select');
  const assetSizeEl = mount.querySelector('#app-update-asset-size');
  const assetShaEl = mount.querySelector('#app-update-asset-sha');
  const downloadBtn = mount.querySelector('#btn-app-update-download');
  const openBtn = mount.querySelector('#btn-app-update-open');
  const revealBtn = mount.querySelector('#btn-app-update-reveal');
  const githubBtn = mount.querySelector('#btn-app-update-github');
  const downloadStatusEl = mount.querySelector('#app-update-download-status');
  const startupFooter = mount.querySelector('#app-update-startup-footer');
  const startupHintEl = mount.querySelector('#app-update-startup-hint');
  const skipBtn = mount.querySelector('#btn-app-update-skip');
  const laterBtn = mount.querySelector('#btn-app-update-later');
  const updateNowBtn = mount.querySelector('#btn-app-update-now');

  const DEFAULT_RELEASES_URL = 'https://github.com/zduzgun/KITE-STUDIO/releases';
  const isDesktop = transportKind === 'tauri-ipc';

  function readAutoCheckPref() {
    try {
      const v = storage?.getItem?.(AUTO_CHECK_KEY);
      if (v === '0' || v === 'false') return false;
      return true;
    } catch {
      return true;
    }
  }

  function writeAutoCheckPref(val) {
    try {
      storage?.setItem?.(AUTO_CHECK_KEY, val ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }

  function readSkippedVersion() {
    try {
      return String(storage?.getItem?.(SKIPPED_VER_KEY) || '').trim();
    } catch {
      return '';
    }
  }

  function writeSkippedVersion(ver) {
    try {
      if (ver) storage?.setItem?.(SKIPPED_VER_KEY, String(ver).trim());
      else storage?.removeItem?.(SKIPPED_VER_KEY);
    } catch {
      // ignore storage errors
    }
  }

  let currentVersion = '1.0.0-alpha.4';
  let latestReport = null;
  let lastDownload = null;
  let checking = false;
  let downloading = false;
  let modalOpen = false;
  let startupPromptActive = false;
  let lastStartupPromptShown = false;
  let selectedAssetName = '';
  let lastError = null;
  let autoCheckEnabled = readAutoCheckPref();
  let skippedVersion = readSkippedVersion();
  let offlineEnforced = false;
  let offlineSource = 'none';

  function getSelectedAsset() {
    const assets = Array.isArray(latestReport?.platform_assets) ? latestReport.platform_assets : [];
    if (!assets.length) return null;
    return assets.find((a) => a.name === selectedAssetName) || assets[0] || null;
  }

  function renderChip() {
    if (!chipBtn) return;
    const cleanCur = String(currentVersion || '1.0.0-alpha.4').replace(/^v/i, '');
    if (latestReport?.update_available && latestReport.latest_version) {
      chipBtn.textContent = `↑ v${latestReport.latest_version}`;
      chipBtn.classList.add('has-update');
      chipBtn.title = `Update available: KITE Studio v${latestReport.latest_version} (installed v${cleanCur}) — click to view release notes & download verified installer`;
    } else {
      chipBtn.textContent = `v${cleanCur}`;
      chipBtn.classList.remove('has-update');
      chipBtn.title = latestReport
        ? `KITE Studio v${cleanCur} is up to date — click to check again`
        : `KITE Studio v${cleanCur} — click to check for updates on GitHub Releases`;
    }
  }

  function renderAssetMeta() {
    const asset = getSelectedAsset();
    if (!asset) {
      if (assetSizeEl) assetSizeEl.textContent = '—';
      if (assetShaEl) {
        assetShaEl.textContent = '—';
        assetShaEl.title = '';
      }
      if (shaBadge) {
        shaBadge.textContent = latestReport ? 'No OS Asset' : 'SHA-256 Ready';
        shaBadge.className = 'kite-badge';
      }
      if (downloadBtn) {
        downloadBtn.disabled = true;
        downloadBtn.textContent = 'Download & Verify';
      }
      return;
    }

    if (assetSizeEl) assetSizeEl.textContent = formatSize(asset.size_bytes);
    if (assetShaEl) {
      assetShaEl.textContent = shortSha(asset.sha256, 20);
      assetShaEl.title = asset.sha256 ? String(asset.sha256) : '';
    }
    const hasSha256 = Boolean(asset.sha256 && /^[a-f0-9]{64}$/i.test(String(asset.sha256).trim()));
    if (shaBadge) {
      if (hasSha256) {
        shaBadge.textContent = 'SHA-256 Verified Source';
        shaBadge.className = 'kite-badge ok';
      } else {
        shaBadge.textContent = 'Missing SHA256SUMS — Direct Download Blocked';
        shaBadge.className = 'kite-badge warn';
      }
    }
    if (downloadBtn) {
      downloadBtn.disabled = !isDesktop || downloading || checking || !hasSha256;
      downloadBtn.textContent = downloading
        ? 'Downloading & Verifying...'
        : !hasSha256
          ? 'SHA-256 Unavailable (Use GitHub)'
          : lastDownload?.asset_name === asset.name && lastDownload?.sha256_verified === true
            ? 'Re-download & Verify'
            : 'Download & Verify';
    }
  }

  function renderModal() {
    renderChip();
    const cleanCur = String(currentVersion || '1.0.0-alpha.4').replace(/^v/i, '');
    if (currentVerEl) currentVerEl.textContent = `v${cleanCur}`;
    if (recheckBtn) recheckBtn.disabled = checking || downloading || !isDesktop || offlineEnforced;
    if (autoCheckCb) {
      autoCheckCb.checked = !offlineEnforced && autoCheckEnabled;
      autoCheckCb.disabled = offlineEnforced;
    }
    if (autoCheckLabel) {
      autoCheckLabel.textContent = offlineEnforced
        ? `Check for updates on launch (Disabled by administrator: ${offlineSource})`
        : 'Check for updates on launch';
    }
    if (skippedHintEl) {
      if (skippedVersion && !offlineEnforced) {
        skippedHintEl.style.display = '';
        skippedHintEl.textContent = `Skipped startup prompt for v${skippedVersion}`;
      } else {
        skippedHintEl.style.display = 'none';
        skippedHintEl.textContent = '';
      }
    }
    if (modal?.classList) {
      modal.classList.toggle('is-startup-prompt', startupPromptActive);
    }
    if (closeBtn) {
      closeBtn.style.display = startupPromptActive ? 'none' : '';
    }
    if (startupFooter) {
      startupFooter.style.display = startupPromptActive ? 'flex' : 'none';
    }
    const hasVerifiedDownload = Boolean(
      lastDownload?.saved_path && lastDownload?.sha256_verified === true && lastDownload?.sha256_actual
    );
    if (skipBtn) {
      skipBtn.disabled = downloading || !latestReport?.latest_version;
      skipBtn.style.display = hasVerifiedDownload ? 'none' : '';
    }
    if (laterBtn) {
      laterBtn.disabled = downloading;
      laterBtn.textContent = hasVerifiedDownload ? 'Continue to App' : 'Later';
    }
    if (updateNowBtn) {
      const selAsset = getSelectedAsset();
      const hasVerifiableAsset = Boolean(
        selAsset?.sha256 && /^[a-f0-9]{64}$/i.test(String(selAsset.sha256).trim())
      );
      updateNowBtn.disabled = downloading || checking || (!isDesktop && !latestReport?.release_url);
      if (downloading) {
        updateNowBtn.textContent = 'Downloading & Verifying...';
      } else if (hasVerifiedDownload) {
        updateNowBtn.textContent = 'Open Installer';
      } else if (hasVerifiableAsset && isDesktop) {
        updateNowBtn.textContent = 'Update Now';
      } else {
        updateNowBtn.textContent = 'Open Release Page';
      }
    }
    if (startupHintEl && latestReport?.latest_version) {
      startupHintEl.textContent = hasVerifiedDownload
        ? `KITE Studio v${latestReport.latest_version} installer SHA-256 verified. Click Open Verified Installer to upgrade, or Continue to App.`
        : `KITE Studio v${latestReport.latest_version} is available (installed v${cleanCur}). Choose Update Now or Later to continue.`;
    }

    if (offlineEnforced && !checking && !latestReport) {
      if (statusBadge) {
        statusBadge.textContent = 'Offline Mode';
        statusBadge.className = 'kite-badge warn';
      }
      if (summaryCallout) {
        summaryCallout.className = 'kite-callout warn';
        summaryCallout.textContent = `Disabled by administrator (${offlineSource}). Update checks and downloads are blocked while offline mode is active.`;
      }
    } else if (checking) {
      if (statusBadge) {
        statusBadge.textContent = 'Checking...';
        statusBadge.className = 'kite-badge accent';
      }
      if (summaryCallout) {
        summaryCallout.className = 'kite-callout';
        summaryCallout.textContent = 'Contacting GitHub Releases (zduzgun/KITE-STUDIO)...';
      }
    } else if (lastError && !latestReport) {
      if (statusBadge) {
        statusBadge.textContent = 'Check Failed';
        statusBadge.className = 'kite-badge warn';
      }
      if (summaryCallout) {
        summaryCallout.className = 'kite-callout warn';
        summaryCallout.textContent = `Unable to reach GitHub Releases: ${lastError}. You can still open the release page manually.`;
      }
    } else if (latestReport) {
      if (latestVerEl) {
        latestVerEl.textContent = latestReport.latest_tag || `v${latestReport.latest_version}`;
      }
      if (platformEl) platformEl.textContent = latestReport.platform_key || '—';
      if (publishedEl) {
        publishedEl.textContent = formatPublishedDate(latestReport.published_at) || '—';
      }
      if (latestReport.update_available) {
        if (statusBadge) {
          statusBadge.textContent = `Update Available (v${latestReport.latest_version})`;
          statusBadge.className = 'kite-badge accent';
        }
        if (summaryCallout) {
          summaryCallout.className = 'kite-callout accent';
          summaryCallout.textContent = `KITE Studio v${latestReport.latest_version} is available! Download the verified installer below, then open it to upgrade cleanly.`;
        }
      } else {
        if (statusBadge) {
          statusBadge.textContent = 'Up to Date';
          statusBadge.className = 'kite-badge ok';
        }
        if (summaryCallout) {
          summaryCallout.className = 'kite-callout ok';
          summaryCallout.textContent = `You are running the latest KITE Studio release (v${cleanCur}).`;
        }
      }

      const notes = String(latestReport.release_notes || '').trim();
      if (notesCard && releaseNotesEl) {
        if (notes) {
          notesCard.style.display = '';
          if (releaseTitleEl) {
            releaseTitleEl.textContent = latestReport.release_name || `Release ${latestReport.latest_tag}`;
          }
          releaseNotesEl.textContent = notes;
        } else {
          notesCard.style.display = 'none';
          releaseNotesEl.textContent = '';
        }
      }

      const assets = Array.isArray(latestReport.platform_assets) ? latestReport.platform_assets : [];
      if (assetSelect) {
        if (assets.length > 0) {
          if (!assets.some((a) => a.name === selectedAssetName)) {
            selectedAssetName = latestReport.recommended_asset?.name || assets[0].name;
          }
          assetSelect.disabled = downloading;
          assetSelect.innerHTML = assets
            .map((a) => {
              const recTag = a.recommended ? ' (Recommended)' : '';
              const sel = a.name === selectedAssetName ? ' selected' : '';
              return `<option value="${escapeHtml(a.name)}"${sel}>${escapeHtml(a.label)}${recTag} — ${escapeHtml(a.name)}</option>`;
            })
            .join('');
        } else {
          selectedAssetName = '';
          assetSelect.disabled = true;
          assetSelect.innerHTML = '<option value="">No prebuilt installer for this OS in this release — use View on GitHub</option>';
        }
      }
    } else {
      if (latestVerEl) latestVerEl.textContent = '—';
      if (platformEl) platformEl.textContent = '—';
      if (publishedEl) publishedEl.textContent = '—';
      if (notesCard) notesCard.style.display = 'none';
    }

    renderAssetMeta();

    const hasDownload = Boolean(lastDownload?.saved_path && lastDownload?.sha256_verified === true);
    if (openBtn) {
      openBtn.style.display = hasDownload ? '' : 'none';
      openBtn.disabled = downloading || !hasDownload;
    }
    if (revealBtn) {
      revealBtn.style.display = hasDownload ? '' : 'none';
      revealBtn.disabled = downloading;
    }
    if (downloadStatusEl) {
      if (downloading) {
        downloadStatusEl.style.display = '';
        downloadStatusEl.className = 'kite-callout';
        downloadStatusEl.textContent = 'Downloading installer over HTTPS and verifying SHA-256 digest...';
      } else if (lastError && latestReport) {
        downloadStatusEl.style.display = '';
        downloadStatusEl.className = 'kite-callout warn';
        downloadStatusEl.textContent = lastError;
      } else if (hasDownload) {
        downloadStatusEl.style.display = '';
        downloadStatusEl.className = 'kite-callout ok';
        const shaNote = `SHA-256 verified (${shortSha(lastDownload.sha256_actual, 16)})`;
        downloadStatusEl.textContent = `Saved ${lastDownload.asset_name} (${formatSize(lastDownload.bytes_written)}) · ${shaNote} · ${lastDownload.saved_path}`;
      } else {
        downloadStatusEl.style.display = 'none';
      }
    }
  }

  async function checkNow({ silent = false, promptOnUpdate = false } = {}) {
    lastStartupPromptShown = false;
    if (!isDesktop || typeof onCheckAppUpdate !== 'function') return null;
    if (offlineEnforced) {
      if (!silent) {
        lastError = `Disabled by administrator (${offlineSource}).`;
        renderModal();
      }
      return null;
    }
    if (silent && promptOnUpdate && !autoCheckEnabled) {
      return null;
    }
    if (checking) return latestReport;
    checking = true;
    lastError = null;
    if (!silent) renderModal();
    try {
      const report = await onCheckAppUpdate();
      if (report && typeof report === 'object') {
        latestReport = report;
        if (report.current_version) {
          currentVersion = String(report.current_version).replace(/^v/i, '');
        }
        selectedAssetName =
          report.recommended_asset?.name ||
          (Array.isArray(report.platform_assets) && report.platform_assets[0]?.name) ||
          '';
      }
      return latestReport;
    } catch (err) {
      if (!silent) {
        lastError = err?.message || String(err);
      }
      return null;
    } finally {
      checking = false;
      const latestVerClean = String(latestReport?.latest_version || '').replace(/^v/i, '');
      const isSkipped = Boolean(latestVerClean && skippedVersion && latestVerClean === skippedVersion);
      if (promptOnUpdate && latestReport?.update_available && !isSkipped) {
        lastStartupPromptShown = true;
        openModal({ autoCheck: false, startupPrompt: true });
      } else {
        renderModal();
      }
    }
  }

  async function downloadSelected() {
    const asset = getSelectedAsset();
    if (!asset || !latestReport || typeof onDownloadAppUpdate !== 'function' || downloading) {
      return null;
    }
    const sha = String(asset.sha256 || '').trim().toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(sha)) {
      lastError =
        'Official SHA-256 checksum is missing for this asset in SHA256SUMS.txt. Direct download is blocked; please download from the official GitHub Releases page.';
      lastDownload = null;
      renderModal();
      return null;
    }
    downloading = true;
    lastError = null;
    renderModal();
    try {
      const res = await onDownloadAppUpdate({
        version: latestReport.latest_version,
        asset_name: asset.name,
        download_url: asset.download_url,
        expected_sha256: sha,
        expected_size_bytes: asset.size_bytes || null,
      });
      if (!res?.saved_path || res.sha256_verified !== true) {
        lastError =
          'Downloaded installer could not be SHA-256 verified and will not be opened. Please download from the official GitHub Releases page.';
        lastDownload = null;
        return null;
      }
      lastDownload = res;
      return lastDownload;
    } catch (err) {
      lastError = err?.message || String(err);
      lastDownload = null;
      return null;
    } finally {
      downloading = false;
      renderModal();
    }
  }

  function openModal({ autoCheck = true, startupPrompt = false } = {}) {
    if (!modal) return;
    modalOpen = true;
    startupPromptActive = Boolean(startupPrompt);
    modal.style.display = 'flex';
    renderModal();
    if (autoCheck && !latestReport && !checking && isDesktop) {
      checkNow({ silent: false });
    }
  }

  function closeModal({ force = false } = {}) {
    if (!modal) return;
    if (startupPromptActive && !force) return;
    modalOpen = false;
    startupPromptActive = false;
    modal.style.display = 'none';
    renderModal();
  }

  chipBtn?.addEventListener('click', () => openModal({ autoCheck: true, startupPrompt: false }));
  closeBtn?.addEventListener('click', () => closeModal());
  laterBtn?.addEventListener('click', () => {
    if (downloading) return;
    closeModal({ force: true });
  });
  skipBtn?.addEventListener('click', () => {
    if (downloading) return;
    const ver = String(latestReport?.latest_version || '').replace(/^v/i, '');
    if (ver) {
      skippedVersion = ver;
      writeSkippedVersion(ver);
    }
    closeModal({ force: true });
  });
  autoCheckCb?.addEventListener('change', () => {
    if (offlineEnforced) return;
    autoCheckEnabled = Boolean(autoCheckCb.checked);
    writeAutoCheckPref(autoCheckEnabled);
    renderModal();
  });
  updateNowBtn?.addEventListener('click', async () => {
    if (downloading || checking) return;
    if (
      lastDownload?.saved_path &&
      lastDownload?.sha256_verified === true &&
      typeof onOpenDownloadedUpdate === 'function'
    ) {
      try {
        await onOpenDownloadedUpdate(lastDownload.saved_path, lastDownload.sha256_actual || null);
      } catch (err) {
        lastError = err?.message || String(err);
        renderModal();
      }
      return;
    }
    const selAsset = getSelectedAsset();
    if (selAsset?.sha256 && /^[a-f0-9]{64}$/i.test(String(selAsset.sha256).trim()) && isDesktop) {
      await downloadSelected();
      return;
    }
    const href = latestReport?.release_url || DEFAULT_RELEASES_URL;
    onOpenExternalUrl?.(href);
  });
  modal?.addEventListener('click', (ev) => {
    if (ev.target === modal && !startupPromptActive) closeModal();
  });
  recheckBtn?.addEventListener('click', () => {
    lastDownload = null;
    checkNow({ silent: false });
  });
  assetSelect?.addEventListener('change', () => {
    selectedAssetName = String(assetSelect.value || '');
    renderAssetMeta();
  });
  downloadBtn?.addEventListener('click', () => {
    downloadSelected();
  });
  openBtn?.addEventListener('click', async () => {
    if (
      !lastDownload?.saved_path ||
      lastDownload?.sha256_verified !== true ||
      typeof onOpenDownloadedUpdate !== 'function'
    ) {
      return;
    }
    try {
      await onOpenDownloadedUpdate(lastDownload.saved_path, lastDownload.sha256_actual || null);
    } catch (err) {
      lastError = err?.message || String(err);
      renderModal();
    }
  });
  revealBtn?.addEventListener('click', async () => {
    if (!lastDownload?.folder_path || typeof onOpenOutputFolder !== 'function') return;
    try {
      await onOpenOutputFolder(lastDownload.folder_path);
    } catch (err) {
      lastError = err?.message || String(err);
      renderModal();
    }
  });
  githubBtn?.addEventListener('click', () => {
    const href = latestReport?.release_url || DEFAULT_RELEASES_URL;
    onOpenExternalUrl?.(href);
  });

  const onKeyDown = (ev) => {
    if (ev.key === 'Escape' && modalOpen && !startupPromptActive) {
      closeModal();
    }
  };
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('keydown', onKeyDown);
  }

  renderModal();

  return {
    setCurrentVersion(ver) {
      const cleaned = String(ver || '').trim().replace(/^v/i, '');
      if (!cleaned) return;
      currentVersion = cleaned;
      renderModal();
    },
    setUpdateReport(report) {
      latestReport = report || null;
      lastError = null;
      if (report?.current_version) {
        currentVersion = String(report.current_version).replace(/^v/i, '');
      }
      if (report) {
        selectedAssetName =
          report.recommended_asset?.name ||
          (Array.isArray(report.platform_assets) && report.platform_assets[0]?.name) ||
          '';
      }
      renderModal();
    },
    setOfflinePolicyStatus(status) {
      offlineEnforced = Boolean(status?.offline_enforced);
      offlineSource = String(status?.source || 'none');
      renderModal();
    },
    openModal,
    closeModal,
    checkNow,
    getState() {
      return {
        currentVersion,
        modalOpen,
        startupPromptActive,
        lastStartupPromptShown,
        checking,
        downloading,
        autoCheckEnabled,
        skippedVersion,
        offlineEnforced,
        updateAvailable: Boolean(latestReport?.update_available),
        latestReport,
        lastDownload,
        lastError,
      };
    },
    dispose() {
      if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
        document.removeEventListener('keydown', onKeyDown);
      }
    },
  };
}
