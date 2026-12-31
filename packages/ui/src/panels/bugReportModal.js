// SPDX-License-Identifier: Apache-2.0
// IP-safe Bug Reporter modal, topbar/welcome entry points, and structured error-code extractor.

const GITHUB_NEW_ISSUE_BASE = 'https://github.com/zduzgun/KITE-STUDIO/issues/new';

const ALLOWED_ERROR_CODES = new Set([
  'INVALID_COMPLEX_ID',
  'COMPLEX_NOT_FOUND',
  'NO_LIGAND_ATOMS',
  'INVALID_GRID_BOX',
  'INVALID_DOCKING_CONFIG',
  'NO_SEARCH_ENGINES_SELECTED',
  'UNAVAILABLE_KITE_BINARY',
  'EXTERNAL_BINARY_FAILED',
  'UNSUPPORTED_COMPUTE_DEVICE',
  'INVALID_LIGAND_COORDS',
  'IO_ERROR',
  'PARSE_ERROR',
  'INTERNAL_ERROR',
  'UNSUPPORTED_FORMAT',
  'EMPTY_LIGAND_LIBRARY',
  'LIGAND_NOT_FOUND',
  'BATCH_NOT_FOUND',
  'BATCH_CANCELLED',
  'INVALID_MEASUREMENT',
  'INVALID_SUPERPOSE',
  'MD_SESSION_NOT_FOUND',
  'INVALID_MD_INPUT',
  'REQUIRES_LIVE_WINDOW',
  'ACCESS_DENIED',
  'SESSION_LOST',
  'REVISION_CONFLICT',
  'INVALID_PROJECT_ARCHIVE',
  'PROJECT_INTEGRITY_FAILED',
  'APPROVAL_REQUIRED',
  'APPROVAL_DENIED',
  'APPROVAL_EXPIRED',
  'POLICY_DENIED',
  'CAMPAIGN_EMPTY_TARGET',
  'CAMPAIGN_APO_BLIND_UNCONFIRMED',
  'CAMPAIGN_UNRESOLVED_SET',
  'WORKING_DIR_ERROR',
  'STEREO_DEFINING_H_LOSS',
  'INVALID_DENSITY_INPUT',
  'DENSITY_MAP_NOT_FOUND',
  'ENGINE_INSTALL_FAILED',
  'ENGINE_INSTALL_CANCELLED',
  'ENGINE_CHECKSUM_MISMATCH',
  'ENGINE_UNSUPPORTED_PLATFORM',
  'UNEXPECTED_EXIT',
  'RENDER_DEVICE_LOST',
  'WEBGPU_INIT_FAILED',
  'VINA_PDBQT_PARSE',
  'NETWORK_TIMEOUT',
  'OFFLINE_BLOCKED',
  'UNCLASSIFIED',
]);

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function generateRandomKey(prefix = 'bug') {
  const bytes = new Uint8Array(12);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return `${prefix}_${hex}`;
}

/**
 * Extracts ONLY a closed-allowlist structured error code from an explicit code or a leading
 * `[CODE]` bracket token. NEVER returns arbitrary error banner text (which may contain SMILES
 * or local filenames).
 */
export function extractStructuredErrorCode(rawMessage = '', explicitCode = null) {
  const tryCode = (candidate) => {
    const clean = String(candidate || '').trim().toUpperCase();
    if (!clean) return null;
    return ALLOWED_ERROR_CODES.has(clean) ? clean : null;
  };
  if (explicitCode) {
    return tryCode(explicitCode) || 'UNCLASSIFIED';
  }
  const str = String(rawMessage || '').trim();
  if (!str) return null;
  const m = str.match(/^\[([A-Z0-9_]{3,64})\]/);
  if (m) {
    return tryCode(m[1]) || 'UNCLASSIFIED';
  }
  // Classify well-known unbracketed browser/GPU/network errors into closed allowlist codes
  // without ever transmitting any raw message text.
  if (/\b(?:webgpu\s+device\s+lost|webgl2?\s*context\s*lost|molstarviewer\s+failed\s+to\s+initialize\s+webgl2)\b/i.test(str)) {
    return 'RENDER_DEVICE_LOST';
  }
  if (/\b(?:webgpu\s+(?:renderer|init|adapter|device|is\s+unavailable)|navigator\.gpu)\b/i.test(str)) {
    return 'WEBGPU_INIT_FAILED';
  }
  if (/\b(?:load\s+failed|failed\s+to\s+fetch|networkerror|network\s+error|timed?\s*out)\b/i.test(str)) {
    return 'NETWORK_TIMEOUT';
  }
  return 'UNCLASSIFIED';
}

