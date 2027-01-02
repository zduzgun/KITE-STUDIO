// SPDX-License-Identifier: Apache-2.0
// Chimera-style delayed post-usage survey (Send / Later only, zero silent background retry,
// zero forced name/email, local-only usage counters).

const USAGE_STORAGE_KEY = 'kite.usage.v1';
const SURVEY_STORAGE_KEY = 'kite.survey.v1';
const DEFAULT_SITE_URL = 'https://kitestudio.duzgunlab.com';

const MIN_ACTIVE_DAYS = 3;
const MIN_COMPLETED_JOBS = 2;
const MIN_ACTIVE_MINUTES = 30;
const IDLE_CUTOFF_MS = 90_000;
const WELCOME_CARD_FALLBACK_DEFERRALS = 3;

const USAGE_CATEGORIES = [
  { id: 'academic', label: 'Academic Research', sub: 'University, institute, thesis' },
  { id: 'commercial', label: 'Commercial / Industry', sub: 'Biotech, pharma, CRO' },
  { id: 'both', label: 'Both Academic & Commercial', sub: 'Joint / translational work' },
  { id: 'education_personal', label: 'Education / Personal', sub: 'Teaching, coursework, learning' },
];

const WORKFLOW_OPTIONS = [
  { id: 'docking', label: 'Docking' },
  { id: 'analysis', label: '3D / 2D Analysis' },
  { id: 'studio', label: 'Studio Render' },
  { id: 'md', label: 'MD Analysis' },
  { id: 'affinity', label: 'Boltz-2 Affinity' },
];

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function generateIdempotencyKey() {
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
  return `surv_${hex}`;
}

