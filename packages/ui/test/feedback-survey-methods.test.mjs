import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { readWorkbenchAllSources } from './testSourceHelper.mjs';

import {
  renderProjectTopbarControlsHtml,
} from '../src/panels/projectPanel.js';
import {
  extractStructuredErrorCode,
  formatInlineDiagnosticsSummary,
  buildPublicGithubIssueUrl,
  renderBugReportTopbarBtnHtml,
  renderBugReportWelcomeBtnHtml,
  renderCrashRecoveryBannerHtml,
  renderBugReportModalHtml,
  bindBugReportModal,
} from '../src/panels/bugReportModal.js';
import {
  createLocalUsageTracker,
  renderUsageSurveyWelcomeCardHtml,
  renderUsageSurveyModalHtml,
  bindUsageSurveyModal,
} from '../src/panels/usageSurveyModal.js';
import {
  CitationStyle,
  REFERENCE_CATALOG,
  buildDockingMethodsParagraph,
  buildPublicationMethodsReport,
} from '../src/methodsCitation.js';
import feedbackWorker from '../../../services/feedback-worker/src/index.js';
import { WasmTransport } from '../../bridge/src/transports/wasmTransport.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => {
      map.set(k, String(v));
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

function createMiniEl(id = '', attrs = {}) {
  const listeners = new Map();
  const classes = new Set();
  const attrMap = new Map(Object.entries(attrs));
  const el = {
    id,
    textContent: '',
    innerHTML: '',
    value: '',
    title: '',
    checked: false,
    disabled: false,
    style: {},
    className: '',
    dataset: {},
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      contains: (c) => classes.has(c),
      toggle: (c, force) => {
        if (force === undefined) {
          if (classes.has(c)) classes.delete(c);
          else classes.add(c);
        } else if (force) classes.add(c);
        else classes.delete(c);
      },
    },
    getAttribute: (k) => (attrMap.has(k) ? attrMap.get(k) : null),
    setAttribute: (k, v) => attrMap.set(k, String(v)),
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    click() {
      for (const fn of listeners.get('click') || []) {
        fn({ target: el, preventDefault() {} });
      }
    },
    trigger(type, ev = {}) {
      for (const fn of listeners.get(type) || []) {
        fn({ target: el, preventDefault() {}, ...ev });
      }
    },
  };
  return el;
}

function createBugMount() {
  const ids = [
    'btn-topbar-bug-report',
    'btn-welcome-report-bug',
    'kite-crash-recovery-banner',
    'kite-crash-banner-detail',
    'btn-crash-report-now',
    'btn-crash-dismiss',
    'bug-report-modal',
    'btn-close-bug-report-modal',
    'bug-report-mode-badge',
    'bug-report-crash-notice',
    'bug-report-description',
    'bug-report-email',
    'bug-report-diag-label',
    'bug-report-diag-summary',
    'btn-bug-diag-view',
    'btn-bug-diag-toggle',
    'bug-report-diag-json-wrap',
    'bug-report-include-engines',
    'bug-report-diag-json',
    'bug-report-status-callout',
    'btn-bug-send-private',
    'btn-bug-save-zip',
    'btn-bug-reveal-zip',
    'btn-bug-copy-summary',
    'btn-bug-open-github',
  ];
  const map = new Map(ids.map((id) => [id, createMiniEl(id)]));
  return {
    map,
    querySelector: (sel) => (sel.startsWith('#') ? map.get(sel.slice(1)) || null : null),
  };
}

function createSurveyMount() {
  const ids = [
    'usage-survey-modal',
    'btn-close-usage-survey-modal',
    'btn-survey-later',
    'btn-survey-send',
    'btn-survey-save-draft',
    'usage-survey-institution',
    'usage-survey-country',
    'btn-survey-register-lab',
    'usage-survey-status',
    'kite-survey-welcome-card',
    'kite-survey-welcome-title',
    'kite-survey-welcome-sub',
    'btn-survey-welcome-open',
    'btn-survey-welcome-discard',
  ];
  const map = new Map(ids.map((id) => [id, createMiniEl(id)]));

  const catBtns = ['academic', 'commercial', 'both', 'education_personal'].map((id) =>
    createMiniEl(`cat-${id}`, { 'data-survey-category': id })
  );
  const catGrid = createMiniEl('usage-survey-category-grid');
  catGrid.querySelectorAll = () => catBtns;
  map.set('usage-survey-category-grid', catGrid);

  const wfBtns = ['docking', 'analysis', 'studio', 'md', 'affinity'].map((id) =>
    createMiniEl(`wf-${id}`, { 'data-survey-workflow': id })
  );
  const wfHost = createMiniEl('usage-survey-workflows');
  wfHost.querySelectorAll = () => wfBtns;
  map.set('usage-survey-workflows', wfHost);

  return {
    map,
    catBtns,
    wfBtns,
    querySelector: (sel) => (sel.startsWith('#') ? map.get(sel.slice(1)) || null : null),
  };
}

