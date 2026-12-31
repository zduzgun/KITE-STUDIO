// SPDX-License-Identifier: Apache-2.0
/**
 * Interactive Tab 4 MD Dock Panels for Faz C:
 *   1. Binding Energy (ΔG along trajectory / cluster medoids) + GROMACS .edr/.xvg Thermodynamics
 *   2. Multi-Replica / Apo-vs-Holo Ensemble Comparison (Mean ± SD RMSD + ΔRMSF)
 */

import {
  renderMdBindingEnergyChartSvg,
  renderMdComparisonChartSvg,
  renderMdThermodynamicsChartSvg,
  resolveMdChartProvenanceTier,
} from '../mdAdvancedCharts.js';
import { renderMdCrypticPocketsSvg } from './pocketHunterPanel.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderMdEnergyDockHtml() {
  return `
    <div class="kite-md-geo-shell" id="md-energy-shell">
      <div class="kite-md-d2-bar">
        <div class="kite-md-d2-themes" role="group" aria-label="Energy view mode">
          <button type="button" class="kite-chip xs active" id="btn-md-en-mode-bind" data-md-en-mode="binding">Binding Energy (ΔG)</button>
          <button type="button" class="kite-chip xs" id="btn-md-en-mode-edr" data-md-en-mode="edr">GROMACS .edr / .xvg</button>
          <button type="button" class="kite-chip xs" id="btn-md-en-mode-cryptic" data-md-en-mode="cryptic">Cryptic Pockets</button>
        </div>
        <div class="kite-md-geo-form" id="md-en-bind-controls">
          <select id="md-en-engine" class="kite-select-sm" aria-label="MD scoring engine">
            <option value="built_in_vina_empirical" selected>Built-in Vina Empirical</option>
            <option value="kite_apex">KITE Apex (3-CNN + pK)</option>
          </select>
          <select id="md-en-sampling" class="kite-select-sm" aria-label="MD snapshot sampling">
            <option value="12" selected>12 Snapshots</option>
            <option value="20">20 Snapshots</option>
            <option value="medoids">Cluster Medoids</option>
          </select>
          <button id="btn-md-en-run" class="kite-btn primary sm" type="button" disabled>Compute ΔG</button>
          <button id="btn-md-en-csv" class="kite-btn sm" type="button" disabled>CSV</button>
        </div>
        <div class="kite-md-geo-form" id="md-en-edr-controls" style="display:none;">
          <button id="btn-md-edr-load" class="kite-btn sm" type="button">Load .edr / .xvg</button>
          <input id="md-edr-file-input" type="file" accept=".edr,.xvg" style="display:none;" />
          <select id="md-edr-series" class="kite-select-sm" aria-label="Thermodynamic property" disabled>
            <option value="0">No file loaded</option>
          </select>
        </div>
        <div class="kite-md-geo-form" id="md-en-cryptic-controls" style="display:none;">
          <select id="md-cryptic-samples" class="kite-select-sm" aria-label="Cryptic pocket snapshots">
            <option value="8">8 Snapshots</option>
            <option value="12" selected>12 Snapshots</option>
            <option value="18">18 Snapshots</option>
          </select>
          <button id="btn-md-cryptic-run" class="kite-btn primary sm" type="button" disabled>Scan Cryptic Pockets</button>
        </div>
      </div>
      <div class="kite-md-geo-chart" id="md-energy-chart-host"></div>
    </div>
  `;
}

export function renderMdCompareDockHtml() {
  return `
    <div class="kite-md-geo-shell" id="md-compare-shell">
      <div class="kite-md-d2-bar">
        <div class="kite-md-geo-presets" id="md-cmp-runs-list" aria-label="Pinned comparison runs">
          <span class="kite-md-geo-hint">Pin 2+ MD runs (e.g. Rep1–3 or Apo + Holo) to compute Mean ± SD &amp; ΔRMSF.</span>
        </div>
        <div class="kite-md-geo-form">
          <select id="md-cmp-role" class="kite-select-sm" aria-label="Role for pinned run">
            <option value="replica" selected>Replica</option>
            <option value="holo">Holo</option>
            <option value="apo">Apo</option>
          </select>
          <button id="btn-md-cmp-pin" class="kite-btn sm" type="button" disabled>+ Pin Current Run</button>
          <button id="btn-md-cmp-run" class="kite-btn primary sm" type="button" disabled>Compare (0)</button>
          <button id="btn-md-cmp-clear" class="kite-btn sm" type="button" disabled>Clear</button>
        </div>
      </div>
      <div class="kite-md-geo-chart" id="md-compare-chart-host"></div>
    </div>
  `;
}

