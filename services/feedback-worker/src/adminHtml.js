// SPDX-License-Identifier: Apache-2.0
// Zero-dependency private Admin Inbox UI served at GET /admin.
//
// Security invariants:
// - Never embeds ADMIN_TOKEN in HTML/JS; maintainer pastes token at runtime (stored in sessionStorage only).
// - Uses a per-request CSP nonce (no unsafe-inline scripts, frame-ancestors 'none', connect-src 'self').
// - Zero innerHTML on untrusted D1 fields: every record field is rendered strictly via textContent / DOM APIs.
// - Copy GitHub Issue Draft explicitly excludes private contact_email to prevent accidental PII disclosure.

function randomNonce() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

export function renderAdminInboxResponse() {
  const nonce = randomNonce();
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex,nofollow" />
  <title>KITE Studio — Private Feedback &amp; Bug Inbox</title>
  <style>
    :root {
      --bg: #f5f7fa;
      --surface: #ffffff;
      --surface-alt: #f8fafc;
      --border: #d6dde8;
      --ink: #16202e;
      --muted: #526072;
      --accent: #0b63ce;
      --accent-soft: #e8f1fc;
      --ok: #0f766e;
      --ok-soft: #e6f6f4;
      --warn: #b45309;
      --warn-soft: #fef3c7;
      --danger: #b91c1c;
      --danger-soft: #fee2e2;
      --radius: 10px;
      --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      --sans: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: var(--sans);
      background: var(--bg);
      color: var(--ink);
      font-size: 14px;
      line-height: 1.45;
    }
    .topbar {
      background: var(--surface);
      border-bottom: 1px solid var(--border);
      padding: 12px 20px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
      position: sticky;
      top: 0;
      z-index: 10;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
      font-weight: 700;
      font-size: 15px;
    }
    .brand-dot {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: var(--accent);
      display: inline-block;
    }
    .badge {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 600;
      border: 1px solid var(--border);
      background: var(--surface-alt);
      color: var(--muted);
    }
    .badge.accent { background: var(--accent-soft); border-color: #bfd7f8; color: var(--accent); }
    .badge.ok { background: var(--ok-soft); border-color: #a7e3dc; color: var(--ok); }
    .badge.warn { background: var(--warn-soft); border-color: #f6d38b; color: var(--warn); }
    .badge.danger { background: var(--danger-soft); border-color: #f5b4b4; color: var(--danger); }
    .mono { font-family: var(--mono); }
    .container {
      max-width: 1180px;
      margin: 20px auto;
      padding: 0 18px 40px;
    }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 16px;
    }
    .login-wrap {
      max-width: 460px;
      margin: 64px auto;
    }
    .login-wrap h1 {
      margin: 0 0 6px;
      font-size: 19px;
    }
    .muted { color: var(--muted); }
    .field { display: flex; flex-direction: column; gap: 6px; margin-top: 14px; }
    .field label { font-size: 12px; font-weight: 600; color: var(--muted); }
    .input-row { display: flex; gap: 8px; }
    input[type="password"], input[type="text"], input[type="search"] {
      width: 100%;
      padding: 9px 11px;
      border: 1px solid var(--border);
      border-radius: 7px;
      font-size: 13px;
      color: var(--ink);
      background: var(--surface);
    }
    input:focus { outline: 2px solid var(--accent-soft); border-color: var(--accent); }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      padding: 7px 12px;
      border-radius: 7px;
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--ink);
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
    }
    .btn:hover:not(:disabled) { background: var(--surface-alt); }
    .btn:disabled { opacity: 0.55; cursor: not-allowed; }
    .btn.primary { background: var(--accent); border-color: var(--accent); color: #ffffff; }
    .btn.primary:hover:not(:disabled) { background: #0952ab; }
    .btn.ok { background: var(--ok-soft); border-color: #a7e3dc; color: var(--ok); }
    .btn.warn { background: var(--warn-soft); border-color: #f6d38b; color: var(--warn); }
    .btn.danger { background: var(--danger-soft); border-color: #f5b4b4; color: var(--danger); }
    .btn.sm { padding: 4px 9px; font-size: 12px; }
    .btn.active { background: var(--accent-soft); border-color: var(--accent); color: var(--accent); }
    .notice {
      margin-top: 12px;
      padding: 9px 12px;
      border-radius: 7px;
      font-size: 12.5px;
      border: 1px solid var(--border);
      background: var(--surface-alt);
    }
    .notice.ok { background: var(--ok-soft); border-color: #a7e3dc; color: var(--ok); }
    .notice.danger { background: var(--danger-soft); border-color: #f5b4b4; color: var(--danger); }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
      gap: 12px;
      margin-bottom: 16px;
    }
    .kpi {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 12px 14px;
    }
    .kpi-label { font-size: 11.5px; font-weight: 600; color: var(--muted); text-transform: uppercase; letter-spacing: 0.03em; }
    .kpi-val { font-size: 24px; font-weight: 700; margin-top: 4px; color: var(--ink); }
    .tabs-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
      margin-bottom: 14px;
    }
    .tab-group { display: flex; gap: 6px; flex-wrap: wrap; }
    .toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
      margin-bottom: 14px;
    }
    .search-box { max-width: 320px; flex: 1 1 220px; }
    .list { display: flex; flex-direction: column; gap: 12px; }
    .item-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 14px 16px;
    }
    .item-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      margin-bottom: 8px;
    }
    .pill-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .desc-box {
      background: var(--surface-alt);
      border: 1px solid var(--border);
      border-radius: 7px;
      padding: 10px 12px;
      white-space: pre-wrap;
      word-break: break-word;
      font-size: 13.5px;
      margin: 8px 0;
    }
    .meta-row {
      display: flex;
      align-items: center;
      gap: 12px;
      flex-wrap: wrap;
      font-size: 12.5px;
      color: var(--muted);
      margin: 6px 0;
    }
    details.diag-details {
      margin: 8px 0;
      border: 1px solid var(--border);
      border-radius: 7px;
      padding: 6px 10px;
      background: var(--surface-alt);
    }
    details.diag-details summary {
      cursor: pointer;
      font-size: 12px;
      font-weight: 600;
      color: var(--accent);
    }
    pre.diag-pre {
      margin: 8px 0 2px;
      padding: 10px;
      background: #0f172a;
      color: #e2e8f0;
      border-radius: 6px;
      overflow-x: auto;
      font-family: var(--mono);
      font-size: 12px;
      line-height: 1.4;
    }
    .actions-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      margin-top: 10px;
      padding-top: 10px;
      border-top: 1px solid #e6ebf2;
    }
    .actions-left, .actions-right { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .table-wrap {
      overflow-x: auto;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 13px;
    }
    th, td {
      text-align: left;
      padding: 9px 12px;
      border-bottom: 1px solid #e6ebf2;
      vertical-align: top;
    }
    th {
      background: var(--surface-alt);
      font-size: 11.5px;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      color: var(--muted);
    }
    tr:last-child td { border-bottom: none; }
    .empty {
      padding: 28px 16px;
      text-align: center;
      color: var(--muted);
      background: var(--surface);
      border: 1px dashed var(--border);
      border-radius: var(--radius);
    }
    .hidden { display: none !important; }
    a.ext-link { color: var(--accent); text-decoration: none; }
    a.ext-link:hover { text-decoration: underline; }
    .toast {
      position: fixed;
      right: 18px;
      bottom: 18px;
      background: #16202e;
      color: #ffffff;
      padding: 10px 14px;
      border-radius: 8px;
      font-size: 12.5px;
      box-shadow: 0 8px 24px rgba(15, 23, 42, 0.22);
      z-index: 40;
    }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="brand">
      <span class="brand-dot" aria-hidden="true"></span>
      <span>KITE Studio Admin Inbox</span>
      <span class="badge mono">kite-feedback.duzgunlab.com</span>
      <span class="badge ok">Private D1 · Zero-IP</span>
    </div>
    <div id="topbar-actions" class="pill-row hidden">
      <button id="btn-refresh" class="btn sm" type="button">Refresh</button>
      <button id="btn-sign-out" class="btn sm danger" type="button">Sign Out</button>
    </div>
  </header>

  <main class="container">
    <section id="login-view" class="card login-wrap">
      <h1>Maintainer Sign In</h1>
      <p class="muted" style="margin:0;">
        Enter your Cloudflare <code>ADMIN_TOKEN</code> to view private bug reports, surveys, and verified lab registrations.
        The token stays only in this tab&rsquo;s <code>sessionStorage</code> and is cleared on tab close.
      </p>
      <form id="login-form" autocomplete="off">
        <div class="field">
          <label for="token-input">ADMIN_TOKEN</label>
          <div class="input-row">
            <input id="token-input" type="password" placeholder="Paste ADMIN_TOKEN..." autocomplete="off" spellcheck="false" required />
            <button id="btn-toggle-token" class="btn" type="button">Show</button>
          </div>
        </div>
        <div style="margin-top:14px;display:flex;gap:8px;align-items:center;">
          <button id="btn-sign-in" class="btn primary" type="submit">Unlock Inbox</button>
        </div>
        <div id="login-error" class="notice danger hidden" role="alert"></div>
      </form>
    </section>

    <section id="app-view" class="hidden">
      <div class="kpi-grid">
        <div class="kpi"><div class="kpi-label">New Bugs</div><div class="kpi-val" id="kpi-bugs-new">0</div></div>
        <div class="kpi"><div class="kpi-label">Total Bugs</div><div class="kpi-val" id="kpi-bugs-total">0</div></div>
        <div class="kpi"><div class="kpi-label">Surveys</div><div class="kpi-val" id="kpi-surveys-total">0</div></div>
        <div class="kpi"><div class="kpi-label">Lab Registrations</div><div class="kpi-val" id="kpi-labs-total">0</div></div>
      </div>

      <div class="tabs-bar">
        <div class="tab-group" role="tablist">
          <button id="tab-bugs" class="btn active" type="button" role="tab">Bug Reports</button>
          <button id="tab-surveys" class="btn" type="button" role="tab">Surveys</button>
          <button id="tab-labs" class="btn" type="button" role="tab">Labs</button>
        </div>
        <span id="last-sync" class="muted" style="font-size:12px;"></span>
      </div>

      <div id="global-error" class="notice danger hidden" role="alert"></div>

      <section id="panel-bugs">
        <div class="toolbar">
          <div class="pill-row" id="bug-status-filters">
            <button class="btn sm active" data-status="all" type="button">All</button>
            <button class="btn sm" data-status="new" type="button">New</button>
            <button class="btn sm" data-status="triaged" type="button">Triaged</button>
            <button class="btn sm" data-status="resolved" type="button">Resolved</button>
          </div>
          <input id="bug-search" class="search-box" type="search" placeholder="Filter by receipt ID, version, error code, or text..." />
        </div>
        <div id="bugs-list" class="list"></div>
      </section>

      <section id="panel-surveys" class="hidden">
        <div id="survey-cat-pills" class="pill-row" style="margin-bottom:12px;"></div>
        <div id="surveys-host"></div>
      </section>

      <section id="panel-labs" class="hidden">
        <div id="labs-list" class="list"></div>
      </section>
    </section>
  </main>

  <div id="toast" class="toast hidden" role="status" aria-live="polite"></div>

  <script nonce="${nonce}">
    (function () {
      'use strict';
      const STORAGE_KEY = 'kite_admin_token';
      const state = {
        token: '',
        activeTab: 'bugs',
        bugStatusFilter: 'all',
        bugSearch: '',
        bugs: [],
        bugCounts: { new: 0, triaged: 0, resolved: 0 },
        surveys: [],
        surveyByCategory: [],
        labs: [],
        pendingDeleteId: null,
      };

      const $ = (id) => document.getElementById(id);
      let toastTimer = null;
      let activeAbort = null;

      function showToast(msg) {
        const t = $('toast');
        if (!t) return;
        t.textContent = String(msg || '');
        t.classList.remove('hidden');
        if (toastTimer) clearTimeout(toastTimer);
        toastTimer = setTimeout(() => t.classList.add('hidden'), 2600);
      }

      function el(tag, opts, children) {
        const node = document.createElement(tag);
        if (opts) {
          if (opts.className) node.className = opts.className;
          if (opts.text !== undefined) node.textContent = String(opts.text);
          if (opts.type) node.type = opts.type;
          if (opts.title) node.title = opts.title;
          if (opts.disabled) node.disabled = true;
          if (opts.href && /^https:\\/\\//i.test(opts.href)) {
            node.href = opts.href;
            node.target = '_blank';
            node.rel = 'noopener noreferrer';
          }
          if (opts.onClick) node.addEventListener('click', opts.onClick);
        }
        if (Array.isArray(children)) {
          for (const child of children) {
            if (child) node.appendChild(child);
          }
        }
        return node;
      }

      function clearNode(node) {
        while (node.firstChild) node.removeChild(node.firstChild);
      }

      function setGlobalError(msg) {
        const box = $('global-error');
        if (!msg) {
          box.classList.add('hidden');
          box.textContent = '';
        } else {
          box.textContent = String(msg);
          box.classList.remove('hidden');
        }
      }

      function signOut(reason) {
        if (activeAbort) {
          try { activeAbort.abort(); } catch {}
          activeAbort = null;
        }
        state.token = '';
        state.pendingDeleteId = null;
        state.bugs = [];
        state.bugCounts = { new: 0, triaged: 0, resolved: 0 };
        state.surveys = [];
        state.surveyByCategory = [];
        state.labs = [];
        state.bugSearch = '';
        clearNode($('bugs-list'));
        clearNode($('surveys-host'));
        clearNode($('survey-cat-pills'));
        clearNode($('labs-list'));
        try { sessionStorage.removeItem(STORAGE_KEY); } catch {}
        $('app-view').classList.add('hidden');
        $('topbar-actions').classList.add('hidden');
        $('login-view').classList.remove('hidden');
        $('token-input').value = '';
        setGlobalError('');
        const err = $('login-error');
        if (reason) {
          err.textContent = reason;
          err.classList.remove('hidden');
        } else {
          err.classList.add('hidden');
          err.textContent = '';
        }
      }

      async function apiFetch(path, options) {
        if (!activeAbort) activeAbort = new AbortController();
        const opts = Object.assign({ method: 'GET', headers: {}, signal: activeAbort.signal }, options || {});
        opts.headers = Object.assign({}, opts.headers, {
          Authorization: 'Bearer ' + state.token,
          Accept: 'application/json',
        });
        const resp = await fetch(path, opts);
        if (resp.status === 401) {
          signOut('Unauthorized: invalid or expired ADMIN_TOKEN.');
          throw new Error('Unauthorized');
        }
        const data = await resp.json().catch(() => ({ ok: false, error: 'Invalid JSON response' }));
        if (!resp.ok || data.ok === false) {
          throw new Error(data.error || ('HTTP ' + resp.status));
        }
        return data;
      }

      function statusBadgeClass(st) {
        if (st === 'resolved') return 'badge ok';
        if (st === 'triaged') return 'badge warn';
        return 'badge accent';
      }

      function buildGithubDraft(bug) {
        const lines = [
          '### KITE Studio Bug Report (' + (bug.receipt_id || 'N/A') + ')',
          '- **App version:** ' + (bug.app_version || 'unknown'),
          '- **Error code:** ' + (bug.error_code || 'none'),
          '- **Reported (UTC):** ' + (bug.created_at || 'unknown'),
          '',
          '### User Description',
          String(bug.description || '(No description provided)'),
        ];
        if (bug.diagnostics && typeof bug.diagnostics === 'object') {
          lines.push('', '### Sanitized Diagnostics (allowlist only)', '\`\`\`json', JSON.stringify(bug.diagnostics, null, 2), '\`\`\`');
        }
        return lines.join('\\n');
      }

      async function copyText(text, label) {
        try {
          await navigator.clipboard.writeText(text);
          showToast(label || 'Copied to clipboard');
        } catch {
          showToast('Clipboard blocked — select text manually');
        }
      }

      async function updateBugStatus(receiptId, nextStatus) {
        setGlobalError('');
        try {
          await apiFetch('/v1/admin/bug', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ receipt_id: receiptId, status: nextStatus }),
          });
          showToast(receiptId + ' marked ' + nextStatus);
          await refreshAll();
        } catch (err) {
          if (err.message !== 'Unauthorized') setGlobalError(err.message);
        }
      }

      async function toggleLabVerified(receiptId, nextVerified) {
        setGlobalError('');
        try {
          await apiFetch('/v1/admin/lab', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ receipt_id: receiptId, verified: nextVerified }),
          });
          showToast(receiptId + (nextVerified ? ' verified' : ' unverified'));
          await refreshAll();
        } catch (err) {
          if (err.message !== 'Unauthorized') setGlobalError(err.message);
        }
      }

      async function deleteRecord(receiptId) {
        setGlobalError('');
        try {
          await apiFetch('/v1/admin/record?receipt_id=' + encodeURIComponent(receiptId), {
            method: 'DELETE',
          });
          state.pendingDeleteId = null;
          showToast('Deleted ' + receiptId + ' (KVKK)');
          await refreshAll();
        } catch (err) {
          if (err.message !== 'Unauthorized') setGlobalError(err.message);
        }
      }

      function buildDeleteControls(receiptId) {
        if (state.pendingDeleteId === receiptId) {
          return el('span', { className: 'pill-row' }, [
            el('button', {
              className: 'btn sm danger',
              type: 'button',
              text: 'Confirm Delete',
              onClick: () => deleteRecord(receiptId),
            }),
            el('button', {
              className: 'btn sm',
              type: 'button',
              text: 'Cancel',
              onClick: () => {
                state.pendingDeleteId = null;
                renderActiveTab();
              },
            }),
          ]);
        }
        return el('button', {
          className: 'btn sm danger',
          type: 'button',
          text: 'Delete (KVKK)',
          onClick: () => {
            state.pendingDeleteId = receiptId;
            renderActiveTab();
          },
        });
      }

      function renderKpis() {
        const newCount = Number(state.bugCounts.new || 0);
        const totalBugs =
          newCount + Number(state.bugCounts.triaged || 0) + Number(state.bugCounts.resolved || 0);
        $('kpi-bugs-new').textContent = String(newCount);
        $('kpi-bugs-total').textContent = String(totalBugs);
        $('kpi-surveys-total').textContent = String(state.surveys.length);
        $('kpi-labs-total').textContent = String(state.labs.length);
      }

      function renderBugs() {
        const host = $('bugs-list');
        clearNode(host);
        const q = state.bugSearch.trim().toLowerCase();
        const filtered = state.bugs.filter((b) => {
          if (state.bugStatusFilter !== 'all' && b.status !== state.bugStatusFilter) return false;
          if (!q) return true;
          const hay = [
            b.receipt_id,
            b.app_version,
            b.error_code,
            b.description,
            b.contact_email,
            b.diagnostics ? JSON.stringify(b.diagnostics) : '',
          ]
            .join(' ')
            .toLowerCase();
          return hay.includes(q);
        });

        if (filtered.length === 0) {
          host.appendChild(el('div', { className: 'empty', text: 'No bug reports match the current filter.' }));
          return;
        }

        for (const bug of filtered) {
          const pills = [
            el('span', { className: 'badge mono', text: bug.receipt_id }),
            el('span', { className: statusBadgeClass(bug.status), text: bug.status || 'new' }),
            el('span', { className: 'badge mono', text: 'v' + (bug.app_version || '?') }),
          ];
          if (bug.error_code) {
            pills.push(el('span', { className: 'badge danger mono', text: bug.error_code }));
          }
          if (bug.diagnostics && (bug.diagnostics.os || bug.diagnostics.arch)) {
            const envText = [bug.diagnostics.os, bug.diagnostics.arch, bug.diagnostics.renderer]
              .filter(Boolean)
              .join(' · ');
            if (envText) pills.push(el('span', { className: 'badge', text: envText }));
          }

          const cardChildren = [
            el('div', { className: 'item-head' }, [
              el('div', { className: 'pill-row' }, pills),
              el('span', { className: 'muted mono', text: (bug.created_at || '') + ' UTC' }),
            ]),
            el('div', { className: 'desc-box', text: bug.description || '(No text description)' }),
          ];

          if (bug.contact_email) {
            cardChildren.push(
              el('div', { className: 'meta-row' }, [
                el('span', { text: 'Contact email: ' }),
                el('span', { className: 'mono', text: bug.contact_email }),
                el('span', { className: 'badge', text: 'Private · omitted from GitHub draft' }),
              ])
            );
          }

          if (bug.diagnostics) {
            const details = el('details', { className: 'diag-details' }, [
              el('summary', { text: 'Sanitized Diagnostics JSON' }),
              el('pre', { className: 'diag-pre', text: JSON.stringify(bug.diagnostics, null, 2) }),
            ]);
            cardChildren.push(details);
          }

          const statusButtons = ['new', 'triaged', 'resolved'].map((st) =>
            el('button', {
              className: 'btn sm' + (bug.status === st ? ' active' : ''),
              type: 'button',
              text: st === 'new' ? 'New' : st === 'triaged' ? 'Triaged' : 'Resolved',
              disabled: bug.status === st,
              onClick: () => updateBugStatus(bug.receipt_id, st),
            })
          );

          cardChildren.push(
            el('div', { className: 'actions-row' }, [
              el('div', { className: 'actions-left' }, [
                el('span', { className: 'muted', text: 'Status:' }),
                ...statusButtons,
              ]),
              el('div', { className: 'actions-right' }, [
                el('button', {
                  className: 'btn sm',
                  type: 'button',
                  text: 'Copy GitHub Issue Draft',
                  onClick: () => copyText(buildGithubDraft(bug), 'Copied sanitized GitHub Issue draft'),
                }),
                buildDeleteControls(bug.receipt_id),
              ]),
            ])
          );

          host.appendChild(el('article', { className: 'item-card' }, cardChildren));
        }
      }

      function renderSurveys() {
        const pillsHost = $('survey-cat-pills');
        clearNode(pillsHost);
        for (const row of state.surveyByCategory) {
          pillsHost.appendChild(
            el('span', {
              className: 'badge accent',
              text: (row.usage_category || 'unknown') + ': ' + String(row.count || 0),
            })
          );
        }

        const host = $('surveys-host');
        clearNode(host);
        if (state.surveys.length === 0) {
          host.appendChild(el('div', { className: 'empty', text: 'No survey responses recorded yet.' }));
          return;
        }

        const tbody = el('tbody');
        for (const s of state.surveys) {
          const wfText = Array.isArray(s.primary_workflows) && s.primary_workflows.length
            ? s.primary_workflows.join(', ')
            : '—';
          tbody.appendChild(
            el('tr', null, [
              el('td', { className: 'mono', text: s.receipt_id }),
              el('td', { className: 'mono', text: s.created_at || '' }),
              el('td', { className: 'mono', text: s.app_version || '' }),
              el('td', null, [el('span', { className: 'badge accent', text: s.usage_category || '' })]),
              el('td', { text: s.institution || '—' }),
              el('td', { text: s.country || '—' }),
              el('td', { text: wfText }),
              el('td', null, [buildDeleteControls(s.receipt_id)]),
            ])
          );
        }

        const table = el('table', null, [
          el('thead', null, [
            el('tr', null, [
              el('th', { text: 'Receipt' }),
              el('th', { text: 'UTC Date' }),
              el('th', { text: 'Version' }),
              el('th', { text: 'Category' }),
              el('th', { text: 'Institution' }),
              el('th', { text: 'Country' }),
              el('th', { text: 'Workflows' }),
              el('th', { text: 'Action' }),
            ]),
          ]),
          tbody,
        ]);
        host.appendChild(el('div', { className: 'table-wrap' }, [table]));
      }

      function renderLabs() {
        const host = $('labs-list');
        clearNode(host);
        if (state.labs.length === 0) {
          host.appendChild(el('div', { className: 'empty', text: 'No verified lab registrations submitted yet.' }));
          return;
        }

        for (const lab of state.labs) {
          const pills = [
            el('span', { className: 'badge mono', text: lab.receipt_id }),
            el('span', { className: lab.verified ? 'badge ok' : 'badge warn', text: lab.verified ? 'Verified' : 'Unverified' }),
            el('span', { className: 'badge accent', text: lab.sector || '' }),
            el('span', { className: 'badge', text: 'Team: ' + (lab.team_size || '?') }),
          ];
          if (lab.consent_public_listing) {
            pills.push(el('span', { className: 'badge ok', text: 'Public listing consented' }));
          }
          if (lab.consent_contact) {
            pills.push(el('span', { className: 'badge', text: 'Contact consented' }));
          }

          const meta = [
            el('span', { text: (lab.institution || '') + ' · ' + (lab.country || '') }),
          ];
          if (lab.contact_name || lab.contact_email) {
            meta.push(
              el('span', {
                className: 'mono',
                text: [lab.contact_name, lab.contact_email].filter(Boolean).join(' <') + (lab.contact_email && lab.contact_name ? '>' : ''),
              })
            );
          }
          if (lab.website_url && /^https:\\/\\//i.test(lab.website_url)) {
            meta.push(el('a', { className: 'ext-link', href: lab.website_url, text: lab.website_url }));
          }
          if (lab.publication_doi) {
            meta.push(el('span', { className: 'mono', text: 'DOI: ' + lab.publication_doi }));
          }
          if (Array.isArray(lab.primary_workflows) && lab.primary_workflows.length) {
            meta.push(el('span', { text: 'Workflows: ' + lab.primary_workflows.join(', ') }));
          }

          host.appendChild(
            el('article', { className: 'item-card' }, [
              el('div', { className: 'item-head' }, [
                el('div', { className: 'pill-row' }, [
                  el('strong', { text: lab.lab_name || '(Unnamed lab)' }),
                  ...pills,
                ]),
                el('span', { className: 'muted mono', text: (lab.created_at || '') + ' UTC' }),
              ]),
              el('div', { className: 'meta-row' }, meta),
              el('div', { className: 'actions-row' }, [
                el('div', { className: 'actions-left' }, [
                  el('button', {
                    className: 'btn sm ' + (lab.verified ? 'warn' : 'ok'),
                    type: 'button',
                    text: lab.verified ? 'Mark Unverified' : 'Verify Lab',
                    onClick: () => toggleLabVerified(lab.receipt_id, !lab.verified),
                  }),
                ]),
                el('div', { className: 'actions-right' }, [buildDeleteControls(lab.receipt_id)]),
              ]),
            ])
          );
        }
      }

      function renderActiveTab() {
        $('panel-bugs').classList.toggle('hidden', state.activeTab !== 'bugs');
        $('panel-surveys').classList.toggle('hidden', state.activeTab !== 'surveys');
        $('panel-labs').classList.toggle('hidden', state.activeTab !== 'labs');
        $('tab-bugs').classList.toggle('active', state.activeTab === 'bugs');
        $('tab-surveys').classList.toggle('active', state.activeTab === 'surveys');
        $('tab-labs').classList.toggle('active', state.activeTab === 'labs');
        if (state.activeTab === 'bugs') renderBugs();
        else if (state.activeTab === 'surveys') renderSurveys();
        else renderLabs();
      }

      async function refreshAll() {
        setGlobalError('');
        const [bugsData, surveysData, labsData] = await Promise.all([
          apiFetch('/v1/admin/bugs?limit=200'),
          apiFetch('/v1/admin/surveys?limit=200'),
          apiFetch('/v1/admin/labs?limit=200'),
        ]);
        state.bugs = Array.isArray(bugsData.bugs) ? bugsData.bugs : [];
        state.bugCounts = bugsData.status_counts || { new: 0, triaged: 0, resolved: 0 };
        state.surveys = Array.isArray(surveysData.surveys) ? surveysData.surveys : [];
        state.surveyByCategory = Array.isArray(surveysData.by_category) ? surveysData.by_category : [];
        state.labs = Array.isArray(labsData.labs) ? labsData.labs : [];
        $('last-sync').textContent = 'Synced ' + new Date().toLocaleTimeString();
        renderKpis();
        renderActiveTab();
      }

      async function unlockWithToken(rawToken) {
        const cleaned = String(rawToken || '').trim();
        const errBox = $('login-error');
        errBox.classList.add('hidden');
        if (cleaned.length < 24) {
          errBox.textContent = 'ADMIN_TOKEN must be at least 24 characters.';
          errBox.classList.remove('hidden');
          return;
        }
        state.token = cleaned;
        $('btn-sign-in').disabled = true;
        try {
          await refreshAll();
          try { sessionStorage.setItem(STORAGE_KEY, cleaned); } catch {}
          $('login-view').classList.add('hidden');
          $('app-view').classList.remove('hidden');
          $('topbar-actions').classList.remove('hidden');
        } catch (err) {
          if (err.message !== 'Unauthorized') {
            errBox.textContent = err.message || 'Sign in failed';
            errBox.classList.remove('hidden');
          }
        } finally {
          $('btn-sign-in').disabled = false;
        }
      }

      $('btn-toggle-token').addEventListener('click', () => {
        const inp = $('token-input');
        const show = inp.type === 'password';
        inp.type = show ? 'text' : 'password';
        $('btn-toggle-token').textContent = show ? 'Hide' : 'Show';
      });

      $('login-form').addEventListener('submit', (ev) => {
        ev.preventDefault();
        unlockWithToken($('token-input').value);
      });

      $('btn-refresh').addEventListener('click', () => {
        refreshAll().then(() => showToast('Inbox refreshed')).catch((e) => {
          if (e.message !== 'Unauthorized') setGlobalError(e.message);
        });
      });

      $('btn-sign-out').addEventListener('click', () => signOut('Signed out.'));

      $('tab-bugs').addEventListener('click', () => { state.activeTab = 'bugs'; renderActiveTab(); });
      $('tab-surveys').addEventListener('click', () => { state.activeTab = 'surveys'; renderActiveTab(); });
      $('tab-labs').addEventListener('click', () => { state.activeTab = 'labs'; renderActiveTab(); });

      const filterBtns = $('bug-status-filters').querySelectorAll('button[data-status]');
      for (const btn of filterBtns) {
        btn.addEventListener('click', () => {
          state.bugStatusFilter = btn.getAttribute('data-status') || 'all';
          for (const b of filterBtns) b.classList.toggle('active', b === btn);
          renderBugs();
        });
      }

      $('bug-search').addEventListener('input', (ev) => {
        state.bugSearch = String(ev.target.value || '');
        renderBugs();
      });

      try {
        const saved = sessionStorage.getItem(STORAGE_KEY);
        if (saved && saved.length >= 24) {
          unlockWithToken(saved);
        }
      } catch {}
    })();
  </script>
</body>
</html>`;

  return new Response(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
      'Content-Security-Policy':
        `default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    },
  });
}