test('structured error-code extractor never leaks raw error text or SMILES', () => {
  assert.equal(
    extractStructuredErrorCode('[EXTERNAL_BINARY_FAILED] failed on /Users/alice/secret.pdb'),
    'EXTERNAL_BINARY_FAILED'
  );
  assert.equal(
    extractStructuredErrorCode('Skipped ligand records: CC(=O)Oc1ccccc1C(=O)O in lead_series.sdf'),
    'UNCLASSIFIED'
  );
  assert.equal(extractStructuredErrorCode('', 'UNEXPECTED_EXIT'), 'UNEXPECTED_EXIT');
  assert.equal(extractStructuredErrorCode('', 'NOT_A_REAL_CODE /secret/path'), 'UNCLASSIFIED');
  assert.equal(extractStructuredErrorCode('TypeError: Load failed'), 'NETWORK_TIMEOUT');
  assert.equal(extractStructuredErrorCode('MolstarViewer failed to initialize WebGL2 Canvas3D'), 'RENDER_DEVICE_LOST');
  assert.equal(extractStructuredErrorCode('WebGPU adapter is unavailable'), 'WEBGPU_INIT_FAILED');
  assert.equal(extractStructuredErrorCode('Failed on CC(=O)Oc1ccccc1 /Users/alice/secret.pdb'), 'UNCLASSIFIED');

  const summary = formatInlineDiagnosticsSummary({
    app_version: '0.3.13',
    os: 'macOS',
    arch: 'arm64',
    renderer: 'webgpu',
    gpu_vendor: 'Apple',
    engine: 'vina',
    error_code: 'VINA_PDBQT_PARSE',
  });
  assert.equal(summary, 'v0.3.13 · macOS arm64 · webgpu · Apple · vina · VINA_PDBQT_PARSE');

  const ghUrl = buildPublicGithubIssueUrl({
    description: 'Docking failed cleanly',
    diagnostics: { app_version: '0.3.13', error_code: 'VINA_PDBQT_PARSE' },
  });
  assert.match(ghUrl, /^https:\/\/github\.com\/zduzgun\/KITE-STUDIO\/issues\/new\?/);
  assert.match(ghUrl, /VINA_PDBQT_PARSE/);
});

test('bug reporter renders entry points, inline diagnostics toggle, private send, offline zip, and crash banner', async () => {
  assert.match(renderBugReportTopbarBtnHtml(), /topbar-bug-report-btn/);
  assert.match(renderBugReportWelcomeBtnHtml(), /kite-bug-pulse-once/);
  assert.match(renderCrashRecoveryBannerHtml(), /kite-crash-recovery-banner/);
  assert.match(renderBugReportModalHtml(), /bug-report-modal/);

  const mount = createBugMount();
  const submitted = [];
  const exported = [];
  const openedUrls = [];

  const ctrl = bindBugReportModal({
    mount,
    transportKind: 'tauri-ipc',
    getContextSnapshot: () => ({ renderer: 'webgpu', gpuVendor: 'Apple', activeTab: 'docking', engine: 'vina' }),
    onPreviewDiagnostics: async (req) => ({
      schema: 1,
      app_version: '0.3.13',
      os: 'macOS',
      os_major: '15',
      arch: 'arm64',
      renderer: req.renderer,
      gpu_vendor: 'Apple',
      active_tab: req.active_tab,
      operation: req.operation,
      engine: req.engine,
      error_code: req.error_code,
      installed_engines: req.include_installed_engines ? ['vina', 'qvina2'] : undefined,
    }),
    onSubmitBugReport: async (req) => {
      submitted.push(req);
      return { submitted: true, receipt_id: 'KITE-7F3K9D2Q', endpoint_host: 'kite-feedback.duzgunlab.com', diagnostics_included: req.include_diagnostics };
    },
    onExportDiagnosticsZip: async (req) => {
      exported.push(req);
      return { saved_path: '/tmp/KITE-Studio-diagnostics-1.zip', folder_path: '/tmp', bytes_written: 1420 };
    },
    onOpenExternalUrl: (u) => openedUrls.push(u),
  });

  ctrl.setOfflinePolicyStatus({
    offline_enforced: false,
    source: 'none',
    feedback_endpoint_configured: true,
    feedback_endpoint_host: 'kite-feedback.duzgunlab.com',
    previous_crash_detected: true,
    previous_crash_version: '0.3.12',
  });
  assert.equal(ctrl.getState().crashBannerVisible, true);

  // Clicking Report Crash opens modal pre-tagged UNEXPECTED_EXIT
  mount.map.get('btn-crash-report-now').click();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(ctrl.getState().modalOpen, true);
  assert.equal(ctrl.getState().previewDiagnostics.error_code, 'UNEXPECTED_EXIT');
  assert.match(mount.map.get('bug-report-diag-summary').textContent, /UNEXPECTED_EXIT/);

  // 1-click Remove / Restore inline diagnostics
  mount.map.get('btn-bug-diag-toggle').click();
  assert.equal(ctrl.getState().includeDiagnostics, false);
  mount.map.get('btn-bug-diag-toggle').click();
  assert.equal(ctrl.getState().includeDiagnostics, true);

  // Submit privately
  mount.map.get('bug-report-description').value = 'App closed after rendering.';
  mount.map.get('btn-bug-send-private').click();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(submitted.length, 1);
  assert.equal(submitted[0].error_code, 'UNEXPECTED_EXIT');
  assert.equal(ctrl.getState().lastReceiptId, 'KITE-7F3K9D2Q');
  assert.match(mount.map.get('bug-report-status-callout').textContent, /KITE-7F3K9D2Q/);

  // Save offline .zip
  mount.map.get('btn-bug-save-zip').click();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(exported.length, 1);
  assert.equal(mount.map.get('btn-bug-reveal-zip').style.display, '');

  // Open public GitHub Issue
  mount.map.get('btn-bug-open-github').click();
  assert.equal(openedUrls.length, 1);
  assert.match(openedUrls[0], /github\.com\/zduzgun\/KITE-STUDIO\/issues\/new/);

  // Enterprise offline policy disables Send Privately & GitHub while keeping Save .zip active
  ctrl.setOfflinePolicyStatus({ offline_enforced: true, source: 'env', feedback_endpoint_configured: true });
  assert.equal(mount.map.get('btn-bug-send-private').disabled, true);
  assert.equal(mount.map.get('btn-bug-open-github').disabled, true);
  assert.equal(mount.map.get('btn-bug-save-zip').disabled, false);

  ctrl.dispose();
});