/**
 * Formats a compact single-line summary of the exact allowlisted diagnostics object so the user
 * immediately sees what will be transmitted without hiding it behind a pre-ticked checkbox.
 */
export function formatInlineDiagnosticsSummary(diag) {
  if (!diag || typeof diag !== 'object') {
    return 'Technical diagnostics unavailable';
  }
  const parts = [];
  if (diag.app_version) parts.push(`v${String(diag.app_version).replace(/^v/i, '')}`);
  const osArch = [diag.os, diag.arch].filter(Boolean).join(' ');
  if (osArch) parts.push(osArch);
  if (diag.renderer && diag.renderer !== 'unknown') parts.push(diag.renderer);
  if (diag.gpu_vendor && diag.gpu_vendor !== 'Unknown') parts.push(diag.gpu_vendor);
  if (diag.engine) parts.push(diag.engine);
  if (diag.error_code) parts.push(diag.error_code);
  if (Array.isArray(diag.installed_engines) && diag.installed_engines.length > 0) {
    parts.push(`${diag.installed_engines.length} installed engine(s)`);
  }
  return parts.join(' · ') || 'Minimal technical diagnostics';
}

/**
 * Builds a pre-filled public GitHub Issue URL containing ONLY sanitized allowlisted diagnostics
 * and the user-written description (NEVER raw error banner strings).
 */
export function buildPublicGithubIssueUrl({ description = '', diagnostics = null } = {}) {
  const codeTag = diagnostics?.error_code ? ` [${diagnostics.error_code}]` : '';
  const title = `Bug report${codeTag}: `;
  const lines = [
    '### What happened',
    String(description || '').trim() || '(Describe what you clicked and what you expected)',
    '',
    '### Steps to reproduce',
    '1. ',
    '2. ',
    '',
  ];
  if (diagnostics && typeof diagnostics === 'object') {
    lines.push('### Sanitized technical diagnostics (allowlist only)');
    lines.push('```json');
    lines.push(JSON.stringify(diagnostics, null, 2));
    lines.push('```');
  }
  const body = lines.join('\n').slice(0, 3200);
  const params = new URLSearchParams({
    title,
    body,
    labels: 'bug',
  });
  return `${GITHUB_NEW_ISSUE_BASE}?${params.toString()}`;
}

export function renderBugReportTopbarBtnHtml() {
  return `<button id="btn-topbar-bug-report" data-testid="topbar-bug-report-btn" class="kite-bug-topbar-btn" type="button" aria-label="Report a Bug" title="Report a bug or export IP-safe offline diagnostics">
    <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <rect x="4.5" y="5" width="7" height="7.5" rx="3.5"/>
      <path d="M6 5V3.7a2 2 0 0 1 4 0V5"/>
      <path d="M2 7.5h2.5M11.5 7.5H14M2.5 11l2-1M11.5 10l2 1M3 4.5l1.8 1.2M13 4.5l-1.8 1.2"/>
    </svg>
    <span class="kite-bug-topbar-label">Bug</span>
  </button>`;
}

export function renderBugReportWelcomeBtnHtml() {
  return `<button id="btn-welcome-report-bug" data-testid="welcome-report-bug-btn" class="kite-welcome-bug-btn kite-bug-pulse-once" type="button" title="Found an issue? Send a quick account-free report or save an offline diagnostics .zip">
    <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <rect x="4.5" y="5" width="7" height="7.5" rx="3.5"/>
      <path d="M6 5V3.7a2 2 0 0 1 4 0V5"/>
      <path d="M2 7.5h2.5M11.5 7.5H14M2.5 11l2-1M11.5 10l2 1"/>
    </svg>
    <span>Report a Bug</span>
  </button>`;
}

