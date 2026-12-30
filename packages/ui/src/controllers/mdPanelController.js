// SPDX-License-Identifier: Apache-2.0
// MD Trajectory charts, parameter validation, frame readouts, and report tables.

import { resolveMdChartProvenanceTier, stampSvgProvenanceBanner } from '../mdAdvancedCharts.js';

export function createMdPanelController($c) {
  const btnMdNext = $c.mount.querySelector('#btn-md-next');
  const mdFrameSlider = $c.mount.querySelector('#md-frame-slider');
  const mdFrameReadout = $c.mount.querySelector('#md-frame-readout');
  const mdSmoothInput = $c.mount.querySelector('#md-smooth-input');
  const mdSmoothValue = $c.mount.querySelector('#md-smooth-value');
  const mdStepSelect = $c.mount.querySelector('#md-step-select');
  const mdFpsSelect = $c.mount.querySelector('#md-fps-select');
  const mdLoopCheck = $c.mount.querySelector('#md-loop-check');
  const mdLiveAlignCheck = $c.mount.querySelector('#md-live-align-check');
  const mdChartHost = $c.mount.querySelector('#md-chart-host');

  function getMdDockMaxHeight() {
    const stage = $c.mdWorkbenchDock?.parentElement;
    const measured = Number(stage?.clientHeight) || Number(stage?.getBoundingClientRect?.()?.height) || 0;
    const stageH =
      measured > 0
        ? measured
        : typeof globalThis.window?.innerHeight === 'number'
          ? Math.max(400, globalThis.window.innerHeight - 140)
          : 720;
    return Math.max(220, Math.round(stageH * 0.65));
  }

  function applyMdDockHeight(nextHeight) {
    const maxAllowed = getMdDockMaxHeight();
    const numeric = Number(nextHeight);
    const clamped = Math.max(
      $c.MIN_MD_DOCK_HEIGHT,
      Math.min(maxAllowed, Number.isFinite(numeric) ? Math.round(numeric) : $c.DEFAULT_MD_DOCK_HEIGHT)
    );
    $c.mdDockHeight = clamped;
    if ($c.mdWorkbenchDock) {
      $c.mdWorkbenchDock.style.height = `${clamped}px`;
    }
    return clamped;
  }

  function currentMdEmptyState() {
    return {
      hasSession: Boolean($c.mdSessionState),
      busy: Boolean($c.mdBusy),
      error: $c.mdAnalyzeError,
    };
  }

  function buildMdChartSvgString(tab = $c.mdChartTab) {
    const activeFrame = Number($c.mdFrameState.frameIndex ?? 0);
    const emptyState = currentMdEmptyState();
    if (tab === 'rmsf') {
      return $c.renderMdRmsfChartSvg($c.mdReportState, { selectedResKey: $c.mdSelectedResKey, emptyState });
    }
    if (tab === 'rg_sasa') {
      return $c.renderMdRgSasaChartSvg($c.mdReportState, { activeFrame, emptyState });
    }
    if (tab === 'contacts') {
      return $c.renderMdSidChartSvg($c.mdReportState, { activeFrame, selectedResKey: $c.mdSelectedResKey, emptyState });
    }
    if (tab === 'pca_fel') {
      return $c.renderMdPcaFelChartSvg($c.mdReportState, { activeFrame });
    }
    if (tab === 'clusters') {
      return $c.renderMdClustersChartSvg($c.mdReportState, { activeFrame });
    }
    if (tab === 'dccm') {
      return $c.renderMdDccmChartSvg($c.mdReportState, { selectedResKey: $c.mdSelectedResKey });
    }
    if (tab === 'dssp') {
      return $c.renderMdDsspChartSvg($c.mdReportState, { activeFrame });
    }
    if (tab === 'geometry') {
      return $c.mdGeometryAnd2dPanel.getGeometrySvg();
    }
    if (tab === 'diagram2d') {
      return $c.mdGeometryAnd2dPanel.get2dOccupancySvg() || $c.renderMdSidChartSvg($c.mdReportState, { activeFrame, emptyState });
    }
    if (tab === 'energy') {
      return $c.mdAdvancedPanel.getEnergySvg();
    }
    if (tab === 'compare') {
      return $c.mdAdvancedPanel.getCompareSvg();
    }
    return $c.renderMdRmsdChartSvg($c.mdReportState, { activeFrame, emptyState });
  }

  function renderMdChartView() {
    $c.mount.querySelectorAll('.kite-md-chart-tab[data-md-chart]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mdChart === $c.mdChartTab);
    });
    const isSb = $c.mdChartTab === 'storyboard';
    const isGeo = $c.mdChartTab === 'geometry';
    const isD2 = $c.mdChartTab === 'diagram2d';
    const isEn = $c.mdChartTab === 'energy';
    const isCmp = $c.mdChartTab === 'compare';
    const isStdChart = !isSb && !isGeo && !isD2 && !isEn && !isCmp;
    if (mdChartHost) mdChartHost.style.display = isStdChart ? '' : 'none';
    if ($c.mdGeometryHost) $c.mdGeometryHost.style.display = isGeo ? 'flex' : 'none';
    if ($c.md2dOccupancyHost) $c.md2dOccupancyHost.style.display = isD2 ? 'flex' : 'none';
    if ($c.mdEnergyHost) $c.mdEnergyHost.style.display = isEn ? 'flex' : 'none';
    if ($c.mdCompareHost) $c.mdCompareHost.style.display = isCmp ? 'flex' : 'none';
    if ($c.mdStoryboardHost) $c.mdStoryboardHost.style.display = isSb ? 'flex' : 'none';
    if ($c.mdChartNote) {
      $c.mdChartNote.textContent = isSb
        ? 'Frame 3D above, Apply Template, then Render Video.'
        : isGeo
          ? 'Preset or 2–4 atoms → time series + distribution.'
          : isD2
            ? '2D pocket annotated with % MD occupancy.'
            : isEn
              ? 'Vina/KITE ΔG trajectory curve or .edr/.xvg.'
              : isCmp
                ? 'Multi-replica Mean ± SD & Holo−Apo ΔRMSF.'
                : $c.mdChartTab === 'pca_fel'
                  ? 'Click any FEL basin pin to jump 3D.'
                  : $c.mdChartTab === 'clusters'
                    ? 'Click any cluster bar to jump to medoid.'
                    : 'Click frame or residue to inspect 3D.';
    }
    if (!isStdChart || !mdChartHost) return;
    mdChartHost.innerHTML = buildMdChartSvgString($c.mdChartTab);
    mdChartHost.querySelectorAll('[data-md-frame]').forEach((el) => {
      el.addEventListener('click', () => {
        const idx = Number(el.getAttribute('data-md-frame'));
        if (Number.isFinite(idx)) {
          $c.onMdSeekFrame?.(Math.max(0, Math.round(idx)));
        }
      });
    });
    mdChartHost.querySelectorAll('[data-md-res]').forEach((el) => {
      el.addEventListener('click', () => {
        const key = el.getAttribute('data-md-res') || '';
        const chain = el.getAttribute('data-md-chain') || '';
        const resSeq = Number(el.getAttribute('data-md-resseq'));
        if (key && chain && Number.isFinite(resSeq)) {
          $c.mdSelectedResKey = key;
          renderMdChartView();
          $c.onMdFocusResidue?.({ chain, res_seq: resSeq, key });
        }
      });
    });
  }

  function roundMdFloat(val) {
    const n = Number(val);
    return Number.isFinite(n) ? Math.round(n * 1e4) / 1e4 : val;
  }

  function computeMdParamSignature(cfg) {
    if (!cfg || typeof cfg !== 'object') return '';
    const normOptInt = (v) => {
      if (v === null || v === undefined || v === '') return null;
      const n = Number(v);
      return Number.isFinite(n) && Number.isInteger(n) ? n : String(v);
    };
    const normNum = (v) => {
      if (v === null || v === undefined || v === '') return '';
      const n = Number(v);
      return Number.isFinite(n) ? roundMdFloat(n) : String(v);
    };
    return JSON.stringify({
      align_mode: String(cfg.align_mode || 'backbone').toLowerCase(),
      reference_frame: normOptInt(cfg.reference_frame),
      stride: normOptInt(cfg.stride),
      start_frame: normOptInt(cfg.start_frame),
      end_frame: normOptInt(cfg.end_frame),
      compute_sasa: Boolean(cfg.compute_sasa),
      sasa_max_samples: normOptInt(cfg.sasa_max_samples),
      hbond_cutoff_angstrom: normNum(cfg.hbond_cutoff_angstrom),
      metal_cutoff_angstrom: normNum(cfg.metal_cutoff_angstrom),
      cluster_cutoff_angstrom: normNum(cfg.cluster_cutoff_angstrom),
      fel_temperature_k: normNum(cfg.fel_temperature_k),
    });
  }

  function buildAppliedParamsFromReport(report, explicitParams = null) {
    const uiCur = readMdAnalyzeConfigUi();
    const pick = (a, b, c) => (a !== undefined ? a : b !== undefined ? b : c);
    return {
      align_mode: String(pick(explicitParams?.align_mode, report?.align_mode, uiCur.align_mode) || 'backbone').toLowerCase(),
      reference_frame: Number(pick(explicitParams?.reference_frame, report?.reference_frame, uiCur.reference_frame) ?? 0),
      stride: Number(pick(explicitParams?.stride, report?.stride, uiCur.stride) ?? 1),
      start_frame: Number(pick(explicitParams?.start_frame, report?.start_frame, uiCur.start_frame) ?? 0),
      end_frame:
        explicitParams && Object.prototype.hasOwnProperty.call(explicitParams, 'end_frame')
          ? explicitParams.end_frame
          : report && Object.prototype.hasOwnProperty.call(report, 'end_frame')
            ? report.end_frame ?? null
            : uiCur.end_frame ?? null,
      compute_sasa: Boolean(pick(explicitParams?.compute_sasa, report?.compute_sasa, uiCur.compute_sasa)),
      sasa_max_samples: Number(pick(explicitParams?.sasa_max_samples, report?.sasa_max_samples, uiCur.sasa_max_samples) ?? 40),
      hbond_cutoff_angstrom: roundMdFloat(
        pick(explicitParams?.hbond_cutoff_angstrom, report?.hbond_cutoff_angstrom, uiCur.hbond_cutoff_angstrom) ?? 3.5
      ),
      metal_cutoff_angstrom: roundMdFloat(
        pick(explicitParams?.metal_cutoff_angstrom, report?.metal_cutoff_angstrom, uiCur.metal_cutoff_angstrom) ?? 2.8
      ),
      cluster_cutoff_angstrom: roundMdFloat(
        pick(
          explicitParams?.cluster_cutoff_angstrom,
          report?.cluster_cutoff_angstrom ?? report?.clustering?.cutoff_angstrom,
          uiCur.cluster_cutoff_angstrom
        ) ?? 1.5
      ),
      fel_temperature_k: roundMdFloat(
        pick(
          explicitParams?.fel_temperature_k,
          report?.fel_temperature_k ?? report?.pca_fel?.temperature_k,
          uiCur.fel_temperature_k
        ) ?? 300
      ),
    };
  }

  function describeMdStaleChanges() {
    if (!$c.mdReportAppliedParams) return 'parameters';
    const cur = readMdAnalyzeConfigUi();
    const diffs = [];
    const check = (key, label, unit = '') => {
      const prev = $c.mdReportAppliedParams[key];
      const next = cur[key];
      const prevNorm = typeof prev === 'number' ? roundMdFloat(prev) : prev ?? null;
      const nextNorm = typeof next === 'number' ? roundMdFloat(next) : next ?? null;
      if (prevNorm !== nextNorm) {
        const pStr = prevNorm === null || prevNorm === '' ? 'all' : `${prevNorm}${unit ? ` ${unit}` : ''}`;
        const nStr = nextNorm === null || nextNorm === '' ? 'all' : `${nextNorm}${unit ? ` ${unit}` : ''}`;
        diffs.push(`${label} ${pStr} → ${nStr}`);
      }
    };
    check('reference_frame', 'Ref');
    check('align_mode', 'Align');
    check('stride', 'Stride');
    check('start_frame', 'Start');
    check('end_frame', 'End');
    check('compute_sasa', 'SASA');
    check('sasa_max_samples', 'SASA Frames');
    check('hbond_cutoff_angstrom', 'H-Bond', 'Å');
    check('metal_cutoff_angstrom', 'Metal', 'Å');
    check('cluster_cutoff_angstrom', 'Cluster', 'Å');
    check('fel_temperature_k', 'FEL Temp', 'K');
    return diffs.length ? diffs.slice(0, 3).join(', ') + (diffs.length > 3 ? ` (+${diffs.length - 3} more)` : '') : 'parameters';
  }

  function renderMdParamFeedback() {
    if (!$c.mdParamFeedback) return;
    if ($c.mdFieldErrors.size > 0) {
      const lines = Array.from($c.mdFieldErrors.values());
      $c.mdParamFeedback.textContent = lines.join('\n');
      $c.mdParamFeedback.className = 'kite-md-param-feedback is-error';
      $c.mdParamFeedback.style.display = 'block';
    } else if ($c.mdReportState && $c.mdReportStale) {
      $c.mdParamFeedback.textContent = $c.mdExternalOutdatedReason
        ? `${$c.mdExternalOutdatedReason} — click Run Trajectory Analytics to refresh charts and CSV/report exports.`
        : `Outdated report (${describeMdStaleChanges()}) — click Run Trajectory Analytics to refresh charts and CSV/report exports. Live playback remains active.`;
      $c.mdParamFeedback.className = 'kite-md-param-feedback is-warn';
      $c.mdParamFeedback.style.display = 'block';
    } else {
      $c.mdParamFeedback.textContent = '';
      $c.mdParamFeedback.className = 'kite-md-param-feedback';
      $c.mdParamFeedback.style.display = 'none';
    }
  }

  function applyMdFieldErrors(errors = []) {
    const nextMap = new Map();
    for (const item of Array.isArray(errors) ? errors : []) {
      if (!item) continue;
      const field = String(item.field || '').trim();
      const msg = String(item.message || '').trim();
      if (field && msg && !nextMap.has(field)) {
        nextMap.set(field, msg);
      }
    }
    $c.mdFieldErrors = nextMap;
    for (const [field, el] of Object.entries($c.mdParamFieldEls)) {
      if (!el) continue;
      const errMsg = $c.mdFieldErrors.get(field) || '';
      const isBad = Boolean(errMsg);
      el.classList?.toggle('is-invalid', isBad);
      if (isBad) {
        el.setAttribute?.('aria-invalid', 'true');
        el.title = errMsg;
      } else {
        el.removeAttribute?.('aria-invalid');
        const lim = $c.MD_ANALYZE_PARAM_LIMITS[field];
        el.title = $c.mdParamDefaultTitles[field] || (lim ? `Valid range: ${lim.min}–${lim.max} ${lim.unit}` : '');
      }
    }
    renderMdParamFeedback();
  }

  function evaluateMdParamsLive() {
    const cfg = readMdAnalyzeConfigUi();
    const totalFrames = Number($c.mdSessionState?.frame_count ?? 0) || null;
    const check = $c.collectMdAnalyzeValidationErrors(cfg, { totalFrames });
    applyMdFieldErrors(check.errors);
    if ($c.mdReportState && $c.mdReportAppliedSig) {
      $c.mdReportStale =
        Boolean($c.mdExternalOutdatedReason) ||
        !check.valid ||
        computeMdParamSignature(cfg) !== $c.mdReportAppliedSig;
    } else {
      $c.mdReportStale = Boolean($c.mdExternalOutdatedReason && $c.mdReportState);
    }
    renderMdParamFeedback();
    renderMdReportDetails();
    syncMdControlsState();
    return check;
  }

  function writeMdAnalyzeInputsFromParams(params) {
    if (!params || typeof params !== 'object') return;
    if (
      $c.mdRefFrame &&
      Object.prototype.hasOwnProperty.call(params, 'reference_frame') &&
      params.reference_frame !== undefined &&
      params.reference_frame !== '' &&
      Number.isFinite(Number(params.reference_frame))
    ) {
      $c.mdRefFrame.value = String(Math.max(0, Math.trunc(Number(params.reference_frame))));
    }
    if ($c.mdAlignSelect && Object.prototype.hasOwnProperty.call(params, 'align_mode') && params.align_mode) {
      $c.mdAlignSelect.value = String(params.align_mode);
    }
    if (
      $c.mdStride &&
      Object.prototype.hasOwnProperty.call(params, 'stride') &&
      params.stride !== undefined &&
      params.stride !== '' &&
      Number.isFinite(Number(params.stride))
    ) {
      $c.mdStride.value = String(Math.max(1, Math.trunc(Number(params.stride))));
    }
    if (
      $c.mdStartFrame &&
      Object.prototype.hasOwnProperty.call(params, 'start_frame') &&
      params.start_frame !== undefined &&
      params.start_frame !== '' &&
      Number.isFinite(Number(params.start_frame))
    ) {
      $c.mdStartFrame.value = String(Math.max(0, Math.trunc(Number(params.start_frame))));
    }
    if ($c.mdEndFrame && Object.prototype.hasOwnProperty.call(params, 'end_frame')) {
      $c.mdEndFrame.value =
        params.end_frame !== null &&
        params.end_frame !== undefined &&
        params.end_frame !== '' &&
        Number.isFinite(Number(params.end_frame))
          ? String(Math.trunc(Number(params.end_frame)))
          : '';
    }
    if ($c.mdComputeSasa && Object.prototype.hasOwnProperty.call(params, 'compute_sasa') && params.compute_sasa !== undefined) {
      $c.mdComputeSasa.checked = Boolean(params.compute_sasa);
    }
    if (
      $c.mdSasaSamples &&
      Object.prototype.hasOwnProperty.call(params, 'sasa_max_samples') &&
      params.sasa_max_samples !== undefined &&
      params.sasa_max_samples !== '' &&
      Number.isFinite(Number(params.sasa_max_samples))
    ) {
      $c.mdSasaSamples.value = String(Math.trunc(Number(params.sasa_max_samples)));
    }
    if (
      $c.mdHbondCutoff &&
      Object.prototype.hasOwnProperty.call(params, 'hbond_cutoff_angstrom') &&
      params.hbond_cutoff_angstrom !== undefined &&
      params.hbond_cutoff_angstrom !== '' &&
      Number.isFinite(Number(params.hbond_cutoff_angstrom))
    ) {
      $c.mdHbondCutoff.value = String(roundMdFloat(params.hbond_cutoff_angstrom));
    }
    if (
      $c.mdMetalCutoff &&
      Object.prototype.hasOwnProperty.call(params, 'metal_cutoff_angstrom') &&
      params.metal_cutoff_angstrom !== undefined &&
      params.metal_cutoff_angstrom !== '' &&
      Number.isFinite(Number(params.metal_cutoff_angstrom))
    ) {
      $c.mdMetalCutoff.value = String(roundMdFloat(params.metal_cutoff_angstrom));
    }
    if (
      $c.mdClusterCutoff &&
      Object.prototype.hasOwnProperty.call(params, 'cluster_cutoff_angstrom') &&
      params.cluster_cutoff_angstrom !== undefined &&
      params.cluster_cutoff_angstrom !== '' &&
      Number.isFinite(Number(params.cluster_cutoff_angstrom))
    ) {
      $c.mdClusterCutoff.value = String(roundMdFloat(params.cluster_cutoff_angstrom));
    }
    if (
      $c.mdFelTemp &&
      Object.prototype.hasOwnProperty.call(params, 'fel_temperature_k') &&
      params.fel_temperature_k !== undefined &&
      params.fel_temperature_k !== '' &&
      Number.isFinite(Number(params.fel_temperature_k))
    ) {
      $c.mdFelTemp.value = String(roundMdFloat(params.fel_temperature_k));
    }
  }

  function syncMdControlsState() {
    const hasSession = Boolean($c.mdSessionState);
    const totalFrames = Number($c.mdSessionState?.frame_count ?? $c.mdFrameState.totalFrames ?? 0);
    const hasReport = Boolean($c.mdReportState && Array.isArray($c.mdReportState.frames) && $c.mdReportState.frames.length);
    const hasFreshReport = Boolean(hasReport && !$c.mdReportStale && $c.mdFieldErrors.size === 0);
    const staleTip =
      hasReport && ($c.mdReportStale || $c.mdFieldErrors.size > 0)
        ? 'Analysis parameters changed or invalid — re-run Trajectory Analytics before exporting.'
        : '';
    if ($c.btnMdOpen) $c.btnMdOpen.disabled = $c.mdBusy;
    if ($c.btnMdClose) $c.btnMdClose.disabled = $c.mdBusy || !hasSession;
    if ($c.btnMdAnalyze) $c.btnMdAnalyze.disabled = $c.mdBusy || !hasSession;
    if ($c.btnMdPlay) {
      $c.btnMdPlay.disabled = $c.mdBusy || !hasSession || totalFrames <= 1;
      $c.btnMdPlay.textContent = $c.mdPlaying ? 'Pause' : 'Play';
      $c.btnMdPlay.classList.toggle('active', $c.mdPlaying);
    }
    if ($c.btnMdPrev) $c.btnMdPrev.disabled = !hasSession || totalFrames <= 1;
    if (btnMdNext) btnMdNext.disabled = !hasSession || totalFrames <= 1;
    if (mdFrameSlider) {
      mdFrameSlider.disabled = !hasSession || totalFrames <= 1;
      mdFrameSlider.min = '0';
      mdFrameSlider.max = String(Math.max(0, totalFrames - 1));
      mdFrameSlider.value = String(Math.min(Math.max(0, totalFrames - 1), Number($c.mdFrameState.frameIndex ?? 0)));
    }
    const setExportBtn = (btn, cond, defaultTitle = '') => {
      if (!btn) return;
      btn.disabled = $c.mdBusy || !cond;
      if (staleTip) btn.title = staleTip;
      else if (defaultTitle) btn.title = defaultTitle;
      else if (btn.title && btn.title.includes('re-run Trajectory Analytics')) btn.title = '';
    };
    setExportBtn($c.btnMdExportTs, hasFreshReport);
    setExportBtn($c.btnMdExportRmsf, hasFreshReport);
    setExportBtn($c.btnMdExportHbonds, hasFreshReport);
    setExportBtn($c.btnMdExportMetals, hasFreshReport);
    setExportBtn($c.btnMdExportSid, hasFreshReport);
    setExportBtn(
      $c.btnMdExportMedoids,
      hasFreshReport && Boolean($c.mdReportState?.clustering?.clusters?.length > 0),
      'Export top GROMOS conformational cluster medoids as multi-MODEL PDB'
    );
    setExportBtn($c.btnMdExportPca, hasFreshReport && Boolean($c.mdReportState?.pca_fel));
    setExportBtn($c.btnMdExportDssp, hasFreshReport && Boolean($c.mdReportState?.dssp_timeline));
    if ($c.btnMdExportChartSvg) {
      $c.btnMdExportChartSvg.disabled = !hasFreshReport;
      if (staleTip) $c.btnMdExportChartSvg.title = staleTip;
      else if ($c.btnMdExportChartSvg.title?.includes('re-run Trajectory Analytics')) $c.btnMdExportChartSvg.title = '';
    }
    setExportBtn(
      $c.btnMdPubStudio,
      hasFreshReport,
      'Open MD Publication Studio: 300/600 DPI multi-panel PNG/TIFF/SVG figures & LaTeX/Word Booktabs summary tables'
    );
    setExportBtn($c.btnMdExportPubSvg, hasFreshReport, 'Composite 6-panel A–F publication vector figure');
    setExportBtn($c.btnMdExportPubPng, hasFreshReport, 'Composite 6-panel A–F 300 DPI PNG');
    setExportBtn($c.btnMdExportPubHtml, hasFreshReport, 'Self-contained printable HTML publication report');
    if ($c.btnMdRmsf3d) $c.btnMdRmsf3d.disabled = $c.mdBusy || !hasFreshReport || !($c.mdReportState?.rmsf?.length > 0);
    if ($c.btnMdSendStudio) $c.btnMdSendStudio.disabled = $c.mdBusy || !hasSession;
    if ($c.btnMdSendEnsemble) $c.btnMdSendEnsemble.disabled = $c.mdBusy || !hasSession;
    if ($c.btnMdOpenAnalyze) $c.btnMdOpenAnalyze.disabled = $c.mdBusy || !hasSession;
    $c.mdMoviePanel?.setExternalBusy?.($c.mdBusy);
  }

  function readMdAnalyzeConfigUi() {
    // KS-36: pass raw user input strictly — never silently clamp or fill blank/invalid user fields with defaults.
    const rawNumericInput = (el, { allowBlank = false } = {}) => {
      if (!el) return undefined;
      if (el.validity?.badInput) return '(invalid number)';
      const s = String(el.value ?? '').trim();
      if (s === '') return allowBlank ? null : '';
      const n = Number(s);
      return Number.isFinite(n) ? n : s;
    };
    return {
      session_id: $c.mdSessionState?.session_id || '',
      align_mode: $c.mdAlignSelect?.value || 'backbone',
      reference_frame: rawNumericInput($c.mdRefFrame),
      stride: rawNumericInput($c.mdStride),
      start_frame: rawNumericInput($c.mdStartFrame),
      end_frame: rawNumericInput($c.mdEndFrame, { allowBlank: true }),
      compute_sasa: Boolean($c.mdComputeSasa?.checked ?? true),
      sasa_max_samples: rawNumericInput($c.mdSasaSamples),
      hbond_cutoff_angstrom: rawNumericInput($c.mdHbondCutoff),
      metal_cutoff_angstrom: rawNumericInput($c.mdMetalCutoff),
      compute_advanced_dynamics: true,
      cluster_cutoff_angstrom: rawNumericInput($c.mdClusterCutoff),
      fel_temperature_k: rawNumericInput($c.mdFelTemp),
    };
  }

  function renderMdFrameReadout() {
    if (!mdFrameReadout) return;
    const total = Number($c.mdFrameState.totalFrames ?? $c.mdSessionState?.frame_count ?? 0);
    const idx = Number($c.mdFrameState.frameIndex ?? 0);
    const dispFrame = total > 0 ? Math.min(total, idx + 1) : 0;
    const timeStr =
      $c.mdFrameState.timePs != null && Number.isFinite(Number($c.mdFrameState.timePs))
        ? `${Number($c.mdFrameState.timePs).toFixed(1)} ps`
        : '—';
    const rmsdStr =
      $c.mdFrameState.rmsdAngstrom != null && Number.isFinite(Number($c.mdFrameState.rmsdAngstrom))
        ? ` · RMSD ${Number($c.mdFrameState.rmsdAngstrom).toFixed(2)} Å`
        : '';
    const ligStr =
      $c.mdFrameState.ligandRmsdAngstrom != null && Number.isFinite(Number($c.mdFrameState.ligandRmsdAngstrom))
        ? ` · Lig ${Number($c.mdFrameState.ligandRmsdAngstrom).toFixed(2)} Å`
        : '';
    const rgStr =
      $c.mdFrameState.rgAngstrom != null && Number.isFinite(Number($c.mdFrameState.rgAngstrom))
        ? ` · Rg ${Number($c.mdFrameState.rgAngstrom).toFixed(2)} Å`
        : '';
    const refIdx = Number.isFinite(Number($c.mdFrameState.referenceFrame))
      ? Math.max(0, Math.trunc(Number($c.mdFrameState.referenceFrame)))
      : 0;
    const refStr = total > 0 ? ` · Ref #${refIdx + 1} (idx ${refIdx})` : '';
    mdFrameReadout.textContent = `Frame ${dispFrame} / ${total} · ${timeStr}${rmsdStr}${ligStr}${rgStr}${refStr}`;
  }

  function renderMdSessionInfo() {
    if ($c.mdSessionBadge) {
      if (!$c.mdSessionState) {
        $c.mdSessionBadge.textContent = 'Standby';
        $c.mdSessionBadge.className = 'kite-badge';
      } else {
        $c.mdSessionBadge.textContent = `${$c.mdSessionState.frame_count} frames`;
        $c.mdSessionBadge.className = 'kite-badge ok';
      }
    }
    if ($c.mdSessionMeta) {
      if (!$c.mdSessionState) {
        $c.mdSessionMeta.textContent = 'No trajectory session loaded.';
      } else {
        const spanPs = Math.max(0, Number($c.mdSessionState.end_time_ps ?? 0) - Number($c.mdSessionState.start_time_ps ?? 0));
        const ligTxt = $c.mdSessionState.ligand_res ? ` · Ligand ${$c.mdSessionState.ligand_res}` : '';
        const boxTxt = $c.mdSessionState.has_box ? ' · PBC Box' : '';
        $c.mdSessionMeta.textContent = `${$c.mdSessionState.title || $c.mdSessionState.session_id} · ${$c.mdSessionState.solute_atoms} solute atoms (${$c.mdSessionState.protein_atoms} protein, ${$c.mdSessionState.ligand_atoms} lig, ${$c.mdSessionState.metal_atoms} metals) · ${spanPs.toFixed(1)} ps${ligTxt}${boxTxt}`;
      }
    }
  }

  function renderMdReportDetails() {
    const r = $c.mdReportState;
    $c.mount.querySelector('#md-kpi-bb').textContent = r
      ? `${Number(r.mean_backbone_rmsd_angstrom ?? 0).toFixed(2)} / ${Number(r.max_backbone_rmsd_angstrom ?? 0).toFixed(2)} Å`
      : '—';
    $c.mount.querySelector('#md-kpi-lig').textContent =
      r && r.mean_ligand_rmsd_angstrom != null ? `${Number(r.mean_ligand_rmsd_angstrom).toFixed(2)} Å` : '—';
    $c.mount.querySelector('#md-kpi-rg').textContent = r ? `${Number(r.mean_rg_angstrom ?? 0).toFixed(2)} Å` : '—';
    $c.mount.querySelector('#md-kpi-sasa').textContent =
      r && r.mean_sasa_angstrom2 != null
        ? `${Number(r.mean_sasa_angstrom2).toFixed(0)} / ${r.mean_buried_sasa_angstrom2 != null ? Number(r.mean_buried_sasa_angstrom2).toFixed(0) : '0'} Å²`
        : '—';
    const topHb = r?.hbonds?.[0];
    $c.mount.querySelector('#md-kpi-hb').textContent = topHb ? `${Number(topHb.occupancy_pct).toFixed(0)}%` : '—';
    const firstMetal = r?.metals?.[0];
    $c.mount.querySelector('#md-kpi-metal').textContent = firstMetal
      ? `${Number(firstMetal.mean_coord_number ?? 0).toFixed(1)} (${firstMetal.element})`
      : '—';

    if ($c.mdAnalyzeBadge) {
      if ($c.mdBusy) {
        $c.mdAnalyzeBadge.textContent = 'Running...';
        $c.mdAnalyzeBadge.className = 'kite-badge accent';
      } else if ($c.mdFieldErrors.size > 0 && !r) {
        $c.mdAnalyzeBadge.textContent = $c.mdAnalyzeError ? 'Failed' : 'Invalid Params';
        $c.mdAnalyzeBadge.className = 'kite-badge err';
      } else if ($c.mdAnalyzeError && !r) {
        $c.mdAnalyzeBadge.textContent = 'Failed';
        $c.mdAnalyzeBadge.className = 'kite-badge err';
      } else if (!r) {
        $c.mdAnalyzeBadge.textContent = $c.mdSessionState ? 'Not Analyzed' : 'Idle';
        $c.mdAnalyzeBadge.className = 'kite-badge';
      } else if ($c.mdFieldErrors.size > 0) {
        $c.mdAnalyzeBadge.textContent = 'Invalid Params';
        $c.mdAnalyzeBadge.className = 'kite-badge err';
      } else if ($c.mdReportStale) {
        $c.mdAnalyzeBadge.textContent = 'Outdated · Re-run';
        $c.mdAnalyzeBadge.className = 'kite-badge warn';
      } else {
        const refIdx = Number(r.reference_frame ?? 0);
        const alignLbl = r.align_mode === 'ca' ? 'Cα' : r.align_mode === 'none' ? 'Unaligned' : 'BB';
        $c.mdAnalyzeBadge.textContent = `${r.analyzed_frames} frames · Ref ${refIdx} (${alignLbl}) · ${r.compute_ms} ms`;
        $c.mdAnalyzeBadge.className = 'kite-badge ok';
      }
    }

    const mdEmptyState = currentMdEmptyState();
    if ($c.mdHbondsTbody) {
      if (!r) {
        const msg = $c.resolveMdEmptyMessage({
          report: null,
          emptyState: mdEmptyState,
          loadedHint: 'compute persistent H-bonds',
          unloadedHint: 'inspect persistent H-bonds',
        });
        $c.mdHbondsTbody.innerHTML = `<tr><td colspan="4" class="kite-empty">${$c.escapeHtml(msg)}</td></tr>`;
      } else if (!r.hbonds?.length) {
        $c.mdHbondsTbody.innerHTML = '<tr><td colspan="4" class="kite-empty">No persistent H-bonds found above cutoff.</td></tr>';
      } else {
        $c.mdHbondsTbody.innerHTML = r.hbonds
          .slice(0, 24)
          .map((hb) => {
            const key = `${hb.protein_chain}:${hb.protein_res_seq}`;
            return `<tr data-md-res="${$c.escapeHtml(key)}" data-md-chain="${$c.escapeHtml(hb.protein_chain)}" data-md-resseq="${Number(hb.protein_res_seq)}" style="cursor:pointer">
              <td>${$c.escapeHtml(hb.protein_res_name)} ${$c.escapeHtml(hb.protein_chain)}:${Number(hb.protein_res_seq)} (${$c.escapeHtml(hb.protein_atom)})</td>
              <td>${$c.escapeHtml(hb.partner_label)}.${$c.escapeHtml(hb.partner_atom)}</td>
              <td class="num">${Number(hb.occupancy_pct).toFixed(0)}%</td>
              <td class="num">${Number(hb.mean_distance_angstrom).toFixed(2)} Å</td>
            </tr>`;
          })
          .join('');
        $c.mdHbondsTbody.querySelectorAll('tr[data-md-res]').forEach((row) => {
          row.addEventListener('click', () => {
            const key = row.getAttribute('data-md-res') || '';
            const chain = row.getAttribute('data-md-chain') || '';
            const resSeq = Number(row.getAttribute('data-md-resseq'));
            if (key && chain && Number.isFinite(resSeq)) {
              $c.mdSelectedResKey = key;
              if ($c.mdChartTab === 'rmsf') renderMdChartView();
              $c.onMdFocusResidue?.({ chain, res_seq: resSeq, key });
            }
          });
        });
      }
    }

    if ($c.mdMetalsList) {
      if (!r) {
        let loadedMetalHint = 'evaluate metal coordination';
        const nMetals = Number($c.mdSessionState?.metal_atoms ?? 0);
        if ($c.mdSessionState && nMetals > 0) {
          loadedMetalHint = `evaluate coordination for ${nMetals} loaded metal atom${nMetals === 1 ? '' : 's'}`;
        }
        const msg = $c.resolveMdEmptyMessage({
          report: null,
          emptyState: mdEmptyState,
          loadedHint: loadedMetalHint,
          unloadedHint: 'inspect metal coordination',
        });
        $c.mdMetalsList.innerHTML = `<div class="kite-md-metal-empty">${$c.escapeHtml(msg)}</div>`;
      } else if (!r.metals?.length) {
        $c.mdMetalsList.innerHTML = '<div class="kite-md-metal-empty">No coordinated metals in solute.</div>';
      } else {
        $c.mdMetalsList.innerHTML = r.metals
          .map((m) => {
            const donorChips = (m.donors || [])
              .slice(0, 6)
              .map((d) => {
                const match = String(d.donor_label || '').match(/([A-Za-z0-9]+):(-?\d+)/);
                const attrs = match
                  ? `data-md-res="${$c.escapeHtml(match[1])}:${match[2]}" data-md-chain="${$c.escapeHtml(match[1])}" data-md-resseq="${match[2]}"`
                  : '';
                return `<button type="button" class="kite-chip sm kite-md-donor-chip" ${attrs}>${$c.escapeHtml(d.donor_label)}.${$c.escapeHtml(d.donor_atom)} · ${Number(d.occupancy_pct).toFixed(0)}%</button>`;
              })
              .join('');
            return `<div class="kite-md-metal-item">
              <div class="kite-md-metal-head"><strong>${$c.escapeHtml(m.metal_label)}</strong><span>Mean CN ${Number(m.mean_coord_number ?? 0).toFixed(2)}</span></div>
              <div class="kite-md-donor-row">${donorChips || '<span class="kite-muted">No donors within cutoff</span>'}</div>
            </div>`;
          })
          .join('');
        $c.mdMetalsList.querySelectorAll('button[data-md-res]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const key = btn.getAttribute('data-md-res') || '';
            const chain = btn.getAttribute('data-md-chain') || '';
            const resSeq = Number(btn.getAttribute('data-md-resseq'));
            if (key && chain && Number.isFinite(resSeq)) {
              $c.mdSelectedResKey = key;
              $c.onMdFocusResidue?.({ chain, res_seq: resSeq, key });
            }
          });
        });
      }
    }
  }

  $c.btnMdPickTopo?.addEventListener('click', async () => {
    const picked = await $c.onMdPickFile?.('topology');
    if (picked) {
      $c.mdPickedTopoUpload = null;
      if ($c.mdTopoPathInput) $c.mdTopoPathInput.value = picked;
    } else if (picked === null) {
      $c.inputMdTopoFile?.click?.();
    }
  });

  $c.btnMdPickTraj?.addEventListener('click', async () => {
    const picked = await $c.onMdPickFile?.('trajectory');
    if (picked) {
      $c.mdPickedTrajUpload = null;
      if ($c.mdTrajPathInput) $c.mdTrajPathInput.value = picked;
    } else if (picked === null) {
      $c.inputMdTrajFile?.click?.();
    }
  });

  $c.inputMdTopoFile?.addEventListener('change', async () => {
    const file = $c.inputMdTopoFile.files?.[0];
    if (!file) return;
    const text = typeof file.text === 'function' ? await file.text() : '';
    $c.mdPickedTopoUpload = { filename: file.name, text };
    if ($c.mdTopoPathInput) $c.mdTopoPathInput.value = file.name;
    $c.inputMdTopoFile.value = '';
  });

  $c.inputMdTrajFile?.addEventListener('change', async () => {
    const file = $c.inputMdTrajFile.files?.[0];
    if (!file) return;
    const buf = typeof file.arrayBuffer === 'function' ? await file.arrayBuffer() : new ArrayBuffer(0);
    $c.mdPickedTrajUpload = { filename: file.name, bytes: new Uint8Array(buf) };
    if ($c.mdTrajPathInput) $c.mdTrajPathInput.value = file.name;
    $c.inputMdTrajFile.value = '';
  });

  $c.btnMdOpen?.addEventListener('click', () => {
    const topoVal = $c.mdTopoPathInput?.value?.trim() || '';
    const trajVal = $c.mdTrajPathInput?.value?.trim() || '';
    const ligandRes = $c.mdLigandResInput?.value?.trim() || null;
    const stripSolvent = Boolean($c.mdStripSolvent?.checked ?? true);
    const keepPocketWaters = stripSolvent && Boolean($c.mdKeepPocketWaters?.checked) ? 5.0 : null;
    const unwrapPbc = Boolean($c.mdUnwrapPbc?.checked ?? true);
    const pocketWaterField = keepPocketWaters != null ? { keep_pocket_waters_angstrom: keepPocketWaters } : {};
    if ($c.mdPickedTopoUpload && (!topoVal || topoVal === $c.mdPickedTopoUpload.filename)) {
      $c.onMdUploadSession?.({
        topology_filename: $c.mdPickedTopoUpload.filename,
        topology_text: $c.mdPickedTopoUpload.text,
        trajectory_filename:
          $c.mdPickedTrajUpload && (!trajVal || trajVal === $c.mdPickedTrajUpload.filename)
            ? $c.mdPickedTrajUpload.filename
            : null,
        trajectory_bytes:
          $c.mdPickedTrajUpload && (!trajVal || trajVal === $c.mdPickedTrajUpload.filename)
            ? $c.mdPickedTrajUpload.bytes
            : null,
        strip_solvent: stripSolvent,
        ligand_res: ligandRes,
        ...pocketWaterField,
      });
    } else {
      $c.onMdOpenSession?.({
        topology_path: topoVal,
        trajectory_path: trajVal || null,
        strip_solvent: stripSolvent,
        ligand_res: ligandRes,
        ...pocketWaterField,
      });
    }
    const playbackOpts = {
      fps: Number(mdFpsSelect?.value || 24),
      step: Math.max(1, Math.round(Number(mdStepSelect?.value || 1))),
      smoothWindow: Math.max(0, Math.min(15, Math.round(Number(mdSmoothInput?.value || 0)))),
      loop: Boolean(mdLoopCheck?.checked ?? true),
      liveAlign: Boolean(mdLiveAlignCheck?.checked ?? true),
      unwrapPbc,
    };
    if (mdSmoothValue) mdSmoothValue.textContent = String(playbackOpts.smoothWindow);
    $c.onMdPlaybackSettingsChange?.(playbackOpts);
  });

  $c.btnMdClose?.addEventListener('click', () => {
    $c.onMdCloseSession?.();
  });

  $c.btnMdAnalyze?.addEventListener('click', () => {
    $c.onMdAnalyze?.(readMdAnalyzeConfigUi());
  });

  $c.btnMdPlay?.addEventListener('click', () => {
    $c.onMdPlayToggle?.(!$c.mdPlaying);
  });

  $c.btnMdPrev?.addEventListener('click', () => {
    const total = Number($c.mdFrameState.totalFrames ?? $c.mdSessionState?.frame_count ?? 0);
    if (total <= 0) return;
    const prev = $c.mdFrameState.frameIndex > 0 ? $c.mdFrameState.frameIndex - 1 : total - 1;
    $c.onMdSeekFrame?.(prev);
  });

  btnMdNext?.addEventListener('click', () => {
    const total = Number($c.mdFrameState.totalFrames ?? $c.mdSessionState?.frame_count ?? 0);
    if (total <= 0) return;
    const next = (Number($c.mdFrameState.frameIndex ?? 0) + 1) % total;
    $c.onMdSeekFrame?.(next);
  });

  const emitSliderSeek = () => {
    const idx = Math.max(0, Math.round(Number(mdFrameSlider?.value ?? 0)));
    $c.onMdSeekFrame?.(idx);
  };
  mdFrameSlider?.addEventListener('input', emitSliderSeek);
  mdFrameSlider?.addEventListener('change', emitSliderSeek);

  const emitPlaybackOpts = () => {
    const smoothWindow = Math.max(0, Math.min(15, Math.round(Number(mdSmoothInput?.value || 0))));
    if (mdSmoothValue) mdSmoothValue.textContent = String(smoothWindow);
    $c.onMdPlaybackSettingsChange?.({
      fps: Number(mdFpsSelect?.value || 24),
      step: Math.max(1, Math.round(Number(mdStepSelect?.value || 1))),
      smoothWindow,
      loop: Boolean(mdLoopCheck?.checked ?? true),
      liveAlign: Boolean(mdLiveAlignCheck?.checked ?? true),
      unwrapPbc: Boolean($c.mdUnwrapPbc?.checked ?? true),
    });
  };
  mdSmoothInput?.addEventListener('input', emitPlaybackOpts);
  mdSmoothInput?.addEventListener('change', emitPlaybackOpts);
  mdStepSelect?.addEventListener('change', emitPlaybackOpts);
  mdFpsSelect?.addEventListener('change', emitPlaybackOpts);
  mdLoopCheck?.addEventListener('change', emitPlaybackOpts);
  mdLiveAlignCheck?.addEventListener('change', emitPlaybackOpts);
  $c.mdAlignSelect?.addEventListener('change', () => {
    $c.onMdPlaybackSettingsChange?.({ alignMode: $c.mdAlignSelect.value || 'backbone' });
    evaluateMdParamsLive();
  });
  const handleMdRefChange = () => {
    const raw = $c.mdRefFrame?.value?.trim() ?? '';
    const total = Number($c.mdSessionState?.frame_count ?? 0);
    if (/^\d+$/.test(raw)) {
      const refIdx = Number(raw);
      if (Number.isInteger(refIdx) && refIdx >= 0 && (total <= 0 || refIdx < total)) {
        $c.onMdPlaybackSettingsChange?.({ referenceFrame: refIdx });
      }
    }
    evaluateMdParamsLive();
  };
  $c.mdRefFrame?.addEventListener('change', handleMdRefChange);
  $c.mdRefFrame?.addEventListener('input', evaluateMdParamsLive);
  for (const el of [
    $c.mdStride,
    $c.mdStartFrame,
    $c.mdEndFrame,
    $c.mdSasaSamples,
    $c.mdHbondCutoff,
    $c.mdMetalCutoff,
    $c.mdClusterCutoff,
    $c.mdFelTemp,
  ]) {
    el?.addEventListener('input', evaluateMdParamsLive);
    el?.addEventListener('change', evaluateMdParamsLive);
  }
  $c.mdComputeSasa?.addEventListener('change', evaluateMdParamsLive);
  $c.mdUnwrapPbc?.addEventListener('change', emitPlaybackOpts);

  function ensureMdDockHeightForTab(tab) {
    const hasSidTimeline = Boolean($c.mdReportState?.interaction_timeline?.residues?.length);
    const minComfort =
      tab === 'diagram2d'
        ? 410
        : (tab === 'contacts' && hasSidTimeline) ||
            ['geometry', 'pca_fel', 'clusters', 'dccm', 'dssp', 'energy', 'compare'].includes(tab)
          ? 360
          : tab === 'storyboard'
            ? 320
            : 0;
    if (minComfort > 0 && $c.mdDockHeight < minComfort) {
      applyMdDockHeight(minComfort);
    }
  }

  $c.mount.querySelectorAll('.kite-md-chart-tab[data-md-chart]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextTab = btn.dataset.mdChart || 'rmsd';
      $c.mdChartTab = nextTab;
      ensureMdDockHeightForTab(nextTab);
      renderMdChartView();
      if (nextTab === 'diagram2d' && $c.mdSessionState?.session_id) {
        $c.onMdRequest2dOccupancy?.({ autoOnly: true });
      } else if (nextTab === 'geometry' && $c.mdSessionState?.session_id) {
        $c.onMdComputeGeometry?.({ autoPresetOnly: true });
      } else if (nextTab === 'energy' && $c.mdSessionState?.session_id && $c.mdSessionState?.ligand_atoms > 0) {
        if (!$c.mdAdvancedPanel.getBindingEnergyReport()) {
          $c.onMdScoreBindingEnergy?.({
            session_id: $c.mdSessionState.session_id,
            engine: 'built_in_vina_empirical',
            sample_count: 12,
            use_cluster_medoids: false,
          });
        }
      }
    });
  });

  $c.btnMdRmsf3d?.addEventListener('click', () => {
    if (!$c.mdReportState?.rmsf?.length) return;
    $c.onMdToggleRmsfHeatmap?.(!$c.mdRmsfHeatmapActive);
  });

  $c.btnMdExportTs?.addEventListener('click', () => $c.onMdExportCsv?.('time_series'));
  $c.btnMdExportRmsf?.addEventListener('click', () => $c.onMdExportCsv?.('rmsf'));
  $c.btnMdExportHbonds?.addEventListener('click', () => $c.onMdExportCsv?.('hbonds'));
  $c.btnMdExportMetals?.addEventListener('click', () => $c.onMdExportCsv?.('metals'));
  $c.btnMdExportSid?.addEventListener('click', () => $c.onMdExportCsv?.('interaction_timeline'));
  $c.btnMdExportMedoids?.addEventListener('click', () => $c.onMdExportCsv?.('cluster_medoids_pdb'));
  $c.btnMdExportPca?.addEventListener('click', () => $c.onMdExportCsv?.('pca'));
  $c.btnMdExportDssp?.addEventListener('click', () => $c.onMdExportCsv?.('dssp'));
  $c.btnMdExportChartSvg?.addEventListener('click', async () => {
    if (!$c.mdReportState || $c.mdReportStale || $c.mdFieldErrors.size > 0) return;
    const rawSvg = buildMdChartSvgString($c.mdChartTab);
    const mdProv = resolveMdChartProvenanceTier($c.mdSessionState, $c.mdReportState);
    const svgText = stampSvgProvenanceBanner(rawSvg, mdProv);
    const base = ($c.mdSessionState?.title || $c.mdSessionState?.session_id || 'md_trajectory')
      .replace(/[^A-Za-z0-9_-]+/g, '_');
    const filename = `${base}_${$c.mdChartTab}.svg`;
    await $c.onDownloadArtifact?.({
      filename,
      mimeType: 'image/svg+xml;charset=utf-8',
      bytes: new TextEncoder().encode(svgText),
      filterName: 'SVG Vector Image',
      extensions: ['svg'],
    });
  });
  const composePubFigure = () =>
    $c.buildMdPublicationFigureSvg({
      session: $c.mdSessionState,
      report: $c.mdReportState,
      energyReport: $c.mdAdvancedPanel.getBindingEnergyReport(),
      diagram2dSvg: $c.mdGeometryAnd2dPanel.get2dOccupancySvg(),
    });
  const mdPubStudioModal = $c.bindMdPubStudioModal({
    mount: $c.mount,
    getMdSnapshot: () => ({
      session: $c.mdSessionState,
      report: $c.mdReportState,
      energyReport: $c.mdAdvancedPanel.getBindingEnergyReport(),
      thermoReport: $c.mdAdvancedPanel.getThermodynamicsReport?.() || null,
      comparisonReport: $c.mdAdvancedPanel.getComparisonReport(),
      pinnedRuns: $c.mdAdvancedPanel.getPinnedRuns?.() || [],
      diagram2dSvg: $c.mdGeometryAnd2dPanel.get2dOccupancySvg(),
    }),
    onSaveExportFile: (payload) => {
      if (typeof $c.onDownloadArtifact === 'function') {
        return $c.onDownloadArtifact({
          ...payload,
          mimeType: payload.mimeType || payload.mime,
        });
      }
      if (typeof $c.onSaveExportFile === 'function') {
        return $c.onSaveExportFile({
          ...payload,
          mime: payload.mime || payload.mimeType,
        });
      }
      return undefined;
    },
  });
  $c.btnMdPubStudio?.addEventListener('click', () => {
    if (!$c.mdReportState || $c.mdReportStale || $c.mdFieldErrors.size > 0) return;
    mdPubStudioModal.open({ view: 'figure' });
  });
  $c.btnMdExportPubSvg?.addEventListener('click', async () => {
    if (!$c.mdReportState || $c.mdReportStale || $c.mdFieldErrors.size > 0) return;
    const base = ($c.mdSessionState?.title || $c.mdSessionState?.session_id || 'md_trajectory')
      .replace(/[^A-Za-z0-9_-]+/g, '_')
      .slice(0, 32);
    await $c.onDownloadArtifact?.({
      filename: `${base}_pub_figure.svg`,
      mimeType: 'image/svg+xml;charset=utf-8',
      bytes: new TextEncoder().encode(composePubFigure()),
      filterName: 'Publication SVG Figure',
      extensions: ['svg'],
    });
  });
  $c.btnMdExportPubPng?.addEventListener('click', async () => {
    if (!$c.mdReportState || $c.mdReportStale || $c.mdFieldErrors.size > 0) return;
    const base = ($c.mdSessionState?.title || $c.mdSessionState?.session_id || 'md_trajectory')
      .replace(/[^A-Za-z0-9_-]+/g, '_')
      .slice(0, 32);
    const rawBytes = await $c.svgMarkupToPngBytes(composePubFigure(), 2);
    let bytes = rawBytes;
    try {
      bytes = $c.injectFigurePngDpi(rawBytes, 300);
    } catch {
      bytes = rawBytes;
    }
    await $c.onDownloadArtifact?.({
      filename: `${base}_pub_figure_300dpi.png`,
      mimeType: 'image/png',
      bytes,
      filterName: 'PNG Image (300 DPI)',
      extensions: ['png'],
    });
  });
  $c.btnMdExportPubHtml?.addEventListener('click', async () => {
    if (!$c.mdReportState || $c.mdReportStale || $c.mdFieldErrors.size > 0) return;
    const base = ($c.mdSessionState?.title || $c.mdSessionState?.session_id || 'md_trajectory')
      .replace(/[^A-Za-z0-9_-]+/g, '_')
      .slice(0, 32);
    const html = $c.buildMdPublicationReportHtml({
      session: $c.mdSessionState,
      report: $c.mdReportState,
      energyReport: $c.mdAdvancedPanel.getBindingEnergyReport(),
      diagram2dSvg: $c.mdGeometryAnd2dPanel.get2dOccupancySvg(),
      comparisonReport: $c.mdAdvancedPanel.getComparisonReport(),
    });
    await $c.onDownloadArtifact?.({
      filename: `${base}_md_report.html`,
      mimeType: 'text/html; charset=utf-8',
      bytes: new TextEncoder().encode(html),
      filterName: 'HTML Publication Report',
      extensions: ['html'],
    });
  });
  $c.btnMdSendStudio?.addEventListener('click', () => $c.onMdSnapshotToStudio?.(Number($c.mdFrameState.frameIndex ?? 0)));
  $c.btnMdOpenAnalyze?.addEventListener('click', () => $c.onMdSnapshotToAnalyze?.(Number($c.mdFrameState.frameIndex ?? 0)));
  $c.btnMdSendEnsemble?.addEventListener('click', () => $c.onMdSendEnsembleToMatrix?.());

  $c.activeMdDockDrag = false;
  const beginMdDockResize = (e) => {
    if ($c.activeMdDockDrag) return;
    if (e?.button !== undefined && e.button !== 0) return;
    $c.activeMdDockDrag = true;
    e?.preventDefault?.();
    const startY = Number(e?.clientY) || 0;
    const rectH = Number($c.mdWorkbenchDock?.getBoundingClientRect?.()?.height);
    const startHeight = Number.isFinite(rectH) && rectH > 0 ? rectH : $c.mdDockHeight;
    $c.mdWorkbenchDock?.classList?.add('is-resizing');
    const moveEvtName = e?.type === 'mousedown' ? 'mousemove' : 'pointermove';
    const upEvtName = e?.type === 'mousedown' ? 'mouseup' : 'pointerup';
    const targetWin =
      typeof window !== 'undefined' && typeof window.addEventListener === 'function'
        ? window
        : $c.mount;
    const onMove = (moveEvt) => {
      const clientY = Number(moveEvt?.clientY);
      if (!Number.isFinite(clientY)) return;
      applyMdDockHeight(startHeight + (startY - clientY));
    };
    const finish = () => {
      if (!$c.activeMdDockDrag) return;
      $c.activeMdDockDrag = false;
      $c.mdWorkbenchDock?.classList?.remove('is-resizing');
      targetWin?.removeEventListener?.(moveEvtName, onMove);
      targetWin?.removeEventListener?.(upEvtName, finish);
      targetWin?.removeEventListener?.('pointercancel', finish);
      targetWin?.removeEventListener?.('blur', finish);
    };
    targetWin?.addEventListener?.(moveEvtName, onMove);
    targetWin?.addEventListener?.(upEvtName, finish);
    targetWin?.addEventListener?.('pointercancel', finish);
    targetWin?.addEventListener?.('blur', finish);
  };
  $c.mdDockResizer?.addEventListener('pointerdown', beginMdDockResize);
  $c.mdDockResizer?.addEventListener('mousedown', beginMdDockResize);
  $c.mdDockResizer?.addEventListener('dblclick', () => {
    const expandedTarget = getMdDockMaxHeight();
    if ($c.mdDockHeight < expandedTarget - 32) {
      applyMdDockHeight(expandedTarget);
    } else {
      applyMdDockHeight($c.DEFAULT_MD_DOCK_HEIGHT);
    }
  });
  $c.mdDockResizer?.addEventListener('keydown', (e) => {
    if (e?.key === 'ArrowUp') {
      e.preventDefault?.();
      applyMdDockHeight($c.mdDockHeight + 32);
    } else if (e?.key === 'ArrowDown') {
      e.preventDefault?.();
      applyMdDockHeight($c.mdDockHeight - 32);
    }
  });

  renderMdSessionInfo();
  renderMdFrameReadout();
  renderMdReportDetails();
  renderMdChartView();
  syncMdControlsState();
  return { btnMdNext, mdFrameSlider, mdFrameReadout, mdSmoothInput, mdSmoothValue, mdStepSelect, mdFpsSelect, mdLoopCheck, mdLiveAlignCheck, mdChartHost, getMdDockMaxHeight, applyMdDockHeight, currentMdEmptyState, buildMdChartSvgString, renderMdChartView, roundMdFloat, computeMdParamSignature, buildAppliedParamsFromReport, describeMdStaleChanges, renderMdParamFeedback, applyMdFieldErrors, evaluateMdParamsLive, writeMdAnalyzeInputsFromParams, syncMdControlsState, readMdAnalyzeConfigUi, renderMdFrameReadout, renderMdSessionInfo, renderMdReportDetails, emitSliderSeek, emitPlaybackOpts, handleMdRefChange, ensureMdDockHeightForTab, composePubFigure, mdPubStudioModal, beginMdDockResize };
}