test('Web App (wasm-local) enables Send Privately and sends strict allowlisted diagnostics accepted by feedback worker', async () => {
  const modalHtml = renderBugReportModalHtml({ desktopOnly: ' hidden', privateSendOnly: '' });
  assert.match(modalHtml, /id="btn-bug-send-private" class="kite-btn primary" type="button"/);
  assert.match(modalHtml, /id="btn-bug-save-zip" class="kite-btn soft" hidden type="button"/);

  const bugRows = [];
  const surveyRows = [];
  const mockDb = (rows) => {
    const quota = new Map();
    return {
      prepare(sql) {
        let params = [];
        return {
          bind(...args) {
            params = args;
            return this;
          },
          async first() {
            if (sql.includes('INSERT INTO feedback_quota')) {
              const k = `${params[0]}::${params[1]}`;
              const cur = quota.get(k) || 0;
              if (cur >= Number(params[2])) return null;
              quota.set(k, cur + 1);
              return { request_count: cur + 1 };
            }
            if (sql.includes('idempotency_key')) {
              const hit = rows.find((r) => r.idempotency_key === params[0]);
              return hit ? { receipt_id: hit.receipt_id } : null;
            }
            if (sql.includes('COUNT(*) AS cnt')) return { cnt: rows.length };
            return null;
          },
          async run() {
            if (sql.startsWith('INSERT OR IGNORE')) {
              rows.push({ receipt_id: params[0], idempotency_key: params[1], raw: params });
              return { meta: { changes: 1 } };
            }
            return { meta: { changes: 0 } };
          },
          async all() {
            return { results: rows };
          },
        };
      },
    };
  };
  const env = {
    FEEDBACK_ENABLED: '1',
    ADMIN_TOKEN: 'test_admin_token_at_least_24_chars',
    BUG_DB: mockDb(bugRows),
    SURVEY_DB: mockDb(surveyRows),
  };

  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const req = new Request(String(url), {
      ...init,
      headers: {
        ...(init.headers || {}),
        Origin: 'https://app.kitestudio.duzgunlab.com',
      },
    });
    return feedbackWorker.fetch(req, env);
  };

  try {
    const transport = new WasmTransport();
    transport._manifestVersion = '1.0.0-rc.2';

    const policy = await transport.getOfflinePolicyStatus();
    assert.equal(policy.offline_enforced, false);
    assert.equal(policy.feedback_endpoint_configured, true);
    assert.equal(policy.feedback_endpoint_host, 'kite-feedback.duzgunlab.com');

    const mount = createBugMount();
    const ctrl = bindBugReportModal({
      mount,
      transportKind: 'wasm-local',
      getContextSnapshot: () => ({
        renderer: 'webgpu',
        gpuVendor: 'Apple',
        activeTab: 'studio',
        operation: 'render',
        engine: 'vina',
      }),
      onPreviewDiagnostics: (req) => transport.previewSanitizedDiagnostics(req),
      onSubmitBugReport: (req) => transport.submitBugReport(req),
    });
    ctrl.setOfflinePolicyStatus(policy);

    assert.equal(mount.map.get('btn-bug-send-private').disabled, false);
    assert.equal(mount.map.get('btn-bug-save-zip').disabled, true);

    await ctrl.openModal({ activeTab: 'studio' });
    const diag = ctrl.getState().previewDiagnostics;
    assert.equal(diag.arch, 'wasm32');
    assert.equal(diag.os_major, 'browser');
    assert.equal(diag.app_version, '1.0.0-rc.2');

    mount.map.get('bug-report-description').value = 'Web App test bug report';
    mount.map.get('bug-report-email').value = 'user@university.edu';
    mount.map.get('btn-bug-send-private').click();
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(bugRows.length, 1);
    assert.match(ctrl.getState().lastReceiptId, /^KITE-[A-Z0-9]{8}$/);
    assert.match(mount.map.get('bug-report-status-callout').textContent, /Report sent privately/);
    ctrl.dispose();

    // Static AssayHub edition remains disabled for Send Privately
    const staticMount = createBugMount();
    const staticCtrl = bindBugReportModal({
      mount: staticMount,
      transportKind: 'vite-static',
      onSubmitBugReport: (req) => transport.submitBugReport(req),
    });
    staticCtrl.setOfflinePolicyStatus(policy);
    assert.equal(staticMount.map.get('btn-bug-send-private').disabled, true);
    staticCtrl.dispose();

    // Survey submission over WasmTransport also satisfies strict worker allowlist
    const survRes = await transport.submitUsageSurvey({
      usage_category: 'academic',
      institution: 'Giresun University',
      country: 'TR',
      primary_workflows: ['docking', 'studio'],
      idempotency_key: 'surv_wasm_e2e_001',
    });
    assert.equal(survRes.submitted, true);
    assert.equal(surveyRows.length, 1);

    // Empty HTTP 200 acknowledgement MUST fail closed (never synthesize KITE-SUBMITTED / KITE-SURVEY)
    globalThis.fetch = async () => new Response('', { status: 200 });
    await assert.rejects(
      () =>
        transport.submitBugReport({
          description: 'Empty 200 test',
          idempotency_key: 'bug_empty_200_0001',
        }),
      /missing valid JSON|receipt_id/i
    );
    await assert.rejects(
      () =>
        transport.submitUsageSurvey({
          usage_category: 'academic',
          idempotency_key: 'surv_empty_200_0001',
        }),
      /missing valid JSON|receipt_id/i
    );
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Chimera-style post-usage survey: local eligibility, Later re-prompts, Send stops permanently, no silent offline retry', async () => {
  const modalHtml = renderUsageSurveyModalHtml();
  assert.match(modalHtml, /btn-survey-later/);
  assert.match(modalHtml, /btn-survey-send/);
  assert.doesNotMatch(modalHtml, /Don't ask again/i, 'Chimera mode must NOT include a Don\'t ask again button');
  assert.match(renderUsageSurveyWelcomeCardHtml(), /kite-survey-welcome-card/);

  const storage = createMemoryStorage();
  const baseDay = Date.UTC(2026, 11, 1, 10, 0, 0);
  const tracker = createLocalUsageTracker({ storage });

  // Day 1 + Day 2 + 2 jobs: NOT yet eligible (needs >= 3 distinct active days)
  tracker.recordCompletedJob(baseDay);
  tracker.recordCompletedJob(baseDay + 86_400_000);
  assert.equal(tracker.isEligible(), false);

  // Day 3 activity: now eligible (3 distinct days + 2 completed jobs)
  tracker.recordActivity(baseDay + 2 * 86_400_000);
  assert.equal(tracker.isEligible(), true);

  const mount = createSurveyMount();
  let failNext = true;
  const submitted = [];

  const ctrl = bindUsageSurveyModal({
    mount,
    transportKind: 'tauri-ipc',
    storage,
    onSubmitUsageSurvey: async (payload) => {
      if (failNext) {
        failNext = false;
        throw new Error('network unreachable');
      }
      submitted.push(payload);
      return { submitted: true, receipt_id: 'KITE-SURV9999', endpoint_host: 'kite-feedback.duzgunlab.com' };
    },
  });

  ctrl.setOfflinePolicyStatus({
    offline_enforced: false,
    feedback_endpoint_configured: true,
    feedback_endpoint_host: 'kite-feedback.duzgunlab.com',
  });

  // Blocked if an update modal already opened on this launch
  const blockedRes = ctrl.evaluateStartupPrompt({ blockedByHigherPriorityModal: true });
  assert.equal(blockedRes.shown, false);
  assert.equal(ctrl.getState().modalOpen, false);

  // Next launch without higher-priority modal -> opens!
  const openRes1 = ctrl.evaluateStartupPrompt({ blockedByHigherPriorityModal: false });
  assert.equal(openRes1.shown, true);
  assert.equal(ctrl.getState().modalOpen, true);

  // User clicks Later -> dismisses immediately, but returns on next launch (Chimera style!)
  mount.map.get('btn-survey-later').click();
  assert.equal(ctrl.getState().modalOpen, false);

  const openRes2 = ctrl.evaluateStartupPrompt({ blockedByHigherPriorityModal: false });
  assert.equal(openRes2.shown, true);
  assert.equal(ctrl.getState().modalOpen, true);

  // Select Academic + Institution, attempt Send while offline -> fails cleanly & offers Save Local Draft
  mount.catBtns[0].click();
  mount.map.get('usage-survey-institution').value = 'Giresun University';
  mount.map.get('usage-survey-country').value = 'TR';
  mount.wfBtns[0].click();
  mount.map.get('btn-survey-send').click();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(submitted.length, 0);
  assert.match(mount.map.get('usage-survey-status').textContent, /Nothing will be retried silently/);
  assert.equal(mount.map.get('btn-survey-save-draft').style.display, '');

  // Save draft -> shows Welcome review card, zero background retry
  mount.map.get('btn-survey-save-draft').click();
  assert.equal(ctrl.getState().modalOpen, false);
  assert.equal(mount.map.get('kite-survey-welcome-card').style.display, 'flex');

  // Reopen from Welcome card and Send successfully -> permanently suppresses future launches!
  mount.map.get('btn-survey-welcome-open').click();
  mount.map.get('btn-survey-send').click();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(submitted.length, 1);
  assert.equal(submitted[0].usage_category, 'academic');
  assert.equal(submitted[0].institution, 'Giresun University');
  assert.deepEqual(submitted[0].primary_workflows, ['docking']);

  const afterSubmit = ctrl.evaluateStartupPrompt({ blockedByHigherPriorityModal: false });
  assert.equal(afterSubmit.shown, false);
  assert.equal(afterSubmit.reason, 'already_submitted');
  ctrl.dispose();
});

