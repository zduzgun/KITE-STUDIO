import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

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
  const chip = renderAppUpdateTopbarChipHtml({ currentVersion: '0.3.11' });
  assert.match(chip, /id="btn-app-update"/);
  assert.match(chip, />v0\.3\.11</);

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
    latest_version: '0.4.0',
    latest_tag: 'v0.4.0',
    update_available: true,
    release_name: 'KITE Studio v0.4.0',
    release_url: 'https://github.com/zduzgun/KITE-STUDIO/releases/tag/v0.4.0',
    published_at: '2026-12-30T10:00:00Z',
    release_notes: 'Renamed AI Assistant & <script>alert(1)</script> safe text check.',
    platform_key: 'macos-aarch64',
    recommended_asset: {
      name: 'KITE.Studio_0.4.0_universal.dmg',
      label: 'macOS Universal Installer (.dmg)',
      download_url:
        'https://github.com/zduzgun/KITE-STUDIO/releases/download/v0.4.0/KITE.Studio_0.4.0_universal.dmg',
      size_bytes: 42 * 1024 * 1024,
      sha256: 'a'.repeat(64),
      recommended: true,
    },
    platform_assets: [
      {
        name: 'KITE.Studio_0.4.0_universal.dmg',
        label: 'macOS Universal Installer (.dmg)',
        download_url:
          'https://github.com/zduzgun/KITE-STUDIO/releases/download/v0.4.0/KITE.Studio_0.4.0_universal.dmg',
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
        saved_path: '/Users/demo/Downloads/KITE-STUDIO-Updates/v0.4.0/KITE.Studio_0.4.0_universal.dmg',
        folder_path: '/Users/demo/Downloads/KITE-STUDIO-Updates/v0.4.0',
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

  assert.equal(mount.map.get('btn-app-update').textContent, 'v0.3.11');
  assert.equal(mount.map.get('btn-app-update').classList.contains('has-update'), false);

  await ctrl.checkNow({ silent: true });

  assert.equal(mount.map.get('btn-app-update').textContent, '↑ v0.4.0');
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
  assert.equal(downloadedReqs[0].asset_name, 'KITE.Studio_0.4.0_universal.dmg');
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

  const res = await ctrl.checkNow({ silent: true });
  assert.equal(res, null);
  assert.equal(ctrl.getState().lastError, null);
  assert.equal(mount.map.get('btn-app-update').classList.contains('has-update'), false);
  ctrl.dispose();
});

test('user-facing UI sources use trademark-safe AI Assistant label (zero Co-Pilot strings)', () => {
  const uiRoot = path.resolve(import.meta.dirname, '..');
  const workbenchSrc = fs.readFileSync(path.join(uiRoot, 'src/workbench.js'), 'utf8');
  const panelSrc = fs.readFileSync(path.join(uiRoot, 'src/panels/copilotPanel.js'), 'utf8');

  assert.match(workbenchSrc, /✦ AI Assistant/);
  assert.doesNotMatch(workbenchSrc, /AI Co-Pilot/i);
  assert.match(panelSrc, /KITE AI Assistant/);
  assert.doesNotMatch(panelSrc, /AI Co-Pilot/i);
});
