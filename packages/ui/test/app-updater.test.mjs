import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { readWorkbenchAllSources } from './testSourceHelper.mjs';

import {
  renderAppUpdateTopbarChipHtml,
  renderAppUpdateModalHtml,
  bindAppUpdateModal,
} from '../src/panels/appUpdateModal.js';

function createMiniElement(id = '', tag = 'div') {
  const listeners = new Map();
  const classes = new Set();
  const el = {
    id,
    tagName: tag.toUpperCase(),
    textContent: '',
    innerHTML: '',
    value: '',
    title: '',
    disabled: false,
    style: {},
    className: '',
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      contains: (c) => classes.has(c),
      toggle: (c, force) => {
        if (force === undefined) {
          if (classes.has(c)) classes.delete(c);
          else classes.add(c);
        } else if (force) {
          classes.add(c);
        } else {
          classes.delete(c);
        }
      },
    },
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

function createFakeMount() {
  const ids = [
    'btn-app-update',
    'app-update-modal',
    'btn-close-app-update-modal',
    'btn-app-update-recheck',
    'app-update-status-badge',
    'app-update-current-ver',
    'app-update-latest-ver',
    'app-update-platform',
    'app-update-published',
    'app-update-summary-callout',
    'app-update-notes-card',
    'app-update-release-title',
    'app-update-release-notes',
    'app-update-sha-badge',
    'app-update-asset-select',
    'app-update-asset-size',
    'app-update-asset-sha',
    'btn-app-update-download',
    'btn-app-update-open',
    'btn-app-update-reveal',
    'btn-app-update-github',
    'app-update-download-status',
    'app-update-startup-footer',
    'app-update-startup-hint',
    'btn-app-update-skip',
    'btn-app-update-later',
    'btn-app-update-now',
    'app-update-auto-check',
    'app-update-auto-check-label',
    'app-update-skipped-hint',
  ];
  const map = new Map(ids.map((id) => [id, createMiniElement(id)]));
  return {
    map,
    querySelector(sel) {
      if (sel.startsWith('#')) return map.get(sel.slice(1)) || null;
      return null;
    },
  };
}

test('app update chip & modal HTML render cleanly', () => {
  const chip = renderAppUpdateTopbarChipHtml({ currentVersion: '0.5.0' });
  assert.match(chip, /id="btn-app-update"/);
  assert.match(chip, />v0\.5\.0</);

  const modal = renderAppUpdateModalHtml();
  assert.match(modal, /id="app-update-modal"/);
  assert.match(modal, /KITE Studio Updates/);
  assert.match(modal, /Download &amp; Verify/);
});

test('app updater lifecycle: silent check, safe release notes, SHA-256 download, and installer launch', async () => {
  const mount = createFakeMount();
  const downloadedReqs = [];
  const openedPaths = [];
  const revealedFolders = [];
  const openedUrls = [];

  const mockReport = {
    current_version: '0.3.9',
    latest_version: '0.5.0',
    latest_tag: 'v0.5.0',
    update_available: true,
    release_name: 'KITE Studio v0.5.0',
    release_url: 'https://github.com/zduzgun/KITE-STUDIO/releases/tag/v0.5.0',
    published_at: '2026-12-30T10:00:00Z',
    release_notes: 'Renamed AI Assistant & <script>alert(1)</script> safe text check.',
    platform_key: 'macos-aarch64',
    recommended_asset: {
      name: 'KITE.Studio_0.5.0_universal.dmg',
      label: 'macOS Universal Installer (.dmg)',
      download_url:
        'https://github.com/zduzgun/KITE-STUDIO/releases/download/v0.5.0/KITE.Studio_0.5.0_universal.dmg',
      size_bytes: 42 * 1024 * 1024,
      sha256: 'a'.repeat(64),
      recommended: true,
    },
    platform_assets: [
      {
        name: 'KITE.Studio_0.5.0_universal.dmg',
        label: 'macOS Universal Installer (.dmg)',
        download_url:
          'https://github.com/zduzgun/KITE-STUDIO/releases/download/v0.5.0/KITE.Studio_0.5.0_universal.dmg',
        size_bytes: 42 * 1024 * 1024,
        sha256: 'a'.repeat(64),
        recommended: true,
      },
    ],
  };

  const ctrl = bindAppUpdateModal({
    mount,
    transportKind: 'tauri-ipc',
    onCheckAppUpdate: async () => mockReport,
    onDownloadAppUpdate: async (req) => {
      downloadedReqs.push(req);
      return {
        asset_name: req.asset_name,
        saved_path: '/Users/demo/Downloads/KITE-STUDIO-Updates/v0.5.0/KITE.Studio_0.5.0_universal.dmg',
        folder_path: '/Users/demo/Downloads/KITE-STUDIO-Updates/v0.5.0',
        bytes_written: 42 * 1024 * 1024,
        sha256_actual: 'a'.repeat(64),
        sha256_verified: true,
      };
    },
    onOpenDownloadedUpdate: async (p) => {
      openedPaths.push(p);
      return true;
    },
    onOpenOutputFolder: async (f) => {
      revealedFolders.push(f);
      return true;
    },
    onOpenExternalUrl: (u) => {
      openedUrls.push(u);
    },
  });

  assert.equal(mount.map.get('btn-app-update').textContent, 'v1.0.0-alpha.4');
  assert.equal(mount.map.get('btn-app-update').classList.contains('has-update'), false);

  await ctrl.checkNow({ silent: true });

  assert.equal(mount.map.get('btn-app-update').textContent, '↑ v0.5.0');
  assert.equal(mount.map.get('btn-app-update').classList.contains('has-update'), true);
  assert.equal(
    mount.map.get('app-update-release-notes').textContent,
    mockReport.release_notes
  );
  assert.equal(mount.map.get('app-update-release-notes').innerHTML, '');

  mount.map.get('btn-app-update').click();
  assert.equal(ctrl.getState().modalOpen, true);

  mount.map.get('btn-app-update-download').click();
  await new Promise((r) => setTimeout(r, 10));

  assert.equal(downloadedReqs.length, 1);
  assert.equal(downloadedReqs[0].asset_name, 'KITE.Studio_0.5.0_universal.dmg');
  assert.equal(downloadedReqs[0].expected_sha256, 'a'.repeat(64));
  assert.equal(mount.map.get('btn-app-update-open').style.display, '');
  assert.equal(mount.map.get('btn-app-update-reveal').style.display, '');
  assert.match(mount.map.get('app-update-download-status').textContent, /SHA-256 verified/);

  mount.map.get('btn-app-update-open').click();
  mount.map.get('btn-app-update-reveal').click();
  mount.map.get('btn-app-update-github').click();
  await new Promise((r) => setTimeout(r, 10));

  assert.equal(openedPaths.length, 1);
  assert.equal(revealedFolders.length, 1);
  assert.equal(openedUrls[0], mockReport.release_url);
  ctrl.dispose();
});

test('silent background update check swallows offline network errors without noisy UI state', async () => {
  const mount = createFakeMount();
  const ctrl = bindAppUpdateModal({
    mount,
    transportKind: 'tauri-ipc',
    onCheckAppUpdate: async () => {
      throw new Error('offline');
    },
  });

  const res = await ctrl.checkNow({ silent: true, promptOnUpdate: true });
  assert.equal(res, null);
  assert.equal(ctrl.getState().lastError, null);
  assert.equal(ctrl.getState().modalOpen, false);
  assert.equal(ctrl.getState().startupPromptActive, false);
  assert.equal(mount.map.get('btn-app-update').classList.contains('has-update'), false);
  ctrl.dispose();
});

test('startup check blocks dismissal until user explicitly chooses Update Now or Later', async () => {
  const mount = createFakeMount();
  const downloaded = [];
  const opened = [];

  const updateReport = {
    current_version: '0.3.10',
    latest_version: '0.3.11',
    latest_tag: 'v0.3.11',
    update_available: true,
    release_name: 'KITE Studio v0.3.11',
    release_url: 'https://github.com/zduzgun/KITE-STUDIO/releases/tag/v0.3.11',
    published_at: '2026-12-27T09:00:00Z',
    release_notes: '5 beta-test fixes.',
    platform_key: 'macos-aarch64',
    recommended_asset: {
      name: 'KITE.Studio_0.3.11_universal.dmg',
      label: 'macOS Universal Installer (.dmg)',
      download_url:
        'https://github.com/zduzgun/KITE-STUDIO/releases/download/v0.3.11/KITE.Studio_0.3.11_universal.dmg',
      size_bytes: 36 * 1024 * 1024,
      sha256: 'b'.repeat(64),
      recommended: true,
    },
    platform_assets: [
      {
        name: 'KITE.Studio_0.3.11_universal.dmg',
        label: 'macOS Universal Installer (.dmg)',
        download_url:
          'https://github.com/zduzgun/KITE-STUDIO/releases/download/v0.3.11/KITE.Studio_0.3.11_universal.dmg',
        size_bytes: 36 * 1024 * 1024,
        sha256: 'b'.repeat(64),
        recommended: true,
      },
    ],
  };

  const ctrl = bindAppUpdateModal({
    mount,
    transportKind: 'tauri-ipc',
    onCheckAppUpdate: async () => updateReport,
    onDownloadAppUpdate: async (req) => {
      downloaded.push(req);
      return {
        asset_name: req.asset_name,
        saved_path: '/Users/demo/Downloads/KITE-STUDIO-Updates/v0.3.11/KITE.Studio_0.3.11_universal.dmg',
        folder_path: '/Users/demo/Downloads/KITE-STUDIO-Updates/v0.3.11',
        bytes_written: 36 * 1024 * 1024,
        sha256_actual: 'b'.repeat(64),
        sha256_verified: true,
      };
    },
    onOpenDownloadedUpdate: async (p) => {
      opened.push(p);
      return true;
    },
  });

  await ctrl.checkNow({ silent: true, promptOnUpdate: true });

  assert.equal(ctrl.getState().modalOpen, true);
  assert.equal(ctrl.getState().startupPromptActive, true);
  assert.equal(mount.map.get('btn-close-app-update-modal').style.display, 'none');
  assert.equal(mount.map.get('app-update-startup-footer').style.display, 'flex');
  assert.equal(mount.map.get('btn-app-update-now').textContent, 'Update Now');
  assert.equal(mount.map.get('btn-app-update-later').textContent, 'Later');

  // Backdrop click and non-forced closeModal MUST NOT dismiss startup prompt
  mount.map.get('app-update-modal').click();
  ctrl.closeModal();
  assert.equal(ctrl.getState().modalOpen, true);
  assert.equal(ctrl.getState().startupPromptActive, true);

  // Clicking Update Now downloads & verifies, then morphs button to Open Installer
  mount.map.get('btn-app-update-now').click();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(downloaded.length, 1);
  assert.equal(mount.map.get('btn-app-update-now').textContent, 'Open Installer');
  assert.equal(mount.map.get('btn-app-update-later').textContent, 'Continue to App');

  mount.map.get('btn-app-update-now').click();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(opened.length, 1);

  // Explicit Later / Continue to App cleanly closes startup prompt
  mount.map.get('btn-app-update-later').click();
  assert.equal(ctrl.getState().modalOpen, false);
  assert.equal(ctrl.getState().startupPromptActive, false);
  assert.equal(mount.map.get('btn-app-update').textContent, '↑ v0.3.11');
  ctrl.dispose();
});

test('startup check stays hidden when app is already up to date', async () => {
  const mount = createFakeMount();
  const ctrl = bindAppUpdateModal({
    mount,
    transportKind: 'tauri-ipc',
    onCheckAppUpdate: async () => ({
      current_version: '1.0.0',
      latest_version: '1.0.0',
      latest_tag: 'v1.0.0',
      update_available: false,
      release_name: 'KITE Studio v1.0.0',
      release_url: 'https://github.com/zduzgun/KITE-STUDIO/releases/tag/v1.0.0',
      release_notes: '',
      platform_key: 'macos-aarch64',
      recommended_asset: null,
      platform_assets: [],
    }),
  });

  await ctrl.checkNow({ silent: true, promptOnUpdate: true });
  assert.equal(ctrl.getState().modalOpen, false);
  assert.equal(ctrl.getState().startupPromptActive, false);
  assert.equal(mount.map.get('btn-app-update').textContent, 'v1.0.0');
  ctrl.dispose();
});

test('user-facing UI sources use trademark-safe AI Assistant label (zero Co-Pilot strings)', () => {
  const uiRoot = path.resolve(import.meta.dirname, '..');
  const workbenchSrc = readWorkbenchAllSources();
  const panelSrc = fs.readFileSync(path.join(uiRoot, 'src/panels/copilotPanel.js'), 'utf8');

  assert.match(workbenchSrc, /✦ AI Assistant/);
  assert.doesNotMatch(workbenchSrc, /AI Co-Pilot/i);
  assert.match(panelSrc, /KITE AI Assistant/);
  assert.doesNotMatch(panelSrc, /AI Co-Pilot/i);
});

test('Skip This Version, auto-check toggle, and enterprise offline lock behave cleanly', async () => {
  const store = new Map();
  const storage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
  const mount = createFakeMount();
  let checkCalls = 0;
  const ctrl = bindAppUpdateModal({
    mount,
    transportKind: 'tauri-ipc',
    storage,
    onCheckAppUpdate: async () => {
      checkCalls += 1;
      return {
        current_version: '0.3.12',
        latest_version: '0.3.13',
        latest_tag: 'v0.3.13',
        update_available: true,
        release_name: 'KITE Studio v0.3.13',
        release_url: 'https://github.com/zduzgun/KITE-STUDIO/releases/tag/v0.3.13',
        release_notes: 'Update test',
        platform_key: 'macos-aarch64',
        recommended_asset: null,
        platform_assets: [],
      };
    },
  });

  // First startup check opens modal -> user clicks Skip This Version
  await ctrl.checkNow({ silent: true, promptOnUpdate: true });
  assert.equal(ctrl.getState().modalOpen, true);
  assert.equal(ctrl.getState().lastStartupPromptShown, true);
  mount.map.get('btn-app-update-skip').click();
  assert.equal(ctrl.getState().modalOpen, false);
  assert.equal(ctrl.getState().skippedVersion, '0.3.13');

  // Next startup check for same skipped version does NOT reopen startup prompt
  await ctrl.checkNow({ silent: true, promptOnUpdate: true });
  assert.equal(ctrl.getState().modalOpen, false);
  assert.equal(ctrl.getState().lastStartupPromptShown, false);

  // Turning off auto-check prevents silent startup fetch completely
  const prevCalls = checkCalls;
  mount.map.get('app-update-auto-check').checked = false;
  mount.map.get('app-update-auto-check').trigger('change');
  await ctrl.checkNow({ silent: true, promptOnUpdate: true });
  assert.equal(checkCalls, prevCalls);

  // Enterprise offline policy locks toggle and blocks manual checks
  ctrl.setOfflinePolicyStatus({ offline_enforced: true, source: 'env' });
  assert.equal(mount.map.get('app-update-auto-check').disabled, true);
  assert.match(mount.map.get('app-update-auto-check-label').textContent, /Disabled by administrator/);
  await ctrl.checkNow({ silent: false });
  assert.equal(checkCalls, prevCalls);
  ctrl.dispose();
});

test('AppUpdateModal fails closed when release asset lacks SHA-256 checksum or returns sha256_verified=false', async () => {
  const mount = createFakeMount();
  const downloaded = [];
  const opened = [];
  const externalUrls = [];

  const noShaReport = {
    current_version: '1.0.0-alpha.4',
    latest_version: '1.0.0-beta.1',
    latest_tag: 'v1.0.0-beta.1',
    update_available: true,
    prerelease: true,
    release_name: 'KITE Studio v1.0.0-beta.1',
    release_url: 'https://github.com/zduzgun/KITE-STUDIO/releases/tag/v1.0.0-beta.1',
    release_notes: 'Beta release',
    platform_key: 'macos-aarch64',
    recommended_asset: {
      name: 'KITE.Studio_1.0.0-beta.1_universal.dmg',
      label: 'macOS Universal Installer (.dmg)',
      download_url:
        'https://github.com/zduzgun/KITE-STUDIO/releases/download/v1.0.0-beta.1/KITE.Studio_1.0.0-beta.1_universal.dmg',
      size_bytes: 42 * 1024 * 1024,
      sha256: null,
      recommended: true,
    },
    platform_assets: [
      {
        name: 'KITE.Studio_1.0.0-beta.1_universal.dmg',
        label: 'macOS Universal Installer (.dmg)',
        download_url:
          'https://github.com/zduzgun/KITE-STUDIO/releases/download/v1.0.0-beta.1/KITE.Studio_1.0.0-beta.1_universal.dmg',
        size_bytes: 42 * 1024 * 1024,
        sha256: null,
        recommended: true,
      },
    ],
  };

  const ctrl = bindAppUpdateModal({
    mount,
    transportKind: 'tauri-ipc',
    onCheckAppUpdate: async () => noShaReport,
    onDownloadAppUpdate: async (req) => {
      downloaded.push(req);
      return {
        asset_name: req.asset_name,
        saved_path: '/tmp/unverified.dmg',
        sha256_actual: 'c'.repeat(64),
        sha256_verified: false,
      };
    },
    onOpenDownloadedUpdate: async (p, sha) => {
      opened.push({ p, sha });
      return true;
    },
    onOpenExternalUrl: (u) => externalUrls.push(u),
  });

  await ctrl.checkNow({ silent: false, promptOnUpdate: true });
  assert.equal(mount.map.get('btn-app-update-download').disabled, true);
  assert.equal(mount.map.get('btn-app-update-now').textContent, 'Open Release Page');
  mount.map.get('btn-app-update-now').click();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(downloaded.length, 0);
  assert.equal(opened.length, 0);
  assert.equal(externalUrls.length, 1);
  ctrl.dispose();
});