test('Copy Methods & Citation builds accurate paragraph without fabricating missing seed', () => {
  const txt = buildDockingMethodsParagraph({
    appVersion: '0.3.13',
    pipeline: 'auto_dock_vina',
    scoring: 'vinardo',
    gridBox: { center: [10.25, -4.5, 22.1], size: [20, 20, 20] },
    prepConfig: {
      water_retention: 'strip_bulk',
      metal_retention: 'retain_and_coordinate',
      cofactor_retention: 'retain_all',
      protonation_mode: 'physiological_ph74',
    },
    exhaustiveness: 8,
    topN: 10,
    result: {
      pipeline: 'auto_dock_vina',
      engine_version: 'AutoDock Vina v1.2.7',
      boltz2_affinity_enabled: true,
      poses: [{ pose_id: 1 }],
    },
  });
  assert.match(txt, /KITE Studio v0\.3\.13/);
  assert.match(txt, /Vinardo scoring/);
  assert.match(txt, /20\.0 x 20\.0 x 20\.0 A search box centered at \(10\.25, -4\.50, 22\.10\) A/);
  assert.match(txt, /exhaustiveness = 8/);
  assert.match(txt, /engine default random seed \(not explicitly pinned\)/);
  assert.match(txt, /Quiroga & Villarreal/);
  assert.match(txt, /Boltz-2/);
  assert.match(txt, /rule-based pH 7\.4 functional-group ionization/);
  assert.match(txt, /Gasteiger-Marsili PEOE partial charges/);
  assert.match(txt, /Gasteiger & Marsili, 1980/);
  assert.match(txt, /without full tautomer enumeration/);

  // Legacy prep-v1-heuristic projects retain exact honest v1 wording
  const legacyTxt = buildDockingMethodsParagraph({
    appVersion: '0.5.0',
    pipeline: 'auto_dock_vina',
    prepConfig: {
      protonation_mode: 'physiological_ph74',
      prep_protocol_version: 'prep-v1-heuristic',
    },
    result: { pipeline: 'auto_dock_vina', poses: [{ pose_id: 1 }] },
  });
  assert.match(legacyTxt, /heuristic degree-based donor\/acceptor typing/);
  assert.match(legacyTxt, /6-step electronegativity-equalization partial charges/);
});

