// SPDX-License-Identifier: Apache-2.0
/**
 * Interactive `KITE Script` Selection Language & Command Console (`kite-script-v1`, `v0.5.0`).
 * Runs identically offline on Desktop (Tauri IPC), WS Daemon, and Browser WASM (`app.kitestudio.duzgunlab.com`).
 */

const SCRIPT_PRESETS = Object.freeze([
  {
    id: 'pocket45',
    label: 'Pocket 4.5 Å',
    script: 'define pocket = byres (around 4.5 of ligand)\nselect pocket and protein\nzoom ligand',
  },
  {
    id: 'hinge-dist',
    label: 'Hinge Dist',
    script: 'distance chain A and resn MET and resi 318 and name N, ligand and elem N',
  },
  {
    id: 'esp-surface',
    label: 'Color ESP',
    script: 'color esp surface\nshow surface',
  },
  {
    id: 'smiles-aspirin',
    label: 'SMILES→3D',
    script: 'smiles CC(=O)Oc1ccccc1C(=O)O Aspirin_3D',
  },
  {
    id: 'help',
    label: 'Help',
    script: 'help',
  },
]);

export function renderScriptConsoleHtml() {
  return `
    <section id="kite-script-console" data-tour-id="script.consolePanel" class="kite-script-console" style="display:none;" aria-label="KITE Script Command Console">
      <div class="kite-script-header">
        <div style="display:flex;align-items:center;gap:6px;">
          <span class="kite-script-title">&gt;_ KITE Script</span>
          <span class="kite-badge" id="script-console-badge">kite-script-v1</span>
        </div>
        <div class="kite-script-quick-chips">
          ${SCRIPT_PRESETS.map(
            (p) =>
              `<button type="button" class="kite-chip xs" data-script-preset="${p.id}" title="Insert &amp; run: ${p.script.replace(/"/g, '&quot;').replace(/\n/g, ' ; ')}">${p.label}</button>`
          ).join('')}
          <button type="button" id="btn-script-load-file" class="kite-btn xs" title="Load .kitescript file">Load</button>
          <button type="button" id="btn-script-save-file" class="kite-btn xs" title="Save current script as .kitescript">Save</button>
          <button type="button" id="btn-script-clear-log" class="kite-btn xs" title="Clear console output">Clear</button>
          <button type="button" id="btn-script-close" class="kite-icon-btn" title="Close KITE Script console (Ctrl+\`)" aria-label="Close KITE Script console">&times;</button>
          <input type="file" id="input-script-file" accept=".kitescript,.txt,.pml" style="display:none" />
        </div>
      </div>
      <div id="script-console-log" class="kite-script-log" role="log" aria-live="polite">
        <div class="kite-script-entry info">Ready (<code>kite-script-v1</code>). Try <code>select byres (around 4.5 of ligand)</code>, <code>distance chain A and resi 318 and name N, ligand and elem N</code>, or <code>smiles CC(=O)Oc1ccccc1C(=O)O Aspirin</code>.</div>
      </div>
      <div class="kite-script-input-row">
        <textarea
          id="script-console-input"
          class="kite-script-textarea"
          rows="2"
          spellcheck="false"
          placeholder="Enter KITE Script (Enter to run · Shift+Enter for newline · ↑/↓ history)..."
          aria-label="KITE Script command input"
        ></textarea>
        <button type="button" id="btn-script-run" data-tour-id="script.runButton" class="kite-btn primary sm">Run</button>
      </div>
    </section>
  `;
}

export function bindScriptConsole({
  mount,
  escapeHtml,
  onRunKiteScript,
  onSaveExportFile,
} = {}) {
  const esc =
    typeof escapeHtml === 'function'
      ? escapeHtml
      : (s) =>
          String(s ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');

  const panel = mount.querySelector('#kite-script-console');
  const logEl = mount.querySelector('#script-console-log');
  const inputEl = mount.querySelector('#script-console-input');
  const badgeEl = mount.querySelector('#script-console-badge');
  const btnRun = mount.querySelector('#btn-script-run');
  const btnClose = mount.querySelector('#btn-script-close');
  const btnClear = mount.querySelector('#btn-script-clear-log');
  const btnSave = mount.querySelector('#btn-script-save-file');
  const btnLoad = mount.querySelector('#btn-script-load-file');
  const fileInput = mount.querySelector('#input-script-file');
  const topbarBtn = mount.querySelector('#btn-script-console-toggle');

  let open = false;
  let busy = false;
  const history = [];
  let historyIdx = -1;
  let lastScriptText = '';

  function setOpen(next) {
    open = Boolean(next);
    if (panel) panel.style.display = open ? 'flex' : 'none';
    if (topbarBtn) {
      topbarBtn.classList.toggle('active', open);
      topbarBtn.setAttribute('aria-pressed', open ? 'true' : 'false');
    }
    if (open) {
      setTimeout(() => inputEl?.focus?.(), 30);
    }
  }

  function appendLog(html, cls = 'info') {
    if (!logEl) return;
    const div = mount.ownerDocument?.createElement?.('div');
    if (div) {
      div.className = `kite-script-entry ${cls}`;
      div.innerHTML = html;
      logEl.appendChild(div);
      logEl.scrollTop = logEl.scrollHeight;
    } else {
      logEl.innerHTML += `<div class="kite-script-entry ${cls}">${html}</div>`;
    }
  }

  async function executeScript(rawText) {
    const script = String(rawText ?? inputEl?.value ?? '').trim();
    if (!script || busy) return null;
    lastScriptText = script;
    if (history[history.length - 1] !== script) {
      history.push(script);
      if (history.length > 50) history.shift();
    }
    historyIdx = history.length;

    busy = true;
    if (btnRun) btnRun.disabled = true;
    if (badgeEl) {
      badgeEl.textContent = 'Running...';
      badgeEl.className = 'kite-badge';
    }
    appendLog(`<code>&gt; ${esc(script).replace(/\n/g, '<br>&gt; ')}</code>`, 'cmd');

    try {
      const report =
        typeof onRunKiteScript === 'function' ? await onRunKiteScript(script) : null;
      if (report && Array.isArray(report.lines)) {
        for (const ln of report.lines) {
          const meta =
            ln.matched_atoms != null
              ? ` <span class="kite-script-meta">[${ln.matched_atoms} atoms${ln.matched_residues != null ? ` · ${ln.matched_residues} res` : ''}]</span>`
              : '';
          appendLog(
            `${ln.ok ? '✓' : '✕'} ${esc(ln.message || '')}${meta}`,
            ln.ok ? 'ok' : 'err'
          );
        }
        if (badgeEl) {
          badgeEl.textContent = report.ok
            ? `${report.statements_executed || 0} ok · ${report.elapsed_ms ?? 0} ms`
            : 'Error';
          badgeEl.className = `kite-badge ${report.ok ? 'ok' : 'err'}`;
        }
      } else {
        appendLog('✕ Script engine returned no structured output.', 'err');
        if (badgeEl) {
          badgeEl.textContent = 'No output';
          badgeEl.className = 'kite-badge err';
        }
      }
      if (inputEl && rawText === undefined) {
        inputEl.value = '';
      }
      return report;
    } catch (err) {
      const msg = err?.message || String(err);
      appendLog(`✕ ${esc(msg)}`, 'err');
      if (badgeEl) {
        badgeEl.textContent = 'Error';
        badgeEl.className = 'kite-badge err';
      }
      return null;
    } finally {
      busy = false;
      if (btnRun) btnRun.disabled = false;
    }
  }

  topbarBtn?.addEventListener('click', () => setOpen(!open));
  btnClose?.addEventListener('click', () => setOpen(false));
  btnRun?.addEventListener('click', () => void executeScript());
  btnClear?.addEventListener('click', () => {
    if (logEl) logEl.innerHTML = '';
    if (badgeEl) {
      badgeEl.textContent = 'kite-script-v1';
      badgeEl.className = 'kite-badge';
    }
  });

  inputEl?.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && !ev.shiftKey) {
      ev.preventDefault?.();
      void executeScript();
    } else if (ev.key === 'ArrowUp' && !inputEl.value.includes('\n')) {
      if (history.length > 0 && historyIdx > 0) {
        ev.preventDefault?.();
        historyIdx -= 1;
        inputEl.value = history[historyIdx];
      }
    } else if (ev.key === 'ArrowDown' && !inputEl.value.includes('\n')) {
      if (historyIdx < history.length - 1) {
        ev.preventDefault?.();
        historyIdx += 1;
        inputEl.value = history[historyIdx];
      } else {
        historyIdx = history.length;
        inputEl.value = '';
      }
    }
  });

  mount.querySelectorAll?.('[data-script-preset]')?.forEach?.((btn) => {
    btn.addEventListener('click', () => {
      const pid = btn.getAttribute?.('data-script-preset') || btn.dataset?.scriptPreset;
      const preset = SCRIPT_PRESETS.find((p) => p.id === pid);
      if (!preset) return;
      if (inputEl) inputEl.value = preset.script;
      void executeScript(preset.script);
    });
  });

  btnSave?.addEventListener('click', async () => {
    const body = String(inputEl?.value || lastScriptText || history.join('\n')).trim();
    if (!body) return;
    const text = `# KITE Studio Script (kite-script-v1)\n${body}\n`;
    if (typeof onSaveExportFile === 'function') {
      await onSaveExportFile({
        filename: 'workflow.kitescript',
        mime: 'text/plain;charset=utf-8',
        bytes: new TextEncoder().encode(text),
        filterName: 'KITE Script',
        extensions: ['kitescript', 'txt'],
      }).catch(() => {});
    } else if (typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
      const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = mount.ownerDocument?.createElement?.('a');
      if (a) {
        a.href = url;
        a.download = 'workflow.kitescript';
        a.click();
      }
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  });

  btnLoad?.addEventListener('click', () => fileInput?.click?.());
  fileInput?.addEventListener('change', async () => {
    const f = fileInput.files?.[0];
    if (!f) return;
    try {
      const text = typeof f.text === 'function' ? await f.text() : '';
      if (inputEl && text.trim()) {
        inputEl.value = text.trim();
        appendLog(`Loaded script <strong>${esc(f.name)}</strong> (${text.trim().split(/\r?\n/).length} lines). Click Run to execute.`, 'info');
      }
    } finally {
      fileInput.value = '';
    }
  });

  let keyCleanup = null;
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    const onGlobalKey = (ev) => {
      if ((ev.ctrlKey || ev.metaKey) && ev.key === '`') {
        ev.preventDefault?.();
        setOpen(!open);
      }
    };
    document.addEventListener('keydown', onGlobalKey);
    keyCleanup = () => document.removeEventListener('keydown', onGlobalKey);
  }

  return {
    open: () => setOpen(true),
    close: () => setOpen(false),
    toggle: () => setOpen(!open),
    isOpen: () => open,
    setScript: (script) => {
      if (inputEl) inputEl.value = String(script || '');
    },
    run: (script) => executeScript(script),
    dispose: () => keyCleanup?.(),
  };
}
