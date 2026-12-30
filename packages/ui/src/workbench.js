import {
  renderAffinityConfigHtml,
  renderDockingAffinityResultsHtml,
  renderTierCapabilitiesHtml,
  bindAffinityPanel,
} from './panels/affinityPanel.js';
import {
  renderTab5InspectorHtml,
  renderTab5WorkbenchDockHtml,
  bindTab5AffinityPanel,
} from './panels/tab5AffinityPanel.js';
import {
  bindEngineInstallerActions,
  getEngineModelSetupNeeds,
  getEngineStatusDotClass,
  getPrimaryDockButtonMeta,
  inferMissingEngineIdFromError,
  renderInlineEngineInstallCardHtml,
  renderManagedEnginesListHtml,
} from './panels/engineInstallerCard.js';
import {
  renderPoseComparisonCardHtml,
  bindPoseComparisonPanel,
} from './panels/poseComparisonPanel.js';
import {
  renderProjectTopbarControlsHtml,
  renderProjectModalHtml,
  bindProjectPanel,
} from './panels/projectPanel.js';
import {
  renderAppUpdateTopbarChipHtml,
  renderAppUpdateModalHtml,
  bindAppUpdateModal,
} from './panels/appUpdateModal.js';
import {
  extractStructuredErrorCode,
  renderBugReportTopbarBtnHtml,
  renderBugReportWelcomeBtnHtml,
  renderCrashRecoveryBannerHtml,
  renderBugReportModalHtml,
  bindBugReportModal,
} from './panels/bugReportModal.js';
import {
  renderUsageSurveyWelcomeCardHtml,
  renderUsageSurveyModalHtml,
  bindUsageSurveyModal,
} from './panels/usageSurveyModal.js';
import { buildDockingMethodsParagraph } from './methodsCitation.js';
import {
  renderMethodsWriterModalHtml,
  bindMethodsWriterModal,
} from './panels/methodsWriterModal.js';
import {
  renderStudioPngModalHtml,
  bindStudioPngModal,
} from './panels/studioPngExportModal.js';
import {
  renderPublicationFigureModalHtml,
  bindPublicationFigureModal,
} from './panels/publicationFigureModal.js';
import {
  renderDockingTableModalHtml,
  bindDockingTableModal,
} from './panels/dockingTableModal.js';
import {
  buildBatchTriageCsv,
  buildBatchTriageKey,
  buildPoseTriageKey,
  deserializeTriageFromProject,
  filterRowsByTriage,
  formatTriageLabel,
  getTriageEntry,
  normalizeTriageMap,
  serializeTriageForProject,
  setTriageDecision,
  summarizeTriageCounts,
} from './hitTriage.js';
import {
  CURATED_SAMPLE_STUDIES,
  buildCuratedTriageShowcaseStudy,
  getSampleStudyById,
} from './sampleStudies.js';
import {
  renderScriptConsoleHtml,
  bindScriptConsole,
} from './panels/scriptConsolePanel.js';
import {
  renderMdPubStudioModalHtml,
  bindMdPubStudioModal,
} from './panels/mdPubStudioModal.js';
import {
  renderAffinityPubStudioModalHtml,
  bindAffinityPubStudioModal,
} from './panels/affinityPubStudioModal.js';
import { injectFigurePngDpi } from './publicationFigure.js';
import { bindCopilotPanel } from './panels/copilotPanel.js';
import {
  renderImportAssignBarHtml,
  renderBatchWizardOverlayHtml,
  createCampaignWizardController,
} from './panels/campaignWizardPanel.js';
import {
  DEFAULT_DIAGRAM_2D_THEME_ID,
  DIAGRAM_2D_THEME_LIST,
  DIAGRAM_2D_THEMES,
  bindInteractionDiagram2dEvents,
  diagramSvgToBytes,
  downloadDiagramPng,
  downloadDiagramSvg,
  renderInteractionDiagram2dSvg,
  svgMarkupToPngBytes,
} from './diagram2d.js';
import {
  DEFAULT_WELCOME_SCENE_ID,
  WELCOME_SCENES,
  WELCOME_SCENE_STORAGE_KEY,
  getWelcomeSceneById,
} from './welcomeScenes.js';
import {
  EngineInstallState,
  KiteProfile,
  MD_ANALYZE_PARAM_LIMITS,
  PROFILE_ENGINE_PRESETS,
  PROFILE_GENERATOR_NAMES,
  collectMdAnalyzeValidationErrors,
  enginesToSearchConfig,
  formatBatchRowErrorDetail,
  formatPoseScoreSummary,
  getNativeScoreUnitMeta,
  isBatchRowPoseAvailable,
  isEngineReadyState,
  isVinaStylePipeline,
  matchPresetForSearchConfig,
  pipelineSupportsUserSeed,
  pipelineToEngineId,
  resolveMolstarPosePillLabel,
  searchConfigToEngineNames,
  supportsUniversalRescore,
} from '@kite-studio/bridge';
import {
  renderMdContactsChartSvg,
  renderMdRgSasaChartSvg,
  renderMdRmsdChartSvg,
  renderMdRmsfChartSvg,
  renderMdSidChartSvg,
  resolveMdEmptyMessage,
  updateMdChartCursor,
} from './mdCharts.js';
import {
  SideViewHud,
} from './panels/sideViewHud.js';
import {
  renderViewOpticsCardHtml,
  createViewOpticsPanelController,
} from './panels/viewOpticsPanel.js';
import {
  renderResidueSelectionCardHtml,
  createResidueSelectionController,
} from './panels/residueSelectionPanel.js';
import {
  renderMutationLabCardHtml,
  createMutationLabController,
} from './panels/mutationLabPanel.js';
import {
  renderPocketHunterCardHtml,
  createPocketHunterController,
} from './panels/pocketHunterPanel.js';
import {
  renderMedchemLabCardHtml,
  createMedchemLabController,
} from './panels/medchemLabPanel.js';
import {
  renderPharmacophoreCardHtml,
  createPharmacophoreController,
} from './panels/pharmacophorePanel.js';
import {
  renderDensityStudioCardHtml,
  createDensityStudioController,
} from './panels/densityStudioPanel.js';
import {
  renderHydrositeCardHtml,
  createHydrositeController,
} from './panels/hydrositePanel.js';
import {
  renderTrustShieldCardHtml,
  createTrustShieldController,
} from './panels/trustShieldPanel.js';
import {
  renderOnlineHubModalHtml,
  createOnlineHubController,
  parseQuickLigandQueries,
  parseQuickFetchQueries,
  MAX_QUICK_LIGAND_BATCH,
} from './panels/onlineHubModal.js';
import {
  renderManualLightRigHtml,
  createManualLightRigController,
} from './panels/lightRigPanel.js';
import {
  renderStudioModeSwitcherHtml,
  renderStudioModeCardsHtml,
  createStudioArtisticPanelController,
} from './panels/studioArtisticPanel.js';
import {
  createStudioFreestylePanelController,
} from './panels/studioFreestylePanel.js';
import {
  renderMdMovieCardHtml,
  attachMdMoviePanel,
} from './panels/mdMoviePanel.js';
import {
  renderMdStoryboardDockHtml,
  attachMdStoryboardPanel,
} from './panels/mdStoryboardPanel.js';
import {
  renderMdGeometryDockHtml,
  renderMd2dOccupancyDockHtml,
  attachMdGeometryAnd2dPanels,
} from './panels/mdGeometryPanel.js';
import {
  renderMdEnergyDockHtml,
  renderMdCompareDockHtml,
  attachMdAdvancedPanels,
} from './panels/mdAdvancedPanels.js';
import {
  renderMdPcaFelChartSvg,
  renderMdClustersChartSvg,
  renderMdDccmChartSvg,
  renderMdDsspChartSvg,
  buildMdPublicationFigureSvg,
  buildMdPublicationReportHtml,
} from './mdAdvancedCharts.js';
import {
  CARTOON_QUALITY_OPTIONS,
  CRYSTAL_LIGAND_STYLE_OPTIONS,
  DEFAULT_RESIDUE_LABEL_CONFIG,
  LIGAND_STYLE_OPTIONS,
  LIGAND_SURFACE_COLOR_OPTIONS,
  LIGAND_SURFACE_MODE_OPTIONS,
  MATERIAL_TEXTURE_DEFINITIONS,
  MATERIAL_TEXTURE_LIST,
  NON_SCIENTIFIC_MATERIAL_IDS,
  RESIDUE_LABEL_FORMATS,
  SCENE_COMPONENT_IDS,
  SCENE_COMPONENT_META,
  SCIENTIFIC_BACKGROUND_IDS,
  SCIENTIFIC_BACKGROUND_LABELS,
  SCIENTIFIC_LIGHTING_IDS,
  SCIENTIFIC_LIGHTING_LABELS,
  SCIENTIFIC_MATERIAL_LABELS,
  SCIENTIFIC_PUBLICATION_PRESETS,
  STUDIO_BACKGROUND_OPTIONS,
  STUDIO_LIGHTING_OPTIONS,
  SURFACE_MODE_OPTIONS,
  SURFACE_QUALITY_OPTIONS,
  applyArtisticStyleToAppearance,
  applyClassicSubPresetInArtistic,
  applyManualComponentOverrideInArtistic,
  applyMaterialSubPresetToComponent,
  createDefaultLightRig,
  createDefaultResidueOverrides,
  createDefaultSceneAppearance,
  createDefaultViewOptics,
  enterFreestyleModeInAppearance,
  extractRepresentationsFromAppearance,
  getMaterialSubPresets,
  isPresetScientificallyNeutral,
  mergeRepresentationsIntoAppearance,
  normalizeArtisticProfile,
  normalizeResidueKey,
  normalizeResidueLabelConfig,
  normalizeResidueOverrides,
  normalizeSceneAppearance,
  normalizeViewOptics,
  patchFreestyleDraftInAppearance,
  recallLegacyCinematicInArtistic,
  resetArtisticModeInAppearance,
  resetScientificModeInAppearance,
  resolveCartoonQualitySpec,
  resolveEffectiveStudioAppearance,
  resolveMaterialSubPreset,
  switchArtisticSubModeInAppearance,
  switchStudioModeInAppearance,
} from '@kite-studio/scene';

function readStoredWelcomeSceneId() {
  try {
    const val = typeof localStorage !== 'undefined' ? localStorage.getItem(WELCOME_SCENE_STORAGE_KEY) : null;
    return getWelcomeSceneById(val || DEFAULT_WELCOME_SCENE_ID).id;
  } catch {
    return DEFAULT_WELCOME_SCENE_ID;
  }
}

function writeStoredWelcomeSceneId(sceneId) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(WELCOME_SCENE_STORAGE_KEY, String(sceneId || DEFAULT_WELCOME_SCENE_ID));
    }
  } catch {
    // Ignore storage restriction errors in headless tests or restricted webviews
  }
}

function formatBytesMiB(bytes) {
  if (!bytes) return '0 B';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${bytes} B`;
}

function transportBadgeLabel(kind) {
  if (kind === 'tauri-ipc') return { text: 'Tauri IPC', cls: 'ok' };
  if (kind === 'ws-daemon') return { text: 'WS Daemon', cls: 'accent' };
  if (kind === 'wasm-local') return { text: 'Web App · Rust WASM', cls: 'ok' };
  if (kind === 'vite-static') return { text: 'Web Edition · Client-Side', cls: 'accent' };
  return { text: 'Vite Dev', cls: 'warn' };
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function triggerTextDownload(filename, mimeType, text) {
  if (
    typeof document === 'undefined' ||
    typeof document.createElement !== 'function' ||
    typeof Blob === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return;
  }
  const blob = new Blob([String(text ?? '')], { type: mimeType || 'text/plain;charset=utf-8' });
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  document.body?.appendChild?.(a);
  a.click();
  a.remove?.();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

function normalizeInteractionKind(kind) {
  const raw = String(kind || '').toLowerCase().replace(/[^a-z]/g, '');
  if (raw.includes('hydrogen') || raw === 'hbond') {
    return { key: 'HydrogenBond', label: 'H-Bond', cls: 'hbond' };
  }
  if (raw.includes('halogen')) {
    return { key: 'HalogenBond', label: 'Halogen', cls: 'halogen' };
  }
  if (raw.includes('hydrophobic')) {
    return { key: 'Hydrophobic', label: 'Hydroph.', cls: 'hydrophobic' };
  }
  if (raw.includes('salt')) {
    return { key: 'SaltBridge', label: 'Salt Br.', cls: 'salt' };
  }
  if (raw.includes('metal')) {
    return { key: 'MetalCoordination', label: 'Metal', cls: 'metal' };
  }
  if (raw.includes('pistack') || raw === 'pipi') {
    return { key: 'PiStacking', label: 'π-Stack', cls: 'pi' };
  }
  return { key: String(kind || 'Other'), label: String(kind || 'Other'), cls: 'hydrophobic' };
}

function formatSourceEngineBadge(sourceEngine) {
  const raw = String(sourceEngine || '').trim();
  const upper = raw.toUpperCase();
  if (upper === 'KITE3' || upper.startsWith('KITE3')) return 'K3';
  if (upper === 'QVINA2' || upper.startsWith('QVINA')) return 'QV';
  if (upper.startsWith('GNINA')) return 'GN';
  if (upper === 'KITE_GA' || upper === 'KITE-GA' || upper.includes('GA')) return 'GA';
  if (upper === 'VINARDO' || upper.startsWith('VINARDO')) return 'VR';
  if (upper === 'VINA' || upper.startsWith('VINA')) return 'VN';
  if (upper.includes('ENSEMBLE')) return 'ENS';
  if (upper === 'EXTERNAL-KITE' || upper.startsWith('EXTERNAL')) return 'EXT';
  return raw ? raw.slice(0, 3).toUpperCase() : '—';
}

const TARGET_SELECTED_LIBRARY_BATCH = '__selected_library_batch__';

function dockIdleRunLabel(pipeline) {
  switch (pipeline) {
    case 'dock_native':
      return 'Run KITE Native Search';
    case 'gnina_original':
      return 'Run GNINA v1.3.3 Original';
    case 'vina':
      return 'Run AutoDock Vina';
    case 'qvina2':
      return 'Run QuickVina 2';
    case 'qvina_w':
      return 'Run QuickVina-W';
    case 'smina':
      return 'Run smina';
    case 'gnina_standalone':
      return 'Run GNINA v1.3';
    case 'autodock_gpu':
      return 'Run AutoDock-GPU';
    default:
      return 'Run KITE Apex Docking';
  }
}

function dockBusyRunLabel(pipeline) {
  switch (pipeline) {
    case 'dock_native':
      return 'Running KITE Native...';
    case 'gnina_original':
      return 'Running GNINA v1.3.3...';
    case 'vina':
      return 'Running AutoDock Vina...';
    case 'qvina2':
      return 'Running QuickVina 2...';
    case 'qvina_w':
      return 'Running QuickVina-W...';
    case 'smina':
      return 'Running smina...';
    case 'gnina_standalone':
      return 'Running GNINA v1.3...';
    case 'autodock_gpu':
      return 'Running AutoDock-GPU...';
    default:
      return 'Running KITE Apex CLI...';
  }
}

function dockInitialStageLabel(pipeline) {
  switch (pipeline) {
    case 'dock_native':
      return 'Starting KITE Native Search...';
    case 'gnina_original':
      return 'Starting GNINA v1.3.3 Original...';
    case 'vina':
      return 'Starting AutoDock Vina...';
    case 'qvina2':
      return 'Starting QuickVina 2...';
    case 'qvina_w':
      return 'Starting QuickVina-W...';
    case 'smina':
      return 'Starting smina...';
    case 'gnina_standalone':
      return 'Starting GNINA v1.3...';
    case 'autodock_gpu':
      return 'Starting AutoDock-GPU...';
    default:
      return 'Starting KITE Apex CLI...';
  }
}

function parseResidueList(rawText) {
  return String(rawText ?? '')
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

const WORKBENCH_MOUNT_CLEANUPS = new WeakMap();

/**
 * KS-99: Horizontally reveal a focused topbar control inside `.kite-toolbar-controls`
 * without scrolling the document, other panels, or moving focus.
 * Leaves `toolbar.scrollLeft` untouched when there is no horizontal overflow or when
 * the target control (plus its focus-ring margin) is already completely visible.
 */
export function ensureToolbarControlVisible(toolbar, target, options = {}) {
  if (!toolbar || !target || target === toolbar) {
    return { scrolled: false, reason: 'invalid_target', delta: 0, scrollLeft: Number(toolbar?.scrollLeft ?? 0) };
  }
  if (typeof toolbar.contains === 'function' && !toolbar.contains(target)) {
    return { scrolled: false, reason: 'outside_toolbar', delta: 0, scrollLeft: Number(toolbar.scrollLeft ?? 0) };
  }

  const currentScroll = Number(toolbar.scrollLeft ?? 0);
  const scrollWidth = Number(toolbar.scrollWidth ?? 0);
  const clientWidth = Number(toolbar.clientWidth ?? 0);
  const maxScrollLeft = Math.max(0, scrollWidth - clientWidth);
  if (!Number.isFinite(maxScrollLeft) || maxScrollLeft <= 0.5) {
    return { scrolled: false, reason: 'no_overflow', delta: 0, scrollLeft: currentScroll };
  }

  const toolbarRect = typeof toolbar.getBoundingClientRect === 'function' ? toolbar.getBoundingClientRect() : null;
  const targetRect = typeof target.getBoundingClientRect === 'function' ? target.getBoundingClientRect() : null;
  if (
    !toolbarRect ||
    !targetRect ||
    !Number.isFinite(toolbarRect.left) ||
    !Number.isFinite(toolbarRect.right) ||
    !Number.isFinite(targetRect.left) ||
    !Number.isFinite(targetRect.right) ||
    toolbarRect.width <= 0 ||
    targetRect.width <= 0
  ) {
    return { scrolled: false, reason: 'no_layout', delta: 0, scrollLeft: currentScroll };
  }

  const ownerWin =
    options.win ||
    toolbar.ownerDocument?.defaultView ||
    (typeof window !== 'undefined' ? window : null);
  const winWidth = Number.isFinite(options.viewportWidth)
    ? options.viewportWidth
    : Number.isFinite(ownerWin?.innerWidth) && ownerWin.innerWidth > 0
      ? ownerWin.innerWidth
      : toolbarRect.right;

  const visLeft = Math.max(toolbarRect.left, 0);
  const visRight = Math.min(toolbarRect.right, winWidth);
  const visWidth = visRight - visLeft;
  if (!Number.isFinite(visWidth) || visWidth <= 0) {
    return { scrolled: false, reason: 'hidden_toolbar', delta: 0, scrollLeft: currentScroll };
  }

  const requestedPad = Number.isFinite(options.edgePadding) ? Math.max(0, options.edgePadding) : 3;
  const pad =
    targetRect.width + requestedPad * 2 <= visWidth
      ? requestedPad
      : Math.max(0, (visWidth - targetRect.width) / 2);
  const leftBound = visLeft + pad;
  const rightBound = visRight - pad;

  let delta = 0;
  if (targetRect.width >= visWidth) {
    if (Math.abs(targetRect.left - visLeft) > 0.5) {
      delta = targetRect.left - visLeft;
    }
  } else if (targetRect.left < leftBound - 0.5) {
    delta = targetRect.left - leftBound;
  } else if (targetRect.right > rightBound + 0.5) {
    delta = targetRect.right - rightBound;
  }

  if (delta === 0) {
    return { scrolled: false, reason: 'already_visible', delta: 0, scrollLeft: currentScroll };
  }

  const rawNext = currentScroll + delta;
  const nextScrollLeft = Math.max(
    0,
    Math.min(maxScrollLeft, delta > 0 ? Math.ceil(rawNext) : Math.floor(rawNext))
  );
  if (Math.abs(nextScrollLeft - currentScroll) <= 0.5) {
    return { scrolled: false, reason: 'at_scroll_bound', delta: 0, scrollLeft: currentScroll };
  }

  toolbar.scrollLeft = nextScrollLeft;
  return {
    scrolled: true,
    reason: delta > 0 ? 'revealed_right' : 'revealed_left',
    delta: nextScrollLeft - currentScroll,
    scrollLeft: nextScrollLeft,
  };
}

/**
 * KS-99: Bind focusin + resize visibility maintenance strictly to `.kite-toolbar-controls`
 * with deterministic cleanup on dispose, remount, or DOM detachment.
 */
export function bindToolbarFocusVisibility(toolbar, options = {}) {
  if (!toolbar || typeof toolbar.addEventListener !== 'function') {
    return () => {};
  }
  const doc = options.doc || toolbar.ownerDocument || (typeof document !== 'undefined' ? document : null);
  const win = options.win || doc?.defaultView || (typeof window !== 'undefined' ? window : null);
  const ResizeObserverCtor =
    options.ResizeObserverCtor !== undefined
      ? options.ResizeObserverCtor
      : typeof ResizeObserver === 'function'
        ? ResizeObserver
        : null;
  const requestFrame =
    options.requestFrame !== undefined
      ? options.requestFrame
      : typeof win?.requestAnimationFrame === 'function'
        ? (cb) => win.requestAnimationFrame(cb)
        : null;
  const cancelFrame =
    options.cancelFrame !== undefined
      ? options.cancelFrame
      : typeof win?.cancelAnimationFrame === 'function'
        ? (id) => win.cancelAnimationFrame(id)
        : null;
  const edgePadding = Number.isFinite(options.edgePadding) ? options.edgePadding : 3;

  let disposed = false;
  let pendingRafId = null;
  let resizeObserver = null;

  const cancelPendingRaf = () => {
    if (pendingRafId !== null && typeof cancelFrame === 'function') {
      cancelFrame(pendingRafId);
    }
    pendingRafId = null;
  };

  const revealTarget = (explicitTarget = null) => {
    if (disposed) return null;
    if (toolbar.isConnected === false) {
      dispose();
      return null;
    }
    const candidate =
      explicitTarget && explicitTarget !== toolbar
        ? explicitTarget
        : doc?.activeElement && doc.activeElement !== toolbar
          ? doc.activeElement
          : null;
    if (!candidate) return null;
    if (typeof toolbar.contains === 'function' && !toolbar.contains(candidate)) return null;
    return ensureToolbarControlVisible(toolbar, candidate, { win, edgePadding });
  };

  const onFocusIn = (evt) => {
    if (disposed) return;
    const target = evt?.target;
    if (!target || target === toolbar) return;
    if (typeof toolbar.contains === 'function' && !toolbar.contains(target)) return;
    revealTarget(target);
    if (typeof requestFrame === 'function') {
      cancelPendingRaf();
      pendingRafId = requestFrame(() => {
        pendingRafId = null;
        if (disposed || toolbar.isConnected === false) return;
        if (doc?.activeElement === target) {
          revealTarget(target);
        }
      });
    }
  };

  const onResize = () => {
    if (disposed) return;
    if (toolbar.isConnected === false) {
      dispose();
      return;
    }
    revealTarget(null);
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    cancelPendingRaf();
    toolbar.removeEventListener?.('focusin', onFocusIn);
    win?.removeEventListener?.('resize', onResize);
    if (resizeObserver) {
      try {
        resizeObserver.disconnect?.();
      } catch {
        // Ignore observer disconnect failures in teardown
      }
      resizeObserver = null;
    }
  };

  toolbar.addEventListener('focusin', onFocusIn);
  win?.addEventListener?.('resize', onResize);
  if (typeof ResizeObserverCtor === 'function') {
    try {
      resizeObserver = new ResizeObserverCtor(() => onResize());
      resizeObserver.observe(toolbar);
    } catch {
      resizeObserver = null;
    }
  }

  return dispose;
}

const COMPONENT_COLOR_MODE_LABELS = Object.freeze({
  cpk: 'CPK Elements',
  chain: 'Chain Palette',
  uniform: 'Uniform Color',
  sasa: 'SASA Exposure',
  electrostatic: 'Electrostatic (ESP)',
  lipophilicity: 'Hydrophobic / Hydrophilic (MLP)',
  plddt: 'AlphaFold pLDDT / B',
});

export function createWorkbenchUI({
  mount,
  complexes,
  presets,
  initialComplex,
  initialPreset,
  initialTab = 'docking',
  transportKind,
  hideHud = false,
  onTabChange,
  onComplexChange,
  onPresetChange,
  onPrepConfigChange,
  onDockingSettingsChange,
  onAutoGridBox,
  onBlindGridBox,
  onGridBoxChange,
  onExportPocketFile,
  onRunDocking,
  onCancelDocking,
  onSelectPose,
  onToggleCrystalOverlay,
  onSelectAnalyzeLigandTarget,
  onApexDoctor,
  onApexCalibrate,
  onApexCite,
  onApexLicenses,
  onApexScore,
  onApexTypeRaw,
  onApexVerifyScores,
  onDownloadArtifact,
  onPickBinaryFile,
  onBinaryPathChange,
  onInstallDockingEngine,
  onCancelEngineInstall,
  onUninstallDockingEngine,
  onSetEngineBinaryOverride,
  onRefreshEngineRegistry,
  onPrepareKiteApexMmff94,
  onSetKiteApexModelsDir,
  onRefreshCapabilities,
  onUploadReceptor,
  onUploadLigands,
  onRemoveLigand,
  onClearLigands,
  onRunBatchDocking,
  onCancelBatchDocking,
  onInspectCampaignCheckpoint,
  onSelectBatchLigand,
  onExportBatchCsv,
  onExportBatchXlsx,
  onExportBatchAffinityCsv,
  onRunBatchRescoreTop,
  onRunMultiProteinBatch,
  onCancelMultiProteinBatch,
  onExportMultiProteinCsv,
  onExportMultiProteinXlsx,
  onExportCampaignBundle,
  onPickCampaignOutputDir,
  onOpenOutputFolder,
  onEditMultiProteinTargetBox,
  onSelectMultiProteinCell,
  onResolveCampaign,
  onLayoutResize,
  onRunApexRescore,
  onTab5Doctor,
  onPickAffinityPath,
  onTab5RunApexPlus,
  onTab5RunUniversalScoreBatch,
  onTab5RescoreActiveRun,
  onTab5RunKite2Diffusion,
  onTab5RunExternalDocker,
  onTab5EvaluateBenchmark,
  onTab5InvalidateBenchmark,
  onTab5SelectTelemetryTarget,
  onTab5ExportAffinityCsv,
  onTab5ExportXlsx,
  onComparePoses,
  onSelectComparisonCandidate,
  onRepresentationChange,
  onViewShortcut,
  onFocusLigand,
  onFocusInteraction,
  onMeasureInteractionContact,
  onHoverSequenceResidue,
  onSelectSequenceResidue,
  onDoubleClickSequenceResidue,
  onResidueSelectionChange,
  onResidueOverridesChange,
  onFocusResidues,
  getExtraEntityMeta,
  onResidueLabelConfigChange,
  onDiagram2dThemeChange,
  onDiagram2dContactClick,
  onDiagram2dWaterClick,
  onMeasurementModeChange,
  onAddManualMeasurement,
  onFocusMeasurement,
  onRemoveMeasurement,
  onClearMeasurements,
  onRunSuperpose,
  onClearSuperpose,
  onSuperposeInputsChange,
  onSuperposeStyleChange,
  onExportAlignedPdb,
  onFocusSuperposePair,
  onUploadMobileReceptor,
  onMutateResidue,
  onRunAlanineScan,
  onClearMutationOverlay,
  onLoadRegisteredMutant,
  onSaveMutantPdb,
  onExportDiscoveryCsv,
  onDiscoverPockets,
  onFocusPocket,
  onSendPocketToGridBox,
  onTogglePocketOverlay,
  onAnalyzeMedchem,
  onMutateRgroup,
  onPreviewRgroup3d,
  onClearRgroup3d,
  onSaveAnalogSdf,
  onRegisterAnalogLibrary,
  onFocusDiscoveryCoords,
  onExtractPharmacophore,
  onScreenPharmacophore,
  onTogglePharmacophoreOverlay,
  onSendPharmacophoreHitsToBatch,
  onLoadDensityMap,
  onRecontourDensityMap,
  onToggleDensityOverlay,
  onInvalidateDensity,
  onAnalyzeHydrosite,
  onToggleHydrositeOverlay,
  onInvalidateHydrosite,
  onAnalyzePoseStrain,
  onAnalyzeProtonationSensitivity,
  onToggleStrainOverlay,
  getActiveComplexId,
  getActiveMdSessionId,
  getActiveCandidatePoses,
  onMdSendEnsembleToMatrix,
  onSendToStudio,
  onSyncFromMolstar,
  onLevelStudioCamera,
  onStudioFullView,
  onStudioPocketView,
  onStudioRevealPocket,
  onStudioRestorePreReveal,
  onFreestyleLoadCustomHdri,
  onFreestyleToggleClickToFocus,
  onFreestyleSetCameraRoll,
  onFreestyleExportPng,
  onFreestyleExportAuxPasses,
  onFreestyleCaptureCameraSnapshot,
  onFreestyleApplyCameraSnapshot,
  onFreestyleCaptureCanvasDataUrl,
  onGetStudioPngCapabilities,
  onRenderHighResStudioPng,
  onCancelHighResStudioPng,
  onFetchPubFigurePreview,
  onRenderPubFigure,
  onSaveExportFile,
  onOpenStudioInBrowser,
  onDetectBlender,
  onBrowseBlenderBin,
  onBlenderPathChange,
  onOpenBlenderStudio,
  onRunBlenderRender,
  onCancelBlenderRender,
  onSaveBlenderPng,
  onOpenBlenderResultWindow,
  onSceneAppearanceChange,
  onStudioModeChange,
  onStudioExposeLigandCavity,
  onArtisticStyleChange,
  onArtisticWindPhase,
  onViewOpticsChange,
  onAutoPocketSlab,
  onToggleSideView,
  onTogglePoseStream,
  onRunBench,
  onExportPng,
  onExportGlb,
  onFetchOnlineStructure,
  onFetchOnlineLigand,
  onGenerate3dConformer,
  onRunKiteScript,
  onSearchChemblActives,
  onMdPickFile,
  onMdOpenSession,
  onMdUploadSession,
  onMdCloseSession,
  onMdSeekFrame,
  onMdPlayToggle,
  onMdPlaybackSettingsChange,
  onMdAnalyze,
  onMdComputeGeometry,
  onMdToggleRmsfHeatmap,
  onMdRequest2dOccupancy,
  onMdScoreBindingEnergy,
  onMdLoadThermodynamics,
  onMdCompareRuns,
  onMdTrackCrypticPockets,
  onMdExportCsv,
  onMdFocusResidue,
  onMdSnapshotToStudio,
  onMdSnapshotToAnalyze,
  onRenderMdMovie,
  onCancelMdMovie,
  onMdStoryboardApplyTemplate,
  onMdStoryboardCaptureShot,
  onMdStoryboardSelectShot,
  onMdStoryboardUpdateShot,
  onMdStoryboardRecaptureCamera,
  onMdStoryboardMoveShot,
  onMdStoryboardDuplicateShot,
  onMdStoryboardDeleteShot,
  onMdStoryboardClear,
  onMdStoryboardTogglePreview,
  onMdStoryboardSave,
  onMdStoryboardLoadFile,
  onToggleAiBridge,
  onSaveProject,
  onOpenProject,
  onClearWorkspace,
  getMethodsSessionSnapshot,
  onOpenExternalUrl,
  onClearError,
  onRequestProjectAudit,
  onCheckAppUpdate,
  onDownloadAppUpdate,
  onOpenDownloadedUpdate,
  onPreviewDiagnostics,
  onSubmitBugReport,
  onExportDiagnosticsZip,
  onSubmitUsageSurvey,
  getDiagnosticsContextSnapshot,
  isAutomatedSession = false,
  onToggleCopilot,
  onSaveCopilotConfig,
  onSetCopilotApiKey,
  onClearCopilotApiKey,
  onTestCopilotProvider,
  onListCopilotModels,
  onSendCopilotMessage,
  onCancelCopilotTurn,
  onClearCopilotHistory,
  onPickCopilotPath,
  onSelectCopilotResult,
  onResolveAgentApproval,
  copilotKeyTarget,
}) {
  const badge = transportBadgeLabel(transportKind);
  const isWebEdition = transportKind === 'vite-static';
  const isWasmWeb = transportKind === 'wasm-local';
  const isBrowserWeb = isWebEdition || isWasmWeb;
  const desktopOnly = isWebEdition ? ' hidden' : '';
  const nativeDesktopOnly = isBrowserWeb ? ' hidden' : '';
  let activeTab = initialTab;
  let aiBridgeEnabled = false;
  let gridBoxState = {
    center: [0, 0, 0],
    size: [20, 20, 20],
    padding_angstrom: 4.0,
    visible: true,
  };
  let sceneAppearanceState = createDefaultSceneAppearance();
  let repState = extractRepresentationsFromAppearance(sceneAppearanceState);
  let activeTuneComponent = 'pocket';
  let activeTuneRenderedMatId = null;
  const tuneApplyColorOverrides = new Map();
  let residueLabelConfig = { ...DEFAULT_RESIDUE_LABEL_CONFIG };
  let residueLabelCount = 0;
  const DOCK_COMP_TO_SEARCH_KEY = Object.freeze({
    kite3: 'kite3_grid_lbfgs',
    qvina2: 'qvina_mc_bfgs',
    gnina: 'gnina_physics_search',
    kite_ga: 'kite_ga_chemplp',
    kite2: 'kite2_diffusion',
  });
  let dockPipeline = isWasmWeb ? 'vina' : 'dock';
  let dockUserTouchedPipeline = false;
  let dockProfile = 'apex';
  let dockSearch = { ...PROFILE_ENGINE_PRESETS.apex };
  let dockTargetLigandId = null;
  let dockExportAllPoses = false;
  let preparedInputsState = {
    vina_receptor_pdbqt: null,
    vina_ligand_pdbqt: null,
    ga_receptor_pdbqt: null,
    gnina_reference_sdf: null,
    ga_reference_sdf: null,
    pass_cnn_receptor_pdb: true,
  };
  let diagPosesSdfPayload = null;
  let diagRecPdbqtPayload = null;
  let prepMaxResidues = 4;
  let execProtocol = 'kite_cli';
  let execTimeoutSecs = 600;
  let lastDockingResult = null;
  let lastApexScoreRawJson = '';
  let currentPoses = [];
  let selectedPoseId = null;
  let crystalOverlayVisible = true;
  let analyzeLigandTarget = 'pose';
  let allInteractions = [];
  let interactionFilter = 'ALL';
  let selectedInteractionIdx = -1;
  let lastCapabilities = null;
  let ligandLibraryItems = [];
  const selectedLigandIds = new Set();
  const knownLigandIds = new Set();
  let activeReceptorHasCrystalLigand = true;
  let dockingBusy = false;
  let batchBusy = false;
  let currentBatchReport = null;
  let selectedBatchLigandId = null;
  let dockWorkflowMode = 'single';
  let batchScreeningMode = 'single';
  let multiBatchBusy = false;
  let currentMultiProteinReport = null;
  let selectedMultiCellKey = null;
  const BUILTIN_EXAMPLE_COMPLEX_IDS = new Set(['2HYY', '3HTB', '4DFR']);
  const multiPoolTargetIds = new Set();
  const dismissedMultiTargetIds = new Set();
  const multiSelectedTargetIds = new Set();
  const knownComplexTargetIds = new Set();
  const multiTargetBoxModes = new Map();
  let multiTargetBoxSummaryMap = new Map();
  /** @type {Map<string, Set<string>>} Per-protein custom ligand_id sets (absent = inherit shared library selection). */
  const multiTargetLigandOverrides = new Map();
  let activeMultiLigandPickerComplexId = null;
  let multiLigandPickerFilter = '';
  let campaignWizard = null;

  let sequenceReport = null;
  let diagram2dReport = null;
  let diagram2dThemeId = DEFAULT_DIAGRAM_2D_THEME_ID;
  let diagram2dDistanceMode = 'polar';
  const diagram2dPinnedContacts = new Set();
  let diagram2dSelectedContactId = null;
  let diagram2dShowBackbone = true;
  let diagram2dShowPocketLinks = false;
  let diagram2dShowSolventHalo = false;
  let diagram2dPrint85mm = false;
  let diagram2dFilter = null;
  let diagram2dExpanded = false;
  const DEFAULT_D2_DOCK_HEIGHT = 360;
  const MIN_D2_DOCK_HEIGHT = 220;
  let diagram2dDockHeight = DEFAULT_D2_DOCK_HEIGHT;
  let sequenceResidueMap = new Map();
  let seqChainFilter = 'ALL';
  let seqPocketOnly = false;
  let seqSearchQuery = '';
  let seqCollapsed = false;
  let selectedSeqKey = null;
  let hoveredSeqKey = null;
  let selectedResiduesList = [];
  let selectedResiduesSet = new Set();
  let multiSelectMode = true;
  let lastClickedSeqKey = null;
  let orderedSeqKeys = [];
  let residueSelectionCtrl = null;
  let mutationLabCtrl = null;
  let pocketHunterCtrl = null;
  let medchemLabCtrl = null;
  let pharmacophoreCtrl = null;
  let densityStudioCtrl = null;
  let hydrositeCtrl = null;
  let trustShieldCtrl = null;

  let measurementMode = 'off';
  let pendingMeasureAtoms = [];
  let measurementsList = [];
  let complexInventoryState = Array.isArray(complexes) ? [...complexes] : [];
  let activeReferenceComplexId = initialComplex || complexInventoryState[0]?.id || '2HYY';
  let superposeBusy = false;
  let superposeResultState = null;
  let superposeSortByDeviation = true;
  let surfaceMetricsState = null;
  let dockStartWallMs = 0;
  let dockElapsedTimer = null;
  let dockProgressStepsList = [];
  let dockCurrentPercent = 0;
  let mdSessionState = null;
  let mdFrameState = {
    frameIndex: 0,
    totalFrames: 0,
    timePs: 0,
    rmsdAngstrom: null,
    ligandRmsdAngstrom: null,
    rgAngstrom: null,
    referenceFrame: 0,
  };
  let mdPlaying = false;
  let mdBusy = false;
  let mdChartTab = 'rmsd';
  let mdReportState = null;
  let mdReportAppliedSig = null;
  let mdReportAppliedParams = null;
  let mdReportStale = false;
  let mdExternalOutdatedReason = null;
  let mdFieldErrors = new Map();
  let mdAnalyzeError = null;
  let mdSelectedResKey = null;
  let mdPickedTopoUpload = null;
  let mdPickedTrajUpload = null;
  const DEFAULT_MD_DOCK_HEIGHT = 280;
  const MIN_MD_DOCK_HEIGHT = 180;
  let mdDockHeight = DEFAULT_MD_DOCK_HEIGHT;
  const defaultMobileComplex =
    complexInventoryState.find((c) => c.id !== activeReferenceComplexId)?.id ||
    activeReferenceComplexId;
  let activeWelcomeSceneId = readStoredWelcomeSceneId();
  const initialWelcomeScene = getWelcomeSceneById(activeWelcomeSceneId);
  activeWelcomeSceneId = initialWelcomeScene.id;

  const previousMountCleanup =
    mount && typeof mount === 'object' ? WORKBENCH_MOUNT_CLEANUPS.get(mount) : null;
  if (typeof previousMountCleanup === 'function') {
    try {
      previousMountCleanup();
    } catch {
      // Ignore stale cleanup failures when remounting a stub container
    }
    WORKBENCH_MOUNT_CLEANUPS.delete(mount);
  }

  mount.innerHTML = `
    <div class="kite-shell ${hideHud ? 'hud-hidden' : ''}${isWebEdition ? ' kite-web-edition' : ''}">
      <header class="kite-topbar">
        <div class="kite-brand">
          <span class="kite-logo" aria-hidden="true"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="24" height="24"><defs><linearGradient id="ks-topbar-tile" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#16325F"/><stop offset="1" stop-color="#0B1A36"/></linearGradient></defs><rect width="1024" height="1024" rx="241.73" fill="url(#ks-topbar-tile)"/><path d="M385.51 597.47A106.68 106.68 0 0 0 354.27 672.9A172.61 172.61 0 0 1 181.66 845.51" fill="none" stroke="#9DB2D6" stroke-width="21.8" stroke-linecap="round"/><circle cx="303.71" cy="794.95" r="46.17" fill="#FF9A6E"/><circle cx="181.66" cy="845.51" r="28.53" fill="#FFFFFF"/><path d="M399.42 583.56A21.8 21.8 0 0 1 393.62 563.14L487.19 166.75A21.8 21.8 0 0 1 508.4 149.96L811.22 149.96A21.8 21.8 0 0 1 826.63 156.35L828.05 157.76L400.83 584.98Z" fill="#FFFFFF"/><path d="M826.63 156.35A21.8 21.8 0 0 1 833.02 171.76L833.02 247.11A92.33 92.33 0 0 0 833.02 431.78L833.02 474.57A21.8 21.8 0 0 1 816.23 495.79L419.84 589.36A21.8 21.8 0 0 1 399.42 583.56Z" fill="#18A595"/><path d="M849.08 296.78L790.35 339.45L849.08 382.11" fill="none" stroke="#FF9A6E" stroke-width="13.47" stroke-linecap="round" stroke-linejoin="round"/><circle cx="790.35" cy="339.45" r="21.8" fill="#FF9A6E"/><circle cx="849.08" cy="296.78" r="21.8" fill="#FF9A6E"/><circle cx="849.08" cy="382.11" r="21.8" fill="#FF9A6E"/></svg></span>
          <span class="kite-title">KITE Studio</span>
          <span class="kite-badge ${badge.cls}${transportKind === 'tauri-ipc' ? ' kite-badge-desktop-quiet' : ''}" id="transport-badge"${isBrowserWeb ? ' title="All files and analyses run locally in your browser via compiled Rust WebAssembly. Zero data leaves your device."' : ''}>${badge.text}</span>
          ${renderAppUpdateTopbarChipHtml({ desktopOnly: nativeDesktopOnly })}
          ${isWasmWeb ? '<a class="kite-site-link" data-web-ext-link="1" href="https://kitestudio.duzgunlab.com" target="_blank" rel="noopener">&larr; Desktop &amp; Docs</a>' : isWebEdition ? '<a class="kite-site-link" href="../">&larr; kite.assayhub.app</a>' : ''}
        </div>

        <nav class="kite-tabbar" role="tablist" aria-label="Workbench Modes">
          <button class="kite-tab" role="tab" data-tab="docking" id="tab-btn-docking">
            <span class="kite-tab-num">1</span>
            <span>Docking</span>
          </button>
          <button class="kite-tab" role="tab" data-tab="analyze" id="tab-btn-analyze">
            <span class="kite-tab-num">2</span>
            <span>Analyze &amp; 3D</span>
          </button>
          <button class="kite-tab" role="tab" data-tab="studio" id="tab-btn-studio">
            <span class="kite-tab-num">3</span>
            <span>Studio Render</span>
          </button>
          <button class="kite-tab" role="tab" data-tab="md" id="tab-btn-md">
            <span class="kite-tab-num">4</span>
            <span>MD Analysis</span>
          </button>
          <button class="kite-tab" role="tab" data-tab="affinity" id="tab-btn-affinity">
            <span class="kite-tab-num">5</span>
            <span>Affinity</span>
          </button>
        </nav>

        <div class="kite-toolbar-controls">
          <select id="complex-select" class="kite-select" aria-label="Protein-Ligand Complex">
            ${complexes
              .map(
                (c) =>
                  `<option value="${escapeHtml(c.id)}" ${c.id === initialComplex ? 'selected' : ''}>${escapeHtml(c.title || c.id)}</option>`
              )
              .join('')}
          </select>

          <button id="btn-topbar-clear-scene" class="kite-btn sm kite-clear-scene-btn" type="button" title="Clear Scene — remove all loaded PDBs, ligands, docking poses, MD sessions &amp; overlays" aria-label="Clear Scene">
            <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 4h11"/><path d="M5.5 4V2.8A.8.8 0 0 1 6.3 2h3.4a.8.8 0 0 1 .8.8V4"/><path d="M4 4l.7 9.1a1 1 0 0 0 1 .9h4.6a1 1 0 0 0 1-.9L12 4"/><path d="M6.8 7v4"/><path d="M9.2 7v4"/></svg>
            <span class="kite-clear-scene-label">Clear</span>
          </button>

          ${renderProjectTopbarControlsHtml({ desktopOnly })}
          <button id="btn-online-db" class="kite-btn"${desktopOnly} type="button" title="Fetch structures &amp; ligands directly from RCSB PDB, AlphaFold DB, PubChem 3D, or ChEMBL">Online DB</button>
          <button id="btn-script-console-toggle" class="kite-btn sm"${desktopOnly} type="button" aria-pressed="false" title="Toggle KITE Script selection language &amp; command console (Ctrl+\`)">&gt;_ Script</button>

          <div id="ai-menu-wrap" class="kite-topbar-menu-wrap"${nativeDesktopOnly}>
            <button id="btn-ai-menu" data-topbar-menu-trigger="ai-menu-pop" class="kite-btn kite-topbar-menu-trigger kite-ai-menu-trigger"${nativeDesktopOnly} type="button" aria-haspopup="menu" aria-expanded="false" title="AI Assistant (Ctrl+K) &amp; local MCP AI Bridge"><span class="kite-ai-status-dot" aria-hidden="true"></span><span>✦ AI</span><span class="kite-caret" aria-hidden="true">▾</span></button>
            <div id="ai-menu-pop" class="kite-topbar-menu align-right" role="menu" hidden>
              <button id="btn-copilot-chat" data-testid="topbar-copilot-btn" class="kite-topbar-menu-item kite-copilot-top-btn"${nativeDesktopOnly} role="menuitem" type="button" aria-pressed="false" title="Toggle integrated AI Assistant bottom chat bar (Ctrl+K)">✦ AI Assistant</button>
              <div class="kite-topbar-menu-sep" role="separator"></div>
              <button id="btn-ai-bridge" class="kite-topbar-menu-item kite-ai-bridge-btn"${nativeDesktopOnly} role="menuitem" type="button" aria-pressed="false" title="Toggle local AI Harness &amp; MCP Assistant Bridge (defaults OFF)">AI Bridge: OFF</button>
            </div>
          </div>
          <div class="kite-topbar-menu-wrap">
            <button id="btn-export-menu" data-topbar-menu-trigger="export-menu-pop" class="kite-btn primary kite-topbar-menu-trigger" type="button" aria-haspopup="menu" aria-expanded="false" title="Export high-resolution Studio PNG or 3D .glb scene">Export <span class="kite-caret" aria-hidden="true">▾</span></button>
            <div id="export-menu-pop" class="kite-topbar-menu align-right" role="menu" hidden>
              <button id="btn-png" class="kite-topbar-menu-item" role="menuitem" type="button" title="Configure &amp; export true high-resolution Studio PNG (1080p, 4K, 300/600 DPI)">
                <span class="kite-menu-item-title">PNG Export…</span>
                <span class="kite-menu-item-sub">1080p, 4K &amp; 300/600 DPI Studio image</span>
              </button>
              <button id="btn-pub-figure" class="kite-topbar-menu-item" role="menuitem" type="button" title="Compose multi-panel 3D Studio + 2D Pocket Diagram journal figure (300/600 DPI PNG or TIFF)">
                <span class="kite-menu-item-title">Publication Figure (A | B)…</span>
                <span class="kite-menu-item-sub">Multi-panel 3D + 2D journal plate (PNG/TIFF)</span>
              </button>
              <button id="btn-glb" class="kite-topbar-menu-item" role="menuitem" type="button" title="Export molecular scene as .glb">
                <span class="kite-menu-item-title">Export .glb</span>
                <span class="kite-menu-item-sub">3D scene for Blender &amp; glTF viewers</span>
              </button>
              <div class="kite-topbar-menu-sep" role="separator"></div>
              <button id="btn-methods-writer" class="kite-topbar-menu-item" role="menuitem" type="button" title="Auto-draft publication Materials &amp; Methods with inline citations and complete BibTeX/RIS references">
                <span class="kite-menu-item-title">Methods &amp; Citations…</span>
                <span class="kite-menu-item-sub">Inline refs + complete BibTeX / RIS bibliography</span>
              </button>
            </div>
          </div>
          ${renderBugReportTopbarBtnHtml()}
        </div>
      </header>

      <div class="kite-workspace" id="kite-workspace">
        <aside class="kite-inspector" id="kite-inspector">
          <div class="kite-mobile-sheet-header" id="mobile-sheet-header">
            <span class="kite-mobile-sheet-grab" aria-hidden="true"></span>
            <span class="kite-mobile-sheet-title" id="mobile-sheet-title">3D &amp; Interaction Controls</span>
            <button id="btn-mobile-sheet-close" class="kite-btn sm" type="button" aria-label="Close controls sheet">Done &times;</button>
          </div>
          <!-- TAB 1: DOCKING (PyRx workflow) -->
          <div class="kite-tab-panel" data-panel="docking" id="panel-docking">
            <div class="kite-dock-mode-bar" id="dock-workflow-mode-bar" role="tablist" aria-label="Docking Workflow Mode">
              <button id="btn-dock-mode-single" class="kite-dock-mode-btn active" type="button" role="tab" aria-selected="true">Single Docking</button>
              <button id="btn-dock-mode-batch" class="kite-dock-mode-btn"${desktopOnly} type="button" role="tab" aria-selected="false">Batch Docking <span class="kite-dock-mode-pill" id="dock-mode-batch-pill">0</span></button>
            </div>
            <div class="kite-wizard-entry-bar" id="batch-wizard-launch-row" style="display:none;"${nativeDesktopOnly}>
              <button id="btn-open-batch-wizard" class="kite-btn soft sm kite-wizard-entry-btn" type="button" title="Step-by-step guided multi-protein batch docking wizard">&#10022; Setup Wizard</button>
              <span class="kite-wizard-entry-hint">Proteins &rarr; Pockets &rarr; Ligand Groups &rarr; Preflight</span>
            </div>
            ${renderBatchWizardOverlayHtml()}

            <section class="kite-card" id="card-dock-inputs">
              <div class="kite-card-header">
                <span class="kite-card-title-group"><span class="kite-step-num" aria-hidden="true">1</span><span class="kite-card-title" id="dock-inputs-title">Receptor &amp; Target Ligand</span></span>
                <span class="kite-badge" id="ligand-lib-badge">0 ligands</span>
              </div>
              <div class="kite-upload-actions">
                <button id="btn-upload-receptor" class="kite-btn soft sm" type="button">Upload Receptor</button>
                <input id="input-receptor-file" type="file" accept=".pdb,.cif,.mmcif" multiple style="display:none" />
                <button id="btn-upload-ligands" class="kite-btn soft sm" type="button">Add Ligands</button>
                <input id="input-ligand-files" type="file" accept=".sdf,.mol2" multiple style="display:none" />
                <button id="btn-clear-ligands" class="kite-btn sm" type="button" disabled>Clear</button>
              </div>
              <div id="dropzone-files" class="kite-dropzone" tabindex="0">Drop .pdb / .cif receptor or .sdf / .mol2 ligands here</div>
              <div class="kite-quick-lig-box" id="dock-quick-ligand-box">
                <div class="kite-quick-lig-head">
                  <label class="kite-quick-lig-label" for="dock-quick-ligand-input">Quick Fetch 3D (PDB ID, AlphaFold, Drug, CID, or SMILES)</label>
                </div>
                <div class="kite-quick-lig-row">
                  <input
                    id="dock-quick-ligand-input"
                    class="kite-text-input"
                    type="text"
                    placeholder="3sre, P00519, Dasatinib, 5291, or SMILES"
                    autocomplete="off"
                    spellcheck="false"
                    aria-label="Fetch 3D receptor (PDB or AlphaFold ID) or ligand (drug name, PubChem CID, or SMILES)"
                  />
                  <button id="btn-dock-quick-ligand-fetch" class="kite-btn primary sm" type="button" title="Fetch 3D receptor from RCSB PDB / AlphaFold DB or 3D ligand from PubChem (separate multiple queries with ;)">Fetch 3D</button>
                </div>
                <div class="kite-quick-lig-presets" aria-label="Quick PDB and PubChem 3D examples">
                  <span class="kite-quick-lig-hint">Try:</span>
                  <button type="button" class="kite-chip xs" data-quick-lig="1M17" title="Fetch EGFR 1M17 receptor from RCSB PDB">1M17</button>
                  <button type="button" class="kite-chip xs" data-quick-lig="Dasatinib" title="Fetch Dasatinib 3D SDF from PubChem">Dasatinib</button>
                  <button type="button" class="kite-chip xs" data-quick-lig="Imatinib" title="Fetch Imatinib 3D SDF from PubChem">Imatinib</button>
                  <button type="button" class="kite-chip xs" data-quick-lig="Osimertinib" title="Fetch Osimertinib 3D SDF from PubChem">Osimertinib</button>
                  <button type="button" class="kite-chip xs" data-quick-lig="Acetazolamide" title="Fetch Acetazolamide 3D SDF from PubChem">Acetazolamide</button>
                  <button type="button" class="kite-chip xs" id="btn-dock-open-online-hub" title="Open Online DB Hub (RCSB PDB, AlphaFold DB, PubChem 3D, ChEMBL Actives)">More DBs&hellip;</button>
                </div>
                <div id="dock-quick-ligand-status" class="kite-quick-lig-status" role="status" aria-live="polite" style="display:none;"></div>
              </div>
              <div id="dock-single-ligand-row" style="margin-top:6px;">
                <div class="kite-field">
                  <label for="dock-ligand-select">Target Ligand</label>
                  <select id="dock-ligand-select" class="kite-select-sm">
                    <option value="">Bound Crystal Ligand</option>
                  </select>
                </div>
              </div>
              ${renderImportAssignBarHtml()}
              <div class="kite-table-wrap" id="ligand-lib-table-wrap" style="display:none;">
                <table class="kite-table" id="ligand-lib-table">
                  <thead>
                    <tr>
                      <th class="chk"><input id="ligand-select-all" type="checkbox" checked aria-label="Select all ligands" /></th>
                      <th>Ligand</th>
                      <th>Fmt</th>
                      <th class="num">Atoms/Rot</th>
                      <th class="num">MW</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody id="ligand-lib-tbody">
                    <tr><td colspan="6" class="kite-empty-row">Add .sdf or .mol2 ligands for batch virtual screening.</td></tr>
                  </tbody>
                </table>
              </div>
            </section>

            <section class="kite-card" id="card-dock-prep" data-prep-collapsed="0">
              <div class="kite-card-header">
                <span class="kite-card-title">Receptor &amp; Ligand Prep</span>
                <div class="kite-header-actions">
                  <span class="kite-badge" id="prep-status-badge">Inspecting...</span>
                  <button id="btn-prep-details-toggle" class="kite-chip xs" type="button" aria-expanded="true" title="Show or hide receptor preparation details">Hide</button>
                </div>
              </div>
              <div id="prep-compact-summary" class="kite-prep-compact-line">Waiting for Rust receptor inspection...</div>
              <div id="prep-card-body" class="kite-prep-card-body">
              <div class="kite-kv-grid">
                <span class="kite-kv-k">protein heavy atoms</span>
                <span class="kite-kv-v" id="prep-protein-atoms">—</span>
                <span class="kite-kv-k">bound ligand atoms</span>
                <span class="kite-kv-v" id="prep-ligand-atoms">—</span>
                <span class="kite-kv-k">crystal waters (HOH)</span>
                <span class="kite-kv-v" id="prep-water-count">—</span>
                <span class="kite-kv-k">metals / cofactors</span>
                <span class="kite-kv-v" id="prep-metals">None</span>
              </div>
              <div class="kite-callout" id="prep-callout">Waiting for Rust receptor inspection...</div>
              <div id="prep-het-decisions" style="margin-top:6px;display:none;"></div>
              <div id="prep-chemical-audit" style="margin-top:6px;display:none;"></div>

              <details id="prep-advanced-details" class="kite-details" style="margin-top:6px;">
                <summary>Prep Options (Waters, Metals, Coords, pH, Flex)</summary>
                <div class="kite-prep-details">
                  <div class="kite-prep-grid">
                    <div class="kite-field">
                      <label for="prep-water-mode">Waters (HOH)</label>
                      <select id="prep-water-mode" class="kite-select-sm">
                        <option value="strip_bulk" selected>Strip Bulk</option>
                        <option value="retain_bridging">Retain Bridging</option>
                        <option value="retain_all">Retain All</option>
                      </select>
                    </div>
                    <div class="kite-field">
                      <label for="prep-cofactor-mode">Cofactors</label>
                      <select id="prep-cofactor-mode" class="kite-select-sm">
                        <option value="retain_all" selected>Retain All</option>
                        <option value="retain_pocket_only">Pocket Only</option>
                        <option value="strip_all">Strip All</option>
                      </select>
                    </div>
                    <div class="kite-field">
                      <label for="prep-metal-mode">Metals</label>
                      <select id="prep-metal-mode" class="kite-select-sm">
                        <option value="retain_and_coordinate" selected>Retain &amp; Coord</option>
                        <option value="retain_passive">Retain Passive</option>
                        <option value="strip_all">Strip All</option>
                      </select>
                    </div>
                    <div class="kite-field">
                      <label for="prep-protonation-mode">Protonation</label>
                      <select id="prep-protonation-mode" class="kite-select-sm">
                        <option value="physiological_ph74" selected>pH 7.4 (Rule-Based)</option>
                        <option value="crystal_as_is">Crystal As-Is</option>
                        <option value="acidic_ph55">Acidic pH 5.5 (Rule-Based)</option>
                        <option value="basic_ph85">Basic pH 8.5 (Rule-Based)</option>
                      </select>
                    </div>
                    <div class="kite-field">
                      <label for="prep-flex-mode">Flex Side Chains</label>
                      <select id="prep-flex-mode" class="kite-select-sm">
                        <option value="rigid" selected>Rigid</option>
                        <option value="pocket_polar_auto">Pocket Polar Auto</option>
                        <option value="explicit_residues">Explicit Residues</option>
                      </select>
                    </div>
                    <div class="kite-field">
                      <label for="prep-flex-residues">Flex Residues</label>
                      <input id="prep-flex-residues" class="kite-text-input mono" type="text" placeholder="A:25, B:82" disabled />
                    </div>
                    <div id="prep-flex-capability-note" class="kite-callout warn" style="display:none;grid-column:1 / -1;font-size:10px;line-height:1.35;margin-top:2px;"></div>
                    <div class="kite-field" style="grid-column:1 / -1;">
                      <label for="prep-lig-coord-mode">Ligand Coords</label>
                      <select id="prep-lig-coord-mode" class="kite-select-sm" title="Controls whether input ligand Cartesian coordinates are kept unchanged or shifted to the GridBox center before docking">
                        <option value="preserve_original" selected>Preserve Original (0 &Aring; shift)</option>
                        <option value="center_in_grid_box">Center in Grid Box</option>
                        <option value="auto_center_if_outside_box">Auto-Center if Outside Box</option>
                      </select>
                    </div>
                  </div>
                  <div class="kite-check-row">
                    <label class="kite-check-label" title="Engine-aware explicit hydrogen handling">
                      <input id="prep-lig-strip-h" type="checkbox" checked />
                      <span>Strip H</span>
                    </label>
                    <label class="kite-check-label">
                      <input id="prep-lig-charges" type="checkbox" checked />
                      <span>Partial Charges</span>
                    </label>
                    <label class="kite-check-label">
                      <input id="prep-lig-torsion" type="checkbox" checked />
                      <span>Torsions</span>
                    </label>
                  </div>
                  <div class="kite-muted" id="prep-lig-strip-h-note" style="font-size:10px;line-height:1.35;margin-top:4px;">
                    KITE Apex requires heavy-atom SDF: unchecking Strip H rejects ligands containing explicit H instead of silently stripping; stereo-defining H (e.g. C=N–H) blocks by default unless confirmed.
                  </div>
                  <label class="kite-check-label" style="margin-top:4px;font-size:10.5px;color:#92400e;" title="Explicit opt-in required to proceed when stripping explicit H removes E/Z or wedged stereo definition; recorded in RunManifest">
                    <input id="prep-lig-allow-lossy-stereo-h" type="checkbox" />
                    <span>Allow lossy stereo-H strip (logged in RunManifest)</span>
                  </label>
                  <div class="kite-summary-meta" id="prep-summary-meta">Waters kept: — · Flex res: none · Rot. bonds: —</div>
                </div>
              </details>
              <div id="dock-stereo-confirm-box" class="kite-callout warn" style="display:none;margin-top:6px;"></div>
              </div>
            </section>

            <section class="kite-card" id="card-dock-gridbox">
              <div class="kite-card-header">
                <span class="kite-card-title-group"><span class="kite-step-num" aria-hidden="true">2</span><span class="kite-card-title">3D Grid Box (&Aring;)</span></span>
                <button id="btn-gridbox-toggle" class="kite-btn sm active" type="button">Box: Visible</button>
              </div>
              <div class="kite-action-row">
                <button id="btn-autobox" class="kite-btn soft sm" type="button">Auto-Box Ligand</button>
                <button id="btn-blindbox" class="kite-btn soft sm" type="button" title="Enclose whole receptor for blind docking">Whole-Receptor (Blind)</button>
                <input id="gridbox-padding" class="kite-num-input" type="number" step="0.5" min="1" max="40" value="4.0" title="Padding (&Aring;) around ligand/receptor" />
              </div>
              <div class="kite-mono-meta" id="gridbox-summary-line" style="margin-top:5px;">Center (0.0, 0.0, 0.0) &middot; Size 20.0 &times; 20.0 &times; 20.0 &Aring;</div>

              <details id="gridbox-coords-details" class="kite-details" style="margin-top:6px;">
                <summary>Fine-Tune Coordinates &amp; Export</summary>
                <div class="kite-action-row" style="margin-bottom:6px;">
                  <button id="btn-export-box-json" class="kite-btn sm" type="button">Export box.json</button>
                  <button id="btn-export-config-txt" class="kite-btn sm" type="button">Export config.txt</button>
                </div>

                <div class="kite-gridbox-section">
                  <div class="kite-gridbox-group-label">Center (Crystal &Aring;)</div>
                  <div class="kite-axis-row">
                    <span class="kite-axis-label x">X</span>
                    <input id="gb-cx-range" class="kite-range" type="range" min="-80" max="80" step="0.2" value="0" />
                    <input id="gb-cx-num" class="kite-num-input" type="number" step="0.2" value="0.0" />
                  </div>
                  <div class="kite-axis-row">
                    <span class="kite-axis-label y">Y</span>
                    <input id="gb-cy-range" class="kite-range" type="range" min="-80" max="80" step="0.2" value="0" />
                    <input id="gb-cy-num" class="kite-num-input" type="number" step="0.2" value="0.0" />
                  </div>
                  <div class="kite-axis-row">
                    <span class="kite-axis-label z">Z</span>
                    <input id="gb-cz-range" class="kite-range" type="range" min="-80" max="80" step="0.2" value="0" />
                    <input id="gb-cz-num" class="kite-num-input" type="number" step="0.2" value="0.0" />
                  </div>

                  <div class="kite-gridbox-group-label">Dimensions (Size &Aring;, up to 200 &Aring;)</div>
                  <div class="kite-axis-row">
                    <span class="kite-axis-label x">X</span>
                    <input id="gb-sx-range" class="kite-range" type="range" min="12" max="150" step="0.5" value="20" />
                    <input id="gb-sx-num" class="kite-num-input" type="number" min="12" max="200" step="0.5" value="20.0" />
                  </div>
                  <div class="kite-axis-row">
                    <span class="kite-axis-label y">Y</span>
                    <input id="gb-sy-range" class="kite-range" type="range" min="12" max="150" step="0.5" value="20" />
                    <input id="gb-sy-num" class="kite-num-input" type="number" min="12" max="200" step="0.5" value="20.0" />
                  </div>
                  <div class="kite-axis-row">
                    <span class="kite-axis-label z">Z</span>
                    <input id="gb-sz-range" class="kite-range" type="range" min="12" max="150" step="0.5" value="20" />
                    <input id="gb-sz-num" class="kite-num-input" type="number" min="12" max="200" step="0.5" value="20.0" />
                  </div>
                </div>
              </details>
            </section>

            ${isWebEdition ? `
              <section class="kite-card highlight" id="web-docking-guide">
                <h2 class="kite-web-guide-title">Desktop App or Local Companion Required for Docking Execution</h2>
                <p class="kite-hint">Prepare your files and define or export the search box here. Use KITE Studio Desktop or a connected local companion to run docking, batch screening and engine diagnostics.</p>
              </section>
            ` : ''}
            <div id="card-dock-engine-home" style="display:none;" aria-hidden="true"></div>
            <section class="kite-card" id="card-dock-engine"${desktopOnly}>
              <div class="kite-card-header">
                <span class="kite-card-title-group"><span class="kite-step-num" aria-hidden="true">3</span><span class="kite-card-title" id="dock-engine-title">${isWasmWeb ? 'Browser Docking (Rust WASM)' : 'Docking Engine'}</span></span>
                <div class="kite-header-actions">
                  <button id="btn-dock-toggle-all-engines" class="kite-chip xs"${nativeDesktopOnly} type="button" style="display:none;" aria-expanded="false" title="Show or hide uninstalled docking engines">+ More</button>
                  <span class="kite-badge ${isWasmWeb ? 'ok' : 'accent'}" id="dock-engine-badge">${isWasmWeb ? 'Vina WASM' : 'KITE Apex'}</span>
                </div>
              </div>

              <div class="kite-chip-row compact" id="dock-engine-chips"${nativeDesktopOnly} style="display:${isBrowserWeb ? 'none' : 'grid'};grid-template-columns:1fr 1fr;gap:4px;margin-bottom:6px;">
                <button class="kite-chip sm kite-chip-engine active" data-dock-pipeline="dock" type="button"><span class="kite-engine-dot unknown" data-engine-dot="kite_apex" aria-hidden="true"></span><span>KITE Apex</span></button>
                <button class="kite-chip sm kite-chip-engine" data-dock-pipeline="dock_native" type="button"><span class="kite-engine-dot unknown" data-engine-dot="kite_apex" aria-hidden="true"></span><span>KITE Native</span></button>
                <button class="kite-chip sm kite-chip-engine" data-dock-pipeline="gnina_original" type="button"><span class="kite-engine-dot unknown" data-engine-dot="kite_apex" aria-hidden="true"></span><span>GNINA (KITE)</span></button>
                <button class="kite-chip sm kite-chip-engine" data-dock-pipeline="vina" type="button"><span class="kite-engine-dot unknown" data-engine-dot="vina" aria-hidden="true"></span><span>Vina 1.2.7</span></button>
                <button class="kite-chip sm kite-chip-engine" data-dock-pipeline="qvina2" type="button"><span class="kite-engine-dot unknown" data-engine-dot="qvina2" aria-hidden="true"></span><span>QuickVina 2</span></button>
                <button class="kite-chip sm kite-chip-engine" data-dock-pipeline="qvina_w" type="button"><span class="kite-engine-dot unknown" data-engine-dot="qvina_w" aria-hidden="true"></span><span>QuickVina-W</span></button>
                <button class="kite-chip sm kite-chip-engine" data-dock-pipeline="smina" type="button"><span class="kite-engine-dot unknown" data-engine-dot="smina" aria-hidden="true"></span><span>smina</span></button>
                <button class="kite-chip sm kite-chip-engine" data-dock-pipeline="gnina_standalone" type="button"><span class="kite-engine-dot unknown" data-engine-dot="gnina_standalone" aria-hidden="true"></span><span>GNINA v1.3</span></button>
                <button class="kite-chip sm kite-chip-engine" data-dock-pipeline="autodock_gpu" type="button" style="grid-column:1 / -1;"><span class="kite-engine-dot unknown" data-engine-dot="autodock_gpu" aria-hidden="true"></span><span>AutoDock-GPU (OpenCL / CUDA)</span></button>
              </div>
              <div id="dock-engine-installer-slot"></div>
              <select id="dock-pipeline-select" class="kite-select-sm" style="display:none;" aria-hidden="true">
                <option value="dock" selected>KITE Apex Ensemble (dock)</option>
                <option value="dock_native">Native Search Only (dock-native)</option>
                <option value="gnina_original">GNINA v1.3.3 Original (gnina-original)</option>
                <option value="vina">AutoDock Vina v1.2.7 (vina)</option>
                <option value="qvina2">QuickVina 2 (qvina2)</option>
                <option value="qvina_w">QuickVina-W (qvina_w)</option>
                <option value="smina">smina (smina)</option>
                <option value="gnina_standalone">GNINA v1.3 Standalone (gnina_standalone)</option>
                <option value="autodock_gpu">AutoDock-GPU (autodock_gpu)</option>
              </select>

              <div id="dock-mode-preset-section">
                <div class="kite-section-label">Mode Preset (dock)</div>
                <div class="kite-chip-row compact" id="dock-profile-chips">
                  <button class="kite-chip sm" data-dock-profile="hop" type="button">Hop</button>
                  <button class="kite-chip sm" data-dock-profile="cruise" type="button">Cruise</button>
                  <button class="kite-chip sm" data-dock-profile="soar" type="button">Soar</button>
                  <button class="kite-chip sm active" data-dock-profile="apex" type="button">Apex</button>
                  <button class="kite-chip sm" data-dock-profile="apex_plus" type="button">Apex+</button>
                </div>
                <div class="kite-section-label" id="dock-comp-section-label" style="margin-top:6px;">Search Components (Click Toggle · Dbl-Click Solo)</div>
                <div class="kite-chip-row compact kite-comp-pill-row" id="dock-component-chips">
                  <button class="kite-chip sm active" data-dock-comp="kite3" aria-pressed="true" type="button" title="KITE3 grid+L-BFGS physical search — Click to toggle · Double-click (or Shift+click) to solo">KITE3</button>
                  <button class="kite-chip sm active" data-dock-comp="qvina2" aria-pressed="true" type="button" title="QVina2 Monte Carlo + BFGS — Click to toggle · Double-click (or Shift+click) to solo">QVina2</button>
                  <button class="kite-chip sm active" data-dock-comp="gnina" aria-pressed="true" type="button" title="GNINA physics search — Click to toggle · Double-click (or Shift+click) to solo">GNINA</button>
                  <button class="kite-chip sm active" data-dock-comp="kite_ga" aria-pressed="true" type="button" title="KITE-GA ChemPLP genetic search — Click to toggle · Double-click (or Shift+click) to solo">KITE-GA</button>
                  <button class="kite-chip sm" data-dock-comp="kite2" aria-pressed="false" type="button" title="KITE2 Boltz-2 diffusion generator (Apex+) — Click to toggle · Double-click (or Shift+click) to solo">KITE2 (Apex+)</button>
                </div>
              </div>
              <div class="kite-gen-row">
                <span>Active Generators</span>
                <span class="kite-badge accent mono" id="dock-active-generators">kite3 + qvina2 + gnina + kite_ga</span>
              </div>

              <div id="dock-scorer-section" class="kite-scorer-section"${nativeDesktopOnly}>
                <div class="kite-section-label">Pose Scorer &amp; Affinity</div>
                <div class="kite-chip-row compact kite-scorer-row" id="dock-scorer-chips">
                  <button class="kite-chip sm active" data-dock-scorer="base" id="btn-dock-scorer-base" type="button">3-CNN Ensemble</button>
                  <button class="kite-chip sm" data-dock-scorer="vinardo" id="btn-dock-scorer-vinardo" type="button" style="display:none;">Vinardo</button>
                  <button class="kite-chip sm" data-dock-scorer="boltz2_hybrid" id="btn-dock-scorer-boltz-hybrid" type="button">+ Boltz-2 Hybrid</button>
                  <button class="kite-chip sm" data-dock-scorer="boltz2_standard" id="btn-dock-scorer-boltz-std" type="button">+ Boltz-2 Std</button>
                </div>
              </div>

              <div id="dock-vina-controls" style="display:none;margin-top:4px;margin-bottom:6px;">
                <div class="kite-param-grid ${isWasmWeb ? 'two' : 'three'}">
                  <div class="kite-field">
                    <label for="dock-vina-scoring-select">Vina Scoring</label>
                    <select id="dock-vina-scoring-select" class="kite-select-sm">
                      <option value="vina_empirical" selected>Vina</option>
                      <option value="vinardo">Vinardo</option>
                    </select>
                  </div>
                  <div class="kite-field">
                    <label for="dock-exhaustiveness-input">Exhaustiveness</label>
                    <input id="dock-exhaustiveness-input" type="number" min="1" max="64" value="8" />
                  </div>
                  <div class="kite-field"${nativeDesktopOnly}>
                    <label for="dock-threads-select">CPUs / Job</label>
                    <select id="dock-threads-select" class="kite-select-sm" title="CPU threads per Vina job (0 = Auto)">
                      <option value="0" selected>Auto</option>
                      <option value="1">1 CPU</option>
                      <option value="2">2 CPUs</option>
                      <option value="4">4 CPUs</option>
                      <option value="8">8 CPUs</option>
                      <option value="16">16 CPUs</option>
                    </select>
                  </div>
                </div>
              </div>

              <div id="dock-adgpu-controls" style="display:none;margin-top:4px;margin-bottom:6px;">
                <div class="kite-param-grid two" style="margin-bottom:5px;">
                  <div class="kite-field">
                    <label for="dock-adgpu-devnum-select">OpenCL / CUDA Device</label>
                    <select id="dock-adgpu-devnum-select" class="kite-select-sm" title="1-indexed OpenCL/CUDA device number (--devnum)">
                      <option value="1" selected>GPU Device #1 (Default)</option>
                      <option value="2">GPU Device #2</option>
                      <option value="3">GPU Device #3</option>
                      <option value="4">GPU Device #4</option>
                    </select>
                  </div>
                  <div class="kite-field">
                    <label for="dock-adgpu-nrun-input">LGA Runs (<code>--nrun</code>)</label>
                    <input id="dock-adgpu-nrun-input" type="number" min="1" max="1000" value="20" />
                  </div>
                </div>
                <div class="kite-field">
                  <label for="dock-autogrid-bin-path">AutoGrid4 Binary Override (optional)</label>
                  <div style="display:flex;gap:4px;align-items:center;">
                    <input id="dock-autogrid-bin-path" class="kite-text-input mono" style="flex:1;min-width:0;" type="text" placeholder="Auto-detect autogrid4 next to AutoDock-GPU or PATH" />
                    <button id="btn-browse-autogrid-bin" class="kite-btn sm"${desktopOnly} type="button" title="Browse for autogrid4 executable">Browse</button>
                  </div>
                </div>
              </div>

              <div class="kite-param-grid ${isWasmWeb ? 'two' : 'three'}" style="margin-bottom:6px;">
                <div class="kite-field">
                  <label for="dock-modes-input">Top N Poses</label>
                  <input id="dock-modes-input" type="number" min="1" max="${isWasmWeb ? '20' : '500'}" value="${isWasmWeb ? '9' : '10'}" />
                </div>
                ${isWasmWeb ? `
                <div class="kite-field">
                  <label for="dock-wasm-seed-input">RNG Seed</label>
                  <input id="dock-wasm-seed-input" type="number" min="0" value="42" title="Deterministic RNG seed for reproducible Vina WASM docking (0 = default 42)" />
                </div>
                ` : ''}
                <div class="kite-field" id="dock-cnn-device-field">
                  <label for="dock-device-select">CNN Device</label>
                  <select id="dock-device-select" class="kite-select-sm">
                    <option value="auto" selected>Auto (CUDA/CPU)</option>
                    <option value="cpu">CPU</option>
                    <option value="cuda">CUDA</option>
                  </select>
                </div>
                <div class="kite-field" id="dock-cpu-budget-field">
                  <label for="dock-resources-select">CPU Budget</label>
                  <select id="dock-resources-select" class="kite-select-sm">
                    <option value="60">60%</option>
                    <option value="80" selected>80% (Balanced)</option>
                    <option value="100">100% (Max)</option>
                  </select>
                </div>
              </div>

              <div id="dock-batch-tuning-wrap" style="display:none;">
                <div class="kite-param-grid three" style="margin-bottom:6px;">
                  <div class="kite-field" id="dock-batch-jobs-field">
                    <label for="batch-jobs-select">Parallel Jobs</label>
                    <select id="batch-jobs-select" class="kite-select-sm" title="Parallel ligand jobs (--jobs)">
                      <option value="" selected>Auto</option>
                      <option value="1">1 job</option>
                      <option value="2">2 jobs</option>
                      <option value="3">3 jobs</option>
                      <option value="4">4 jobs</option>
                    </select>
                  </div>
                  <div class="kite-field" id="dock-seed-field">
                    <label for="dock-seed-input" id="dock-seed-label">Ref Seed</label>
                    <input id="dock-seed-input" type="number" min="0" value="42" />
                    <span class="kite-mono-meta" id="dock-seed-hint" style="display:none;font-size:10px;">Engine-managed (CLI ignores --seed)</span>
                  </div>
                  <div class="kite-field">
                    <label for="dock-timeout-input">Timeout (s)</label>
                    <input id="dock-timeout-input" type="number" min="5" max="7200" value="600" />
                  </div>
                </div>
                <div class="kite-batch-plan-pill" id="dock-batch-engine-summary">Batch Plan: KITE Apex (apex) &middot; Auto &middot; 80% CPU &middot; Top 10</div>
              </div>

              ${renderAffinityConfigHtml()}

              <details id="dock-advanced-details" class="kite-details"${nativeDesktopOnly}>
                <summary>Advanced Engine, Paths &amp; Diagnostics</summary>
                <div class="kite-mono-meta" id="dock-cap-info" style="margin-bottom:6px;">Probing docking binaries...</div>
                <details id="dock-managed-engines-details" class="kite-details" style="margin-bottom:6px;">
                  <summary>Managed Engines (Install / Update / Uninstall)</summary>
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:6px;">
                    <span class="kite-mono-meta" id="dock-registry-refresh-status">Pinned manifest v1</span>
                    <button id="btn-refresh-engine-registry" class="kite-btn sm soft"${desktopOnly} type="button" title="Fetch verified SHA-256 upstream &amp; KITE engine catalog">Check Registry Updates</button>
                  </div>
                  <div id="dock-managed-engines-slot"></div>
                </details>
                ${renderTierCapabilitiesHtml()}

                <div class="kite-check-row" style="margin-bottom:6px;align-items:center;justify-content:space-between;">
                  <label class="kite-check-label">
                    <input id="dock-all-poses-chk" type="checkbox" />
                    <span>All Pool (<code>--output-poses all</code>)</span>
                  </label>
                  <label class="kite-check-label">
                    <input id="dock-use-calibration" type="checkbox" />
                    <span>Use Host Calibration</span>
                  </label>
                </div>
                <div class="kite-field" id="dock-calibration-wrap" style="margin-bottom:6px;display:none;">
                  <label for="dock-calibration-path">Calibration JSON Path (optional override)</label>
                  <input id="dock-calibration-path" class="kite-text-input mono" type="text" placeholder="Leave blank for cached host calibration" />
                </div>

                <div class="kite-prep-grid" style="margin-bottom:6px;">
                  <div class="kite-field">
                    <label for="dock-pocket-format">Pocket File</label>
                    <select id="dock-pocket-format" class="kite-select-sm">
                      <option value="box_json" selected>box.json</option>
                      <option value="config_txt">config.txt</option>
                    </select>
                  </div>
                  <div class="kite-field" id="dock-vina-bin-field">
                    <label for="dock-vina-bin-path">Vina Binary Override</label>
                    <div style="display:flex;gap:4px;align-items:center;">
                      <input id="dock-vina-bin-path" class="kite-text-input mono" style="flex:1;min-width:0;" type="text" placeholder="Auto (Vina v1.2.7)" />
                      <button id="btn-browse-vina-bin" class="kite-btn sm" type="button" title="Browse for vina executable">Browse</button>
                    </div>
                  </div>
                </div>

                <div id="dock-kite-bin-section">
                  <div class="kite-prep-grid" style="margin-bottom:6px;">
                    <div class="kite-field">
                      <label for="dock-discovered-bin">Discovered KITE Binary</label>
                      <select id="dock-discovered-bin" class="kite-select-sm">
                        <option value="">Auto-resolve default</option>
                      </select>
                    </div>
                    <div class="kite-field">
                      <label for="dock-kite-bin-path">KITE Path / bin Override</label>
                      <div style="display:flex;gap:4px;align-items:center;">
                        <input id="dock-kite-bin-path" class="kite-text-input mono" style="flex:1;min-width:0;" type="text" placeholder="Optional kite.exe or ...\bin dir" />
                        <button id="btn-browse-kite-bin" class="kite-btn sm" type="button" title="Browse for kite executable">Browse</button>
                      </div>
                    </div>
                  </div>

                  <div class="kite-action-row" style="margin-bottom:6px;">
                    <button id="btn-apex-doctor" class="kite-btn sm soft" type="button">Doctor</button>
                    <button id="btn-apex-calibrate" class="kite-btn sm soft" type="button">Calibrate Host</button>
                    <button id="btn-apex-cite" class="kite-btn sm" type="button">Citations</button>
                    <button id="btn-apex-licenses" class="kite-btn sm" type="button">Licenses</button>
                  </div>
                  <details id="apex-diag-details" class="kite-details" style="display:none">
                    <summary id="apex-diag-summary">CLI Diagnostics</summary>
                    <div id="apex-diag-output" class="kite-diag-box"></div>
                  </details>
                </div>

                <details id="dock-prepared-details" class="kite-details">
                  <summary>Prepared PDBQT &amp; Reference Overrides</summary>
                  <div class="kite-callout" id="dock-gnina-pdbqt-hint" style="margin-bottom:6px;display:none;">gnina-original: optional prepared Vina receptor .pdbqt override (or auto-generated from receptor).</div>
                  <div class="kite-inline-file-row">
                    <span>Vina Receptor .pdbqt</span>
                    <div>
                      <span class="kite-badge" id="pi-vina-rec-badge">Auto</span>
                      <button id="btn-pi-vina-rec" class="kite-btn sm" type="button">Upload</button>
                      <button id="btn-pi-vina-rec-clear" class="kite-btn sm" type="button">Clear</button>
                      <input id="pi-vina-rec-input" type="file" accept=".pdbqt" style="display:none" />
                    </div>
                  </div>
                  <div class="kite-inline-file-row">
                    <span>Vina Ligand .pdbqt</span>
                    <div>
                      <span class="kite-badge" id="pi-vina-lig-badge">Auto</span>
                      <button id="btn-pi-vina-lig" class="kite-btn sm" type="button">Upload</button>
                      <button id="btn-pi-vina-lig-clear" class="kite-btn sm" type="button">Clear</button>
                      <input id="pi-vina-lig-input" type="file" accept=".pdbqt" style="display:none" />
                    </div>
                  </div>
                  <div class="kite-inline-file-row">
                    <span>GA Receptor .pdbqt</span>
                    <div>
                      <span class="kite-badge" id="pi-ga-rec-badge">Auto</span>
                      <button id="btn-pi-ga-rec" class="kite-btn sm" type="button">Upload</button>
                      <button id="btn-pi-ga-rec-clear" class="kite-btn sm" type="button">Clear</button>
                      <input id="pi-ga-rec-input" type="file" accept=".pdbqt" style="display:none" />
                    </div>
                  </div>
                  <div class="kite-inline-file-row">
                    <span>GNINA Ref .sdf</span>
                    <div>
                      <span class="kite-badge" id="pi-gnina-ref-badge">None</span>
                      <button id="btn-pi-gnina-ref" class="kite-btn sm" type="button">Upload</button>
                      <button id="btn-pi-gnina-ref-clear" class="kite-btn sm" type="button">Clear</button>
                      <input id="pi-gnina-ref-input" type="file" accept=".sdf" style="display:none" />
                    </div>
                  </div>
                  <div class="kite-inline-file-row">
                    <span>GA Ref .sdf</span>
                    <div>
                      <span class="kite-badge" id="pi-ga-ref-badge">None</span>
                      <button id="btn-pi-ga-ref" class="kite-btn sm" type="button">Upload</button>
                      <button id="btn-pi-ga-ref-clear" class="kite-btn sm" type="button">Clear</button>
                      <input id="pi-ga-ref-input" type="file" accept=".sdf" style="display:none" />
                    </div>
                  </div>
                  <label class="kite-check-label" style="margin-top:4px;">
                    <input id="dock-pass-cnn-pdb" type="checkbox" checked />
                    <span>Pass <code>--cnn-receptor-pdb</code> in gnina-original</span>
                  </label>
                </details>

                <details id="dock-env-details" class="kite-details">
                  <summary>Advanced Runtime Environment</summary>
                  <div class="kite-prep-grid">
                    <div class="kite-field">
                      <label for="dock-ort-dylib">ORT_DYLIB_PATH</label>
                      <input id="dock-ort-dylib" class="kite-text-input mono" type="text" placeholder="onnxruntime.dll / .so" />
                    </div>
                    <div class="kite-field">
                      <label for="dock-cuda-devices">CUDA_VISIBLE_DEVICES</label>
                      <input id="dock-cuda-devices" class="kite-text-input mono" type="text" placeholder="e.g. 0" />
                    </div>
                    <div class="kite-field">
                      <label for="dock-cnn-model-dir">KITE_CNN_MODEL_DIR</label>
                      <input id="dock-cnn-model-dir" class="kite-text-input mono" type="text" placeholder="Optional ONNX models dir" />
                    </div>
                    <div class="kite-field">
                      <label for="dock-mmff94-data">KITE_MMFF94_DATA</label>
                      <input id="dock-mmff94-data" class="kite-text-input mono" type="text" placeholder="Optional MMFF94 params" />
                    </div>
                  </div>
                </details>

                <details id="diag-3cnn-details" class="kite-details">
                  <summary>
                    <span>3-CNN Rescoring &amp; Voxel Diagnostics</span>
                    <span class="kite-badge" id="apex-score-badge">Ready</span>
                  </summary>
                  <div class="kite-inline-file-row">
                    <span>Poses .sdf (or active ligand)</span>
                    <div>
                      <span class="kite-badge" id="diag-poses-sdf-badge">Current</span>
                      <button id="btn-diag-poses-sdf" class="kite-btn sm" type="button">Upload .sdf</button>
                      <button id="btn-diag-poses-clear" class="kite-btn sm" type="button">Reset</button>
                      <input id="diag-poses-sdf-input" type="file" accept=".sdf" style="display:none" />
                    </div>
                  </div>
                  <div class="kite-inline-file-row">
                    <span>Optional Receptor .pdbqt</span>
                    <div>
                      <span class="kite-badge" id="diag-rec-pdbqt-badge">PDB</span>
                      <button id="btn-diag-rec-pdbqt" class="kite-btn sm" type="button">Upload .pdbqt</button>
                      <button id="btn-diag-rec-clear" class="kite-btn sm" type="button">Reset</button>
                      <input id="diag-rec-pdbqt-input" type="file" accept=".pdbqt" style="display:none" />
                    </div>
                  </div>
                  <div class="kite-action-row" style="margin-bottom:6px;">
                    <button id="btn-apex-score" class="kite-btn soft sm" type="button">3-CNN Score</button>
                    <button id="btn-apex-score-ref" class="kite-btn soft sm" type="button">Score Reference</button>
                    <button id="btn-apex-type-raw" class="kite-btn sm" type="button">28-Ch Voxel Typing</button>
                  </div>
                  <details id="diag-verify-details" class="kite-details">
                    <summary>Verify Score Parity (<code>verify-scores</code>)</summary>
                    <div class="kite-field" style="margin-bottom:5px;">
                      <label for="diag-expected-json">Reference Score JSON</label>
                      <textarea id="diag-expected-json" class="kite-textarea-sm" placeholder="Paste reference kite score JSON..."></textarea>
                    </div>
                    <div class="kite-field" style="margin-bottom:5px;">
                      <label for="diag-actual-json">Candidate Score JSON (defaults to latest Score output)</label>
                      <textarea id="diag-actual-json" class="kite-textarea-sm" placeholder="Paste candidate kite score JSON..."></textarea>
                    </div>
                    <div class="kite-action-row">
                      <input id="diag-score-tol" class="kite-num-input" type="number" step="0.0001" min="0" value="0.0001" title="Max score/affinity tolerance" />
                      <button id="btn-apex-verify-scores" class="kite-btn soft sm" type="button">Verify Parity</button>
                    </div>
                  </details>
                  <div id="apex-score-results" class="kite-mono-meta">Run 3-CNN Score or 28-Ch Voxel Typing without re-docking.</div>
                </details>
              </details>

              <div id="dock-single-run-wrap">
                <div style="display:flex;gap:6px;align-items:center;">
                  <button id="btn-run-docking" class="kite-btn primary lg" style="flex:1 1 auto;" type="button">${isWasmWeb ? 'Run AutoDock Vina (WASM)' : 'Run KITE Apex Docking'}</button>
                  <button id="btn-cancel-docking" class="kite-btn lg" type="button" style="display:none;" title="Cancel running docking job">Cancel</button>
                </div>
                <div class="kite-dock-progress" id="dock-progress-panel" style="display:none">
                  <div class="kite-dock-progress-head">
                    <span class="kite-dock-progress-stage" id="dock-progress-stage">Starting KITE Apex CLI...</span>
                    <span class="kite-dock-progress-meta">
                      <strong id="dock-progress-pct">0%</strong>
                      <span id="dock-progress-elapsed">0.0s</span>
                    </span>
                  </div>
                  <div class="kite-dock-progress-track">
                    <div class="kite-dock-progress-fill" id="dock-progress-fill" style="width:0%"></div>
                  </div>
                  <div class="kite-dock-progress-note" id="dock-progress-note" style="display:none"></div>
                  <div class="kite-dock-progress-steps" id="dock-progress-steps"></div>
                </div>
              </div>
            </section>

            <section class="kite-card" id="card-dock-batch" style="display:none;"${desktopOnly}>
              <div class="kite-card-header">
                <span class="kite-card-title">Batch Virtual Screening</span>
                <span class="kite-badge" id="batch-status-badge">Idle</span>
              </div>
              <div class="kite-batch-mode-tabs"${nativeDesktopOnly} role="tablist" aria-label="Screening Mode">
                <button id="btn-batch-mode-single" class="kite-batch-mode-btn active" type="button" role="tab" aria-selected="true">Single Protein (1&times;N)</button>
                <button id="btn-batch-mode-multi" class="kite-batch-mode-btn" type="button" role="tab" aria-selected="false">Multi-Protein Matrix (M&times;N)</button>
              </div>
              <div id="batch-single-pane">
                <div class="kite-action-row"${nativeDesktopOnly}>
                  <button id="btn-run-batch" class="kite-btn primary sm" type="button" disabled>Screen Library (0)</button>
                  <button id="btn-cancel-batch" class="kite-btn sm" type="button" disabled>Cancel</button>
                </div>
                <div id="batch-progress-wrap" class="kite-progress-wrap">
                  <div id="batch-progress-fill" class="kite-progress-fill" style="width:0%"></div>
                </div>
                <div class="kite-summary-meta" id="batch-status-text">${isWasmWeb ? 'Explore Interactive Hit Triage &amp; Booktabs via the curated showcase study or a Desktop .kiteproj (multi-core batch screening runs in Desktop).' : 'Select ligands above to run batch virtual screening.'}</div>
                <details id="batch-checkpoint-details" class="kite-details"${nativeDesktopOnly} style="margin-top:6px;">
                  <summary style="font-size:11px;font-weight:600;color:#334155;">Crash-Safe Checkpoint &amp; Resume</summary>
                  <div style="display:flex;flex-direction:column;gap:5px;padding-top:6px;">
                    <div style="display:flex;gap:4px;align-items:center;">
                      <input id="batch-checkpoint-dir" class="kite-text-input" type="text" placeholder="Optional checkpoint folder (writes campaign_checkpoint.json)" aria-label="Crash-safe campaign checkpoint folder" style="flex:1;font-size:11px;" />
                      <button id="btn-batch-checkpoint-browse" class="kite-btn sm"${desktopOnly} type="button" title="Choose campaign checkpoint folder">Browse&hellip;</button>
                      <button id="btn-batch-checkpoint-inspect" class="kite-btn sm" type="button" title="Inspect existing campaign_checkpoint.json in this folder">Inspect</button>
                    </div>
                    <label class="kite-check-label" style="font-size:11px;">
                      <input id="chk-batch-resume-checkpoint" type="checkbox" checked />
                      <span>Resume from existing checkpoint (skip completed ligands if protocol matches)</span>
                    </label>
                    <div id="batch-checkpoint-summary" class="kite-summary-meta" style="display:none;padding:4px 7px;border:1px solid #bfdbfe;background:#eff6ff;color:#1e3a8a;border-radius:5px;font-size:10.5px;"></div>
                  </div>
                </details>
                <div class="kite-action-row"${nativeDesktopOnly} style="margin-top:6px;">
                  <label class="kite-inline-num-label" for="batch-rescore-top-n">Top N</label>
                  <input id="batch-rescore-top-n" class="kite-num-input" style="width:56px;" type="number" min="1" max="500" value="10" title="Stage B top N screening hits to rescore on Boltz-2 GPU" />
                  <button id="btn-batch-rescore-top" class="kite-btn soft sm" type="button" disabled>Rescore Top-N (GPU)</button>
                </div>
                <div class="kite-action-row" style="margin-top:6px;">
                  <button id="btn-export-csv" class="kite-btn sm"${nativeDesktopOnly} type="button" disabled>CSV</button>
                  <button id="btn-export-affinity-csv" class="kite-btn sm"${nativeDesktopOnly} type="button" disabled>Affinity CSV</button>
                  <button id="btn-export-xlsx" class="kite-btn sm"${nativeDesktopOnly} type="button" disabled>Excel .xlsx</button>
                  <button id="btn-batch-pub-table" class="kite-btn soft sm" type="button" disabled title="Open Booktabs Publication Table (LaTeX / Word / Markdown) &amp; SAR Chart">Pub Table &amp; SAR&hellip;</button>
                  <button id="btn-export-triage-csv" class="kite-btn sm" type="button" disabled title="Export currently filtered triaged hits (with Keep/Review/Reject status, notes, and Pose Trust) as CSV">Triage CSV</button>
                </div>
                <div id="batch-triage-bar" class="kite-triage-bar" style="display:none;">
                  <div class="kite-triage-filters" role="group" aria-label="Hit Triage Filter">
                    <button type="button" class="kite-chip xs active" data-triage-filter="all" id="btn-triage-filter-all">All (0)</button>
                    <button type="button" class="kite-chip xs" data-triage-filter="keep" id="btn-triage-filter-keep">Keep (0)</button>
                    <button type="button" class="kite-chip xs" data-triage-filter="review" id="btn-triage-filter-review">Review (0)</button>
                    <button type="button" class="kite-chip xs" data-triage-filter="reject" id="btn-triage-filter-reject">Reject (0)</button>
                  </div>
                  <label class="kite-check-label" style="font-size:10.5px;margin:0;" title="Show only PoseBusters-valid poses (hide invalid steric/geometry clashes)">
                    <input id="chk-batch-triage-pbvalid" type="checkbox" />
                    <span>PB-Valid</span>
                  </label>
                </div>
                <div class="kite-table-wrap">
                  <table class="kite-table" id="batch-results-table">
                    <thead>
                      <tr>
                        <th>Rank</th>
                        <th>Ligand</th>
                        <th class="num">CNN</th>
                        <th class="num">pK</th>
                        <th class="num">kcal/mol</th>
                        <th>Trust</th>
                        <th>Triage</th>
                        <th>Src</th>
                      </tr>
                    </thead>
                    <tbody id="batch-results-tbody">
                      <tr><td colspan="8" class="kite-empty-row">No batch screening results yet.</td></tr>
                    </tbody>
                  </table>
                </div>
                <div id="batch-triage-note-bar" class="kite-triage-note-bar" style="display:none;">
                  <div class="kite-triage-note-head">
                    <span id="batch-triage-note-title" style="font-weight:700;color:#1e293b;">Hit Note</span>
                    <span class="kite-mono-meta" style="font-size:10px;color:#64748b;">Shortcuts: K=Keep · R=Review · X=Reject</span>
                  </div>
                  <div style="display:flex;gap:5px;align-items:center;">
                    <input id="batch-triage-note-input" class="kite-text-input" type="text" maxlength="600" placeholder="Add medicinal-chemistry triage note (saved in .kiteproj &amp; Booktabs)..." style="flex:1;font-size:11px;" />
                    <button id="btn-batch-triage-note-save" class="kite-btn soft sm" type="button">Save</button>
                  </div>
                </div>
                <div id="batch-row-error-detail" class="kite-batch-row-error" role="alert" aria-live="polite" style="display:none;margin-top:6px;padding:7px 9px;border:1px solid #fecaca;background:#fef2f2;color:#991b1b;border-radius:6px;font-size:11px;line-height:1.45;"></div>
              </div>
              <div id="batch-multi-pane" style="display:none;">
                <div class="kite-multi-toolbar">
                  <button id="btn-multi-add-receptors" class="kite-btn soft sm" type="button">+ Add Proteins</button>
                  <button id="btn-multi-open-wizard" class="kite-btn sm" type="button" title="Open step-by-step Batch Setup Wizard">&#10022; Wizard</button>
                  <button id="btn-multi-clear-receptors" class="kite-btn sm" type="button" title="Clear target protein list" disabled>Clear</button>
                  <label class="kite-multi-select-all-lbl">
                    <input id="multi-target-select-all" type="checkbox" />
                    <span>All</span>
                  </label>
                  <span class="kite-badge" id="multi-target-count-badge">0 proteins</span>
                </div>
                <div class="kite-table-wrap kite-multi-targets-wrap">
                  <table class="kite-table kite-multi-targets-table" id="multi-targets-table">
                    <thead>
                      <tr>
                        <th class="chk"></th>
                        <th>Protein</th>
                        <th>Pocket</th>
                        <th>Box</th>
                        <th>Ligands</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody id="multi-targets-tbody">
                      <tr><td colspan="6" class="kite-empty-row">No target proteins added. Click + Add Proteins to load .pdb / .cif receptors.</td></tr>
                    </tbody>
                  </table>
                </div>
                <div id="multi-target-ligand-picker" class="kite-multi-lig-picker" style="display:none;">
                  <div class="kite-multi-lig-picker-head">
                    <span class="kite-multi-lig-picker-title" id="multi-lig-picker-title">Ligands</span>
                    <span class="kite-badge" id="multi-lig-picker-badge">Shared</span>
                    <button id="btn-multi-lig-picker-close" class="kite-icon-btn" type="button" title="Close ligand selector">&times;</button>
                  </div>
                  <div class="kite-multi-lig-picker-modes">
                    <button id="btn-multi-lig-mode-shared" class="kite-chip sm active" type="button">Use Shared</button>
                    <button id="btn-multi-lig-mode-custom" class="kite-chip sm" type="button">Custom</button>
                    <button id="btn-multi-lig-select-all" class="kite-btn sm" type="button" title="Select all library ligands for this protein">All</button>
                    <button id="btn-multi-lig-select-none" class="kite-btn sm" type="button" title="Clear ligand selection for this protein">None</button>
                  </div>
                  <input id="multi-lig-picker-search" class="kite-text-input" type="text" placeholder="Filter ligands..." aria-label="Filter ligands for protein" />
                  <div id="multi-lig-picker-list" class="kite-multi-lig-picker-list"></div>
                </div>
                <div class="kite-action-row" style="margin-top:6px;">
                  <button id="btn-run-multi-batch" class="kite-btn primary sm" type="button" disabled>Screen Matrix (0×0)</button>
                  <button id="btn-cancel-multi-batch" class="kite-btn sm" type="button" disabled>Cancel</button>
                </div>
                <div id="multi-progress-wrap" class="kite-progress-wrap">
                  <div id="multi-progress-fill" class="kite-progress-fill" style="width:0%"></div>
                </div>
                <div class="kite-summary-meta" id="multi-status-text">Select target proteins and ligands to screen each protein in its own pocket.</div>
                <div class="kite-action-row" style="margin-top:6px;">
                  <button id="btn-export-multi-csv" class="kite-btn sm" type="button" disabled>Matrix CSV</button>
                  <button id="btn-export-multi-xlsx" class="kite-btn sm" type="button" disabled>Excel .xlsx (3 Sheets)</button>
                  <button id="btn-export-multi-bundle" class="kite-btn soft sm" type="button" disabled title="Export full folder with Top-1 PDB complexes, single SDF ligands, data tables, 2D/3D figures, and HTML report">Output Folder&hellip;</button>
                  <button id="btn-multi-pub-table" class="kite-btn soft sm" type="button" disabled title="Open Multi-Protein Booktabs Table (LaTeX / Word) &amp; Selectivity Heatmap">Pub Table &amp; Heatmap&hellip;</button>
                </div>
                <div id="multi-bundle-status-bar" class="kite-bundle-status-bar" style="display:none;">
                  <span id="multi-bundle-status-text"></span>
                  <button id="btn-multi-open-bundle-dir" class="kite-btn sm" type="button" style="display:none;">Open Folder</button>
                </div>
                <div class="kite-matrix-wrap" id="multi-matrix-wrap">
                  <table class="kite-table kite-matrix-table" id="multi-matrix-table">
                    <thead id="multi-matrix-thead">
                      <tr>
                        <th class="kite-matrix-sticky">Ligand</th>
                        <th>Best</th>
                        <th class="num">Δ</th>
                      </tr>
                    </thead>
                    <tbody id="multi-matrix-tbody">
                      <tr><td colspan="3" class="kite-empty-row">No multi-protein matrix results yet.</td></tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </section>

            <section class="kite-card" id="card-dock-results"${desktopOnly}>
              <div class="kite-card-header">
                <span class="kite-card-title">Docking Results (Ranked)</span>
                <div class="kite-header-actions">
                  <button id="btn-dock-pub-table" class="kite-btn sm soft" type="button" disabled title="Open Ranked Pose Comparison, SAR/RMSD Chart &amp; LaTeX / Word Booktabs Table">Pub Table &amp; Chart&hellip;</button>
                  <button id="btn-copy-dock-methods" class="kite-btn sm soft" type="button" disabled title="Open Methods &amp; Citations Writer (inline refs + complete BibTeX/RIS references)">Methods &amp; Refs&hellip;</button>
                  <span class="kite-badge" id="dock-poses-badge">0 poses</span>
                </div>
              </div>
              <div class="kite-summary-meta" id="dock-run-meta" style="margin-top:0;margin-bottom:4px;">${isWasmWeb ? 'Ready · Run Pure-Rust Vina / Vinardo docking directly in your browser (Web Worker).' : 'Ready · Run KITE Apex CLI to inspect CNN scores &amp; poses.'}</div>
              <div class="kite-callout warn" id="dock-fallback-banner" style="display:none;margin-bottom:6px;"></div>
              <div class="kite-breakdown-row" id="dock-pool-counts" style="margin-bottom:6px;"></div>
              <div class="kite-redock-bar" id="dock-redock-bar" style="display:none;">
                <div class="kite-redock-legend" id="dock-redock-legend">
                  <span class="kite-redock-swatch-wrap">
                    <input type="color" id="dock-crystal-color" class="kite-mini-color-swatch" value="${escapeHtml(sceneAppearanceState.components.crystalLigand.color)}" title="Crystal reference ligand color" aria-label="Crystal Ligand Color" />
                    <span id="dock-redock-crystal-label">Crystal</span>
                  </span>
                  <span class="kite-redock-swatch-wrap">
                    <input type="color" id="dock-pose-color" class="kite-mini-color-swatch" value="${escapeHtml(sceneAppearanceState.components.ligand.color)}" title="Redocked ligand color" aria-label="Redocked Ligand Color" />
                    <span id="dock-redock-pose-label">Redocked #1</span>
                  </span>
                </div>
                <div class="kite-redock-controls">
                  <span class="kite-badge" id="dock-redock-rmsd">—</span>
                  <select id="dock-ligand-style-select" class="kite-select-sm kite-dock-lig-style" aria-label="Ligand 3D Style" title="Ligand 3D representation style">
                    ${LIGAND_STYLE_OPTIONS.map(
                      (opt) =>
                        `<option value="${escapeHtml(opt.id)}" ${opt.id === sceneAppearanceState.ligandStyle ? 'selected' : ''}>${escapeHtml(opt.label)}</option>`
                    ).join('')}
                  </select>
                  <button type="button" class="kite-chip sm active" id="btn-toggle-crystal-overlay" aria-pressed="true" title="Show crystal reference ligand alongside redocked pose">Crystal Overlay</button>
                </div>
              </div>
              <div class="kite-table-wrap">
                <table class="kite-table" id="dock-poses-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th title="Search engine that generated this pose">Src</th>
                      <th class="num" title="Mean 3-CNN pose probability score (0–1, higher is better)">CNN</th>
                      <th class="num" title="Mean 3-CNN predicted binding affinity (pK = −log10 Kd; ΔG_CNN ≈ −1.364 × pK kcal/mol)">pK</th>
                      <th class="num" title="Engine-specific native docking score (kcal/mol for Vina/QVina/GNINA; dimensionless ChemPLP for KITE-GA)">Native</th>
                      <th class="num" id="dock-rmsd-th" title="RMSD lower-bound relative to top-ranked Pose #1 (Å)">RMSD</th>
                      <th class="num" title="Hydrogen bonds detected for this pose">H-B</th>
                      <th title="PoseBusters-inspired physical &amp; chemical pose validity (7 checks: bond lengths, angles, ring flatness, internal/protein/metal clashes, chirality)">Trust</th>
                    </tr>
                  </thead>
                  <tbody id="dock-poses-tbody">
                    <tr><td colspan="8" class="kite-empty-row">Run docking to generate ranked binding poses.</td></tr>
                  </tbody>
                </table>
              </div>
              <div class="kite-breakdown-row" id="dock-pose-breakdown"></div>
              ${renderDockingAffinityResultsHtml()}
              <div class="kite-artifacts-bar" id="dock-artifacts-bar"></div>
              <div id="dock-next-step-bar" class="kite-next-step-bar" style="display:none;">
                <span class="kite-next-step-label">Next step</span>
                <div class="kite-next-step-actions">
                  <button id="btn-dock-next-contacts" class="kite-btn soft sm" type="button">Inspect Contacts &amp; 2D &rarr;</button>
                  <button id="btn-dock-next-studio" class="kite-btn primary sm" type="button">Studio Render &rarr;</button>
                </div>
              </div>
            </section>
            ${isWasmWeb ? `
              <section class="kite-card" id="web-docking-guide">
                <div class="kite-card-header">
                  <span class="kite-card-title">Desktop Multi-Core &amp; GPU Engines</span>
                  <span class="kite-badge">Optional</span>
                </div>
                <p class="kite-hint" style="margin-top:0;">
                  Single-ligand <strong>AutoDock Vina / Vinardo</strong> docking runs 100% locally in your browser above. For multi-core Batch Screening, KITE Apex+, GNINA 3-CNN, AutoDock-GPU, or Boltz-2 GPU affinity, use KITE Studio Desktop or connect a local <code>kite-cli serve</code> engine:
                </p>
                <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;">
                  <a id="btn-web-download-desktop" class="kite-btn soft sm" data-web-ext-link="1" href="https://github.com/zduzgun/KITE-STUDIO/releases/tag/v0.5.0" target="_blank" rel="noopener" style="text-decoration:none;">Download Desktop v0.5.0 &rarr;</a>
                  <a id="btn-web-open-portal" class="kite-btn sm" data-web-ext-link="1" href="https://kitestudio.duzgunlab.com/#download" target="_blank" rel="noopener" style="text-decoration:none;">Portal &amp; Docs</a>
                </div>
                <details class="kite-details" style="margin-top:8px;">
                  <summary>Connect Local Engine (<code>kite-cli serve</code>)</summary>
                  <div class="kite-form-stack" style="margin-top:6px;">
                    <label class="kite-field">
                      <span>Local Daemon URL</span>
                      <input id="web-local-daemon-url" class="kite-text-input mono" type="url" value="http://127.0.0.1:4242" placeholder="http://127.0.0.1:4242" />
                    </label>
                    <label class="kite-field">
                      <span>Session Token (optional)</span>
                      <input id="web-local-daemon-token" class="kite-text-input mono" type="password" placeholder="Optional bearer token" />
                    </label>
                    <button id="btn-web-connect-daemon" class="kite-btn soft sm" type="button">Connect Local Engine</button>
                  </div>
                </details>
              </section>
            ` : ''}
          </div>

          <!-- TAB 2: ANALYZE & 3D (ChimeraX / Mol* workflow) -->
          <div class="kite-tab-panel" data-panel="analyze" id="panel-analyze" data-analyze-section="view">
            ${isWebEdition ? `
              <section class="kite-card">
                <div class="kite-card-header">
                  <span class="kite-card-title">Local Structure</span>
                  <button id="btn-analyze-upload-receptor" class="kite-btn soft sm" type="button">Open .pdb / .mmCIF</button>
                </div>
                <p class="kite-hint">File contents stay in this browser. The diagram uses browser-calculated contacts.</p>
              </section>
            ` : ''}
            <div class="kite-subtab-bar" id="analyze-section-bar" role="tablist" aria-label="Analyze Sections">
              <button type="button" class="kite-subtab-btn active" role="tab" aria-selected="true" data-analyze-tab="view">View</button>
              <button type="button" class="kite-subtab-btn" role="tab" aria-selected="false" data-analyze-tab="contacts">Contacts <span class="kite-subtab-pill" id="analyze-contacts-tab-pill">0</span></button>
              <button type="button" class="kite-subtab-btn" role="tab" aria-selected="false" data-analyze-tab="validate"${desktopOnly}>Validate</button>
              <button type="button" class="kite-subtab-btn" role="tab" aria-selected="false" data-analyze-tab="explore"${isWebEdition ? ' hidden' : ''}>Explore</button>
            </div>
            <section class="kite-card highlight" data-analyze-group="view">
              <div class="kite-card-header">
                <span class="kite-card-title">Publication Handoff</span>
                <div class="kite-header-actions">
                  <button type="button" class="kite-chip sm active" id="btn-analyze-crystal-overlay" aria-pressed="true" style="display:none;" title="Show crystal reference ligand alongside redocked pose">Crystal Overlay</button>
                  <span class="kite-badge accent" id="analyze-pose-badge">Crystal Pose</span>
                </div>
              </div>
              <button id="btn-send-to-studio" class="kite-btn primary lg" type="button">
                Send View to Studio Render &rarr;
              </button>
              <div class="kite-analyze-target-bar" id="analyze-ligand-target-bar" style="display:none;">
                <span class="kite-mini-label" style="margin-bottom:0;">Analysis Target</span>
                <div class="kite-chip-row compact" role="group" aria-label="Analysis Target Ligand">
                  <button type="button" class="kite-chip sm active" id="btn-analyze-target-pose" data-analyze-target="pose" aria-pressed="true">Redocked #1</button>
                  <button type="button" class="kite-chip sm" id="btn-analyze-target-crystal" data-analyze-target="crystal" aria-pressed="false">Crystal</button>
                </div>
              </div>
              <p class="kite-hint">
                Copies exact Mol* camera framing &amp; active ligand pose into the WebGPU Path Tracer + Intel OIDN renderer.
              </p>
            </section>

            <section class="kite-card" data-analyze-group="view">
              <div class="kite-card-header">
                <span class="kite-card-title">3D Representation</span>
                <button id="btn-focus-ligand" class="kite-btn sm" type="button">Focus Ligand</button>
              </div>
              <div class="kite-chip-row compact">
                <button class="kite-btn sm soft" id="btn-view-pocket-focus" data-view-shortcut="pocket-focus" type="button">Pocket Focus</button>
                <button class="kite-btn sm" id="btn-view-full-complex" data-view-shortcut="full-complex" type="button">Full Complex</button>
                <button class="kite-btn sm" id="btn-view-surface-pocket" data-view-shortcut="surface-pocket" type="button">Surface + Pocket</button>
              </div>
              <div class="kite-chip-row">
                <button class="kite-chip active" data-rep="cartoon" id="rep-cartoon" type="button">Cartoon</button>
                <button class="kite-chip" data-rep="surface" id="rep-surface" type="button">Surface</button>
                <button class="kite-chip active" data-rep="pocketSticks" id="rep-pocket" type="button">Pocket Sticks</button>
                <button class="kite-chip active" data-rep="ligand" id="rep-ligand" type="button">Ligand</button>
                <button class="kite-chip active" data-rep="crystalLigand" id="rep-crystal-ligand" type="button" style="display:none;">Crystal Ligand</button>
                <button class="kite-chip active" data-rep="hbonds" id="rep-hbonds" type="button">H-Bonds</button>
                <button class="kite-chip active" data-rep="metals" id="rep-metals" type="button">Metals</button>
              </div>
              <div class="kite-ligand-style-wrap">
                <span class="kite-mini-label" id="analyze-ligand-style-label">Ligand Style</span>
                <div class="kite-chip-row compact" id="ligand-style-row" role="group" aria-label="Ligand 3D Style">
                  ${LIGAND_STYLE_OPTIONS.map(
                    (opt) =>
                      `<button class="kite-chip sm${opt.id === sceneAppearanceState.ligandStyle ? ' active' : ''}" data-ligand-style="${escapeHtml(opt.id)}" type="button">${escapeHtml(opt.shortLabel)}</button>`
                  ).join('')}
                </div>
                <div class="kite-ligand-surface-controls" id="ligand-surface-controls" style="display:${sceneAppearanceState.ligandStyle === 'surface' ? 'grid' : 'none'};">
                  <div class="kite-field">
                    <label for="ligand-surface-mode">Envelope</label>
                    <select id="ligand-surface-mode" class="kite-select-sm">
                      ${LIGAND_SURFACE_MODE_OPTIONS.map(
                        (m) =>
                          `<option value="${escapeHtml(m.id)}" ${m.id === sceneAppearanceState.ligandSurfaceMode ? 'selected' : ''}>${escapeHtml(m.label)}</option>`
                      ).join('')}
                    </select>
                  </div>
                  <div class="kite-field">
                    <label for="ligand-surface-colormode">Coloring</label>
                    <select id="ligand-surface-colormode" class="kite-select-sm">
                      ${LIGAND_SURFACE_COLOR_OPTIONS.map(
                        (c) =>
                          `<option value="${escapeHtml(c.id)}" ${c.id === sceneAppearanceState.ligandSurfaceColorMode ? 'selected' : ''}>${escapeHtml(c.label)}</option>`
                      ).join('')}
                    </select>
                  </div>
                  <div class="kite-field">
                    <label for="ligand-surface-opacity">Opacity (<span id="ligand-surface-opacity-val">${Math.round(Number(sceneAppearanceState.ligandSurfaceOpacity ?? 1.0) * 100)}%</span>)</label>
                    <input id="ligand-surface-opacity" class="kite-range" type="range" min="0.10" max="1.00" step="0.05" value="${Number(sceneAppearanceState.ligandSurfaceOpacity ?? 1.0).toFixed(2)}" />
                  </div>
                </div>
                <div class="kite-ligand-appear-row" id="analyze-ligand-appearance">
                  <div class="kite-field">
                    <label for="analyze-ligand-material">Texture</label>
                    <select id="analyze-ligand-material" class="kite-select-sm">
                      ${MATERIAL_TEXTURE_LIST.map(
                        (m) =>
                          `<option value="${escapeHtml(m.id)}" ${m.id === sceneAppearanceState.components.ligand.material ? 'selected' : ''}>${escapeHtml(m.label)}</option>`
                      ).join('')}
                    </select>
                  </div>
                  <div class="kite-field">
                    <label for="analyze-ligand-colormode">Coloring</label>
                    <select id="analyze-ligand-colormode" class="kite-select-sm">
                      <option value="cpk" ${sceneAppearanceState.components.ligand.colorMode === 'cpk' ? 'selected' : ''}>CPK</option>
                      <option value="uniform" ${sceneAppearanceState.components.ligand.colorMode === 'uniform' ? 'selected' : ''}>Uniform</option>
                    </select>
                  </div>
                  <div class="kite-field kite-color-field">
                    <label for="analyze-ligand-color">Color</label>
                    <input type="color" id="analyze-ligand-color" class="kite-color-swatch" value="${escapeHtml(sceneAppearanceState.components.ligand.color)}" title="Active ligand color" />
                  </div>
                </div>
                <div class="kite-crystal-appear-wrap" id="analyze-crystal-appearance" style="display:none;">
                  <span class="kite-mini-label" id="analyze-crystal-style-label">Crystal Reference</span>
                  <div class="kite-ligand-appear-row crystal">
                    <div class="kite-field">
                      <label for="analyze-crystal-style">Style</label>
                      <select id="analyze-crystal-style" class="kite-select-sm">
                        ${CRYSTAL_LIGAND_STYLE_OPTIONS.map(
                          (opt) =>
                            `<option value="${escapeHtml(opt.id)}" ${opt.id === sceneAppearanceState.crystalLigandStyle ? 'selected' : ''}>${escapeHtml(opt.label)}</option>`
                        ).join('')}
                      </select>
                    </div>
                    <div class="kite-field">
                      <label for="analyze-crystal-material">Texture</label>
                      <select id="analyze-crystal-material" class="kite-select-sm">
                        ${MATERIAL_TEXTURE_LIST.map(
                          (m) =>
                            `<option value="${escapeHtml(m.id)}" ${m.id === sceneAppearanceState.components.crystalLigand.material ? 'selected' : ''}>${escapeHtml(m.label)}</option>`
                        ).join('')}
                      </select>
                    </div>
                    <div class="kite-field">
                      <label for="analyze-crystal-colormode">Coloring</label>
                      <select id="analyze-crystal-colormode" class="kite-select-sm">
                        <option value="uniform" ${sceneAppearanceState.components.crystalLigand.colorMode === 'uniform' ? 'selected' : ''}>Uniform</option>
                        <option value="cpk" ${sceneAppearanceState.components.crystalLigand.colorMode === 'cpk' ? 'selected' : ''}>CPK</option>
                      </select>
                    </div>
                    <div class="kite-field kite-color-field">
                      <label for="analyze-crystal-color">Color</label>
                      <input type="color" id="analyze-crystal-color" class="kite-color-swatch" value="${escapeHtml(sceneAppearanceState.components.crystalLigand.color)}" title="Crystal reference ligand color" />
                    </div>
                  </div>
                </div>
              </div>
              <div class="kite-surface-row">
                <div class="kite-field">
                  <label for="surface-mode-select">Surface Model</label>
                  <select id="surface-mode-select" class="kite-select-sm">
                    ${SURFACE_MODE_OPTIONS.map(
                      (m) =>
                        `<option value="${escapeHtml(m.id)}" ${m.id === sceneAppearanceState.surfaceMode ? 'selected' : ''}>${escapeHtml(m.label)}</option>`
                    ).join('')}
                  </select>
                </div>
                    <div class="kite-field">
                      <label for="surface-quality-select">Resolution</label>
                      <select id="surface-quality-select" class="kite-select-sm">
                        ${SURFACE_QUALITY_OPTIONS.map(
                          (q) =>
                            `<option value="${escapeHtml(q.id)}" ${q.id === (sceneAppearanceState.surfaceQuality || 'high') ? 'selected' : ''}>${escapeHtml(q.label)}</option>`
                        ).join('')}
                      </select>
                    </div>
                    <div class="kite-field">
                      <label for="surface-probe-input">Probe (&Aring;)</label>
                      <input id="surface-probe-input" type="number" min="0.8" max="2.0" step="0.1" value="${sceneAppearanceState.surfaceProbeRadius.toFixed(1)}" />
                    </div>
                  </div>
                  <div class="kite-field" style="margin-top:6px;">
                    <label for="surface-colormode-select">Surface Coloring</label>
                    <select id="surface-colormode-select" class="kite-select-sm" aria-label="Molecular Surface Coloring">
                      ${SCENE_COMPONENT_META.surface.allowColorModes
                        .map(
                          (m) =>
                            `<option value="${escapeHtml(m)}" ${m === sceneAppearanceState.components.surface.colorMode ? 'selected' : ''}>${escapeHtml(COMPONENT_COLOR_MODE_LABELS[m] || m)}</option>`
                        )
                        .join('')}
                    </select>
                  </div>
                  <div class="kite-field kite-smooth-row">
                    <label for="surface-smooth-input">Smoothness (<span id="surface-smooth-val">${Number(sceneAppearanceState.surfaceSmoothness ?? 6)}</span>)</label>
                    <input id="surface-smooth-input" class="kite-range" type="range" min="0" max="10" step="1" value="${Number(sceneAppearanceState.surfaceSmoothness ?? 6)}" />
                  </div>
                  <div class="kite-sasa-readout" id="surface-sasa-readout"${desktopOnly}>Surface standby · SES (Connolly) 1.4 &Aring; · High (0.35 &Aring;) · Smooth 6</div>
                  <div class="kite-prep-grid" style="margin-top:8px;padding-top:8px;border-top:1px solid #e2e8f0;">
                    <div class="kite-field">
                      <label for="cartoon-quality-select">Cartoon Resolution</label>
                      <select id="cartoon-quality-select" class="kite-select-sm">
                        ${CARTOON_QUALITY_OPTIONS.map(
                          (q) =>
                            `<option value="${escapeHtml(q.id)}" ${q.id === (sceneAppearanceState.cartoonQuality || 'high') ? 'selected' : ''}>${escapeHtml(q.label)}</option>`
                        ).join('')}
                      </select>
                    </div>
                    <div class="kite-field">
                      <label for="cartoon-smooth-input">Cartoon Smooth (<span id="cartoon-smooth-val">${Number(sceneAppearanceState.cartoonSmoothness ?? 5)}</span>)</label>
                      <input id="cartoon-smooth-input" class="kite-range" type="range" min="0" max="10" step="1" value="${Number(sceneAppearanceState.cartoonSmoothness ?? 5)}" />
                    </div>
                  </div>
                  ${isWebEdition ? '<p class="kite-hint">Mol* surface preview. Rust EDT surfaces and quantitative SASA are desktop only.</p>' : ''}
            </section>

            ${renderResidueSelectionCardHtml({ escapeHtml })}

            <section class="kite-card" id="residue-labels-card" data-analyze-group="view">
              <div class="kite-card-header">
                <span class="kite-card-title">Residue Labels</span>
                <span class="kite-badge" id="res-labels-badge">Off</span>
              </div>
              <div class="kite-chip-row compact">
                <button class="kite-chip sm active" id="btn-rlabel-off" data-rlabel-scope="off" type="button">Off</button>
                <button class="kite-chip sm" id="btn-rlabel-interacting" data-rlabel-scope="interacting" type="button">Contacts</button>
                <button class="kite-chip sm" id="btn-rlabel-pocket" data-rlabel-scope="pocket" type="button">Pocket 5&Aring;</button>
                <button class="kite-chip sm" id="btn-rlabel-pinned" data-rlabel-scope="pinned" type="button">Pinned</button>
              </div>
              <div class="kite-label-grid">
                <div class="kite-field">
                  <label for="res-label-format">Format</label>
                  <select id="res-label-format" class="kite-select-sm">
                    ${RESIDUE_LABEL_FORMATS.map(
                      (f) =>
                        `<option value="${escapeHtml(f.id)}" ${f.id === DEFAULT_RESIDUE_LABEL_CONFIG.format ? 'selected' : ''}>${escapeHtml(f.label)}</option>`
                    ).join('')}
                  </select>
                </div>
                <div class="kite-field">
                  <label for="res-label-style">Style</label>
                  <select id="res-label-style" class="kite-select-sm">
                    <option value="halo" selected>Halo Text</option>
                    <option value="pill">Badge Pill</option>
                  </select>
                </div>
                <div class="kite-field">
                  <label for="res-label-size">Size</label>
                  <input id="res-label-size" type="number" min="9" max="20" value="12" />
                </div>
              </div>
              <div class="kite-custom-tpl-wrap" id="res-label-custom-wrap" style="display:none">
                <div class="kite-field">
                  <label for="res-label-custom-template">Template ({Res}, {RES}, {1}, {num}, {chain})</label>
                  <input id="res-label-custom-template" class="kite-text-input mono" type="text" value="{Res}{num}" placeholder="{Res}{num}" />
                </div>
              </div>
              <div class="kite-check-row" style="margin-top:6px;align-items:center;justify-content:space-between;">
                <label class="kite-check-label">
                  <input id="res-label-studio-sync" type="checkbox" checked />
                  <span>Show in Studio &amp; PNG</span>
                </label>
                <div class="kite-label-pin-btns">
                  <button id="btn-rlabel-pin-selected" class="kite-btn sm soft" type="button">Pin Selected</button>
                  <button id="btn-rlabel-clear-pinned" class="kite-btn sm" type="button">Clear Pins</button>
                </div>
              </div>
            </section>

            ${renderViewOpticsCardHtml({ prefix: 'analyze', escapeHtml, initialOptics: sceneAppearanceState.viewOptics })}

            <section class="kite-card" data-analyze-group="view">
              <div class="kite-card-header">
                <span class="kite-card-title">Geometry Measurements</span>
                <div style="display:flex;align-items:center;gap:4px;">
                  <span class="kite-badge" id="measurements-count-badge">0</span>
                  <button class="kite-chip xs" id="btn-measure-export-csv" type="button" title="Copy measurement table as CSV for publication tables" disabled>Copy CSV</button>
                </div>
              </div>
              <div class="kite-chip-row">
                <button class="kite-chip active" id="btn-measure-off" data-measure-mode="off" type="button">Inspect</button>
                <button class="kite-chip" id="btn-measure-dist" data-measure-mode="distance" type="button">Distance 2pt</button>
                <button class="kite-chip" id="btn-measure-angle" data-measure-mode="angle" type="button">Angle 3pt</button>
                <button class="kite-chip" id="btn-measure-dihedral" data-measure-mode="dihedral" type="button">Dihedral 4pt</button>
                <button class="kite-btn sm" id="btn-measure-clear" type="button">Clear</button>
              </div>
              <div class="kite-measure-banner" id="measure-pending-banner">Inspect mode · Select Distance 2pt, Angle 3pt, or Dihedral 4pt to pick atoms in 3D or below.</div>
              <div class="kite-measure-manual" id="measure-manual-row">
                <select id="measure-atom-a" class="kite-select-sm" aria-label="Atom A"></select>
                <select id="measure-atom-b" class="kite-select-sm" aria-label="Atom B"></select>
                <select id="measure-atom-c" class="kite-select-sm" aria-label="Atom C" disabled style="display:none"></select>
                <select id="measure-atom-d" class="kite-select-sm" aria-label="Atom D" disabled style="display:none"></select>
                <button id="btn-measure-add" class="kite-btn soft sm" type="button" disabled>Measure</button>
              </div>
              <div class="kite-table-wrap">
                <table class="kite-table" id="measurements-table">
                  <thead>
                    <tr>
                      <th>Type</th>
                      <th>Atoms</th>
                      <th class="num">Value</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody id="measurements-tbody">
                    <tr><td colspan="4" class="kite-empty-row">No geometry measurements yet. Pick atoms in 3D or select below.</td></tr>
                  </tbody>
                </table>
              </div>
            </section>

            ${isWebEdition ? '<p class="kite-hint" data-analyze-group="validate">Structural superposition is desktop only.</p>' : ''}
            <section class="kite-card" id="superpose-card" data-analyze-group="validate"${desktopOnly}>
              <div class="kite-card-header">
                <span class="kite-card-title">Structural Alignment (Superpose)</span>
                <span class="kite-badge" id="superpose-badge">Idle</span>
              </div>
              <div class="kite-superpose-ref-row">
                <span class="kite-kv-k">Ref</span>
                <span class="kite-badge accent" id="superpose-ref-label">${escapeHtml(activeReferenceComplexId)}</span>
                <div class="kite-superpose-mobile-wrap">
                  <select id="superpose-mobile-select" class="kite-select-sm" aria-label="Mobile Complex">
                    ${complexInventoryState
                      .map(
                        (c) =>
                          `<option value="${escapeHtml(c.id)}" ${c.id === defaultMobileComplex ? 'selected' : ''}>${escapeHtml(c.title || c.id)}</option>`
                      )
                      .join('')}
                  </select>
                  <button id="btn-superpose-upload-mobile" class="kite-btn sm" type="button" title="Upload mobile .pdb or .cif">+ PDB/CIF</button>
                  <input id="superpose-mobile-file-input" type="file" accept=".pdb,.ent,.cif,.mmcif" style="display:none" />
                </div>
              </div>
              <div class="kite-prep-grid">
                <div class="kite-field">
                  <label for="superpose-mode-select">Mode</label>
                  <select id="superpose-mode-select" class="kite-select-sm">
                    <option value="ca_sequence" selected>C&#945; Sequence (BLOSUM62)</option>
                    <option value="backbone">Backbone (N, CA, C, O)</option>
                    <option value="pocket_5a">Binding Pocket (5 &Aring;)</option>
                  </select>
                </div>
                <div class="kite-field">
                  <label for="superpose-prune-cutoff">Prune (&Aring;)</label>
                  <input id="superpose-prune-cutoff" type="number" min="0.5" max="20" step="0.5" value="2.0" />
                </div>
                <div class="kite-field">
                  <label for="superpose-ref-chain">Ref Chain</label>
                  <input id="superpose-ref-chain" class="kite-text-input" type="text" maxlength="8" placeholder="Auto" />
                </div>
                <div class="kite-field">
                  <label for="superpose-mob-chain">Mob Chain</label>
                  <input id="superpose-mob-chain" class="kite-text-input" type="text" maxlength="8" placeholder="Auto" />
                </div>
              </div>
              <div class="kite-check-row" style="margin-top:6px;">
                <label class="kite-check-label">
                  <input id="superpose-prune-check" type="checkbox" checked />
                  <span>Iterative ChimeraX Outlier Pruning</span>
                </label>
              </div>
              <div class="kite-action-row" style="margin-top:6px;">
                <button id="btn-superpose-run" class="kite-btn primary sm" type="button">Align &amp; Overlay</button>
                <button id="btn-superpose-clear" class="kite-btn sm" type="button" disabled>Clear Overlay</button>
                <button id="btn-superpose-export-pdb" class="kite-btn sm" type="button" disabled>Export .pdb</button>
              </div>
              <div class="kite-superpose-overlay-row" id="superpose-overlay-controls" style="display:none">
                <label class="kite-check-label">
                  <input id="superpose-overlay-visible" type="checkbox" checked />
                  <span>Overlay</span>
                </label>
                <input id="superpose-overlay-color" class="kite-color-swatch" type="color" value="#d97706" title="Aligned Mobile Color" />
                <input id="superpose-overlay-opacity" class="kite-range" type="range" min="0.2" max="1" step="0.05" value="0.88" aria-label="Overlay Opacity" />
                <span class="kite-mono-meta" id="superpose-overlay-opacity-val">0.88</span>
              </div>
              <div class="kite-superpose-metrics" id="superpose-metrics" style="display:none"></div>
              <div class="kite-hint" id="superpose-status" style="margin-top:6px;">Select a mobile structure and click Align &amp; Overlay to inspect 3D fit.</div>
              <div id="superpose-pairs-wrap" style="display:none">
                <div class="kite-superpose-pairs-head">
                  <span class="kite-section-label">Residue C&#945; Deviations</span>
                  <button id="superpose-sort-dev" class="kite-chip sm active" type="button">Highest &Delta;</button>
                </div>
                <div class="kite-table-wrap">
                  <table class="kite-table" id="superpose-pairs-table">
                    <thead>
                      <tr>
                        <th>Ref</th>
                        <th>Mob</th>
                        <th class="num">&Delta; (&Aring;)</th>
                        <th>Fit</th>
                      </tr>
                    </thead>
                    <tbody id="superpose-pairs-tbody"></tbody>
                  </table>
                </div>
              </div>
            </section>

            ${isWebEdition ? '' : renderMutationLabCardHtml()}
            ${isWebEdition ? '' : renderPocketHunterCardHtml()}
            ${isWebEdition ? '' : renderMedchemLabCardHtml()}
            ${isWebEdition ? '' : renderPharmacophoreCardHtml()}
            ${isWebEdition ? '' : renderDensityStudioCardHtml()}
            ${isWebEdition ? '' : renderHydrositeCardHtml()}
            ${isWebEdition ? '' : renderTrustShieldCardHtml()}

            <section class="kite-card" data-analyze-group="contacts">
              <div class="kite-card-header">
                <span class="kite-card-title" title="KITE geometric criteria: H-Bond 2.2–3.6 Å (D–H···A ≥ 100° or R–D···A ≥ 85° cone); Salt Bridge ≤ 5.5 Å (Asp/Glu vs Lys/Arg; His treated neutral by default at pH 7.4); Hydrophobic apolar C–C ≤ 4.0 Å; π-Stack ≤ 5.5 Å (offset ≤ 2.0 Å); Halogen C–X···A ≤ 4.0 Å (≥ 135°); Metal ≤ 2.8 Å (Zn/Mg/Fe/Cu/Ca/Mn/Co/Ni/Cd).">Rust Interactions Table</span>
                <span class="kite-badge ok" id="interactions-count-badge">0 contacts</span>
              </div>
              <div class="kite-muted" style="font-size:10px;line-height:1.35;margin-bottom:6px">
                H-Bond: 2.2–3.6 Å (≥100° D–H···A / ≥85° R–D···A) · Salt: 1.5–5.5 Å (Lys/Arg vs Asp/Glu; His neutral at pH 7.4) · Metal: ≤2.8 Å (Zn/Mg/Fe/Cu/Ca/Mn/Co/Ni/Cd).
              </div>
              <details id="interactions-rules-details" class="kite-details" style="margin:0 0 6px 0;">
                <summary>Rules &amp; exceptions</summary>
                <ul style="margin:4px 0 0 14px;padding:0;font-size:10px;line-height:1.4;color:#334155">
                  <li><strong>Hydrogen Bonds (2.2–3.6 &Aring;):</strong> Protein N/O (or Cys SG) paired with ligand N/O. Uses <strong>D–H&middot;&middot;&middot;A &ge; 100&deg;</strong> when explicit H atoms are present or when virtual H positions are constructed for degree-2/3 donors; uses the fallback cone <strong>R–D&middot;&middot;&middot;A &ge; 85&deg;</strong> for rotatable single-neighbor donors without explicit H. Donors with 0 heavy neighbors skip the directional angle check.</li>
                  <li><strong>H-Bond metal exclusions:</strong> Atom pairs co-coordinating the same metal ion (shared-metal coordination sphere) and metal-bound His ND1/NE2 atoms are excluded from H-bonds.</li>
                  <li><strong>Salt Bridges (1.5–5.5 &Aring; between charge-group centroids):</strong> Protein anionic Asp/Glu carboxylates (OD1/OD2, OE1/OE2) and cationic Lys NZ / Arg NH1, NH2, NE paired against opposite ligand charged groups. <strong>His is assumed neutral by default at pH 7.4</strong> (histidine protonation is not measured from coordinates; tools such as PLIP treat protonatable His as positively charged).</li>
                  <li><strong>Metal Coordination (&le; 2.8 &Aring;):</strong> Supported catalytic/structural ions: ZN, MG, FE, CU, CA, MN, CO, NI, CD (unsupported heavy metals raise a preparation warning).</li>
                  <li><strong>Other contacts:</strong> Hydrophobic apolar C–C &le; 4.0 &Aring; (excluding &pi;-stacked ring pairs); &pi;-Stacking &le; 5.5 &Aring; (plane offset &le; 2.0 &Aring;, angle &le; 30&deg; parallel or &ge; 60&deg; T-shaped); Halogen C–X&middot;&middot;&middot;A &le; 4.0 &Aring; (&ge; 135&deg;).</li>
                </ul>
              </details>
              <div class="kite-chip-row" id="interaction-filter-row">
                <button class="kite-chip active" data-ifilter="ALL" type="button">All</button>
                <button class="kite-chip" data-ifilter="HydrogenBond" type="button">H-Bond</button>
                <button class="kite-chip" data-ifilter="HalogenBond" type="button">Halogen</button>
                <button class="kite-chip" data-ifilter="Hydrophobic" type="button">Hydroph.</button>
                <button class="kite-chip" data-ifilter="SaltBridge" type="button">Salt</button>
                <button class="kite-chip" data-ifilter="PiStacking" type="button">&pi;-Stack</button>
                <button class="kite-chip" data-ifilter="MetalCoordination" type="button">Metal</button>
              </div>
              <div class="kite-table-wrap tall">
                <table class="kite-table" id="interactions-table">
                  <thead>
                    <tr>
                      <th>Type</th>
                      <th>Residue</th>
                      <th>Atoms</th>
                      <th class="num">Dist (&Aring;)</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody id="interactions-tbody">
                    <tr><td colspan="5" class="kite-empty-row">Loading deterministic Rust contacts...</td></tr>
                  </tbody>
                </table>
              </div>
              <p class="kite-hint">Click any row to focus in 3D · Use pin or ruler icons to add publication labels &amp; 3D dashed distances.</p>
            </section>

            <section class="kite-card" id="diagram-2d-card" data-analyze-group="contacts">
              <div class="kite-card-header">
                <span class="kite-card-title">2D Pocket Interaction Diagram</span>
                <span class="kite-badge" id="diagram-2d-badge">Standby</span>
              </div>
              <div class="kite-d2-theme-row" id="diagram-2d-themes" role="group" aria-label="2D Pastel Themes">
                ${DIAGRAM_2D_THEME_LIST.map(
                  (t) =>
                    `<button type="button" class="kite-chip kite-d2-theme-btn ${t.id === diagram2dThemeId ? 'active' : ''}" data-d2-theme="${escapeHtml(t.id)}" title="${escapeHtml(t.subtitle)}">${escapeHtml(t.label)}</button>`
                ).join('')}
              </div>
              <div class="kite-d2-toolbar">
                <div class="kite-d2-seg-group" id="diagram-2d-dist-mode" role="group" aria-label="Distance Mode">
                  <button type="button" class="kite-chip sm kite-d2-dist-btn" data-d2-dist="off">Off</button>
                  <button type="button" class="kite-chip sm kite-d2-dist-btn active" data-d2-dist="polar">Polar</button>
                  <button type="button" class="kite-chip sm kite-d2-dist-btn" data-d2-dist="all">All</button>
                </div>
                <details class="kite-d2-layers-menu" id="diagram-2d-layers-menu">
                  <summary class="kite-btn sm">Layers ▾</summary>
                  <div class="kite-d2-layers-panel">
                    <label class="kite-d2-check">
                      <input id="diagram-2d-layer-ribbon" type="checkbox" checked />
                      <span>Backbone ribbon</span>
                    </label>
                    <label class="kite-d2-check">
                      <input id="diagram-2d-layer-links" type="checkbox" />
                      <span>Pocket links</span>
                    </label>
                    <label class="kite-d2-check">
                      <input id="diagram-2d-layer-solvent" type="checkbox" />
                      <span>Solvent halo</span>
                    </label>
                  </div>
                </details>
                <div class="kite-d2-actions">
                  <button id="btn-diagram-2d-print85" class="kite-btn sm" type="button" aria-pressed="false" title="85 mm single-column publication preview">85 mm</button>
                  <button id="btn-diagram-2d-expand" class="kite-btn sm" type="button" aria-expanded="false">Expand 2D</button>
                  <button id="btn-diagram-2d-svg" class="kite-btn sm" type="button">.svg</button>
                  <button id="btn-diagram-2d-png" class="kite-btn sm" type="button">.png</button>
                </div>
              </div>
              <div class="kite-d2-status" id="diagram-2d-status">Click a residue or contact edge to focus in 3D and pin distances.</div>
              <div class="kite-d2-stage" id="diagram-2d-host"></div>
            </section>

            ${renderPoseComparisonCardHtml()}
          </div>

          <!-- TAB 3: STUDIO RENDER (WebGPU Path Tracer + OIDN) -->
          <div class="kite-tab-panel" data-panel="studio" id="panel-studio">
            ${renderStudioModeSwitcherHtml({ escapeHtml, initialMode: sceneAppearanceState.studioMode })}
            ${renderStudioModeCardsHtml({ escapeHtml, initialAppearance: sceneAppearanceState })}

            <section class="kite-card" id="studio-style-presets-card">
              <div class="kite-card-header">
                <span class="kite-card-title" id="studio-presets-card-title">Scientific Figure Presets</span>
                <span class="kite-badge accent" id="preset-badge">${escapeHtml(initialPreset)}</span>
              </div>
              <div class="kite-preset-list" id="inspector-presets">
                ${presets
                  .map(
                    (p) =>
                      `<button class="kite-preset-item ${p.id === initialPreset ? 'active' : ''}" data-preset="${escapeHtml(p.id)}" data-preset-orig-label="${escapeHtml(p.label)}">${escapeHtml(p.id === 'active-scene' ? 'Active Scene' : p.label)}</button>`
                  )
                  .join('')}
                ${SCIENTIFIC_PUBLICATION_PRESETS.filter((p) => p.id !== 'active-scene')
                  .map(
                    (p) =>
                      `<button class="kite-preset-item ${p.id === initialPreset ? 'active' : ''}" data-preset="${escapeHtml(p.id)}" data-preset-orig-label="${escapeHtml(p.label)}" title="${escapeHtml(p.summary)}">${escapeHtml(p.label)}</button>`
                  )
                  .join('')}
              </div>
              <div class="kite-check-row" style="margin-top:8px;">
                <label class="kite-check-label">
                  <input id="studio-preset-apply-vis" type="checkbox" />
                  <span>Override component visibility</span>
                </label>
              </div>
            </section>

            <section class="kite-card highlight" id="card-studio-scene-sync">
              <div class="kite-card-header">
                <span class="kite-card-title">Active Scene &amp; Camera Sync</span>
                <span class="kite-badge" id="studio-sync-badge">Default View</span>
              </div>
              <div class="kite-action-row">
                <button id="btn-sync-from-molstar" class="kite-btn soft" type="button">Sync Camera &amp; Active Scene</button>
                <button id="btn-level-studio-camera" class="kite-btn sm" type="button" title="Align camera horizon upright without moving target or distance">Level</button>
              </div>
              <div class="kite-action-row" style="margin-top:4px;">
                <button id="btn-studio-full-view" class="kite-btn sm" type="button" title="Frame entire protein cleanly with margin">Full View</button>
                <button id="btn-studio-pocket-view" class="kite-btn sm" type="button" title="Focus Studio camera onto ligand binding pocket">Pocket View</button>
                <button id="btn-studio-reveal-pocket" class="kite-btn soft sm" type="button" title="Automatically find an unobstructed open-pocket view of the ligand (AR-03)">Reveal Pocket</button>
                <button id="btn-studio-restore-cam" class="kite-btn sm" type="button" style="display:none" title="Restore camera angle from before Reveal Pocket">Restore View</button>
              </div>
              <div id="studio-reveal-notice" class="kite-art-notice warn" style="display:none;margin-top:6px;">
                <span id="studio-reveal-notice-text" style="flex:1;min-width:0;"></span>
                <button id="btn-studio-reveal-expose-ligand" class="kite-chip xs active" type="button">Expose ligand (carve cavity)</button>
                <button id="btn-studio-reveal-dismiss" class="kite-chip xs" type="button" title="Dismiss notice">×</button>
              </div>
              <div class="kite-prep-grid" style="margin-top:6px;">
                <div class="kite-field">
                  <label for="studio-bg-select">Background</label>
                  <div style="display:flex;gap:4px;align-items:center;">
                    <select id="studio-bg-select" class="kite-select-sm" style="flex:1;">
                      ${STUDIO_BACKGROUND_OPTIONS.map(
                        (b) =>
                          `<option value="${escapeHtml(b.id)}" ${b.id === sceneAppearanceState.background ? 'selected' : ''}>${escapeHtml(b.label)}</option>`
                      ).join('')}
                      <option value="custom" ${sceneAppearanceState.background === 'custom' ? 'selected' : ''}>Custom Artistic Color</option>
                    </select>
                    <input id="studio-bg-custom-color" class="kite-color-swatch" type="color" value="${escapeHtml(sceneAppearanceState.backgroundHex || '#0b1a36')}" title="Custom Background Color" style="display:none;flex-shrink:0;" />
                  </div>
                </div>
                <div class="kite-field">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
                    <label for="studio-lighting-select" style="margin:0;">Lighting</label>
                    <button id="btn-toggle-light-rig" type="button" class="kite-chip xs" title="Open or close interactive 3-Point Light Dome controls" aria-expanded="false">☀ 3-Point Dome</button>
                  </div>
                  <select id="studio-lighting-select" class="kite-select-sm">
                    ${STUDIO_LIGHTING_OPTIONS.map(
                      (l) =>
                        `<option value="${escapeHtml(l.id)}" ${l.id === sceneAppearanceState.lighting ? 'selected' : ''}>${escapeHtml(l.label)}</option>`
                    ).join('')}
                  </select>
                </div>
              </div>
              <div class="kite-prep-grid" style="margin-top:6px;">
                <div class="kite-field">
                  <label for="studio-ao-slider">Ambient Occlusion (<span id="studio-ao-val">${Math.round((sceneAppearanceState.ambientOcclusion ?? 0.62) * 100)}%</span>)</label>
                  <input id="studio-ao-slider" type="range" min="0" max="1" step="0.05" value="${(sceneAppearanceState.ambientOcclusion ?? 0.62).toFixed(2)}" />
                </div>
                <div class="kite-field" style="gap:4px;">
                  <label class="kite-check-label" style="margin-top:2px;">
                    <input id="studio-cast-shadows" type="checkbox" ${sceneAppearanceState.castShadows !== false ? 'checked' : ''} />
                    <span>Cast Shadows</span>
                  </label>
                  <label for="studio-shadow-strength" style="font-size:11px;color:#475569;">Shadow Strength (<span id="studio-shadow-strength-val">${Math.round((sceneAppearanceState.shadowStrength ?? 0.50) * 100)}%</span>)</label>
                  <input id="studio-shadow-strength" class="kite-range" type="range" min="0" max="1" step="0.05" value="${(sceneAppearanceState.shadowStrength ?? 0.50).toFixed(2)}" ${sceneAppearanceState.castShadows === false ? 'disabled' : ''} />
                </div>
              </div>
              <div class="kite-check-row" style="margin-top:4px;">
                <label class="kite-check-label">
                  <input id="studio-include-labels" type="checkbox" checked />
                  <span>Include Residue &amp; Measurement Labels</span>
                </label>
              </div>
              <div class="kite-studio-annot-bar" id="studio-annotations-quick">
                <div class="kite-studio-annot-head">
                  <div class="kite-chip-row compact" style="margin:0;">
                    <button class="kite-chip xs active" data-studio-rlabel-scope="off" type="button">Off</button>
                    <button class="kite-chip xs" data-studio-rlabel-scope="interacting" type="button">Contacts</button>
                    <button class="kite-chip xs" data-studio-rlabel-scope="pocket" type="button">Pocket</button>
                    <button class="kite-chip xs" data-studio-rlabel-scope="pinned" type="button">Pinned</button>
                  </div>
                  <span class="kite-badge" id="studio-annot-summary">0 labels</span>
                </div>
                <div class="kite-studio-annot-grid">
                  <div class="kite-field">
                    <label for="studio-rlabel-style">Label Style</label>
                    <select id="studio-rlabel-style" class="kite-select-sm">
                      <option value="halo" selected>Halo Text</option>
                      <option value="pill">Badge Pill</option>
                    </select>
                  </div>
                  <div class="kite-field">
                    <label for="studio-rlabel-size">Size</label>
                    <input id="studio-rlabel-size" type="number" min="9" max="20" value="12" />
                  </div>
                  <button id="btn-studio-reset-label-offsets" class="kite-btn sm" type="button" title="Reset all manually dragged label positions" disabled>Reset Drag</button>
                </div>
                <p class="kite-studio-annot-tip">Drag any label or measurement badge on canvas to reposition · Double-click to reset.</p>
              </div>
              ${renderManualLightRigHtml({ escapeHtml, initialAppearance: sceneAppearanceState })}
              <div id="studio-browser-handoff-box" style="display:none;margin-top:8px;padding-top:8px;border-top:1px solid #d6dde8;">
                <div style="font-size:11px;color:#475569;margin-bottom:6px;line-height:1.35;">
                  WebGPU Path Tracer + Intel OIDN requires Chromium/Edge on Linux. Launch full GPU raytracing using this shared local session:
                </div>
                <div class="kite-action-row">
                  <button id="btn-open-browser-studio" class="kite-btn primary sm" type="button">Open WebGPU Studio in Browser &#8599;</button>
                </div>
                <div id="studio-browser-url-row" style="display:none;margin-top:6px;">
                  <div style="display:flex;gap:4px;align-items:center;">
                    <input id="studio-browser-url-input" class="kite-text-input mono" type="text" readonly aria-label="Local WebGPU Studio URL" style="font-size:10px;padding:3px 6px;" />
                    <button id="btn-copy-browser-url" class="kite-chip sm" type="button">Copy</button>
                  </div>
                  <div id="studio-browser-status" style="font-size:11px;color:#0f766e;margin-top:4px;"></div>
                </div>
              </div>
            </section>

            <section class="kite-card" id="component-materials-card">
              <div class="kite-card-header">
                <span class="kite-card-title" id="comp-mat-card-title">Representation &amp; Coloring</span>
                <div style="display:flex;align-items:center;gap:6px;">
                  <span class="kite-badge accent" id="comp-mat-badge">${SCENE_COMPONENT_IDS.length} layers</span>
                  <button id="btn-comp-mat-lab-toggle" class="kite-chip xs" type="button" style="display:none" aria-expanded="false">Expand Lab</button>
                </div>
              </div>
              <div id="comp-mat-card-body">
              <div class="kite-comp-list" id="comp-mat-list">
                ${SCENE_COMPONENT_IDS.map((cid) => {
                  const meta = SCENE_COMPONENT_META[cid];
                  const c = sceneAppearanceState.components[cid];
                  const hasMultiColorModes = Array.isArray(meta.allowColorModes) && meta.allowColorModes.length > 1;
                  return `
                    <div class="kite-comp-row" data-comp-row="${cid}">
                      <div class="kite-comp-row-top">
                        <label class="kite-comp-vis-wrap" title="Toggle ${escapeHtml(meta.label)}">
                          <input type="checkbox" data-comp-vis="${cid}" ${c.visible ? 'checked' : ''} />
                          <span class="kite-comp-name">${escapeHtml(meta.label)}</span>
                        </label>
                        <div class="kite-comp-row-right">
                          <input type="color" class="kite-color-swatch" data-comp-color="${cid}" value="${escapeHtml(c.color)}" title="${escapeHtml(meta.label)} color" />
                          <button type="button" class="kite-chip sm ${cid === activeTuneComponent ? 'active' : ''}" data-comp-tune="${cid}">Tune</button>
                        </div>
                      </div>
                      <div class="kite-comp-row-controls${hasMultiColorModes ? ' has-color-mode' : ''}">
                        <select class="kite-select-sm kite-comp-mat" data-comp-mat="${cid}" aria-label="${escapeHtml(meta.label)} texture" title="${escapeHtml(meta.label)} material finish">
                          ${MATERIAL_TEXTURE_LIST.map(
                            (m) =>
                              `<option value="${escapeHtml(m.id)}" ${m.id === c.material ? 'selected' : ''}>${escapeHtml(m.label)}</option>`
                          ).join('')}
                        </select>
                        ${hasMultiColorModes ? `
                        <select class="kite-select-sm kite-comp-colormode" data-comp-colormode="${cid}" aria-label="${escapeHtml(meta.label)} coloring" title="${escapeHtml(meta.label)} color scheme (e.g. Electrostatic, Hydrophobic/Hydrophilic, SASA, Chain)">
                          ${meta.allowColorModes
                            .map(
                              (m) =>
                                `<option value="${escapeHtml(m)}" ${m === c.colorMode ? 'selected' : ''}>${escapeHtml(COMPONENT_COLOR_MODE_LABELS[m] || m)}</option>`
                            )
                            .join('')}
                        </select>
                        ` : ''}
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>
              <div class="kite-tune-panel" id="comp-tune-panel" data-tune-open="0">
                <div class="kite-tune-panel-head">
                  <div class="kite-section-label" id="comp-tune-title" style="margin:0;">Pocket Residues · Satin Studio</div>
                  <button type="button" class="kite-chip xs" id="btn-comp-tune-close" title="Hide material fine-tuning sliders">Done &times;</button>
                </div>
                <div class="kite-tune-subpresets" id="comp-tune-subpresets" style="margin:6px 0 10px 0;padding:8px;border:1px solid #d6dde8;border-radius:8px;background:#f8fafc;">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:6px;">
                    <span class="kite-section-label" id="comp-tune-subpreset-title" style="margin:0;">Real-World Finishes</span>
                    <label class="kite-check-label" style="font-size:11px;gap:4px;" title="Also apply this real-world finish's characteristic tint color">
                      <input id="comp-tune-apply-color" type="checkbox" checked />
                      <span>Apply tint</span>
                    </label>
                  </div>
                  <div class="kite-field" style="margin-bottom:6px;">
                    <select id="comp-tune-subpreset-select" class="kite-select-sm" aria-label="Material Sub-Preset"></select>
                  </div>
                  <div class="kite-chip-row compact" id="comp-tune-subpreset-chips" style="flex-wrap:wrap;gap:4px;"></div>
                </div>
                <div class="kite-tune-grid">
                  <div class="kite-field span-2">
                    <label for="comp-tune-colormode">Color Mode</label>
                    <select id="comp-tune-colormode" class="kite-select-sm">
                      <option value="cpk" selected>CPK Elements</option>
                      <option value="uniform">Uniform Color</option>
                    </select>
                  </div>
                  <div class="kite-field">
                    <label for="comp-tune-roughness">Roughness (<span id="comp-tune-roughness-val">0.34</span>)</label>
                    <input id="comp-tune-roughness" class="kite-range" type="range" min="0" max="1" step="0.02" value="0.34" />
                  </div>
                  <div class="kite-field" id="comp-tune-metalness-field">
                    <label for="comp-tune-metalness">Metalness (<span id="comp-tune-metalness-val">0.04</span>)</label>
                    <input id="comp-tune-metalness" class="kite-range" type="range" min="0" max="1" step="0.02" value="0.04" />
                  </div>
                  <div class="kite-field">
                    <label for="comp-tune-opacity">Opacity (<span id="comp-tune-opacity-val">1.00</span>)</label>
                    <input id="comp-tune-opacity" class="kite-range" type="range" min="0.05" max="1" step="0.05" value="1.00" />
                  </div>
                  <div class="kite-field" id="comp-tune-scale-field">
                    <label for="comp-tune-scale">Tex Scale (<span id="comp-tune-scale-val">1.5</span>)</label>
                    <input id="comp-tune-scale" class="kite-range" type="range" min="0.25" max="8" step="0.25" value="1.5" />
                  </div>
                  <div class="kite-field span-2" id="comp-tune-ior-field" style="display:none">
                    <label for="comp-tune-ior">IOR · Refractive Index (<span id="comp-tune-ior-val">1.24 · Lab Glass</span>)</label>
                    <input id="comp-tune-ior" class="kite-range" type="range" min="1.00" max="2.40" step="0.02" value="1.24" />
                  </div>
                </div>
                <div class="kite-tune-surface-geom" id="comp-tune-glass-optics" style="display:none">
                  <div class="kite-section-label">Glass Optics &amp; Fresnel Falloff</div>
                  <div class="kite-tune-grid">
                    <div class="kite-field">
                      <label for="comp-tune-fresnel">Fresnel Falloff (<span id="comp-tune-fresnel-val">72%</span>)</label>
                      <input id="comp-tune-fresnel" class="kite-range" type="range" min="0" max="1" step="0.02" value="0.72" />
                    </div>
                    <div class="kite-field">
                      <label for="comp-tune-transmission">Transmission (<span id="comp-tune-transmission-val">94%</span>)</label>
                      <input id="comp-tune-transmission" class="kite-range" type="range" min="0" max="1" step="0.02" value="0.94" />
                    </div>
                    <div class="kite-field">
                      <label for="comp-tune-thickness">Volume (<span id="comp-tune-thickness-val">Thin-Wall</span>)</label>
                      <input id="comp-tune-thickness" class="kite-range" type="range" min="0" max="6" step="0.2" value="0.0" />
                    </div>
                    <div class="kite-field">
                      <label for="comp-tune-dispersion">Prism Dispersion (<span id="comp-tune-dispersion-val">0.00</span>)</label>
                      <input id="comp-tune-dispersion" class="kite-range" type="range" min="0" max="3" step="0.05" value="0.00" />
                    </div>
                  </div>
                </div>
                <div class="kite-tune-surface-geom" id="comp-tune-cartoon-geom" style="display:none">
                  <div class="kite-section-label">Cartoon Geometry &amp; Smoothness</div>
                  <div class="kite-prep-grid">
                    <div class="kite-field">
                      <label for="studio-cartoon-quality">Resolution</label>
                      <select id="studio-cartoon-quality" class="kite-select-sm">
                        ${CARTOON_QUALITY_OPTIONS.map(
                          (q) =>
                            `<option value="${escapeHtml(q.id)}" ${q.id === (sceneAppearanceState.cartoonQuality || 'high') ? 'selected' : ''}>${escapeHtml(q.label)}</option>`
                        ).join('')}
                      </select>
                    </div>
                    <div class="kite-field">
                      <label for="studio-cartoon-smooth">Smoothness (<span id="studio-cartoon-smooth-val">${Number(sceneAppearanceState.cartoonSmoothness ?? 5)}</span>)</label>
                      <input id="studio-cartoon-smooth" class="kite-range" type="range" min="0" max="10" step="1" value="${Number(sceneAppearanceState.cartoonSmoothness ?? 5)}" />
                    </div>
                  </div>
                  <div class="kite-sasa-readout" id="studio-cartoon-readout">Ribbon · High (Smooth) · 8&times;20 segs · Smooth 5</div>
                </div>
                <div class="kite-tune-surface-geom" id="comp-tune-surface-geom" style="display:none">
                  <div class="kite-section-label">Surface Geometry &amp; Smoothness</div>
                  <div class="kite-surface-row">
                    <div class="kite-field">
                      <label for="studio-surface-mode">Surface Model</label>
                      <select id="studio-surface-mode" class="kite-select-sm">
                        ${SURFACE_MODE_OPTIONS.map(
                          (m) =>
                            `<option value="${escapeHtml(m.id)}" ${m.id === sceneAppearanceState.surfaceMode ? 'selected' : ''}>${escapeHtml(m.label)}</option>`
                        ).join('')}
                      </select>
                    </div>
                    <div class="kite-field">
                      <label for="studio-surface-quality">Resolution</label>
                      <select id="studio-surface-quality" class="kite-select-sm">
                        ${SURFACE_QUALITY_OPTIONS.map(
                          (q) =>
                            `<option value="${escapeHtml(q.id)}" ${q.id === (sceneAppearanceState.surfaceQuality || 'high') ? 'selected' : ''}>${escapeHtml(q.label)}</option>`
                        ).join('')}
                      </select>
                    </div>
                    <div class="kite-field">
                      <label for="studio-surface-probe">Probe (&Aring;)</label>
                      <input id="studio-surface-probe" type="number" min="0.8" max="2.0" step="0.1" value="${sceneAppearanceState.surfaceProbeRadius.toFixed(1)}" />
                    </div>
                  </div>
                  <div class="kite-field" style="margin-top:6px;">
                    <label for="studio-surface-colormode">Surface Coloring</label>
                    <select id="studio-surface-colormode" class="kite-select-sm" aria-label="Studio Molecular Surface Coloring">
                      ${SCENE_COMPONENT_META.surface.allowColorModes
                        .map(
                          (m) =>
                            `<option value="${escapeHtml(m)}" ${m === sceneAppearanceState.components.surface.colorMode ? 'selected' : ''}>${escapeHtml(COMPONENT_COLOR_MODE_LABELS[m] || m)}</option>`
                        )
                        .join('')}
                    </select>
                  </div>
                  <div class="kite-field kite-smooth-row">
                    <label for="studio-surface-smooth">Smoothness (<span id="studio-surface-smooth-val">${Number(sceneAppearanceState.surfaceSmoothness ?? 6)}</span>)</label>
                    <input id="studio-surface-smooth" class="kite-range" type="range" min="0" max="10" step="1" value="${Number(sceneAppearanceState.surfaceSmoothness ?? 6)}" />
                  </div>
                  <div class="kite-sasa-readout" id="studio-surface-readout"${desktopOnly}>Surface standby · SES (Connolly) 1.4 &Aring; · High (0.35 &Aring;) · Smooth 6</div>
                  ${isWebEdition ? '<p class="kite-hint">Browser surface preview. Rust EDT surfaces and quantitative SASA are desktop only.</p>' : ''}
                </div>
                <div class="kite-tune-surface-geom" id="comp-tune-ligand-geom" style="display:none">
                  <div class="kite-section-label">Ligand Geometry &amp; Surface</div>
                  <div class="kite-prep-grid">
                    <div class="kite-field">
                      <label for="studio-ligand-style">Ligand Style</label>
                      <select id="studio-ligand-style" class="kite-select-sm">
                        ${LIGAND_STYLE_OPTIONS.map(
                          (opt) =>
                            `<option value="${escapeHtml(opt.id)}" ${opt.id === sceneAppearanceState.ligandStyle ? 'selected' : ''}>${escapeHtml(opt.label)}</option>`
                        ).join('')}
                      </select>
                    </div>
                    <div class="kite-field">
                      <label for="studio-ligand-surface-mode">Envelope Model</label>
                      <select id="studio-ligand-surface-mode" class="kite-select-sm">
                        ${LIGAND_SURFACE_MODE_OPTIONS.map(
                          (m) =>
                            `<option value="${escapeHtml(m.id)}" ${m.id === sceneAppearanceState.ligandSurfaceMode ? 'selected' : ''}>${escapeHtml(m.label)}</option>`
                        ).join('')}
                      </select>
                    </div>
                    <div class="kite-field">
                      <label for="studio-ligand-surface-colormode">Surface Color</label>
                      <select id="studio-ligand-surface-colormode" class="kite-select-sm">
                        ${LIGAND_SURFACE_COLOR_OPTIONS.map(
                          (c) =>
                            `<option value="${escapeHtml(c.id)}" ${c.id === sceneAppearanceState.ligandSurfaceColorMode ? 'selected' : ''}>${escapeHtml(c.label)}</option>`
                        ).join('')}
                      </select>
                    </div>
                    <div class="kite-field">
                      <label for="studio-ligand-surface-opacity">Surface Opacity (<span id="studio-ligand-surface-opacity-val">${Math.round(Number(sceneAppearanceState.ligandSurfaceOpacity ?? 1.0) * 100)}%</span>)</label>
                      <input id="studio-ligand-surface-opacity" class="kite-range" type="range" min="0.10" max="1.00" step="0.05" value="${Number(sceneAppearanceState.ligandSurfaceOpacity ?? 1.0).toFixed(2)}" />
                    </div>
                  </div>
                </div>
                <div class="kite-tune-surface-geom" id="comp-tune-crystal-geom" style="display:none">
                  <div class="kite-section-label">Crystal Reference Geometry</div>
                  <div class="kite-field">
                    <label for="studio-crystal-ligand-style">Crystal Ligand Style</label>
                    <select id="studio-crystal-ligand-style" class="kite-select-sm">
                      ${CRYSTAL_LIGAND_STYLE_OPTIONS.map(
                        (opt) =>
                          `<option value="${escapeHtml(opt.id)}" ${opt.id === sceneAppearanceState.crystalLigandStyle ? 'selected' : ''}>${escapeHtml(opt.label)}</option>`
                      ).join('')}
                    </select>
                  </div>
                </div>
              </div>
              </div>
            </section>

            ${renderViewOpticsCardHtml({ prefix: 'studio', escapeHtml, initialOptics: sceneAppearanceState.viewOptics, collapsible: true })}

            <section class="kite-card" id="blender-bridge-card" data-studio-card-collapsed="1"${nativeDesktopOnly}>
              <div class="kite-card-header">
                <span class="kite-card-title">External Render with Blender (Cycles / EEVEE)</span>
                <div class="kite-header-actions">
                  <span class="kite-badge" id="blender-status-badge">Detecting…</span>
                  <button id="btn-blender-card-toggle" class="kite-chip xs" type="button" aria-expanded="false" title="Expand or collapse external Blender Cycles/EEVEE bridge">Expand &#9662;</button>
                </div>
              </div>
              <div class="kite-studio-collapsible-body" id="blender-card-body">
              <div class="kite-cap-info" id="blender-path-info">Probing installed Blender executables...</div>
              <div class="kite-blender-path-row">
                <input id="blender-bin-path" class="kite-text-input mono" type="text" placeholder="Auto-detect blender.exe or browse..." aria-label="Blender executable path" />
                <button id="btn-browse-blender-bin" class="kite-btn sm" type="button">Browse…</button>
                <button id="btn-detect-blender" class="kite-btn sm" type="button">Detect</button>
              </div>
              <div class="kite-cap-info" id="blender-card-desc" style="margin-top:6px;">
                Export neutral publication geometry, ambient occlusion, shadows &amp; DPI print framing to KITE&#8217;s external Blender Cycles/EEVEE render window.
              </div>
              <div class="kite-action-row" style="margin-top:8px;">
                <button id="btn-open-blender-studio" class="kite-btn primary sm" type="button" title="Stage scene geometry &amp; camera and open KITE Render with Blender window">Render with Blender&#8230; &#8599;</button>
                <button id="btn-blender-open-viewport" class="kite-btn soft sm" type="button" title="Open synced .blend scene directly in external Blender GUI">Open in Blender GUI</button>
              </div>
              <div class="kite-dock-progress" id="blender-progress-box" style="display:none">
                <div class="kite-dock-progress-head">
                  <span class="kite-dock-progress-stage" id="blender-progress-stage">Staging .glb for external Blender...</span>
                  <span class="kite-dock-progress-meta" id="blender-progress-pct">0%</span>
                </div>
                <div class="kite-dock-progress-track">
                  <div class="kite-dock-progress-fill" id="blender-progress-fill" style="width:0%"></div>
                </div>
              </div>
              </div>
            </section>

            <details class="kite-studio-diag-drawer" id="studio-diagnostics-drawer">
              <summary class="kite-studio-diag-summary">
                <span>Diagnostics (Developer)</span>
                <span class="kite-badge">Pose · IPC · GPU</span>
              </summary>
              <div class="kite-studio-diag-body">
            <section class="kite-card">
              <div class="kite-card-header">
                <span class="kite-card-title">Live Rust Pose Stream (30 Hz)</span>
                <span class="kite-badge" id="pose-status-badge">Idle</span>
              </div>
              <div class="kite-action-row">
                <button id="btn-pose-stream" class="kite-btn primary">Start Pose Stream</button>
                <input id="pose-count-input" class="kite-input-sm" type="number" min="5" max="600" value="60" title="Pose frame count" />
              </div>
              <div class="kite-kv-grid">
                <span class="kite-kv-k">run_id / pose_id</span>
                <span class="kite-kv-v" id="pose-id-val">—</span>
                <span class="kite-kv-k">score (kcal/mol)</span>
                <span class="kite-kv-v" id="pose-score-val">—</span>
                <span class="kite-kv-k">coalesced / applied</span>
                <span class="kite-kv-v" id="pose-stats-val">—</span>
                <span class="kite-kv-k">update latency</span>
                <span class="kite-kv-v" id="pose-latency-val">—</span>
              </div>
            </section>

            <section class="kite-card">
              <div class="kite-card-header">
                <span class="kite-card-title">4 MiB Binary IPC Bench</span>
                <span class="kite-badge" id="bench-status-badge">Ready</span>
              </div>
              <div class="kite-action-row">
                <button id="btn-ipc-bench" class="kite-btn">Run 4 MiB Binary IPC Bench</button>
              </div>
              <div class="kite-kv-grid">
                <span class="kite-kv-k">round-trip (target &lt;10ms)</span>
                <span class="kite-kv-v" id="bench-ms-val">—</span>
                <span class="kite-kv-k">throughput</span>
                <span class="kite-kv-v" id="bench-rate-val">—</span>
                <span class="kite-kv-k">FNV-1a checksum</span>
                <span class="kite-kv-v" id="bench-crc-val">—</span>
              </div>
            </section>

            <section class="kite-card">
              <div class="kite-card-header">
                <span class="kite-card-title">WebGPU + OIDN Diagnostics</span>
                <span class="kite-badge ok" id="oidn-badge">OIDN Ready</span>
              </div>
              <div class="kite-feature-row" id="webgpu-features-row">
                <span class="kite-badge">Detecting GPU...</span>
              </div>
              <div class="kite-field" style="margin:6px 0 8px 0;">
                <label for="diag-studio-backend-pref" style="font-size:11px;color:#475569;">Studio Engine Preference</label>
                <div style="display:flex;gap:6px;align-items:center;margin-top:3px;">
                  <select id="diag-studio-backend-pref" class="kite-select-sm" style="flex:1;min-width:0;">
                    <option value="auto">Auto (WebGPU Path Tracer -&gt; Three.js WebGL2 Studio)</option>
                    <option value="webgl2">Universal Three.js WebGL2 Studio (60 FPS · All GPUs)</option>
                  </select>
                  <button id="btn-apply-studio-backend" class="kite-btn soft xs" type="button" title="Reload Studio with selected render backend">Apply</button>
                </div>
              </div>
              <div class="kite-kv-grid">
                <span class="kite-kv-k">adapter</span>
                <span class="kite-kv-v" id="diag-adapter">—</span>
                <span class="kite-kv-k">vendor / arch</span>
                <span class="kite-kv-v" id="diag-vendor">—</span>
                <span class="kite-kv-k">maxStorageBuffer</span>
                <span class="kite-kv-v" id="diag-storage">—</span>
                <span class="kite-kv-k">maxWorkgroupStorage</span>
                <span class="kite-kv-v" id="diag-workgroup">—</span>
                <span class="kite-kv-k">maxTex2D</span>
                <span class="kite-kv-v" id="diag-tex2d">—</span>
                <span class="kite-kv-k">crossOriginIsolated</span>
                <span class="kite-kv-v" id="diag-coi">—</span>
                <span class="kite-kv-k">triangles</span>
                <span class="kite-kv-v" id="diag-tris">—</span>
                <span class="kite-kv-k">geom / bvh init</span>
                <span class="kite-kv-v" id="diag-init-ms">—</span>
                <span class="kite-kv-k">samples / spp&middot;s&#8315;&sup1;</span>
                <span class="kite-kv-v" id="diag-spp">—</span>
                <span class="kite-kv-k">render + OIDN</span>
                <span class="kite-kv-v" id="diag-elapsed">—</span>
                <span class="kite-kv-k">deviceLostCount</span>
                <span class="kite-kv-v" id="diag-devlost">0</span>
              </div>
            </section>
              </div>
            </details>
            <div id="studio-sticky-export-bar" class="kite-studio-sticky-export">
              <button type="button" id="btn-studio-sticky-export-png" class="kite-btn primary sm">Export Publication PNG&hellip;</button>
              <button type="button" id="btn-studio-sticky-pub-figure" class="kite-btn soft sm" title="Compose multi-panel 3D Studio + 2D Diagram journal figure (300/600 DPI PNG/TIFF)">Figure A|B&hellip;</button>
            </div>
          </div>

          <!-- TAB 4: MD ANALYSIS (Phase 3 - Rust Trajectory Streaming & Analytics) -->
          <div class="kite-tab-panel" data-panel="md" id="panel-md">
            ${isWebEdition ? `
              <section class="kite-card highlight" id="web-md-guide">
                <h2 class="kite-web-guide-title">Desktop App Required for MD Trajectory Streaming</h2>
                <p class="kite-hint">Open .xtc and .dcd trajectories in KITE Studio Desktop to stream frames and run analysis with the Rust kite-md backend.</p>
              </section>
            ` : ''}
            <div${desktopOnly} class="kite-md-controls">
            <section class="kite-card">
              <div class="kite-card-header">
                <span class="kite-card-title-group"><span class="kite-step-num" aria-hidden="true">1</span><span class="kite-card-title">Trajectory Session Loader</span></span>
                <span class="kite-badge" id="md-session-badge">Standby</span>
              </div>
              <div class="kite-upload-actions">
                <button id="btn-md-pick-topo" class="kite-btn soft sm" type="button">Topology .gro/.pdb</button>
                <input id="input-md-topo-file" type="file" accept=".gro,.pdb,.cif,.mmcif" style="display:none" />
                <button id="btn-md-pick-traj" class="kite-btn soft sm" type="button">Trajectory .xtc/.dcd</button>
                <input id="input-md-traj-file" type="file" accept=".xtc,.dcd,.pdb" style="display:none" />
              </div>
              <div class="kite-form-stack">
                <label class="kite-field">
                  <span>Topology Path / File</span>
                  <input id="md-topo-path" class="kite-text-input mono" type="text" placeholder="e.g. complex.gro or topology.pdb" />
                </label>
                <label class="kite-field">
                  <span>Trajectory Path / File (optional for multi-MODEL PDB)</span>
                  <input id="md-traj-path" class="kite-text-input mono" type="text" placeholder="e.g. md_fit.xtc or traj.dcd" />
                </label>
                <label class="kite-field">
                  <span>Ligand Residue Name (optional)</span>
                  <input id="md-ligand-res-input" class="kite-text-input mono" type="text" placeholder="Auto-detect non-solvent HETATM (e.g. LIG)" />
                </label>
              </div>
              <div class="kite-check-row" style="margin-top:8px;">
                <label class="kite-check"><input id="md-strip-solvent" type="checkbox" checked /> <span>Strip SOL/ions</span></label>
                <label class="kite-check"><input id="md-unwrap-pbc" type="checkbox" checked /> <span>Unwrap PBC</span></label>
                <label class="kite-check" title="Retain water molecules within 5 Å of ligand in Frame 0 for 3D visualization"><input id="md-keep-pocket-waters" type="checkbox" /> <span>Keep pocket HOH (5 Å)</span></label>
              </div>
              <div class="kite-action-row" style="margin-top:10px;">
                <button id="btn-md-open" class="kite-btn primary" type="button">Open Trajectory</button>
                <button id="btn-md-close" class="kite-btn" type="button" disabled>Close</button>
              </div>
              <div class="kite-md-meta-box" id="md-session-meta">No trajectory session loaded.</div>
            </section>

            <section class="kite-card">
              <div class="kite-card-header">
                <span class="kite-card-title-group"><span class="kite-step-num" aria-hidden="true">2</span><span class="kite-card-title">Trajectory Analytics</span></span>
                <span class="kite-badge" id="md-analyze-badge">Idle</span>
              </div>
              <div class="kite-form-grid-2">
                <label class="kite-field">
                  <span>Align Mode</span>
                  <select id="md-align-select" class="kite-select-sm">
                    <option value="backbone" selected>Backbone (N,CA,C)</option>
                    <option value="ca">Cα Only</option>
                    <option value="none">Unaligned</option>
                  </select>
                </label>
                <label class="kite-field">
                  <span>Stride</span>
                  <input id="md-stride" class="kite-text-input mono" type="number" min="1" step="1" value="1" />
                </label>
              </div>
              <details id="md-advanced-params-details" class="kite-details" style="margin-top:8px;">
                <summary>Frame Range &amp; Cutoffs (3.5 &Aring; &middot; 2.8 &Aring; &middot; 300 K)</summary>
                <div class="kite-form-grid-2" style="margin-top:6px;">
                  <label class="kite-field">
                    <span>Reference (0-based)</span>
                    <input id="md-ref-frame" class="kite-text-input mono" type="number" min="0" step="1" value="0" title="0-based reference frame index (0 = Frame 1)" />
                  </label>
                  <label class="kite-field">
                    <span>SASA Max Frames</span>
                    <input id="md-sasa-samples" class="kite-text-input mono" type="number" min="5" max="500" step="1" value="40" title="Valid integer range: 5–500 frames" />
                  </label>
                  <label class="kite-field">
                    <span>Start (0-based incl.)</span>
                    <input id="md-start-frame" class="kite-text-input mono" type="number" min="0" step="1" value="0" title="0-based inclusive start frame index" />
                  </label>
                  <label class="kite-field">
                    <span>End (0-based excl.)</span>
                    <input id="md-end-frame" class="kite-text-input mono" type="number" min="1" step="1" placeholder="End (all)" title="0-based exclusive end frame index [start, end); leave blank for all remaining frames" />
                  </label>
                  <label class="kite-field">
                    <span>H-Bond Cutoff (Å)</span>
                    <input id="md-hbond-cutoff" class="kite-text-input mono" type="number" min="2.0" max="6.0" step="any" value="3.5" title="Valid range: 2.0–6.0 Å" />
                  </label>
                  <label class="kite-field">
                    <span>Metal Cutoff (Å)</span>
                    <input id="md-metal-cutoff" class="kite-text-input mono" type="number" min="1.8" max="4.5" step="any" value="2.8" title="Valid range: 1.8–4.5 Å" />
                  </label>
                  <label class="kite-field">
                    <span>Cluster Cutoff (Å)</span>
                    <input id="md-cluster-cutoff" class="kite-text-input mono" type="number" min="0.2" max="10.0" step="any" value="1.5" title="Valid range: 0.2–10.0 Å" />
                  </label>
                  <label class="kite-field">
                    <span>FEL Temp (K)</span>
                    <input id="md-fel-temp" class="kite-text-input mono" type="number" min="50" max="1000" step="any" value="300" title="Valid range: 50–1000 K (e.g. 298 or 300 K)" />
                  </label>
                </div>
                <div class="kite-check-row" style="margin-top:8px;">
                  <label class="kite-check"><input id="md-compute-sasa" type="checkbox" checked /> <span>Shrake-Rupley SASA &amp; ΔSASA</span></label>
                </div>
              </details>
              <div id="md-param-feedback" class="kite-md-param-feedback" role="status" aria-live="polite" style="display:none;"></div>
              <div class="kite-action-row" style="margin-top:10px;">
                <button id="btn-md-analyze" class="kite-btn primary" type="button" disabled>Run Trajectory Analytics</button>
              </div>
              <div class="kite-kpi-grid" id="md-kpi-grid">
                <div class="kite-kpi"><span class="k">Backbone RMSD</span><span class="v" id="md-kpi-bb">—</span></div>
                <div class="kite-kpi"><span class="k">Ligand RMSD</span><span class="v" id="md-kpi-lig">—</span></div>
                <div class="kite-kpi"><span class="k">Mean Rg</span><span class="v" id="md-kpi-rg">—</span></div>
                <div class="kite-kpi"><span class="k">Mean SASA / ΔSASA</span><span class="v" id="md-kpi-sasa">—</span></div>
                <div class="kite-kpi"><span class="k">Top H-Bond %</span><span class="v" id="md-kpi-hb">—</span></div>
                <div class="kite-kpi"><span class="k">Mean Metal CN</span><span class="v" id="md-kpi-metal">—</span></div>
              </div>
            </section>

            <section class="kite-card">
              <div class="kite-card-header">
                <span class="kite-card-title">Contacts &amp; Metal Coordination</span>
              </div>
              <div class="kite-table-wrap">
                <table class="kite-table" id="md-hbonds-table">
                  <thead>
                    <tr>
                      <th>Protein</th>
                      <th>Partner</th>
                      <th class="num">Occ %</th>
                      <th class="num">Dist</th>
                    </tr>
                  </thead>
                  <tbody id="md-hbonds-tbody">
                    <tr><td colspan="4" class="kite-empty">Load a topology and trajectory to inspect persistent H-bonds.</td></tr>
                  </tbody>
                </table>
              </div>
              <div id="md-metals-list" class="kite-md-metals-list">
                <div class="kite-md-metal-empty">Load a topology and trajectory to inspect metal coordination.</div>
              </div>
            </section>

            <section class="kite-card">
              <div class="kite-card-header">
                <span class="kite-card-title-group"><span class="kite-step-num" aria-hidden="true">3</span><span class="kite-card-title">Export &amp; Studio Handoff</span></span>
              </div>
              <div class="kite-action-row">
                <button id="btn-md-pub-studio" class="kite-btn sm primary" type="button" disabled title="Open MD Publication Studio: 300/600 DPI multi-panel PNG/TIFF/SVG figures &amp; LaTeX/Word Booktabs summary tables">Pub Figure &amp; Booktabs…</button>
                <button id="btn-md-export-pub-html" class="kite-btn sm soft" type="button" disabled title="Self-contained printable HTML publication report">Pub Report .html</button>
                <button id="btn-md-export-pub-png" class="kite-btn sm soft" type="button" disabled title="Composite 6-panel A–F 300 DPI PNG">Pub Figure .png</button>
                <button id="btn-md-export-pub-svg" class="kite-btn sm soft" type="button" disabled title="Composite 6-panel A–F publication vector figure">Pub Figure .svg</button>
              </div>
              <div class="kite-action-row" style="margin-top:6px;">
                <button id="btn-md-send-studio" class="kite-btn primary sm" type="button" disabled>Send Frame to Studio Render</button>
                <button id="btn-md-open-analyze" class="kite-btn sm" type="button" disabled>Inspect Frame in Analyze &amp; 3D</button>
                <button id="btn-md-send-ensemble" class="kite-btn sm primary" type="button" disabled title="Export top GROMOS cluster medoids as aligned conformations into Tab 1 Multi-Protein Ensemble Docking Matrix">→ Ensemble Docking Matrix</button>
              </div>
              <details id="md-raw-exports-details" class="kite-details" style="margin-top:8px;">
                <summary>Raw Data Tables &amp; Coordinates (9 CSV / PDB / SVG)</summary>
                <div class="kite-md-export-grid" style="margin-top:6px;">
                  <button id="btn-md-export-ts" class="kite-btn sm" type="button" disabled>Time-Series .csv</button>
                  <button id="btn-md-export-rmsf" class="kite-btn sm" type="button" disabled>RMSF .csv</button>
                  <button id="btn-md-export-hbonds" class="kite-btn sm" type="button" disabled>H-Bonds .csv</button>
                  <button id="btn-md-export-metals" class="kite-btn sm" type="button" disabled>Metals .csv</button>
                  <button id="btn-md-export-sid" class="kite-btn sm" type="button" disabled>SID Timeline .csv</button>
                  <button id="btn-md-export-medoids" class="kite-btn sm" type="button" disabled title="Export top GROMOS conformational cluster medoids as multi-MODEL PDB">Medoids .pdb</button>
                  <button id="btn-md-export-pca" class="kite-btn sm" type="button" disabled>PCA .csv</button>
                  <button id="btn-md-export-dssp" class="kite-btn sm" type="button" disabled>DSSP .csv</button>
                  <button id="btn-md-export-chart-svg" class="kite-btn sm" type="button" disabled>Active Chart .svg</button>
                </div>
              </details>
            </section>
            ${renderMdMovieCardHtml()}
            </div>
          </div>

          <!-- TAB 5: AFFINITY (Boltz-2 GPU Affinity, Universal Rescore, kite2 Diffusion & Benchmark) -->
          <div class="kite-tab-panel" data-panel="affinity" id="panel-affinity">
            ${renderTab5InspectorHtml({ isWebEdition: isBrowserWeb, desktopOnly: nativeDesktopOnly })}
          </div>
        </aside>
        <div
          id="kite-inspector-resizer"
          class="kite-inspector-resizer"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize left inspector panel"
          aria-valuemin="280"
          aria-valuemax="760"
          aria-valuenow="376"
          tabindex="0"
          title="Drag to resize left panel (double-click to reset)"
        ></div>

        <main class="kite-viewport-wrap">
          <!-- Shared Mol* Viewport (Tab 1 Docking + Tab 2 Analyze & 3D — single WebGL2 context!) -->
          <div class="kite-viewport-pane" id="pane-molstar">
            <div id="sequence-strip-bar" class="kite-seq-bar">
              <div class="kite-seq-header">
                <div class="kite-seq-controls">
                  <span class="kite-seq-title">Sequence</span>
                  <select id="seq-chain-select" class="kite-select-sm kite-seq-chain-select" aria-label="Sequence Chain">
                    <option value="ALL">All Chains</option>
                  </select>
                  <button id="btn-seq-pocket-only" class="kite-chip sm" type="button" aria-pressed="false">Pocket 5Å</button>
                  <input id="seq-search-input" class="kite-text-input mono kite-seq-search" type="text" placeholder="Filter res (25, ASP)..." aria-label="Filter sequence residues" />
                </div>
                <div class="kite-seq-meta">
                  <span class="kite-badge" id="seq-status-badge">0 res · 0 pocket</span>
                  <div class="kite-seq-legend">
                    <span class="kite-seq-legend-item"><i class="kite-seq-bar-swatch helix"></i>H</span>
                    <span class="kite-seq-legend-item"><i class="kite-seq-bar-swatch sheet"></i>E</span>
                    <span class="kite-seq-legend-item"><i class="kite-seq-pocket-dot"></i>Pocket</span>
                  </div>
                  <button id="btn-seq-toggle" class="kite-btn sm" type="button" aria-expanded="true">Hide</button>
                </div>
              </div>
              <div class="kite-seq-body" id="sequence-residues" role="list" aria-label="Residue Sequence Strip">
                <span class="kite-seq-empty">Loading sequence...</span>
              </div>
            </div>
            <div class="kite-molstar-stage">
              <div id="molstar-host"></div>
              <div class="kite-viewport-top-actions">
                <button type="button" class="kite-sideview-pill-btn" id="btn-molstar-sideview" aria-pressed="false" title="Toggle Chimera-style interactive Side View Slab &amp; Depth Fog HUD">Side View</button>
                <div class="kite-viewport-pill" id="molstar-pill">Initializing Mol*...</div>
              </div>
              <div class="kite-md-rmsf-colorbar" id="md-rmsf-colorbar" style="display:none;" aria-label="3D RMSF Flexibility Heatmap Legend">
                <span class="kite-md-cb-title">RMSF (3D)</span>
                <span class="kite-md-cb-val mono" id="md-rmsf-cb-min">0.4 Å</span>
                <span class="kite-md-cb-bar"></span>
                <span class="kite-md-cb-val mono" id="md-rmsf-cb-max">2.8 Å</span>
              </div>
              <div class="kite-sideview-mount" id="molstar-sideview-mount"></div>
              <div class="kite-viewport-legend" id="molstar-legend">
                <span><i class="kite-legend-dot" style="background:#0f766e;"></i>Chain A</span>
                <span><i class="kite-legend-dot" style="background:#c28b4e;"></i>Chain B</span>
                <span><i class="kite-legend-dot" style="background:#0b63ce;"></i>Ligand</span>
                <span><i class="kite-legend-dot" style="background:#0284c7;"></i>Grid Box</span>
              </div>
              <div class="kite-d2-dock" id="diagram-2d-dock" style="display:none">
                <div
                  class="kite-d2-dock-resizer"
                  id="diagram-2d-dock-resizer"
                  role="separator"
                  aria-orientation="horizontal"
                  aria-label="Resize 2D diagram panel"
                  tabindex="0"
                  title="Drag up to enlarge 2D diagram (double-click to expand/reset)"
                >
                  <span class="kite-d2-dock-grip" aria-hidden="true"></span>
                </div>
                <div class="kite-d2-dock-head">
                  <div class="kite-d2-dock-title-wrap">
                    <span class="kite-card-title">2D Pocket Interaction Diagram · Expanded View</span>
                    <span class="kite-d2-dock-status" id="diagram-2d-dock-status"></span>
                  </div>
                  <div class="kite-d2-dock-actions">
                    <div class="kite-d2-theme-row compact" id="diagram-2d-dock-themes">
                      ${DIAGRAM_2D_THEME_LIST.map(
                        (t) =>
                          `<button type="button" class="kite-chip sm kite-d2-theme-btn ${t.id === diagram2dThemeId ? 'active' : ''}" data-d2-theme="${escapeHtml(t.id)}">${escapeHtml(t.label)}</button>`
                      ).join('')}
                    </div>
                    <div class="kite-d2-seg-group" id="diagram-2d-dock-dist-mode" role="group" aria-label="Distance Mode">
                      <button type="button" class="kite-chip sm kite-d2-dist-btn" data-d2-dist="off">Off</button>
                      <button type="button" class="kite-chip sm kite-d2-dist-btn active" data-d2-dist="polar">Polar</button>
                      <button type="button" class="kite-chip sm kite-d2-dist-btn" data-d2-dist="all">All</button>
                    </div>
                    <div class="kite-d2-inline-layers">
                      <label class="kite-d2-check">
                        <input id="diagram-2d-dock-layer-ribbon" type="checkbox" checked />
                        <span>Ribbon</span>
                      </label>
                      <label class="kite-d2-check">
                        <input id="diagram-2d-dock-layer-links" type="checkbox" />
                        <span>Links</span>
                      </label>
                      <label class="kite-d2-check">
                        <input id="diagram-2d-dock-layer-solvent" type="checkbox" />
                        <span>Solvent</span>
                      </label>
                    </div>
                    <button id="btn-diagram-2d-dock-print85" class="kite-btn sm" type="button" aria-pressed="false" title="85 mm single-column publication preview">85 mm</button>
                    <button id="btn-diagram-2d-dock-svg" class="kite-btn sm" type="button">.svg</button>
                    <button id="btn-diagram-2d-dock-png" class="kite-btn sm" type="button">.png</button>
                    <button id="btn-diagram-2d-dock-close" class="kite-btn sm" type="button">Close</button>
                  </div>
                </div>
                <div class="kite-d2-dock-stage" id="diagram-2d-dock-host"></div>
              </div>
              <div class="kite-md-dock" id="md-workbench-dock" style="display:none">
                <div
                  class="kite-md-dock-resizer"
                  id="md-dock-resizer"
                  role="separator"
                  aria-orientation="horizontal"
                  aria-label="Resize MD timeline and analytics panel"
                  tabindex="0"
                  title="Drag up to enlarge MD charts (double-click to expand/reset)"
                >
                  <span class="kite-d2-dock-grip" aria-hidden="true"></span>
                </div>
                <div class="kite-md-transport">
                  <div class="kite-md-transport-left">
                    <button id="btn-md-play" class="kite-btn primary sm" type="button" disabled>Play</button>
                    <button id="btn-md-prev" class="kite-btn sm" type="button" disabled>Prev</button>
                    <button id="btn-md-next" class="kite-btn sm" type="button" disabled>Next</button>
                  </div>
                  <input id="md-frame-slider" class="kite-md-slider" type="range" min="0" max="0" value="0" aria-label="MD Trajectory Frame" disabled />
                  <div class="kite-md-transport-right">
                    <span class="kite-md-frame-readout" id="md-frame-readout">Frame 0 / 0 · 0.0 ps</span>
                    <label class="kite-md-smooth-ctl" title="VMD-style trajectory coordinate smoothing window (frames)">
                      <span>Smooth</span>
                      <input id="md-smooth-input" type="range" min="0" max="10" step="1" value="0" aria-label="Trajectory smooth window" />
                      <strong id="md-smooth-value">0</strong>
                    </label>
                    <select id="md-step-select" class="kite-select-sm" aria-label="Playback step stride">
                      <option value="1" selected>1x</option>
                      <option value="2">2x</option>
                      <option value="5">5x</option>
                      <option value="10">10x</option>
                    </select>
                    <select id="md-fps-select" class="kite-select-sm" aria-label="Playback FPS">
                      <option value="10">10 fps</option>
                      <option value="15">15 fps</option>
                      <option value="24" selected>24 fps</option>
                      <option value="30">30 fps</option>
                      <option value="60">60 fps</option>
                    </select>
                    <label class="kite-check compact"><input id="md-loop-check" type="checkbox" checked /> <span>Loop</span></label>
                    <label class="kite-check compact"><input id="md-live-align-check" type="checkbox" checked /> <span>Align</span></label>
                  </div>
                </div>
                <div class="kite-md-chart-bar">
                  <div class="kite-md-chart-tabs" id="md-chart-tabs" role="tablist">
                    <button type="button" class="kite-chip sm kite-md-chart-tab active" data-md-chart="rmsd" title="Backbone &amp; Ligand RMSD">RMSD</button>
                    <button type="button" class="kite-chip sm kite-md-chart-tab" data-md-chart="rmsf" title="Per-Residue Cα RMSF">RMSF</button>
                    <button type="button" class="kite-chip sm kite-md-chart-tab" data-md-chart="rg_sasa" title="Radius of Gyration &amp; SASA">Rg/SASA</button>
                    <button type="button" class="kite-chip sm kite-md-chart-tab" data-md-chart="contacts" title="7-Class Maestro SID Interaction Fraction &amp; Timeline">SID</button>
                    <button type="button" class="kite-chip sm kite-md-chart-tab" data-md-chart="diagram2d" title="2D Pocket Diagram Annotated with % MD Occupancy">2D %</button>
                    <button type="button" class="kite-chip sm kite-md-chart-tab" data-md-chart="geometry" title="Custom Distance / Angle / Dihedral Monitor">CV</button>
                    <button type="button" class="kite-chip sm kite-md-chart-tab" data-md-chart="pca_fel" title="Cα PCA &amp; 2D Boltzmann Free Energy Landscape">PCA/FEL</button>
                    <button type="button" class="kite-chip sm kite-md-chart-tab" data-md-chart="clusters" title="GROMOS RMSD Conformational Clustering &amp; Medoids">Clusters</button>
                    <button type="button" class="kite-chip sm kite-md-chart-tab" data-md-chart="dccm" title="Dynamic Cross-Correlation Matrix (C_ij)">DCCM</button>
                    <button type="button" class="kite-chip sm kite-md-chart-tab" data-md-chart="dssp" title="Kabsch–Sander DSSP Secondary Structure Timeline">DSSP</button>
                    <button type="button" class="kite-chip sm kite-md-chart-tab" data-md-chart="energy" title="Trajectory Binding Energy (ΔG) &amp; GROMACS .edr/.xvg">Energy</button>
                    <button type="button" class="kite-chip sm kite-md-chart-tab" data-md-chart="compare" title="Multi-Replica &amp; Apo-vs-Holo Ensemble Mean ± SD + ΔRMSF">Compare</button>
                    <button type="button" class="kite-chip sm kite-md-chart-tab kite-md-storyboard-tab" data-md-chart="storyboard" title="MD Movie Storyboard &amp; Video Export">✦ Movie</button>
                  </div>
                  <div class="kite-md-chart-right">
                    <button type="button" class="kite-chip sm kite-md-rmsf-btn" id="btn-md-rmsf-3d" aria-pressed="false" disabled title="Color 3D protein cartoon by per-residue RMSF flexibility (blue rigid → red flexible)">3D RMSF</button>
                    <span class="kite-md-chart-note" id="md-chart-note">Click any time column to seek frame or residue bar to focus 3D.</span>
                  </div>
                </div>
                <div class="kite-md-chart-host" id="md-chart-host"></div>
                <div class="kite-md-subdock-host" id="md-geometry-host" style="display:none;">
                  ${renderMdGeometryDockHtml()}
                </div>
                <div class="kite-md-subdock-host" id="md-2d-occupancy-host" style="display:none;">
                  ${renderMd2dOccupancyDockHtml()}
                </div>
                <div class="kite-md-subdock-host" id="md-energy-host" style="display:none;">
                  ${renderMdEnergyDockHtml()}
                </div>
                <div class="kite-md-subdock-host" id="md-compare-host" style="display:none;">
                  ${renderMdCompareDockHtml()}
                </div>
                <div class="kite-md-storyboard-host" id="md-storyboard-host" style="display:none;">
                  ${renderMdStoryboardDockHtml()}
                </div>
              </div>
              <div id="md-storyboard-caption-banner" class="kite-md-caption-banner" style="display:none;opacity:0;"></div>
            </div>
            ${renderTab5WorkbenchDockHtml()}
          </div>

          <!-- WebGPU Studio Render Viewport (Tab 3 Studio Render) -->
          <div class="kite-viewport-pane" id="pane-studio">
            <canvas id="viewport"></canvas>
            <div id="studio-ab-overlay" class="kite-studio-ab-overlay" style="display:none">
              <img id="studio-ab-img-a" class="kite-studio-ab-img" alt="Compare snapshot A" />
              <img id="studio-ab-img-b" class="kite-studio-ab-img" alt="Compare snapshot B" />
              <div id="studio-ab-divider" class="kite-studio-ab-divider"></div>
              <span id="studio-ab-label-a" class="kite-studio-ab-tag left">A</span>
              <span id="studio-ab-label-b" class="kite-studio-ab-tag right">B</span>
            </div>
            <svg id="studio-guides-overlay" class="kite-studio-guides-overlay" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" style="display:none"></svg>
            <div id="studio-label-layer" class="kite-studio-label-layer"></div>
            <div class="kite-viewport-top-actions">
              <button type="button" class="kite-sideview-pill-btn" id="btn-studio-sideview" aria-pressed="false" title="Toggle Chimera-style interactive Side View Slab &amp; Depth Fog HUD">Side View</button>
              <div class="kite-viewport-pill" id="viewport-pill">Studio Render standby</div>
            </div>
            <div class="kite-sideview-mount" id="studio-sideview-mount"></div>
          </div>

          <div class="kite-viewport-pane" id="pane-md"></div>

          ${renderCrashRecoveryBannerHtml()}

          <div class="kite-welcome-overlay is-paused" id="kite-welcome-overlay" style="display:none">
            <div class="kite-welcome-inner">
              <div class="kite-welcome-art" id="kite-welcome-art">${initialWelcomeScene.svg}</div>
              ${
                WELCOME_SCENES.length > 1
                  ? `<div class="kite-welcome-switcher" id="kite-welcome-switcher" role="radiogroup" aria-label="Welcome animation scene">
                ${WELCOME_SCENES.map(
                  (s) =>
                    `<button type="button" role="radio" class="kite-welcome-scene-btn${s.id === initialWelcomeScene.id ? ' active' : ''}" data-welcome-scene="${s.id}" aria-checked="${s.id === initialWelcomeScene.id ? 'true' : 'false'}" title="${escapeHtml(s.caption)}"><span class="kite-welcome-scene-dot"></span><span>${escapeHtml(s.model)}</span><span class="kite-welcome-scene-tag">${escapeHtml(s.title)}</span></button>`
                ).join('')}
              </div>
              <p class="kite-welcome-scene-caption" id="kite-welcome-scene-caption">${escapeHtml(initialWelcomeScene.caption)}</p>`
                  : ''
              }
              <h2 class="kite-welcome-title">KITE Studio</h2>
              <p class="kite-welcome-sub">
                Drop a structure (<code>.pdb</code> / <code>.cif</code>), ligand library (<code>.sdf</code> / <code>.mol2</code>), or project (<code>.kiteproj</code>) here - or open a file to begin.
              </p>
              <div class="kite-welcome-actions">
                <button id="btn-welcome-open-receptor" class="kite-btn primary" type="button">Open Structure (.pdb / .cif)</button>
                <button id="btn-welcome-online-db" class="kite-btn soft" type="button" title="Search and download structures from RCSB PDB, AlphaFold DB, PubChem, or ChEMBL">Fetch PDB / AlphaFold</button>
                <button id="btn-welcome-open-project" class="kite-btn"${desktopOnly} type="button">Open Project (.kiteproj)</button>
                <button id="btn-welcome-add-ligands" class="kite-btn" type="button">Add Ligands (.sdf / .mol2)</button>
                ${renderBugReportWelcomeBtnHtml()}
              </div>
              ${renderUsageSurveyWelcomeCardHtml()}
              <div class="kite-welcome-samples" id="kite-welcome-study-gallery">
                <div class="kite-welcome-samples-head">Zero-Install Sample Studies (1-Click · Offline &amp; Browser WASM):</div>
                <div class="kite-welcome-study-grid">
                  ${CURATED_SAMPLE_STUDIES.map((st) => {
                    const sampleAttr = !st.seedShowcaseBatch ? ` data-welcome-sample="${escapeHtml(st.complexId)}"` : '';
                    return `<button type="button" class="kite-study-card" data-welcome-study="${escapeHtml(st.id)}"${sampleAttr}>
                      <span class="kite-study-badge">${escapeHtml(st.badge)}</span>
                      <strong class="kite-study-title">${escapeHtml(st.title)}</strong>
                      <span class="kite-study-sub">${escapeHtml(st.subtitle)}</span>
                    </button>`;
                  }).join('')}
                </div>
              </div>
              <section class="kite-welcome-community" id="kite-welcome-community" aria-label="Welcome note, scientific validation, and contributors">
                <div class="kite-welcome-community-head">
                  <span class="kite-welcome-badge">Active Development · Apache-2.0 · Zero-GPL</span>
                  <div class="kite-welcome-links">
                    <button type="button" class="kite-welcome-link-btn" data-welcome-external-url="https://github.com/zduzgun/KITE-STUDIO/issues" title="Share feedback, ideas, or bug reports on GitHub Issues">Feedback &amp; Issues</button>
                    <button type="button" class="kite-welcome-link-btn" data-welcome-external-url="https://github.com/zduzgun/KITE-STUDIO/blob/main/docs/08_SCIENTIFIC_VALIDATION_REPORT.md" title="Read the full 8-stage scientific validation, Meeko 0.9.0, Astex85 &amp; Conformer3D parity report">Full Validation Report</button>
                    <button type="button" class="kite-welcome-link-btn" data-welcome-external-url="https://github.com/zduzgun/KITE-STUDIO/blob/main/CONTRIBUTING.md" title="Contribution guidelines, CLA, and DCO sign-off">Contribute</button>
                  </div>
                </div>
                <p class="kite-welcome-letter">
                  <strong>Thank you for using KITE Studio.</strong> This workbench is under active development, and module-level scientific validation benchmarks are summarized below. Ideas, bug reports, and critical feedback are warmly welcomed - every perspective helps strengthen the platform. Community contributors are credited on this welcome screen and, depending on the scope of their contribution, recognized in the <strong>Acknowledgments</strong> or invited as <strong>co-authors</strong> (under standard academic authorship criteria) on future publications.
                </p>
                <details class="kite-welcome-validation" id="kite-welcome-validation">
                  <summary>Module Scientific Validation Summary (8 Stages · Meeko 0.9.0, Astex85, Conformer3D &amp; Held-Out Parity)</summary>
                  <div class="kite-welcome-val-wrap">
                    <table class="kite-welcome-val-table">
                      <thead>
                        <tr>
                          <th>Module</th>
                          <th>Reference Standard</th>
                          <th>Verified Benchmark Parity</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td><strong>MedChem 2D/3D</strong></td>
                          <td>RDKit 2026.09.3 (60 FDA drugs)</td>
                          <td>60/60 formula &amp; rings · cLogP MAE 0.0000 (r = 1.000) · TPSA MAE 0.0000 Å²</td>
                        </tr>
                        <tr>
                          <td><strong>Density Studio</strong></td>
                          <td>wwPDB XML &amp; PDBe maps (24 X-ray)</td>
                          <td>RSCC Med |Δ| = 0.0145 (r = 0.862) · RSR Med |Δ| = 0.0370 · 30/30 decoy flip</td>
                        </tr>
                        <tr>
                          <td><strong>Surface SASA</strong></td>
                          <td>C++ FreeSASA (30 complexes)</td>
                          <td>Total SASA Med 0.11% (r = 0.999999) · Buried ΔSASA 1.14%</td>
                        </tr>
                        <tr>
                          <td><strong>Contacts (IFP)</strong></td>
                          <td>PLIP 3.0.2 (30 + PB100 held-out)</td>
                          <td>Hydrophobic F1 0.903 · π-Stack F1 0.897 · H-Bond F1 0.800 · 9-metal unified set</td>
                        </tr>
                        <tr>
                          <td><strong>MD &amp; Superpose</strong></td>
                          <td>MDTraj 1.11.2 &amp; Biopython 1.89</td>
                          <td>RMSD/RMSF/PCA r = 1.000 · DSSP Q3 = 99.20% · Superpose <span class="kite-welcome-nowrap">Max |ΔRMSD| &lt; 10⁻⁶ Å</span></td>
                        </tr>
                        <tr>
                          <td><strong>Discovery (Beta)</strong></td>
                          <td>Held-out PB100 (100) &amp; Platinum (402)</td>
                          <td>Pocket Hunter Top-1 60% / Top-3 74% · HydroSite ≤1.5 Å 73.3% vs 51.2% null · Trust Shield clash 100/100 · Mutation Lab triage/ranking only</td>
                        </tr>
                        <tr>
                          <td><strong>Ligand Prep (<code>prep-v2</code>)</strong></td>
                          <td>Official Meeko 0.9.0 &amp; RDKit (150 drugs, 2,445 heavy atoms)</td>
                          <td>SDF+H / pH 7.4 AD4 100.00% · 3D-PDB AD4 99.71% · NetFC 150/150 · Gasteiger PEOE r = 0.985 (MAE 0.015 e)</td>
                        </tr>
                        <tr>
                          <td><strong>Vina Redocking &amp; Pose Trust</strong></td>
                          <td>Astex85 (85 × 3 seeds · Vina 1.2.7, exh 8, pad 4 Å, pH 7.4)</td>
                          <td>Top-1 ≤2.0 Å 76.5% ± 0.0% (+3.2 pp vs v0.3.24) · Top-5 93.3% · Med RMSD 0.72 Å · PB-Valid 98.8% · Native crystal 82/85 valid (0 non-covalent FPs)</td>
                        </tr>
                        <tr>
                          <td><strong>Offline 3D Conformers &amp; KITE Script</strong></td>
                          <td>30 FDA Drugs SMILES + Blind Vina 3HTB + 2HYY Grammar</td>
                          <td>30/30 valid internal Pose Trust (0 clashes, E/Z &amp; @/@@ stereo preserved) · Blind SMILES→3D→Vina 3HTB −7.28 kcal/mol (0.38 Å)</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </details>
                <details class="kite-welcome-validation kite-welcome-citations" id="kite-welcome-citations">
                  <summary>Citation Guide - Which Papers to Cite for Each Module &amp; Engine</summary>
                  <div class="kite-welcome-cite-bar">
                    <span>When publishing work produced with KITE Studio, please cite KITE Studio together with each upstream engine, method, or database used in your workflow:</span>
                    <div class="kite-welcome-links">
                      <button type="button" class="kite-welcome-link-btn" id="btn-welcome-copy-bibtex" title="Copy KITE Studio BibTeX entry to clipboard">Copy BibTeX</button>
                      <button type="button" class="kite-welcome-link-btn" data-welcome-external-url="https://github.com/zduzgun/KITE-STUDIO/blob/main/CITATION.cff" title="Open full CITATION.cff metadata on GitHub">CITATION.cff</button>
                    </div>
                  </div>
                  <div class="kite-welcome-val-wrap">
                    <table class="kite-welcome-val-table">
                      <thead>
                        <tr>
                          <th>If You Use</th>
                          <th>Please Cite</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td><strong>KITE Studio (All Workflows)</strong></td>
                          <td>Düzgün, Z. <em>KITE Studio</em> (2026), Apache-2.0, <code>doi:10.5281/zenodo.25691064</code> (<code>github.com/zduzgun/KITE-STUDIO</code>)</td>
                        </tr>
                        <tr>
                          <td><strong>Built-In Docking (Vina / Vinardo)</strong></td>
                          <td>AutoDock Vina: Eberhardt <em>et al.</em> (<em>JCIM</em> 2021); Trott &amp; Olson (<em>J. Comput. Chem.</em> 2010); Vinardo: Quiroga &amp; Villarreal (<em>PLoS ONE</em> 2016); Gasteiger–Marsili PEOE (<em>Tetrahedron</em> 1980)</td>
                        </tr>
                        <tr>
                          <td><strong>Pose Trust Validation (7 Physical Checks)</strong></td>
                          <td>Buttenschoen <em>et al.</em> (<em>Chem. Sci.</em> 2024, PoseBusters); Hartshorn <em>et al.</em> (<em>J. Med. Chem.</em> 2007, Astex Diverse Set)</td>
                        </tr>
                        <tr>
                          <td><strong>External KITE Apex (KITE3 / KITE-GA / QVina2 / GNINA / Boltz-2)</strong></td>
                          <td>KITE Apex / KITE3 / KITE-GA: Düzgün, Z. (2026, manuscript &amp; citation forthcoming); AutoDock Vina (base for QVina2 &amp; GNINA): Trott &amp; Olson (<em>J. Comput. Chem.</em> 2010); QuickVina 2: Alhossary <em>et al.</em> (<em>Bioinformatics</em> 2015); smina &amp; GNINA: Koes <em>et al.</em> (<em>JCIM</em> 2013), McNutt <em>et al.</em> (<em>J. Cheminform.</em> 2021); Boltz-2: Passaro <em>et al.</em> (<em>bioRxiv</em> 2025)</td>
                        </tr>
                        <tr>
                          <td><strong>3D Viewer (Mol*)</strong></td>
                          <td>Sehnal <em>et al.</em> (<em>Nucleic Acids Res.</em> 2021, W431-W437)</td>
                        </tr>
                        <tr>
                          <td><strong>Surface &amp; SASA (EDT / 192-pt)</strong></td>
                          <td>Shrake &amp; Rupley (<em>J. Mol. Biol.</em> 1973); Xu &amp; Zhang (<em>PLoS ONE</em> 2009, EDTSurf); Bondi (1964) / Mantina <em>et al.</em> (2009)</td>
                        </tr>
                        <tr>
                          <td><strong>Superpose &amp; Sequence</strong></td>
                          <td>Kabsch (1976); Horn (1987); Needleman &amp; Wunsch (1970); Henikoff &amp; Henikoff (1992, BLOSUM62)</td>
                        </tr>
                        <tr>
                          <td><strong>MedChem &amp; Density Studio</strong></td>
                          <td>Wildman &amp; Crippen (1999, cLogP); Ertl <em>et al.</em> (2000, TPSA); Cromer &amp; Mann (1968, scattering form factors)</td>
                        </tr>
                        <tr>
                          <td><strong>MD Analysis (DSSP / Clustering)</strong></td>
                          <td>Kabsch &amp; Sander (<em>Biopolymers</em> 1983, DSSP); Daura <em>et al.</em> (<em>Angew. Chem. Int. Ed.</em> 1999, GROMOS); plus GROMACS if analyzing <code>.gro</code>/<code>.xtc</code></td>
                        </tr>
                        <tr>
                          <td><strong>Studio Render &amp; Online DBs</strong></td>
                          <td>Intel OIDN &amp; Three.js (<code>three-gpu-pathtracer</code>); Blender Foundation (if external Cycles); plus source RCSB PDB / wwPDB, PDBe, AlphaFold DB, PubChem, or ChEMBL records</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </details>
                <div class="kite-welcome-contributors" id="kite-welcome-contributors">
                  <div><strong>Lead Author:</strong> Zekeriya Düzgün (Giresun University)</div>
                  <div><strong>Contributors:</strong> Open to community contributors - merged contributors are listed here and credited in future publications (Acknowledgments or co-authorship based on contribution scope).</div>
                </div>
              </section>
            </div>
          </div>

          <div class="kite-error-banner" id="error-banner"></div>
          ${renderScriptConsoleHtml()}
          <div id="copilot-floating-approvals" class="kite-copilot-floating-approvals"></div>
          <div id="copilot-dock-host" class="kite-copilot-dock-host"></div>
        </main>
      </div>
      <div class="kite-mobile-sheet-backdrop" id="mobile-sheet-backdrop" hidden></div>
      <nav class="kite-mobile-bottom-bar" id="kite-mobile-bottom-bar" aria-label="Mobile Viewer Navigation">
        <button class="kite-mobile-nav-btn" type="button" data-mobile-tab="docking" aria-pressed="false">Dock</button>
        <button class="kite-mobile-nav-btn" type="button" data-mobile-tab="analyze" aria-pressed="false">3D</button>
        <button class="kite-mobile-nav-btn" type="button" data-mobile-tab="studio" aria-pressed="false">Render</button>
        <button class="kite-mobile-nav-btn" type="button" data-mobile-tab="md" aria-pressed="false">MD</button>
        <button id="btn-mobile-controls-sheet" class="kite-mobile-nav-btn kite-mobile-controls-btn" type="button" aria-expanded="false" aria-controls="kite-inspector">Controls &#9652;</button>
      </nav>
      ${renderProjectModalHtml({ desktopOnly })}
      ${renderAppUpdateModalHtml({ desktopOnly: nativeDesktopOnly })}
      ${renderBugReportModalHtml({ desktopOnly: nativeDesktopOnly })}
      ${renderUsageSurveyModalHtml({ desktopOnly: nativeDesktopOnly })}
      ${renderStudioPngModalHtml()}
      ${renderPublicationFigureModalHtml()}
      ${renderDockingTableModalHtml()}
      ${renderMdPubStudioModalHtml()}
      ${renderAffinityPubStudioModalHtml()}
      ${renderMethodsWriterModalHtml()}
      ${renderOnlineHubModalHtml()}
      <div id="copilot-modal-host"></div>
    </div>
  `;

  const canvas = mount.querySelector('#viewport');
  const studioLabelLayer = mount.querySelector('#studio-label-layer');
  const molstarHost = mount.querySelector('#molstar-host');
  const welcomeOverlay = mount.querySelector('#kite-welcome-overlay');
  const welcomeArtEl = mount.querySelector('#kite-welcome-art');
  const welcomeSwitcherEl = mount.querySelector('#kite-welcome-switcher');
  const welcomeSceneCaptionEl = mount.querySelector('#kite-welcome-scene-caption');
  if (welcomeOverlay) {
    welcomeOverlay.hidden = true;
    welcomeOverlay.style.display = 'none';
    welcomeOverlay.classList.add('is-paused');
  }
  const setWelcomeScene = (sceneId, { persist = true } = {}) => {
    const scene = getWelcomeSceneById(sceneId);
    const changed = activeWelcomeSceneId !== scene.id;
    activeWelcomeSceneId = scene.id;
    if (welcomeArtEl && (changed || !welcomeArtEl.innerHTML)) {
      welcomeArtEl.innerHTML = scene.svg;
      welcomeArtEl.classList.remove('scene-enter');
      void welcomeArtEl.offsetWidth;
      welcomeArtEl.classList.add('scene-enter');
    }
    if (welcomeSceneCaptionEl) {
      welcomeSceneCaptionEl.textContent = scene.caption;
    }
    welcomeSwitcherEl?.querySelectorAll('[data-welcome-scene]').forEach((btn) => {
      const isActive = btn.dataset.welcomeScene === scene.id;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-checked', isActive ? 'true' : 'false');
    });
    if (persist) {
      writeStoredWelcomeSceneId(scene.id);
    }
    return scene.id;
  };
  const btnWelcomeOpenReceptor = mount.querySelector('#btn-welcome-open-receptor');
  const btnWelcomeOpenProject = mount.querySelector('#btn-welcome-open-project');
  const btnWebConnectDaemon = mount.querySelector('#btn-web-connect-daemon');
  btnWebConnectDaemon?.addEventListener('click', () => {
    const urlInput = mount.querySelector('#web-local-daemon-url');
    const tokInput = mount.querySelector('#web-local-daemon-token');
    const rawUrl = String(urlInput?.value || '').trim();
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('Use http:// or https://');
      }
      const next = new URL(window.location.href);
      next.searchParams.set('daemon', parsed.origin);
      const tok = String(tokInput?.value || '').trim();
      if (tok) next.searchParams.set('token', tok);
      else next.searchParams.delete('token');
      window.location.assign(next.toString());
    } catch {
      urlInput?.focus?.();
    }
  });
  if (isWasmWeb) {
    mount.querySelectorAll('a[data-web-ext-link="1"]').forEach((anchor) => {
      anchor.addEventListener('click', (ev) => {
        if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || ev.button !== 0) return;
        const href = anchor.getAttribute('href');
        if (!href) return;
        ev.preventDefault();
        let opened = null;
        try {
          opened = window.open(href, '_blank');
          if (opened) {
            try { opened.opener = null; } catch {}
          }
        } catch {
          opened = null;
        }
        if (!opened) {
          window.location.assign(href);
        }
      });
    });
  }
  const btnWelcomeAddLigands = mount.querySelector('#btn-welcome-add-ligands');
  const toolbarControlsEl = mount.querySelector('.kite-toolbar-controls');
  const disposeToolbarFocusVisibility = bindToolbarFocusVisibility(toolbarControlsEl);
  let appUpdateModal = null;
  let bugReportModal = null;
  let usageSurveyModal = null;
  let scriptConsole = null;
  let activityListenerCleanup = null;
  let triageKeyListenerCleanup = null;
  let topbarMenusCleanup = null;
  let mobileUiCleanup = null;
  const disposeWorkbench = () => {
    disposeToolbarFocusVisibility();
    topbarMenusCleanup?.();
    mobileUiCleanup?.();
    appUpdateModal?.dispose?.();
    bugReportModal?.dispose?.();
    usageSurveyModal?.dispose?.();
    scriptConsole?.dispose?.();
    activityListenerCleanup?.();
    triageKeyListenerCleanup?.();
    if (mount && typeof mount === 'object' && WORKBENCH_MOUNT_CLEANUPS.get(mount) === disposeWorkbench) {
      WORKBENCH_MOUNT_CLEANUPS.delete(mount);
    }
  };
  if (mount && typeof mount === 'object') {
    WORKBENCH_MOUNT_CLEANUPS.set(mount, disposeWorkbench);
  }

  const complexSelect = mount.querySelector('#complex-select');
  const poseBtn = mount.querySelector('#btn-pose-stream');
  const poseCountInput = mount.querySelector('#pose-count-input');
  const benchBtn = mount.querySelector('#btn-ipc-bench');
  const pngBtn = mount.querySelector('#btn-png');
  const glbBtn = mount.querySelector('#btn-glb');
  const onlineDbBtn = mount.querySelector('#btn-online-db');
  const btnAiMenu = mount.querySelector('#btn-ai-menu');
  const btnAiBridge = mount.querySelector('#btn-ai-bridge');
  const btnCopilotChat = mount.querySelector('#btn-copilot-chat');
  const workspaceEl = mount.querySelector('#kite-workspace');
  const inspectorEl = mount.querySelector('#kite-inspector');
  const inspectorResizer = mount.querySelector('#kite-inspector-resizer');
  const viewportWrap = mount.querySelector('.kite-viewport-wrap');
  const copilotFloatingApprovals = mount.querySelector('#copilot-floating-approvals');
  const copilotDockHost = mount.querySelector('#copilot-dock-host');
  const copilotModalHost = mount.querySelector('#copilot-modal-host');
  const errorBanner = mount.querySelector('#error-banner');
  const presetBadge = mount.querySelector('#preset-badge');

  const btnGridBoxToggle = mount.querySelector('#btn-gridbox-toggle');
  const btnAutoBox = mount.querySelector('#btn-autobox');
  const btnBlindBox = mount.querySelector('#btn-blindbox');
  const btnExportBoxJson = mount.querySelector('#btn-export-box-json');
  const btnExportConfigTxt = mount.querySelector('#btn-export-config-txt');
  const paddingInput = mount.querySelector('#gridbox-padding');
  const gridboxSummaryLine = mount.querySelector('#gridbox-summary-line');
  const gridboxCoordsDetails = mount.querySelector('#gridbox-coords-details');

  const btnDockModeSingle = mount.querySelector('#btn-dock-mode-single');
  const btnDockModeBatch = mount.querySelector('#btn-dock-mode-batch');
  const dockModeBatchPill = mount.querySelector('#dock-mode-batch-pill');
  const dockInputsTitle = mount.querySelector('#dock-inputs-title');
  const dockSingleLigandRow = mount.querySelector('#dock-single-ligand-row');
  const ligandLibTableWrap = mount.querySelector('#ligand-lib-table-wrap');
  const dockEngineTitle = mount.querySelector('#dock-engine-title');
  const dockCnnDeviceField = mount.querySelector('#dock-cnn-device-field');
  const dockCpuBudgetField = mount.querySelector('#dock-cpu-budget-field');
  const dockThreadsSelect = mount.querySelector('#dock-threads-select');
  const dockBatchTuningWrap = mount.querySelector('#dock-batch-tuning-wrap');
  const dockBatchJobsField = mount.querySelector('#dock-batch-jobs-field');
  const dockBatchEngineSummary = mount.querySelector('#dock-batch-engine-summary');
  const dockAdvancedDetails = mount.querySelector('#dock-advanced-details');
  const dockSingleRunWrap = mount.querySelector('#dock-single-run-wrap');
  const cardDockBatch = mount.querySelector('#card-dock-batch');

  const btnRunDocking = mount.querySelector('#btn-run-docking');
  const dockProgressPanel = mount.querySelector('#dock-progress-panel');
  const dockProgressStage = mount.querySelector('#dock-progress-stage');
  const dockProgressPct = mount.querySelector('#dock-progress-pct');
  const dockProgressElapsed = mount.querySelector('#dock-progress-elapsed');
  const dockProgressFill = mount.querySelector('#dock-progress-fill');
  const dockProgressNote = mount.querySelector('#dock-progress-note');
  const dockProgressSteps = mount.querySelector('#dock-progress-steps');
  const dockKiteBinSection = mount.querySelector('#dock-kite-bin-section');
  const dockDiscoveredBinSelect = mount.querySelector('#dock-discovered-bin');
  const dockKiteBinInput = mount.querySelector('#dock-kite-bin-path');
  const btnBrowseKiteBin = mount.querySelector('#btn-browse-kite-bin');
  const dockCapInfo = mount.querySelector('#dock-cap-info');
  const dockEngineInstallerSlot = mount.querySelector('#dock-engine-installer-slot');
  const dockManagedEnginesSlot = mount.querySelector('#dock-managed-engines-slot');
  const btnRefreshEngineRegistry = mount.querySelector('#btn-refresh-engine-registry');
  const dockRegistryRefreshStatus = mount.querySelector('#dock-registry-refresh-status');
  let engineCatalog = [];
  const engineInstallProgress = new Map();
  let engineRegistryRefreshing = false;
  let kiteMmffPreparing = false;
  let engineInstallerAttentionTimer = null;
  const btnApexDoctor = mount.querySelector('#btn-apex-doctor');
  const btnApexCalibrate = mount.querySelector('#btn-apex-calibrate');
  const btnApexCite = mount.querySelector('#btn-apex-cite');
  const btnApexLicenses = mount.querySelector('#btn-apex-licenses');
  const apexDiagDetails = mount.querySelector('#apex-diag-details');
  const apexDiagSummary = mount.querySelector('#apex-diag-summary');
  const apexDiagOutput = mount.querySelector('#apex-diag-output');
  const cardDockEngineHome = mount.querySelector('#card-dock-engine-home');
  const cardDockEngine = mount.querySelector('#card-dock-engine');
  const dockLigandSelect = mount.querySelector('#dock-ligand-select');
  const dockPipelineSelect = mount.querySelector('#dock-pipeline-select');
  const dockModePresetSection = mount.querySelector('#dock-mode-preset-section');
  const dockCompSectionLabel = mount.querySelector('#dock-comp-section-label');
  const dockActiveGenerators = mount.querySelector('#dock-active-generators');
  const btnDockScorerBase = mount.querySelector('#btn-dock-scorer-base');
  const btnDockScorerVinardo = mount.querySelector('#btn-dock-scorer-vinardo');
  const btnDockScorerBoltzHybrid = mount.querySelector('#btn-dock-scorer-boltz-hybrid');
  const btnDockScorerBoltzStd = mount.querySelector('#btn-dock-scorer-boltz-std');
  const dockAffinityDetails = mount.querySelector('#dock-affinity-details');
  const dockVinaControls = mount.querySelector('#dock-vina-controls');
  const dockVinaScoringSelect = mount.querySelector('#dock-vina-scoring-select');
  const dockAdgpuControls = mount.querySelector('#dock-adgpu-controls');
  const dockAdgpuDevnumSelect = mount.querySelector('#dock-adgpu-devnum-select');
  const dockAdgpuNrunInput = mount.querySelector('#dock-adgpu-nrun-input');
  const dockAutogridBinInput = mount.querySelector('#dock-autogrid-bin-path');
  const btnBrowseAutogridBin = mount.querySelector('#btn-browse-autogrid-bin');
  const dockExhaustivenessInput = mount.querySelector('#dock-exhaustiveness-input');
  const dockVinaBinInput = mount.querySelector('#dock-vina-bin-path');
  const btnBrowseVinaBin = mount.querySelector('#btn-browse-vina-bin');
  const dockModesInput = mount.querySelector('#dock-modes-input');
  const dockAllPosesChk = mount.querySelector('#dock-all-poses-chk');
  const dockSeedInput =
    (isWasmWeb && mount.querySelector('#dock-wasm-seed-input')) ||
    mount.querySelector('#dock-seed-input');
  const dockSeedLabel = mount.querySelector('#dock-seed-label');
  const dockSeedHint = mount.querySelector('#dock-seed-hint');
  const dockDeviceSelect = mount.querySelector('#dock-device-select');
  const dockResourcesSelect = mount.querySelector('#dock-resources-select');
  const dockPocketFormatSelect = mount.querySelector('#dock-pocket-format');
  const dockTimeoutInput = mount.querySelector('#dock-timeout-input');
  const dockUseCalibrationChk = mount.querySelector('#dock-use-calibration');
  const dockCalibrationWrap = mount.querySelector('#dock-calibration-wrap');
  const dockCalibrationPathInput = mount.querySelector('#dock-calibration-path');
  const dockGninaPdbqtHint = mount.querySelector('#dock-gnina-pdbqt-hint');
  const dockPassCnnPdbChk = mount.querySelector('#dock-pass-cnn-pdb');
  const dockOrtDylibInput = mount.querySelector('#dock-ort-dylib');
  const dockCudaDevicesInput = mount.querySelector('#dock-cuda-devices');
  const dockCnnModelDirInput = mount.querySelector('#dock-cnn-model-dir');
  const dockMmff94DataInput = mount.querySelector('#dock-mmff94-data');

  const apexScoreBadge = mount.querySelector('#apex-score-badge');
  const diagPosesSdfBadge = mount.querySelector('#diag-poses-sdf-badge');
  const btnDiagPosesSdf = mount.querySelector('#btn-diag-poses-sdf');
  const btnDiagPosesClear = mount.querySelector('#btn-diag-poses-clear');
  const diagPosesSdfInput = mount.querySelector('#diag-poses-sdf-input');
  const diagRecPdbqtBadge = mount.querySelector('#diag-rec-pdbqt-badge');
  const btnDiagRecPdbqt = mount.querySelector('#btn-diag-rec-pdbqt');
  const btnDiagRecClear = mount.querySelector('#btn-diag-rec-clear');
  const diagRecPdbqtInput = mount.querySelector('#diag-rec-pdbqt-input');
  const btnApexScore = mount.querySelector('#btn-apex-score');
  const btnApexScoreRef = mount.querySelector('#btn-apex-score-ref');
  const btnApexTypeRaw = mount.querySelector('#btn-apex-type-raw');
  const diagExpectedJsonInput = mount.querySelector('#diag-expected-json');
  const diagActualJsonInput = mount.querySelector('#diag-actual-json');
  const diagScoreTolInput = mount.querySelector('#diag-score-tol');
  const btnApexVerifyScores = mount.querySelector('#btn-apex-verify-scores');
  const apexScoreResults = mount.querySelector('#apex-score-results');

  const dockRunMeta = mount.querySelector('#dock-run-meta');
  const dockFallbackBanner = mount.querySelector('#dock-fallback-banner');
  const dockPoolCounts = mount.querySelector('#dock-pool-counts');
  const dockRedockBar = mount.querySelector('#dock-redock-bar');
  const dockRedockCrystalLabel = mount.querySelector('#dock-redock-crystal-label');
  const dockRedockPoseLabel = mount.querySelector('#dock-redock-pose-label');
  const dockCrystalColor = mount.querySelector('#dock-crystal-color');
  const dockPoseColor = mount.querySelector('#dock-pose-color');
  const dockRedockRmsdBadge = mount.querySelector('#dock-redock-rmsd');
  const dockLigandStyleSelect = mount.querySelector('#dock-ligand-style-select');
  const dockRmsdTh = mount.querySelector('#dock-rmsd-th');
  const btnToggleCrystalOverlay = mount.querySelector('#btn-toggle-crystal-overlay');
  const btnAnalyzeCrystalOverlay = mount.querySelector('#btn-analyze-crystal-overlay');
  const analyzeLigandTargetBar = mount.querySelector('#analyze-ligand-target-bar');
  const btnAnalyzeTargetPose = mount.querySelector('#btn-analyze-target-pose');
  const btnAnalyzeTargetCrystal = mount.querySelector('#btn-analyze-target-crystal');
  const repLigandBtn = mount.querySelector('#rep-ligand');
  const repCrystalLigandBtn = mount.querySelector('#rep-crystal-ligand');
  const analyzeLigandStyleLabel = mount.querySelector('#analyze-ligand-style-label');
  const analyzeLigandMaterial = mount.querySelector('#analyze-ligand-material');
  const analyzeLigandColormode = mount.querySelector('#analyze-ligand-colormode');
  const analyzeLigandColor = mount.querySelector('#analyze-ligand-color');
  const analyzeCrystalAppearance = mount.querySelector('#analyze-crystal-appearance');
  const analyzeCrystalStyle = mount.querySelector('#analyze-crystal-style');
  const analyzeCrystalMaterial = mount.querySelector('#analyze-crystal-material');
  const analyzeCrystalColormode = mount.querySelector('#analyze-crystal-colormode');
  const analyzeCrystalColor = mount.querySelector('#analyze-crystal-color');
  const dockPoseBreakdown = mount.querySelector('#dock-pose-breakdown');
  const dockArtifactsBar = mount.querySelector('#dock-artifacts-bar');
  const molstarLegendEl = mount.querySelector('#molstar-legend');

  const prepWaterMode = mount.querySelector('#prep-water-mode');
  const prepCofactorMode = mount.querySelector('#prep-cofactor-mode');
  const prepMetalMode = mount.querySelector('#prep-metal-mode');
  const prepProtonationMode = mount.querySelector('#prep-protonation-mode');
  const prepFlexMode = mount.querySelector('#prep-flex-mode');
  const prepFlexResidues = mount.querySelector('#prep-flex-residues');
  const prepLigStripH = mount.querySelector('#prep-lig-strip-h');
  const prepLigCharges = mount.querySelector('#prep-lig-charges');
  const prepLigTorsion = mount.querySelector('#prep-lig-torsion');
  const prepLigCoordMode = mount.querySelector('#prep-lig-coord-mode');
  const prepLigStripHNote = mount.querySelector('#prep-lig-strip-h-note');
  const prepLigAllowLossyStereoH = mount.querySelector('#prep-lig-allow-lossy-stereo-h');
  const prepHetDecisionsEl = mount.querySelector('#prep-het-decisions');
  const prepChemicalAuditEl = mount.querySelector('#prep-chemical-audit');
  const dockStereoConfirmBox = mount.querySelector('#dock-stereo-confirm-box');
  const batchRowErrorDetail = mount.querySelector('#batch-row-error-detail');
  let workbenchInitialized = false;
  let prepAtomChargeOverrides = {};
  let latestPrepProtocolVersion = 'prep-v2-chemgraph';
  let latestPrepUserOverrideCount = 0;

  function computeBenchmarkScopeState() {
    const protoOk = latestPrepProtocolVersion === 'prep-v2-chemgraph';
    const pipeline = String(dockPipeline || 'dock').toLowerCase();
    const scoring = String(dockVinaScoringSelect?.value || 'vina').toLowerCase();
    const prot = String(prepProtonationMode?.value || 'physiological_ph74').toLowerCase();
    const exh = Number(dockExhaustivenessInput?.value ?? 8);
    const overrides = Math.max(latestPrepUserOverrideCount, Object.keys(prepAtomChargeOverrides).length);
    const reasons = [];
    if (!protoOk) reasons.push(`protocol=${latestPrepProtocolVersion}`);
    if (pipeline !== 'vina') reasons.push(`engine=${pipeline}`);
    if (scoring !== 'vina' && scoring !== 'vina_empirical') reasons.push(`scoring=${scoring}`);
    if (prot !== 'physiological_ph74') reasons.push(`pH=${prot}`);
    if (!Number.isFinite(exh) || exh < 8) reasons.push(`exh=${Number.isFinite(exh) ? exh : '?'}<8`);
    if (overrides > 0) reasons.push(`${overrides} user FC override${overrides === 1 ? '' : 's'}`);
    return {
      inScope: reasons.length === 0,
      reasons,
    };
  }

  function refreshLigandAuditTargetNote() {
    const noteEl = mount.querySelector('#prep-audit-external-target-note');
    if (!noteEl) return;
    const lid = String(dockTargetLigandId || dockLigandSelect?.value || '').trim();
    if (!lid || lid === TARGET_SELECTED_LIBRARY_BATCH) {
      noteEl.style.display = 'none';
      noteEl.textContent = '';
      return;
    }
    const item = ligandLibraryItems.find((it) => it.ligand_id === lid);
    const label = item ? `${item.name || lid} (${item.heavy_atom_count ?? '?'} heavy · ${String(item.format || 'SDF').toUpperCase()})` : lid;
    noteEl.style.display = 'block';
    noteEl.textContent = `Selected Target Ligand: ${label} — prepared with the same prep-v2-chemgraph rules at docking time (atom audit below previews the bound crystal ligand).`;
  }

  function refreshPrepBenchmarkScopePill() {
    const pill = prepChemicalAuditEl?.querySelector?.('#prep-audit-benchmark-pill');
    if (!pill) return;
    const { inScope, reasons } = computeBenchmarkScopeState();
    if (inScope) {
      pill.textContent = 'Astex85 · Vina 1.2.7: 76.5% Top-1 · 98.8% PB-Valid';
      pill.title =
        'Protocol-scoped benchmark: AutoDock Vina v1.2.7 + prep-v2-chemgraph on Astex85 (85 complexes × 3 seeds, exh=8, pad=4 Å, pH 7.4): 76.5% Top-1 ≤ 2.0 Å (+3.2 pp vs v0.3.24), 93.3% Top-5, 98.8% PB-Valid (84/84 completed, 1 fail-closed VO4 kept in denominator).';
      pill.style.background = '#eff6ff';
      pill.style.borderColor = '#bfdbfe';
      pill.style.color = '#1d4ed8';
      pill.dataset.benchmarkScope = 'in_scope';
    } else {
      pill.textContent = 'Custom protocol (outside Astex85 Vina 1.2.7 / pH 7.4 scope)';
      pill.title = `Current protocol deviates from the Astex85 benchmark scope (${reasons.join(', ')}). Re-select AutoDock Vina + vina scoring + pH 7.4 + exh >= 8 without overrides to restore the protocol-scoped Astex85 benchmark badge.`;
      pill.style.background = '#fffbeb';
      pill.style.borderColor = '#fcd34d';
      pill.style.color = '#92400e';
      pill.dataset.benchmarkScope = 'out_of_scope';
    }
  }

  function notifyDockingSettingsChanged(reason) {
    refreshPrepBenchmarkScopePill();
    if (workbenchInitialized) {
      onDockingSettingsChange?.(reason);
    }
  }
  const prepSummaryMeta = mount.querySelector('#prep-summary-meta');

  const btnSendToStudio = mount.querySelector('#btn-send-to-studio');
  const btnSyncFromMolstar = mount.querySelector('#btn-sync-from-molstar');
  const btnLevelStudioCamera = mount.querySelector('#btn-level-studio-camera');
  const btnStudioFullView = mount.querySelector('#btn-studio-full-view');
  const btnStudioPocketView = mount.querySelector('#btn-studio-pocket-view');
  const btnStudioRevealPocket = mount.querySelector('#btn-studio-reveal-pocket');
  const btnStudioRestoreCam = mount.querySelector('#btn-studio-restore-cam');
  const studioRevealNotice = mount.querySelector('#studio-reveal-notice');
  const studioRevealNoticeText = mount.querySelector('#studio-reveal-notice-text');
  const btnStudioRevealExposeLigand = mount.querySelector('#btn-studio-reveal-expose-ligand');
  const btnStudioRevealDismiss = mount.querySelector('#btn-studio-reveal-dismiss');
  const studioBgCustomColor = mount.querySelector('#studio-bg-custom-color');
  const studioGuidesOverlay = mount.querySelector('#studio-guides-overlay');
  const studioAbOverlay = mount.querySelector('#studio-ab-overlay');
  const studioAbImgA = mount.querySelector('#studio-ab-img-a');
  const studioAbImgB = mount.querySelector('#studio-ab-img-b');
  const studioAbDivider = mount.querySelector('#studio-ab-divider');
  const studioBrowserHandoffBox = mount.querySelector('#studio-browser-handoff-box');
  const btnOpenBrowserStudio = mount.querySelector('#btn-open-browser-studio');
  const studioBrowserUrlRow = mount.querySelector('#studio-browser-url-row');
  const studioBrowserUrlInput = mount.querySelector('#studio-browser-url-input');
  const btnCopyBrowserUrl = mount.querySelector('#btn-copy-browser-url');
  const studioBrowserStatus = mount.querySelector('#studio-browser-status');
  const diagStudioBackendPref = mount.querySelector('#diag-studio-backend-pref');
  const btnApplyStudioBackend = mount.querySelector('#btn-apply-studio-backend');
  if (diagStudioBackendPref) {
    try {
      const savedPref = globalThis.localStorage?.getItem?.('kite.studioBackendPref') || 'auto';
      diagStudioBackendPref.value = savedPref === 'webgl2' ? 'webgl2' : 'auto';
    } catch {
      diagStudioBackendPref.value = 'auto';
    }
  }
  btnApplyStudioBackend?.addEventListener('click', () => {
    const nextPref = diagStudioBackendPref?.value === 'webgl2' ? 'webgl2' : 'auto';
    try {
      globalThis.localStorage?.setItem?.('kite.studioBackendPref', nextPref);
    } catch {
      // ignore storage restrictions
    }
    try {
      globalThis.location?.reload?.();
    } catch {
      // ignore in headless test environments
    }
  });
  const blenderStatusBadge = mount.querySelector('#blender-status-badge');
  const blenderPathInfo = mount.querySelector('#blender-path-info');
  const blenderBinInput = mount.querySelector('#blender-bin-path');
  const btnBrowseBlenderBin = mount.querySelector('#btn-browse-blender-bin');
  const btnDetectBlender = mount.querySelector('#btn-detect-blender');
  const btnOpenBlenderStudio = mount.querySelector('#btn-open-blender-studio');
  const btnBlenderOpenViewport = mount.querySelector('#btn-blender-open-viewport');
  const blenderProgressBox = mount.querySelector('#blender-progress-box');
  const blenderProgressStage = mount.querySelector('#blender-progress-stage');
  const blenderProgressPct = mount.querySelector('#blender-progress-pct');
  const blenderProgressFill = mount.querySelector('#blender-progress-fill');
  let detectedBlenderPath = null;
  const btnFocusLigand = mount.querySelector('#btn-focus-ligand');

  const resLabelsBadge = mount.querySelector('#res-labels-badge');
  const resLabelFormat = mount.querySelector('#res-label-format');
  const resLabelStyle = mount.querySelector('#res-label-style');
  const resLabelSize = mount.querySelector('#res-label-size');
  const resLabelCustomWrap = mount.querySelector('#res-label-custom-wrap');
  const resLabelCustomTemplate = mount.querySelector('#res-label-custom-template');
  const resLabelStudioSync = mount.querySelector('#res-label-studio-sync');
  const btnRlabelPinSelected = mount.querySelector('#btn-rlabel-pin-selected');
  const btnRlabelClearPinned = mount.querySelector('#btn-rlabel-clear-pinned');

  const studioBgSelect = mount.querySelector('#studio-bg-select');
  const studioLightingSelect = mount.querySelector('#studio-lighting-select');
  const studioAoSlider = mount.querySelector('#studio-ao-slider');
  const studioAoVal = mount.querySelector('#studio-ao-val');
  const studioCastShadows = mount.querySelector('#studio-cast-shadows');
  const studioShadowStrength = mount.querySelector('#studio-shadow-strength');
  const studioShadowStrengthVal = mount.querySelector('#studio-shadow-strength-val');
  const studioIncludeLabels = mount.querySelector('#studio-include-labels');
  const studioAnnotationsQuick = mount.querySelector('#studio-annotations-quick');
  const studioAnnotSummary = mount.querySelector('#studio-annot-summary');
  const studioRlabelStyle = mount.querySelector('#studio-rlabel-style');
  const studioRlabelSize = mount.querySelector('#studio-rlabel-size');
  const btnStudioResetLabelOffsets = mount.querySelector('#btn-studio-reset-label-offsets');
  const manualLightRigCtrl = createManualLightRigController({
    mount,
    getAppearance: () => resolveEffectiveStudioAppearance(sceneAppearanceState, { forEngine: false }),
    onUpdateLightRig: (nextRig) => {
      if (sceneAppearanceState.studioMode === 'artistic') {
        sceneAppearanceState.artisticProfile = normalizeArtisticProfile({
          ...sceneAppearanceState.artisticProfile,
          lightRig: nextRig,
        });
      } else {
        sceneAppearanceState.lightRig = nextRig;
      }
      emitSceneAppearanceChange();
    },
  });
  const studioArtisticCtrl = createStudioArtisticPanelController({
    mount,
    getAppearance: () => sceneAppearanceState,
    onSwitchMode: (targetMode) => {
      if (typeof onStudioModeChange === 'function') {
        onStudioModeChange(targetMode);
      } else {
        sceneAppearanceState = switchStudioModeInAppearance(sceneAppearanceState, targetMode);
        emitSceneAppearanceChange();
      }
    },
    onSelectStyle: (styleId, opts) => {
      if (typeof onArtisticStyleChange === 'function') {
        onArtisticStyleChange(styleId, opts);
      } else {
        sceneAppearanceState = applyArtisticStyleToAppearance(sceneAppearanceState, styleId, opts);
        emitSceneAppearanceChange();
      }
    },
    onPatchArtisticProfile: (nextProfile) => {
      const normalizedProfile = normalizeArtisticProfile(nextProfile);
      sceneAppearanceState = normalizeSceneAppearance({
        ...sceneAppearanceState,
        studioMode: 'artistic',
        surfaceCarve: normalizedProfile.carveLigandCavity ? sceneAppearanceState.surfaceCarve : 'none',
        artisticProfile: normalizedProfile,
      });
      emitSceneAppearanceChange();
    },
    onResetScientific: () => {
      sceneAppearanceState = resetScientificModeInAppearance(sceneAppearanceState);
      emitSceneAppearanceChange();
    },
    onResetArtistic: () => {
      sceneAppearanceState = resetArtisticModeInAppearance(sceneAppearanceState);
      emitSceneAppearanceChange();
    },
    onShowHiddenLigand: () => {
      const nextArt = normalizeArtisticProfile(sceneAppearanceState.artisticProfile);
      nextArt.componentVisibility = { ...nextArt.componentVisibility, ligand: true };
      nextArt.userTouchedVisibility = true;
      sceneAppearanceState = normalizeSceneAppearance({
        ...sceneAppearanceState,
        studioMode: 'artistic',
        artisticProfile: nextArt,
      });
      emitSceneAppearanceChange();
    },
    onRecallLegacyCinematic: () => {
      sceneAppearanceState = recallLegacyCinematicInArtistic(sceneAppearanceState);
      emitSceneAppearanceChange();
    },
    onSelectClassicPreset: (presetId) => {
      sceneAppearanceState = recallLegacyCinematicInArtistic(sceneAppearanceState, presetId);
      emitSceneAppearanceChange();
    },
    onApplyClassicSubPreset: (componentId, materialId, subPresetId) => {
      sceneAppearanceState = applyClassicSubPresetInArtistic(sceneAppearanceState, componentId, materialId, subPresetId);
      emitSceneAppearanceChange();
    },
    onEditInFreestyle: () => {
      sceneAppearanceState = enterFreestyleModeInAppearance(sceneAppearanceState, { entryMode: 'current-look' });
      emitSceneAppearanceChange();
    },
    onStepWindPhase: (phaseSec) => {
      onArtisticWindPhase?.(phaseSec);
    },
  });
  studioArtisticCtrl.bind();

  function renderStudioGuidesOverlay(guideId) {
    if (!studioGuidesOverlay) return;
    if (!guideId || guideId === 'none') {
      studioGuidesOverlay.style.display = 'none';
      studioGuidesOverlay.innerHTML = '';
      return;
    }
    const stroke = 'rgba(255,255,255,0.48)';
    let lines = '';
    if (guideId === 'thirds') {
      lines =
        `<line x1="33.33" y1="0" x2="33.33" y2="100" stroke="${stroke}" stroke-width="0.25"/>` +
        `<line x1="66.67" y1="0" x2="66.67" y2="100" stroke="${stroke}" stroke-width="0.25"/>` +
        `<line x1="0" y1="33.33" x2="100" y2="33.33" stroke="${stroke}" stroke-width="0.25"/>` +
        `<line x1="0" y1="66.67" x2="100" y2="66.67" stroke="${stroke}" stroke-width="0.25"/>`;
    } else if (guideId === 'golden') {
      lines =
        `<line x1="38.2" y1="0" x2="38.2" y2="100" stroke="${stroke}" stroke-width="0.25"/>` +
        `<line x1="61.8" y1="0" x2="61.8" y2="100" stroke="${stroke}" stroke-width="0.25"/>` +
        `<line x1="0" y1="38.2" x2="100" y2="38.2" stroke="${stroke}" stroke-width="0.25"/>` +
        `<line x1="0" y1="61.8" x2="100" y2="61.8" stroke="${stroke}" stroke-width="0.25"/>`;
    } else if (guideId === 'center-cross') {
      lines =
        `<line x1="50" y1="0" x2="50" y2="100" stroke="${stroke}" stroke-width="0.22" stroke-dasharray="1.5 1.5"/>` +
        `<line x1="0" y1="50" x2="100" y2="50" stroke="${stroke}" stroke-width="0.22" stroke-dasharray="1.5 1.5"/>` +
        `<circle cx="50" cy="50" r="3" fill="none" stroke="${stroke}" stroke-width="0.25"/>`;
    } else if (guideId === 'safe-frame') {
      lines = `<rect x="6" y="6" width="88" height="88" fill="none" stroke="${stroke}" stroke-width="0.3" stroke-dasharray="2 1.5"/>`;
    }
    studioGuidesOverlay.innerHTML = lines;
    studioGuidesOverlay.style.display = 'block';
  }

  function renderStudioAbCompareOverlay({ mode = 'off', snapA = null, snapB = null, splitPos = 0.5 } = {}) {
    if (!studioAbOverlay || !studioAbImgA || !studioAbImgB || !studioAbDivider) return;
    if (mode === 'off' || (!snapA && !snapB)) {
      studioAbOverlay.style.display = 'none';
      return;
    }
    const pct = Math.max(5, Math.min(95, Math.round(Number(splitPos || 0.5) * 100)));
    studioAbOverlay.style.display = 'block';
    if (mode === 'a') {
      studioAbImgA.src = snapA || '';
      studioAbImgA.style.display = snapA ? 'block' : 'none';
      studioAbImgA.style.clipPath = 'none';
      studioAbImgB.style.display = 'none';
      studioAbDivider.style.display = 'none';
    } else if (mode === 'b') {
      studioAbImgA.style.display = 'none';
      studioAbImgB.src = snapB || '';
      studioAbImgB.style.display = snapB ? 'block' : 'none';
      studioAbImgB.style.clipPath = 'none';
      studioAbDivider.style.display = 'none';
    } else {
      studioAbImgA.src = snapA || '';
      studioAbImgA.style.display = snapA ? 'block' : 'none';
      studioAbImgA.style.clipPath = `inset(0 ${100 - pct}% 0 0)`;
      studioAbImgB.src = snapB || '';
      studioAbImgB.style.display = snapB ? 'block' : 'none';
      studioAbImgB.style.clipPath = `inset(0 0 0 ${pct}%)`;
      studioAbDivider.style.display = 'block';
      studioAbDivider.style.left = `${pct}%`;
    }
  }

  let lastStudioEngineState = null;
  const studioFreestyleCtrl = createStudioFreestylePanelController({
    mount,
    getAppearance: () => sceneAppearanceState,
    getChainIds: () => {
      const chains = [...new Set([...sequenceResidueMap.values()].map((r) => r?.chain).filter(Boolean))];
      return chains.length ? chains : ['A'];
    },
    getSelectedResidues: () => [...selectedResiduesList],
    getEngineState: () => lastStudioEngineState,
    captureCanvasDataUrl: () => onFreestyleCaptureCanvasDataUrl?.() || null,
    captureCameraSnapshot: () => onFreestyleCaptureCameraSnapshot?.() || null,
    onApplyCameraSnapshot: (snap) => onFreestyleApplyCameraSnapshot?.(snap),
    onSwitchSubMode: (subMode) => {
      sceneAppearanceState = switchArtisticSubModeInAppearance(sceneAppearanceState, subMode, {
        entryMode: sceneAppearanceState?.artisticProfile?.freestyle ? 'resume' : 'current-look',
      });
      emitSceneAppearanceChange();
    },
    onEnterFreestyle: (entryMode) => {
      sceneAppearanceState = enterFreestyleModeInAppearance(sceneAppearanceState, { entryMode });
      emitSceneAppearanceChange();
    },
    onCommitDraft: (nextDraft, { markDirty = true } = {}) => {
      sceneAppearanceState = patchFreestyleDraftInAppearance(sceneAppearanceState, nextDraft, { markDirty });
      emitSceneAppearanceChange();
    },
    onLoadCustomHdri: (dataUrl, filename) => onFreestyleLoadCustomHdri?.(dataUrl, filename),
    onToggleClickToFocus: (armed, onPicked) => onFreestyleToggleClickToFocus?.(armed, onPicked),
    onSetCameraRoll: (deg) => onFreestyleSetCameraRoll?.(deg),
    onSetCameraGuides: (guideId) => renderStudioGuidesOverlay(guideId),
    onSetAbCompareOverlay: (cfg) => renderStudioAbCompareOverlay(cfg),
    onFullView: () => onStudioFullView?.(),
    onPocketView: () => onStudioPocketView?.(),
    onRevealPocket: () => onStudioRevealPocket?.(),
    onRestoreView: () => onStudioRestorePreReveal?.(),
    onLevelCamera: () => onLevelStudioCamera?.(),
    onExportPng: (opts) => onFreestyleExportPng?.(opts),
    onExportAuxPasses: (opts) => onFreestyleExportAuxPasses?.(opts),
    onStepWindPhase: (phaseSec) => onArtisticWindPhase?.(phaseSec),
    onToggleWideInspector: (isWide) => {
      const targetW = isWide ? Math.max(currentInspectorWidth, 560) : INSPECTOR_DEFAULT_WIDTH;
      applyInspectorWidth(targetW, { persist: false, notify: true });
    },
  });
  studioFreestyleCtrl.bind();
  const surfaceModeSelect = mount.querySelector('#surface-mode-select');
  const surfaceColormodeSelect = mount.querySelector('#surface-colormode-select');
  const surfaceQualitySelect = mount.querySelector('#surface-quality-select');
  const surfaceProbeInput = mount.querySelector('#surface-probe-input');
  const surfaceSmoothInput = mount.querySelector('#surface-smooth-input');
  const surfaceSmoothVal = mount.querySelector('#surface-smooth-val');
  const surfaceSasaReadout = mount.querySelector('#surface-sasa-readout');
  const cartoonQualitySelect = mount.querySelector('#cartoon-quality-select');
  const cartoonSmoothInput = mount.querySelector('#cartoon-smooth-input');
  const cartoonSmoothVal = mount.querySelector('#cartoon-smooth-val');
  const ligandSurfaceControls = mount.querySelector('#ligand-surface-controls');
  const ligandSurfaceMode = mount.querySelector('#ligand-surface-mode');
  const ligandSurfaceColormode = mount.querySelector('#ligand-surface-colormode');
  const ligandSurfaceOpacity = mount.querySelector('#ligand-surface-opacity');
  const ligandSurfaceOpacityVal = mount.querySelector('#ligand-surface-opacity-val');
  const studioPresetApplyVis = mount.querySelector('#studio-preset-apply-vis');
  const compMatCardTitle = mount.querySelector('#comp-mat-card-title');
  const btnCompMatLabToggle = mount.querySelector('#btn-comp-mat-lab-toggle');
  const compMatCardBody = mount.querySelector('#comp-mat-card-body');
  const blenderCardDesc = mount.querySelector('#blender-card-desc');
  const studioPresetsCardTitle = mount.querySelector('#studio-presets-card-title');
  let compMatLabExpandedInArtistic = false;
  btnCompMatLabToggle?.addEventListener('click', () => {
    compMatLabExpandedInArtistic = !compMatLabExpandedInArtistic;
    syncAppearanceControls();
  });
  const compTuneTitle = mount.querySelector('#comp-tune-title');
  const compTuneSubpresetsBox = mount.querySelector('#comp-tune-subpresets');
  const compTuneSubpresetTitle = mount.querySelector('#comp-tune-subpreset-title');
  const compTuneApplyColor = mount.querySelector('#comp-tune-apply-color');
  const compTuneSubpresetSelect = mount.querySelector('#comp-tune-subpreset-select');
  const compTuneSubpresetChips = mount.querySelector('#comp-tune-subpreset-chips');
  const compTuneColormode = mount.querySelector('#comp-tune-colormode');
  const compTuneRoughness = mount.querySelector('#comp-tune-roughness');
  const compTuneRoughnessVal = mount.querySelector('#comp-tune-roughness-val');
  const compTuneMetalnessField = mount.querySelector('#comp-tune-metalness-field');
  const compTuneMetalness = mount.querySelector('#comp-tune-metalness');
  const compTuneMetalnessVal = mount.querySelector('#comp-tune-metalness-val');
  const compTuneOpacity = mount.querySelector('#comp-tune-opacity');
  const compTuneOpacityVal = mount.querySelector('#comp-tune-opacity-val');
  const compTuneScaleField = mount.querySelector('#comp-tune-scale-field');
  const compTuneScale = mount.querySelector('#comp-tune-scale');
  const compTuneScaleVal = mount.querySelector('#comp-tune-scale-val');
  const compTuneIorField = mount.querySelector('#comp-tune-ior-field');
  const compTuneIor = mount.querySelector('#comp-tune-ior');
  const compTuneIorVal = mount.querySelector('#comp-tune-ior-val');
  const compTuneGlassOptics = mount.querySelector('#comp-tune-glass-optics');
  const compTuneFresnel = mount.querySelector('#comp-tune-fresnel');
  const compTuneFresnelVal = mount.querySelector('#comp-tune-fresnel-val');
  const compTuneTransmission = mount.querySelector('#comp-tune-transmission');
  const compTuneTransmissionVal = mount.querySelector('#comp-tune-transmission-val');
  const compTuneThickness = mount.querySelector('#comp-tune-thickness');
  const compTuneThicknessVal = mount.querySelector('#comp-tune-thickness-val');
  const compTuneDispersion = mount.querySelector('#comp-tune-dispersion');
  const compTuneDispersionVal = mount.querySelector('#comp-tune-dispersion-val');
  const compTuneCartoonGeom = mount.querySelector('#comp-tune-cartoon-geom');
  const studioCartoonQuality = mount.querySelector('#studio-cartoon-quality');
  const studioCartoonSmooth = mount.querySelector('#studio-cartoon-smooth');
  const studioCartoonSmoothVal = mount.querySelector('#studio-cartoon-smooth-val');
  const studioCartoonReadout = mount.querySelector('#studio-cartoon-readout');
  const compTuneSurfaceGeom = mount.querySelector('#comp-tune-surface-geom');
  const studioSurfaceMode = mount.querySelector('#studio-surface-mode');
  const studioSurfaceColormode = mount.querySelector('#studio-surface-colormode');
  const studioSurfaceQuality = mount.querySelector('#studio-surface-quality');
  const studioSurfaceProbe = mount.querySelector('#studio-surface-probe');
  const studioSurfaceSmooth = mount.querySelector('#studio-surface-smooth');
  const studioSurfaceSmoothVal = mount.querySelector('#studio-surface-smooth-val');
  const studioSurfaceReadout = mount.querySelector('#studio-surface-readout');
  const compTuneLigandGeom = mount.querySelector('#comp-tune-ligand-geom');
  const studioLigandStyle = mount.querySelector('#studio-ligand-style');
  const studioLigandSurfaceMode = mount.querySelector('#studio-ligand-surface-mode');
  const studioLigandSurfaceColormode = mount.querySelector('#studio-ligand-surface-colormode');
  const studioLigandSurfaceOpacity = mount.querySelector('#studio-ligand-surface-opacity');
  const studioLigandSurfaceOpacityVal = mount.querySelector('#studio-ligand-surface-opacity-val');
  const compTuneCrystalGeom = mount.querySelector('#comp-tune-crystal-geom');
  const studioCrystalLigandStyle = mount.querySelector('#studio-crystal-ligand-style');

  const sequenceStripBar = mount.querySelector('#sequence-strip-bar');
  const seqChainSelect = mount.querySelector('#seq-chain-select');
  const btnSeqPocketOnly = mount.querySelector('#btn-seq-pocket-only');
  const seqSearchInput = mount.querySelector('#seq-search-input');
  const seqStatusBadge = mount.querySelector('#seq-status-badge');
  const btnSeqToggle = mount.querySelector('#btn-seq-toggle');
  const sequenceResiduesEl = mount.querySelector('#sequence-residues');

  const btnMeasureOff = mount.querySelector('#btn-measure-off');
  const btnMeasureDist = mount.querySelector('#btn-measure-dist');
  const btnMeasureAngle = mount.querySelector('#btn-measure-angle');
  const btnMeasureDihedral = mount.querySelector('#btn-measure-dihedral');
  const btnMeasureClear = mount.querySelector('#btn-measure-clear');
  const btnMeasureExportCsv = mount.querySelector('#btn-measure-export-csv');
  const measurePendingBanner = mount.querySelector('#measure-pending-banner');
  const measureManualRow = mount.querySelector('#measure-manual-row');
  const measureAtomA = mount.querySelector('#measure-atom-a');
  const measureAtomB = mount.querySelector('#measure-atom-b');
  const measureAtomC = mount.querySelector('#measure-atom-c');
  const measureAtomD = mount.querySelector('#measure-atom-d');
  const btnMeasureAdd = mount.querySelector('#btn-measure-add');
  const measurementsCountBadge = mount.querySelector('#measurements-count-badge');

  const superposeBadge = mount.querySelector('#superpose-badge');
  const superposeRefLabel = mount.querySelector('#superpose-ref-label');
  const superposeMobileSelect = mount.querySelector('#superpose-mobile-select');
  const btnSuperposeUploadMobile = mount.querySelector('#btn-superpose-upload-mobile');
  const superposeMobileFileInput = mount.querySelector('#superpose-mobile-file-input');
  const superposeModeSelect = mount.querySelector('#superpose-mode-select');
  const superposePruneCutoff = mount.querySelector('#superpose-prune-cutoff');
  const superposeRefChain = mount.querySelector('#superpose-ref-chain');
  const superposeMobChain = mount.querySelector('#superpose-mob-chain');
  const superposePruneCheck = mount.querySelector('#superpose-prune-check');
  const btnSuperposeRun = mount.querySelector('#btn-superpose-run');
  const btnSuperposeClear = mount.querySelector('#btn-superpose-clear');
  const btnSuperposeExportPdb = mount.querySelector('#btn-superpose-export-pdb');
  const superposeOverlayControls = mount.querySelector('#superpose-overlay-controls');
  const superposeOverlayVisible = mount.querySelector('#superpose-overlay-visible');
  const superposeOverlayColor = mount.querySelector('#superpose-overlay-color');
  const superposeOverlayOpacity = mount.querySelector('#superpose-overlay-opacity');
  const superposeOverlayOpacityVal = mount.querySelector('#superpose-overlay-opacity-val');
  const superposeMetricsEl = mount.querySelector('#superpose-metrics');
  const superposeStatusEl = mount.querySelector('#superpose-status');
  const superposePairsWrap = mount.querySelector('#superpose-pairs-wrap');
  const superposeSortDevBtn = mount.querySelector('#superpose-sort-dev');
  const superposePairsTbody = mount.querySelector('#superpose-pairs-tbody');

  const btnUploadReceptor = mount.querySelector('#btn-upload-receptor');
  const inputReceptorFile = mount.querySelector('#input-receptor-file');
  const btnUploadLigands = mount.querySelector('#btn-upload-ligands');
  const inputLigandFiles = mount.querySelector('#input-ligand-files');
  const btnClearLigands = mount.querySelector('#btn-clear-ligands');
  const dropzoneFiles = mount.querySelector('#dropzone-files');
  const dockQuickLigandInput = mount.querySelector('#dock-quick-ligand-input');
  const btnDockQuickLigandFetch = mount.querySelector('#btn-dock-quick-ligand-fetch');
  const btnDockOpenOnlineHub = mount.querySelector('#btn-dock-open-online-hub');
  const dockQuickLigandStatus = mount.querySelector('#dock-quick-ligand-status');
  const dockQuickLigandPresetBtns = Array.from(mount.querySelectorAll?.('[data-quick-lig]') || []);
  const ligandSelectAll = mount.querySelector('#ligand-select-all');
  const ligandLibBadge = mount.querySelector('#ligand-lib-badge');

  const btnRunBatch = mount.querySelector('#btn-run-batch');
  const btnCancelBatch = mount.querySelector('#btn-cancel-batch');
  const batchJobsSelect = mount.querySelector('#batch-jobs-select');
  const batchStatusBadge = mount.querySelector('#batch-status-badge');
  const batchProgressFill = mount.querySelector('#batch-progress-fill');
  const batchStatusText = mount.querySelector('#batch-status-text');
  const batchRescoreTopNInput = mount.querySelector('#batch-rescore-top-n');
  const btnBatchRescoreTop = mount.querySelector('#btn-batch-rescore-top');
  const btnExportCsv = mount.querySelector('#btn-export-csv');
  const btnExportAffinityCsv = mount.querySelector('#btn-export-affinity-csv');
  const btnExportXlsx = mount.querySelector('#btn-export-xlsx');

  const panelDockingEl = mount.querySelector('#panel-docking');
  const batchWizardLaunchRow = mount.querySelector('#batch-wizard-launch-row');
  const btnOpenBatchWizard = mount.querySelector('#btn-open-batch-wizard');
  const btnMultiOpenWizard = mount.querySelector('#btn-multi-open-wizard');
  const btnBatchModeSingle = mount.querySelector('#btn-batch-mode-single');
  const btnBatchModeMulti = mount.querySelector('#btn-batch-mode-multi');
  const batchSinglePane = mount.querySelector('#batch-single-pane');
  const batchMultiPane = mount.querySelector('#batch-multi-pane');
  const btnMultiAddReceptors = mount.querySelector('#btn-multi-add-receptors');
  const btnMultiClearReceptors = mount.querySelector('#btn-multi-clear-receptors');
  const multiTargetSelectAll = mount.querySelector('#multi-target-select-all');
  const multiTargetCountBadge = mount.querySelector('#multi-target-count-badge');
  const multiTargetsTbody = mount.querySelector('#multi-targets-tbody');
  const multiTargetLigandPicker = mount.querySelector('#multi-target-ligand-picker');
  const multiLigPickerTitle = mount.querySelector('#multi-lig-picker-title');
  const multiLigPickerBadge = mount.querySelector('#multi-lig-picker-badge');
  const btnMultiLigPickerClose = mount.querySelector('#btn-multi-lig-picker-close');
  const btnMultiLigModeShared = mount.querySelector('#btn-multi-lig-mode-shared');
  const btnMultiLigModeCustom = mount.querySelector('#btn-multi-lig-mode-custom');
  const btnMultiLigSelectAll = mount.querySelector('#btn-multi-lig-select-all');
  const btnMultiLigSelectNone = mount.querySelector('#btn-multi-lig-select-none');
  const multiLigPickerSearch = mount.querySelector('#multi-lig-picker-search');
  const multiLigPickerList = mount.querySelector('#multi-lig-picker-list');
  const btnRunMultiBatch = mount.querySelector('#btn-run-multi-batch');
  const btnCancelMultiBatch = mount.querySelector('#btn-cancel-multi-batch');
  const multiProgressFill = mount.querySelector('#multi-progress-fill');
  const multiStatusText = mount.querySelector('#multi-status-text');
  const btnExportMultiCsv = mount.querySelector('#btn-export-multi-csv');
  const btnExportMultiXlsx = mount.querySelector('#btn-export-multi-xlsx');
  const btnExportMultiBundle = mount.querySelector('#btn-export-multi-bundle');
  const multiBundleStatusBar = mount.querySelector('#multi-bundle-status-bar');
  const multiBundleStatusText = mount.querySelector('#multi-bundle-status-text');
  const btnMultiOpenBundleDir = mount.querySelector('#btn-multi-open-bundle-dir');
  let lastCampaignBundleDir = '';
  const multiMatrixThead = mount.querySelector('#multi-matrix-thead');
  const multiMatrixTbody = mount.querySelector('#multi-matrix-tbody');

  let lastDoctorReport = null;
  const affinityPanel = bindAffinityPanel({
    mount,
    escapeHtml,
    onPickBinaryFile,
    onRunApexRescore,
    onOpenPoseComparison: () => {
      applyTabVisuals('analyze');
      onTabChange?.('analyze');
      onComparePoses?.();
    },
    onAffinityChange: () => {
      syncScorerChips();
      syncBatchEngineSummary();
      campaignWizard?.onEngineChanged?.();
    },
  });
  const tab5AffinityPanel = bindTab5AffinityPanel({
    mount,
    escapeHtml,
    isWebEdition,
    onRunDoctor: onTab5Doctor || onApexDoctor,
    onPickAffinityPath,
    onPickBinaryFile,
    onInstallEngine: (engineId, opts) => handleInstallEngine(engineId, opts),
    onCancelEngineInstall: (engineId) => handleCancelEngineInstall(engineId),
    onBrowseEngineBinary: (engineId) => handleBrowseEngineBinary(engineId),
    onRunApexPlusAffinity: onTab5RunApexPlus,
    onRunUniversalScoreBatch: onTab5RunUniversalScoreBatch,
    onRescoreActiveRun: onTab5RescoreActiveRun || onRunApexRescore,
    onRunKite2Diffusion: onTab5RunKite2Diffusion,
    onRunExternalDocker: onTab5RunExternalDocker,
    onEvaluateBenchmark: onTab5EvaluateBenchmark,
    onInvalidateBenchmark: onTab5InvalidateBenchmark,
    onExportAffinityCsv: onTab5ExportAffinityCsv || onExportBatchAffinityCsv,
    onExportXlsx: onTab5ExportXlsx || onExportBatchXlsx,
    onSaveProject,
    onDownloadArtifact,
    onSelectTelemetryTarget: onTab5SelectTelemetryTarget,
    onOpenPubStudio: () => affPubStudioModal?.open?.({ view: 'figure' }),
  });
  const affPubStudioModal = bindAffinityPubStudioModal({
    mount,
    getAffinitySnapshot: () => ({
      complexId: activeReferenceComplexId || complexSelect?.value || '',
      ...tab5AffinityPanel.getPublicationSnapshot(),
    }),
    onSaveExportFile: (payload) => {
      if (typeof onDownloadArtifact === 'function') {
        return onDownloadArtifact({
          ...payload,
          mimeType: payload.mimeType || payload.mime,
        });
      }
      if (typeof onSaveExportFile === 'function') {
        return onSaveExportFile({
          ...payload,
          mime: payload.mime || payload.mimeType,
        });
      }
      return undefined;
    },
  });
  const poseComparisonPanel = bindPoseComparisonPanel({
    mount,
    escapeHtml,
    onComparePoses,
    onSelectComparisonCandidate,
    onFocusSequenceResidue: (res) => (onDoubleClickSequenceResidue || onSelectSequenceResidue)?.(res),
  });
  const studioPngModal = bindStudioPngModal({
    mount,
    getCapabilities: onGetStudioPngCapabilities,
    onRenderAndSave: onRenderHighResStudioPng,
    onCancelRender: onCancelHighResStudioPng,
  });
  const pubFigureModal = bindPublicationFigureModal({
    mount,
    getCapabilities: onGetStudioPngCapabilities,
    onFetchPreviewAssets: onFetchPubFigurePreview,
    onRenderAndSaveFigure: onRenderPubFigure,
    onCancelRender: onCancelHighResStudioPng,
  });
  const dockTableModal = bindDockingTableModal({
    mount,
    getDataSnapshot: () => ({
      complexId: activeReferenceComplexId || complexSelect?.value || '',
      dockingResult: lastDockingResult,
      batchReport: currentBatchReport,
      multiReport: currentMultiProteinReport,
      ligandLibrary: ligandLibraryItems,
      hitTriageMap,
    }),
    onSaveExportFile,
  });
  const btnDockPubTable = mount.querySelector('#btn-dock-pub-table');
  const btnBatchPubTable = mount.querySelector('#btn-batch-pub-table');
  const btnMultiPubTable = mount.querySelector('#btn-multi-pub-table');
  btnDockPubTable?.addEventListener('click', () => dockTableModal.open('single'));
  btnBatchPubTable?.addEventListener('click', () => dockTableModal.open('batch'));
  btnMultiPubTable?.addEventListener('click', () => dockTableModal.open('multi'));
  const projectPanel = bindProjectPanel({
    mount,
    transportKind,
    escapeHtml,
    onSaveProject,
    onOpenProject,
    onRequestProjectAudit,
    onClearWorkspace,
  });
  const btnTopbarClearScene = mount.querySelector('#btn-topbar-clear-scene');
  btnTopbarClearScene?.addEventListener('click', () => {
    onClearWorkspace?.();
  });
  appUpdateModal = bindAppUpdateModal({
    mount,
    transportKind,
    onCheckAppUpdate,
    onDownloadAppUpdate,
    onOpenDownloadedUpdate,
    onOpenOutputFolder,
    onOpenExternalUrl,
  });
  {
    const menuTriggers = Array.from(mount.querySelectorAll?.('[data-topbar-menu-trigger]') || []);
    const closeAllTopbarMenus = () => {
      for (const trig of menuTriggers) {
        const popId = trig.getAttribute?.('data-topbar-menu-trigger');
        const pop = popId ? mount.querySelector(`#${popId}`) : null;
        if (pop) pop.hidden = true;
        trig.setAttribute?.('aria-expanded', 'false');
        trig.classList?.remove?.('is-menu-open');
      }
    };
    for (const trig of menuTriggers) {
      const popId = trig.getAttribute?.('data-topbar-menu-trigger');
      const pop = popId ? mount.querySelector(`#${popId}`) : null;
      if (!pop) continue;
      trig.addEventListener('click', (ev) => {
        ev?.stopPropagation?.();
        const willOpen = Boolean(pop.hidden);
        closeAllTopbarMenus();
        if (willOpen) {
          pop.hidden = false;
          trig.setAttribute?.('aria-expanded', 'true');
          trig.classList?.add?.('is-menu-open');
        }
      });
      pop.addEventListener('click', () => {
        closeAllTopbarMenus();
      });
    }
    const onDocClick = (ev) => {
      const target = ev?.target;
      if (target && typeof target.closest === 'function' && target.closest('.kite-topbar-menu-wrap')) {
        return;
      }
      closeAllTopbarMenus();
    };
    const onDocKeyDown = (ev) => {
      if (ev?.key === 'Escape') closeAllTopbarMenus();
    };
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('click', onDocClick);
      document.addEventListener('keydown', onDocKeyDown);
      topbarMenusCleanup = () => {
        document.removeEventListener('click', onDocClick);
        document.removeEventListener('keydown', onDocKeyDown);
      };
    }
  }
  {
    const shellEl = mount.querySelector('.kite-shell');
    const sheetBtn = mount.querySelector('#btn-mobile-controls-sheet');
    const sheetCloseBtn = mount.querySelector('#btn-mobile-sheet-close');
    const sheetBackdrop = mount.querySelector('#mobile-sheet-backdrop');
    const sheetTitleEl = mount.querySelector('#mobile-sheet-title');
    const mobileTabBtns = Array.from(mount.querySelectorAll?.('[data-mobile-tab]') || []);
    const MOBILE_TAB_TITLES = {
      docking: 'Docking & Grid Controls',
      analyze: '3D & Interaction Controls',
      studio: 'Studio Render Controls',
      md: 'MD Trajectory Controls',
      affinity: 'Boltz-2 Affinity Controls',
    };
    const setMobileSheetOpen = (open) => {
      const next = Boolean(open);
      shellEl?.classList?.toggle?.('kite-mobile-sheet-open', next);
      if (sheetBtn) {
        sheetBtn.setAttribute('aria-expanded', String(next));
        sheetBtn.classList?.toggle?.('active', next);
        sheetBtn.textContent = next ? 'Controls ▾' : 'Controls ▴';
      }
      if (sheetBackdrop) sheetBackdrop.hidden = !next;
      if (sheetTitleEl) {
        sheetTitleEl.textContent = MOBILE_TAB_TITLES[activeTab] || 'Controls';
      }
    };
    sheetBtn?.addEventListener?.('click', () => {
      const isOpen = Boolean(shellEl?.classList?.contains?.('kite-mobile-sheet-open'));
      setMobileSheetOpen(!isOpen);
    });
    sheetCloseBtn?.addEventListener?.('click', () => setMobileSheetOpen(false));
    sheetBackdrop?.addEventListener?.('click', () => setMobileSheetOpen(false));
    for (const mBtn of mobileTabBtns) {
      mBtn.addEventListener?.('click', () => {
        const nextTab = mBtn.dataset?.mobileTab;
        if (!nextTab) return;
        applyTabVisuals(nextTab);
        onTabChange?.(nextTab);
        // Full-screen 3D immediately on 3D/Render; show controls sheet for Docking/MD workflows.
        setMobileSheetOpen(nextTab === 'docking' || nextTab === 'md');
      });
    }
    const onOrientationResize = () => {
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => onLayoutResize?.());
      } else {
        onLayoutResize?.();
      }
    };
    const onMobileEsc = (ev) => {
      if (ev?.key === 'Escape') setMobileSheetOpen(false);
    };
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('orientationchange', onOrientationResize);
    }
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('keydown', onMobileEsc);
    }
    mobileUiCleanup = () => {
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('orientationchange', onOrientationResize);
      }
      if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
        document.removeEventListener('keydown', onMobileEsc);
      }
    };
  }
  bugReportModal = bindBugReportModal({
    mount,
    transportKind,
    getContextSnapshot: () => {
      const extra =
        typeof getDiagnosticsContextSnapshot === 'function'
          ? getDiagnosticsContextSnapshot() || {}
          : {};
      return {
        renderer: extra.renderer || 'unknown',
        gpuVendor: extra.gpuVendor || 'Unknown',
        activeTab: activeTab || 'unknown',
        operation: extra.operation || 'unknown',
        engine: pipelineToEngineId(dockPipeline) || null,
      };
    },
    onPreviewDiagnostics,
    onSubmitBugReport,
    onExportDiagnosticsZip,
    onOpenOutputFolder,
    onOpenExternalUrl,
  });
  usageSurveyModal = bindUsageSurveyModal({
    mount,
    transportKind,
    isAutomatedSession,
    onSubmitUsageSurvey,
    onOpenExternalUrl,
  });
  if (!isAutomatedSession && typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    let lastUsageBeat = 0;
    const onUserInteract = () => {
      const now = Date.now();
      if (now - lastUsageBeat < 15000) return;
      lastUsageBeat = now;
      usageSurveyModal?.recordActivityTick?.(now);
    };
    document.addEventListener('pointerdown', onUserInteract, { passive: true });
    document.addEventListener('keydown', onUserInteract, { passive: true });
    activityListenerCleanup = () => {
      document.removeEventListener('pointerdown', onUserInteract);
      document.removeEventListener('keydown', onUserInteract);
    };
  }
  scriptConsole = bindScriptConsole({
    mount,
    escapeHtml,
    onRunKiteScript,
    onSaveExportFile,
  });
  const methodsWriterModal = bindMethodsWriterModal({
    mount,
    onSaveExportFile,
    getSessionSnapshot: () => {
      const appVer = appUpdateModal?.getState?.()?.currentVersion || '0.5.0';
      const externalSnap =
        typeof getMethodsSessionSnapshot === 'function' ? getMethodsSessionSnapshot() || {} : {};
      const dockCfg = readDockingConfig();
      const tab5State = tab5AffinityPanel?.getState?.() || null;
      return {
        appVersion: appVer,
        complexId: activeReferenceComplexId && activeReferenceComplexId !== '—' ? activeReferenceComplexId : null,
        prepConfig: readPrepConfig(),
        gridBox: gridBoxState,
        dockingConfig: dockCfg,
        dockingResult: lastDockingResult,
        batchReport: currentBatchReport,
        multiProteinReport: currentMultiProteinReport,
        affinityReport: tab5State?.lastValidationReport || null,
        affinityUsed: Boolean(
          dockCfg?.affinity?.enabled ||
            lastDockingResult?.poses?.some?.((p) => p?.boltz2_affinity != null) ||
            tab5State?.lastValidationReport
        ),
        mdSession: mdSessionState,
        mdReport: mdReportState,
        uploadedLigandCount: Array.isArray(ligandLibraryItems) ? ligandLibraryItems.length : 0,
        ...externalSnap,
      };
    },
  });
  const btnTopbarMethodsWriter = mount.querySelector('#btn-methods-writer');
  btnTopbarMethodsWriter?.addEventListener('click', () => {
    methodsWriterModal.open();
  });
  const btnCopyDockMethods = mount.querySelector('#btn-copy-dock-methods');
  btnCopyDockMethods?.addEventListener('click', () => {
    methodsWriterModal.open();
  });
  const copilotPanel = bindCopilotPanel({
    mount,
    viewportWrap,
    topbarBtn: btnCopilotChat,
    dockHost: copilotDockHost,
    modalHost: copilotModalHost,
    floatingApprovalHost: copilotFloatingApprovals,
    transportKind,
    keyTarget: copilotKeyTarget,
    callbacks: {
      onToggleCopilot,
      onSaveCopilotConfig,
      onSetCopilotApiKey,
      onClearCopilotApiKey,
      onTestCopilotProvider,
      onListCopilotModels,
      onSendCopilotMessage,
      onCancelCopilotTurn,
      onClearCopilotHistory,
      onPickCopilotPath,
      onSelectCopilotResult,
      onResolveAgentApproval,
    },
  });

  const gbControls = {
    cx: [mount.querySelector('#gb-cx-range'), mount.querySelector('#gb-cx-num')],
    cy: [mount.querySelector('#gb-cy-range'), mount.querySelector('#gb-cy-num')],
    cz: [mount.querySelector('#gb-cz-range'), mount.querySelector('#gb-cz-num')],
    sx: [mount.querySelector('#gb-sx-range'), mount.querySelector('#gb-sx-num')],
    sy: [mount.querySelector('#gb-sy-range'), mount.querySelector('#gb-sy-num')],
    sz: [mount.querySelector('#gb-sz-range'), mount.querySelector('#gb-sz-num')],
  };

  function applyTabVisuals(tab) {
    activeTab = tab;
    mount.querySelectorAll('.kite-tab').forEach((btn) => {
      const isActive = btn.dataset.tab === tab;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', String(isActive));
    });
    mount.querySelectorAll?.('[data-mobile-tab]')?.forEach?.((btn) => {
      const isActive = btn.dataset?.mobileTab === tab;
      btn.classList?.toggle?.('active', isActive);
      btn.setAttribute?.('aria-pressed', String(isActive));
    });
    const mobileSheetTitle = mount.querySelector?.('#mobile-sheet-title');
    if (mobileSheetTitle) {
      const labels = {
        docking: 'Docking & Grid Controls',
        analyze: '3D & Interaction Controls',
        studio: 'Studio Render Controls',
        md: 'MD Trajectory Controls',
        affinity: 'Boltz-2 Affinity Controls',
      };
      mobileSheetTitle.textContent = labels[tab] || 'Controls';
    }
    mount.querySelectorAll('.kite-tab-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.dataset.panel === tab);
    });

    const showMolstar =
      tab === 'docking' ||
      tab === 'analyze' ||
      (tab === 'md' && !isWebEdition) ||
      tab === 'affinity';
    mount.querySelector('#pane-molstar').classList.toggle('active', showMolstar);
    mount.querySelector('#pane-studio').classList.toggle('active', tab === 'studio');
    mount.querySelector('#pane-md')?.classList.toggle('active', false);
    sequenceStripBar.classList.toggle('visible', tab === 'analyze');
    if (diagram2dDock) {
      diagram2dDock.style.display = tab === 'analyze' && diagram2dExpanded ? 'flex' : 'none';
    }
    const mdDock = mount.querySelector('#md-workbench-dock');
    if (mdDock) {
      mdDock.style.display = tab === 'md' && !isWebEdition ? 'flex' : 'none';
      if (tab === 'md' && !isWebEdition) {
        mdDock.style.height = `${mdDockHeight}px`;
      }
    }
    const affDock = mount.querySelector('#affinity-workbench-dock');
    if (affDock) {
      affDock.style.display = tab === 'affinity' ? 'flex' : 'none';
    }
  }

  function syncPresetButtons(activePreset) {
    presetBadge.textContent = activePreset;
    mount.querySelectorAll('[data-preset]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.preset === activePreset);
    });
  }

  function syncGridBoxInputs(box) {
    gridBoxState = {
      center: [Number(box.center[0]), Number(box.center[1]), Number(box.center[2])],
      size: [Number(box.size[0]), Number(box.size[1]), Number(box.size[2])],
      padding_angstrom: Number(box.padding_angstrom ?? gridBoxState.padding_angstrom ?? 4.0),
      visible: box.visible !== undefined ? Boolean(box.visible) : gridBoxState.visible,
    };

    // Expand range slider bounds cleanly around crystal coordinates (which can be anywhere in [-200, 200])
    const setAxis = (pair, val, isCenter) => {
      const [rangeEl, numEl] = pair;
      if (isCenter) {
        const minBound = Math.min(-60, Math.floor(val - 40));
        const maxBound = Math.max(60, Math.ceil(val + 40));
        if (val < Number(rangeEl.min) + 5 || val > Number(rangeEl.max) - 5) {
          rangeEl.min = String(minBound);
          rangeEl.max = String(maxBound);
        }
      }
      rangeEl.value = val.toFixed(2);
      numEl.value = val.toFixed(1);
    };

    setAxis(gbControls.cx, gridBoxState.center[0], true);
    setAxis(gbControls.cy, gridBoxState.center[1], true);
    setAxis(gbControls.cz, gridBoxState.center[2], true);
    setAxis(gbControls.sx, gridBoxState.size[0], false);
    setAxis(gbControls.sy, gridBoxState.size[1], false);
    setAxis(gbControls.sz, gridBoxState.size[2], false);
    paddingInput.value = gridBoxState.padding_angstrom.toFixed(1);

    btnGridBoxToggle.textContent = gridBoxState.visible ? 'Box: Visible' : 'Box: Hidden';
    btnGridBoxToggle.classList.toggle('active', gridBoxState.visible);
    if (gridboxSummaryLine) {
      const c = gridBoxState.center.map((v) => Number(v).toFixed(1)).join(', ');
      const s = gridBoxState.size.map((v) => Number(v).toFixed(1)).join(' × ');
      gridboxSummaryLine.textContent = `Center (${c}) · Size ${s} Å`;
    }
  }

  function emitGridBoxFromInputs() {
    const next = {
      center: [
        parseFloat(gbControls.cx[1].value) || 0,
        parseFloat(gbControls.cy[1].value) || 0,
        parseFloat(gbControls.cz[1].value) || 0,
      ],
      size: [
        Math.max(12, Math.min(200, parseFloat(gbControls.sx[1].value) || 20)),
        Math.max(12, Math.min(200, parseFloat(gbControls.sy[1].value) || 20)),
        Math.max(12, Math.min(200, parseFloat(gbControls.sz[1].value) || 20)),
      ],
      padding_angstrom: Math.max(0, Math.min(40, parseFloat(paddingInput.value) || 4.0)),
      visible: gridBoxState.visible,
    };
    gridBoxState = next;
    if (gridboxSummaryLine) {
      const c = next.center.map((v) => Number(v).toFixed(1)).join(', ');
      const s = next.size.map((v) => Number(v).toFixed(1)).join(' × ');
      gridboxSummaryLine.textContent = `Center (${c}) · Size ${s} Å`;
    }
    onGridBoxChange?.({ ...next, center: [...next.center], size: [...next.size] });
  }

  function wireAxisPair([rangeEl, numEl]) {
    rangeEl.addEventListener('input', () => {
      numEl.value = Number(rangeEl.value).toFixed(1);
      emitGridBoxFromInputs();
    });
    numEl.addEventListener('change', () => {
      const val = parseFloat(numEl.value);
      if (Number.isFinite(val)) {
        if (val < Number(rangeEl.min)) rangeEl.min = String(Math.floor(val - 20));
        if (val > Number(rangeEl.max)) rangeEl.max = String(Math.ceil(val + 20));
        rangeEl.value = String(val);
        emitGridBoxFromInputs();
      }
    });
  }

  Object.values(gbControls).forEach(wireAxisPair);

  function engineSupportsFlexibleSideChains(pipeline) {
    const p = String(pipeline || dockPipeline || '').toLowerCase();
    // Upgraded to true for vina/smina/gnina once real _flex.pdbqt + --flex execution lands in v0.7.0.
    return p === 'dock_flex_enabled';
  }

  function syncFlexResiduesState() {
    const isExplicit = prepFlexMode.value === 'explicit_residues';
    prepFlexResidues.disabled = !isExplicit;
    const noteEl = mount.querySelector('#prep-flex-capability-note');
    if (noteEl) {
      const wantsFlex = prepFlexMode.value && prepFlexMode.value !== 'rigid';
      const supported = engineSupportsFlexibleSideChains(dockPipeline);
      if (wantsFlex && !supported) {
        noteEl.style.display = 'block';
        noteEl.textContent =
          'Engine Capability Notice: Flexible receptor side chains are not executed by the active engine yet — rigid receptor docking will be run and recorded honestly in Methods.';
      } else {
        noteEl.style.display = 'none';
        noteEl.textContent = '';
      }
    }
  }

  function readPrepConfig() {
    return {
      water_retention: prepWaterMode.value || 'strip_bulk',
      cofactor_retention: prepCofactorMode.value || 'retain_all',
      metal_retention: prepMetalMode.value || 'retain_and_coordinate',
      protonation_mode: prepProtonationMode.value || 'physiological_ph74',
      flexible_side_chains: {
        mode: prepFlexMode.value || 'rigid',
        residues: parseResidueList(prepFlexResidues.value),
        max_residues: prepMaxResidues,
      },
      ligand: {
        strip_explicit_h: Boolean(prepLigStripH.checked),
        assign_partial_charges: Boolean(prepLigCharges.checked),
        allow_torsion_sampling: Boolean(prepLigTorsion.checked),
        coordinate_mode: prepLigCoordMode?.value || 'preserve_original',
        allow_lossy_stereo_h_strip: Boolean(prepLigAllowLossyStereoH?.checked),
        atom_charge_overrides: { ...prepAtomChargeOverrides },
      },
    };
  }

  function applyPrepConfig(prep) {
    if (!prep || typeof prep !== 'object') return;
    if (prep.water_retention !== undefined) prepWaterMode.value = String(prep.water_retention);
    if (prep.cofactor_retention !== undefined) prepCofactorMode.value = String(prep.cofactor_retention);
    if (prep.metal_retention !== undefined) prepMetalMode.value = String(prep.metal_retention);
    if (prep.protonation_mode !== undefined) prepProtonationMode.value = String(prep.protonation_mode);
    const flex = prep.flexible_side_chains || prep.flexibleSideChains;
    if (flex && typeof flex === 'object') {
      if (flex.mode !== undefined) prepFlexMode.value = String(flex.mode);
      if (Array.isArray(flex.residues)) {
        prepFlexResidues.value = flex.residues.join(', ');
      } else if (typeof flex.residues === 'string') {
        prepFlexResidues.value = flex.residues;
      }
      if (flex.max_residues !== undefined) {
        prepMaxResidues = Number(flex.max_residues);
      } else if (flex.maxResidues !== undefined) {
        prepMaxResidues = Number(flex.maxResidues);
      }
    }
    const lig = prep.ligand;
    if (lig && typeof lig === 'object') {
      if (lig.strip_explicit_h !== undefined) prepLigStripH.checked = Boolean(lig.strip_explicit_h);
      if (lig.assign_partial_charges !== undefined) {
        prepLigCharges.checked = Boolean(lig.assign_partial_charges);
      }
      if (lig.allow_torsion_sampling !== undefined) {
        prepLigTorsion.checked = Boolean(lig.allow_torsion_sampling);
      }
      if (prepLigCoordMode && (lig.coordinate_mode !== undefined || lig.coordinateMode !== undefined)) {
        prepLigCoordMode.value = String(lig.coordinate_mode ?? lig.coordinateMode);
      }
      if (
        prepLigAllowLossyStereoH &&
        (lig.allow_lossy_stereo_h_strip !== undefined || lig.allowLossyStereoHStrip !== undefined)
      ) {
        prepLigAllowLossyStereoH.checked = Boolean(
          lig.allow_lossy_stereo_h_strip ?? lig.allowLossyStereoHStrip
        );
      }
      const rawOverrides = lig.atom_charge_overrides ?? lig.atomChargeOverrides;
      if (rawOverrides && typeof rawOverrides === 'object' && !Array.isArray(rawOverrides)) {
        const cleanOv = {};
        for (const [k, v] of Object.entries(rawOverrides)) {
          const idx = Number(k);
          const fc = Number(v);
          if (Number.isInteger(idx) && idx >= 0 && Number.isInteger(fc) && fc >= -2 && fc <= 2) {
            cleanOv[String(idx)] = fc;
          }
        }
        prepAtomChargeOverrides = cleanOv;
      } else if (rawOverrides !== undefined) {
        prepAtomChargeOverrides = {};
      }
    }
    syncFlexResiduesState();
    notifyDockingSettingsChanged('prep config updated');
  }

  function getEffectiveBinPath() {
    const manual = String(dockKiteBinInput?.value ?? '').trim();
    if (manual.length > 0) return manual;
    const picked = String(dockDiscoveredBinSelect?.value ?? '').trim();
    return picked.length > 0 ? picked : null;
  }

  const btnDockToggleAllEngines = mount.querySelector('#btn-dock-toggle-all-engines');
  const cardDockPrep = mount.querySelector('#card-dock-prep');
  const btnPrepDetailsToggle = mount.querySelector('#btn-prep-details-toggle');
  const prepCompactSummaryEl = mount.querySelector('#prep-compact-summary');
  const dockNextStepBar = mount.querySelector('#dock-next-step-bar');
  const btnDockNextContacts = mount.querySelector('#btn-dock-next-contacts');
  const btnDockNextStudio = mount.querySelector('#btn-dock-next-studio');
  const panelAnalyzeEl = mount.querySelector('#panel-analyze');
  const analyzeContactsTabPill = mount.querySelector('#analyze-contacts-tab-pill');
  const compTunePanelEl = mount.querySelector('#comp-tune-panel');
  const btnCompTuneClose = mount.querySelector('#btn-comp-tune-close');
  const studioViewOpticsCard = mount.querySelector('#studio-view-optics-card');
  const blenderBridgeCard = mount.querySelector('#blender-bridge-card');
  const btnBlenderCardToggle = mount.querySelector('#btn-blender-card-toggle');
  let showAllDockingEngines = false;
  let userPinnedPrepExpanded = false;
  let activeAnalyzeSection = 'view';

  function assignAnalyzeSectionGroups() {
    const groupMap = [
      ['#analyze-view-optics-card', 'view'],
      ['#pose-comparison-card', 'contacts'],
      ['#density-studio-card', 'validate'],
      ['#medchem-lab-card', 'validate'],
      ['#pharmacophore-card', 'validate'],
      ['#pocket-hunter-card', 'explore'],
      ['#mutation-lab-card', 'explore'],
      ['#hydrosite-card', 'explore'],
      ['#trust-shield-card', 'explore'],
    ];
    for (const [sel, group] of groupMap) {
      const node = mount.querySelector(sel);
      if (node) node.dataset.analyzeGroup = group;
    }
  }
  assignAnalyzeSectionGroups();

  btnCompTuneClose?.addEventListener('click', () => {
    if (compTunePanelEl) compTunePanelEl.dataset.tuneOpen = '0';
  });

  const btnStudioVoptToggle = mount.querySelector('#btn-studio-vopt-toggle');
  btnStudioVoptToggle?.addEventListener('click', () => {
    if (!studioViewOpticsCard) return;
    const nextCollapsed = studioViewOpticsCard.dataset.studioCardCollapsed !== '1';
    studioViewOpticsCard.dataset.studioCardCollapsed = nextCollapsed ? '1' : '0';
    btnStudioVoptToggle.textContent = nextCollapsed ? 'Expand ▾' : 'Hide';
    btnStudioVoptToggle.setAttribute('aria-expanded', nextCollapsed ? 'false' : 'true');
  });

  btnBlenderCardToggle?.addEventListener('click', () => {
    if (!blenderBridgeCard) return;
    const nextCollapsed = blenderBridgeCard.dataset.studioCardCollapsed !== '1';
    blenderBridgeCard.dataset.studioCardCollapsed = nextCollapsed ? '1' : '0';
    btnBlenderCardToggle.textContent = nextCollapsed ? 'Expand ▾' : 'Hide';
    btnBlenderCardToggle.setAttribute('aria-expanded', nextCollapsed ? 'false' : 'true');
  });

  mount.querySelector('#btn-studio-sticky-export-png')?.addEventListener('click', () => {
    mount.querySelector('#btn-png')?.click?.();
  });
  mount.querySelector('#btn-studio-sticky-pub-figure')?.addEventListener('click', () => {
    pubFigureModal.open();
  });

  function setAnalyzeSection(sectionId, { scrollTop = false } = {}) {
    const allowed = new Set(['view', 'contacts', 'validate', 'explore']);
    let next = allowed.has(sectionId) ? sectionId : 'view';
    if (isWebEdition && (next === 'validate' || next === 'explore')) {
      next = 'view';
    }
    activeAnalyzeSection = next;
    if (panelAnalyzeEl) {
      panelAnalyzeEl.dataset.analyzeSection = next;
    }
    mount.querySelectorAll('[data-analyze-tab]').forEach((btn) => {
      const active = btn.dataset.analyzeTab === next;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    if (scrollTop) {
      const inspector = mount.querySelector('.kite-inspector');
      if (inspector) inspector.scrollTop = 0;
    }
  }
  mount.querySelectorAll('[data-analyze-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setAnalyzeSection(btn.dataset.analyzeTab || 'view', { scrollTop: true });
    });
  });

  function setPrepCollapsed(collapsed) {
    if (!cardDockPrep) return;
    cardDockPrep.dataset.prepCollapsed = collapsed ? '1' : '0';
    if (btnPrepDetailsToggle) {
      btnPrepDetailsToggle.textContent = collapsed ? 'Details ▾' : 'Hide';
      btnPrepDetailsToggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    }
  }
  btnPrepDetailsToggle?.addEventListener('click', () => {
    const nextCollapsed = cardDockPrep?.dataset?.prepCollapsed !== '1';
    userPinnedPrepExpanded = !nextCollapsed;
    setPrepCollapsed(nextCollapsed);
  });

  btnDockToggleAllEngines?.addEventListener('click', () => {
    showAllDockingEngines = !showAllDockingEngines;
    renderEngineInstallerUI();
  });

  btnDockNextContacts?.addEventListener('click', () => {
    applyTabVisuals('analyze');
    onTabChange?.('analyze');
    setAnalyzeSection('contacts', { scrollTop: true });
  });
  btnDockNextStudio?.addEventListener('click', () => {
    const sendBtn = mount.querySelector('#btn-send-to-studio');
    if (sendBtn && typeof sendBtn.click === 'function') {
      sendBtn.click();
    } else {
      applyTabVisuals('studio');
      onTabChange?.('studio');
    }
  });

  function findCatalogEntryById(engineId) {
    return engineCatalog.find((e) => e.id === engineId) || null;
  }

  function renderEngineInstallerUI() {
    let installedChipCount = 0;
    let missingChipCount = 0;
    const chipMeta = [];
    mount.querySelectorAll('#dock-engine-chips [data-dock-pipeline]').forEach((chip) => {
      const dot = chip.querySelector('[data-engine-dot]');
      const id = dot?.dataset?.engineDot;
      const entry = id ? findCatalogEntryById(id) : null;
      const chipPipeline = chip.dataset.dockPipeline || null;
      const dotClass = getEngineStatusDotClass(entry, { pipeline: chipPipeline });
      if (dot) dot.className = `kite-engine-dot ${dotClass}`;
      const isInstalled = dotClass === 'ready' || dotClass === 'update';
      const isMissing = dotClass === 'installable' || dotClass === 'missing' || dotClass === 'unsupported';
      if (isInstalled) installedChipCount += 1;
      if (isMissing) missingChipCount += 1;
      chipMeta.push({ chip, chipPipeline, isInstalled, isMissing });
    });

    const canCompactEngines = installedChipCount > 0 && missingChipCount > 0;
    if (btnDockToggleAllEngines) {
      btnDockToggleAllEngines.style.display = canCompactEngines ? '' : 'none';
      btnDockToggleAllEngines.textContent = showAllDockingEngines
        ? 'Ready Only'
        : `+ More (${missingChipCount})`;
      btnDockToggleAllEngines.setAttribute('aria-expanded', showAllDockingEngines ? 'true' : 'false');
    }
    for (const item of chipMeta) {
      const isActiveChip = item.chipPipeline === dockPipeline;
      const hideChip = canCompactEngines && !showAllDockingEngines && !item.isInstalled && !isActiveChip;
      item.chip.dataset.engineHidden = hideChip ? '1' : '0';
    }

    const selectedEngineId = pipelineToEngineId(dockPipeline);
    const selectedEntry = findCatalogEntryById(selectedEngineId);
    if (dockEngineInstallerSlot) {
      dockEngineInstallerSlot.innerHTML = renderInlineEngineInstallCardHtml(
        selectedEntry,
        engineInstallProgress.get(selectedEngineId) || null,
        {
          isWebEdition,
          allowAlternatives: true,
          registryRefreshing: engineRegistryRefreshing,
          mmffPreparing: kiteMmffPreparing,
          pipeline: dockPipeline,
        }
      );
    }
    if (dockManagedEnginesSlot) {
      dockManagedEnginesSlot.innerHTML = renderManagedEnginesListHtml(
        engineCatalog,
        engineInstallProgress,
        { isWebEdition }
      );
    }
    tab5AffinityPanel?.setEngineCatalog?.(engineCatalog, engineInstallProgress);
    syncRunDockingButtonLabel();
    refreshLigandAuditTargetNote();
  }

  function focusInlineEngineInstallerCard() {
    if (!dockEngineInstallerSlot) return false;
    const card = dockEngineInstallerSlot.querySelector('.kite-engine-install-card');
    if (!card) return false;
    if (errorBanner) errorBanner.style.display = 'none';
    if (typeof card.scrollIntoView === 'function') {
      card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    card.classList.add('is-attention');
    if (engineInstallerAttentionTimer) clearTimeout(engineInstallerAttentionTimer);
    if (typeof setTimeout === 'function') {
      engineInstallerAttentionTimer = setTimeout(() => {
        card.classList.remove('is-attention');
      }, 1400);
      engineInstallerAttentionTimer?.unref?.();
    }
    return true;
  }

  async function handleInstallEngine(engineId, opts = {}) {
    if (!onInstallDockingEngine) return;
    if (errorBanner) errorBanner.style.display = 'none';
    engineInstallProgress.set(engineId, {
      active: true,
      percent: 2,
      message: 'Preparing download...',
      error: '',
    });
    renderEngineInstallerUI();
    try {
      await onInstallDockingEngine(
        {
          engine_id: engineId,
          use_wsl2: Boolean(opts?.use_wsl2),
        },
        (evt) => {
          if (!evt) return;
          engineInstallProgress.set(engineId, {
            active: evt.stage !== 'complete' && evt.stage !== 'cancelled' && evt.stage !== 'failed',
            percent: Number(evt.percent ?? 0),
            message: evt.message || evt.stage || 'Installing...',
            error: '',
          });
          renderEngineInstallerUI();
        }
      );
      engineInstallProgress.delete(engineId);
      await onRefreshCapabilities?.();
      renderEngineInstallerUI();
    } catch (err) {
      const msg = err?.message || String(err || 'Installation failed');
      const isCancelled =
        err?.code === 'ENGINE_INSTALL_CANCELLED' || /cancel/i.test(msg);
      if (isCancelled) {
        engineInstallProgress.delete(engineId);
      } else {
        engineInstallProgress.set(engineId, {
          active: false,
          percent: 0,
          message: '',
          error: msg,
        });
      }
      renderEngineInstallerUI();
    }
  }

  async function handleCancelEngineInstall(engineId) {
    try {
      await onCancelEngineInstall?.(engineId);
    } catch (_) {}
  }

  async function handleUninstallEngine(engineId) {
    if (!onUninstallDockingEngine) return;
    try {
      await onUninstallDockingEngine(engineId);
      engineInstallProgress.delete(engineId);
      await onRefreshCapabilities?.();
    } catch (err) {
      engineInstallProgress.set(engineId, {
        active: false,
        percent: 0,
        message: '',
        error: err?.message || String(err || 'Uninstall failed'),
      });
      renderEngineInstallerUI();
    }
  }

  async function handleBrowseEngineBinary(engineId) {
    if (!onPickBinaryFile) return;
    const picked = await onPickBinaryFile(engineId);
    if (!picked) return;
    try {
      if (onSetEngineBinaryOverride) {
        await onSetEngineBinaryOverride(engineId, picked);
      }
      if (engineId === 'vina' && dockVinaBinInput) {
        dockVinaBinInput.value = picked;
        onBinaryPathChange?.('vina', picked);
      } else if (engineId === 'kite_apex' && dockKiteBinInput) {
        dockKiteBinInput.value = picked;
        onBinaryPathChange?.('kite', picked);
      }
      engineInstallProgress.delete(engineId);
      await onRefreshCapabilities?.();
      renderEngineInstallerUI();
    } catch (err) {
      engineInstallProgress.set(engineId, {
        active: false,
        percent: 0,
        message: '',
        error: err?.message || String(err || 'Invalid binary path'),
      });
      renderEngineInstallerUI();
    }
  }

  async function handleClearEngineOverride(engineId) {
    if (!onSetEngineBinaryOverride) return;
    try {
      await onSetEngineBinaryOverride(engineId, null);
      engineInstallProgress.delete(engineId);
      await onRefreshCapabilities?.();
    } catch (_) {}
  }

  function handleSwitchAlternativeEngine(altEngineId) {
    const pipelineMap = {
      vina: 'vina',
      qvina2: 'qvina2',
      qvina_w: 'qvina_w',
      smina: 'smina',
      kite_apex: 'dock',
      dock_native: 'dock_native',
    };
    const nextPipe = pipelineMap[altEngineId];
    if (!nextPipe) return;
    if (errorBanner) errorBanner.style.display = 'none';
    dockUserTouchedPipeline = true;
    dockPipeline = nextPipe;
    syncDockProfileAndPipeline();
    notifyDockingSettingsChanged(`switched to ${nextPipe}`);
  }

  async function handlePrepareKiteMmff94() {
    if (!onPrepareKiteApexMmff94 || kiteMmffPreparing) return;
    if (errorBanner) errorBanner.style.display = 'none';
    kiteMmffPreparing = true;
    engineInstallProgress.set('kite_apex', {
      active: false,
      percent: 0,
      message: 'Fetching pinned RDKit Params.cpp & compiling MMFF94 data...',
      error: '',
    });
    renderEngineInstallerUI();
    try {
      await onPrepareKiteApexMmff94();
      engineInstallProgress.delete('kite_apex');
      await onRefreshCapabilities?.();
    } catch (err) {
      engineInstallProgress.set('kite_apex', {
        active: false,
        percent: 0,
        message: '',
        error: err?.message || String(err || 'Failed to prepare MMFF94 parameter file'),
      });
    } finally {
      kiteMmffPreparing = false;
      renderEngineInstallerUI();
    }
  }

  async function handleLinkKiteModels() {
    if (!onSetKiteApexModelsDir) return;
    if (errorBanner) errorBanner.style.display = 'none';
    let picked = null;
    if (onPickBinaryFile) {
      picked = await onPickBinaryFile('kite_models_dir');
    }
    if (!picked) {
      focusInlineEngineInstallerCard();
      return;
    }
    engineInstallProgress.set('kite_apex', {
      active: false,
      percent: 0,
      message: 'Verifying SHA-256 of GNINA v1.3.3 ONNX models...',
      error: '',
    });
    renderEngineInstallerUI();
    try {
      await onSetKiteApexModelsDir(picked);
      engineInstallProgress.delete('kite_apex');
      await onRefreshCapabilities?.();
    } catch (err) {
      engineInstallProgress.set('kite_apex', {
        active: false,
        percent: 0,
        message: '',
        error: err?.message || String(err || 'Failed to verify ONNX models folder'),
      });
    } finally {
      renderEngineInstallerUI();
    }
  }

  async function handleRefreshEngineRegistry(targetEngineId = null) {
    if (!onRefreshEngineRegistry || engineRegistryRefreshing) return;
    engineRegistryRefreshing = true;
    if (btnRefreshEngineRegistry) btnRefreshEngineRegistry.disabled = true;
    if (dockRegistryRefreshStatus) {
      dockRegistryRefreshStatus.textContent = 'Checking verified engine catalog...';
    }
    renderEngineInstallerUI();
    try {
      const res = await onRefreshEngineRegistry();
      if (Array.isArray(res?.engines)) {
        engineCatalog = res.engines;
      }
      await onRefreshCapabilities?.();
      const shaShort = res?.manifest_sha256 ? res.manifest_sha256.slice(0, 10) : '';
      const summary = `Registry checked (${res?.installable_count ?? 0} installable${shaShort ? ` · ${shaShort}…` : ''})`;
      if (dockRegistryRefreshStatus) {
        dockRegistryRefreshStatus.textContent = summary;
      }
      // If the user triggered Check Repo Updates and the engine is now installable, start inline install immediately.
      const targetEntry = targetEngineId ? findCatalogEntryById(targetEngineId) : null;
      if (targetEntry?.can_install) {
        engineRegistryRefreshing = false;
        if (btnRefreshEngineRegistry) btnRefreshEngineRegistry.disabled = false;
        renderEngineInstallerUI();
        await handleInstallEngine(targetEntry.id, {
          use_wsl2: Boolean(targetEntry.requires_wsl2),
        });
        return;
      }
    } catch (err) {
      const errText =
        err?.message || 'Remote registry unavailable (using pinned manifest)';
      if (dockRegistryRefreshStatus) {
        dockRegistryRefreshStatus.textContent = errText;
      }
    } finally {
      engineRegistryRefreshing = false;
      if (btnRefreshEngineRegistry) btnRefreshEngineRegistry.disabled = false;
      renderEngineInstallerUI();
    }
  }

  const engineActionHandlers = {
    onInstall: (id, opts) => handleInstallEngine(id, opts),
    onCancel: (id) => handleCancelEngineInstall(id),
    onUninstall: (id) => handleUninstallEngine(id),
    onBrowse: (id) => handleBrowseEngineBinary(id),
    onClearOverride: (id) => handleClearEngineOverride(id),
    onSwitchAlternative: (altId) => handleSwitchAlternativeEngine(altId),
    onRefreshRegistry: (id) => handleRefreshEngineRegistry(id),
    onPrepareKiteMmff94: () => handlePrepareKiteMmff94(),
    onLinkKiteModels: () => handleLinkKiteModels(),
  };
  bindEngineInstallerActions(dockEngineInstallerSlot, engineActionHandlers);
  bindEngineInstallerActions(dockManagedEnginesSlot, engineActionHandlers);

  btnRefreshEngineRegistry?.addEventListener('click', () => {
    handleRefreshEngineRegistry(null);
  });

  function syncScorerChips() {
    const isVina = dockPipeline === 'vina';
    const isSmina = dockPipeline === 'smina';
    const isQvina2 = dockPipeline === 'qvina2';
    const isQvinaW = dockPipeline === 'qvina_w';
    const isGninaStandalone = dockPipeline === 'gnina_standalone';
    const isAutoDockGpu = dockPipeline === 'autodock_gpu';
    const isNative = dockPipeline === 'dock_native';
    const isGnina = dockPipeline === 'gnina_original' || isGninaStandalone;
    const supportsVinardo = isVina || isSmina;
    const vinaSf = dockVinaScoringSelect?.value === 'vinardo' ? 'vinardo' : 'vina_empirical';
    const affCfg = affinityPanel.getAffinityConfig();
    const affOn = Boolean(affCfg?.enabled);
    const affMode = affCfg?.mode === 'standard' ? 'standard' : 'hybrid';

    if (btnDockScorerBase) {
      btnDockScorerBase.textContent = isVina
        ? 'Vina Empirical'
        : isSmina
          ? 'smina (Vina)'
          : isQvina2
            ? 'QuickVina 2'
            : isQvinaW
              ? 'QuickVina-W'
              : isAutoDockGpu
                ? 'AutoDock4 FF'
                : isNative
                  ? 'KITE3 Physical'
                  : isGnina
                    ? 'GNINA CNN'
                    : '3-CNN Ensemble';
      btnDockScorerBase.classList.toggle('active', supportsVinardo ? vinaSf !== 'vinardo' : !affOn);
    }
    if (btnDockScorerVinardo) {
      btnDockScorerVinardo.style.display = supportsVinardo ? '' : 'none';
      btnDockScorerVinardo.classList.toggle('active', supportsVinardo && vinaSf === 'vinardo');
    }
    const kiteBinaryLacksBoltz2 =
      Boolean(lastCapabilities?.resolved_kite_bin_path) &&
      !lastCapabilities.supports_boltz2_affinity &&
      !supportsUniversalRescore(lastCapabilities);
    const showBoltzScorers =
      (dockPipeline === 'dock' && !kiteBinaryLacksBoltz2) ||
      supportsUniversalRescore(lastCapabilities);
    if (btnDockScorerBoltzHybrid) {
      btnDockScorerBoltzHybrid.style.display = showBoltzScorers ? '' : 'none';
      btnDockScorerBoltzHybrid.classList.toggle('active', showBoltzScorers && affOn && affMode === 'hybrid');
    }
    if (btnDockScorerBoltzStd) {
      btnDockScorerBoltzStd.style.display = showBoltzScorers ? '' : 'none';
      btnDockScorerBoltzStd.classList.toggle('active', showBoltzScorers && affOn && affMode === 'standard');
    }
    if (dockAffinityDetails) {
      dockAffinityDetails.style.display = showBoltzScorers ? '' : 'none';
    }
  }

  function syncDockProfileAndPipeline() {
    const isDock = dockPipeline === 'dock';
    const kiteBinaryLacksApexPlus =
      Boolean(lastCapabilities?.resolved_kite_bin_path) &&
      !lastCapabilities.supports_apex_plus;
    const kiteBinaryLacksBoltz2 =
      Boolean(lastCapabilities?.resolved_kite_bin_path) &&
      !lastCapabilities.supports_boltz2_affinity &&
      !supportsUniversalRescore(lastCapabilities);
    // Apex+ / KITE2 diffusion requires both `dock` pipeline AND a binary advertising `apex+` (`kite-apex-plus-aff`).
    if ((!isDock || kiteBinaryLacksApexPlus) && dockProfile === 'apex_plus') {
      dockProfile = 'apex';
      dockSearch = { ...PROFILE_ENGINE_PRESETS.apex };
    }
    if (kiteBinaryLacksApexPlus && dockSearch.kite2_diffusion) {
      dockSearch = { ...dockSearch, kite2_diffusion: false };
      if (dockProfile === KiteProfile.Custom) {
        if (searchConfigToEngineNames(dockSearch).length === 0) {
          dockProfile = 'apex';
          dockSearch = { ...PROFILE_ENGINE_PRESETS.apex };
        } else {
          dockProfile = matchPresetForSearchConfig(dockSearch) || KiteProfile.Custom;
        }
      }
    }
    if ((!isDock || kiteBinaryLacksBoltz2) && !supportsUniversalRescore(lastCapabilities)) {
      if (affinityPanel.getAffinityConfig()?.enabled) {
        affinityPanel.setAffinityEnabledAndMode({ enabled: false, openDetails: false });
      }
    }
    const isVina = dockPipeline === 'vina';
    const isVinaStyle = isVinaStylePipeline(dockPipeline);
    const isAutoDockGpu = dockPipeline === 'autodock_gpu';
    const supportsVinardoSelect = dockPipeline === 'vina' || dockPipeline === 'smina';
    const isGninaStandalone = dockPipeline === 'gnina_standalone';
    mount.querySelectorAll('[data-dock-pipeline]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.dockPipeline === dockPipeline);
    });
    mount.querySelectorAll('[data-dock-profile]').forEach((btn) => {
      const profKey = btn.dataset.dockProfile;
      const apexPlusBlocked = profKey === 'apex_plus' && kiteBinaryLacksApexPlus;
      btn.classList.toggle('active', profKey === dockProfile);
      btn.disabled = !isDock || apexPlusBlocked;
      if (profKey === 'apex_plus') {
        btn.title = apexPlusBlocked
          ? 'Apex+ requires kite-apex-plus-aff (CUDA or Apple Silicon Metal); installed KITE Apex supports hop / cruise / soar / apex.'
          : 'Apex+ (adds KITE2 diffusion + Boltz-2 GPU affinity)';
      }
    });
    const capIdForComps = dockProfile === 'apex_plus' ? 'apex+' : dockProfile;
    const capMatchForComps =
      dockProfile !== KiteProfile.Custom && Array.isArray(lastCapabilities?.profiles_detail)
        ? lastCapabilities.profiles_detail.find(
            (p) => p.id === dockProfile || p.id === capIdForComps
          )
        : null;
    if (dockProfile !== KiteProfile.Custom) {
      const syncedPreset =
        capMatchForComps?.engines?.length > 0
          ? enginesToSearchConfig(capMatchForComps.engines)
          : PROFILE_ENGINE_PRESETS[dockProfile] || PROFILE_ENGINE_PRESETS.apex;
      dockSearch = { ...syncedPreset };
    } else if (searchConfigToEngineNames(dockSearch).length === 0) {
      dockProfile = 'apex';
      dockSearch = { ...PROFILE_ENGINE_PRESETS.apex };
    }
    const activeGenList = isDock
      ? dockProfile === KiteProfile.Custom
        ? searchConfigToEngineNames(dockSearch)
        : capMatchForComps?.engines?.length > 0
          ? capMatchForComps.engines
          : PROFILE_GENERATOR_NAMES[dockProfile] || PROFILE_GENERATOR_NAMES.apex
      : [];
    mount.querySelectorAll('[data-dock-comp]').forEach((btn) => {
      const compKey = String(btn.dataset.dockComp || '').toLowerCase();
      const searchKey = DOCK_COMP_TO_SEARCH_KEY[compKey];
      const kite2Blocked = compKey === 'kite2' && kiteBinaryLacksApexPlus;
      const isCompActive = isDock && Boolean(searchKey && dockSearch[searchKey]);
      btn.classList.toggle('active', isCompActive);
      btn.setAttribute('aria-pressed', isCompActive ? 'true' : 'false');
      btn.disabled = !isDock || kite2Blocked;
      if (compKey === 'kite2') {
        btn.title = kite2Blocked
          ? 'KITE2 diffusion requires kite-apex-plus-aff; installed KITE Apex supports KITE3 / QVina2 / GNINA / KITE-GA.'
          : 'KITE2 Boltz-2 diffusion generator (Apex+) — Click to toggle · Double-click (or Shift+click) to solo';
      }
    });
    if (dockCompSectionLabel) {
      dockCompSectionLabel.textContent =
        dockProfile === KiteProfile.Custom
          ? 'Search Components (Custom · Click Toggle · Dbl-Click Solo)'
          : 'Search Components (Click Toggle · Dbl-Click Solo)';
    }
    if (dockPipelineSelect) {
      dockPipelineSelect.value = dockPipeline;
    }
    if (dockKiteBinSection) {
      dockKiteBinSection.style.display = isVinaStyle || isAutoDockGpu ? 'none' : 'block';
    }
    if (dockModePresetSection) {
      dockModePresetSection.style.display = isDock ? 'block' : 'none';
    }
    if (dockVinaControls) {
      dockVinaControls.style.display = isVinaStyle ? 'block' : 'none';
    }
    if (dockAdgpuControls) {
      dockAdgpuControls.style.display = isAutoDockGpu ? 'block' : 'none';
    }
    const vinaScoringField = dockVinaScoringSelect?.closest?.('.kite-field');
    if (vinaScoringField) {
      vinaScoringField.style.display = supportsVinardoSelect ? '' : 'none';
    }
    if (dockCnnDeviceField) {
      dockCnnDeviceField.style.display =
        (isVinaStyle && !isGninaStandalone) || isAutoDockGpu || dockPipeline === 'dock_native'
          ? 'none'
          : '';
    }
    if (dockCpuBudgetField) {
      dockCpuBudgetField.style.display = isDock ? '' : 'none';
    }
    if (dockActiveGenerators) {
      const exh = readNumericInput(dockExhaustivenessInput, 8);
      if (dockPipeline === 'dock_native') {
        dockActiveGenerators.textContent = 'kite3 (physical)';
      } else if (dockPipeline === 'gnina_original') {
        dockActiveGenerators.textContent = 'gnina v1.3.3 (original parity)';
      } else if (isVina) {
        const sf = dockVinaScoringSelect?.value === 'vinardo' ? 'vinardo' : 'vina';
        dockActiveGenerators.textContent = isWasmWeb
          ? `Vina WASM (${sf} · exh ${exh} · Web Worker)`
          : `AutoDock Vina (${sf} · exh ${exh})`;
      } else if (dockPipeline === 'qvina2') {
        dockActiveGenerators.textContent = `QuickVina 2 (MC+BFGS · exh ${exh})`;
      } else if (dockPipeline === 'qvina_w') {
        dockActiveGenerators.textContent = `QuickVina-W (wide/blind · exh ${exh})`;
      } else if (dockPipeline === 'smina') {
        const sf = dockVinaScoringSelect?.value === 'vinardo' ? 'vinardo' : 'vina';
        dockActiveGenerators.textContent = `smina (${sf} · exh ${exh})`;
      } else if (isGninaStandalone) {
        const dev = String(dockDeviceSelect?.value || 'auto').toUpperCase();
        dockActiveGenerators.textContent = `GNINA v1.3 Standalone (${dev} · exh ${exh})`;
      } else if (isAutoDockGpu) {
        const devnum = readNumericInput(dockAdgpuDevnumSelect, 1);
        const nrun = readNumericInput(dockAdgpuNrunInput, 20);
        dockActiveGenerators.textContent = `AutoDock-GPU (Device #${devnum} · ${nrun} LGA runs)`;
      } else {
        dockActiveGenerators.textContent = activeGenList.join(' + ');
      }
    }
    if (dockGninaPdbqtHint) {
      dockGninaPdbqtHint.style.display = dockPipeline === 'gnina_original' ? 'block' : 'none';
    }
    if (dockModesInput) {
      dockModesInput.disabled = Boolean(dockExportAllPoses);
    }
    const seedSupported = pipelineSupportsUserSeed(dockPipeline);
    if (dockSeedInput) {
      dockSeedInput.disabled = !seedSupported;
      dockSeedInput.title = seedSupported
        ? 'RNG seed passed directly to the docking engine (0 = random)'
        : 'KITE Apex CLI manages its own internal docking seed (e.g. 20261201) and does not accept --seed on dock; actual effective_seed is recorded in RunManifest.';
    }
    if (dockSeedLabel) {
      dockSeedLabel.textContent = seedSupported ? 'Seed' : 'Seed (Engine)';
    }
    if (dockSeedHint) {
      dockSeedHint.style.display = seedSupported ? 'none' : 'block';
    }
    if (prepLigStripHNote) {
      prepLigStripHNote.textContent =
        isVinaStyle || isAutoDockGpu
          ? 'Vina-family & AutoDock-GPU engines honor Strip H: unchecked retains explicit polar H coordinates in PDBQT; checked strips explicit H (stereo-defining H still requires explicit confirmation).'
          : 'KITE Apex requires heavy-atom SDF: unchecking Strip H rejects ligands with explicit H instead of silently stripping; stereo-defining H (e.g. C=N–H) blocks by default unless confirmed.';
    }
    if (dockCalibrationWrap) {
      dockCalibrationWrap.style.display = dockUseCalibrationChk?.checked ? 'flex' : 'none';
    }
    if (btnRunDocking && !dockingBusy) {
      syncRunDockingButtonLabel();
    }
    const badgeEl = mount.querySelector('#dock-engine-badge');
    if (badgeEl && !lastDockingResult && !btnRunDocking?.disabled) {
      const catEntry = findCatalogEntryById(pipelineToEngineId(dockPipeline));
      if (isVina) {
        const hasVina = Boolean(
          readOptionalText(dockVinaBinInput) || lastCapabilities?.resolved_vina_bin_path
        );
        badgeEl.textContent =
          lastCapabilities?.vina_binary_version || (hasVina ? 'Vina Ready' : 'No Vina');
        badgeEl.className = `kite-badge ${hasVina ? 'ok' : 'warn'}`;
      } else if (isVinaStyle || isAutoDockGpu) {
        const ready = Boolean(catEntry && isEngineReadyState(catEntry.state));
        badgeEl.textContent = ready
          ? `${catEntry.short_label} Ready${catEntry.execution_mode === 'wsl2' ? ' (WSL2)' : ''}`
          : catEntry?.state === 'unsupported_platform'
            ? 'Unsupported OS'
            : 'Install Needed';
        badgeEl.className = `kite-badge ${ready ? 'ok' : 'warn'}`;
      } else {
        const manualKite = getEffectiveBinPath();
        const modelNeeds = getEngineModelSetupNeeds(catEntry, dockPipeline);
        if (modelNeeds.needsSetup) {
          badgeEl.textContent = 'Models Needed';
          badgeEl.className = 'kite-badge warn';
        } else if (lastCapabilities?.binary_version) {
          badgeEl.textContent = lastCapabilities.binary_version;
          badgeEl.className = 'kite-badge ok';
        } else if (manualKite) {
          badgeEl.textContent = 'Custom KITE Path';
          badgeEl.className = 'kite-badge ok';
        } else if (lastCapabilities?.resolved_kite_bin_path) {
          badgeEl.textContent = 'CLI Ready';
          badgeEl.className = 'kite-badge ok';
        } else {
          badgeEl.textContent = 'KITE CLI Missing';
          badgeEl.className = 'kite-badge warn';
        }
      }
    }
    renderEngineInstallerUI();
    syncScorerChips();
    syncBatchEngineSummary();
    campaignWizard?.onEngineChanged?.();
  }

  function syncBatchEngineSummary() {
    if (!dockBatchEngineSummary) return;
    const posesLabel = dockExportAllPoses
      ? 'All poses'
      : `Top ${readNumericInput(dockModesInput, 10)}`;
    const jobsRaw = String(batchJobsSelect?.value ?? '').trim();
    const jobsLabel = jobsRaw ? `${jobsRaw} job${jobsRaw === '1' ? '' : 's'}` : 'Auto jobs';
    const devRaw = String(dockDeviceSelect?.value || 'auto').toUpperCase();
    const resPct = Number(dockResourcesSelect?.value || 80);
    const threadsVal = Math.max(0, Math.trunc(readNumericInput(dockThreadsSelect, 0)));
    const affCfg = affinityPanel.getAffinityConfig();
    const affTag = affCfg?.enabled ? ` · Boltz-2 ${affCfg.mode === 'standard' ? 'Std' : 'Hybrid'}` : '';

    if (dockPipeline === 'vina') {
      const sf = dockVinaScoringSelect?.value === 'vinardo' ? 'Vinardo' : 'Vina';
      const exh = readNumericInput(dockExhaustivenessInput, 8);
      const thrLabel = threadsVal > 0 ? `${threadsVal} CPUs/job` : 'Auto CPUs';
      dockBatchEngineSummary.textContent = `Batch Plan: Vina 1.2.7 (${sf}) · exh ${exh} · ${jobsLabel} × ${thrLabel} · ${posesLabel}${affTag}`;
    } else if (dockPipeline === 'qvina2' || dockPipeline === 'qvina_w' || dockPipeline === 'smina') {
      const exh = readNumericInput(dockExhaustivenessInput, 8);
      const thrLabel = threadsVal > 0 ? `${threadsVal} CPUs/job` : 'Auto CPUs';
      const engLabel =
        dockPipeline === 'qvina2'
          ? 'QuickVina 2'
          : dockPipeline === 'qvina_w'
            ? 'QuickVina-W'
            : `smina (${dockVinaScoringSelect?.value === 'vinardo' ? 'Vinardo' : 'Vina'})`;
      dockBatchEngineSummary.textContent = `Batch Plan: ${engLabel} · exh ${exh} · ${jobsLabel} × ${thrLabel} · ${posesLabel}${affTag}`;
    } else if (dockPipeline === 'gnina_standalone') {
      const exh = readNumericInput(dockExhaustivenessInput, 8);
      dockBatchEngineSummary.textContent = `Batch Plan: GNINA v1.3 Standalone · ${devRaw} · exh ${exh} · ${posesLabel}${affTag}`;
    } else if (dockPipeline === 'autodock_gpu') {
      const devnum = readNumericInput(dockAdgpuDevnumSelect, 1);
      const nrun = readNumericInput(dockAdgpuNrunInput, 20);
      dockBatchEngineSummary.textContent = `Batch Plan: AutoDock-GPU (Device #${devnum} · ${nrun} LGA runs) · shared AutoGrid4 maps · ${posesLabel}${affTag}`;
    } else if (dockPipeline === 'dock_native') {
      dockBatchEngineSummary.textContent = `Batch Plan: KITE3 Native (physical) · ${posesLabel} · per-ligand search${affTag}`;
    } else if (dockPipeline === 'gnina_original') {
      dockBatchEngineSummary.textContent = `Batch Plan: GNINA v1.3.3 Original · ${devRaw} · --cnn-receptor-pdb · ${posesLabel}${affTag}`;
    } else {
      const customGens =
        dockProfile === KiteProfile.Custom ? searchConfigToEngineNames(dockSearch) : [];
      const prof =
        dockProfile === 'apex_plus'
          ? 'Apex+'
          : dockProfile === KiteProfile.Custom
            ? `Custom (${customGens.join('+')})`
            : dockProfile;
      const calTag = dockUseCalibrationChk?.checked ? ' · Calibrated' : '';
      const runnerTag =
        dockProfile === 'apex_plus' ||
        dockProfile === KiteProfile.Custom ||
        devRaw === 'CUDA' ||
        dockUseCalibrationChk?.checked ||
        resPct <= 60
          ? `per-ligand (${devRaw} · ${resPct}% CPU)`
          : `${jobsLabel} · ${resPct}% CPU`;
      dockBatchEngineSummary.textContent = `Batch Plan: KITE Apex (${prof}) · ${runnerTag} · ${posesLabel}${calTag}${affTag}`;
    }
  }

  function applyDockWorkflowMode(mode) {
    dockWorkflowMode = mode === 'batch' && !isWebEdition ? 'batch' : 'single';
    const isBatch = dockWorkflowMode === 'batch';

    if (btnDockModeSingle) {
      btnDockModeSingle.classList.toggle('active', !isBatch);
      btnDockModeSingle.setAttribute('aria-selected', !isBatch ? 'true' : 'false');
    }
    if (btnDockModeBatch) {
      btnDockModeBatch.classList.toggle('active', isBatch);
      btnDockModeBatch.setAttribute('aria-selected', isBatch ? 'true' : 'false');
    }
    if (dockInputsTitle) {
      dockInputsTitle.textContent = isBatch
        ? 'Ligand Screening Library'
        : 'Receptor & Target Ligand';
    }
    if (dockSingleLigandRow) {
      dockSingleLigandRow.style.display = isBatch ? 'none' : '';
    }
    if (ligandLibTableWrap) {
      ligandLibTableWrap.style.display = isBatch ? '' : 'none';
    }
    if (dockEngineTitle) {
      dockEngineTitle.textContent = isBatch ? 'Batch Docking Engine' : 'Docking Engine';
    }
    if (dockBatchJobsField) {
      dockBatchJobsField.style.display = isBatch ? '' : 'none';
    }
    if (dockBatchEngineSummary) {
      dockBatchEngineSummary.style.display = isBatch ? '' : 'none';
    }
    if (dockBatchTuningWrap) {
      dockBatchTuningWrap.style.display =
        isBatch || Boolean(dockAdvancedDetails?.open) ? '' : 'none';
    }
    if (dockSingleRunWrap) {
      dockSingleRunWrap.style.display = isBatch ? 'none' : '';
    }
    if (cardDockBatch && !isWebEdition) {
      cardDockBatch.style.display = isBatch ? '' : 'none';
    }
    if (batchWizardLaunchRow && !isWebEdition) {
      batchWizardLaunchRow.style.display = isBatch ? '' : 'none';
    }
    if (!isBatch && campaignWizard?.isWizardOpen?.()) {
      campaignWizard.closeWizard();
    }
    notifyDockingSettingsChanged(`workflow mode changed to ${dockWorkflowMode}`);
    if (isBatch) {
      syncMultiTargetInventory();
      renderMultiTargetsTable();
      syncBatchEngineSummary();
    }
  }

  function readNumericInput(inputEl, fallback) {
    const raw = String(inputEl?.value ?? '').trim();
    if (raw === '') return fallback;
    const n = Number(raw);
    return Number.isFinite(n) ? n : fallback;
  }

  function readOptionalText(inputEl) {
    const raw = String(inputEl?.value ?? '').trim();
    return raw.length > 0 ? raw : null;
  }

  function readDockingConfig() {
    const binPath = getEffectiveBinPath();
    const resPct = Number(dockResourcesSelect?.value || 80);
    const timeoutVal = readNumericInput(dockTimeoutInput, execTimeoutSecs || 600);
    const livePipeline =
      dockPipelineSelect && String(dockPipelineSelect.value || '').trim()
        ? String(dockPipelineSelect.value).trim()
        : dockPipeline;
    const kiteBinaryLacksApexPlus =
      Boolean(lastCapabilities?.resolved_kite_bin_path) &&
      !lastCapabilities.supports_apex_plus;
    const kiteBinaryLacksBoltz2 =
      Boolean(lastCapabilities?.resolved_kite_bin_path) &&
      !lastCapabilities.supports_boltz2_affinity &&
      !supportsUniversalRescore(lastCapabilities);
    let effectiveProfile =
      livePipeline === 'dock' && !kiteBinaryLacksApexPlus
        ? dockProfile
        : dockProfile === 'apex_plus'
          ? 'apex'
          : dockProfile;
    const capId = effectiveProfile === 'apex_plus' ? 'apex+' : effectiveProfile;
    const capMatch =
      effectiveProfile !== KiteProfile.Custom && Array.isArray(lastCapabilities?.profiles_detail)
        ? lastCapabilities.profiles_detail.find((p) => p.id === effectiveProfile || p.id === capId)
        : null;
    const presetSearch =
      capMatch?.engines?.length > 0
        ? enginesToSearchConfig(capMatch.engines)
        : PROFILE_ENGINE_PRESETS[effectiveProfile] || PROFILE_ENGINE_PRESETS.apex;
    let effectiveSearch = { ...presetSearch };
    if (livePipeline === 'dock' && effectiveProfile === KiteProfile.Custom) {
      const candidateSearch = {
        kite3_grid_lbfgs: Boolean(dockSearch.kite3_grid_lbfgs),
        qvina_mc_bfgs: Boolean(dockSearch.qvina_mc_bfgs),
        gnina_physics_search: Boolean(dockSearch.gnina_physics_search),
        kite_ga_chemplp: Boolean(dockSearch.kite_ga_chemplp),
        kite2_diffusion: kiteBinaryLacksApexPlus ? false : Boolean(dockSearch.kite2_diffusion),
      };
      if (searchConfigToEngineNames(candidateSearch).length > 0) {
        effectiveSearch = candidateSearch;
        const matched = matchPresetForSearchConfig(candidateSearch);
        if (matched) effectiveProfile = matched;
      } else {
        effectiveProfile = KiteProfile.Apex;
        effectiveSearch = { ...PROFILE_ENGINE_PRESETS.apex };
      }
    }
    const liveLigRaw = dockLigandSelect
      ? String(dockLigandSelect.value || '').trim()
      : String(dockTargetLigandId || '').trim();
    const liveLigandId =
      liveLigRaw && liveLigRaw !== TARGET_SELECTED_LIBRARY_BATCH ? liveLigRaw : null;
    const liveExportAllPoses = dockAllPosesChk
      ? Boolean(dockAllPosesChk.checked)
      : Boolean(dockExportAllPoses);
    const isVina = livePipeline === 'vina';
    const isSmina = livePipeline === 'smina';
    const isVinaStyle = isVinaStylePipeline(livePipeline);
    const vinaBinPath = readOptionalText(dockVinaBinInput);
    const rawAffinity = affinityPanel.getAffinityConfig();
    const effectiveAffinity =
      (livePipeline === 'dock' && !kiteBinaryLacksBoltz2) ||
      supportsUniversalRescore(lastCapabilities)
        ? rawAffinity
        : { ...rawAffinity, enabled: false };
    return {
      ligand_id: liveLigandId,
      pipeline: livePipeline,
      num_modes: readNumericInput(dockModesInput, 10),
      export_all_poses: liveExportAllPoses,
      exhaustiveness: readNumericInput(dockExhaustivenessInput, 8),
      seed: readNumericInput(dockSeedInput, 42),
      profile: effectiveProfile,
      search: { ...effectiveSearch },
      scoring: {
        scoring_function:
          isVina || isSmina
            ? dockVinaScoringSelect?.value || 'vina_empirical'
            : isVinaStyle
              ? 'vina_empirical'
              : 'apex_consensus',
        vdw_dispersion: true,
        hbond: true,
        hydrophobic: true,
        electrostatic: true,
        metal_coordination: true,
        torsional_penalty: true,
      },
      runtime: {
        threads: Math.max(0, Math.min(64, Math.trunc(readNumericInput(dockThreadsSelect, 0)))),
        resources_pct: [60, 80, 100].includes(resPct) ? resPct : 80,
        compute_device: dockDeviceSelect?.value || 'auto',
        use_calibration: Boolean(dockUseCalibrationChk?.checked),
        calibration_file: readOptionalText(dockCalibrationPathInput),
        ort_dylib_path: readOptionalText(dockOrtDylibInput),
        cuda_visible_devices: readOptionalText(dockCudaDevicesInput),
        cnn_model_dir: readOptionalText(dockCnnModelDirInput),
        mmff94_data_path: readOptionalText(dockMmff94DataInput),
        gpu_device_index:
          livePipeline === 'autodock_gpu'
            ? Math.max(1, Math.min(16, Math.trunc(readNumericInput(dockAdgpuDevnumSelect, 1))))
            : null,
        autogrid_bin_path:
          livePipeline === 'autodock_gpu' ? readOptionalText(dockAutogridBinInput) : null,
        autodock_nrun:
          livePipeline === 'autodock_gpu'
            ? Math.max(1, Math.min(1000, Math.trunc(readNumericInput(dockAdgpuNrunInput, 20))))
            : null,
      },
      prep: readPrepConfig(),
      prepared_inputs: {
        vina_receptor_pdbqt: preparedInputsState.vina_receptor_pdbqt,
        vina_ligand_pdbqt: preparedInputsState.vina_ligand_pdbqt,
        ga_receptor_pdbqt: preparedInputsState.ga_receptor_pdbqt,
        gnina_reference_sdf: preparedInputsState.gnina_reference_sdf,
        ga_reference_sdf: preparedInputsState.ga_reference_sdf,
        pass_cnn_receptor_pdb: Boolean(dockPassCnnPdbChk?.checked ?? true),
      },
      execution: {
        profile: binPath ? 'external_binary' : 'auto',
        kite_bin_path: binPath,
        vina_bin_path: vinaBinPath,
        protocol: execProtocol || 'kite_cli',
        timeout_secs: timeoutVal,
        pocket_format: dockPocketFormatSelect?.value || 'box_json',
      },
      affinity: effectiveAffinity,
    };
  }

  function applyPreparedBadge(badgeId, payload, fallbackLabel) {
    const el = mount.querySelector(badgeId);
    if (!el) return;
    if (payload && payload.filename) {
      el.textContent = payload.filename;
      el.className = 'kite-badge ok';
    } else {
      el.textContent = fallbackLabel;
      el.className = 'kite-badge';
    }
  }

  function applyDockingConfig(cfg) {
    if (!cfg || typeof cfg !== 'object') return;
    if (cfg.ligand_id !== undefined || cfg.ligandId !== undefined) {
      const lid = cfg.ligand_id !== undefined ? cfg.ligand_id : cfg.ligandId;
      dockTargetLigandId = lid ? String(lid).trim() || null : null;
      if (dockLigandSelect) dockLigandSelect.value = dockTargetLigandId || '';
    }
    if (cfg.pipeline !== undefined) {
      dockPipeline = String(cfg.pipeline).trim().toLowerCase() || 'dock';
    }
    if (cfg.num_modes !== undefined) dockModesInput.value = String(cfg.num_modes);
    else if (cfg.numModes !== undefined) dockModesInput.value = String(cfg.numModes);
    if (cfg.export_all_poses !== undefined || cfg.exportAllPoses !== undefined) {
      dockExportAllPoses = Boolean(
        cfg.export_all_poses !== undefined ? cfg.export_all_poses : cfg.exportAllPoses
      );
      if (dockAllPosesChk) dockAllPosesChk.checked = dockExportAllPoses;
    }
    if (cfg.seed !== undefined && dockSeedInput) dockSeedInput.value = String(cfg.seed);
    if (cfg.exhaustiveness !== undefined && dockExhaustivenessInput) {
      dockExhaustivenessInput.value = String(cfg.exhaustiveness);
    }

    let explicitNamedProfile = false;
    if (cfg.profile !== undefined) {
      const nextProf = String(cfg.profile).trim().toLowerCase();
      if (PROFILE_ENGINE_PRESETS[nextProf]) {
        dockProfile = nextProf;
        dockSearch = { ...PROFILE_ENGINE_PRESETS[nextProf] };
        explicitNamedProfile = true;
      } else if (nextProf === KiteProfile.Custom) {
        dockProfile = KiteProfile.Custom;
      }
    }
    if (!explicitNamedProfile && cfg.search && typeof cfg.search === 'object') {
      const nextSearch = {
        kite3_grid_lbfgs: Boolean(cfg.search.kite3_grid_lbfgs),
        qvina_mc_bfgs: Boolean(cfg.search.qvina_mc_bfgs),
        gnina_physics_search: Boolean(cfg.search.gnina_physics_search),
        kite_ga_chemplp: Boolean(cfg.search.kite_ga_chemplp),
        kite2_diffusion: Boolean(cfg.search.kite2_diffusion),
      };
      if (searchConfigToEngineNames(nextSearch).length > 0) {
        dockSearch = nextSearch;
        dockProfile = matchPresetForSearchConfig(nextSearch) || KiteProfile.Custom;
      } else if (dockProfile === KiteProfile.Custom) {
        dockProfile = KiteProfile.Apex;
        dockSearch = { ...PROFILE_ENGINE_PRESETS.apex };
      }
    }

    if (cfg.scoring && typeof cfg.scoring === 'object') {
      const rawSf = cfg.scoring.scoring_function ?? cfg.scoring.scoringFunction;
      if (rawSf !== undefined && dockVinaScoringSelect) {
        const sf = String(rawSf).trim().toLowerCase();
        if (sf === 'vina_empirical' || sf === 'vinardo') {
          dockVinaScoringSelect.value = sf;
        }
      }
    }

    if (cfg.runtime && typeof cfg.runtime === 'object') {
      if (cfg.runtime.threads !== undefined && dockThreadsSelect) {
        const t = Math.max(0, Math.min(64, Math.trunc(Number(cfg.runtime.threads) || 0)));
        dockThreadsSelect.value = String(t);
      }
      if (cfg.runtime.resources_pct !== undefined && dockResourcesSelect) {
        dockResourcesSelect.value = String(cfg.runtime.resources_pct);
      }
      if (cfg.runtime.compute_device !== undefined && dockDeviceSelect) {
        const dev = String(cfg.runtime.compute_device).toLowerCase();
        dockDeviceSelect.value = dev === 'gpu' ? 'cuda' : dev;
      }
      if (cfg.runtime.use_calibration !== undefined && dockUseCalibrationChk) {
        dockUseCalibrationChk.checked = Boolean(cfg.runtime.use_calibration);
      }
      if (cfg.runtime.calibration_file !== undefined && dockCalibrationPathInput) {
        dockCalibrationPathInput.value = cfg.runtime.calibration_file || '';
      }
      if (cfg.runtime.ort_dylib_path !== undefined && dockOrtDylibInput) {
        dockOrtDylibInput.value = cfg.runtime.ort_dylib_path || '';
      }
      if (cfg.runtime.cuda_visible_devices !== undefined && dockCudaDevicesInput) {
        dockCudaDevicesInput.value = cfg.runtime.cuda_visible_devices || '';
      }
      if (cfg.runtime.cnn_model_dir !== undefined && dockCnnModelDirInput) {
        dockCnnModelDirInput.value = cfg.runtime.cnn_model_dir || '';
      }
      if (cfg.runtime.mmff94_data_path !== undefined && dockMmff94DataInput) {
        dockMmff94DataInput.value = cfg.runtime.mmff94_data_path || '';
      }
    }

    if (cfg.prep && typeof cfg.prep === 'object') {
      applyPrepConfig(cfg.prep);
    }

    if (cfg.prepared_inputs && typeof cfg.prepared_inputs === 'object') {
      const pi = cfg.prepared_inputs;
      for (const k of [
        'vina_receptor_pdbqt',
        'vina_ligand_pdbqt',
        'ga_receptor_pdbqt',
        'gnina_reference_sdf',
        'ga_reference_sdf',
      ]) {
        if (pi[k] !== undefined) preparedInputsState[k] = pi[k];
      }
      if (pi.pass_cnn_receptor_pdb !== undefined) {
        preparedInputsState.pass_cnn_receptor_pdb = Boolean(pi.pass_cnn_receptor_pdb);
        if (dockPassCnnPdbChk) dockPassCnnPdbChk.checked = preparedInputsState.pass_cnn_receptor_pdb;
      }
      applyPreparedBadge('#pi-vina-rec-badge', preparedInputsState.vina_receptor_pdbqt, 'Auto');
      applyPreparedBadge('#pi-vina-lig-badge', preparedInputsState.vina_ligand_pdbqt, 'Auto');
      applyPreparedBadge('#pi-ga-rec-badge', preparedInputsState.ga_receptor_pdbqt, 'Auto');
      applyPreparedBadge('#pi-gnina-ref-badge', preparedInputsState.gnina_reference_sdf, 'None');
      applyPreparedBadge('#pi-ga-ref-badge', preparedInputsState.ga_reference_sdf, 'None');
    }

    if (cfg.execution && typeof cfg.execution === 'object') {
      if (cfg.execution.kite_bin_path !== undefined) {
        dockKiteBinInput.value = cfg.execution.kite_bin_path || '';
      } else if (cfg.execution.kiteBinPath !== undefined) {
        dockKiteBinInput.value = cfg.execution.kiteBinPath || '';
      }
      if (dockVinaBinInput) {
        if (cfg.execution.vina_bin_path !== undefined) {
          dockVinaBinInput.value = cfg.execution.vina_bin_path || '';
        } else if (cfg.execution.vinaBinPath !== undefined) {
          dockVinaBinInput.value = cfg.execution.vinaBinPath || '';
        }
      }
      if (cfg.execution.protocol !== undefined) {
        execProtocol = String(cfg.execution.protocol);
      }
      if (cfg.execution.timeout_secs !== undefined) {
        execTimeoutSecs = Number(cfg.execution.timeout_secs);
        if (dockTimeoutInput) dockTimeoutInput.value = String(execTimeoutSecs);
      } else if (cfg.execution.timeoutSecs !== undefined) {
        execTimeoutSecs = Number(cfg.execution.timeoutSecs);
        if (dockTimeoutInput) dockTimeoutInput.value = String(execTimeoutSecs);
      }
      if (cfg.execution.pocket_format !== undefined && dockPocketFormatSelect) {
        dockPocketFormatSelect.value = String(cfg.execution.pocket_format);
      }
    }

    if (cfg.affinity !== undefined) {
      affinityPanel.setAffinityConfig(cfg.affinity);
    }

    syncDockProfileAndPipeline();
    notifyDockingSettingsChanged('docking config updated');
  }

  function renderPoseBreakdown(pose) {
    if (!dockPoseBreakdown) return;
    if (!pose) {
      dockPoseBreakdown.innerHTML = '';
      return;
    }
    const pills = [];
    if (pose.crystal_rmsd_angstrom != null && Number.isFinite(Number(pose.crystal_rmsd_angstrom))) {
      const cryVal = Number(pose.crystal_rmsd_angstrom);
      const rawNote =
        pose.crystal_rmsd_raw_angstrom != null && Number.isFinite(Number(pose.crystal_rmsd_raw_angstrom))
          ? ` (1:1 ${Number(pose.crystal_rmsd_raw_angstrom).toFixed(2)} Å)`
          : '';
      pills.push(
        `<span class="kite-breakdown-pill" title="Heavy-atom symmetry-corrected RMSD vs crystal ligand${escapeHtml(rawNote)}"><span>Crystal RMSD</span>${cryVal.toFixed(2)} Å</span>`
      );
    }
    if (Array.isArray(pose.model_scores) && pose.model_scores.length === 3) {
      const modelNames = ['dense_1_3', 'PT_KD_3', 'crossdock_KD_4'];
      pose.model_scores.forEach((sc, idx) => {
        const pk = Array.isArray(pose.model_affinities_pk) ? pose.model_affinities_pk[idx] : null;
        const pkStr = pk != null && Number.isFinite(Number(pk)) ? ` / pK ${Number(pk).toFixed(2)}` : '';
        pills.push(
          `<span class="kite-breakdown-pill"><span>${modelNames[idx]}</span>${Number(sc).toFixed(3)}${pkStr}</span>`
        );
      });
    }
    if (pose.cnn_affinity_pk != null && Number.isFinite(Number(pose.cnn_affinity_pk)) && Number(pose.cnn_affinity_pk) > 0 && lastDockingResult?.pipeline !== 'dock_native' && lastDockingResult?.pipeline !== 'vina') {
      const dgCnn =
        pose.affinity_kcal != null && Number.isFinite(Number(pose.affinity_kcal))
          ? Number(pose.affinity_kcal)
          : -1.364 * Number(pose.cnn_affinity_pk);
      pills.push(
        `<span class="kite-breakdown-pill" title="Derived from 3-CNN Affinity pK via ΔG_CNN = −1.364 × pK (kcal/mol)"><span>ΔG_CNN</span>${dgCnn.toFixed(2)} kcal/mol</span>`
      );
    }
    if (pose.native_score != null && Number.isFinite(Number(pose.native_score))) {
      const natMeta = getNativeScoreUnitMeta(pose.source_engine, lastDockingResult?.pipeline);
      const unitSuffix = natMeta.unit ? ` ${natMeta.unit}` : '';
      pills.push(
        `<span class="kite-breakdown-pill" title="${escapeHtml(natMeta.tooltip)}"><span>${escapeHtml(natMeta.label)}</span>${Number(pose.native_score).toFixed(2)}${escapeHtml(unitSuffix)}</span>`
      );
    }
    if (pose.ligand_efficiency != null && Number.isFinite(Number(pose.ligand_efficiency))) {
      pills.push(
        `<span class="kite-breakdown-pill" title="Ligand Efficiency = −ΔG / N_heavy"><span>LE</span>${Number(pose.ligand_efficiency).toFixed(2)}</span>`
      );
    }
    if (pose.pose_trust && typeof pose.pose_trust === 'object') {
      const pt = pose.pose_trust;
      const st = String(pt.status || 'valid').toLowerCase();
      const passed = Number(pt.passed_checks ?? 0);
      const total = Number(pt.total_checks ?? 7);
      const issues = Array.isArray(pt.checks)
        ? pt.checks.filter((c) => c.severity !== 'pass').map((c) => `${c.name}: ${c.detail}`)
        : [];
      const tip = issues.length
        ? issues.join(' | ')
        : `All ${total} PoseBusters-inspired physical validity checks passed (min protein vdW ratio ${Number(pt.min_protein_vdw_ratio ?? 1).toFixed(2)})`;
      const stBg =
        st === 'invalid'
          ? 'background:#fee2e2;color:#991b1b;border-color:#fca5a5;'
          : st === 'caution'
            ? 'background:#fef3c7;color:#92400e;border-color:#fcd34d;'
            : 'background:#dcfce7;color:#15803d;border-color:#86efac;';
      const stLbl = st === 'invalid' ? 'Invalid' : st === 'caution' ? 'Caution' : 'PB-Valid';
      pills.push(
        `<span class="kite-breakdown-pill kite-pose-trust-pill" data-trust-status="${escapeHtml(st)}" style="${stBg}" title="${escapeHtml(tip)}"><span>Pose Trust</span>${stLbl} ${passed}/${total}</span>`
      );
    }
    if (pose.boltz2_affinity && typeof pose.boltz2_affinity === 'object') {
      const b2 = pose.boltz2_affinity;
      if (b2.est_pk != null && Number.isFinite(Number(b2.est_pk))) {
        pills.push(`<span class="kite-breakdown-pill"><span>Boltz-2 pK</span>${Number(b2.est_pk).toFixed(3)}</span>`);
      }
      if (b2.s_rank != null && Number.isFinite(Number(b2.s_rank))) {
        pills.push(`<span class="kite-breakdown-pill"><span>S_rank</span>${Number(b2.s_rank).toFixed(3)}</span>`);
      }
      if (b2.p_bind != null && Number.isFinite(Number(b2.p_bind))) {
        pills.push(`<span class="kite-breakdown-pill"><span>P(bind)</span>${(Number(b2.p_bind) * 100).toFixed(1)}%</span>`);
      }
      if (b2.in_anchor_basin) {
        pills.push('<span class="kite-breakdown-pill"><span>Basin</span>2.0 Å Anchor</span>');
      }
    }
    const poseCid = String(lastDockingResult?.complex_id || activeReferenceComplexId || '').toUpperCase();
    const poseRunId = Number(lastDockingResult?.run_id || 0);
    const poseKey = buildPoseTriageKey(poseCid, poseRunId, pose.pose_id ?? 1);
    const poseTriage = getTriageEntry(hitTriageMap, poseKey);
    const poseSt = poseTriage?.status || 'unreviewed';
    pills.push(
      `<span class="kite-breakdown-pill kite-pose-triage-inline" data-pose-triage-key="${escapeHtml(poseKey)}"><span>Triage</span>` +
        `<button type="button" class="kite-triage-mini${poseSt === 'keep' ? ' is-keep' : ''}" data-pose-triage-set="keep" title="Mark pose Keep">&#10003;</button>` +
        `<button type="button" class="kite-triage-mini${poseSt === 'review' ? ' is-review' : ''}" data-pose-triage-set="review" title="Mark pose Review">?</button>` +
        `<button type="button" class="kite-triage-mini${poseSt === 'reject' ? ' is-reject' : ''}" data-pose-triage-set="reject" title="Mark pose Reject">&#10005;</button>` +
        `</span>`
    );
    if (pills.length === 1 && pose.breakdown) {
      const b = pose.breakdown;
      const fmt = (v) => (Number.isFinite(Number(v)) ? Number(v).toFixed(2) : '0.00');
      dockPoseBreakdown.innerHTML = `
        <span class="kite-breakdown-pill"><span>vdW</span>${fmt(b.vdw_kcal)}</span>
        <span class="kite-breakdown-pill"><span>H-B</span>${fmt(b.hbond_kcal)}</span>
        <span class="kite-breakdown-pill"><span>Hyd</span>${fmt(b.hydrophobic_kcal)}</span>
        <span class="kite-breakdown-pill"><span>Elec</span>${fmt(b.electrostatic_kcal)}</span>
        <span class="kite-breakdown-pill"><span>Met</span>${fmt(b.metal_kcal)}</span>
        ${pills[0]}
      `;
    } else {
      dockPoseBreakdown.innerHTML = pills.join('');
    }
    dockPoseBreakdown.querySelectorAll('[data-pose-triage-set]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const targetStatus = btn.dataset.poseTriageSet;
        const nextStatus = poseSt === targetStatus ? 'unreviewed' : targetStatus;
        hitTriageMap = setTriageDecision(hitTriageMap, {
          key: poseKey,
          complexId: poseCid,
          ligandId: String(lastDockingResult?.ligand_id || 'crystal_ligand'),
          poseId: Number(pose.pose_id ?? 1),
          status: nextStatus,
        });
        renderPoseBreakdown(pose);
      });
    });
  }

  function renderDockProgressSteps() {
    if (!dockProgressSteps) return;
    dockProgressSteps.innerHTML = dockProgressStepsList
      .map(
        (step) => `
          <div class="kite-dock-progress-step ${step.done ? 'is-done' : 'is-active'}">
            <span>${step.done ? '&#10003;' : '&#9679;'} ${escapeHtml(step.stage)}</span>
            <span class="kite-mono-meta">${escapeHtml(step.elapsedSec)}</span>
          </div>`
      )
      .join('');
  }

  function renderDockingArtifactsBar(artifacts) {
    if (!dockArtifactsBar) return;
    if (!artifacts || typeof artifacts !== 'object') {
      dockArtifactsBar.innerHTML = '';
      return;
    }
    const entries = [
      { key: 'poses_sdf', label: 'poses.sdf', filename: 'poses.sdf', mime: 'chemical/x-mdl-sdfile' },
      { key: 'poses_pdbqt', label: 'poses.pdbqt', filename: 'poses.pdbqt', mime: 'text/plain' },
      { key: 'results_csv', label: 'results.csv', filename: 'results.csv', mime: 'text/csv' },
      { key: 'results_txt', label: 'results.txt', filename: 'results.txt', mime: 'text/plain' },
      { key: 'complex_top1_pdb', label: 'complex_top1.pdb', filename: 'complex_top1.pdb', mime: 'chemical/x-pdb' },
      { key: 'run_json', label: 'run.json', filename: 'run.json', mime: 'application/json' },
      {
        key: 'pocket_text',
        label: String(artifacts.pocket_text || '').trim().startsWith('{') ? 'box.json' : 'config.txt',
        filename: String(artifacts.pocket_text || '').trim().startsWith('{') ? 'box.json' : 'config.txt',
        mime: String(artifacts.pocket_text || '').trim().startsWith('{') ? 'application/json' : 'text/plain',
      },
      { key: 'citations_txt', label: 'CITATIONS.txt', filename: 'CITATIONS.txt', mime: 'text/plain' },
    ].filter((it) => typeof artifacts[it.key] === 'string' && artifacts[it.key].length > 0);

    if (!entries.length) {
      dockArtifactsBar.innerHTML = '';
      return;
    }

    dockArtifactsBar.innerHTML = entries
      .map(
        (it) =>
          `<button class="kite-artifact-pill" type="button" data-artifact-key="${it.key}">${escapeHtml(it.label)}</button>`
      )
      .join('');

    dockArtifactsBar.querySelectorAll('[data-artifact-key]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const meta = entries.find((e) => e.key === btn.dataset.artifactKey);
        if (!meta) return;
        const content = artifacts[meta.key];
        onDownloadArtifact?.({ filename: meta.filename, mimeType: meta.mime, content });
        if (!onDownloadArtifact) {
          triggerTextDownload(meta.filename, meta.mime, content);
        }
      });
    });
  }

  function isRedockingActiveState() {
    const activePose = currentPoses.find((p) => p.pose_id === selectedPoseId) || currentPoses[0] || null;
    return Boolean(
      lastDockingResult &&
        !lastDockingResult.ligand_id &&
        activePose &&
        (lastDockingResult.is_redocking || activePose.crystal_rmsd_angstrom != null)
    );
  }

  function syncRedockingDisplay() {
    const activePose = currentPoses.find((p) => p.pose_id === selectedPoseId) || currentPoses[0] || null;
    const isRedocking = isRedockingActiveState();
    const crystalComp = sceneAppearanceState.components?.crystalLigand || {};
    const ligComp = sceneAppearanceState.components?.ligand || {};
    const crystColor = crystalComp.color || '#d97706';
    const rawLigColor = ligComp.color || '#d97706';
    const poseColor =
      isRedocking && rawLigColor.toLowerCase() === '#d97706' ? '#10b981' : rawLigColor;
    const isCrystalVis = Boolean(crystalComp.visible && crystalOverlayVisible);
    const isLigVis = Boolean(ligComp.visible);
    const crystalResName = lastDockingResult?.crystal_ligand_res
      ? String(lastDockingResult.crystal_ligand_res)
      : 'Ref';

    const analyzePoseBadge = mount.querySelector('#analyze-pose-badge');
    if (analyzePoseBadge) {
      if (activePose) {
        const scoreSummary = formatPoseScoreSummary(activePose, lastDockingResult);
        const rmsdSuffix =
          activePose.crystal_rmsd_angstrom != null &&
          Number.isFinite(Number(activePose.crystal_rmsd_angstrom))
            ? ` · RMSD ${Number(activePose.crystal_rmsd_angstrom).toFixed(2)} Å`
            : '';
        analyzePoseBadge.textContent = `Pose #${activePose.pose_id} (${scoreSummary.badgeMetric}${rmsdSuffix})`;
        analyzePoseBadge.title = scoreSummary.affinityTooltip;
      } else {
        const failedBatch =
          lastDockingResult &&
          (!Array.isArray(lastDockingResult.poses) || lastDockingResult.poses.length === 0) &&
          (lastDockingResult.status === 'failed' || Boolean(lastDockingResult.error) || lastDockingResult.batch_id != null)
            ? {
                ligand_id: lastDockingResult.ligand_id,
                ligand_name: lastDockingResult.ligand_id,
                statusLabel: lastDockingResult.status === 'failed' || lastDockingResult.error ? 'Failed' : '0 Poses',
              }
            : null;
        analyzePoseBadge.textContent = resolveMolstarPosePillLabel({
          activePose: null,
          activeBatchRowFailed: failedBatch,
          hasCrystalLigand: activeReceptorHasCrystalLigand,
        });
        analyzePoseBadge.title = failedBatch && lastDockingResult?.error ? String(lastDockingResult.error) : '';
      }
    }

    for (const btn of [btnToggleCrystalOverlay, btnAnalyzeCrystalOverlay]) {
      if (!btn) continue;
      btn.classList.toggle('active', isCrystalVis);
      btn.setAttribute('aria-pressed', isCrystalVis ? 'true' : 'false');
    }

    if (analyzeLigandTargetBar) {
      analyzeLigandTargetBar.style.display = isRedocking ? 'flex' : 'none';
    }
    if (btnAnalyzeTargetPose) {
      btnAnalyzeTargetPose.textContent = activePose ? `Redocked #${activePose.pose_id}` : 'Redocked';
      const isPoseAct = analyzeLigandTarget !== 'crystal';
      btnAnalyzeTargetPose.classList.toggle('active', isPoseAct);
      btnAnalyzeTargetPose.setAttribute('aria-pressed', isPoseAct ? 'true' : 'false');
    }
    if (btnAnalyzeTargetCrystal) {
      btnAnalyzeTargetCrystal.textContent = `Crystal ${crystalResName}`;
      const isCrystAct = analyzeLigandTarget === 'crystal';
      btnAnalyzeTargetCrystal.classList.toggle('active', isCrystAct);
      btnAnalyzeTargetCrystal.setAttribute('aria-pressed', isCrystAct ? 'true' : 'false');
    }
    if (repLigandBtn) {
      repLigandBtn.textContent = isRedocking ? 'Redocked Ligand' : 'Ligand';
    }
    if (repCrystalLigandBtn) {
      repCrystalLigandBtn.style.display = isRedocking ? 'inline-flex' : 'none';
      repCrystalLigandBtn.classList.toggle('active', isCrystalVis);
      repCrystalLigandBtn.setAttribute('aria-pressed', isCrystalVis ? 'true' : 'false');
    }
    if (analyzeLigandStyleLabel) {
      analyzeLigandStyleLabel.textContent = isRedocking ? 'Redocked Ligand' : 'Ligand Style';
    }
    if (analyzeCrystalAppearance) {
      analyzeCrystalAppearance.style.display = isRedocking ? 'block' : 'none';
    }
    const tab3LigName = mount.querySelector('[data-comp-row="ligand"] .kite-comp-name');
    if (tab3LigName) {
      tab3LigName.textContent = isRedocking ? 'Redocked Ligand' : 'Ligand';
    }

    if (dockCrystalColor) dockCrystalColor.value = crystColor;
    if (dockPoseColor) dockPoseColor.value = poseColor;

    if (dockRedockBar) {
      if (isRedocking) {
        dockRedockBar.style.display = 'flex';
        const crystalRes = lastDockingResult?.crystal_ligand_res
          ? `Crystal ${lastDockingResult.crystal_ligand_res}`
          : 'Crystal Ref';
        if (dockRedockCrystalLabel) dockRedockCrystalLabel.textContent = crystalRes;
        if (dockRedockPoseLabel) dockRedockPoseLabel.textContent = `Redocked #${activePose.pose_id}`;
        if (btnAnalyzeCrystalOverlay) btnAnalyzeCrystalOverlay.style.display = 'inline-flex';
        if (dockRedockRmsdBadge) {
          const sym = activePose.crystal_rmsd_angstrom;
          if (sym != null && Number.isFinite(Number(sym))) {
            const val = Number(sym);
            dockRedockRmsdBadge.textContent = `RMSD ${val.toFixed(2)} Å`;
            dockRedockRmsdBadge.className = `kite-badge ${
              val <= 2.0 ? 'ok' : val <= 3.0 ? 'accent' : 'warn'
            }`;
            const rawPart =
              activePose.crystal_rmsd_raw_angstrom != null &&
              Number.isFinite(Number(activePose.crystal_rmsd_raw_angstrom))
                ? ` · 1:1 atom-order RMSD: ${Number(activePose.crystal_rmsd_raw_angstrom).toFixed(3)} Å`
                : '';
            const bestPart =
              lastDockingResult?.best_crystal_rmsd_angstrom != null &&
              Number.isFinite(Number(lastDockingResult.best_crystal_rmsd_angstrom))
                ? ` · Best pose: ${Number(lastDockingResult.best_crystal_rmsd_angstrom).toFixed(3)} Å`
                : '';
            dockRedockRmsdBadge.title = `Symmetry-corrected crystal RMSD: ${val.toFixed(3)} Å${rawPart}${bestPart}`;
          } else {
            dockRedockRmsdBadge.textContent = 'RMSD —';
            dockRedockRmsdBadge.className = 'kite-badge';
            dockRedockRmsdBadge.title = '';
          }
        }
      } else {
        dockRedockBar.style.display = 'none';
        if (btnAnalyzeCrystalOverlay) btnAnalyzeCrystalOverlay.style.display = 'none';
      }
    }

    if (molstarLegendEl) {
      if (isRedocking) {
        const cRes = lastDockingResult?.crystal_ligand_res
          ? ` ${escapeHtml(lastDockingResult.crystal_ligand_res)}`
          : '';
        const rItem =
          (isCrystalVis || isLigVis) &&
          activePose.crystal_rmsd_angstrom != null &&
          Number.isFinite(Number(activePose.crystal_rmsd_angstrom))
            ? `<span>RMSD ${Number(activePose.crystal_rmsd_angstrom).toFixed(2)} Å</span>`
            : '';
        molstarLegendEl.innerHTML = [
          '<span><i class="kite-legend-dot" style="background:#0f766e;"></i>Chain A</span>',
          '<span><i class="kite-legend-dot" style="background:#c28b4e;"></i>Chain B</span>',
          isCrystalVis
            ? `<span><i class="kite-legend-dot" style="background:${escapeHtml(crystColor)};"></i>Crystal${cRes}</span>`
            : '',
          isLigVis
            ? `<span><i class="kite-legend-dot" style="background:${escapeHtml(poseColor)};"></i>Redocked #${activePose.pose_id}</span>`
            : '',
          rItem,
          '<span><i class="kite-legend-dot" style="background:#0284c7;"></i>Grid Box</span>',
        ]
          .filter(Boolean)
          .join('');
      } else {
        const ligDot = rawLigColor.toLowerCase() === '#d97706' ? '#0b63ce' : rawLigColor;
        molstarLegendEl.innerHTML = [
          '<span><i class="kite-legend-dot" style="background:#0f766e;"></i>Chain A</span>',
          '<span><i class="kite-legend-dot" style="background:#c28b4e;"></i>Chain B</span>',
          isLigVis
            ? `<span><i class="kite-legend-dot" style="background:${escapeHtml(ligDot)};"></i>Ligand</span>`
            : '',
          '<span><i class="kite-legend-dot" style="background:#0284c7;"></i>Grid Box</span>',
        ]
          .filter(Boolean)
          .join('');
      }
    }
  }

  function renderDockingTable() {
    const tbody = mount.querySelector('#dock-poses-tbody');
    const countBadge = mount.querySelector('#dock-poses-badge');
    const hybridExtra = Number(lastDockingResult?.hybrid_extra_pose_count ?? 0);
    const appendedCount = currentPoses.filter((p) => p?.origin === 'appended_hybrid_candidate').length;
    const primaryCount = appendedCount > 0 ? Math.max(0, currentPoses.length - appendedCount) : currentPoses.length;
    const extraAnchors = appendedCount > 0 ? appendedCount : hybridExtra;
    countBadge.textContent =
      extraAnchors > 0
        ? `${primaryCount} poses + ${extraAnchors} hybrid anchor`
        : `${currentPoses.length} poses`;
    countBadge.className = `kite-badge ${currentPoses.length > 0 ? 'ok' : ''}`;

    const hasCrystalRmsdCol = currentPoses.some(
      (p) => p.crystal_rmsd_angstrom != null && Number.isFinite(Number(p.crystal_rmsd_angstrom))
    );
    if (dockRmsdTh) {
      dockRmsdTh.title = hasCrystalRmsdCol
        ? 'Heavy-atom symmetry-corrected RMSD vs. bound crystal reference pose (Å)'
        : 'RMSD lower-bound relative to top-ranked Pose #1 (Å)';
    }

    if (!currentPoses.length) {
      tbody.innerHTML =
        '<tr><td colspan="8" class="kite-empty-row">Run docking to generate ranked binding poses.</td></tr>';
      renderPoseBreakdown(null);
      syncRedockingDisplay();
      return;
    }

    tbody.innerHTML = currentPoses
      .map((p) => {
        const isActive = p.pose_id === selectedPoseId;
        const srcBadge = formatSourceEngineBadge(p.source_engine);
        const cnnScore =
          p.cnn_score != null && Number.isFinite(Number(p.cnn_score))
            ? Number(p.cnn_score).toFixed(3)
            : '—';
        const cnnPk =
          p.cnn_affinity_pk != null && Number.isFinite(Number(p.cnn_affinity_pk))
            ? Number(p.cnn_affinity_pk).toFixed(2)
            : '—';
        const natMeta = getNativeScoreUnitMeta(p.source_engine, lastDockingResult?.pipeline);
        const natScore =
          p.native_score != null && Number.isFinite(Number(p.native_score))
            ? Number(p.native_score).toFixed(2)
            : p.affinity_kcal != null
              ? Number(p.affinity_kcal).toFixed(2)
              : '—';
        const natTitle =
          p.native_score != null && Number.isFinite(Number(p.native_score))
            ? ` title="${escapeHtml(`${natMeta.label}: ${Number(p.native_score).toFixed(3)}${natMeta.unit ? ` ${natMeta.unit}` : ''} (${natMeta.unitDescription})`)}"`
            : '';
        const pkTitle =
          p.cnn_affinity_pk != null && Number.isFinite(Number(p.cnn_affinity_pk))
            ? ` title="3-CNN pK ${Number(p.cnn_affinity_pk).toFixed(3)} → ΔG_CNN ${(Number(p.affinity_kcal ?? -1.364 * Number(p.cnn_affinity_pk))).toFixed(2)} kcal/mol"`
            : '';
        const hasCry =
          p.crystal_rmsd_angstrom != null && Number.isFinite(Number(p.crystal_rmsd_angstrom));
        const rmsd = hasCry
          ? `${Number(p.crystal_rmsd_angstrom).toFixed(2)} Å`
          : `${Number(p.rmsd_lb || 0).toFixed(2)}`;
        const rmsdCls = hasCry && Number(p.crystal_rmsd_angstrom) <= 2.0 ? 'num kite-rmsd-ok' : 'num';
        const rmsdTitle = hasCry
          ? ` title="Crystal RMSD (sym): ${Number(p.crystal_rmsd_angstrom).toFixed(3)} Å${p.crystal_rmsd_raw_angstrom != null ? ` · raw 1:1: ${Number(p.crystal_rmsd_raw_angstrom).toFixed(3)} Å` : ''}"`
          : '';
        const pt = p.pose_trust && typeof p.pose_trust === 'object' ? p.pose_trust : null;
        let trustCell = '<span style="color:#94a3b8;">—</span>';
        if (pt) {
          const st = String(pt.status || 'valid').toLowerCase();
          const passed = Number(pt.passed_checks ?? 0);
          const total = Number(pt.total_checks ?? 7);
          const failedList = Array.isArray(pt.checks)
            ? pt.checks.filter((c) => c.severity !== 'pass').map((c) => `${c.name}: ${c.detail}`)
            : [];
          const tip = failedList.length
            ? failedList.join(' | ')
            : `PB-Valid (${passed}/${total} checks passed)`;
          const pillStyle =
            st === 'invalid'
              ? 'background:#fee2e2;color:#991b1b;border:1px solid #fca5a5;'
              : st === 'caution'
                ? 'background:#fef3c7;color:#92400e;border:1px solid #fcd34d;'
                : 'background:#dcfce7;color:#15803d;border:1px solid #86efac;';
          const glyph = st === 'invalid' ? '✕' : st === 'caution' ? '⚠' : '✓';
          trustCell = `<span class="kite-pose-trust-badge" data-trust-status="${escapeHtml(st)}" style="display:inline-block;padding:0 5px;border-radius:4px;font-size:10px;font-weight:700;white-space:nowrap;${pillStyle}" title="${escapeHtml(tip)}">${glyph} ${passed}/${total}</span>`;
        }
        return `
          <tr data-pose-id="${p.pose_id}" class="${isActive ? 'active' : ''}">
            <td>#${p.pose_id}</td>
            <td><span class="kite-src-pill" title="${escapeHtml(p.source_engine || '')}">${escapeHtml(srcBadge)}</span></td>
            <td class="num kite-affinity-val">${cnnScore}</td>
            <td class="num"${pkTitle}>${cnnPk}</td>
            <td class="num"${natTitle}>${natScore}</td>
            <td class="${rmsdCls}"${rmsdTitle}>${rmsd}</td>
            <td class="num">${p.hbond_count ?? 0}</td>
            <td>${trustCell}</td>
          </tr>
        `;
      })
      .join('');

    const activePose = currentPoses.find((p) => p.pose_id === selectedPoseId) || currentPoses[0];
    renderPoseBreakdown(activePose);
    syncRedockingDisplay();

    tbody.querySelectorAll('tr[data-pose-id]').forEach((row) => {
      row.addEventListener('click', () => {
        const poseId = parseInt(row.dataset.poseId, 10);
        const pose = currentPoses.find((p) => p.pose_id === poseId);
        if (pose) {
          selectedPoseId = poseId;
          renderDockingTable();
          onSelectPose?.(pose);
        }
      });
    });
  }

  function renderInteractionsTable() {
    const tbody = mount.querySelector('#interactions-tbody');
    const countBadge = mount.querySelector('#interactions-count-badge');

    const filtered = allInteractions.filter((row) => {
      if (interactionFilter === 'ALL') return true;
      return normalizeInteractionKind(row.kind).key === interactionFilter;
    });

    countBadge.textContent = `${filtered.length} / ${allInteractions.length} contacts`;
    countBadge.className = `kite-badge ${allInteractions.length > 0 ? 'ok' : ''}`;
    if (analyzeContactsTabPill) {
      analyzeContactsTabPill.textContent = String(allInteractions.length);
    }

    if (!filtered.length) {
      tbody.innerHTML = `<tr><td colspan="5" class="kite-empty-row">${
        allInteractions.length === 0
          ? 'No non-covalent interactions detected within cutoffs.'
          : 'No contacts match the selected filter.'
      }</td></tr>`;
      return;
    }

    const pinnedSet = new Set(residueLabelConfig.pinnedKeys || []);
    tbody.innerHTML = filtered
      .map((row, idx) => {
        const meta = normalizeInteractionKind(row.kind);
        const resLabel = `${row.chain}:${row.res_name}${row.res_seq}`;
        const atomsLabel = `${row.protein_atom}–${row.ligand_atom}`;
        const dist = Number(row.distance_angstrom).toFixed(2);
        const isActive = idx === selectedInteractionIdx;
        const rk = normalizeResidueKey(`${row.chain}:${row.res_seq}`) || `${row.chain}:${row.res_seq}`;
        const isPinned = pinnedSet.has(rk);
        return `
          <tr data-iidx="${idx}" class="${isActive ? 'active' : ''}">
            <td><span class="kite-kind-pill ${meta.cls}">${escapeHtml(meta.label)}</span></td>
            <td>${escapeHtml(resLabel)}</td>
            <td>${escapeHtml(atomsLabel)}</td>
            <td class="num">${dist}</td>
            <td class="num kite-contact-actions">
              <button type="button" class="kite-icon-btn${isPinned ? ' is-pinned' : ''}" data-contact-pin="${escapeHtml(rk)}" title="${isPinned ? 'Unpin 3D residue label' : 'Pin 3D residue label'}">&#128204;</button>
              <button type="button" class="kite-icon-btn" data-contact-measure="${idx}" title="Add 3D distance measurement (shown in 3D &amp; Studio Render)">&#8596;</button>
            </td>
          </tr>
        `;
      })
      .join('');

    tbody.querySelectorAll('[data-contact-pin]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev?.stopPropagation?.();
        const rk = btn.dataset.contactPin;
        if (rk) togglePinResidueLabels([rk]);
      });
    });

    tbody.querySelectorAll('[data-contact-measure]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev?.stopPropagation?.();
        const idx = parseInt(btn.dataset.contactMeasure, 10);
        const item = filtered[idx];
        if (item) onMeasureInteractionContact?.(item);
      });
    });

    tbody.querySelectorAll('tr[data-iidx]').forEach((tr) => {
      tr.addEventListener('click', () => {
        const idx = parseInt(tr.dataset.iidx, 10);
        selectedInteractionIdx = idx;
        renderInteractionsTable();
        const item = filtered[idx];
        if (item) {
          const rk = normalizeResidueKey(`${item.chain}:${item.res_seq}`);
          if (rk) {
            if (!selectedResiduesSet.has(rk)) {
              const next = multiSelectMode ? [...selectedResiduesList, rk] : [rk];
              applySelectedResiduesList(next, { emit: true });
            }
            lastClickedSeqKey = rk;
          }
          onFocusInteraction?.(item);
        }
      });
    });
  }

  function getSelectedLibraryIds() {
    return ligandLibraryItems
      .filter((item) => selectedLigandIds.has(item.ligand_id))
      .map((item) => item.ligand_id);
  }

  function syncRunDockingButtonLabel() {
    if (!btnRunDocking) return;
    if (dockingBusy) {
      btnRunDocking.disabled = true;
      btnRunDocking.dataset.actionMode = 'busy';
      btnRunDocking.classList.remove('is-engine-setup');
      btnRunDocking.textContent = isWasmWeb ? 'Running Vina WASM...' : dockBusyRunLabel(dockPipeline);
      return;
    }
    const selCount = getSelectedLibraryIds().length;
    if (batchBusy && dockTargetLigandId === TARGET_SELECTED_LIBRARY_BATCH) {
      btnRunDocking.disabled = true;
      btnRunDocking.dataset.actionMode = 'busy';
      btnRunDocking.classList.remove('is-engine-setup');
      btnRunDocking.textContent = `Screening (${selCount} ligands)...`;
      return;
    }
    const baseIdle = isWasmWeb
      ? dockVinaScoringSelect?.value === 'vinardo'
        ? 'Run Vinardo (WASM)'
        : 'Run AutoDock Vina (WASM)'
      : dockIdleRunLabel(dockPipeline);
    const defaultLabel =
      !isWasmWeb && dockTargetLigandId === TARGET_SELECTED_LIBRARY_BATCH && selCount > 1
        ? `${baseIdle} (${selCount} ligands)`
        : baseIdle;
    const selectedEngineId = pipelineToEngineId(dockPipeline);
    const selectedEntry = findCatalogEntryById(selectedEngineId);
    const meta = getPrimaryDockButtonMeta(
      selectedEntry,
      engineInstallProgress.get(selectedEngineId) || null,
      defaultLabel,
      { isWebEdition, pipeline: dockPipeline, mmffPreparing: kiteMmffPreparing }
    );
    btnRunDocking.disabled = Boolean(meta.disabled);
    btnRunDocking.dataset.actionMode = meta.mode;
    btnRunDocking.classList.toggle(
      'is-engine-setup',
      meta.mode === 'setup' || meta.mode === 'link_models' || meta.mode === 'prepare_mmff94'
    );
    btnRunDocking.textContent = meta.label;
  }

  function syncDockLigandSelector() {
    const selectedIds = getSelectedLibraryIds();
    if (dockLigandSelect) {
      const prevTarget = dockTargetLigandId || dockLigandSelect.value || '';
      const hasPrevSingle =
        Boolean(prevTarget) &&
        prevTarget !== TARGET_SELECTED_LIBRARY_BATCH &&
        ligandLibraryItems.some((it) => it.ligand_id === prevTarget);

      let nextTarget = null;
      if (hasPrevSingle) {
        nextTarget = prevTarget;
      } else if (prevTarget === TARGET_SELECTED_LIBRARY_BATCH) {
        if (selectedIds.length > 1) {
          nextTarget = TARGET_SELECTED_LIBRARY_BATCH;
        } else if (selectedIds.length === 1) {
          nextTarget = selectedIds[0];
        } else if (!activeReceptorHasCrystalLigand && ligandLibraryItems.length > 0) {
          nextTarget = ligandLibraryItems[0].ligand_id;
        }
      } else if (!activeReceptorHasCrystalLigand && ligandLibraryItems.length > 0) {
        if (selectedIds.length > 1) {
          nextTarget = TARGET_SELECTED_LIBRARY_BATCH;
        } else if (selectedIds.length === 1) {
          nextTarget = selectedIds[0];
        } else {
          nextTarget = ligandLibraryItems[0].ligand_id;
        }
      }

      const crystalLabel = activeReceptorHasCrystalLigand
        ? 'Bound Crystal Ligand'
        : 'Bound Crystal Ligand (None in receptor)';
      const optionsHtml = [`<option value="">${crystalLabel}</option>`];
      if (!isWasmWeb && selectedIds.length > 1) {
        optionsHtml.push(
          `<option value="${TARGET_SELECTED_LIBRARY_BATCH}" ${
            nextTarget === TARGET_SELECTED_LIBRARY_BATCH ? 'selected' : ''
          }>Selected Library (${selectedIds.length} ligands · Batch)</option>`
        );
      }
      for (const it of ligandLibraryItems) {
        optionsHtml.push(
          `<option value="${escapeHtml(it.ligand_id)}" ${
            it.ligand_id === nextTarget ? 'selected' : ''
          }>${escapeHtml(it.name || it.ligand_id)} (${escapeHtml(String(it.format || 'sdf').toUpperCase())})</option>`
        );
      }
      dockLigandSelect.innerHTML = optionsHtml.join('');
      dockTargetLigandId = nextTarget;
      dockLigandSelect.value = dockTargetLigandId || '';
    }
    syncRunDockingButtonLabel();
    refreshLigandAuditTargetNote();
  }

  function updateBatchActionButtons() {
    const selectedCount = getSelectedLibraryIds().length;
    btnRunBatch.textContent = batchBusy ? 'Screening...' : `Screen Library (${selectedCount})`;
    btnRunBatch.disabled = batchBusy || selectedCount === 0;
    btnCancelBatch.disabled = !batchBusy;
    const isShowcase = String(currentBatchReport?.batch_id || '').startsWith('showcase_');
    const hasBackendReport = Boolean(currentBatchReport && currentBatchReport.batch_id && !isShowcase);
    btnExportCsv.disabled = !hasBackendReport;
    if (btnExportAffinityCsv) btnExportAffinityCsv.disabled = !hasBackendReport;
    btnExportXlsx.disabled = !hasBackendReport;
    if (btnBatchPubTable) {
      btnBatchPubTable.disabled = !(
        Array.isArray(currentBatchReport?.results) && currentBatchReport.results.length > 0
      );
    }
    if (btnBatchRescoreTop) btnBatchRescoreTop.disabled = batchBusy || !hasBackendReport;
    syncDockLigandSelector();
    syncMultiTargetLigandOverrides();
    renderMultiTargetsTable();
    renderMultiTargetLigandPicker();
    campaignWizard?.refresh?.();
  }

  function renderLigandLibrary() {
    const tbody = mount.querySelector('#ligand-lib-tbody');
    ligandLibBadge.textContent = `${ligandLibraryItems.length} ${
      ligandLibraryItems.length === 1 ? 'ligand' : 'ligands'
    }`;
    ligandLibBadge.className = `kite-badge ${ligandLibraryItems.length > 0 ? 'accent' : ''}`;
    if (dockModeBatchPill) {
      dockModeBatchPill.textContent = String(ligandLibraryItems.length);
      dockModeBatchPill.classList.toggle('has-items', ligandLibraryItems.length > 0);
    }
    btnClearLigands.disabled = ligandLibraryItems.length === 0;

    if (!ligandLibraryItems.length) {
      ligandSelectAll.checked = false;
      tbody.innerHTML =
        '<tr><td colspan="6" class="kite-empty-row">Add .sdf or .mol2 ligands for batch virtual screening.</td></tr>';
      updateBatchActionButtons();
      return;
    }

    const allChecked = ligandLibraryItems.every((item) => selectedLigandIds.has(item.ligand_id));
    ligandSelectAll.checked = allChecked;

    tbody.innerHTML = ligandLibraryItems
      .map((item) => {
        const lid = item.ligand_id;
        const isChecked = selectedLigandIds.has(lid);
        const fmt = String(item.format || 'sdf').toUpperCase();
        const mw = Number(item.molecular_weight || 0).toFixed(1);
        return `
          <tr data-ligand-id="${escapeHtml(lid)}">
            <td class="chk"><input type="checkbox" data-ligand-select="${escapeHtml(lid)}" ${isChecked ? 'checked' : ''} /></td>
            <td title="${escapeHtml(item.source_file || lid)}">${escapeHtml(item.name || lid)}</td>
            <td><span class="kite-src-pill">${escapeHtml(fmt)}</span></td>
            <td class="num">${Number(item.heavy_atom_count || 0)}/${Number(item.rotatable_bonds || 0)}</td>
            <td class="num">${mw}</td>
            <td class="num"><button class="kite-icon-btn" type="button" data-ligand-remove="${escapeHtml(lid)}" title="Remove ligand">&times;</button></td>
          </tr>
        `;
      })
      .join('');

    tbody.querySelectorAll('[data-ligand-select]').forEach((cb) => {
      cb.addEventListener('change', () => {
        const lid = cb.dataset.ligandSelect;
        if (cb.checked) selectedLigandIds.add(lid);
        else selectedLigandIds.delete(lid);
        ligandSelectAll.checked =
          ligandLibraryItems.length > 0 &&
          ligandLibraryItems.every((it) => selectedLigandIds.has(it.ligand_id));
        updateBatchActionButtons();
        notifyDockingSettingsChanged('ligand selection changed');
      });
    });

    tbody.querySelectorAll('[data-ligand-remove]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev?.stopPropagation?.();
        const lid = btn.dataset.ligandRemove;
        onRemoveLigand?.(lid);
      });
    });

    updateBatchActionButtons();
  }

  function renderBatchRowErrorDetail(row) {
    if (!batchRowErrorDetail) return;
    const detail = formatBatchRowErrorDetail(row);
    if (!detail.hasError) {
      batchRowErrorDetail.style.display = 'none';
      batchRowErrorDetail.innerHTML = '';
      return;
    }
    batchRowErrorDetail.style.display = 'block';
    batchRowErrorDetail.innerHTML = `
      <div style="font-weight:700;margin-bottom:3px;">${escapeHtml(detail.title)}</div>
      <div style="white-space:pre-wrap;word-break:break-word;">${escapeHtml(detail.message)}</div>
    `;
  }

  let hitTriageMap = {};
  let activeBatchTriageFilter = 'all';
  let batchTriagePbValidOnly = false;
  const batchTriageBarEl = mount.querySelector('#batch-triage-bar');
  const batchTriagePbValidChk = mount.querySelector('#chk-batch-triage-pbvalid');
  const batchTriageNoteBarEl = mount.querySelector('#batch-triage-note-bar');
  const batchTriageNoteTitleEl = mount.querySelector('#batch-triage-note-title');
  const batchTriageNoteInputEl = mount.querySelector('#batch-triage-note-input');
  const btnBatchTriageNoteSave = mount.querySelector('#btn-batch-triage-note-save');
  const btnExportTriageCsv = mount.querySelector('#btn-export-triage-csv');
  const batchCheckpointDirInput = mount.querySelector('#batch-checkpoint-dir');
  const btnBatchCheckpointBrowse = mount.querySelector('#btn-batch-checkpoint-browse');
  const btnBatchCheckpointInspect = mount.querySelector('#btn-batch-checkpoint-inspect');
  const chkBatchResumeCheckpoint = mount.querySelector('#chk-batch-resume-checkpoint');
  const batchCheckpointSummaryEl = mount.querySelector('#batch-checkpoint-summary');

  function getActiveBatchComplexId() {
    return String(currentBatchReport?.complex_id || activeReferenceComplexId || complexSelect?.value || '').toUpperCase();
  }

  function updateBatchTriageNoteBar() {
    if (!batchTriageNoteBarEl) return;
    const results = Array.isArray(currentBatchReport?.results) ? currentBatchReport.results : [];
    const activeRow = results.find((r) => r.ligand_id === selectedBatchLigandId) || null;
    if (!activeRow) {
      batchTriageNoteBarEl.style.display = 'none';
      return;
    }
    const cid = getActiveBatchComplexId();
    const key = buildBatchTriageKey(cid, activeRow.ligand_id);
    const entry = getTriageEntry(hitTriageMap, key);
    batchTriageNoteBarEl.style.display = 'flex';
    if (batchTriageNoteTitleEl) {
      batchTriageNoteTitleEl.textContent = `${activeRow.ligand_name || activeRow.ligand_id} · ${formatTriageLabel(entry?.status)}`;
    }
    if (batchTriageNoteInputEl) {
      batchTriageNoteInputEl.value = entry?.note || '';
    }
  }

  function commitActiveBatchTriageNote() {
    const results = Array.isArray(currentBatchReport?.results) ? currentBatchReport.results : [];
    const activeRow = results.find((r) => r.ligand_id === selectedBatchLigandId) || null;
    if (!activeRow || !batchTriageNoteInputEl) return;
    const cid = getActiveBatchComplexId();
    const key = buildBatchTriageKey(cid, activeRow.ligand_id);
    hitTriageMap = setTriageDecision(hitTriageMap, {
      key,
      complexId: cid,
      ligandId: activeRow.ligand_id,
      ligandName: activeRow.ligand_name || activeRow.ligand_id,
      poseId: 1,
      note: batchTriageNoteInputEl.value || '',
    });
    renderBatchResultsTable();
  }

  btnBatchTriageNoteSave?.addEventListener('click', commitActiveBatchTriageNote);
  batchTriageNoteInputEl?.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      commitActiveBatchTriageNote();
    }
  });
  mount.querySelectorAll?.('[data-triage-filter]')?.forEach?.((btn) => {
    btn.addEventListener('click', () => {
      activeBatchTriageFilter = btn.dataset.triageFilter || 'all';
      renderBatchResultsTable();
    });
  });
  batchTriagePbValidChk?.addEventListener('change', () => {
    batchTriagePbValidOnly = Boolean(batchTriagePbValidChk.checked);
    renderBatchResultsTable();
  });
  btnExportTriageCsv?.addEventListener('click', async () => {
    const results = Array.isArray(currentBatchReport?.results) ? currentBatchReport.results : [];
    if (!results.length) return;
    const cid = getActiveBatchComplexId();
    const filtered = filterRowsByTriage(
      results,
      hitTriageMap,
      (r) => buildBatchTriageKey(cid, r.ligand_id),
      { triageFilter: activeBatchTriageFilter, onlyValidPoses: batchTriagePbValidOnly }
    );
    const csvText = buildBatchTriageCsv(filtered, hitTriageMap, { complexId: cid });
    const suffix = activeBatchTriageFilter === 'all' ? 'triage_all' : `triage_${activeBatchTriageFilter}`;
    const filename = `${(cid || 'batch').toLowerCase()}_${suffix}.csv`;
    if (typeof onSaveExportFile === 'function') {
      const bytes = new TextEncoder().encode(csvText);
      await onSaveExportFile({
        filename,
        mime: 'text/csv;charset=utf-8',
        bytes,
        filterName: 'CSV Table',
        extensions: ['csv'],
      }).catch(() => {});
    } else {
      triggerTextDownload(filename, 'text/csv;charset=utf-8', csvText);
    }
  });
  btnBatchCheckpointBrowse?.addEventListener('click', async () => {
    if (typeof onPickCampaignOutputDir !== 'function') return;
    const picked = await onPickCampaignOutputDir().catch(() => null);
    if (picked && batchCheckpointDirInput) {
      batchCheckpointDirInput.value = picked;
      btnBatchCheckpointInspect?.click?.();
    }
  });
  btnBatchCheckpointInspect?.addEventListener('click', async () => {
    const dir = String(batchCheckpointDirInput?.value || '').trim();
    if (!batchCheckpointSummaryEl) return;
    if (!dir) {
      batchCheckpointSummaryEl.style.display = 'block';
      batchCheckpointSummaryEl.textContent = 'Enter or choose a folder to inspect campaign_checkpoint.json.';
      return;
    }
    if (typeof onInspectCampaignCheckpoint !== 'function') {
      batchCheckpointSummaryEl.style.display = 'block';
      batchCheckpointSummaryEl.textContent = 'Disk checkpoint inspection is available on Desktop / local daemon.';
      return;
    }
    try {
      const info = await onInspectCampaignCheckpoint(dir);
      batchCheckpointSummaryEl.style.display = 'block';
      if (!info) {
        batchCheckpointSummaryEl.textContent = 'No existing campaign_checkpoint.json in this folder — a fresh checkpoint will be created on run.';
      } else {
        batchCheckpointSummaryEl.textContent = `Found ${info.kind} checkpoint: ${info.completed_items}/${info.total_items} completed (${info.remaining_items} remaining${info.failed_items ? `, ${info.failed_items} failed` : ''}) · seed ${info.seed} · exh ${info.exhaustiveness}${info.warning ? ` — ${info.warning}` : ''}`;
      }
    } catch (err) {
      batchCheckpointSummaryEl.style.display = 'block';
      batchCheckpointSummaryEl.textContent = `Checkpoint inspect error: ${err?.message || String(err)}`;
    }
  });

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    const onTriageKeydown = (ev) => {
      if (activeTab !== 'docking' || dockWorkflowMode !== 'batch' || batchScreeningMode !== 'single') return;
      if (!selectedBatchLigandId || !currentBatchReport?.results?.length) return;
      const tag = String(ev.target?.tagName || '').toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || ev.target?.isContentEditable) return;
      if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
      const k = String(ev.key || '').toLowerCase();
      if (k === 'arrowdown' || k === 'arrowup') {
        const cid = getActiveBatchComplexId();
        const visible = filterRowsByTriage(
          currentBatchReport.results,
          hitTriageMap,
          (r) => buildBatchTriageKey(cid, r.ligand_id),
          { triageFilter: activeBatchTriageFilter, onlyValidPoses: batchTriagePbValidOnly }
        );
        if (!visible.length) return;
        const curIdx = visible.findIndex((r) => r.ligand_id === selectedBatchLigandId);
        const nextIdx =
          k === 'arrowdown'
            ? (curIdx < 0 ? 0 : Math.min(visible.length - 1, curIdx + 1))
            : (curIdx <= 0 ? 0 : curIdx - 1);
        const nextRow = visible[nextIdx];
        if (nextRow && nextRow.ligand_id !== selectedBatchLigandId) {
          ev.preventDefault?.();
          selectedBatchLigandId = nextRow.ligand_id;
          renderBatchResultsTable();
          if (!String(currentBatchReport?.batch_id || '').startsWith('showcase_')) {
            onSelectBatchLigand?.(nextRow);
          }
        }
        return;
      }
      const mapStatus = k === 'k' ? 'keep' : k === 'r' ? 'review' : k === 'x' ? 'reject' : null;
      if (!mapStatus) return;
      const row = currentBatchReport.results.find((r) => r.ligand_id === selectedBatchLigandId);
      if (!row) return;
      const cid = getActiveBatchComplexId();
      const key = buildBatchTriageKey(cid, row.ligand_id);
      const prev = getTriageEntry(hitTriageMap, key)?.status || 'unreviewed';
      hitTriageMap = setTriageDecision(hitTriageMap, {
        key,
        complexId: cid,
        ligandId: row.ligand_id,
        ligandName: row.ligand_name || row.ligand_id,
        poseId: 1,
        status: prev === mapStatus ? 'unreviewed' : mapStatus,
      });
      renderBatchResultsTable();
    };
    document.addEventListener('keydown', onTriageKeydown);
    triageKeyListenerCleanup = () => document.removeEventListener('keydown', onTriageKeydown);
  }

  function renderBatchResultsTable() {
    const tbody = mount.querySelector('#batch-results-tbody');
    const results = Array.isArray(currentBatchReport?.results) ? currentBatchReport.results : [];
    const cid = getActiveBatchComplexId();
    updateBatchActionButtons();
    if (btnExportTriageCsv) btnExportTriageCsv.disabled = results.length === 0;

    const counts = summarizeTriageCounts(results, hitTriageMap, (r) => buildBatchTriageKey(cid, r.ligand_id));
    if (batchTriageBarEl) {
      batchTriageBarEl.style.display = results.length > 0 ? 'flex' : 'none';
      const setChip = (id, text, mode) => {
        const el = mount.querySelector(id);
        if (!el) return;
        el.textContent = text;
        el.classList.toggle('active', activeBatchTriageFilter === mode);
      };
      setChip('#btn-triage-filter-all', `All (${counts.total})`, 'all');
      setChip('#btn-triage-filter-keep', `Keep (${counts.keep})`, 'keep');
      setChip('#btn-triage-filter-review', `Review (${counts.review})`, 'review');
      setChip('#btn-triage-filter-reject', `Reject (${counts.reject})`, 'reject');
    }

    if (!results.length) {
      tbody.innerHTML =
        '<tr><td colspan="8" class="kite-empty-row">No batch screening results yet.</td></tr>';
      renderBatchRowErrorDetail(null);
      updateBatchTriageNoteBar();
      return;
    }

    const visibleRows = filterRowsByTriage(
      results,
      hitTriageMap,
      (r) => buildBatchTriageKey(cid, r.ligand_id),
      { triageFilter: activeBatchTriageFilter, onlyValidPoses: batchTriagePbValidOnly }
    );

    if (!visibleRows.length) {
      tbody.innerHTML =
        '<tr><td colspan="8" class="kite-empty-row">No hits match the active Triage / Pose Trust filter.</td></tr>';
      renderBatchRowErrorDetail(null);
      updateBatchTriageNoteBar();
      return;
    }

    tbody.innerHTML = visibleRows
      .map((row) => {
        const isActive = row.ligand_id === selectedBatchLigandId;
        const hasPoses = isBatchRowPoseAvailable(row);
        const errDetail = hasPoses ? null : formatBatchRowErrorDetail(row);
        const cnn =
          row.best_cnn_score != null && Number.isFinite(Number(row.best_cnn_score))
            ? Number(row.best_cnn_score).toFixed(3)
            : '—';
        const pk =
          row.best_cnn_affinity_pk != null && Number.isFinite(Number(row.best_cnn_affinity_pk))
            ? Number(row.best_cnn_affinity_pk).toFixed(2)
            : '—';
        const aff =
          row.best_affinity_kcal != null
            ? Number(row.best_affinity_kcal).toFixed(2)
            : row.status === 'failed'
              ? 'ERR'
              : '—';
        const src = formatSourceEngineBadge(row.best_source_engine);
        const b2Badge =
          row.boltz2_hybrid_pk != null && Number.isFinite(Number(row.boltz2_hybrid_pk))
            ? ` <span class="kite-src-pill" title="Boltz-2 Hybrid pK">B2 ${Number(row.boltz2_hybrid_pk).toFixed(2)}</span>`
            : '';
        const pt = row?.poses?.[0]?.pose_trust || null;
        let trustHtml = '<span style="color:#94a3b8;">—</span>';
        if (pt && typeof pt === 'object') {
          const st = String(pt.status || 'valid').toLowerCase();
          const pCnt = Number(pt.passed_checks ?? 0);
          const tCnt = Number(pt.total_checks ?? 7);
          const cls =
            st === 'invalid'
              ? 'background:#fee2e2;color:#991b1b;border:1px solid #fca5a5;'
              : st === 'caution'
                ? 'background:#fef3c7;color:#92400e;border:1px solid #fcd34d;'
                : 'background:#dcfce7;color:#15803d;border:1px solid #86efac;';
          const sym = st === 'invalid' ? '✕' : st === 'caution' ? '⚠' : '✓';
          trustHtml = `<span style="display:inline-block;padding:0 4px;border-radius:4px;font-size:10px;font-weight:700;${cls}">${sym} ${pCnt}/${tCnt}</span>`;
        }
        const tKey = buildBatchTriageKey(cid, row.ligand_id);
        const tEntry = getTriageEntry(hitTriageMap, tKey);
        const tSt = tEntry?.status || 'unreviewed';
        const hasNote = Boolean(tEntry?.note);
        const triageHtml = `<span class="kite-triage-cell" data-triage-ligand-id="${escapeHtml(row.ligand_id)}">` +
          `<button type="button" class="kite-triage-mini${tSt === 'keep' ? ' is-keep' : ''}" data-triage-action="keep" title="Keep (K)">&#10003;</button>` +
          `<button type="button" class="kite-triage-mini${tSt === 'review' ? ' is-review' : ''}" data-triage-action="review" title="Review (R)">?</button>` +
          `<button type="button" class="kite-triage-mini${tSt === 'reject' ? ' is-reject' : ''}" data-triage-action="reject" title="Reject (X)">&#10005;</button>` +
          `${hasNote ? `<span class="kite-triage-note-dot" title="${escapeHtml(tEntry.note)}">&#9998;</span>` : ''}` +
          `</span>`;
        const rowTitleAttr = errDetail?.hasError ? ` title="${escapeHtml(errDetail.message)}"` : '';
        const rowAriaAttr = errDetail?.hasError
          ? ` aria-label="${escapeHtml(`${row.ligand_name || row.ligand_id}: ${errDetail.statusLabel} — ${errDetail.message}`)}"`
          : '';
        const affCellTitle = errDetail?.hasError ? ` title="${escapeHtml(errDetail.message)}"` : '';
        return `
          <tr data-batch-ligand-id="${escapeHtml(row.ligand_id)}" data-batch-status="${escapeHtml(row.status || (hasPoses ? 'completed' : 'empty'))}" data-triage-status="${escapeHtml(tSt)}" class="${isActive ? 'active' : ''}${errDetail?.hasError ? ' is-failed' : ''}"${rowTitleAttr}${rowAriaAttr}>
            <td>#${row.rank}${row.boltz2_affinity_rank != null ? `/${row.boltz2_affinity_rank}` : ''}</td>
            <td title="${escapeHtml(errDetail?.hasError ? `${row.source_file || row.ligand_id} — ${errDetail.message}` : (row.source_file || row.ligand_id))}">${escapeHtml(row.ligand_name || row.ligand_id)}${b2Badge}</td>
            <td class="num">${cnn}</td>
            <td class="num">${pk}</td>
            <td class="num kite-affinity-val"${affCellTitle}>${aff}</td>
            <td>${trustHtml}</td>
            <td>${triageHtml}</td>
            <td><span class="kite-src-pill">${escapeHtml(src)}</span></td>
          </tr>
        `;
      })
      .join('');

    const activeRow = results.find((r) => r.ligand_id === selectedBatchLigandId) || null;
    renderBatchRowErrorDetail(activeRow);
    updateBatchTriageNoteBar();

    tbody.querySelectorAll('[data-triage-action]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const lid = btn.closest?.('[data-triage-ligand-id]')?.dataset?.triageLigandId;
        const row = results.find((r) => r.ligand_id === lid);
        if (!row) return;
        const action = btn.dataset.triageAction;
        const key = buildBatchTriageKey(cid, row.ligand_id);
        const prev = getTriageEntry(hitTriageMap, key)?.status || 'unreviewed';
        hitTriageMap = setTriageDecision(hitTriageMap, {
          key,
          complexId: cid,
          ligandId: row.ligand_id,
          ligandName: row.ligand_name || row.ligand_id,
          poseId: 1,
          status: prev === action ? 'unreviewed' : action,
        });
        selectedBatchLigandId = lid;
        renderBatchResultsTable();
      });
    });

    tbody.querySelectorAll('tr[data-batch-ligand-id]').forEach((tr) => {
      tr.addEventListener('click', () => {
        const lid = tr.dataset.batchLigandId;
        const row = results.find((r) => r.ligand_id === lid);
        if (row) {
          selectedBatchLigandId = lid;
          renderBatchResultsTable();
          if (!String(currentBatchReport?.batch_id || '').startsWith('showcase_')) {
            onSelectBatchLigand?.(row);
          }
        }
      });
    });
  }

  function applyBatchScreeningMode(mode) {
    batchScreeningMode = mode === 'multi' ? 'multi' : 'single';
    const isMulti = batchScreeningMode === 'multi';
    if (isMulti && dockWorkflowMode !== 'batch' && !isWebEdition) {
      applyDockWorkflowMode('batch');
    }
    if (btnBatchModeSingle) {
      btnBatchModeSingle.classList.toggle('active', !isMulti);
      btnBatchModeSingle.setAttribute('aria-selected', !isMulti ? 'true' : 'false');
    }
    if (btnBatchModeMulti) {
      btnBatchModeMulti.classList.toggle('active', isMulti);
      btnBatchModeMulti.setAttribute('aria-selected', isMulti ? 'true' : 'false');
    }
    if (batchSinglePane) batchSinglePane.style.display = isMulti ? 'none' : '';
    if (batchMultiPane) batchMultiPane.style.display = isMulti ? '' : 'none';
    if (isMulti) {
      syncMultiTargetInventory();
      renderMultiTargetsTable();
      renderMultiMatrixTable();
    }
  }

  function getVisibleMultiTargets() {
    return complexInventoryState.filter((c) => multiPoolTargetIds.has(c.id));
  }

  function syncMultiTargetInventory() {
    const validIds = new Set(complexInventoryState.map((c) => c.id));
    for (const id of Array.from(multiPoolTargetIds)) {
      if (!validIds.has(id)) multiPoolTargetIds.delete(id);
    }
    for (const id of Array.from(multiSelectedTargetIds)) {
      if (!validIds.has(id) || !multiPoolTargetIds.has(id)) multiSelectedTargetIds.delete(id);
    }
    for (const id of Array.from(knownComplexTargetIds)) {
      if (!validIds.has(id)) knownComplexTargetIds.delete(id);
    }
    for (const id of Array.from(dismissedMultiTargetIds)) {
      if (!validIds.has(id)) dismissedMultiTargetIds.delete(id);
    }
    for (const c of complexInventoryState) {
      if (c?.is_ephemeral) continue;
      if (!knownComplexTargetIds.has(c.id)) {
        knownComplexTargetIds.add(c.id);
        if (!BUILTIN_EXAMPLE_COMPLEX_IDS.has(c.id) && !dismissedMultiTargetIds.has(c.id)) {
          multiPoolTargetIds.add(c.id);
          multiSelectedTargetIds.add(c.id);
        }
      }
      if (!multiTargetBoxModes.has(c.id)) {
        const saved = multiTargetBoxSummaryMap.get(c.id);
        multiTargetBoxModes.set(c.id, saved?.box_mode || 'auto');
      }
    }
  }

  function syncMultiTargetLigandOverrides() {
    const validLigandIds = new Set(ligandLibraryItems.map((it) => it.ligand_id));
    for (const [cid, set] of Array.from(multiTargetLigandOverrides.entries())) {
      if (!multiPoolTargetIds.has(cid)) {
        multiTargetLigandOverrides.delete(cid);
        continue;
      }
      for (const lid of Array.from(set)) {
        if (!validLigandIds.has(lid)) set.delete(lid);
      }
    }
    if (activeMultiLigandPickerComplexId && !multiPoolTargetIds.has(activeMultiLigandPickerComplexId)) {
      activeMultiLigandPickerComplexId = null;
    }
  }

  function getEffectiveLigandIdsForTarget(complexId) {
    const customSet = multiTargetLigandOverrides.get(complexId);
    if (customSet) {
      return ligandLibraryItems
        .filter((it) => customSet.has(it.ligand_id))
        .map((it) => it.ligand_id);
    }
    return getSelectedLibraryIds();
  }

  function buildMultiTargetSpec(complexId) {
    const mode = multiTargetBoxModes.get(complexId) || 'auto';
    const saved = multiTargetBoxSummaryMap.get(complexId) || null;
    const customSet = multiTargetLigandOverrides.get(complexId);
    const spec = {
      complex_id: complexId,
      box_mode: mode,
      grid_box:
        mode === 'custom' && saved && Array.isArray(saved.center) && Array.isArray(saved.size)
          ? {
              center: [...saved.center],
              size: [...saved.size],
              padding_angstrom: Number(saved.padding_angstrom ?? 4.0),
            }
          : null,
    };
    if (customSet) {
      spec.ligand_ids = ligandLibraryItems
        .filter((it) => customSet.has(it.ligand_id))
        .map((it) => it.ligand_id);
    }
    return spec;
  }

  function getMultiProteinTargetsSelection() {
    syncMultiTargetInventory();
    syncMultiTargetLigandOverrides();
    return getVisibleMultiTargets()
      .filter((c) => multiSelectedTargetIds.has(c.id))
      .map((c) => buildMultiTargetSpec(c.id));
  }

  function updateMultiBatchActionButtons() {
    if (!btnRunMultiBatch) return;
    const visible = getVisibleMultiTargets();
    const checkedTargets = visible.filter((c) => multiSelectedTargetIds.has(c.id));
    const nTargets = checkedTargets.length;
    const nSharedLigands = getSelectedLibraryIds().length;
    let hasCustom = false;
    let totalPairs = 0;
    let anyEmptyTarget = false;
    for (const c of checkedTargets) {
      if (multiTargetLigandOverrides.has(c.id)) hasCustom = true;
      const cnt = getEffectiveLigandIdsForTarget(c.id).length;
      totalPairs += cnt;
      if (cnt === 0) anyEmptyTarget = true;
    }
    if (multiTargetCountBadge) {
      multiTargetCountBadge.textContent = `${nTargets} ${nTargets === 1 ? 'protein' : 'proteins'}`;
      multiTargetCountBadge.className = `kite-badge ${nTargets >= 2 ? 'accent' : ''}`;
    }
    if (btnMultiClearReceptors) {
      btnMultiClearReceptors.disabled = multiBatchBusy || visible.length === 0;
    }
    btnRunMultiBatch.textContent = multiBatchBusy
      ? 'Screening Matrix...'
      : hasCustom
        ? `Screen Matrix (${nTargets} · ${totalPairs} ${totalPairs === 1 ? 'pair' : 'pairs'})`
        : `Screen Matrix (${nTargets}×${nSharedLigands})`;
    btnRunMultiBatch.disabled =
      multiBatchBusy || nTargets === 0 || totalPairs === 0 || anyEmptyTarget;
    if (btnCancelMultiBatch) btnCancelMultiBatch.disabled = !multiBatchBusy;
    const hasReport = Boolean(currentMultiProteinReport && currentMultiProteinReport.matrix_id);
    if (btnExportMultiCsv) btnExportMultiCsv.disabled = !hasReport;
    if (btnExportMultiXlsx) btnExportMultiXlsx.disabled = !hasReport;
    if (btnExportMultiBundle) btnExportMultiBundle.disabled = !hasReport || multiBatchBusy;
    if (btnMultiPubTable) {
      btnMultiPubTable.disabled = !(
        Array.isArray(currentMultiProteinReport?.matrix_rows) &&
        currentMultiProteinReport.matrix_rows.length > 0
      );
    }
    if (multiTargetsTbody) {
      multiTargetsTbody.querySelectorAll('[data-multi-target-run]').forEach((btn) => {
        const cid = btn.dataset.multiTargetRun;
        const cnt = cid ? getEffectiveLigandIdsForTarget(cid).length : 0;
        btn.disabled = multiBatchBusy || cnt === 0;
      });
    }
  }

  function renderMultiTargetLigandPicker() {
    if (!multiTargetLigandPicker || !multiLigPickerList) return;
    syncMultiTargetLigandOverrides();
    const cid = activeMultiLigandPickerComplexId;
    if (!cid || !multiPoolTargetIds.has(cid)) {
      multiTargetLigandPicker.style.display = 'none';
      return;
    }
    multiTargetLigandPicker.style.display = '';
    const isCustom = multiTargetLigandOverrides.has(cid);
    const activeIds = new Set(getEffectiveLigandIdsForTarget(cid));
    if (multiLigPickerTitle) {
      multiLigPickerTitle.textContent = `Ligands · ${cid}`;
    }
    if (multiLigPickerBadge) {
      multiLigPickerBadge.textContent = isCustom
        ? `Custom (${activeIds.size}/${ligandLibraryItems.length})`
        : `Shared (${activeIds.size}/${ligandLibraryItems.length})`;
      multiLigPickerBadge.className = `kite-badge ${isCustom ? 'accent' : ''}`;
    }
    btnMultiLigModeShared?.classList.toggle('active', !isCustom);
    btnMultiLigModeCustom?.classList.toggle('active', isCustom);

    const q = multiLigandPickerFilter.trim().toLowerCase();
    const filtered = ligandLibraryItems.filter((it) => {
      if (!q) return true;
      return (
        String(it.name || '').toLowerCase().includes(q) ||
        String(it.ligand_id || '').toLowerCase().includes(q)
      );
    });
    if (!ligandLibraryItems.length) {
      multiLigPickerList.innerHTML =
        '<div class="kite-empty-row">Add .sdf / .mol2 ligands above to assign ligands per protein.</div>';
      return;
    }
    if (!filtered.length) {
      multiLigPickerList.innerHTML = '<div class="kite-empty-row">No matching ligands.</div>';
      return;
    }
    multiLigPickerList.innerHTML = filtered
      .map((it) => {
        const lid = it.ligand_id;
        const checked = activeIds.has(lid);
        return `
          <label class="kite-multi-lig-opt" title="${escapeHtml(it.source_file || lid)}">
            <input type="checkbox" data-multi-lig-item="${escapeHtml(lid)}" ${checked ? 'checked' : ''} />
            <span class="kite-multi-lig-opt-name">${escapeHtml(it.name || lid)}</span>
            <span class="kite-multi-lig-opt-meta">${Number(it.molecular_weight || 0).toFixed(0)} Da</span>
          </label>
        `;
      })
      .join('');

    multiLigPickerList.querySelectorAll('[data-multi-lig-item]').forEach((cb) => {
      cb.addEventListener('change', () => {
        const lid = cb.dataset.multiLigItem;
        if (!lid || !activeMultiLigandPickerComplexId) return;
        let set = multiTargetLigandOverrides.get(activeMultiLigandPickerComplexId);
        if (!set) {
          set = new Set(getSelectedLibraryIds());
          multiTargetLigandOverrides.set(activeMultiLigandPickerComplexId, set);
        }
        if (cb.checked) set.add(lid);
        else set.delete(lid);
        renderMultiTargetsTable();
        renderMultiTargetLigandPicker();
      });
    });
  }

  function formatTargetBoxSummary(id, mode) {
    const saved = multiTargetBoxSummaryMap.get(id);
    if (mode === 'blind') {
      return {
        label: 'Blind',
        cls: 'kite-multi-box-pill',
        title: 'Whole-receptor blind docking box',
      };
    }
    if (saved && Array.isArray(saved.size) && saved.size.length === 3) {
      const sz = saved.size.map((v) => Math.round(Number(v) || 0)).join('×');
      const ctr = Array.isArray(saved.center)
        ? saved.center.map((v) => Number(v).toFixed(1)).join(', ')
        : '0, 0, 0';
      return {
        label: `${sz} Å`,
        cls: `kite-multi-box-pill${mode === 'custom' ? ' custom' : ''}`,
        title: `Center (${ctr}) Å · Size (${sz}) Å`,
      };
    }
    return {
      label: mode === 'custom' ? 'Set Box' : 'Auto',
      cls: `kite-multi-box-pill${mode === 'custom' ? ' custom' : ''}`,
      title:
        mode === 'custom'
          ? 'Click Edit Box to adjust this receptor pocket in 3D'
          : 'Auto-box around crystal ligand (falls back to blind box for apo proteins)',
    };
  }

  function renderMultiTargetsTable() {
    if (!multiTargetsTbody) return;
    syncMultiTargetInventory();
    syncMultiTargetLigandOverrides();
    const visibleTargets = getVisibleMultiTargets();
    if (!visibleTargets.length) {
      if (multiTargetSelectAll) multiTargetSelectAll.checked = false;
      multiTargetsTbody.innerHTML =
        '<tr><td colspan="6" class="kite-empty-row">No target proteins added. Click + Add Proteins to load .pdb / .cif receptors.</td></tr>';
      renderMultiTargetLigandPicker();
      updateMultiBatchActionButtons();
      return;
    }

    if (multiTargetSelectAll) {
      multiTargetSelectAll.checked = visibleTargets.every((c) =>
        multiSelectedTargetIds.has(c.id)
      );
    }

    const totalLibCount = ligandLibraryItems.length;
    multiTargetsTbody.innerHTML = visibleTargets
      .map((c) => {
        const checked = multiSelectedTargetIds.has(c.id);
        const mode = multiTargetBoxModes.get(c.id) || 'auto';
        const isCurrent = c.id === activeReferenceComplexId;
        const boxInfo = formatTargetBoxSummary(c.id, mode);
        const isCustomLig = multiTargetLigandOverrides.has(c.id);
        const effLigIds = getEffectiveLigandIdsForTarget(c.id);
        const isPickerOpen = activeMultiLigandPickerComplexId === c.id;
        const ligLabel = isCustomLig
          ? `${effLigIds.length}/${totalLibCount}`
          : `All (${effLigIds.length})`;
        const ligTitle = isCustomLig
          ? `Custom ligand subset for ${c.id} (${effLigIds.length} selected) — click to edit`
          : `Using shared ligand library (${effLigIds.length} selected) — click to assign custom ligands for ${c.id}`;
        const runDisabled = multiBatchBusy || effLigIds.length === 0;
        return `
          <tr data-multi-target-row="${escapeHtml(c.id)}">
            <td class="chk"><input type="checkbox" data-multi-target-select="${escapeHtml(c.id)}" ${checked ? 'checked' : ''} /></td>
            <td title="${escapeHtml(c.title || c.id)}">
              <span class="kite-multi-target-id${isCurrent ? ' is-active' : ''}">${isCurrent ? '<span class="kite-multi-target-dot"></span>' : ''}${escapeHtml(c.id)}</span>
            </td>
            <td>
              <select class="kite-select-xs" data-multi-target-mode="${escapeHtml(c.id)}" aria-label="Pocket mode for ${escapeHtml(c.id)}">
                <option value="auto" ${mode === 'auto' ? 'selected' : ''}>Auto</option>
                <option value="custom" ${mode === 'custom' ? 'selected' : ''}>Custom</option>
                <option value="blind" ${mode === 'blind' ? 'selected' : ''}>Blind</option>
              </select>
            </td>
            <td><span class="${boxInfo.cls}" title="${escapeHtml(boxInfo.title)}">${escapeHtml(boxInfo.label)}</span></td>
            <td>
              <button type="button" class="kite-multi-lig-pill${isCustomLig ? ' custom' : ''}${isPickerOpen ? ' open' : ''}" data-multi-target-ligands="${escapeHtml(c.id)}" title="${escapeHtml(ligTitle)}">${escapeHtml(ligLabel)}</button>
            </td>
            <td class="num"><span class="kite-multi-row-actions"><button type="button" class="kite-btn sm" data-multi-target-edit="${escapeHtml(c.id)}" title="Open ${escapeHtml(c.id)} in 3D to edit its pocket box">Box</button><button type="button" class="kite-btn sm kite-multi-run-btn" data-multi-target-run="${escapeHtml(c.id)}" aria-label="Run only ${escapeHtml(c.id)}" title="Run screening on ONLY ${escapeHtml(c.id)} (${effLigIds.length} ligands)" ${runDisabled ? 'disabled' : ''}>▶</button><button type="button" class="kite-btn sm kite-multi-remove-btn" data-multi-target-remove="${escapeHtml(c.id)}" aria-label="Remove ${escapeHtml(c.id)}" title="Remove ${escapeHtml(c.id)} from matrix">×</button></span></td>
          </tr>
        `;
      })
      .join('');

    multiTargetsTbody.querySelectorAll('[data-multi-target-select]').forEach((cb) => {
      cb.addEventListener('change', () => {
        const cid = cb.dataset.multiTargetSelect;
        if (cb.checked) multiSelectedTargetIds.add(cid);
        else multiSelectedTargetIds.delete(cid);
        const currentVisible = getVisibleMultiTargets();
        if (multiTargetSelectAll) {
          multiTargetSelectAll.checked =
            currentVisible.length > 0 &&
            currentVisible.every((it) => multiSelectedTargetIds.has(it.id));
        }
        updateMultiBatchActionButtons();
      });
    });

    multiTargetsTbody.querySelectorAll('[data-multi-target-mode]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const cid = sel.dataset.multiTargetMode;
        if (cid) {
          multiTargetBoxModes.set(cid, sel.value || 'auto');
          renderMultiTargetsTable();
        }
      });
    });

    multiTargetsTbody.querySelectorAll('[data-multi-target-ligands]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cid = btn.dataset.multiTargetLigands;
        if (!cid) return;
        activeMultiLigandPickerComplexId = activeMultiLigandPickerComplexId === cid ? null : cid;
        multiLigandPickerFilter = '';
        if (multiLigPickerSearch) multiLigPickerSearch.value = '';
        renderMultiTargetsTable();
        renderMultiTargetLigandPicker();
      });
    });

    multiTargetsTbody.querySelectorAll('[data-multi-target-edit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cid = btn.dataset.multiTargetEdit;
        if (cid) {
          multiSelectedTargetIds.add(cid);
          multiTargetBoxModes.set(cid, 'custom');
          renderMultiTargetsTable();
          onEditMultiProteinTargetBox?.(cid);
        }
      });
    });

    multiTargetsTbody.querySelectorAll('[data-multi-target-run]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cid = btn.dataset.multiTargetRun;
        if (!cid || multiBatchBusy) return;
        const effLigs = getEffectiveLigandIdsForTarget(cid);
        if (!effLigs.length) return;
        onRunMultiProteinBatch?.([buildMultiTargetSpec(cid)]);
      });
    });

    multiTargetsTbody.querySelectorAll('[data-multi-target-remove]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cid = btn.dataset.multiTargetRemove;
        if (cid) {
          multiPoolTargetIds.delete(cid);
          multiSelectedTargetIds.delete(cid);
          multiTargetLigandOverrides.delete(cid);
          if (activeMultiLigandPickerComplexId === cid) activeMultiLigandPickerComplexId = null;
          dismissedMultiTargetIds.add(cid);
          renderMultiTargetsTable();
          renderMultiTargetLigandPicker();
        }
      });
    });

    updateMultiBatchActionButtons();
  }

  function renderMultiMatrixTable() {
    if (!multiMatrixThead || !multiMatrixTbody) return;
    updateMultiBatchActionButtons();
    const report = currentMultiProteinReport;
    const targets = Array.isArray(report?.targets) ? report.targets : [];
    const rows = Array.isArray(report?.matrix_rows) ? report.matrix_rows : [];

    if (!targets.length || !rows.length) {
      multiMatrixThead.innerHTML =
        '<tr><th class="kite-matrix-sticky">Ligand</th><th>Best</th><th class="num">Δ</th></tr>';
      multiMatrixTbody.innerHTML =
        '<tr><td colspan="3" class="kite-empty-row">No multi-protein matrix results yet.</td></tr>';
      return;
    }

    let minVal = Infinity;
    let maxVal = -Infinity;
    for (const r of rows) {
      for (const c of r.cells || []) {
        if (c.best_affinity_kcal != null && Number.isFinite(Number(c.best_affinity_kcal))) {
          const v = Number(c.best_affinity_kcal);
          if (v < minVal) minVal = v;
          if (v > maxVal) maxVal = v;
        }
      }
    }
    const span = maxVal > minVal ? maxVal - minVal : 1;

    multiMatrixThead.innerHTML = `
      <tr>
        <th class="kite-matrix-sticky">Ligand</th>
        <th>Best</th>
        <th class="num" title="Selectivity margin: second_best - best (kcal/mol)">Δ</th>
        ${targets
          .map(
            (t) =>
              `<th class="num" title="${escapeHtml(`${t.complex_id} · pocket: ${t.box_source || 'auto'}`)}">${escapeHtml(t.complex_id)}</th>`
          )
          .join('')}
      </tr>
    `;

    multiMatrixTbody.innerHTML = rows
      .map((row) => {
        const bestTarget = row.best_complex_id || '—';
        const deltaVal =
          row.selectivity_delta_kcal != null && Number.isFinite(Number(row.selectivity_delta_kcal))
            ? Number(row.selectivity_delta_kcal)
            : null;
        const covPct =
          row.coverage_pct != null && Number.isFinite(Number(row.coverage_pct))
            ? Math.round(Number(row.coverage_pct))
            : targets.length > 0
              ? Math.round(
                  ((row.cells || []).filter(
                    (c) => c.best_affinity_kcal != null && Number.isFinite(Number(c.best_affinity_kcal))
                  ).length /
                    targets.length) *
                    100
                )
              : 100;
        const covTag =
          covPct < 100
            ? ` <span class="kite-cov-pill" title="Scored in ${covPct}% of targets">${covPct}%</span>`
            : '';
        const deltaHtml =
          deltaVal != null
            ? `<span class="kite-matrix-delta${deltaVal >= 1.0 && covPct === 100 ? ' strong' : ''}${covPct < 100 ? ' partial' : ''}">+${deltaVal.toFixed(2)}</span>${covTag}`
            : `<span class="kite-matrix-delta">—</span>${covTag}`;

        const cellByTarget = new Map((row.cells || []).map((c) => [c.complex_id, c]));
        const cellsHtml = targets
          .map((t) => {
            const cell = cellByTarget.get(t.complex_id);
            const hasScore =
              cell &&
              cell.best_affinity_kcal != null &&
              Number.isFinite(Number(cell.best_affinity_kcal));
            const cellKey = `${t.complex_id}::${row.ligand_id}`;
            const isBest = Boolean(hasScore && row.best_complex_id === t.complex_id);
            const isSelected = selectedMultiCellKey === cellKey;
            if (!hasScore) {
              if (cell?.status === 'failed') {
                const errTitle = cell?.error ? ` title="${escapeHtml(cell.error)}"` : ' title="Docking failed for this pair"';
                return `<td class="kite-matrix-cell is-failed"${errTitle}>ERR</td>`;
              }
              return `<td class="kite-matrix-cell is-na" title="Not assigned to ${escapeHtml(t.complex_id)}">N/A</td>`;
            }
            const score = Number(cell.best_affinity_kcal);
            const strength = Math.max(0, Math.min(1, (maxVal - score) / span));
            const alpha = (0.05 + strength * 0.22).toFixed(3);
            const bgStyle = isBest
              ? `background:rgba(16,185,129,${(0.12 + strength * 0.16).toFixed(3)})`
              : `background:rgba(11,99,206,${alpha})`;
            const cls = [
              'kite-matrix-cell',
              isBest ? 'is-best' : '',
              isSelected ? 'is-selected' : '',
            ]
              .filter(Boolean)
              .join(' ');
            const tipParts = [
              `${row.ligand_name || row.ligand_id} @ ${t.complex_id}`,
              `${score.toFixed(2)} kcal/mol`,
            ];
            if (cell.best_cnn_score != null) {
              tipParts.push(`CNN ${Number(cell.best_cnn_score).toFixed(3)}`);
            }
            if (cell.best_hbond_count != null) {
              tipParts.push(`${cell.best_hbond_count} H-bonds`);
            }
            tipParts.push('Click to inspect 3D pose');
            return `<td class="${cls}" style="${bgStyle}" data-matrix-cell="1" data-matrix-complex="${escapeHtml(t.complex_id)}" data-matrix-ligand="${escapeHtml(row.ligand_id)}" title="${escapeHtml(tipParts.join(' · '))}">${score.toFixed(2)}</td>`;
          })
          .join('');

        return `
          <tr data-matrix-ligand-row="${escapeHtml(row.ligand_id)}">
            <td class="kite-matrix-sticky" title="${escapeHtml(row.ligand_name || row.ligand_id)}">${escapeHtml(row.ligand_name || row.ligand_id)}</td>
            <td>${bestTarget !== '—' ? `<span class="kite-matrix-best-pill">${escapeHtml(bestTarget)}</span>` : '—'}</td>
            <td class="num">${deltaHtml}</td>
            ${cellsHtml}
          </tr>
        `;
      })
      .join('');

    multiMatrixTbody.querySelectorAll('[data-matrix-cell]').forEach((td) => {
      td.addEventListener('click', () => {
        const cid = td.dataset.matrixComplex;
        const lid = td.dataset.matrixLigand;
        if (!cid || !lid || !currentMultiProteinReport) return;
        const targetReport = (currentMultiProteinReport.targets || []).find(
          (t) => t.complex_id === cid
        );
        const ligandResult = targetReport?.results?.find((r) => r.ligand_id === lid) || null;
        if (!targetReport || !ligandResult) return;
        selectedMultiCellKey = `${cid}::${lid}`;
        renderMultiMatrixTable();
        onSelectMultiProteinCell?.({
          matrixId: currentMultiProteinReport.matrix_id,
          complexId: cid,
          ligandId: lid,
          targetReport,
          ligandResult,
        });
      });
    });
  }

  async function readBrowserFile(file) {
    if (!file) return null;
    const content =
      typeof file.text === 'function' ? await file.text() : String(file.content ?? '');
    return {
      filename: file.name || file.filename || 'upload',
      content,
    };
  }

  async function handleDroppedOrSelectedFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    const ligFiles = [];
    for (const f of files) {
      if (String(f?.name || f?.filename || '').toLowerCase().endsWith('.kiteproj')) {
        await onOpenProject?.(f);
        continue;
      }
      const parsed = await readBrowserFile(f);
      if (!parsed) continue;
      const lower = parsed.filename.toLowerCase();
      if (lower.endsWith('.pdb') || lower.endsWith('.cif') || lower.endsWith('.mmcif') || lower.endsWith('.ent')) {
        await onUploadReceptor?.(parsed);
      } else {
        ligFiles.push(parsed);
      }
    }
    if (ligFiles.length > 0) {
      await onUploadLigands?.(ligFiles);
    }
  }

  // Wire navigation tabs
  mount.querySelectorAll('.kite-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.tab;
      if (tab && tab !== activeTab) {
        applyTabVisuals(tab);
        onTabChange?.(tab);
      }
    });
  });

  // Wire Tab 4 MD Workbench controls, SVG charts, and bottom dock resizer
  const mdSessionBadge = mount.querySelector('#md-session-badge');
  const btnMdPickTopo = mount.querySelector('#btn-md-pick-topo');
  const inputMdTopoFile = mount.querySelector('#input-md-topo-file');
  const btnMdPickTraj = mount.querySelector('#btn-md-pick-traj');
  const inputMdTrajFile = mount.querySelector('#input-md-traj-file');
  const mdTopoPathInput = mount.querySelector('#md-topo-path');
  const mdTrajPathInput = mount.querySelector('#md-traj-path');
  const mdLigandResInput = mount.querySelector('#md-ligand-res-input');
  const mdStripSolvent = mount.querySelector('#md-strip-solvent');
  const mdUnwrapPbc = mount.querySelector('#md-unwrap-pbc');
  const btnMdOpen = mount.querySelector('#btn-md-open');
  const btnMdClose = mount.querySelector('#btn-md-close');
  const mdSessionMeta = mount.querySelector('#md-session-meta');

  const mdAnalyzeBadge = mount.querySelector('#md-analyze-badge');
  const mdAlignSelect = mount.querySelector('#md-align-select');
  const mdRefFrame = mount.querySelector('#md-ref-frame');
  const mdStride = mount.querySelector('#md-stride');
  const mdStartFrame = mount.querySelector('#md-start-frame');
  const mdEndFrame = mount.querySelector('#md-end-frame');
  const mdComputeSasa = mount.querySelector('#md-compute-sasa');
  const mdSasaSamples = mount.querySelector('#md-sasa-samples');
  const mdHbondCutoff = mount.querySelector('#md-hbond-cutoff');
  const mdMetalCutoff = mount.querySelector('#md-metal-cutoff');
  const mdClusterCutoff = mount.querySelector('#md-cluster-cutoff');
  const mdFelTemp = mount.querySelector('#md-fel-temp');
  const mdParamFeedback = mount.querySelector('#md-param-feedback');
  const mdKeepPocketWaters = mount.querySelector('#md-keep-pocket-waters');
  const btnMdAnalyze = mount.querySelector('#btn-md-analyze');
  const mdParamFieldEls = {
    reference_frame: mdRefFrame,
    stride: mdStride,
    start_frame: mdStartFrame,
    end_frame: mdEndFrame,
    sasa_max_samples: mdSasaSamples,
    hbond_cutoff_angstrom: mdHbondCutoff,
    metal_cutoff_angstrom: mdMetalCutoff,
    cluster_cutoff_angstrom: mdClusterCutoff,
    fel_temperature_k: mdFelTemp,
  };
  const mdParamDefaultTitles = Object.fromEntries(
    Object.entries(mdParamFieldEls).map(([k, el]) => [k, el?.getAttribute?.('title') || ''])
  );

  const mdHbondsTbody = mount.querySelector('#md-hbonds-tbody');
  const mdMetalsList = mount.querySelector('#md-metals-list');
  const btnMdExportTs = mount.querySelector('#btn-md-export-ts');
  const btnMdExportRmsf = mount.querySelector('#btn-md-export-rmsf');
  const btnMdExportHbonds = mount.querySelector('#btn-md-export-hbonds');
  const btnMdExportMetals = mount.querySelector('#btn-md-export-metals');
  const btnMdExportSid = mount.querySelector('#btn-md-export-sid');
  const btnMdExportMedoids = mount.querySelector('#btn-md-export-medoids');
  const btnMdExportPca = mount.querySelector('#btn-md-export-pca');
  const btnMdExportDssp = mount.querySelector('#btn-md-export-dssp');
  const btnMdExportChartSvg = mount.querySelector('#btn-md-export-chart-svg');
  const btnMdPubStudio = mount.querySelector('#btn-md-pub-studio');
  const btnMdExportPubSvg = mount.querySelector('#btn-md-export-pub-svg');
  const btnMdExportPubPng = mount.querySelector('#btn-md-export-pub-png');
  const btnMdExportPubHtml = mount.querySelector('#btn-md-export-pub-html');
  const btnMdRmsf3d = mount.querySelector('#btn-md-rmsf-3d');
  const mdRmsfColorbar = mount.querySelector('#md-rmsf-colorbar');
  const mdRmsfCbMin = mount.querySelector('#md-rmsf-cb-min');
  const mdRmsfCbMax = mount.querySelector('#md-rmsf-cb-max');
  const btnMdSendStudio = mount.querySelector('#btn-md-send-studio');
  const btnMdOpenAnalyze = mount.querySelector('#btn-md-open-analyze');
  const btnMdSendEnsemble = mount.querySelector('#btn-md-send-ensemble');
  const mdGeometryHost = mount.querySelector('#md-geometry-host');
  const md2dOccupancyHost = mount.querySelector('#md-2d-occupancy-host');
  const mdEnergyHost = mount.querySelector('#md-energy-host');
  const mdCompareHost = mount.querySelector('#md-compare-host');
  const mdStoryboardHost = mount.querySelector('#md-storyboard-host');
  const mdChartNote = mount.querySelector('#md-chart-note');
  const mdCaptionBanner = mount.querySelector('#md-storyboard-caption-banner');
  let mdRmsfHeatmapActive = false;
  const mdGeometryAnd2dPanel = attachMdGeometryAnd2dPanels(mount, {
    onComputeGeometry: onMdComputeGeometry,
    onSeekFrame: (idx) => onMdSeekFrame?.(idx),
    onRequest2dOccupancy: onMdRequest2dOccupancy,
    onFocusResidue: onMdFocusResidue,
    onDownloadArtifact,
  });
  const mdAdvancedPanel = attachMdAdvancedPanels(mount, {
    onScoreBindingEnergy: onMdScoreBindingEnergy,
    onLoadThermodynamicsFile: onMdLoadThermodynamics,
    onCompareMdRuns: onMdCompareRuns,
    onTrackMdCrypticPockets: onMdTrackCrypticPockets,
    onSeekFrame: (idx) => onMdSeekFrame?.(idx),
    onFocusResidue: onMdFocusResidue,
    onDownloadArtifact,
  });
  const mdStoryboardPanel = attachMdStoryboardPanel(mount, {
    onApplyTemplate: onMdStoryboardApplyTemplate,
    onCaptureShot: onMdStoryboardCaptureShot,
    onSelectShot: onMdStoryboardSelectShot,
    onUpdateShot: onMdStoryboardUpdateShot,
    onRecaptureShotCamera: onMdStoryboardRecaptureCamera,
    onMoveShot: onMdStoryboardMoveShot,
    onDuplicateShot: onMdStoryboardDuplicateShot,
    onDeleteShot: onMdStoryboardDeleteShot,
    onClearStoryboard: onMdStoryboardClear,
    onTogglePreview: onMdStoryboardTogglePreview,
    onSaveStoryboard: onMdStoryboardSave,
    onLoadStoryboardFile: onMdStoryboardLoadFile,
    onJumpKeyMoment: (idx) => onMdSeekFrame?.(idx),
  });
  const mdMoviePanel = attachMdMoviePanel(mount, {
    onRenderMdMovie,
    onCancelMdMovie,
    onOpenScenarioWizard: () => {
      mdChartTab = 'storyboard';
      if (mdDockHeight < 300) applyMdDockHeight(310);
      renderMdChartView();
    },
  });

  const mdWorkbenchDock = mount.querySelector('#md-workbench-dock');
  const mdDockResizer = mount.querySelector('#md-dock-resizer');
  const btnMdPlay = mount.querySelector('#btn-md-play');
  const btnMdPrev = mount.querySelector('#btn-md-prev');
  const btnMdNext = mount.querySelector('#btn-md-next');
  const mdFrameSlider = mount.querySelector('#md-frame-slider');
  const mdFrameReadout = mount.querySelector('#md-frame-readout');
  const mdSmoothInput = mount.querySelector('#md-smooth-input');
  const mdSmoothValue = mount.querySelector('#md-smooth-value');
  const mdStepSelect = mount.querySelector('#md-step-select');
  const mdFpsSelect = mount.querySelector('#md-fps-select');
  const mdLoopCheck = mount.querySelector('#md-loop-check');
  const mdLiveAlignCheck = mount.querySelector('#md-live-align-check');
  const mdChartHost = mount.querySelector('#md-chart-host');

  function getMdDockMaxHeight() {
    const stage = mdWorkbenchDock?.parentElement;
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
      MIN_MD_DOCK_HEIGHT,
      Math.min(maxAllowed, Number.isFinite(numeric) ? Math.round(numeric) : DEFAULT_MD_DOCK_HEIGHT)
    );
    mdDockHeight = clamped;
    if (mdWorkbenchDock) {
      mdWorkbenchDock.style.height = `${clamped}px`;
    }
    return clamped;
  }

  function currentMdEmptyState() {
    return {
      hasSession: Boolean(mdSessionState),
      busy: Boolean(mdBusy),
      error: mdAnalyzeError,
    };
  }

  function buildMdChartSvgString(tab = mdChartTab) {
    const activeFrame = Number(mdFrameState.frameIndex ?? 0);
    const emptyState = currentMdEmptyState();
    if (tab === 'rmsf') {
      return renderMdRmsfChartSvg(mdReportState, { selectedResKey: mdSelectedResKey, emptyState });
    }
    if (tab === 'rg_sasa') {
      return renderMdRgSasaChartSvg(mdReportState, { activeFrame, emptyState });
    }
    if (tab === 'contacts') {
      return renderMdSidChartSvg(mdReportState, { activeFrame, selectedResKey: mdSelectedResKey, emptyState });
    }
    if (tab === 'pca_fel') {
      return renderMdPcaFelChartSvg(mdReportState, { activeFrame });
    }
    if (tab === 'clusters') {
      return renderMdClustersChartSvg(mdReportState, { activeFrame });
    }
    if (tab === 'dccm') {
      return renderMdDccmChartSvg(mdReportState, { selectedResKey: mdSelectedResKey });
    }
    if (tab === 'dssp') {
      return renderMdDsspChartSvg(mdReportState, { activeFrame });
    }
    if (tab === 'geometry') {
      return mdGeometryAnd2dPanel.getGeometrySvg();
    }
    if (tab === 'diagram2d') {
      return mdGeometryAnd2dPanel.get2dOccupancySvg() || renderMdSidChartSvg(mdReportState, { activeFrame, emptyState });
    }
    if (tab === 'energy') {
      return mdAdvancedPanel.getEnergySvg();
    }
    if (tab === 'compare') {
      return mdAdvancedPanel.getCompareSvg();
    }
    return renderMdRmsdChartSvg(mdReportState, { activeFrame, emptyState });
  }

  function renderMdChartView() {
    mount.querySelectorAll('.kite-md-chart-tab[data-md-chart]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mdChart === mdChartTab);
    });
    const isSb = mdChartTab === 'storyboard';
    const isGeo = mdChartTab === 'geometry';
    const isD2 = mdChartTab === 'diagram2d';
    const isEn = mdChartTab === 'energy';
    const isCmp = mdChartTab === 'compare';
    const isStdChart = !isSb && !isGeo && !isD2 && !isEn && !isCmp;
    if (mdChartHost) mdChartHost.style.display = isStdChart ? '' : 'none';
    if (mdGeometryHost) mdGeometryHost.style.display = isGeo ? 'flex' : 'none';
    if (md2dOccupancyHost) md2dOccupancyHost.style.display = isD2 ? 'flex' : 'none';
    if (mdEnergyHost) mdEnergyHost.style.display = isEn ? 'flex' : 'none';
    if (mdCompareHost) mdCompareHost.style.display = isCmp ? 'flex' : 'none';
    if (mdStoryboardHost) mdStoryboardHost.style.display = isSb ? 'flex' : 'none';
    if (mdChartNote) {
      mdChartNote.textContent = isSb
        ? 'Frame 3D above, Apply Template, then Render Video.'
        : isGeo
          ? 'Preset or 2–4 atoms → time series + distribution.'
          : isD2
            ? '2D pocket annotated with % MD occupancy.'
            : isEn
              ? 'Vina/KITE ΔG trajectory curve or .edr/.xvg.'
              : isCmp
                ? 'Multi-replica Mean ± SD & Holo−Apo ΔRMSF.'
                : mdChartTab === 'pca_fel'
                  ? 'Click any FEL basin pin to jump 3D.'
                  : mdChartTab === 'clusters'
                    ? 'Click any cluster bar to jump to medoid.'
                    : 'Click frame or residue to inspect 3D.';
    }
    if (!isStdChart || !mdChartHost) return;
    mdChartHost.innerHTML = buildMdChartSvgString(mdChartTab);
    mdChartHost.querySelectorAll('[data-md-frame]').forEach((el) => {
      el.addEventListener('click', () => {
        const idx = Number(el.getAttribute('data-md-frame'));
        if (Number.isFinite(idx)) {
          onMdSeekFrame?.(Math.max(0, Math.round(idx)));
        }
      });
    });
    mdChartHost.querySelectorAll('[data-md-res]').forEach((el) => {
      el.addEventListener('click', () => {
        const key = el.getAttribute('data-md-res') || '';
        const chain = el.getAttribute('data-md-chain') || '';
        const resSeq = Number(el.getAttribute('data-md-resseq'));
        if (key && chain && Number.isFinite(resSeq)) {
          mdSelectedResKey = key;
          renderMdChartView();
          onMdFocusResidue?.({ chain, res_seq: resSeq, key });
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
    if (!mdReportAppliedParams) return 'parameters';
    const cur = readMdAnalyzeConfigUi();
    const diffs = [];
    const check = (key, label, unit = '') => {
      const prev = mdReportAppliedParams[key];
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
    if (!mdParamFeedback) return;
    if (mdFieldErrors.size > 0) {
      const lines = Array.from(mdFieldErrors.values());
      mdParamFeedback.textContent = lines.join('\n');
      mdParamFeedback.className = 'kite-md-param-feedback is-error';
      mdParamFeedback.style.display = 'block';
    } else if (mdReportState && mdReportStale) {
      mdParamFeedback.textContent = mdExternalOutdatedReason
        ? `${mdExternalOutdatedReason} — click Run Trajectory Analytics to refresh charts and CSV/report exports.`
        : `Outdated report (${describeMdStaleChanges()}) — click Run Trajectory Analytics to refresh charts and CSV/report exports. Live playback remains active.`;
      mdParamFeedback.className = 'kite-md-param-feedback is-warn';
      mdParamFeedback.style.display = 'block';
    } else {
      mdParamFeedback.textContent = '';
      mdParamFeedback.className = 'kite-md-param-feedback';
      mdParamFeedback.style.display = 'none';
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
    mdFieldErrors = nextMap;
    for (const [field, el] of Object.entries(mdParamFieldEls)) {
      if (!el) continue;
      const errMsg = mdFieldErrors.get(field) || '';
      const isBad = Boolean(errMsg);
      el.classList?.toggle('is-invalid', isBad);
      if (isBad) {
        el.setAttribute?.('aria-invalid', 'true');
        el.title = errMsg;
      } else {
        el.removeAttribute?.('aria-invalid');
        const lim = MD_ANALYZE_PARAM_LIMITS[field];
        el.title = mdParamDefaultTitles[field] || (lim ? `Valid range: ${lim.min}–${lim.max} ${lim.unit}` : '');
      }
    }
    renderMdParamFeedback();
  }

  function evaluateMdParamsLive() {
    const cfg = readMdAnalyzeConfigUi();
    const totalFrames = Number(mdSessionState?.frame_count ?? 0) || null;
    const check = collectMdAnalyzeValidationErrors(cfg, { totalFrames });
    applyMdFieldErrors(check.errors);
    if (mdReportState && mdReportAppliedSig) {
      mdReportStale =
        Boolean(mdExternalOutdatedReason) ||
        !check.valid ||
        computeMdParamSignature(cfg) !== mdReportAppliedSig;
    } else {
      mdReportStale = Boolean(mdExternalOutdatedReason && mdReportState);
    }
    renderMdParamFeedback();
    renderMdReportDetails();
    syncMdControlsState();
    return check;
  }

  function writeMdAnalyzeInputsFromParams(params) {
    if (!params || typeof params !== 'object') return;
    if (
      mdRefFrame &&
      Object.prototype.hasOwnProperty.call(params, 'reference_frame') &&
      params.reference_frame !== undefined &&
      params.reference_frame !== '' &&
      Number.isFinite(Number(params.reference_frame))
    ) {
      mdRefFrame.value = String(Math.max(0, Math.trunc(Number(params.reference_frame))));
    }
    if (mdAlignSelect && Object.prototype.hasOwnProperty.call(params, 'align_mode') && params.align_mode) {
      mdAlignSelect.value = String(params.align_mode);
    }
    if (
      mdStride &&
      Object.prototype.hasOwnProperty.call(params, 'stride') &&
      params.stride !== undefined &&
      params.stride !== '' &&
      Number.isFinite(Number(params.stride))
    ) {
      mdStride.value = String(Math.max(1, Math.trunc(Number(params.stride))));
    }
    if (
      mdStartFrame &&
      Object.prototype.hasOwnProperty.call(params, 'start_frame') &&
      params.start_frame !== undefined &&
      params.start_frame !== '' &&
      Number.isFinite(Number(params.start_frame))
    ) {
      mdStartFrame.value = String(Math.max(0, Math.trunc(Number(params.start_frame))));
    }
    if (mdEndFrame && Object.prototype.hasOwnProperty.call(params, 'end_frame')) {
      mdEndFrame.value =
        params.end_frame !== null &&
        params.end_frame !== undefined &&
        params.end_frame !== '' &&
        Number.isFinite(Number(params.end_frame))
          ? String(Math.trunc(Number(params.end_frame)))
          : '';
    }
    if (mdComputeSasa && Object.prototype.hasOwnProperty.call(params, 'compute_sasa') && params.compute_sasa !== undefined) {
      mdComputeSasa.checked = Boolean(params.compute_sasa);
    }
    if (
      mdSasaSamples &&
      Object.prototype.hasOwnProperty.call(params, 'sasa_max_samples') &&
      params.sasa_max_samples !== undefined &&
      params.sasa_max_samples !== '' &&
      Number.isFinite(Number(params.sasa_max_samples))
    ) {
      mdSasaSamples.value = String(Math.trunc(Number(params.sasa_max_samples)));
    }
    if (
      mdHbondCutoff &&
      Object.prototype.hasOwnProperty.call(params, 'hbond_cutoff_angstrom') &&
      params.hbond_cutoff_angstrom !== undefined &&
      params.hbond_cutoff_angstrom !== '' &&
      Number.isFinite(Number(params.hbond_cutoff_angstrom))
    ) {
      mdHbondCutoff.value = String(roundMdFloat(params.hbond_cutoff_angstrom));
    }
    if (
      mdMetalCutoff &&
      Object.prototype.hasOwnProperty.call(params, 'metal_cutoff_angstrom') &&
      params.metal_cutoff_angstrom !== undefined &&
      params.metal_cutoff_angstrom !== '' &&
      Number.isFinite(Number(params.metal_cutoff_angstrom))
    ) {
      mdMetalCutoff.value = String(roundMdFloat(params.metal_cutoff_angstrom));
    }
    if (
      mdClusterCutoff &&
      Object.prototype.hasOwnProperty.call(params, 'cluster_cutoff_angstrom') &&
      params.cluster_cutoff_angstrom !== undefined &&
      params.cluster_cutoff_angstrom !== '' &&
      Number.isFinite(Number(params.cluster_cutoff_angstrom))
    ) {
      mdClusterCutoff.value = String(roundMdFloat(params.cluster_cutoff_angstrom));
    }
    if (
      mdFelTemp &&
      Object.prototype.hasOwnProperty.call(params, 'fel_temperature_k') &&
      params.fel_temperature_k !== undefined &&
      params.fel_temperature_k !== '' &&
      Number.isFinite(Number(params.fel_temperature_k))
    ) {
      mdFelTemp.value = String(roundMdFloat(params.fel_temperature_k));
    }
  }

  function syncMdControlsState() {
    const hasSession = Boolean(mdSessionState);
    const totalFrames = Number(mdSessionState?.frame_count ?? mdFrameState.totalFrames ?? 0);
    const hasReport = Boolean(mdReportState && Array.isArray(mdReportState.frames) && mdReportState.frames.length);
    const hasFreshReport = Boolean(hasReport && !mdReportStale && mdFieldErrors.size === 0);
    const staleTip =
      hasReport && (mdReportStale || mdFieldErrors.size > 0)
        ? 'Analysis parameters changed or invalid — re-run Trajectory Analytics before exporting.'
        : '';
    if (btnMdOpen) btnMdOpen.disabled = mdBusy;
    if (btnMdClose) btnMdClose.disabled = mdBusy || !hasSession;
    if (btnMdAnalyze) btnMdAnalyze.disabled = mdBusy || !hasSession;
    if (btnMdPlay) {
      btnMdPlay.disabled = mdBusy || !hasSession || totalFrames <= 1;
      btnMdPlay.textContent = mdPlaying ? 'Pause' : 'Play';
      btnMdPlay.classList.toggle('active', mdPlaying);
    }
    if (btnMdPrev) btnMdPrev.disabled = !hasSession || totalFrames <= 1;
    if (btnMdNext) btnMdNext.disabled = !hasSession || totalFrames <= 1;
    if (mdFrameSlider) {
      mdFrameSlider.disabled = !hasSession || totalFrames <= 1;
      mdFrameSlider.min = '0';
      mdFrameSlider.max = String(Math.max(0, totalFrames - 1));
      mdFrameSlider.value = String(Math.min(Math.max(0, totalFrames - 1), Number(mdFrameState.frameIndex ?? 0)));
    }
    const setExportBtn = (btn, cond, defaultTitle = '') => {
      if (!btn) return;
      btn.disabled = mdBusy || !cond;
      if (staleTip) btn.title = staleTip;
      else if (defaultTitle) btn.title = defaultTitle;
      else if (btn.title && btn.title.includes('re-run Trajectory Analytics')) btn.title = '';
    };
    setExportBtn(btnMdExportTs, hasFreshReport);
    setExportBtn(btnMdExportRmsf, hasFreshReport);
    setExportBtn(btnMdExportHbonds, hasFreshReport);
    setExportBtn(btnMdExportMetals, hasFreshReport);
    setExportBtn(btnMdExportSid, hasFreshReport);
    setExportBtn(
      btnMdExportMedoids,
      hasFreshReport && Boolean(mdReportState?.clustering?.clusters?.length > 0),
      'Export top GROMOS conformational cluster medoids as multi-MODEL PDB'
    );
    setExportBtn(btnMdExportPca, hasFreshReport && Boolean(mdReportState?.pca_fel));
    setExportBtn(btnMdExportDssp, hasFreshReport && Boolean(mdReportState?.dssp_timeline));
    if (btnMdExportChartSvg) {
      btnMdExportChartSvg.disabled = !hasFreshReport;
      if (staleTip) btnMdExportChartSvg.title = staleTip;
      else if (btnMdExportChartSvg.title?.includes('re-run Trajectory Analytics')) btnMdExportChartSvg.title = '';
    }
    setExportBtn(
      btnMdPubStudio,
      hasFreshReport,
      'Open MD Publication Studio: 300/600 DPI multi-panel PNG/TIFF/SVG figures & LaTeX/Word Booktabs summary tables'
    );
    setExportBtn(btnMdExportPubSvg, hasFreshReport, 'Composite 6-panel A–F publication vector figure');
    setExportBtn(btnMdExportPubPng, hasFreshReport, 'Composite 6-panel A–F 300 DPI PNG');
    setExportBtn(btnMdExportPubHtml, hasFreshReport, 'Self-contained printable HTML publication report');
    if (btnMdRmsf3d) btnMdRmsf3d.disabled = mdBusy || !hasFreshReport || !(mdReportState?.rmsf?.length > 0);
    if (btnMdSendStudio) btnMdSendStudio.disabled = mdBusy || !hasSession;
    if (btnMdSendEnsemble) btnMdSendEnsemble.disabled = mdBusy || !hasSession;
    if (btnMdOpenAnalyze) btnMdOpenAnalyze.disabled = mdBusy || !hasSession;
    mdMoviePanel?.setExternalBusy?.(mdBusy);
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
      session_id: mdSessionState?.session_id || '',
      align_mode: mdAlignSelect?.value || 'backbone',
      reference_frame: rawNumericInput(mdRefFrame),
      stride: rawNumericInput(mdStride),
      start_frame: rawNumericInput(mdStartFrame),
      end_frame: rawNumericInput(mdEndFrame, { allowBlank: true }),
      compute_sasa: Boolean(mdComputeSasa?.checked ?? true),
      sasa_max_samples: rawNumericInput(mdSasaSamples),
      hbond_cutoff_angstrom: rawNumericInput(mdHbondCutoff),
      metal_cutoff_angstrom: rawNumericInput(mdMetalCutoff),
      compute_advanced_dynamics: true,
      cluster_cutoff_angstrom: rawNumericInput(mdClusterCutoff),
      fel_temperature_k: rawNumericInput(mdFelTemp),
    };
  }

  function renderMdFrameReadout() {
    if (!mdFrameReadout) return;
    const total = Number(mdFrameState.totalFrames ?? mdSessionState?.frame_count ?? 0);
    const idx = Number(mdFrameState.frameIndex ?? 0);
    const dispFrame = total > 0 ? Math.min(total, idx + 1) : 0;
    const timeStr =
      mdFrameState.timePs != null && Number.isFinite(Number(mdFrameState.timePs))
        ? `${Number(mdFrameState.timePs).toFixed(1)} ps`
        : '—';
    const rmsdStr =
      mdFrameState.rmsdAngstrom != null && Number.isFinite(Number(mdFrameState.rmsdAngstrom))
        ? ` · RMSD ${Number(mdFrameState.rmsdAngstrom).toFixed(2)} Å`
        : '';
    const ligStr =
      mdFrameState.ligandRmsdAngstrom != null && Number.isFinite(Number(mdFrameState.ligandRmsdAngstrom))
        ? ` · Lig ${Number(mdFrameState.ligandRmsdAngstrom).toFixed(2)} Å`
        : '';
    const rgStr =
      mdFrameState.rgAngstrom != null && Number.isFinite(Number(mdFrameState.rgAngstrom))
        ? ` · Rg ${Number(mdFrameState.rgAngstrom).toFixed(2)} Å`
        : '';
    const refIdx = Number.isFinite(Number(mdFrameState.referenceFrame))
      ? Math.max(0, Math.trunc(Number(mdFrameState.referenceFrame)))
      : 0;
    const refStr = total > 0 ? ` · Ref #${refIdx + 1} (idx ${refIdx})` : '';
    mdFrameReadout.textContent = `Frame ${dispFrame} / ${total} · ${timeStr}${rmsdStr}${ligStr}${rgStr}${refStr}`;
  }

  function renderMdSessionInfo() {
    if (mdSessionBadge) {
      if (!mdSessionState) {
        mdSessionBadge.textContent = 'Standby';
        mdSessionBadge.className = 'kite-badge';
      } else {
        mdSessionBadge.textContent = `${mdSessionState.frame_count} frames`;
        mdSessionBadge.className = 'kite-badge ok';
      }
    }
    if (mdSessionMeta) {
      if (!mdSessionState) {
        mdSessionMeta.textContent = 'No trajectory session loaded.';
      } else {
        const spanPs = Math.max(0, Number(mdSessionState.end_time_ps ?? 0) - Number(mdSessionState.start_time_ps ?? 0));
        const ligTxt = mdSessionState.ligand_res ? ` · Ligand ${mdSessionState.ligand_res}` : '';
        const boxTxt = mdSessionState.has_box ? ' · PBC Box' : '';
        mdSessionMeta.textContent = `${mdSessionState.title || mdSessionState.session_id} · ${mdSessionState.solute_atoms} solute atoms (${mdSessionState.protein_atoms} protein, ${mdSessionState.ligand_atoms} lig, ${mdSessionState.metal_atoms} metals) · ${spanPs.toFixed(1)} ps${ligTxt}${boxTxt}`;
      }
    }
  }

  function renderMdReportDetails() {
    const r = mdReportState;
    mount.querySelector('#md-kpi-bb').textContent = r
      ? `${Number(r.mean_backbone_rmsd_angstrom ?? 0).toFixed(2)} / ${Number(r.max_backbone_rmsd_angstrom ?? 0).toFixed(2)} Å`
      : '—';
    mount.querySelector('#md-kpi-lig').textContent =
      r && r.mean_ligand_rmsd_angstrom != null ? `${Number(r.mean_ligand_rmsd_angstrom).toFixed(2)} Å` : '—';
    mount.querySelector('#md-kpi-rg').textContent = r ? `${Number(r.mean_rg_angstrom ?? 0).toFixed(2)} Å` : '—';
    mount.querySelector('#md-kpi-sasa').textContent =
      r && r.mean_sasa_angstrom2 != null
        ? `${Number(r.mean_sasa_angstrom2).toFixed(0)} / ${r.mean_buried_sasa_angstrom2 != null ? Number(r.mean_buried_sasa_angstrom2).toFixed(0) : '0'} Å²`
        : '—';
    const topHb = r?.hbonds?.[0];
    mount.querySelector('#md-kpi-hb').textContent = topHb ? `${Number(topHb.occupancy_pct).toFixed(0)}%` : '—';
    const firstMetal = r?.metals?.[0];
    mount.querySelector('#md-kpi-metal').textContent = firstMetal
      ? `${Number(firstMetal.mean_coord_number ?? 0).toFixed(1)} (${firstMetal.element})`
      : '—';

    if (mdAnalyzeBadge) {
      if (mdBusy) {
        mdAnalyzeBadge.textContent = 'Running...';
        mdAnalyzeBadge.className = 'kite-badge accent';
      } else if (mdFieldErrors.size > 0 && !r) {
        mdAnalyzeBadge.textContent = mdAnalyzeError ? 'Failed' : 'Invalid Params';
        mdAnalyzeBadge.className = 'kite-badge err';
      } else if (mdAnalyzeError && !r) {
        mdAnalyzeBadge.textContent = 'Failed';
        mdAnalyzeBadge.className = 'kite-badge err';
      } else if (!r) {
        mdAnalyzeBadge.textContent = mdSessionState ? 'Not Analyzed' : 'Idle';
        mdAnalyzeBadge.className = 'kite-badge';
      } else if (mdFieldErrors.size > 0) {
        mdAnalyzeBadge.textContent = 'Invalid Params';
        mdAnalyzeBadge.className = 'kite-badge err';
      } else if (mdReportStale) {
        mdAnalyzeBadge.textContent = 'Outdated · Re-run';
        mdAnalyzeBadge.className = 'kite-badge warn';
      } else {
        const refIdx = Number(r.reference_frame ?? 0);
        const alignLbl = r.align_mode === 'ca' ? 'Cα' : r.align_mode === 'none' ? 'Unaligned' : 'BB';
        mdAnalyzeBadge.textContent = `${r.analyzed_frames} frames · Ref ${refIdx} (${alignLbl}) · ${r.compute_ms} ms`;
        mdAnalyzeBadge.className = 'kite-badge ok';
      }
    }

    const mdEmptyState = currentMdEmptyState();
    if (mdHbondsTbody) {
      if (!r) {
        const msg = resolveMdEmptyMessage({
          report: null,
          emptyState: mdEmptyState,
          loadedHint: 'compute persistent H-bonds',
          unloadedHint: 'inspect persistent H-bonds',
        });
        mdHbondsTbody.innerHTML = `<tr><td colspan="4" class="kite-empty">${escapeHtml(msg)}</td></tr>`;
      } else if (!r.hbonds?.length) {
        mdHbondsTbody.innerHTML = '<tr><td colspan="4" class="kite-empty">No persistent H-bonds found above cutoff.</td></tr>';
      } else {
        mdHbondsTbody.innerHTML = r.hbonds
          .slice(0, 24)
          .map((hb) => {
            const key = `${hb.protein_chain}:${hb.protein_res_seq}`;
            return `<tr data-md-res="${escapeHtml(key)}" data-md-chain="${escapeHtml(hb.protein_chain)}" data-md-resseq="${Number(hb.protein_res_seq)}" style="cursor:pointer">
              <td>${escapeHtml(hb.protein_res_name)} ${escapeHtml(hb.protein_chain)}:${Number(hb.protein_res_seq)} (${escapeHtml(hb.protein_atom)})</td>
              <td>${escapeHtml(hb.partner_label)}.${escapeHtml(hb.partner_atom)}</td>
              <td class="num">${Number(hb.occupancy_pct).toFixed(0)}%</td>
              <td class="num">${Number(hb.mean_distance_angstrom).toFixed(2)} Å</td>
            </tr>`;
          })
          .join('');
        mdHbondsTbody.querySelectorAll('tr[data-md-res]').forEach((row) => {
          row.addEventListener('click', () => {
            const key = row.getAttribute('data-md-res') || '';
            const chain = row.getAttribute('data-md-chain') || '';
            const resSeq = Number(row.getAttribute('data-md-resseq'));
            if (key && chain && Number.isFinite(resSeq)) {
              mdSelectedResKey = key;
              if (mdChartTab === 'rmsf') renderMdChartView();
              onMdFocusResidue?.({ chain, res_seq: resSeq, key });
            }
          });
        });
      }
    }

    if (mdMetalsList) {
      if (!r) {
        let loadedMetalHint = 'evaluate metal coordination';
        const nMetals = Number(mdSessionState?.metal_atoms ?? 0);
        if (mdSessionState && nMetals > 0) {
          loadedMetalHint = `evaluate coordination for ${nMetals} loaded metal atom${nMetals === 1 ? '' : 's'}`;
        }
        const msg = resolveMdEmptyMessage({
          report: null,
          emptyState: mdEmptyState,
          loadedHint: loadedMetalHint,
          unloadedHint: 'inspect metal coordination',
        });
        mdMetalsList.innerHTML = `<div class="kite-md-metal-empty">${escapeHtml(msg)}</div>`;
      } else if (!r.metals?.length) {
        mdMetalsList.innerHTML = '<div class="kite-md-metal-empty">No coordinated metals in solute.</div>';
      } else {
        mdMetalsList.innerHTML = r.metals
          .map((m) => {
            const donorChips = (m.donors || [])
              .slice(0, 6)
              .map((d) => {
                const match = String(d.donor_label || '').match(/([A-Za-z0-9]+):(-?\d+)/);
                const attrs = match
                  ? `data-md-res="${escapeHtml(match[1])}:${match[2]}" data-md-chain="${escapeHtml(match[1])}" data-md-resseq="${match[2]}"`
                  : '';
                return `<button type="button" class="kite-chip sm kite-md-donor-chip" ${attrs}>${escapeHtml(d.donor_label)}.${escapeHtml(d.donor_atom)} · ${Number(d.occupancy_pct).toFixed(0)}%</button>`;
              })
              .join('');
            return `<div class="kite-md-metal-item">
              <div class="kite-md-metal-head"><strong>${escapeHtml(m.metal_label)}</strong><span>Mean CN ${Number(m.mean_coord_number ?? 0).toFixed(2)}</span></div>
              <div class="kite-md-donor-row">${donorChips || '<span class="kite-muted">No donors within cutoff</span>'}</div>
            </div>`;
          })
          .join('');
        mdMetalsList.querySelectorAll('button[data-md-res]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const key = btn.getAttribute('data-md-res') || '';
            const chain = btn.getAttribute('data-md-chain') || '';
            const resSeq = Number(btn.getAttribute('data-md-resseq'));
            if (key && chain && Number.isFinite(resSeq)) {
              mdSelectedResKey = key;
              onMdFocusResidue?.({ chain, res_seq: resSeq, key });
            }
          });
        });
      }
    }
  }

  btnMdPickTopo?.addEventListener('click', async () => {
    const picked = await onMdPickFile?.('topology');
    if (picked) {
      mdPickedTopoUpload = null;
      if (mdTopoPathInput) mdTopoPathInput.value = picked;
    } else if (picked === null) {
      inputMdTopoFile?.click?.();
    }
  });

  btnMdPickTraj?.addEventListener('click', async () => {
    const picked = await onMdPickFile?.('trajectory');
    if (picked) {
      mdPickedTrajUpload = null;
      if (mdTrajPathInput) mdTrajPathInput.value = picked;
    } else if (picked === null) {
      inputMdTrajFile?.click?.();
    }
  });

  inputMdTopoFile?.addEventListener('change', async () => {
    const file = inputMdTopoFile.files?.[0];
    if (!file) return;
    const text = typeof file.text === 'function' ? await file.text() : '';
    mdPickedTopoUpload = { filename: file.name, text };
    if (mdTopoPathInput) mdTopoPathInput.value = file.name;
    inputMdTopoFile.value = '';
  });

  inputMdTrajFile?.addEventListener('change', async () => {
    const file = inputMdTrajFile.files?.[0];
    if (!file) return;
    const buf = typeof file.arrayBuffer === 'function' ? await file.arrayBuffer() : new ArrayBuffer(0);
    mdPickedTrajUpload = { filename: file.name, bytes: new Uint8Array(buf) };
    if (mdTrajPathInput) mdTrajPathInput.value = file.name;
    inputMdTrajFile.value = '';
  });

  btnMdOpen?.addEventListener('click', () => {
    const topoVal = mdTopoPathInput?.value?.trim() || '';
    const trajVal = mdTrajPathInput?.value?.trim() || '';
    const ligandRes = mdLigandResInput?.value?.trim() || null;
    const stripSolvent = Boolean(mdStripSolvent?.checked ?? true);
    const keepPocketWaters = stripSolvent && Boolean(mdKeepPocketWaters?.checked) ? 5.0 : null;
    const unwrapPbc = Boolean(mdUnwrapPbc?.checked ?? true);
    const pocketWaterField = keepPocketWaters != null ? { keep_pocket_waters_angstrom: keepPocketWaters } : {};
    if (mdPickedTopoUpload && (!topoVal || topoVal === mdPickedTopoUpload.filename)) {
      onMdUploadSession?.({
        topology_filename: mdPickedTopoUpload.filename,
        topology_text: mdPickedTopoUpload.text,
        trajectory_filename:
          mdPickedTrajUpload && (!trajVal || trajVal === mdPickedTrajUpload.filename)
            ? mdPickedTrajUpload.filename
            : null,
        trajectory_bytes:
          mdPickedTrajUpload && (!trajVal || trajVal === mdPickedTrajUpload.filename)
            ? mdPickedTrajUpload.bytes
            : null,
        strip_solvent: stripSolvent,
        ligand_res: ligandRes,
        ...pocketWaterField,
      });
    } else {
      onMdOpenSession?.({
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
    onMdPlaybackSettingsChange?.(playbackOpts);
  });

  btnMdClose?.addEventListener('click', () => {
    onMdCloseSession?.();
  });

  btnMdAnalyze?.addEventListener('click', () => {
    onMdAnalyze?.(readMdAnalyzeConfigUi());
  });

  btnMdPlay?.addEventListener('click', () => {
    onMdPlayToggle?.(!mdPlaying);
  });

  btnMdPrev?.addEventListener('click', () => {
    const total = Number(mdFrameState.totalFrames ?? mdSessionState?.frame_count ?? 0);
    if (total <= 0) return;
    const prev = mdFrameState.frameIndex > 0 ? mdFrameState.frameIndex - 1 : total - 1;
    onMdSeekFrame?.(prev);
  });

  btnMdNext?.addEventListener('click', () => {
    const total = Number(mdFrameState.totalFrames ?? mdSessionState?.frame_count ?? 0);
    if (total <= 0) return;
    const next = (Number(mdFrameState.frameIndex ?? 0) + 1) % total;
    onMdSeekFrame?.(next);
  });

  const emitSliderSeek = () => {
    const idx = Math.max(0, Math.round(Number(mdFrameSlider?.value ?? 0)));
    onMdSeekFrame?.(idx);
  };
  mdFrameSlider?.addEventListener('input', emitSliderSeek);
  mdFrameSlider?.addEventListener('change', emitSliderSeek);

  const emitPlaybackOpts = () => {
    const smoothWindow = Math.max(0, Math.min(15, Math.round(Number(mdSmoothInput?.value || 0))));
    if (mdSmoothValue) mdSmoothValue.textContent = String(smoothWindow);
    onMdPlaybackSettingsChange?.({
      fps: Number(mdFpsSelect?.value || 24),
      step: Math.max(1, Math.round(Number(mdStepSelect?.value || 1))),
      smoothWindow,
      loop: Boolean(mdLoopCheck?.checked ?? true),
      liveAlign: Boolean(mdLiveAlignCheck?.checked ?? true),
      unwrapPbc: Boolean(mdUnwrapPbc?.checked ?? true),
    });
  };
  mdSmoothInput?.addEventListener('input', emitPlaybackOpts);
  mdSmoothInput?.addEventListener('change', emitPlaybackOpts);
  mdStepSelect?.addEventListener('change', emitPlaybackOpts);
  mdFpsSelect?.addEventListener('change', emitPlaybackOpts);
  mdLoopCheck?.addEventListener('change', emitPlaybackOpts);
  mdLiveAlignCheck?.addEventListener('change', emitPlaybackOpts);
  mdAlignSelect?.addEventListener('change', () => {
    onMdPlaybackSettingsChange?.({ alignMode: mdAlignSelect.value || 'backbone' });
    evaluateMdParamsLive();
  });
  const handleMdRefChange = () => {
    const raw = mdRefFrame?.value?.trim() ?? '';
    const total = Number(mdSessionState?.frame_count ?? 0);
    if (/^\d+$/.test(raw)) {
      const refIdx = Number(raw);
      if (Number.isInteger(refIdx) && refIdx >= 0 && (total <= 0 || refIdx < total)) {
        onMdPlaybackSettingsChange?.({ referenceFrame: refIdx });
      }
    }
    evaluateMdParamsLive();
  };
  mdRefFrame?.addEventListener('change', handleMdRefChange);
  mdRefFrame?.addEventListener('input', evaluateMdParamsLive);
  for (const el of [
    mdStride,
    mdStartFrame,
    mdEndFrame,
    mdSasaSamples,
    mdHbondCutoff,
    mdMetalCutoff,
    mdClusterCutoff,
    mdFelTemp,
  ]) {
    el?.addEventListener('input', evaluateMdParamsLive);
    el?.addEventListener('change', evaluateMdParamsLive);
  }
  mdComputeSasa?.addEventListener('change', evaluateMdParamsLive);
  mdUnwrapPbc?.addEventListener('change', emitPlaybackOpts);

  function ensureMdDockHeightForTab(tab) {
    const hasSidTimeline = Boolean(mdReportState?.interaction_timeline?.residues?.length);
    const minComfort =
      tab === 'diagram2d'
        ? 410
        : (tab === 'contacts' && hasSidTimeline) ||
            ['geometry', 'pca_fel', 'clusters', 'dccm', 'dssp', 'energy', 'compare'].includes(tab)
          ? 360
          : tab === 'storyboard'
            ? 320
            : 0;
    if (minComfort > 0 && mdDockHeight < minComfort) {
      applyMdDockHeight(minComfort);
    }
  }

  mount.querySelectorAll('.kite-md-chart-tab[data-md-chart]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextTab = btn.dataset.mdChart || 'rmsd';
      mdChartTab = nextTab;
      ensureMdDockHeightForTab(nextTab);
      renderMdChartView();
      if (nextTab === 'diagram2d' && mdSessionState?.session_id) {
        onMdRequest2dOccupancy?.({ autoOnly: true });
      } else if (nextTab === 'geometry' && mdSessionState?.session_id) {
        onMdComputeGeometry?.({ autoPresetOnly: true });
      } else if (nextTab === 'energy' && mdSessionState?.session_id && mdSessionState?.ligand_atoms > 0) {
        if (!mdAdvancedPanel.getBindingEnergyReport()) {
          onMdScoreBindingEnergy?.({
            session_id: mdSessionState.session_id,
            engine: 'built_in_vina_empirical',
            sample_count: 12,
            use_cluster_medoids: false,
          });
        }
      }
    });
  });

  btnMdRmsf3d?.addEventListener('click', () => {
    if (!mdReportState?.rmsf?.length) return;
    onMdToggleRmsfHeatmap?.(!mdRmsfHeatmapActive);
  });

  btnMdExportTs?.addEventListener('click', () => onMdExportCsv?.('time_series'));
  btnMdExportRmsf?.addEventListener('click', () => onMdExportCsv?.('rmsf'));
  btnMdExportHbonds?.addEventListener('click', () => onMdExportCsv?.('hbonds'));
  btnMdExportMetals?.addEventListener('click', () => onMdExportCsv?.('metals'));
  btnMdExportSid?.addEventListener('click', () => onMdExportCsv?.('interaction_timeline'));
  btnMdExportMedoids?.addEventListener('click', () => onMdExportCsv?.('cluster_medoids_pdb'));
  btnMdExportPca?.addEventListener('click', () => onMdExportCsv?.('pca'));
  btnMdExportDssp?.addEventListener('click', () => onMdExportCsv?.('dssp'));
  btnMdExportChartSvg?.addEventListener('click', async () => {
    if (!mdReportState || mdReportStale || mdFieldErrors.size > 0) return;
    const svgText = buildMdChartSvgString(mdChartTab);
    const base = (mdSessionState?.title || mdSessionState?.session_id || 'md_trajectory')
      .replace(/[^A-Za-z0-9_-]+/g, '_');
    const filename = `${base}_${mdChartTab}.svg`;
    await onDownloadArtifact?.({
      filename,
      mimeType: 'image/svg+xml;charset=utf-8',
      bytes: new TextEncoder().encode(svgText),
      filterName: 'SVG Vector Image',
      extensions: ['svg'],
    });
  });
  const composePubFigure = () =>
    buildMdPublicationFigureSvg({
      session: mdSessionState,
      report: mdReportState,
      energyReport: mdAdvancedPanel.getBindingEnergyReport(),
      diagram2dSvg: mdGeometryAnd2dPanel.get2dOccupancySvg(),
    });
  const mdPubStudioModal = bindMdPubStudioModal({
    mount,
    getMdSnapshot: () => ({
      session: mdSessionState,
      report: mdReportState,
      energyReport: mdAdvancedPanel.getBindingEnergyReport(),
      thermoReport: mdAdvancedPanel.getThermodynamicsReport?.() || null,
      comparisonReport: mdAdvancedPanel.getComparisonReport(),
      pinnedRuns: mdAdvancedPanel.getPinnedRuns?.() || [],
      diagram2dSvg: mdGeometryAnd2dPanel.get2dOccupancySvg(),
    }),
    onSaveExportFile: (payload) => {
      if (typeof onDownloadArtifact === 'function') {
        return onDownloadArtifact({
          ...payload,
          mimeType: payload.mimeType || payload.mime,
        });
      }
      if (typeof onSaveExportFile === 'function') {
        return onSaveExportFile({
          ...payload,
          mime: payload.mime || payload.mimeType,
        });
      }
      return undefined;
    },
  });
  btnMdPubStudio?.addEventListener('click', () => {
    if (!mdReportState || mdReportStale || mdFieldErrors.size > 0) return;
    mdPubStudioModal.open({ view: 'figure' });
  });
  btnMdExportPubSvg?.addEventListener('click', async () => {
    if (!mdReportState || mdReportStale || mdFieldErrors.size > 0) return;
    const base = (mdSessionState?.title || mdSessionState?.session_id || 'md_trajectory')
      .replace(/[^A-Za-z0-9_-]+/g, '_')
      .slice(0, 32);
    await onDownloadArtifact?.({
      filename: `${base}_pub_figure.svg`,
      mimeType: 'image/svg+xml;charset=utf-8',
      bytes: new TextEncoder().encode(composePubFigure()),
      filterName: 'Publication SVG Figure',
      extensions: ['svg'],
    });
  });
  btnMdExportPubPng?.addEventListener('click', async () => {
    if (!mdReportState || mdReportStale || mdFieldErrors.size > 0) return;
    const base = (mdSessionState?.title || mdSessionState?.session_id || 'md_trajectory')
      .replace(/[^A-Za-z0-9_-]+/g, '_')
      .slice(0, 32);
    const rawBytes = await svgMarkupToPngBytes(composePubFigure(), 2);
    let bytes = rawBytes;
    try {
      bytes = injectFigurePngDpi(rawBytes, 300);
    } catch {
      bytes = rawBytes;
    }
    await onDownloadArtifact?.({
      filename: `${base}_pub_figure_300dpi.png`,
      mimeType: 'image/png',
      bytes,
      filterName: 'PNG Image (300 DPI)',
      extensions: ['png'],
    });
  });
  btnMdExportPubHtml?.addEventListener('click', async () => {
    if (!mdReportState || mdReportStale || mdFieldErrors.size > 0) return;
    const base = (mdSessionState?.title || mdSessionState?.session_id || 'md_trajectory')
      .replace(/[^A-Za-z0-9_-]+/g, '_')
      .slice(0, 32);
    const html = buildMdPublicationReportHtml({
      session: mdSessionState,
      report: mdReportState,
      energyReport: mdAdvancedPanel.getBindingEnergyReport(),
      diagram2dSvg: mdGeometryAnd2dPanel.get2dOccupancySvg(),
      comparisonReport: mdAdvancedPanel.getComparisonReport(),
    });
    await onDownloadArtifact?.({
      filename: `${base}_md_report.html`,
      mimeType: 'text/html; charset=utf-8',
      bytes: new TextEncoder().encode(html),
      filterName: 'HTML Publication Report',
      extensions: ['html'],
    });
  });
  btnMdSendStudio?.addEventListener('click', () => onMdSnapshotToStudio?.(Number(mdFrameState.frameIndex ?? 0)));
  btnMdOpenAnalyze?.addEventListener('click', () => onMdSnapshotToAnalyze?.(Number(mdFrameState.frameIndex ?? 0)));
  btnMdSendEnsemble?.addEventListener('click', () => onMdSendEnsembleToMatrix?.());

  let activeMdDockDrag = false;
  const beginMdDockResize = (e) => {
    if (activeMdDockDrag) return;
    if (e?.button !== undefined && e.button !== 0) return;
    activeMdDockDrag = true;
    e?.preventDefault?.();
    const startY = Number(e?.clientY) || 0;
    const rectH = Number(mdWorkbenchDock?.getBoundingClientRect?.()?.height);
    const startHeight = Number.isFinite(rectH) && rectH > 0 ? rectH : mdDockHeight;
    mdWorkbenchDock?.classList?.add('is-resizing');
    const moveEvtName = e?.type === 'mousedown' ? 'mousemove' : 'pointermove';
    const upEvtName = e?.type === 'mousedown' ? 'mouseup' : 'pointerup';
    const targetWin =
      typeof window !== 'undefined' && typeof window.addEventListener === 'function'
        ? window
        : mount;
    const onMove = (moveEvt) => {
      const clientY = Number(moveEvt?.clientY);
      if (!Number.isFinite(clientY)) return;
      applyMdDockHeight(startHeight + (startY - clientY));
    };
    const finish = () => {
      if (!activeMdDockDrag) return;
      activeMdDockDrag = false;
      mdWorkbenchDock?.classList?.remove('is-resizing');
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
  mdDockResizer?.addEventListener('pointerdown', beginMdDockResize);
  mdDockResizer?.addEventListener('mousedown', beginMdDockResize);
  mdDockResizer?.addEventListener('dblclick', () => {
    const expandedTarget = getMdDockMaxHeight();
    if (mdDockHeight < expandedTarget - 32) {
      applyMdDockHeight(expandedTarget);
    } else {
      applyMdDockHeight(DEFAULT_MD_DOCK_HEIGHT);
    }
  });
  mdDockResizer?.addEventListener('keydown', (e) => {
    if (e?.key === 'ArrowUp') {
      e.preventDefault?.();
      applyMdDockHeight(mdDockHeight + 32);
    } else if (e?.key === 'ArrowDown') {
      e.preventDefault?.();
      applyMdDockHeight(mdDockHeight - 32);
    }
  });

  renderMdSessionInfo();
  renderMdFrameReadout();
  renderMdReportDetails();
  renderMdChartView();
  syncMdControlsState();

  function resetAllAnalysisPanels({ scope = 'complex' } = {}) {
    if (scope === 'complex') {
      pocketHunterCtrl?.reset?.();
      mutationLabCtrl?.reset?.({ clearResidues: true });
      medchemLabCtrl?.reset?.();
      pharmacophoreCtrl?.reset?.();
      densityStudioCtrl?.reset?.();
      hydrositeCtrl?.reset?.();
      trustShieldCtrl?.reset?.();
      poseComparisonPanel?.setReport?.(null);
      poseComparisonPanel?.setBusy?.(false);
    } else if (scope === 'ligand') {
      mutationLabCtrl?.reset?.({ clearResidues: false });
      medchemLabCtrl?.reset?.();
      pharmacophoreCtrl?.reset?.();
      densityStudioCtrl?.reset?.();
      hydrositeCtrl?.reset?.();
      trustShieldCtrl?.reset?.();
    } else if (scope === 'pose') {
      mutationLabCtrl?.reset?.({ clearResidues: false });
      medchemLabCtrl?.reset?.();
      pharmacophoreCtrl?.reset?.();
      densityStudioCtrl?.reset?.();
      hydrositeCtrl?.reset?.({ reason: 'pose_changed' });
      trustShieldCtrl?.reset?.();
    } else if (scope === 'md') {
      hydrositeCtrl?.reset?.({ reason: 'md_changed' });
    }
  }

  // Complex selector
  complexSelect.addEventListener('change', () => {
    if (complexSelect.value) {
      resetAllAnalysisPanels({ scope: 'complex' });
      onComplexChange?.(complexSelect.value);
    }
  });

  // Grid Box actions
  btnGridBoxToggle.addEventListener('click', () => {
    gridBoxState.visible = !gridBoxState.visible;
    btnGridBoxToggle.textContent = gridBoxState.visible ? 'Box: Visible' : 'Box: Hidden';
    btnGridBoxToggle.classList.toggle('active', gridBoxState.visible);
    onGridBoxChange?.({
      ...gridBoxState,
      center: [...gridBoxState.center],
      size: [...gridBoxState.size],
    });
  });

  btnAutoBox.addEventListener('click', () => {
    const pad = Math.max(0, Math.min(40, parseFloat(paddingInput.value) || 4.0));
    onAutoGridBox?.(pad);
  });

  btnBlindBox?.addEventListener('click', () => {
    const pad = Math.max(0, Math.min(40, parseFloat(paddingInput.value) || 4.0));
    onBlindGridBox?.(pad);
  });

  btnExportBoxJson?.addEventListener('click', () => {
    const content = `${JSON.stringify(
      {
        center_A: gridBoxState.center.map((v) => Number(v.toFixed(3))),
        size_A: gridBoxState.size.map((v) => Number(v.toFixed(3))),
      },
      null,
      2
    )}\n`;
    onExportPocketFile?.({
      format: 'box_json',
      filename: 'box.json',
      mimeType: 'application/json',
      content,
    });
    if (!onExportPocketFile) triggerTextDownload('box.json', 'application/json', content);
  });

  btnExportConfigTxt?.addEventListener('click', () => {
    const [cx, cy, cz] = gridBoxState.center.map((v) => Number(v).toFixed(3));
    const [sx, sy, sz] = gridBoxState.size.map((v) => Number(v).toFixed(3));
    const content = [
      `center_x = ${cx}`,
      `center_y = ${cy}`,
      `center_z = ${cz}`,
      `size_x = ${sx}`,
      `size_y = ${sy}`,
      `size_z = ${sz}`,
      '',
    ].join('\n');
    onExportPocketFile?.({
      format: 'config_txt',
      filename: 'config.txt',
      mimeType: 'text/plain',
      content,
    });
    if (!onExportPocketFile) triggerTextDownload('config.txt', 'text/plain', content);
  });

  // Prep Settings change wiring
  [
    prepWaterMode,
    prepCofactorMode,
    prepMetalMode,
    prepProtonationMode,
    prepFlexMode,
    prepFlexResidues,
    prepLigStripH,
    prepLigCharges,
    prepLigTorsion,
    prepLigCoordMode,
    prepLigAllowLossyStereoH,
  ]
    .filter(Boolean)
    .forEach((el) => {
      el.addEventListener('change', () => {
        syncFlexResiduesState();
        notifyDockingSettingsChanged('preparation settings changed');
        onPrepConfigChange?.(readPrepConfig());
      });
    });

  // Discovered binary selector & explicit paths
  dockDiscoveredBinSelect?.addEventListener('change', () => {
    syncDockProfileAndPipeline();
    notifyDockingSettingsChanged('docking binary changed');
  });

  dockKiteBinInput?.addEventListener('change', () => {
    onBinaryPathChange?.('kite', readOptionalText(dockKiteBinInput));
    syncDockProfileAndPipeline();
    notifyDockingSettingsChanged('KITE binary path changed');
  });

  dockVinaBinInput?.addEventListener('change', () => {
    onBinaryPathChange?.('vina', readOptionalText(dockVinaBinInput));
    syncDockProfileAndPipeline();
    notifyDockingSettingsChanged('Vina binary path changed');
  });

  btnBrowseKiteBin?.addEventListener('click', async () => {
    const picked = await onPickBinaryFile?.('kite');
    if (typeof picked === 'string' && picked.trim().length > 0 && dockKiteBinInput) {
      dockKiteBinInput.value = picked.trim();
      onBinaryPathChange?.('kite', picked.trim());
      syncDockProfileAndPipeline();
      notifyDockingSettingsChanged('KITE binary path changed');
    }
  });

  btnBrowseVinaBin?.addEventListener('click', async () => {
    const picked = await onPickBinaryFile?.('vina');
    if (typeof picked === 'string' && picked.trim().length > 0 && dockVinaBinInput) {
      dockVinaBinInput.value = picked.trim();
      onBinaryPathChange?.('vina', picked.trim());
      syncDockProfileAndPipeline();
      notifyDockingSettingsChanged('Vina binary path changed');
    }
  });

  dockLigandSelect?.addEventListener('change', () => {
    const val = String(dockLigandSelect.value || '').trim();
    dockTargetLigandId = val.length > 0 ? val : null;
    syncRunDockingButtonLabel();
    refreshLigandAuditTargetNote();
    notifyDockingSettingsChanged('target ligand changed');
  });

  mount.querySelectorAll('[data-dock-pipeline]').forEach((btn) => {
    btn.addEventListener('click', () => {
      dockUserTouchedPipeline = true;
      dockPipeline = btn.dataset.dockPipeline || 'dock';
      if (errorBanner) errorBanner.style.display = 'none';
      syncDockProfileAndPipeline();
      notifyDockingSettingsChanged(`engine pipeline changed to ${dockPipeline}`);
    });
  });

  dockPipelineSelect?.addEventListener('change', () => {
    dockUserTouchedPipeline = true;
    dockPipeline = dockPipelineSelect.value || 'dock';
    if (errorBanner) errorBanner.style.display = 'none';
    syncDockProfileAndPipeline();
    notifyDockingSettingsChanged(`engine pipeline changed to ${dockPipeline}`);
  });

  dockVinaScoringSelect?.addEventListener('change', () => {
    syncDockProfileAndPipeline();
    notifyDockingSettingsChanged('Vina scoring function changed');
  });

  dockExhaustivenessInput?.addEventListener('input', () => {
    syncDockProfileAndPipeline();
    notifyDockingSettingsChanged('exhaustiveness changed');
  });

  dockExhaustivenessInput?.addEventListener('change', () => {
    syncDockProfileAndPipeline();
    notifyDockingSettingsChanged('exhaustiveness changed');
  });

  dockAdgpuDevnumSelect?.addEventListener('change', () => {
    syncDockProfileAndPipeline();
    notifyDockingSettingsChanged('AutoDock-GPU device changed');
  });
  dockAdgpuNrunInput?.addEventListener('change', () => {
    syncDockProfileAndPipeline();
    notifyDockingSettingsChanged('AutoDock-GPU nrun changed');
  });
  btnBrowseAutogridBin?.addEventListener('click', async () => {
    if (!onPickBinaryFile || !dockAutogridBinInput) return;
    const picked = await onPickBinaryFile('autogrid4');
    if (picked) {
      dockAutogridBinInput.value = picked;
      notifyDockingSettingsChanged('AutoGrid4 binary path changed');
    }
  });

  dockSeedInput?.addEventListener('input', () => {
    notifyDockingSettingsChanged('docking seed changed');
  });
  dockSeedInput?.addEventListener('change', () => {
    notifyDockingSettingsChanged('docking seed changed');
  });

  dockAllPosesChk?.addEventListener('change', () => {
    dockExportAllPoses = Boolean(dockAllPosesChk.checked);
    syncDockProfileAndPipeline();
    notifyDockingSettingsChanged('export-all-poses changed');
  });

  dockUseCalibrationChk?.addEventListener('change', () => {
    syncDockProfileAndPipeline();
    notifyDockingSettingsChanged('calibration setting changed');
  });

  dockThreadsSelect?.addEventListener('change', () => {
    syncScorerChips();
    syncBatchEngineSummary();
    campaignWizard?.onEngineChanged?.();
    notifyDockingSettingsChanged('threads changed');
  });
  dockDeviceSelect?.addEventListener('change', () => {
    syncScorerChips();
    syncBatchEngineSummary();
    campaignWizard?.onEngineChanged?.();
    notifyDockingSettingsChanged('compute device changed');
  });
  dockResourcesSelect?.addEventListener('change', () => {
    syncScorerChips();
    syncBatchEngineSummary();
    campaignWizard?.onEngineChanged?.();
    notifyDockingSettingsChanged('resources limit changed');
  });
  dockModesInput?.addEventListener('input', () => {
    syncScorerChips();
    syncBatchEngineSummary();
    campaignWizard?.onEngineChanged?.();
    notifyDockingSettingsChanged('num_modes changed');
  });
  dockModesInput?.addEventListener('change', () => {
    syncScorerChips();
    syncBatchEngineSummary();
    campaignWizard?.onEngineChanged?.();
    notifyDockingSettingsChanged('num_modes changed');
  });
  batchJobsSelect?.addEventListener('change', () => {
    syncScorerChips();
    syncBatchEngineSummary();
    campaignWizard?.onEngineChanged?.();
    notifyDockingSettingsChanged('batch jobs changed');
  });
  mount.querySelector('#dock-affinity-enabled')?.addEventListener('change', () => {
    syncScorerChips();
    syncBatchEngineSummary();
    campaignWizard?.onEngineChanged?.();
    notifyDockingSettingsChanged('affinity scoring toggled');
  });
  mount.querySelector('#dock-affinity-mode')?.addEventListener('change', () => {
    syncScorerChips();
    syncBatchEngineSummary();
    campaignWizard?.onEngineChanged?.();
    notifyDockingSettingsChanged('affinity mode changed');
  });

  btnDockModeSingle?.addEventListener('click', () => applyDockWorkflowMode('single'));
  btnDockModeBatch?.addEventListener('click', () => applyDockWorkflowMode('batch'));
  dockAdvancedDetails?.addEventListener('toggle', () => {
    if (dockWorkflowMode !== 'batch' && dockBatchTuningWrap) {
      dockBatchTuningWrap.style.display = dockAdvancedDetails.open ? '' : 'none';
    }
  });

  // Docking profile preset chips
  mount.querySelectorAll('[data-dock-profile]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.disabled) return;
      const p = btn.dataset.dockProfile;
      if (!PROFILE_ENGINE_PRESETS[p]) return;
      dockProfile = p;
      dockSearch = { ...PROFILE_ENGINE_PRESETS[p] };
      affinityPanel.onProfileSelected(p);
      syncDockProfileAndPipeline();
      notifyDockingSettingsChanged(`docking profile changed to ${p}`);
    });
  });

  // Search component chips -> independent per-component toggle (click) & solo (dblclick or Shift/Alt+click)
  function applyCustomSearchSelection(nextSearch, reason) {
    if (searchConfigToEngineNames(nextSearch).length === 0) {
      return false;
    }
    dockSearch = { ...nextSearch };
    const matchedPreset = matchPresetForSearchConfig(dockSearch);
    dockProfile = matchedPreset || KiteProfile.Custom;
    if (matchedPreset) {
      affinityPanel.onProfileSelected(matchedPreset);
    }
    syncDockProfileAndPipeline();
    notifyDockingSettingsChanged(reason);
    return true;
  }

  mount.querySelectorAll('[data-dock-comp]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      if (btn.disabled || dockPipeline !== 'dock') return;
      const comp = String(btn.dataset.dockComp || '').toLowerCase();
      const searchKey = DOCK_COMP_TO_SEARCH_KEY[comp];
      if (!searchKey) return;
      const soloRequested = Boolean(e?.shiftKey || e?.altKey);
      const nextSearch = soloRequested
        ? {
            kite3_grid_lbfgs: false,
            qvina_mc_bfgs: false,
            gnina_physics_search: false,
            kite_ga_chemplp: false,
            kite2_diffusion: false,
            [searchKey]: true,
          }
        : {
            ...dockSearch,
            [searchKey]: !dockSearch[searchKey],
          };
      applyCustomSearchSelection(
        nextSearch,
        soloRequested
          ? `solo search component ${comp}`
          : `toggled search component ${comp} ${nextSearch[searchKey] ? 'on' : 'off'}`
      );
    });
    btn.addEventListener('dblclick', () => {
      if (btn.disabled || dockPipeline !== 'dock') return;
      const comp = String(btn.dataset.dockComp || '').toLowerCase();
      const searchKey = DOCK_COMP_TO_SEARCH_KEY[comp];
      if (!searchKey) return;
      const soloSearch = {
        kite3_grid_lbfgs: false,
        qvina_mc_bfgs: false,
        gnina_physics_search: false,
        kite_ga_chemplp: false,
        kite2_diffusion: false,
        [searchKey]: true,
      };
      applyCustomSearchSelection(soloSearch, `solo search component ${comp}`);
    });
  });

  // Pose Scorer & Boltz-2 GPU Affinity quick chips
  mount.querySelectorAll('[data-dock-scorer]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const kind = btn.dataset.dockScorer;
      if (kind === 'base') {
        if ((dockPipeline === 'vina' || dockPipeline === 'smina') && dockVinaScoringSelect) {
          dockVinaScoringSelect.value = 'vina_empirical';
        } else {
          affinityPanel.setAffinityEnabledAndMode({ enabled: false, openDetails: false });
        }
        syncDockProfileAndPipeline();
        notifyDockingSettingsChanged('pose scorer changed');
      } else if (kind === 'vinardo') {
        if ((dockPipeline === 'vina' || dockPipeline === 'smina') && dockVinaScoringSelect) {
          dockVinaScoringSelect.value = 'vinardo';
        }
        syncDockProfileAndPipeline();
        notifyDockingSettingsChanged('pose scorer changed');
      } else if (kind === 'boltz2_hybrid' || kind === 'boltz2_standard') {
        const wantMode = kind === 'boltz2_standard' ? 'standard' : 'hybrid';
        const cur = affinityPanel.getAffinityConfig();
        const togglingOff = Boolean(cur?.enabled) && cur?.mode === wantMode;
        affinityPanel.setAffinityEnabledAndMode({
          enabled: !togglingOff,
          mode: wantMode,
          openDetails: !togglingOff,
        });
        syncDockProfileAndPipeline();
        notifyDockingSettingsChanged('Boltz-2 affinity scorer changed');
      }
    });
  });

  // Inline prepared PDBQT/SDF override upload pickers
  const wirePreparedPicker = (btnId, clrId, inputId, badgeId, stateKey, fallbackBadge) => {
    const pickBtn = mount.querySelector(btnId);
    const clrBtn = mount.querySelector(clrId);
    const fileIn = mount.querySelector(inputId);
    pickBtn?.addEventListener('click', () => fileIn?.click());
    clrBtn?.addEventListener('click', () => {
      preparedInputsState[stateKey] = null;
      applyPreparedBadge(badgeId, null, fallbackBadge);
      notifyDockingSettingsChanged(`prepared input ${stateKey} cleared`);
    });
    fileIn?.addEventListener('change', async () => {
      const f = fileIn.files?.[0];
      if (f) {
        const payload = await readBrowserFile(f);
        if (payload) {
          preparedInputsState[stateKey] = payload;
          applyPreparedBadge(badgeId, payload, fallbackBadge);
          notifyDockingSettingsChanged(`prepared input ${stateKey} updated`);
        }
      }
      fileIn.value = '';
    });
  };
  wirePreparedPicker('#btn-pi-vina-rec', '#btn-pi-vina-rec-clear', '#pi-vina-rec-input', '#pi-vina-rec-badge', 'vina_receptor_pdbqt', 'Auto');
  wirePreparedPicker('#btn-pi-vina-lig', '#btn-pi-vina-lig-clear', '#pi-vina-lig-input', '#pi-vina-lig-badge', 'vina_ligand_pdbqt', 'Auto');
  wirePreparedPicker('#btn-pi-ga-rec', '#btn-pi-ga-rec-clear', '#pi-ga-rec-input', '#pi-ga-rec-badge', 'ga_receptor_pdbqt', 'Auto');
  wirePreparedPicker('#btn-pi-gnina-ref', '#btn-pi-gnina-ref-clear', '#pi-gnina-ref-input', '#pi-gnina-ref-badge', 'gnina_reference_sdf', 'None');
  wirePreparedPicker('#btn-pi-ga-ref', '#btn-pi-ga-ref-clear', '#pi-ga-ref-input', '#pi-ga-ref-badge', 'ga_reference_sdf', 'None');

  // CLI utility buttons (Doctor, Calibrate Host, Citations, Licenses)
  const buildUtilityReqBase = () => {
    const cfg = readDockingConfig();
    return {
      kite_bin_path: cfg.execution.kite_bin_path,
      compute_device: cfg.runtime.compute_device,
      resources_pct: cfg.runtime.resources_pct,
      ort_dylib_path: cfg.runtime.ort_dylib_path,
      cuda_visible_devices: cfg.runtime.cuda_visible_devices,
      cnn_model_dir: cfg.runtime.cnn_model_dir,
      mmff94_data_path: cfg.runtime.mmff94_data_path,
    };
  };

  btnApexDoctor?.addEventListener('click', () => {
    const base = buildUtilityReqBase();
    onApexDoctor?.({
      kite_bin_path: base.kite_bin_path,
      compute_device: base.compute_device,
      resources_pct: base.resources_pct,
      ort_dylib_path: base.ort_dylib_path,
      cuda_visible_devices: base.cuda_visible_devices,
      cnn_model_dir: base.cnn_model_dir,
    });
  });

  btnApexCalibrate?.addEventListener('click', () => {
    const cfg = readDockingConfig();
    const base = buildUtilityReqBase();
    onApexCalibrate?.({
      complex_id: complexSelect.value,
      ligand_id: cfg.ligand_id,
      grid_box: {
        center: [...gridBoxState.center],
        size: [...gridBoxState.size],
        padding_angstrom: gridBoxState.padding_angstrom,
      },
      profile: cfg.profile,
      prep: cfg.prep,
      prepared_inputs: cfg.prepared_inputs,
      kite_bin_path: base.kite_bin_path,
      compute_device: base.compute_device,
      output_path: cfg.runtime.calibration_file,
      ort_dylib_path: base.ort_dylib_path,
      cuda_visible_devices: base.cuda_visible_devices,
      cnn_model_dir: base.cnn_model_dir,
      mmff94_data_path: base.mmff94_data_path,
      timeout_secs: cfg.execution.timeout_secs,
    });
  });

  btnApexCite?.addEventListener('click', () => {
    const cfg = readDockingConfig();
    onApexCite?.({
      mode: cfg.pipeline === 'dock' ? cfg.profile : null,
      kite_bin_path: cfg.execution.kite_bin_path,
    });
  });

  btnApexLicenses?.addEventListener('click', () => {
    const cfg = readDockingConfig();
    onApexLicenses?.({
      full: false,
      kite_bin_path: cfg.execution.kite_bin_path,
    });
  });

  // 3-CNN Rescoring & Voxel Diagnostics controls
  btnDiagPosesSdf?.addEventListener('click', () => diagPosesSdfInput?.click());
  btnDiagPosesClear?.addEventListener('click', () => {
    diagPosesSdfPayload = null;
    applyPreparedBadge('#diag-poses-sdf-badge', null, 'Current');
  });
  diagPosesSdfInput?.addEventListener('change', async () => {
    const f = diagPosesSdfInput.files?.[0];
    if (f) {
      const payload = await readBrowserFile(f);
      if (payload) {
        diagPosesSdfPayload = payload;
        applyPreparedBadge('#diag-poses-sdf-badge', payload, 'Current');
      }
    }
    diagPosesSdfInput.value = '';
  });

  btnDiagRecPdbqt?.addEventListener('click', () => diagRecPdbqtInput?.click());
  btnDiagRecClear?.addEventListener('click', () => {
    diagRecPdbqtPayload = null;
    applyPreparedBadge('#diag-rec-pdbqt-badge', null, 'PDB');
  });
  diagRecPdbqtInput?.addEventListener('change', async () => {
    const f = diagRecPdbqtInput.files?.[0];
    if (f) {
      const payload = await readBrowserFile(f);
      if (payload) {
        diagRecPdbqtPayload = payload;
        applyPreparedBadge('#diag-rec-pdbqt-badge', payload, 'PDB');
      }
    }
    diagRecPdbqtInput.value = '';
  });

  const buildDiagScorePayload = (mode) => {
    const cfg = readDockingConfig();
    const fallbackSdf =
      !diagPosesSdfPayload && lastDockingResult?.artifacts?.poses_sdf
        ? { filename: 'poses.sdf', content: lastDockingResult.artifacts.poses_sdf }
        : null;
    return {
      complex_id: complexSelect.value,
      mode,
      ligand_id: cfg.ligand_id,
      poses_sdf: diagPosesSdfPayload || fallbackSdf,
      receptor_pdbqt: diagRecPdbqtPayload,
      prep: cfg.prep,
      runtime: cfg.runtime,
      kite_bin_path: cfg.execution.kite_bin_path,
    };
  };

  btnApexScore?.addEventListener('click', () => {
    onApexScore?.(buildDiagScorePayload('score'));
  });
  btnApexScoreRef?.addEventListener('click', () => {
    onApexScore?.(buildDiagScorePayload('score_reference'));
  });
  btnApexTypeRaw?.addEventListener('click', () => {
    const payload = buildDiagScorePayload('score');
    onApexTypeRaw?.({
      complex_id: payload.complex_id,
      ligand_id: payload.ligand_id,
      poses_sdf: payload.poses_sdf,
      receptor_pdbqt: payload.receptor_pdbqt,
      prep: payload.prep,
      runtime: payload.runtime,
      kite_bin_path: payload.kite_bin_path,
    });
  });

  btnApexVerifyScores?.addEventListener('click', () => {
    const cfg = readDockingConfig();
    const tol = parseFloat(diagScoreTolInput?.value || '0.0001');
    const actualText = String(diagActualJsonInput?.value || '').trim() || lastApexScoreRawJson;
    onApexVerifyScores?.({
      expected_json: String(diagExpectedJsonInput?.value || ''),
      actual_json: actualText,
      max_score_diff: Number.isFinite(tol) ? tol : 1e-4,
      max_affinity_diff: Number.isFinite(tol) ? tol : 1e-4,
      kite_bin_path: cfg.execution.kite_bin_path,
    });
  });

  function interceptUninstalledSelectedEngine() {
    if (isWebEdition) return false;
    const engineId = pipelineToEngineId(dockPipeline);
    const entry = findCatalogEntryById(engineId);
    if (!entry) return false;

    const readyOrUpdate =
      isEngineReadyState(entry.state) ||
      entry.state === EngineInstallState.UpdateAvailable;
    if (readyOrUpdate) {
      const modelNeeds = getEngineModelSetupNeeds(entry, dockPipeline);
      if (!modelNeeds.needsSetup) {
        return false;
      }
      if (errorBanner) errorBanner.style.display = 'none';
      if (modelNeeds.needsCnn) {
        handleLinkKiteModels();
      } else if (modelNeeds.needsMmff94) {
        handlePrepareKiteMmff94();
      }
      return true;
    }

    if (errorBanner) errorBanner.style.display = 'none';
    if (entry.can_install) {
      handleInstallEngine(engineId, { use_wsl2: Boolean(entry.requires_wsl2) });
    } else {
      focusInlineEngineInstallerCard();
    }
    return true;
  }

  function triggerSingleOrBatchDocking() {
    if (interceptUninstalledSelectedEngine()) {
      return;
    }
    const selectedIds = getSelectedLibraryIds();
    if (
      dockTargetLigandId === TARGET_SELECTED_LIBRARY_BATCH ||
      (!dockTargetLigandId && !activeReceptorHasCrystalLigand && selectedIds.length > 1)
    ) {
      onRunBatchDocking?.();
      return;
    }
    const cfg = readDockingConfig();
    const resolvedLigandId =
      cfg.ligand_id ||
      (!activeReceptorHasCrystalLigand && ligandLibraryItems.length > 0
        ? selectedIds[0] || ligandLibraryItems[0].ligand_id
        : null);
    onRunDocking?.({
      complex_id: complexSelect.value,
      grid_box: {
        center: [...gridBoxState.center],
        size: [...gridBoxState.size],
        padding_angstrom: gridBoxState.padding_angstrom,
      },
      ...cfg,
      ligand_id: resolvedLigandId,
      gridBox: {
        center: [...gridBoxState.center],
        size: [...gridBoxState.size],
        padding_angstrom: gridBoxState.padding_angstrom,
      },
      numModes: cfg.num_modes,
    });
  }

  // Run Docking (or 1-click Install / Setup when the selected engine is not yet installed)
  const btnCancelDocking = mount.querySelector('#btn-cancel-docking');
  btnRunDocking.addEventListener('click', () => {
    triggerSingleOrBatchDocking();
  });
  btnCancelDocking?.addEventListener('click', () => {
    btnCancelDocking.disabled = true;
    btnCancelDocking.textContent = 'Cancelling…';
    Promise.resolve(onCancelDocking?.()).catch(() => {});
  });

  // Representation toggles
  mount.querySelectorAll('[data-rep]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.rep;
      const nextVal = !repState[key];
      const patch = { [key]: nextVal };
      if (key === 'pocketSticks') patch.pocket = nextVal;
      if (key === 'crystalLigand') crystalOverlayVisible = nextVal;
      sceneAppearanceState = mergeRepresentationsIntoAppearance(sceneAppearanceState, patch);
      repState = extractRepresentationsFromAppearance(sceneAppearanceState);
      syncAppearanceControls();
      onRepresentationChange?.({ ...repState });
    });
  });

  mount.querySelectorAll('[data-analyze-target]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.analyzeTarget === 'crystal' ? 'crystal' : 'pose';
      analyzeLigandTarget = target;
      syncRedockingDisplay();
      onSelectAnalyzeLigandTarget?.(target);
    });
  });

  // View shortcuts (Pocket Focus / Full Complex / Surface + Pocket)
  mount.querySelectorAll('[data-view-shortcut]').forEach((btn) => {
    btn.addEventListener('click', () => {
      onViewShortcut?.(btn.dataset.viewShortcut);
    });
  });

  function syncResidueLabelControls() {
    mount.querySelectorAll('[data-rlabel-scope]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.rlabelScope === residueLabelConfig.scope);
    });
    mount.querySelectorAll('[data-studio-rlabel-scope]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.studioRlabelScope === residueLabelConfig.scope);
    });
    resLabelFormat.value = residueLabelConfig.format;
    resLabelStyle.value = residueLabelConfig.style;
    resLabelSize.value = String(residueLabelConfig.fontSize);
    resLabelCustomTemplate.value = residueLabelConfig.customTemplate;
    resLabelCustomWrap.style.display = residueLabelConfig.format === 'custom' ? 'block' : 'none';
    resLabelStudioSync.checked = Boolean(residueLabelConfig.showInStudio);
    if (studioRlabelStyle) studioRlabelStyle.value = residueLabelConfig.style;
    if (studioRlabelSize) studioRlabelSize.value = String(residueLabelConfig.fontSize);
    const customOffsetCount = Object.keys(residueLabelConfig.labelOffsets || {}).length;
    if (btnStudioResetLabelOffsets) {
      btnStudioResetLabelOffsets.disabled = customOffsetCount === 0;
      btnStudioResetLabelOffsets.textContent =
        customOffsetCount > 0 ? `Reset Drag (${customOffsetCount})` : 'Reset Drag';
    }
    if (studioAnnotSummary) {
      const measCount = measurementsList.length;
      const lblPart = residueLabelConfig.scope === 'off' ? '0 labels' : `${residueLabelCount} labels`;
      studioAnnotSummary.textContent = measCount > 0 ? `${lblPart} · ${measCount} meas` : lblPart;
      studioAnnotSummary.className = `kite-badge ${
        (residueLabelConfig.scope !== 'off' && residueLabelCount > 0) || measCount > 0 ? 'ok' : ''
      }`;
    }
    if (studioAnnotationsQuick) {
      studioAnnotationsQuick.style.display = studioIncludeLabels?.checked ? '' : 'none';
    }
    if (residueLabelConfig.scope === 'off') {
      resLabelsBadge.textContent = 'Off';
      resLabelsBadge.className = 'kite-badge';
    } else {
      resLabelsBadge.textContent = `${residueLabelCount} labels`;
      resLabelsBadge.className = `kite-badge ${residueLabelCount > 0 ? 'ok' : 'accent'}`;
    }
  }

  function emitResidueLabelChange() {
    residueLabelConfig = normalizeResidueLabelConfig(residueLabelConfig);
    syncResidueLabelControls();
    renderInteractionsTable();
    renderDiagram2dViews();
    onResidueLabelConfigChange?.({
      ...residueLabelConfig,
      pinnedKeys: [...residueLabelConfig.pinnedKeys],
      labelOffsets: { ...(residueLabelConfig.labelOffsets || {}) },
    });
  }

  mount.querySelectorAll('[data-rlabel-scope]').forEach((btn) => {
    btn.addEventListener('click', () => {
      residueLabelConfig.scope = btn.dataset.rlabelScope || 'off';
      emitResidueLabelChange();
    });
  });
  mount.querySelectorAll('[data-studio-rlabel-scope]').forEach((btn) => {
    btn.addEventListener('click', () => {
      residueLabelConfig.scope = btn.dataset.studioRlabelScope || 'off';
      if (residueLabelConfig.scope !== 'off') {
        residueLabelConfig.showInStudio = true;
      }
      emitResidueLabelChange();
    });
  });
  studioRlabelStyle?.addEventListener('change', () => {
    residueLabelConfig.style = studioRlabelStyle.value;
    emitResidueLabelChange();
  });
  studioRlabelSize?.addEventListener('change', () => {
    residueLabelConfig.fontSize = Number(studioRlabelSize.value) || 12;
    emitResidueLabelChange();
  });
  btnStudioResetLabelOffsets?.addEventListener('click', () => {
    residueLabelConfig.labelOffsets = {};
    emitResidueLabelChange();
  });
  resLabelFormat.addEventListener('change', () => {
    residueLabelConfig.format = resLabelFormat.value;
    emitResidueLabelChange();
  });
  resLabelStyle.addEventListener('change', () => {
    residueLabelConfig.style = resLabelStyle.value;
    emitResidueLabelChange();
  });
  resLabelSize.addEventListener('change', () => {
    residueLabelConfig.fontSize = Number(resLabelSize.value) || 12;
    emitResidueLabelChange();
  });
  resLabelCustomTemplate.addEventListener('input', () => {
    residueLabelConfig.customTemplate = resLabelCustomTemplate.value;
    if (residueLabelConfig.format === 'custom') {
      emitResidueLabelChange();
    }
  });
  resLabelStudioSync.addEventListener('change', () => {
    residueLabelConfig.showInStudio = Boolean(resLabelStudioSync.checked);
    emitResidueLabelChange();
  });
  btnRlabelPinSelected.addEventListener('click', () => {
    const targets = selectedResiduesList.length > 0
      ? selectedResiduesList
      : selectedSeqKey
        ? [selectedSeqKey]
        : [];
    if (targets.length === 0) return;
    const pinnedSet = new Set(residueLabelConfig.pinnedKeys);
    for (const rawK of targets) {
      const nk = normalizeResidueKey(rawK) || String(rawK);
      pinnedSet.add(nk);
    }
    residueLabelConfig.pinnedKeys = [...pinnedSet];
    if (residueLabelConfig.scope === 'off') {
      residueLabelConfig.scope = 'pinned';
    }
    emitResidueLabelChange();
  });
  btnRlabelClearPinned.addEventListener('click', () => {
    residueLabelConfig.pinnedKeys = [];
    emitResidueLabelChange();
  });

  function resolveTuneApplyColor(cid, comp) {
    if (tuneApplyColorOverrides.has(cid)) {
      return Boolean(tuneApplyColorOverrides.get(cid));
    }
    if (
      cid === 'ligand' &&
      sceneAppearanceState.ligandStyle === 'surface' &&
      sceneAppearanceState.ligandSurfaceColorMode === 'uniform'
    ) {
      return true;
    }
    return comp?.colorMode === 'uniform';
  }

  function applyTuneSubPreset(subId) {
    const cid = SCENE_COMPONENT_IDS.includes(activeTuneComponent) ? activeTuneComponent : 'surface';
    const comp = sceneAppearanceState.components[cid];
    if (!comp) return;
    const applyColor = compTuneApplyColor
      ? Boolean(compTuneApplyColor.checked)
      : resolveTuneApplyColor(cid, comp);
    sceneAppearanceState = applyMaterialSubPresetToComponent(sceneAppearanceState, cid, subId, {
      applyColor,
    });
    if (cid === 'ligand' && applyColor && sceneAppearanceState.ligandStyle === 'surface') {
      sceneAppearanceState.ligandSurfaceColorMode = 'uniform';
      sceneAppearanceState.components.ligand.colorMode = 'uniform';
    }
    if (sceneAppearanceState.studioMode === 'artistic') {
      sceneAppearanceState = applyManualComponentOverrideInArtistic(
        sceneAppearanceState,
        cid,
        { ...sceneAppearanceState.components[cid] }
      );
    }
    emitSceneAppearanceChange();
  }

  function syncTunePanel() {
    const cid = SCENE_COMPONENT_IDS.includes(activeTuneComponent) ? activeTuneComponent : 'surface';
    const meta = SCENE_COMPONENT_META[cid];
    const effStudio = resolveEffectiveStudioAppearance(sceneAppearanceState, { forEngine: false });
    const isArtisticMode = effStudio.effectiveStudioMode === 'artistic';
    const comp = isArtisticMode ? sceneAppearanceState.components[cid] : effStudio.components[cid];
    const matDef = MATERIAL_TEXTURE_DEFINITIONS[comp.material] || MATERIAL_TEXTURE_DEFINITIONS['satin-studio'];
    const displayLabel =
      cid === 'ligand' && isRedockingActiveState() ? 'Redocked Ligand' : meta.label;
    const matDisplayLabel = !isArtisticMode && SCIENTIFIC_MATERIAL_LABELS[comp.material]
      ? SCIENTIFIC_MATERIAL_LABELS[comp.material]
      : matDef.label;
    compTuneTitle.textContent = `${displayLabel} · ${matDisplayLabel}`;
    mount.querySelectorAll('[data-comp-tune]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.compTune === cid);
    });
    if (compTuneSubpresetsBox) {
      compTuneSubpresetsBox.style.display = isArtisticMode ? '' : 'none';
    }
    if (compTuneMetalnessField) {
      compTuneMetalnessField.style.display = isArtisticMode ? '' : 'none';
    }
    if (compTuneScaleField) {
      compTuneScaleField.style.display = isArtisticMode ? '' : 'none';
    }
    const subList = getMaterialSubPresets(comp.material);
    const activeSub = resolveMaterialSubPreset(
      comp.material,
      comp.subPresetId || (cid === 'surface' && comp.material === 'organic-sss' ? sceneAppearanceState.sssPresetId : null)
    );
    if (compTuneSubpresetTitle) {
      compTuneSubpresetTitle.textContent = `${matDef.label} Finishes (${subList.length})`;
    }
    if (compTuneApplyColor) {
      compTuneApplyColor.checked = resolveTuneApplyColor(cid, comp);
    }
    if (activeTuneRenderedMatId !== comp.material) {
      activeTuneRenderedMatId = comp.material;
      if (compTuneSubpresetSelect) {
        compTuneSubpresetSelect.innerHTML = subList
          .map(
            (p) =>
              `<option value="${escapeHtml(p.id)}" ${p.id === activeSub.id ? 'selected' : ''}>${escapeHtml(p.label)}</option>`
          )
          .join('');
      }
      if (compTuneSubpresetChips) {
        compTuneSubpresetChips.innerHTML = subList
          .map(
            (p) =>
              `<button type="button" class="kite-chip sm ${p.id === activeSub.id ? 'active' : ''}" data-mat-subpreset="${escapeHtml(p.id)}" title="${escapeHtml(p.label)}" style="display:inline-flex;align-items:center;gap:5px;"><span style="width:9px;height:9px;border-radius:999px;background:radial-gradient(circle at 35% 35%, ${escapeHtml(p.swatch)}, ${escapeHtml(p.accent)});border:1px solid rgba(22,32,46,0.25);display:inline-block;flex-shrink:0;"></span><span>${escapeHtml(p.shortLabel)}</span></button>`
          )
          .join('');
        compTuneSubpresetChips.querySelectorAll('[data-mat-subpreset]').forEach((btn) => {
          btn.addEventListener('click', () => {
            applyTuneSubPreset(btn.dataset.matSubpreset);
          });
        });
      }
    }
    if (compTuneSubpresetSelect) {
      compTuneSubpresetSelect.value = activeSub.id;
    }
    compTuneSubpresetChips?.querySelectorAll('[data-mat-subpreset]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.matSubpreset === activeSub.id);
    });
    compTuneColormode.innerHTML = meta.allowColorModes
      .map(
        (m) =>
          `<option value="${m}" ${m === comp.colorMode ? 'selected' : ''}>${COMPONENT_COLOR_MODE_LABELS[m] || m}</option>`
      )
      .join('');
    compTuneColormode.value = comp.colorMode;
    compTuneRoughness.value = comp.roughness.toFixed(2);
    compTuneRoughnessVal.textContent = comp.roughness.toFixed(2);
    compTuneMetalness.value = comp.metalness.toFixed(2);
    compTuneMetalnessVal.textContent = comp.metalness.toFixed(2);
    compTuneOpacity.value = comp.opacity.toFixed(2);
    compTuneOpacityVal.textContent = comp.opacity.toFixed(2);
    compTuneScale.value = comp.textureScale.toFixed(2);
    compTuneScaleVal.textContent = comp.textureScale.toFixed(1);
    const showIor =
      isArtisticMode &&
      (comp.material === 'frosted-glass' ||
        comp.material === 'organic-sss' ||
        comp.material === 'iridescent-pearl');
    if (compTuneIorField) {
      compTuneIorField.style.display = showIor ? 'flex' : 'none';
    }
    if (showIor && compTuneIor) {
      const rawIor =
        comp.material === 'organic-sss'
          ? (comp.sssProfile?.ior ?? matDef.defaults?.ior ?? 1.38)
          : comp.material === 'iridescent-pearl'
            ? (comp.materialProfile?.iridescenceIOR ?? matDef.defaults?.iridescenceIOR ?? 1.42)
            : (comp.materialProfile?.ior ?? matDef.defaults?.ior ?? 1.48);
      const curIor = Math.round(Math.min(2.4, Math.max(1.0, Number(rawIor) || 1.48)) * 100) / 100;
      compTuneIor.value = curIor.toFixed(2);
      if (compTuneIorVal) {
        const tag =
          curIor <= 1.05
            ? 'Air'
            : curIor <= 1.24
              ? 'Veil'
              : curIor <= 1.35
                ? 'Ice/Water'
                : curIor <= 1.45
                  ? 'Wax/Gel'
                  : curIor <= 1.56
                    ? 'Glass/Quartz'
                    : curIor <= 1.85
                      ? 'Crystal'
                      : 'Diamond';
        compTuneIorVal.textContent = `${curIor.toFixed(2)} · ${tag}`;
      }
    }
    const isGlassMat = isArtisticMode && comp.material === 'frosted-glass';
    if (compTuneGlassOptics) {
      compTuneGlassOptics.style.display = isGlassMat ? 'block' : 'none';
    }
    if (isGlassMat) {
      const mp = comp.materialProfile || {};
      const defs = matDef.defaults || {};
      const curFres = Math.min(1, Math.max(0, Number(mp.fresnelFalloff ?? defs.fresnelFalloff ?? 0.72)));
      const curTrans = Math.min(1, Math.max(0, Number(mp.transmission ?? defs.transmission ?? 0.94)));
      const curThick = Math.min(6, Math.max(0, Number(mp.thickness ?? defs.thickness ?? 0.0)));
      const curDisp = Math.min(3, Math.max(0, Number(mp.dispersion ?? defs.dispersion ?? 0.0)));
      if (compTuneFresnel) compTuneFresnel.value = curFres.toFixed(2);
      if (compTuneFresnelVal) compTuneFresnelVal.textContent = `${Math.round(curFres * 100)}%`;
      if (compTuneTransmission) compTuneTransmission.value = curTrans.toFixed(2);
      if (compTuneTransmissionVal) compTuneTransmissionVal.textContent = `${Math.round(curTrans * 100)}%`;
      if (compTuneThickness) compTuneThickness.value = curThick.toFixed(1);
      if (compTuneThicknessVal) {
        compTuneThicknessVal.textContent = curThick <= 0.05 ? 'Thin-Wall' : `${curThick.toFixed(1)} Solid`;
      }
      if (compTuneDispersion) compTuneDispersion.value = curDisp.toFixed(2);
      if (compTuneDispersionVal) compTuneDispersionVal.textContent = curDisp.toFixed(2);
    }
    if (compTuneCartoonGeom) {
      compTuneCartoonGeom.style.display = cid === 'cartoon' ? 'block' : 'none';
    }
    const cartQualId = sceneAppearanceState.cartoonQuality || 'high';
    const cartSmoothNum = Number(sceneAppearanceState.cartoonSmoothness ?? 5);
    const cartSpec = resolveCartoonQualitySpec(cartQualId);
    if (studioCartoonQuality) studioCartoonQuality.value = cartQualId;
    if (studioCartoonSmooth) studioCartoonSmooth.value = String(cartSmoothNum);
    if (studioCartoonSmoothVal) studioCartoonSmoothVal.textContent = String(cartSmoothNum);
    if (studioCartoonReadout) {
      studioCartoonReadout.textContent = `Ribbon · ${cartSpec.label} · ${cartSpec.subPerRes}×${cartSpec.ringSegs} segs · Smooth ${cartSmoothNum}`;
    }
    if (compTuneSurfaceGeom) {
      compTuneSurfaceGeom.style.display = cid === 'surface' ? 'block' : 'none';
    }
    if (studioSurfaceMode) studioSurfaceMode.value = sceneAppearanceState.surfaceMode || 'ses';
    if (studioSurfaceColormode) {
      studioSurfaceColormode.value = sceneAppearanceState.components?.surface?.colorMode || 'chain';
    }
    if (studioSurfaceQuality) studioSurfaceQuality.value = sceneAppearanceState.surfaceQuality || 'high';
    if (studioSurfaceProbe) {
      studioSurfaceProbe.value = Number(sceneAppearanceState.surfaceProbeRadius ?? 1.4).toFixed(1);
      studioSurfaceProbe.disabled = sceneAppearanceState.surfaceMode === 'vdw';
    }
    const smoothStr = String(Number(sceneAppearanceState.surfaceSmoothness ?? 6));
    if (studioSurfaceSmooth) studioSurfaceSmooth.value = smoothStr;
    if (studioSurfaceSmoothVal) studioSurfaceSmoothVal.textContent = smoothStr;
    if (compTuneLigandGeom) {
      compTuneLigandGeom.style.display = cid === 'ligand' ? 'block' : 'none';
    }
    const curLigStyle = sceneAppearanceState.ligandStyle || 'ball-and-stick';
    const isLigSurf = curLigStyle === 'surface';
    if (studioLigandStyle) studioLigandStyle.value = curLigStyle;
    if (studioLigandSurfaceMode) {
      studioLigandSurfaceMode.value = sceneAppearanceState.ligandSurfaceMode || 'ses';
      studioLigandSurfaceMode.disabled = !isLigSurf;
    }
    if (studioLigandSurfaceColormode) {
      studioLigandSurfaceColormode.value = sceneAppearanceState.ligandSurfaceColorMode || 'polarity';
      studioLigandSurfaceColormode.disabled = !isLigSurf;
    }
    const ligOp = Number(sceneAppearanceState.ligandSurfaceOpacity ?? 1.0);
    if (studioLigandSurfaceOpacity) {
      studioLigandSurfaceOpacity.value = ligOp.toFixed(2);
      studioLigandSurfaceOpacity.disabled = !isLigSurf;
    }
    if (studioLigandSurfaceOpacityVal) {
      studioLigandSurfaceOpacityVal.textContent = `${Math.round(ligOp * 100)}%`;
    }
    if (compTuneCrystalGeom) {
      compTuneCrystalGeom.style.display = cid === 'crystalLigand' ? 'block' : 'none';
    }
    if (studioCrystalLigandStyle) {
      studioCrystalLigandStyle.value = sceneAppearanceState.crystalLigandStyle || 'sticks';
    }
  }

  function syncAppearanceControls() {
    repState = extractRepresentationsFromAppearance(sceneAppearanceState);
    crystalOverlayVisible = Boolean(sceneAppearanceState.components?.crystalLigand?.visible ?? true);
    mount.querySelectorAll('[data-rep]').forEach((btn) => {
      btn.classList.toggle('active', Boolean(repState[btn.dataset.rep]));
    });
    const curLigStyle = sceneAppearanceState.ligandStyle || 'ball-and-stick';
    if (dockLigandStyleSelect) dockLigandStyleSelect.value = curLigStyle;
    mount.querySelectorAll('[data-ligand-style]').forEach((btn) => {
      const isAct = btn.dataset.ligandStyle === curLigStyle;
      btn.classList.toggle('active', isAct);
      btn.setAttribute('aria-pressed', isAct ? 'true' : 'false');
    });
    if (ligandSurfaceControls) {
      ligandSurfaceControls.style.display = curLigStyle === 'surface' ? 'grid' : 'none';
    }
    if (ligandSurfaceMode) {
      ligandSurfaceMode.value = sceneAppearanceState.ligandSurfaceMode || 'ses';
    }
    if (ligandSurfaceColormode) {
      ligandSurfaceColormode.value = sceneAppearanceState.ligandSurfaceColorMode || 'polarity';
    }
    const ligOp = Number(sceneAppearanceState.ligandSurfaceOpacity ?? 1.0);
    if (ligandSurfaceOpacity) ligandSurfaceOpacity.value = ligOp.toFixed(2);
    if (ligandSurfaceOpacityVal) ligandSurfaceOpacityVal.textContent = `${Math.round(ligOp * 100)}%`;

    const ligComp = sceneAppearanceState.components.ligand;
    if (analyzeLigandMaterial) analyzeLigandMaterial.value = ligComp.material;
    if (analyzeLigandColormode) analyzeLigandColormode.value = ligComp.colorMode;
    if (analyzeLigandColor) analyzeLigandColor.value = ligComp.color;

    const crystComp = sceneAppearanceState.components.crystalLigand;
    if (analyzeCrystalStyle) {
      analyzeCrystalStyle.value = sceneAppearanceState.crystalLigandStyle || 'sticks';
    }
    if (analyzeCrystalMaterial) analyzeCrystalMaterial.value = crystComp.material;
    if (analyzeCrystalColormode) analyzeCrystalColormode.value = crystComp.colorMode;
    if (analyzeCrystalColor) analyzeCrystalColor.value = crystComp.color;
    const effStudio = resolveEffectiveStudioAppearance(sceneAppearanceState, { forEngine: false });
    const isArtisticMode = effStudio.effectiveStudioMode === 'artistic';
    const isFreestyleMode = Boolean(effStudio.freestyleActive);
    if (studioBgSelect) {
      for (const opt of studioBgSelect.options || []) {
        if (opt.value === 'custom') {
          opt.disabled = !isArtisticMode;
          opt.hidden = !isArtisticMode;
          opt.textContent = `Custom (${String(effStudio.backgroundHex || '#0b1a36').toUpperCase()})`;
          continue;
        }
        const bgDef = STUDIO_BACKGROUND_OPTIONS.find((b) => b.id === opt.value);
        const sciOk = SCIENTIFIC_BACKGROUND_IDS.includes(opt.value);
        opt.disabled = !isArtisticMode && !sciOk;
        opt.hidden = !isArtisticMode && !sciOk;
        if (bgDef) {
          opt.textContent = !isArtisticMode && SCIENTIFIC_BACKGROUND_LABELS[opt.value]
            ? SCIENTIFIC_BACKGROUND_LABELS[opt.value]
            : bgDef.label;
        }
      }
      const bgVal = effStudio.background;
      if (bgVal === 'custom' && isArtisticMode) {
        studioBgSelect.value = 'custom';
      } else if (STUDIO_BACKGROUND_OPTIONS.some((b) => b.id === bgVal)) {
        studioBgSelect.value = bgVal;
      }
    }
    if (studioBgCustomColor) {
      studioBgCustomColor.style.display = isArtisticMode && effStudio.background === 'custom' ? '' : 'none';
      if (/^#[0-9a-fA-F]{6}$/.test(String(effStudio.backgroundHex || ''))) {
        studioBgCustomColor.value = effStudio.backgroundHex;
      }
    }
    if (studioLightingSelect) {
      for (const opt of studioLightingSelect.options || []) {
        const lDef = STUDIO_LIGHTING_OPTIONS.find((l) => l.id === opt.value);
        const sciOk = SCIENTIFIC_LIGHTING_IDS.includes(opt.value);
        opt.disabled = !isArtisticMode && !sciOk;
        opt.hidden = !isArtisticMode && !sciOk;
        if (lDef) {
          opt.textContent = !isArtisticMode && SCIENTIFIC_LIGHTING_LABELS[opt.value]
            ? SCIENTIFIC_LIGHTING_LABELS[opt.value]
            : lDef.label;
        }
      }
      studioLightingSelect.value = effStudio.lighting;
    }
    const aoNum = Number(effStudio.ambientOcclusion ?? 0.62);
    if (studioAoSlider) studioAoSlider.value = aoNum.toFixed(2);
    if (studioAoVal) studioAoVal.textContent = `${Math.round(aoNum * 100)}%`;
    if (studioCastShadows) studioCastShadows.checked = effStudio.castShadows !== false;
    const shStrNum = Number(effStudio.shadowStrength ?? 0.5);
    if (studioShadowStrength) {
      studioShadowStrength.value = shStrNum.toFixed(2);
      studioShadowStrength.disabled = effStudio.castShadows === false;
    }
    if (studioShadowStrengthVal) studioShadowStrengthVal.textContent = `${Math.round(shStrNum * 100)}%`;
    studioIncludeLabels.checked = Boolean(effStudio.includeLabels);
    if (studioAnnotationsQuick) {
      studioAnnotationsQuick.style.display = studioIncludeLabels.checked ? '' : 'none';
    }
    if (surfaceModeSelect) surfaceModeSelect.value = sceneAppearanceState.surfaceMode || 'ses';
    if (surfaceColormodeSelect) {
      surfaceColormodeSelect.value = effStudio.components.surface.colorMode || 'chain';
    }
    if (studioSurfaceColormode) {
      studioSurfaceColormode.value = effStudio.components.surface.colorMode || 'chain';
    }
    if (surfaceQualitySelect) surfaceQualitySelect.value = sceneAppearanceState.surfaceQuality || 'high';
    if (surfaceProbeInput) {
      surfaceProbeInput.value = Number(sceneAppearanceState.surfaceProbeRadius ?? 1.4).toFixed(1);
      surfaceProbeInput.disabled = sceneAppearanceState.surfaceMode === 'vdw';
    }
    const smoothStr = String(Number(sceneAppearanceState.surfaceSmoothness ?? 6));
    if (surfaceSmoothInput) surfaceSmoothInput.value = smoothStr;
    if (surfaceSmoothVal) surfaceSmoothVal.textContent = smoothStr;
    const cartQual = sceneAppearanceState.cartoonQuality || 'high';
    const cartSmoothStr = String(Number(sceneAppearanceState.cartoonSmoothness ?? 5));
    if (cartoonQualitySelect) cartoonQualitySelect.value = cartQual;
    if (cartoonSmoothInput) cartoonSmoothInput.value = cartSmoothStr;
    if (cartoonSmoothVal) cartoonSmoothVal.textContent = cartSmoothStr;
    renderSurfaceSasaReadout();
    if (compMatCardTitle) {
      compMatCardTitle.textContent = isArtisticMode
        ? 'Custom Material & Cover Lab (12 × 72)'
        : 'Representation & Coloring';
    }
    if (btnCompMatLabToggle) {
      btnCompMatLabToggle.style.display = isArtisticMode ? '' : 'none';
      btnCompMatLabToggle.textContent = compMatLabExpandedInArtistic ? 'Collapse Lab' : 'Expand Lab';
      btnCompMatLabToggle.setAttribute('aria-expanded', compMatLabExpandedInArtistic ? 'true' : 'false');
    }
    if (compMatCardBody) {
      compMatCardBody.style.display = !isArtisticMode || compMatLabExpandedInArtistic ? '' : 'none';
    }
    if (blenderCardDesc) {
      blenderCardDesc.textContent = isArtisticMode
        ? "Assign native Cycles/EEVEE cover shaders (Porcelain, Random-Walk SSS, Ghost/Glass, AO), dramatic studio lights & DPI print framing in KITE's external Blender render window."
        : "Export neutral publication geometry, ambient occlusion, shadows & DPI print framing to KITE's external Blender Cycles/EEVEE render window.";
    }
    for (const cid of SCENE_COMPONENT_IDS) {
      const comp = effStudio.components[cid];
      const visEl = mount.querySelector(`[data-comp-vis="${cid}"]`);
      const matEl = mount.querySelector(`[data-comp-mat="${cid}"]`);
      const colModeEl = mount.querySelector(`[data-comp-colormode="${cid}"]`);
      const colEl = mount.querySelector(`[data-comp-color="${cid}"]`);
      if (visEl) visEl.checked = Boolean(comp.visible);
      if (matEl) {
        matEl.value = comp.material;
        // MOD-04: In Scientific mode expose ONLY the 3 texture-free neutral publication shaders
        for (const opt of matEl.options || []) {
          const nonSci = NON_SCIENTIFIC_MATERIAL_IDS.includes(opt.value);
          opt.disabled = !isArtisticMode && nonSci;
          opt.hidden = !isArtisticMode && nonSci;
          const mDef = MATERIAL_TEXTURE_DEFINITIONS[opt.value];
          if (mDef) {
            opt.textContent = !isArtisticMode && SCIENTIFIC_MATERIAL_LABELS[opt.value]
              ? SCIENTIFIC_MATERIAL_LABELS[opt.value]
              : mDef.label;
          }
        }
      }
      if (colModeEl) {
        colModeEl.value = comp.colorMode;
      }
      if (colEl) {
        colEl.value = comp.color;
        colEl.style.opacity = comp.colorMode === 'uniform' ? '' : '0.45';
        colEl.title =
          comp.colorMode === 'uniform'
            ? `${SCENE_COMPONENT_META[cid]?.label || cid} custom color`
            : `${SCENE_COMPONENT_META[cid]?.label || cid} custom color (switch coloring to Uniform Color to apply)`;
      }
    }
    const compMatCard = mount.querySelector('#component-materials-card');
    if (compMatCard) {
      compMatCard.style.display = isFreestyleMode ? 'none' : '';
    }
    const stylePresetsCard = mount.querySelector('#studio-style-presets-card');
    if (stylePresetsCard) {
      stylePresetsCard.style.display = isFreestyleMode ? 'none' : '';
      if (studioPresetsCardTitle) {
        studioPresetsCardTitle.textContent = isArtisticMode
          ? 'Legacy Cinematic Presets (7)'
          : 'Scientific Figure Presets';
      }
      stylePresetsCard.querySelectorAll('[data-preset]').forEach((btn) => {
        const pid = btn.dataset.preset;
        const neutral = isPresetScientificallyNeutral(pid);
        btn.style.display = isArtisticMode ? (neutral ? 'none' : '') : (neutral ? '' : 'none');
      });
    }
    const studioDofChk = mount.querySelector('#studio-vopt-dof-enabled');
    const studioDofRow = studioDofChk?.closest?.('.kite-check-label, .kite-vopt-group, .kite-check-row, .kite-field');
    if (studioDofChk) {
      studioDofChk.dataset.scientificDisabled = isArtisticMode ? '0' : '1';
      studioDofChk.disabled = !isArtisticMode;
      if (!isArtisticMode) studioDofChk.checked = false;
    }
    if (studioDofRow) {
      studioDofRow.style.display = isArtisticMode ? '' : 'none';
    }
    if (studioSurfaceReadout) {
      studioSurfaceReadout.style.display = isArtisticMode ? 'none' : '';
    }
    // AR-01: Visually lock & announce Quantitative Color Protection on Studio Depth Fog controls
    studioViewOpticsCtrl?.setQuantitativeProtection?.(Boolean(effStudio.quantitativeColorProtectionActive));
    studioArtisticCtrl.sync(sceneAppearanceState);
    studioFreestyleCtrl.sync(sceneAppearanceState, { engineState: lastStudioEngineState });
    syncTunePanel();
    syncRedockingDisplay();
    syncViewOpticsAll();
    manualLightRigCtrl?.sync?.();
  }

  function renderSurfaceSasaReadout() {
    let text = '';
    let cls = 'kite-sasa-readout';
    if (!surfaceMetricsState) {
      const mOpt = SURFACE_MODE_OPTIONS.find((m) => m.id === sceneAppearanceState.surfaceMode);
      const qOpt = SURFACE_QUALITY_OPTIONS.find((q) => q.id === sceneAppearanceState.surfaceQuality);
      const label = mOpt ? mOpt.label : 'SES (Connolly)';
      const qLabel = qOpt ? qOpt.label : 'High (0.35 Å)';
      const smoothNum = Number(sceneAppearanceState.surfaceSmoothness ?? 6);
      const pStr =
        sceneAppearanceState.surfaceMode === 'vdw'
          ? '0.0 Å'
          : `${Number(sceneAppearanceState.surfaceProbeRadius ?? 1.4).toFixed(1)} Å`;
      text = `Surface standby · ${label} ${pStr} · ${qLabel} · Smooth ${smoothNum}`;
    } else {
      const m = surfaceMetricsState;
      const modeTag = String(m.mode || 'ses').toUpperCase();
      const total = Number(m.total_sasa_angstrom2 || 0).toFixed(0);
      const buried = Number(m.buried_sasa_angstrom2 || 0).toFixed(0);
      const clearStr =
        m.min_ligand_clearance_angstrom !== null && m.min_ligand_clearance_angstrom !== undefined
          ? ` · Clear ${Number(m.min_ligand_clearance_angstrom).toFixed(2)} Å (${m.clashing_ligand_atoms} clash)`
          : '';
      const triStr = Number(m.triangle_count) > 0 ? ` · ${Math.round(Number(m.triangle_count) / 1000)}k tris` : '';
      text = `${modeTag} ${Number(m.probe_radius_angstrom || 0).toFixed(1)} Å · SASA ${total} Å² · ΔSASA ${buried} Å²${clearStr}${triStr}`;
      cls = m.clashing_ligand_atoms > 0 ? 'kite-sasa-readout warn' : 'kite-sasa-readout ok';
    }
    for (const el of [surfaceSasaReadout, studioSurfaceReadout]) {
      if (el) {
        el.textContent = text;
        el.className = cls;
      }
    }
  }

  function emitSceneAppearanceChange() {
    sceneAppearanceState = normalizeSceneAppearance(sceneAppearanceState);
    syncAppearanceControls();
    syncSequenceResidueClasses(false);
    residueSelectionCtrl?.sync();
    onSceneAppearanceChange?.(normalizeSceneAppearance(sceneAppearanceState));
  }

  const updateSurfaceModeFromControl = (val) => {
    sceneAppearanceState.surfaceMode = val;
    surfaceMetricsState = null;
    emitSceneAppearanceChange();
  };
  const updateSurfaceQualityFromControl = (val) => {
    sceneAppearanceState.surfaceQuality = val;
    surfaceMetricsState = null;
    emitSceneAppearanceChange();
  };
  const updateSurfaceProbeFromControl = (val) => {
    sceneAppearanceState.surfaceProbeRadius = Number(val);
    surfaceMetricsState = null;
    emitSceneAppearanceChange();
  };
  const updateSurfaceSmoothFromControl = (val) => {
    sceneAppearanceState.surfaceSmoothness = Math.round(Number(val));
    surfaceMetricsState = null;
    emitSceneAppearanceChange();
  };
  const updateCartoonQualityFromControl = (val) => {
    sceneAppearanceState.cartoonQuality = val;
    emitSceneAppearanceChange();
  };
  const updateCartoonSmoothFromControl = (val) => {
    sceneAppearanceState.cartoonSmoothness = Math.max(0, Math.min(10, Math.round(Number(val))));
    emitSceneAppearanceChange();
  };

  let sideViewVisibleMolstar = false;
  let sideViewVisibleStudio = false;
  let sideViewProfileMolstar = null;
  let sideViewProfileStudio = null;

  const btnMolstarSideView = mount.querySelector('#btn-molstar-sideview');
  const btnStudioSideView = mount.querySelector('#btn-studio-sideview');
  const molstarSideViewHud = new SideViewHud(mount.querySelector('#molstar-sideview-mount'), {
    title: 'Side View',
    onOpticsChange: (nextVo) => applyViewOpticsFromUi(nextVo, { replace: true }),
    onAutoPocketSlab: () => onAutoPocketSlab?.(),
    onReset: () => applyViewOpticsFromUi(createDefaultViewOptics(), { replace: true }),
    onClose: () => setSideViewHudVisible(false, 'molstar'),
  });
  const studioSideViewHud = new SideViewHud(mount.querySelector('#studio-sideview-mount'), {
    title: 'Studio Side View',
    onOpticsChange: (nextVo) => applyViewOpticsFromUi(nextVo, { replace: true }),
    onAutoPocketSlab: () => onAutoPocketSlab?.(),
    onReset: () => applyViewOpticsFromUi(createDefaultViewOptics(), { replace: true }),
    onClose: () => setSideViewHudVisible(false, 'studio'),
  });

  function setSideViewHudVisible(visible, pane = 'all') {
    const show = Boolean(visible);
    if (pane === 'molstar' || pane === 'all') {
      sideViewVisibleMolstar = show;
      molstarSideViewHud.setVisible(show);
      if (btnMolstarSideView) {
        btnMolstarSideView.classList.toggle('active', show);
        btnMolstarSideView.setAttribute('aria-pressed', show ? 'true' : 'false');
      }
      analyzeViewOpticsCtrl.setSideViewActive(show);
    }
    if (pane === 'studio' || pane === 'all') {
      sideViewVisibleStudio = show;
      studioSideViewHud.setVisible(show);
      if (btnStudioSideView) {
        btnStudioSideView.classList.toggle('active', show);
        btnStudioSideView.setAttribute('aria-pressed', show ? 'true' : 'false');
      }
      studioViewOpticsCtrl.setSideViewActive(show);
    }
    if (show) {
      onToggleSideView?.({ visible: show, pane });
    }
  }

  function applyViewOpticsFromUi(patchOrFull, { replace = false } = {}) {
    const prevVo = normalizeViewOptics(sceneAppearanceState.viewOptics);
    const nextVo = normalizeViewOptics(
      replace ? patchOrFull : { ...prevVo, ...(patchOrFull || {}) }
    );
    sceneAppearanceState = normalizeSceneAppearance({
      ...sceneAppearanceState,
      viewOptics: nextVo,
    });
    syncViewOpticsAll();
    onViewOpticsChange?.({ ...nextVo }, { replace });
  }

  const analyzeViewOpticsCtrl = createViewOpticsPanelController({
    mount,
    prefix: 'analyze',
    getOptics: () => sceneAppearanceState.viewOptics,
    onPatchOptics: (patch, opts) => applyViewOpticsFromUi(patch, opts),
    onAutoPocketSlab: () => onAutoPocketSlab?.(),
    onToggleSideView: () => setSideViewHudVisible(!sideViewVisibleMolstar, 'molstar'),
  });
  const studioViewOpticsCtrl = createViewOpticsPanelController({
    mount,
    prefix: 'studio',
    getOptics: () => sceneAppearanceState.viewOptics,
    onPatchOptics: (patch, opts) => applyViewOpticsFromUi(patch, opts),
    onAutoPocketSlab: () => onAutoPocketSlab?.(),
    onToggleSideView: () => setSideViewHudVisible(!sideViewVisibleStudio, 'studio'),
  });
  analyzeViewOpticsCtrl.bind();
  studioViewOpticsCtrl.bind();

  btnMolstarSideView?.addEventListener('click', () => {
    setSideViewHudVisible(!sideViewVisibleMolstar, 'molstar');
  });
  btnStudioSideView?.addEventListener('click', () => {
    setSideViewHudVisible(!sideViewVisibleStudio, 'studio');
  });

  function syncViewOpticsAll() {
    const vo = normalizeViewOptics(sceneAppearanceState.viewOptics);
    analyzeViewOpticsCtrl.sync(vo);
    studioViewOpticsCtrl.sync(vo);
    molstarSideViewHud.setState(vo, sideViewProfileMolstar);
    studioSideViewHud.setState(vo, sideViewProfileStudio);
  }
  syncViewOpticsAll();

  const updateSurfaceColorModeFromControl = (nextMode) => {
    const isScientificMap = ['electrostatic', 'lipophilicity', 'sasa', 'plddt'].includes(nextMode);
    const wasHidden = !sceneAppearanceState.components.surface.visible;
    commitLabComponentEdit('surface', (comp) => {
      comp.colorMode = nextMode;
      if (isScientificMap) comp.visible = true;
    });
    if (isScientificMap && wasHidden) {
      const surfRepBtn = mount.querySelector('#rep-surface');
      if (surfRepBtn && !surfRepBtn.classList.contains('active')) {
        surfRepBtn.classList.add('active');
        onToggleRep?.('surface', true);
      }
    }
  };
  surfaceModeSelect?.addEventListener('change', () => updateSurfaceModeFromControl(surfaceModeSelect.value));
  surfaceColormodeSelect?.addEventListener('change', () => updateSurfaceColorModeFromControl(surfaceColormodeSelect.value));
  studioSurfaceColormode?.addEventListener('change', () => updateSurfaceColorModeFromControl(studioSurfaceColormode.value));
  studioSurfaceMode?.addEventListener('change', () => updateSurfaceModeFromControl(studioSurfaceMode.value));
  surfaceQualitySelect?.addEventListener('change', () => updateSurfaceQualityFromControl(surfaceQualitySelect.value));
  studioSurfaceQuality?.addEventListener('change', () => updateSurfaceQualityFromControl(studioSurfaceQuality.value));
  surfaceProbeInput?.addEventListener('change', () => updateSurfaceProbeFromControl(surfaceProbeInput.value));
  studioSurfaceProbe?.addEventListener('change', () => updateSurfaceProbeFromControl(studioSurfaceProbe.value));
  surfaceSmoothInput?.addEventListener('input', () => {
    if (surfaceSmoothVal) surfaceSmoothVal.textContent = String(Math.round(Number(surfaceSmoothInput.value)));
    if (studioSurfaceSmoothVal) studioSurfaceSmoothVal.textContent = String(Math.round(Number(surfaceSmoothInput.value)));
  });
  studioSurfaceSmooth?.addEventListener('input', () => {
    if (studioSurfaceSmoothVal) studioSurfaceSmoothVal.textContent = String(Math.round(Number(studioSurfaceSmooth.value)));
    if (surfaceSmoothVal) surfaceSmoothVal.textContent = String(Math.round(Number(studioSurfaceSmooth.value)));
  });
  surfaceSmoothInput?.addEventListener('change', () => updateSurfaceSmoothFromControl(surfaceSmoothInput.value));
  studioSurfaceSmooth?.addEventListener('change', () => updateSurfaceSmoothFromControl(studioSurfaceSmooth.value));

  cartoonQualitySelect?.addEventListener('change', () => updateCartoonQualityFromControl(cartoonQualitySelect.value));
  studioCartoonQuality?.addEventListener('change', () => updateCartoonQualityFromControl(studioCartoonQuality.value));
  cartoonSmoothInput?.addEventListener('input', () => {
    const v = String(Math.round(Number(cartoonSmoothInput.value)));
    if (cartoonSmoothVal) cartoonSmoothVal.textContent = v;
    if (studioCartoonSmoothVal) studioCartoonSmoothVal.textContent = v;
  });
  studioCartoonSmooth?.addEventListener('input', () => {
    const v = String(Math.round(Number(studioCartoonSmooth.value)));
    if (studioCartoonSmoothVal) studioCartoonSmoothVal.textContent = v;
    if (cartoonSmoothVal) cartoonSmoothVal.textContent = v;
  });
  cartoonSmoothInput?.addEventListener('change', () => updateCartoonSmoothFromControl(cartoonSmoothInput.value));
  studioCartoonSmooth?.addEventListener('change', () => updateCartoonSmoothFromControl(studioCartoonSmooth.value));

  const updateLigandStyleFromControl = (val) => {
    sceneAppearanceState.ligandStyle = val;
    emitSceneAppearanceChange();
  };
  const updateLigandSurfModeFromControl = (val) => {
    sceneAppearanceState.ligandSurfaceMode = val;
    emitSceneAppearanceChange();
  };
  const updateLigandSurfColorFromControl = (val) => {
    sceneAppearanceState.ligandSurfaceColorMode = val;
    if (sceneAppearanceState.components?.ligand) {
      sceneAppearanceState.components.ligand.colorMode = val === 'uniform' ? 'uniform' : 'cpk';
    }
    emitSceneAppearanceChange();
  };
  const updateLigandSurfOpacityFromControl = (val) => {
    sceneAppearanceState.ligandSurfaceOpacity = Number(val);
    emitSceneAppearanceChange();
  };

  dockLigandStyleSelect?.addEventListener('change', () => updateLigandStyleFromControl(dockLigandStyleSelect.value));
  studioLigandStyle?.addEventListener('change', () => updateLigandStyleFromControl(studioLigandStyle.value));
  mount.querySelectorAll('[data-ligand-style]').forEach((btn) => {
    btn.addEventListener('click', () => updateLigandStyleFromControl(btn.dataset.ligandStyle));
  });

  const updateCrystalLigandStyleFromControl = (val) => {
    sceneAppearanceState.crystalLigandStyle = val;
    emitSceneAppearanceChange();
  };
  analyzeCrystalStyle?.addEventListener('change', () =>
    updateCrystalLigandStyleFromControl(analyzeCrystalStyle.value)
  );
  studioCrystalLigandStyle?.addEventListener('change', () =>
    updateCrystalLigandStyleFromControl(studioCrystalLigandStyle.value)
  );

  function setComponentMaterialKeepColor(cid, matId) {
    const matDef = MATERIAL_TEXTURE_DEFINITIONS[matId];
    if (!sceneAppearanceState.components[cid] || !matDef) return;
    const d = matDef.defaults;
    const defSub = resolveMaterialSubPreset(matId, null);
    const nextComp = {
      ...sceneAppearanceState.components[cid],
      material: matId,
      subPresetId: defSub?.id || null,
      roughness: d.roughness,
      metalness: d.metalness,
      opacity: d.opacity ?? 1.0,
      textureScale: d.textureScale ?? 1.5,
    };
    if (matId === 'organic-sss' && defSub?.surface?.sssProfile) {
      nextComp.sssProfile = { ...defSub.surface.sssProfile };
      delete nextComp.materialProfile;
    } else if (defSub?.materialProfile) {
      nextComp.materialProfile = { ...defSub.materialProfile };
      delete nextComp.sssProfile;
    } else {
      delete nextComp.sssProfile;
      delete nextComp.materialProfile;
    }
    sceneAppearanceState.components[cid] = nextComp;
    if (sceneAppearanceState.studioMode === 'artistic') {
      sceneAppearanceState = applyManualComponentOverrideInArtistic(sceneAppearanceState, cid, { ...nextComp });
    }
    activeTuneComponent = cid;
    emitSceneAppearanceChange();
  }

  function bindComponentAppearanceControls(cid, { materialEl, colorModeEl, colorEl, extraColorEls = [] } = {}) {
    materialEl?.addEventListener('change', () => {
      setComponentMaterialKeepColor(cid, materialEl.value);
    });
    colorModeEl?.addEventListener('change', () => {
      if (sceneAppearanceState.components[cid]) {
        sceneAppearanceState.components[cid].colorMode = colorModeEl.value;
        activeTuneComponent = cid;
        emitSceneAppearanceChange();
      }
    });
    for (const el of [colorEl, ...extraColorEls].filter(Boolean)) {
      el.addEventListener('input', () => {
        if (sceneAppearanceState.components[cid]) {
          sceneAppearanceState.components[cid].color = el.value;
          activeTuneComponent = cid;
          emitSceneAppearanceChange();
        }
      });
    }
  }
  bindComponentAppearanceControls('ligand', {
    materialEl: analyzeLigandMaterial,
    colorModeEl: analyzeLigandColormode,
    colorEl: analyzeLigandColor,
    extraColorEls: [dockPoseColor],
  });
  bindComponentAppearanceControls('crystalLigand', {
    materialEl: analyzeCrystalMaterial,
    colorModeEl: analyzeCrystalColormode,
    colorEl: analyzeCrystalColor,
    extraColorEls: [dockCrystalColor],
  });
  ligandSurfaceMode?.addEventListener('change', () => updateLigandSurfModeFromControl(ligandSurfaceMode.value));
  studioLigandSurfaceMode?.addEventListener('change', () => updateLigandSurfModeFromControl(studioLigandSurfaceMode.value));
  ligandSurfaceColormode?.addEventListener('change', () => updateLigandSurfColorFromControl(ligandSurfaceColormode.value));
  studioLigandSurfaceColormode?.addEventListener('change', () => updateLigandSurfColorFromControl(studioLigandSurfaceColormode.value));
  ligandSurfaceOpacity?.addEventListener('input', () => {
    const pct = `${Math.round(Number(ligandSurfaceOpacity.value) * 100)}%`;
    if (ligandSurfaceOpacityVal) ligandSurfaceOpacityVal.textContent = pct;
    if (studioLigandSurfaceOpacityVal) studioLigandSurfaceOpacityVal.textContent = pct;
  });
  studioLigandSurfaceOpacity?.addEventListener('input', () => {
    const pct = `${Math.round(Number(studioLigandSurfaceOpacity.value) * 100)}%`;
    if (studioLigandSurfaceOpacityVal) studioLigandSurfaceOpacityVal.textContent = pct;
    if (ligandSurfaceOpacityVal) ligandSurfaceOpacityVal.textContent = pct;
  });
  ligandSurfaceOpacity?.addEventListener('change', () => updateLigandSurfOpacityFromControl(ligandSurfaceOpacity.value));
  studioLigandSurfaceOpacity?.addEventListener('change', () => updateLigandSurfOpacityFromControl(studioLigandSurfaceOpacity.value));

  studioBgSelect.addEventListener('change', () => {
    const opt = STUDIO_BACKGROUND_OPTIONS.find((b) => b.id === studioBgSelect.value);
    if (sceneAppearanceState.studioMode === 'artistic') {
      sceneAppearanceState.artisticProfile = normalizeArtisticProfile({
        ...sceneAppearanceState.artisticProfile,
        background: studioBgSelect.value,
        ...(opt ? { backgroundHex: opt.hex } : {}),
      });
    } else {
      sceneAppearanceState.background = studioBgSelect.value;
      if (opt) sceneAppearanceState.backgroundHex = opt.hex;
    }
    emitSceneAppearanceChange();
  });
  studioBgCustomColor?.addEventListener('change', () => {
    if (sceneAppearanceState.studioMode === 'artistic') {
      sceneAppearanceState.artisticProfile = normalizeArtisticProfile({
        ...sceneAppearanceState.artisticProfile,
        background: 'custom',
        backgroundHex: studioBgCustomColor.value,
      });
      emitSceneAppearanceChange();
    }
  });
  studioLightingSelect.addEventListener('change', () => {
    if (sceneAppearanceState.studioMode === 'artistic') {
      sceneAppearanceState.artisticProfile = normalizeArtisticProfile({
        ...sceneAppearanceState.artisticProfile,
        lighting: studioLightingSelect.value,
        lightRig: createDefaultLightRig(studioLightingSelect.value),
      });
    } else {
      sceneAppearanceState.lighting = studioLightingSelect.value;
      sceneAppearanceState.lightRig = createDefaultLightRig(sceneAppearanceState.lighting);
    }
    emitSceneAppearanceChange();
  });
  studioAoSlider?.addEventListener('input', () => {
    const v = Math.min(1, Math.max(0, Number(studioAoSlider.value) || 0));
    if (studioAoVal) studioAoVal.textContent = `${Math.round(v * 100)}%`;
  });
  studioAoSlider?.addEventListener('change', () => {
    const v = Math.min(1, Math.max(0, Number(studioAoSlider.value) || 0));
    const rounded = Math.round(v * 100) / 100;
    if (sceneAppearanceState.studioMode === 'artistic') {
      sceneAppearanceState.artisticProfile = normalizeArtisticProfile({
        ...sceneAppearanceState.artisticProfile,
        ambientOcclusion: rounded,
      });
    } else {
      sceneAppearanceState.ambientOcclusion = rounded;
    }
    if (studioAoVal) studioAoVal.textContent = `${Math.round(v * 100)}%`;
    emitSceneAppearanceChange();
  });
  studioCastShadows?.addEventListener('change', () => {
    const checked = Boolean(studioCastShadows.checked);
    if (sceneAppearanceState.studioMode === 'artistic') {
      sceneAppearanceState.artisticProfile = normalizeArtisticProfile({
        ...sceneAppearanceState.artisticProfile,
        castShadows: checked,
      });
    } else {
      sceneAppearanceState.castShadows = checked;
    }
    emitSceneAppearanceChange();
  });
  studioShadowStrength?.addEventListener('input', () => {
    const v = Math.min(1, Math.max(0, Number(studioShadowStrength.value) || 0));
    if (studioShadowStrengthVal) studioShadowStrengthVal.textContent = `${Math.round(v * 100)}%`;
  });
  studioShadowStrength?.addEventListener('change', () => {
    const v = Math.min(1, Math.max(0, Number(studioShadowStrength.value) || 0));
    const rounded = Math.round(v * 100) / 100;
    if (sceneAppearanceState.studioMode === 'artistic') {
      sceneAppearanceState.artisticProfile = normalizeArtisticProfile({
        ...sceneAppearanceState.artisticProfile,
        shadowStrength: rounded,
      });
    } else {
      sceneAppearanceState.shadowStrength = rounded;
    }
    if (studioShadowStrengthVal) studioShadowStrengthVal.textContent = `${Math.round(v * 100)}%`;
    emitSceneAppearanceChange();
  });
  compTuneApplyColor?.addEventListener('change', () => {
    const cid = SCENE_COMPONENT_IDS.includes(activeTuneComponent) ? activeTuneComponent : 'surface';
    tuneApplyColorOverrides.set(cid, Boolean(compTuneApplyColor.checked));
  });
  compTuneSubpresetSelect?.addEventListener('change', () => {
    applyTuneSubPreset(compTuneSubpresetSelect.value);
  });
  studioIncludeLabels.addEventListener('change', () => {
    const checked = Boolean(studioIncludeLabels.checked);
    if (studioAnnotationsQuick) {
      studioAnnotationsQuick.style.display = checked ? '' : 'none';
    }
    if (sceneAppearanceState.studioMode === 'artistic') {
      sceneAppearanceState.artisticProfile = normalizeArtisticProfile({
        ...sceneAppearanceState.artisticProfile,
        includeLabels: checked,
      });
    } else {
      sceneAppearanceState.includeLabels = checked;
    }
    emitSceneAppearanceChange();
  });

  mount.querySelectorAll('[data-comp-vis]').forEach((cb) => {
    cb.addEventListener('change', () => {
      const cid = cb.dataset.compVis;
      const checked = Boolean(cb.checked);
      if (sceneAppearanceState.studioMode === 'artistic') {
        const curArt = normalizeArtisticProfile(sceneAppearanceState.artisticProfile);
        curArt.componentVisibility = { ...curArt.componentVisibility, [cid]: checked };
        curArt.userTouchedVisibility = true;
        sceneAppearanceState.artisticProfile = curArt;
        emitSceneAppearanceChange();
      } else if (sceneAppearanceState.components[cid]) {
        sceneAppearanceState.components[cid].visible = checked;
        emitSceneAppearanceChange();
      }
    });
  });

  mount.querySelectorAll('[data-comp-mat]').forEach((sel) => {
    sel.addEventListener('change', () => {
      setComponentMaterialKeepColor(sel.dataset.compMat, sel.value);
    });
  });

  mount.querySelectorAll('[data-comp-colormode]').forEach((sel) => {
    sel.addEventListener('change', () => {
      const cid = sel.dataset.compColormode;
      const nextMode = sel.value;
      const autoShowSurface =
        cid === 'surface' && ['electrostatic', 'lipophilicity', 'sasa', 'plddt'].includes(nextMode);
      const wasHidden = autoShowSurface && !sceneAppearanceState.components.surface.visible;
      commitLabComponentEdit(cid, (comp) => {
        comp.colorMode = nextMode;
        if (autoShowSurface) comp.visible = true;
      });
      if (wasHidden) {
        const surfRepBtn = mount.querySelector('#rep-surface');
        if (surfRepBtn && !surfRepBtn.classList.contains('active')) {
          surfRepBtn.classList.add('active');
          onToggleRep?.('surface', true);
        }
      }
    });
  });

  function commitLabComponentEdit(cid, mutatorFn) {
    const comp = sceneAppearanceState.components[cid];
    if (!comp) return;
    mutatorFn(comp);
    if (sceneAppearanceState.studioMode === 'artistic') {
      sceneAppearanceState = applyManualComponentOverrideInArtistic(sceneAppearanceState, cid, { ...comp });
    }
    emitSceneAppearanceChange();
  }

  mount.querySelectorAll('[data-comp-color]').forEach((inp) => {
    inp.addEventListener('input', () => {
      const cid = inp.dataset.compColor;
      commitLabComponentEdit(cid, (comp) => {
        comp.color = inp.value;
      });
    });
  });

  mount.querySelectorAll('[data-comp-tune]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTuneComponent = btn.dataset.compTune;
      if (compTunePanelEl) compTunePanelEl.dataset.tuneOpen = '1';
      syncTunePanel();
    });
  });

  compTuneColormode.addEventListener('change', () => {
    commitLabComponentEdit(activeTuneComponent, (comp) => {
      comp.colorMode = compTuneColormode.value;
    });
  });
  compTuneRoughness.addEventListener('change', () => {
    commitLabComponentEdit(activeTuneComponent, (comp) => {
      comp.roughness = Number(compTuneRoughness.value);
    });
  });
  compTuneMetalness.addEventListener('change', () => {
    commitLabComponentEdit(activeTuneComponent, (comp) => {
      comp.metalness = Number(compTuneMetalness.value);
    });
  });
  compTuneOpacity.addEventListener('change', () => {
    commitLabComponentEdit(activeTuneComponent, (comp) => {
      comp.opacity = Number(compTuneOpacity.value);
    });
  });
  compTuneScale.addEventListener('change', () => {
    commitLabComponentEdit(activeTuneComponent, (comp) => {
      comp.textureScale = Number(compTuneScale.value);
    });
  });
  compTuneIor?.addEventListener('input', () => {
    const v = Math.round(Math.min(2.4, Math.max(1.0, Number(compTuneIor.value) || 1.48)) * 100) / 100;
    if (compTuneIorVal) {
      const tag =
        v <= 1.05
          ? 'Air'
          : v <= 1.24
            ? 'Veil'
            : v <= 1.35
              ? 'Ice/Water'
              : v <= 1.45
                ? 'Wax/Gel'
                : v <= 1.56
                  ? 'Glass/Quartz'
                  : v <= 1.85
                    ? 'Crystal'
                    : 'Diamond';
      compTuneIorVal.textContent = `${v.toFixed(2)} · ${tag}`;
    }
  });
  compTuneIor?.addEventListener('change', () => {
    const v = Math.round(Math.min(2.4, Math.max(1.0, Number(compTuneIor.value) || 1.48)) * 100) / 100;
    commitLabComponentEdit(activeTuneComponent, (comp) => {
      if (comp.material === 'organic-sss') {
        comp.sssProfile = { ...(comp.sssProfile || {}), ior: v };
      } else if (comp.material === 'iridescent-pearl') {
        comp.materialProfile = { ...(comp.materialProfile || {}), iridescenceIOR: v };
      } else {
        comp.materialProfile = { ...(comp.materialProfile || {}), ior: v };
      }
    });
  });
  compTuneFresnel?.addEventListener('input', () => {
    const v = Math.min(1, Math.max(0, Number(compTuneFresnel.value) || 0));
    if (compTuneFresnelVal) compTuneFresnelVal.textContent = `${Math.round(v * 100)}%`;
  });
  compTuneFresnel?.addEventListener('change', () => {
    const v = Math.round(Math.min(1, Math.max(0, Number(compTuneFresnel.value) || 0)) * 100) / 100;
    commitLabComponentEdit(activeTuneComponent, (comp) => {
      comp.materialProfile = { ...(comp.materialProfile || {}), fresnelFalloff: v };
    });
  });
  compTuneTransmission?.addEventListener('input', () => {
    const v = Math.min(1, Math.max(0, Number(compTuneTransmission.value) || 0));
    if (compTuneTransmissionVal) compTuneTransmissionVal.textContent = `${Math.round(v * 100)}%`;
  });
  compTuneTransmission?.addEventListener('change', () => {
    const v = Math.round(Math.min(1, Math.max(0, Number(compTuneTransmission.value) || 0)) * 100) / 100;
    commitLabComponentEdit(activeTuneComponent, (comp) => {
      comp.materialProfile = { ...(comp.materialProfile || {}), transmission: v };
    });
  });
  compTuneThickness?.addEventListener('input', () => {
    const v = Math.min(6, Math.max(0, Number(compTuneThickness.value) || 0));
    if (compTuneThicknessVal) {
      compTuneThicknessVal.textContent = v <= 0.05 ? 'Thin-Wall' : `${v.toFixed(1)} Solid`;
    }
  });
  compTuneThickness?.addEventListener('change', () => {
    const v = Math.round(Math.min(6, Math.max(0, Number(compTuneThickness.value) || 0)) * 10) / 10;
    commitLabComponentEdit(activeTuneComponent, (comp) => {
      comp.materialProfile = { ...(comp.materialProfile || {}), thickness: v };
    });
  });
  compTuneDispersion?.addEventListener('input', () => {
    const v = Math.min(3, Math.max(0, Number(compTuneDispersion.value) || 0));
    if (compTuneDispersionVal) compTuneDispersionVal.textContent = v.toFixed(2);
  });
  compTuneDispersion?.addEventListener('change', () => {
    const v = Math.round(Math.min(3, Math.max(0, Number(compTuneDispersion.value) || 0)) * 100) / 100;
    commitLabComponentEdit(activeTuneComponent, (comp) => {
      comp.materialProfile = { ...(comp.materialProfile || {}), dispersion: v };
    });
  });

  // Interaction filter chips
  mount.querySelectorAll('[data-ifilter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      interactionFilter = btn.dataset.ifilter;
      selectedInteractionIdx = -1;
      mount.querySelectorAll('[data-ifilter]').forEach((b) => {
        b.classList.toggle('active', b.dataset.ifilter === interactionFilter);
      });
      renderInteractionsTable();
    });
  });

  function formatPickedAtomLabel(atom) {
    if (!atom || typeof atom !== 'object') return 'Atom';
    if (atom.label) return String(atom.label);
    const resPart = [atom.res_name || atom.resName || '', `${atom.chain ?? ''}:${atom.res_seq ?? atom.resSeq ?? ''}`]
      .filter(Boolean)
      .join(' ');
    const atomPart = atom.atom_name || atom.atomName || '';
    return atomPart ? `${resPart}.${atomPart}` : resPart || 'Atom';
  }

  function normalizeSsKind(ss) {
    const raw = String(ss || 'coil').toLowerCase();
    if (raw === 'helix' || raw === 'h') return 'helix';
    if (raw === 'sheet' || raw === 'e') return 'sheet';
    return 'coil';
  }

  function resolveSeqEntryByKey(rawKey) {
    if (!rawKey) return null;
    const direct = sequenceResidueMap.get(rawKey);
    if (direct) return direct;
    const norm = normalizeResidueKey(rawKey);
    if (!norm) return null;
    return sequenceResidueMap.get(norm) || null;
  }

  function resolveEntityMetaByKey(rawKey) {
    const seq = resolveSeqEntryByKey(rawKey);
    if (seq) return seq;
    const norm = normalizeResidueKey(rawKey);
    if (!norm) return null;
    const extra = typeof getExtraEntityMeta === 'function' ? getExtraEntityMeta(norm) : null;
    if (!extra || typeof extra !== 'object') return null;
    return {
      chain: String(extra.chain || 'A').trim() || 'A',
      res_seq: Number(extra.res_seq ?? extra.resSeq ?? 0),
      res_name: String(extra.res_name ?? extra.resName ?? 'LIG').trim() || 'LIG',
      source: extra.source || 'ligand',
    };
  }

  function applySelectedResiduesList(keys = [], { emit = true, scrollSelected = false } = {}) {
    const clean = [];
    const seen = new Set();
    for (const raw of Array.isArray(keys) ? keys : []) {
      const k = normalizeResidueKey(raw);
      if (k && !seen.has(k)) {
        seen.add(k);
        clean.push(k);
      }
    }
    selectedResiduesList = clean;
    selectedResiduesSet = seen;
    selectedSeqKey = clean.length > 0 ? clean[clean.length - 1] : null;
    if (selectedSeqKey) {
      const [selChain, selResSeqStr] = selectedSeqKey.split(':');
      const selResSeq = Number.parseInt(selResSeqStr, 10);
      if (selChain && Number.isFinite(selResSeq)) {
        mutationLabCtrl?.selectResidue?.(selChain, selResSeq);
      }
    }
    syncSequenceResidueClasses(scrollSelected);
    updateSequenceStatusBadge();
    residueSelectionCtrl?.sync();
    if (emit) {
      onResidueSelectionChange?.([...clean]);
    }
    return [...clean];
  }

  function toggleOrSelectResidueKey(rawKey, { shift = false, ctrl = false, allowToggleOff = true, emitSelectCallback = true } = {}) {
    const normKey = normalizeResidueKey(rawKey);
    if (!normKey) return null;
    let nextKeys;
    if (shift && lastClickedSeqKey && orderedSeqKeys.includes(lastClickedSeqKey) && orderedSeqKeys.includes(normKey)) {
      const idxA = orderedSeqKeys.indexOf(lastClickedSeqKey);
      const idxB = orderedSeqKeys.indexOf(normKey);
      const [lo, hi] = idxA <= idxB ? [idxA, idxB] : [idxB, idxA];
      const rangeKeys = orderedSeqKeys.slice(lo, hi + 1);
      if (multiSelectMode || ctrl) {
        const union = new Set(selectedResiduesList);
        for (const rk of rangeKeys) union.add(rk);
        nextKeys = [...union];
      } else {
        nextKeys = rangeKeys;
      }
    } else if (multiSelectMode || ctrl) {
      if (selectedResiduesSet.has(normKey)) {
        nextKeys = allowToggleOff
          ? selectedResiduesList.filter((k) => k !== normKey)
          : [...selectedResiduesList];
      } else {
        nextKeys = [...selectedResiduesList, normKey];
      }
    } else {
      nextKeys = [normKey];
    }
    lastClickedSeqKey = normKey;
    applySelectedResiduesList(nextKeys, { emit: true, scrollSelected: false });
    const entry = resolveSeqEntryByKey(normKey);
    if (emitSelectCallback && entry) {
      onSelectSequenceResidue?.(entry);
    }
    return entry;
  }

  function applyResidueOverrideAction(action = {}) {
    const ro = normalizeResidueOverrides(sceneAppearanceState.residueOverrides);
    const hiddenSet = new Set(ro.hidden);
    const sticksSet = new Set(ro.sticks);
    const hiddenSticksSet = new Set(ro.hiddenSticks);
    const colors = { ...(ro.colors || {}) };
    const actionKeys = (Array.isArray(action.keys) ? action.keys : [])
      .map((k) => normalizeResidueKey(k))
      .filter(Boolean);

    switch (action.type) {
      case 'hide': {
        for (const k of actionKeys) hiddenSet.add(k);
        break;
      }
      case 'show': {
        for (const k of actionKeys) hiddenSet.delete(k);
        break;
      }
      case 'isolate': {
        if (actionKeys.length === 0) return;
        const keep = new Set(actionKeys);
        const allKeys = orderedSeqKeys.length > 0
          ? orderedSeqKeys
          : [...sequenceResidueMap.keys()].map((k) => normalizeResidueKey(k)).filter(Boolean);
        hiddenSet.clear();
        for (const k of allKeys) {
          if (!keep.has(k)) hiddenSet.add(k);
        }
        break;
      }
      case 'show-all': {
        hiddenSet.clear();
        break;
      }
      case 'sticks-on': {
        for (const k of actionKeys) {
          sticksSet.add(k);
          hiddenSticksSet.delete(k);
          hiddenSet.delete(k);
        }
        break;
      }
      case 'sticks-off': {
        for (const k of actionKeys) {
          sticksSet.delete(k);
          hiddenSticksSet.add(k);
        }
        break;
      }
      case 'color': {
        const hex = String(action.color || '').trim();
        if (/^#[0-9a-fA-F]{6}$/.test(hex)) {
          for (const k of actionKeys) {
            colors[k] = hex.toLowerCase();
          }
        }
        break;
      }
      case 'color-reset': {
        for (const k of actionKeys) {
          delete colors[k];
        }
        break;
      }
      case 'reset-all': {
        sceneAppearanceState.residueOverrides = createDefaultResidueOverrides();
        emitSceneAppearanceChange();
        onResidueOverridesChange?.(normalizeResidueOverrides(sceneAppearanceState.residueOverrides));
        return;
      }
      default:
        return;
    }

    const nextOverrides = normalizeResidueOverrides({
      hidden: [...hiddenSet],
      sticks: [...sticksSet],
      hiddenSticks: [...hiddenSticksSet],
      colors,
    });
    sceneAppearanceState.residueOverrides = nextOverrides;
    emitSceneAppearanceChange();
    onResidueOverridesChange?.(nextOverrides);
  }

  function handleQuickSelectAction(kind) {
    if (kind === 'clear') {
      applySelectedResiduesList([], { emit: true });
      return;
    }
    const chains = Array.isArray(sequenceReport?.chains) ? sequenceReport.chains : [];
    if (kind === 'pocket') {
      const keys = [];
      for (const ch of chains) {
        for (const res of ch.residues || []) {
          if (res.is_pocket) {
            const k = normalizeResidueKey(`${res.chain}:${res.res_seq}`);
            if (k) keys.push(k);
          }
        }
      }
      applySelectedResiduesList(keys, { emit: true });
      return;
    }
    if (kind === 'contacts') {
      const keys = allInteractions
        .map((r) => normalizeResidueKey(`${r.chain}:${r.res_seq}`))
        .filter(Boolean);
      applySelectedResiduesList(keys, { emit: true });
      return;
    }
    if (kind === 'chain') {
      let targetChain = seqChainFilter !== 'ALL' ? seqChainFilter.toUpperCase() : null;
      if (!targetChain && selectedSeqKey) {
        const idx = selectedSeqKey.indexOf(':');
        if (idx > 0) targetChain = selectedSeqKey.slice(0, idx).toUpperCase();
      }
      if (!targetChain && chains[0]?.chain_id) {
        targetChain = String(chains[0].chain_id).toUpperCase();
      }
      const keys = [];
      for (const ch of chains) {
        for (const res of ch.residues || []) {
          if (String(res.chain || '').toUpperCase() === targetChain) {
            const k = normalizeResidueKey(`${res.chain}:${res.res_seq}`);
            if (k) keys.push(k);
          }
        }
      }
      applySelectedResiduesList(keys, { emit: true });
      return;
    }
    if (kind === 'invert') {
      const keys = orderedSeqKeys.filter((k) => !selectedResiduesSet.has(k));
      applySelectedResiduesList(keys, { emit: true });
    }
  }

  function togglePinResidueLabels(keys) {
    const list = Array.isArray(keys) ? keys.map((k) => normalizeResidueKey(k) || String(k)).filter(Boolean) : [];
    if (list.length === 0) return false;
    const pinnedSet = new Set(residueLabelConfig.pinnedKeys);
    const allAlreadyPinned = list.every((k) => pinnedSet.has(k));
    if (allAlreadyPinned) {
      for (const k of list) pinnedSet.delete(k);
    } else {
      for (const k of list) pinnedSet.add(k);
      if (residueLabelConfig.scope === 'off') {
        residueLabelConfig.scope = 'pinned';
      }
    }
    residueLabelConfig.pinnedKeys = [...pinnedSet];
    emitResidueLabelChange();
    return !allAlreadyPinned;
  }

  let viewerCtxMenuEl = null;
  let viewerCtxOutsideHandler = null;
  let viewerCtxKeyHandler = null;

  function hideViewerContextMenu() {
    if (viewerCtxMenuEl && viewerCtxMenuEl.parentNode) {
      viewerCtxMenuEl.parentNode.removeChild(viewerCtxMenuEl);
    }
    viewerCtxMenuEl = null;
    if (viewerCtxOutsideHandler && typeof document !== 'undefined') {
      document.removeEventListener('pointerdown', viewerCtxOutsideHandler, true);
      viewerCtxOutsideHandler = null;
    }
    if (viewerCtxKeyHandler && typeof document !== 'undefined') {
      document.removeEventListener('keydown', viewerCtxKeyHandler, true);
      viewerCtxKeyHandler = null;
    }
  }

  function showViewerContextMenu({ title = '', subtitle = '', clientX = 0, clientY = 0, items = [] } = {}) {
    hideViewerContextMenu();
    if (typeof document === 'undefined' || !Array.isArray(items) || items.length === 0) {
      return null;
    }
    const menu = document.createElement('div');
    menu.className = 'kite-ctx-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', title || '3D Viewer Actions');

    const headerHtml = title
      ? `<div class="kite-ctx-header"><span class="kite-ctx-title">${escapeHtml(title)}</span>${subtitle ? `<span class="kite-ctx-sub">${escapeHtml(subtitle)}</span>` : ''}</div>`
      : '';
    const bodyHtml = items
      .map((item, idx) => {
        if (item.separator) return '<div class="kite-ctx-sep" role="separator"></div>';
        const dis = item.disabled ? ' disabled' : '';
        const kbd = item.shortcut ? `<span class="kite-ctx-kbd">${escapeHtml(item.shortcut)}</span>` : '';
        const activeMark = item.checked ? '<span class="kite-ctx-check">&#10003;</span>' : '';
        return `<button type="button" class="kite-ctx-item" role="menuitem" data-ctx-idx="${idx}"${dis}><span>${activeMark}${escapeHtml(item.label)}</span>${kbd}</button>`;
      })
      .join('');
    menu.innerHTML = `${headerHtml}${bodyHtml}`;

    const hostParent = document.body || mount;
    hostParent.appendChild(menu);

    const vw = typeof window !== 'undefined' ? window.innerWidth || 1280 : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight || 800 : 800;
    const rect = menu.getBoundingClientRect ? menu.getBoundingClientRect() : { width: 220, height: 240 };
    const w = Math.max(180, rect.width || 220);
    const h = Math.max(80, rect.height || 240);
    const left = Math.max(8, Math.min(Number(clientX) || 0, vw - w - 8));
    const top = Math.max(8, Math.min(Number(clientY) || 0, vh - h - 8));
    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;

    menu.querySelectorAll('[data-ctx-idx]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation?.();
        const idx = Number(btn.dataset.ctxIdx);
        const entry = items[idx];
        hideViewerContextMenu();
        if (entry && !entry.disabled && typeof entry.onClick === 'function') {
          entry.onClick();
        }
      });
    });

    viewerCtxOutsideHandler = (ev) => {
      if (!viewerCtxMenuEl) return;
      const t = ev?.target;
      if (t && typeof viewerCtxMenuEl.contains === 'function' && viewerCtxMenuEl.contains(t)) {
        return;
      }
      hideViewerContextMenu();
    };
    viewerCtxKeyHandler = (ev) => {
      if (ev?.key === 'Escape') {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        hideViewerContextMenu();
      }
    };
    document.addEventListener('pointerdown', viewerCtxOutsideHandler, true);
    document.addEventListener('keydown', viewerCtxKeyHandler, true);
    viewerCtxMenuEl = menu;
    return menu;
  }

  residueSelectionCtrl = createResidueSelectionController({
    mount,
    escapeHtml,
    getResidueMeta: (k) => resolveEntityMetaByKey(k),
    getSelectedKeys: () => selectedResiduesList,
    getOverrides: () => sceneAppearanceState.residueOverrides,
    getMultiSelect: () => multiSelectMode,
    onSetMultiSelect: (next) => {
      multiSelectMode = Boolean(next);
    },
    onQuickSelect: handleQuickSelectAction,
    onDeselectKey: (k) => {
      const nk = normalizeResidueKey(k);
      applySelectedResiduesList(
        selectedResiduesList.filter((item) => item !== nk),
        { emit: true }
      );
    },
    onOverrideAction: applyResidueOverrideAction,
    onPinLabels: (keys) => {
      togglePinResidueLabels(keys);
    },
    onFocusSelected: (keys) => {
      const list = Array.isArray(keys) ? keys : selectedResiduesList;
      if (list.length === 0) return;
      if (onFocusResidues) {
        onFocusResidues([...list]);
      } else {
        const last = resolveSeqEntryByKey(list[list.length - 1]);
        if (last) (onDoubleClickSequenceResidue || onSelectSequenceResidue)?.(last);
      }
    },
  });
  residueSelectionCtrl.bind();

  mutationLabCtrl = createMutationLabController({
    root: mount,
    onMutateResidue,
    onRunAlanineScan,
    onClearOverlay: onClearMutationOverlay,
    onFocusResidue: (chain, resSeq) => (onDoubleClickSequenceResidue || onSelectSequenceResidue)?.({ chain, res_seq: resSeq }),
    onLoadRegisteredMutant,
    onSaveMutantPdb,
    onExportCsv: onExportDiscoveryCsv,
  });

  pocketHunterCtrl = createPocketHunterController({
    root: mount,
    onDiscoverPockets,
    onFocusPocket,
    onSendPocketToGridBox,
    onTogglePocketOverlay,
  });

  medchemLabCtrl = createMedchemLabController({
    root: mount,
    onAnalyzeMedchem,
    onMutateRgroup,
    onPreviewAnalog3d: onPreviewRgroup3d,
    onClearAnalog3d: onClearRgroup3d,
    onSaveAnalogSdf,
    onRegisterAnalogLibrary,
    onFocusCoords: onFocusDiscoveryCoords,
  });

  pharmacophoreCtrl = createPharmacophoreController({
    root: mount,
    onExtractPharmacophore,
    onScreenLibrary: onScreenPharmacophore,
    onToggleOverlay: onTogglePharmacophoreOverlay,
    onFocusFeature: (f) => f?.coords && onFocusDiscoveryCoords?.(f.coords),
    onSendHitsToBatch: onSendPharmacophoreHitsToBatch,
  });

  if (!isWebEdition) {
    const showDiscoveryToast = (msg, level) => {
      if (level === 'error' && errorBanner) {
        errorBanner.textContent = String(msg || 'Analysis error');
        errorBanner.style.display = 'block';
      }
    };

    densityStudioCtrl = createDensityStudioController({
      rootEl: mount,
      getComplexId: () => getActiveComplexId?.() || complexSelect?.value || '',
      getCandidatePoses: () => (typeof getActiveCandidatePoses === 'function' ? getActiveCandidatePoses() : []),
      onLoadDensityMap,
      onRecontourDensityMap,
      onToggleDensityOverlay,
      onInvalidateDensity,
      onToast: showDiscoveryToast,
    });

    hydrositeCtrl = createHydrositeController({
      rootEl: mount,
      getComplexId: () => getActiveComplexId?.() || complexSelect?.value || '',
      getMdSessionId: () => getActiveMdSessionId?.() || null,
      onAnalyzeHydrosite,
      onToggleHydrositeOverlay,
      onInvalidateHydrosite,
      onToast: showDiscoveryToast,
    });

    trustShieldCtrl = createTrustShieldController({
      rootEl: mount,
      getComplexId: () => getActiveComplexId?.() || complexSelect?.value || '',
      getCandidatePoses: () => (typeof getActiveCandidatePoses === 'function' ? getActiveCandidatePoses() : []),
      onAnalyzePoseStrain,
      onAnalyzeProtonationSensitivity,
      onToggleStrainOverlay,
      onToast: showDiscoveryToast,
    });
  }

  function updateSequenceStatusBadge() {
    const displayKey = hoveredSeqKey || selectedSeqKey;
    if (displayKey) {
      const res = resolveEntityMetaByKey(displayKey);
      const baseLabel = res ? `${res.res_name} ${res.chain}:${res.res_seq}` : displayKey;
      const label =
        !hoveredSeqKey && selectedResiduesList.length > 1
          ? `${baseLabel} (+${selectedResiduesList.length - 1})`
          : baseLabel;
      seqStatusBadge.textContent = label;
      seqStatusBadge.className = hoveredSeqKey ? 'kite-badge accent' : 'kite-badge ok';
      return;
    }
    const total = sequenceReport?.total_residues ?? sequenceResidueMap.size;
    const pocket = sequenceReport?.pocket_residue_count ?? 0;
    seqStatusBadge.textContent = `${total} res · ${pocket} pocket`;
    seqStatusBadge.className = `kite-badge ${pocket > 0 ? 'accent' : ''}`;
  }

  function syncSequenceResidueClasses(scrollSelected = false) {
    const ro = normalizeResidueOverrides(sceneAppearanceState.residueOverrides);
    const hiddenSet = new Set(ro.hidden);
    const sticksSet = new Set(ro.sticks);
    const colors = ro.colors || {};
    sequenceResiduesEl.querySelectorAll('.kite-seq-res').forEach((btn) => {
      const key = btn.dataset.seqKey;
      const normKey = normalizeResidueKey(key) || key;
      const isSelected = selectedResiduesSet.has(normKey) || Boolean(selectedSeqKey && key === selectedSeqKey);
      const isHovered = Boolean(hoveredSeqKey && (key === hoveredSeqKey || normKey === normalizeResidueKey(hoveredSeqKey)));
      const isHidden = hiddenSet.has(normKey);
      const hasSticks = sticksSet.has(normKey);
      const ovColor = colors[normKey] || '';
      btn.classList.toggle('active', isSelected);
      btn.classList.toggle('is-selected', isSelected);
      btn.classList.toggle('hovered', isHovered);
      btn.classList.toggle('is-hidden', isHidden);
      btn.classList.toggle('has-sticks', hasSticks);
      const ovBar = btn.querySelector('.kite-seq-ov-color');
      if (ovColor) {
        if (ovBar) {
          ovBar.style.background = ovColor;
          ovBar.style.display = 'block';
        }
      } else if (ovBar) {
        ovBar.style.display = 'none';
      }
      if (scrollSelected && isSelected) {
        btn.scrollIntoView?.({ block: 'nearest', inline: 'center' });
      }
    });
  }

  function renderSequenceStrip() {
    const chains = Array.isArray(sequenceReport?.chains) ? sequenceReport.chains : [];
    if (!chains.length) {
      sequenceResiduesEl.innerHTML = '<span class="kite-seq-empty">No sequence residues available for current complex.</span>';
      updateSequenceStatusBadge();
      return;
    }

    const q = seqSearchQuery;
    const visibleChains = seqChainFilter === 'ALL'
      ? chains
      : chains.filter((c) => c.chain_id === seqChainFilter);
    const showChainTags = seqChainFilter === 'ALL' && visibleChains.length > 1;
    const ro = normalizeResidueOverrides(sceneAppearanceState.residueOverrides);
    const hiddenSet = new Set(ro.hidden);
    const sticksSet = new Set(ro.sticks);
    const colors = ro.colors || {};
    const fragments = [];

    for (const ch of visibleChains) {
      const residues = Array.isArray(ch.residues) ? ch.residues : [];
      const filtered = residues.filter((res) => {
        if (seqPocketOnly && !res.is_pocket) return false;
        if (!q) return true;
        const seqStr = String(res.res_seq);
        const name3 = String(res.res_name || '').toLowerCase();
        const code1 = String(res.code1 || '').toLowerCase();
        const combo = `${res.chain}:${seqStr}`.toLowerCase();
        const resCombo = `${name3}${seqStr}`;
        return (
          seqStr.includes(q) ||
          name3.includes(q) ||
          code1 === q ||
          combo.includes(q) ||
          resCombo.includes(q)
        );
      });
      if (!filtered.length) continue;
      if (showChainTags) {
        fragments.push(`<span class="kite-seq-chain-tag">${escapeHtml(ch.chain_id)}</span>`);
      }
      for (const res of filtered) {
        const ss = normalizeSsKind(res.ss);
        const key = `${res.chain}:${res.res_seq}`;
        const normKey = normalizeResidueKey(key) || key;
        const showTick = res.res_seq === 1 || res.res_seq % 10 === 0;
        const isSelected = selectedResiduesSet.has(normKey) || Boolean(selectedSeqKey && key === selectedSeqKey);
        const isHovered = Boolean(hoveredSeqKey && key === hoveredSeqKey);
        const isHidden = hiddenSet.has(normKey);
        const hasSticks = sticksSet.has(normKey);
        const ovColor = colors[normKey] || '';
        const title = `${res.res_name} ${key} (${ss}${res.is_pocket ? ', 5Å pocket' : ''}${isHidden ? ', hidden' : ''})`;
        fragments.push(
          `<button type="button" class="kite-seq-res ss-${ss} ${res.is_pocket ? 'pocket' : ''} ${isSelected ? 'active is-selected' : ''} ${isHovered ? 'hovered' : ''} ${isHidden ? 'is-hidden' : ''} ${hasSticks ? 'has-sticks' : ''}" data-seq-chain="${escapeHtml(res.chain)}" data-seq-num="${res.res_seq}" data-seq-key="${escapeHtml(key)}" title="${escapeHtml(title)}">` +
            `<span class="kite-seq-tick">${showTick ? escapeHtml(String(res.res_seq)) : ''}</span>` +
            `<span class="kite-seq-code">${escapeHtml(res.code1 || '?')}</span>` +
            `${res.is_pocket ? '<span class="kite-seq-dot"></span>' : ''}` +
            `<span class="kite-seq-ss ss-${ss}"></span>` +
            `<span class="kite-seq-ov-color" style="${ovColor ? `background:${escapeHtml(ovColor)};display:block;` : 'display:none;'}"></span>` +
          `</button>`
        );
      }
    }

    if (!fragments.length) {
      sequenceResiduesEl.innerHTML = '<span class="kite-seq-empty">No residues match current filter.</span>';
      updateSequenceStatusBadge();
      return;
    }

    sequenceResiduesEl.innerHTML = fragments.join('');
    updateSequenceStatusBadge();

    sequenceResiduesEl.querySelectorAll('.kite-seq-res').forEach((btn) => {
      const key = btn.dataset.seqKey;
      const res = sequenceResidueMap.get(key);
      if (!res) return;
      btn.addEventListener('mouseenter', () => {
        hoveredSeqKey = key;
        syncSequenceResidueClasses(false);
        updateSequenceStatusBadge();
        onHoverSequenceResidue?.(res);
      });
      btn.addEventListener('mouseleave', () => {
        if (hoveredSeqKey === key) hoveredSeqKey = null;
        syncSequenceResidueClasses(false);
        updateSequenceStatusBadge();
        onHoverSequenceResidue?.(null);
      });
      btn.addEventListener('click', (ev) => {
        toggleOrSelectResidueKey(key, {
          shift: Boolean(ev?.shiftKey),
          ctrl: Boolean(ev?.ctrlKey || ev?.metaKey),
          allowToggleOff: true,
          emitSelectCallback: true,
        });
      });
      btn.addEventListener('dblclick', (ev) => {
        ev?.preventDefault?.();
        onDoubleClickSequenceResidue?.(res);
      });
    });
  }

  function renderPendingMeasureBanner() {
    if (measurementMode === 'off') {
      measurePendingBanner.textContent =
        'Inspect mode · Select Distance 2pt, Angle 3pt, or Dihedral 4pt to pick atoms in 3D or below.';
      measurePendingBanner.classList.remove('active');
      return;
    }
    measurePendingBanner.classList.add('active');
    const pickedStr = pendingMeasureAtoms.map(formatPickedAtomLabel).join(', ');
    if (measurementMode === 'distance') {
      if (pendingMeasureAtoms.length === 0) {
        measurePendingBanner.textContent = 'Select 2 atoms in 3D or pick below';
      } else if (pendingMeasureAtoms.length === 1) {
        measurePendingBanner.textContent = `Picked: ${pickedStr} -> select 2nd atom`;
      } else {
        measurePendingBanner.textContent = `Measuring distance (${pickedStr})...`;
      }
    } else if (measurementMode === 'angle') {
      if (pendingMeasureAtoms.length === 0) {
        measurePendingBanner.textContent = 'Select 3 atoms in 3D (A - vertex B - C) or pick below';
      } else if (pendingMeasureAtoms.length === 1) {
        measurePendingBanner.textContent = `Picked: ${pickedStr} -> select 2nd (vertex) atom`;
      } else if (pendingMeasureAtoms.length === 2) {
        measurePendingBanner.textContent = `Picked: ${pickedStr} -> select 3rd atom`;
      } else {
        measurePendingBanner.textContent = `Measuring angle (${pickedStr})...`;
      }
    } else {
      if (pendingMeasureAtoms.length === 0) {
        measurePendingBanner.textContent = 'Select 4 atoms in 3D (A - B - C - D torsion) or pick below';
      } else if (pendingMeasureAtoms.length === 1) {
        measurePendingBanner.textContent = `Picked: ${pickedStr} -> select 2nd atom (B)`;
      } else if (pendingMeasureAtoms.length === 2) {
        measurePendingBanner.textContent = `Picked: ${pickedStr} -> select 3rd atom (C)`;
      } else if (pendingMeasureAtoms.length === 3) {
        measurePendingBanner.textContent = `Picked: ${pickedStr} -> select 4th atom (D)`;
      } else {
        measurePendingBanner.textContent = `Measuring dihedral (${pickedStr})...`;
      }
    }
  }

  function syncMeasurementControls() {
    const isAngle = measurementMode === 'angle';
    const isDihedral = measurementMode === 'dihedral';
    btnMeasureOff.classList.toggle('active', measurementMode === 'off');
    btnMeasureDist.classList.toggle('active', measurementMode === 'distance');
    btnMeasureAngle.classList.toggle('active', isAngle);
    btnMeasureDihedral?.classList.toggle('active', isDihedral);

    measureAtomC.disabled = !(isAngle || isDihedral);
    measureAtomC.style.display = isAngle || isDihedral ? '' : 'none';
    if (measureAtomD) {
      measureAtomD.disabled = !isDihedral;
      measureAtomD.style.display = isDihedral ? '' : 'none';
    }
    measureManualRow.classList.toggle('angle-mode', isAngle);
    measureManualRow.classList.toggle('dihedral-mode', isDihedral);

    const atoms = Array.isArray(sequenceReport?.selectable_atoms)
      ? sequenceReport.selectable_atoms
      : [];
    const needed = isDihedral ? 4 : isAngle ? 3 : 2;
    btnMeasureAdd.disabled = atoms.length < needed;
    renderPendingMeasureBanner();
  }

  function populateSelectableAtoms(atoms) {
    const list = Array.isArray(atoms) ? atoms : [];
    const prevA = measureAtomA.value;
    const prevB = measureAtomB.value;
    const prevC = measureAtomC.value;
    const prevD = measureAtomD ? measureAtomD.value : '';
    const validKeys = new Set(list.map((a) => a.atom_key));

    const optionsHtml = list.length
      ? list
          .map(
            (a) =>
              `<option value="${escapeHtml(a.atom_key)}">${escapeHtml(
                a.label || formatPickedAtomLabel(a)
              )}</option>`
          )
          .join('')
      : '<option value="">No atoms loaded</option>';

    measureAtomA.innerHTML = optionsHtml;
    measureAtomB.innerHTML = optionsHtml;
    measureAtomC.innerHTML = optionsHtml;
    if (measureAtomD) measureAtomD.innerHTML = optionsHtml;

    if (list.length > 0) {
      measureAtomA.value = validKeys.has(prevA) ? prevA : list[0].atom_key;
      measureAtomB.value = validKeys.has(prevB)
        ? prevB
        : list[Math.min(1, list.length - 1)].atom_key;
      measureAtomC.value = validKeys.has(prevC)
        ? prevC
        : list[Math.min(2, list.length - 1)].atom_key;
      if (measureAtomD) {
        measureAtomD.value = validKeys.has(prevD)
          ? prevD
          : list[Math.min(3, list.length - 1)].atom_key;
      }
    }
  }

  function renderMeasurementsTable() {
    const tbody = mount.querySelector('#measurements-tbody');
    measurementsCountBadge.textContent = String(measurementsList.length);
    measurementsCountBadge.className = `kite-badge ${measurementsList.length > 0 ? 'ok' : ''}`;
    if (btnMeasureExportCsv) {
      btnMeasureExportCsv.disabled = measurementsList.length === 0;
    }
    syncResidueLabelControls();

    if (!measurementsList.length) {
      tbody.innerHTML =
        '<tr><td colspan="4" class="kite-empty-row">No geometry measurements yet. Pick atoms in 3D or select below.</td></tr>';
      return;
    }

    tbody.innerHTML = measurementsList
      .map((m) => {
        const rawKind = String(m.kind || '').toLowerCase();
        const isDihedral = rawKind === 'dihedral';
        const isAngle = rawKind === 'angle';
        const kindLabel = isDihedral ? 'Dih' : isAngle ? 'Angle' : 'Dist';
        const kindCls = isDihedral ? 'dihedral' : isAngle ? 'angle' : 'dist';
        const numVal = Number(m.value);
        const valText = isDihedral
          ? (Math.abs(numVal) < 0.05 ? '0.0°' : `${numVal > 0 ? '+' : ''}${numVal.toFixed(1)}°`)
          : isAngle
            ? `${numVal.toFixed(1)}°`
            : `${numVal.toFixed(2)} Å`;
        const atomsText =
          Array.isArray(m.atoms) && m.atoms.length > 0
            ? m.atoms.map(formatPickedAtomLabel).join(isDihedral || isAngle ? ' – ' : ' ↔ ')
            : (m.label || '');
        return `
          <tr data-measurement-id="${escapeHtml(m.measurement_id)}">
            <td><span class="kite-kind-pill ${kindCls}">${kindLabel}</span></td>
            <td title="${escapeHtml(atomsText)}">${escapeHtml(atomsText)}</td>
            <td class="num">${escapeHtml(valText)}</td>
            <td class="num kite-measure-actions">
              <button type="button" class="kite-icon-btn" data-measure-focus="${escapeHtml(m.measurement_id)}" title="Focus atoms in 3D">◎</button>
              <button type="button" class="kite-icon-btn" data-measure-remove="${escapeHtml(m.measurement_id)}" title="Remove measurement">&times;</button>
            </td>
          </tr>
        `;
      })
      .join('');

    tbody.querySelectorAll('[data-measure-focus]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev?.stopPropagation?.();
        const mid = btn.dataset.measureFocus;
        const item = measurementsList.find((m) => m.measurement_id === mid);
        if (item) onFocusMeasurement?.(item);
      });
    });

    tbody.querySelectorAll('[data-measure-remove]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev?.stopPropagation?.();
        const mid = btn.dataset.measureRemove;
        onRemoveMeasurement?.(mid);
      });
    });
  }

  const handleCrystalOverlayToggle = () => {
    crystalOverlayVisible = !crystalOverlayVisible;
    sceneAppearanceState = normalizeSceneAppearance({
      ...sceneAppearanceState,
      components: {
        ...sceneAppearanceState.components,
        crystalLigand: {
          ...sceneAppearanceState.components.crystalLigand,
          visible: crystalOverlayVisible,
        },
      },
    });
    syncAppearanceControls();
    onToggleCrystalOverlay?.(crystalOverlayVisible);
  };
  btnToggleCrystalOverlay?.addEventListener('click', handleCrystalOverlayToggle);
  btnAnalyzeCrystalOverlay?.addEventListener('click', handleCrystalOverlayToggle);
  syncRedockingDisplay();

  btnFocusLigand.addEventListener('click', () => onFocusLigand?.());
  btnSendToStudio.addEventListener('click', () => onSendToStudio?.());
  btnSyncFromMolstar.addEventListener('click', () => onSyncFromMolstar?.());
  btnLevelStudioCamera?.addEventListener('click', () => onLevelStudioCamera?.());
  btnStudioFullView?.addEventListener('click', () => onStudioFullView?.());
  btnStudioPocketView?.addEventListener('click', () => onStudioPocketView?.());
  btnStudioRevealPocket?.addEventListener('click', () => onStudioRevealPocket?.());
  btnStudioRestoreCam?.addEventListener('click', () => onStudioRestorePreReveal?.());
  btnStudioRevealExposeLigand?.addEventListener('click', () => onStudioExposeLigandCavity?.());
  btnStudioRevealDismiss?.addEventListener('click', () => {
    if (studioRevealNotice) studioRevealNotice.style.display = 'none';
  });
  btnOpenBrowserStudio?.addEventListener('click', () => onOpenStudioInBrowser?.());
  btnCopyBrowserUrl?.addEventListener('click', async () => {
    const urlVal = studioBrowserUrlInput?.value || '';
    if (!urlVal) return;
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(urlVal);
        if (studioBrowserStatus) {
          studioBrowserStatus.textContent = 'Copied URL — open in Chrome or Edge with WebGPU.';
        }
        return;
      }
    } catch (_) {
      // fall back to text selection
    }
    studioBrowserUrlInput?.select?.();
  });

  function readBlenderConfigFromUI() {
    const manualPath = readOptionalText(blenderBinInput);
    return {
      engine: 'cycles',
      device: 'auto',
      width: 1920,
      height: 1080,
      samples: 64,
      denoise: true,
      transparent_bg: false,
      blender_bin_path: manualPath || detectedBlenderPath || null,
    };
  }

  blenderBinInput?.addEventListener('change', () => {
    onBlenderPathChange?.(readOptionalText(blenderBinInput));
  });
  btnBrowseBlenderBin?.addEventListener('click', async () => {
    const picked = await onBrowseBlenderBin?.();
    if (typeof picked === 'string' && picked.trim().length > 0 && blenderBinInput) {
      blenderBinInput.value = picked.trim();
      onBlenderPathChange?.(picked.trim());
    }
  });
  btnDetectBlender?.addEventListener('click', () => {
    onDetectBlender?.(readOptionalText(blenderBinInput));
  });
  btnOpenBlenderStudio?.addEventListener('click', () => {
    onOpenBlenderStudio?.();
  });
  btnBlenderOpenViewport?.addEventListener('click', () => {
    onRunBlenderRender?.('open_viewport');
  });

  // Sequence strip bar controls
  seqChainSelect.addEventListener('change', () => {
    seqChainFilter = seqChainSelect.value || 'ALL';
    renderSequenceStrip();
  });
  btnSeqPocketOnly.addEventListener('click', () => {
    seqPocketOnly = !seqPocketOnly;
    btnSeqPocketOnly.classList.toggle('active', seqPocketOnly);
    btnSeqPocketOnly.setAttribute('aria-pressed', String(seqPocketOnly));
    renderSequenceStrip();
  });
  seqSearchInput.addEventListener('input', () => {
    seqSearchQuery = String(seqSearchInput.value || '').trim().toLowerCase();
    renderSequenceStrip();
  });
  btnSeqToggle.addEventListener('click', () => {
    seqCollapsed = !seqCollapsed;
    sequenceStripBar.classList.toggle('collapsed', seqCollapsed);
    btnSeqToggle.textContent = seqCollapsed ? 'Show' : 'Hide';
    btnSeqToggle.setAttribute('aria-expanded', String(!seqCollapsed));
  });

  // Geometry measurement controls
  [btnMeasureOff, btnMeasureDist, btnMeasureAngle, btnMeasureDihedral].filter(Boolean).forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextMode = btn.dataset.measureMode || 'off';
      measurementMode = nextMode;
      pendingMeasureAtoms = [];
      syncMeasurementControls();
      onMeasurementModeChange?.(nextMode);
    });
  });

  btnMeasureClear.addEventListener('click', () => {
    pendingMeasureAtoms = [];
    renderPendingMeasureBanner();
    onClearMeasurements?.();
  });

  btnMeasureExportCsv?.addEventListener('click', async () => {
    if (!measurementsList.length) return;
    const csvEsc = (v) => {
      const s = String(v ?? '');
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const header = 'Type,Atom1,Atom2,Atom3,Atom4,Value,Unit';
    const rows = measurementsList.map((m) => {
      const atoms = Array.isArray(m.atoms) ? m.atoms.map(formatPickedAtomLabel) : [];
      return [
        m.kind || 'distance',
        atoms[0] || '',
        atoms[1] || '',
        atoms[2] || '',
        atoms[3] || '',
        Number.isFinite(Number(m.value)) ? Number(m.value).toFixed(3) : '',
        m.unit || (m.kind === 'distance' ? 'Å' : '°'),
      ]
        .map(csvEsc)
        .join(',');
    });
    const csvText = [header, ...rows].join('\n');
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(csvText);
      }
      const prevText = btnMeasureExportCsv.textContent;
      btnMeasureExportCsv.textContent = 'Copied!';
      setTimeout(() => {
        if (btnMeasureExportCsv) btnMeasureExportCsv.textContent = prevText || 'Copy CSV';
      }, 1400);
    } catch (_) {
      // Fallback: download CSV blob
      if (typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
        const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `kite_measurements_${activeReferenceComplexId || 'complex'}.csv`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    }
  });

  btnMeasureAdd.addEventListener('click', () => {
    const kind =
      measurementMode === 'dihedral'
        ? 'dihedral'
        : measurementMode === 'angle'
          ? 'angle'
          : 'distance';
    const atomKeys =
      kind === 'dihedral'
        ? [measureAtomA.value, measureAtomB.value, measureAtomC.value, measureAtomD?.value]
        : kind === 'angle'
          ? [measureAtomA.value, measureAtomB.value, measureAtomC.value]
          : [measureAtomA.value, measureAtomB.value];
    onAddManualMeasurement?.({ kind, atomKeys });
  });

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('keydown', (ev) => {
      if (ev?.key !== 'Escape' || measurementMode === 'off') return;
      const tag = String(ev?.target?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (pendingMeasureAtoms.length > 0) {
        pendingMeasureAtoms = [];
        renderPendingMeasureBanner();
        onMeasurementModeChange?.(measurementMode);
      } else {
        measurementMode = 'off';
        pendingMeasureAtoms = [];
        syncMeasurementControls();
        onMeasurementModeChange?.('off');
      }
    });
  }

  function readSuperposeRequestFromUI() {
    const cutoffRaw = parseFloat(superposePruneCutoff.value || '2.0');
    const refChain = String(superposeRefChain.value || '').trim();
    const mobChain = String(superposeMobChain.value || '').trim();
    return {
      reference_id: activeReferenceComplexId,
      mobile_id: superposeMobileSelect.value || activeReferenceComplexId,
      reference_chain: refChain || null,
      mobile_chain: mobChain || null,
      mode: superposeModeSelect.value || 'ca_sequence',
      iterative_prune: Boolean(superposePruneCheck.checked),
      prune_cutoff_angstrom: Number.isFinite(cutoffRaw) ? cutoffRaw : 2.0,
    };
  }

  function renderSuperposeResult() {
    const res = superposeResultState;
    if (!res) {
      superposeBadge.textContent = superposeBusy ? 'Aligning...' : 'Idle';
      superposeBadge.className = `kite-badge ${superposeBusy ? 'accent' : ''}`;
      btnSuperposeClear.disabled = true;
      btnSuperposeExportPdb.disabled = true;
      superposeOverlayControls.style.display = 'none';
      superposeMetricsEl.style.display = 'none';
      superposeMetricsEl.innerHTML = '';
      superposePairsWrap.style.display = 'none';
      superposePairsTbody.innerHTML = '';
      return;
    }

    superposeBadge.textContent = `${res.rmsd_angstrom.toFixed(2)} Å`;
    superposeBadge.className = `kite-badge ${res.rmsd_angstrom <= 2.5 ? 'ok' : 'accent'}`;
    btnSuperposeClear.disabled = false;
    btnSuperposeExportPdb.disabled = !res.aligned_pdb_text;
    superposeOverlayControls.style.display = 'flex';
    superposeMetricsEl.style.display = 'grid';
    superposeMetricsEl.innerHTML = `
      <div class="kite-superpose-metric">
        <span class="kite-superpose-metric-label">Core RMSD</span>
        <span class="kite-superpose-metric-val">${res.rmsd_angstrom.toFixed(2)} &Aring;</span>
      </div>
      <div class="kite-superpose-metric">
        <span class="kite-superpose-metric-label">TM-score</span>
        <span class="kite-superpose-metric-val">${res.tm_score.toFixed(3)}</span>
      </div>
      <div class="kite-superpose-metric">
        <span class="kite-superpose-metric-label">Aligned / Pruned</span>
        <span class="kite-superpose-metric-val">${res.aligned_residues} / ${res.pruned_residues}</span>
      </div>
      <div class="kite-superpose-metric">
        <span class="kite-superpose-metric-label">${escapeHtml(res.mobile_chain)} &rarr; ${escapeHtml(res.reference_chain)}</span>
        <span class="kite-superpose-metric-val">${res.seq_identity_pct.toFixed(1)}% id</span>
      </div>
    `;

    const warnMsg = Array.isArray(res.warnings) && res.warnings.length > 0 ? res.warnings[0] : '';
    superposeStatusEl.textContent =
      warnMsg ||
      `${res.mobile_id}:${res.mobile_chain} -> ${res.reference_id}:${res.reference_chain} · ${res.fitted_atom_pairs} atoms · all-pair RMSD ${res.all_pairs_rmsd_angstrom.toFixed(2)} Å`;

    const pairs = Array.isArray(res.pairs) ? [...res.pairs] : [];
    if (superposeSortByDeviation) {
      pairs.sort((a, b) => b.ca_distance_angstrom - a.ca_distance_angstrom);
    }
    superposeSortDevBtn.textContent = superposeSortByDeviation ? 'Highest Δ' : 'Sequence';
    superposeSortDevBtn.classList.toggle('active', superposeSortByDeviation);

    if (pairs.length > 0) {
      superposePairsWrap.style.display = 'block';
      superposePairsTbody.innerHTML = pairs
        .map(
          (p, idx) => `
          <tr class="kite-superpose-pair-row ${p.included_in_fit ? '' : 'kite-superpose-pruned-row'}" data-superpose-idx="${idx}">
            <td>${escapeHtml(p.ref_res_name)} ${escapeHtml(p.ref_chain)}:${p.ref_res_seq}</td>
            <td>${escapeHtml(p.mob_res_name)} ${escapeHtml(p.mob_chain)}:${p.mob_res_seq}</td>
            <td class="num">${p.ca_distance_angstrom.toFixed(2)}</td>
            <td>${p.included_in_fit ? '&#10003;' : 'Pruned'}</td>
          </tr>`
        )
        .join('');
      superposePairsTbody.querySelectorAll('tr[data-superpose-idx]').forEach((row) => {
        row.addEventListener('click', () => {
          const i = parseInt(row.dataset.superposeIdx || '-1', 10);
          if (i >= 0 && pairs[i]) {
            onFocusSuperposePair?.(pairs[i]);
          }
        });
      });
    } else {
      superposePairsWrap.style.display = 'none';
      superposePairsTbody.innerHTML = '';
    }
  }

  const handleSuperposeInputChange = () => {
    // KS-32: invalidate stale alignment result, 3D overlay, and PDB export whenever any alignment input changes.
    if (superposeResultState || superposeBusy) {
      onSuperposeInputsChange?.(readSuperposeRequestFromUI());
    }
  };
  superposeMobileSelect.addEventListener('change', handleSuperposeInputChange);
  superposeRefChain.addEventListener('input', handleSuperposeInputChange);
  superposeRefChain.addEventListener('change', handleSuperposeInputChange);
  superposeMobChain.addEventListener('input', handleSuperposeInputChange);
  superposeMobChain.addEventListener('change', handleSuperposeInputChange);
  superposeModeSelect.addEventListener('change', handleSuperposeInputChange);
  superposePruneCheck.addEventListener('change', handleSuperposeInputChange);
  superposePruneCutoff.addEventListener('input', handleSuperposeInputChange);
  superposePruneCutoff.addEventListener('change', handleSuperposeInputChange);

  btnSuperposeRun.addEventListener('click', () => {
    onRunSuperpose?.(readSuperposeRequestFromUI());
  });
  btnSuperposeClear.addEventListener('click', () => {
    onClearSuperpose?.();
  });
  btnSuperposeExportPdb.addEventListener('click', () => {
    onExportAlignedPdb?.();
  });
  btnSuperposeUploadMobile.addEventListener('click', () => superposeMobileFileInput.click());
  superposeMobileFileInput.addEventListener('change', async () => {
    const file = superposeMobileFileInput.files?.[0];
    if (file) {
      const parsed = await readBrowserFile(file);
      if (parsed) await onUploadMobileReceptor?.(parsed);
    }
    superposeMobileFileInput.value = '';
  });

  const emitSuperposeStyle = () => {
    const opacityVal = Math.min(1, Math.max(0.2, parseFloat(superposeOverlayOpacity.value || '0.88')));
    superposeOverlayOpacityVal.textContent = opacityVal.toFixed(2);
    onSuperposeStyleChange?.({
      visible: Boolean(superposeOverlayVisible.checked),
      colorHex: superposeOverlayColor.value || '#d97706',
      opacity: opacityVal,
    });
  };
  superposeOverlayVisible.addEventListener('change', emitSuperposeStyle);
  superposeOverlayColor.addEventListener('input', emitSuperposeStyle);
  superposeOverlayOpacity.addEventListener('input', emitSuperposeStyle);

  superposeSortDevBtn.addEventListener('click', () => {
    superposeSortByDeviation = !superposeSortByDeviation;
    renderSuperposeResult();
  });

  // Presets & Studio actions
  mount.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = btn.dataset.preset;
      syncPresetButtons(p);
      onPresetChange?.(p, { applyVisibility: Boolean(studioPresetApplyVis?.checked) });
    });
  });

  poseBtn.addEventListener('click', () => {
    const count = Math.max(5, Math.min(600, parseInt(poseCountInput.value || '60', 10)));
    onTogglePoseStream?.(count);
  });

  benchBtn.addEventListener('click', () => onRunBench?.());
  pngBtn.addEventListener('click', () => {
    if (typeof onRenderHighResStudioPng === 'function') {
      studioPngModal.open(onGetStudioPngCapabilities?.());
    } else {
      onExportPng?.();
    }
  });
  mount.querySelector('#btn-pub-figure')?.addEventListener('click', () => {
    pubFigureModal.open();
  });
  glbBtn.addEventListener('click', () => onExportGlb?.());
  const onlineHubCtrl = createOnlineHubController({
    root: mount,
    onFetchStructure: onFetchOnlineStructure,
    onFetchLigand: onFetchOnlineLigand,
    onSearchChembl: onSearchChemblActives,
  });
  onlineDbBtn?.addEventListener('click', () => onlineHubCtrl.open());
  mount.querySelector('#btn-welcome-online-db')?.addEventListener('click', () => onlineHubCtrl.open());
  btnDockOpenOnlineHub?.addEventListener('click', () => onlineHubCtrl.open('pubchem'));

  let quickLigBusy = false;
  function setQuickLigandStatus(msg, kind = 'info') {
    if (!dockQuickLigandStatus) return;
    const text = String(msg || '').trim();
    if (!text) {
      dockQuickLigandStatus.style.display = 'none';
      dockQuickLigandStatus.textContent = '';
      dockQuickLigandStatus.className = 'kite-quick-lig-status';
      return;
    }
    dockQuickLigandStatus.style.display = 'block';
    dockQuickLigandStatus.textContent = text;
    dockQuickLigandStatus.className = `kite-quick-lig-status${
      kind === 'ok' ? ' is-ok' : kind === 'warn' ? ' is-warn' : kind === 'error' ? ' is-error' : ''
    }`;
  }

  function setQuickLigandControlsBusy(busy) {
    quickLigBusy = Boolean(busy);
    if (btnDockQuickLigandFetch) {
      btnDockQuickLigandFetch.disabled = quickLigBusy;
      btnDockQuickLigandFetch.textContent = quickLigBusy ? 'Fetching…' : 'Fetch 3D';
    }
    if (dockQuickLigandInput) dockQuickLigandInput.disabled = quickLigBusy;
    for (const chip of dockQuickLigandPresetBtns) {
      chip.disabled = quickLigBusy;
    }
  }

  async function runQuickLigandFetch(rawOverride = null) {
    if (quickLigBusy) return;
    const rawText = rawOverride !== null ? String(rawOverride) : String(dockQuickLigandInput?.value || '');
    if (rawOverride !== null && dockQuickLigandInput) {
      dockQuickLigandInput.value = rawText;
    }
    const { entries, truncatedCount } = parseQuickFetchQueries(rawText, {
      maxEntries: MAX_QUICK_LIGAND_BATCH,
    });
    if (entries.length === 0) {
      setQuickLigandStatus('Enter a PDB ID (e.g. 3sre), AlphaFold ID (P00519), drug name, CID, or SMILES.', 'warn');
      return;
    }
    const hasStructEntries = entries.some((e) => e.target_kind === 'structure');
    const hasLigEntries = entries.some((e) => e.target_kind === 'ligand');
    if (hasStructEntries && typeof onFetchOnlineStructure !== 'function') {
      setQuickLigandStatus('Online RCSB PDB / AlphaFold fetch is unavailable in this environment.', 'error');
      return;
    }
    if (hasLigEntries && typeof onFetchOnlineLigand !== 'function' && typeof onGenerate3dConformer !== 'function') {
      setQuickLigandStatus('Online PubChem fetch and offline 3D conformer generation are unavailable in this environment.', 'error');
      return;
    }

    setQuickLigandControlsBusy(true);
    const loadedStructures = [];
    const addedIds = [];
    let count3d = 0;
    let countOffline3d = 0;
    let count2d = 0;
    let failed = 0;
    let totalMs = 0;
    let lastErr = '';
    try {
      for (let idx = 0; idx < entries.length; idx += 1) {
        const entry = entries[idx];
        if (entry.target_kind === 'structure') {
          const dbName = entry.source === 'alphafold' ? 'AlphaFold DB' : 'RCSB PDB';
          setQuickLigandStatus(
            entries.length === 1
              ? `Fetching receptor "${entry.query}" from ${dbName}…`
              : `Fetching ${idx + 1}/${entries.length}: receptor "${entry.query}" from ${dbName}…`,
            'info'
          );
          try {
            const rep = await onFetchOnlineStructure({
              source: entry.source,
              query: entry.query,
            });
            totalMs += Number(rep?.compute_ms || 0);
            loadedStructures.push({
              id: rep?.resolved_id || entry.query,
              dbName,
              isAlphaFold: Boolean(rep?.is_alphafold || entry.source === 'alphafold'),
            });
          } catch (err) {
            failed += 1;
            lastErr = err?.message || String(err);
          }
          continue;
        }

        const ligReq = entry.label
          ? { query: entry.query, query_kind: entry.query_kind, label: entry.label }
          : { query: entry.query, query_kind: entry.query_kind };
        const disp = entry.label || entry.query;
        if (entry.query_kind === 'smiles' && typeof onGenerate3dConformer === 'function') {
          setQuickLigandStatus(
            entries.length === 1
              ? `Generating 3D conformer offline in pure Rust for "${disp}"…`
              : `Generating ${idx + 1}/${entries.length}: offline 3D conformer for "${disp}"…`,
            'info'
          );
          try {
            const rep = await onGenerate3dConformer({
              smiles: entry.query,
              name: entry.label || null,
              seed: 42,
              num_conformers: 5,
              add_explicit_hydrogens: true,
              add_to_library: true,
            });
            totalMs += Number(rep?.elapsed_ms ?? rep?.compute_ms ?? 0);
            const ids = Array.isArray(rep?.ligand_ids)
              ? rep.ligand_ids.filter(Boolean)
              : rep?.added_ligand_id
                ? [rep.added_ligand_id]
                : [];
            for (const lid of ids) addedIds.push(lid);
            count3d += Math.max(1, ids.length);
            countOffline3d += Math.max(1, ids.length);
            continue;
          } catch (err) {
            if (typeof onFetchOnlineLigand !== 'function') {
              failed += 1;
              lastErr = err?.message || String(err);
              continue;
            }
          }
        }
        setQuickLigandStatus(
          entries.length === 1
            ? `Fetching "${disp}" (3D SDF) from PubChem…`
            : `Fetching ${idx + 1}/${entries.length}: "${disp}" from PubChem…`,
          'info'
        );
        try {
          const rep = await onFetchOnlineLigand(ligReq);
          totalMs += Number(rep?.compute_ms || 0);
          const ids = Array.isArray(rep?.ligand_ids) ? rep.ligand_ids.filter(Boolean) : [];
          for (const lid of ids) addedIds.push(lid);
          if (rep?.is_3d_conformer) count3d += Math.max(1, ids.length || Number(rep?.added_count || 0));
          else count2d += Math.max(1, ids.length || Number(rep?.added_count || 0));
        } catch (err) {
          failed += 1;
          lastErr = err?.message || String(err);
        }
      }

      if (addedIds.length > 0 && dockWorkflowMode === 'single') {
        if (addedIds.length === 1) {
          dockTargetLigandId = addedIds[0];
          syncDockLigandSelector();
          notifyDockingSettingsChanged('target ligand fetched from PubChem');
        } else if (getSelectedLibraryIds().length > 1) {
          dockTargetLigandId = TARGET_SELECTED_LIBRARY_BATCH;
          syncDockLigandSelector();
          notifyDockingSettingsChanged('batch ligands fetched from PubChem');
        }
      }

      const truncNote = truncatedCount > 0 ? ` · ${truncatedCount} extra skipped (max ${MAX_QUICK_LIGAND_BATCH})` : '';
      if (loadedStructures.length > 0 || addedIds.length > 0) {
        if (failed === 0 && dockQuickLigandInput) {
          dockQuickLigandInput.value = '';
        }

        if (loadedStructures.length > 0 && addedIds.length === 0) {
          const idsTxt = loadedStructures.map((s) => s.id).join(', ');
          if (loadedStructures.length === 1 && failed === 0) {
            const s0 = loadedStructures[0];
            const afHint = s0.isAlphaFold ? ' · colored by pLDDT' : '';
            setQuickLigandStatus(
              `✓ Loaded receptor ${s0.id} (${s0.dbName}) in ${totalMs} ms${afHint}.${truncNote}`,
              'ok'
            );
          } else {
            const failNote = failed > 0 ? ` · ${failed} failed` : '';
            setQuickLigandStatus(
              `${failed > 0 ? '⚠' : '✓'} Loaded ${loadedStructures.length} receptor(s): ${idsTxt}${failNote}.${truncNote}`,
              failed > 0 ? 'warn' : 'ok'
            );
          }
        } else if (loadedStructures.length > 0 && addedIds.length > 0) {
          const idsTxt = loadedStructures.map((s) => s.id).join(', ');
          const targetHint = dockWorkflowMode === 'single' && addedIds.length === 1 ? ' · selected as Target Ligand' : '';
          const failNote = failed > 0 ? ` · ${failed} failed` : '';
          setQuickLigandStatus(
            `${count2d > 0 || failed > 0 ? '⚠' : '✓'} Loaded receptor ${idsTxt} + added ${addedIds.length} ligand(s)${targetHint}${failNote}.${truncNote}`,
            count2d > 0 || failed > 0 ? 'warn' : 'ok'
          );
        } else {
          const firstLig = entries.find((e) => e.target_kind === 'ligand');
          const firstLabel = firstLig?.label || firstLig?.query || 'ligand';
          if (entries.length === 1 && failed === 0) {
            if (count2d > 0 && count3d === 0) {
              setQuickLigandStatus(
                `⚠ Added ${firstLabel} as 2D fallback (flat Z=0 coords) in ${totalMs} ms — convert to 3D before docking.${truncNote}`,
                'warn'
              );
            } else {
              const targetHint = dockWorkflowMode === 'single' ? ' · selected as Target Ligand' : ' · added to Batch Library';
              setQuickLigandStatus(
                `✓ ${countOffline3d > 0 ? `Generated ${firstLabel} (Offline Pure-Rust 3D Conformer)` : `Added ${firstLabel} (3D SDF)`} in ${totalMs} ms${targetHint}.${truncNote}`,
                'ok'
              );
            }
          } else {
            const detailParts = [];
            if (count3d > 0) detailParts.push(`${count3d} 3D`);
            if (count2d > 0) detailParts.push(`${count2d} 2D fallback`);
            if (failed > 0) detailParts.push(`${failed} failed`);
            setQuickLigandStatus(
              `${count2d > 0 || failed > 0 ? '⚠' : '✓'} Added ${addedIds.length}/${entries.length} ligands (${detailParts.join(', ')})${truncNote}.`,
              count2d > 0 || failed > 0 ? 'warn' : 'ok'
            );
          }
        }
      } else {
        setQuickLigandStatus(lastErr || 'Online 3D fetch failed.', 'error');
      }
    } finally {
      setQuickLigandControlsBusy(false);
    }
  }

  btnDockQuickLigandFetch?.addEventListener('click', () => {
    void runQuickLigandFetch();
  });
  dockQuickLigandInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void runQuickLigandFetch();
    }
  });
  for (const chip of dockQuickLigandPresetBtns) {
    chip.addEventListener('click', () => {
      const q = chip.getAttribute?.('data-quick-lig') || chip.dataset?.quickLig || '';
      if (q) void runQuickLigandFetch(q);
    });
  }
  btnAiBridge?.addEventListener('click', () => onToggleAiBridge?.(!aiBridgeEnabled));

  // Local receptor & ligand library upload wiring
  btnUploadReceptor.addEventListener('click', () => inputReceptorFile.click());
  mount.querySelector('#btn-analyze-upload-receptor')?.addEventListener('click', () => inputReceptorFile.click());
  inputReceptorFile.addEventListener('change', async () => {
    const files = Array.from(inputReceptorFile.files || []);
    for (const file of files) {
      const parsed = await readBrowserFile(file);
      if (parsed) await onUploadReceptor?.(parsed);
    }
    inputReceptorFile.value = '';
  });

  btnUploadLigands.addEventListener('click', () => inputLigandFiles.click());
  inputLigandFiles.addEventListener('change', async () => {
    const files = Array.from(inputLigandFiles.files || []);
    if (files.length > 0) {
      const parsedList = [];
      for (const f of files) {
        const parsed = await readBrowserFile(f);
        if (parsed) parsedList.push(parsed);
      }
      if (parsedList.length > 0) {
        await onUploadLigands?.(parsedList);
      }
    }
    inputLigandFiles.value = '';
  });

  btnClearLigands.addEventListener('click', () => onClearLigands?.());

  ligandSelectAll.addEventListener('change', () => {
    const checked = Boolean(ligandSelectAll.checked);
    for (const item of ligandLibraryItems) {
      if (checked) selectedLigandIds.add(item.ligand_id);
      else selectedLigandIds.delete(item.ligand_id);
    }
    renderLigandLibrary();
  });

  dropzoneFiles.addEventListener('click', () => inputLigandFiles.click());
  btnWelcomeOpenReceptor?.addEventListener('click', () => inputReceptorFile.click());
  btnWelcomeAddLigands?.addEventListener('click', () => inputLigandFiles.click());
  btnWelcomeOpenProject?.addEventListener('click', () => onOpenProject?.());
  mount.querySelectorAll('[data-welcome-study]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const study = getSampleStudyById(btn.dataset.welcomeStudy);
      const sampleId = study?.complexId || btn.dataset.welcomeSample;
      if (!sampleId) return;
      Promise.resolve(onComplexChange?.(sampleId)).then(() => {
        if (!study) return;
        if (study.seedShowcaseBatch) {
          const { batchReport, triageMap } = buildCuratedTriageShowcaseStudy();
          applyTabVisuals('docking');
          onTabChange?.('docking');
          applyDockWorkflowMode('batch');
          applyBatchScreeningMode('single');
          if (cardDockBatch) cardDockBatch.hidden = false;
          hitTriageMap = normalizeTriageMap(triageMap);
          activeBatchTriageFilter = 'all';
          batchTriagePbValidOnly = false;
          if (batchTriagePbValidChk) batchTriagePbValidChk.checked = false;
          currentBatchReport = batchReport;
          selectedBatchLigandId = batchReport.results[0]?.ligand_id ?? null;
          if (batchProgressFill) batchProgressFill.style.width = '100%';
          if (batchStatusBadge) {
            batchStatusBadge.textContent = '4 showcase hits';
            batchStatusBadge.className = 'kite-badge ok';
          }
          if (batchStatusText) {
            batchStatusText.textContent =
              'Curated Showcase Study (2HYY · ABL1 Kinase) · Keep/Review/Reject, Pose Trust, SAR & .kiteproj ready';
          }
          renderBatchResultsTable();
          setTimeout(() => {
            cardDockBatch?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
          }, 120);
        } else {
          if (study.targetTab) {
            applyTabVisuals(study.targetTab);
            onTabChange?.(study.targetTab);
          }
          if (study.openPrepInspector) {
            setTimeout(() => {
              const drawer = mount.querySelector('#prep-atom-inspector-drawer');
              if (drawer) drawer.open = true;
            }, 350);
          }
        }
      }).catch(() => {});
    });
  });
  mount.querySelectorAll('[data-welcome-external-url]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const url = btn.getAttribute?.('data-welcome-external-url') || btn.dataset?.welcomeExternalUrl;
      if (!url) return;
      if (typeof onOpenExternalUrl === 'function') {
        Promise.resolve(onOpenExternalUrl(url)).catch(() => {});
      } else {
        globalThis.open?.(url, '_blank', 'noopener,noreferrer');
      }
    });
  });
  const btnWelcomeCopyBibtex = mount.querySelector('#btn-welcome-copy-bibtex');
  btnWelcomeCopyBibtex?.addEventListener('click', () => {
    const bibtex = [
      '@software{kite_studio_2026,',
      '  title   = {KITE Studio: An Apache-2.0 Cross-Platform Desktop Workbench for Molecular Docking, Structural and Molecular Dynamics Trajectory Analysis, and GPU-Accelerated Rendering},',
      '  author  = {Düzgün, Zekeriya},',
      '  year    = {2026},',
      '  license = {Apache-2.0},',
      '  doi     = {10.5281/zenodo.25691064},',
      '  url     = {https://github.com/zduzgun/KITE-STUDIO}',
      '}',
    ].join('\n');
    const flashCopied = () => {
      const prev = btnWelcomeCopyBibtex.textContent;
      btnWelcomeCopyBibtex.textContent = 'Copied!';
      setTimeout(() => {
        if (btnWelcomeCopyBibtex.textContent === 'Copied!') {
          btnWelcomeCopyBibtex.textContent = prev || 'Copy BibTeX';
        }
      }, 1600);
    };
    if (globalThis.navigator?.clipboard?.writeText) {
      Promise.resolve(globalThis.navigator.clipboard.writeText(bibtex)).then(flashCopied).catch(() => {});
    } else {
      flashCopied();
    }
  });
  welcomeSwitcherEl?.querySelectorAll('[data-welcome-scene]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextId = btn.dataset.welcomeScene;
      if (nextId) setWelcomeScene(nextId);
    });
  });
  welcomeSwitcherEl?.addEventListener('keydown', (e) => {
    const key = e?.key;
    if (key !== 'ArrowRight' && key !== 'ArrowLeft') return;
    e.preventDefault?.();
    const idx = WELCOME_SCENES.findIndex((s) => s.id === activeWelcomeSceneId);
    const dir = key === 'ArrowRight' ? 1 : -1;
    const nextIdx = (idx + dir + WELCOME_SCENES.length) % WELCOME_SCENES.length;
    const nextScene = WELCOME_SCENES[nextIdx];
    if (nextScene) {
      setWelcomeScene(nextScene.id);
      welcomeSwitcherEl.querySelector(`[data-welcome-scene="${nextScene.id}"]`)?.focus?.();
    }
  });
  if (welcomeOverlay) {
    welcomeOverlay.addEventListener('dragenter', (e) => {
      e.preventDefault();
      welcomeOverlay.classList.add('dragover');
    });
    welcomeOverlay.addEventListener('dragover', (e) => {
      e.preventDefault();
      welcomeOverlay.classList.add('dragover');
    });
    welcomeOverlay.addEventListener('dragleave', (e) => {
      if (e.target === welcomeOverlay) {
        welcomeOverlay.classList.remove('dragover');
      }
    });
    welcomeOverlay.addEventListener('drop', (e) => {
      e.preventDefault();
      welcomeOverlay.classList.remove('dragover');
      void handleDroppedOrSelectedFiles(e.dataTransfer?.files);
    });
  }
  dropzoneFiles.addEventListener('dragover', (ev) => {
    ev?.preventDefault?.();
    dropzoneFiles.classList.add('dragover');
  });
  dropzoneFiles.addEventListener('dragleave', () => {
    dropzoneFiles.classList.remove('dragover');
  });
  dropzoneFiles.addEventListener('drop', async (ev) => {
    ev?.preventDefault?.();
    dropzoneFiles.classList.remove('dragover');
    const files = ev?.dataTransfer?.files;
    if (files && files.length > 0) {
      await handleDroppedOrSelectedFiles(files);
    }
  });

  btnRunBatch.addEventListener('click', () => {
    if (interceptUninstalledSelectedEngine()) {
      return;
    }
    onRunBatchDocking?.();
  });
  btnCancelBatch.addEventListener('click', () => {
    onCancelBatchDocking?.();
  });
  btnExportCsv.addEventListener('click', () => onExportBatchCsv?.());
  btnExportAffinityCsv?.addEventListener('click', () => onExportBatchAffinityCsv?.());
  btnExportXlsx.addEventListener('click', () => onExportBatchXlsx?.());
  btnBatchRescoreTop?.addEventListener('click', () => {
    const topN = readNumericInput(batchRescoreTopNInput, 10);
    onRunBatchRescoreTop?.({
      batch_id: currentBatchReport?.batch_id || null,
      top_n_ligands: Math.max(1, Math.min(500, Math.trunc(topN))),
      affinity: affinityPanel.getAffinityConfig(true),
    });
  });

  btnBatchModeSingle?.addEventListener('click', () => applyBatchScreeningMode('single'));
  btnBatchModeMulti?.addEventListener('click', () => applyBatchScreeningMode('multi'));
  btnMultiAddReceptors?.addEventListener('click', () => inputReceptorFile.click());
  btnMultiClearReceptors?.addEventListener('click', () => {
    for (const id of multiPoolTargetIds) {
      dismissedMultiTargetIds.add(id);
    }
    multiPoolTargetIds.clear();
    multiSelectedTargetIds.clear();
    multiTargetLigandOverrides.clear();
    activeMultiLigandPickerComplexId = null;
    renderMultiTargetsTable();
    renderMultiTargetLigandPicker();
  });
  btnMultiLigPickerClose?.addEventListener('click', () => {
    activeMultiLigandPickerComplexId = null;
    renderMultiTargetsTable();
    renderMultiTargetLigandPicker();
  });
  btnMultiLigModeShared?.addEventListener('click', () => {
    if (!activeMultiLigandPickerComplexId) return;
    multiTargetLigandOverrides.delete(activeMultiLigandPickerComplexId);
    renderMultiTargetsTable();
    renderMultiTargetLigandPicker();
  });
  btnMultiLigModeCustom?.addEventListener('click', () => {
    if (!activeMultiLigandPickerComplexId) return;
    if (!multiTargetLigandOverrides.has(activeMultiLigandPickerComplexId)) {
      multiTargetLigandOverrides.set(
        activeMultiLigandPickerComplexId,
        new Set(getSelectedLibraryIds())
      );
    }
    renderMultiTargetsTable();
    renderMultiTargetLigandPicker();
  });
  btnMultiLigSelectAll?.addEventListener('click', () => {
    if (!activeMultiLigandPickerComplexId) return;
    multiTargetLigandOverrides.set(
      activeMultiLigandPickerComplexId,
      new Set(ligandLibraryItems.map((it) => it.ligand_id))
    );
    renderMultiTargetsTable();
    renderMultiTargetLigandPicker();
  });
  btnMultiLigSelectNone?.addEventListener('click', () => {
    if (!activeMultiLigandPickerComplexId) return;
    multiTargetLigandOverrides.set(activeMultiLigandPickerComplexId, new Set());
    renderMultiTargetsTable();
    renderMultiTargetLigandPicker();
  });
  multiLigPickerSearch?.addEventListener('input', () => {
    multiLigandPickerFilter = String(multiLigPickerSearch.value || '');
    renderMultiTargetLigandPicker();
  });
  multiTargetSelectAll?.addEventListener('change', () => {
    const checked = Boolean(multiTargetSelectAll.checked);
    for (const c of getVisibleMultiTargets()) {
      if (checked) multiSelectedTargetIds.add(c.id);
      else multiSelectedTargetIds.delete(c.id);
    }
    renderMultiTargetsTable();
  });
  btnRunMultiBatch?.addEventListener('click', () => {
    onRunMultiProteinBatch?.(getMultiProteinTargetsSelection());
  });
  btnCancelMultiBatch?.addEventListener('click', () => {
    onCancelMultiProteinBatch?.();
  });
  btnExportMultiCsv?.addEventListener('click', () => onExportMultiProteinCsv?.());
  btnExportMultiXlsx?.addEventListener('click', () => onExportMultiProteinXlsx?.());
  btnExportMultiBundle?.addEventListener('click', () => {
    const outCfg = campaignWizard?.getOutputConfig?.() || {};
    const campSpec = campaignWizard?.buildCampaignSpec?.({ enforceExplicitApoBox: false }) || null;
    onExportCampaignBundle?.({
      output: { ...outCfg, enabled: true },
      campaign: campSpec,
      pickFolderIfEmpty: true,
    });
  });
  btnMultiOpenBundleDir?.addEventListener('click', () => {
    if (lastCampaignBundleDir) onOpenOutputFolder?.(lastCampaignBundleDir);
  });

  // Mouse & keyboard draggable left inspector panel resizer
  const INSPECTOR_WIDTH_STORAGE_KEY = 'kite-studio.inspectorWidth';
  const INSPECTOR_DEFAULT_WIDTH = 376;
  const INSPECTOR_MIN_WIDTH = 280;
  const INSPECTOR_MAX_WIDTH = 760;
  let currentInspectorWidth = INSPECTOR_DEFAULT_WIDTH;
  let inspectorResizeRaf = null;

  function clampInspectorWidth(rawPx) {
    const num = Number(rawPx);
    if (!Number.isFinite(num)) return INSPECTOR_DEFAULT_WIDTH;
    const wsRect = workspaceEl?.getBoundingClientRect?.();
    const dynamicMax =
      wsRect && wsRect.width > 640
        ? Math.min(INSPECTOR_MAX_WIDTH, Math.max(360, Math.round(wsRect.width - 320)))
        : INSPECTOR_MAX_WIDTH;
    return Math.round(Math.max(INSPECTOR_MIN_WIDTH, Math.min(dynamicMax, num)));
  }

  function notifyLayoutResize() {
    const fire = () => {
      inspectorResizeRaf = null;
      onLayoutResize?.(currentInspectorWidth);
      try {
        if (typeof window !== 'undefined' && typeof Event !== 'undefined' && window.dispatchEvent) {
          window.dispatchEvent(new Event('resize'));
        }
      } catch {
        // Headless/mock test environment
      }
    };
    if (typeof requestAnimationFrame === 'function') {
      if (inspectorResizeRaf == null) {
        inspectorResizeRaf = requestAnimationFrame(fire);
      }
    } else {
      fire();
    }
  }

  function applyInspectorWidth(rawPx, { persist = true, notify = true } = {}) {
    currentInspectorWidth = clampInspectorWidth(rawPx);
    if (inspectorEl) {
      inspectorEl.style.width = `${currentInspectorWidth}px`;
    }
    if (workspaceEl?.style?.setProperty) {
      workspaceEl.style.setProperty('--kite-inspector-width', `${currentInspectorWidth}px`);
    }
    if (inspectorResizer) {
      inspectorResizer.setAttribute('aria-valuenow', String(currentInspectorWidth));
    }
    if (persist) {
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(INSPECTOR_WIDTH_STORAGE_KEY, String(currentInspectorWidth));
        }
      } catch {
        // Ignore storage errors
      }
    }
    if (notify) {
      notifyLayoutResize();
    }
    return currentInspectorWidth;
  }

  try {
    const storedW =
      typeof localStorage !== 'undefined' ? localStorage.getItem(INSPECTOR_WIDTH_STORAGE_KEY) : null;
    if (storedW) {
      applyInspectorWidth(Number(storedW), { persist: false, notify: false });
    } else {
      applyInspectorWidth(INSPECTOR_DEFAULT_WIDTH, { persist: false, notify: false });
    }
  } catch {
    applyInspectorWidth(INSPECTOR_DEFAULT_WIDTH, { persist: false, notify: false });
  }

  if (inspectorResizer) {
    let dragActive = false;
    let dragStartX = 0;
    let dragStartWidth = currentInspectorWidth;

    const handleDragMove = (ev) => {
      if (!dragActive) return;
      const clientX = Number(ev?.clientX);
      if (!Number.isFinite(clientX)) return;
      applyInspectorWidth(dragStartWidth + (clientX - dragStartX), {
        persist: false,
        notify: true,
      });
    };

    const handleDragEnd = () => {
      if (!dragActive) return;
      dragActive = false;
      inspectorResizer.classList.remove('dragging');
      if (typeof document !== 'undefined' && document.body?.classList) {
        document.body.classList.remove('kite-resizing-inspector');
      }
      if (typeof window !== 'undefined' && window.removeEventListener) {
        window.removeEventListener('pointermove', handleDragMove);
        window.removeEventListener('pointerup', handleDragEnd);
        window.removeEventListener('pointercancel', handleDragEnd);
        window.removeEventListener('mousemove', handleDragMove);
        window.removeEventListener('mouseup', handleDragEnd);
      }
      applyInspectorWidth(currentInspectorWidth, { persist: true, notify: true });
    };

    const handleDragStart = (ev) => {
      if (dragActive) return;
      if (typeof ev?.button === 'number' && ev.button !== 0) return;
      ev?.preventDefault?.();
      dragActive = true;
      dragStartX = Number(ev?.clientX) || 0;
      const rectW = inspectorEl?.getBoundingClientRect?.()?.width;
      dragStartWidth =
        Number.isFinite(rectW) && rectW >= INSPECTOR_MIN_WIDTH ? rectW : currentInspectorWidth;
      inspectorResizer.classList.add('dragging');
      if (typeof document !== 'undefined' && document.body?.classList) {
        document.body.classList.add('kite-resizing-inspector');
      }
      if (typeof window !== 'undefined' && window.addEventListener) {
        window.addEventListener('pointermove', handleDragMove);
        window.addEventListener('pointerup', handleDragEnd);
        window.addEventListener('pointercancel', handleDragEnd);
        window.addEventListener('mousemove', handleDragMove);
        window.addEventListener('mouseup', handleDragEnd);
      }
    };

    inspectorResizer.addEventListener('pointerdown', handleDragStart);
    inspectorResizer.addEventListener('mousedown', handleDragStart);
    inspectorResizer.addEventListener('dblclick', () => {
      applyInspectorWidth(INSPECTOR_DEFAULT_WIDTH, { persist: true, notify: true });
    });
    inspectorResizer.addEventListener('keydown', (ev) => {
      const key = ev?.key;
      if (key === 'ArrowLeft') {
        ev?.preventDefault?.();
        applyInspectorWidth(currentInspectorWidth - 24, { persist: true, notify: true });
      } else if (key === 'ArrowRight') {
        ev?.preventDefault?.();
        applyInspectorWidth(currentInspectorWidth + 24, { persist: true, notify: true });
      } else if (key === 'Home') {
        ev?.preventDefault?.();
        applyInspectorWidth(INSPECTOR_DEFAULT_WIDTH, { persist: true, notify: true });
      }
    });
  }

  campaignWizard = createCampaignWizardController({
    mount,
    escapeHtml,
    getComplexInventory: () => complexInventoryState,
    getVisibleMultiTargets,
    getSelectedTargetIds: () => multiSelectedTargetIds,
    setTargetChecked: (cid, checked) => {
      if (checked) multiSelectedTargetIds.add(cid);
      else multiSelectedTargetIds.delete(cid);
      renderMultiTargetsTable();
    },
    getTargetBoxMode: (cid) => multiTargetBoxModes.get(cid) || 'auto',
    setTargetBoxMode: (cid, mode) => {
      multiTargetBoxModes.set(cid, mode || 'auto');
      renderMultiTargetsTable();
    },
    getTargetBoxSummary: (cid) => multiTargetBoxSummaryMap.get(cid) || null,
    getActiveComplexId: () => activeReferenceComplexId,
    getLigandLibrary: () => ligandLibraryItems,
    getInspectorWidth: () => currentInspectorWidth,
    setInspectorWidth: (w) => applyInspectorWidth(w, { persist: false, notify: true }),
    getDockPipeline: () => dockPipeline,
    setDockPipeline: (pipe) => {
      dockUserTouchedPipeline = true;
      dockPipeline = pipe || 'dock';
      if (dockPipelineSelect) dockPipelineSelect.value = dockPipeline;
      syncDockProfileAndPipeline();
    },
    onMountEngineCardInStep4: (slotEl) => {
      if (!cardDockEngine) return;
      if (slotEl) {
        const alreadyMounted = cardDockEngine.classList.contains('in-wizard-step4') && cardDockEngine.parentNode === slotEl;
        cardDockEngine.classList.add('in-wizard-step4');
        if (typeof slotEl.appendChild === 'function' && cardDockEngine.parentNode !== slotEl) {
          slotEl.appendChild(cardDockEngine);
        }
        if (!alreadyMounted) {
          syncScorerChips();
          syncBatchEngineSummary();
        }
      } else {
        cardDockEngine.classList.remove('in-wizard-step4');
        if (
          cardDockEngineHome?.parentNode &&
          typeof cardDockEngineHome.parentNode.insertBefore === 'function' &&
          cardDockEngine.parentNode !== cardDockEngineHome.parentNode
        ) {
          cardDockEngineHome.parentNode.insertBefore(
            cardDockEngine,
            cardDockEngineHome.nextSibling || null
          );
        }
      }
    },
    getBatchEngineSummaryText: () => dockBatchEngineSummary?.textContent || '',
    onAddProteinsClick: () => inputReceptorFile?.click(),
    onAddLigandsClick: () => inputLigandFiles?.click(),
    onFocusProteinIn3D: (cid) => {
      if (cid) {
        onComplexChange?.(cid);
      }
    },
    onAutoBoxForProtein: (cid) => {
      if (cid && cid !== activeReferenceComplexId) onComplexChange?.(cid);
      onAutoGridBox?.(readNumericInput(padInput, 4.0));
    },
    onBlindBoxForProtein: (cid) => {
      if (cid && cid !== activeReferenceComplexId) onComplexChange?.(cid);
      onBlindGridBox?.(readNumericInput(padInput, 4.0));
    },
    onCustomBoxEdit: (cid, gb) => {
      if (cid) {
        multiTargetBoxSummaryMap.set(cid, {
          ...gb,
          box_mode: 'custom',
        });
        renderMultiTargetsTable();
      }
      onGridBoxChange?.({ ...gb, visible: true });
    },
    onResolveCampaign:
      typeof onResolveCampaign === 'function'
        ? (campSpec) =>
            onResolveCampaign({
              targets: getMultiProteinTargetsSelection(),
              campaign: campSpec,
            })
        : null,
    onSyncOverridesToWorkbench: (overrideMap, hasExplicit) => {
      multiTargetLigandOverrides.clear();
      if (hasExplicit && overrideMap instanceof Map) {
        for (const [cid, set] of overrideMap.entries()) {
          multiTargetLigandOverrides.set(cid, new Set(set));
        }
      }
      renderMultiTargetsTable();
      renderMultiTargetLigandPicker();
    },
    onLaunchCampaign: (campSpec) => {
      applyBatchScreeningMode('multi');
      return onRunMultiProteinBatch?.(getMultiProteinTargetsSelection(), { campaign: campSpec });
    },
    onExportCampaignFile: (payload) => onDownloadArtifact?.(payload),
    onPickOutputDir: () => onPickCampaignOutputDir?.(),
    onWizardToggle: (isOpen) => {
      panelDockingEl?.classList.toggle('wizard-active', Boolean(isOpen));
      if (!isOpen) {
        renderMultiTargetsTable();
        renderMultiTargetLigandPicker();
      }
    },
  });

  btnOpenBatchWizard?.addEventListener('click', () => {
    applyDockWorkflowMode('batch');
    applyBatchScreeningMode('multi');
    campaignWizard?.openWizard(1);
  });
  btnMultiOpenWizard?.addEventListener('click', () => {
    applyDockWorkflowMode('batch');
    applyBatchScreeningMode('multi');
    campaignWizard?.openWizard(1);
  });

  syncMultiTargetInventory();
  renderMultiTargetsTable();
  applyDockWorkflowMode('single');

  const diagram2dHost = mount.querySelector('#diagram-2d-host');
  const diagram2dDock = mount.querySelector('#diagram-2d-dock');
  const diagram2dDockResizer = mount.querySelector('#diagram-2d-dock-resizer');
  const diagram2dDockHead = mount.querySelector('.kite-d2-dock-head');
  const diagram2dDockHost = mount.querySelector('#diagram-2d-dock-host');
  const diagram2dBadge = mount.querySelector('#diagram-2d-badge');
  const diagram2dStatus = mount.querySelector('#diagram-2d-status');
  const diagram2dDockStatus = mount.querySelector('#diagram-2d-dock-status');
  const layerRibbonChk = mount.querySelector('#diagram-2d-layer-ribbon');
  const layerLinksChk = mount.querySelector('#diagram-2d-layer-links');
  const layerSolventChk = mount.querySelector('#diagram-2d-layer-solvent');
  const dockLayerRibbonChk = mount.querySelector('#diagram-2d-dock-layer-ribbon');
  const dockLayerLinksChk = mount.querySelector('#diagram-2d-dock-layer-links');
  const dockLayerSolventChk = mount.querySelector('#diagram-2d-dock-layer-solvent');
  const btnDiagram2dPrint85 = mount.querySelector('#btn-diagram-2d-print85');
  const btnDiagram2dDockPrint85 = mount.querySelector('#btn-diagram-2d-dock-print85');
  const btnDiagram2dExpand = mount.querySelector('#btn-diagram-2d-expand');

  function buildDiagram2dSvg(idPrefix = 'kd2-side', extra = {}) {
    return renderInteractionDiagram2dSvg(diagram2dReport, {
      themeId: extra.themeId || diagram2dThemeId,
      distanceMode: diagram2dDistanceMode,
      pinnedContactIds: diagram2dPinnedContacts,
      selectedContactId: diagram2dSelectedContactId,
      showBackboneRibbon: diagram2dShowBackbone,
      showPocketLinks: diagram2dShowPocketLinks,
      showSolventHalo: diagram2dShowSolventHalo,
      showWaterBridges: true,
      isExport: Boolean(extra.isExport),
      labelConfig: residueLabelConfig,
      activeFilter: diagram2dFilter,
      selectedResidueKey: selectedSeqKey,
      idPrefix,
    });
  }

  function bindDiagramHostEvents(hostEl) {
    if (!hostEl) return;
    bindInteractionDiagram2dEvents(hostEl, {
      getActiveFilter: () => diagram2dFilter,
      onFilterChange: (nextFilter) => {
        diagram2dFilter = nextFilter;
        renderDiagram2dViews();
      },
      onResidueHover: (payload) => {
        if (diagram2dStatus) {
          diagram2dStatus.textContent = payload
            ? payload.label
            : 'Click a residue or contact edge to focus in 3D and pin distances.';
        }
      },
      onContactHover: (c) => {
        if (diagram2dStatus) {
          diagram2dStatus.textContent = c
            ? `${c.resName}${c.resSeq}.${c.proteinAtom} ↔ ${c.ligandAtom} · ${c.dist} Å (click to focus & pin)`
            : 'Click a residue or contact edge to focus in 3D and pin distances.';
        }
      },
      onContactClick: (c) => {
        if (!c) return;
        diagram2dSelectedContactId = c.id;
        if (diagram2dPinnedContacts.has(c.id)) {
          diagram2dPinnedContacts.delete(c.id);
        } else {
          diagram2dPinnedContacts.add(c.id);
        }
        if (c.residueKey) {
          selectedSeqKey = c.residueKey;
          syncSequenceResidueClasses(true);
          updateSequenceStatusBadge();
        }
        if (diagram2dStatus) {
          const pinNote = diagram2dPinnedContacts.has(c.id) ? ' · Pinned' : '';
          diagram2dStatus.textContent = `${c.resName}${c.resSeq}.${c.proteinAtom} ↔ ${c.ligandAtom} (${c.dist} Å)${pinNote}`;
        }
        renderDiagram2dViews();
        onDiagram2dContactClick?.(c);
      },
      onWaterClick: (w) => {
        if (!w) return;
        if (diagram2dStatus) {
          diagram2dStatus.textContent = w.label || `HOH ${w.chain}:${w.resSeq}`;
        }
        onDiagram2dWaterClick?.(w);
      },
      onResidueClick: (payload) => {
        selectedSeqKey = payload.key;
        syncSequenceResidueClasses(true);
        updateSequenceStatusBadge();
        renderDiagram2dViews();
        if (onSelectSequenceResidue) {
          onSelectSequenceResidue({
            chain: payload.chain,
            res_seq: payload.resSeq,
            res_name: payload.resName,
          });
        } else {
          onFocusInteraction?.({
            chain: payload.chain,
            res_seq: payload.resSeq,
            res_name: payload.resName,
          });
        }
      },
    });
  }

  function setDiagram2dExportStatus(msg) {
    const text = String(msg || '');
    if (diagram2dStatus) diagram2dStatus.textContent = text;
    if (diagram2dDockStatus) diagram2dDockStatus.textContent = text;
  }

  function getDockStageHeight() {
    const stage = diagram2dDock?.parentElement;
    const measured = Number(stage?.clientHeight) || Number(stage?.getBoundingClientRect?.()?.height) || 0;
    if (measured > 0) return measured;
    return typeof globalThis.window?.innerHeight === 'number'
      ? Math.max(400, globalThis.window.innerHeight - 140)
      : 720;
  }

  function applyDiagram2dDockHeight(nextHeight) {
    const maxAllowed = Math.max(260, getDockStageHeight() - 20);
    const numeric = Number(nextHeight);
    const clamped = Math.max(
      MIN_D2_DOCK_HEIGHT,
      Math.min(maxAllowed, Number.isFinite(numeric) ? Math.round(numeric) : DEFAULT_D2_DOCK_HEIGHT)
    );
    diagram2dDockHeight = clamped;
    if (diagram2dDock) {
      diagram2dDock.style.height = `${clamped}px`;
    }
    return clamped;
  }

  function syncDiagram2dPrint85State() {
    for (const pBtn of [btnDiagram2dPrint85, btnDiagram2dDockPrint85]) {
      if (pBtn) {
        pBtn.classList.toggle('active', diagram2dPrint85mm);
        pBtn.setAttribute('aria-pressed', String(diagram2dPrint85mm));
      }
    }
    diagram2dHost?.classList?.toggle('is-print-85mm', diagram2dPrint85mm);
    diagram2dDockHost?.classList?.toggle('is-print-85mm', diagram2dPrint85mm);
  }

  function renderDiagram2dViews() {
    mount.querySelectorAll('.kite-d2-theme-btn[data-d2-theme]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.d2Theme === diagram2dThemeId);
    });
    mount.querySelectorAll('.kite-d2-dist-btn[data-d2-dist]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.d2Dist === diagram2dDistanceMode);
    });
    if (layerRibbonChk) layerRibbonChk.checked = diagram2dShowBackbone;
    if (dockLayerRibbonChk) dockLayerRibbonChk.checked = diagram2dShowBackbone;
    if (layerLinksChk) layerLinksChk.checked = diagram2dShowPocketLinks;
    if (dockLayerLinksChk) dockLayerLinksChk.checked = diagram2dShowPocketLinks;
    if (layerSolventChk) layerSolventChk.checked = diagram2dShowSolventHalo;
    if (dockLayerSolventChk) dockLayerSolventChk.checked = diagram2dShowSolventHalo;
    syncDiagram2dPrint85State();
    if (btnDiagram2dExpand) {
      btnDiagram2dExpand.textContent = diagram2dExpanded ? 'Collapse 2D' : 'Expand 2D';
      btnDiagram2dExpand.setAttribute('aria-expanded', String(diagram2dExpanded));
    }
    if (diagram2dDock) {
      diagram2dDock.style.display = diagram2dExpanded ? 'flex' : 'none';
      if (diagram2dExpanded) {
        applyDiagram2dDockHeight(diagram2dDockHeight);
      }
    }
    if (diagram2dBadge) {
      if (diagram2dReport && Array.isArray(diagram2dReport.residues)) {
        const hiddenN = Number(diagram2dReport.hidden_partner_count || 0);
        const extraTxt = hiddenN > 0 ? ` (+${hiddenN})` : '';
        const dg = Number(diagram2dReport.total_estimated_dg_kcal || 0);
        const scoreStr = Math.abs(dg).toFixed(1);
        diagram2dBadge.textContent = `${diagram2dReport.residues.length} res${extraTxt} · Contact Score ${scoreStr}`;
        diagram2dBadge.className = 'kite-badge ok';
      } else {
        diagram2dBadge.textContent = 'Standby';
        diagram2dBadge.className = 'kite-badge';
      }
    }
    if (diagram2dHost) {
      diagram2dHost.innerHTML = buildDiagram2dSvg('kd2-side');
      bindDiagramHostEvents(diagram2dHost);
    }
    if (diagram2dDockHost && diagram2dExpanded) {
      diagram2dDockHost.innerHTML = buildDiagram2dSvg('kd2-dock');
      bindDiagramHostEvents(diagram2dDockHost);
    } else if (diagram2dDockHost) {
      diagram2dDockHost.innerHTML = '';
    }
  }

  mount.querySelectorAll('.kite-d2-theme-btn[data-d2-theme]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.d2Theme || DEFAULT_DIAGRAM_2D_THEME_ID;
      if (DIAGRAM_2D_THEMES[next]) {
        diagram2dThemeId = next;
        renderDiagram2dViews();
        onDiagram2dThemeChange?.(diagram2dThemeId);
      }
    });
  });
  mount.querySelectorAll('.kite-d2-dist-btn[data-d2-dist]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.d2Dist;
      if (['off', 'polar', 'all'].includes(next)) {
        diagram2dDistanceMode = next;
        renderDiagram2dViews();
      }
    });
  });
  for (const [chk, setter] of [
    [layerRibbonChk, (v) => { diagram2dShowBackbone = v; }],
    [dockLayerRibbonChk, (v) => { diagram2dShowBackbone = v; }],
    [layerLinksChk, (v) => { diagram2dShowPocketLinks = v; }],
    [dockLayerLinksChk, (v) => { diagram2dShowPocketLinks = v; }],
    [layerSolventChk, (v) => { diagram2dShowSolventHalo = v; }],
    [dockLayerSolventChk, (v) => { diagram2dShowSolventHalo = v; }],
  ]) {
    chk?.addEventListener('change', () => {
      setter(Boolean(chk.checked));
      renderDiagram2dViews();
    });
  }
  const togglePrint85 = () => {
    diagram2dPrint85mm = !diagram2dPrint85mm;
    renderDiagram2dViews();
  };
  btnDiagram2dPrint85?.addEventListener('click', togglePrint85);
  btnDiagram2dDockPrint85?.addEventListener('click', togglePrint85);
  btnDiagram2dExpand?.addEventListener('click', () => {
    diagram2dExpanded = !diagram2dExpanded;
    renderDiagram2dViews();
  });
  mount.querySelector('#btn-diagram-2d-dock-close')?.addEventListener('click', () => {
    diagram2dExpanded = false;
    renderDiagram2dViews();
  });
  let activeDockDrag = false;
  const beginDockResize = (e) => {
    if (activeDockDrag) return;
    if (e?.button !== undefined && e.button !== 0) return;
    if (e?.target && typeof e.target.closest === 'function') {
      if (e.target !== diagram2dDockResizer && e.target.closest('.kite-d2-dock-actions, button, input, label, select, a')) {
        return;
      }
    }
    activeDockDrag = true;
    e?.preventDefault?.();
    const startY = Number(e?.clientY) || 0;
    const rectH = Number(diagram2dDock?.getBoundingClientRect?.()?.height);
    const startHeight = Number.isFinite(rectH) && rectH > 0 ? rectH : diagram2dDockHeight;
    diagram2dDock?.classList?.add('is-resizing');

    const moveEvtName = e?.type === 'mousedown' ? 'mousemove' : 'pointermove';
    const upEvtName = e?.type === 'mousedown' ? 'mouseup' : 'pointerup';
    const targetWin =
      typeof window !== 'undefined' && typeof window.addEventListener === 'function'
        ? window
        : mount;

    const onMove = (moveEvt) => {
      const clientY = Number(moveEvt?.clientY);
      if (!Number.isFinite(clientY)) return;
      const deltaUp = startY - clientY;
      applyDiagram2dDockHeight(startHeight + deltaUp);
      if (diagram2dPrint85mm && deltaUp > 16) {
        diagram2dPrint85mm = false;
        syncDiagram2dPrint85State();
      }
    };

    const finish = () => {
      if (!activeDockDrag) return;
      activeDockDrag = false;
      diagram2dDock?.classList?.remove('is-resizing');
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

  diagram2dDockResizer?.addEventListener('pointerdown', beginDockResize);
  diagram2dDockResizer?.addEventListener('mousedown', beginDockResize);
  diagram2dDockHead?.addEventListener('pointerdown', beginDockResize);
  diagram2dDockHead?.addEventListener('mousedown', beginDockResize);
  diagram2dDockResizer?.addEventListener('dblclick', () => {
    const expandedTarget = Math.max(460, Math.round(getDockStageHeight() * 0.8));
    if (diagram2dDockHeight < expandedTarget - 40) {
      if (diagram2dPrint85mm) {
        diagram2dPrint85mm = false;
        syncDiagram2dPrint85State();
      }
      applyDiagram2dDockHeight(expandedTarget);
    } else {
      applyDiagram2dDockHeight(DEFAULT_D2_DOCK_HEIGHT);
    }
  });
  diagram2dDockResizer?.addEventListener('keydown', (e) => {
    if (e?.key === 'ArrowUp') {
      e.preventDefault?.();
      if (diagram2dPrint85mm) {
        diagram2dPrint85mm = false;
        syncDiagram2dPrint85State();
      }
      applyDiagram2dDockHeight(diagram2dDockHeight + 32);
    } else if (e?.key === 'ArrowDown') {
      e.preventDefault?.();
      applyDiagram2dDockHeight(diagram2dDockHeight - 32);
    }
  });

  function formatExportResultStatus(res, fallbackFilename) {
    if (res && res.cancelled) return 'Export cancelled.';
    if (res && res.saved) {
      const leaf = String(res.path || fallbackFilename).split(/[/\\]/).pop() || fallbackFilename;
      return `Saved ${leaf}`;
    }
    return `Exported ${fallbackFilename}`;
  }

  const handleExport2dSvg = async () => {
    const cid = diagram2dReport?.complex_id || 'complex';
    const filename = `${cid}_${diagram2dThemeId}_2d.svg`;
    const svgMarkup = buildDiagram2dSvg('kd2-export', { isExport: true });
    errorBanner.style.display = 'none';
    try {
      if (typeof onDownloadArtifact === 'function') {
        setDiagram2dExportStatus('Saving SVG...');
        const res = await onDownloadArtifact({
          filename,
          mimeType: 'image/svg+xml;charset=utf-8',
          content: svgMarkup,
          bytes: diagramSvgToBytes(svgMarkup),
          filterName: 'SVG Vector Image',
          extensions: ['svg'],
        });
        setDiagram2dExportStatus(formatExportResultStatus(res, filename));
      } else {
        const ok = downloadDiagramSvg(svgMarkup, filename);
        setDiagram2dExportStatus(ok ? `Exported ${filename}` : 'SVG export unavailable.');
      }
    } catch (err) {
      const msg = err?.message || String(err);
      setDiagram2dExportStatus(`SVG export failed: ${msg}`);
      errorBanner.textContent = `2D SVG export failed: ${msg}`;
      errorBanner.style.display = 'block';
    }
  };
  const handleExport2dPng = async () => {
    const cid = diagram2dReport?.complex_id || 'complex';
    const filename = `${cid}_${diagram2dThemeId}_2d.png`;
    const svgMarkup = buildDiagram2dSvg('kd2-export', { isExport: true });
    errorBanner.style.display = 'none';
    try {
      if (typeof onDownloadArtifact === 'function') {
        setDiagram2dExportStatus('Rendering 3x PNG...');
        const bytes = await svgMarkupToPngBytes(svgMarkup, 3);
        const res = await onDownloadArtifact({
          filename,
          mimeType: 'image/png',
          bytes,
          filterName: 'PNG Image',
          extensions: ['png'],
        });
        setDiagram2dExportStatus(formatExportResultStatus(res, filename));
      } else {
        setDiagram2dExportStatus('Rendering 3x PNG...');
        const ok = await downloadDiagramPng(svgMarkup, filename, 3);
        setDiagram2dExportStatus(ok ? `Exported ${filename}` : 'PNG export unavailable.');
      }
    } catch (err) {
      const msg = err?.message || String(err);
      setDiagram2dExportStatus(`PNG export failed: ${msg}`);
      errorBanner.textContent = `2D PNG export failed: ${msg}`;
      errorBanner.style.display = 'block';
    }
  };
  mount.querySelector('#btn-diagram-2d-svg')?.addEventListener('click', handleExport2dSvg);
  mount.querySelector('#btn-diagram-2d-dock-svg')?.addEventListener('click', handleExport2dSvg);
  mount.querySelector('#btn-diagram-2d-png')?.addEventListener('click', handleExport2dPng);
  mount.querySelector('#btn-diagram-2d-dock-png')?.addEventListener('click', handleExport2dPng);

  applyTabVisuals(initialTab);
  syncGridBoxInputs(gridBoxState);
  syncFlexResiduesState();
  syncDockProfileAndPipeline();
  renderLigandLibrary();
  renderBatchResultsTable();
  syncMeasurementControls();
  renderMeasurementsTable();
  syncResidueLabelControls();
  syncAppearanceControls();
  renderDiagram2dViews();
  workbenchInitialized = true;

  return {
    canvas,
    studioLabelLayer,
    molstarHost,
    getActiveTab() {
      return activeTab;
    },
    setActiveTab(tab) {
      applyTabVisuals(tab);
    },
    getAnalyzeSection() {
      return activeAnalyzeSection;
    },
    setAnalyzeSection(section) {
      setAnalyzeSection(section);
    },
    setComplexOptions(list, selectedId) {
      complexInventoryState = Array.isArray(list) ? [...list] : [];
      const placeholder =
        selectedId === ''
          ? '<option value="" selected>— Open or Select Structure —</option>'
          : '';
      complexSelect.innerHTML =
        placeholder +
        complexInventoryState
          .map(
            (c) =>
              `<option value="${escapeHtml(c.id)}" ${c.id === selectedId ? 'selected' : ''}>${escapeHtml(c.title || c.id)}</option>`
          )
          .join('');
      if (selectedId !== undefined && selectedId !== null) {
        complexSelect.value = selectedId;
        activeReferenceComplexId = selectedId || '—';
      } else if (complexSelect.value) {
        activeReferenceComplexId = complexSelect.value;
      }
      if (superposeRefLabel) superposeRefLabel.textContent = activeReferenceComplexId;

      const prevMobile = superposeMobileSelect?.value;
      const nextMobile =
        prevMobile && complexInventoryState.some((c) => c.id === prevMobile)
          ? prevMobile
          : complexInventoryState.find((c) => c.id !== activeReferenceComplexId)?.id ||
            activeReferenceComplexId;
      if (superposeMobileSelect) {
        superposeMobileSelect.innerHTML = complexInventoryState
          .map(
            (c) =>
              `<option value="${escapeHtml(c.id)}" ${c.id === nextMobile ? 'selected' : ''}>${escapeHtml(c.title || c.id)}</option>`
          )
          .join('');
        superposeMobileSelect.value = nextMobile;
      }
      syncMultiTargetInventory();
      renderMultiTargetsTable();
      campaignWizard?.refresh?.();
    },
    setSelectedComplex(id) {
      if (activeReferenceComplexId && activeReferenceComplexId !== id) {
        prepAtomChargeOverrides = {};
      }
      complexSelect.value = id;
      activeReferenceComplexId = id;
      if (superposeRefLabel) superposeRefLabel.textContent = id;
      renderMultiTargetsTable();
    },
    setSuperposeMobileSelection(id) {
      if (superposeMobileSelect && id) {
        superposeMobileSelect.value = id;
      }
    },
    setSuperposeBusy(busy, msg = '') {
      superposeBusy = Boolean(busy);
      btnSuperposeRun.disabled = superposeBusy;
      btnSuperposeRun.textContent = superposeBusy ? 'Aligning...' : 'Align & Overlay';
      if (superposeBusy) {
        superposeBadge.textContent = 'Aligning...';
        superposeBadge.className = 'kite-badge accent';
      }
      if (msg) {
        superposeStatusEl.textContent = msg;
      }
    },
    setSuperposeResult(result) {
      superposeBusy = false;
      btnSuperposeRun.disabled = false;
      btnSuperposeRun.textContent = 'Align & Overlay';
      superposeResultState = result || null;
      renderSuperposeResult();
    },
    clearSuperposeResult(opts = {}) {
      superposeBusy = false;
      btnSuperposeRun.disabled = false;
      btnSuperposeRun.textContent = 'Align & Overlay';
      superposeResultState = null;
      superposeStatusEl.textContent =
        opts?.statusMessage ||
        'Select a mobile structure and click Align & Overlay to inspect 3D fit.';
      renderSuperposeResult();
      if (opts?.badgeText) {
        superposeBadge.textContent = String(opts.badgeText);
        superposeBadge.className = `kite-badge ${opts.badgeCls || ''}`.trim();
      }
    },
    getSuperposeRequest() {
      return readSuperposeRequestFromUI();
    },
    setLigandLibrary(items) {
      ligandLibraryItems = Array.isArray(items) ? [...items] : [];
      const activeIds = new Set(ligandLibraryItems.map((it) => it.ligand_id));
      for (const id of Array.from(selectedLigandIds)) {
        if (!activeIds.has(id)) selectedLigandIds.delete(id);
      }
      for (const id of Array.from(knownLigandIds)) {
        if (!activeIds.has(id)) knownLigandIds.delete(id);
      }
      for (const id of activeIds) {
        if (!knownLigandIds.has(id)) {
          knownLigandIds.add(id);
          selectedLigandIds.add(id);
        }
      }
      renderLigandLibrary();
    },
    selectTargetLigand(ligandId) {
      const target = String(ligandId || '').trim();
      dockTargetLigandId = target.length > 0 ? target : null;
      syncDockLigandSelector();
    },
    getSelectedLigandIds() {
      return ligandLibraryItems
        .filter((it) => selectedLigandIds.has(it.ligand_id))
        .map((it) => it.ligand_id);
    },
    getBatchParallelJobs() {
      const raw = String(batchJobsSelect?.value ?? '').trim();
      if (!raw) return null;
      const n = parseInt(raw, 10);
      return Number.isInteger(n) && n >= 1 ? n : null;
    },
    setBatchBusy(busy) {
      batchBusy = Boolean(busy);
      if (batchBusy) {
        batchStatusBadge.textContent = 'Screening...';
        batchStatusBadge.className = 'kite-badge warn';
      }
      updateBatchActionButtons();
    },
    setBatchProgress(evt) {
      if (!evt) return;
      const total = Math.max(1, Number(evt.total_ligands || 1));
      const completed = Math.max(0, Number(evt.completed_ligands || 0));
      const failed = Math.max(0, Number(evt.failed_ligands || 0));
      const pct = Math.min(100, Math.round(((completed + failed) / total) * 100));
      batchProgressFill.style.width = `${pct}%`;

      const status = String(evt.status || 'running');
      const curName = evt.current_ligand_name || evt.current_ligand_id || '';
      const elapsed = evt.elapsed_ms !== undefined ? `${evt.elapsed_ms} ms` : '';
      if (status === 'completed') {
        batchStatusBadge.textContent = 'Completed';
        batchStatusBadge.className = 'kite-badge ok';
      } else if (status === 'cancelled') {
        batchStatusBadge.textContent = 'Cancelled';
        batchStatusBadge.className = 'kite-badge warn';
      } else if (status === 'failed') {
        batchStatusBadge.textContent = 'Failed';
        batchStatusBadge.className = 'kite-badge err';
      } else {
        batchStatusBadge.textContent = `${completed}/${total}`;
        batchStatusBadge.className = 'kite-badge accent';
      }
      batchStatusText.textContent = `${status.toUpperCase()} · ${completed}/${total}${
        failed > 0 ? ` (${failed} failed)` : ''
      }${curName ? ` · ${curName}` : ''}${elapsed ? ` · ${elapsed}` : ''}`;

      if (tab5AffinityPanel.isBusy?.()) {
        const isStageB = String(evt.current_ligand_name || '').startsWith('Stage B Boltz-2 GPU');
        const rawRatio = (completed + failed) / total;
        const mappedPct = isStageB
          ? Math.round(66 + rawRatio * 32)
          : Math.round(2 + rawRatio * 62);
        const cleanCur = String(evt.current_ligand_name || evt.current_ligand_id || '').replace(
          /^Stage B Boltz-2 GPU\s*·?\s*/,
          ''
        );
        const stageStr = isStageB
          ? `Stage B · Boltz-2 GPU Affinity (${completed}/${total})${cleanCur ? ` · ${cleanCur}` : ''}`
          : `Stage A · Physical Docking (${completed}/${total})${cleanCur ? ` · ${cleanCur}` : ''}`;
        tab5AffinityPanel.setProgress({
          percent: status === 'completed' && isStageB ? 100 : mappedPct,
          stage: stageStr,
          elapsed_ms: evt.elapsed_ms,
        });
      }
    },
    setBatchReport(report, activeLigandId = null) {
      if (!report) {
        currentBatchReport = null;
        selectedBatchLigandId = null;
        batchProgressFill.style.width = '0%';
        batchStatusBadge.textContent = 'Idle';
        batchStatusBadge.className = 'kite-badge';
        batchStatusText.textContent = 'Select ligands above to run batch virtual screening.';
        renderBatchResultsTable();
        tab5AffinityPanel.setBatchReport(null);
        return;
      }
      currentBatchReport = report;
      const results = Array.isArray(report.results) ? report.results : [];
      selectedBatchLigandId =
        activeLigandId ??
        (results.find((r) => r.status === 'completed')?.ligand_id ?? results[0]?.ligand_id ?? null);

      const total = Math.max(1, Number(report.total_ligands || results.length || 1));
      const completed = Number(report.completed_ligands ?? results.length);
      const failed = Number(report.failed_ligands ?? 0);
      const pct = Math.min(100, Math.round(((completed + failed) / total) * 100));
      batchProgressFill.style.width = `${pct}%`;

      const status = String(report.status || 'completed');
      const hasBoltzWarn = Boolean(report.boltz2_error);
      batchStatusBadge.textContent =
        status === 'cancelled'
          ? 'Cancelled'
          : status === 'failed'
            ? 'Failed'
            : hasBoltzWarn
              ? `${completed} screened · Stage B warn`
              : `${completed} screened`;
      batchStatusBadge.className = `kite-badge ${
        status === 'cancelled' || hasBoltzWarn ? 'warn' : status === 'failed' ? 'err' : 'ok'
      }`;
      const resumedCount = Number(report.resumed_ligands ?? 0);
      batchStatusText.textContent = `${report.engine_mode || 'kite-apex'} · ${completed}/${total}${
        resumedCount > 0 ? ` (${resumedCount} resumed)` : ''
      }${failed > 0 ? ` (${failed} failed)` : ''} · ${report.elapsed_ms ?? 0} ms${
        hasBoltzWarn ? ` · Boltz-2 Stage B skipped: ${report.boltz2_error}` : ''
      }`;

      renderBatchResultsTable();
      tab5AffinityPanel.setBatchReport(report);
    },
    setSelectedBatchLigandId(ligandId) {
      selectedBatchLigandId = ligandId ?? null;
      renderBatchResultsTable();
    },
    setBatchScreeningMode(mode) {
      applyBatchScreeningMode(mode);
    },
    getBatchScreeningMode() {
      return batchScreeningMode;
    },
    setDockWorkflowMode(mode) {
      applyDockWorkflowMode(mode);
    },
    getDockWorkflowMode() {
      return dockWorkflowMode;
    },
    openGridBoxEditor() {
      if (gridboxCoordsDetails) {
        gridboxCoordsDetails.open = true;
      }
    },
    setMultiProteinTargetBoxes(boxMap, opts = {}) {
      const updatedId = opts?.updatedComplexId ?? null;
      const next = new Map();
      const entries =
        boxMap instanceof Map
          ? Array.from(boxMap.entries())
          : boxMap && typeof boxMap === 'object'
            ? Object.entries(boxMap)
            : [];
      for (const [k, v] of entries) {
        if (!k || !v) continue;
        next.set(k, v);
        if (v.box_mode && (updatedId === k || !multiTargetBoxModes.has(k))) {
          multiTargetBoxModes.set(k, v.box_mode);
        }
      }
      multiTargetBoxSummaryMap = next;
      renderMultiTargetsTable();
      campaignWizard?.onGridBoxUpdated?.(updatedId);
    },
    getMultiProteinSelection() {
      return getMultiProteinTargetsSelection();
    },
    addMultiProteinTarget(complexId) {
      const cid = String(complexId || '').trim();
      if (!cid || !complexInventoryState.some((c) => c.id === cid)) return;
      dismissedMultiTargetIds.delete(cid);
      knownComplexTargetIds.add(cid);
      multiPoolTargetIds.add(cid);
      multiSelectedTargetIds.add(cid);
      if (!multiTargetBoxModes.has(cid)) {
        const saved = multiTargetBoxSummaryMap.get(cid);
        multiTargetBoxModes.set(cid, saved?.box_mode || 'auto');
      }
      renderMultiTargetsTable();
      campaignWizard?.refresh?.();
    },
    clearMultiProteinTargets() {
      for (const id of multiPoolTargetIds) {
        dismissedMultiTargetIds.add(id);
      }
      multiPoolTargetIds.clear();
      multiSelectedTargetIds.clear();
      multiTargetLigandOverrides.clear();
      activeMultiLigandPickerComplexId = null;
      renderMultiTargetsTable();
      renderMultiTargetLigandPicker();
      campaignWizard?.refresh?.();
    },
    openBatchWizard(step = 1) {
      applyDockWorkflowMode('batch');
      applyBatchScreeningMode('multi');
      campaignWizard?.openWizard(step);
    },
    openEnsembleMatrixMode() {
      applyDockWorkflowMode('batch');
      applyBatchScreeningMode('multi');
    },
    closeBatchWizard() {
      campaignWizard?.closeWizard();
    },
    isBatchWizardOpen() {
      return Boolean(campaignWizard?.isWizardOpen?.());
    },
    getCampaignSpec(opts) {
      return campaignWizard?.buildCampaignSpec?.(opts) ?? null;
    },
    loadCampaignSpec(spec) {
      campaignWizard?.loadCampaignSpec?.(spec);
    },
    notifyLigandsImported(info = {}) {
      campaignWizard?.handleLigandsImported?.({
        ...info,
        dockWorkflowMode,
      });
    },
    setInspectorWidth(widthPx) {
      return applyInspectorWidth(widthPx, { persist: true, notify: true });
    },
    getInspectorWidth() {
      return currentInspectorWidth;
    },
    setMultiProteinBusy(busy) {
      multiBatchBusy = Boolean(busy);
      if (multiBatchBusy) {
        batchStatusBadge.textContent = 'Matrix...';
        batchStatusBadge.className = 'kite-badge warn';
      }
      updateMultiBatchActionButtons();
    },
    setMultiProteinProgress(evt) {
      if (!evt) return;
      const totalPairs = Math.max(1, Number(evt.total_pairs || 1));
      const completedPairs = Number(evt.completed_pairs || 0);
      const failedPairs = Number(evt.failed_pairs || 0);
      const pct = Math.min(100, Math.round(((completedPairs + failedPairs) / totalPairs) * 100));
      if (multiProgressFill) multiProgressFill.style.width = `${pct}%`;

      const status = String(evt.status || 'running');
      const curTarget = evt.current_complex_id || '';
      const curLig = evt.current_ligand_name || evt.current_ligand_id || '';
      if (status === 'completed') {
        batchStatusBadge.textContent = `Matrix ${completedPairs}/${totalPairs}`;
        batchStatusBadge.className = 'kite-badge ok';
      } else if (status === 'cancelled') {
        batchStatusBadge.textContent = 'Cancelled';
        batchStatusBadge.className = 'kite-badge warn';
      } else if (status === 'failed') {
        batchStatusBadge.textContent = 'Failed';
        batchStatusBadge.className = 'kite-badge err';
      } else {
        batchStatusBadge.textContent = `${completedPairs}/${totalPairs} pairs`;
        batchStatusBadge.className = 'kite-badge accent';
      }
      if (multiStatusText) {
        const targetPos = `${Number(evt.completed_targets || 0)}/${Number(evt.total_targets || 0)} proteins`;
        multiStatusText.textContent = `${status.toUpperCase()} · ${targetPos} · ${completedPairs}/${totalPairs} pairs${
          failedPairs > 0 ? ` (${failedPairs} failed)` : ''
        }${curTarget ? ` · ${curTarget}` : ''}${curLig ? ` / ${curLig}` : ''}`;
      }
    },
    setCampaignBundleStatus({ text = '', bundleDir = '', busy = false, kind = '' } = {}) {
      if (btnExportMultiBundle) {
        btnExportMultiBundle.disabled = Boolean(busy) || !currentMultiProteinReport;
        btnExportMultiBundle.textContent = busy ? 'Exporting...' : 'Output Folder…';
      }
      if (!multiBundleStatusBar) return;
      if (!text && !bundleDir) {
        multiBundleStatusBar.style.display = 'none';
        lastCampaignBundleDir = '';
        return;
      }
      multiBundleStatusBar.style.display = 'flex';
      multiBundleStatusBar.className = `kite-bundle-status-bar${kind ? ` ${kind}` : ''}`;
      if (multiBundleStatusText) multiBundleStatusText.textContent = text;
      lastCampaignBundleDir = String(bundleDir || '');
      if (btnMultiOpenBundleDir) {
        btnMultiOpenBundleDir.style.display = lastCampaignBundleDir ? '' : 'none';
      }
    },
    getCampaignOutputConfig: () => campaignWizard?.getOutputConfig?.() || null,
    setMultiProteinReport(report, activeCellKey = null) {
      if (!report) {
        currentMultiProteinReport = null;
        selectedMultiCellKey = null;
        if (multiProgressFill) multiProgressFill.style.width = '0%';
        if (multiStatusText) {
          multiStatusText.textContent =
            'Select target proteins and ligands to screen each protein in its own pocket.';
        }
        renderMultiMatrixTable();
        return;
      }
      currentMultiProteinReport = report;
      selectedMultiCellKey = activeCellKey ?? selectedMultiCellKey;
      const totalPairs = Math.max(1, Number(report.total_pairs || 1));
      const completedPairs = Number(report.completed_pairs || 0);
      const failedPairs = Number(report.failed_pairs || 0);
      const pct = Math.min(100, Math.round(((completedPairs + failedPairs) / totalPairs) * 100));
      if (multiProgressFill) multiProgressFill.style.width = `${pct}%`;

      const status = String(report.status || 'completed');
      batchStatusBadge.textContent =
        status === 'cancelled'
          ? 'Cancelled'
          : status === 'failed'
            ? 'Failed'
            : `${report.completed_targets || 0}×${report.total_ligands || 0} matrix`;
      batchStatusBadge.className = `kite-badge ${
        status === 'cancelled' ? 'warn' : status === 'failed' ? 'err' : 'ok'
      }`;
      if (multiStatusText) {
        multiStatusText.textContent = `${report.engine_mode || 'kite-apex'} · ${
          report.completed_targets || 0
        }/${report.total_targets || 0} proteins · ${completedPairs}/${totalPairs} pairs${
          failedPairs > 0 ? ` (${failedPairs} failed)` : ''
        } · ${report.elapsed_ms ?? 0} ms`;
      }
      renderMultiMatrixTable();
    },
    setSelectedPreset(presetId) {
      syncPresetButtons(presetId);
    },
    setReceptorPrep(report) {
      if (!report) return;
      const statusBadge = mount.querySelector('#prep-status-badge');
      const callout = mount.querySelector('#prep-callout');
      const metals = Array.isArray(report.metal_cofactors) ? report.metal_cofactors : [];
      const warnings = Array.isArray(report.warnings) ? report.warnings : [];
      const hetDecisions = Array.isArray(report.het_group_decisions)
        ? report.het_group_decisions
        : [];
      const strippedBufAtoms = Number(report.stripped_buffer_atoms || 0);

      mount.querySelector('#prep-protein-atoms').textContent = Number(report.protein_atoms || 0).toLocaleString('en-US');
      mount.querySelector('#prep-ligand-atoms').textContent = Number(report.ligand_atoms || 0).toLocaleString('en-US');
      activeReceptorHasCrystalLigand = Number(report.ligand_atoms || 0) > 0;
      syncDockLigandSelector();
      syncRedockingDisplay();
      mount.querySelector('#prep-water-count').textContent = `${Number(report.water_count || 0)} HOH`;
      mount.querySelector('#prep-metals').textContent = metals.length ? metals.join(', ') : 'None detected';

      const hasOtherHet = hetDecisions.some((d) => d.role === 'other_hetatm' || d.role === 'unsupported_metal');
      const hasMetalOrWarning =
        metals.length > 0 ||
        hasOtherHet ||
        warnings.some((w) => /metal|cofactor|warn|missing|preserve|unsupported|non-buffer/i.test(String(w)));

      if (metals.length > 0) {
        statusBadge.textContent = `Cofactor (${metals.length})`;
        statusBadge.className = 'kite-badge warn';
        callout.className = 'kite-callout warn';
      } else if (hasMetalOrWarning) {
        statusBadge.textContent = 'Check Prep';
        statusBadge.className = 'kite-badge warn';
        callout.className = 'kite-callout warn';
      } else if (strippedBufAtoms > 0) {
        statusBadge.textContent = 'Buffers Flagged';
        statusBadge.className = 'kite-badge';
        callout.className = 'kite-callout';
      } else {
        statusBadge.textContent = 'Clean Receptor';
        statusBadge.className = 'kite-badge ok';
        callout.className = 'kite-callout ok';
      }

      if (prepCompactSummaryEl) {
        const pAtoms = Number(report.protein_atoms || 0).toLocaleString('en-US');
        const lAtoms = Number(report.ligand_atoms || 0).toLocaleString('en-US');
        const hoh = Number(report.water_count || 0);
        const metalPart = metals.length ? ` · ${metals.join(', ')}` : '';
        prepCompactSummaryEl.textContent = `${pAtoms} protein atoms · ${lAtoms} lig · ${hoh} HOH${metalPart}`;
      }
      const needsPrepAttention = hasMetalOrWarning || strippedBufAtoms > 0 || warnings.length > 0;
      if (needsPrepAttention) {
        setPrepCollapsed(false);
      } else if (!userPinnedPrepExpanded) {
        setPrepCollapsed(true);
      }

      if (warnings.length > 0) {
        callout.innerHTML = `<ul>${warnings.map((w) => `<li>${escapeHtml(w)}</li>`).join('')}</ul>`;
      } else {
        callout.textContent = 'No metal or organic cofactors detected; receptor ready for docking.';
      }

      if (prepHetDecisionsEl) {
        const nonWaterDecisions = hetDecisions.filter((d) => d.role !== 'water');
        if (nonWaterDecisions.length > 0) {
          const roleLabels = {
            cofactor: 'Cofactor',
            metal: 'Metal',
            unsupported_metal: 'Unsupported Metal',
            bound_ligand: 'Bound Ligand',
            other_hetatm: 'Other HETATM',
            solvent_buffer: 'Solvent / Buffer',
          };
          const actionStyles = {
            retained: 'background:#dcfce7;color:#15803d;border:1px solid #86efac;',
            removed: 'background:#f1f5f9;color:#475569;border:1px solid #cbd5e1;',
            extracted_as_ligand: 'background:#dbeafe;color:#1d4ed8;border:1px solid #93c5fd;',
            partially_retained: 'background:#fef3c7;color:#92400e;border:1px solid #fcd34d;',
          };
          prepHetDecisionsEl.style.display = 'block';
          prepHetDecisionsEl.innerHTML = `
            <div style="font-size:10px;font-weight:700;color:#334155;margin-bottom:4px;">HETATM GROUP DECISIONS (PRE-RUN)</div>
            <div style="display:flex;flex-direction:column;gap:3px;max-height:140px;overflow-y:auto;">
              ${nonWaterDecisions
                .map((d) => {
                  const idLabel = `${d.res_name} ${d.chain}:${d.res_seq}${d.ins_code || ''}`;
                  const rLabel = roleLabels[d.role] || d.role;
                  const aStyle = actionStyles[d.action] || actionStyles.removed;
                  return `<div class="kite-het-decision-row" data-het-role="${escapeHtml(d.role)}" data-het-action="${escapeHtml(d.action)}" style="display:flex;flex-direction:column;gap:1px;padding:4px 6px;border:1px solid #e2e8f0;border-radius:5px;background:#fff;font-size:10px;">
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:4px;flex-wrap:wrap;">
                      <strong style="font-family:ui-monospace,Consolas,monospace;color:#0f172a;">${escapeHtml(idLabel)} (${Number(d.atom_count || 0)} atoms)</strong>
                      <span style="display:inline-flex;gap:4px;align-items:center;">
                        <span style="color:#64748b;">${escapeHtml(rLabel)}</span>
                        <span style="font-size:9.5px;font-weight:700;padding:0 5px;border-radius:4px;${aStyle}">${escapeHtml(d.action)}</span>
                      </span>
                    </div>
                    <div style="color:#475569;line-height:1.3;">${escapeHtml(d.reason || '')}</div>
                  </div>`;
                })
                .join('')}
            </div>`;
        } else {
          prepHetDecisionsEl.style.display = 'none';
          prepHetDecisionsEl.innerHTML = '';
        }
      }

      if (prepChemicalAuditEl) {
        const audit = report.chemical_audit && typeof report.chemical_audit === 'object'
          ? report.chemical_audit
          : null;
        if (audit && Number(audit.heavy_atoms || 0) > 0) {
          const auditWarnings = Array.isArray(audit.warnings) ? audit.warnings : [];
          const warnCount = auditWarnings.filter((w) => w.severity === 'warn').length;
          const groups = Array.isArray(audit.detected_functional_groups)
            ? audit.detected_functional_groups
            : [];
          const protoTag = String(
            audit.prep_protocol_version || report.prep_protocol_version || 'prep-v2-chemgraph'
          );
          const badgeStyle =
            warnCount > 0
              ? 'background:#fef3c7;color:#92400e;border:1px solid #fcd34d;'
              : 'background:#dcfce7;color:#15803d;border:1px solid #86efac;';
          const netFc = Number.isFinite(Number(audit.net_formal_charge))
            ? Number(audit.net_formal_charge)
            : 0;
          const netQ = Number.isFinite(Number(audit.net_partial_charge))
            ? Number(audit.net_partial_charge)
            : 0;
          const polarH = Number(audit.polar_h_count || 0);
          const ad4Counts =
            audit.ad4_type_counts && typeof audit.ad4_type_counts === 'object'
              ? Object.entries(audit.ad4_type_counts)
              : [];
          const atomRows = Array.isArray(audit.atom_inspector) ? audit.atom_inspector : [];
          const changedAtomCount = atomRows.filter((r) => Boolean(r.changed)).length;
          const userOverrideCount = Number(audit.user_override_count || 0);
          latestPrepProtocolVersion = protoTag;
          latestPrepUserOverrideCount = userOverrideCount;
          const prevDrawerOpen = Boolean(
            prepChemicalAuditEl.querySelector?.('#prep-atom-inspector-drawer')?.open
          );
          const fcStr = netFc > 0 ? `+${netFc}` : String(netFc);
          const fcPillStyle =
            netFc > 0
              ? 'background:#dbeafe;color:#1d4ed8;border:1px solid #93c5fd;'
              : netFc < 0
                ? 'background:#fce7f3;color:#be185d;border:1px solid #f9a8d4;'
                : 'background:#f1f5f9;color:#334155;border:1px solid #cbd5e1;';
          const chargeModelLabel =
            audit.charge_model === 'gasteiger_marsili_peoe_6iter'
              ? 'Gasteiger-Marsili PEOE'
              : audit.charge_model === 'zero_charges'
                ? 'Zero Charges'
                : String(audit.charge_model || 'Partial Charges');
          const renderInspectorRows = (filterMode = 'all') => {
            const filtered = atomRows.filter((row) => {
              if (filterMode === 'changed') {
                return Boolean(row.changed || row.user_overridden);
              }
              if (filterMode === 'charged') {
                return Number(row.formal_charge || 0) !== 0 || Math.abs(Number(row.partial_charge || 0)) >= 0.2;
              }
              if (filterMode === 'polar') {
                return Number(row.polar_h_count || 0) > 0 || Number(row.formal_charge || 0) !== 0 || ['N', 'NA', 'OA', 'SA'].includes(String(row.ad4_type || ''));
              }
              return true;
            });
            if (filtered.length === 0) {
              return '<tr><td colspan="6" style="padding:6px;text-align:center;color:#64748b;">No matching atoms for this filter.</td></tr>';
            }
            return filtered
              .map((row) => {
                const aIdx = Number(row.atom_index || 0);
                const fc = Number(row.formal_charge || 0);
                const bFc = Number(row.before_formal_charge ?? fc);
                const q = Number(row.partial_charge || 0);
                const hd = Number(row.polar_h_count || 0);
                const bHd = Number(row.before_polar_h_count ?? hd);
                const qh = Number(row.polar_h_charge || 0);
                const fcTxt = fc > 0 ? `+${fc}` : fc < 0 ? String(fc) : '0';
                const bFcTxt = bFc > 0 ? `+${bFc}` : bFc < 0 ? String(bFc) : '0';
                const fcClr = fc > 0 ? '#1d4ed8' : fc < 0 ? '#be185d' : '#64748b';
                const fcDiffHtml =
                  fc !== bFc
                    ? `<span style="color:#94a3b8;font-weight:500;">${bFcTxt}&rarr;</span><span style="color:${fcClr};">${fcTxt}</span>`
                    : `<span style="color:${fcClr};">${fcTxt}</span>`;
                const qTxt = `${q >= 0 ? '+' : ''}${q.toFixed(3)}`;
                const hdBase = hd > 0 ? `${hd} (${qh >= 0 ? '+' : ''}${qh.toFixed(2)})` : '—';
                const hdTxt = hd !== bHd ? `${bHd}&rarr;${hdBase}` : hdBase;
                const adType = String(row.ad4_type || '');
                const bAdType = String(row.before_ad4_type || adType);
                const adHtml =
                  bAdType && bAdType !== adType
                    ? `<span style="color:#94a3b8;">${escapeHtml(bAdType)}&rarr;</span><span style="padding:0 4px;border-radius:3px;background:#eef2ff;color:#3730a3;font-weight:700;">${escapeHtml(adType)}</span>`
                    : `<span style="padding:0 4px;border-radius:3px;background:#eef2ff;color:#3730a3;font-weight:700;">${escapeHtml(adType)}</span>`;
                const roles = Array.isArray(row.role_tags) && row.role_tags.length > 0 ? row.role_tags.join(', ') : '—';
                const isOverridden = Boolean(row.user_overridden);
                const isChanged = Boolean(row.changed || isOverridden);
                const rowBg = isOverridden ? '#fffbeb' : isChanged ? '#f0f9ff' : 'transparent';
                const canOverride = ['N', 'O', 'S', 'P', 'C'].includes(String(row.elem || '').toUpperCase());
                const ovBtns = canOverride
                  ? `<span class="kite-fc-ov-group" style="display:inline-flex;gap:2px;margin-left:3px;">${[-1, 0, 1]
                      .map((v) => {
                        const active = isOverridden && fc === v;
                        const lbl = v > 0 ? '+1' : String(v);
                        return `<button type="button" data-prep-fc-atom="${aIdx}" data-prep-fc-val="${v}" title="Override atom ${escapeHtml(row.atom_name || '')} formal charge to ${lbl} (click active to revert)" style="font-size:8.5px;line-height:1.1;padding:1px 3px;border-radius:3px;border:1px solid ${active ? '#2563eb' : '#cbd5e1'};background:${active ? '#dbeafe' : '#ffffff'};color:${active ? '#1d4ed8' : '#475569'};cursor:pointer;font-weight:${active ? '700' : '500'};">${lbl}</button>`;
                      })
                      .join('')}</span>`
                  : '';
                return `<tr class="kite-prep-atom-row${isChanged ? ' is-changed' : ''}${isOverridden ? ' is-overridden' : ''}" data-atom-index="${aIdx}" style="border-top:1px solid #e2e8f0;background:${rowBg};">
                  <td style="padding:3px 4px;font-family:ui-monospace,Consolas,monospace;font-weight:600;color:#0f172a;">${escapeHtml(row.atom_name || row.elem || '')}</td>
                  <td style="padding:3px 4px;font-family:ui-monospace,Consolas,monospace;">${adHtml}</td>
                  <td style="padding:3px 4px;text-align:right;font-family:ui-monospace,Consolas,monospace;font-weight:700;white-space:nowrap;">${fcDiffHtml}${ovBtns}</td>
                  <td style="padding:3px 4px;text-align:right;font-family:ui-monospace,Consolas,monospace;color:#334155;">${qTxt}</td>
                  <td style="padding:3px 4px;text-align:right;font-family:ui-monospace,Consolas,monospace;color:#475569;">${hdTxt}</td>
                  <td style="padding:3px 4px;color:#475569;">${escapeHtml(roles)}</td>
                </tr>`;
              })
              .join('');
          };

          prepChemicalAuditEl.style.display = 'block';
          prepChemicalAuditEl.dataset.auditWarnings = String(warnCount);
          const scopeState = computeBenchmarkScopeState();
          const scopeBg = scopeState.inScope ? '#eff6ff' : '#fffbeb';
          const scopeBorder = scopeState.inScope ? '#bfdbfe' : '#fcd34d';
          const scopeColor = scopeState.inScope ? '#1d4ed8' : '#92400e';
          const scopeLabel = scopeState.inScope
            ? 'Astex85 · Vina 1.2.7: 76.5% Top-1 · 98.8% PB-Valid'
            : 'Custom protocol (outside Astex85 Vina 1.2.7 / pH 7.4 scope)';
          const scopeTitle = scopeState.inScope
            ? 'Protocol-scoped benchmark: AutoDock Vina v1.2.7 + prep-v2-chemgraph on Astex85 (85 complexes × 3 seeds, exh=8, pad=4 Å, pH 7.4): 76.5% Top-1 ≤ 2.0 Å (+3.2 pp vs v0.3.24), 93.3% Top-5, 98.8% PB-Valid (84/84 completed, 1 fail-closed VO4 kept in denominator).'
            : `Current protocol deviates from the Astex85 benchmark scope (${scopeState.reasons.join(', ')}).`;
          prepChemicalAuditEl.innerHTML = `
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:4px;flex-wrap:wrap;">
              <span style="font-size:10px;font-weight:700;color:#334155;">LIGAND CHEMICAL AUDIT (PRE-RUN)</span>
              <span style="font-size:9.5px;font-weight:700;padding:1px 6px;border-radius:4px;${badgeStyle}">
                ${warnCount > 0 ? `${warnCount} warning${warnCount > 1 ? 's' : ''}` : 'No warnings'} · ${escapeHtml(protoTag)}
              </span>
            </div>
            <div id="prep-audit-external-target-note" style="display:none;margin-bottom:5px;padding:4px 6px;border-radius:5px;background:#eff6ff;border:1px solid #bfdbfe;color:#1e40af;font-size:9.5px;line-height:1.35;"></div>
            <div style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:4px;">
              <span id="prep-audit-net-charge-pill" style="font-size:9.5px;font-weight:700;padding:1px 6px;border-radius:4px;${fcPillStyle}">Net ${fcStr} (q=${netQ >= 0 ? '+' : ''}${netQ.toFixed(2)}e)</span>
              <span style="font-size:9.5px;padding:1px 6px;border-radius:4px;background:#f8fafc;border:1px solid #cbd5e1;color:#334155;">${polarH} polar HD</span>
              <span style="font-size:9.5px;padding:1px 6px;border-radius:4px;background:#f8fafc;border:1px solid #cbd5e1;color:#475569;">${escapeHtml(chargeModelLabel)}</span>
              <span id="prep-audit-benchmark-pill" data-benchmark-scope="${scopeState.inScope ? 'in_scope' : 'out_of_scope'}" title="${escapeHtml(scopeTitle)}" style="font-size:9.5px;font-weight:600;padding:1px 6px;border-radius:4px;background:${scopeBg};border:1px solid ${scopeBorder};color:${scopeColor};">${escapeHtml(scopeLabel)}</span>
            </div>
            <div style="font-size:10px;color:#475569;margin-bottom:4px;line-height:1.35;">
              ${Number(audit.heavy_atoms || 0)} heavy · ${Number(audit.explicit_h_atoms || 0)} explicit H · ${Number(audit.aromatic_rings || 0)} arom. ring${Number(audit.aromatic_rings || 0) === 1 ? '' : 's'} · ${Number(audit.connected_components || 1)} fragment${Number(audit.connected_components || 1) === 1 ? '' : 's'}${Number(audit.chiral_center_count || 0) > 0 ? ` · ${Number(audit.chiral_center_count)} stereo center${Number(audit.chiral_center_count) === 1 ? '' : 's'}` : ''}
              ${ad4Counts.length ? `<div style="margin-top:3px;font-family:ui-monospace,Consolas,monospace;font-size:9.5px;color:#475569;">AD4: ${ad4Counts.map(([k, v]) => `${escapeHtml(k)}×${Number(v)}`).join(' · ')}</div>` : ''}
              ${groups.length ? `<div style="margin-top:3px;display:flex;gap:3px;flex-wrap:wrap;">${groups.map((g) => `<span style="padding:0 5px;border-radius:4px;background:#f1f5f9;border:1px solid #cbd5e1;color:#334155;font-size:9.5px;">${escapeHtml(g)}</span>`).join('')}</div>` : ''}
            </div>
            ${
              auditWarnings.length > 0
                ? `<div style="display:flex;flex-direction:column;gap:3px;max-height:140px;overflow-y:auto;">
                    ${auditWarnings
                      .map((w) => {
                        const isWarn = w.severity === 'warn';
                        const rowBg = isWarn ? '#fffbeb' : '#f8fafc';
                        const rowBorder = isWarn ? '#fde68a' : '#e2e8f0';
                        const tagColor = isWarn ? '#92400e' : '#334155';
                        return `<div class="kite-chem-audit-row" data-audit-code="${escapeHtml(w.code || '')}" data-audit-severity="${escapeHtml(w.severity || 'info')}" style="padding:4px 6px;border:1px solid ${rowBorder};border-radius:5px;background:${rowBg};font-size:10px;line-height:1.35;color:#1e293b;">
                          <strong style="color:${tagColor};font-family:ui-monospace,Consolas,monospace;font-size:9.5px;">[${escapeHtml(w.code || 'audit')}]</strong> ${escapeHtml(w.message || '')}
                        </div>`;
                      })
                      .join('')}
                  </div>`
                : '<div style="font-size:10px;color:#15803d;">No chemical preparation anomalies flagged.</div>'
            }
            ${
              atomRows.length > 0
                ? `<details id="prep-atom-inspector-drawer"${prevDrawerOpen ? ' open' : ''} style="margin-top:6px;border:1px solid #dbe4f0;border-radius:6px;background:#ffffff;">
                    <summary style="cursor:pointer;padding:4px 7px;font-size:10px;font-weight:700;color:#1e3a8a;user-select:none;">
                      Chemical Prep Inspector — ${atomRows.length} Atoms${changedAtomCount > 0 ? ` · ${changedAtomCount} Changed` : ''}${userOverrideCount > 0 ? ` · ${userOverrideCount} Overridden` : ''}
                    </summary>
                    <div style="padding:5px 6px 6px;border-top:1px solid #e2e8f0;">
                      <div style="display:flex;gap:4px;margin-bottom:5px;flex-wrap:wrap;align-items:center;">
                        <button type="button" class="kite-btn xs primary" data-prep-atom-filter="all">All (${atomRows.length})</button>
                        <button type="button" class="kite-btn xs" data-prep-atom-filter="changed">Changed (${changedAtomCount})</button>
                        <button type="button" class="kite-btn xs" data-prep-atom-filter="polar">Polar / H-Bond</button>
                        <button type="button" class="kite-btn xs" data-prep-atom-filter="charged">Ionized / |q|≥0.2</button>
                        ${userOverrideCount > 0 || Object.keys(prepAtomChargeOverrides).length > 0 ? '<button type="button" id="btn-prep-reset-overrides" class="kite-btn xs" style="margin-left:auto;color:#b45309;border-color:#fcd34d;background:#fffbeb;">Reset Overrides</button>' : ''}
                      </div>
                      <div style="max-height:180px;overflow-y:auto;border:1px solid #e2e8f0;border-radius:5px;">
                        <table style="width:100%;border-collapse:collapse;font-size:9.5px;">
                          <thead>
                            <tr style="background:#f8fafc;color:#475569;text-align:left;">
                              <th style="padding:3px 4px;">Atom</th>
                              <th style="padding:3px 4px;">AD4</th>
                              <th style="padding:3px 4px;text-align:right;">FC (Override)</th>
                              <th style="padding:3px 4px;text-align:right;">q (e)</th>
                              <th style="padding:3px 4px;text-align:right;">HD (qH)</th>
                              <th style="padding:3px 4px;">Roles</th>
                            </tr>
                          </thead>
                          <tbody id="prep-atom-inspector-tbody">${renderInspectorRows('all')}</tbody>
                        </table>
                      </div>
                    </div>
                  </details>`
                : ''
            }`;

          const inspectorTbody = prepChemicalAuditEl.querySelector('#prep-atom-inspector-tbody');
          const bindOverrideButtons = () => {
            if (!inspectorTbody) return;
            inspectorTbody.querySelectorAll('[data-prep-fc-atom]').forEach((ovBtn) => {
              ovBtn.addEventListener('click', (ev) => {
                ev.stopPropagation?.();
                const aKey = String(ovBtn.getAttribute('data-prep-fc-atom') ?? '');
                const val = Number(ovBtn.getAttribute('data-prep-fc-val'));
                if (!aKey || !Number.isInteger(val)) return;
                if (Object.prototype.hasOwnProperty.call(prepAtomChargeOverrides, aKey) && prepAtomChargeOverrides[aKey] === val) {
                  delete prepAtomChargeOverrides[aKey];
                } else {
                  prepAtomChargeOverrides[aKey] = val;
                }
                refreshPrepBenchmarkScopePill();
                onPrepConfigChange?.(readPrepConfig());
              });
            });
          };
          if (inspectorTbody && atomRows.length > 0) {
            bindOverrideButtons();
            const filterBtns = Array.from(
              prepChemicalAuditEl.querySelectorAll('[data-prep-atom-filter]')
            );
            for (const btn of filterBtns) {
              btn.addEventListener('click', () => {
                const mode = btn.getAttribute('data-prep-atom-filter') || 'all';
                for (const b of filterBtns) {
                  b.classList.toggle('primary', b === btn);
                }
                inspectorTbody.innerHTML = renderInspectorRows(mode);
                bindOverrideButtons();
              });
            }
          }
          const btnResetOv = prepChemicalAuditEl.querySelector('#btn-prep-reset-overrides');
          btnResetOv?.addEventListener('click', () => {
            prepAtomChargeOverrides = {};
            refreshPrepBenchmarkScopePill();
            onPrepConfigChange?.(readPrepConfig());
          });
          refreshLigandAuditTargetNote();
        } else {
          prepChemicalAuditEl.style.display = 'none';
          prepChemicalAuditEl.innerHTML = '';
          delete prepChemicalAuditEl.dataset.auditWarnings;
        }
      }

      if (prepSummaryMeta) {
        const retainedW =
          report.retained_waters !== undefined ? report.retained_waters : 0;
        const retainedCofs = Array.isArray(report.retained_cofactors)
          ? report.retained_cofactors
          : [];
        const flexList = Array.isArray(report.flexible_residues) ? report.flexible_residues : [];
        const flexStr = flexList.length ? flexList.join(', ') : 'none';
        const rotBonds =
          report.ligand_rotatable_bonds !== undefined ? report.ligand_rotatable_bonds : 0;
        const cofPart = retainedCofs.length ? ` · Retained cofactors: ${retainedCofs.join(', ')}` : '';
        const bufPart = strippedBufAtoms > 0 ? ` · Buffers stripped: ${strippedBufAtoms} atoms` : '';
        prepSummaryMeta.textContent = `Waters kept: ${retainedW}${cofPart}${bufPart} · Flex res: ${flexStr} · Rot. bonds: ${rotBonds}`;
      }
    },
    showStereoConfirmPrompt(message, { onConfirm, onCancel } = {}) {
      if (!dockStereoConfirmBox) return;
      dockStereoConfirmBox.style.display = 'block';
      dockStereoConfirmBox.dataset.stereoState = 'pending';
      dockStereoConfirmBox.innerHTML = `
        <div style="font-weight:700;margin-bottom:4px;">Stereo-Defining Explicit H Guard (Blocked Before Docking)</div>
        <div style="font-size:10.5px;line-height:1.4;margin-bottom:6px;">${escapeHtml(message)}</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button type="button" id="btn-stereo-guard-cancel" class="kite-btn sm">Cancel (Keep Safe)</button>
          <button type="button" id="btn-stereo-guard-confirm" class="kite-btn sm primary">Confirm Lossy Stereo-H Strip &amp; Run</button>
        </div>
      `;
      let handled = false;
      const cancelBtn = dockStereoConfirmBox.querySelector('#btn-stereo-guard-cancel');
      const confirmBtn = dockStereoConfirmBox.querySelector('#btn-stereo-guard-confirm');
      cancelBtn?.addEventListener('click', () => {
        if (handled) return;
        handled = true;
        if (cancelBtn) cancelBtn.disabled = true;
        if (confirmBtn) confirmBtn.disabled = true;
        dockStereoConfirmBox.style.display = 'none';
        dockStereoConfirmBox.dataset.stereoState = '';
        dockStereoConfirmBox.innerHTML = '';
        onCancel?.();
      });
      confirmBtn?.addEventListener('click', () => {
        if (handled) return;
        handled = true;
        if (cancelBtn) cancelBtn.disabled = true;
        if (confirmBtn) confirmBtn.disabled = true;
        dockStereoConfirmBox.style.display = 'none';
        dockStereoConfirmBox.dataset.stereoState = '';
        dockStereoConfirmBox.innerHTML = '';
        onConfirm?.();
      });
    },
    showStereoInvalidatedNotice(reason = '') {
      if (!dockStereoConfirmBox) return;
      const detail = String(reason || 'Docking settings changed').trim();
      dockStereoConfirmBox.style.display = 'block';
      dockStereoConfirmBox.dataset.stereoState = 'invalidated';
      dockStereoConfirmBox.innerHTML = `
        <div style="font-weight:700;margin-bottom:3px;">Previous Stereo-H Warning Cleared</div>
        <div style="font-size:10.5px;line-height:1.4;margin-bottom:5px;">${escapeHtml(detail)}. The prior confirmation was invalidated — click <strong>Run Docking</strong> again to validate the current setup.</div>
        <div><button type="button" id="btn-stereo-guard-dismiss" class="kite-btn sm">Dismiss</button></div>
      `;
      dockStereoConfirmBox.querySelector('#btn-stereo-guard-dismiss')?.addEventListener('click', () => {
        dockStereoConfirmBox.style.display = 'none';
        dockStereoConfirmBox.dataset.stereoState = '';
        dockStereoConfirmBox.innerHTML = '';
      });
    },
    clearStereoConfirmPrompt() {
      if (!dockStereoConfirmBox) return;
      dockStereoConfirmBox.style.display = 'none';
      dockStereoConfirmBox.dataset.stereoState = '';
      dockStereoConfirmBox.innerHTML = '';
    },
    getPrepConfig() {
      return readPrepConfig();
    },
    setPrepConfig(prep) {
      applyPrepConfig(prep);
    },
    getDockingConfig() {
      return readDockingConfig();
    },
    setDockingConfig(cfg) {
      applyDockingConfig(cfg);
    },
    getDockingSpec() {
      const resolveLiveBoxNum = (pair, stateVal) => {
        const raw = parseFloat(pair?.[1]?.value);
        if (Number.isFinite(raw) && Math.abs(raw - Number(stateVal)) > 0.101) {
          return raw;
        }
        return Number(stateVal);
      };
      const livePadRaw = parseFloat(paddingInput?.value);
      const livePad =
        Number.isFinite(livePadRaw) && Math.abs(livePadRaw - Number(gridBoxState.padding_angstrom)) > 0.101
          ? Math.max(0, Math.min(40, livePadRaw))
          : gridBoxState.padding_angstrom;
      return {
        complex_id: complexSelect.value,
        grid_box: {
          center: [
            resolveLiveBoxNum(gbControls.cx, gridBoxState.center[0]),
            resolveLiveBoxNum(gbControls.cy, gridBoxState.center[1]),
            resolveLiveBoxNum(gbControls.cz, gridBoxState.center[2]),
          ],
          size: [
            Math.max(12, Math.min(200, resolveLiveBoxNum(gbControls.sx, gridBoxState.size[0]))),
            Math.max(12, Math.min(200, resolveLiveBoxNum(gbControls.sy, gridBoxState.size[1]))),
            Math.max(12, Math.min(200, resolveLiveBoxNum(gbControls.sz, gridBoxState.size[2]))),
          ],
          padding_angstrom: livePad,
        },
        ...readDockingConfig(),
      };
    },
    setCapabilities(caps) {
      this.setDockingCapabilities(caps);
    },
    setDockingCapabilities(caps) {
      lastCapabilities = caps || null;
      if (dockDiscoveredBinSelect) {
        const prev = dockDiscoveredBinSelect.value || '';
        const bins = Array.isArray(caps?.discovered_binaries) ? caps.discovered_binaries : [];
        dockDiscoveredBinSelect.innerHTML = [
          `<option value="">${
            caps?.resolved_kite_bin_path
              ? `Auto (${escapeHtml(caps.resolved_kite_bin_path)})`
              : 'Auto-resolve default'
          }</option>`,
          ...bins.map(
            (b) =>
              `<option value="${escapeHtml(b.path)}" ${
                b.path === prev ? 'selected' : ''
              }>${escapeHtml(b.version || b.source || 'kite')} · ${escapeHtml(b.path)}</option>`
          ),
        ].join('');
      }
      if (
        !dockUserTouchedPipeline &&
        !caps?.resolved_kite_bin_path &&
        !getEffectiveBinPath() &&
        caps?.resolved_vina_bin_path
      ) {
        dockPipeline = 'vina';
      }
      if (dockCapInfo) {
        if (!caps) {
          dockCapInfo.textContent = 'Probing docking binaries...';
        } else {
          const cores = caps.detected_cpu_cores ?? '—';
          const ver = caps.binary_version || caps.builtin_engine_version || '';
          const calib = caps.calibration_available ? 'ready' : 'none';
          if (caps.resolved_kite_bin_path) {
            const pathText = `${ver ? `${ver} · ` : ''}${caps.resolved_kite_bin_path}`;
            const vinaNote = caps.vina_binary_version ? ` · Vina: ${caps.vina_binary_version}` : '';
            dockCapInfo.textContent = `${pathText} · ${cores} CPUs · Calib: ${calib}${vinaNote}`;
          } else if (caps.resolved_vina_bin_path) {
            const vinaLabel = caps.vina_binary_version || 'AutoDock Vina';
            dockCapInfo.textContent = `KITE CLI: not found (Browse or set KITE_BIN_PATH) · ${vinaLabel} · ${caps.resolved_vina_bin_path} · ${cores} CPUs`;
          } else {
            dockCapInfo.textContent = `No KITE CLI or Vina binary detected · ${cores} CPUs · Calib: ${calib}`;
          }
        }
      }
      if (Array.isArray(caps?.managed_engines)) {
        engineCatalog = caps.managed_engines;
      }
      affinityPanel.renderCapabilitiesTiers(lastCapabilities, lastDoctorReport);
      tab5AffinityPanel.setCapabilities(lastCapabilities, lastDoctorReport);
      syncDockProfileAndPipeline();
    },
    setEngineCatalog(entries) {
      engineCatalog = Array.isArray(entries) ? entries : [];
      syncDockProfileAndPipeline();
    },
    setDoctorReport(report) {
      lastDoctorReport = report || null;
      affinityPanel.renderCapabilitiesTiers(lastCapabilities, lastDoctorReport);
      tab5AffinityPanel.setCapabilities(lastCapabilities, lastDoctorReport);
    },
    setApexDiagnostic(title, text) {
      if (!apexDiagDetails || !apexDiagSummary || !apexDiagOutput) return;
      apexDiagDetails.style.display = 'block';
      apexDiagDetails.open = true;
      apexDiagSummary.textContent = title || 'CLI Diagnostics';
      apexDiagOutput.textContent = text || '';
    },
    setApexScoreResult(report) {
      if (!apexScoreResults || !apexScoreBadge) return;
      if (!report) {
        apexScoreBadge.textContent = 'Ready';
        apexScoreBadge.className = 'kite-badge';
        apexScoreResults.textContent = 'Run 3-CNN Score or 28-Ch Voxel Typing without re-docking.';
        return;
      }
      lastApexScoreRawJson = report.raw_json || '';
      if (diagActualJsonInput && lastApexScoreRawJson) {
        diagActualJsonInput.value = lastApexScoreRawJson;
      }
      apexScoreBadge.textContent = `${report.pose_count ?? report.poses?.length ?? 0} scored (${report.cnn_device || 'cpu'})`;
      apexScoreBadge.className = 'kite-badge ok';
      const rows = (report.poses || [])
        .map((p) => {
          const models = p.model_scores
            ? Object.entries(p.model_scores)
                .map(([k, v]) => `${k.replace('crossdock_default2018_', 'cd_')}:${Number(v).toFixed(3)}`)
                .join(' ')
            : '';
          return `Pose #${p.pose_index + 1}: CNN ${Number(p.cnn_score).toFixed(4)} | pK ${Number(p.cnn_affinity_pk).toFixed(3)}${models ? ` | ${models}` : ''}`;
        })
        .join('\n');
      const fallbackNote = report.cuda_fallback_reason ? `\nCUDA fallback: ${report.cuda_fallback_reason}` : '';
      apexScoreResults.innerHTML = `<pre class="kite-diag-box">${escapeHtml(
        `${report.operation} (${report.receptor_typing})${fallbackNote}\n${rows}`
      )}</pre>`;
    },
    setApexTypeRawResult(report) {
      if (!apexScoreResults || !apexScoreBadge) return;
      if (!report) return;
      apexScoreBadge.textContent = `${report.pose_count ?? 0} typed`;
      apexScoreBadge.className = 'kite-badge accent';
      const summary = (report.poses || [])
        .map(
          (p) =>
            `Pose #${p.pose_index + 1}: ${p.ligand_atom_count} typed atoms @ [${(p.center || [])
              .map((v) => Number(v).toFixed(2))
              .join(', ')}]`
        )
        .join('\n');
      apexScoreResults.innerHTML = `<pre class="kite-diag-box">${escapeHtml(
        `Receptor typed atoms: ${report.receptor_atom_count ?? 0}\n${summary}`
      )}</pre>`;
    },
    setApexVerifyResult(report) {
      if (!apexScoreResults || !apexScoreBadge) return;
      if (!report) return;
      apexScoreBadge.textContent = report.verified ? 'Parity Pass' : 'Parity Mismatch';
      apexScoreBadge.className = `kite-badge ${report.verified ? 'ok' : 'err'}`;
      apexScoreResults.innerHTML = `<pre class="kite-diag-box">${escapeHtml(
        `verified: ${report.verified}\npose_count: ${report.pose_count ?? '—'}\nmax_score_diff: ${report.max_score_diff ?? '—'}\nmax_affinity_diff: ${report.max_affinity_diff ?? '—'}\n${report.message || ''}`
      )}</pre>`;
    },
    setGridBox(box) {
      syncGridBoxInputs(box);
    },
    getGridBox() {
      return {
        center: [...gridBoxState.center],
        size: [...gridBoxState.size],
        padding_angstrom: gridBoxState.padding_angstrom,
        visible: gridBoxState.visible,
      };
    },
    setDockingBusy(busy) {
      dockingBusy = Boolean(busy);
      const initialStage = isWasmWeb ? 'Starting Pure-Rust Vina WASM worker...' : dockInitialStageLabel(dockPipeline);
      syncRunDockingButtonLabel();
      if (btnCancelDocking) {
        btnCancelDocking.style.display = busy && isWasmWeb && typeof onCancelDocking === 'function' ? '' : 'none';
        btnCancelDocking.disabled = false;
        btnCancelDocking.textContent = 'Cancel';
      }
      const badgeEl = mount.querySelector('#dock-engine-badge');
      if (dockElapsedTimer) {
        clearInterval(dockElapsedTimer);
        dockElapsedTimer = null;
      }
      if (busy) {
        badgeEl.textContent = '0% · Running';
        badgeEl.className = 'kite-badge warn';
        dockStartWallMs = Date.now();
        dockCurrentPercent = 0;
        dockProgressStepsList = [
          { stage: initialStage, elapsedSec: '0.0s', done: false },
        ];
        if (dockProgressPanel) dockProgressPanel.style.display = 'block';
        if (dockProgressStage) dockProgressStage.textContent = initialStage;
        if (dockProgressPct) dockProgressPct.textContent = '0%';
        if (dockProgressElapsed) dockProgressElapsed.textContent = '0.0s';
        if (dockProgressFill) dockProgressFill.style.width = '0%';
        if (dockProgressNote) {
          dockProgressNote.style.display = 'none';
          dockProgressNote.textContent = '';
        }
        renderDockProgressSteps();
        if (typeof setInterval === 'function') {
          dockElapsedTimer = setInterval(() => {
            if (dockProgressElapsed) {
              dockProgressElapsed.textContent = `${((Date.now() - dockStartWallMs) / 1000).toFixed(1)}s`;
            }
          }, 100);
          dockElapsedTimer?.unref?.();
        }
      } else {
        if (dockStartWallMs > 0 && dockProgressElapsed) {
          dockProgressElapsed.textContent = `${((Date.now() - dockStartWallMs) / 1000).toFixed(1)}s`;
        }
        if (dockCurrentPercent < 100) {
          if (dockProgressPanel) dockProgressPanel.style.display = 'none';
          syncDockProfileAndPipeline();
        }
      }
    },
    setDockingProgress(evt) {
      if (!evt) {
        if (dockElapsedTimer) {
          clearInterval(dockElapsedTimer);
          dockElapsedTimer = null;
        }
        dockCurrentPercent = 0;
        dockProgressStepsList = [];
        if (dockProgressPanel) dockProgressPanel.style.display = 'none';
        if (dockProgressNote) {
          dockProgressNote.style.display = 'none';
          dockProgressNote.textContent = '';
        }
        if (dockProgressSteps) dockProgressSteps.innerHTML = '';
        return;
      }
      if (dockProgressPanel) dockProgressPanel.style.display = 'block';
      const rawPct = Math.round(Number(evt.percent ?? 0));
      const pct = Number.isFinite(rawPct) ? Math.max(dockCurrentPercent, Math.min(100, rawPct)) : dockCurrentPercent;
      dockCurrentPercent = pct;
      const elapsedMs = Number.isFinite(Number(evt.elapsed_ms))
        ? Math.max(0, Number(evt.elapsed_ms))
        : Math.max(0, Date.now() - (dockStartWallMs || Date.now()));
      const elapsedText = `${(elapsedMs / 1000).toFixed(1)}s`;
      if (dockProgressPct) dockProgressPct.textContent = `${pct}%`;
      if (dockProgressElapsed) dockProgressElapsed.textContent = elapsedText;
      if (dockProgressFill) dockProgressFill.style.width = `${pct}%`;

      const stage = String(evt.stage || '').trim();
      if (stage) {
        if (dockProgressStage) dockProgressStage.textContent = stage;
        const badgeEl = mount.querySelector('#dock-engine-badge');
        if (badgeEl && btnRunDocking.disabled) {
          badgeEl.textContent = `${pct}% · ${stage.length > 22 ? `${stage.slice(0, 21)}…` : stage}`;
          badgeEl.className = 'kite-badge warn';
        }
        if (
          dockProgressStepsList.length === 1 &&
          dockProgressStepsList[0].stage.startsWith('Starting ')
        ) {
          dockProgressStepsList = [];
        }
        const prev = dockProgressStepsList[dockProgressStepsList.length - 1];
        if (!prev || prev.stage !== stage) {
          for (const item of dockProgressStepsList) item.done = true;
          dockProgressStepsList.push({
            stage,
            elapsedSec: elapsedText,
            done: pct >= 100,
          });
        } else {
          prev.elapsedSec = elapsedText;
          if (pct >= 100) prev.done = true;
        }
        renderDockProgressSteps();
      }

      if (evt.detail && dockProgressNote) {
        dockProgressNote.style.display = 'block';
        dockProgressNote.textContent = String(evt.detail);
      }
      if (tab5AffinityPanel.isBusy?.()) {
        tab5AffinityPanel.setProgress(evt);
      }
    },
    setDockingResult(result, activePoseId = null) {
      lastDockingResult = result || null;
      const badgeEl = mount.querySelector('#dock-engine-badge');
      if (!result) {
        currentPoses = [];
        selectedPoseId = null;
        const idleAnalyzeBadge = mount.querySelector('#analyze-pose-badge');
        if (idleAnalyzeBadge) {
          idleAnalyzeBadge.textContent = resolveMolstarPosePillLabel({
            activePose: null,
            activeBatchRowFailed: null,
            hasCrystalLigand: activeReceptorHasCrystalLigand,
          });
          idleAnalyzeBadge.title = '';
        }
        if (dockRunMeta) {
          dockRunMeta.textContent = 'Ready · Select an engine and run docking to inspect poses.';
        }
        if (dockFallbackBanner) {
          dockFallbackBanner.style.display = 'none';
          dockFallbackBanner.textContent = '';
        }
        if (dockPoolCounts) dockPoolCounts.innerHTML = '';
        if (dockProgressPanel && !btnRunDocking.disabled) {
          dockProgressPanel.style.display = 'none';
        }
        syncDockProfileAndPipeline();
        affinityPanel.renderAffinityRunSummary(null, false);
        tab5AffinityPanel.setDockingResult(null);
        renderDockingArtifactsBar(null);
        if (dockNextStepBar) dockNextStepBar.style.display = 'none';
        renderDockingTable();
        if (btnCopyDockMethods) btnCopyDockMethods.disabled = true;
        if (btnDockPubTable) btnDockPubTable.disabled = true;
        return;
      }
      const engineMode = result.engine_mode || `kite-apex:${result.profile || 'apex'}`;
      badgeEl.textContent = engineMode;
      badgeEl.className = 'kite-badge ok';
      currentPoses = Array.isArray(result.poses) ? result.poses : [];
      if (btnCopyDockMethods) btnCopyDockMethods.disabled = currentPoses.length === 0;
      if (btnDockPubTable) btnDockPubTable.disabled = currentPoses.length === 0;
      if (currentPoses.length > 0) {
        usageSurveyModal?.recordJobCompleted?.();
      }
      selectedPoseId = activePoseId ?? (currentPoses[0]?.pose_id ?? null);
      if (dockRunMeta) {
        const backend = result.compute_backend || result.cnn_device || 'cpu';
        const verStr = result.binary_version ? `${result.binary_version} · ` : '';
        const timings = [];
        if (result.search_seconds != null) timings.push(`search ${Number(result.search_seconds).toFixed(2)}s`);
        if (result.cnn_seconds != null) timings.push(`cnn ${Number(result.cnn_seconds).toFixed(2)}s`);
        if (timings.length === 0 && result.elapsed_ms !== undefined) timings.push(`${result.elapsed_ms} ms`);
        const poolVal =
          result.candidate_pool_size !== undefined ? result.candidate_pool_size : currentPoses.length;
        dockRunMeta.textContent = `${verStr}${engineMode} · ${backend} · pool ${poolVal} · ${timings.join(' · ')}`;
      }
      if (dockFallbackBanner) {
        if (result.cuda_fallback_reason) {
          dockFallbackBanner.style.display = 'block';
          dockFallbackBanner.textContent = `CUDA fallback to CPU: ${result.cuda_fallback_reason}`;
        } else {
          dockFallbackBanner.style.display = 'none';
          dockFallbackBanner.textContent = '';
        }
      }
      if (dockPoolCounts) {
        const counts = result.pool_counts_by_engine;
        dockPoolCounts.innerHTML =
          counts && typeof counts === 'object'
            ? Object.entries(counts)
                .map(([k, v]) => `<span class="kite-breakdown-pill"><span>${escapeHtml(k)}</span>${v}</span>`)
                .join('')
            : '';
      }
      if (selectedPoseId != null) {
        const pose = currentPoses.find((p) => p.pose_id === selectedPoseId);
        const analyzeBadge = mount.querySelector('#analyze-pose-badge');
        if (analyzeBadge) {
          if (pose) {
            const scoreSummary = formatPoseScoreSummary(pose, result);
            const rmsdSuffix =
              pose.crystal_rmsd_angstrom != null && Number.isFinite(Number(pose.crystal_rmsd_angstrom))
                ? ` · RMSD ${Number(pose.crystal_rmsd_angstrom).toFixed(2)} Å`
                : '';
            analyzeBadge.textContent = `Pose #${pose.pose_id} (${scoreSummary.badgeMetric}${rmsdSuffix})`;
            analyzeBadge.title = scoreSummary.affinityTooltip;
          } else {
            analyzeBadge.textContent = `Pose #${selectedPoseId}`;
            analyzeBadge.title = '';
          }
        }
      }
      renderDockingArtifactsBar(result.artifacts);
      if (dockNextStepBar) {
        dockNextStepBar.style.display = currentPoses.length > 0 ? 'flex' : 'none';
      }
      affinityPanel.renderAffinityRunSummary(result, currentPoses.length > 0);
      tab5AffinityPanel.setDockingResult(result);
      renderDockingTable();
    },
    resetTab5SessionState(opts = {}) {
      tab5AffinityPanel.resetSessionState(opts);
    },
    resetTab5EndpointPolicy() {
      tab5AffinityPanel.resetEndpointPolicy();
    },
    getTab5ExperimentalSourceState() {
      return tab5AffinityPanel.getExperimentalSourceState();
    },
    resetAnalysisPanels(opts = {}) {
      resetAllAnalysisPanels(opts);
    },
    setAnalysisLigandTargetGuard(guard = null) {
      mutationLabCtrl?.setLigandTargetGuard?.(guard);
      medchemLabCtrl?.setLigandTargetGuard?.(guard);
      pharmacophoreCtrl?.setLigandTargetGuard?.(guard);
      densityStudioCtrl?.setLigandTargetGuard?.(guard);
      hydrositeCtrl?.setLigandTargetGuard?.(guard);
      trustShieldCtrl?.setLigandTargetGuard?.(guard);
    },
    setMutationLabLigandTargetGuard(guard = null) {
      mutationLabCtrl?.setLigandTargetGuard?.(guard);
    },
    openStudioPngModal(caps = null) {
      studioPngModal.open(caps ?? onGetStudioPngCapabilities?.());
    },
    closeStudioPngModal() {
      studioPngModal.close();
    },
    openPublicationFigureModal() {
      pubFigureModal.open();
    },
    closePublicationFigureModal() {
      pubFigureModal.close();
    },
    openDockingTableModal(source = null) {
      dockTableModal.open(source);
    },
    closeDockingTableModal() {
      dockTableModal.close();
    },
    openMdPubStudioModal(opts = {}) {
      mdPubStudioModal.open(opts);
    },
    closeMdPubStudioModal() {
      mdPubStudioModal.close();
    },
    openAffinityPubStudioModal(opts = {}) {
      affPubStudioModal.open(opts);
    },
    closeAffinityPubStudioModal() {
      affPubStudioModal.close();
    },
    openMethodsWriterModal() {
      methodsWriterModal.open();
    },
    closeMethodsWriterModal() {
      methodsWriterModal.close();
    },
    getMethodsWriterReport() {
      return methodsWriterModal.getReport();
    },
    setTab5Busy(busy, label = '', opts = {}) {
      tab5AffinityPanel.setBusy(busy, label, opts);
    },
    setTab5Progress(evt) {
      tab5AffinityPanel.setProgress(evt);
    },
    setTab5UniversalBatchReport(report) {
      tab5AffinityPanel.setUniversalBatchReport(report);
    },
    setTab5ApexSupportReport(report) {
      tab5AffinityPanel.setApexSupportReport(report);
    },
    setTab5ValidationReport(report, opts = null) {
      tab5AffinityPanel.setValidationReport(report, opts);
    },
    getTab5State() {
      return tab5AffinityPanel.getState();
    },
    setTab5WorkflowMode(mode) {
      tab5AffinityPanel.setWorkflowMode(mode);
    },
    getTab5AffinityConfig() {
      return tab5AffinityPanel.getAffinityConfig();
    },
    getAffinityConfig() {
      return affinityPanel.getAffinityConfig();
    },
    setAffinityConfig(cfg) {
      affinityPanel.setAffinityConfig(cfg);
    },
    setRescoreBusy(busy) {
      affinityPanel.setRescoreBusy(busy);
    },
    setPoseComparisonReport(report) {
      poseComparisonPanel.setReport(report);
    },
    getPoseComparisonReport() {
      return poseComparisonPanel.getReport();
    },
    setPoseComparisonBusy(busy) {
      poseComparisonPanel.setBusy(busy);
    },
    setSelectedPoseId(poseId) {
      selectedPoseId = poseId;
      renderDockingTable();
    },
    setCrystalOverlayVisible(visible) {
      crystalOverlayVisible = Boolean(visible);
      sceneAppearanceState = normalizeSceneAppearance({
        ...sceneAppearanceState,
        components: {
          ...sceneAppearanceState.components,
          crystalLigand: {
            ...sceneAppearanceState.components.crystalLigand,
            visible: crystalOverlayVisible,
          },
        },
      });
      syncAppearanceControls();
      return crystalOverlayVisible;
    },
    getCrystalOverlayVisible() {
      return crystalOverlayVisible;
    },
    setAnalyzeLigandTarget(target) {
      analyzeLigandTarget = target === 'crystal' ? 'crystal' : 'pose';
      syncRedockingDisplay();
      return analyzeLigandTarget;
    },
    getAnalyzeLigandTarget() {
      return analyzeLigandTarget;
    },
    setInteractions(rows) {
      allInteractions = Array.isArray(rows) ? rows : [];
      selectedInteractionIdx = -1;
      renderInteractionsTable();
    },
    setSequenceReport(report) {
      sequenceReport = report || null;
      sequenceResidueMap = new Map();
      orderedSeqKeys = [];
      const seenOrd = new Set();
      const chains = Array.isArray(sequenceReport?.chains) ? sequenceReport.chains : [];
      for (const ch of chains) {
        for (const res of ch.residues || []) {
          const rawKey = `${res.chain}:${res.res_seq}`;
          const normKey = normalizeResidueKey(rawKey) || rawKey;
          sequenceResidueMap.set(rawKey, res);
          if (normKey !== rawKey) sequenceResidueMap.set(normKey, res);
          if (!seenOrd.has(normKey)) {
            seenOrd.add(normKey);
            orderedSeqKeys.push(normKey);
          }
        }
      }
      const chainIds = chains.map((c) => c.chain_id);
      if (seqChainFilter !== 'ALL' && !chainIds.includes(seqChainFilter)) {
        seqChainFilter = 'ALL';
      }
      seqChainSelect.innerHTML = [
        '<option value="ALL">All Chains</option>',
        ...chains.map(
          (c) =>
            `<option value="${escapeHtml(c.chain_id)}" ${
              c.chain_id === seqChainFilter ? 'selected' : ''
            }>Chain ${escapeHtml(c.chain_id)} (${c.residue_count ?? c.residues?.length ?? 0})</option>`
        ),
      ].join('');
      seqChainSelect.value = seqChainFilter;
      mutationLabCtrl?.populateResidues(sequenceReport);
      const filteredSel = selectedResiduesList.filter((k) => resolveEntityMetaByKey(k) !== null);
      if (filteredSel.length !== selectedResiduesList.length) {
        selectedResiduesList = filteredSel;
        selectedResiduesSet = new Set(filteredSel);
      }
      selectedSeqKey = filteredSel.length > 0 ? filteredSel[filteredSel.length - 1] : null;
      if (hoveredSeqKey && !resolveEntityMetaByKey(hoveredSeqKey)) {
        hoveredSeqKey = null;
      }
      populateSelectableAtoms(sequenceReport?.selectable_atoms || []);
      syncMeasurementControls();
      renderSequenceStrip();
      residueSelectionCtrl?.sync();
    },
    setActiveSequenceResidue(chain, resSeq, { hovered = false, modifiers = null, fromViewer = false } = {}) {
      const valid =
        chain !== null &&
        chain !== undefined &&
        String(chain).trim() !== '' &&
        resSeq !== null &&
        resSeq !== undefined &&
        Number.isFinite(Number(resSeq));
      const nextKey = valid ? `${String(chain).trim()}:${Number(resSeq)}` : null;
      if (hovered) {
        hoveredSeqKey = nextKey;
        syncSequenceResidueClasses(false);
        updateSequenceStatusBadge();
        return;
      }
      if (!nextKey) {
        applySelectedResiduesList([], { emit: false });
        renderDiagram2dViews();
        return;
      }
      if (fromViewer || modifiers) {
        toggleOrSelectResidueKey(nextKey, {
          shift: Boolean(modifiers?.shift),
          ctrl: Boolean(modifiers?.ctrl),
          allowToggleOff: true,
          emitSelectCallback: false,
        });
      } else {
        const nk = normalizeResidueKey(nextKey) || nextKey;
        applySelectedResiduesList([nk], { emit: false, scrollSelected: true });
      }
      renderDiagram2dViews();
    },
    setSelectedResidues(keys = [], { emit = false, scrollSelected = false } = {}) {
      return applySelectedResiduesList(keys, { emit, scrollSelected });
    },
    getSelectedResidues() {
      return [...selectedResiduesList];
    },
    applyResidueOverrideAction(action) {
      return applyResidueOverrideAction(action);
    },
    togglePinResidueLabels(keys) {
      return togglePinResidueLabels(keys);
    },
    triggerQuickSelect(kind) {
      return handleQuickSelectAction(kind);
    },
    showViewerContextMenu(opts) {
      return showViewerContextMenu(opts);
    },
    hideViewerContextMenu() {
      hideViewerContextMenu();
    },
    isViewerContextMenuOpen() {
      return Boolean(viewerCtxMenuEl);
    },
    setDiagram2dReport(report) {
      diagram2dReport = report || null;
      diagram2dFilter = null;
      diagram2dPinnedContacts.clear();
      diagram2dSelectedContactId = null;
      renderDiagram2dViews();
    },
    setDiagram2dTheme(themeId) {
      if (DIAGRAM_2D_THEMES[themeId]) {
        diagram2dThemeId = themeId;
        renderDiagram2dViews();
      }
      return diagram2dThemeId;
    },
    getDiagram2dTheme() {
      return diagram2dThemeId;
    },
    getDiagram2dSvg(idPrefix = 'kd2-side', exportOpts = {}) {
      return buildDiagram2dSvg(idPrefix, exportOpts);
    },
    setDiagram2dExpanded(expanded) {
      diagram2dExpanded = Boolean(expanded);
      renderDiagram2dViews();
      return diagram2dExpanded;
    },
    setDiagram2dDockHeight(heightPx) {
      return applyDiagram2dDockHeight(heightPx);
    },
    setMeasurementMode(mode) {
      const normalized = ['off', 'distance', 'angle', 'dihedral'].includes(mode) ? mode : 'off';
      measurementMode = normalized;
      pendingMeasureAtoms = [];
      syncMeasurementControls();
    },
    setPendingMeasurementAtoms(atoms) {
      pendingMeasureAtoms = Array.isArray(atoms) ? [...atoms] : [];
      renderPendingMeasureBanner();
    },
    setMeasurements(list) {
      measurementsList = Array.isArray(list) ? [...list] : [];
      renderMeasurementsTable();
    },
    setRepresentations(reps) {
      sceneAppearanceState = mergeRepresentationsIntoAppearance(sceneAppearanceState, reps);
      syncAppearanceControls();
    },
    setStudioSceneContext({ hasStructure = true, hasLigandAtoms = true } = {}) {
      studioArtisticCtrl.sync(sceneAppearanceState, { hasStructure, hasLigandAtoms });
    },
    resetStudioDocumentSession() {
      studioFreestyleCtrl.resetDocumentSession?.();
      studioArtisticCtrl.resetDocumentSession?.();
      if (studioRevealNotice) studioRevealNotice.style.display = 'none';
    },
    stopStudioWindPreview(opts = {}) {
      studioFreestyleCtrl.stopWindPreview?.(opts);
      studioArtisticCtrl.stopWindPreview?.(opts);
    },
    getStudioWindPreviewState() {
      return {
        freestyleRunning: Boolean(studioFreestyleCtrl.isWindPreviewRunning?.()),
        presetsRunning: Boolean(studioArtisticCtrl.isWindPreviewRunning?.()),
      };
    },
    setStudioRevealNotice(info) {
      if (!studioRevealNotice) return;
      if (!info || !info.surfaceOccluded) {
        studioRevealNotice.style.display = 'none';
        return;
      }
      if (studioRevealNoticeText) {
        studioRevealNoticeText.textContent =
          info.message ||
          `Ligand remains enclosed by the opaque surface (${Math.round(Number(info.visibleRatioAfter || 0) * 100)}% visible).`;
      }
      if (btnStudioRevealExposeLigand) {
        btnStudioRevealExposeLigand.style.display = info.suggestCarveCavity ? '' : 'none';
      }
      studioRevealNotice.style.display = 'flex';
    },
    setSceneAppearance(appearance) {
      sceneAppearanceState = normalizeSceneAppearance(appearance);
      crystalOverlayVisible = Boolean(sceneAppearanceState.components?.crystalLigand?.visible ?? true);
      syncPresetButtons(sceneAppearanceState.presetId);
      syncAppearanceControls();
      syncSequenceResidueClasses(false);
      residueSelectionCtrl?.sync();
    },
    setViewOptics(viewOptics, { pane = 'all', profile = null } = {}) {
      sceneAppearanceState = normalizeSceneAppearance({
        ...sceneAppearanceState,
        viewOptics: normalizeViewOptics(viewOptics),
      });
      if (profile && (pane === 'molstar' || pane === 'all')) {
        sideViewProfileMolstar = profile;
      }
      if (profile && (pane === 'studio' || pane === 'all')) {
        sideViewProfileStudio = profile;
      }
      syncViewOpticsAll();
    },
    setSideViewProfile(profile, pane = 'molstar') {
      if (pane === 'studio') {
        sideViewProfileStudio = profile || null;
        studioSideViewHud.setState(sceneAppearanceState.viewOptics, sideViewProfileStudio);
      } else {
        sideViewProfileMolstar = profile || null;
        molstarSideViewHud.setState(sceneAppearanceState.viewOptics, sideViewProfileMolstar);
      }
    },
    setSideViewVisible(visible, pane = 'all') {
      setSideViewHudVisible(visible, pane);
    },
    getSideViewVisible(pane = 'molstar') {
      return pane === 'studio' ? sideViewVisibleStudio : sideViewVisibleMolstar;
    },
    getSceneAppearance() {
      return normalizeSceneAppearance(sceneAppearanceState);
    },
    setSurfaceMetrics(metrics) {
      surfaceMetricsState = metrics || null;
      renderSurfaceSasaReadout();
    },
    setMdPickedPath(kind, pathStr) {
      if (kind === 'topology') {
        mdPickedTopoUpload = null;
        if (mdTopoPathInput) mdTopoPathInput.value = String(pathStr || '');
      } else {
        mdPickedTrajUpload = null;
        if (mdTrajPathInput) mdTrajPathInput.value = String(pathStr || '');
      }
    },
    setMdSession(summary) {
      mdSessionState = summary || null;
      mdAnalyzeError = null;
      mdReportAppliedSig = null;
      mdReportAppliedParams = null;
      mdReportStale = false;
      mdExternalOutdatedReason = null;
      applyMdFieldErrors([]);
      if (!summary) {
        mdReportState = null;
        mdPlaying = false;
        mdFrameState = {
          frameIndex: 0,
          totalFrames: 0,
          timePs: 0,
          rmsdAngstrom: null,
          ligandRmsdAngstrom: null,
          rgAngstrom: null,
          referenceFrame: 0,
        };
      } else {
        mdReportState = null;
        if (mdRefFrame) mdRefFrame.value = '0';
        if (mdStartFrame) mdStartFrame.value = '0';
        if (mdEndFrame) mdEndFrame.value = '';
        mdFrameState = {
          frameIndex: 0,
          totalFrames: Number(summary.frame_count ?? 0),
          timePs: Number(summary.start_time_ps ?? 0),
          rmsdAngstrom: 0,
          ligandRmsdAngstrom: Number(summary.ligand_atoms ?? 0) > 0 ? 0 : null,
          rgAngstrom: null,
          referenceFrame: 0,
        };
      }
      renderMdSessionInfo();
      renderMdFrameReadout();
      renderMdReportDetails();
      renderMdChartView();
      syncMdControlsState();
      mdMoviePanel?.setSession?.(mdSessionState);
      mdStoryboardPanel?.setSession?.(mdSessionState);
      mdGeometryAnd2dPanel?.setSession?.(mdSessionState);
      mdAdvancedPanel?.setSession?.(mdSessionState);
      if (!summary) {
        mdRmsfHeatmapActive = false;
        if (btnMdRmsf3d) {
          btnMdRmsf3d.classList.remove('active');
          btnMdRmsf3d.setAttribute('aria-pressed', 'false');
        }
        if (mdRmsfColorbar) mdRmsfColorbar.style.display = 'none';
      }
    },
    setMdFrameState(frameInfo = {}) {
      const nextFrameIndex = Number(frameInfo.frameIndex ?? mdFrameState.frameIndex ?? 0);
      const frameChanged = nextFrameIndex !== mdFrameState.frameIndex;
      const hasTimePs =
        Object.prototype.hasOwnProperty.call(frameInfo, 'timePs') &&
        frameInfo.timePs !== undefined;
      const hasRmsd =
        Object.prototype.hasOwnProperty.call(frameInfo, 'rmsdAngstrom') &&
        frameInfo.rmsdAngstrom !== undefined;
      const hasLigRmsd =
        Object.prototype.hasOwnProperty.call(frameInfo, 'ligandRmsdAngstrom') &&
        frameInfo.ligandRmsdAngstrom !== undefined;
      const hasRg =
        Object.prototype.hasOwnProperty.call(frameInfo, 'rgAngstrom') &&
        frameInfo.rgAngstrom !== undefined;
      const hasRefFrame =
        Object.prototype.hasOwnProperty.call(frameInfo, 'referenceFrame') &&
        frameInfo.referenceFrame !== undefined;
      mdFrameState = {
        frameIndex: nextFrameIndex,
        totalFrames: Number(frameInfo.totalFrames ?? mdSessionState?.frame_count ?? mdFrameState.totalFrames ?? 0),
        timePs: hasTimePs
          ? frameInfo.timePs === null
            ? null
            : Number(frameInfo.timePs)
          : frameChanged
            ? null
            : mdFrameState.timePs,
        rmsdAngstrom: hasRmsd
          ? frameInfo.rmsdAngstrom
          : frameChanged
            ? null
            : mdFrameState.rmsdAngstrom,
        ligandRmsdAngstrom: hasLigRmsd
          ? frameInfo.ligandRmsdAngstrom
          : frameChanged
            ? null
            : mdFrameState.ligandRmsdAngstrom,
        rgAngstrom: hasRg
          ? frameInfo.rgAngstrom
          : frameChanged
            ? null
            : mdFrameState.rgAngstrom,
        referenceFrame: hasRefFrame
          ? Math.max(0, Math.trunc(Number(frameInfo.referenceFrame) || 0))
          : mdFrameState.referenceFrame ?? 0,
      };
      if (typeof frameInfo.playing === 'boolean') {
        mdPlaying = frameInfo.playing;
      }
      renderMdFrameReadout();
      syncMdControlsState();
      mdGeometryAnd2dPanel?.setActiveFrame?.(mdFrameState.frameIndex, { rerender: mdChartTab === 'geometry' });
      mdAdvancedPanel?.setActiveFrame?.(mdFrameState.frameIndex, { rerender: mdChartTab === 'energy' });
      if (mdReportState && (mdChartTab === 'rmsd' || mdChartTab === 'rg_sasa')) {
        if (!updateMdChartCursor(mdChartHost, mdFrameState.frameIndex)) {
          renderMdChartView();
        }
      } else if (
        ['contacts', 'pca_fel', 'clusters', 'dssp'].includes(mdChartTab) &&
        mdReportState
      ) {
        renderMdChartView();
      }
    },
    syncMdAnalyzeInputs(partialParams = null) {
      writeMdAnalyzeInputsFromParams(partialParams);
    },
    markMdReportOutdatedExternally(reason = 'MD analysis cache updated outside UI') {
      if (!mdReportState) return;
      mdExternalOutdatedReason = String(reason || 'MD analysis report outdated');
      mdReportStale = true;
      renderMdParamFeedback();
      renderMdReportDetails();
      syncMdControlsState();
    },
    setMdAnalysisReport(report, appliedParams = null, opts = null) {
      mdReportState = report || null;
      mdExternalOutdatedReason = null;
      if (report) {
        mdAnalyzeError = null;
        const resolved = buildAppliedParamsFromReport(report, appliedParams);
        // KS-41: Only overwrite form inputs on explicit project restore (`syncInputs: true`).
        // During normal analysis completion, preserve any edits the user made while the job was
        // running, mark the completed report Outdated · Re-run, and keep exports blocked until re-run.
        if (opts?.syncInputs) {
          writeMdAnalyzeInputsFromParams(resolved);
        }
        mdReportAppliedParams = resolved;
        mdReportAppliedSig = computeMdParamSignature(resolved);
        const liveCfg = readMdAnalyzeConfigUi();
        const totalFrames = Number(mdSessionState?.frame_count ?? 0) || null;
        const liveCheck = collectMdAnalyzeValidationErrors(liveCfg, { totalFrames });
        applyMdFieldErrors(liveCheck.errors);
        mdReportStale = !liveCheck.valid || computeMdParamSignature(liveCfg) !== mdReportAppliedSig;
      } else {
        mdReportAppliedParams = null;
        mdReportAppliedSig = null;
        mdReportStale = false;
      }
      renderMdParamFeedback();
      renderMdReportDetails();
      renderMdChartView();
      syncMdControlsState();
      mdMoviePanel?.setSession?.(mdSessionState);
      mdStoryboardPanel?.setSession?.(mdSessionState);
      mdGeometryAnd2dPanel?.setMdReport?.(mdReportState);
      mdAdvancedPanel?.setMdReport?.(mdReportState);
    },
    setMdFieldErrors(errors = []) {
      applyMdFieldErrors(errors);
      renderMdReportDetails();
      syncMdControlsState();
    },
    getMdFieldErrors() {
      return Object.fromEntries(mdFieldErrors.entries());
    },
    isMdReportStale() {
      return Boolean(mdReportStale || mdFieldErrors.size > 0);
    },
    setMdAnalyzeError(errMsg) {
      mdAnalyzeError = errMsg ? String(errMsg) : null;
      renderMdParamFeedback();
      renderMdReportDetails();
      renderMdChartView();
      syncMdControlsState();
    },
    setMdGeometryReport(report) {
      mdGeometryAnd2dPanel?.setGeometryReport?.(report || null);
    },
    setMdBindingEnergyReport(report) {
      mdAdvancedPanel?.setBindingEnergyReport?.(report || null);
    },
    setMdThermodynamicsReport(report) {
      mdAdvancedPanel?.setThermodynamicsReport?.(report || null);
    },
    pinMdComparisonRun(runEntry) {
      mdAdvancedPanel?.pinRun?.(runEntry);
    },
    setMdComparisonReport(report) {
      mdAdvancedPanel?.setComparisonReport?.(report || null);
    },
    getMdPublicationFigureSvg() {
      return composePubFigure();
    },
    getMdPublicationReportHtml() {
      return buildMdPublicationReportHtml({
        session: mdSessionState,
        report: mdReportState,
        energyReport: mdAdvancedPanel.getBindingEnergyReport(),
        diagram2dSvg: mdGeometryAnd2dPanel.get2dOccupancySvg(),
        comparisonReport: mdAdvancedPanel.getComparisonReport(),
      });
    },
    setMd2dOccupancyDiagram(diagram, meta = null) {
      mdGeometryAnd2dPanel?.set2dOccupancyDiagram?.(diagram || null, meta);
    },
    getMd2dOccupancySvg() {
      return mdGeometryAnd2dPanel?.get2dOccupancySvg?.() || '';
    },
    setMdRmsfHeatmapState({ active = false, minRmsf = 0, maxRmsf = 0 } = {}) {
      mdRmsfHeatmapActive = Boolean(active);
      if (btnMdRmsf3d) {
        btnMdRmsf3d.classList.toggle('active', mdRmsfHeatmapActive);
        btnMdRmsf3d.setAttribute('aria-pressed', mdRmsfHeatmapActive ? 'true' : 'false');
      }
      if (mdRmsfColorbar) {
        mdRmsfColorbar.style.display = mdRmsfHeatmapActive ? 'inline-flex' : 'none';
      }
      if (mdRmsfCbMin) mdRmsfCbMin.textContent = `${Number(minRmsf).toFixed(2)} Å`;
      if (mdRmsfCbMax) mdRmsfCbMax.textContent = `${Number(maxRmsf).toFixed(2)} Å`;
    },
    setMdBusy(isBusy, label = null) {
      mdBusy = Boolean(isBusy);
      if (mdBusy) {
        mdAnalyzeError = null;
      }
      if (mdAnalyzeBadge && label) {
        mdAnalyzeBadge.textContent = label;
        mdAnalyzeBadge.className = `kite-badge ${mdBusy ? 'accent' : 'ok'}`;
      }
      renderMdReportDetails();
      renderMdChartView();
      syncMdControlsState();
    },
    setMdChartTab(tab) {
      if (
        [
          'rmsd',
          'rmsf',
          'rg_sasa',
          'contacts',
          'diagram2d',
          'geometry',
          'pca_fel',
          'clusters',
          'dccm',
          'dssp',
          'energy',
          'compare',
          'storyboard',
        ].includes(tab)
      ) {
        mdChartTab = tab;
        ensureMdDockHeightForTab(tab);
        renderMdChartView();
      }
      return mdChartTab;
    },
    getMdChartSvg(tab = mdChartTab) {
      return buildMdChartSvgString(tab === 'storyboard' ? 'rmsd' : tab);
    },
    getMdAnalyzeConfig() {
      return readMdAnalyzeConfigUi();
    },
    getMdMovieConfig() {
      return mdMoviePanel?.getConfig?.() || null;
    },
    setMdMovieProgress(state) {
      mdMoviePanel?.setProgress?.(state);
    },
    setMdStoryboard(sb, opts = {}) {
      mdStoryboardPanel?.setStoryboard?.(sb, opts);
      mdMoviePanel?.setStoryboardSummary?.(sb);
    },
    setMdStoryboardKeyMoments(moments) {
      mdStoryboardPanel?.setKeyMoments?.(moments);
    },
    setMdStoryboardPreviewState(state = {}) {
      mdStoryboardPanel?.setPreviewState?.(state);
      if (mdCaptionBanner) {
        const cap = String(state.caption || '').trim();
        const alpha = Number(state.captionAlpha ?? 0);
        if (state.active && cap && alpha > 0.02) {
          mdCaptionBanner.textContent = cap;
          mdCaptionBanner.style.display = 'inline-flex';
          mdCaptionBanner.style.opacity = String(Math.max(0, Math.min(1, alpha)));
        } else {
          mdCaptionBanner.style.display = 'none';
          mdCaptionBanner.style.opacity = '0';
        }
      }
    },
    setResidueLabelConfig(cfg) {
      residueLabelConfig = normalizeResidueLabelConfig(cfg);
      syncResidueLabelControls();
      renderInteractionsTable();
      renderDiagram2dViews();
    },
    getResidueLabelConfig() {
      return {
        ...residueLabelConfig,
        pinnedKeys: [...residueLabelConfig.pinnedKeys],
        labelOffsets: { ...(residueLabelConfig.labelOffsets || {}) },
      };
    },
    setResidueLabelCount(count, cfg = null) {
      residueLabelCount = Math.max(0, Number(count) || 0);
      if (cfg) residueLabelConfig = normalizeResidueLabelConfig(cfg);
      syncResidueLabelControls();
    },
    setMolstarPill(text) {
      const pill = mount.querySelector('#molstar-pill');
      if (pill) pill.textContent = text;
    },
    setStudioSyncStatus(text, cls = 'ok') {
      const el = mount.querySelector('#studio-sync-badge');
      if (el) {
        el.textContent = text;
        el.className = `kite-badge ${cls}`;
      }
    },
    setBrowserStudioLaunch(info) {
      if (!info || !info.url) return;
      if (studioBrowserHandoffBox) studioBrowserHandoffBox.style.display = 'block';
      if (studioBrowserUrlRow) studioBrowserUrlRow.style.display = 'block';
      if (studioBrowserUrlInput) studioBrowserUrlInput.value = info.url;
      if (studioBrowserStatus) {
        if (info.launched && info.launched_browser) {
          studioBrowserStatus.textContent = `Opened in ${info.launched_browser} · WebGPU + OIDN`;
          studioBrowserStatus.style.color = '#0f766e';
        } else {
          studioBrowserStatus.textContent =
            info.note || 'Local WS daemon ready — copy URL into Chromium or Edge.';
          studioBrowserStatus.style.color = '#b45309';
        }
      }
    },
    setBlenderCapabilities(caps) {
      if (!blenderStatusBadge || !blenderPathInfo) return;
      if (caps?.available && caps?.resolved_path) {
        detectedBlenderPath = caps.resolved_path;
        blenderStatusBadge.textContent = caps.version || 'Blender Ready';
        blenderStatusBadge.className = 'kite-badge ok';
        blenderPathInfo.textContent = caps.resolved_path;
        if (blenderBinInput && !blenderBinInput.value.trim()) {
          blenderBinInput.placeholder = caps.resolved_path;
        }
      } else {
        detectedBlenderPath = null;
        blenderStatusBadge.textContent = 'Not Found';
        blenderStatusBadge.className = 'kite-badge warn';
        blenderPathInfo.textContent =
          'No external Blender executable detected. Install Blender 4.2+/5.x or browse to blender.exe.';
      }
    },
    getBlenderConfig() {
      return readBlenderConfigFromUI();
    },
    setBlenderConfig(cfg = {}) {
      if (cfg.blender_bin_path !== undefined && blenderBinInput) {
        blenderBinInput.value = cfg.blender_bin_path ? String(cfg.blender_bin_path) : '';
      }
      return readBlenderConfigFromUI();
    },
    setBlenderRunning(running, _mode = null) {
      const busy = Boolean(running);
      for (const b of [
        btnOpenBlenderStudio,
        btnBlenderOpenViewport,
        btnDetectBlender,
      ]) {
        if (b) b.disabled = busy;
      }
      if (blenderProgressBox && busy) {
        blenderProgressBox.style.display = 'block';
      } else if (blenderProgressBox && !busy) {
        blenderProgressBox.style.display = 'none';
      }
    },
    setBlenderProgress(evt) {
      if (!blenderProgressBox) return;
      if (!evt) {
        blenderProgressBox.style.display = 'none';
        return;
      }
      blenderProgressBox.style.display = 'block';
      const pct = Math.max(0, Math.min(100, Math.round(Number(evt.percent ?? 0))));
      if (blenderProgressStage) {
        blenderProgressStage.textContent = String(evt.message || evt.stage || 'Staging...');
      }
      if (blenderProgressPct) {
        blenderProgressPct.textContent =
          evt.sample != null && evt.total_samples != null
            ? `${pct}% (${evt.sample}/${evt.total_samples})`
            : `${pct}%`;
      }
      if (blenderProgressFill) {
        blenderProgressFill.style.width = `${pct}%`;
      }
    },
    setBlenderResult() {},
    setAiBridgeBadge({ enabled = false, connected = false, activeTool = null, error = null } = {}) {
      aiBridgeEnabled = Boolean(enabled);
      if (btnAiMenu) {
        btnAiMenu.classList.toggle('bridge-active', aiBridgeEnabled);
        btnAiMenu.classList.toggle('bridge-connected', aiBridgeEnabled && Boolean(connected));
        btnAiMenu.classList.toggle('bridge-busy', aiBridgeEnabled && Boolean(activeTool));
        btnAiMenu.title = !aiBridgeEnabled
          ? 'AI Assistant (Ctrl+K) · AI Bridge: OFF'
          : activeTool
            ? `AI Bridge active — executing ${activeTool}`
            : connected
              ? 'AI Assistant (Ctrl+K) · AI Bridge: ON (connected)'
              : 'AI Assistant (Ctrl+K) · AI Bridge: Connecting';
      }
      if (!btnAiBridge) return;
      btnAiBridge.setAttribute('aria-pressed', String(aiBridgeEnabled));
      btnAiBridge.classList.toggle('active', aiBridgeEnabled);
      btnAiBridge.classList.toggle('connected', aiBridgeEnabled && Boolean(connected));
      btnAiBridge.classList.toggle('busy', aiBridgeEnabled && Boolean(activeTool));
      if (!aiBridgeEnabled) {
        btnAiBridge.textContent = 'AI Bridge: OFF';
        btnAiBridge.title =
          'Local AI Harness & MCP Assistant Bridge is OFF (click to enable)';
      } else if (activeTool) {
        btnAiBridge.textContent = `AI: ${activeTool}`;
        btnAiBridge.title = `AI Bridge active — executing ${activeTool}`;
      } else if (connected) {
        btnAiBridge.textContent = 'AI Bridge: ON';
        btnAiBridge.title = 'AI Bridge enabled & connected to live workbench relay';
      } else {
        btnAiBridge.textContent = 'AI Bridge: Connecting';
        btnAiBridge.title = 'AI Bridge enabled — connecting to /api/agent/ui-ws';
      }
      if (error) {
        btnAiBridge.title = String(error);
      }
    },
    setPoseStreamState({ streaming, poseInfo, stats }) {
      poseBtn.textContent = streaming ? 'Stop Pose Stream' : 'Start Pose Stream';
      poseBtn.classList.toggle('active', streaming);
      const statusBadge = mount.querySelector('#pose-status-badge');
      statusBadge.textContent = streaming ? 'Streaming' : poseInfo ? 'Done' : 'Idle';
      statusBadge.className = `kite-badge ${streaming ? 'accent' : poseInfo ? 'ok' : ''}`;

      if (poseInfo) {
        mount.querySelector('#pose-id-val').textContent = `${poseInfo.runId} / #${poseInfo.poseId}`;
        mount.querySelector('#pose-score-val').textContent = `${poseInfo.scoreKcal.toFixed(2)} kcal/mol`;
        mount.querySelector('#pose-latency-val').textContent = `${poseInfo.poseUpdateMs} ms`;
      }
      if (stats) {
        const dropped = stats.coalescedDropped ?? Math.max(0, stats.receivedCount - stats.appliedCount);
        mount.querySelector('#pose-stats-val').textContent =
          `${stats.appliedCount} / ${stats.receivedCount} (drop ${dropped})`;
      }
    },
    setBenchResult(res, error) {
      const statusBadge = mount.querySelector('#bench-status-badge');
      if (error) {
        statusBadge.textContent = 'Error';
        statusBadge.className = 'kite-badge err';
        mount.querySelector('#bench-ms-val').textContent = String(error.message || error);
        return;
      }
      if (!res) return;
      const underTarget = res.roundTripMs < 10;
      statusBadge.textContent = res.checksumOk ? (underTarget ? 'OK <10ms' : 'OK') : 'CRC FAIL';
      statusBadge.className = `kite-badge ${res.checksumOk ? 'ok' : 'err'}`;
      mount.querySelector('#bench-ms-val').textContent = `${res.roundTripMs.toFixed(2)} ms`;
      mount.querySelector('#bench-rate-val').textContent = `${res.throughputMiBs.toFixed(0)} MiB/s`;
      mount.querySelector('#bench-crc-val').textContent = res.checksumOk
        ? `OK (${res.checksumHex})`
        : 'MISMATCH';
    },
    updateEngineState(state) {
      lastStudioEngineState = state;
      const diag = state.diagnostics;
      if (btnStudioRestoreCam) {
        btnStudioRestoreCam.style.display = diag?.canRestorePreReveal ? '' : 'none';
      }
      studioFreestyleCtrl.updateTelemetry(state);
      const isWebGL2 = state.renderBackend === 'webgl2' || diag?.renderBackend === 'webgl2';
      const gpu = diag?.gpu;
      if (gpu) {
        mount.querySelector('#diag-adapter').textContent = gpu.adapterName;
        mount.querySelector('#diag-adapter').title = gpu.adapterName;
        mount.querySelector('#diag-vendor').textContent = `${gpu.vendor} / ${gpu.architecture}`;
        mount.querySelector('#diag-storage').textContent = isWebGL2
          ? 'N/A (WebGL2)'
          : formatBytesMiB(gpu.limits.maxStorageBufferBindingSize);
        mount.querySelector('#diag-workgroup').textContent = isWebGL2
          ? 'N/A (WebGL2)'
          : formatBytesMiB(gpu.limits.maxComputeWorkgroupStorageSize);
        mount.querySelector('#diag-tex2d').textContent = `${gpu.limits.maxTextureDimension2D} px`;
        mount.querySelector('#diag-coi').textContent = `${gpu.crossOriginIsolated} (no COOP/COEP)`;

        const fRow = mount.querySelector('#webgpu-features-row');
        if (isWebGL2) {
          const reasonTitle = escapeHtml(
            state.fallbackReason || diag?.fallbackReason || 'WebGPU unavailable'
          );
          const hasGtao = Array.isArray(gpu.features) && gpu.features.includes('webgl2-gtao');
          fRow.innerHTML = `
            <span class="kite-badge ok" title="${reasonTitle}">Three.js WebGL2 Studio</span>
            <span class="kite-badge">Backlit SSS + Thin-Film</span>
            <span class="kite-badge">${hasGtao ? 'GTAO Cavity AO' : 'PBR Raster'}</span>
          `;
        } else {
          fRow.innerHTML = `
            <span class="kite-badge ${gpu.hasShaderF16 ? 'ok' : 'warn'}">shader-f16: ${gpu.hasShaderF16 ? 'yes' : 'no'}</span>
            <span class="kite-badge ${gpu.hasSubgroups ? 'ok' : 'warn'}">subgroups: ${gpu.hasSubgroups ? 'yes' : 'no'}</span>
            <span class="kite-badge ${gpu.hasTimestampQuery ? 'ok' : ''}">timestamp: ${gpu.hasTimestampQuery ? 'yes' : 'no'}</span>
          `;
        }
      }

      mount.querySelector('#diag-tris').textContent = state.triangles.toLocaleString('en-US');
      mount.querySelector('#diag-init-ms').textContent = `${state.buildMs} ms / ${state.bvhInitMs} ms`;

      const s = state.samples;
      const sppStr = isWebGL2
        ? 'WebGL2 PBR (1-pass)'
        : s
          ? `${s.avg.toFixed(1)}/${state.targetSamples} (${s.samplesPerSecond.toFixed(1)}/s)`
          : `0/${state.targetSamples}`;
      mount.querySelector('#diag-spp').textContent = sppStr;
      if (state.artistic) {
        studioArtisticCtrl.sync(sceneAppearanceState, { engineArtistic: state.artistic });
      }

      const elapsedSec = (state.renderElapsedMs / 1000).toFixed(2);
      mount.querySelector('#diag-elapsed').textContent = `${elapsedSec} s`;
      mount.querySelector('#diag-devlost').textContent = String(diag?.deviceLostCount ?? 0);

      const oidnBadge = mount.querySelector('#oidn-badge');
      const mobileTier = diag?.gpu?.mobileProfile || 'desktop';
      if (isWebGL2) {
        oidnBadge.textContent =
          mobileTier === 'phone'
            ? 'Mobile Safe PBR'
            : mobileTier === 'tablet'
              ? 'Tablet Safe PBR'
              : 'WebGL2 Studio';
        oidnBadge.className = 'kite-badge ok';
        oidnBadge.title =
          mobileTier !== 'desktop'
            ? 'Mobile/Tablet Safe Mode (direct WebGL2 Studio PBR, low-VRAM profile to prevent mobile browser crashes)'
            : 'Running universal Three.js WebGL2 Studio engine (Backlit SSS, Velvet Fur, Thin-Film Glass, GTAO)';
      } else {
        oidnBadge.title = '';
        if (diag?.oidn?.error) {
          oidnBadge.textContent = 'OIDN Error';
          oidnBadge.className = 'kite-badge err';
        } else if (!diag?.oidn?.enabled) {
          oidnBadge.textContent = 'OIDN Off';
          oidnBadge.className = 'kite-badge warn';
        } else if (diag?.oidn?.complete) {
          oidnBadge.textContent = 'OIDN Complete';
          oidnBadge.className = 'kite-badge ok';
        } else if (diag?.oidn?.running) {
          oidnBadge.textContent = `OIDN ${(diag.oidn.progress * 100).toFixed(0)}%`;
          oidnBadge.className = 'kite-badge accent';
        } else {
          oidnBadge.textContent = 'OIDN Active';
          oidnBadge.className = 'kite-badge accent';
        }
      }

      const pill = mount.querySelector('#viewport-pill');
      if (state.stage === 'empty') {
        pill.textContent = 'No visible geometry · Enable an available layer';
      } else if (isWebGL2) {
        pill.textContent = `${state.complex} · ${state.preset} · WEBGL2 PBR (NO WEBGPU) · ${state.triangles.toLocaleString('en-US')} tris`;
      } else {
        const statusText = state.complete ? 'COMPLETE (OIDN)' : state.stage.toUpperCase();
        pill.textContent = `${state.complex} · ${state.preset} · ${statusText} · ${sppStr}`;
      }

      if (studioBrowserHandoffBox) {
        studioBrowserHandoffBox.style.display =
          isWebGL2 && transportKind === 'tauri-ipc' ? 'block' : 'none';
      }
    },
    showError(msg, opts = {}) {
      const raw = String(msg);
      const missingEngineId = inferMissingEngineIdFromError(
        raw,
        pipelineToEngineId(dockPipeline)
      );
      if (
        missingEngineId &&
        !isWebEdition &&
        missingEngineId === pipelineToEngineId(dockPipeline) &&
        focusInlineEngineInstallerCard()
      ) {
        return;
      }
      const structuredCode = extractStructuredErrorCode(raw, opts?.errorCode || null);
      if (typeof document !== 'undefined' && typeof document.createElement === 'function' && typeof errorBanner.replaceChildren === 'function') {
        const msgSpan = document.createElement('span');
        msgSpan.className = 'kite-error-banner-msg';
        msgSpan.textContent = raw;

        const actionsWrap = document.createElement('span');
        actionsWrap.className = 'kite-error-banner-actions';

        const reportBtn = document.createElement('button');
        reportBtn.type = 'button';
        reportBtn.className = 'kite-btn sm kite-error-report-btn';
        reportBtn.textContent = 'Report This Error';
        reportBtn.title = 'Open IP-safe bug reporter with only the structured error code (banner text is never copied)';
        reportBtn.addEventListener('click', () => {
          bugReportModal?.openModal?.({
            errorCode: structuredCode,
            activeTab: activeTab || 'unknown',
            operation: opts?.operation || 'unknown',
            engine: pipelineToEngineId(dockPipeline) || null,
          });
        });

        const dismissBtn = document.createElement('button');
        dismissBtn.type = 'button';
        dismissBtn.className = 'kite-error-dismiss-btn';
        dismissBtn.setAttribute('aria-label', 'Dismiss error banner');
        dismissBtn.textContent = '×';
        dismissBtn.addEventListener('click', () => {
          errorBanner.replaceChildren();
          errorBanner.style.display = 'none';
          onClearError?.();
        });

        actionsWrap.append(reportBtn, dismissBtn);
        errorBanner.replaceChildren(msgSpan, actionsWrap);
      } else {
        errorBanner.textContent = raw;
      }
      errorBanner.style.display = 'flex';
    },
    clearError() {
      if (typeof errorBanner.replaceChildren === 'function') {
        errorBanner.replaceChildren();
      } else {
        errorBanner.textContent = '';
      }
      errorBanner.style.display = 'none';
      onClearError?.();
    },
    setProjectAuditSnapshot(snapshot) {
      projectPanel.setProjectAuditSnapshot(snapshot);
    },
    getProjectSaveOptions() {
      return projectPanel.getProjectSaveOptions();
    },
    setProjectBusy(busy) {
      projectPanel.setProjectBusy(busy);
    },
    openProjectModal() {
      projectPanel.openModal();
    },
    closeProjectModal() {
      projectPanel.closeModal();
    },
    setAppVersion(version) {
      appUpdateModal?.setCurrentVersion?.(version);
    },
    setAppUpdateReport(report) {
      appUpdateModal?.setUpdateReport?.(report);
    },
    openAppUpdateModal(opts) {
      appUpdateModal?.openModal?.(opts);
    },
    closeAppUpdateModal() {
      appUpdateModal?.closeModal?.();
    },
    checkAppUpdateNow(opts) {
      return appUpdateModal?.checkNow?.(opts) ?? Promise.resolve(null);
    },
    getAppUpdateState() {
      return appUpdateModal?.getState?.() ?? null;
    },
    setOfflinePolicyStatus(status) {
      appUpdateModal?.setOfflinePolicyStatus?.(status);
      bugReportModal?.setOfflinePolicyStatus?.(status);
      usageSurveyModal?.setOfflinePolicyStatus?.(status);
    },
    openBugReportModal(ctx) {
      return bugReportModal?.openModal?.(ctx);
    },
    closeBugReportModal() {
      bugReportModal?.closeModal?.();
    },
    getBugReportState() {
      return bugReportModal?.getState?.() ?? null;
    },
    openUsageSurveyModal() {
      usageSurveyModal?.openModal?.();
    },
    closeUsageSurveyModal() {
      usageSurveyModal?.closeModal?.();
    },
    evaluateSurveyStartupPrompt(opts) {
      return usageSurveyModal?.evaluateStartupPrompt?.(opts) ?? { shown: false, reason: 'unavailable' };
    },
    recordUsageJobCompleted() {
      usageSurveyModal?.recordJobCompleted?.();
    },
    getUsageSurveyState() {
      return usageSurveyModal?.getState?.() ?? null;
    },
    setCopilotSupported(supported) {
      copilotPanel.setCopilotSupported(supported);
    },
    setCopilotState(state) {
      copilotPanel.setCopilotState(state);
    },
    getCopilotState() {
      return copilotPanel.getCopilotState();
    },
    handleCopilotStreamEvent(evt) {
      copilotPanel.handleCopilotStreamEvent(evt);
    },
    openCopilotSettings() {
      copilotPanel.openCopilotSettings();
    },
    closeCopilotSettings() {
      copilotPanel.closeCopilotSettings();
    },
    onPendingAgentApproval(appr) {
      copilotPanel.onPendingAgentApproval(appr);
    },
    onAgentApprovalResolved(resolved) {
      copilotPanel.onAgentApprovalResolved(resolved);
    },
    resetWorkspaceUi() {
      prepAtomChargeOverrides = {};
      latestPrepUserOverrideCount = 0;
      activeReceptorHasCrystalLigand = false;
      dockTargetLigandId = null;
      preparedInputsState = {
        vina_receptor_pdbqt: null,
        vina_ligand_pdbqt: null,
        ga_receptor_pdbqt: null,
        gnina_reference_sdf: null,
        ga_reference_sdf: null,
        pass_cnn_receptor_pdb: true,
      };
      applyPreparedBadge('#pi-vina-rec-badge', null, 'Auto');
      applyPreparedBadge('#pi-vina-lig-badge', null, 'Auto');
      applyPreparedBadge('#pi-ga-rec-badge', null, 'Auto');
      applyPreparedBadge('#pi-gnina-ref-badge', null, 'None');
      applyPreparedBadge('#pi-ga-ref-badge', null, 'None');
      if (dockQuickLigandInput) dockQuickLigandInput.value = '';
      if (dockQuickLigandStatus) {
        dockQuickLigandStatus.style.display = 'none';
        dockQuickLigandStatus.textContent = '';
      }
      const prepProt = mount.querySelector('#prep-protein-atoms');
      const prepLig = mount.querySelector('#prep-ligand-atoms');
      const prepWat = mount.querySelector('#prep-water-count');
      const prepMet = mount.querySelector('#prep-metals');
      const prepHet = mount.querySelector('#prep-het-decisions');
      const prepCompact = mount.querySelector('#prep-compact-summary');
      const prepMeta = mount.querySelector('#prep-summary-meta');
      const stereoBox = mount.querySelector('#dock-stereo-confirm-box');
      if (prepProt) prepProt.textContent = '—';
      if (prepLig) prepLig.textContent = '—';
      if (prepWat) prepWat.textContent = '—';
      if (prepMet) prepMet.textContent = 'None';
      if (prepHet) {
        prepHet.innerHTML = '';
        prepHet.style.display = 'none';
      }
      if (prepCompact) prepCompact.textContent = 'Standby · Open a .pdb / .cif structure to inspect prep.';
      if (prepMeta) prepMeta.textContent = 'Waters kept: — · Flex res: none · Rot. bonds: —';
      if (stereoBox) {
        stereoBox.style.display = 'none';
        stereoBox.innerHTML = '';
      }
      this.setDockingResult(null);
      this.setBatchReport(null);
      hitTriageMap = {};
      activeBatchTriageFilter = 'all';
      batchTriagePbValidOnly = false;
      if (batchTriagePbValidChk) batchTriagePbValidChk.checked = false;
      renderBatchResultsTable();
      this.setMultiProteinReport(null);
      this.setLigandLibrary([]);
      this.setInteractions([]);
      this.setMeasurements([]);
      this.setDiagram2dReport(null);
      this.clearSuperposeResult();
      this.setMdSession(null);
      this.setProjectAuditSnapshot(null);
      resetAllAnalysisPanels({ scope: 'complex' });
      tab5AffinityPanel.resetSessionState({
        clearStaged: true,
        clearExperimental: true,
        resetEndpointPolicy: true,
      });
      this.setGridBox({
        center: [0, 0, 0],
        size: [20, 20, 20],
        padding_angstrom: 4.0,
        visible: true,
      });
      this.setWelcomeVisible(true);
    },
    setWelcomeVisible(visible) {
      const show = Boolean(visible);
      if (welcomeOverlay) {
        welcomeOverlay.hidden = !show;
        welcomeOverlay.style.display = show ? 'flex' : 'none';
        welcomeOverlay.classList.remove('dragover');
        welcomeOverlay.classList.toggle('is-paused', !show);
      }
      if (show) {
        const pill = mount.querySelector('#molstar-pill');
        if (pill) pill.textContent = 'Ready · Open a structure to begin';
        const prepBadge = mount.querySelector('#prep-status-badge');
        const prepCallout = mount.querySelector('#prep-callout');
        if (prepBadge) {
          prepBadge.textContent = 'Standby';
          prepBadge.className = 'kite-badge';
        }
        if (prepCallout) {
          prepCallout.className = 'kite-callout';
          prepCallout.textContent = 'Open a .pdb / .cif structure or .kiteproj project to inspect receptor prep.';
        }
        if (seqStatusBadge) seqStatusBadge.textContent = '0 res · 0 pocket';
        if (sequenceResiduesEl) {
          sequenceResiduesEl.innerHTML = '<span class="kite-seq-empty">Open a structure to view sequence...</span>';
        }
      }
    },
    isWelcomeVisible() {
      return Boolean(welcomeOverlay && !welcomeOverlay.hidden && welcomeOverlay.style.display !== 'none');
    },
    setWelcomeScene(sceneId, options) {
      return setWelcomeScene(sceneId, options);
    },
    getWelcomeScene() {
      return activeWelcomeSceneId;
    },
    getWelcomeScenes() {
      return WELCOME_SCENES.map(({ id, model, title, trTitle, caption }) => ({
        id,
        model,
        title,
        trTitle,
        caption,
      }));
    },
    getHitTriageSnapshot() {
      return serializeTriageForProject(hitTriageMap);
    },
    setBatchHitTriage(ligandId, status, note = undefined) {
      const cid = getActiveBatchComplexId();
      const key = buildBatchTriageKey(cid, ligandId);
      const row = currentBatchReport?.results?.find?.((r) => r.ligand_id === ligandId);
      hitTriageMap = setTriageDecision(hitTriageMap, {
        key,
        complexId: cid,
        ligandId,
        ligandName: row?.ligand_name || ligandId,
        poseId: 1,
        status,
        ...(note !== undefined ? { note } : {}),
      });
      renderBatchResultsTable();
    },
    openScriptConsole() {
      scriptConsole?.open?.();
    },
    closeScriptConsole() {
      scriptConsole?.close?.();
    },
    runKiteScript(script) {
      return scriptConsole?.run?.(script);
    },
    setHitTriageSnapshot(rawMap) {
      hitTriageMap = deserializeTriageFromProject(rawMap);
      renderBatchResultsTable();
      if (selectedPoseId != null && Array.isArray(lastDockingResult?.poses)) {
        const curPose = lastDockingResult.poses.find((p) => p.pose_id === selectedPoseId);
        if (curPose) renderPoseBreakdown(curPose);
      }
    },
    getBatchCheckpointConfig() {
      const dir = String(batchCheckpointDirInput?.value || '').trim();
      return {
        checkpoint_dir: dir || null,
        resume_from_checkpoint: Boolean(chkBatchResumeCheckpoint?.checked ?? true),
      };
    },
    dispose() {
      disposeWorkbench();
    },
  };
}