test('Publication Methods & Citations Writer generates inline refs, full verified bibliography, BibTeX, and RIS across all modules', () => {
  const fullSnap = {
    appVersion: '0.5.0',
    complexId: '3SRE',
    fetchedPdbIds: ['3SRE'],
    fetchedAlphafoldIds: ['AF-P00519-F1'],
    fetchedPubchemCount: 2,
    fetchedChemblCount: 5,
    prepConfig: {
      water_retention: 'strip_bulk',
      metal_retention: 'retain_and_coordinate',
      cofactor_retention: 'retain_all',
      protonation_mode: 'physiological_ph74',
    },
    gridBox: { center: [12.5, -3.2, 18.4], size: [22, 22, 22], padding_angstrom: 4.0 },
    dockingResult: {
      pipeline: 'dock',
      profile: 'custom',
      active_engines: ['kite2', 'qvina2', 'gnina', 'kite_ga'],
      seed: 42,
      cnn_device: 'cpu',
      poses: [
        {
          pose_id: 1,
          cnn_score: 0.91,
          boltz2_affinity: { est_pk: 8.4 },
          pose_trust: { status: 'valid', passed_checks: 7, total_checks: 7 },
        },
      ],
    },
    analysisUsed: { interactions: true, surfaceSasa: true, superpose: true },
    mdSession: { format: 'xtc', frame_count: 500 },
    studioRenderUsed: { rendered: true, backend: 'webgpu', exportedDpi: 300, multiPanelFigure: true },
  };

  // 1) Numbered style [1, 2]
  const numRep = buildPublicationMethodsReport(fullSnap, { citationStyle: CitationStyle.Numbered });
  assert.equal(numRep.citationAudit.allInlineMatched, true);
  assert.ok(numRep.references.length >= 12, `Expected >=12 refs, got ${numRep.references.length}`);
  assert.match(numRep.methodsText, /\[1\]/);
  assert.match(numRep.methodsText, /3SRE/);
  assert.match(numRep.methodsText, /KITE2 Boltz-2 RePaint AtomDiffusion/);
  assert.match(numRep.methodsText, /300 DPI/);
  assert.match(numRep.methodsText, /rule-based pH 7\.4 functional-group ionization/);
  assert.match(numRep.methodsText, /Gasteiger-Marsili PEOE partial charges/);
  assert.match(numRep.referencesText, /10\.26434\/chemrxiv\.15015297\/v1/); // ChemRxiv preprint
  assert.doesNotMatch(numRep.referencesText, /10\.5281\/zenodo\.25691064/); // Single ChemRxiv citation only
  assert.match(numRep.referencesText, /10\.1016\/0040-4020\(80\)80168-2/); // Gasteiger & Marsili 1980
  assert.match(numRep.referencesText, /10\.1093\/nar\/28\.1\.235/); // RCSB PDB
  assert.match(numRep.referencesText, /10\.1101\/2025\.06\.14\.659707/); // Boltz-2
  assert.match(numRep.referencesText, /10\.1093\/nar\/gkab314/); // Mol*
  assert.match(numRep.referencesText, /10\.1002\/bip\.360221211/); // DSSP
  assert.match(numRep.bibtexText, /@article\{duzgun2026kitestudio,/);
  assert.match(numRep.bibtexText, /@article\{berman2000pdb,/);
  assert.match(numRep.risText, /TY  - JOUR/);
  assert.match(numRep.risText, /ER  - /);

  // Every reference number 1..N must appear inline in methodsText
  for (const r of numRep.references) {
    assert.ok(
      numRep.methodsText.includes(`${r.num}`),
      `Reference #${r.num} (${r.id}) must be cited inline`
    );
  }

  // 2) Author-Year style (Author et al., Year)
  const ayRep = buildPublicationMethodsReport(fullSnap, { citationStyle: CitationStyle.AuthorYear });
  assert.match(ayRep.methodsText, /\(Berman et al\., 2000\)/);
  assert.match(ayRep.methodsText, /\(Passaro et al\., 2025\)/);
  assert.equal(ayRep.references.length, numRep.references.length);

  // 3) LaTeX style (\cite{...})
  const texRep = buildPublicationMethodsReport(fullSnap, { citationStyle: CitationStyle.Latex });
  assert.match(texRep.methodsText, /\\cite\{duzgun2026kitestudio\}/);
  assert.match(texRep.methodsText, /\\cite\{passaro2025boltz2\}/);
  assert.match(texRep.fullDocumentText, /\\section\*\{Materials and Methods\}/);

  // 4) Solo KITE2 custom run must cite KITE Studio + Boltz-2 without erroneously citing AutoDock-GPU or GROMACS
  const soloKite2Rep = buildPublicationMethodsReport({
    appVersion: '0.5.0',
    complexId: '2HYY',
    dockingResult: {
      pipeline: 'dock',
      profile: 'custom',
      active_engines: ['kite2'],
      poses: [{ pose_id: 1 }],
    },
  });
  const soloIds = soloKite2Rep.references.map((r) => r.id);
  assert.ok(soloIds.includes('kite_studio'));
  assert.ok(soloIds.includes('boltz2'));
  assert.ok(!soloIds.includes('autodock_gpu'));
  assert.ok(!soloIds.includes('gromacs'));
  assert.ok(Object.keys(REFERENCE_CATALOG).length >= 20);

  // 5) Native AutoDock Vina, WASM Vina, Vinardo, disabled partial charges, and executed --flex residues
  const nativeVinaRep = buildPublicationMethodsReport({
    appVersion: '1.0.0',
    complexId: '2HYY',
    transportMode: 'tauri-ipc',
    prepConfig: {
      protonation_mode: 'physiological_ph74',
      ligand: { assign_partial_charges: false },
      flexible_side_chains: { mode: 'explicit', residues: ['A:315'] },
    },
    dockingResult: {
      pipeline: 'auto_dock_vina',
      scoring_function: 'vina',
      binary_version: 'AutoDock Vina v1.2.7',
      artifacts: {
        run_json: JSON.stringify({ executed_flex_residues: ['A:315'] }),
      },
      poses: [{ pose_id: 1 }],
    },
  });
  assert.match(nativeVinaRep.methodsText, /using AutoDock Vina \[2, 3\]\./);
  assert.doesNotMatch(nativeVinaRep.methodsText, /clean-room pure-Rust WebAssembly/);
  assert.match(nativeVinaRep.methodsText, /partial charges disabled/);
  assert.doesNotMatch(nativeVinaRep.methodsText, /Gasteiger-Marsili PEOE/);
  assert.match(nativeVinaRep.methodsText, /AutoDock Vina --flex \(A:315\)/);

  const wasmVinaRep = buildPublicationMethodsReport({
    appVersion: '1.0.0',
    complexId: '2HYY',
    transportMode: 'wasm',
    dockingResult: {
      pipeline: 'vina',
      scoring_function: 'vina',
      poses: [{ pose_id: 1 }],
    },
  });
  assert.match(wasmVinaRep.methodsText, /clean-room pure-Rust WebAssembly implementation of the AutoDock Vina/);

  const vinardoRep = buildPublicationMethodsReport({
    appVersion: '1.0.0',
    complexId: '2HYY',
    transportMode: 'tauri-ipc',
    dockingResult: {
      pipeline: 'vina',
      scoring_function: 'vinardo',
      binary_version: 'AutoDock Vina v1.2.7',
      poses: [{ pose_id: 1 }],
    },
  });
  assert.match(vinardoRep.methodsText, /Vinardo empirical scoring function/);
  assert.doesNotMatch(vinardoRep.methodsText, /clean-room pure-Rust WebAssembly/);

  const wasmVinardoRep = buildPublicationMethodsReport({
    appVersion: '1.0.0',
    complexId: '2HYY',
    transportMode: 'wasm',
    dockingResult: {
      pipeline: 'vinardo',
      scoring_function: 'vinardo',
      poses: [{ pose_id: 1 }],
    },
  });
  assert.match(wasmVinardoRep.methodsText, /clean-room pure-Rust WebAssembly implementation/);
  assert.match(wasmVinardoRep.methodsText, /Vinardo empirical scoring function/);
});

test('Cloudflare Feedback Worker validates strict allowlists, deduplicates idempotency keys, supports admin delete & kill switch', async () => {
  function createMockD1() {
    const rows = [];
    const quota = new Map();
    return {
      rows,
      prepare(sql) {
        let params = [];
        return {
          bind(...args) {
            params = args;
            return this;
          },
          async first() {
            if (sql.includes('INSERT INTO feedback_quota')) {
              const k = `${params[0]}::${params[1]}`;
              const cur = quota.get(k) || 0;
              if (cur >= Number(params[2])) return null;
              quota.set(k, cur + 1);
              return { request_count: cur + 1 };
            }
            if (sql.includes('SELECT receipt_id FROM') && sql.includes('idempotency_key')) {
              const hit = rows.find((r) => r.idempotency_key === params[0]);
              return hit ? { receipt_id: hit.receipt_id } : null;
            }
            if (sql.includes('COUNT(*) AS cnt')) {
              return { cnt: rows.length };
            }
            return null;
          },
          async run() {
            if (sql.startsWith('INSERT OR IGNORE INTO survey_responses')) {
              if (!rows.some((r) => r.idempotency_key === params[1])) {
                rows.push({
                  receipt_id: params[0],
                  idempotency_key: params[1],
                  usage_category: params[4],
                  institution: params[5],
                  country: params[6],
                });
                return { meta: { changes: 1 } };
              }
              return { meta: { changes: 0 } };
            }
            if (sql.startsWith('INSERT OR IGNORE INTO lab_registrations')) {
              if (!rows.some((r) => r.idempotency_key === params[1])) {
                rows.push({
                  receipt_id: params[0],
                  idempotency_key: params[1],
                  lab_name: params[2],
                  institution: params[3],
                  country: params[4],
                  sector: params[5],
                });
                return { meta: { changes: 1 } };
              }
              return { meta: { changes: 0 } };
            }
            if (sql.startsWith('INSERT OR IGNORE INTO bug_reports')) {
              if (!rows.some((r) => r.idempotency_key === params[1])) {
                rows.push({
                  receipt_id: params[0],
                  idempotency_key: params[1],
                  app_version: params[3],
                  error_code: params[4],
                  description: params[5],
                });
                return { meta: { changes: 1 } };
              }
              return { meta: { changes: 0 } };
            }
            if (sql.startsWith('DELETE FROM')) {
              const before = rows.length;
              const idx = rows.findIndex((r) => r.receipt_id === params[0]);
              if (idx >= 0) rows.splice(idx, 1);
              return { meta: { changes: before - rows.length } };
            }
            return { meta: { changes: 0 } };
          },
          async all() {
            return { results: rows };
          },
        };
      },
    };
  }

  const env = {
    FEEDBACK_ENABLED: '1',
    ADMIN_TOKEN: 'super_secret_admin_token_32_chars_min',
    SURVEY_DB: createMockD1(),
    BUG_DB: createMockD1(),
  };

  // Health check
  const h = await feedbackWorker.fetch(new Request('https://kite-feedback.duzgunlab.com/health'), env);
  assert.equal(h.status, 200);

  // Reject unknown field on /v1/survey
  const badField = await feedbackWorker.fetch(
    new Request('https://kite-feedback.duzgunlab.com/v1/survey', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        schema: 1,
        app_version: '0.3.13',
        usage_category: 'academic',
        idempotency_key: 'surv_1234567890ab',
        unexpected_pii: 'nope',
      }),
    }),
    env
  );
  assert.equal(badField.status, 400);

  // Valid survey + idempotent retry returns identical receipt
  const survReq = () =>
    new Request('https://kite-feedback.duzgunlab.com/v1/survey', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        schema: 1,
        app_version: '0.3.13',
        usage_category: 'academic',
        institution: 'Giresun University',
        country: 'TR',
        primary_workflows: ['docking', 'studio'],
        idempotency_key: 'surv_abcdef123456',
      }),
    });
  const s1 = await (await feedbackWorker.fetch(survReq(), env)).json();
  const s2 = await (await feedbackWorker.fetch(survReq(), env)).json();
  assert.equal(s1.ok, true);
  assert.match(s1.receipt_id, /^KITE-[A-Z0-9]{8}$/);
  assert.equal(s2.receipt_id, s1.receipt_id);
  assert.equal(s2.deduplicated, true);
  assert.equal(env.SURVEY_DB.rows.length, 1);

  // Valid bug report stored exclusively in BUG_DB
  const bRes = await feedbackWorker.fetch(
    new Request('https://kite-feedback.duzgunlab.com/v1/bug', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        schema: 1,
        app_version: '0.3.13',
        description: 'Crash during render resize',
        diagnostics: { schema: 1, app_version: '0.3.13', os: 'macOS', arch: 'arm64', error_code: 'RENDER_DEVICE_LOST' },
        idempotency_key: 'bug_abcdef123456',
      }),
    }),
    env
  );
  assert.equal(bRes.status, 201);
  const bJson = await bRes.json();
  assert.match(bJson.receipt_id, /^KITE-[A-Z0-9]{8}$/);
  assert.equal(env.BUG_DB.rows.length, 1);

  // Admin KVKK deletion endpoint rejects unauthorized and deletes authorized
  const unauth = await feedbackWorker.fetch(
    new Request(`https://kite-feedback.duzgunlab.com/v1/admin/record?receipt_id=${s1.receipt_id}`, { method: 'DELETE' }),
    env
  );
  assert.equal(unauth.status, 401);

  const authDel = await feedbackWorker.fetch(
    new Request(`https://kite-feedback.duzgunlab.com/v1/admin/record?receipt_id=${s1.receipt_id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${env.ADMIN_TOKEN}` },
    }),
    env
  );
  assert.equal(authDel.status, 200);
  assert.equal(env.SURVEY_DB.rows.length, 0);

  // Kill switch pauses intake cleanly
  const paused = await feedbackWorker.fetch(survReq(), { ...env, FEEDBACK_ENABLED: '0' });
  assert.equal(paused.status, 503);

  // Voluntary lab registration: CORS, consent gate, honeypot, and KVKK deletion
  const preflight = await feedbackWorker.fetch(
    new Request('https://kite-feedback.duzgunlab.com/v1/lab-register', {
      method: 'OPTIONS',
      headers: { Origin: 'https://kitestudio.duzgunlab.com' },
    }),
    env
  );
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), 'https://kitestudio.duzgunlab.com');

  const noConsentLab = await feedbackWorker.fetch(
    new Request('https://kite-feedback.duzgunlab.com/v1/lab-register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://kitestudio.duzgunlab.com' },
      body: JSON.stringify({
        schema: 1,
        lab_name: 'Structural Lab',
        institution: 'Giresun University',
        country: 'TR',
        sector: 'academic',
        team_size: '2-5',
        contact_email: 'lab@example.edu',
        consent_contact: false,
        consent_public_listing: false,
        idempotency_key: 'lab_noconsent_1234',
      }),
    }),
    env
  );
  assert.equal(noConsentLab.status, 400);

  const validLab = await feedbackWorker.fetch(
    new Request('https://kite-feedback.duzgunlab.com/v1/lab-register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://kitestudio.duzgunlab.com' },
      body: JSON.stringify({
        schema: 1,
        lab_name: 'Duzgun Structural Lab',
        institution: 'Giresun University',
        country: 'TR',
        sector: 'academic',
        team_size: '2-5',
        contact_email: 'lab@example.edu',
        primary_workflows: ['docking', 'studio'],
        consent_contact: true,
        consent_public_listing: true,
        idempotency_key: 'lab_valid_12345678',
      }),
    }),
    env
  );
  assert.equal(validLab.status, 201);
  assert.equal(validLab.headers.get('access-control-allow-origin'), 'https://kitestudio.duzgunlab.com');
  const labJson = await validLab.json();
  assert.match(labJson.receipt_id, /^KITE-LAB-[A-Z0-9]{8}$/);

  const delLab = await feedbackWorker.fetch(
    new Request(`https://kite-feedback.duzgunlab.com/v1/admin/record?receipt_id=${labJson.receipt_id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${env.ADMIN_TOKEN}` },
    }),
    env
  );
  assert.equal(delLab.status, 200);
});