export function attachMdAdvancedPanels(
  mount,
  {
    onScoreBindingEnergy,
    onLoadThermodynamicsFile,
    onCompareMdRuns,
    onTrackMdCrypticPockets,
    onSeekFrame,
    onFocusResidue,
    onDownloadArtifact,
  } = {}
) {
  let session = null;
  let sessionGeneration = 0;
  let mdReport = null;
  let activeFrame = 0;
  let energyMode = 'binding'; // 'binding' | 'edr' | 'cryptic'
  let energyReport = null;
  let thermoReport = null;
  let crypticReport = null;
  let thermoSeriesIdx = 0;
  let pinnedRuns = [];
  let comparisonReport = null;

  const btnModeBind = mount.querySelector('#btn-md-en-mode-bind');
  const btnModeEdr = mount.querySelector('#btn-md-en-mode-edr');
  const btnModeCryptic = mount.querySelector('#btn-md-en-mode-cryptic');
  const bindControls = mount.querySelector('#md-en-bind-controls');
  const edrControls = mount.querySelector('#md-en-edr-controls');
  const crypticControls = mount.querySelector('#md-en-cryptic-controls');
  const crypticSamplesSel = mount.querySelector('#md-cryptic-samples');
  const btnCrypticRun = mount.querySelector('#btn-md-cryptic-run');
  const engineSel = mount.querySelector('#md-en-engine');
  const samplingSel = mount.querySelector('#md-en-sampling');
  const btnEnRun = mount.querySelector('#btn-md-en-run');
  const btnEnCsv = mount.querySelector('#btn-md-en-csv');
  const btnEdrLoad = mount.querySelector('#btn-md-edr-load');
  const edrFileInput = mount.querySelector('#md-edr-file-input');
  const edrSeriesSel = mount.querySelector('#md-edr-series');
  const energyHost = mount.querySelector('#md-energy-chart-host');

  const cmpRunsEl = mount.querySelector('#md-cmp-runs-list');
  const cmpRoleSel = mount.querySelector('#md-cmp-role');
  const btnCmpPin = mount.querySelector('#btn-md-cmp-pin');
  const btnCmpRun = mount.querySelector('#btn-md-cmp-run');
  const btnCmpClear = mount.querySelector('#btn-md-cmp-clear');
  const compareHost = mount.querySelector('#md-compare-chart-host');

  function syncEnergyMode() {
    const isBind = energyMode === 'binding';
    const isEdr = energyMode === 'edr';
    const isCryptic = energyMode === 'cryptic';
    btnModeBind?.classList.toggle('active', isBind);
    btnModeEdr?.classList.toggle('active', isEdr);
    btnModeCryptic?.classList.toggle('active', isCryptic);
    if (bindControls) bindControls.style.display = isBind ? 'flex' : 'none';
    if (edrControls) edrControls.style.display = isEdr ? 'flex' : 'none';
    if (crypticControls) crypticControls.style.display = isCryptic ? 'flex' : 'none';
    renderEnergyChart();
  }

  function renderEnergyChart() {
    if (!energyHost) return;
    if (energyMode === 'binding') {
      energyHost.innerHTML = renderMdBindingEnergyChartSvg(energyReport, { activeFrame });
      energyHost.querySelectorAll('[data-md-frame]').forEach((el) => {
        el.addEventListener('click', () => {
          const idx = Number(el.getAttribute('data-md-frame'));
          if (Number.isFinite(idx)) onSeekFrame?.(Math.max(0, Math.round(idx)));
        });
      });
    } else if (energyMode === 'cryptic') {
      if (!crypticReport) {
        energyHost.innerHTML =
          '<div class="kite-muted" style="font-size:11px;padding:12px">Click <strong>Scan Cryptic Pockets</strong> to track transient &amp; allosteric cavity volume openings across the trajectory.</div>';
      } else {
        energyHost.innerHTML = renderMdCrypticPocketsSvg(crypticReport);
        energyHost.querySelectorAll('.kite-cryptic-chip').forEach((el) => {
          el.addEventListener('click', () => {
            const idx = Number(el.getAttribute('data-frame'));
            if (Number.isFinite(idx)) onSeekFrame?.(Math.max(0, Math.round(idx)));
          });
        });
      }
    } else {
      energyHost.innerHTML = renderMdThermodynamicsChartSvg(thermoReport, {
        seriesIndex: thermoSeriesIdx,
      });
    }
    if (btnEnRun) btnEnRun.disabled = !session?.session_id || !(session?.ligand_atoms > 0);
    if (btnEnCsv) btnEnCsv.disabled = !energyReport?.points?.length;
    if (btnCrypticRun) btnCrypticRun.disabled = !session?.session_id;
  }

  function renderPinnedRuns() {
    if (!cmpRunsEl) return;
    if (!pinnedRuns.length) {
      cmpRunsEl.innerHTML =
        '<span class="kite-md-geo-hint">Pin 2+ MD runs (e.g. Rep1–3 or Apo + Holo) to compute Mean ± SD &amp; ΔRMSF.</span>';
    } else {
      cmpRunsEl.innerHTML = pinnedRuns
        .map(
          (r) =>
            `<span class="kite-chip xs active" title="${escapeHtml(r.label)} (${escapeHtml(r.role)})">${escapeHtml(r.label.slice(0, 22))} <em>${escapeHtml(r.role)}</em> <button type="button" class="kite-md-cmp-rm" data-rm-run="${escapeHtml(r.run_id)}" aria-label="Remove run">×</button></span>`
        )
        .join('');
      cmpRunsEl.querySelectorAll('[data-rm-run]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.getAttribute('data-rm-run');
          pinnedRuns = pinnedRuns.filter((r) => r.run_id !== id);
          if (pinnedRuns.length < 2) comparisonReport = null;
          renderPinnedRuns();
          renderCompareChart();
        });
      });
    }
    if (btnCmpPin) btnCmpPin.disabled = !mdReport?.frames?.length;
    if (btnCmpRun) {
      btnCmpRun.disabled = pinnedRuns.length < 2;
      btnCmpRun.textContent = `Compare (${pinnedRuns.length})`;
    }
    if (btnCmpClear) btnCmpClear.disabled = pinnedRuns.length === 0;
  }

  function renderCompareChart() {
    if (!compareHost) return;
    compareHost.innerHTML = renderMdComparisonChartSvg(comparisonReport, { rawRuns: pinnedRuns });
    compareHost.querySelectorAll('[data-md-res]').forEach((el) => {
      el.addEventListener('click', () => {
        const key = el.getAttribute('data-md-res') || '';
        const chain = el.getAttribute('data-md-chain') || '';
        const resSeq = Number(el.getAttribute('data-md-resseq'));
        if (chain && Number.isFinite(resSeq)) {
          onFocusResidue?.({ chain, res_seq: resSeq, key });
        }
      });
    });
  }

  btnModeBind?.addEventListener('click', () => {
    energyMode = 'binding';
    syncEnergyMode();
  });
  btnModeEdr?.addEventListener('click', () => {
    energyMode = 'edr';
    syncEnergyMode();
  });
  btnModeCryptic?.addEventListener('click', () => {
    energyMode = 'cryptic';
    syncEnergyMode();
  });
  btnCrypticRun?.addEventListener('click', async () => {
    const scanSessionId = session?.session_id;
    const scanGen = sessionGeneration;
    if (!scanSessionId || !onTrackMdCrypticPockets) return;
    btnCrypticRun.disabled = true;
    btnCrypticRun.textContent = 'Scanning...';
    try {
      const rep = await onTrackMdCrypticPockets({
        session_id: scanSessionId,
        sample_count: Math.max(4, Number(crypticSamplesSel?.value) || 12),
        min_volume_angstrom3: 45.0,
      });
      if (rep && scanGen === sessionGeneration && session?.session_id === scanSessionId) {
        crypticReport = rep;
        renderEnergyChart();
      }
    } finally {
      if (scanGen === sessionGeneration) {
        btnCrypticRun.textContent = 'Scan Cryptic Pockets';
        btnCrypticRun.disabled = !session?.session_id;
      }
    }
  });

  btnEnRun?.addEventListener('click', () => {
    if (!session?.session_id) return;
    const samp = String(samplingSel?.value || '12');
    const useMedoids = samp === 'medoids';
    const sampleCount = useMedoids ? 10 : Math.max(2, Number(samp) || 12);
    onScoreBindingEnergy?.({
      session_id: session.session_id,
      engine: String(engineSel?.value || 'built_in_vina_empirical'),
      sample_count: sampleCount,
      use_cluster_medoids: useMedoids,
    });
  });

  btnEnCsv?.addEventListener('click', async () => {
    if (!energyReport?.points?.length) return;
    const provTier = resolveMdChartProvenanceTier(session, mdReport);
    const provHeader =
      provTier !== 'LIVE'
        ? `# provenance_tier=${provTier}; note=Teaching/reference fixture - metrics computed live by Rust kite-md\r\n`
        : '';
    const header =
      'frame_index,time_ps,cluster_id,score_kcal_mol,cnn_score,cnn_affinity_pk,gauss1,gauss2,repulsion,hydrophobic,hbond,metal_term\r\n';
    const rows = energyReport.points
      .map(
        (p) =>
          `${p.frame_index},${Number(p.time_ps).toFixed(3)},${p.cluster_id ?? ''},${Number(p.score_kcal_mol).toFixed(4)},${p.cnn_score ?? ''},${p.cnn_affinity_pk ?? ''},${Number(p.gauss1).toFixed(4)},${Number(p.gauss2).toFixed(4)},${Number(p.repulsion).toFixed(4)},${Number(p.hydrophobic).toFixed(4)},${Number(p.hbond).toFixed(4)},${Number(p.metal_term).toFixed(4)}`
      )
      .join('\r\n');
    await onDownloadArtifact?.({
      filename: `${session?.session_id || 'md'}_binding_energy.csv`,
      mimeType: 'text/csv; charset=utf-8',
      bytes: new TextEncoder().encode(provHeader + header + rows + '\r\n'),
      filterName: 'CSV Table',
      extensions: ['csv'],
    });
  });

  btnEdrLoad?.addEventListener('click', () => {
    if (onLoadThermodynamicsFile) {
      onLoadThermodynamicsFile({ openPicker: true, fileInput: edrFileInput });
    } else {
      edrFileInput?.click();
    }
  });

  edrFileInput?.addEventListener('change', async () => {
    const file = edrFileInput.files?.[0];
    if (!file) return;
    const buf = new Uint8Array(await file.arrayBuffer());
    let bin = '';
    for (let i = 0; i < buf.length; i += 1) bin += String.fromCharCode(buf[i]);
    const b64 = typeof globalThis.btoa === 'function' ? globalThis.btoa(bin) : '';
    onLoadThermodynamicsFile?.({ filename: file.name, content_base64: b64 });
    edrFileInput.value = '';
  });

  edrSeriesSel?.addEventListener('change', () => {
    thermoSeriesIdx = Math.max(0, Number(edrSeriesSel.value) || 0);
    renderEnergyChart();
  });

  btnCmpPin?.addEventListener('click', () => {
    if (!mdReport?.frames?.length) return;
    const role = String(cmpRoleSel?.value || 'replica');
    const baseName = (session?.title || session?.session_id || `Run ${pinnedRuns.length + 1}`)
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 26);
    const runId = `${session?.session_id || 'run'}_${Date.now().toString(36)}`;
    pinnedRuns.push({
      run_id: runId,
      label: `${baseName} #${pinnedRuns.length + 1}`,
      role,
      report: mdReport,
    });
    renderPinnedRuns();
    if (pinnedRuns.length >= 2) {
      onCompareMdRuns?.({ runs: pinnedRuns });
    }
  });

  btnCmpRun?.addEventListener('click', () => {
    if (pinnedRuns.length >= 2) {
      onCompareMdRuns?.({ runs: pinnedRuns });
    }
  });

  btnCmpClear?.addEventListener('click', () => {
    pinnedRuns = [];
    comparisonReport = null;
    renderPinnedRuns();
    renderCompareChart();
  });

  syncEnergyMode();
  renderPinnedRuns();
  renderCompareChart();

  return {
    resetWorkspaceState({ preservePinnedRuns = false } = {}) {
      sessionGeneration += 1;
      session = null;
      mdReport = null;
      activeFrame = 0;
      energyReport = null;
      thermoReport = null;
      thermoSeriesIdx = 0;
      crypticReport = null;
      if (!preservePinnedRuns) {
        comparisonReport = null;
        pinnedRuns = [];
      }
      if (edrSeriesSel) {
        edrSeriesSel.innerHTML = '<option value="0">No file loaded</option>';
        edrSeriesSel.disabled = true;
      }
      if (btnCrypticRun) {
        btnCrypticRun.textContent = 'Scan Cryptic Pockets';
      }
      energyMode = 'binding';
      syncEnergyMode();
      renderPinnedRuns();
      renderCompareChart();
    },
    setSession(summary) {
      sessionGeneration += 1;
      session = summary || null;
      energyReport = null;
      crypticReport = null;
      if (btnCrypticRun) {
        btnCrypticRun.textContent = 'Scan Cryptic Pockets';
      }
      renderEnergyChart();
      renderPinnedRuns();
    },
    setMdReport(report) {
      mdReport = report || null;
      renderPinnedRuns();
    },
    setActiveFrame(idx, { rerender = false } = {}) {
      activeFrame = Math.max(0, Math.round(Number(idx) || 0));
      if (rerender && energyMode === 'binding' && energyReport) {
        renderEnergyChart();
      }
    },
    setBindingEnergyReport(report) {
      energyReport = report || null;
      energyMode = 'binding';
      syncEnergyMode();
    },
    getBindingEnergyReport() {
      return energyReport;
    },
    getThermodynamicsReport() {
      return thermoReport;
    },
    setThermodynamicsReport(report) {
      thermoReport = report || null;
      thermoSeriesIdx = 0;
      if (edrSeriesSel) {
        const list = Array.isArray(thermoReport?.series) ? thermoReport.series : [];
        if (list.length) {
          edrSeriesSel.innerHTML = list
            .map((s, i) => `<option value="${i}">${escapeHtml(s.name)} (${escapeHtml(s.unit)})</option>`)
            .join('');
          edrSeriesSel.disabled = false;
        } else {
          edrSeriesSel.innerHTML = '<option value="0">No file loaded</option>';
          edrSeriesSel.disabled = true;
        }
      }
      energyMode = 'edr';
      syncEnergyMode();
    },
    pinRun(runEntry) {
      if (!runEntry?.report?.frames?.length) return;
      pinnedRuns.push({
        run_id: String(runEntry.run_id || `run_${pinnedRuns.length + 1}`),
        label: String(runEntry.label || `Run ${pinnedRuns.length + 1}`),
        role: String(runEntry.role || 'replica'),
        report: runEntry.report,
      });
      renderPinnedRuns();
    },
    getPinnedRuns() {
      return pinnedRuns;
    },
    setComparisonReport(report) {
      comparisonReport = report || null;
      renderCompareChart();
    },
    getComparisonReport() {
      return comparisonReport;
    },
    getEnergySvg() {
      return energyMode === 'binding'
        ? renderMdBindingEnergyChartSvg(energyReport, { activeFrame })
        : renderMdThermodynamicsChartSvg(thermoReport, { seriesIndex: thermoSeriesIdx });
    },
    getCompareSvg() {
      return renderMdComparisonChartSvg(comparisonReport, { rawRuns: pinnedRuns });
    },
  };
}