export function renderCrashRecoveryBannerHtml() {
  return `<div id="kite-crash-recovery-banner" class="kite-crash-banner" style="display:none;" role="status">
    <div class="kite-crash-banner-text">
      <strong>Previous session ended unexpectedly.</strong>
      <span id="kite-crash-banner-detail">You can send a quick IP-safe crash report or dismiss this notice.</span>
    </div>
    <div class="kite-crash-banner-actions">
      <button id="btn-crash-report-now" class="kite-btn sm primary" type="button">Report Crash</button>
      <button id="btn-crash-dismiss" class="kite-btn sm" type="button">Dismiss</button>
    </div>
  </div>`;
}

export function renderBugReportModalHtml({ desktopOnly = '', privateSendOnly = '' } = {}) {
  return `
      <div id="bug-report-modal" class="kite-modal-backdrop" style="display:none" role="dialog" aria-modal="true" aria-labelledby="bug-report-modal-title">
        <div class="kite-modal-dialog kite-bug-modal-dialog">
          <div class="kite-modal-header">
            <div class="kite-modal-title-wrap">
              <h2 id="bug-report-modal-title" class="kite-modal-title">Report a Problem</h2>
              <span class="kite-badge accent" id="bug-report-mode-badge">IP-Safe · No Account Needed</span>
            </div>
            <button id="btn-close-bug-report-modal" class="kite-btn sm" type="button" aria-label="Close Bug Report Dialog">Close</button>
          </div>

          <div class="kite-modal-body">
            <div id="bug-report-crash-notice" class="kite-callout accent" style="display:none;margin-bottom:8px;">
              Pre-tagged with <code>UNEXPECTED_EXIT</code> from the previous session. No molecular data was stored.
            </div>

            <div class="kite-field" style="margin-bottom:10px;">
              <label for="bug-report-description">What happened? <span class="kite-muted">(what you clicked &amp; what you expected)</span></label>
              <textarea id="bug-report-description" class="kite-textarea" rows="4" maxlength="4000" placeholder="Example: I clicked Run Docking on Tab 1 and the progress bar stalled at 10%..."></textarea>
              <div class="kite-bug-privacy-warn">
                <strong>Confidentiality reminder:</strong> Do not paste proprietary compound names, SMILES, sequences, or private file paths.
              </div>
            </div>

            <div class="kite-field" style="margin-bottom:10px;">
              <label for="bug-report-email">Contact email <span class="kite-muted">(optional — only if you want a follow-up)</span></label>
              <input id="bug-report-email" class="kite-input" type="email" maxlength="160" placeholder="researcher@institution.edu (optional)" />
            </div>

            <section class="kite-card kite-bug-diag-card" id="bug-report-diag-card">
              <div class="kite-bug-diag-strip">
                <div class="kite-bug-diag-summary-wrap">
                  <span class="kite-bug-diag-label" id="bug-report-diag-label">This report includes:</span>
                  <span class="kite-bug-diag-summary mono" id="bug-report-diag-summary">Loading allowlisted diagnostics...</span>
                </div>
                <div class="kite-bug-diag-actions">
                  <button id="btn-bug-diag-view" class="kite-btn sm soft" type="button">View Exact JSON</button>
                  <button id="btn-bug-diag-toggle" class="kite-btn sm" type="button">Remove</button>
                </div>
              </div>
              <div id="bug-report-diag-json-wrap" style="display:none;margin-top:8px;">
                <label class="kite-check-inline" style="margin-bottom:6px;">
                  <input id="bug-report-include-engines" type="checkbox" />
                  <span>Also include installed engine IDs (optional)</span>
                </label>
                <pre id="bug-report-diag-json" class="kite-bug-diag-pre"></pre>
                <p class="kite-hint" style="margin:6px 0 0;">
                  Strictly allowlisted fields only — zero PDB/SDF/SMILES data, zero paths, zero usernames, zero raw stdout/stderr logs.
                </p>
              </div>
            </section>

            <div id="bug-report-status-callout" class="kite-callout" style="display:none;margin-top:8px;"></div>

            <div class="kite-bug-actions-row">
              <button id="btn-bug-send-private" class="kite-btn primary"${privateSendOnly} type="button">Send Privately</button>
              <button id="btn-bug-save-zip" class="kite-btn soft"${desktopOnly} type="button">Save Offline .zip</button>
              <button id="btn-bug-reveal-zip" class="kite-btn sm ok" style="display:none;" type="button">Reveal Folder</button>
              <button id="btn-bug-copy-summary" class="kite-btn" type="button">Copy Summary</button>
            </div>

            <div class="kite-bug-github-row">
              <span class="kite-muted">Prefer public tracking?</span>
              <button id="btn-bug-open-github" class="kite-welcome-link-btn" type="button">Open Public GitHub Issue &rarr;</button>
              <span class="kite-bug-public-tag">Publicly visible</span>
            </div>
          </div>
        </div>
      </div>`;
}