test('compact responsive topbar groups Project & Export into menus and wraps cleanly for low-res screens', () => {
  const projHtml = renderProjectTopbarControlsHtml();
  assert.match(projHtml, /id="btn-project-menu"/);
  assert.match(projHtml, /id="project-menu-pop"/);
  assert.match(projHtml, /id="btn-open-project"/);
  assert.match(projHtml, /id="btn-save-project"/);
  assert.match(projHtml, /id="btn-project-audit"/);

  const uiRoot = path.resolve(import.meta.dirname, '..');
  const wbSrc = readWorkbenchAllSources();
  const cssSrc = fs.readFileSync(path.join(uiRoot, 'src/styles/theme.css'), 'utf8');

  assert.match(wbSrc, /id="btn-export-menu"/);
  assert.match(wbSrc, /id="export-menu-pop"/);
  assert.match(wbSrc, /id="btn-ai-menu"/);
  assert.match(wbSrc, /id="ai-menu-pop"/);
  assert.match(wbSrc, /kite-badge-desktop-quiet/);
  assert.match(cssSrc, /@media \(max-width: 1180px\)/);
  assert.match(cssSrc, /\.kite-topbar-menu\s*\{/);
  assert.match(cssSrc, /\.kite-badge-desktop-quiet\s*\{\s*display:\s*none\s*!important;/);
  assert.match(cssSrc, /\.kite-select\s*\{[^}]*display:\s*inline-block;[^}]*text-align:\s*left;/s);
});

test('mobile viewer mode defines bottom bar, controls sheet, and places <=780px rules after base inspector/viewport layout', () => {
  const uiRoot = path.resolve(import.meta.dirname, '..');
  const wbSrc = readWorkbenchAllSources();
  const cssSrc = fs.readFileSync(path.join(uiRoot, 'src/styles/theme.css'), 'utf8');

  assert.match(wbSrc, /id="kite-mobile-bottom-bar"/);
  assert.match(wbSrc, /id="btn-mobile-controls-sheet"/);
  assert.match(wbSrc, /id="btn-mobile-sheet-close"/);
  assert.match(wbSrc, /kite-mobile-sheet-open/);

  const baseInspectorPos = cssSrc.indexOf('.kite-inspector {');
  const baseViewportPos = cssSrc.indexOf('.kite-viewport-wrap {');
  const mobileMediaPos = cssSrc.lastIndexOf('@media (max-width: 780px)');
  assert.ok(baseInspectorPos > 0 && baseViewportPos > 0, 'Base layout rules must exist');
  assert.ok(
    mobileMediaPos > baseInspectorPos && mobileMediaPos > baseViewportPos,
    'Mobile <= 780px viewer layout MUST appear after base .kite-inspector and .kite-viewport-wrap rules'
  );
});

test('external URL allowlist permits exact ChemRxiv DOI, all curated reference DOIs, and portal while blocking arbitrary DOIs', async () => {
  const { KiteBridge } = await import('../../bridge/src/bridge.js');
  const { REFERENCE_CATALOG } = await import('../src/methodsCitation.js');
  const opened = [];
  const origOpen = globalThis.open;
  const origWindow = globalThis.window;
  globalThis.open = (u) => {
    opened.push(u);
    return {};
  };
  globalThis.window = {
    open: globalThis.open,
    location: { search: '', href: 'https://app.kitestudio.duzgunlab.com/' },
  };
  try {
    const bridge = new KiteBridge({});
    assert.equal(await bridge.openExternalUrl('https://doi.org/10.26434/chemrxiv.15015297/v1'), true);
    assert.equal(await bridge.openExternalUrl('https://kitestudio.duzgunlab.com/#register-lab'), true);
    assert.equal(await bridge.openExternalUrl('https://github.com/zduzgun/KITE-STUDIO/blob/main/CITATION.cff'), true);
    // Every curated reference DOI / URL in REFERENCE_CATALOG must open cleanly
    for (const ref of Object.values(REFERENCE_CATALOG)) {
      const targetUrl = ref.doi ? `https://doi.org/${ref.doi}` : ref.url;
      if (!targetUrl) continue;
      assert.equal(
        await bridge.openExternalUrl(targetUrl),
        true,
        `Curated reference URL must be allowlisted: ${targetUrl}`
      );
    }
    assert.equal(await bridge.openExternalUrl('https://doi.org/10.26434/chemrxiv.99999999/v1'), false);
    assert.equal(await bridge.openExternalUrl('https://doi.org/10.26434/chemrxiv.15015297/v1evil'), false);
    assert.equal(await bridge.openExternalUrl('https://evil.example.com/phish'), false);
    assert.ok(opened.includes('https://doi.org/10.26434/chemrxiv.15015297/v1'));
    assert.ok(opened.includes('https://doi.org/10.1021/acs.jcim.1c00203'));
    assert.ok(opened.includes('https://kitestudio.duzgunlab.com/#register-lab'));

    const wt = new WasmTransport();
    assert.equal(await wt.openExternalUrl('https://doi.org/10.26434/chemrxiv.15015297/v1'), true);
    assert.equal(await wt.openExternalUrl('https://doi.org/10.1038/s41592-020-0731-1'), true);
    assert.equal(await wt.openExternalUrl('https://kitestudio.duzgunlab.com'), true);
    await assert.rejects(() => wt.openExternalUrl('https://doi.org/10.1000/other'));
  } finally {
    globalThis.open = origOpen;
    globalThis.window = origWindow;
  }
});

test('Methods & Citations Writer renders clickable DOI links and routes clicks via onOpenExternalUrl', async () => {
  const { bindMethodsWriterModal } = await import('../src/panels/methodsWriterModal.js');
  const refsEl = {
    style: {},
    innerHTML: '',
    listeners: {},
    addEventListener(type, fn) { this.listeners[type] = fn; },
  };
  const stub = () => ({
    style: {},
    textContent: '',
    value: '',
    dataset: {},
    classList: { toggle() {} },
    setAttribute() {},
    addEventListener() {},
  });
  const byId = {
    '#methods-writer-modal': stub(),
    '#btn-close-methods-writer': stub(),
    '#mw-ref-count-badge': stub(),
    '#mw-methods-text': stub(),
    '#mw-refs-formatted': refsEl,
    '#mw-refs-code': stub(),
    '#mw-status-line': stub(),
    '#btn-mw-copy-methods': stub(),
    '#btn-mw-copy-all': stub(),
    '#btn-mw-dl-bib': stub(),
    '#btn-mw-dl-ris': stub(),
    '#btn-mw-dl-md': stub(),
  };
  const mount = {
    querySelector: (sel) => byId[sel] || null,
    querySelectorAll: () => [],
  };
  const opened = [];
  const modal = bindMethodsWriterModal({
    mount,
    getSessionSnapshot: () => ({
      appVersion: '1.0.0-rc.2',
      complexId: '2HYY',
      dockingConfig: { pipeline: 'vina', scoring_function: 'vina', seed: 42 },
      dockingResult: { poses: [{ pose_id: 1, affinity_kcal: -10.5 }] },
    }),
    onOpenExternalUrl: (url) => {
      opened.push(url);
      return Promise.resolve(true);
    },
  });
  modal.open();
  assert.match(refsEl.innerHTML, /class="kite-doi-link"/);
  assert.match(refsEl.innerHTML, /data-mw-ref-url="https:\/\/doi\.org\/10\.26434\/chemrxiv\.15015297\/v1"/);
  assert.match(refsEl.innerHTML, /data-mw-ref-url="https:\/\/doi\.org\/10\.1021\/acs\.jcim\.1c00203"/);

  let prevented = false;
  refsEl.listeners.click({
    preventDefault() { prevented = true; },
    target: {
      closest: (sel) =>
        sel === '[data-mw-ref-url]'
          ? {
              getAttribute: (k) =>
                k === 'data-mw-ref-url' ? 'https://doi.org/10.1021/acs.jcim.1c00203' : null,
            }
          : null,
    },
  });
  assert.equal(prevented, true);
  assert.deepEqual(opened, ['https://doi.org/10.1021/acs.jcim.1c00203']);
});