function utcDateKey(epochMs) {
  const d = new Date(epochMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function safeReadJson(storage, key, fallback) {
  try {
    const raw = storage?.getItem?.(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function safeWriteJson(storage, key, value) {
  try {
    storage?.setItem?.(key, JSON.stringify(value));
  } catch {
    // Ignore private-browsing / storage quota failures gracefully
  }
}

/**
 * Pure local-only usage counter for post-usage survey eligibility.
 * Never transmits usage counters over the network.
 */
export function createLocalUsageTracker({
  storage = globalThis.localStorage,
  nowMs = () => Date.now(),
  isAutomatedSession = false,
} = {}) {
  let lastActiveMs = null;

  function loadUsage() {
    const raw = safeReadJson(storage, USAGE_STORAGE_KEY, {});
    return {
      activeDays: Array.isArray(raw.activeDays) ? raw.activeDays.filter((x) => typeof x === 'string') : [],
      activeSeconds: Number.isFinite(Number(raw.activeSeconds)) ? Math.max(0, Number(raw.activeSeconds)) : 0,
      completedJobs: Number.isFinite(Number(raw.completedJobs)) ? Math.max(0, Number(raw.completedJobs)) : 0,
    };
  }

  function saveUsage(u) {
    const trimmedDays = u.activeDays.slice(-90);
    safeWriteJson(storage, USAGE_STORAGE_KEY, {
      activeDays: trimmedDays,
      activeSeconds: Math.round(u.activeSeconds),
      completedJobs: Math.round(u.completedJobs),
    });
  }

  function loadSurvey() {
    const raw = safeReadJson(storage, SURVEY_STORAGE_KEY, {});
    return {
      submittedAt: typeof raw.submittedAt === 'number' ? raw.submittedAt : null,
      receiptId: typeof raw.receiptId === 'string' ? raw.receiptId : null,
      usageCategory: typeof raw.usageCategory === 'string' ? raw.usageCategory : null,
      updateDeferrals: Number.isFinite(Number(raw.updateDeferrals)) ? Math.max(0, Number(raw.updateDeferrals)) : 0,
      draft: raw.draft && typeof raw.draft === 'object' ? raw.draft : null,
    };
  }

  function saveSurvey(s) {
    safeWriteJson(storage, SURVEY_STORAGE_KEY, s);
  }

  function touchDay(u, ts) {
    const day = utcDateKey(ts);
    if (!u.activeDays.includes(day)) {
      u.activeDays.push(day);
    }
  }

  return {
    recordActivity(ts = nowMs()) {
      if (isAutomatedSession) return loadUsage();
      const u = loadUsage();
      touchDay(u, ts);
      if (lastActiveMs !== null && ts > lastActiveMs) {
        const deltaMs = ts - lastActiveMs;
        if (deltaMs <= IDLE_CUTOFF_MS) {
          u.activeSeconds += deltaMs / 1000;
        }
      }
      lastActiveMs = ts;
      saveUsage(u);
      return u;
    },
    recordCompletedJob(ts = nowMs()) {
      if (isAutomatedSession) return loadUsage();
      const u = loadUsage();
      touchDay(u, ts);
      u.completedJobs += 1;
      saveUsage(u);
      return u;
    },
    getUsageSnapshot() {
      const u = loadUsage();
      return {
        activeDaysCount: u.activeDays.length,
        activeMinutes: Math.floor(u.activeSeconds / 60),
        completedJobs: u.completedJobs,
      };
    },
    isEligible() {
      if (isAutomatedSession) return false;
      const survey = loadSurvey();
      if (survey.submittedAt) return false;
      const u = loadUsage();
      const activeMinutes = u.activeSeconds / 60;
      return (
        u.activeDays.length >= MIN_ACTIVE_DAYS &&
        (u.completedJobs >= MIN_COMPLETED_JOBS || activeMinutes >= MIN_ACTIVE_MINUTES)
      );
    },
    getSurveyState: loadSurvey,
    markSubmitted({ receiptId = null, usageCategory = null, ts = nowMs() } = {}) {
      const s = loadSurvey();
      s.submittedAt = ts;
      s.receiptId = receiptId;
      s.usageCategory = usageCategory;
      s.draft = null;
      saveSurvey(s);
      return s;
    },
    noteUpdateDeferral() {
      const s = loadSurvey();
      s.updateDeferrals += 1;
      saveSurvey(s);
      return s;
    },
    saveDraft(draft) {
      const s = loadSurvey();
      s.draft = draft
        ? {
            ...draft,
            savedAt: nowMs(),
          }
        : null;
      saveSurvey(s);
      return s;
    },
    clearDraft() {
      return this.saveDraft(null);
    },
  };
}

export function renderUsageSurveyWelcomeCardHtml() {
  return `<div id="kite-survey-welcome-card" class="kite-survey-welcome-card" style="display:none;">
    <div class="kite-survey-welcome-copy">
      <strong id="kite-survey-welcome-title">Quick 10-second KITE Studio usage survey</strong>
      <span id="kite-survey-welcome-sub">Help us show academic &amp; industry adoption to keep KITE Studio free and Apache-2.0.</span>
    </div>
    <div class="kite-survey-welcome-actions">
      <button id="btn-survey-welcome-open" class="kite-btn sm primary" type="button">Open Survey</button>
      <button id="btn-survey-welcome-discard" class="kite-btn sm" style="display:none;" type="button">Discard Draft</button>
    </div>
  </div>`;
}

export function renderUsageSurveyModalHtml({ desktopOnly = '' } = {}) {
  return `
      <div id="usage-survey-modal" class="kite-modal-backdrop"${desktopOnly} style="display:none" role="dialog" aria-modal="true" aria-labelledby="usage-survey-modal-title">
        <div class="kite-modal-dialog kite-survey-modal-dialog">
          <div class="kite-modal-header">
            <div class="kite-modal-title-wrap">
              <h2 id="usage-survey-modal-title" class="kite-modal-title">Help Keep KITE Studio Free &amp; Funded</h2>
              <span class="kite-badge accent">10 Seconds · One-Time</span>
            </div>
            <button id="btn-close-usage-survey-modal" class="kite-btn sm" type="button" aria-label="Remind me later">Later</button>
          </div>

          <div class="kite-modal-body">
            <p class="kite-survey-lead">
              Knowing how many academic and industry groups rely on KITE Studio helps sustain open-source development and grant support.
              <strong>Nothing is sent unless you click Send.</strong>
            </p>

            <div class="kite-field" style="margin-bottom:10px;">
              <label>How do you use KITE Studio? <span class="kite-req-dot">*</span></label>
              <div class="kite-survey-cat-grid" id="usage-survey-category-grid" role="radiogroup" aria-label="KITE Studio usage category">
                ${USAGE_CATEGORIES.map(
                  (c) => `
                  <button type="button" role="radio" aria-checked="false" class="kite-survey-cat-btn" data-survey-category="${escapeHtml(c.id)}">
                    <span class="kite-survey-cat-label">${escapeHtml(c.label)}</span>
                    <span class="kite-survey-cat-sub">${escapeHtml(c.sub)}</span>
                  </button>`
                ).join('')}
              </div>
            </div>

            <div class="kite-survey-two-col">
              <div class="kite-field">
                <label for="usage-survey-institution">Institution or company <span class="kite-muted">(optional)</span></label>
                <input id="usage-survey-institution" class="kite-input" type="text" maxlength="160" placeholder="University, institute, or company" />
              </div>
              <div class="kite-field">
                <label for="usage-survey-country">Country <span class="kite-muted">(optional)</span></label>
                <input id="usage-survey-country" class="kite-input" type="text" maxlength="80" placeholder="e.g. Türkiye, Germany, USA" />
              </div>
            </div>

            <div class="kite-field" style="margin-top:8px;">
              <label>Main modules used <span class="kite-muted">(optional)</span></label>
              <div class="kite-chip-row compact" id="usage-survey-workflows">
                ${WORKFLOW_OPTIONS.map(
                  (w) =>
                    `<button type="button" class="kite-chip sm" data-survey-workflow="${escapeHtml(w.id)}" aria-pressed="false">${escapeHtml(w.label)}</button>`
                ).join('')}
              </div>
            </div>

            <details class="kite-survey-privacy" id="usage-survey-privacy-details">
              <summary>Privacy &amp; KVKK / GDPR notice · No molecular data collected</summary>
              <p>
                This one-time voluntary survey transmits only your selected category, optional institution/country, optional workflow tags, and KITE Studio version when you press <strong>Send</strong>.
                No names, emails, molecular structures, file paths, or background usage telemetry are collected.
                Because institution and country can indirectly identify small research teams, responses are stored privately on first-party infrastructure and never published to GitHub Issues.
              </p>
            </details>

            <div id="usage-survey-status" class="kite-callout" style="display:none;margin-top:8px;"></div>
          </div>

          <div class="kite-survey-footer">
            <span class="kite-survey-footer-hint" id="usage-survey-footer-hint">Choose <strong>Later</strong> anytime to continue immediately — it returns on a future launch until sent.</span>
            <div class="kite-survey-footer-actions">
              <button id="btn-survey-save-draft" class="kite-btn sm" style="display:none;" type="button">Save Local Draft</button>
              <button id="btn-survey-later" class="kite-btn" type="button">Later</button>
              <button id="btn-survey-send" class="kite-btn primary" type="button" disabled>Send</button>
            </div>
          </div>
        </div>
      </div>`;
}

export function bindUsageSurveyModal({
  mount,
  transportKind,
  storage = globalThis.localStorage,
  nowMs = () => Date.now(),
  isAutomatedSession = false,
  labRegistryUrl = DEFAULT_SITE_URL,
  onSubmitUsageSurvey,
  onOpenExternalUrl,
} = {}) {
  const modal = mount.querySelector('#usage-survey-modal');
  const headerLaterBtn = mount.querySelector('#btn-close-usage-survey-modal');
  const footerLaterBtn = mount.querySelector('#btn-survey-later');
  const sendBtn = mount.querySelector('#btn-survey-send');
  const saveDraftBtn = mount.querySelector('#btn-survey-save-draft');
  const catGrid = mount.querySelector('#usage-survey-category-grid');
  const instInput = mount.querySelector('#usage-survey-institution');
  const countryInput = mount.querySelector('#usage-survey-country');
  const workflowsHost = mount.querySelector('#usage-survey-workflows');
  const registerLabBtn = mount.querySelector('#btn-survey-register-lab');
  const statusEl = mount.querySelector('#usage-survey-status');
  const welcomeCard = mount.querySelector('#kite-survey-welcome-card');
  const welcomeTitle = mount.querySelector('#kite-survey-welcome-title');
  const welcomeSub = mount.querySelector('#kite-survey-welcome-sub');
  const welcomeOpenBtn = mount.querySelector('#btn-survey-welcome-open');
  const welcomeDiscardBtn = mount.querySelector('#btn-survey-welcome-discard');

  const isDesktop = transportKind === 'tauri-ipc';
  const supportsSurvey = isDesktop || transportKind === 'wasm-local';
  const tracker = createLocalUsageTracker({ storage, nowMs, isAutomatedSession });

  let modalOpen = false;
  let submitting = false;
  let selectedCategory = '';
  let selectedWorkflows = new Set();
  let pendingIdempotencyKey = generateIdempotencyKey();
  let offlineStatus = {
    offline_enforced: false,
    feedback_endpoint_configured: false,
    feedback_endpoint_host: null,
  };
  let lastSubmitFailed = false;

  function setStatus(msg, tone = '') {
    if (!statusEl) return;
    if (!msg) {
      statusEl.style.display = 'none';
      statusEl.textContent = '';
      return;
    }
    statusEl.style.display = '';
    statusEl.className = tone ? `kite-callout ${tone}` : 'kite-callout';
    statusEl.textContent = msg;
  }

  function syncCategoryButtons() {
    const btns = catGrid?.querySelectorAll?.('[data-survey-category]') || [];
    for (const btn of btns) {
      const id = btn.getAttribute?.('data-survey-category') || btn.dataset?.surveyCategory;
      const active = id === selectedCategory;
      btn.classList?.toggle?.('active', active);
      btn.setAttribute?.('aria-checked', active ? 'true' : 'false');
    }
  }

  function syncWorkflowButtons() {
    const btns = workflowsHost?.querySelectorAll?.('[data-survey-workflow]') || [];
    for (const btn of btns) {
      const id = btn.getAttribute?.('data-survey-workflow') || btn.dataset?.surveyWorkflow;
      const active = selectedWorkflows.has(id);
      btn.classList?.toggle?.('active', active);
      btn.setAttribute?.('aria-pressed', active ? 'true' : 'false');
    }
  }

  function renderWelcomeCard() {
    if (!welcomeCard) return;
    const state = tracker.getSurveyState();
    if (state.submittedAt || offlineStatus.offline_enforced) {
      welcomeCard.style.display = 'none';
      return;
    }
    if (state.draft) {
      welcomeCard.style.display = 'flex';
      if (welcomeTitle) welcomeTitle.textContent = 'Unsent usage survey draft saved locally';
      if (welcomeSub) {
        welcomeSub.textContent = 'Review and click Send when back online (never sent automatically in the background).';
      }
      if (welcomeOpenBtn) welcomeOpenBtn.textContent = 'Review & Send';
      if (welcomeDiscardBtn) welcomeDiscardBtn.style.display = '';
      return;
    }
    if (
      tracker.isEligible() &&
      offlineStatus.feedback_endpoint_configured &&
      state.updateDeferrals >= WELCOME_CARD_FALLBACK_DEFERRALS
    ) {
      welcomeCard.style.display = 'flex';
      if (welcomeTitle) welcomeTitle.textContent = 'Help keep KITE Studio free (10-second survey)';
      if (welcomeSub) {
        welcomeSub.textContent = 'Share whether you use KITE Studio in academia or industry — one click, sent only when you press Send.';
      }
      if (welcomeOpenBtn) welcomeOpenBtn.textContent = 'Open Survey';
      if (welcomeDiscardBtn) welcomeDiscardBtn.style.display = 'none';
      return;
    }
    welcomeCard.style.display = 'none';
  }

  function renderControls() {
    if (sendBtn) {
      sendBtn.disabled = submitting || !selectedCategory || !supportsSurvey || Boolean(offlineStatus.offline_enforced);
      sendBtn.textContent = submitting ? 'Sending...' : lastSubmitFailed ? 'Try Again' : 'Send';
    }
    if (saveDraftBtn) {
      saveDraftBtn.style.display = lastSubmitFailed && selectedCategory ? '' : 'none';
    }
    if (registerLabBtn) {
      registerLabBtn.disabled = Boolean(offlineStatus.offline_enforced);
    }
    renderWelcomeCard();
  }

  function loadDraftIntoForm(draft) {
    if (!draft || typeof draft !== 'object') return;
    selectedCategory = String(draft.usage_category || '');
    if (instInput) instInput.value = String(draft.institution || '');
    if (countryInput) countryInput.value = String(draft.country || '');
    selectedWorkflows = new Set(Array.isArray(draft.primary_workflows) ? draft.primary_workflows : []);
    if (draft.idempotency_key) pendingIdempotencyKey = String(draft.idempotency_key);
    syncCategoryButtons();
    syncWorkflowButtons();
  }

  function openModal() {
    if (!modal) return;
    const state = tracker.getSurveyState();
    if (state.draft) {
      loadDraftIntoForm(state.draft);
    } else if (!pendingIdempotencyKey) {
      pendingIdempotencyKey = generateIdempotencyKey();
    }
    lastSubmitFailed = false;
    setStatus('');
    modalOpen = true;
    modal.style.display = 'flex';
    syncCategoryButtons();
    syncWorkflowButtons();
    renderControls();
  }

  function closeModal() {
    if (!modal) return;
    modalOpen = false;
    modal.style.display = 'none';
    renderWelcomeCard();
  }

  function buildPayload() {
    return {
      usage_category: selectedCategory,
      institution: String(instInput?.value || '').trim() || null,
      country: String(countryInput?.value || '').trim() || null,
      primary_workflows: Array.from(selectedWorkflows),
      idempotency_key: pendingIdempotencyKey,
    };
  }

  async function submitNow() {
    if (submitting || !selectedCategory || typeof onSubmitUsageSurvey !== 'function') return;
    submitting = true;
    lastSubmitFailed = false;
    setStatus('Sending your response over HTTPS...');
    renderControls();
    try {
      const payload = buildPayload();
      const res = await onSubmitUsageSurvey(payload);
      tracker.markSubmitted({
        receiptId: res?.receipt_id || 'KITE-SURVEY',
        usageCategory: selectedCategory,
      });
      setStatus(
        `Thank you for supporting KITE Studio! Your response was recorded (${res?.receipt_id || 'saved'}). This prompt will not appear again.`,
        'ok'
      );
      setTimeout(() => {
        closeModal();
      }, 900);
    } catch (err) {
      lastSubmitFailed = true;
      setStatus(
        `Could not reach the survey endpoint (${err?.message || String(err)}). Nothing will be retried silently — click Try Again, Save Local Draft, or Later.`,
        'warn'
      );
    } finally {
      submitting = false;
      renderControls();
    }
  }

  /**
   * Called by the unified startup coordinator after crash recovery and update check.
   * Respects 1-modal-per-launch priority, KITE_OFFLINE, and Chimera re-prompting until submitted.
   */
  function evaluateStartupPrompt({ blockedByHigherPriorityModal = false } = {}) {
    if (!supportsSurvey || isAutomatedSession || offlineStatus.offline_enforced) {
      renderWelcomeCard();
      return { shown: false, reason: 'disabled_or_offline' };
    }
    const state = tracker.getSurveyState();
    if (state.submittedAt) {
      renderWelcomeCard();
      return { shown: false, reason: 'already_submitted' };
    }
    if (!tracker.isEligible()) {
      renderWelcomeCard();
      return { shown: false, reason: 'not_eligible_yet' };
    }
    if (!offlineStatus.feedback_endpoint_configured) {
      renderWelcomeCard();
      return { shown: false, reason: 'endpoint_not_configured' };
    }
    if (blockedByHigherPriorityModal) {
      tracker.noteUpdateDeferral();
      renderWelcomeCard();
      return { shown: false, reason: 'deferred_by_priority_modal' };
    }
    if (state.updateDeferrals >= WELCOME_CARD_FALLBACK_DEFERRALS) {
      renderWelcomeCard();
      return { shown: false, reason: 'welcome_card_fallback' };
    }
    openModal();
    return { shown: true, reason: 'chimera_prompt' };
  }

  const catButtons = catGrid?.querySelectorAll?.('[data-survey-category]') || [];
  for (const btn of catButtons) {
    btn.addEventListener('click', () => {
      selectedCategory = btn.getAttribute?.('data-survey-category') || btn.dataset?.surveyCategory || '';
      syncCategoryButtons();
      renderControls();
    });
  }

  const wfButtons = workflowsHost?.querySelectorAll?.('[data-survey-workflow]') || [];
  for (const btn of wfButtons) {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute?.('data-survey-workflow') || btn.dataset?.surveyWorkflow || '';
      if (!id) return;
      if (selectedWorkflows.has(id)) selectedWorkflows.delete(id);
      else selectedWorkflows.add(id);
      syncWorkflowButtons();
    });
  }

  headerLaterBtn?.addEventListener('click', closeModal);
  footerLaterBtn?.addEventListener('click', closeModal);
  sendBtn?.addEventListener('click', () => submitNow());
  saveDraftBtn?.addEventListener('click', () => {
    tracker.saveDraft(buildPayload());
    closeModal();
  });
  welcomeOpenBtn?.addEventListener('click', openModal);
  welcomeDiscardBtn?.addEventListener('click', () => {
    tracker.clearDraft();
    renderWelcomeCard();
  });
  registerLabBtn?.addEventListener('click', () => {
    if (!offlineStatus.offline_enforced) {
      Promise.resolve(onOpenExternalUrl?.(labRegistryUrl))
        .then((opened) => {
          if (opened === false) {
            setStatus(`Could not open ${labRegistryUrl} automatically — please open it in your browser.`, 'warn');
          }
        })
        .catch((err) => {
          setStatus(err?.message || `Could not open ${labRegistryUrl}.`, 'warn');
        });
    }
  });
  modal?.addEventListener('click', (ev) => {
    if (ev.target === modal && !submitting) closeModal();
  });

  const onKeyDown = (ev) => {
    if (ev.key === 'Escape' && modalOpen && !submitting) {
      closeModal();
    }
  };
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('keydown', onKeyDown);
  }

  renderControls();

  return {
    openModal,
    closeModal,
    evaluateStartupPrompt,
    recordActivityTick(ts) {
      return tracker.recordActivity(ts);
    },
    recordJobCompleted(ts) {
      return tracker.recordCompletedJob(ts);
    },
    setOfflinePolicyStatus(status) {
      if (status && typeof status === 'object') {
        offlineStatus = { ...offlineStatus, ...status };
      }
      renderControls();
    },
    getState() {
      return {
        modalOpen,
        submitting,
        selectedCategory,
        selectedWorkflows: Array.from(selectedWorkflows),
        usage: tracker.getUsageSnapshot(),
        survey: tracker.getSurveyState(),
        eligible: tracker.isEligible(),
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