export function bindBugReportModal({
  mount,
  transportKind,
  getContextSnapshot,
  onPreviewDiagnostics,
  onSubmitBugReport,
  onExportDiagnosticsZip,
  onOpenOutputFolder,
  onOpenExternalUrl,
  onCopyText,
} = {}) {
  const topbarBtn = mount.querySelector('#btn-topbar-bug-report');
  const welcomeBtn = mount.querySelector('#btn-welcome-report-bug');
  const crashBanner = mount.querySelector('#kite-crash-recovery-banner');
  const crashDetailEl = mount.querySelector('#kite-crash-banner-detail');
  const crashReportBtn = mount.querySelector('#btn-crash-report-now');
  const crashDismissBtn = mount.querySelector('#btn-crash-dismiss');

  const modal = mount.querySelector('#bug-report-modal');
  const closeBtn = mount.querySelector('#btn-close-bug-report-modal');
  const modeBadge = mount.querySelector('#bug-report-mode-badge');
  const crashNotice = mount.querySelector('#bug-report-crash-notice');
  const descInput = mount.querySelector('#bug-report-description');
  const emailInput = mount.querySelector('#bug-report-email');
  const diagLabel = mount.querySelector('#bug-report-diag-label');
  const diagSummaryEl = mount.querySelector('#bug-report-diag-summary');
  const diagViewBtn = mount.querySelector('#btn-bug-diag-view');
  const diagToggleBtn = mount.querySelector('#btn-bug-diag-toggle');
  const diagJsonWrap = mount.querySelector('#bug-report-diag-json-wrap');
  const includeEnginesCb = mount.querySelector('#bug-report-include-engines');
  const diagJsonPre = mount.querySelector('#bug-report-diag-json');
  const statusCallout = mount.querySelector('#bug-report-status-callout');
  const sendPrivateBtn = mount.querySelector('#btn-bug-send-private');
  const saveZipBtn = mount.querySelector('#btn-bug-save-zip');
  const revealZipBtn = mount.querySelector('#btn-bug-reveal-zip');
  const copySummaryBtn = mount.querySelector('#btn-bug-copy-summary');
  const githubBtn = mount.querySelector('#btn-bug-open-github');

  const isDesktop = transportKind === 'tauri-ipc';
  const supportsPrivateSend = isDesktop || transportKind === 'wasm-local';

  let modalOpen = false;
  let submitting = false;
  let exportingZip = false;
  let includeDiagnostics = true;
  let includeInstalledEngines = false;
  let showJsonPreview = false;
  let activeContext = {};
  let previewDiagnostics = null;
  let offlineStatus = {
    offline_enforced: false,
    source: 'none',
    feedback_endpoint_configured: false,
    feedback_endpoint_host: null,
    previous_crash_detected: false,
    previous_crash_version: null,
  };
  let lastSavedZipFolder = null;
  let lastReceiptId = null;
  let crashBannerVisible = false;
  let pendingIdempotencyKey = generateRandomKey('bug');

  function setStatus(msg, tone = '') {
    if (!statusCallout) return;
    if (!msg) {
      statusCallout.style.display = 'none';
      statusCallout.textContent = '';
      return;
    }
    statusCallout.style.display = '';
    statusCallout.className = tone ? `kite-callout ${tone}` : 'kite-callout';
    statusCallout.textContent = msg;
  }

  function renderDiagnosticsUi() {
    if (diagLabel) {
      diagLabel.textContent = includeDiagnostics
        ? 'This report includes:'
        : 'Technical diagnostics omitted:';
    }
    if (diagSummaryEl) {
      diagSummaryEl.textContent = includeDiagnostics
        ? formatInlineDiagnosticsSummary(previewDiagnostics)
        : 'Only your typed description will be sent.';
    }
    if (diagToggleBtn) {
      diagToggleBtn.textContent = includeDiagnostics ? 'Remove' : 'Restore';
    }
    if (diagViewBtn) {
      diagViewBtn.style.display = includeDiagnostics ? '' : 'none';
      diagViewBtn.textContent = showJsonPreview ? 'Hide JSON' : 'View Exact JSON';
    }
    if (diagJsonWrap) {
      diagJsonWrap.style.display = includeDiagnostics && showJsonPreview ? '' : 'none';
    }
    if (diagJsonPre) {
      diagJsonPre.textContent = previewDiagnostics
        ? JSON.stringify(previewDiagnostics, null, 2)
        : '{}';
    }
    if (includeEnginesCb) {
      includeEnginesCb.checked = includeInstalledEngines;
    }
  }

  function renderButtons() {
    const offline = Boolean(offlineStatus?.offline_enforced);
    const endpointReady = Boolean(offlineStatus?.feedback_endpoint_configured);
    const canSendPrivate =
      supportsPrivateSend && !offline && endpointReady && typeof onSubmitBugReport === 'function';

    if (modeBadge) {
      if (offline) {
        modeBadge.textContent = 'Offline Policy Active';
        modeBadge.className = 'kite-badge warn';
      } else if (endpointReady) {
        modeBadge.textContent = 'Private · No Account Needed';
        modeBadge.className = 'kite-badge accent';
      } else {
        modeBadge.textContent = 'IP-Safe Offline / GitHub';
        modeBadge.className = 'kite-badge';
      }
    }

    if (sendPrivateBtn) {
      sendPrivateBtn.disabled = submitting || exportingZip || !canSendPrivate;
      sendPrivateBtn.textContent = submitting ? 'Sending Privately...' : 'Send Privately';
      if (offline) {
        sendPrivateBtn.title = 'Disabled by KITE_OFFLINE / enterprise policy — use Save Offline .zip.';
      } else if (!endpointReady) {
        sendPrivateBtn.title =
          'Private feedback endpoint is not configured yet in this build — use Save Offline .zip or Open Public GitHub Issue.';
      } else {
        sendPrivateBtn.title = `Send directly over HTTPS to ${offlineStatus.feedback_endpoint_host || 'first-party feedback endpoint'}`;
      }
    }

    if (saveZipBtn) {
      saveZipBtn.disabled = !isDesktop || submitting || exportingZip;
      saveZipBtn.textContent = exportingZip ? 'Saving .zip...' : 'Save Offline .zip';
    }
    if (revealZipBtn) {
      revealZipBtn.style.display = lastSavedZipFolder ? '' : 'none';
    }
    if (githubBtn) {
      githubBtn.disabled = offline;
      githubBtn.title = offline
        ? 'External links are blocked while enterprise offline mode is active.'
        : 'Opens a public pre-filled GitHub Issue on zduzgun/KITE-STUDIO (contains only sanitized diagnostics)';
    }
  }

  async function refreshPreview() {
    const baseCtx = typeof getContextSnapshot === 'function' ? getContextSnapshot() || {} : {};
    const merged = {
      renderer: activeContext.renderer ?? baseCtx.renderer ?? 'unknown',
      gpu_vendor: activeContext.gpuVendor ?? activeContext.gpu_vendor ?? baseCtx.gpuVendor ?? 'Unknown',
      active_tab: activeContext.activeTab ?? activeContext.active_tab ?? baseCtx.activeTab ?? 'unknown',
      operation: activeContext.operation ?? baseCtx.operation ?? 'unknown',
      engine: activeContext.engine ?? baseCtx.engine ?? null,
      error_code:
        activeContext.errorCode ??
        activeContext.error_code ??
        baseCtx.errorCode ??
        baseCtx.error_code ??
        null,
      include_installed_engines: includeInstalledEngines,
    };

    if (typeof onPreviewDiagnostics === 'function') {
      try {
        previewDiagnostics = await onPreviewDiagnostics(merged);
      } catch {
        previewDiagnostics = {
          schema: 1,
          app_version: '1.0.0-beta.3',
          os: 'Other',
          os_major: 'unknown',
          arch: 'other',
          ...merged,
        };
      }
    } else {
      previewDiagnostics = {
        schema: 1,
        app_version: '1.0.0-beta.3',
        os: 'Other',
        os_major: 'unknown',
        arch: 'other',
        renderer: merged.renderer,
        gpu_vendor: merged.gpu_vendor,
        active_tab: merged.active_tab,
        operation: merged.operation,
        engine: merged.engine,
        error_code: merged.error_code,
      };
    }
    renderDiagnosticsUi();
  }

  async function openModal(ctx = {}) {
    if (!modal) return;
    activeContext = ctx && typeof ctx === 'object' ? { ...ctx } : {};
    if (activeContext.errorCode || activeContext.error_code) {
      activeContext.errorCode = extractStructuredErrorCode(
        '',
        activeContext.errorCode || activeContext.error_code
      );
    }
    includeDiagnostics = true;
    showJsonPreview = false;
    lastSavedZipFolder = null;
    lastReceiptId = null;
    pendingIdempotencyKey = generateRandomKey('bug');
    modalOpen = true;
    modal.style.display = 'flex';
    setStatus('');

    if (crashNotice) {
      crashNotice.style.display = activeContext.errorCode === 'UNEXPECTED_EXIT' ? '' : 'none';
    }
    renderButtons();
    await refreshPreview();
  }

  function closeModal() {
    if (!modal) return;
    modalOpen = false;
    modal.style.display = 'none';
  }

  function buildRequestPayload() {
    const baseCtx = typeof getContextSnapshot === 'function' ? getContextSnapshot() || {} : {};
    return {
      description: String(descInput?.value || '').trim(),
      contact_email: String(emailInput?.value || '').trim() || null,
      include_diagnostics: includeDiagnostics,
      include_installed_engines: includeInstalledEngines,
      renderer: activeContext.renderer ?? baseCtx.renderer ?? 'unknown',
      gpu_vendor: activeContext.gpuVendor ?? activeContext.gpu_vendor ?? baseCtx.gpuVendor ?? 'Unknown',
      active_tab: activeContext.activeTab ?? activeContext.active_tab ?? baseCtx.activeTab ?? 'unknown',
      operation: activeContext.operation ?? baseCtx.operation ?? 'unknown',
      engine: activeContext.engine ?? baseCtx.engine ?? null,
      error_code:
        activeContext.errorCode ??
        activeContext.error_code ??
        baseCtx.errorCode ??
        baseCtx.error_code ??
        null,
      idempotency_key: pendingIdempotencyKey,
    };
  }

  async function submitPrivate() {
    if (submitting || typeof onSubmitBugReport !== 'function') return;
    const req = buildRequestPayload();
    if (!req.description && !req.error_code) {
      setStatus('Please enter a short description of what happened before sending.', 'warn');
      return;
    }
    submitting = true;
    setStatus('Sending private bug report over HTTPS...');
    renderButtons();
    try {
      const res = await onSubmitBugReport(req);
      lastReceiptId = res?.receipt_id || 'KITE-SUBMITTED';
      setStatus(
        `Thank you! Report sent privately. Tracking receipt: ${lastReceiptId}`,
        'ok'
      );
      if (descInput) descInput.value = '';
      pendingIdempotencyKey = generateRandomKey('bug');
    } catch (err) {
      const fallbackHint = isDesktop
        ? 'You can save an offline .zip or copy the summary instead.'
        : 'You can copy the summary or open a public GitHub issue instead.';
      setStatus(
        `Could not send report online (${err?.message || String(err)}). ${fallbackHint}`,
        'warn'
      );
    } finally {
      submitting = false;
      renderButtons();
    }
  }

  async function saveOfflineZip() {
    if (exportingZip || typeof onExportDiagnosticsZip !== 'function') return;
    exportingZip = true;
    setStatus('Building reviewable offline diagnostics .zip...');
    renderButtons();
    try {
      const res = await onExportDiagnosticsZip(buildRequestPayload());
      lastSavedZipFolder = res?.folder_path || null;
      setStatus(
        `Saved reviewable offline diagnostics archive (${res?.bytes_written || 0} B): ${res?.saved_path || ''}`,
        'ok'
      );
    } catch (err) {
      setStatus(`Failed to save offline diagnostics .zip: ${err?.message || String(err)}`, 'warn');
    } finally {
      exportingZip = false;
      renderButtons();
    }
  }

  async function copySummary() {
    const desc = String(descInput?.value || '').trim() || '(No description entered)';
    const lines = [
      'KITE Studio Bug Report Summary',
      `Description: ${desc}`,
    ];
    if (includeDiagnostics && previewDiagnostics) {
      lines.push('', 'Sanitized Diagnostics (allowlist only):', JSON.stringify(previewDiagnostics, null, 2));
    }
    const text = lines.join('\n');
    try {
      if (typeof onCopyText === 'function') {
        await onCopyText(text);
      } else if (globalThis.navigator?.clipboard?.writeText) {
        await globalThis.navigator.clipboard.writeText(text);
      }
      setStatus('Copied sanitized bug report summary to clipboard.', 'ok');
    } catch {
      setStatus('Could not access clipboard automatically — copy directly from the JSON preview.', 'warn');
    }
  }

  topbarBtn?.addEventListener('click', () => openModal());
  welcomeBtn?.addEventListener('click', () => openModal({ activeTab: 'welcome' }));
  closeBtn?.addEventListener('click', closeModal);
  modal?.addEventListener('click', (ev) => {
    if (ev.target === modal) closeModal();
  });
  diagViewBtn?.addEventListener('click', () => {
    showJsonPreview = !showJsonPreview;
    renderDiagnosticsUi();
  });
  diagToggleBtn?.addEventListener('click', () => {
    includeDiagnostics = !includeDiagnostics;
    renderDiagnosticsUi();
  });
  includeEnginesCb?.addEventListener('change', () => {
    includeInstalledEngines = Boolean(includeEnginesCb.checked);
    refreshPreview();
  });
  sendPrivateBtn?.addEventListener('click', () => submitPrivate());
  saveZipBtn?.addEventListener('click', () => saveOfflineZip());
  revealZipBtn?.addEventListener('click', () => {
    if (lastSavedZipFolder) onOpenOutputFolder?.(lastSavedZipFolder);
  });
  copySummaryBtn?.addEventListener('click', () => copySummary());
  githubBtn?.addEventListener('click', () => {
    if (offlineStatus?.offline_enforced) return;
    const href = buildPublicGithubIssueUrl({
      description: String(descInput?.value || '').trim(),
      diagnostics: includeDiagnostics ? previewDiagnostics : null,
    });
    onOpenExternalUrl?.(href);
  });
  crashReportBtn?.addEventListener('click', () => {
    crashBannerVisible = false;
    if (crashBanner) crashBanner.style.display = 'none';
    openModal({
      errorCode: 'UNEXPECTED_EXIT',
      operation: 'startup',
      activeTab: 'welcome',
    });
  });
  crashDismissBtn?.addEventListener('click', () => {
    crashBannerVisible = false;
    if (crashBanner) crashBanner.style.display = 'none';
  });

  const onKeyDown = (ev) => {
    if (ev.key === 'Escape' && modalOpen) closeModal();
  };
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('keydown', onKeyDown);
  }

  renderButtons();

  return {
    openModal,
    closeModal,
    setOfflinePolicyStatus(status) {
      if (status && typeof status === 'object') {
        offlineStatus = { ...offlineStatus, ...status };
      }
      if (offlineStatus.previous_crash_detected && crashBanner) {
        crashBannerVisible = true;
        crashBanner.style.display = 'flex';
        if (crashDetailEl && offlineStatus.previous_crash_version) {
          crashDetailEl.textContent = `KITE Studio v${offlineStatus.previous_crash_version} closed unexpectedly last time. Send a quick IP-safe report or dismiss.`;
        }
      }
      renderButtons();
    },
    getState() {
      return {
        modalOpen,
        submitting,
        exportingZip,
        includeDiagnostics,
        includeInstalledEngines,
        showJsonPreview,
        previewDiagnostics,
        lastSavedZipFolder,
        lastReceiptId,
        crashBannerVisible,
        offlineStatus,
      };
    },
    dispose() {
      if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
        document.removeEventListener('keydown', onKeyDown);
      }
    },
  };
}
