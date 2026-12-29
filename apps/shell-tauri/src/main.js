import '@kite-studio/ui/theme.css';
import {
  BatchExportFormat,
  LIGAND_TARGET_MODES,
  MdAlignMode,
  MdExportKind,
  MeasurementKind,
  computeDockingJobFingerprint,
  createKiteBridge,
  createStereoConfirmController,
  formatBatchRowErrorDetail,
  formatPoseScoreSummary,
  hashTextFnv1a,
  isBatchRowPoseAvailable,
  normalizeBatchDockingSpec,
  normalizeCampaignOutputConfig,
  normalizeDockingSpec,
  normalizeMdAnalyzeRequest,
  normalizeMultiProteinBatchSpec,
  resolveAnalyzeLigandTargetState,
  resolveMolstarPosePillLabel,
  resolveProjectMdRestorePlan,
} from '@kite-studio/bridge';
import {
  DEFAULT_RESIDUE_LABEL_CONFIG,
  FREESTYLE_CONTROL_REGISTRY,
  VIEW_SHORTCUTS,
  applyArtisticStyleToAppearance,
  applySssSurfacePresetToAppearance,
  applyScientificPresetToAppearance,
  applyStylePresetToAppearance,
  buildFreestyleShowcaseDraft,
  clampGridBox,
  createDefaultResidueOverrides,
  createDefaultSceneAppearance,
  createDefaultViewOptics,
  createScientificNeutralProfile,
  crystalToStudioCamera,
  enterFreestyleModeInAppearance,
  extractLigandAtomsFromPdb,
  extractRepresentationsFromAppearance,
  extractScientificAppearanceForMolstar,
  isPresetScientificallyNeutral,
  mergeRepresentationsIntoAppearance,
  normalizeBookmarkCameraSnapshot,
  normalizeFreestyleDraft,
  normalizeResidueKey,
  normalizeResidueLabelConfig,
  normalizeResidueOverrides,
  normalizeSceneAppearance,
  normalizeViewOptics,
  parseFreestyleLookFile,
  patchFreestyleDraftInAppearance,
  prepareSceneAppearanceForProjectSave,
  recallLegacyCinematicInArtistic,
  resetArtisticModeInAppearance,
  resetArtisticStateForNewDocument,
  resetScientificModeInAppearance,
  resolveEffectiveStudioAppearance,
  resolveResidueLabels,
  resolveSceneAppearanceFromBookmark,
  resolveSurfaceQualitySpec,
  serializeFreestyleLookFile,
  switchArtisticSubModeInAppearance,
  switchStudioModeInAppearance,
} from '@kite-studio/scene';
import {
  COMPLEX_CONFIGS,
  PRESET_DEFINITIONS,
  StudioEngine,
  applyCoordsToPdbText,
  blurToFstop,
  buildMdStoryboardFromTemplate,
  compositeMdMovieFrame,
  compositePngBytesInBrowser,
  computeAutoScenarioCameras,
  computeBasisFromSnapshot,
  computeMovieCameraSnapshot,
  computeStudioLightsFromRecipe,
  createMdVideoSink,
  createStoryboardShot,
  detectMdKeyMoments,
  evaluateStoryboardAtTime,
  normalizeMdStoryboard,
  parseMdStoryboardJson,
  parsePDB,
  planMdMovieFrames,
  planStoryboardFrames,
  serializeMdStoryboard,
} from '@kite-studio/studio-pathtracer';
import {
  buildPublicationSummaryData,
  computeRmsfHeatmapColors,
  createWorkbenchUI,
  drawPublicationFigureToCanvas,
  encodeComposedFigureCanvas,
  normalizeSvgMarkupForRaster,
  renderInteractionDiagram2dSvg,
  resolvePublicationFigureLayout,
  svgMarkupToPngBytes,
} from '@kite-studio/ui';
import { MolstarViewer } from '@kite-studio/viewer-molstar';
import { resolveInitialTab } from './startup.js';
import { mountBlenderRenderWindow } from './blenderRenderWindow.js';
import { buildCampaignReportHtml } from './campaignReportHtml.js';
import { createRevisionGuard } from './controllers/revisionGuard.js';
import { createAffinityController } from './controllers/affinityController.js';

const params = new URLSearchParams(window.location.search);
const HAS_PRESET_PARAM = params.has('preset');
const HIDE_HUD = params.get('hud') === '0';
const INITIAL_COMPLEX = params.get('complex') || '2HYY';
const INITIAL_PRESET = params.get('preset') || (HIDE_HUD ? 'waxy-sss' : 'active-scene');
const TARGET_SAMPLES = parseInt(params.get('samples') || '96', 10);
const FIXED_WIDTH = parseInt(params.get('width') || '0', 10);
const FIXED_HEIGHT = parseInt(params.get('height') || '0', 10);
const USE_OIDN = params.get('oidn') !== '0';
const STORED_STUDIO_BACKEND_PREF = (() => {
  try {
    return globalThis.localStorage?.getItem?.('kite.studioBackendPref') || 'auto';
  } catch {
    return 'auto';
  }
})();
const FORCE_WEBGPU = params.get('studioBackend') === 'webgpu';
const FORCE_WEBGL2 =
  params.get('studioBackend') === 'webgl2' ||
  (!FORCE_WEBGPU && STORED_STUDIO_BACKEND_PREF === 'webgl2');
const HAS_HANDOFF_PARAM = params.get('handoff') === '1';
const PARAM_TAB = params.get('tab');
const VIEW_MODE = params.get('view') || '';
const PARAM_SURFACE_QUALITY = params.get('surfaceQuality');
const PARAM_SURFACE_SMOOTHNESS = params.get('surfaceSmoothness');

const defaultComplexList = Object.entries(COMPLEX_CONFIGS).map(([id, cfg]) => ({
  id,
  title: cfg.title,
  ligand_res: cfg.ligandRes,
}));

async function bootstrap() {
  const wasmUrl = import.meta.env?.VITE_KITE_WEB_WASM === '1' ? './wasm/kite_wasm.wasm' : null;
  const bridge = createKiteBridge(wasmUrl ? { wasmUrl } : {});
  const mount = document.getElementById('app');
  if (VIEW_MODE === 'blender-render') {
    document.title = 'KITE Studio — Blender Render Output';
    await mountBlenderRenderWindow(mount, bridge);
    return;
  }
  const isStaticWeb = bridge.transportKind === 'vite-static';
  const isWasmWeb = bridge.transportKind === 'wasm-local';
  const isWebEdition = isStaticWeb;
  const isBrowserOnly = isStaticWeb || isWasmWeb;
  if (isWasmWeb) {
    document.title = 'KITE Studio Web App · Rust WASM';
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && globalThis.isSecureContext) {
      navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
    }
  } else if (isStaticWeb) document.title = 'KITE Studio Web Edition · AssayHub';
  const engine = new StudioEngine();
  const molstar = new MolstarViewer();

  let tauriInvoke = null;
  let isWeek1SelfTest = false;
  const logStage = async (msg) => {
    if (tauriInvoke && isWeek1SelfTest) {
      await tauriInvoke('log_week1_stage', { msg: `[${new Date().toISOString()}] ${msg}` }).catch(() => {});
    }
  };
  if (bridge.transportKind === 'tauri-ipc') {
    const core = await import('@tauri-apps/api/core');
    tauriInvoke = core.invoke;
    isWeek1SelfTest = await tauriInvoke('get_week1_self_test_mode').catch(() => false);
    if (isWeek1SelfTest) {
      await logStage(`boot transport=${bridge.transportKind} origin=${window.location.origin} coi=${window.crossOriginIsolated}`);
      window.addEventListener('error', (ev) => {
        logStage(`window.error: ${ev.message} (${ev.filename}:${ev.lineno})`);
      });
      window.addEventListener('unhandledrejection', (ev) => {
        logStage(`unhandledrejection: ${ev.reason?.stack || ev.reason}`);
      });
    }
  }

  const initialTab = resolveInitialTab({
    requestedTab: PARAM_TAB,
    transportKind: bridge.transportKind,
    hideHud: HIDE_HUD,
    selfTest: isWeek1SelfTest,
  });

  let activeTab = initialTab;
  let activeComplex = INITIAL_COMPLEX;
  const explicitLegacyPreset = Boolean(isWeek1SelfTest || HAS_PRESET_PARAM);
  let activePreset = HAS_PRESET_PARAM
    ? INITIAL_PRESET
    : (isWeek1SelfTest ? 'waxy-sss' : 'active-scene');
  let activeSceneAppearance = explicitLegacyPreset
    ? applyStylePresetToAppearance(createDefaultSceneAppearance(), activePreset, {
        applyVisibility: true,
        preserveLighting: false,
      })
    : createScientificNeutralProfile(createDefaultSceneAppearance());
  let studioDocumentEpoch = 0;
  if (explicitLegacyPreset && !isPresetScientificallyNeutral(activePreset)) {
    activeSceneAppearance = recallLegacyCinematicInArtistic(activeSceneAppearance, activePreset);
  }
  if (PARAM_SURFACE_QUALITY || (PARAM_SURFACE_SMOOTHNESS !== null && PARAM_SURFACE_SMOOTHNESS !== '') || HIDE_HUD) {
    const smoothParsed =
      PARAM_SURFACE_SMOOTHNESS !== null && PARAM_SURFACE_SMOOTHNESS !== ''
        ? Number(PARAM_SURFACE_SMOOTHNESS)
        : undefined;
    activeSceneAppearance = normalizeSceneAppearance({
      ...activeSceneAppearance,
      ...(PARAM_SURFACE_QUALITY ? { surfaceQuality: PARAM_SURFACE_QUALITY } : {}),
      ...(Number.isFinite(smoothParsed) ? { surfaceSmoothness: smoothParsed } : {}),
      ...(HIDE_HUD ? { includeLabels: false } : {}),
    });
  }
  let lastActiveSceneAppearance = normalizeSceneAppearance(activeSceneAppearance);
  let studioAppliedAppearanceJson = null;
  let activeResidueLabelConfig = normalizeResidueLabelConfig(DEFAULT_RESIDUE_LABEL_CONFIG);
  let activeResidueLabels = [];
  let activeStream = null;
  let lastBenchResult = null;
  let manifest = null;
  let complexInventory = [...defaultComplexList];

  let molstarInitialized = false;
  let molstarLoadedComplexId = null;
  let studioInitialized = false;
  let studioInitPromise = null;
  let studioComplexId = null;
  let studioLoadedEntityId = null;
  let studioLoadedPoseKey = null;
  let hasSyncedCamera = false;

  let activeLoadedPayload = null;
  let activeLigandCentroid = [0, 0, 0];
  let activeReceptorPrep = null;
  let activeMutationCofactorTarget = null;
  let activeCapabilities = null;
  let activeGridBox = { center: [0, 0, 0], size: [20, 20, 20], padding_angstrom: 4.0, visible: true };
  let activeDockingResult = null;
  let activePose = null;
  let showCrystalOverlay = true;
  let activeInteractions = [];
  let activeSequenceReport = null;
  let activeMeasurementMode = 'off';
  let pendingMeasureAtoms = [];
  let activeMeasurements = [];
  let molstarPillTimer = null;

  let ligandLibrary = [];
  let molstarShowingMd = false;
  let mdActiveViewMode = false;
  let mdSyncedFrameKey = '';
  let mdSyncedComplexId = '';
  let mdPreViewPermanentComplexId = null;
  const ephemeralComplexIds = new Set();
  const isEphemeralComplexId = (cid) =>
    Boolean(cid && ephemeralComplexIds.has(String(cid).toUpperCase()));
  let mdSession = null;
  let mdTopologyPdb = null;
  let mdReport = null;
  const mdFrameCache = new Map();
  const mdInflightFrames = new Map();
  let mdFrameIndex = 0;
  let mdPlaying = false;
  let mdPlayTimer = null;
  let mdPlayRaf = null;
  let mdLastTickMs = 0;
  let mdPillTickCounter = 0;
  let mdPlaybackFps = 24;
  let mdPlaybackStep = 1;
  let mdSmoothWindow = 0;
  let mdPlaybackLoop = true;
  let mdLiveAlign = true;
  let mdActiveAlignMode = MdAlignMode.Backbone;
  let mdActiveRefFrame = 0;
  let mdFrameStateRev = 0;
  let mdMovieAbortController = null;
  let mdMovieRendering = false;
  let mdStoryboard = { version: 1, title: 'MD Scenario', templateId: null, shots: [], totalDurationSec: 0 };
  let mdStoryboardPreviewing = false;
  let mdStoryboardPreviewRaf = null;
  let mdStoryboardPreviewStartMs = 0;
  let mdStoryboardPreviewOrigCam = null;
  let mdStoryboardPreviewBusy = false;
  let mdSeekBusy = false;
  let mdPendingSeekIndex = null;
  let mdGeometryReport = null;
  let md2dOccupancyDiagram = null;
  let mdRmsfHeatmapActive = false;
  let mdRmsfPrevResidueColors = null;
  let activeBatchReport = null;
  let activeBatchId = null;
  let activeBatchLigandId = null;
  let activeBatchLigandTopology = null;
  let activeBatchRowFailed = null;
  const receptorGridBoxes = new Map();
  let activeMultiProteinReport = null;
  let activeMultiProteinMatrixId = null;
  let activeDiagram2dReport = null;
  let activePoseComparisonReport = null;
  let activeDiagram2dTheme = 'nature-mineral';
  const interactionsGuard = createRevisionGuard();
  const sequenceGuard = createRevisionGuard();
  const diagram2dGuard = createRevisionGuard();
  const poseCompareGuard = createRevisionGuard();
  const rescoreGuard = createRevisionGuard();
  const tab5OpGuard = createRevisionGuard();
  const pocketGuard = createRevisionGuard();
  const medchemGuard = createRevisionGuard();
  const mutationGuard = createRevisionGuard();
  const pharmacophoreGuard = createRevisionGuard();
  const densityGuard = createRevisionGuard();
  const hydrositeGuard = createRevisionGuard();
  const trustShieldGuard = createRevisionGuard();
  const dockingGuard = createRevisionGuard();
  const batchGuard = createRevisionGuard();
  const batchSelectGuard = createRevisionGuard();
  const selectComplexGuard = createRevisionGuard();
  const superposeGuard = createRevisionGuard();
  const mdAnalyzeGuard = createRevisionGuard();
  const stereoConfirmCtrl = createStereoConfirmController();
  let receptorUploadSeq = 0;
  let ligandLibrarySeq = 0;
  const ligandUploadRevMap = new Map();
  let sessionMethodsLedger = createEmptyMethodsLedger();
  function createEmptyMethodsLedger() {
    return {
      fetchedPdbIds: new Set(),
      fetchedAlphafoldIds: new Set(),
      uploadedReceptorNames: new Set(),
      fetchedPubchemCount: 0,
      fetchedChemblCount: 0,
      uploadedLigandCount: 0,
      analysisUsed: {
        interactions: false,
        diagram2d: false,
        surfaceSasa: false,
        superpose: false,
        density: false,
        pockets: false,
        mutation: false,
        medchem: false,
        hydrosite: false,
        trustShield: false,
      },
      studioRenderUsed: {
        rendered: false,
        backend: null,
        oidnUsed: false,
        exportedDpi: null,
        multiPanelFigure: false,
        dockingTableExported: false,
      },
    };
  }
  function buildMethodsSessionSnapshot() {
    return {
      complexId: activeComplex,
      fetchedPdbIds: Array.from(sessionMethodsLedger.fetchedPdbIds),
      fetchedAlphafoldIds: Array.from(sessionMethodsLedger.fetchedAlphafoldIds),
      uploadedReceptorNames: Array.from(sessionMethodsLedger.uploadedReceptorNames),
      fetchedPubchemCount: sessionMethodsLedger.fetchedPubchemCount,
      fetchedChemblCount: sessionMethodsLedger.fetchedChemblCount,
      uploadedLigandCount: Math.max(
        sessionMethodsLedger.uploadedLigandCount,
        Array.isArray(ligandLibrary) ? ligandLibrary.length : 0
      ),
      analysisUsed: {
        ...sessionMethodsLedger.analysisUsed,
        interactions:
          sessionMethodsLedger.analysisUsed.interactions ||
          (Array.isArray(activeInteractions) && activeInteractions.length > 0),
        diagram2d: sessionMethodsLedger.analysisUsed.diagram2d || Boolean(activeDiagram2dReport),
        surfaceSasa: sessionMethodsLedger.analysisUsed.surfaceSasa || Boolean(latestSurfaceMetrics),
        superpose: sessionMethodsLedger.analysisUsed.superpose || Boolean(activeSuperposeResult),
      },
      studioRenderUsed: {
        ...sessionMethodsLedger.studioRenderUsed,
        rendered:
          sessionMethodsLedger.studioRenderUsed.rendered || Boolean(studioInitialized && studioComplexId),
        backend:
          sessionMethodsLedger.studioRenderUsed.backend ||
          (studioInitialized ? (engine?.activeBackend === 'webgpu' ? 'webgpu' : 'webgl2') : null),
      },
    };
  }
  let activeSuperposeInputKey = null;
  let activeRescoreOp = null;
  let activePoseCompareRev = null;
  let activeTab5Op = null;
  let projectEpoch = 1;
  let complexEpoch = 1;
  let ligandEpoch = 1;
  let poseEpoch = 1;
  let userTabSwitchSeq = 0;
  let highResPngAbortController = null;

  function activeReceptorDigest() {
    return String(
      activeLoadedPayload?.parsedComplex?.summary?.fnv1a_hex ||
        activeLoadedPayload?.summary?.fnv1a_hex ||
        activeLoadedPayload?.fnv1aHex ||
        ''
    );
  }

  function snapshotWorkContext() {
    return {
      projectEpoch,
      complexEpoch,
      ligandEpoch,
      poseEpoch,
      complexId: activeComplex ? String(activeComplex).toUpperCase() : '',
      receptorDigest: activeReceptorDigest(),
      ligandId: activeBatchLigandId || null,
      runId: activeDockingResult?.run_id ?? null,
      poseId: activePose?.pose_id ?? null,
      batchId: activeBatchId || null,
      analyzeLigandTarget: activeAnalyzeLigandTarget,
      mdSessionId: mdSession?.session_id || null,
      mdFrameIndex,
    };
  }

  function isWorkContextCurrent(snap, scope = 'complex') {
    if (!snap) return false;
    if (snap.projectEpoch !== projectEpoch) return false;
    if (scope === 'project') return true;
    const curCid = activeComplex ? String(activeComplex).toUpperCase() : '';
    if (snap.complexEpoch !== complexEpoch || snap.complexId !== curCid) return false;
    if (snap.receptorDigest && activeReceptorDigest() && snap.receptorDigest !== activeReceptorDigest()) {
      return false;
    }
    if (scope === 'complex') return true;
    if (snap.ligandEpoch !== ligandEpoch || snap.ligandId !== (activeBatchLigandId || null)) {
      return false;
    }
    if (scope === 'ligand') return true;
    if (
      snap.poseEpoch !== poseEpoch ||
      snap.poseId !== (activePose?.pose_id ?? null) ||
      snap.runId !== (activeDockingResult?.run_id ?? null)
    ) {
      return false;
    }
    return true;
  }

  function clearAllAnalysisOverlays3d(scope = 'complex') {
    if (!molstarInitialized) return;
    if (scope === 'complex') {
      void molstar.setPocketOverlay?.([]);
    }
    void molstar.setMutationOverlay?.(null);
    void molstar.clearMutationOverlay?.();
    void molstar.setAnalogOverlay?.(null);
    void molstar.clearAnalogOverlay?.();
    void molstar.setPharmacophoreOverlay?.([]);
    void molstar.setDensityOverlay?.(null);
    void molstar.setHydrositeOverlay?.([]);
    void molstar.setStrainOverlay?.([]);
  }

  function invalidateTab5OpGuard({
    reason = '',
    resetPanel = false,
    clearStaged = false,
    clearExperimental = false,
    resetEndpointPolicy = false,
  } = {}) {
    tab5OpGuard.invalidate();
    if (activeTab5Op) {
      activeTab5Op = null;
      if (!resetPanel) {
        ui.setTab5Busy?.(false, '', {
          cancelled: true,
          note: reason || undefined,
        });
      }
    }
    if (resetPanel) {
      ui.resetTab5SessionState?.({
        clearStaged,
        clearExperimental,
        resetEndpointPolicy: true,
      });
    } else if (resetEndpointPolicy) {
      ui.resetTab5EndpointPolicy?.();
    }
  }

  function invalidateRescoreGuard({ reason = '' } = {}) {
    rescoreGuard.invalidate();
    if (activeRescoreOp) {
      const prev = activeRescoreOp;
      activeRescoreOp = null;
      ui.setRescoreBusy?.(false);
      if (prev.fromTab5) {
        ui.setTab5Busy?.(false, '', {
          cancelled: true,
          note: reason || undefined,
        });
      }
    }
  }

  function invalidatePoseCompareGuard() {
    poseCompareGuard.invalidate();
    if (activePoseCompareRev !== null) {
      activePoseCompareRev = null;
      ui.setPoseComparisonBusy?.(false);
    }
  }

  function invalidatePendingStereoConfirm(reason = 'docking settings changed', { showNotice = true } = {}) {
    const res = stereoConfirmCtrl.invalidate(reason);
    if (res.wasPending) {
      if (showNotice) {
        ui.showStereoInvalidatedNotice?.(reason);
      } else {
        ui.clearStereoConfirmPrompt?.();
      }
    }
    return res.wasPending;
  }

  function getCurrentReceptorRevision() {
    const dig = activeReceptorDigest();
    const rawHash = activeLoadedPayload?.rawPdbText
      ? hashTextFnv1a(activeLoadedPayload.rawPdbText)
      : '';
    return `${receptorUploadSeq}:${dig}:${rawHash}`;
  }

  function getCurrentLigandRevision(ligandId) {
    if (!ligandId) return `crystal:${activeReceptorPrep?.ligand_atoms ?? 0}`;
    const seq = ligandUploadRevMap.get(ligandId) ?? 0;
    const item = ligandLibrary.find((l) => l.ligand_id === ligandId);
    if (!item) return `missing:${seq}:${ligandLibrarySeq}`;
    return [
      seq,
      item.ligand_id,
      item.name || '',
      item.source_file || '',
      item.format || '',
      item.atom_count ?? '',
      item.heavy_atom_count ?? '',
      item.rotatable_bonds ?? '',
      item.molecular_weight ?? '',
      item.sha256 || item.content_sha256 || '',
    ].join('|');
  }

  function invalidateWorkContext(scope = 'complex', { reason = '', clearTab5 = true } = {}) {
    if (scope === 'project') {
      projectEpoch += 1;
      complexEpoch += 1;
      ligandEpoch += 1;
      poseEpoch += 1;
    } else if (scope === 'complex') {
      complexEpoch += 1;
      ligandEpoch += 1;
      poseEpoch += 1;
    } else if (scope === 'ligand') {
      ligandEpoch += 1;
      poseEpoch += 1;
    } else if (scope === 'pose') {
      poseEpoch += 1;
    }

    if (scope === 'project' || scope === 'complex' || scope === 'ligand') {
      activeMutationCofactorTarget = null;
    }

    if (scope === 'project' || scope === 'complex') {
      dockingGuard.invalidate();
      batchGuard.invalidate();
      batchSelectGuard.invalidate();
      invalidatePendingStereoConfirm(
        reason || (scope === 'project' ? 'project changed' : 'receptor changed'),
        { showNotice: false }
      );
      superposeGuard.invalidate();
      activeSuperposeResult = null;
      activeSuperposeInputKey = null;
      interactionsGuard.invalidate();
      sequenceGuard.invalidate();
      diagram2dGuard.invalidate();
      pocketGuard.invalidate();
      medchemGuard.invalidate();
      mutationGuard.invalidate();
      pharmacophoreGuard.invalidate();
      densityGuard.invalidate();
      hydrositeGuard.invalidate();
      trustShieldGuard.invalidate();
      invalidateRescoreGuard({ reason });
      invalidatePoseCompareGuard();
      invalidateTab5OpGuard({
        reason,
        resetPanel: clearTab5,
        clearStaged: clearTab5,
        clearExperimental: scope === 'project',
        resetEndpointPolicy: clearTab5 || scope === 'project',
      });
      ui.resetAnalysisPanels?.({ scope: 'complex' });
      clearAllAnalysisOverlays3d('complex');
    } else {
      medchemGuard.invalidate();
      mutationGuard.invalidate();
      pharmacophoreGuard.invalidate();
      densityGuard.invalidate();
      hydrositeGuard.invalidate();
      trustShieldGuard.invalidate();
      ui.resetAnalysisPanels?.({ scope });
      clearAllAnalysisOverlays3d(scope);
    }
  }
  let uiRevision = 1;
  let activeSelectedResidue = null;
  let activeSelectedResidues = [];
  let aiBridgeRelaySuppress = false;
  const pendingApprovals = new Map();
  let aiCommandQueue = Promise.resolve();
  const inAppRelay = {
    active: false,
    epoch: 0,
    unlisten: null,
    syncQueue: Promise.resolve(),
  };
  const aiBridgeClient = {
    enabled: false,
    connected: false,
    wsUrl: null,
    uiToken: null,
    ws: null,
    reconnectTimer: null,
  };
  let activeSuperposeResult = null;
  let activeSuperposeStyle = { visible: true, opacity: 0.88, colorHex: '#d97706' };
  let latestSurfaceMetrics = null;
  let latestSurfaceMetricsKey = null;
  let surfaceMetricsReqSeq = 0;
  let ligandSurfaceReqSeq = 0;
  let cachedLigandMeshKey = null;
  let cachedLigandMeshChunk = null;
  let ligandStyleManuallyChosen = false;
  let ligandStyleAutoRedock = false;
  let ligandColorManuallyChosen = false;
  let ligandColorAutoRedock = false;
  let activeAnalyzeLigandTarget = 'pose';
  let activeBlenderCapabilities = null;
  let blenderStudioOpened = false;
  let blenderSceneRev = 0;
  let latestBlenderPngBytes = null;
  let latestBlenderPngFilename = 'kite_blender_render.png';
  let latestBlenderPreviewUrl = null;
  let latestBlenderRenderResult = null;
  let lastProjectAudit = null;

  function buildSurfaceMetricsKey() {
    const smooth = Number(activeSceneAppearance.surfaceSmoothness ?? 6);
    const hiddenKey = (activeSceneAppearance.residueOverrides?.hidden || []).join(',');
    return `${activeComplex}|${activeSceneAppearance.surfaceMode || 'ses'}|${activeSceneAppearance.surfaceQuality || 'high'}|s${smooth}|${Number(activeSceneAppearance.surfaceProbeRadius ?? 1.4).toFixed(2)}|${activeSceneAppearance.surfaceCarve || 'none'}|${activePose?.pose_id ?? 'crystal'}|${activeBatchLigandId ?? ''}|hide:${hiddenKey}`;
  }

  async function refreshSurfaceMetrics({ force = false } = {}) {
    if (isWebEdition || !activeComplex || !activeSceneAppearance?.components?.surface?.visible) {
      return null;
    }
    const key = buildSurfaceMetricsKey();
    if (!force && latestSurfaceMetrics && latestSurfaceMetricsKey === key) {
      return latestSurfaceMetrics;
    }
    const seq = ++surfaceMetricsReqSeq;
    try {
      const mode = activeSceneAppearance.surfaceMode || 'ses';
      const qual = resolveSurfaceQualitySpec(activeSceneAppearance.surfaceQuality);
      const smoothPasses = Number.isFinite(Number(activeSceneAppearance.surfaceSmoothness))
        ? Math.max(0, Math.min(10, Math.round(Number(activeSceneAppearance.surfaceSmoothness))))
        : qual.smoothPasses;
      const surfTarget = resolveActiveAnalyzeLigandRequest();
      const rawProbe = Number(activeSceneAppearance.surfaceProbeRadius ?? 1.4);
      const chunk = await bridge.computeMolecularSurface({
        complex_id: activeComplex,
        mode,
        probe_radius: mode === 'vdw' ? 0.0 : rawProbe,
        resolution: qual.resolution,
        carve_mode: activeSceneAppearance.surfaceCarve === 'preset' ? 'preset' : 'none',
        centered_ligand_coords: surfTarget.centered_ligand_coords,
        ligand_id: surfTarget.ligand_id,
        ligand_target_mode: surfTarget.ligand_target_mode,
        smooth_passes: smoothPasses,
        exclude_residues: activeSceneAppearance.residueOverrides?.hidden || [],
      });
      if (seq !== surfaceMetricsReqSeq) return null;
      if (chunk?.metrics) {
        latestSurfaceMetrics = chunk.metrics;
        latestSurfaceMetricsKey = key;
        ui.setSurfaceMetrics?.(latestSurfaceMetrics);
        return latestSurfaceMetrics;
      }
      return null;
    } catch (err) {
      console.warn('[KiteStudio] refreshSurfaceMetrics failed:', err);
      return null;
    }
  }

  const ui = createWorkbenchUI({
    mount,
    complexes: defaultComplexList,
    presets: PRESET_DEFINITIONS,
    initialComplex: activeComplex,
    initialPreset: activePreset,
    initialTab,
    transportKind: bridge.transportKind,
    hideHud: HIDE_HUD,
    onTabChange: (tab) => {
      userTabSwitchSeq += 1;
      return switchTab(tab);
    },
    onComplexChange: (id) => selectComplex(id),
    onPresetChange: (presetId, opts) => selectPreset(presetId, opts),
    onPrepConfigChange: (prepConfig) => {
      invalidatePendingStereoConfirm('preparation settings changed');
      return refreshReceptorPrep(prepConfig);
    },
    onDockingSettingsChange: (reason) => {
      invalidatePendingStereoConfirm(reason || 'docking settings changed');
    },
    onAutoGridBox: (padding) => runAutoBox(padding),
    onBlindGridBox: (padding) => runBlindBox(padding),
    onGridBoxChange: (box) => applyGridBox(box, { boxMode: 'custom', syncMode: true }),
    onExportPocketFile: ({ filename, mimeType, content }) =>
      downloadBinaryFile(filename, mimeType || 'text/plain;charset=utf-8', new TextEncoder().encode(content || '')),
    onRunDocking: (opts) => runDocking(opts),
    onCancelDocking: () => bridge.cancelDockingJob?.(),
    onSelectPose: (pose) => selectPose(pose.pose_id),
    onToggleCrystalOverlay: (visible) => setCrystalOverlayVisible(visible),
    onSelectAnalyzeLigandTarget: (target) => selectAnalyzeLigandTarget(target),
    onApexDoctor: (req) => runApexDoctor(req),
    onApexCalibrate: (req) => runApexCalibrate(req),
    onApexCite: (req) => getApexCitations(req),
    onApexLicenses: (req) => getApexLicenses(req),
    onApexScore: (req) => runApexScore(req),
    onApexTypeRaw: (req) => runApexTypeRaw(req),
    onApexVerifyScores: (req) => runApexVerifyScores(req),
    onPickBinaryFile: (kind) => bridge.pickBinaryFile?.(kind) ?? Promise.resolve(null),
    onInstallDockingEngine: (req, onProgress) =>
      bridge.installDockingEngine(req, onProgress),
    onCancelEngineInstall: (engineId) => bridge.cancelEngineInstall(engineId),
    onUninstallDockingEngine: (engineId) => bridge.uninstallDockingEngine(engineId),
    onSetEngineBinaryOverride: (engineId, binaryPath) =>
      bridge.setEngineBinaryOverride(engineId, binaryPath),
    onRefreshEngineRegistry: () => bridge.refreshDockingEngineRegistry(),
    onPrepareKiteApexMmff94: () => bridge.prepareKiteApexMmff94(),
    onSetKiteApexModelsDir: (modelsDir) => bridge.setKiteApexModelsDir(modelsDir),
    onRefreshCapabilities: async () => {
      const caps = await bridge.getDockingCapabilities().catch(() => activeCapabilities);
      if (caps) {
        activeCapabilities = caps;
        ui.setCapabilities(caps);
      }
      return caps;
    },
    onBinaryPathChange: (kind, path) => {
      try {
        const storage = globalThis.localStorage;
        if (!storage) return;
        const key = kind === 'vina' ? 'kite_studio.vina_bin_path' : 'kite_studio.kite_bin_path';
        const val = typeof path === 'string' ? path.trim() : '';
        if (val) storage.setItem(key, val);
        else storage.removeItem(key);
      } catch (_) {}
    },
    onDownloadArtifact: ({ filename, mimeType, content, bytes, filterName, extensions }) =>
      downloadBinaryFile(
        filename,
        mimeType || 'text/plain;charset=utf-8',
        bytes instanceof Uint8Array ? bytes : new TextEncoder().encode(content || ''),
        { filterName, extensions }
      ),
    onUploadReceptor: (fileInfo) => uploadReceptorFile(fileInfo),
    onUploadLigands: (files) => uploadLigandFiles(files),
    onRemoveLigand: (ligandId) => removeLigandItem(ligandId),
    onClearLigands: () => clearLigandLibrary(),
    onRunBatchDocking: () => runBatchDocking(),
    onCancelBatchDocking: () => cancelBatchDocking(),
    onInspectCampaignCheckpoint: (dir) => bridge.inspectCampaignCheckpoint(dir),
    onSelectBatchLigand: (row) => selectBatchLigand(row),
    onExportBatchCsv: () => exportBatchResults(BatchExportFormat.Csv),
    onExportBatchAffinityCsv: () => exportBatchResults(BatchExportFormat.AffinityCsv),
    onExportBatchXlsx: () => exportBatchResults(BatchExportFormat.Xlsx),
    onRunBatchRescoreTop: (opts) => runBatchRescoreTop(opts),
    onRunMultiProteinBatch: (targets, extraOpts = {}) =>
      runMultiProteinBatchDocking({ targets, ...extraOpts }),
    onCancelMultiProteinBatch: () => cancelMultiProteinBatchDocking(),
    onExportMultiProteinCsv: () => exportMultiProteinResults(BatchExportFormat.Csv),
    onExportMultiProteinXlsx: () => exportMultiProteinResults(BatchExportFormat.Xlsx),
    onExportCampaignBundle: (opts) => exportMultiProteinCampaignBundle(opts),
    onPickCampaignOutputDir: () => bridge.pickCampaignOutputDir(),
    onOpenOutputFolder: (dir) => bridge.openOutputFolder(dir),
    onEditMultiProteinTargetBox: (complexId) => editMultiProteinTargetBox(complexId),
    onSelectMultiProteinCell: (cell) => selectMultiProteinCell(cell),
    onResolveCampaign: (opts) => resolveCampaignDryRun(opts),
    onLayoutResize: () => {
      if (molstarInitialized) {
        molstar.resize();
      }
      if (studioInitialized && ui.canvas?.parentElement && !FIXED_WIDTH && !FIXED_HEIGHT) {
        const rect = ui.canvas.parentElement.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          engine.resize(rect.width, rect.height);
        }
      }
    },
    onRunApexRescore: (opts) => runApexRescore(opts),
    onTab5Doctor: (req) => runApexDoctor(req),
    onPickAffinityPath: (kind) => bridge.pickAffinityPath?.(kind) ?? Promise.resolve(null),
    onTab5RunApexPlus: (opts) => runTab5ApexPlus(opts),
    onTab5RunUniversalScoreBatch: (opts) => runTab5UniversalScoreBatch(opts),
    onTab5RescoreActiveRun: (opts) => runApexRescore({ ...opts, fromTab5: true }),
    onTab5RunKite2Diffusion: (opts) => runTab5Kite2Diffusion(opts),
    onTab5RunExternalDocker: (opts) => runTab5ExternalDocker(opts),
    onTab5EvaluateBenchmark: (opts) => evaluateTab5Benchmark(opts),
    onTab5InvalidateBenchmark: () => {
      if (activeTab5Op?.kind === 'validate') {
        tab5OpGuard.next();
        activeTab5Op = null;
      }
    },
    onTab5SelectTelemetryTarget: (target) => focusTab5TelemetryTarget(target),
    onTab5ExportAffinityCsv: (target) => exportTab5AffinityResults(BatchExportFormat.AffinityCsv, target),
    onTab5ExportXlsx: (target) => exportTab5AffinityResults(BatchExportFormat.Xlsx, target),
    onComparePoses: (opts) => comparePoses(opts),
    onSelectComparisonCandidate: (cand) => {
      if (cand?.pose_id != null) {
        return selectPose(cand.pose_id);
      }
      return null;
    },
    onRepresentationChange: (reps) => setRepresentations(reps),
    onViewShortcut: (shortcutId) => applyViewShortcut(shortcutId),
    onFocusLigand: () => focusLigand(),
    onFocusInteraction: (row) => {
      if (row) {
        activeSelectedResidue = {
          chain: String(row.chain || 'A'),
          res_seq: Number(row.res_seq),
          res_name: row.res_name || null,
          atom_name: row.protein_atom || null,
          source: 'interaction_table',
        };
        pushAiHumanEvent('focus_interaction', { ...activeSelectedResidue });
      }
      return focusResidue(row.chain, row.res_seq);
    },
    onMeasureInteractionContact: (row) => measureInteractionContact(row),
    onHoverSequenceResidue: (res) => {
      if (!molstarInitialized) return;
      if (res) molstar.highlightResidue?.(res.chain, res.res_seq);
      else molstar.clearHighlight?.();
    },
    onSelectSequenceResidue: (res) => {
      if (res) {
        activeSelectedResidue = {
          chain: String(res.chain || 'A'),
          res_seq: Number(res.res_seq),
          res_name: res.res_name || null,
          atom_name: null,
          source: 'sequence_strip',
        };
        pushAiHumanEvent('select_residue', { ...activeSelectedResidue });
      }
    },
    onDoubleClickSequenceResidue: (res) => {
      if (res && res.chain != null && res.res_seq != null) {
        activeSelectedResidue = {
          chain: String(res.chain || 'A'),
          res_seq: Number(res.res_seq),
          res_name: res.res_name || null,
          atom_name: null,
          source: 'sequence_strip',
        };
        pushAiHumanEvent('focus_residue', { ...activeSelectedResidue });
        focusResidue(res.chain, res.res_seq);
      }
    },
    onResidueSelectionChange: (keys) => {
      activeSelectedResidues = Array.isArray(keys) ? [...keys] : [];
      if (activeSelectedResidues.length === 0) {
        activeSelectedResidue = null;
      }
      if (molstarInitialized) {
        molstar.setSelectedResidues?.(activeSelectedResidues);
      }
      pushAiHumanEvent('select_residues', { selected_residues: [...activeSelectedResidues] });
    },
    onResidueOverridesChange: (overrides) => {
      pushAiHumanEvent('set_residue_overrides', {
        residue_overrides: normalizeResidueOverrides(overrides),
      });
    },
    onFocusResidues: (keys) => (molstarInitialized ? molstar.focusResidues?.(keys) : false),
    getExtraEntityMeta: (key) => (molstarInitialized ? molstar.getSelectableEntityMeta?.(key) : null),
    onResidueLabelConfigChange: (cfg) => setResidueLabelConfig(cfg),
    onDiagram2dThemeChange: (themeId) => {
      activeDiagram2dTheme = themeId;
    },
    onDiagram2dContactClick: (c) => {
      if (!c || !molstarInitialized) return;
      const ok = molstar.focusContactPair?.(c.chain, c.resSeq, c.proteinCoords3d, c.ligandCoords3d);
      if (!ok) focusResidue(c.chain, c.resSeq);
    },
    onDiagram2dWaterClick: (w) => {
      if (!w || !molstarInitialized) return;
      if (Array.isArray(w.coords3d)) molstar.focusAtoms?.([w.coords3d]);
      else focusResidue(w.chain, w.resSeq);
    },
    onMeasurementModeChange: (mode) => setMeasurementMode(mode),
    onAddManualMeasurement: (req) => measureGeometry(req),
    onFocusMeasurement: (m) => {
      if (m?.atoms?.length && molstarInitialized) {
        molstar.focusAtoms?.(m.atoms.map((a) => a.coords));
      }
    },
    onRemoveMeasurement: (id) => removeMeasurement(id),
    onClearMeasurements: () => clearMeasurements(),
    onRunSuperpose: (opts) => runSuperpose(opts),
    onClearSuperpose: () => clearSuperpose(),
    onSuperposeInputsChange: () =>
      void clearSuperpose({
        statusMessage: 'Alignment inputs changed — click Align & Overlay to compute updated fit.',
      }),
    onSuperposeStyleChange: (style) => applySuperposeOverlayStyle(style),
    onExportAlignedPdb: () => exportAlignedPdb(),
    onFocusSuperposePair: (pair) => focusSuperposePair(pair),
    onUploadMobileReceptor: (fileInfo) => uploadMobileReceptorFile(fileInfo),
    onMutateResidue: (spec, opts) => runPointMutationHandler(spec, opts),
    onRunAlanineScan: (opts) => runAlanineScanHandler(opts),
    onClearMutationOverlay: () => {
      if (molstarInitialized) void molstar.clearMutationOverlay?.();
    },
    onLoadRegisteredMutant: (report) => void loadRegisteredMutantHandler(report),
    onSaveMutantPdb: (report) => saveMutantPdbHandler(report),
    onExportDiscoveryCsv: (filename, csvText) => {
      void downloadBinaryFile(
        filename,
        'text/csv;charset=utf-8',
        new TextEncoder().encode(csvText),
        { filterName: 'CSV Data', extensions: ['csv'] }
      ).catch(reportError);
    },
    onDiscoverPockets: () => discoverPocketsHandler(),
    onFocusPocket: (pocket) => focusPocketHandler(pocket),
    onSendPocketToGridBox: (pocket) => sendPocketToGridBoxHandler(pocket),
    onTogglePocketOverlay: (pockets) => {
      if (molstarInitialized) void molstar.setPocketOverlay?.(pockets || []);
    },
    onAnalyzeMedchem: () => analyzeMedchemHandler(),
    onMutateRgroup: (opts) => mutateRgroupHandler(opts),
    onPreviewRgroup3d: (analog) => {
      if (molstarInitialized && analog?.added_atoms?.length) {
        void molstar.setMutationOverlay?.({
          short_label: analog.analog_name,
          mutated_atoms: analog.added_atoms,
          clashes: [],
        });
        molstar.focusAtoms?.(analog.added_atoms.map((a) => a.coords));
      }
    },
    onClearRgroup3d: () => {
      if (molstarInitialized) void molstar.clearMutationOverlay?.();
    },
    onSaveAnalogSdf: (analog, design) => void saveAnalogSdfHandler(analog, design),
    onRegisterAnalogLibrary: (analog, design) => registerAnalogLibraryHandler(analog, design),
    onFocusDiscoveryCoords: (coords) => {
      if (molstarInitialized && Array.isArray(coords)) molstar.focusAtoms?.([coords]);
    },
    onExtractPharmacophore: (opts) => extractPharmacophoreHandler(opts),
    onScreenPharmacophore: (req) => bridge.screenPharmacophoreLibrary(req),
    onTogglePharmacophoreOverlay: (features) => {
      if (molstarInitialized) void molstar.setPharmacophoreOverlay?.(features || []);
    },
    onSendPharmacophoreHitsToBatch: (ligandIds) => {
      if (Array.isArray(ligandIds) && ligandIds.length > 0) {
        ui.setSelectedLigandIds?.(ligandIds);
        void switchTab('docking');
      }
    },
    getActiveComplexId: () => activeComplex,
    getActiveMdSessionId: () => (mdActiveViewMode && mdSession?.session_id ? mdSession.session_id : null),
    getActiveCandidatePoses: () => collectCandidatePosesForAudit(),
    onLoadDensityMap: (req) => loadDensityMapHandler(req),
    onRecontourDensityMap: (req) => recontourDensityMapHandler(req),
    onToggleDensityOverlay: (report, opts) => {
      if (molstarInitialized) void molstar.setDensityOverlay?.(report, opts);
    },
    onInvalidateDensity: () => {
      densityGuard.invalidate();
    },
    onAnalyzeHydrosite: (req) => analyzeHydrositeHandler(req),
    onToggleHydrositeOverlay: (sites, opts) => {
      if (molstarInitialized) void molstar.setHydrositeOverlay?.(sites || [], opts);
    },
    onInvalidateHydrosite: () => {
      hydrositeGuard.invalidate();
    },
    onAnalyzePoseStrain: (req) => analyzePoseStrainHandler(req),
    onAnalyzeProtonationSensitivity: (req) => analyzeProtonationSensitivityHandler(req),
    onToggleStrainOverlay: (torsions) => {
      if (molstarInitialized) void molstar.setStrainOverlay?.(torsions || []);
    },
    onMdSendEnsembleToMatrix: () => void sendMdMedoidsToEnsembleMatrixHandler(),
    onSendToStudio: () => sendToStudio(),
    onSyncFromMolstar: () => syncFromMolstar(),
    onLevelStudioCamera: () => levelStudioCamera(),
    onStudioFullView: () => fitStudioFullView(),
    onStudioPocketView: () => focusStudioPocketView(),
    onStudioRevealPocket: () => revealStudioPocketView(),
    onStudioRestorePreReveal: () => restoreStudioPreRevealView(),
    onStudioExposeLigandCavity: () => exposeStudioLigandCavity(),
    onFreestyleLoadCustomHdri: (dataUrl, filename) => loadStudioCustomHdri(dataUrl, filename),
    onFreestyleToggleClickToFocus: (armed, onPicked) => toggleStudioClickToFocus(armed, onPicked),
    onFreestyleSetCameraRoll: (deg) => setStudioCameraRoll(deg),
    onFreestyleExportPng: (opts) => renderHighResStudioPng(opts),
    onFreestyleExportAuxPasses: (opts) => exportStudioAuxiliaryPasses(opts),
    onFreestyleCaptureCameraSnapshot: () => (studioInitialized ? engine.getCameraSnapshot?.() : null),
    onFreestyleApplyCameraSnapshot: async (snap) => {
      if (!snap) return false;
      await ensureStudioReady();
      const applied = await engine.applyCameraSnapshot?.(snap);
      syncResidueLabels();
      return applied;
    },
    onFreestyleCaptureCanvasDataUrl: () => (studioInitialized ? engine.exportPngDataUrl?.() : null),
    onGetStudioPngCapabilities: () => getStudioPngExportCapabilities(),
    onRenderHighResStudioPng: async (opts, hooks) => {
      const res = await renderHighResStudioPng(opts, hooks);
      sessionMethodsLedger.studioRenderUsed.rendered = true;
      if (Number.isFinite(Number(opts?.dpi)) && Number(opts.dpi) > 0) {
        sessionMethodsLedger.studioRenderUsed.exportedDpi = Number(opts.dpi);
      }
      return res;
    },
    onCancelHighResStudioPng: () => cancelHighResStudioPng(),
    onFetchPubFigurePreview: () => collectPublicationFigurePreview(),
    onRenderPubFigure: async (opts, hooks) => {
      const res = await renderAndSavePublicationFigure(opts, hooks);
      sessionMethodsLedger.studioRenderUsed.rendered = true;
      sessionMethodsLedger.studioRenderUsed.multiPanelFigure = true;
      if (Number.isFinite(Number(opts?.dpi)) && Number(opts.dpi) > 0) {
        sessionMethodsLedger.studioRenderUsed.exportedDpi = Number(opts.dpi);
      }
      return res;
    },
    onSaveExportFile: ({ filename, mime, bytes, filterName, extensions }) =>
      downloadBinaryFile(filename, mime, bytes, { filterName, extensions }),
    onOpenStudioInBrowser: () => openStudioInBrowser(),
    onDetectBlender: (pathVal) => refreshBlenderCapabilities(pathVal || null),
    onBrowseBlenderBin: () => browseBlenderBinary(),
    onBlenderPathChange: (pathVal) => {
      saveBlenderPathPreference(pathVal);
      void refreshBlenderCapabilities(pathVal || null);
    },
    onOpenBlenderStudio: () => openBlenderStudio(),
    onRunBlenderRender: (mode) => runBlenderRender(mode),
    onCancelBlenderRender: () => cancelBlenderRender(),
    onSaveBlenderPng: () => saveBlenderPng(),
    onOpenBlenderResultWindow: () => openBlenderResultWindow(),
    onSceneAppearanceChange: (app) => updateSceneAppearance(app),
    onStudioModeChange: (mode) => switchStudioMode(mode),
    onArtisticStyleChange: (styleId, opts) => selectArtisticStyle(styleId, opts),
    onArtisticWindPhase: (phaseSec) => engine.setArtisticWindPhase?.(phaseSec),
    onViewOpticsChange: (vo, opts) => void applyViewOptics(vo, opts),
    onAutoPocketSlab: () => void autoFitPocketSlab(),
    onToggleSideView: ({ pane }) => refreshSideViewProfiles(pane),
    onTogglePoseStream: (count) => togglePoseStream(count),
    onMdPickFile: (kind) => pickMdFile(kind),
    onMdOpenSession: (req) => openMdSession(req),
    onMdUploadSession: (req) => uploadMdSession(req),
    onMdCloseSession: () => closeMdSession(),
    onMdSeekFrame: (idx) => seekMdFrame(idx),
    onMdPlayToggle: (playing) => setMdPlaying(playing),
    onMdPlaybackSettingsChange: (opts) => updateMdPlaybackSettings(opts),
    onMdAnalyze: (req) => analyzeMdTrajectory(req),
    onMdComputeGeometry: (req) => void computeMdGeometrySeries(req),
    onMdToggleRmsfHeatmap: (enabled) => void setMdRmsfHeatmap(enabled),
    onMdRequest2dOccupancy: (opts) => void refreshMd2dOccupancyDiagram(opts),
    onMdScoreBindingEnergy: (req) => void scoreMdBindingEnergy(req),
    onMdLoadThermodynamics: (opts) => void loadMdThermodynamics(opts),
    onMdCompareRuns: (req) => void compareMdRuns(req),
    onMdTrackCrypticPockets: (req) => bridge.trackMdCrypticPockets(req),
    onMdExportCsv: (kind) => exportMdCsv(kind),
    onMdFocusResidue: (res) => {
      if (res?.chain && res?.res_seq != null) {
        return focusResidue(res.chain, res.res_seq);
      }
      return false;
    },
    onMdSnapshotToStudio: (idx) => snapshotMdFrameToComplex(idx, 'studio'),
    onMdSnapshotToAnalyze: (idx) => snapshotMdFrameToComplex(idx, 'analyze'),
    onRenderMdMovie: (cfg) => void renderMdMovie(cfg),
    onCancelMdMovie: () => cancelMdMovie(),
    onMdStoryboardApplyTemplate: (templateId) => void applyMdStoryboardTemplate(templateId),
    onMdStoryboardCaptureShot: () => void captureMdStoryboardShot(),
    onMdStoryboardSelectShot: (shotId) => void focusMdStoryboardShot(shotId),
    onMdStoryboardUpdateShot: (shotId, patch) => updateMdStoryboardShot(shotId, patch),
    onMdStoryboardRecaptureCamera: (shotId) => void recaptureMdStoryboardShotCamera(shotId),
    onMdStoryboardMoveShot: (shotId, delta) => moveMdStoryboardShot(shotId, delta),
    onMdStoryboardDuplicateShot: (shotId) => duplicateMdStoryboardShot(shotId),
    onMdStoryboardDeleteShot: (shotId) => deleteMdStoryboardShot(shotId),
    onMdStoryboardClear: () => clearMdStoryboard(),
    onMdStoryboardTogglePreview: () => void toggleMdStoryboardPreview(),
    onMdStoryboardSave: () => void saveMdStoryboardJson(),
    onMdStoryboardLoadFile: (jsonText) => loadMdStoryboardJson(jsonText),
    onToggleAiBridge: (nextEnabled) => void toggleAiBridge(nextEnabled),
    onToggleCopilot: async (nextEnabled, currentConfig) => {
      if (!bridge.isCopilotSupported()) return null;
      const targetCfg = currentConfig
        ? { ...currentConfig, enabled: Boolean(nextEnabled) }
        : { ...(await bridge.getCopilotConfig())?.config, enabled: Boolean(nextEnabled) };
      const view = await bridge.saveCopilotConfig(targetCfg);
      ui.setCopilotState?.({ configView: view });
      await syncInAppUiRelay(Boolean(view?.config?.enabled));
      return view;
    },
    onSaveCopilotConfig: async (nextConfig) => {
      const view = await bridge.saveCopilotConfig(nextConfig);
      ui.setCopilotState?.({ configView: view });
      await syncInAppUiRelay(Boolean(view?.config?.enabled));
      return view;
    },
    onSetCopilotApiKey: async ({ provider, apiKey, baseUrl }) => {
      const view = await bridge.setCopilotApiKey(provider, apiKey, baseUrl || null);
      ui.setCopilotState?.({ configView: view });
      return view;
    },
    onClearCopilotApiKey: async (provider) => {
      const view = await bridge.clearCopilotApiKey(provider);
      ui.setCopilotState?.({ configView: view });
      return view;
    },
    onTestCopilotProvider: (draftCfg) => bridge.testCopilotProvider(draftCfg || null),
    onListCopilotModels: (opts) => bridge.listCopilotModels(opts),
    onSendCopilotMessage: async (prompt) => {
      if (!inAppRelay.active) {
        await syncInAppUiRelay(true);
      }
      return bridge.sendCopilotMessage(prompt, (evt) => {
        ui.handleCopilotStreamEvent?.(evt);
        if (evt?.type === 'approval_required' && evt.approval?.approval_id) {
          pendingApprovals.set(evt.approval.approval_id, evt.approval);
        } else if (evt?.type === 'approval_resolved' && evt.approval_id) {
          pendingApprovals.delete(evt.approval_id);
        }
      });
    },
    onCancelCopilotTurn: () => bridge.cancelCopilotTurn(),
    onClearCopilotHistory: async () => {
      await bridge.clearCopilotHistory();
      ui.setCopilotState?.({ messages: [] });
      return true;
    },
    onPickCopilotPath: (mode = 'folder') => bridge.pickCopilotPath(mode).catch(() => null),
    onSelectCopilotResult: async (sel = {}) => {
      if (
        sel?.batchId &&
        activeMultiProteinReport?.matrix_id === sel.batchId &&
        sel?.ligandId
      ) {
        const mRow = (activeMultiProteinReport.matrix_rows || []).find(
          (r) => r.ligand_id === sel.ligandId
        );
        const bestCid = mRow?.best_complex_id || sel?.complexId;
        const targetReport = (activeMultiProteinReport.targets || []).find(
          (t) => t.complex_id === bestCid
        );
        const ligandResult = targetReport?.results?.find((r) => r.ligand_id === sel.ligandId);
        if (targetReport && ligandResult) {
          await switchTab('analyze');
          await selectMultiProteinCell({
            matrixId: activeMultiProteinReport.matrix_id,
            complexId: bestCid,
            ligandId: sel.ligandId,
            targetReport,
            ligandResult,
          });
          await focusLigand().catch(() => {});
          return true;
        }
      }
      if (sel?.batchId && activeBatchReport?.batch_id === sel.batchId && sel?.ligandId) {
        const row = (activeBatchReport.results || []).find((r) => r.ligand_id === sel.ligandId);
        if (row) {
          await switchTab('analyze');
          await selectBatchLigand(row);
          await focusLigand().catch(() => {});
          return true;
        }
      }
      if (sel?.poseId != null && activeDockingResult?.poses?.length) {
        await switchTab('analyze');
        await selectPose(Number(sel.poseId));
        await focusLigand().catch(() => {});
        return true;
      }
      return false;
    },
    onResolveAgentApproval: async (approvalId, approved) => {
      const res = await bridge.resolveAgentApproval(approvalId, approved);
      if (res?.approval_id) {
        pendingApprovals.delete(res.approval_id);
      }
      return res;
    },
    onSaveProject: (opts) => saveProject(opts),
    onOpenProject: (file) => openProject(file),
    onClearWorkspace: () => clearWorkspace(),
    getMethodsSessionSnapshot: () => buildMethodsSessionSnapshot(),
    onOpenExternalUrl: (url) => bridge.openExternalUrl(url),
    onClearError: () => {
      window.__KITE_ERROR__ = null;
      activeDeviceLossErrorMsg = null;
    },
    onRequestProjectAudit: () => refreshProjectAudit(),
    onCheckAppUpdate: () => bridge.checkAppUpdate(),
    onDownloadAppUpdate: (req) => bridge.downloadAppUpdate(req),
    onOpenDownloadedUpdate: (path) => bridge.openDownloadedUpdate(path),
    onPreviewDiagnostics: (req) => bridge.previewSanitizedDiagnostics(req),
    onSubmitBugReport: (req) => bridge.submitBugReport(req),
    onExportDiagnosticsZip: (req) => bridge.exportDiagnosticsZip(req),
    onSubmitUsageSurvey: (req) => bridge.submitUsageSurvey(req),
    getDiagnosticsContextSnapshot: () => {
      const caps = getStudioPngExportCapabilities();
      return {
        renderer: caps?.renderBackend || 'unknown',
        gpuVendor: 'Unknown',
        operation: 'unknown',
      };
    },
    isAutomatedSession: Boolean(HIDE_HUD || isWeek1SelfTest),
    onRunBench: () => runIpcBench(),
    onExportPng: async () => {
      ui.openStudioPngModal?.(getStudioPngExportCapabilities());
    },
    onExportGlb: async () => {
      try {
        await ensureStudioReady();
        if (typeof engine.exportGlbBlob === 'function') {
          const blob = await engine.exportGlbBlob();
          const bytes = new Uint8Array(await blob.arrayBuffer());
          await downloadBinaryFile(`kite_${engine.complexKey}_${engine.presetKey}.glb`, 'model/gltf-binary', bytes, {
            filterName: 'glTF Binary Model',
            extensions: ['glb'],
          });
        } else {
          await engine.downloadGlb();
        }
      } catch (err) {
        reportError(err);
      }
    },
    onFetchOnlineStructure: (req) => fetchOnlineStructureHandler(req),
    onFetchOnlineLigand: (req) => fetchOnlineLigandHandler(req),
    onGenerate3dConformer: (req) => generate3dConformerHandler(req),
    onRunKiteScript: (script) => runKiteScriptHandler(script),
    onSearchChemblActives: (req) => bridge.searchChemblActives(req),
  });

  function formatError(err) {
    if (err && typeof err === 'object' && typeof err.code === 'string') {
      const fieldPart = err.field ? ` (${err.field})` : '';
      const detailPart = err.detail ? ` — ${err.detail}` : '';
      return `[${err.code}] ${err.message || 'Backend request failed'}${fieldPart}${detailPart}`;
    }
    return err?.stack || err?.message || String(err);
  }

  let activeDeviceLossErrorMsg = null;
  let studioRecoveryInFlight = null;
  let clickToFocusCleanup = null;

  function reportError(err, opts = {}) {
    const msg = formatError(err);
    console.error(msg);
    window.__KITE_ERROR__ = msg;
    if (opts?.isDeviceLoss || /WebGPU device lost/i.test(msg)) {
      activeDeviceLossErrorMsg = msg;
    } else {
      activeDeviceLossErrorMsg = null;
    }
    ui.showError(msg);
  }

  function clearDeviceLossErrorIfCurrent() {
    if (activeDeviceLossErrorMsg && window.__KITE_ERROR__ === activeDeviceLossErrorMsg) {
      window.__KITE_ERROR__ = null;
      activeDeviceLossErrorMsg = null;
      ui.clearError?.();
      return true;
    }
    return false;
  }

  async function performSingleFlightStudioRecovery(reason = 'manual') {
    if (!studioInitialized) {
      await ensureStudioReady();
      return engine.getDiagnostics?.() || null;
    }
    if (studioRecoveryInFlight) {
      return await studioRecoveryInFlight;
    }
    studioRecoveryInFlight = (async () => {
      ui.stopStudioWindPreview?.({ restoreFrozen: false });
      const res = await engine.recoverDevice({ reason });
      if (res?.recovered && !engine._deviceLost) {
        if (!engine.complexKey || studioComplexId !== engine.complexKey) {
          studioComplexId = null;
          studioLoadedEntityId = null;
          studioLoadedPoseKey = null;
          studioAppliedAppearanceJson = null;
          await ensureStudioReady();
        } else {
          const targetJson = JSON.stringify(activeSceneAppearance);
          if (studioAppliedAppearanceJson !== targetJson) {
            await engine.setSceneAppearance?.(activeSceneAppearance, { resetCamera: false });
            studioAppliedAppearanceJson = targetJson;
          }
        }
        clearDeviceLossErrorIfCurrent();
      }
      return res;
    })();
    try {
      return await studioRecoveryInFlight;
    } finally {
      studioRecoveryInFlight = null;
    }
  }

  function captureCurrentCameraSnapshot() {
    try {
      if (activeTab === 'studio' && studioInitialized && typeof engine.getCameraSnapshot === 'function') {
        return engine.getCameraSnapshot() || null;
      }
      if (molstarInitialized && typeof molstar.getCameraSnapshot === 'function') {
        return molstar.getCameraSnapshot(activeLigandCentroid) || null;
      }
      if (studioInitialized && typeof engine.getCameraSnapshot === 'function') {
        return engine.getCameraSnapshot() || null;
      }
    } catch (_) {}
    return null;
  }

  function collectWorkbenchUiState() {
    return {
      window_id: 'main',
      ui_revision: uiRevision,
      active_tab: activeTab,
      active_complex: activeComplex || null,
      active_run_id: activeDockingResult?.run_id ?? null,
      selected_pose_id: activePose?.pose_id ?? null,
      analyze_ligand_target: activeAnalyzeLigandTarget,
      crystal_overlay_visible: showCrystalOverlay,
      selected_residue: activeSelectedResidue,
      selected_residues: [...activeSelectedResidues],
      residue_overrides: normalizeResidueOverrides(activeSceneAppearance?.residueOverrides),
      grid_box: activeGridBox
        ? {
            center: [...activeGridBox.center],
            size: [...activeGridBox.size],
            padding_angstrom: Number(activeGridBox.padding_angstrom ?? 4.0),
          }
        : null,
      measurements_count: Array.isArray(activeMeasurements) ? activeMeasurements.length : 0,
      md_session_id: mdSession?.session_id ?? null,
      md_frame_index: mdSession ? Number(mdFrameIndex ?? 0) : null,
      studio_preset: activePreset || null,
      camera: captureCurrentCameraSnapshot(),
      view_optics: normalizeViewOptics(activeSceneAppearance?.viewOptics),
      scene_appearance: normalizeSceneAppearance(activeSceneAppearance),
      residue_label_config: normalizeResidueLabelConfig(activeResidueLabelConfig),
      updated_at_ms: Date.now(),
    };
  }

  function sendAiRelayMsg(payload, source = 'both') {
    let sent = false;
    if (
      (source === 'direct' || source === 'both') &&
      inAppRelay.active &&
      inAppRelay.epoch > 0 &&
      tauriInvoke
    ) {
      tauriInvoke('send_in_app_ui_relay_msg', {
        connectionEpoch: inAppRelay.epoch,
        msg: payload,
      }).catch(() => {});
      sent = true;
    }
    if (
      (source === 'ws' || source === 'both') &&
      aiBridgeClient.ws &&
      aiBridgeClient.ws.readyState === WebSocket.OPEN
    ) {
      try {
        aiBridgeClient.ws.send(JSON.stringify(payload));
        sent = true;
      } catch (_) {}
    }
    return sent;
  }

  function pushAiUiState() {
    const hasWs = aiBridgeClient.enabled && aiBridgeClient.connected;
    if ((!hasWs && !inAppRelay.active) || aiBridgeRelaySuppress) return;
    sendAiRelayMsg(
      {
        type: 'state',
        window_id: 'main',
        state: collectWorkbenchUiState(),
      },
      'both'
    );
  }

  function pushAiHumanEvent(action, eventParams = {}) {
    const hasWs = aiBridgeClient.enabled && aiBridgeClient.connected;
    if ((!hasWs && !inAppRelay.active) || aiBridgeRelaySuppress) return;
    uiRevision += 1;
    sendAiRelayMsg(
      {
        type: 'human_event',
        action: String(action),
        params: eventParams,
      },
      'both'
    );
    pushAiUiState();
  }

  function bumpUiRevision() {
    if (aiBridgeRelaySuppress) return;
    uiRevision += 1;
    pushAiUiState();
  }

  async function syncInAppUiRelay(shouldBeActive) {
    if (!tauriInvoke) return false;
    inAppRelay.syncQueue = inAppRelay.syncQueue.then(async () => {
      if (shouldBeActive) {
        if (!inAppRelay.unlisten) {
          const { listen } = await import('@tauri-apps/api/event');
          inAppRelay.unlisten = await listen('kite-in-app-ui-cmd', (evt) => {
            const msg = evt?.payload;
            if (msg && msg.type === 'command') {
              aiCommandQueue = aiCommandQueue
                .then(() => handleAiServerCommand(msg, 'direct'))
                .catch((err) => console.warn('[KiteStudio] Direct UI command error:', err));
            }
          });
        }
        if (!inAppRelay.active) {
          const epoch = await tauriInvoke('enroll_in_app_ui_relay', {
            initialState: collectWorkbenchUiState(),
          });
          inAppRelay.epoch = Number(epoch || 0);
          inAppRelay.active = inAppRelay.epoch > 0;
        }
        return inAppRelay.active;
      }
      if (inAppRelay.active) {
        const prevEpoch = inAppRelay.epoch;
        inAppRelay.active = false;
        inAppRelay.epoch = 0;
        await tauriInvoke('disconnect_in_app_ui_relay', {
          connectionEpoch: prevEpoch || null,
        }).catch(() => {});
      }
      return false;
    });
    return inAppRelay.syncQueue;
  }

  function disconnectAiBridgeWs() {
    if (aiBridgeClient.reconnectTimer) {
      clearTimeout(aiBridgeClient.reconnectTimer);
      aiBridgeClient.reconnectTimer = null;
    }
    const prev = aiBridgeClient.ws;
    aiBridgeClient.ws = null;
    aiBridgeClient.connected = false;
    if (prev) {
      try {
        prev.close();
      } catch (_) {}
    }
    ui.setAiBridgeBadge?.({ enabled: aiBridgeClient.enabled, connected: false });
  }

  async function handleAiServerCommand(msg, source = 'ws') {
    const reqId = String(msg.request_id || '');
    const action = String(msg.action || '');
    const payload = msg.payload && typeof msg.payload === 'object' ? msg.payload : {};
    const isNotify = reqId.startsWith('notify_');

    if (source === 'ws' || aiBridgeClient.enabled) {
      ui.setAiBridgeBadge?.({
        enabled: aiBridgeClient.enabled,
        connected: aiBridgeClient.connected,
        activeTool: isNotify ? null : action,
      });
    }

    const sendAck = (ok, data = null, error = null) => {
      if (isNotify || !reqId) return;
      sendAiRelayMsg(
        {
          type: 'ack',
          request_id: reqId,
          ok,
          ui_revision: uiRevision,
          state: collectWorkbenchUiState(),
          ...(data !== null ? { data } : {}),
          ...(error !== null ? { error } : {}),
        },
        source
      );
    };

    try {
      if (action === 'apply_view') {
        if (
          payload.expected_revision != null &&
          Number(payload.expected_revision) !== uiRevision
        ) {
          sendAck(false, null, {
            code: 'REVISION_CONFLICT',
            message: `UI revision mismatch (expected ${payload.expected_revision}, current ${uiRevision}).`,
            field: 'expected_revision',
          });
          return;
        }
        aiBridgeRelaySuppress = true;
        try {
          if (payload.docking_result && typeof payload.docking_result === 'object') {
            const runComplex = payload.docking_result.complex_id;
            if (runComplex && runComplex !== activeComplex) {
              await selectComplex(runComplex);
            }
            if (Number(payload.docking_result.run_id) !== Number(activeDockingResult?.run_id)) {
              await applyCompletedDockingResult(payload.docking_result);
            }
          } else if (payload.complex_id && payload.complex_id !== activeComplex) {
            await selectComplex(payload.complex_id);
          }
          if (payload.tab && payload.tab !== activeTab) {
            await switchTab(payload.tab);
          }
          if (payload.pose_id != null && activeDockingResult?.poses?.length) {
            await selectPose(Number(payload.pose_id));
          }
          if (payload.studio_preset) {
            await selectPreset(String(payload.studio_preset), { applyVisibility: false });
          }
          if (payload.view_shortcut) {
            await applyViewShortcut(String(payload.view_shortcut));
          }
          if (payload.representations && typeof payload.representations === 'object') {
            await setRepresentations(payload.representations);
          }
          if (typeof payload.crystal_overlay_visible === 'boolean') {
            await setRepresentations({ crystalOverlay: payload.crystal_overlay_visible });
          }
          if (payload.scene_appearance && typeof payload.scene_appearance === 'object') {
            await updateSceneAppearance({
              ...activeSceneAppearance,
              ...payload.scene_appearance,
            });
          }
          if (payload.residue_label_config && typeof payload.residue_label_config === 'object') {
            setResidueLabelConfig(payload.residue_label_config);
          }
          const reqTarget =
            payload.analyze_ligand_target ??
            payload.representations?.analyze_ligand_target ??
            payload.representations?.analyzeTarget;
          if (reqTarget) {
            await selectAnalyzeLigandTarget(String(reqTarget));
          }
          if (payload.focus_ligand) {
            focusLigand();
          }
          if (payload.focus_residue?.chain && payload.focus_residue?.res_seq != null) {
            activeSelectedResidue = {
              chain: String(payload.focus_residue.chain),
              res_seq: Number(payload.focus_residue.res_seq),
              res_name: payload.focus_residue.res_name || null,
              atom_name: null,
              source: 'agent_patch',
            };
            focusSequenceResidue(payload.focus_residue.chain, payload.focus_residue.res_seq);
          }
          if (payload.md_frame != null && mdSession) {
            await seekMdFrame(Number(payload.md_frame));
          }
          if (payload.auto_pocket_slab) {
            await autoFitPocketSlab();
          }
          if (payload.view_optics && typeof payload.view_optics === 'object') {
            await applyViewOptics(payload.view_optics);
          }
          if (typeof payload.side_view === 'boolean') {
            const targetPane = activeTab === 'studio' ? 'studio' : 'molstar';
            ui.setSideViewVisible?.(payload.side_view, targetPane);
            refreshSideViewProfiles(targetPane);
          }
          if (Array.isArray(payload.selected_residues)) {
            activeSelectedResidues =
              ui.setSelectedResidues?.(payload.selected_residues, {
                emit: false,
                scrollSelected: true,
              }) || [];
            if (activeSelectedResidues.length === 0) {
              activeSelectedResidue = null;
            }
            if (molstarInitialized) {
              molstar.setSelectedResidues?.(activeSelectedResidues);
            }
          }
          if (payload.residue_overrides && typeof payload.residue_overrides === 'object') {
            const prevRo = normalizeResidueOverrides(activeSceneAppearance?.residueOverrides);
            const patchRo = payload.residue_overrides;
            const nextRo = normalizeResidueOverrides({
              hidden: patchRo.hidden !== undefined ? patchRo.hidden : prevRo.hidden,
              sticks: patchRo.sticks !== undefined ? patchRo.sticks : prevRo.sticks,
              hiddenSticks:
                patchRo.hiddenSticks !== undefined
                  ? patchRo.hiddenSticks
                  : patchRo.hidden_sticks !== undefined
                    ? patchRo.hidden_sticks
                    : prevRo.hiddenSticks,
              colors: patchRo.colors !== undefined ? patchRo.colors : prevRo.colors,
            });
            await updateSceneAppearance({
              ...activeSceneAppearance,
              residueOverrides: nextRo,
            });
          }
          if (payload.sync_camera_from_molstar && activeTab === 'studio') {
            await syncFromMolstar();
          }
          uiRevision += 1;
        } finally {
          aiBridgeRelaySuppress = false;
        }
        const stateSnap = collectWorkbenchUiState();
        sendAck(true, stateSnap);
        pushAiUiState();
        return;
      }

      if (action === 'export_diagram_2d_svg') {
        if (payload.complex_id && payload.complex_id !== activeComplex) {
          await selectComplex(payload.complex_id);
        }
        if (payload.diagram_report && typeof payload.diagram_report === 'object') {
          activeDiagram2dReport = payload.diagram_report;
          ui.setDiagram2dReport?.(activeDiagram2dReport);
        } else if (!activeDiagram2dReport && activeComplex) {
          await refreshDiagram2d();
        }
        const svg = ui.getDiagram2dSvg('kd2-export', {
          isExport: true,
          themeId: payload.theme || undefined,
        });
        if (!svg || !String(svg).trim().startsWith('<svg')) {
          sendAck(false, null, {
            code: 'INVALID_DOCKING_CONFIG',
            message: '2D interaction diagram SVG is unavailable for the requested complex/pose.',
            field: 'complex_id',
          });
          return;
        }
        sendAck(true, { svg });
        return;
      }

      if (action === 'render_figure') {
        if (highResPngAbortController) throw new Error('A high-resolution export is already in progress.');
        if (payload.complex_id && payload.complex_id !== activeComplex) {
          await selectComplex(payload.complex_id);
        }
        if (!activeComplex) {
          sendAck(false, null, {
            code: 'INVALID_DOCKING_CONFIG',
            message: 'No structure is currently open in the live window; load a structure first or pass complex_id.',
            field: 'complex_id',
          });
          return;
        }
        const backend = String(payload.backend || 'studio_webgpu');
        const width = Math.max(256, Math.min(3840, Number(payload.width) || 1440));
        const height = Math.max(256, Math.min(2160, Number(payload.height) || 1080));
        const samples = Math.max(1, Math.min(512, Number(payload.samples) || 96));

        if (backend === 'blender_cycles' || backend === 'blender_eevee') {
          await ensureStudioReady();
          const glbBlob = await engine.exportGlbBlob({ includeAllComponents: false });
          const glbBytes = new Uint8Array(await glbBlob.arrayBuffer());
          const sceneMeta = engine.getBlenderScenePayload();
          const staged = await bridge.stageBlenderScene(glbBytes);
          const res = await bridge.runBlenderRender(staged.stage_id, {
            ...sceneMeta,
            engine: backend === 'blender_eevee' ? 'eevee' : 'cycles',
            device: 'auto',
            mode: 'headless_png',
            width,
            height,
            samples,
            denoise: true,
            transparent_bg: false,
            blender_bin_path: activeBlenderCapabilities?.resolved_path || null,
          });
          const pngBytes = await bridge.getBlenderRenderPng(res.render_id);
          sendAck(true, {
            png_base64: uint8ArrayToBase64(pngBytes),
            width,
            height,
          });
          return;
        }

        let dataUrl = null;
        let outW = width;
        let outH = height;

        if (backend === 'workbench_capture' && activeTab !== 'studio' && molstarInitialized && molstar.canvasEl) {
          molstar._flushCanvasSync?.();
          dataUrl = molstar.canvasEl.toDataURL('image/png');
          outW = molstar.canvasEl.width || width;
          outH = molstar.canvasEl.height || height;
        } else {
          if (activeTab !== 'studio') {
            await switchTab('studio');
          }
          await ensureStudioReady();
          if (payload.preset) {
            await selectPreset(String(payload.preset));
          }
          if (backend === 'studio_webgpu') {
            const rendered = await renderHighResStudioPng({
              width, height, samples, requireWebGPU: true, skipDownload: true, returnBytes: true,
            });
            if (rendered.backend !== 'webgpu' || rendered.width !== width || rendered.height !== height ||
                rendered.sampleCounts?.min !== samples || rendered.sampleCounts?.max !== samples) {
              throw new Error('Studio did not produce the requested WebGPU dimensions and sample count.');
            }
            sendAck(true, {
              png_base64: uint8ArrayToBase64(rendered.bytes),
              width: rendered.width, height: rendered.height, render_backend: rendered.backend,
              sample_counts: rendered.sampleCounts, render_ms: rendered.renderMs,
            });
            return;
          }
          // A workbench capture is intentionally an immediate image of the viewport.
          dataUrl = engine.exportPngDataUrl?.();
          outW = ui.canvas?.width || width;
          outH = ui.canvas?.height || height;
        }

        if (!dataUrl || !dataUrl.includes(',')) {
          sendAck(false, null, {
            code: 'INTERNAL_ERROR',
            message: 'Canvas PNG capture returned empty image.',
          });
          return;
        }
        const pngBase64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
        sendAck(true, {
          png_base64: pngBase64,
          width: outW,
          height: outH,
        });
        return;
      }

      // Non-blocking sync notifications pushed by AgentBroker
      aiBridgeRelaySuppress = true;
      try {
        if (action === 'sync_complex' && payload.complex_id) {
          const complexes = await bridge.listComplexes().catch(() => null);
          if (Array.isArray(complexes) && complexes.length > 0) {
            complexInventory = complexes;
            ui.setComplexOptions(complexes, payload.select ? payload.complex_id : activeComplex);
            if (payload.complex_id !== '2HYY' && payload.complex_id !== '3HTB' && payload.complex_id !== '4DFR') {
              ui.addMultiProteinTarget?.(payload.complex_id);
            }
          }
          if (payload.select && payload.complex_id !== activeComplex) {
            await selectComplex(payload.complex_id);
          }
        } else if (action === 'sync_ligands') {
          await refreshLigandLibrary().catch(() => []);
        } else if (action === 'sync_grid_box' && payload.grid_box) {
          const boxCid = payload.complex_id || activeComplex;
          if (boxCid) {
            const clamped = clampGridBox(payload.grid_box, { minSize: 12.0, maxSize: 200.0 });
            receptorGridBoxes.set(boxCid, {
              center: [...clamped.center],
              size: [...clamped.size],
              padding_angstrom: Number(payload.grid_box.padding_angstrom ?? 4.0),
              box_mode: payload.mode === 'blind' ? 'blind' : payload.mode === 'auto' ? 'auto' : 'custom',
            });
            ui.setMultiProteinTargetBoxes?.(receptorGridBoxes, { updatedComplexId: boxCid });
          }
          if (!payload.complex_id || payload.complex_id === activeComplex) {
            await applyGridBox(
              { ...payload.grid_box, visible: true },
              {
                boxMode:
                  payload.mode === 'blind' ? 'blind' : payload.mode === 'auto' ? 'auto' : 'custom',
                syncMode: true,
              }
            );
          }
        } else if (action === 'sync_surface' && payload.request) {
          if (payload.request.complex_id === activeComplex) {
            if (payload.request.scope === 'ligand') {
              await setRepresentations({ ligand: true, ligandStyle: 'surface' });
            } else {
              await updateSceneAppearance({
                ...activeSceneAppearance,
                surfaceMode: payload.request.mode || activeSceneAppearance.surfaceMode,
                surfaceProbeRadius:
                  payload.request.probe_radius ?? activeSceneAppearance.surfaceProbeRadius,
                surfaceSmoothness:
                  payload.request.smooth_passes ?? activeSceneAppearance.surfaceSmoothness,
                components: {
                  ...activeSceneAppearance.components,
                  surface: {
                    ...activeSceneAppearance.components?.surface,
                    visible: true,
                  },
                },
              });
            }
          }
        } else if (action === 'sync_docking_result' && payload.result) {
          if (!payload.result.complex_id || payload.result.complex_id === activeComplex) {
            await applyCompletedDockingResult(payload.result);
          }
        } else if (action === 'sync_batch_progress' && payload.event) {
          if (payload.event.batch_id) activeBatchId = payload.event.batch_id;
          ui.setDockWorkflowMode?.('batch');
          ui.setBatchScreeningMode?.('single');
          ui.setBatchBusy?.(true);
          ui.setBatchProgress?.(payload.event);
        } else if (action === 'sync_batch_result' && payload.report) {
          activeBatchReport = payload.report;
          activeBatchId = payload.report.batch_id;
          ui.setDockWorkflowMode?.('batch');
          ui.setBatchScreeningMode?.('single');
          ui.setBatchBusy?.(false);
          ui.setBatchReport?.(payload.report);
          const topRes =
            payload.report.results?.find((r) => r.status === 'completed' && r.poses?.length > 0) ||
            payload.report.results?.[0] ||
            null;
          if (topRes) {
            await selectBatchLigand(topRes);
          }
        } else if (action === 'sync_multi_protein_progress' && payload.event) {
          if (payload.event.matrix_id) activeMultiProteinMatrixId = payload.event.matrix_id;
          ui.setDockWorkflowMode?.('batch');
          ui.setBatchScreeningMode?.('multi');
          ui.setMultiProteinBusy?.(true);
          ui.setMultiProteinProgress?.(payload.event);
        } else if (action === 'sync_multi_protein_result' && payload.report) {
          activeMultiProteinReport = payload.report;
          activeMultiProteinMatrixId = payload.report.matrix_id;
          ui.setDockWorkflowMode?.('batch');
          ui.setBatchScreeningMode?.('multi');
          ui.setMultiProteinBusy?.(false);
          ui.setMultiProteinReport?.(payload.report);
          const bestHit = findBestMultiProteinCell(payload.report);
          if (bestHit) {
            await selectMultiProteinCell(bestHit);
          }
        } else if (action === 'sync_md_session' && payload.summary) {
          await finishOpenMdSession(payload.summary);
        } else if (action === 'seek_md_frame' && payload.frame_index != null && mdSession) {
          await seekMdFrame(Number(payload.frame_index));
        } else if (action === 'sync_project_loaded' && payload.response) {
          await applyLoadedProjectResponse(payload.response);
        } else if (action === 'sync_affinity_validation' && payload.report) {
          ui.setTab5ValidationReport?.(payload.report);
        } else if (action === 'sync_universal_score_batch' && payload.report) {
          ui.setTab5UniversalBatchReport?.(payload.report);
        } else if (action === 'sync_measurement' && payload.measurement) {
          const m = payload.measurement;
          const exists = activeMeasurements.some(
            (item) => m.measurement_id && item.measurement_id === m.measurement_id
          );
          activeMeasurements = exists
            ? activeMeasurements.map((item) =>
                item.measurement_id === m.measurement_id ? m : item
              )
            : [...activeMeasurements, m];
          ui.setMeasurements?.(activeMeasurements);
          if (molstarInitialized) {
            molstar.setMeasurements?.(activeMeasurements);
          }
          syncResidueLabels();
        } else if (action === 'apply_superpose' && payload.result) {
          const res = payload.result;
          activeSuperposeResult = res;
          ui.setSuperposeResult?.(res);
          if (molstarInitialized && res?.aligned_pdb_text) {
            await molstar.setSuperposeOverlay?.(res.aligned_pdb_text, {
              ...activeSuperposeStyle,
              showLigand: true,
              label: `Aligned ${res.mobile_id}`,
            });
          }
        } else if (action === 'clear_superpose') {
          await clearSuperpose();
        } else if (action === 'clear_measurements') {
          clearMeasurements();
        } else if (action === 'pending_approval' && payload.approval) {
          const appr = payload.approval;
          if (appr?.approval_id) {
            pendingApprovals.set(appr.approval_id, appr);
            ui.onPendingAgentApproval?.(appr);
          }
        }
        uiRevision += 1;
      } finally {
        aiBridgeRelaySuppress = false;
      }
      sendAck(true, collectWorkbenchUiState());
      pushAiUiState();
    } catch (err) {
      sendAck(false, null, {
        code: 'INTERNAL_ERROR',
        message: formatError(err),
      });
    } finally {
      if (source === 'ws' || aiBridgeClient.enabled) {
        ui.setAiBridgeBadge?.({
          enabled: aiBridgeClient.enabled,
          connected: aiBridgeClient.connected,
          activeTool: null,
        });
      }
    }
  }

  function connectAiBridgeWs(wsUrl, token) {
    if (!wsUrl || !token) return;
    disconnectAiBridgeWs();
    aiBridgeClient.wsUrl = wsUrl;
    aiBridgeClient.uiToken = token;
    ui.setAiBridgeBadge?.({ enabled: true, connected: false });

    const ws = new WebSocket(wsUrl);
    aiBridgeClient.ws = ws;

    ws.addEventListener('open', () => {
      ws.send(
        JSON.stringify({
          type: 'hello',
          token,
          window_id: 'main',
          state: collectWorkbenchUiState(),
        })
      );
    });

    ws.addEventListener('message', (ev) => {
      let msg;
      try {
        msg = JSON.parse(String(ev.data || '{}'));
      } catch (_) {
        return;
      }
      if (msg.type === 'welcome') {
        aiBridgeClient.connected = true;
        ui.setAiBridgeBadge?.({ enabled: true, connected: true });
      } else if (msg.type === 'command') {
        aiCommandQueue = aiCommandQueue
          .then(() => handleAiServerCommand(msg, 'ws'))
          .catch((err) => console.warn('[KiteStudio] AI command queue error:', err));
      }
    });

    ws.addEventListener('close', () => {
      if (aiBridgeClient.ws !== ws) return;
      aiBridgeClient.ws = null;
      aiBridgeClient.connected = false;
      ui.setAiBridgeBadge?.({ enabled: aiBridgeClient.enabled, connected: false });
      if (aiBridgeClient.enabled) {
        aiBridgeClient.reconnectTimer = setTimeout(() => {
          if (aiBridgeClient.enabled) {
            connectAiBridgeWs(aiBridgeClient.wsUrl, aiBridgeClient.uiToken);
          }
        }, 1500);
      }
    });

    ws.addEventListener('error', () => {
      // Close listener handles reconnect cleanly
    });
  }

  async function toggleAiBridge(nextEnabled) {
    if (!tauriInvoke) return null;
    try {
      ui.clearError?.();
      const st = await tauriInvoke('set_ai_bridge_enabled', {
        enabled: Boolean(nextEnabled),
        extraRoots: null,
      });
      aiBridgeClient.enabled = Boolean(st?.enabled);
      if (aiBridgeClient.enabled && st?.ws_url && st?.ui_token) {
        connectAiBridgeWs(st.ws_url, st.ui_token);
      } else {
        disconnectAiBridgeWs();
      }
      return st;
    } catch (err) {
      reportError(err);
      ui.setAiBridgeBadge?.({
        enabled: aiBridgeClient.enabled,
        connected: aiBridgeClient.connected,
        error: formatError(err),
      });
      throw err;
    }
  }

  function isRedockingPose(pose, result = activeDockingResult) {
    if (!result || activeBatchLigandId) return false;
    return Boolean(result.is_redocking || pose?.crystal_rmsd_angstrom != null);
  }

  function getPoseOverlayOptions(pose, result = activeDockingResult) {
    const isRedock = isRedockingPose(pose, result);
    return {
      isRedock,
      isExternalLigand: Boolean(activeBatchLigandId || result?.ligand_id),
      showCrystalReference: isRedock && showCrystalOverlay,
      crystalRmsd: pose?.crystal_rmsd_angstrom ?? null,
    };
  }

  async function setCrystalOverlayVisible(nextVisible) {
    showCrystalOverlay = nextVisible === undefined ? !showCrystalOverlay : Boolean(nextVisible);
    activeSceneAppearance = normalizeSceneAppearance({
      ...activeSceneAppearance,
      components: {
        ...activeSceneAppearance.components,
        crystalLigand: {
          ...activeSceneAppearance.components?.crystalLigand,
          visible: showCrystalOverlay,
        },
      },
    });
    if (activeSceneAppearance.presetId === 'active-scene') {
      lastActiveSceneAppearance = normalizeSceneAppearance(activeSceneAppearance);
    }
    ui.setCrystalOverlayVisible?.(showCrystalOverlay);
    ui.setSceneAppearance?.(activeSceneAppearance);
    const overlayOpts = getPoseOverlayOptions(activePose, activeDockingResult);
    if (molstarInitialized && activePose) {
      await molstar.setShowCrystalReference?.(overlayOpts.showCrystalReference);
      if (activeSceneAppearance.ligandStyle === 'surface') {
        void refreshLigandSurfaceMesh();
      }
    }
    if (studioInitialized && activePose) {
      if (activeTab === 'studio') {
        await engine.setShowCrystalReference?.(overlayOpts.showCrystalReference);
        studioAppliedAppearanceJson = JSON.stringify(activeSceneAppearance);
        if (activeDockingResult) {
          studioLoadedPoseKey = `${activeDockingResult.run_id ?? 0}:${activeBatchLigandId ?? 'native'}:${activePose.pose_id}:${overlayOpts.isRedock ? 1 : 0}`;
        }
      } else {
        studioLoadedPoseKey = null;
      }
    }
    updateMolstarPill();
    notifyBlenderStudioStale();
    bumpUiRevision();
    return showCrystalOverlay;
  }

  function updateMolstarPill() {
    if (!molstarInitialized) return;
    const stats = molstar.getStats();
    const fps = stats?.fps ? `${Math.round(stats.fps)} FPS` : 'Live WebGL2';
    if (molstarShowingMd && mdSession) {
      const total = Number(mdSession.frame_count ?? 0);
      const idx = total > 0 ? Math.min(total, mdFrameIndex + 1) : 0;
      ui.setMolstarPill(`${mdSession.title || mdSession.session_id} · MD · ${fps} · Frame ${idx}/${total}`);
      return;
    }
    const rmsdStr =
      activePose?.crystal_rmsd_angstrom != null &&
      Number.isFinite(Number(activePose.crystal_rmsd_angstrom))
        ? ` · RMSD ${Number(activePose.crystal_rmsd_angstrom).toFixed(2)} Å`
        : '';
    const scoreSummary = formatPoseScoreSummary(activePose, activeDockingResult);
    const hasCrystalLigand = Number(activeReceptorPrep?.ligand_atoms || 0) > 0;
    const poseStr = resolveMolstarPosePillLabel({
      activePose,
      scoreSummary,
      rmsdStr,
      activeBatchRowFailed,
      hasCrystalLigand,
    });
    const boxStr =
      activeTab === 'docking'
        ? activeGridBox.visible
          ? ' · Grid Box ON'
          : ' · Grid Box OFF'
        : ` · ${activeInteractions.length} contacts`;
    ui.setMolstarPill(`${activeComplex} · Mol* · ${fps} · ${poseStr}${boxStr}`);
  }

  function openMolstarContextMenu({ info = null, clientX = 0, clientY = 0 } = {}) {
    const ro = normalizeResidueOverrides(activeSceneAppearance?.residueOverrides);
    const hiddenSet = new Set(ro.hidden);
    const sticksSet = new Set(ro.sticks);
    const pinnedSet = new Set(activeResidueLabelConfig?.pinnedKeys || []);

    if (info && info.source === 'receptor' && info.chain != null && Number.isFinite(Number(info.resSeq))) {
      const chain = String(info.chain).trim() || 'A';
      const resSeq = Number(info.resSeq);
      const resKey = normalizeResidueKey(`${chain}:${resSeq}`) || `${chain}:${resSeq}`;
      const label = `${chain}:${info.resName || 'RES'}${resSeq}`;
      const isSelected = activeSelectedResidues.includes(resKey);
      const actionKeys = isSelected && activeSelectedResidues.length > 1 ? [...activeSelectedResidues] : [resKey];
      const allSticks = actionKeys.every((k) => sticksSet.has(k));
      const allHidden = actionKeys.every((k) => hiddenSet.has(k));
      const allPinned = actionKeys.every((k) => pinnedSet.has(k));
      const multiSuffix = actionKeys.length > 1 ? ` (${actionKeys.length})` : '';

      const items = [
        {
          label: `Focus ${label}`,
          shortcut: 'Dbl-Click',
          onClick: () => focusResidue(chain, resSeq),
        },
        {
          label: isSelected ? `Deselect ${label}` : `Select ${label}`,
          shortcut: 'Ctrl+Click',
          checked: isSelected,
          onClick: () => {
            ui.setActiveSequenceResidue(chain, resSeq, {
              hovered: false,
              modifiers: { ctrl: true, shift: false },
              fromViewer: true,
            });
          },
        },
        { separator: true },
        {
          label: `${allSticks ? 'Hide Sticks' : 'Show Sticks'}${multiSuffix}`,
          shortcut: 'S',
          checked: allSticks,
          onClick: () =>
            ui.applyResidueOverrideAction?.({
              type: allSticks ? 'sticks-off' : 'sticks-on',
              keys: actionKeys,
            }),
        },
        {
          label: `${allPinned ? 'Unpin 3D Label' : 'Pin 3D Label'}${multiSuffix}`,
          shortcut: 'P',
          checked: allPinned,
          onClick: () => ui.togglePinResidueLabels?.(actionKeys),
        },
        {
          label: `${allHidden ? 'Show Residue' : 'Hide Residue'}${multiSuffix}`,
          shortcut: 'H',
          onClick: () =>
            ui.applyResidueOverrideAction?.({
              type: allHidden ? 'show' : 'hide',
              keys: actionKeys,
            }),
        },
        {
          label: `Isolate${multiSuffix} (+Ligand)`,
          onClick: () => ui.applyResidueOverrideAction?.({ type: 'isolate', keys: actionKeys }),
        },
      ];
      if (info.atomName && Array.isArray(info.coords)) {
        const pickedAtomPayload = {
          source: info.source,
          chain,
          resSeq,
          resName: info.resName,
          atomName: info.atomName,
          elem: info.elem,
          coords: info.coords,
          atomIndex: info.atomIndex ?? null,
        };
        items.push({ separator: true });
        items.push({
          label: `Measure Distance (2pt) from ${info.atomName}`,
          onClick: () => {
            setMeasurementMode(MeasurementKind.Distance);
            void handlePickAtomFrom3D(pickedAtomPayload);
          },
        });
        items.push({
          label: `Measure Angle (3pt) from ${info.atomName}`,
          onClick: () => {
            setMeasurementMode(MeasurementKind.Angle);
            void handlePickAtomFrom3D(pickedAtomPayload);
          },
        });
        items.push({
          label: `Measure Dihedral (4pt) from ${info.atomName}`,
          onClick: () => {
            setMeasurementMode(MeasurementKind.Dihedral);
            void handlePickAtomFrom3D(pickedAtomPayload);
          },
        });
      }
      ui.showViewerContextMenu?.({
        title: label,
        subtitle: info.atomName ? `Atom ${info.atomName}` : 'Residue',
        clientX,
        clientY,
        items,
      });
      return;
    }

    if (info && (info.source === 'ligand' || info.source === 'crystal-ligand')) {
      const chain = String(info.chain || 'A').trim() || 'A';
      const resSeq = Number.isFinite(Number(info.resSeq)) ? Number(info.resSeq) : 1;
      const ligKey = normalizeResidueKey(`${chain}:${resSeq}`) || `${chain}:${resSeq}`;
      const ligTitle = `${chain}:${info.resName || 'LIG'}${resSeq}`;
      const isSelected = activeSelectedResidues.includes(ligKey);
      const actionKeys = isSelected && activeSelectedResidues.length > 1 ? [...activeSelectedResidues] : [ligKey];
      const allHidden = actionKeys.every((k) => hiddenSet.has(k));
      const allPinned = actionKeys.every((k) => pinnedSet.has(k));
      const multiSuffix = actionKeys.length > 1 ? ` (${actionKeys.length})` : '';

      const ligItems = [
        {
          label: 'Focus Ligand',
          shortcut: 'Dbl-Click · L',
          onClick: () => focusLigand(),
        },
        {
          label: isSelected ? `Deselect ${ligTitle}` : `Select ${ligTitle}`,
          shortcut: 'Ctrl+Click',
          checked: isSelected,
          onClick: () => {
            ui.setActiveSequenceResidue(chain, resSeq, {
              hovered: false,
              modifiers: { ctrl: true, shift: false },
              fromViewer: true,
            });
          },
        },
        { separator: true },
        {
          label: `${allPinned ? 'Unpin 3D Label' : 'Pin 3D Label'}${multiSuffix}`,
          shortcut: 'P',
          checked: allPinned,
          onClick: () => ui.togglePinResidueLabels?.(actionKeys),
        },
        {
          label: `${allHidden ? 'Show Ligand' : 'Hide Ligand'}${multiSuffix}`,
          shortcut: 'H',
          onClick: () =>
            ui.applyResidueOverrideAction?.({
              type: allHidden ? 'show' : 'hide',
              keys: actionKeys,
            }),
        },
        { separator: true },
        {
          label: 'Select Pocket 5 Å',
          onClick: () => ui.triggerQuickSelect?.('pocket'),
        },
        {
          label: 'Select Contacts',
          onClick: () => ui.triggerQuickSelect?.('contacts'),
        },
        {
          label: 'Auto Pocket Slab',
          onClick: () => autoFitPocketSlab(),
        },
        {
          label: 'Full Complex View',
          shortcut: 'R',
          onClick: () => molstar.resetCamera?.(),
        },
      ];
      if (info.atomName && Array.isArray(info.coords)) {
        const pickedAtomPayload = {
          source: info.source,
          chain,
          resSeq,
          resName: info.resName,
          atomName: info.atomName,
          elem: info.elem,
          coords: info.coords,
          atomIndex: info.atomIndex ?? null,
        };
        ligItems.push({ separator: true });
        ligItems.push({
          label: `Measure Distance (2pt) from ${info.atomName}`,
          onClick: () => {
            setMeasurementMode(MeasurementKind.Distance);
            void handlePickAtomFrom3D(pickedAtomPayload);
          },
        });
        ligItems.push({
          label: `Measure Angle (3pt) from ${info.atomName}`,
          onClick: () => {
            setMeasurementMode(MeasurementKind.Angle);
            void handlePickAtomFrom3D(pickedAtomPayload);
          },
        });
        ligItems.push({
          label: `Measure Dihedral (4pt) from ${info.atomName}`,
          onClick: () => {
            setMeasurementMode(MeasurementKind.Dihedral);
            void handlePickAtomFrom3D(pickedAtomPayload);
          },
        });
      }
      ui.showViewerContextMenu?.({
        title: ligTitle,
        subtitle: info.source === 'crystal-ligand' ? 'Crystal Reference' : (info.atomName ? `Ligand · ${info.atomName}` : 'Ligand'),
        clientX,
        clientY,
        items: ligItems,
      });
      return;
    }

    if (info && info.source === 'metal' && info.chain != null && Number.isFinite(Number(info.resSeq))) {
      const chain = String(info.chain).trim() || 'A';
      const resSeq = Number(info.resSeq);
      const ionKey = normalizeResidueKey(`${chain}:${resSeq}`) || `${chain}:${resSeq}`;
      const ionTitle = `${chain}:${info.resName || 'ION'}${resSeq}`;
      const isSelected = activeSelectedResidues.includes(ionKey);
      const actionKeys = isSelected && activeSelectedResidues.length > 1 ? [...activeSelectedResidues] : [ionKey];
      const allHidden = actionKeys.every((k) => hiddenSet.has(k));
      const allPinned = actionKeys.every((k) => pinnedSet.has(k));
      const multiSuffix = actionKeys.length > 1 ? ` (${actionKeys.length})` : '';

      const ionItems = [
        {
          label: `Focus ${ionTitle}`,
          shortcut: 'Dbl-Click',
          onClick: () => (Array.isArray(info.coords) ? molstar.focusAtoms?.([info.coords]) : focusResidue(chain, resSeq)),
        },
        {
          label: isSelected ? `Deselect ${ionTitle}` : `Select ${ionTitle}`,
          shortcut: 'Ctrl+Click',
          checked: isSelected,
          onClick: () => {
            ui.setActiveSequenceResidue(chain, resSeq, {
              hovered: false,
              modifiers: { ctrl: true, shift: false },
              fromViewer: true,
            });
          },
        },
        { separator: true },
        {
          label: `${allPinned ? 'Unpin 3D Label' : 'Pin 3D Label'}${multiSuffix}`,
          shortcut: 'P',
          checked: allPinned,
          onClick: () => ui.togglePinResidueLabels?.(actionKeys),
        },
        {
          label: `${allHidden ? 'Show Ion' : 'Hide Ion'}${multiSuffix}`,
          shortcut: 'H',
          onClick: () =>
            ui.applyResidueOverrideAction?.({
              type: allHidden ? 'show' : 'hide',
              keys: actionKeys,
            }),
        },
      ];
      if (info.atomName && Array.isArray(info.coords)) {
        const pickedAtomPayload = {
          source: info.source,
          chain,
          resSeq,
          resName: info.resName,
          atomName: info.atomName,
          elem: info.elem,
          coords: info.coords,
          atomIndex: info.atomIndex ?? null,
        };
        ionItems.push({ separator: true });
        ionItems.push({
          label: `Measure Distance (2pt) from ${info.atomName}`,
          onClick: () => {
            setMeasurementMode(MeasurementKind.Distance);
            void handlePickAtomFrom3D(pickedAtomPayload);
          },
        });
        ionItems.push({
          label: `Measure Angle (3pt) from ${info.atomName}`,
          onClick: () => {
            setMeasurementMode(MeasurementKind.Angle);
            void handlePickAtomFrom3D(pickedAtomPayload);
          },
        });
        ionItems.push({
          label: `Measure Dihedral (4pt) from ${info.atomName}`,
          onClick: () => {
            setMeasurementMode(MeasurementKind.Dihedral);
            void handlePickAtomFrom3D(pickedAtomPayload);
          },
        });
      }
      ui.showViewerContextMenu?.({
        title: ionTitle,
        subtitle: info.atomName ? `Metal / Ion · ${info.atomName}` : 'Metal / Ion',
        clientX,
        clientY,
        items: ionItems,
      });
      return;
    }

    const hasSel = activeSelectedResidues.length > 0;
    const hiddenCount = ro.hidden.length;
    ui.showViewerContextMenu?.({
      title: activeComplex || '3D Viewport',
      subtitle: 'Quick Actions',
      clientX,
      clientY,
      items: [
        {
          label: 'Full Complex View',
          shortcut: 'Dbl-Click · R',
          onClick: () => molstar.resetCamera?.(),
        },
        {
          label: 'Focus Ligand',
          shortcut: 'L',
          onClick: () => focusLigand(),
        },
        {
          label: hasSel ? `Focus Selected (${activeSelectedResidues.length})` : 'Focus Selected',
          shortcut: 'F',
          disabled: !hasSel,
          onClick: () => molstar.focusResidues?.(activeSelectedResidues),
        },
        { separator: true },
        {
          label: `Show All Hidden (${hiddenCount})`,
          disabled: hiddenCount === 0,
          onClick: () => ui.applyResidueOverrideAction?.({ type: 'show-all' }),
        },
        {
          label: 'Clear Selection',
          shortcut: 'Esc',
          disabled: !hasSel,
          onClick: () => ui.triggerQuickSelect?.('clear'),
        },
      ],
    });
  }

  async function ensureMolstar() {
    if (molstarInitialized) return;
    await molstar.init(ui.molstarHost);
    molstarInitialized = true;
    molstar.setCallbacks?.({
      onHoverResidue: (info) => {
        if (!info || info.chain == null || info.resSeq == null) {
          ui.setActiveSequenceResidue(null, null, { hovered: true });
          return;
        }
        ui.setActiveSequenceResidue(info.chain, info.resSeq, { hovered: true });
      },
      onClickResidue: () => {
        // Plain single left-click is passive inspect only (never moves camera or alters selection).
        ui.hideViewerContextMenu?.();
      },
      onSelectResidue: (info) => {
        if (!info || info.chain == null || info.resSeq == null) return;
        ui.hideViewerContextMenu?.();
        ui.setActiveSequenceResidue(info.chain, info.resSeq, {
          hovered: false,
          modifiers: info.modifiers || { ctrl: true, shift: false },
          fromViewer: true,
        });
      },
      onBoxSelectResidues: ({ selectedKeys } = {}) => {
        ui.hideViewerContextMenu?.();
        if (!Array.isArray(selectedKeys)) return;
        ui.setSelectedResidues?.(selectedKeys, { emit: true, scrollSelected: true });
      },
      onClearSelection: () => {
        ui.hideViewerContextMenu?.();
        if (activeSelectedResidues.length > 0) {
          ui.triggerQuickSelect?.('clear');
        }
      },
      onDoubleClickResidue: (info) => {
        if (!info || info.chain == null || info.resSeq == null) return;
        ui.hideViewerContextMenu?.();
        activeSelectedResidue = {
          chain: String(info.chain || 'A'),
          res_seq: Number(info.resSeq),
          res_name: info.resName || null,
          atom_name: info.atomName || null,
          source: '3d_double_click',
        };
        pushAiHumanEvent('focus_residue', { ...activeSelectedResidue });
      },
      onDoubleClickLigand: () => {
        ui.hideViewerContextMenu?.();
      },
      onDoubleClickEmpty: () => {
        ui.hideViewerContextMenu?.();
      },
      onContextMenu: (ctx) => openMolstarContextMenu(ctx),
      onDismissContextMenu: () => ui.hideViewerContextMenu?.(),
      onPickAtom: (atomInfo) => handlePickAtomFrom3D(atomInfo),
      onCameraChanged: () => {
        if (ui.getSideViewVisible?.('molstar')) {
          refreshSideViewProfiles('molstar');
        }
      },
      onViewOpticsSync: (nextVo) => {
        void applyViewOptics(nextVo, { replace: true, fromEngine: 'molstar' });
      },
    });
    molstar.setMeasurementMode?.(activeMeasurementMode);
    if (activeMeasurements.length > 0) {
      molstar.setMeasurements?.(activeMeasurements);
    }
    molstar.setResidueLabels?.(activeResidueLabels, activeResidueLabelConfig);
    molstar.applySceneAppearance?.(activeSceneAppearance);
    if (activeSelectedResidues.length > 0) {
      molstar.setSelectedResidues?.(activeSelectedResidues);
    }
    if (ui.getSideViewVisible?.('molstar')) {
      refreshSideViewProfiles('molstar');
    }
    if (!molstarPillTimer) {
      molstarPillTimer = setInterval(() => {
        if (activeTab === 'docking' || activeTab === 'analyze') {
          updateMolstarPill();
        }
      }, 1000);
    }
  }

  async function ensureStudioEngine() {
    if (studioInitialized) {
      if (engine._deviceLost && !studioRecoveryInFlight) {
        await performSingleFlightStudioRecovery('studio_ready');
      }
      return;
    }
    if (studioInitPromise) return studioInitPromise;

    studioInitPromise = (async () => {
      await logStage('initializing StudioEngine...');
      if (!isWebEdition) {
        engine.setSurfaceProvider?.(async (req) => {
          if (req?.complex_id === '__md_movie__') {
            return null;
          }
          const surfaceReq =
            req?.scope === 'ligand'
              ? req
              : {
                  ...(req || {}),
                  exclude_residues: Array.isArray(req?.exclude_residues)
                    ? req.exclude_residues
                    : activeSceneAppearance.residueOverrides?.hidden || [],
                };
          const chunk = await bridge.computeMolecularSurface(surfaceReq);
          if (chunk?.metrics && surfaceReq?.scope !== 'ligand') {
            latestSurfaceMetrics = chunk.metrics;
            latestSurfaceMetricsKey = buildSurfaceMetricsKey();
            ui.setSurfaceMetrics?.(latestSurfaceMetrics);
          }
          return chunk;
        });
      }
      await engine.init({
        canvas: ui.canvas,
        labelLayer: ui.studioLabelLayer,
        useOidn: USE_OIDN,
        maxSamples: TARGET_SAMPLES,
        width: FIXED_WIDTH,
        height: FIXED_HEIGHT,
        dynamicLowRes: !HIDE_HUD && !isWeek1SelfTest,
        adaptiveBudgetTargetMs: HIDE_HUD || isWeek1SelfTest ? 40 : 18,
        preferWebGL: FORCE_WEBGL2,
        forceWebGPU: FORCE_WEBGPU,
        onCanvasReplaced: (nextCanvas) => {
          ui.canvas = nextCanvas;
        },
        onUpdate: (state) => {
          ui.updateEngineState(state);
          if (state?.surfaceMetrics && state.surfaceMetrics !== latestSurfaceMetrics) {
            latestSurfaceMetrics = state.surfaceMetrics;
            latestSurfaceMetricsKey = buildSurfaceMetricsKey();
            ui.setSurfaceMetrics?.(latestSurfaceMetrics);
          }
          if (ui.getSideViewVisible?.('studio')) {
            refreshSideViewProfiles('studio');
          }
        },
        onViewOpticsSync: (nextVo) => {
          void applyViewOptics(nextVo, { replace: true, fromEngine: 'studio' });
        },
        onLabelOffsetChange: (offsetKey, nextPair) => {
          if (!offsetKey) return;
          const nextOffsets = { ...(activeResidueLabelConfig.labelOffsets || {}) };
          if (Array.isArray(nextPair) && nextPair.length >= 2) {
            nextOffsets[offsetKey] = [Number(nextPair[0]), Number(nextPair[1])];
          } else {
            delete nextOffsets[offsetKey];
          }
          setResidueLabelConfig({ labelOffsets: nextOffsets });
        },
        onError: (err) => {
          const isDeviceLoss =
            Boolean(engine._deviceLost) || /WebGPU device lost/i.test(String(err?.message || err || ''));
          if (isDeviceLoss) {
            ui.stopStudioWindPreview?.({ restoreFrozen: false });
          }
          reportError(err, { isDeviceLoss });
        },
      });
      studioInitialized = true;
      ui.clearError();
      await logStage(
        `engine.init ok! backend=${engine.renderBackend} adapter=${engine.getDiagnostics()?.gpu?.adapterName}`
      );

      if (!FIXED_WIDTH && !FIXED_HEIGHT && ui.canvas.parentElement) {
        const ro = new ResizeObserver((entries) => {
          for (const entry of entries) {
            const { width, height } = entry.contentRect;
            if (width > 0 && height > 0) {
              engine.resize(width, height);
            }
          }
        });
        ro.observe(ui.canvas.parentElement);
      }
    })();

    try {
      await studioInitPromise;
    } catch (err) {
      studioInitPromise = null;
      throw err;
    }
  }

  async function ensureStudioReady(options = {}) {
    if (!activeComplex) return;
    let cameraSnapshot = options?.cameraSnapshot ?? null;
    if (
      !cameraSnapshot &&
      !hasSyncedCamera &&
      molstarInitialized &&
      !molstarShowingMd &&
      molstarLoadedComplexId === activeComplex
    ) {
      cameraSnapshot = molstar.getCameraSnapshot(activeLigandCentroid);
    }
    await ensureStudioEngine();
    if (!activeLoadedPayload) {
      activeLoadedPayload = await bridge.loadComplexPdb(activeComplex);
    }
    const seqMetals =
      activeSequenceReport?.selectable_atoms?.filter((a) => a.source === 'metal') || [];
    const hasCanonicalMetals =
      Array.isArray(activeLoadedPayload?.parsedComplex?.metal_atoms) &&
      activeLoadedPayload.parsedComplex.metal_atoms.length > 0;
    const metalAtoms = !hasCanonicalMetals && seqMetals.length > 0 ? seqMetals : null;
    const isEph = isEphemeralComplexId(activeComplex);
    const desiredStudioKey = isEph ? '__md_preview__' : activeComplex;
    if (studioComplexId !== desiredStudioKey || studioLoadedEntityId !== activeComplex) {
      await engine.setComplexFromPdb(desiredStudioKey, activeLoadedPayload, {
        sceneAppearance: activeSceneAppearance,
        resetCamera: !cameraSnapshot && !hasSyncedCamera,
        cameraSnapshot,
        metalAtoms,
        forceRebuild: isEph,
      });
      studioComplexId = desiredStudioKey;
      studioLoadedEntityId = activeComplex;
      studioAppliedAppearanceJson = JSON.stringify(activeSceneAppearance);
      studioLoadedPoseKey = null;
      if (cameraSnapshot) {
        hasSyncedCamera = true;
        ui.setStudioSyncStatus('Synced from Mol*', 'ok');
      }
      const c = engine.getLigandCentroid?.();
      if (Array.isArray(c) && c.length === 3) {
        activeLigandCentroid = c;
      }
    } else {
      const targetJson = JSON.stringify(activeSceneAppearance);
      if (studioAppliedAppearanceJson !== targetJson) {
        await engine.setSceneAppearance?.(activeSceneAppearance, { resetCamera: false });
        studioAppliedAppearanceJson = targetJson;
      }
    }
    const overlayOpts = getPoseOverlayOptions(activePose, activeDockingResult);
    const desiredPoseKey = activePose
      ? `${activeDockingResult?.run_id ?? 0}:${activeBatchLigandId ?? 'native'}:${activePose.pose_id}:${overlayOpts.isRedock ? 1 : 0}`
      : null;
    if (activePose && desiredPoseKey !== studioLoadedPoseKey) {
      await engine.setLigandPoseStatic(
        activePose.coords_centered,
        activePose.affinity_kcal,
        {
          runId: activeDockingResult?.run_id ?? 1,
          poseId: activePose.pose_id,
          ligandId: activeBatchLigandId,
          checksumOk: true,
          ligandTopology: activeBatchLigandTopology,
          isRedock: overlayOpts.isRedock,
          showCrystalReference: overlayOpts.showCrystalReference,
          crystalRmsd: overlayOpts.crystalRmsd,
        }
      );
      studioLoadedPoseKey = desiredPoseKey;
    } else if (!activePose && (activeBatchRowFailed || (studioLoadedPoseKey && studioLoadedPoseKey !== '__cleared_no_pose__'))) {
      const restoreCrystal = !activeBatchRowFailed && Number(activeReceptorPrep?.ligand_atoms || 0) > 0;
      await engine.clearDockedLigandPose?.({ restoreCrystal });
      studioLoadedPoseKey = activeBatchRowFailed ? '__cleared_no_pose__' : null;
    }
    syncResidueLabels();
  }

  async function applyGridBox(box, opts = {}) {
    if (!opts?.fromProjectLoad && !opts?.ephemeralPreview) {
      invalidatePendingStereoConfirm('search box changed');
    }
    const clamped = clampGridBox(box, { minSize: 12.0, maxSize: 200.0 });
    activeGridBox = {
      center: clamped.center,
      size: clamped.size,
      padding_angstrom: Number(box.padding_angstrom ?? clamped.padding_angstrom ?? 4.0),
      visible: box.visible !== undefined ? Boolean(box.visible) : activeGridBox.visible,
    };
    if (activeComplex && !isEphemeralComplexId(activeComplex) && !opts.ephemeralPreview) {
      const prevSaved = receptorGridBoxes.get(activeComplex);
      const nextMode = opts.boxMode || prevSaved?.box_mode || 'custom';
      receptorGridBoxes.set(activeComplex, {
        center: [...activeGridBox.center],
        size: [...activeGridBox.size],
        padding_angstrom: activeGridBox.padding_angstrom,
        box_mode: nextMode,
      });
      ui.setMultiProteinTargetBoxes?.(receptorGridBoxes, {
        updatedComplexId: opts.syncMode ? activeComplex : null,
      });
      if (!opts.skipBackendSync && typeof bridge.setGridBox === 'function') {
        void bridge
          .setGridBox(activeComplex, {
            center: [...activeGridBox.center],
            size: [...activeGridBox.size],
            padding_angstrom: activeGridBox.padding_angstrom,
          })
          .catch(() => {});
      }
    }
    ui.setGridBox(activeGridBox);
    if (molstarInitialized) {
      await molstar.setGridBox({
        center: activeGridBox.center,
        size: activeGridBox.size,
        visible: activeTab === 'docking' && activeGridBox.visible,
      });
      updateMolstarPill();
    }
    return activeGridBox;
  }

  async function runAutoBox(padding = 4.0) {
    if (!activeComplex) {
      reportError(new Error('Please open a receptor structure (.pdb / .cif) first.'));
      return null;
    }
    try {
      ui.clearError();
      const box = await bridge.autoGridBox(activeComplex, padding);
      return await applyGridBox({ ...box, visible: true }, { boxMode: 'auto', syncMode: true });
    } catch (err) {
      reportError(err);
      throw err;
    }
  }

  async function runBlindBox(padding = 4.0) {
    if (!activeComplex) {
      reportError(new Error('Please open a receptor structure (.pdb / .cif) first.'));
      return null;
    }
    try {
      ui.clearError();
      const box = await bridge.wholeReceptorGridBox(activeComplex, padding);
      return await applyGridBox({ ...box, visible: true }, { boxMode: 'blind', syncMode: true });
    } catch (err) {
      reportError(err);
      throw err;
    }
  }

  async function refreshInteractions(centeredCoords = null, ligandId = activeBatchLigandId) {
    if (!activeComplex) return [];
    const rev = interactionsGuard.next();
    const rows = await bridge.analyzeInteractions(activeComplex, centeredCoords, ligandId);
    if (!interactionsGuard.isCurrent(rev)) return activeInteractions;
    activeInteractions = Array.isArray(rows) ? rows : [];
    ui.setInteractions(activeInteractions);
    updateMolstarPill();
    return activeInteractions;
  }

  async function refreshSequence(centeredCoords = null, ligandId = activeBatchLigandId) {
    if (typeof bridge.getComplexSequence !== 'function') {
      return null;
    }
    const rev = sequenceGuard.next();
    const report = await bridge.getComplexSequence(activeComplex, {
      ligandId,
      centeredCoords,
    });
    if (!sequenceGuard.isCurrent(rev)) return activeSequenceReport;
    activeSequenceReport = report || null;
    ui.setSequenceReport(activeSequenceReport);
    syncResidueLabels();
    return activeSequenceReport;
  }

  async function selectAnalyzeLigandTarget(target) {
    const isRedock = isRedockingPose(activePose, activeDockingResult);
    const nextTarget = target === 'crystal' && isRedock ? 'crystal' : 'pose';
    activeAnalyzeLigandTarget = nextTarget;
    ui.setAnalyzeLigandTarget?.(nextTarget);
    invalidateWorkContext('pose');
    const targetCoords =
      nextTarget === 'crystal' ? null : (activePose?.coords_centered ?? null);
    const targetLigId = nextTarget === 'crystal' ? null : activeBatchLigandId;
    await Promise.all([
      refreshInteractions(targetCoords, targetLigId),
      refreshSequence(targetCoords, targetLigId).catch(() => null),
      refreshDiagram2d(targetCoords, targetLigId).catch(() => null),
    ]);
    syncResidueLabels();
    updateMolstarPill();
    bumpUiRevision();
    return nextTarget;
  }

  async function refreshDiagram2d(centeredCoords = null, ligandId = activeBatchLigandId) {
    if (typeof bridge.getInteractionDiagram2d !== 'function') {
      return null;
    }
    const rev = diagram2dGuard.next();
    const report = await bridge.getInteractionDiagram2d(activeComplex, {
      ligandId,
      centeredCoords,
    });
    if (!diagram2dGuard.isCurrent(rev)) return activeDiagram2dReport;
    activeDiagram2dReport = report || null;
    ui.setDiagram2dReport(activeDiagram2dReport);
    return activeDiagram2dReport;
  }

  function syncResidueLabels() {
    activeResidueLabels = resolveResidueLabels(
      activeSequenceReport,
      activeInteractions,
      {
        ...activeResidueLabelConfig,
        hiddenResidues: activeSceneAppearance?.residueOverrides?.hidden || [],
      },
      {
        hiddenResidues: activeSceneAppearance?.residueOverrides?.hidden || [],
        extraEntities: molstarInitialized ? (molstar.getSelectableEntities?.() || []) : [],
      }
    );
    ui.setResidueLabelCount(activeResidueLabels.length, activeResidueLabelConfig);
    if (molstarInitialized) {
      molstar.setResidueLabels?.(activeResidueLabels, activeResidueLabelConfig);
    }
    if (studioInitialized) {
      const effStudioLbl = resolveEffectiveStudioAppearance(activeSceneAppearance, { forEngine: false });
      const showStudioLbl = Boolean(effStudioLbl.includeLabels);
      const studioRes =
        activeResidueLabelConfig.showInStudio && showStudioLbl
          ? activeResidueLabels
          : [];
      const studioMeas = showStudioLbl ? activeMeasurements : [];
      engine.setOverlayLabels?.({
        residueLabels: studioRes,
        measurements: studioMeas,
        labelOffsets: activeResidueLabelConfig.labelOffsets || {},
        style: activeResidueLabelConfig.style,
        fontSize: activeResidueLabelConfig.fontSize,
        color: activeResidueLabelConfig.color,
        visible: showStudioLbl,
      });
    }
    return activeResidueLabels;
  }

  function setResidueLabelConfig(cfg = {}) {
    activeResidueLabelConfig = normalizeResidueLabelConfig({
      ...activeResidueLabelConfig,
      ...(cfg && typeof cfg === 'object' ? cfg : {}),
    });
    ui.setResidueLabelConfig(activeResidueLabelConfig);
    return syncResidueLabels();
  }

  function setMeasurementMode(mode = 'off') {
    const normalized = ['off', 'distance', 'angle', 'dihedral'].includes(mode) ? mode : 'off';
    activeMeasurementMode = normalized;
    pendingMeasureAtoms = [];
    ui.setMeasurementMode(normalized);
    ui.setPendingMeasurementAtoms([]);
    if (molstarInitialized) {
      molstar.setMeasurementMode?.(normalized);
      void molstar.setPendingMeasurementAtoms?.([]);
    }
    return activeMeasurementMode;
  }

  async function measureGeometry(req = {}) {
    try {
      ui.clearError();
      if (typeof bridge.measureGeometry !== 'function') {
        throw new Error('bridge.measureGeometry is unavailable');
      }
      const kind = String(
        req.kind ||
          (activeMeasurementMode === MeasurementKind.Dihedral
            ? MeasurementKind.Dihedral
            : activeMeasurementMode === MeasurementKind.Angle
              ? MeasurementKind.Angle
              : MeasurementKind.Distance)
      ).toLowerCase();
      let resolvedAtoms = Array.isArray(req.atoms) ? req.atoms : null;
      if ((!resolvedAtoms || resolvedAtoms.length === 0) && Array.isArray(req.atomKeys)) {
        const lookup = new Map(
          (activeSequenceReport?.selectable_atoms || []).map((a) => [a.atom_key, a])
        );
        resolvedAtoms = req.atomKeys
          .map((k) => lookup.get(k))
          .filter(Boolean)
          .map((a) => ({
            source: a.source,
            chain: a.chain,
            res_seq: a.res_seq,
            atom_name: a.atom_name,
            res_name: a.res_name,
            coords_override: a.coords,
          }));
      }
      const result = await bridge.measureGeometry({
        complex_id: req.complex_id ?? activeComplex,
        kind,
        atoms: resolvedAtoms || [],
        ligand_id: req.ligand_id ?? activeBatchLigandId,
        centered_ligand_coords:
          req.centered_ligand_coords ??
          (activePose?.coords_centered ? Array.from(activePose.coords_centered) : null),
      });
      const alreadyExists =
        Boolean(req.dedupe) &&
        activeMeasurements.some((m) => m.measurement_id === result.measurement_id);
      activeMeasurements = alreadyExists
        ? activeMeasurements.map((m) => (m.measurement_id === result.measurement_id ? result : m))
        : [...activeMeasurements, result];
      ui.setMeasurements(activeMeasurements);
      if (molstarInitialized) {
        molstar.setMeasurements?.(activeMeasurements);
      }
      syncResidueLabels();
      return result;
    } catch (err) {
      reportError(err);
      throw err;
    }
  }

  async function measureInteractionContact(row) {
    if (!row || typeof row !== 'object') return null;
    const isMetal = String(row.kind || '').toLowerCase().includes('metal');
    const chain = String(row.chain || 'A').trim() || 'A';
    const resSeq = Number(row.res_seq);
    const resName = String(row.res_name || '').trim();
    const protAtomName = String(row.protein_atom || '').trim();
    const ligAtomName = String(row.ligand_atom || '').trim();

    const selectable = Array.isArray(activeSequenceReport?.selectable_atoms)
      ? activeSequenceReport.selectable_atoms
      : [];
    const matchedProt = selectable.find(
      (a) =>
        String(a.chain || '').trim() === chain &&
        Number(a.res_seq) === resSeq &&
        String(a.atom_name || '').trim().toUpperCase() === protAtomName.toUpperCase()
    );
    const matchedLig = selectable.find(
      (a) =>
        String(a.source || '').toLowerCase() === 'ligand' &&
        String(a.atom_name || '').trim().toUpperCase() === ligAtomName.toUpperCase()
    );

    const diagramContact = (activeDiagram2dReport?.contacts || []).find(
      (c) =>
        String(c.chain || '').trim() === chain &&
        Number(c.res_seq) === resSeq &&
        String(c.protein_atom || '').trim().toUpperCase() === protAtomName.toUpperCase() &&
        String(c.ligand_atom || '').trim().toUpperCase() === ligAtomName.toUpperCase()
    );

    const protCoords =
      matchedProt?.coords ||
      (Array.isArray(diagramContact?.protein_coords_3d) ? diagramContact.protein_coords_3d : null);
    const ligCoords =
      matchedLig?.coords ||
      (Array.isArray(diagramContact?.ligand_coords_3d) ? diagramContact.ligand_coords_3d : null);

    const atoms = [
      {
        source: matchedProt?.source || (isMetal ? 'metal' : 'receptor'),
        chain,
        res_seq: resSeq,
        res_name: resName || matchedProt?.res_name || null,
        atom_name: protAtomName,
        coords_override: protCoords,
      },
      {
        source: 'ligand',
        chain: matchedLig?.chain || 'L',
        res_seq: matchedLig?.res_seq ?? 1,
        res_name: matchedLig?.res_name || null,
        atom_name: ligAtomName,
        coords_override: ligCoords,
      },
    ];

    const res = await measureGeometry({
      kind: MeasurementKind.Distance,
      atoms,
      dedupe: true,
    });
    if (res?.atoms?.length && molstarInitialized) {
      molstar.focusAtoms?.(res.atoms.map((a) => a.coords));
    }
    return res;
  }

  async function handlePickAtomFrom3D(atomInfo) {
    if (activeMeasurementMode === 'off' || !atomInfo) return null;
    const selector = {
      source: atomInfo.source || 'receptor',
      chain: atomInfo.chain ?? 'A',
      res_seq: Number(atomInfo.res_seq ?? atomInfo.resSeq ?? 0),
      atom_name: atomInfo.atom_name ?? atomInfo.atomName ?? '',
      res_name: atomInfo.res_name ?? atomInfo.resName ?? null,
      atom_index: atomInfo.atom_index ?? atomInfo.atomIndex ?? null,
      coords_override: Array.isArray(atomInfo.coords_override)
        ? atomInfo.coords_override
        : Array.isArray(atomInfo.coords)
          ? atomInfo.coords
          : null,
      label: atomInfo.label ?? null,
    };
    pendingMeasureAtoms = [...pendingMeasureAtoms, selector];
    ui.setPendingMeasurementAtoms(pendingMeasureAtoms);
    if (molstarInitialized) {
      void molstar.setPendingMeasurementAtoms?.(pendingMeasureAtoms);
    }

    const needed =
      activeMeasurementMode === MeasurementKind.Dihedral
        ? 4
        : activeMeasurementMode === MeasurementKind.Angle
          ? 3
          : 2;
    if (pendingMeasureAtoms.length < needed) {
      return null;
    }
    const picked = pendingMeasureAtoms.slice(0, needed);
    pendingMeasureAtoms = [];
    ui.setPendingMeasurementAtoms([]);
    if (molstarInitialized) {
      void molstar.setPendingMeasurementAtoms?.([]);
    }
    return await measureGeometry({
      kind: activeMeasurementMode,
      atoms: picked,
    });
  }

  function removeMeasurement(measurementId) {
    activeMeasurements = activeMeasurements.filter((m) => m.measurement_id !== measurementId);
    ui.setMeasurements(activeMeasurements);
    if (molstarInitialized) {
      molstar.setMeasurements?.(activeMeasurements);
    }
    syncResidueLabels();
    return activeMeasurements;
  }

  function clearMeasurements() {
    activeMeasurements = [];
    pendingMeasureAtoms = [];
    ui.setPendingMeasurementAtoms([]);
    ui.setMeasurements([]);
    if (molstarInitialized) {
      molstar.setMeasurements?.([]);
      void molstar.setPendingMeasurementAtoms?.([]);
    }
    syncResidueLabels();
    return [];
  }

  function superposeRequestKey(req) {
    if (!req || typeof req !== 'object') return '';
    const refId = String(req.reference_id || '').trim().toUpperCase();
    const mobId = String(req.mobile_id || '').trim().toUpperCase();
    const refCh = String(req.reference_chain || '').trim().toUpperCase();
    const mobCh = String(req.mobile_chain || '').trim().toUpperCase();
    const mode = String(req.mode || 'ca_sequence').trim().toLowerCase();
    const prune = Boolean(req.iterative_prune ?? true) ? '1' : '0';
    const cut = Number.isFinite(Number(req.prune_cutoff_angstrom))
      ? Number(req.prune_cutoff_angstrom).toFixed(2)
      : '2.00';
    return `${refId}|${mobId}|${refCh}|${mobCh}|${mode}|${prune}|${cut}`;
  }

  async function runSuperpose(opts = {}) {
    const ctx = snapshotWorkContext();
    const rev = superposeGuard.next();
    try {
      ui.clearError();
      if (typeof bridge.superposeComplexes !== 'function') {
        throw new Error('bridge.superposeComplexes is unavailable');
      }
      const mode = opts.mode || 'ca_sequence';
      const req = {
        reference_id: opts.reference_id ?? activeComplex,
        mobile_id: opts.mobile_id ?? activeComplex,
        reference_chain: opts.reference_chain ?? null,
        mobile_chain: opts.mobile_chain ?? null,
        mode,
        iterative_prune: opts.iterative_prune ?? true,
        prune_cutoff_angstrom: opts.prune_cutoff_angstrom ?? 2.0,
        reference_ligand_id:
          opts.reference_ligand_id !== undefined
            ? opts.reference_ligand_id
            : mode === 'pocket_5a'
              ? activeBatchLigandId
              : null,
        reference_centered_ligand_coords:
          opts.reference_centered_ligand_coords !== undefined
            ? opts.reference_centered_ligand_coords
            : mode === 'pocket_5a' && activePose?.coords_centered
              ? Array.from(activePose.coords_centered)
              : null,
      };
      const reqKey = superposeRequestKey(req);
      // KS-32: immediately invalidate any previous alignment result, 3D overlay, and PDB export before starting.
      const hadPrevSuperpose = Boolean(activeSuperposeResult);
      activeSuperposeResult = null;
      activeSuperposeInputKey = null;
      ui.clearSuperposeResult?.({
        statusMessage: `Aligning ${req.mobile_id} onto ${req.reference_id}...`,
      });
      if (molstarInitialized && hadPrevSuperpose) {
        await molstar.clearSuperposeOverlay?.();
      }
      if (!superposeGuard.isCurrent(rev) || !isWorkContextCurrent(ctx, 'complex')) {
        return null;
      }
      ui.setSuperposeBusy?.(true, `Aligning ${req.mobile_id} onto ${req.reference_id}...`);
      const res = await bridge.superposeComplexes(req);
      if (!superposeGuard.isCurrent(rev) || !isWorkContextCurrent(ctx, 'complex')) {
        return null;
      }
      activeSuperposeResult = res;
      activeSuperposeInputKey = reqKey;
      if (molstarInitialized && res?.aligned_pdb_text) {
        await molstar.setSuperposeOverlay?.(res.aligned_pdb_text, {
          ...activeSuperposeStyle,
          showLigand: true,
          label: `Aligned ${res.mobile_id}`,
        });
      }
      if (!superposeGuard.isCurrent(rev) || !isWorkContextCurrent(ctx, 'complex')) {
        return null;
      }
      ui.setSuperposeResult?.(res);
      return res;
    } catch (err) {
      if (superposeGuard.isCurrent(rev) && isWorkContextCurrent(ctx, 'complex')) {
        activeSuperposeResult = null;
        activeSuperposeInputKey = null;
        if (molstarInitialized) {
          await molstar.clearSuperposeOverlay?.().catch(() => {});
        }
        ui.clearSuperposeResult?.({
          statusMessage: formatError(err),
          badgeText: 'Error',
          badgeCls: 'err',
        });
        reportError(err);
      }
      throw err;
    }
  }

  async function clearSuperpose(opts = {}) {
    superposeGuard.next();
    activeSuperposeResult = null;
    activeSuperposeInputKey = null;
    ui.clearSuperposeResult?.(opts);
    if (molstarInitialized) {
      await molstar.clearSuperposeOverlay?.();
    }
    return true;
  }

  async function applySuperposeOverlayStyle(style = {}) {
    activeSuperposeStyle = { ...activeSuperposeStyle, ...style };
    if (molstarInitialized && activeSuperposeResult) {
      await molstar.setSuperposeOverlayStyle?.(activeSuperposeStyle);
    }
    return { ...activeSuperposeStyle };
  }

  function exportAlignedPdb() {
    if (!activeSuperposeResult?.aligned_pdb_text) return false;
    if (activeSuperposeInputKey && typeof ui.getSuperposeRequest === 'function') {
      const currentKey = superposeRequestKey(ui.getSuperposeRequest());
      if (currentKey && currentKey !== activeSuperposeInputKey) {
        return false;
      }
    }
    const filename = `${activeSuperposeResult.mobile_id}_aligned_to_${activeSuperposeResult.reference_id}.pdb`;
    void downloadBinaryFile(
      filename,
      'chemical/x-pdb;charset=utf-8',
      new TextEncoder().encode(activeSuperposeResult.aligned_pdb_text),
      { filterName: 'PDB Structure', extensions: ['pdb'] }
    ).catch(reportError);
    return true;
  }

  function focusSuperposePair(pair) {
    if (!pair) return false;
    return focusResidue(pair.ref_chain, pair.ref_res_seq);
  }

  async function runPointMutationHandler(spec, { register = false, includePdb = true } = {}) {
    ui.clearError();
    const target = resolveActiveAnalyzeLigandRequest();
    if (target.requires_target_selection) {
      throw new Error(target.block_reason || 'Select a valid pose or Crystal ligand before running Mutation Lab.');
    }
    const useCofactor = !target.has_valid_ligand && Boolean(activeMutationCofactorTarget);
    if (!target.has_valid_ligand && !useCofactor) {
      throw new Error(
        `Complex "${activeComplex || 'receptor'}" contains no active ligand atoms for Mutation Lab ΔΔG scoring.`
      );
    }
    const ctx = snapshotWorkContext();
    const rev = mutationGuard.next();
    const req = {
      complex_id: activeComplex,
      mutation: spec,
      ligand_id: useCofactor ? activeMutationCofactorTarget.selector : target.ligand_id,
      centered_ligand_coords: useCofactor ? null : target.centered_ligand_coords,
      ligand_target_mode: useCofactor ? LIGAND_TARGET_MODES.COFACTOR : target.ligand_target_mode,
      register_mutant_complex: Boolean(register),
      include_pdb: Boolean(includePdb),
    };
    const report = await bridge.mutateResidue(req);
    if (!mutationGuard.isCurrent(rev) || !isWorkContextCurrent(ctx, 'ligand')) {
      return null;
    }
    if (molstarInitialized) {
      await molstar.setMutationOverlay?.(report);
      focusResidue(report.chain, report.res_seq);
    }
    return report;
  }

  async function runAlanineScanHandler(opts = {}) {
    ui.clearError();
    const target = resolveActiveAnalyzeLigandRequest();
    if (target.requires_target_selection) {
      throw new Error(target.block_reason || 'Select a valid pose or Crystal ligand before running Alanine Scan.');
    }
    const useCofactor = !target.has_valid_ligand && Boolean(activeMutationCofactorTarget);
    if (!target.has_valid_ligand && !useCofactor) {
      throw new Error(
        `Complex "${activeComplex || 'receptor'}" contains no active ligand atoms for Alanine Scan.`
      );
    }
    const ctx = snapshotWorkContext();
    const rev = mutationGuard.next();
    const report = await bridge.runAlanineScan({
      complex_id: activeComplex,
      ligand_id: useCofactor ? activeMutationCofactorTarget.selector : target.ligand_id,
      centered_ligand_coords: useCofactor ? null : target.centered_ligand_coords,
      ligand_target_mode: useCofactor ? LIGAND_TARGET_MODES.COFACTOR : target.ligand_target_mode,
      pocket_radius_angstrom: Number(opts.pocket_radius_angstrom ?? 5.0),
      target_res_name: String(opts.target_res_name || 'ALA'),
    });
    if (!mutationGuard.isCurrent(rev) || !isWorkContextCurrent(ctx, 'ligand')) {
      return null;
    }
    return report;
  }

  async function loadRegisteredMutantHandler(report) {
    if (!report) return;
    try {
      ui.clearError();
      let targetId = report.registered_complex_id;
      if (!targetId) {
        const regReport = await runPointMutationHandler(
          {
            chain: report.chain,
            res_seq: report.res_seq,
            ins_code: '',
            target_res_name: report.mut_res_name,
          },
          { register: true, includePdb: false },
        );
        targetId = regReport?.registered_complex_id;
      }
      if (!targetId) return;
      const complexes = await bridge.listComplexes().catch(() => []);
      if (Array.isArray(complexes) && complexes.length > 0) {
        complexInventory = complexes.map((c) => ({
          ...c,
          title: COMPLEX_CONFIGS[c.id]?.title || c.title || c.id,
        }));
      }
      ui.setComplexOptions(complexInventory, targetId);
      if (molstarInitialized) await molstar.clearMutationOverlay?.();
      await selectComplex(targetId);
    } catch (err) {
      reportError(err);
    }
  }

  function saveMutantPdbHandler(report) {
    if (!report?.mutant_pdb_text) return false;
    const slug = String(report.short_label || 'mutant').replace(/[^A-Za-z0-9_-]+/g, '_');
    const filename = `${report.complex_id || activeComplex}_${slug}.pdb`;
    void downloadBinaryFile(
      filename,
      'chemical/x-pdb;charset=utf-8',
      new TextEncoder().encode(report.mutant_pdb_text),
      { filterName: 'PDB Structure', extensions: ['pdb'] }
    ).catch(reportError);
    return true;
  }

  async function discoverPocketsHandler() {
    ui.clearError();
    const ctx = snapshotWorkContext();
    const rev = pocketGuard.next();
    const target = resolveActiveAnalyzeLigandRequest();
    const report = await bridge.discoverPockets({
      complex_id: activeComplex,
      grid_spacing_angstrom: 1.0,
      min_volume_angstrom3: 45.0,
      max_pockets: 10,
      ligand_id: target.ligand_id,
      centered_ligand_coords: target.centered_ligand_coords,
      ligand_target_mode: target.ligand_target_mode,
    });
    if (!pocketGuard.isCurrent(rev) || !isWorkContextCurrent(ctx, 'complex')) {
      return null;
    }
    const ctxTag = { ...ctx, analysisRev: rev };
    const taggedReport = {
      ...report,
      _context: ctxTag,
      pockets: (report.pockets || []).map((p) => ({ ...p, _context: ctxTag })),
    };
    if (molstarInitialized) {
      await molstar.setPocketOverlay?.(taggedReport.pockets);
    }
    return taggedReport;
  }

  function validatePocketContext(pocket, actionLabel = 'apply pocket') {
    const curComplex = activeComplex ? String(activeComplex).toUpperCase() : '';
    const ctx = pocket?._context || null;
    if (ctx) {
      if (!isWorkContextCurrent(ctx, 'complex')) {
        const src = ctx.complexId || 'previous receptor';
        return {
          ok: false,
          reason: `Cannot ${actionLabel}: pocket belongs to "${src}" (stale context), while active target is "${curComplex || 'none'}". Re-scan pockets on ${curComplex || 'the active receptor'} first.`,
        };
      }
      return { ok: true };
    }
    const explicitCid = pocket?.complex_id ? String(pocket.complex_id).toUpperCase() : '';
    if (explicitCid && explicitCid !== curComplex) {
      return {
        ok: false,
        reason: `Cannot ${actionLabel}: pocket belongs to "${explicitCid}", while active target is "${curComplex || 'none'}".`,
      };
    }
    if (!explicitCid && !ctx) {
      return {
        ok: false,
        reason: `Cannot ${actionLabel}: pocket payload is missing receptor context metadata for "${curComplex || 'active target'}". Re-scan pockets first.`,
      };
    }
    return { ok: true };
  }

  function focusPocketHandler(pocket) {
    if (!pocket || !molstarInitialized) return false;
    const check = validatePocketContext(pocket, 'focus 3D pocket');
    if (!check.ok) {
      reportError(new Error(check.reason));
      return false;
    }
    void molstar.setPocketOverlay?.([pocket]);
    if (Array.isArray(pocket.center)) {
      molstar.focusAtoms?.([pocket.center]);
    }
    return true;
  }

  function sendPocketToGridBoxHandler(pocket) {
    if (!pocket || !Array.isArray(pocket.center)) return false;
    const check = validatePocketContext(pocket, 'transfer pocket to Docking GridBox');
    if (!check.ok) {
      reportError(new Error(check.reason));
      return false;
    }
    const size = Array.isArray(pocket.grid_box_size) ? pocket.grid_box_size : [20, 20, 20];
    void applyGridBox(
      {
        center: [...pocket.center],
        size: [...size],
        padding_angstrom: 4.0,
        visible: true,
      },
      { boxMode: 'custom', syncMode: true }
    );
    void switchTab('docking');
    return true;
  }

  async function analyzeMedchemHandler() {
    ui.clearError();
    const target = resolveActiveAnalyzeLigandRequest();
    if (target.requires_target_selection) {
      throw new Error(target.block_reason || 'Select a valid pose or Crystal ligand before running MedChem profiling.');
    }
    const ctx = snapshotWorkContext();
    const rev = medchemGuard.next();
    const report = await bridge.analyzeMedchem({
      complex_id: activeComplex,
      ligand_id: target.ligand_id,
      centered_ligand_coords: target.centered_ligand_coords,
      ligand_target_mode: target.ligand_target_mode,
    });
    if (!medchemGuard.isCurrent(rev) || !isWorkContextCurrent(ctx, 'pose')) {
      return null;
    }
    return report;
  }

  async function mutateRgroupHandler(opts = {}) {
    ui.clearError();
    const target = resolveActiveAnalyzeLigandRequest();
    if (target.requires_target_selection) {
      throw new Error(target.block_reason || 'Select a valid pose or Crystal ligand before running R-Group design.');
    }
    const ctx = snapshotWorkContext();
    const rev = medchemGuard.next();
    const design = await bridge.mutateLigandRgroup({
      complex_id: activeComplex,
      ligand_id: target.ligand_id,
      centered_ligand_coords: target.centered_ligand_coords,
      ligand_target_mode: target.ligand_target_mode,
      anchor_atom_index: Number(opts.anchor_atom_index ?? 0),
      substituent_id: String(opts.substituent_id || 'ALL'),
      register_in_library: Boolean(opts.register_in_library),
    });
    if (!medchemGuard.isCurrent(rev) || !isWorkContextCurrent(ctx, 'pose')) {
      return null;
    }
    return design;
  }

  async function saveAnalogSdfHandler(analog, design) {
    try {
      let sdf = analog?.analog_sdf_text;
      if (!sdf && design) {
        const res = await mutateRgroupHandler({
          anchor_atom_index: design.anchor_atom_index,
          substituent_id: analog.substituent_id,
          register_in_library: false,
        });
        sdf = res?.analogs?.[0]?.analog_sdf_text;
      }
      if (!sdf) return;
      const fname = `${String(analog.analog_name || 'analog').replace(/[^A-Za-z0-9_-]+/g, '_')}.sdf`;
      await downloadBinaryFile(
        fname,
        'chemical/x-mdl-sdfile;charset=utf-8',
        new TextEncoder().encode(sdf),
        { filterName: 'SDF Molecule', extensions: ['sdf'] }
      );
    } catch (err) {
      reportError(err);
    }
  }

  async function registerAnalogLibraryHandler(analog, design) {
    try {
      const res = await mutateRgroupHandler({
        anchor_atom_index: design.anchor_atom_index,
        substituent_id: analog.substituent_id,
        register_in_library: true,
      });
      await refreshLigandLibrary().catch(() => []);
      return Boolean(res?.analogs?.[0]?.registered_ligand_id);
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function extractPharmacophoreHandler({ fromMd = false } = {}) {
    ui.clearError();
    const ctx = snapshotWorkContext();
    const rev = pharmacophoreGuard.next();
    if (fromMd) {
      if (!mdSession?.session_id) {
        throw new Error('Load and analyze an MD trajectory in Tab 4 before extracting an MD dynamic pharmacophore.');
      }
      const model = await bridge.extractPharmacophore({
        md_session_id: mdSession.session_id,
        min_occupancy_pct: 45.0,
      });
      if (!pharmacophoreGuard.isCurrent(rev) || ctx.mdSessionId !== (mdSession?.session_id || null)) {
        return null;
      }
      return model;
    }
    const target = resolveActiveAnalyzeLigandRequest();
    if (target.requires_target_selection) {
      throw new Error(target.block_reason || 'Select a valid pose or Crystal ligand before extracting a 3D pharmacophore.');
    }
    const model = await bridge.extractPharmacophore({
      complex_id: activeComplex,
      ligand_id: target.ligand_id,
      centered_ligand_coords: target.centered_ligand_coords,
      ligand_target_mode: target.ligand_target_mode,
    });
    if (!pharmacophoreGuard.isCurrent(rev) || !isWorkContextCurrent(ctx, 'pose')) {
      return null;
    }
    return model;
  }

  function collectCandidatePosesForAudit() {
    if (activeBatchRowFailed) return [];
    const poses = Array.isArray(activeDockingResult?.poses) ? activeDockingResult.poses : [];
    return poses
      .slice(0, 10)
      .filter((p) => Array.isArray(p?.coords_centered) || ArrayBuffer.isView(p?.coords_centered))
      .map((p, idx) => ({
        pose_rank: Number(p.rank ?? idx + 1),
        label: `Pose #${Number(p.rank ?? idx + 1)}${Number.isFinite(Number(p.score_kcal_mol ?? p.native_score_kcal_mol)) ? ` (${Number(p.score_kcal_mol ?? p.native_score_kcal_mol).toFixed(1)})` : ''}`,
        score_kcal_mol: Number.isFinite(Number(p.score_kcal_mol ?? p.native_score_kcal_mol))
          ? Number(p.score_kcal_mol ?? p.native_score_kcal_mol)
          : null,
        centered_coords: Array.from(p.coords_centered),
      }));
  }

  function resolveActiveCrystalLigandResName() {
    if (activeDockingResult?.crystal_ligand_res) {
      const s = String(activeDockingResult.crystal_ligand_res).trim();
      if (s) return s;
    }
    const curId = activeComplex ? String(activeComplex).toUpperCase() : '';
    const meta =
      complexInventory.find((c) => String(c.id || '').toUpperCase() === curId) ||
      COMPLEX_CONFIGS[activeComplex] ||
      COMPLEX_CONFIGS[curId] ||
      {};
    const fromMeta = String(meta.ligand_res || meta.ligandRes || '').trim();
    if (fromMeta) return fromMeta;
    const fromPayload = String(
      activeLoadedPayload?.parsedComplex?.summary?.ligand_res_name ||
        activeLoadedPayload?.summary?.ligand_res_name ||
        activeLoadedPayload?.parsedComplex?.ligand_res ||
        ''
    ).trim();
    if (fromPayload) return fromPayload;
    if (Number(activeReceptorPrep?.ligand_atoms || 0) > 0) return 'Ligand';
    return null;
  }

  function resolveActiveAnalyzeLigandRequest() {
    const isRedock = Boolean(activePose && isRedockingPose(activePose, activeDockingResult));
    const crystalLigRes = resolveActiveCrystalLigandResName();
    return resolveAnalyzeLigandTargetState({
      activePose,
      activeBatchRowFailed,
      activeBatchLigandId,
      activeAnalyzeLigandTarget,
      isRedock,
      crystalLigandResName: crystalLigRes,
      mdActiveViewMode,
    });
  }

  async function selectCrystalLigandForAnalyze() {
    const crystalLigRes = resolveActiveCrystalLigandResName();
    if (!crystalLigRes) return false;
    activeBatchRowFailed = null;
    activeBatchLigandId = null;
    activeBatchLigandTopology = null;
    activePose = null;
    activeDockingResult = null;
    activePoseComparisonReport = null;
    ui.setPoseComparisonReport?.(null);
    ui.setSelectedBatchLigandId?.(null);
    ui.setDockingResult?.(null, null);
    invalidateWorkContext('ligand');
    syncAnalyzeLigandTargetGuard();
    if (molstarInitialized) {
      await molstar.applyPoseCoords(null);
    }
    if (studioInitialized) {
      await engine.clearDockedLigandPose?.({ restoreCrystal: true });
      studioLoadedPoseKey = null;
    }
    await Promise.all([
      refreshInteractions(null, null),
      refreshSequence(null, null).catch(() => null),
      refreshDiagram2d(null, null).catch(() => null),
    ]);
    syncResidueLabels();
    updateMolstarPill();
    bumpUiRevision();
    return true;
  }

  function resolveActiveOrganicCofactors() {
    const groups = Array.isArray(activeReceptorPrep?.het_groups) ? activeReceptorPrep.het_groups : [];
    const seen = new Set();
    const out = [];
    for (const g of groups) {
      if (String(g?.role || '').toLowerCase() !== 'cofactor') continue;
      const resName = String(g.res_name || '').trim().toUpperCase();
      const chain = String(g.chain || 'A').trim();
      const resSeq = Number(g.res_seq);
      const ins = String(g.ins_code || '').trim();
      if (!resName || !Number.isFinite(resSeq)) continue;
      const selector = `${resName} ${chain}:${resSeq}${ins}`;
      if (seen.has(selector)) continue;
      seen.add(selector);
      out.push({ selector, label: selector, resName, chain, resSeq });
    }
    return out;
  }

  function syncAnalyzeLigandTargetGuard() {
    const target = resolveActiveAnalyzeLigandRequest();
    const crystalLigRes = resolveActiveCrystalLigandResName();
    if (target.requires_target_selection) {
      activeMutationCofactorTarget = null;
      ui.setAnalysisLigandTargetGuard?.({
        blocked: true,
        badge: 'No Pose',
        reason: target.block_reason,
        canSelectCrystal: Boolean(crystalLigRes),
        crystalLabel: crystalLigRes ? `Crystal ${crystalLigRes}` : 'Crystal Ligand',
        onSelectCrystal: () => {
          void selectCrystalLigandForAnalyze();
        },
      });
      return;
    }
    ui.setAnalysisLigandTargetGuard?.(null);
    if (!target.has_valid_ligand) {
      const cofactors = resolveActiveOrganicCofactors();
      if (activeMutationCofactorTarget) {
        const stillValid = cofactors.some((c) => c.selector === activeMutationCofactorTarget.selector);
        if (!stillValid) activeMutationCofactorTarget = null;
      }
      if (activeMutationCofactorTarget) {
        ui.setMutationLabLigandTargetGuard?.({
          blocked: false,
          cofactorTarget: activeMutationCofactorTarget,
          onClearCofactor: () => {
            activeMutationCofactorTarget = null;
            syncAnalyzeLigandTargetGuard();
          },
        });
      } else {
        const cofNote =
          cofactors.length > 0
            ? ` Retained organic cofactor(s) (${cofactors.map((c) => c.label).join(', ')}) remain part of the receptor — dock/load a ligand or explicitly target a cofactor below to score ΔΔG.`
            : ' Dock or load a ligand to compute binding ΔΔG and pocket Alanine scan.';
        ui.setMutationLabLigandTargetGuard?.({
          blocked: true,
          badge: 'No Ligand',
          reason: `Complex "${activeComplex || 'receptor'}" contains no active ligand atoms.${cofNote}`,
          canSelectCrystal: false,
          cofactors,
          onSelectCofactor: (cof) => {
            activeMutationCofactorTarget = cof;
            syncAnalyzeLigandTargetGuard();
          },
        });
      }
    } else if (activeMutationCofactorTarget) {
      activeMutationCofactorTarget = null;
    }
  }

  async function loadDensityMapHandler(req = {}) {
    ui.clearError();
    const ctx = snapshotWorkContext();
    const rev = densityGuard.next();
    const target = resolveActiveAnalyzeLigandRequest();
    const hasExplicitTargetOverride =
      req.ligand_target_mode !== undefined ||
      req.ligand_id !== undefined ||
      req.centered_ligand_coords !== undefined;
    const ligandId = req.ligand_id !== undefined ? req.ligand_id : target.ligand_id;
    const activeCoords =
      req.centered_ligand_coords !== undefined ? req.centered_ligand_coords : target.centered_ligand_coords;
    const ligandTargetMode =
      req.ligand_target_mode !== undefined ? req.ligand_target_mode : target.ligand_target_mode;
    const targetLabel = req.target_label !== undefined ? req.target_label : target.target_label;
    const candidatePoses =
      target.requires_target_selection && !hasExplicitTargetOverride ? [] : req.candidate_poses;
    const isStillCurrent = () =>
      densityGuard.isCurrent(rev) &&
      isWorkContextCurrent(ctx, 'pose') &&
      ctx.analyzeLigandTarget === activeAnalyzeLigandTarget;
    try {
      const report = await bridge.loadDensityMap({
        ...req,
        ...(candidatePoses !== undefined ? { candidate_poses: candidatePoses } : {}),
        complex_id: req.complex_id || activeComplex,
        ligand_id: ligandId,
        centered_ligand_coords: activeCoords,
        ligand_target_mode: ligandTargetMode,
        target_label: targetLabel,
      });
      if (!isStillCurrent()) return null;
      return report;
    } catch (err) {
      if (!isStillCurrent()) return null;
      throw err;
    }
  }

  async function recontourDensityMapHandler(req = {}) {
    ui.clearError();
    const ctx = snapshotWorkContext();
    const rev = densityGuard.next();
    const target = resolveActiveAnalyzeLigandRequest();
    const hasExplicitTargetOverride =
      req.ligand_target_mode !== undefined ||
      req.ligand_id !== undefined ||
      req.centered_ligand_coords !== undefined;
    const ligandId = req.ligand_id !== undefined ? req.ligand_id : target.ligand_id;
    const activeCoords =
      req.centered_ligand_coords !== undefined ? req.centered_ligand_coords : target.centered_ligand_coords;
    const ligandTargetMode =
      req.ligand_target_mode !== undefined ? req.ligand_target_mode : target.ligand_target_mode;
    const targetLabel = req.target_label !== undefined ? req.target_label : target.target_label;
    const candidatePoses =
      target.requires_target_selection && !hasExplicitTargetOverride ? [] : req.candidate_poses;
    const isStillCurrent = () =>
      densityGuard.isCurrent(rev) &&
      isWorkContextCurrent(ctx, 'pose') &&
      ctx.analyzeLigandTarget === activeAnalyzeLigandTarget;
    try {
      const report = await bridge.recontourDensityMap({
        ...req,
        ...(candidatePoses !== undefined ? { candidate_poses: candidatePoses } : {}),
        complex_id: req.complex_id || activeComplex,
        ligand_id: ligandId,
        centered_ligand_coords: activeCoords,
        ligand_target_mode: ligandTargetMode,
        target_label: targetLabel,
      });
      if (!isStillCurrent()) return null;
      return report;
    } catch (err) {
      if (!isStillCurrent()) return null;
      throw err;
    }
  }

  async function analyzeHydrositeHandler(req = {}) {
    ui.clearError();
    const ctx = snapshotWorkContext();
    const rev = hydrositeGuard.next();
    const target = resolveActiveAnalyzeLigandRequest();
    const effectiveMdSessionId =
      req.md_session_id !== undefined
        ? req.md_session_id
        : (mdActiveViewMode && mdSession?.session_id ? mdSession.session_id : null);
    const hasExplicitOverride =
      req.ligand_target_mode !== undefined ||
      req.ligand_id !== undefined ||
      req.centered_ligand_coords !== undefined ||
      req.center_angstrom !== undefined ||
      Boolean(effectiveMdSessionId);
    if (target.requires_target_selection && !hasExplicitOverride) {
      throw new Error(target.block_reason || 'Select a valid pose, Crystal ligand, or MD trajectory before mapping pocket waters.');
    }
    const activeCoords =
      req.centered_ligand_coords !== undefined ? req.centered_ligand_coords : target.centered_ligand_coords;
    const activeLigId = req.ligand_id !== undefined ? req.ligand_id : target.ligand_id;
    const ligandTargetMode =
      req.ligand_target_mode !== undefined ? req.ligand_target_mode : target.ligand_target_mode;
    const isStillCurrent = () =>
      hydrositeGuard.isCurrent(rev) &&
      isWorkContextCurrent(ctx, 'pose') &&
      ctx.analyzeLigandTarget === activeAnalyzeLigandTarget &&
      ctx.mdSessionId === (mdSession?.session_id || null);
    try {
      const report = await bridge.analyzeHydrosite({
        ...req,
        complex_id: req.complex_id || activeComplex,
        md_session_id: effectiveMdSessionId,
        ligand_id: activeLigId,
        centered_ligand_coords: activeCoords,
        ligand_target_mode: ligandTargetMode,
      });
      if (!isStillCurrent()) return null;
      return report;
    } catch (err) {
      if (!isStillCurrent()) return null;
      throw err;
    }
  }

  async function analyzePoseStrainHandler(req = {}) {
    ui.clearError();
    const target = resolveActiveAnalyzeLigandRequest();
    const hasExplicitOverride =
      req.ligand_target_mode !== undefined ||
      req.ligand_id !== undefined ||
      req.centered_ligand_coords !== undefined;
    if (target.requires_target_selection && !hasExplicitOverride) {
      throw new Error(target.block_reason || 'Select a valid pose or Crystal ligand before checking pose strain.');
    }
    const ctx = snapshotWorkContext();
    const rev = trustShieldGuard.next();
    const report = await bridge.analyzePoseStrain({
      ...req,
      complex_id: req.complex_id || activeComplex,
      ligand_id: req.ligand_id !== undefined ? req.ligand_id : target.ligand_id,
      centered_ligand_coords:
        req.centered_ligand_coords !== undefined ? req.centered_ligand_coords : target.centered_ligand_coords,
      ligand_target_mode:
        req.ligand_target_mode !== undefined ? req.ligand_target_mode : target.ligand_target_mode,
      candidate_poses: target.requires_target_selection && !hasExplicitOverride ? [] : req.candidate_poses,
    });
    if (!trustShieldGuard.isCurrent(rev) || !isWorkContextCurrent(ctx, 'pose')) return null;
    return report;
  }

  async function analyzeProtonationSensitivityHandler(req = {}) {
    ui.clearError();
    const target = resolveActiveAnalyzeLigandRequest();
    const hasExplicitOverride =
      req.ligand_target_mode !== undefined ||
      req.ligand_id !== undefined ||
      req.centered_ligand_coords !== undefined;
    if (target.requires_target_selection && !hasExplicitOverride) {
      throw new Error(target.block_reason || 'Select a valid pose or Crystal ligand before running the pH matrix.');
    }
    const ctx = snapshotWorkContext();
    const rev = trustShieldGuard.next();
    const report = await bridge.analyzeProtonationSensitivity({
      ...req,
      complex_id: req.complex_id || activeComplex,
      ligand_id: req.ligand_id !== undefined ? req.ligand_id : target.ligand_id,
      centered_ligand_coords:
        req.centered_ligand_coords !== undefined ? req.centered_ligand_coords : target.centered_ligand_coords,
      ligand_target_mode:
        req.ligand_target_mode !== undefined ? req.ligand_target_mode : target.ligand_target_mode,
    });
    if (!trustShieldGuard.isCurrent(rev) || !isWorkContextCurrent(ctx, 'pose')) return null;
    return report;
  }

  async function sendMdMedoidsToEnsembleMatrixHandler() {
    if (!mdSession?.session_id) return;
    try {
      ui.clearError();
      const rep = await bridge.exportMdMedoidsToEnsemble({
        session_id: mdSession.session_id,
        max_conformations: 5,
        include_ligand_in_snapshot: false,
      });
      const complexes = await bridge.listComplexes().catch(() => []);
      if (Array.isArray(complexes) && complexes.length > 0) {
        complexInventory = complexes.map((c) => ({
          ...c,
          title: COMPLEX_CONFIGS[c.id]?.title || c.title || c.id,
        }));
      }
      ui.setComplexOptions(complexInventory, activeComplex);
      ui.clearMultiProteinTargets?.();
      for (const conf of rep.conformations || []) {
        ui.addMultiProteinTarget?.(conf.complex_id);
        if (rep.shared_grid_box) {
          receptorGridBoxes.set(conf.complex_id, {
            ...rep.shared_grid_box,
            box_mode: 'custom',
          });
        }
      }
      if (rep.shared_grid_box) {
        ui.setMultiProteinTargetBoxes?.(receptorGridBoxes);
      }
      ui.openEnsembleMatrixMode?.();
      await switchTab('docking');
    } catch (err) {
      reportError(err);
    }
  }

  async function fetchOnlineStructureHandler(req) {
    ui.clearError();
    const rep = await bridge.fetchOnlineStructure(req);
    if (rep?.is_alphafold) {
      sessionMethodsLedger.fetchedAlphafoldIds.add(String(rep.resolved_id || req?.query || '').toUpperCase());
    } else if (rep?.resolved_id) {
      sessionMethodsLedger.fetchedPdbIds.add(String(rep.resolved_id).toUpperCase());
    }
    const complexes = await bridge.listComplexes().catch(() => []);
    if (Array.isArray(complexes) && complexes.length > 0) {
      complexInventory = complexes.map((c) => ({
        ...c,
        title: COMPLEX_CONFIGS[c.id]?.title || c.title || c.id,
      }));
    }
    ui.setWelcomeVisible?.(false);
    ui.setComplexOptions(complexInventory, rep.resolved_id);
    ui.addMultiProteinTarget?.(rep.resolved_id);
    await selectComplex(rep.resolved_id, { forceNewDocument: true });
    if (rep.is_alphafold) {
      const nextApp = normalizeSceneAppearance({
        ...activeSceneAppearance,
        components: {
          ...activeSceneAppearance.components,
          surface: {
            ...activeSceneAppearance.components?.surface,
            visible: true,
            colorMode: 'plddt',
          },
        },
      });
      await updateSceneAppearance(nextApp);
    }
    return rep;
  }

  async function fetchOnlineLigandHandler(req) {
    ui.clearError();
    const rep = await bridge.fetchOnlineLigand(req);
    if (Array.isArray(rep?.ligand_ids)) {
      for (const lid of rep.ligand_ids) {
        ligandLibrarySeq += 1;
        ligandUploadRevMap.set(lid, ligandLibrarySeq);
      }
      invalidatePendingStereoConfirm('ligand library updated');
    }
    const libs = await refreshLigandLibrary().catch(() => []);
    if (Number(rep?.added_count || 0) > 0) {
      const src = String(req?.source || '').toLowerCase();
      if (src.includes('chembl')) {
        sessionMethodsLedger.fetchedChemblCount += Number(rep.added_count || 0);
      } else {
        sessionMethodsLedger.fetchedPubchemCount += Number(rep.added_count || 0);
      }
    }
    if (Array.isArray(rep?.ligand_ids) && rep.ligand_ids.length > 0) {
      const idSet = new Set(rep.ligand_ids);
      const addedItems = libs.filter((it) => idSet.has(it.ligand_id));
      if (addedItems.length > 0) {
        ui.notifyLigandsImported?.({
          addedItems,
          sourceFiles: [rep.query ? `${rep.query}.sdf` : 'online_pubchem.sdf'],
        });
      }
    }
    return rep;
  }

  async function generate3dConformerHandler(req) {
    ui.clearError();
    const rep = await bridge.generate3dConformer(req);
    const ids = rep?.added_ligand_id ? [rep.added_ligand_id] : [];
    for (const lid of ids) {
      ligandLibrarySeq += 1;
      ligandUploadRevMap.set(lid, ligandLibrarySeq);
    }
    if (ids.length > 0) {
      invalidatePendingStereoConfirm('offline 3D conformer generated');
    }
    const libs = await refreshLigandLibrary().catch(() => []);
    if (ids.length > 0) {
      const idSet = new Set(ids);
      const addedItems = libs.filter((it) => idSet.has(it.ligand_id));
      if (addedItems.length > 0) {
        ui.notifyLigandsImported?.({
          addedItems,
          sourceFiles: [`${rep.name || 'smiles_3d'}.sdf`],
        });
      }
    }
    return {
      ...rep,
      ligand_ids: ids,
      added_count: ids.length,
      is_3d_conformer: true,
      compute_ms: rep?.elapsed_ms ?? 0,
    };
  }

  async function runKiteScriptHandler(scriptText) {
    const rep = await bridge.runKiteScript({
      script: String(scriptText || ''),
      complex_id: activeComplex || null,
    });
    const actions = Array.isArray(rep?.actions) ? rep.actions : [];
    for (const act of actions) {
      if (!act || typeof act !== 'object') continue;
      if (act.kind === 'select' && Array.isArray(act.residue_keys) && molstarInitialized) {
        if (act.residue_keys.length > 0) {
          molstar.focusResidue?.(act.residue_keys[0]);
        }
      } else if (act.kind === 'zoom' && molstarInitialized) {
        if (Array.isArray(act.residue_keys) && act.residue_keys.length > 0) {
          molstar.focusResidue?.(act.residue_keys[0]);
        } else {
          molstar.resetCamera?.();
        }
      } else if (act.kind === 'show' || act.kind === 'hide') {
        const visible = act.kind === 'show';
        const t = String(act.target || '').toLowerCase();
        const nextApp = normalizeSceneAppearance(activeSceneAppearance);
        if (t === 'surface') {
          nextApp.showSurface = visible;
          if (nextApp.components?.surface) nextApp.components.surface.visible = visible;
        } else if (t === 'cartoon') {
          nextApp.proteinStyle = visible ? 'cartoon' : 'hidden';
          if (nextApp.components?.protein) nextApp.components.protein.visible = visible;
        } else if (t === 'water') {
          nextApp.showWater = visible;
          if (nextApp.components?.water) nextApp.components.water.visible = visible;
        } else if (t === 'ligand') {
          if (nextApp.components?.ligand) nextApp.components.ligand.visible = visible;
        }
        activeSceneAppearance = nextApp;
        ui.setSceneAppearance?.(activeSceneAppearance);
        if (molstarInitialized) {
          await molstar.applySceneAppearance?.(extractScientificAppearanceForMolstar(activeSceneAppearance));
        }
      } else if (act.kind === 'color' && act.value) {
        const val = String(act.value);
        const tgt = String(act.target || '').toLowerCase();
        const sciMaps = new Set(['electrostatic', 'hydrophobic', 'sasa', 'plddt', 'chain']);
        const nextApp = normalizeSceneAppearance(activeSceneAppearance);
        if (sciMaps.has(val) || tgt === 'surface') {
          nextApp.showSurface = true;
          nextApp.surfaceColorMode = sciMaps.has(val) ? val : 'uniform';
          if (nextApp.components?.surface) {
            nextApp.components.surface.visible = true;
            if (!sciMaps.has(val) && val.startsWith('#')) {
              nextApp.components.surface.color = val;
            }
          }
        } else if (val.startsWith('#')) {
          if (tgt === 'ligand' && nextApp.components?.ligand) {
            nextApp.components.ligand.color = val;
          } else if (nextApp.components?.protein) {
            nextApp.components.protein.color = val;
          }
        }
        activeSceneAppearance = nextApp;
        ui.setSceneAppearance?.(activeSceneAppearance);
        if (molstarInitialized) {
          await molstar.applySceneAppearance?.(extractScientificAppearanceForMolstar(activeSceneAppearance));
        }
      } else if (act.kind === 'box_auto') {
        const pad = Number(act.numbers?.[0] ?? 4.0);
        await runAutoBox(pad);
      } else if (act.kind === 'box_blind') {
        const pad = Number(act.numbers?.[0] ?? 4.0);
        await runBlindBox(pad);
      } else if (act.kind === 'box_set' && Array.isArray(act.numbers) && act.numbers.length >= 6) {
        await applyGridBox(
          {
            center: [act.numbers[0], act.numbers[1], act.numbers[2]],
            size: [act.numbers[3], act.numbers[4], act.numbers[5]],
            padding_angstrom: 4.0,
            visible: true,
          },
          { boxMode: 'custom', syncMode: true }
        );
      } else if (act.kind === 'preset' && act.value) {
        await selectPreset(act.value, { applyVisibility: true });
      } else if (act.kind === 'tab' && act.value) {
        await switchTab(act.value);
      } else if (act.kind === 'triage' && act.target && act.value) {
        ui.setBatchHitTriage?.(act.target, act.value, act.note ?? undefined);
      } else if (act.kind === 'add_conformer') {
        await refreshLigandLibrary().catch(() => []);
      } else if (act.kind === 'clear' && act.target === 'scene') {
        await clearWorkspaceHandler();
      }
    }
    return rep;
  }

  async function uploadMobileReceptorFile(fileInfo) {
    try {
      ui.clearError();
      const res = await bridge.uploadReceptor(fileInfo);
      if (fileInfo?.filename) {
        sessionMethodsLedger.uploadedReceptorNames.add(String(fileInfo.filename));
      }
      const complexes = await bridge.listComplexes().catch(() => []);
      if (Array.isArray(complexes) && complexes.length > 0) {
        complexInventory = complexes.map((c) => ({
          ...c,
          title: COMPLEX_CONFIGS[c.id]?.title || c.title || c.id,
        }));
      }
      ui.setComplexOptions(complexInventory, activeComplex);
      ui.setSuperposeMobileSelection?.(res.summary.id);
      return res;
    } catch (err) {
      reportError(err);
      throw err;
    }
  }

  function inferFileFilter(filename) {
    const extMatch = String(filename || '').toLowerCase().match(/\.([a-z0-9]+)$/);
    const ext = extMatch ? extMatch[1] : '';
    const map = {
      svg: { filterName: 'SVG Vector Image', extensions: ['svg'] },
      png: { filterName: 'PNG Image', extensions: ['png'] },
      csv: { filterName: 'CSV Spreadsheet', extensions: ['csv'] },
      xlsx: { filterName: 'Excel Workbook', extensions: ['xlsx'] },
      pdb: { filterName: 'PDB Structure', extensions: ['pdb'] },
      json: { filterName: 'JSON File', extensions: ['json'] },
      txt: { filterName: 'Text File', extensions: ['txt'] },
      glb: { filterName: 'glTF Binary Model', extensions: ['glb'] },
      mp4: { filterName: 'MP4 Video (H.264)', extensions: ['mp4'] },
      zip: { filterName: 'ZIP Archive', extensions: ['zip'] },
    };
    return map[ext] || (ext ? { filterName: `${ext.toUpperCase()} File`, extensions: [ext] } : {});
  }

  async function downloadBinaryFile(filename, mimeType, bytes, opts = {}) {
    const payload = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
    const inferred = inferFileFilter(filename);
    const filterName = opts.filterName ?? inferred.filterName ?? null;
    const extensions = opts.extensions ?? inferred.extensions ?? [];

    if (typeof bridge.saveExportedFile === 'function') {
      const nativeRes = await bridge.saveExportedFile({
        filename,
        bytes: payload,
        filterName,
        extensions,
      });
      if (nativeRes !== null && nativeRes !== undefined) {
        return nativeRes;
      }
    }

    if (typeof document === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') {
      return { saved: false, cancelled: false, path: null, bytes_written: 0 };
    }
    if (typeof document.createElement !== 'function' || typeof URL.createObjectURL !== 'function') {
      return { saved: false, cancelled: false, path: null, bytes_written: 0 };
    }
    const blob = new Blob([payload], { type: mimeType });
    const href = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = href;
    a.download = filename;
    document.body?.appendChild?.(a);
    a.click();
    a.remove?.();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
    return { saved: true, cancelled: false, path: filename, bytes_written: payload.byteLength };
  }

  async function refreshLigandLibrary() {
    const items = await bridge.listLigands();
    ligandLibrary = Array.isArray(items) ? items : [];
    ui.setLigandLibrary(ligandLibrary);
    return ligandLibrary;
  }

  async function uploadReceptorFile(fileInfo) {
    try {
      ui.clearError();
      const res = await bridge.uploadReceptor(fileInfo);
      if (fileInfo?.filename) {
        sessionMethodsLedger.uploadedReceptorNames.add(String(fileInfo.filename));
      }
      receptorUploadSeq += 1;
      invalidatePendingStereoConfirm('receptor uploaded', { showNotice: false });
      const complexes = await bridge.listComplexes().catch(() => []);
      if (Array.isArray(complexes) && complexes.length > 0) {
        complexInventory = complexes.map((c) => ({
          ...c,
          title: COMPLEX_CONFIGS[c.id]?.title || c.title || c.id,
        }));
      }
      ui.setComplexOptions(complexInventory, res.summary.id);
      ui.addMultiProteinTarget?.(res.summary.id);
      // MOD-01: A newly uploaded independent receptor scene starts cleanly in Scientific mode.
      if (!fileInfo?.preserveStudioMode && activeSceneAppearance.studioMode !== 'scientific') {
        await switchStudioMode('scientific');
      }
      await selectComplex(res.summary.id, { forceNewDocument: true });
      return res;
    } catch (err) {
      reportError(err);
      throw err;
    }
  }

  async function uploadLigandFiles(files) {
    try {
      ui.clearError();
      const list = Array.isArray(files) ? files : [files];
      const added = [];
      const skipped = [];
      let totalCount = ligandLibrary.length;
      for (const f of list) {
        if (!f) continue;
        const res = await bridge.uploadLigands(f);
        if (Array.isArray(res?.added)) {
          added.push(...res.added);
          for (const item of res.added) {
            if (item?.ligand_id) {
              ligandLibrarySeq += 1;
              ligandUploadRevMap.set(item.ligand_id, ligandLibrarySeq);
            }
          }
        }
        if (Array.isArray(res?.skipped)) skipped.push(...res.skipped);
        if (res?.total_library_count !== undefined) totalCount = res.total_library_count;
      }
      if (added.length > 0) {
        sessionMethodsLedger.uploadedLigandCount += added.length;
        invalidatePendingStereoConfirm('ligand uploaded or updated');
      }
      await refreshLigandLibrary();
      if (added.length > 0) {
        ui.notifyLigandsImported?.({
          addedItems: added,
          sourceFiles: list.map((f) => f?.filename || '').filter(Boolean),
        });
      }
      if (skipped.length > 0) {
        ui.showError(`Skipped ligand records: ${skipped.join('; ')}`);
      }
      return { added, skipped, total_library_count: totalCount };
    } catch (err) {
      reportError(err);
      throw err;
    }
  }

  async function removeLigandItem(ligandId) {
    try {
      ui.clearError();
      const removed = await bridge.removeLigand(ligandId);
      ligandLibrarySeq += 1;
      ligandUploadRevMap.delete(ligandId);
      invalidatePendingStereoConfirm('ligand removed');
      if (activeBatchLigandId === ligandId) {
        activeBatchLigandId = null;
        activeBatchLigandTopology = null;
      }
      await refreshLigandLibrary();
      return removed;
    } catch (err) {
      reportError(err);
      throw err;
    }
  }

  async function clearLigandLibrary() {
    try {
      ui.clearError();
      const cleared = await bridge.clearLigands();
      ligandLibrarySeq += 1;
      ligandUploadRevMap.clear();
      invalidatePendingStereoConfirm('ligand library cleared');
      activeBatchLigandId = null;
      activeBatchLigandTopology = null;
      await refreshLigandLibrary();
      return cleared;
    } catch (err) {
      reportError(err);
      throw err;
    }
  }

  async function refreshReceptorPrep(prepConfig = ui.getPrepConfig()) {
    if (!activeComplex) return null;
    try {
      ui.clearError();
      const gb =
        activeGridBox && Array.isArray(activeGridBox.center) && Array.isArray(activeGridBox.size)
          ? activeGridBox
          : null;
      const prep = await bridge.getReceptorPrep(activeComplex, prepConfig, gb);
      activeReceptorPrep = prep;
      ui.setReceptorPrep(prep);
      syncAnalyzeLigandTargetGuard();
      return prep;
    } catch (err) {
      reportError(err);
      return null;
    }
  }

  async function runApexDoctor(req = {}) {
    let failed = false;
    let errorMessage = '';
    try {
      ui.clearError();
      ui.setTab5Busy?.(true, 'Verifying GPU & weights...', { action: 'doctor' });
      const report = await bridge.runApexDoctor(req);
      const summaryLines = [
        `binary: ${report.binary_path}`,
        `version: ${report.version} (${report.os}/${report.arch})`,
        `device: requested=${report.requested_device}, selected=${report.cnn_device} (cuda_build=${report.cuda_build_enabled})`,
        report.onnx_runtime ? `onnx_runtime: ${report.onnx_runtime}` : null,
        `cpu_workers: ${report.default_cpu_workers} (${report.default_cpu_resource_percentage}%)`,
        `cnn_smoke_passed: ${report.cnn_smoke_passed} (${report.status})`,
        report.cuda_fallback_reason ? `cuda_fallback_reason: ${report.cuda_fallback_reason}` : null,
        report.error ? `error: ${report.error}` : null,
      ]
        .filter(Boolean)
        .join('\n');
      ui.setApexDiagnostic('Doctor (kite doctor)', summaryLines);
      ui.setDoctorReport?.(report);
      return report;
    } catch (err) {
      failed = true;
      errorMessage = err?.message || String(err);
      reportError(err);
      throw err;
    } finally {
      ui.setTab5Busy?.(false, '', failed ? { failed: true, errorMessage } : {});
    }
  }

  async function runApexCalibrate(req = {}) {
    try {
      ui.clearError();
      const merged = {
        complex_id: req.complex_id ?? activeComplex,
        ...req,
      };
      const report = await bridge.runApexCalibrate(merged);
      activeCapabilities = await bridge.getDockingCapabilities().catch(() => activeCapabilities);
      ui.setCapabilities(activeCapabilities);
      const summary = [
        `version: ${report.kite_version}`,
        `saved_path: ${report.saved_path}`,
        `cnn_device: ${report.cnn_device} · logical_cpus: ${report.logical_cpus}`,
        `recommended_resources: [${(report.recommended_resources || []).join(', ')}]%`,
        `cnn_smoke_seconds: ${Number(report.cnn_smoke_seconds || 0).toFixed(2)}s`,
        report.cuda_fallback_reason ? `cuda_fallback_reason: ${report.cuda_fallback_reason}` : null,
      ]
        .filter(Boolean)
        .join('\n');
      ui.setApexDiagnostic('Host Calibration (kite calibrate)', summary);
      return report;
    } catch (err) {
      reportError(err);
      throw err;
    }
  }

  async function getApexCitations(req = {}) {
    try {
      ui.clearError();
      const resp = await bridge.getApexCitations(req);
      ui.setApexDiagnostic(`Citations${resp?.mode ? ` (${resp.mode})` : ''}`, resp?.text || '');
      return resp;
    } catch (err) {
      reportError(err);
      throw err;
    }
  }

  async function getApexLicenses(req = {}) {
    try {
      ui.clearError();
      const resp = await bridge.getApexLicenses(req);
      ui.setApexDiagnostic('Third-Party Licenses (kite licenses)', resp?.text || '');
      return resp;
    } catch (err) {
      reportError(err);
      throw err;
    }
  }

  async function runApexScore(req = {}) {
    try {
      ui.clearError();
      const report = await bridge.runApexScore({
        complex_id: req.complex_id ?? activeComplex,
        ...req,
      });
      ui.setApexScoreResult(report);
      return report;
    } catch (err) {
      reportError(err);
      throw err;
    }
  }

  async function runApexTypeRaw(req = {}) {
    try {
      ui.clearError();
      const report = await bridge.runApexTypeRaw({
        complex_id: req.complex_id ?? activeComplex,
        ...req,
      });
      ui.setApexTypeRawResult(report);
      return report;
    } catch (err) {
      reportError(err);
      throw err;
    }
  }

  async function runApexVerifyScores(req = {}) {
    try {
      ui.clearError();
      const report = await bridge.runApexVerifyScores(req);
      ui.setApexVerifyResult(report);
      return report;
    } catch (err) {
      reportError(err);
      throw err;
    }
  }

  async function resolveLigandTopology(ligandId) {
    if (!ligandId) return null;
    let libItem = ligandLibrary.find((l) => l.ligand_id === ligandId);
    if (!libItem || !Array.isArray(libItem.atoms) || libItem.atoms.length === 0) {
      const refreshed = await refreshLigandLibrary().catch(() => []);
      libItem = refreshed.find((l) => l.ligand_id === ligandId) || libItem;
    }
    return libItem && Array.isArray(libItem.atoms) && libItem.atoms.length > 0
      ? { atoms: libItem.atoms, bonds: Array.isArray(libItem.bonds) ? libItem.bonds : [] }
      : null;
  }

  async function applyCompletedDockingResult(
    result,
    { dockedLigIdOverride = null, preserveRescoreGuard = false } = {}
  ) {
    const dockedLigId = result?.ligand_id || dockedLigIdOverride || null;
    activeBatchRowFailed = null;
    syncAnalyzeLigandTargetGuard();
    batchSelectGuard.invalidate();
    if (dockedLigId) {
      activeBatchLigandId = dockedLigId;
      activeBatchLigandTopology = await resolveLigandTopology(dockedLigId);
    } else {
      activeBatchLigandId = null;
      activeBatchLigandTopology = null;
    }

    activeDockingResult = result;
    if (!preserveRescoreGuard) {
      invalidateRescoreGuard();
    }
    invalidatePoseCompareGuard();
    activePoseComparisonReport = null;
    ui.setPoseComparisonReport?.(null);
    if (Array.isArray(result?.ligand_centroid) && result.ligand_centroid.length === 3) {
      activeLigandCentroid = result.ligand_centroid;
    }
    const firstPose = result?.poses?.[0] ?? null;
    activePose = firstPose;
    invalidateWorkContext('pose');
    studioLoadedPoseKey = null;
    activeAnalyzeLigandTarget = 'pose';
    ui.setAnalyzeLigandTarget?.('pose');
    if (isRedockingPose(firstPose, result)) {
      showCrystalOverlay = true;
      const patch = {
        ...activeSceneAppearance,
        components: {
          ...activeSceneAppearance.components,
          crystalLigand: {
            ...activeSceneAppearance.components?.crystalLigand,
            visible: true,
          },
          ligand: { ...activeSceneAppearance.components?.ligand },
        },
      };
      if (!ligandStyleManuallyChosen && activeSceneAppearance.ligandStyle === 'ball-and-stick') {
        ligandStyleAutoRedock = true;
        patch.ligandStyle = 'sticks';
      }
      if (
        !ligandColorManuallyChosen &&
        String(activeSceneAppearance.components?.ligand?.color || '').toLowerCase() === '#d97706'
      ) {
        ligandColorAutoRedock = true;
        patch.components.ligand.color = '#10b981';
      }
      await updateSceneAppearance(patch, { fromAutoRedock: true });
    }
    ui.setCrystalOverlayVisible?.(showCrystalOverlay);
    ui.setDockingResult(result, firstPose?.pose_id ?? null);

    if (firstPose) {
      const overlayOpts = getPoseOverlayOptions(firstPose, result);
      if (molstarInitialized) {
        await molstar.applyPoseCoords(
          firstPose.coords_centered,
          activeLigandCentroid,
          activeBatchLigandTopology,
          overlayOpts
        );
        if (activeSceneAppearance.ligandStyle === 'surface') {
          void refreshLigandSurfaceMesh();
        }
      }
      if (studioInitialized && activeTab === 'studio') {
        await engine.setLigandPoseStatic(firstPose.coords_centered, firstPose.affinity_kcal, {
          runId: result?.run_id ?? 1,
          poseId: firstPose.pose_id,
          ligandId: activeBatchLigandId,
          checksumOk: true,
          ligandTopology: activeBatchLigandTopology,
          isRedock: overlayOpts.isRedock,
          showCrystalReference: overlayOpts.showCrystalReference,
          crystalRmsd: overlayOpts.crystalRmsd,
        });
        studioLoadedPoseKey = `${result?.run_id ?? 0}:${activeBatchLigandId ?? 'native'}:${firstPose.pose_id}:${overlayOpts.isRedock ? 1 : 0}`;
      }
      await Promise.all([
        refreshInteractions(firstPose.coords_centered, activeBatchLigandId),
        refreshSequence(firstPose.coords_centered, activeBatchLigandId).catch(() => null),
        refreshDiagram2d(firstPose.coords_centered, activeBatchLigandId).catch(() => null),
      ]);
    }
    updateMolstarPill();
    notifyBlenderStudioStale();
    void refreshProjectAudit();
    return result;
  }

  function resolveEffectiveDockingSpec(opts = {}) {
    const baseSpec = ui.getDockingSpec();
    const rawGridBox = opts.grid_box || opts.gridBox || baseSpec.grid_box;
    const explicitLigand = opts.ligand_id !== undefined || opts.ligandId !== undefined;
    let effectiveLigandId =
      opts.ligand_id !== undefined
        ? opts.ligand_id
        : opts.ligandId !== undefined
          ? opts.ligandId
          : baseSpec.ligand_id;
    const receptorIsApo =
      activeReceptorPrep && Number(activeReceptorPrep.ligand_atoms || 0) === 0;
    if (!explicitLigand && !effectiveLigandId && receptorIsApo) {
      const selectedIds = ui.getSelectedLigandIds?.() || [];
      if (selectedIds.length === 1) {
        effectiveLigandId = selectedIds[0];
      } else if (selectedIds.length === 0 && ligandLibrary.length > 0) {
        effectiveLigandId = ligandLibrary[0].ligand_id;
      }
    }
    const mergedInput = {
      ...baseSpec,
      ...opts,
      complex_id: opts.complex_id ?? opts.complexId ?? activeComplex,
      ligand_id: effectiveLigandId,
      pipeline: opts.pipeline ?? baseSpec.pipeline,
      grid_box: {
        center: rawGridBox.center,
        size: rawGridBox.size,
        padding_angstrom:
          rawGridBox.padding_angstrom ?? rawGridBox.paddingAngstrom ?? 4.0,
      },
      num_modes: opts.num_modes ?? opts.numModes ?? baseSpec.num_modes,
      export_all_poses: opts.export_all_poses ?? opts.exportAllPoses ?? baseSpec.export_all_poses,
      exhaustiveness: opts.exhaustiveness ?? baseSpec.exhaustiveness,
      seed: opts.seed ?? baseSpec.seed,
      search: opts.search ? { ...baseSpec.search, ...opts.search } : baseSpec.search,
      scoring: opts.scoring ? { ...baseSpec.scoring, ...opts.scoring } : baseSpec.scoring,
      runtime: opts.runtime ? { ...baseSpec.runtime, ...opts.runtime } : baseSpec.runtime,
      prep: opts.prep
        ? {
            ...baseSpec.prep,
            ...opts.prep,
            flexible_side_chains:
              opts.prep.flexible_side_chains || opts.prep.flexibleSideChains
                ? {
                    ...baseSpec.prep.flexible_side_chains,
                    ...(opts.prep.flexible_side_chains || opts.prep.flexibleSideChains),
                  }
                : baseSpec.prep.flexible_side_chains,
            ligand: opts.prep.ligand
              ? { ...baseSpec.prep.ligand, ...opts.prep.ligand }
              : baseSpec.prep.ligand,
          }
        : baseSpec.prep,
      prepared_inputs: opts.prepared_inputs
        ? { ...baseSpec.prepared_inputs, ...opts.prepared_inputs }
        : opts.preparedInputs
          ? { ...baseSpec.prepared_inputs, ...opts.preparedInputs }
          : baseSpec.prepared_inputs,
      execution: opts.execution
        ? { ...baseSpec.execution, ...opts.execution }
        : opts.kite_bin_path !== undefined ||
            opts.kiteBinPath !== undefined ||
            opts.vina_bin_path !== undefined ||
            opts.vinaBinPath !== undefined
          ? {
              ...baseSpec.execution,
              kite_bin_path: opts.kite_bin_path ?? opts.kiteBinPath ?? baseSpec.execution.kite_bin_path,
              vina_bin_path: opts.vina_bin_path ?? opts.vinaBinPath ?? baseSpec.execution.vina_bin_path,
            }
          : baseSpec.execution,
    };
    return normalizeDockingSpec(mergedInput);
  }

  function snapshotDockingJobFingerprint(spec) {
    return computeDockingJobFingerprint(spec, {
      projectEpoch,
      complexEpoch,
      complexId: activeComplex,
      receptorRevision: getCurrentReceptorRevision(),
      workflowMode: ui.getDockWorkflowMode?.() || 'single',
      ligandRevision: getCurrentLigandRevision(spec?.ligand_id || null),
      selectedLigandIds: ui.getSelectedLigandIds?.() || [],
    });
  }

  async function runDocking(opts = {}) {
    const targetComplex = opts.complex_id ?? opts.complexId ?? activeComplex;
    if (!targetComplex) {
      reportError(new Error('Please open a receptor structure (.pdb / .cif) first.'));
      return null;
    }
    try {
      ui.clearError();
      invalidatePendingStereoConfirm('starting new docking run', { showNotice: false });
      ui.clearStereoConfirmPrompt?.();
      ui.setDockingBusy(true);
      const baseSpec = ui.getDockingSpec();
      const explicitLigand = opts.ligand_id !== undefined || opts.ligandId !== undefined;
      const effectiveLigandHint =
        opts.ligand_id !== undefined
          ? opts.ligand_id
          : opts.ligandId !== undefined
            ? opts.ligandId
            : baseSpec.ligand_id;
      const receptorIsApo =
        activeReceptorPrep && Number(activeReceptorPrep.ligand_atoms || 0) === 0;
      if (!explicitLigand && !effectiveLigandHint && receptorIsApo) {
        const selectedIds = ui.getSelectedLigandIds?.() || [];
        if (selectedIds.length > 1) {
          ui.setDockingBusy(false);
          return await runBatchDocking({ ...opts, ligand_ids: selectedIds });
        }
      }
      const spec = resolveEffectiveDockingSpec(opts);
      const startFingerprint = snapshotDockingJobFingerprint(spec);
      const startStereoEpoch = stereoConfirmCtrl.getEpoch();
      const dockCtx = snapshotWorkContext();
      const dockRev = dockingGuard.next();
      invalidateRescoreGuard();
      invalidatePoseCompareGuard();
      try {
        const result = await bridge.runDockingJob(spec, {
          onProgress: (evt) => {
            if (dockingGuard.isCurrent(dockRev) && isWorkContextCurrent(dockCtx, 'complex')) {
              ui.setDockingProgress?.(evt);
            }
          },
        });
        if (!dockingGuard.isCurrent(dockRev) || !isWorkContextCurrent(dockCtx, 'complex')) {
          return result;
        }
        return await applyCompletedDockingResult(result, {
          dockedLigIdOverride: spec.ligand_id || null,
        });
      } catch (dockErr) {
        if (dockingGuard.isCurrent(dockRev) && isWorkContextCurrent(dockCtx, 'complex')) {
          const errCode = dockErr?.code || dockErr?.error?.code || '';
          const errMsg = dockErr?.message || String(dockErr);
          if (errCode === 'CANCELLED' || /cancelled/i.test(errMsg)) {
            return null;
          }
          reportError(dockErr);
          if (
            errCode === 'STEREO_DEFINING_H_LOSS' ||
            errMsg.includes('STEREO_DEFINING_H_LOSS')
          ) {
            // KS-90: Never arm a delayed stereo prompt if any docking setting already changed while failing!
            const curLiveSpec = resolveEffectiveDockingSpec({});
            const curLiveFp = snapshotDockingJobFingerprint(curLiveSpec);
            const unchangedSinceStart =
              stereoConfirmCtrl.getEpoch() === startStereoEpoch &&
              curLiveFp === startFingerprint;
            if (unchangedSinceStart) {
              const armed = stereoConfirmCtrl.arm({
                jobFingerprint: startFingerprint,
                dockRev,
                label: `${spec.complex_id}:${spec.ligand_id || 'crystal'}:${spec.pipeline}`,
                message: errMsg,
              });
              ui.showStereoConfirmPrompt?.(errMsg, {
                onCancel: () => {
                  stereoConfirmCtrl.invalidate('cancelled by user');
                  ui.clearStereoConfirmPrompt?.();
                },
                onConfirm: () => {
                  // KS-90: Always re-evaluate the CURRENT live docking setup (never replay stale captured opts!)
                  const liveSpecAtConfirm = resolveEffectiveDockingSpec({});
                  const liveFpAtConfirm = snapshotDockingJobFingerprint(liveSpecAtConfirm);
                  const verdict = stereoConfirmCtrl.tryConsume({
                    token: armed.token,
                    currentFingerprint: liveFpAtConfirm,
                    isContextValid: () =>
                      dockingGuard.isCurrent(dockRev) &&
                      isWorkContextCurrent(dockCtx, 'complex'),
                  });
                  if (!verdict.ok) {
                    ui.showStereoInvalidatedNotice?.(verdict.reason);
                    return;
                  }
                  // Strictly single-run opt-in on the verified current job (never modifies UI checkbox).
                  const confirmedSpec = {
                    ...liveSpecAtConfirm,
                    prep: {
                      ...liveSpecAtConfirm.prep,
                      ligand: {
                        ...liveSpecAtConfirm.prep.ligand,
                        strip_explicit_h: true,
                        allow_lossy_stereo_h_strip: true,
                      },
                    },
                  };
                  void runDocking(confirmedSpec).catch(() => {});
                },
              });
            }
          }
        }
        dockErr._kiteHandled = true;
        throw dockErr;
      } finally {
        if (dockingGuard.isCurrent(dockRev) && isWorkContextCurrent(dockCtx, 'complex')) {
          ui.setDockingBusy(false);
        }
      }
    } catch (err) {
      if (!err?._kiteHandled) {
        reportError(err);
        ui.setDockingBusy(false);
      }
      throw err;
    }
  }

  async function selectBatchLigand(row) {
    const rowRev = batchSelectGuard.next();
    try {
      ui.clearError();
      if (!row) return null;
      invalidatePendingStereoConfirm('selected batch ligand row', { showNotice: false });
      invalidateWorkContext('ligand');
      invalidateRescoreGuard();
      invalidatePoseCompareGuard();
      interactionsGuard.invalidate();
      sequenceGuard.invalidate();
      diagram2dGuard.invalidate();

      const centroid =
        Array.isArray(activeBatchReport?.ligand_centroid) &&
        activeBatchReport.ligand_centroid.length === 3
          ? activeBatchReport.ligand_centroid
          : activeLigandCentroid;
      activeLigandCentroid = centroid;

      const hasPoses = isBatchRowPoseAvailable(row);
      const synthResult = {
        run_id: null,
        batch_id: activeBatchReport?.batch_id ?? null,
        complex_id: activeComplex,
        ligand_id: row.ligand_id,
        engine_mode: activeBatchReport?.engine_mode || 'kite-apex-batch',
        grid_box: activeBatchReport?.grid_box || activeGridBox,
        ligand_centroid: centroid,
        poses: hasPoses ? row.poses : [],
        status: row.status || (hasPoses ? 'completed' : 'failed'),
        error: row.error || null,
        profile: activeBatchReport?.profile,
        scoring_function: activeBatchReport?.scoring_function,
        seed: activeBatchReport?.seed,
        elapsed_ms: row.elapsed_ms,
      };

      activePoseComparisonReport = null;
      ui.setPoseComparisonReport?.(null);
      activeAnalyzeLigandTarget = 'pose';
      ui.setAnalyzeLigandTarget?.('pose');

      if (!hasPoses) {
        // KS-91: Failed or 0-pose batch row — completely clear previous ligand's 3D pose, Studio pose,
        // contacts, 2D diagram, sequence pocket highlights, and derived panels; never leave phantom Crystal Pose.
        const errDetail = formatBatchRowErrorDetail(row);
        activeBatchRowFailed = {
          ligand_id: row.ligand_id,
          ligand_name: row.ligand_name || row.ligand_id,
          status: row.status || 'failed',
          statusLabel: errDetail.statusLabel || 'Failed',
          error: errDetail.message,
        };
        activeBatchLigandId = null;
        activeBatchLigandTopology = null;
        activeDockingResult = synthResult;
        activePose = null;
        activeInteractions = [];
        activeDiagram2dReport = null;
        cachedLigandMeshKey = null;
        cachedLigandMeshChunk = null;
        latestSurfaceMetrics = null;
        latestSurfaceMetricsKey = null;
        surfaceMetricsReqSeq += 1;
        ligandSurfaceReqSeq += 1;
        syncAnalyzeLigandTargetGuard();
        ui.setSelectedBatchLigandId(row.ligand_id);
        ui.setDockingResult(synthResult, null);
        ui.setInteractions([]);
        ui.setDiagram2dReport(null);
        if (molstarInitialized) {
          await molstar.applyPoseCoords(null, null, null, { suppressCrystal: true });
        }
        if (!batchSelectGuard.isCurrent(rowRev)) return null;
        if (studioInitialized) {
          await engine.clearDockedLigandPose?.({ restoreCrystal: false });
          studioLoadedPoseKey = '__cleared_no_pose__';
        } else {
          studioLoadedPoseKey = null;
        }
        if (!batchSelectGuard.isCurrent(rowRev)) return null;
        if (typeof bridge.getComplexSequence === 'function' && activeComplex) {
          const seqRev = sequenceGuard.next();
          const cleanSeq = await bridge
            .getComplexSequence(activeComplex, {
              ligandId: null,
              centeredCoords: null,
              ligandTargetMode: 'none',
            })
            .catch(() => null);
          if (batchSelectGuard.isCurrent(rowRev) && sequenceGuard.isCurrent(seqRev)) {
            if (cleanSeq && Array.isArray(cleanSeq.chains)) {
              // Ensure failed batch row displays receptor sequence only, never inherited pocket highlights.
              activeSequenceReport = {
                ...cleanSeq,
                pocket_residues: [],
                chains: cleanSeq.chains.map((ch) => ({
                  ...ch,
                  residues: Array.isArray(ch.residues)
                    ? ch.residues.map((r) => ({ ...r, is_pocket: false, interaction_kinds: [] }))
                    : [],
                })),
              };
            } else {
              activeSequenceReport = cleanSeq || null;
            }
            ui.setSequenceReport(activeSequenceReport);
          }
        }
        if (!batchSelectGuard.isCurrent(rowRev)) return null;
        syncResidueLabels();
        updateMolstarPill();
        notifyBlenderStudioStale();
        bumpUiRevision();
        return synthResult;
      }

      const resolvedTopo = await resolveLigandTopology(row.ligand_id);
      if (!batchSelectGuard.isCurrent(rowRev)) return null;

      activeBatchRowFailed = null;
      syncAnalyzeLigandTargetGuard();
      activeBatchLigandId = row.ligand_id;
      activeBatchLigandTopology = resolvedTopo;
      activeDockingResult = synthResult;
      const firstPose = synthResult.poses[0];
      activePose = firstPose;
      studioLoadedPoseKey = null;
      ui.setSelectedBatchLigandId(row.ligand_id);
      ui.setDockingResult(synthResult, firstPose?.pose_id ?? null);

      if (molstarInitialized) {
        await molstar.applyPoseCoords(
          firstPose.coords_centered,
          centroid,
          activeBatchLigandTopology,
          { isRedock: false, isExternalLigand: true, showCrystalReference: false, crystalRmsd: null }
        );
      }
      if (!batchSelectGuard.isCurrent(rowRev)) return null;
      if (studioInitialized && activeTab === 'studio') {
        await ensureStudioReady();
      }
      if (!batchSelectGuard.isCurrent(rowRev)) return null;
      await Promise.all([
        refreshInteractions(firstPose.coords_centered, row.ligand_id),
        refreshSequence(firstPose.coords_centered, row.ligand_id).catch(() => null),
        refreshDiagram2d(firstPose.coords_centered, row.ligand_id).catch(() => null),
      ]);
      if (!batchSelectGuard.isCurrent(rowRev)) return null;
      syncResidueLabels();
      updateMolstarPill();
      notifyBlenderStudioStale();
      bumpUiRevision();
      return synthResult;
    } catch (err) {
      if (batchSelectGuard.isCurrent(rowRev)) {
        reportError(err);
      }
      throw err;
    }
  }

  async function runBatchDocking(opts = {}) {
    try {
      ui.clearError();
      invalidatePendingStereoConfirm('starting batch docking', { showNotice: false });
      ui.setBatchBusy(true);
      const baseSpec = ui.getDockingSpec();
      const rawGridBox = opts.grid_box || opts.gridBox || baseSpec.grid_box;
      const ligandIds = opts.ligand_ids ?? opts.ligandIds ?? ui.getSelectedLigandIds();
      const cpCfg = ui.getBatchCheckpointConfig?.() || {};
      const mergedBatch = normalizeBatchDockingSpec({
        ...baseSpec,
        ...cpCfg,
        ...opts,
        complex_id: opts.complex_id ?? opts.complexId ?? activeComplex,
        ligand_ids: ligandIds,
        parallel_jobs:
          opts.parallel_jobs !== undefined
            ? opts.parallel_jobs
            : opts.parallelJobs !== undefined
              ? opts.parallelJobs
              : ui.getBatchParallelJobs?.() ?? null,
        grid_box: {
          center: rawGridBox.center,
          size: rawGridBox.size,
          padding_angstrom:
            rawGridBox.padding_angstrom ?? rawGridBox.paddingAngstrom ?? 4.0,
        },
      });
      const batchCtx = snapshotWorkContext();
      const batchRev = batchGuard.next();
      const report = await bridge.runBatchDocking(mergedBatch, {
        onProgress: (evt) => {
          if (!batchGuard.isCurrent(batchRev) || !isWorkContextCurrent(batchCtx, 'complex')) return;
          if (evt?.batch_id) activeBatchId = evt.batch_id;
          ui.setBatchProgress(evt);
        },
      });
      if (!batchGuard.isCurrent(batchRev) || !isWorkContextCurrent(batchCtx, 'complex')) {
        return report;
      }
      activeBatchReport = report;
      activeBatchId = report.batch_id;
      ui.setBatchReport(report);
      const topResult =
        report.results?.find((r) => isBatchRowPoseAvailable(r)) ||
        report.results?.[0] ||
        null;
      if (topResult) {
        await selectBatchLigand(topResult);
      } else {
        activeBatchRowFailed = null;
        syncAnalyzeLigandTargetGuard();
        activeBatchLigandId = null;
        activeBatchLigandTopology = null;
        activePose = null;
        activeInteractions = [];
        activeDiagram2dReport = null;
        ui.setInteractions([]);
        ui.setDiagram2dReport(null);
        if (molstarInitialized) await molstar.applyPoseCoords(null);
        if (studioInitialized) await engine.clearDockedLigandPose?.({ restoreCrystal: false });
        updateMolstarPill();
      }
      return report;
    } catch (err) {
      reportError(err);
      throw err;
    } finally {
      ui.setBatchBusy(false);
    }
  }

  async function cancelBatchDocking(batchId = activeBatchId) {
    try {
      return await bridge.cancelBatchDocking(batchId);
    } catch (err) {
      reportError(err);
      throw err;
    }
  }

  async function exportBatchResults(format = BatchExportFormat.Csv) {
    try {
      ui.clearError();
      if (!activeBatchId) {
        throw new Error('No batch screening report available to export.');
      }
      const out = await bridge.exportBatchResults(activeBatchId, format);
      await downloadBinaryFile(out.filename, out.mimeType, out.bytes);
      return out;
    } catch (err) {
      reportError(err);
      throw err;
    }
  }

  async function exportTab5AffinityResults(format = BatchExportFormat.AffinityCsv, target = null) {
    try {
      ui.clearError();
      if (target?.kind === 'batch') {
        const bid = target.batchId || activeBatchId;
        if (!bid) {
          throw new Error('No batch screening report available to export.');
        }
        const out = await bridge.exportBatchResults(bid, format);
        await downloadBinaryFile(out.filename, out.mimeType, out.bytes);
        return out;
      }
      if (target?.kind === 'run') {
        const rid = target.runId ?? activeDockingResult?.run_id;
        if (rid == null) {
          throw new Error('No active docking run available to export.');
        }
        const out = await bridge.exportRunAffinityResults(rid, format);
        await downloadBinaryFile(out.filename, out.mimeType, out.bytes);
        return out;
      }
      if (activeBatchId) {
        const out = await bridge.exportBatchResults(activeBatchId, format);
        await downloadBinaryFile(out.filename, out.mimeType, out.bytes);
        return out;
      }
      if (activeDockingResult?.run_id != null) {
        const out = await bridge.exportRunAffinityResults(activeDockingResult.run_id, format);
        await downloadBinaryFile(out.filename, out.mimeType, out.bytes);
        return out;
      }
      throw new Error('No active batch report or docking run available to export.');
    } catch (err) {
      reportError(err);
      throw err;
    }
  }

  function findBestMultiProteinCell(report) {
    if (!report || !Array.isArray(report.matrix_rows) || !Array.isArray(report.targets)) {
      return null;
    }
    for (const row of report.matrix_rows) {
      const bestCid = row.best_complex_id;
      if (!bestCid) continue;
      const targetReport = report.targets.find((t) => t.complex_id === bestCid);
      const ligandResult = targetReport?.results?.find(
        (r) => r.ligand_id === row.ligand_id && r.status === 'completed' && r.poses?.length > 0
      );
      if (targetReport && ligandResult) {
        return {
          matrixId: report.matrix_id,
          complexId: bestCid,
          ligandId: row.ligand_id,
          targetReport,
          ligandResult,
        };
      }
    }
    return null;
  }

  async function editMultiProteinTargetBox(complexId) {
    if (!complexId) return null;
    try {
      ui.clearError();
      if (activeTab !== 'docking') {
        await switchTab('docking');
      }
      if (activeComplex !== complexId) {
        await selectComplex(complexId);
      }
      if (!activeGridBox.visible) {
        await applyGridBox({ ...activeGridBox, visible: true }, { syncMode: false });
      }
      ui.openGridBoxEditor?.();
      return activeGridBox;
    } catch (err) {
      reportError(err);
      throw err;
    }
  }

  async function selectMultiProteinCell({ matrixId, complexId, ligandId, targetReport, ligandResult, report } = {}) {
    try {
      ui.clearError();
      if (!complexId || !ligandId) return null;
      const srcReport = report || activeMultiProteinReport;
      const resolvedTarget =
        targetReport ||
        (srcReport?.targets || []).find(
          (t) => String(t?.complex_id || '').toUpperCase() === String(complexId).toUpperCase()
        ) ||
        null;
      const resolvedLigand =
        ligandResult ||
        (resolvedTarget?.results || []).find((r) => r?.ligand_id === ligandId) ||
        null;
      if (!resolvedTarget || !resolvedLigand) return null;
      if (activeComplex !== complexId) {
        await selectComplex(complexId);
      }
      activeBatchReport = {
        batch_id: resolvedTarget.batch_id || matrixId || '',
        complex_id: complexId,
        status: resolvedTarget.status || 'completed',
        engine_mode: srcReport?.engine_mode || 'kite-apex-matrix',
        profile: srcReport?.profile,
        scoring_function: srcReport?.scoring_function,
        seed: srcReport?.seed,
        grid_box: resolvedTarget.grid_box || activeGridBox,
        ligand_centroid:
          Array.isArray(resolvedTarget.ligand_centroid) && resolvedTarget.ligand_centroid.length === 3
            ? resolvedTarget.ligand_centroid
            : activeLigandCentroid,
        total_ligands: resolvedTarget.total_ligands ?? (resolvedTarget.results?.length || 0),
        completed_ligands: resolvedTarget.completed_ligands ?? 0,
        failed_ligands: resolvedTarget.failed_ligands ?? 0,
        elapsed_ms: resolvedTarget.elapsed_ms ?? 0,
        results: Array.isArray(resolvedTarget.results) ? resolvedTarget.results : [],
      };
      activeBatchId = activeBatchReport.batch_id;
      if (resolvedTarget.grid_box) {
        await applyGridBox(
          { ...resolvedTarget.grid_box, visible: activeTab === 'docking' && activeGridBox.visible },
          { boxMode: resolvedTarget.box_source === 'blind' ? 'blind' : 'custom', syncMode: false }
        );
      }
      const res = await selectBatchLigand(resolvedLigand);
      if (srcReport) {
        ui.setMultiProteinReport?.(srcReport, `${complexId}::${ligandId}`);
      }
      return res;
    } catch (err) {
      reportError(err);
      throw err;
    }
  }

  async function resolveCampaignDryRun(opts = {}) {
    try {
      const baseSpec = ui.getDockingSpec();
      const rawTargets = Array.isArray(opts.targets)
        ? opts.targets
        : ui.getMultiProteinSelection?.() || [];
      const resolvedTargets = rawTargets.map((t) => {
        const cid = typeof t === 'string' ? t : t.complex_id;
        const mode = typeof t === 'string' ? 'auto' : t.box_mode || 'auto';
        const saved = receptorGridBoxes.get(cid) || null;
        const explicitBox =
          typeof t === 'object' && t.grid_box
            ? t.grid_box
            : mode === 'custom' && saved
              ? {
                  center: [...saved.center],
                  size: [...saved.size],
                  padding_angstrom: saved.padding_angstrom ?? 4.0,
                }
              : null;
        const explicitTargetLigs =
          typeof t === 'object' && Array.isArray(t.ligand_ids) && t.ligand_ids.length > 0
            ? [...t.ligand_ids]
            : null;
        return {
          complex_id: cid,
          box_mode: explicitBox ? 'custom' : mode,
          grid_box: explicitBox,
          padding_angstrom: explicitBox?.padding_angstrom ?? saved?.padding_angstrom ?? 4.0,
          ...(explicitTargetLigs ? { ligand_ids: explicitTargetLigs } : {}),
        };
      });
      const ligandIds = opts.ligand_ids ?? opts.ligandIds ?? ui.getSelectedLigandIds();
      const merged = normalizeMultiProteinBatchSpec({
        ...baseSpec,
        targets: resolvedTargets,
        ligand_ids: ligandIds,
        campaign: opts.campaign ?? null,
      });
      return await bridge.resolveCampaign(merged);
    } catch {
      return null;
    }
  }

  async function runMultiProteinBatchDocking(opts = {}) {
    try {
      ui.clearError();
      invalidatePendingStereoConfirm('starting multi-protein batch docking', { showNotice: false });
      ui.setMultiProteinBusy?.(true);
      const baseSpec = ui.getDockingSpec();
      const rawTargets = Array.isArray(opts.targets)
        ? opts.targets
        : ui.getMultiProteinSelection?.() || [];
      const resolvedTargets = rawTargets.map((t) => {
        const cid = typeof t === 'string' ? t : t.complex_id;
        const mode = typeof t === 'string' ? 'auto' : t.box_mode || 'auto';
        const saved = receptorGridBoxes.get(cid) || null;
        const explicitBox =
          typeof t === 'object' && t.grid_box
            ? t.grid_box
            : mode === 'custom' && saved
              ? {
                  center: [...saved.center],
                  size: [...saved.size],
                  padding_angstrom: saved.padding_angstrom ?? 4.0,
                }
              : null;
        const explicitTargetLigs =
          typeof t === 'object' && Array.isArray(t.ligand_ids) && t.ligand_ids.length > 0
            ? [...t.ligand_ids]
            : null;
        return {
          complex_id: cid,
          box_mode: explicitBox ? 'custom' : mode,
          grid_box: explicitBox,
          padding_angstrom: explicitBox?.padding_angstrom ?? saved?.padding_angstrom ?? 4.0,
          ...(explicitTargetLigs ? { ligand_ids: explicitTargetLigs } : {}),
        };
      });
      const ligandIds = opts.ligand_ids ?? opts.ligandIds ?? ui.getSelectedLigandIds();
      const cpCfg = ui.getBatchCheckpointConfig?.() || {};
      const merged = normalizeMultiProteinBatchSpec({
        ...baseSpec,
        ...cpCfg,
        ...opts,
        targets: resolvedTargets,
        ligand_ids: ligandIds,
        campaign: opts.campaign ?? null,
        parallel_jobs:
          opts.parallel_jobs !== undefined
            ? opts.parallel_jobs
            : opts.parallelJobs !== undefined
              ? opts.parallelJobs
              : ui.getBatchParallelJobs?.() ?? null,
      });
      const report = await bridge.runMultiProteinBatchDocking(merged, {
        onProgress: (evt) => {
          if (evt?.matrix_id) activeMultiProteinMatrixId = evt.matrix_id;
          ui.setMultiProteinProgress?.(evt);
        },
      });
      activeMultiProteinReport = report;
      activeMultiProteinMatrixId = report.matrix_id;
      for (const t of report.targets || []) {
        if (t?.complex_id && t?.grid_box) {
          receptorGridBoxes.set(t.complex_id, {
            center: [...t.grid_box.center],
            size: [...t.grid_box.size],
            padding_angstrom: Number(t.grid_box.padding_angstrom ?? 4.0),
            box_mode:
              t.box_source === 'blind' || t.box_source === 'blind_fallback'
                ? 'blind'
                : t.box_source === 'custom'
                  ? 'custom'
                  : 'auto',
          });
        }
      }
      ui.setMultiProteinTargetBoxes?.(receptorGridBoxes);
      const bestHit = findBestMultiProteinCell(report);
      ui.setMultiProteinReport?.(
        report,
        bestHit ? `${bestHit.complexId}::${bestHit.ligandId}` : null
      );
      if (bestHit) {
        await selectMultiProteinCell(bestHit);
      }
      const autoOutCfg = opts.campaign?.output || opts.output || null;
      if (autoOutCfg?.enabled && (report.completed_pairs || 0) > 0) {
        await exportMultiProteinCampaignBundle({
          matrixId: report.matrix_id,
          report,
          output: autoOutCfg,
          campaign: opts.campaign || report.campaign_snapshot || null,
          pickFolderIfEmpty: false,
        });
      }
      return report;
    } catch (err) {
      reportError(err);
      throw err;
    } finally {
      ui.setMultiProteinBusy?.(false);
    }
  }

  async function cancelMultiProteinBatchDocking(matrixId = activeMultiProteinMatrixId) {
    try {
      return await bridge.cancelBatchDocking(matrixId);
    } catch (err) {
      reportError(err);
      throw err;
    }
  }

  async function exportMultiProteinResults(format = BatchExportFormat.Csv) {
    try {
      ui.clearError();
      if (!activeMultiProteinMatrixId) {
        throw new Error('No multi-protein matrix report available to export.');
      }
      const out = await bridge.exportMultiProteinResults(activeMultiProteinMatrixId, format);
      await downloadBinaryFile(out.filename, out.mimeType, out.bytes, {
        filterName: format === BatchExportFormat.Xlsx ? 'Excel Workbook' : 'CSV Spreadsheet',
        extensions: [format === BatchExportFormat.Xlsx ? 'xlsx' : 'csv'],
      });
      return out;
    } catch (err) {
      reportError(err);
      throw err;
    }
  }

  async function exportMultiProteinCampaignBundle(opts = {}) {
    const matrixId = opts.matrixId || activeMultiProteinMatrixId;
    const report = opts.report || activeMultiProteinReport;
    if (!matrixId || !report) {
      throw new Error('No completed multi-protein campaign report available to export.');
    }
    const output = normalizeCampaignOutputConfig(
      opts.output || ui.getCampaignOutputConfig?.() || { enabled: true }
    );
    output.enabled = true;

    try {
      ui.clearError();
      if (opts.pickFolderIfEmpty && !output.output_dir) {
        const picked = await bridge.pickCampaignOutputDir();
        if (!picked) return null;
        output.output_dir = picked;
      }

      ui.setCampaignBundleStatus?.({
        text: 'Writing Top-1 PDB complexes, single SDF ligands, tables & scripts...',
        busy: true,
      });

      const bundleReport = await bridge.exportCampaignBundle({
        matrix_id: matrixId,
        output,
        campaign: opts.campaign || report.campaign_snapshot || null,
      });

      let extraFilesWritten = 0;
      const generatedMedia = new Map();
      const visualTargets = Array.isArray(bundleReport?.visual_targets)
        ? bundleReport.visual_targets
        : [];
      const want2d = Boolean(output.diagrams_2d_svg || output.diagrams_2d_png);
      const want3dMolstar = Boolean(output.renders_3d_molstar_png);
      const want3dStudio = Boolean(output.renders_3d_studio_png);
      const wantGlb = Boolean(output.export_glb);

      // 1) 2D pocket interaction diagrams (SVG & optional PNG)
      if (want2d && visualTargets.length > 0 && typeof bridge.getInteractionDiagram2d === 'function') {
        for (let i = 0; i < visualTargets.length; i += 1) {
          const vt = visualTargets[i];
          ui.setCampaignBundleStatus?.({
            text: `Rendering 2D interaction diagrams (${i + 1}/${visualTargets.length})...`,
            bundleDir: bundleReport.bundle_dir,
            busy: true,
          });
          try {
            const d2 = await bridge.getInteractionDiagram2d(vt.complex_id, {
              ligandId: vt.ligand_id,
              centeredCoords: vt.pose_coords_centered,
            });
            if (!d2) continue;
            const svg = renderInteractionDiagram2dSvg(d2, {
              themeId: output.diagram_2d_theme || 'nature-mineral',
              isExport: true,
              prefix: `kd2_${i}`,
            });
            const entryMedia = generatedMedia.get(vt.safe_stem) || {};
            if (output.diagrams_2d_svg && svg) {
              const svgBytes = new TextEncoder().encode(svg);
              const rel = `04_diagrams_2d/${vt.safe_stem}_2d.svg`;
              await bridge.writeCampaignBundleArtifact({
                bundle_dir: bundleReport.bundle_dir,
                rel_path: rel,
                category: 'diagram_2d_svg',
                content_base64: uint8ArrayToBase64(svgBytes),
              });
              entryMedia.diagramSvg = rel;
              extraFilesWritten += 1;
            }
            if (output.diagrams_2d_png && svg && typeof svgMarkupToPngBytes === 'function') {
              const pngBytes = await svgMarkupToPngBytes(svg, { scale: 2 });
              if (pngBytes?.length) {
                const rel = `04_diagrams_2d/${vt.safe_stem}_2d.png`;
                await bridge.writeCampaignBundleArtifact({
                  bundle_dir: bundleReport.bundle_dir,
                  rel_path: rel,
                  category: 'diagram_2d_png',
                  content_base64: uint8ArrayToBase64(pngBytes),
                });
                entryMedia.diagramPng = rel;
                extraFilesWritten += 1;
              }
            }
            generatedMedia.set(vt.safe_stem, entryMedia);
          } catch {
            // Continue packaging remaining targets cleanly
          }
        }
      }

      // 2) 3D visual snapshots (Mol* PNG, Studio Path-Traced PNG, 3D .glb)
      // Always renders each unique (protein, ligand) pair cleanly with Matte Clay surface cutaway,
      // contacting pocket sticks, H-bonds, and crisp contacting residue labels (restored in finally).
      if ((want3dMolstar || want3dStudio || wantGlb) && visualTargets.length > 0) {
        const prevTab = activeTab;
        const prevComplex = activeComplex;
        const prevAppearance = normalizeSceneAppearance(activeSceneAppearance);
        const prevLabelCfg = normalizeResidueLabelConfig(activeResidueLabelConfig);
        const prevGridVisible = Boolean(activeGridBox.visible);
        const prevMaxSamples = Number(engine?.maxSamples) || TARGET_SAMPLES;
        const wantClaySurface = output.renders_3d_clay_surface !== false;
        const sssPresetId = output.renders_3d_sss_preset || 'warm-beeswax';
        const wantContactLabels = output.renders_3d_contact_labels !== false;

        const waitFrames = (n = 3) =>
          new Promise((resolve) => {
            const step = (rem) => {
              if (rem <= 0) resolve();
              else requestAnimationFrame(() => step(rem - 1));
            };
            step(n);
          });

        const baseExportApp = wantClaySurface
          ? applySssSurfacePresetToAppearance(prevAppearance, sssPresetId, {
              applyVisibility: true,
              preserveLighting: false,
            })
          : mergeRepresentationsIntoAppearance(prevAppearance, {
              cartoon: true,
              surface: false,
              pocket: true,
              ligand: true,
              crystalLigand: false,
              hbonds: true,
              metals: true,
            });
        const exportAppearance = normalizeSceneAppearance({
          ...baseExportApp,
          ligandStyle: 'sticks',
          includeLabels: wantContactLabels,
          components: {
            ...baseExportApp.components,
            crystalLigand: { ...baseExportApp.components.crystalLigand, visible: false },
            pocket: { ...baseExportApp.components.pocket, visible: true },
            ligand: { ...baseExportApp.components.ligand, visible: true },
            hbonds: { ...baseExportApp.components.hbonds, visible: true },
          },
          viewOptics: wantClaySurface
            ? {
                ...normalizeViewOptics(baseExportApp.viewOptics),
                sliceMode: 'view-plane',
                sliceOffset: 0.5,
                sliceAffectAtoms: false,
                fogEnabled: false,
              }
            : normalizeViewOptics(baseExportApp.viewOptics),
        });

        try {
          activeGridBox.visible = false;
          if (wantContactLabels) {
            setResidueLabelConfig({
              scope: 'interacting',
              format: prevLabelCfg.format || 'title3_num',
              style: 'pill',
              fontSize: 13,
              color: '#16202e',
              showInStudio: true,
            });
          } else {
            setResidueLabelConfig({ scope: 'off', showInStudio: false });
          }

          for (let i = 0; i < visualTargets.length; i += 1) {
            const vt = visualTargets[i];
            ui.setCampaignBundleStatus?.({
              text: `Capturing 3D figures (${i + 1}/${visualTargets.length}): ${vt.complex_id} × ${vt.ligand_name}...`,
              bundleDir: bundleReport.bundle_dir,
              busy: true,
            });
            const entryMedia = generatedMedia.get(vt.safe_stem) || {};
            try {
              const targetReport = (report.targets || []).find(
                (t) => String(t?.complex_id || '').toUpperCase() === String(vt.complex_id).toUpperCase()
              );
              const ligandResult = (targetReport?.results || []).find(
                (r) => r?.ligand_id === vt.ligand_id
              );
              if (!targetReport || !ligandResult) continue;

              // Always switch to Analyze tab first so Mol* canvas is visible and docking GridBox is hidden
              if (activeTab !== 'analyze') {
                await switchTab('analyze');
              }
              await selectMultiProteinCell({
                matrixId,
                complexId: vt.complex_id,
                ligandId: vt.ligand_id,
                targetReport,
                ligandResult,
                report,
              });
              await updateSceneAppearance(exportAppearance);
              if (exportAppearance.components?.surface?.visible) {
                await refreshSurfaceMetrics({ force: true }).catch(() => null);
              }
              syncResidueLabels();

              if (molstarInitialized) {
                await molstar.setGridBox({
                  center: activeGridBox.center,
                  size: activeGridBox.size,
                  visible: false,
                });
                molstar.focusLigand?.({ durationMs: 0, extraRadius: 7.5 });
                await molstar.flushViewOpticsClip?.();
                await waitFrames(3);
                molstar._renderResidueLabels?.();
              }
              const focusedMolstarSnap = molstarInitialized
                ? molstar.getCameraSnapshot(activeLigandCentroid)
                : null;

              if (want3dMolstar && molstarInitialized && molstar.canvasEl) {
                const dataUrl =
                  molstar.exportPngDataUrl?.({
                    includeLabels: wantContactLabels,
                    backgroundHex: exportAppearance.backgroundHex || '#ffffff',
                  }) || molstar.canvasEl.toDataURL('image/png');
                if (dataUrl && dataUrl.includes(',')) {
                  const rel = `05_renders_3d/${vt.safe_stem}_molstar.png`;
                  await bridge.writeCampaignBundleArtifact({
                    bundle_dir: bundleReport.bundle_dir,
                    rel_path: rel,
                    category: 'render_3d_molstar',
                    content_base64: dataUrl.slice(dataUrl.indexOf(',') + 1),
                  });
                  entryMedia.molstarPng = rel;
                  extraFilesWritten += 1;
                }
              }

              if (want3dStudio || wantGlb) {
                // Force Studio to load THIS exact complex + ligand pose + Beige SSS Clay + AO Shadows
                hasSyncedCamera = false;
                studioLoadedPoseKey = null;
                studioAppliedAppearanceJson = '';
                engine.setMaxSamples?.(48);
                await switchTab('studio', { cameraSnapshot: focusedMolstarSnap });
                await ensureStudioReady({ cameraSnapshot: focusedMolstarSnap });
                if (exportAppearance.components?.surface?.visible) {
                  await refreshSurfaceMetrics({ force: false }).catch(() => null);
                }
                if (focusedMolstarSnap) {
                  const engCentroid = engine.getLigandCentroid?.();
                  const exactSnap =
                    molstarInitialized && Array.isArray(engCentroid)
                      ? molstar.getCameraSnapshot(engCentroid)
                      : focusedMolstarSnap;
                  await engine.applyCameraSnapshot(exactSnap || focusedMolstarSnap);
                }
                await engine.setViewOptics?.(exportAppearance.viewOptics, { replace: true });
                syncResidueLabels();

                // Wait for full path-trace convergence + Intel OIDN denoising so SSS clay is silky smooth
                const deadline = Date.now() + 24000;
                while (Date.now() < deadline) {
                  const st = engine.getState?.();
                  if (st?.complete && (!st?.useOidn || st?.oidnComplete || st?.oidnError)) break;
                  await new Promise((r) => setTimeout(r, 140));
                }
                await waitFrames(3);

                if (want3dStudio) {
                  const dataUrl = engine.exportPngDataUrl?.();
                  if (dataUrl && dataUrl.includes(',')) {
                    const rel = `05_renders_3d/${vt.safe_stem}_studio.png`;
                    await bridge.writeCampaignBundleArtifact({
                      bundle_dir: bundleReport.bundle_dir,
                      rel_path: rel,
                      category: 'render_3d_studio',
                      content_base64: dataUrl.slice(dataUrl.indexOf(',') + 1),
                    });
                    entryMedia.studioPng = rel;
                    extraFilesWritten += 1;
                  }
                }
                if (wantGlb && typeof engine.exportGlbBlob === 'function') {
                  const glbBlob = await engine.exportGlbBlob({ includeAllComponents: false });
                  const glbBytes = new Uint8Array(await glbBlob.arrayBuffer());
                  if (glbBytes.length > 0) {
                    const rel = `05_renders_3d/${vt.safe_stem}.glb`;
                    await bridge.writeCampaignBundleArtifact({
                      bundle_dir: bundleReport.bundle_dir,
                      rel_path: rel,
                      category: 'model_3d_glb',
                      content_base64: uint8ArrayToBase64(glbBytes),
                    });
                    entryMedia.glb = rel;
                    extraFilesWritten += 1;
                  }
                }
              }
            } catch {
              // Continue packaging remaining 3D targets
            }
            generatedMedia.set(vt.safe_stem, entryMedia);
          }
        } finally {
          engine.setMaxSamples?.(prevMaxSamples);
          activeGridBox.visible = prevGridVisible;
          setResidueLabelConfig(prevLabelCfg);
          await updateSceneAppearance(prevAppearance).catch(() => {});
          if (activeTab !== prevTab) {
            await switchTab(prevTab).catch(() => {});
          }
          const bestHit = findBestMultiProteinCell(report);
          if (bestHit && (activeComplex !== bestHit.complexId || activeBatchLigandId !== bestHit.ligandId)) {
            await selectMultiProteinCell({ ...bestHit, report }).catch(() => {});
          } else if (prevComplex && activeComplex !== prevComplex) {
            await selectComplex(prevComplex).catch(() => {});
          }
        }
      }

      // 3) Self-contained offline HTML report with selectivity table & 2D/3D gallery
      if (output.html_report) {
        const html = buildCampaignReportHtml({ report, bundleReport, generatedMedia });
        const htmlBytes = new TextEncoder().encode(html);
        await bridge.writeCampaignBundleArtifact({
          bundle_dir: bundleReport.bundle_dir,
          rel_path: '00_summary/REPORT.html',
          category: 'html_report',
          content_base64: uint8ArrayToBase64(htmlBytes),
        });
        extraFilesWritten += 1;
      }

      const totalCount = (bundleReport.total_files || 0) + extraFilesWritten;
      ui.setCampaignBundleStatus?.({
        text: `✓ Output folder saved (${totalCount} files)`,
        bundleDir: bundleReport.bundle_dir,
        busy: false,
        kind: 'ok',
      });
      return { ...bundleReport, total_files: totalCount };
    } catch (err) {
      ui.setCampaignBundleStatus?.({
        text: `Output export failed: ${err?.message || String(err)}`,
        busy: false,
        kind: 'err',
      });
      reportError(err);
      throw err;
    }
  }

  const affinityController = createAffinityController({
    bridge,
    getComplexId: () => activeComplex,
    getDockingConfig: () => ui.getDockingConfig(),
    getDockingResult: () => activeDockingResult,
    getBatchId: () => activeBatchId,
    getActiveLigandId: () => activeBatchLigandId,
  });

  async function runApexRescore(opts = {}) {
    const ctx = snapshotWorkContext();
    const rev = rescoreGuard.next();
    const capturedRunId = activeDockingResult?.run_id ?? null;
    const capturedLigId = activeBatchLigandId;
    const fromTab5 = Boolean(opts?.fromTab5);
    activeRescoreOp = { rev, fromTab5 };
    let failed = false;
    let errorMessage = '';
    try {
      ui.clearError();
      ui.setRescoreBusy?.(true);
      if (fromTab5) {
        ui.setTab5Busy?.(true, 'Starting Boltz-2 GPU Rescore...', { action: 'rescore_active' });
      }
      const report = await affinityController.runApexRescore(opts, {
        onProgress: (evt) => {
          if (fromTab5 && rescoreGuard.isCurrent(rev) && isWorkContextCurrent(ctx, 'complex')) {
            ui.setTab5Progress?.(evt);
          }
        },
      });
      if (
        report?.updated_run &&
        rescoreGuard.isCurrent(rev) &&
        isWorkContextCurrent(ctx, 'complex') &&
        activeDockingResult?.run_id === capturedRunId
      ) {
        await applyCompletedDockingResult(report.updated_run, {
          dockedLigIdOverride: capturedLigId,
          preserveRescoreGuard: true,
        });
      }
      return report;
    } catch (err) {
      failed = true;
      errorMessage = err?.message || String(err);
      if (!rescoreGuard.isCurrent(rev) || !isWorkContextCurrent(ctx, 'complex')) {
        return null;
      }
      reportError(err);
      throw err;
    } finally {
      if (rescoreGuard.isCurrent(rev) && isWorkContextCurrent(ctx, 'complex')) {
        activeRescoreOp = null;
        ui.setRescoreBusy?.(false);
        if (fromTab5) {
          ui.setTab5Busy?.(false, '', failed ? { failed: true, errorMessage } : {});
        }
      }
    }
  }

  async function runBatchRescoreTop(opts = {}) {
    const ctx = snapshotWorkContext();
    const rev = batchGuard.next();
    try {
      ui.clearError();
      ui.setBatchBusy(true);
      const report = await affinityController.runBatchRescoreTop(opts, {
        onProgress: (evt) => {
          if (!batchGuard.isCurrent(rev) || !isWorkContextCurrent(ctx, 'complex')) return;
          if (evt?.batch_id) activeBatchId = evt.batch_id;
          ui.setBatchProgress(evt);
        },
      });
      if (!batchGuard.isCurrent(rev) || !isWorkContextCurrent(ctx, 'complex')) {
        return null;
      }
      if (report) {
        activeBatchReport = report;
        activeBatchId = report.batch_id;
        ui.setBatchReport(report);
        const topResult =
          report.results?.find((r) => r.status === 'completed' && r.poses?.length > 0) ||
          report.results?.[0] ||
          null;
        if (topResult) {
          await selectBatchLigand(topResult);
        }
      }
      return report;
    } catch (err) {
      if (batchGuard.isCurrent(rev) && isWorkContextCurrent(ctx, 'complex')) reportError(err);
      throw err;
    } finally {
      if (batchGuard.isCurrent(rev) && isWorkContextCurrent(ctx, 'complex')) {
        ui.setBatchBusy(false);
      }
    }
  }

  async function comparePoses(opts = {}) {
    const ctx = snapshotWorkContext();
    const rev = poseCompareGuard.next();
    activePoseCompareRev = rev;
    const isStillCurrent = () =>
      poseCompareGuard.isCurrent(rev) &&
      isWorkContextCurrent(ctx, 'complex') &&
      ctx.runId === (activeDockingResult?.run_id ?? null);
    try {
      ui.clearError();
      ui.setPoseComparisonBusy?.(true);
      const report = await affinityController.comparePoses(opts);
      if (!isStillCurrent()) {
        return activePoseComparisonReport;
      }
      activePoseComparisonReport = report || null;
      ui.setPoseComparisonReport?.(activePoseComparisonReport);
      return activePoseComparisonReport;
    } catch (err) {
      if (!isStillCurrent()) {
        return activePoseComparisonReport;
      }
      reportError(err);
      throw err;
    } finally {
      if (isStillCurrent()) {
        activePoseCompareRev = null;
        ui.setPoseComparisonBusy?.(false);
      }
    }
  }

  async function runTab5ApexPlus(opts = {}) {
    const ctx = snapshotWorkContext();
    const rev = tab5OpGuard.next();
    activeTab5Op = { rev, kind: 'apex' };
    let failed = false;
    let errorMessage = '';
    try {
      ui.clearError();
      const pipeline = opts.pipeline === 'dock_native' ? 'dock_native' : 'dock';
      const profile = pipeline === 'dock_native' ? 'apex' : opts.profile || 'apex_plus';
      const startLabel =
        pipeline === 'dock_native'
          ? 'Starting KITE3 Native + Affinity...'
          : `Starting ${profile} + Affinity...`;
      ui.setTab5Busy?.(true, startLabel, { action: 'apex' });
      const aff = opts.affinity || ui.getTab5AffinityConfig?.() || { enabled: true };
      if (opts.scope === 'batch') {
        return await runBatchDocking({
          pipeline,
          profile,
          affinity: { ...aff, enabled: true },
        });
      }
      return await runDocking({
        pipeline,
        profile,
        affinity: { ...aff, enabled: true },
      });
    } catch (err) {
      failed = true;
      errorMessage = err?.message || String(err);
      if (tab5OpGuard.isCurrent(rev) && isWorkContextCurrent(ctx, 'complex')) reportError(err);
      throw err;
    } finally {
      if (tab5OpGuard.isCurrent(rev) && isWorkContextCurrent(ctx, 'complex')) {
        activeTab5Op = null;
        ui.setTab5Busy?.(false, '', failed ? { failed: true, errorMessage } : {});
      }
    }
  }

  async function runTab5UniversalScoreBatch(opts = {}) {
    const ctx = snapshotWorkContext();
    const rev = tab5OpGuard.next();
    activeTab5Op = { rev, kind: 'universal' };
    let failed = false;
    let errorMessage = '';
    try {
      ui.clearError();
      ui.setTab5Busy?.(true, 'Starting Score Batch...', { action: 'universal' });
      const report = await affinityController.runUniversalScoreBatch(opts, {
        onProgress: (evt) => {
          if (tab5OpGuard.isCurrent(rev) && isWorkContextCurrent(ctx, 'complex')) {
            ui.setTab5Progress?.(evt);
          }
        },
      });
      if (!tab5OpGuard.isCurrent(rev) || !isWorkContextCurrent(ctx, 'complex')) {
        return null;
      }
      ui.setTab5UniversalBatchReport?.(report);
      return report;
    } catch (err) {
      failed = true;
      errorMessage = err?.message || String(err);
      if (!tab5OpGuard.isCurrent(rev) || !isWorkContextCurrent(ctx, 'complex')) {
        return null;
      }
      reportError(err);
      throw err;
    } finally {
      if (tab5OpGuard.isCurrent(rev) && isWorkContextCurrent(ctx, 'complex')) {
        activeTab5Op = null;
        ui.setTab5Busy?.(false, '', failed ? { failed: true, errorMessage } : {});
      }
    }
  }

  async function runTab5Kite2Diffusion(opts = {}) {
    const ctx = snapshotWorkContext();
    const rev = tab5OpGuard.next();
    activeTab5Op = { rev, kind: 'kite2' };
    let failed = false;
    let errorMessage = '';
    try {
      ui.clearError();
      ui.setTab5Busy?.(true, 'Starting kite2 Diffusion...', { action: 'kite2' });
      const baseSpec = ui.getDockingSpec();
      const report = await affinityController.runApexSupport(
        {
          ...opts,
          grid_box: opts.grid_box || baseSpec.grid_box || activeGridBox,
          prep: baseSpec.prep,
        },
        {
          onProgress: (evt) => {
            if (tab5OpGuard.isCurrent(rev) && isWorkContextCurrent(ctx, 'complex')) {
              ui.setTab5Progress?.(evt);
            }
          },
        }
      );
      if (!tab5OpGuard.isCurrent(rev) || !isWorkContextCurrent(ctx, 'complex')) {
        return null;
      }
      if (report?.updated_run) {
        await applyCompletedDockingResult(report.updated_run);
      }
      ui.setTab5ApexSupportReport?.(report);
      return report;
    } catch (err) {
      failed = true;
      errorMessage = err?.message || String(err);
      if (!tab5OpGuard.isCurrent(rev) || !isWorkContextCurrent(ctx, 'complex')) {
        return null;
      }
      reportError(err);
      throw err;
    } finally {
      if (tab5OpGuard.isCurrent(rev) && isWorkContextCurrent(ctx, 'complex')) {
        activeTab5Op = null;
        ui.setTab5Busy?.(false, '', failed ? { failed: true, errorMessage } : {});
      }
    }
  }

  async function runTab5ExternalDocker(opts = {}) {
    const ctx = snapshotWorkContext();
    const rev = tab5OpGuard.next();
    activeTab5Op = { rev, kind: 'docker' };
    let failed = false;
    let errorMessage = '';
    try {
      ui.clearError();
      ui.setTab5Busy?.(true, 'Starting External Docker...', { action: 'docker' });
      const baseSpec = ui.getDockingSpec();
      const report = await affinityController.runExternalDockerAffinity(
        {
          ...opts,
          grid_box: opts.grid_box || baseSpec.grid_box || activeGridBox,
          prep: baseSpec.prep,
        },
        {
          onProgress: (evt) => {
            if (tab5OpGuard.isCurrent(rev) && isWorkContextCurrent(ctx, 'complex')) {
              ui.setTab5Progress?.(evt);
            }
          },
        }
      );
      if (!tab5OpGuard.isCurrent(rev) || !isWorkContextCurrent(ctx, 'complex')) {
        return null;
      }
      if (report?.updated_run) {
        await applyCompletedDockingResult(report.updated_run);
      }
      return report;
    } catch (err) {
      failed = true;
      errorMessage = err?.message || String(err);
      if (!tab5OpGuard.isCurrent(rev) || !isWorkContextCurrent(ctx, 'complex')) {
        return null;
      }
      reportError(err);
      throw err;
    } finally {
      if (tab5OpGuard.isCurrent(rev) && isWorkContextCurrent(ctx, 'complex')) {
        activeTab5Op = null;
        ui.setTab5Busy?.(false, '', failed ? { failed: true, errorMessage } : {});
      }
    }
  }

  async function evaluateTab5Benchmark(opts = {}) {
    const ctx = snapshotWorkContext();
    const rev = tab5OpGuard.next();
    activeTab5Op = { rev, kind: 'validate' };
    let failed = false;
    let errorMessage = '';
    try {
      ui.clearError();
      ui.setTab5Busy?.(true, 'Evaluating benchmark stats...', { action: 'validate' });
      const report = await affinityController.evaluateAffinityBenchmark(opts);
      if (!tab5OpGuard.isCurrent(rev) || !isWorkContextCurrent(ctx, 'complex')) {
        return null;
      }
      ui.setTab5ValidationReport?.(report);
      return report;
    } catch (err) {
      failed = true;
      errorMessage = err?.message || String(err);
      if (tab5OpGuard.isCurrent(rev) && isWorkContextCurrent(ctx, 'complex')) {
        // Clear any stale benchmark stats so failed evaluation never shows old figures (KS-21).
        ui.setTab5ValidationReport?.(null, { failed: true, errorMessage });
        reportError(err);
      }
      throw err;
    } finally {
      if (tab5OpGuard.isCurrent(rev) && isWorkContextCurrent(ctx, 'complex')) {
        activeTab5Op = null;
        ui.setTab5Busy?.(false, '', failed ? { failed: true, errorMessage } : {});
      }
    }
  }

  async function focusTab5TelemetryTarget(target) {
    if (!target) return null;
    try {
      if (target.ligand_id && activeBatchReport?.results?.length) {
        const row = activeBatchReport.results.find(
          (r) =>
            r.ligand_id === target.ligand_id ||
            (target.compound_id &&
              String(r.ligand_name || '').toLowerCase() ===
                String(target.compound_id).toLowerCase())
        );
        if (row) {
          await selectBatchLigand(row);
          if (target.pose_id != null && Number(target.pose_id) !== Number(activePose?.pose_id)) {
            await selectPose(Number(target.pose_id)).catch(() => null);
          }
          focusLigand();
          return row;
        }
      }
      if (
        target.pose_id != null &&
        activeDockingResult?.poses?.some((p) => Number(p.pose_id) === Number(target.pose_id))
      ) {
        await selectPose(Number(target.pose_id));
        focusLigand();
      }
      return null;
    } catch (err) {
      reportError(err);
      return null;
    }
  }

  async function selectPose(poseId) {
    try {
      ui.clearError();
      if (!activeDockingResult?.poses?.length) {
        throw new Error('No docking poses available; run docking first.');
      }
      const pose = activeDockingResult.poses.find((p) => p.pose_id === Number(poseId));
      if (!pose) {
        throw new Error(`Pose #${poseId} not found`);
      }
      activePose = pose;
      invalidateWorkContext('pose');
      if (activeSuperposeResult?.mode === 'pocket_5a') {
        void clearSuperpose({
          statusMessage: 'Active pose changed — click Align & Overlay to refresh Pocket 5 Å alignment.',
        });
      }
      ui.setSelectedPoseId(pose.pose_id);

      const overlayOpts = getPoseOverlayOptions(pose, activeDockingResult);
      if (molstarInitialized) {
        await molstar.applyPoseCoords(
          pose.coords_centered,
          activeLigandCentroid,
          activeBatchLigandTopology,
          overlayOpts
        );
        if (activeSceneAppearance.ligandStyle === 'surface') {
          void refreshLigandSurfaceMesh();
        }
      }
      const analyzeCrystal =
        activeAnalyzeLigandTarget === 'crystal' && isRedockingPose(pose, activeDockingResult);
      const analyzeCoords = analyzeCrystal ? null : pose.coords_centered;
      const analyzeLigId = analyzeCrystal ? null : activeBatchLigandId;
      const [interactions] = await Promise.all([
        refreshInteractions(analyzeCoords, analyzeLigId),
        refreshSequence(analyzeCoords, analyzeLigId).catch(() => null),
        refreshDiagram2d(analyzeCoords, analyzeLigId).catch(() => null),
      ]);

      if (studioInitialized && activeTab === 'studio') {
        await engine.setLigandPoseStatic(pose.coords_centered, pose.affinity_kcal, {
          runId: activeDockingResult.run_id,
          poseId: pose.pose_id,
          ligandId: activeBatchLigandId,
          checksumOk: true,
          ligandTopology: activeBatchLigandTopology,
          isRedock: overlayOpts.isRedock,
          showCrystalReference: overlayOpts.showCrystalReference,
          crystalRmsd: overlayOpts.crystalRmsd,
        });
        studioLoadedPoseKey = `${activeDockingResult.run_id}:${activeBatchLigandId ?? 'native'}:${pose.pose_id}:${overlayOpts.isRedock ? 1 : 0}`;
      } else {
        studioLoadedPoseKey = null;
      }

      syncResidueLabels();
      updateMolstarPill();
      notifyBlenderStudioStale();
      bumpUiRevision();
      return { pose, interactions };
    } catch (err) {
      reportError(err);
      throw err;
    }
  }

  function resolveEffectiveLigandColor(appearance = activeSceneAppearance) {
    return String(appearance?.components?.ligand?.color || '#d97706').trim().toLowerCase();
  }

  async function refreshLigandSurfaceMesh() {
    if (!molstarInitialized || !activeComplex) return false;
    const wantsSurface =
      activeSceneAppearance?.ligandStyle === 'surface' &&
      activeSceneAppearance?.components?.ligand?.visible !== false;
    if (!wantsSurface) {
      ligandSurfaceReqSeq += 1;
      await molstar.clearLigandSurfaceMesh?.();
      return false;
    }
    const ligSurfMode = activeSceneAppearance.ligandSurfaceMode === 'vdw' ? 'vdw' : 'ses';
    const colorMode =
      activeSceneAppearance.components?.ligand?.colorMode === 'uniform'
        ? 'uniform'
        : (activeSceneAppearance.ligandSurfaceColorMode || 'polarity');
    const uniformColor = resolveEffectiveLigandColor(activeSceneAppearance);
    const opacity = Math.min(
      Number(activeSceneAppearance.components?.ligand?.opacity ?? 1.0),
      Number(activeSceneAppearance.ligandSurfaceOpacity ?? 1.0)
    );
    const vo = normalizeViewOptics(activeSceneAppearance?.viewOptics);
    let ligSliceNormal = [0, 0, 1];
    if (vo.sliceMode === 'plane-x') ligSliceNormal = [1, 0, 0];
    else if (vo.sliceMode === 'plane-y') ligSliceNormal = [0, 1, 0];
    else if (vo.sliceMode === 'view-plane' || vo.sliceMode === 'view-slab' || vo.sliceMode === 'pocket-sphere') {
      const snap = molstar.getCameraSnapshot?.(activeLigandCentroid);
      if (snap?.position && snap?.target) {
        const fx = snap.target[0] - snap.position[0];
        const fy = snap.target[1] - snap.position[1];
        const fz = snap.target[2] - snap.position[2];
        const len = Math.hypot(fx, fy, fz) || 1;
        ligSliceNormal = [-fx / len, -fy / len, -fz / len];
      }
    }
    const ligRustSliceMode = vo.sliceMode === 'none'
      ? null
      : vo.sliceMode === 'view-slab'
        ? 'slab'
        : vo.sliceMode === 'pocket-sphere'
          ? 'sphere'
          : 'plane';
    const poseKey = activePose
      ? `${activeDockingResult?.run_id ?? 0}:${activePose.pose_id}:${activePose.coords_centered?.length || 0}`
      : 'crystal';
    const sliceKey = vo.sliceMode !== 'none'
      ? `|sl:${vo.sliceMode}:${vo.sliceOffset}:${vo.sliceThickness}:${vo.sliceInvert ? 1 : 0}`
      : '';
    const key = `${activeComplex}|${ligSurfMode}|${activeBatchLigandId || 'native'}|${poseKey}${sliceKey}`;

    if (cachedLigandMeshChunk && cachedLigandMeshKey === key) {
      return await molstar.setLigandSurfaceMesh?.(cachedLigandMeshChunk, {
        centroid: activeLigandCentroid,
        colorMode,
        uniformColor,
        opacity,
      });
    }
    if (typeof bridge.computeMolecularSurface !== 'function') {
      return false;
    }
    const ligTarget = resolveActiveAnalyzeLigandRequest();
    if (ligTarget.requires_target_selection || !ligTarget.has_valid_ligand) {
      cachedLigandMeshKey = null;
      cachedLigandMeshChunk = null;
      if (molstarInitialized) {
        await molstar.setLigandSurfaceMesh?.(null);
      }
      return false;
    }
    const seq = ++ligandSurfaceReqSeq;
    try {
      const chunk = await bridge.computeMolecularSurface({
        complex_id: activeComplex,
        scope: 'ligand',
        mode: ligSurfMode,
        probe_radius: ligSurfMode === 'vdw' ? 0.0 : 1.4,
        resolution: 0.22,
        carve_mode: 'none',
        centered_ligand_coords: ligTarget.centered_ligand_coords,
        ligand_id: ligTarget.ligand_id,
        ligand_target_mode: ligTarget.ligand_target_mode,
        smooth_passes: 6,
        slice_mode: ligRustSliceMode,
        slice_normal: ligRustSliceMode ? ligSliceNormal : null,
        slice_center: [0, 0, 0],
        slice_offset: vo.sliceOffset,
        slice_thickness: vo.sliceThickness,
        slice_invert: Boolean(vo.sliceInvert),
      });
      if (seq !== ligandSurfaceReqSeq || !chunk?.positions?.length || !chunk?.indices?.length) {
        return false;
      }
      cachedLigandMeshKey = key;
      cachedLigandMeshChunk = chunk;
      return await molstar.setLigandSurfaceMesh?.(chunk, {
        centroid: activeLigandCentroid,
        colorMode,
        uniformColor,
        opacity,
      });
    } catch (err) {
      console.warn('[KiteStudio] refreshLigandSurfaceMesh failed:', err);
      return false;
    }
  }

  async function updateSceneAppearance(
    nextAppearance,
    { syncMolstar = true, syncStudio = true, fromAutoRedock = false } = {}
  ) {
    try {
      ui.clearError?.();
      const normalized = normalizeSceneAppearance(nextAppearance);
      if (!fromAutoRedock && normalized.ligandStyle !== activeSceneAppearance.ligandStyle) {
        ligandStyleManuallyChosen = true;
        ligandStyleAutoRedock = false;
      }
      if (
        !fromAutoRedock &&
        String(normalized.components?.ligand?.color || '').toLowerCase() !==
          String(activeSceneAppearance.components?.ligand?.color || '').toLowerCase()
      ) {
        ligandColorManuallyChosen = true;
        ligandColorAutoRedock = false;
      }
      const prevOverlay = showCrystalOverlay;
      showCrystalOverlay = Boolean(normalized.components?.crystalLigand?.visible ?? true);
      activeSceneAppearance = normalized;
      activePreset = activeSceneAppearance.presetId;
      if (activeSceneAppearance.presetId === 'active-scene') {
        lastActiveSceneAppearance = normalizeSceneAppearance(activeSceneAppearance);
      }
      ui.setCrystalOverlayVisible?.(showCrystalOverlay);
      ui.setSceneAppearance(activeSceneAppearance);
      const hasLigAtoms = Boolean(
        activePose?.coords_centered?.length ||
          activeLoadedPayload?.parsedComplex?.ligand_atoms?.length ||
          Number(activeReceptorPrep?.ligand_atoms || 0) > 0
      );
      ui.setStudioSceneContext?.({
        hasStructure: Boolean(activeComplex && activeLoadedPayload),
        hasLigandAtoms: hasLigAtoms,
      });
      if (syncMolstar && molstarInitialized) {
        const sciForMolstar = extractScientificAppearanceForMolstar(activeSceneAppearance);
        if (typeof molstar.applySceneAppearance === 'function') {
          await molstar.applySceneAppearance(sciForMolstar);
        } else {
          await molstar.setRepresentations?.(extractRepresentationsFromAppearance(sciForMolstar));
        }
        if (prevOverlay !== showCrystalOverlay && activePose) {
          const overlayOpts = getPoseOverlayOptions(activePose, activeDockingResult);
          await molstar.setShowCrystalReference?.(overlayOpts.showCrystalReference);
        }
        void refreshLigandSurfaceMesh();
      }
      if (syncStudio && studioInitialized) {
        const targetJson = JSON.stringify(activeSceneAppearance);
        if (studioAppliedAppearanceJson !== targetJson) {
          await engine.setSceneAppearance?.(activeSceneAppearance, { resetCamera: false });
          studioAppliedAppearanceJson = targetJson;
        }
      }
      syncResidueLabels();
      const effNow = resolveEffectiveStudioAppearance(activeSceneAppearance, { forEngine: false });
      if (effNow.scientificScalesAllowed && effNow.components?.surface?.visible) {
        void refreshSurfaceMetrics();
      }
      notifyBlenderStudioStale();
      refreshSideViewProfiles();
    } catch (err) {
      reportError(err);
    }
    return activeSceneAppearance;
  }

  async function switchStudioMode(targetMode) {
    const nextMode = String(targetMode || '').trim().toLowerCase() === 'artistic' ? 'artistic' : 'scientific';
    if (nextMode === 'scientific') {
      ui.stopStudioWindPreview?.({ restoreFrozen: false });
    }
    if (activeSceneAppearance.studioMode === nextMode) {
      return activeSceneAppearance;
    }
    const nextApp = switchStudioModeInAppearance(activeSceneAppearance, nextMode);
    await updateSceneAppearance(nextApp, { syncMolstar: false, syncStudio: true });
    if (activeTab === 'studio') {
      await ensureStudioReady();
      const targetJson = JSON.stringify(activeSceneAppearance);
      if (studioAppliedAppearanceJson !== targetJson) {
        await engine.setSceneAppearance?.(activeSceneAppearance, { resetCamera: false });
        studioAppliedAppearanceJson = targetJson;
      }
    }
    bumpUiRevision();
    return activeSceneAppearance;
  }

  async function selectArtisticStyle(styleId, opts = {}) {
    const nextApp = applyArtisticStyleToAppearance(activeSceneAppearance, styleId, {
      overrideVisibility: opts?.overrideVisibility !== false,
    });
    await updateSceneAppearance(nextApp, { syncMolstar: false, syncStudio: true });
    if (activeTab === 'studio') {
      await ensureStudioReady();
      const targetJson = JSON.stringify(activeSceneAppearance);
      if (studioAppliedAppearanceJson !== targetJson) {
        await engine.setSceneAppearance?.(activeSceneAppearance, { resetCamera: false });
        studioAppliedAppearanceJson = targetJson;
      }
    }
    bumpUiRevision();
    return activeSceneAppearance;
  }

  function refreshSideViewProfiles(pane = 'all') {
    if ((pane === 'molstar' || pane === 'all') && molstarInitialized && typeof molstar.getSideViewDepthProfile === 'function') {
      ui.setSideViewProfile?.(molstar.getSideViewDepthProfile(), 'molstar');
    }
    if ((pane === 'studio' || pane === 'all') && studioInitialized && typeof engine.getSideViewDepthProfile === 'function') {
      ui.setSideViewProfile?.(engine.getSideViewDepthProfile(), 'studio');
    }
  }

  async function applyViewOptics(patchOrFull, { replace = false, fromEngine = null } = {}) {
    try {
      const prevVo = normalizeViewOptics(activeSceneAppearance?.viewOptics);
      const nextVo = normalizeViewOptics(
        replace ? patchOrFull : { ...prevVo, ...(patchOrFull || {}) }
      );
      activeSceneAppearance = normalizeSceneAppearance({
        ...activeSceneAppearance,
        viewOptics: nextVo,
      });
      if (activeSceneAppearance.presetId === 'active-scene') {
        lastActiveSceneAppearance = normalizeSceneAppearance(activeSceneAppearance);
      }
      ui.setViewOptics?.(nextVo);

      const sliceChanged =
        prevVo.sliceMode !== nextVo.sliceMode ||
        Math.abs(prevVo.sliceOffset - nextVo.sliceOffset) > 1e-4 ||
        Math.abs(prevVo.sliceThickness - nextVo.sliceThickness) > 1e-4 ||
        prevVo.sliceInvert !== nextVo.sliceInvert ||
        prevVo.sliceAffectAtoms !== nextVo.sliceAffectAtoms;

      if (fromEngine !== 'molstar' && molstarInitialized && typeof molstar.setViewOptics === 'function') {
        await molstar.setViewOptics(nextVo, { replace: true });
      }
      if (molstarInitialized && sliceChanged && activeSceneAppearance?.ligandStyle === 'surface') {
        void refreshLigandSurfaceMesh();
      }
      if (fromEngine !== 'studio' && studioInitialized && typeof engine.setViewOptics === 'function') {
        await engine.setViewOptics(nextVo, { replace: true });
        studioAppliedAppearanceJson = JSON.stringify(activeSceneAppearance);
      }

      refreshSideViewProfiles();

      if (blenderStudioOpened && !isBrowserOnly) {
        if (sliceChanged) {
          notifyBlenderStudioStale();
        } else {
          void bridge
            .updateBlenderRenderWindow({
              type: 'view_optics_sync',
              view_optics: nextVo,
              appearance: normalizeSceneAppearance(activeSceneAppearance),
            })
            .catch(() => {});
        }
      }

      if (!aiBridgeRelaySuppress) {
        uiRevision += 1;
        pushAiUiState();
      }
      return nextVo;
    } catch (err) {
      reportError(err);
      return normalizeViewOptics(activeSceneAppearance?.viewOptics);
    }
  }

  async function autoFitPocketSlab() {
    let patch = null;
    if (activeTab === 'studio' && studioInitialized && typeof engine.computeAutoPocketSlab === 'function') {
      patch = engine.computeAutoPocketSlab();
    } else if (molstarInitialized && typeof molstar.computeAutoPocketSlab === 'function') {
      patch = molstar.computeAutoPocketSlab();
    } else if (studioInitialized && typeof engine.computeAutoPocketSlab === 'function') {
      patch = engine.computeAutoPocketSlab();
    }
    if (!patch) {
      patch = {
        slabEnabled: true,
        slabNearOffset: -10.0,
        slabFarOffset: 10.0,
        focusOffset: 0.0,
        fogClearHalfWidth: 7.0,
      };
    }
    return applyViewOptics(patch);
  }

  async function applyViewShortcut(shortcutId) {
    const reps = VIEW_SHORTCUTS[shortcutId];
    if (!reps) return activeSceneAppearance;
    activeSceneAppearance = mergeRepresentationsIntoAppearance(activeSceneAppearance, reps);
    if (activeSceneAppearance.presetId === 'active-scene') {
      lastActiveSceneAppearance = normalizeSceneAppearance(activeSceneAppearance);
    }
    ui.setSceneAppearance(activeSceneAppearance);
    if (molstarInitialized) {
      molstar.setRepresentations?.(reps);
      void refreshLigandSurfaceMesh();
    }
    if (studioInitialized) {
      await engine.setSceneAppearance?.(activeSceneAppearance, { resetCamera: false });
      studioAppliedAppearanceJson = JSON.stringify(activeSceneAppearance);
    }
    syncResidueLabels();
    if (activeSceneAppearance.components?.surface?.visible) {
      void refreshSurfaceMetrics();
    }
    return activeSceneAppearance;
  }

  async function setRepresentations(reps) {
    const merged = mergeRepresentationsIntoAppearance(activeSceneAppearance, reps);
    await updateSceneAppearance(merged);
    return extractRepresentationsFromAppearance(activeSceneAppearance);
  }

  function focusLigand() {
    if (molstarInitialized) {
      return molstar.focusLigand();
    }
    return false;
  }

  function focusResidue(chain, resSeq) {
    if (molstarInitialized) {
      return molstar.focusResidue(chain, Number(resSeq));
    }
    return false;
  }

  function focusSequenceResidue(chain, resSeq) {
    const seqNum = Number(resSeq);
    ui.setActiveSequenceResidue(chain, seqNum, { hovered: false });
    activeSelectedResidues = ui.getSelectedResidues?.() || [];
    if (molstarInitialized) {
      molstar.setSelectedResidues?.(activeSelectedResidues);
    }
    return focusResidue(chain, seqNum);
  }

  async function syncFromMolstar() {
    try {
      ui.clearError();
      await ensureStudioReady();
      if (!molstarInitialized) {
        ui.setStudioSyncStatus('Mol* not loaded', 'warn');
        return null;
      }
      const centroid = engine.getLigandCentroid?.() || activeLigandCentroid;
      const snap = molstar.getCameraSnapshot(centroid);
      if (!snap) {
        ui.setStudioSyncStatus('Camera unavailable', 'warn');
        return null;
      }
      const applied = await engine.applyCameraSnapshot(snap);
      await engine.setViewOptics?.(activeSceneAppearance.viewOptics, { replace: true });
      hasSyncedCamera = true;
      syncResidueLabels();
      refreshSideViewProfiles('studio');
      ui.setStudioSyncStatus('Synced from Mol*', 'ok');
      return applied;
    } catch (err) {
      reportError(err);
      throw err;
    }
  }

  async function levelStudioCamera() {
    try {
      ui.clearError();
      await ensureStudioReady();
      const snapped = engine.levelCamera?.({ durationMs: 250 }) || null;
      syncResidueLabels();
      return snapped;
    } catch (err) {
      reportError(err);
      throw err;
    }
  }

  async function fitStudioFullView(opts = {}) {
    try {
      ui.clearError();
      await ensureStudioReady();
      const snapped = engine.fitFullView?.(opts) || null;
      hasSyncedCamera = true;
      ui.setStudioSyncStatus('Full View', 'ok');
      syncResidueLabels();
      return snapped;
    } catch (err) {
      reportError(err);
      throw err;
    }
  }

  async function focusStudioPocketView(opts = {}) {
    try {
      ui.clearError();
      await ensureStudioReady();
      const snapped = engine.focusPocketView?.(opts) || null;
      hasSyncedCamera = true;
      ui.setStudioSyncStatus(snapped?.autoRevealed ? 'Pocket View (Revealed)' : 'Pocket View', 'ok');
      syncResidueLabels();
      refreshSideViewProfiles('studio');
      return snapped;
    } catch (err) {
      reportError(err);
      throw err;
    }
  }

  async function revealStudioPocketView(opts = {}) {
    try {
      ui.clearError();
      await ensureStudioReady();
      const res = engine.revealPocketView?.(opts) || null;
      if (res?.ok) {
        hasSyncedCamera = true;
        const visPct = Number.isFinite(res.visibleRatioAfter)
          ? Math.round(res.visibleRatioAfter * 100)
          : Number.isFinite(res.occlusionAfter)
            ? Math.round((1 - res.occlusionAfter) * 100)
            : null;
        if (res.surfaceOccluded) {
          ui.setStudioSyncStatus(
            visPct != null ? `Pocket Occluded (${visPct}% visible)` : 'Pocket Occluded by Surface',
            'warn'
          );
          ui.setStudioRevealNotice?.(res);
        } else {
          ui.setStudioSyncStatus(
            visPct != null ? `Pocket Revealed (${visPct}% visible)` : 'Pocket Revealed',
            'ok'
          );
          ui.setStudioRevealNotice?.(null);
        }
        syncResidueLabels();
        refreshSideViewProfiles('studio');
      } else {
        ui.setStudioRevealNotice?.(null);
        ui.setStudioSyncStatus(res?.available === false ? 'Apo (no ligand)' : 'Pocket View', 'warn');
      }
      return res;
    } catch (err) {
      reportError(err);
      throw err;
    }
  }

  async function exposeStudioLigandCavity() {
    try {
      ui.clearError();
      await ensureStudioReady();
      const cur = normalizeSceneAppearance(activeSceneAppearance);
      let nextApp = cur;
      if (cur.studioMode === 'artistic') {
        const prof = cur.artisticProfile || {};
        if (prof.subMode === 'freestyle' && prof.freestyle) {
          const nextDraft = normalizeFreestyleDraft({
            ...prof.freestyle,
            cameraOptics: {
              ...(prof.freestyle.cameraOptics || {}),
              carveLigandCavity: true,
            },
          });
          nextApp = patchFreestyleDraftInAppearance(cur, nextDraft, { markDirty: true });
        } else {
          nextApp = normalizeSceneAppearance({
            ...cur,
            artisticProfile: {
              ...(cur.artisticProfile || {}),
              carveLigandCavity: true,
            },
          });
        }
      } else {
        // Scientific mode: make molecular surface semi-transparent so the enclosed ligand is visible without altering geometry
        nextApp = normalizeSceneAppearance({
          ...cur,
          components: {
            ...cur.components,
            surface: {
              ...(cur.components?.surface || {}),
              opacity: Math.min(Number(cur.components?.surface?.opacity ?? 1), 0.32),
            },
          },
        });
      }
      await updateSceneAppearance(nextApp, { syncMolstar: false, syncStudio: true });
      const res = engine.revealPocketView?.({ rememberPrevious: false }) || null;
      ui.setStudioRevealNotice?.(res?.surfaceOccluded ? res : null);
      if (res?.ok && !res.surfaceOccluded) {
        const visPct = Math.round(Number(res.visibleRatioAfter ?? 1) * 100);
        ui.setStudioSyncStatus(`Ligand Exposed (${visPct}% visible)`, 'ok');
      }
      return { ok: true, reveal: res, appearance: activeSceneAppearance };
    } catch (err) {
      reportError(err);
      return { ok: false, error: String(err?.message || err) };
    }
  }

  async function restoreStudioPreRevealView() {
    try {
      ui.clearError();
      await ensureStudioReady();
      const res = (await engine.restorePreRevealView?.()) || null;
      ui.setStudioRevealNotice?.(null);
      if (res) {
        ui.setStudioSyncStatus('View Restored', 'ok');
        syncResidueLabels();
        refreshSideViewProfiles('studio');
      }
      return res;
    } catch (err) {
      reportError(err);
      throw err;
    }
  }

  async function loadStudioCustomHdri(dataUrl, filename = 'custom.hdr') {
    const epochAtStart = studioDocumentEpoch;
    try {
      ui.clearError();
      await ensureStudioReady();
      if (epochAtStart !== studioDocumentEpoch) {
        return { ok: false, cancelled: true, error: 'Document changed during HDRI load' };
      }
      const res = await engine.loadCustomHdriDataUrl?.(dataUrl, filename);
      if (epochAtStart !== studioDocumentEpoch) {
        engine.clearCustomHdri?.();
        return { ok: false, cancelled: true, error: 'Document changed during HDRI load' };
      }
      return res || { ok: false, error: 'Custom HDRI loader unavailable' };
    } catch (err) {
      if (epochAtStart === studioDocumentEpoch) reportError(err);
      return { ok: false, error: String(err?.message || err) };
    }
  }

  function toggleStudioClickToFocus(armed, onPicked) {
    if (clickToFocusCleanup) {
      clickToFocusCleanup();
      clickToFocusCleanup = null;
    }
    const canvas = ui.canvas;
    if (!armed || !canvas) return false;
    const prevCursor = canvas.style.cursor;
    canvas.style.cursor = 'crosshair';
    const handlePointerDown = (ev) => {
      if (ev.button !== 0) return;
      ev.preventDefault();
      ev.stopPropagation();
      const picked = studioInitialized ? engine.pickFocusDistanceAtClientPoint?.(ev.clientX, ev.clientY) : null;
      if (clickToFocusCleanup) {
        clickToFocusCleanup();
        clickToFocusCleanup = null;
      }
      onPicked?.(picked || null);
    };
    canvas.addEventListener('pointerdown', handlePointerDown, { capture: true });
    clickToFocusCleanup = () => {
      canvas.removeEventListener('pointerdown', handlePointerDown, { capture: true });
      canvas.style.cursor = prevCursor || '';
    };
    return true;
  }

  async function setStudioCameraRoll(deg) {
    try {
      await ensureStudioReady();
      const applied = engine.setCameraRoll?.(deg);
      syncResidueLabels();
      return applied;
    } catch (err) {
      reportError(err);
      return null;
    }
  }

  async function exportStudioAuxiliaryPasses(opts = {}) {
    try {
      ui.clearError();
      await ensureStudioReady();
      const out = await engine.exportAuxiliaryPasses?.(opts);
      if (!out || !out.passes) return null;
      const base = `kite_${engine.complexKey || activeComplex || 'scene'}_pass`;
      if (!opts.skipDownload) {
        for (const [passName, passData] of Object.entries(out.passes)) {
          if (passData?.bytes?.byteLength) {
            await downloadBinaryFile(`${base}_${passName}.png`, 'image/png', passData.bytes, {
              filterName: 'PNG Image',
              extensions: ['png'],
            });
          }
        }
      }
      return out;
    } catch (err) {
      reportError(err);
      throw err;
    }
  }

  function getStudioPngExportCapabilities() {
    if (studioInitialized && typeof engine.getPngExportCapabilities === 'function') {
      return engine.getPngExportCapabilities();
    }
    const w = Math.max(320, Math.round(ui.canvas?.clientWidth || ui.canvas?.width || 1064));
    const h = Math.max(240, Math.round(ui.canvas?.clientHeight || ui.canvas?.height || 868));
    return {
      viewportWidth: w,
      viewportHeight: h,
      maxTextureDimension2D: 8192,
      renderBackend: 'webgpu',
      targetSamples: 64,
    };
  }

  function cancelHighResStudioPng() {
    if (highResPngAbortController) {
      highResPngAbortController.abort();
      highResPngAbortController = null;
      return true;
    }
    return false;
  }

  async function renderHighResStudioPng(opts = {}, { onProgress = null } = {}) {
    if (highResPngAbortController) {
      if (opts.requireWebGPU) throw new Error('A high-resolution export is already in progress.');
      highResPngAbortController.abort();
    }
    const abortCtrl = new AbortController();
    highResPngAbortController = abortCtrl;
    try {
      ui.clearError();
      await ensureStudioReady();
      const rendered = await engine.renderHighResPng({
        presetId: opts.presetId || 'fhd',
        width: opts.width ?? null,
        height: opts.height ?? null,
        dpi: opts.dpi ?? 300,
        background: opts.background || 'current',
        samples: opts.samples ?? null,
        requireWebGPU: opts.requireWebGPU === true,
        onProgress,
        signal: abortCtrl.signal,
      });
      const filename = `kite_${engine.complexKey || activeComplex || 'scene'}_${rendered.width}x${rendered.height}_${rendered.dpi}dpi.png`;
      if (opts.skipDownload) {
        return {
          saved: false,
          cancelled: false,
          encodedOnly: true,
          filename,
          width: rendered.width,
          height: rendered.height,
          dpi: rendered.dpi,
          renderMs: rendered.renderMs,
          backend: rendered.backend,
          sampleCounts: rendered.sampleCounts,
          bytesWritten: 0,
          byteLength: rendered.bytes.byteLength,
          ...(opts.returnBytes ? { bytes: rendered.bytes } : {}),
        };
      }
      onProgress?.({ stage: 'Awaiting save location…', percent: 99, width: rendered.width, height: rendered.height });
      const saveRes = await downloadBinaryFile(filename, 'image/png', rendered.bytes, {
        filterName: 'PNG Image',
        extensions: ['png'],
      });
      const trulySaved = Boolean(
        saveRes?.saved === true && !saveRes?.cancelled && Number(saveRes?.bytes_written ?? 0) > 0
      );
      return {
        saved: trulySaved,
        cancelled: Boolean(saveRes?.cancelled),
        encodedOnly: false,
        path: saveRes?.path || null,
        filename,
        width: rendered.width,
        height: rendered.height,
        dpi: rendered.dpi,
        renderMs: rendered.renderMs,
        backend: rendered.backend,
        bytesWritten: Number(saveRes?.bytes_written ?? 0),
        byteLength: rendered.bytes.byteLength,
        ...(opts.returnBytes ? { bytes: rendered.bytes } : {}),
      };
    } finally {
      if (highResPngAbortController === abortCtrl) {
        highResPngAbortController = null;
      }
    }
  }

  function buildActivePublicationMetadata() {
    const complexMeta =
      complexInventory.find((c) => String(c.id).toUpperCase() === String(activeComplex).toUpperCase()) ||
      COMPLEX_CONFIGS[activeComplex] ||
      null;
    const complexTitle = complexMeta?.title || activeComplex || 'Structure';
    const ligItem = activeBatchLigandId
      ? ligandLibrary.find((l) => l.ligand_id === activeBatchLigandId)
      : null;
    const ligandLabel =
      ligItem?.name ||
      activeDiagram2dReport?.ligand_name ||
      activeDiagram2dReport?.ligand_res_name ||
      complexMeta?.ligand_res ||
      'Bound Ligand';
    const subtitleParts = [activeComplex || 'Structure', ligandLabel];
    if (activePose && Number.isFinite(Number(activePose.affinity_kcal))) {
      subtitleParts.push(`${Number(activePose.affinity_kcal).toFixed(2)} kcal/mol`);
    }
    if (Array.isArray(activeInteractions) && activeInteractions.length > 0) {
      subtitleParts.push(`${activeInteractions.length} contacts`);
    }
    const summaryData = buildPublicationSummaryData({
      complexId: activeComplex || '',
      complexTitle,
      ligandLabel,
      pose: activePose,
      dockingResult: activeDockingResult,
      interactions: activeInteractions,
      measurements: activeMeasurements,
    });
    return {
      defaultTitle: `${activeComplex || 'KITE'} — ${ligandLabel} Binding Mode`,
      defaultSubtitle: subtitleParts.join(' · '),
      summaryData,
      footerText: 'Generated with KITE Studio',
    };
  }

  async function collectPublicationFigurePreview() {
    await ensureStudioReady();
    if (!activeDiagram2dReport && activeComplex) {
      const targetCoords =
        activeAnalyzeLigandTarget === 'crystal' ? null : (activePose?.coords_centered ?? null);
      const targetLigId = activeAnalyzeLigandTarget === 'crystal' ? null : activeBatchLigandId;
      await refreshDiagram2d(targetCoords, targetLigId).catch(() => null);
    }
    syncResidueLabels();
    const studioPngDataUrl = engine.exportPngDataUrl?.() || null;
    const diagram2dSvg = ui.getDiagram2dSvg?.('kd2-pub-preview', { isExport: true }) || null;
    return {
      studioPngDataUrl,
      diagram2dSvg,
      ...buildActivePublicationMetadata(),
    };
  }

  async function loadImageForFigure(src) {
    if (!src || typeof Image === 'undefined') return null;
    return await new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => reject(new Error('Failed to decode figure panel image'));
      im.src = src;
    });
  }

  async function loadSvgImageForFigure(svgMarkup) {
    if (!svgMarkup || typeof Image === 'undefined') return null;
    const { svg } = normalizeSvgMarkupForRaster(svgMarkup);
    try {
      return await loadImageForFigure(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
    } catch (err) {
      if (typeof Blob === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
        throw err;
      }
      const blobUrl = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
      try {
        return await loadImageForFigure(blobUrl);
      } finally {
        URL.revokeObjectURL(blobUrl);
      }
    }
  }

  async function renderAndSavePublicationFigure(opts = {}, { onProgress = null } = {}) {
    if (highResPngAbortController) {
      highResPngAbortController.abort();
    }
    const abortCtrl = new AbortController();
    highResPngAbortController = abortCtrl;
    try {
      ui.clearError();
      onProgress?.({ stage: 'Preparing Studio scene & 2D diagram…', percent: 5 });
      await ensureStudioReady();
      if (!activeDiagram2dReport && activeComplex) {
        const targetCoords =
          activeAnalyzeLigandTarget === 'crystal' ? null : (activePose?.coords_centered ?? null);
        const targetLigId = activeAnalyzeLigandTarget === 'crystal' ? null : activeBatchLigandId;
        await refreshDiagram2d(targetCoords, targetLigId).catch(() => null);
      }
      syncResidueLabels();

      const meta = buildActivePublicationMetadata();
      const caps = getStudioPngExportCapabilities();
      const plan =
        opts.plan ||
        resolvePublicationFigureLayout({
          presetId: opts.presetId || 'nature_2col_300',
          layout: opts.layout || 'side_by_side',
          dpi: opts.dpi || 300,
          labelStyle: opts.labelStyle || 'upper',
          includeTitle: opts.includeTitle !== false,
          includeSummary: opts.layout === 'three_panel',
          includeBorders: opts.includeBorders !== false,
          includeFooter: Boolean(opts.includeFooter),
          summaryRowCount: Math.max(
            4,
            meta.summaryData?.metrics?.length || 0,
            meta.summaryData?.tableRows?.length || 0
          ),
          maxTextureDimension2D: caps.maxTextureDimension2D || 4096,
        });

      let img3d = null;
      if (opts.highRes3d !== false && typeof engine.renderHighResPng === 'function') {
        const rendered3d = await engine.renderHighResPng({
          presetId: 'custom',
          width: plan.render3dWidth,
          height: plan.render3dHeight,
          dpi: plan.dpi,
          background: 'white',
          signal: abortCtrl.signal,
          onProgress: (p) => {
            const pct = 8 + Math.round((Number(p?.percent || 0) / 100) * 68);
            onProgress?.({ stage: p?.stage || 'Rendering Panel A (3D Studio)…', percent: Math.min(76, pct) });
          },
        });
        const blob3d = new Blob([rendered3d.bytes], { type: 'image/png' });
        const url3d = URL.createObjectURL(blob3d);
        try {
          img3d = await loadImageForFigure(url3d);
        } finally {
          URL.revokeObjectURL(url3d);
        }
      } else {
        onProgress?.({ stage: 'Capturing live 3D Studio frame…', percent: 45 });
        const url3d = engine.exportPngDataUrl?.() || null;
        if (url3d) img3d = await loadImageForFigure(url3d);
      }

      if (abortCtrl.signal.aborted) {
        throw new Error('Publication figure export cancelled');
      }

      onProgress?.({ stage: 'Rasterizing Panel B (2D Pocket Diagram)…', percent: 80 });
      const svg2d = ui.getDiagram2dSvg?.('kd2-pub-export', { isExport: true }) || null;
      const img2d = svg2d ? await loadSvgImageForFigure(svg2d).catch(() => null) : null;

      onProgress?.({ stage: `Compositing ${plan.width}×${plan.height} @ ${plan.dpi} DPI…`, percent: 88 });
      const outCanvas = document.createElement('canvas');
      outCanvas.width = plan.width;
      outCanvas.height = plan.height;
      const ctx = outCanvas.getContext('2d');
      if (!ctx) throw new Error('Unable to initialize 2D composition canvas');

      drawPublicationFigureToCanvas(ctx, plan, {
        image3d: img3d,
        image2d: img2d,
        title: opts.title ?? meta.defaultTitle,
        subtitle: opts.subtitle ?? meta.defaultSubtitle,
        panelATitle: opts.panelATitle || '3D Binding Mode',
        panelBTitle: opts.panelBTitle || '2D Pocket Interactions',
        summaryData: meta.summaryData,
        footerText: meta.footerText,
      });

      const fmt = String(opts.format || 'png').toLowerCase() === 'tiff' ? 'tiff' : 'png';
      onProgress?.({ stage: `Encoding ${fmt.toUpperCase()} (${plan.dpi} DPI)…`, percent: 94 });
      const encoded = await encodeComposedFigureCanvas(outCanvas, { format: fmt, dpi: plan.dpi });

      const filename = `kite_figure_${engine.complexKey || activeComplex || 'complex'}_${plan.layout}_${encoded.width}x${encoded.height}_${encoded.dpi}dpi.${encoded.ext}`;
      if (opts.skipDownload) {
        return {
          saved: false,
          cancelled: false,
          filename,
          width: encoded.width,
          height: encoded.height,
          dpi: encoded.dpi,
          byteLength: encoded.bytes.byteLength,
          ...(opts.returnBytes ? { bytes: encoded.bytes } : {}),
        };
      }

      onProgress?.({ stage: 'Awaiting save location…', percent: 98 });
      const saveRes = await downloadBinaryFile(filename, encoded.mime, encoded.bytes, {
        filterName: encoded.ext === 'tiff' ? 'TIFF Image' : 'PNG Image',
        extensions: [encoded.ext],
      });
      const trulySaved = Boolean(
        saveRes?.saved === true && !saveRes?.cancelled && Number(saveRes?.bytes_written ?? 0) > 0
      );
      return {
        saved: trulySaved,
        cancelled: Boolean(saveRes?.cancelled),
        path: saveRes?.path || null,
        filename,
        width: encoded.width,
        height: encoded.height,
        dpi: encoded.dpi,
        bytesWritten: Number(saveRes?.bytes_written ?? 0),
        byteLength: encoded.bytes.byteLength,
      };
    } finally {
      if (highResPngAbortController === abortCtrl) {
        highResPngAbortController = null;
      }
    }
  }

  async function sendToStudio() {
    try {
      ui.clearError();
      let snap = null;
      if (molstarInitialized) {
        snap = molstar.getCameraSnapshot(activeLigandCentroid);
      }
      activeTab = 'studio';
      ui.setActiveTab('studio');
      await ensureStudioReady({ cameraSnapshot: snap });

      if (snap) {
        // Re-derive with engine's exact centroid if available for 0.0000 alignment
        const engCentroid = engine.getLigandCentroid?.();
        const syncedSnap =
          molstarInitialized && Array.isArray(engCentroid)
            ? molstar.getCameraSnapshot(engCentroid)
            : snap;
        await engine.applyCameraSnapshot(syncedSnap || snap);
        await engine.setViewOptics?.(activeSceneAppearance.viewOptics, { replace: true });
        hasSyncedCamera = true;
        syncResidueLabels();
        refreshSideViewProfiles('studio');
        ui.setStudioSyncStatus('Synced from Mol*', 'ok');
        return { camera: syncedSnap || snap, poseId: activePose?.pose_id ?? null };
      }
      syncResidueLabels();
      return { camera: engine.getCameraSnapshot(), poseId: activePose?.pose_id ?? null };
    } catch (err) {
      reportError(err);
      throw err;
    }
  }

  async function openStudioInBrowser() {
    try {
      ui.clearError();
      let cameraSnapshot = null;
      if (studioInitialized && typeof engine.getCameraSnapshot === 'function') {
        cameraSnapshot = engine.getCameraSnapshot();
      } else if (molstarInitialized) {
        cameraSnapshot = molstar.getCameraSnapshot(activeLigandCentroid);
      }
      const handoff = {
        complexId: activeComplex,
        presetId: activePreset,
        sceneAppearance: normalizeSceneAppearance(activeSceneAppearance),
        cameraSnapshot,
        residueLabelConfig: {
          ...activeResidueLabelConfig,
          pinnedKeys: [...activeResidueLabelConfig.pinnedKeys],
        },
        measurements: [...activeMeasurements],
        pose: activePose
          ? {
              coords_centered: activePose.coords_centered,
              affinity_kcal: activePose.affinity_kcal,
              run_id: activeDockingResult?.run_id ?? 0,
              pose_id: activePose.pose_id,
              ligand_id: activeBatchLigandId ?? null,
            }
          : null,
      };
      const info = await bridge.openStudioInBrowser(handoff);
      if (info) {
        ui.setBrowserStudioLaunch?.(info);
      }
      return info;
    } catch (err) {
      reportError(err);
      throw err;
    }
  }

  function saveBlenderPathPreference(pathStr) {
    try {
      const storage = globalThis.localStorage;
      if (!storage) return;
      const trimmed = typeof pathStr === 'string' ? pathStr.trim() : '';
      if (trimmed) storage.setItem('kite_studio.blender_bin_path', trimmed);
      else storage.removeItem('kite_studio.blender_bin_path');
    } catch (_) {}
  }

  async function refreshBlenderCapabilities(overridePath = null) {
    if (isBrowserOnly) return null;
    try {
      const targetPath =
        overridePath !== null && overridePath !== undefined
          ? overridePath
          : ui.getBlenderConfig?.().blender_bin_path || null;
      const caps = await bridge.getBlenderCapabilities(targetPath || null);
      activeBlenderCapabilities = caps;
      ui.setBlenderCapabilities?.(caps);
      return caps;
    } catch (_) {
      return null;
    }
  }

  async function browseBlenderBinary() {
    try {
      ui.clearError();
      const picked = await bridge.pickBinaryFile('blender');
      if (typeof picked === 'string' && picked.trim().length > 0) {
        const clean = picked.trim();
        saveBlenderPathPreference(clean);
        ui.setBlenderConfig?.({ blender_bin_path: clean });
        await refreshBlenderCapabilities(clean);
        return clean;
      }
      return null;
    } catch (err) {
      reportError(err);
      return null;
    }
  }

  async function openBlenderResultWindow() {
    return openBlenderStudio();
  }

  function currentPoseLabel() {
    const hasCrystalLigand = Number(activeReceptorPrep?.ligand_atoms || 0) > 0;
    return resolveMolstarPosePillLabel({
      activePose,
      scoreSummary: null,
      rmsdStr: '',
      activeBatchRowFailed,
      hasCrystalLigand,
    });
  }

  function buildBlenderGeometryKey() {
    const effVo = normalizeViewOptics(
      resolveEffectiveStudioAppearance(activeSceneAppearance, { forEngine: true })?.viewOptics ??
        activeSceneAppearance?.viewOptics
    );
    return [
      activeComplex || '',
      activeDockingResult?.run_id ?? 0,
      activeBatchLigandId ?? 'native',
      activePose?.pose_id ?? 0,
      activeSceneAppearance?.ligandStyle || 'ball-and-stick',
      activeSceneAppearance?.crystalLigandStyle || 'sticks',
      activeSceneAppearance?.ligandSurfaceMode || 'ses',
      activeSceneAppearance?.surfaceMode || 'ses',
      activeSceneAppearance?.surfaceQuality || 'high',
      activeSceneAppearance?.surfaceSmoothness ?? 6,
      activeSceneAppearance?.surfaceProbeRadius ?? 1.4,
      effVo.sliceMode || 'none',
      effVo.sliceOffset ?? 0,
      effVo.sliceThickness ?? 14,
      effVo.sliceInvert ? 1 : 0,
      effVo.sliceAffectAtoms ? 1 : 0,
    ].join('|');
  }

  function notifyBlenderStudioStale() {
    if (!blenderStudioOpened || isBrowserOnly) return;
    blenderSceneRev += 1;
    const effVo = normalizeViewOptics(
      resolveEffectiveStudioAppearance(activeSceneAppearance, { forEngine: true })?.viewOptics ??
        activeSceneAppearance?.viewOptics
    );
    void bridge
      .updateBlenderRenderWindow({
        type: 'scene_stale',
        complex_id: activeComplex,
        pose_label: currentPoseLabel(),
        scene_rev: blenderSceneRev,
        geometry_key: buildBlenderGeometryKey(),
        appearance: normalizeSceneAppearance(activeSceneAppearance),
        view_optics: effVo,
      })
      .catch(() => {});
  }

  async function stageCurrentSceneForMiniStudio() {
    await ensureStudioReady();
    if (typeof engine.exportGlbBlob !== 'function') {
      throw new Error('StudioEngine is not initialized for Blender export.');
    }
    const glbBlob = await engine.exportGlbBlob({ includeAllComponents: true });
    const glbBytes = new Uint8Array(await glbBlob.arrayBuffer());
    const staged = await bridge.stageBlenderScene(glbBytes);
    blenderSceneRev += 1;
    const centroid = studioInitialized
      ? (engine.getLigandCentroid?.() || activeLigandCentroid)
      : activeLigandCentroid;
    const camSnap =
      (studioInitialized && typeof engine.getCameraSnapshot === 'function'
        ? engine.getCameraSnapshot()
        : null) ||
      (molstarInitialized ? molstar.getCameraSnapshot(centroid) : null);
    const cfg = ui.getBlenderConfig ? ui.getBlenderConfig() : {};
    return {
      stage_id: staged.stage_id,
      scene_rev: blenderSceneRev,
      geometry_key: buildBlenderGeometryKey(),
      complex_id: activeComplex,
      pose_label: currentPoseLabel(),
      camera: camSnap,
      appearance: normalizeSceneAppearance(activeSceneAppearance),
      view_optics: normalizeViewOptics(
        resolveEffectiveStudioAppearance(activeSceneAppearance, { forEngine: true })?.viewOptics ??
          activeSceneAppearance?.viewOptics
      ),
      blender_bin_path: cfg.blender_bin_path || activeBlenderCapabilities?.resolved_path || null,
      capabilities: activeBlenderCapabilities,
    };
  }

  function uint8ArrayToBase64(bytes) {
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  async function renderBlenderGalleryShot(stageId, spec = {}) {
    if (!stageId) throw new Error('renderBlenderGalleryShot requires stageId');
    const lookRecipe = spec.lookRecipe || {};
    const world = lookRecipe.world || {};
    const lighting = lookRecipe.lighting || {};
    const bgSpec = spec.bgSpec || {
      mode: world.bg_mode || 'white',
      colorHex: world.bg_color_hex || '#ffffff',
      gradientTopHex: world.bg_top_hex || '#1d283a',
      gradientBottomHex: world.bg_bottom_hex || '#0c111b',
    };
    const baseCamSnap =
      spec.cameraSnapshot ||
      (studioInitialized && typeof engine.getCameraSnapshot === 'function'
        ? engine.getCameraSnapshot()
        : null) ||
      { position: [0, 0, 56], target: [0, 0, 0], up: [0, 1, 0], fovDeg: 36 };
    const projection = String(spec.projection || 'perspective').toLowerCase();
    const isOrtho = projection === 'orthographic';
    const baseFov = Number(baseCamSnap.fovDeg ?? baseCamSnap.fov_deg ?? 36);
    const targetFov = Number(spec.fovDeg ?? lookRecipe.camera?.fov_deg ?? baseFov);
    let camPos = [...(baseCamSnap.position || [0, 0, 56])];
    const camTarget = [...(baseCamSnap.target || [0, 0, 0])];
    if (!isOrtho && Math.abs(targetFov - baseFov) > 0.25 && targetFov >= 5 && targetFov <= 120) {
      const scaleDist = Math.tan((baseFov * Math.PI) / 360) / Math.tan((targetFov * Math.PI) / 360);
      camPos = [
        camTarget[0] + (camPos[0] - camTarget[0]) * scaleDist,
        camTarget[1] + (camPos[1] - camTarget[1]) * scaleDist,
        camTarget[2] + (camPos[2] - camTarget[2]) * scaleDist,
      ];
    }
    const camSnap = {
      ...baseCamSnap,
      position: camPos,
      target: camTarget,
      fovDeg: targetFov,
    };
    const camBasis = computeBasisFromSnapshot({
      position: camSnap.position,
      target: camSnap.target,
      up: camSnap.up,
    });
    const lightBasis = lighting.pinned_to_world
      ? { right: [1, 0, 0], up: [0, 1, 0], forward: [0, 0, 1], target: camSnap.target }
      : {
          right: [camBasis.right.x, camBasis.right.y, camBasis.right.z],
          up: [camBasis.up.x, camBasis.up.y, camBasis.up.z],
          forward: [camBasis.forward.x, camBasis.forward.y, camBasis.forward.z],
          target: camSnap.target,
        };
    const sceneRadius = Number(spec.sceneRadius || 28);
    const lights = computeStudioLightsFromRecipe(lighting, lightBasis, sceneRadius);
    const bgHex =
      bgSpec.mode === 'radial'
        ? bgSpec.centerHex || bgSpec.gradientTopHex || '#161b26'
        : bgSpec.mode === 'gradient'
          ? bgSpec.gradientTopHex || '#1d283a'
          : bgSpec.mode === 'solid'
            ? bgSpec.colorHex || '#faf7f2'
            : '#ffffff';
    const dofBlur = Number(spec.dofBlur || 0);
    const explicitFstop = spec.dofFstop ?? lookRecipe.camera?.dof_fstop ?? null;
    const dofFocusPoint = spec.dofFocusPoint ?? lookRecipe.camera?.dof_focus_point ?? [0, 0, 0];
    const width = Math.max(128, Math.round(Number(spec.width || 1440)));
    const height = Math.max(128, Math.round(Number(spec.height || 1080)));
    const samples = Math.max(1, Math.round(Number(spec.samples || 192)));
    const dpi = Math.max(72, Math.round(Number(spec.dpi || 300)));

    const hdriPreset = String(lighting.hdri_preset || 'none').toLowerCase().trim();
    const showHdriBg =
      Boolean(world.hdri_show_background || lighting.hdri_show_background) &&
      hdriPreset !== '' &&
      hdriPreset !== 'none' &&
      hdriPreset !== 'procedural_dome';
    const useBlenderBackdrop = showHdriBg || Boolean(world.use_blender_backdrop);
    const effectiveBgSpec = useBlenderBackdrop ? { mode: 'transparent' } : bgSpec;

    const manifestPayload = {
      complex_id: String(spec.complexId || activeComplex || '2HYY'),
      preset_id: String(spec.presetId || lookRecipe.preset_id || 'blender_gallery'),
      engine: 'cycles',
      device: 'auto',
      mode: 'headless_png',
      width,
      height,
      samples,
      denoise: true,
      denoiser: 'OPENIMAGEDENOISE',
      always_transparent_film: !useBlenderBackdrop,
      transparent_bg: false,
      background_hex: bgHex,
      lighting_preset: String(lighting.rig_id || 'soft_studio'),
      env_intensity: Number(lighting.env_strength ?? 1.0),
      exposure: Number(world.exposure ?? 1.0),
      view_transform: String(world.view_transform || 'AgX'),
      agx_look: String(world.agx_look || 'AgX - Punchy'),
      output_format: 'png',
      render_job_tag: 'gallery',
      look_recipe: lookRecipe,
      cycles_max_bounces: 16,
      cycles_transmission_bounces: 16,
      cycles_transparent_bounces: 20,
      cycles_adaptive_sampling: true,
      cycles_adaptive_threshold: 0.008,
      png_fast: false,
      camera: {
        position: camSnap.position,
        target: camSnap.target,
        up: camSnap.up,
        fov_deg: targetFov,
        projection: isOrtho ? 'orthographic' : 'perspective',
        ortho_scale: isOrtho ? Number(camSnap.ortho_scale ?? 32) : null,
        dof_enabled:
          Boolean(spec.dofEnabled ?? lookRecipe.camera?.dof_enabled) &&
          !isOrtho &&
          (explicitFstop != null || dofBlur > 0.5),
        dof_fstop: explicitFstop != null ? Number(explicitFstop) : blurToFstop(dofBlur, sceneRadius),
        dof_focus_point: dofFocusPoint,
        aperture_blades: Number(spec.apertureBlades || 7),
      },
      lights,
      blender_bin_path: activeBlenderCapabilities?.resolved_path || null,
    };

    const res = await bridge.runBlenderRender(stageId, manifestPayload);
    const rawBytes = await bridge.getBlenderRenderOutput(res.render_id);
    const comp = await compositePngBytesInBrowser(rawBytes, effectiveBgSpec, { dpi });
    return {
      result: res,
      width: comp.width,
      height: comp.height,
      pngBase64: uint8ArrayToBase64(comp.pngBytes),
    };
  }

  async function openBlenderStudio() {
    try {
      ui.clearError();
      ui.setBlenderRunning?.(true, 'mini_studio');
      ui.setBlenderProgress?.({
        stage: 'exporting',
        percent: 25,
        message: 'Exporting 3D scene (.glb)...',
      });
      const payload = await stageCurrentSceneForMiniStudio();
      ui.setBlenderProgress?.({
        stage: 'opening',
        percent: 90,
        message: 'Opening Render with Blender window...',
      });
      blenderStudioOpened = true;
      await bridge.openBlenderRenderWindow({
        type: 'ready',
        status: 'ready',
        ...payload,
      });
      ui.setBlenderProgress?.({
        stage: 'ready',
        percent: 100,
        message: 'Render with Blender window open',
      });
      return payload;
    } catch (err) {
      reportError(err);
      throw err;
    } finally {
      ui.setBlenderRunning?.(false);
    }
  }

  async function runBlenderRender(mode = 'open_render_window') {
    const cleanMode = ['open_render_window', 'open_viewport', 'headless_png'].includes(mode)
      ? mode
      : 'open_render_window';
    const initialCfg = ui.getBlenderConfig ? ui.getBlenderConfig() : {};
    const initialViewerState = {
      status: 'rendering',
      complex_id: activeComplex,
      preset_id: activePreset,
      config: initialCfg,
      progress: {
        stage: 'exporting',
        percent: 5,
        message: 'Exporting 3D scene (.glb)...',
      },
      result: null,
      error: null,
    };
    let lastWindowPushMs = 0;

    try {
      ui.clearError();
      ui.setBlenderRunning?.(true, cleanMode);
      ui.setBlenderProgress?.(initialViewerState.progress);

      if (cleanMode === 'headless_png') {
        await bridge.openBlenderRenderWindow(initialViewerState).catch(() => false);
      }

      await ensureStudioReady();
      if (typeof engine.exportGlbBlob !== 'function' || typeof engine.getBlenderScenePayload !== 'function') {
        throw new Error('StudioEngine is not initialized for Blender export.');
      }
      const glbBlob = await engine.exportGlbBlob({ includeAllComponents: false });
      const glbBytes = new Uint8Array(await glbBlob.arrayBuffer());
      const sceneMeta = engine.getBlenderScenePayload();
      const cfg = ui.getBlenderConfig ? ui.getBlenderConfig() : {};

      const stagingProgress = {
        stage: 'staging',
        percent: 15,
        message: 'Staging binary .glb for external Blender...',
      };
      ui.setBlenderProgress?.(stagingProgress);
      if (cleanMode === 'headless_png') {
        void bridge
          .updateBlenderRenderWindow({
            ...initialViewerState,
            complex_id: sceneMeta.complex_id,
            preset_id: sceneMeta.preset_id,
            config: cfg,
            progress: stagingProgress,
          })
          .catch(() => {});
      }

      const staged = await bridge.stageBlenderScene(glbBytes);

      const renderManifest = {
        ...sceneMeta,
        engine: cfg.engine || 'cycles',
        device: cfg.device || 'auto',
        mode: cleanMode,
        width: cfg.width || 1920,
        height: cfg.height || 1080,
        samples: cfg.samples || 64,
        denoise: Boolean(cfg.denoise ?? true),
        transparent_bg: Boolean(cfg.transparent_bg ?? false),
        blender_bin_path: cfg.blender_bin_path || activeBlenderCapabilities?.resolved_path || null,
      };

      const res = await bridge.runBlenderRender(staged.stage_id, renderManifest, {
        onProgress: (evt) => {
          ui.setBlenderProgress?.(evt);
          if (cleanMode === 'headless_png') {
            const now = Date.now();
            if (evt?.percent === 100 || now - lastWindowPushMs >= 80) {
              lastWindowPushMs = now;
              void bridge
                .updateBlenderRenderWindow({
                  status: 'rendering',
                  complex_id: renderManifest.complex_id,
                  preset_id: renderManifest.preset_id,
                  config: cfg,
                  progress: evt,
                  result: null,
                  error: null,
                })
                .catch(() => {});
            }
          }
        },
      });

      if (cleanMode === 'headless_png' && res?.render_id) {
        latestBlenderRenderResult = res;
        latestBlenderPngFilename = `kite_${renderManifest.complex_id}_${renderManifest.preset_id}_${renderManifest.engine}.png`;
        await bridge
          .updateBlenderRenderWindow({
            status: 'complete',
            complex_id: renderManifest.complex_id,
            preset_id: renderManifest.preset_id,
            config: cfg,
            filename: latestBlenderPngFilename,
            result: res,
            progress: { stage: 'complete', percent: 100, message: 'Render complete' },
            error: null,
          })
          .catch(() => {});

        const pngBytes = await bridge.getBlenderRenderPng(res.render_id);
        latestBlenderPngBytes = pngBytes;
        if (latestBlenderPreviewUrl && typeof URL?.revokeObjectURL === 'function') {
          URL.revokeObjectURL(latestBlenderPreviewUrl);
          latestBlenderPreviewUrl = null;
        }
        if (typeof Blob !== 'undefined' && typeof URL?.createObjectURL === 'function') {
          latestBlenderPreviewUrl = URL.createObjectURL(
            new Blob([pngBytes], { type: 'image/png' })
          );
        }
        ui.setBlenderResult?.(res, latestBlenderPreviewUrl);
      } else {
        ui.setBlenderResult?.(res, null);
      }
      return res;
    } catch (err) {
      if (err?.code === 'BATCH_CANCELLED') {
        const cancelProg = {
          stage: 'cancelled',
          percent: 0,
          message: 'Blender render cancelled.',
        };
        ui.setBlenderProgress?.(cancelProg);
        if (cleanMode === 'headless_png') {
          void bridge
            .updateBlenderRenderWindow({
              status: 'cancelled',
              complex_id: activeComplex,
              preset_id: activePreset,
              config: initialCfg,
              progress: cancelProg,
              result: null,
              error: 'Render cancelled by user.',
            })
            .catch(() => {});
        }
        return null;
      }
      if (cleanMode === 'headless_png') {
        void bridge
          .updateBlenderRenderWindow({
            status: 'error',
            complex_id: activeComplex,
            preset_id: activePreset,
            config: initialCfg,
            progress: { stage: 'error', percent: 0, message: 'Blender render failed' },
            result: null,
            error: formatError(err),
          })
          .catch(() => {});
      }
      reportError(err);
      throw err;
    } finally {
      ui.setBlenderRunning?.(false);
    }
  }

  async function cancelBlenderRender() {
    try {
      return await bridge.cancelBlenderRender();
    } catch (_) {
      return false;
    }
  }

  async function saveBlenderPng() {
    if (!latestBlenderPngBytes || latestBlenderPngBytes.byteLength === 0) return null;
    try {
      ui.clearError();
      return await downloadBinaryFile(
        latestBlenderPngFilename,
        'image/png',
        latestBlenderPngBytes,
        {
          filterName: 'PNG Image',
          extensions: ['png'],
        }
      );
    } catch (err) {
      reportError(err);
      return null;
    }
  }

  async function pickMdFile(kind = 'topology') {
    try {
      ui.clearError();
      const picked = await bridge.pickMdFile(kind);
      if (picked) {
        ui.setMdPickedPath?.(kind, picked);
      }
      return picked;
    } catch (err) {
      reportError(err);
      return null;
    }
  }

  function mdCacheKey(sessionId, alignMode, smoothWindow, refFrame, idx) {
    return `${sessionId}:${alignMode}:${smoothWindow}:${refFrame}:${idx}`;
  }

  function cacheMdFrame(key, frame) {
    if (mdFrameCache.has(key)) mdFrameCache.delete(key);
    mdFrameCache.set(key, frame);
    while (mdFrameCache.size > 256) {
      const oldestKey = mdFrameCache.keys().next().value;
      mdFrameCache.delete(oldestKey);
    }
  }

  function currentMdAlignMode() {
    if (!mdLiveAlign) return MdAlignMode.None;
    return mdActiveAlignMode || MdAlignMode.Backbone;
  }

  async function fetchMdFrameCached(idx, { alignModeOverride = null, refFrameOverride = null } = {}) {
    if (!mdSession) return null;
    const sessionId = mdSession.session_id;
    const alignMode = alignModeOverride || currentMdAlignMode();
    const smoothWindow = mdSmoothWindow;
    const refFrame =
      refFrameOverride !== null && refFrameOverride !== undefined
        ? Math.max(0, Math.trunc(Number(refFrameOverride) || 0))
        : mdActiveRefFrame;
    const key = mdCacheKey(sessionId, alignMode, smoothWindow, refFrame, idx);
    const cached = mdFrameCache.get(key);
    if (cached) {
      cacheMdFrame(key, cached);
      return cached;
    }
    let pending = mdInflightFrames.get(key);
    if (!pending) {
      pending = bridge
        .getMdFrame(sessionId, idx, alignMode, smoothWindow, refFrame)
        .then((frame) => {
          if (mdSession?.session_id === sessionId && frame) {
            cacheMdFrame(key, frame);
          }
          return frame;
        })
        .finally(() => {
          mdInflightFrames.delete(key);
        });
      mdInflightFrames.set(key, pending);
    }
    return pending;
  }

  function prefetchMdFrames(centerIdx, lookahead = 8) {
    if (!mdSession) return;
    const total = Number(mdSession.frame_count ?? 0);
    if (total <= 1) return;
    const alignMode = currentMdAlignMode();
    const smoothWindow = mdSmoothWindow;
    const refFrame = mdActiveRefFrame;
    const step = Math.max(1, mdPlaybackStep);
    for (let k = 1; k <= lookahead; k++) {
      let nextIdx = centerIdx + k * step;
      if (nextIdx >= total) {
        if (!mdPlaybackLoop) break;
        nextIdx %= total;
      }
      const key = mdCacheKey(mdSession.session_id, alignMode, smoothWindow, refFrame, nextIdx);
      if (!mdFrameCache.has(key) && !mdInflightFrames.has(key)) {
        void fetchMdFrameCached(nextIdx).catch(() => {});
      }
    }
  }

  async function ensureMdIntoMolstar() {
    if (!mdSession || !mdTopologyPdb) return false;
    await ensureMolstar();
    await molstar.loadMdTopologyPdb(mdTopologyPdb, {
      complexId: mdSession.title || mdSession.session_id,
      ligandRes: mdSession.ligand_res || undefined,
      atomCount: mdSession.solute_atoms,
    });
    molstarShowingMd = true;
    molstarLoadedComplexId = null;
    await molstar.setGridBox({
      center: activeGridBox.center,
      size: activeGridBox.size,
      visible: false,
    });
    molstar.resize();
    return true;
  }

  function stopMdPlayback() {
    mdPlaying = false;
    mdLastTickMs = 0;
    if (mdPlayRaf) {
      if (typeof globalThis.cancelAnimationFrame === 'function') {
        globalThis.cancelAnimationFrame(mdPlayRaf);
      }
      mdPlayRaf = null;
    }
    if (mdPlayTimer) {
      clearTimeout(mdPlayTimer);
      mdPlayTimer = null;
    }
    ui.setMdFrameState?.({
      frameIndex: mdFrameIndex,
      totalFrames: Number(mdSession?.frame_count ?? 0),
      playing: false,
    });
    updateMolstarPill();
  }

  function scheduleNextMdTick() {
    if (!mdPlaying || !mdSession) return;
    const total = Number(mdSession.frame_count ?? 0);
    if (total <= 1) {
      stopMdPlayback();
      return;
    }
    const advanceFrame = async (nowMs) => {
      mdPlayRaf = null;
      mdPlayTimer = null;
      if (!mdPlaying || !mdSession) return;
      const curTotal = Number(mdSession.frame_count ?? 0);
      if (curTotal <= 1) {
        stopMdPlayback();
        return;
      }
      const intervalMs = 1000 / Math.max(1, mdPlaybackFps);
      if (mdLastTickMs && nowMs - mdLastTickMs < intervalMs * 0.92) {
        scheduleNextMdTick();
        return;
      }
      mdLastTickMs =
        !mdLastTickMs || nowMs - mdLastTickMs > intervalMs * 2 ? nowMs : mdLastTickMs + intervalMs;

      if (!mdSeekBusy) {
        let nextIdx = mdFrameIndex + Math.max(1, mdPlaybackStep);
        if (nextIdx >= curTotal) {
          if (!mdPlaybackLoop) {
            stopMdPlayback();
            return;
          }
          nextIdx %= curTotal;
        }
        await seekMdFrame(nextIdx, { isPlaybackTick: true }).catch(() => {});
      }
      if (mdPlaying && mdSession) {
        scheduleNextMdTick();
      }
    };

    if (typeof globalThis.requestAnimationFrame === 'function') {
      mdPlayRaf = globalThis.requestAnimationFrame((ts) => {
        void advanceFrame(Number.isFinite(ts) ? ts : performance.now());
      });
    } else {
      const delayMs = Math.max(16, Math.round(1000 / Math.max(1, mdPlaybackFps)));
      mdPlayTimer = setTimeout(() => {
        void advanceFrame(performance.now());
      }, delayMs);
    }
  }

  function setMdPlaying(shouldPlay) {
    if (!shouldPlay) {
      stopMdPlayback();
      return false;
    }
    if (!mdSession || Number(mdSession.frame_count ?? 0) <= 1) {
      stopMdPlayback();
      return false;
    }
    if (mdPlaying) return true;
    mdPlaying = true;
    mdLastTickMs = 0;
    prefetchMdFrames(mdFrameIndex, 8);
    ui.setMdFrameState?.({
      frameIndex: mdFrameIndex,
      totalFrames: Number(mdSession.frame_count ?? 0),
      playing: true,
    });
    scheduleNextMdTick();
    return true;
  }

  function updateMdPlaybackSettings(opts = {}) {
    let invalidateCache = false;
    if (opts.fps != null && Number.isFinite(Number(opts.fps))) {
      mdPlaybackFps = Math.max(1, Math.min(60, Number(opts.fps)));
    }
    if (opts.step != null && Number.isFinite(Number(opts.step))) {
      mdPlaybackStep = Math.max(1, Math.min(20, Math.round(Number(opts.step))));
    }
    if (opts.smoothWindow != null && Number.isFinite(Number(opts.smoothWindow))) {
      const nextSmooth = Math.max(0, Math.min(15, Math.round(Number(opts.smoothWindow))));
      if (nextSmooth !== mdSmoothWindow) {
        mdSmoothWindow = nextSmooth;
        invalidateCache = true;
      }
    }
    if (typeof opts.loop === 'boolean') mdPlaybackLoop = opts.loop;
    if (typeof opts.liveAlign === 'boolean' && opts.liveAlign !== mdLiveAlign) {
      mdLiveAlign = opts.liveAlign;
      invalidateCache = true;
    }
    if (
      typeof opts.alignMode === 'string' &&
      Object.values(MdAlignMode).includes(opts.alignMode) &&
      opts.alignMode !== mdActiveAlignMode
    ) {
      mdActiveAlignMode = opts.alignMode;
      invalidateCache = true;
    }
    if (opts.referenceFrame !== undefined && opts.referenceFrame !== null) {
      const nextRef = Number(opts.referenceFrame);
      const total = Number(mdSession?.frame_count ?? 0);
      if (Number.isInteger(nextRef) && nextRef >= 0 && (total <= 0 || nextRef < total)) {
        if (nextRef !== mdActiveRefFrame) {
          mdActiveRefFrame = nextRef;
          invalidateCache = true;
        }
      }
    }
    if (invalidateCache) {
      mdAnalyzeGuard.invalidate();
      mdFrameStateRev += 1;
      mdFrameCache.clear();
      mdInflightFrames.clear();
      if (mdSession) {
        void seekMdFrame(mdFrameIndex).catch(() => {});
      }
    }
  }

  async function seekMdFrame(targetIdx, { isPlaybackTick = false, uiOnly = false } = {}) {
    if (!mdSession) return null;
    const total = Number(mdSession.frame_count ?? 0);
    if (total <= 0) return null;
    const clamped = Math.max(0, Math.min(total - 1, Math.round(Number(targetIdx) || 0)));
    mdPendingSeekIndex = clamped;
    if (mdSeekBusy) return null;

    mdSeekBusy = true;
    let lastDecoded = null;
    try {
      while (mdPendingSeekIndex !== null && mdSession) {
        const idx = mdPendingSeekIndex;
        mdPendingSeekIndex = null;
        const reqSessionId = mdSession.session_id;
        const reqRev = mdFrameStateRev;
        const reqRefFrame = mdActiveRefFrame;
        const frame = await fetchMdFrameCached(idx);
        if (!frame || !mdSession || mdSession.session_id !== reqSessionId || reqRev !== mdFrameStateRev) {
          if (mdPendingSeekIndex !== null) continue;
          break;
        }
        mdFrameIndex = idx;
        lastDecoded = frame;
        if (!uiOnly) {
          prefetchMdFrames(idx, mdPlaying ? 8 : 3);
        }
        ui.setMdFrameState?.({
          frameIndex: idx,
          totalFrames: total,
          timePs: frame.timePs,
          rmsdAngstrom: frame.rmsdAngstrom,
          ligandRmsdAngstrom: frame.ligandRmsdAngstrom ?? null,
          rgAngstrom: frame.rgAngstrom,
          referenceFrame: frame.referenceFrame ?? reqRefFrame,
          playing: mdPlaying,
        });
        if (
          !uiOnly &&
          mdActiveViewMode &&
          molstarInitialized &&
          molstarShowingMd &&
          mdSession?.session_id === reqSessionId &&
          reqRev === mdFrameStateRev
        ) {
          await molstar.applyMdFrame({
            frameIndex: idx,
            timePs: frame.timePs,
            coords: frame.coords,
          });
          if (!isPlaybackTick || mdPillTickCounter++ % 12 === 0) {
            updateMolstarPill();
          }
        }
      }
      if (!isPlaybackTick && !uiOnly) {
        bumpUiRevision();
      }
      return lastDecoded;
    } catch (err) {
      stopMdPlayback();
      reportError(err);
      throw err;
    } finally {
      mdSeekBusy = false;
    }
  }

  async function finishOpenMdSession(
    summary,
    { activateView = true, initialFrameIndex = 0, fromProjectLoad = false } = {}
  ) {
    if (!fromProjectLoad || activateView) {
      ui.setWelcomeVisible?.(false);
    }
    stopMdStoryboardPreview();
    if (activeComplex && !isEphemeralComplexId(activeComplex)) {
      mdPreViewPermanentComplexId = activeComplex;
    }
    const totalFrames = Math.max(1, Number(summary?.frame_count ?? 1));
    const clampedFrame = Math.max(
      0,
      Math.min(totalFrames - 1, Math.round(Number(initialFrameIndex) || 0))
    );
    mdSession = summary;
    mdActiveViewMode = Boolean(activateView);
    mdSyncedFrameKey = '';
    mdSyncedComplexId = '';
    mdFrameIndex = clampedFrame;
    mdActiveRefFrame = 0;
    mdActiveAlignMode = MdAlignMode.Backbone;
    mdAnalyzeGuard.invalidate();
    if (activateView || !fromProjectLoad) {
      hydrositeGuard.invalidate();
      ui.resetAnalysisPanels?.({ scope: 'md' });
      if (molstarInitialized) void molstar.setHydrositeOverlay?.([]);
    }
    const openRev = ++mdFrameStateRev;
    mdPendingSeekIndex = null;
    mdReport = null;
    mdStoryboard = normalizeMdStoryboard(
      { title: summary.title || 'MD Scenario', shots: [] },
      { totalFrames }
    );
    mdFrameCache.clear();
    mdInflightFrames.clear();
    mdLastTickMs = 0;
    const fetchedTopoPdb = await bridge.getMdTopologyPdb(summary.session_id);
    if (openRev !== mdFrameStateRev || mdSession?.session_id !== summary.session_id) {
      return null;
    }
    mdTopologyPdb = fetchedTopoPdb;
    ui.setMdSession?.(summary);
    ui.setMdStoryboard?.(mdStoryboard);
    ui.setMdStoryboardKeyMoments?.(detectMdKeyMoments(null, totalFrames));
    if (activateView) {
      if (activeTab === 'md' || molstarInitialized) {
        await ensureMdIntoMolstar();
      }
      await seekMdFrame(clampedFrame);
      updateMolstarPill();
    } else {
      ui.setMdFrameState?.({
        frameIndex: clampedFrame,
        totalFrames,
        playing: false,
      });
    }
    return summary;
  }

  async function openMdSession(req) {
    try {
      ui.clearError();
      stopMdPlayback();
      const prevId = mdSession?.session_id;
      ui.setMdBusy?.(true, 'Opening...');
      const summary = await bridge.openMdSession(req);
      if (prevId && prevId !== summary.session_id) {
        await bridge.closeMdSession(prevId).catch(() => false);
      }
      return await finishOpenMdSession(summary);
    } catch (err) {
      reportError(err);
      throw err;
    } finally {
      ui.setMdBusy?.(false);
    }
  }

  async function uploadMdSession(req) {
    try {
      ui.clearError();
      stopMdPlayback();
      const prevId = mdSession?.session_id;
      ui.setMdBusy?.(true, 'Uploading...');
      const summary = await bridge.uploadMdSession(req);
      if (prevId && prevId !== summary.session_id) {
        await bridge.closeMdSession(prevId).catch(() => false);
      }
      return await finishOpenMdSession(summary);
    } catch (err) {
      reportError(err);
      throw err;
    } finally {
      ui.setMdBusy?.(false);
    }
  }

  async function closeMdSession() {
    try {
      ui.clearError();
      stopMdPlayback();
      stopMdStoryboardPreview();
      const prevId = mdSession?.session_id;
      const wasViewingEphemeral = isEphemeralComplexId(activeComplex);
      for (const ephId of Array.from(ephemeralComplexIds)) {
        bridge._rawPdbCache?.delete?.(ephId);
        bridge._rawPdbCache?.delete?.(ephId.toLowerCase());
      }
      ephemeralComplexIds.clear();
      mdSession = null;
      mdActiveViewMode = false;
      mdSyncedFrameKey = '';
      mdSyncedComplexId = '';
      mdTopologyPdb = null;
      mdReport = null;
      mdStoryboard = { version: 1, title: 'MD Scenario', templateId: null, shots: [], totalDurationSec: 0 };
      mdGeometryReport = null;
      md2dOccupancyDiagram = null;
      if (mdRmsfHeatmapActive) {
        await setMdRmsfHeatmap(false);
      }
      mdFrameCache.clear();
      mdInflightFrames.clear();
      mdLastTickMs = 0;
      mdFrameIndex = 0;
      mdActiveRefFrame = 0;
      mdActiveAlignMode = MdAlignMode.Backbone;
      mdAnalyzeGuard.invalidate();
      hydrositeGuard.invalidate();
      ui.resetAnalysisPanels?.({ scope: 'md' });
      if (molstarInitialized) void molstar.setHydrositeOverlay?.([]);
      mdFrameStateRev += 1;
      ui.setMdSession?.(null);
      ui.setMdStoryboard?.(mdStoryboard);
      ui.setMdStoryboardKeyMoments?.([]);
      if (prevId) {
        await bridge.closeMdSession(prevId).catch(() => false);
      }
      if (studioInitialized && (studioComplexId === '__md_live__' || studioComplexId === '__md_preview__' || wasViewingEphemeral)) {
        await engine.clearCachedBundles?.({ preserveActive: false });
        studioComplexId = null;
        studioLoadedEntityId = null;
      }
      if (wasViewingEphemeral) {
        const restoreId =
          mdPreViewPermanentComplexId &&
          complexInventory.some((c) => c.id === mdPreViewPermanentComplexId)
            ? mdPreViewPermanentComplexId
            : complexInventory[0]?.id || null;
        if (restoreId) {
          molstarShowingMd = false;
          await selectComplex(restoreId);
        } else {
          activeComplex = null;
          molstarLoadedComplexId = null;
          ui.setWelcomeVisible?.(true);
        }
      } else if (molstarInitialized && molstarShowingMd) {
        molstarShowingMd = false;
        if (activeComplex) {
          await loadComplexIntoMolstar(activeComplex);
        } else {
          ui.setWelcomeVisible?.(true);
        }
      }
      updateMolstarPill();
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  }

  async function analyzeMdTrajectory(req = {}) {
    if (!mdSession?.session_id) return null;
    const reqSessionId = mdSession.session_id;
    const analyzeRev = mdAnalyzeGuard.next();
    let startedBusy = false;
    try {
      ui.clearError();
      ui.setMdAnalyzeError?.(null);
      const baseCfg = ui.getMdAnalyzeConfig ? ui.getMdAnalyzeConfig() : {};
      const merged = {
        ...baseCfg,
        ...req,
        session_id: reqSessionId,
      };
      // KS-29 & KS-36: validate all ranges/cutoffs/temperature/SASA strictly BEFORE starting analysis or invoking Rust.
      const normalizedReq = normalizeMdAnalyzeRequest(merged, {
        totalFrames: Number(mdSession.frame_count ?? 0) || null,
      });
      // KS-41: Sync any explicit programmatic overrides to the form BEFORE invoking async analysis so
      // subsequent user edits during execution are preserved and never overwritten on completion.
      if (req && typeof req === 'object' && Object.keys(req).length > 0) {
        ui.syncMdAnalyzeInputs?.(req);
      }
      ui.setMdFieldErrors?.([]);
      startedBusy = true;
      ui.setMdBusy?.(true, 'Analyzing...');
      const report = await bridge.analyzeMdTrajectory(normalizedReq);
      if (!mdAnalyzeGuard.isCurrent(analyzeRev) || !mdSession || mdSession.session_id !== reqSessionId) {
        return null;
      }
      mdReport = report;
      const nextRef = Number(report?.reference_frame ?? 0);
      const nextAlign = report?.align_mode || MdAlignMode.Backbone;
      const refOrAlignChanged =
        nextRef !== mdActiveRefFrame ||
        nextAlign !== mdActiveAlignMode ||
        (nextAlign === MdAlignMode.None && mdLiveAlign);
      mdActiveRefFrame = nextRef;
      mdActiveAlignMode = nextAlign;
      if (refOrAlignChanged) {
        mdFrameStateRev += 1;
        mdFrameCache.clear();
        mdInflightFrames.clear();
      }
      ui.setMdAnalysisReport?.(report, normalizedReq, { syncInputs: false });
      ui.setMdStoryboardKeyMoments?.(detectMdKeyMoments(report, mdSession.frame_count || 1));
      if (mdSession && mdSession.session_id === reqSessionId && mdAnalyzeGuard.isCurrent(analyzeRev)) {
        await seekMdFrame(mdFrameIndex).catch(() => {});
      }
      if (mdRmsfHeatmapActive && mdAnalyzeGuard.isCurrent(analyzeRev)) {
        void setMdRmsfHeatmap(true);
      }
      return report;
    } catch (err) {
      if (mdAnalyzeGuard.isCurrent(analyzeRev) && mdSession?.session_id === reqSessionId) {
        const fieldErrors = Array.isArray(err?.fieldErrors) && err.fieldErrors.length
          ? err.fieldErrors
          : err?.field
            ? [{ field: err.field, message: err?.message || String(err) }]
            : [];
        if (fieldErrors.length > 0) {
          ui.setMdFieldErrors?.(fieldErrors);
        }
        // KS-29 & KS-36: invalidate stale report & disable CSV export when analysis request is rejected or fails.
        mdReport = null;
        ui.setMdAnalysisReport?.(null);
        ui.setMdAnalyzeError?.(err?.message || String(err));
        reportError(err);
      }
      throw err;
    } finally {
      if (startedBusy && mdAnalyzeGuard.isCurrent(analyzeRev)) {
        ui.setMdBusy?.(false);
      }
    }
  }

  async function computeMdGeometrySeries(req = {}) {
    try {
      if (!mdSession?.session_id) return null;
      if (req?.autoPresetOnly) {
        if (mdGeometryReport) return mdGeometryReport;
        const firstPreset = mdSession.geometry_presets?.[0];
        if (!firstPreset) return null;
        req = {
          session_id: mdSession.session_id,
          kind: firstPreset.kind,
          atoms: firstPreset.atoms,
          label: firstPreset.label,
        };
      }
      if (typeof bridge.computeMdGeometrySeries !== 'function') return null;
      ui.clearError();
      const baseCfg = ui.getMdAnalyzeConfig ? ui.getMdAnalyzeConfig() : {};
      const safeNonNegInt = (v, fallback) => {
        const n = Number(v);
        return v !== '' && v !== null && v !== undefined && Number.isInteger(n) && n >= 0 ? n : fallback;
      };
      const safePosInt = (v, fallback) => {
        const n = Number(v);
        return v !== '' && v !== null && v !== undefined && Number.isInteger(n) && n >= 1 ? n : fallback;
      };
      const report = await bridge.computeMdGeometrySeries({
        align_mode: baseCfg.align_mode || currentMdAlignMode(),
        start_frame: safeNonNegInt(baseCfg.start_frame, 0),
        end_frame:
          baseCfg.end_frame === null || baseCfg.end_frame === undefined || baseCfg.end_frame === ''
            ? null
            : safePosInt(baseCfg.end_frame, null),
        stride: safePosInt(baseCfg.stride, 1),
        ...req,
        session_id: mdSession.session_id,
      });
      mdGeometryReport = report;
      ui.setMdGeometryReport?.(report);
      return report;
    } catch (err) {
      reportError(err);
      throw err;
    }
  }

  async function setMdRmsfHeatmap(enabled = true) {
    const want = Boolean(enabled);
    if (want) {
      if (!mdReport?.rmsf?.length) return false;
      const hm = computeRmsfHeatmapColors(mdReport);
      if (!mdRmsfHeatmapActive) {
        mdRmsfPrevResidueColors = { ...(activeSceneAppearance?.residueOverrides?.colors || {}) };
      }
      mdRmsfHeatmapActive = true;
      activeSceneAppearance = normalizeSceneAppearance({
        ...activeSceneAppearance,
        residueOverrides: {
          ...(activeSceneAppearance?.residueOverrides || createDefaultResidueOverrides()),
          colors: hm.colors,
        },
      });
      if (molstarInitialized) {
        const camBefore = molstar.getCameraSnapshot?.([0, 0, 0]);
        await molstar.applySceneAppearance?.(activeSceneAppearance).catch(() => {});
        if (camBefore) molstar.setCameraSnapshot?.(camBefore, [0, 0, 0]);
      }
      ui.setMdRmsfHeatmapState?.({ active: true, minRmsf: hm.p05, maxRmsf: hm.p95 });
      return hm;
    }
    if (!mdRmsfHeatmapActive) {
      ui.setMdRmsfHeatmapState?.({ active: false });
      return false;
    }
    mdRmsfHeatmapActive = false;
    activeSceneAppearance = normalizeSceneAppearance({
      ...activeSceneAppearance,
      residueOverrides: {
        ...(activeSceneAppearance?.residueOverrides || createDefaultResidueOverrides()),
        colors: mdRmsfPrevResidueColors || {},
      },
    });
    mdRmsfPrevResidueColors = null;
    if (molstarInitialized) {
      const camBefore = molstar.getCameraSnapshot?.([0, 0, 0]);
      await molstar.applySceneAppearance?.(activeSceneAppearance).catch(() => {});
      if (camBefore) molstar.setCameraSnapshot?.(camBefore, [0, 0, 0]);
    }
    ui.setMdRmsfHeatmapState?.({ active: false });
    return true;
  }

  async function refreshMd2dOccupancyDiagram({ autoOnly = false } = {}) {
    try {
      if (!mdSession?.session_id) return null;
      if (autoOnly && md2dOccupancyDiagram) return md2dOccupancyDiagram;
      if (
        typeof bridge.snapshotMdFrameToComplex !== 'function' ||
        typeof bridge.getInteractionDiagram2d !== 'function'
      ) {
        return null;
      }
      ui.clearError();
      const targetIdx = Math.max(0, Number(mdFrameIndex) || 0);
      const snap = await bridge.snapshotMdFrameToComplex(
        mdSession.session_id,
        targetIdx,
        currentMdAlignMode(),
        { ephemeral: true }
      );
      if (!snap?.id) return null;
      if (snap.is_ephemeral) {
        ephemeralComplexIds.add(String(snap.id).toUpperCase());
      }
      const diagram = await bridge.getInteractionDiagram2d(snap.id, {
        ligandId: null,
        centeredCoords: null,
      });
      md2dOccupancyDiagram = diagram || null;
      ui.setMd2dOccupancyDiagram?.(md2dOccupancyDiagram, { frameIndex: targetIdx });
      return md2dOccupancyDiagram;
    } catch (err) {
      reportError(err);
      return null;
    }
  }

  async function scoreMdBindingEnergy(req = {}) {
    try {
      if (!mdSession?.session_id) return null;
      if (typeof bridge.scoreMdBindingEnergy !== 'function') return null;
      ui.clearError();
      ui.setMdBusy?.(true, 'Scoring ΔG...');
      const rep = await bridge.scoreMdBindingEnergy({
        session_id: mdSession.session_id,
        engine: req?.engine || 'built_in_vina_empirical',
        sample_count: Number(req?.sample_count ?? 12) || 12,
        use_cluster_medoids: Boolean(req?.use_cluster_medoids),
        align_mode: currentMdAlignMode(),
      });
      ui.setMdBindingEnergyReport?.(rep);
      return rep;
    } catch (err) {
      reportError(err);
      return null;
    } finally {
      ui.setMdBusy?.(false);
    }
  }

  async function loadMdThermodynamics(opts = {}) {
    try {
      if (typeof bridge.parseMdThermodynamics !== 'function') return null;
      ui.clearError();
      if (opts?.openPicker) {
        if (typeof bridge.pickMdFile === 'function') {
          const pickedPath = await bridge.pickMdFile('thermodynamics');
          if (!pickedPath) return null;
          const rep = await bridge.parseMdThermodynamics({ path: pickedPath });
          ui.setMdThermodynamicsReport?.(rep);
          return rep;
        }
        opts.fileInput?.click?.();
        return null;
      }
      const rep = await bridge.parseMdThermodynamics({
        path: opts?.path || null,
        filename: opts?.filename || null,
        content_base64: opts?.content_base64 || null,
      });
      ui.setMdThermodynamicsReport?.(rep);
      return rep;
    } catch (err) {
      reportError(err);
      return null;
    }
  }

  async function compareMdRuns(req = {}) {
    try {
      if (typeof bridge.compareMdReports !== 'function') return null;
      const runs = Array.isArray(req?.runs) ? req.runs : [];
      if (runs.length < 2) return null;
      ui.clearError();
      const rep = await bridge.compareMdReports({
        runs,
        base_run_id: req?.base_run_id || null,
        target_run_id: req?.target_run_id || null,
      });
      ui.setMdComparisonReport?.(rep);
      return rep;
    } catch (err) {
      reportError(err);
      return null;
    }
  }

  async function exportMdCsv(kind = MdExportKind.TimeSeries) {
    try {
      if (!mdSession?.session_id) return null;
      ui.clearError();
      const map = {
        hbonds: MdExportKind.Contacts,
        metals: MdExportKind.Contacts,
        interaction_timeline: MdExportKind.InteractionTimeline,
        sid: MdExportKind.InteractionTimeline,
        pca: MdExportKind.Pca,
        clusters: MdExportKind.Clusters,
        cluster_medoids_pdb: MdExportKind.ClusterMedoidsPdb,
        dssp: MdExportKind.Dssp,
        dccm: MdExportKind.Dccm,
        binding_energy: MdExportKind.BindingEnergy,
      };
      const mappedKind = map[kind] || kind;
      // KS-36 & KS-39: block stale/outdated analysis exports AND assert exact cached report revision in Rust.
      let expectedReportRevision = null;
      if (mappedKind !== MdExportKind.BindingEnergy) {
        const refMismatch =
          mdReport && Number(mdReport.reference_frame ?? 0) !== Number(mdActiveRefFrame ?? 0);
        if (!mdReport || ui.isMdReportStale?.() || refMismatch) {
          throw new Error(
            'MD analysis report is missing or outdated for the current parameters/reference; run Trajectory Analytics before exporting.'
          );
        }
        if (mdReport.report_revision != null && Number.isFinite(Number(mdReport.report_revision))) {
          expectedReportRevision = Math.trunc(Number(mdReport.report_revision));
        }
      }
      const out = await bridge.exportMdCsv(mdSession.session_id, mappedKind, {
        expectedReportRevision,
      });
      const isPdb = mappedKind === MdExportKind.ClusterMedoidsPdb;
      return await downloadBinaryFile(
        out.filename,
        out.mimeType || (isPdb ? 'chemical/x-pdb; charset=utf-8' : 'text/csv; charset=utf-8'),
        out.bytes,
        isPdb
          ? { filterName: 'Multi-MODEL PDB Structure', extensions: ['pdb'] }
          : { filterName: 'CSV Spreadsheet', extensions: ['csv'] }
      );
    } catch (err) {
      const msg = String(err?.message || err || '');
      if (
        msg.includes('no valid cached MD analysis report') ||
        msg.includes('MD analysis report changed')
      ) {
        mdReport = null;
        ui.setMdAnalysisReport?.(null);
        ui.setMdAnalyzeError?.(msg);
      }
      reportError(err);
      throw err;
    }
  }

  async function syncActiveMdFrameToWorkspace({ targetTab = activeTab, preserveWorldCam = null } = {}) {
    if (!mdSession?.session_id || !mdTopologyPdb) return false;
    const alignMode = currentMdAlignMode();
    const frameIdx = Math.max(0, Number(mdFrameIndex) || 0);
    const desiredKey = `${mdSession.session_id}:${frameIdx}:${alignMode}:${mdActiveRefFrame}`;

    if (activeComplex && !isEphemeralComplexId(activeComplex)) {
      mdPreViewPermanentComplexId = activeComplex;
    }

    // Already synced to this exact MD frame & alignment: just ensure target renderer shows it.
    if (desiredKey === mdSyncedFrameKey && mdSyncedComplexId && activeComplex === mdSyncedComplexId) {
      ui.setWelcomeVisible?.(false);
      if (targetTab !== 'studio' && (!molstarInitialized || molstarShowingMd)) {
        molstarShowingMd = false;
        await loadComplexIntoMolstar(activeComplex);
        await molstar.applySceneAppearance?.(activeSceneAppearance);
        if (preserveWorldCam) {
          molstar.setCameraSnapshot?.(preserveWorldCam, [0, 0, 0]);
        }
      }
      return true;
    }

    if (typeof bridge.snapshotMdFrameToComplex === 'function') {
      try {
        const prevSyncedId = mdSyncedComplexId;
        // KS-33: transient MD frame inspection NEVER registers a permanent docking receptor or mutates campaign targets.
        const summary = await bridge.snapshotMdFrameToComplex(
          mdSession.session_id,
          frameIdx,
          alignMode,
          { ephemeral: true }
        );
        if (summary?.id) {
          if (prevSyncedId && prevSyncedId !== summary.id && isEphemeralComplexId(prevSyncedId)) {
            bridge._rawPdbCache?.delete?.(prevSyncedId);
            bridge._rawPdbCache?.delete?.(prevSyncedId.toLowerCase());
            ephemeralComplexIds.delete(String(prevSyncedId).toUpperCase());
          }
          ephemeralComplexIds.add(String(summary.id).toUpperCase());
          mdSyncedFrameKey = desiredKey;
          mdSyncedComplexId = summary.id;
          molstarShowingMd = false;
          await selectComplex(summary.id, {
            fromMdSync: true,
            ephemeralPreview: true,
            preserveMolstarWorldCam: preserveWorldCam,
          });
          return true;
        }
      } catch {
        // Fall back to direct live MD frame projection below if snapshot endpoint is unavailable.
      }
    }

    // Fallback: keep current MD frame directly visible in Mol* / Studio without blanking viewport
    ui.setWelcomeVisible?.(false);
    if (targetTab === 'studio') {
      const frame = await fetchMdFrameCached(frameIdx).catch(() => null);
      if (frame?.coords) {
        await ensureStudioEngine();
        const framePdb = applyCoordsToPdbText(mdTopologyPdb, frame.coords);
        await engine.setComplexFromPdb(
          '__md_live__',
          { pdbText: framePdb, ligandRes: mdSession.ligand_res || undefined },
          {
            sceneAppearance: activeSceneAppearance,
            resetCamera: !preserveWorldCam,
            forceRebuild: true,
          }
        );
        studioComplexId = '__md_live__';
        studioAppliedAppearanceJson = JSON.stringify(activeSceneAppearance);
        const c = engine.getLigandCentroid?.();
        if (Array.isArray(c) && c.length === 3) {
          activeLigandCentroid = c;
        }
        if (preserveWorldCam) {
          const studioCam = crystalToStudioCamera(preserveWorldCam, activeLigandCentroid);
          await engine.applyCameraSnapshot?.(studioCam);
          hasSyncedCamera = true;
          ui.setStudioSyncStatus('Synced from MD Frame', 'ok');
        }
      }
    } else if (!molstarShowingMd) {
      await ensureMdIntoMolstar();
      await seekMdFrame(frameIdx).catch(() => {});
      if (preserveWorldCam) {
        molstar.setCameraSnapshot?.(preserveWorldCam, [0, 0, 0]);
      }
    }
    return false;
  }

  async function snapshotMdFrameToComplex(
    frameIdx = mdFrameIndex,
    targetTab = 'studio',
    { promoteToLibrary = false } = {}
  ) {
    try {
      if (!mdSession?.session_id) return null;
      ui.clearError();
      stopMdPlayback();
      const targetIdx = Number(frameIdx ?? mdFrameIndex) || 0;
      const alignMode = currentMdAlignMode();
      const prevWorldCam = molstarInitialized ? molstar.getCameraSnapshot?.([0, 0, 0]) : null;
      if (activeComplex && !isEphemeralComplexId(activeComplex)) {
        mdPreViewPermanentComplexId = activeComplex;
      }
      const prevSyncedId = mdSyncedComplexId;
      const summary = await bridge.snapshotMdFrameToComplex(
        mdSession.session_id,
        targetIdx,
        alignMode,
        { ephemeral: !promoteToLibrary }
      );
      if (promoteToLibrary) {
        const complexes = await bridge.listComplexes().catch(() => []);
        if (Array.isArray(complexes) && complexes.length > 0) {
          complexInventory = complexes.map((c) => ({
            ...c,
            title: COMPLEX_CONFIGS[c.id]?.title || c.title || c.id,
          }));
        }
        ui.setComplexOptions(complexInventory, summary.id);
        mdPreViewPermanentComplexId = summary.id;
      } else {
        if (prevSyncedId && prevSyncedId !== summary.id && isEphemeralComplexId(prevSyncedId)) {
          bridge._rawPdbCache?.delete?.(prevSyncedId);
          bridge._rawPdbCache?.delete?.(prevSyncedId.toLowerCase());
          ephemeralComplexIds.delete(String(prevSyncedId).toUpperCase());
        }
        ephemeralComplexIds.add(String(summary.id).toUpperCase());
      }
      mdActiveViewMode = !promoteToLibrary;
      mdFrameIndex = targetIdx;
      mdSyncedFrameKey = `${mdSession.session_id}:${targetIdx}:${alignMode}:${mdActiveRefFrame}`;
      mdSyncedComplexId = summary.id;
      molstarShowingMd = false;
      await selectComplex(summary.id, {
        fromMdSync: !promoteToLibrary,
        ephemeralPreview: !promoteToLibrary,
        preserveMolstarWorldCam: prevWorldCam,
        mdFrameIndex: targetIdx,
      });
      if (targetTab === 'studio') {
        await sendToStudio();
      } else {
        await switchTab(targetTab);
      }
      return summary;
    } catch (err) {
      reportError(err);
      throw err;
    }
  }

  function cancelMdMovie() {
    if (mdMovieAbortController) {
      mdMovieAbortController.abort();
      return true;
    }
    return false;
  }

  function captureMolstarThumbnailDataUrl() {
    if (!molstarInitialized || !molstar.canvasEl || typeof document === 'undefined') return null;
    try {
      molstar._flushCanvasSync?.();
      const cv = document.createElement('canvas');
      cv.width = 160;
      cv.height = 90;
      const ctx = cv.getContext('2d');
      if (!ctx) return null;
      ctx.fillStyle = '#f5f7fa';
      ctx.fillRect(0, 0, 160, 90);
      const sw = molstar.canvasEl.width || 160;
      const sh = molstar.canvasEl.height || 90;
      const scale = Math.min(160 / sw, 90 / sh);
      const dw = Math.round(sw * scale);
      const dh = Math.round(sh * scale);
      ctx.drawImage(molstar.canvasEl, Math.round((160 - dw) * 0.5), Math.round((90 - dh) * 0.5), dw, dh);
      return cv.toDataURL('image/jpeg', 0.72);
    } catch {
      return null;
    }
  }

  function buildShotAppearanceFromEval(baseAppearance, ev, { forStudio = false } = {}) {
    const base = normalizeSceneAppearance(baseAppearance);
    const nextSurfVis = Boolean(ev.surfaceVisible);
    const nextSurfOp = nextSurfVis ? Math.max(0.08, Math.min(1.0, Number(ev.surfaceOpacity ?? 0.35))) : 0;
    const nextSliceMode = ev.sliceMode === 'view-plane' ? 'view-plane' : 'none';
    const nextSliceOffset = Number(ev.sliceOffset ?? 0) || 0;
    const useGlassVeil = forStudio && nextSurfVis && nextSurfOp < 0.85;
    let nextSurface;
    if (useGlassVeil) {
      const { sssProfile: _dropSss, ...surfaceRest } = base.components.surface;
      nextSurface = {
        ...surfaceRest,
        visible: true,
        material: 'frosted-glass',
        subPresetId: 'ghost-pocket-veil',
        color: '#f4f8fc',
        roughness: 0.02,
        metalness: 0.0,
        opacity: 0.82,
        textureScale: 1.5,
        materialProfile: {
          ior: 1.16,
          transmission: 0.98,
          thickness: 0.0,
          attenuationDistance: 22.0,
          fresnelFalloff: 0.92,
          dispersion: 0.0,
          clearcoat: 0.88,
          clearcoatRoughness: 0.04,
        },
      };
    } else {
      nextSurface = {
        ...base.components.surface,
        visible: nextSurfVis,
        opacity: nextSurfVis ? nextSurfOp : base.components.surface.opacity,
      };
    }
    return normalizeSceneAppearance({
      ...base,
      components: {
        ...base.components,
        cartoon: {
          ...base.components.cartoon,
          visible: ev.cartoonVisible !== false,
        },
        surface: nextSurface,
      },
      viewOptics: {
        ...base.viewOptics,
        sliceMode: nextSliceMode,
        sliceOffset: nextSliceOffset,
      },
    });
  }

  async function syncMolstarStoryboardShotAppearance(shotOrEv) {
    if (!molstarInitialized || !shotOrEv) return;
    const curSurf = molstar._sceneAppearance?.components?.surface;
    const curVo = molstar._sceneAppearance?.viewOptics;
    const wantVis = Boolean(shotOrEv.surfaceVisible && (shotOrEv.surfaceOpacity ?? 0.35) > 0.015);
    const wantOp = wantVis ? Math.max(0.08, Math.min(1.0, Number(shotOrEv.surfaceOpacity ?? 0.35))) : 0;
    const wantSlice = shotOrEv.sliceMode === 'view-plane' ? 'view-plane' : 'none';
    const wantSliceOff = Number(shotOrEv.sliceOffset ?? 0) || 0;
    const curVis = Boolean(curSurf?.visible);
    const curOp = Number(curSurf?.opacity ?? 0.35);
    const curSlice = curVo?.sliceMode === 'view-plane' ? 'view-plane' : 'none';
    const curSliceOff = Number(curVo?.sliceOffset ?? 0) || 0;
    const changed =
      wantVis !== curVis ||
      (wantVis && Math.abs(wantOp - curOp) > 0.05) ||
      wantSlice !== curSlice ||
      (wantSlice !== 'none' && Math.abs(wantSliceOff - curSliceOff) > 0.5);
    if (changed) {
      await molstar.applySceneAppearance?.(buildShotAppearanceFromEval(activeSceneAppearance, shotOrEv));
    }
  }

  function syncMdStoryboardToUi(selectShotId = null) {
    const totalFrames = Math.max(1, Number(mdSession?.frame_count ?? 1));
    mdStoryboard = normalizeMdStoryboard(mdStoryboard, { totalFrames });
    ui.setMdStoryboard?.(mdStoryboard, selectShotId ? { selectShotId } : {});
    return mdStoryboard;
  }

  async function applyMdStoryboardTemplate(templateId = 'fly-in-dynamics') {
    if (!mdSession?.session_id || !mdTopologyPdb) return null;
    stopMdPlayback();
    stopMdStoryboardPreview();
    const totalFrames = Math.max(1, Number(mdSession.frame_count ?? 1));
    if (!molstarShowingMd) {
      await ensureMdIntoMolstar();
    }
    let autoCameras = null;
    try {
      const f0 = await fetchMdFrameCached(0);
      const pdb0 = f0?.coords ? applyCoordsToPdbText(mdTopologyPdb, f0.coords) : mdTopologyPdb;
      const parsed0 = parsePDB(pdb0, mdSession.ligand_res || undefined);
      autoCameras = computeAutoScenarioCameras(parsed0, { fovDeg: 36 });
    } catch {}

    const fallbackCam = molstarInitialized ? molstar.getCameraSnapshot?.([0, 0, 0]) : null;
    mdStoryboard = buildMdStoryboardFromTemplate(templateId, {
      totalFrames,
      autoCameras,
      baseCamera: autoCameras?.overviewCamera || fallbackCam,
      pocketCenter: autoCameras?.pocketCenter || null,
      mdReport,
      title: mdSession.title || mdSession.session_id || 'MD Trajectory',
    });

    const shot0 = mdStoryboard.shots[0];
    if (shot0) {
      await seekMdFrame(shot0.startFrame).catch(() => {});
      await syncMolstarStoryboardShotAppearance(shot0).catch(() => {});
      if (shot0.camera && molstarInitialized) {
        molstar.setCameraSnapshot?.(shot0.camera, [0, 0, 0]);
        molstar._flushCanvasSync?.();
        await new Promise((r) =>
          typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => r()) : setTimeout(r, 16)
        );
      }
      const thumb = captureMolstarThumbnailDataUrl();
      if (thumb) {
        shot0.thumbnail = thumb;
      }
    }

    ui.setMdChartTab?.('storyboard');
    return syncMdStoryboardToUi(shot0?.id || null);
  }

  async function captureMdStoryboardShot(customPatch = {}) {
    if (!mdSession?.session_id || !mdTopologyPdb) return null;
    stopMdStoryboardPreview();
    const totalFrames = Math.max(1, Number(mdSession.frame_count ?? 1));
    if (!molstarShowingMd) {
      await ensureMdIntoMolstar();
    }
    const cam = molstarInitialized ? molstar.getCameraSnapshot?.([0, 0, 0]) : null;
    const thumb = captureMolstarThumbnailDataUrl();
    const idx = mdStoryboard.shots.length;
    const prev = idx > 0 ? mdStoryboard.shots[idx - 1] : null;
    const isRangeFromPrev = prev && mdFrameIndex !== prev.endFrame && mdFrameIndex !== prev.startFrame;
    const newShot = createStoryboardShot(
      {
        label: `${idx + 1}. ${isRangeFromPrev ? `Dynamics #${prev.endFrame + 1}→#${mdFrameIndex + 1}` : `View Frame #${mdFrameIndex + 1}`}`,
        caption: `${mdSession.title || 'MD'} · Shot ${idx + 1}`,
        durationSec: isRangeFromPrev ? 4.0 : 2.5,
        mdMode: isRangeFromPrev ? 'play' : 'hold',
        startFrame: isRangeFromPrev ? Math.min(prev.endFrame, mdFrameIndex) : mdFrameIndex,
        endFrame: isRangeFromPrev ? Math.max(prev.endFrame, mdFrameIndex) : mdFrameIndex,
        camera: cam,
        cameraTransition: 'arc',
        cameraOrbit: 'none',
        surfaceVisible: Boolean(activeSceneAppearance?.components?.surface?.visible),
        surfaceOpacity: Number(activeSceneAppearance?.components?.surface?.opacity ?? 0.35),
        thumbnail: thumb,
        ...customPatch,
      },
      { totalFrames, fallbackCamera: cam, index: idx }
    );
    mdStoryboard = {
      ...mdStoryboard,
      shots: [...mdStoryboard.shots, newShot],
    };
    ui.setMdChartTab?.('storyboard');
    syncMdStoryboardToUi(newShot.id);
    return newShot;
  }

  async function focusMdStoryboardShot(shotId) {
    const shot = mdStoryboard.shots.find((s) => s.id === shotId);
    if (!shot || !mdSession) return false;
    stopMdStoryboardPreview();
    if (!molstarShowingMd) {
      await ensureMdIntoMolstar();
    }
    await seekMdFrame(shot.startFrame).catch(() => {});
    await syncMolstarStoryboardShotAppearance(shot).catch(() => {});
    if (shot.camera && molstarInitialized) {
      molstar.setCameraSnapshot?.(shot.camera, [0, 0, 0]);
    }
    return true;
  }

  function updateMdStoryboardShot(shotId, patch = {}) {
    const idx = mdStoryboard.shots.findIndex((s) => s.id === shotId);
    if (idx < 0) return null;
    const totalFrames = Math.max(1, Number(mdSession?.frame_count ?? 1));
    const cur = mdStoryboard.shots[idx];
    const updated = createStoryboardShot({ ...cur, ...patch, id: cur.id }, { totalFrames, fallbackCamera: cur.camera, index: idx });
    const nextShots = [...mdStoryboard.shots];
    nextShots[idx] = updated;
    mdStoryboard = { ...mdStoryboard, shots: nextShots };
    return syncMdStoryboardToUi(cur.id);
  }

  async function recaptureMdStoryboardShotCamera(shotId) {
    if (!molstarInitialized) return null;
    const cam = molstar.getCameraSnapshot?.([0, 0, 0]);
    const thumb = captureMolstarThumbnailDataUrl();
    return updateMdStoryboardShot(shotId, { camera: cam, ...(thumb ? { thumbnail: thumb } : {}) });
  }

  function moveMdStoryboardShot(shotId, delta) {
    const idx = mdStoryboard.shots.findIndex((s) => s.id === shotId);
    const target = idx + delta;
    if (idx < 0 || target < 0 || target >= mdStoryboard.shots.length) return null;
    const next = [...mdStoryboard.shots];
    const [item] = next.splice(idx, 1);
    next.splice(target, 0, item);
    mdStoryboard = { ...mdStoryboard, shots: next };
    return syncMdStoryboardToUi(shotId);
  }

  function duplicateMdStoryboardShot(shotId) {
    const idx = mdStoryboard.shots.findIndex((s) => s.id === shotId);
    if (idx < 0) return null;
    const src = mdStoryboard.shots[idx];
    const copy = {
      ...src,
      id: `shot_${Date.now()}_${mdStoryboard.shots.length + 1}`,
      label: `${src.label} (Copy)`.slice(0, 64),
      camera: { ...src.camera, position: [...src.camera.position], target: [...src.camera.target], up: [...src.camera.up] },
    };
    const next = [...mdStoryboard.shots];
    next.splice(idx + 1, 0, copy);
    mdStoryboard = { ...mdStoryboard, shots: next };
    return syncMdStoryboardToUi(copy.id);
  }

  function deleteMdStoryboardShot(shotId) {
    const next = mdStoryboard.shots.filter((s) => s.id !== shotId);
    mdStoryboard = { ...mdStoryboard, shots: next };
    return syncMdStoryboardToUi(next[0]?.id || null);
  }

  function clearMdStoryboard() {
    stopMdStoryboardPreview();
    mdStoryboard = { ...mdStoryboard, templateId: null, autoFramed: false, shots: [], totalDurationSec: 0 };
    if (molstarInitialized && molstarShowingMd) {
      void molstar.applySceneAppearance?.(activeSceneAppearance).catch(() => {});
    }
    return syncMdStoryboardToUi(null);
  }

  async function saveMdStoryboardJson() {
    if (!mdStoryboard.shots.length) return null;
    const jsonText = serializeMdStoryboard(mdStoryboard);
    const stem = String(mdStoryboard.title || mdSession?.title || 'md_scenario')
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '_')
      .slice(0, 42) || 'md_scenario';
    return downloadBinaryFile(
      `${stem}.kitemovie.json`,
      'application/json; charset=utf-8',
      new TextEncoder().encode(jsonText),
      { filterName: 'KITE Movie Storyboard JSON', extensions: ['json'] }
    );
  }

  function loadMdStoryboardJson(jsonText) {
    try {
      stopMdStoryboardPreview();
      const totalFrames = Math.max(1, Number(mdSession?.frame_count ?? 1));
      const fallbackCamera = molstarInitialized ? molstar.getCameraSnapshot?.([0, 0, 0]) : null;
      mdStoryboard = parseMdStoryboardJson(jsonText, { totalFrames, fallbackCamera });
      ui.setMdChartTab?.('storyboard');
      const firstId = mdStoryboard.shots[0]?.id || null;
      const synced = syncMdStoryboardToUi(firstId);
      if (firstId) {
        void focusMdStoryboardShot(firstId).catch(() => {});
      }
      return synced;
    } catch (err) {
      reportError(err);
      return null;
    }
  }

  function stopMdStoryboardPreview({ restoreCamera = false } = {}) {
    if (mdStoryboardPreviewRaf !== null) {
      cancelAnimationFrame(mdStoryboardPreviewRaf);
      mdStoryboardPreviewRaf = null;
    }
    const wasPreviewing = mdStoryboardPreviewing;
    mdStoryboardPreviewing = false;
    mdStoryboardPreviewBusy = false;
    ui.setMdStoryboardPreviewState?.({ active: false });
    if (wasPreviewing && molstarInitialized) {
      void molstar.applySceneAppearance?.(activeSceneAppearance).catch(() => {});
      if (restoreCamera && mdStoryboardPreviewOrigCam) {
        molstar.setCameraSnapshot?.(mdStoryboardPreviewOrigCam, [0, 0, 0]);
      }
    }
    mdStoryboardPreviewOrigCam = null;
  }

  async function previewMdStoryboard() {
    if (!mdSession?.session_id || !mdTopologyPdb || !mdStoryboard.shots.length) return false;
    stopMdPlayback();
    stopMdStoryboardPreview();
    if (!molstarShowingMd) {
      await ensureMdIntoMolstar();
    }
    mdStoryboardPreviewOrigCam = molstarInitialized ? molstar.getCameraSnapshot?.([0, 0, 0]) : null;
    const ev0 = evaluateStoryboardAtTime(mdStoryboard, 0);
    if (ev0) {
      await seekMdFrame(ev0.mdFrameIndex).catch(() => {});
      await syncMolstarStoryboardShotAppearance(ev0).catch(() => {});
      if (molstarInitialized && ev0.camera) {
        molstar.setCameraSnapshot?.(ev0.camera, [0, 0, 0]);
      }
    }
    mdStoryboardPreviewing = true;
    mdStoryboardPreviewStartMs = performance.now();
    let lastAppliedFrame = ev0 ? ev0.mdFrameIndex : -1;
    let lastAppSig = ev0
      ? `${ev0.surfaceVisible ? 1 : 0}:${Math.round(ev0.surfaceOpacity * 10)}:${ev0.cartoonVisible ? 1 : 0}:${ev0.sliceMode}:${Math.round(ev0.sliceOffset)}`
      : '';

    const tick = () => {
      if (!mdStoryboardPreviewing || !mdSession) return;
      const elapsedSec = (performance.now() - mdStoryboardPreviewStartMs) / 1000;
      const ev = evaluateStoryboardAtTime(mdStoryboard, elapsedSec);
      if (!ev) {
        stopMdStoryboardPreview();
        return;
      }

      if (molstarInitialized && ev.camera) {
        molstar.setCameraSnapshot?.(ev.camera, [0, 0, 0]);
      }
      ui.setMdStoryboardPreviewState?.({
        active: true,
        shotIndex: ev.shotIndex,
        timeSec: ev.timeSec,
        totalDurationSec: ev.totalDurationSec,
        caption: ev.caption,
        captionAlpha: ev.captionAlpha,
      });

      const appSig = `${ev.surfaceVisible ? 1 : 0}:${Math.round(ev.surfaceOpacity * 10)}:${ev.cartoonVisible ? 1 : 0}:${ev.sliceMode}:${Math.round(ev.sliceOffset)}`;
      const needFrame = ev.mdFrameIndex !== lastAppliedFrame;
      const needApp = appSig !== lastAppSig;
      if (!mdStoryboardPreviewBusy && (needFrame || needApp)) {
        mdStoryboardPreviewBusy = true;
        const targetFrame = ev.mdFrameIndex;
        if (needFrame) lastAppliedFrame = targetFrame;
        if (needApp) lastAppSig = appSig;
        void (async () => {
          try {
            if (needFrame) {
              const frame = await fetchMdFrameCached(targetFrame);
              if (frame && mdStoryboardPreviewing && molstarInitialized && molstarShowingMd) {
                mdFrameIndex = targetFrame;
                await molstar.applyMdFrame({
                  frameIndex: targetFrame,
                  timePs: frame.timePs,
                  coords: frame.coords,
                });
                prefetchMdFrames(targetFrame, 6);
              }
            }
            if (needApp && mdStoryboardPreviewing && molstarInitialized) {
              const previewApp = buildShotAppearanceFromEval(activeSceneAppearance, ev);
              await molstar.applySceneAppearance?.(previewApp);
            }
          } catch {} finally {
            mdStoryboardPreviewBusy = false;
          }
        })();
      }

      if (elapsedSec >= ev.totalDurationSec) {
        stopMdStoryboardPreview();
        return;
      }
      mdStoryboardPreviewRaf = requestAnimationFrame(tick);
    };
    mdStoryboardPreviewRaf = requestAnimationFrame(tick);
    return true;
  }

  async function toggleMdStoryboardPreview() {
    if (mdStoryboardPreviewing) {
      stopMdStoryboardPreview();
      return false;
    }
    return previewMdStoryboard();
  }

  function buildMdMovieRmsdSeries(frameIndices, { activeRefFrame = mdActiveRefFrame, activeAlignMode = currentMdAlignMode() } = {}) {
    const frames = [];
    const reportMatchesActive =
      Boolean(mdReport && Array.isArray(mdReport.frames) && mdReport.frames.length > 0) &&
      !ui.isMdReportStale?.() &&
      Number(mdReport.reference_frame ?? 0) === activeRefFrame &&
      (mdReport.align_mode || MdAlignMode.Backbone) === activeAlignMode;
    if (reportMatchesActive) {
      for (const f of mdReport.frames) {
        frames.push({
          frameIndex: Number(f.frame_index ?? 0),
          timePs: Number(f.time_ps ?? 0),
          backbone:
            f.backbone_rmsd_angstrom !== null &&
            f.backbone_rmsd_angstrom !== undefined &&
            Number.isFinite(Number(f.backbone_rmsd_angstrom))
              ? Number(f.backbone_rmsd_angstrom)
              : null,
          ligand:
            f.ligand_rmsd_angstrom !== null &&
            f.ligand_rmsd_angstrom !== undefined &&
            Number.isFinite(Number(f.ligand_rmsd_angstrom))
              ? Number(f.ligand_rmsd_angstrom)
              : null,
        });
      }
      return { frames, fromReport: true, reportMatchesActive: true };
    }
    return { frames, fromReport: false, reportMatchesActive: false, plannedCount: frameIndices.length };
  }

  function formatMovieEta(ms) {
    const sec = Math.max(0, Math.round(ms / 1000));
    if (sec < 60) return `${sec}s`;
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}m ${s}s`;
  }

  async function renderMdMovie(rawConfig = null, opts = {}) {
    if (mdMovieRendering) {
      return null;
    }
    if (!mdSession?.session_id || !mdTopologyPdb) {
      const err = new Error('Open an MD trajectory session in Tab 4 before rendering a video.');
      reportError(err);
      throw err;
    }

    const totalFrames = Math.max(1, Number(mdSession.frame_count ?? 1));
    const userCfg = rawConfig || ui.getMdMovieConfig?.() || {};
    const plan = planMdMovieFrames(userCfg, { totalFrames });
    const cfg = plan.config;
    const activeSbInput = opts.storyboard || (userCfg.useStoryboard !== false && mdStoryboard.shots.length > 0 ? mdStoryboard : null);
    const sbPlan =
      activeSbInput && Array.isArray(activeSbInput.shots) && activeSbInput.shots.length > 0
        ? planStoryboardFrames(activeSbInput, { fps: cfg.fps, totalFrames })
        : null;
    const outputFrameCount = sbPlan ? sbPlan.frameCount : plan.frameCount;
    const plannedMdIndices = sbPlan ? sbPlan.schedule.map((s) => s.mdFrameIndex) : plan.frameIndices;
    const totalDurationPs = Math.max(
      0,
      Number(mdSession.end_time_ps ?? 0) - Number(mdSession.start_time_ps ?? 0)
    );
    const movieTitle =
      cfg.title ||
      (sbPlan ? sbPlan.storyboard.title : null) ||
      mdSession.title ||
      mdSession.session_id ||
      'MD Trajectory';

    ui.clearError();
    stopMdPlayback();
    stopMdStoryboardPreview();

    const abortCtrl = new AbortController();
    mdMovieAbortController = abortCtrl;
    mdMovieRendering = true;

    const origFrameIdx = mdFrameIndex;
    const origTab = activeTab;
    let origMolstarCam = null;
    let origStudioSamples = engine.maxSamples;
    let origStudioComplex = studioComplexId;
    let studioResized = false;
    let sink = null;

    const compCanvas = document.createElement('canvas');
    compCanvas.width = plan.width;
    compCanvas.height = plan.height;
    const compCtx = compCanvas.getContext('2d');
    if (!compCtx) {
      mdMovieRendering = false;
      mdMovieAbortController = null;
      throw new Error('Failed to create 2D compositor canvas for MD movie export.');
    }

    const previewCanvas = document.createElement('canvas');
    previewCanvas.width = 320;
    previewCanvas.height = Math.max(180, Math.round((320 * plan.height) / Math.max(1, plan.width)));
    const previewCtx = previewCanvas.getContext('2d');

    const movieRefFrame = mdActiveRefFrame;
    const movieAlignMode = currentMdAlignMode();
    const rmsdSeries = buildMdMovieRmsdSeries(plannedMdIndices, {
      activeRefFrame: movieRefFrame,
      activeAlignMode: movieAlignMode,
    });
    const reportByFrame = new Map();
    if (rmsdSeries.reportMatchesActive && Array.isArray(mdReport?.frames)) {
      for (const rf of mdReport.frames) {
        reportByFrame.set(Number(rf.frame_index), rf);
      }
    }
    const resolveMovieFrameMetrics = (frameIdx, frame) => {
      const repRow = reportByFrame.get(frameIdx);
      const pickMetric = (primary, fallback) => {
        if (primary !== null && primary !== undefined && Number.isFinite(Number(primary))) {
          return Number(primary);
        }
        if (fallback !== null && fallback !== undefined && Number.isFinite(Number(fallback))) {
          return Number(fallback);
        }
        return null;
      };
      return {
        bbRmsd: pickMetric(repRow?.backbone_rmsd_angstrom, frame?.rmsdAngstrom),
        ligRmsd: pickMetric(repRow?.ligand_rmsd_angstrom, frame?.ligandRmsdAngstrom),
        rgVal: pickMetric(repRow?.rg_angstrom, frame?.rgAngstrom),
      };
    };

    const modeTag = sbPlan ? `Scenario (${sbPlan.storyboard.shots.length} shots)` : 'Linear';
    ui.setMdMovieProgress?.({
      active: true,
      percent: 0,
      message: `Initializing ${cfg.engine === 'studio' ? 'Studio WebGPU' : 'Mol*'} ${modeTag} (${outputFrameCount} frames @ ${plan.width}×${plan.height})...`,
    });

    const tStart = performance.now();

    try {
      sink = await createMdVideoSink({
        format: cfg.format,
        width: plan.width,
        height: plan.height,
        fps: cfg.fps,
        bitrate: plan.bitrate,
        manifest: {
          title: movieTitle,
          session_id: mdSession.session_id,
          engine: cfg.engine,
          mode: sbPlan ? 'storyboard' : 'linear',
          storyboard_shots: sbPlan ? sbPlan.storyboard.shots.length : 0,
          camera_motion: sbPlan ? 'storyboard' : cfg.cameraMotion,
          start_frame: cfg.startFrame,
          end_frame: cfg.endFrame,
          stride: cfg.stride,
          align_mode: currentMdAlignMode(),
          smooth_window: mdSmoothWindow,
          visualization_mode: resolveEffectiveStudioAppearance(activeSceneAppearance, { forEngine: false }).effectiveStudioMode,
          artistic_style_id: resolveEffectiveStudioAppearance(activeSceneAppearance, { forEngine: false }).activeArtisticStyleId,
          artistic_style_name: resolveEffectiveStudioAppearance(activeSceneAppearance, { forEngine: false }).activeArtisticStyleName,
        },
      });

      const reportProgress = (completedCount, curFrameIdx, previewDataUrl = null, shotTag = '') => {
        const pct = Math.round((completedCount / Math.max(1, outputFrameCount)) * 100);
        const elapsed = performance.now() - tStart;
        const avgPerFrame = completedCount > 0 ? elapsed / completedCount : 0;
        const remaining = Math.max(0, (outputFrameCount - completedCount) * avgPerFrame);
        const etaTxt = completedCount > 0 && completedCount < outputFrameCount ? ` · ETA ${formatMovieEta(remaining)}` : '';
        const shotPrefix = shotTag ? `${shotTag} · ` : '';
        const msg = `${shotPrefix}Frame ${completedCount}/${outputFrameCount} (MD #${curFrameIdx + 1})${etaTxt}`;
        ui.setMdMovieProgress?.({
          active: true,
          percent: pct,
          message: msg,
          ...(previewDataUrl ? { previewDataUrl } : {}),
        });
        opts.onProgress?.({
          completed: completedCount,
          total: outputFrameCount,
          frameIndex: curFrameIdx,
          percent: pct,
          elapsedMs: Math.round(elapsed),
        });
      };

      const capturePreviewDataUrl = () => {
        if (!previewCtx) return null;
        previewCtx.clearRect(0, 0, previewCanvas.width, previewCanvas.height);
        previewCtx.drawImage(compCanvas, 0, 0, previewCanvas.width, previewCanvas.height);
        try {
          return previewCanvas.toDataURL('image/jpeg', 0.78);
        } catch {
          return null;
        }
      };

      if (cfg.engine === 'studio') {
        await ensureStudioEngine();
        origStudioSamples = engine.maxSamples;
        origStudioComplex = studioComplexId;

        const firstIdx = plannedMdIndices[0];
        const firstFrame = await fetchMdFrameCached(firstIdx);
        if (!firstFrame) throw new Error(`Failed to decode initial MD frame ${firstIdx}`);
        const firstPdb = applyCoordsToPdbText(mdTopologyPdb, firstFrame.coords);
        const firstParsed = parsePDB(firstPdb, mdSession.ligand_res || undefined);
        const fixedCenter = [
          firstParsed.originalCentroid.x,
          firstParsed.originalCentroid.y,
          firstParsed.originalCentroid.z,
        ];
        const lockedSecondaryStructure = firstParsed.secondaryStructure || null;

        let baseCam = null;
        if (molstarInitialized && molstarShowingMd && typeof molstar.getCameraSnapshot === 'function') {
          baseCam = molstar.getCameraSnapshot(fixedCenter);
        } else if (typeof engine.getCameraSnapshot === 'function') {
          baseCam = engine.getCameraSnapshot();
        }

        const baseMovieAppearance = normalizeSceneAppearance(opts.sceneAppearance || activeSceneAppearance);
        if (!baseMovieAppearance.components.cartoon.visible && !baseMovieAppearance.components.surface.visible) {
          baseMovieAppearance.components.cartoon.visible = true;
        }
        const bgHex = baseMovieAppearance.backgroundHex || '#ffffff';

        engine.setMaxSamples(cfg.studioSamples);
        engine.setOverrideRenderSize(plan.width, plan.height);
        studioResized = true;

        let lastRenderedMdIdx = -1;
        let lastStudioAppSig = '';

        for (let k = 0; k < outputFrameCount; k += 1) {
          if (abortCtrl.signal.aborted) {
            throw new Error('MD movie rendering cancelled');
          }
          const sbEv = sbPlan ? sbPlan.schedule[k] : null;
          const frameIdx = sbEv ? sbEv.mdFrameIndex : plannedMdIndices[k];
          const frame = k === 0 && frameIdx === firstIdx ? firstFrame : await fetchMdFrameCached(frameIdx);
          if (!frame) throw new Error(`Failed to decode MD frame ${frameIdx}`);
          prefetchMdFrames(frameIdx, 4);

          const { bbRmsd, ligRmsd, rgVal } = resolveMovieFrameMetrics(frameIdx, frame);
          if (!rmsdSeries.fromReport) {
            rmsdSeries.frames.push({
              frameIndex: frameIdx,
              timePs: Number(frame.timePs ?? 0),
              backbone: bbRmsd,
              ligand: ligRmsd,
            });
          }

          const frameAppearance = sbEv
            ? buildShotAppearanceFromEval(baseMovieAppearance, sbEv, { forStudio: true })
            : baseMovieAppearance;
          const studioAppSig = sbEv
            ? `${sbEv.surfaceVisible ? 1 : 0}:${Math.round(sbEv.surfaceOpacity * 10)}:${sbEv.cartoonVisible ? 1 : 0}:${sbEv.sliceMode}:${Math.round(sbEv.sliceOffset)}`
            : 'base';

          let frameCam = null;
          if (sbEv?.camera) {
            frameCam = crystalToStudioCamera(sbEv.camera, fixedCenter);
          } else if (baseCam) {
            const progress01 = outputFrameCount > 1 ? k / outputFrameCount : 0;
            frameCam = computeMovieCameraSnapshot(baseCam, cfg.cameraMotion, progress01, {
              rockAmplitudeDeg: cfg.rockAmplitudeDeg,
            });
          }

          // Smart BVH Reuse: during Hold/Fly-In/Turntable frames with unchanged MD geometry,
          // skip full PDB + cartoon + BVH rebuild and update only camera/material (3-4x faster!).
          if (k === 0 || frameIdx !== lastRenderedMdIdx) {
            const framePdb = k === 0 && frameIdx === firstIdx ? firstPdb : applyCoordsToPdbText(mdTopologyPdb, frame.coords);
            await engine.setComplexFromPdb(
              '__md_movie__',
              {
                pdbText: framePdb,
                ligandRes: mdSession.ligand_res || undefined,
                fixedCenter,
                secondaryStructure: lockedSecondaryStructure,
              },
              {
                sceneAppearance: frameAppearance,
                resetCamera: !frameCam && k === 0,
                cameraSnapshot: frameCam,
                forceRebuild: true,
                fixedCenter,
                secondaryStructure: lockedSecondaryStructure,
              }
            );
            lastRenderedMdIdx = frameIdx;
            lastStudioAppSig = studioAppSig;
          } else if (studioAppSig !== lastStudioAppSig) {
            await engine.setSceneAppearance(frameAppearance, { resetCamera: false });
            if (frameCam) {
              await engine.applyCameraSnapshot(frameCam);
            }
            lastStudioAppSig = studioAppSig;
          } else if (frameCam) {
            await engine.applyCameraSnapshot(frameCam);
          }

          if (!baseCam && k === 0 && typeof engine.getCameraSnapshot === 'function') {
            baseCam = engine.getCameraSnapshot();
          }

          await engine.waitForRenderComplete({ timeoutMs: 120000, signal: abortCtrl.signal });
          if (engine.renderBackend === 'webgpu' && engine.pathTracer?.scene && engine.triangles > 0) {
            engine.pathTracer.renderTo(null);
          }

          compositeMdMovieFrame(
            compCtx,
            engine.canvas,
            {
              frameIndex: frameIdx,
              totalFrames,
              timePs: frame.timePs,
              totalDurationPs,
              rmsdAngstrom: bbRmsd,
              ligandRmsdAngstrom: ligRmsd,
              rgAngstrom: rgVal,
            },
            {
              width: plan.width,
              height: plan.height,
              backgroundHex: bgHex,
              showHud: sbEv ? (cfg.showHud && sbEv.showHud) : cfg.showHud,
              showRmsdPlot: sbEv ? (cfg.showRmsdPlot && sbEv.showRmsdPlot) : cfg.showRmsdPlot,
              hudTheme: cfg.hudTheme,
              title: movieTitle,
              rmsdSeries,
              caption: sbEv?.caption || '',
              captionAlpha: sbEv?.captionAlpha ?? 0,
            }
          );

          await sink.addFrame(compCanvas, k);
          reportProgress(
            k + 1,
            frameIdx,
            capturePreviewDataUrl(),
            sbEv ? `Shot ${sbEv.shotIndex + 1}/${sbEv.shotCount}` : ''
          );
        }
      } else {
        // Fast Mol* WebGL2 3D MD movie capture
        if (!molstarShowingMd) {
          await ensureMdIntoMolstar();
        }
        origMolstarCam = molstar.getCameraSnapshot?.([0, 0, 0]) || null;
        const baseCam = origMolstarCam;
        let lastMolstarAppSig = '';
        let lastMolstarMdIdx = -1;

        for (let k = 0; k < outputFrameCount; k += 1) {
          if (abortCtrl.signal.aborted) {
            throw new Error('MD movie rendering cancelled');
          }
          const sbEv = sbPlan ? sbPlan.schedule[k] : null;
          const frameIdx = sbEv ? sbEv.mdFrameIndex : plannedMdIndices[k];
          const frame = await fetchMdFrameCached(frameIdx);
          if (!frame) throw new Error(`Failed to decode MD frame ${frameIdx}`);
          prefetchMdFrames(frameIdx, 6);

          const { bbRmsd, ligRmsd, rgVal } = resolveMovieFrameMetrics(frameIdx, frame);
          if (!rmsdSeries.fromReport) {
            rmsdSeries.frames.push({
              frameIndex: frameIdx,
              timePs: Number(frame.timePs ?? 0),
              backbone: bbRmsd,
              ligand: ligRmsd,
            });
          }

          if (frameIdx !== lastMolstarMdIdx) {
            await molstar.applyMdFrame({
              frameIndex: frameIdx,
              timePs: frame.timePs,
              coords: frame.coords,
            });
            lastMolstarMdIdx = frameIdx;
          }

          if (sbEv) {
            const molAppSig = `${sbEv.surfaceVisible ? 1 : 0}:${Math.round(sbEv.surfaceOpacity * 10)}:${sbEv.cartoonVisible ? 1 : 0}:${sbEv.sliceMode}:${Math.round(sbEv.sliceOffset)}`;
            if (molAppSig !== lastMolstarAppSig) {
              const frameApp = buildShotAppearanceFromEval(activeSceneAppearance, sbEv);
              await molstar.applySceneAppearance?.(frameApp);
              lastMolstarAppSig = molAppSig;
            }
            if (sbEv.camera) {
              molstar.setCameraSnapshot?.(sbEv.camera, [0, 0, 0]);
            }
          } else if (baseCam && cfg.cameraMotion !== 'static') {
            const progress01 = outputFrameCount > 1 ? k / outputFrameCount : 0;
            const frameCam = computeMovieCameraSnapshot(baseCam, cfg.cameraMotion, progress01, {
              rockAmplitudeDeg: cfg.rockAmplitudeDeg,
            });
            if (frameCam) {
              molstar.setCameraSnapshot?.(frameCam, [0, 0, 0]);
            }
          }

          molstar._flushCanvasSync?.();
          await new Promise((r) =>
            typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => r()) : setTimeout(r, 16)
          );

          compositeMdMovieFrame(
            compCtx,
            molstar.canvasEl,
            {
              frameIndex: frameIdx,
              totalFrames,
              timePs: frame.timePs,
              totalDurationPs,
              rmsdAngstrom: bbRmsd,
              ligandRmsdAngstrom: ligRmsd,
              rgAngstrom: rgVal,
            },
            {
              width: plan.width,
              height: plan.height,
              backgroundHex: '#ffffff',
              showHud: sbEv ? (cfg.showHud && sbEv.showHud) : cfg.showHud,
              showRmsdPlot: sbEv ? (cfg.showRmsdPlot && sbEv.showRmsdPlot) : cfg.showRmsdPlot,
              hudTheme: cfg.hudTheme,
              title: movieTitle,
              rmsdSeries,
              caption: sbEv?.caption || '',
              captionAlpha: sbEv?.captionAlpha ?? 0,
            }
          );

          await sink.addFrame(compCanvas, k);
          const wantPreview = k === 0 || k === outputFrameCount - 1 || k % 6 === 0;
          reportProgress(
            k + 1,
            frameIdx,
            wantPreview ? capturePreviewDataUrl() : null,
            sbEv ? `Shot ${sbEv.shotIndex + 1}/${sbEv.shotCount}` : ''
          );
        }
      }

      ui.setMdMovieProgress?.({
        active: true,
        percent: 99,
        message: 'Finalizing video container...',
      });
      const encoded = await sink.finalize();
      const elapsedMs = Math.round(performance.now() - tStart);
      const safeStem = String(movieTitle || 'md_trajectory')
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 48) || 'md_trajectory';
      const filename = `kite_md_${safeStem}_${cfg.engine}_${cfg.resolution}_${cfg.fps}fps.${encoded.extension}`;

      let saveRes = { saved: false, cancelled: false, path: null, bytes_written: 0 };
      const sizeMb = (encoded.bytes.byteLength / (1024 * 1024)).toFixed(2);
      const noticeTxt = encoded.fallbackNotice ? ` (${encoded.fallbackNotice})` : '';
      const fmtExt = encoded.actualFormat === 'mp4' ? '.mp4' : '.zip';

      if (opts.skipDownload) {
        ui.setMdMovieProgress?.({
          active: false,
          done: true,
          saved: false,
          encodedOnly: true,
          percent: 100,
          savedLabel: `Encoded ${fmtExt} (not saved)`,
          message: `Encoded in memory (not written to disk): ${encoded.frameCount} frames · ${encoded.durationSec}s · ${sizeMb} MB (${(elapsedMs / 1000).toFixed(1)}s)${noticeTxt}`,
        });
      } else {
        ui.setMdMovieProgress?.({
          active: true,
          percent: 99,
          stageBadge: 'Saving…',
          message: `Encoding complete (${sizeMb} MB) · awaiting save location...`,
        });
        saveRes = await downloadBinaryFile(filename, encoded.mimeType, encoded.bytes, {
          filterName: encoded.actualFormat === 'mp4' ? 'MP4 Video (H.264)' : 'ZIP PNG Sequence',
          extensions: [encoded.extension],
        });
        const trulySaved = Boolean(
          saveRes?.saved === true && !saveRes?.cancelled && Number(saveRes?.bytes_written ?? 0) > 0
        );
        if (trulySaved) {
          ui.setMdMovieProgress?.({
            active: false,
            done: true,
            saved: true,
            percent: 100,
            savedLabel: encoded.actualFormat === 'mp4' ? 'Saved .mp4' : 'Saved .zip',
            message: `Saved ${encoded.frameCount} frames · ${encoded.durationSec}s · ${sizeMb} MB (${(elapsedMs / 1000).toFixed(1)}s)${noticeTxt}`,
          });
        } else if (saveRes?.cancelled) {
          ui.setMdMovieProgress?.({
            active: false,
            done: false,
            saved: false,
            saveCancelled: true,
            percent: 100,
            message: `Save cancelled — encoded ${fmtExt} (${sizeMb} MB) was not written to disk.`,
          });
        } else {
          ui.setMdMovieProgress?.({
            active: false,
            done: false,
            saved: false,
            error: true,
            errorBadge: 'Save Failed',
            percent: 0,
            message: `Save failed — ${fmtExt} file was not written to disk.`,
          });
        }
      }

      let finalSaved = Boolean(
        !opts.skipDownload &&
          saveRes?.saved === true &&
          !saveRes?.cancelled &&
          Number(saveRes?.bytes_written ?? 0) > 0
      );
      return {
        filename,
        ...encoded,
        elapsedMs,
        saved: finalSaved,
        cancelled: Boolean(saveRes?.cancelled),
        encodedOnly: Boolean(opts.skipDownload),
        saveResult: saveRes,
        ...(opts.returnBytes ? {} : { bytes: undefined, byteLength: encoded.bytes.byteLength }),
      };
    } catch (err) {
      sink?.abort?.();
      const cancelled = abortCtrl.signal.aborted || /cancelled/i.test(String(err?.message || ''));
      if (cancelled) {
        ui.setMdMovieProgress?.({
          active: false,
          cancelled: true,
          percent: 0,
          message: 'Video render cancelled.',
        });
        return { cancelled: true };
      }
      ui.setMdMovieProgress?.({
        active: false,
        error: true,
        percent: 0,
        message: `Render failed: ${err?.message || err}`,
      });
      reportError(err);
      throw err;
    } finally {
      mdMovieRendering = false;
      mdMovieAbortController = null;
      if (studioResized) {
        try {
          engine.setMaxSamples(origStudioSamples);
          engine.setOverrideRenderSize(null, null);
          if (origStudioComplex && origStudioComplex !== '__md_movie__' && activeLoadedPayload) {
            studioComplexId = null;
          }
        } catch {}
      }
      if (origMolstarCam && molstarInitialized && molstarShowingMd) {
        try {
          await molstar.applySceneAppearance?.(activeSceneAppearance).catch(() => {});
          molstar.setCameraSnapshot?.(origMolstarCam, [0, 0, 0]);
        } catch {}
      }
      if (mdSession && origTab === 'md') {
        void seekMdFrame(origFrameIdx).catch(() => {});
      }
    }
  }

  async function refreshProjectAudit() {
    if (isWebEdition || typeof bridge.getProjectAudit !== 'function') {
      return null;
    }
    try {
      const audit = await bridge.getProjectAudit();
      lastProjectAudit = audit || null;
      ui.setProjectAuditSnapshot?.(lastProjectAudit);
      return lastProjectAudit;
    } catch (err) {
      console.warn('[KiteStudio] refreshProjectAudit failed:', err);
      return null;
    }
  }

  function collectProjectBookmark() {
    const bookmarkComplex = isEphemeralComplexId(activeComplex)
      ? mdPreViewPermanentComplexId
      : activeComplex;
    const hasMd = Boolean(mdSession?.session_id);
    return {
      active_tab: activeTab,
      active_complex: bookmarkComplex,
      active_run_id: activeDockingResult?.run_id ?? null,
      selected_pose_id: activePose?.pose_id ?? null,
      active_batch_id: activeBatchId ?? null,
      active_md_session_id: mdSession?.session_id ?? null,
      md_view_active: hasMd ? Boolean(mdActiveViewMode) : null,
      active_md_frame_index: hasMd ? Math.max(0, Math.round(Number(mdFrameIndex) || 0)) : null,
      studio_preset: activePreset || null,
      camera: captureCurrentCameraSnapshot(),
      view_optics: normalizeViewOptics(activeSceneAppearance?.viewOptics),
      residue_overrides: normalizeResidueOverrides(activeSceneAppearance?.residueOverrides),
      scene_appearance: prepareSceneAppearanceForProjectSave(activeSceneAppearance),
      residue_label_config: normalizeResidueLabelConfig(activeResidueLabelConfig),
      measurements: [...activeMeasurements],
    };
  }

  async function applyLoadedProjectResponse(resp, { tabSeqAtOpen = userTabSwitchSeq } = {}) {
    if (!resp) return null;
    ui.setWelcomeVisible?.(false);
    invalidateWorkContext('project', { clearTab5: true });
    activeBatchRowFailed = null;
    syncAnalyzeLigandTargetGuard();
    ligandUploadRevMap.clear();
    ligandLibrarySeq += 1;
    receptorUploadSeq += 1;
    stopPoseStream();
    stopMdPlayback();
    stopMdStoryboardPreview();
    mdFrameStateRev += 1;
    mdPendingSeekIndex = null;
    mdFrameCache.clear();
    mdInflightFrames.clear();
    bridge._rawPdbCache?.clear?.();
    ephemeralComplexIds.clear();
    mdPreViewPermanentComplexId = null;
    studioLoadedEntityId = null;
    receptorGridBoxes.clear();
    studioComplexId = null;
    studioLoadedPoseKey = null;
    hasSyncedCamera = false;
    if (studioInitialized && typeof engine?.clearCachedBundles === 'function') {
      await engine.clearCachedBundles({ preserveActive: false }).catch(() => {});
    }

    const fallbackComplexes = Array.isArray(resp.restored_complexes) ? resp.restored_complexes : [];
    const complexes = await bridge.listComplexes().catch(() => fallbackComplexes);
    if (Array.isArray(complexes) && complexes.length > 0) {
      complexInventory = complexes.map((c) => ({
        ...c,
        title: COMPLEX_CONFIGS[c.id]?.title || c.title || c.id,
      }));
    } else if (fallbackComplexes.length > 0) {
      complexInventory = fallbackComplexes.map((c) => ({
        ...c,
        title: COMPLEX_CONFIGS[c.id]?.title || c.title || c.id,
      }));
    }

    await refreshLigandLibrary().catch(() => []);

    const bookmark = resp.manifest?.bookmark || null;
    const targetComplex =
      bookmark?.active_complex ||
      resp.active_docking_result?.complex_id ||
      complexInventory[0]?.id ||
      activeComplex;

    // Seed per-receptor GridBoxes strictly from THIS restored project archive (never prior project!)
    if (resp.restored_boxes && typeof resp.restored_boxes === 'object') {
      for (const [cid, gb] of Object.entries(resp.restored_boxes)) {
        if (cid && gb && Array.isArray(gb.center) && Array.isArray(gb.size)) {
          receptorGridBoxes.set(String(cid).toUpperCase(), {
            center: [...gb.center],
            size: [...gb.size],
            padding_angstrom: Number(gb.padding_angstrom ?? 4.0),
            box_mode: 'custom',
          });
        }
      }
    }
    if (
      targetComplex &&
      resp.active_grid_box &&
      Array.isArray(resp.active_grid_box.center) &&
      Array.isArray(resp.active_grid_box.size)
    ) {
      receptorGridBoxes.set(String(targetComplex).toUpperCase(), {
        center: [...resp.active_grid_box.center],
        size: [...resp.active_grid_box.size],
        padding_angstrom: Number(resp.active_grid_box.padding_angstrom ?? 4.0),
        box_mode: 'custom',
      });
    }

    molstarShowingMd = false;
    // F01: Opening a confirmed .kiteproj archive ALWAYS begins a clean document session
    // (wipes prior Undo/Redo, A/B snapshots, pending timers, custom HDRI, residue overrides, and pre-reveal state,
    // even when opening another independent file containing the same PDB ID).
    resetDocumentStudioSession({ resetAppearance: true });
    ui.setComplexOptions(complexInventory, targetComplex);
    await selectComplex(targetComplex, { fromProjectLoad: true });

    if (resp.active_grid_box) {
      await applyGridBox({ ...resp.active_grid_box, visible: true }, { skipBackendSync: true, fromProjectLoad: true });
    }

    if (
      resp.active_batch_report &&
      (!targetComplex ||
        String(resp.active_batch_report.complex_id || '').toUpperCase() ===
          String(targetComplex).toUpperCase())
    ) {
      activeBatchReport = resp.active_batch_report;
      activeBatchId = resp.active_batch_report.batch_id;
      ui.setBatchReport(resp.active_batch_report);
    } else {
      activeBatchReport = null;
      activeBatchId = null;
      ui.setBatchReport?.(null);
    }

    if (
      resp.active_docking_result &&
      (!targetComplex ||
        String(resp.active_docking_result.complex_id || '').toUpperCase() ===
          String(targetComplex).toUpperCase())
    ) {
      try {
        await applyCompletedDockingResult(resp.active_docking_result);
        const bmPose = bookmark?.selected_pose_id;
        if (
          bmPose != null &&
          Number(bmPose) !== Number(activePose?.pose_id) &&
          resp.active_docking_result.poses?.some((p) => Number(p.pose_id) === Number(bmPose))
        ) {
          await selectPose(Number(bmPose));
        }
      } catch (dockRestoreErr) {
        reportError(dockRestoreErr);
      }
    }

    const userChangedTabDuringLoad = userTabSwitchSeq !== tabSeqAtOpen;
    const targetTab = userChangedTabDuringLoad
      ? activeTab
      : bookmark?.active_tab &&
          ['docking', 'analyze', 'studio', 'md', 'affinity'].includes(bookmark.active_tab)
        ? bookmark.active_tab
        : activeTab;

    // KS-79: Never let a passive/background MD session inside a .kiteproj archive hijack a permanent
    // receptor (e.g., FEPDB / FE B:161 / HydroSite). Activate MD view ONLY when the bookmark explicitly
    // saved an active MD view or Tab 4 (MD Analysis) was active.
    const mdPlan = resolveProjectMdRestorePlan(bookmark, resp.restored_md_sessions, targetTab);
    if (mdPlan.shouldAttachMd && mdPlan.targetSession) {
      const opened = await finishOpenMdSession(mdPlan.targetSession, {
        activateView: mdPlan.activateView,
        initialFrameIndex: mdPlan.initialFrameIndex,
        fromProjectLoad: true,
      });
      if (
        opened &&
        mdPlan.allowReportAttach &&
        resp.active_md_report &&
        resp.active_md_report.session_id === mdPlan.targetSession.session_id
      ) {
        mdReport = resp.active_md_report;
        mdActiveRefFrame = Number(resp.active_md_report.reference_frame ?? 0);
        mdActiveAlignMode = resp.active_md_report.align_mode || MdAlignMode.Backbone;
        mdFrameStateRev += 1;
        mdFrameCache.clear();
        mdInflightFrames.clear();
        ui.setMdAnalysisReport?.(resp.active_md_report, null, { syncInputs: true });
        await seekMdFrame(mdPlan.initialFrameIndex, { uiOnly: !mdPlan.activateView }).catch(() => {});
      }
    } else if (mdSession || mdActiveViewMode || mdTopologyPdb || mdReport) {
      stopMdStoryboardPreview();
      mdSession = null;
      mdActiveViewMode = false;
      mdSyncedFrameKey = '';
      mdSyncedComplexId = '';
      mdTopologyPdb = null;
      mdReport = null;
      mdStoryboard = { version: 1, title: 'MD Scenario', templateId: null, shots: [], totalDurationSec: 0 };
      mdGeometryReport = null;
      md2dOccupancyDiagram = null;
      mdFrameCache.clear();
      mdInflightFrames.clear();
      mdLastTickMs = 0;
      mdFrameIndex = 0;
      mdActiveRefFrame = 0;
      mdActiveAlignMode = MdAlignMode.Backbone;
      mdAnalyzeGuard.invalidate();
      hydrositeGuard.invalidate();
      ui.resetAnalysisPanels?.({ scope: 'md' });
      if (molstarInitialized) void molstar.setHydrositeOverlay?.([]);
      mdFrameStateRev += 1;
      ui.setMdSession?.(null);
      ui.setMdStoryboard?.(mdStoryboard);
      ui.setMdStoryboardKeyMoments?.([]);
    }

    if (resp.manifest?.hit_triage && typeof resp.manifest.hit_triage === 'object') {
      ui.setHitTriageSnapshot?.(resp.manifest.hit_triage);
    } else {
      ui.setHitTriageSnapshot?.({});
    }
    if (bookmark?.residue_label_config && typeof bookmark.residue_label_config === 'object') {
      setResidueLabelConfig(bookmark.residue_label_config);
    }
    if (Array.isArray(bookmark?.measurements) && bookmark.measurements.length > 0) {
      activeMeasurements = [...bookmark.measurements];
      ui.setMeasurements(activeMeasurements);
      if (molstarInitialized) {
        molstar.setMeasurements?.(activeMeasurements);
      }
      syncResidueLabels();
    }

    const restoredCamera = normalizeBookmarkCameraSnapshot(bookmark?.camera);
    if (restoredCamera && molstarInitialized && !molstarShowingMd) {
      molstar.setCameraSnapshot?.(restoredCamera, activeLigandCentroid);
    }

    const nextAppearance = resolveSceneAppearanceFromBookmark(createDefaultSceneAppearance(), bookmark, {
      activeSceneSnapshot: lastActiveSceneAppearance,
    });
    await updateSceneAppearance(nextAppearance, {
      syncMolstar: true,
      syncStudio: targetTab !== 'studio',
    });
    ui.setViewOptics?.(activeSceneAppearance.viewOptics);

    if (targetTab === 'studio') {
      await switchTab('studio', { cameraSnapshot: restoredCamera });
    } else {
      if (targetTab !== activeTab) {
        await switchTab(targetTab);
      } else if (mdPlan.activateView && targetTab === 'analyze' && mdSession && mdTopologyPdb) {
        await syncActiveMdFrameToWorkspace({ targetTab: 'analyze' });
        if (molstarInitialized) {
          await molstar.setGridBox({
            center: activeGridBox.center,
            size: activeGridBox.size,
            visible: false,
          });
          requestAnimationFrame(() => molstar.resize());
          updateMolstarPill();
        }
      } else if (mdPlan.activateView && targetTab === 'md' && mdSession && mdTopologyPdb && !molstarShowingMd) {
        await ensureMolstar();
        await ensureMdIntoMolstar();
        await seekMdFrame(mdPlan.initialFrameIndex).catch(() => {});
        updateMolstarPill();
      }
      if (restoredCamera && molstarInitialized && !molstarShowingMd) {
        molstar.setCameraSnapshot?.(restoredCamera, activeLigandCentroid);
        const vo = normalizeViewOptics(activeSceneAppearance?.viewOptics);
        const viewDependentSlice =
          vo.sliceMode === 'view-plane' ||
          vo.sliceMode === 'view-slab' ||
          (vo.sliceMode === 'pocket-sphere' && Math.abs(vo.sliceOffset) > 1e-4);
        if (viewDependentSlice && typeof molstar.setViewOptics === 'function') {
          await molstar.setViewOptics(vo, { replace: true });
        }
      }
    }

    if (resp.manifest?.campaign) {
      ui.loadCampaignSpec?.(resp.manifest.campaign);
    }
    await refreshProjectAudit();
    const integ = resp.integrity;
    const hasWarnings =
      integ &&
      (!integ.verified ||
        (integ.binary_drift_warnings?.length || 0) > 0 ||
        (integ.fixture_drift_warnings?.length || 0) > 0 ||
        (integ.missing_external_trajectories?.length || 0) > 0);
    if (hasWarnings) {
      ui.openProjectModal?.();
    }
    return resp;
  }

  async function saveProject(opts = {}) {
    try {
      ui.clearError();
      ui.setProjectBusy?.(true);
      const uiOpts = ui.getProjectSaveOptions?.() || {};
      const gridBoxesObj = {};
      for (const [cid, gb] of receptorGridBoxes.entries()) {
        if (cid && !isEphemeralComplexId(cid) && Array.isArray(gb?.center) && Array.isArray(gb?.size)) {
          gridBoxesObj[String(cid).toUpperCase()] = {
            center: [...gb.center],
            size: [...gb.size],
            padding_angstrom: Number(gb.padding_angstrom ?? 4.0),
          };
        }
      }
      if (
        activeComplex &&
        !isEphemeralComplexId(activeComplex) &&
        Array.isArray(activeGridBox?.center) &&
        Array.isArray(activeGridBox?.size)
      ) {
        gridBoxesObj[String(activeComplex).toUpperCase()] = {
          center: [...activeGridBox.center],
          size: [...activeGridBox.size],
          padding_angstrom: Number(activeGridBox.padding_angstrom ?? 4.0),
        };
      }
      const req = {
        title: opts.title ?? uiOpts.title ?? 'KITE Studio Session',
        notes: opts.notes !== undefined ? opts.notes : uiOpts.notes ?? null,
        md_trajectory_policy:
          opts.md_trajectory_policy ?? opts.mdPolicy ?? uiOpts.md_trajectory_policy ?? 'auto_threshold',
        auto_embed_max_bytes: opts.auto_embed_max_bytes ?? null,
        bookmark: opts.bookmark !== undefined ? opts.bookmark : collectProjectBookmark(),
        campaign: opts.campaign !== undefined ? opts.campaign : ui.getCampaignSpec?.() ?? null,
        grid_boxes: gridBoxesObj,
        hit_triage: opts.hit_triage !== undefined ? opts.hit_triage : ui.getHitTriageSnapshot?.() ?? {},
      };
      const res = await bridge.saveProject(req);
      if (!res?.cancelled) {
        await refreshProjectAudit();
      }
      return res;
    } catch (err) {
      reportError(err);
      throw err;
    } finally {
      ui.setProjectBusy?.(false);
    }
  }

  async function openProject(fileOrNull = null) {
    const tabSeqAtOpen = userTabSwitchSeq;
    try {
      ui.clearError();
      ui.setProjectBusy?.(true);
      const res = await bridge.loadProject(fileOrNull);
      if (!res || res.cancelled || !res.response) {
        return res;
      }
      await applyLoadedProjectResponse(res.response, { tabSeqAtOpen });
      return res;
    } catch (err) {
      reportError(err);
      throw err;
    } finally {
      ui.setProjectBusy?.(false);
    }
  }

  async function clearWorkspace() {
    if (mdMovieRendering) {
      reportError(new Error('Cannot clear scene while MD video rendering is in progress.'));
      return false;
    }
    try {
      ui.clearError();
      ui.setProjectBusy?.(true);
      await bridge.resetWorkspace();

      selectComplexGuard.invalidate();
      invalidateWorkContext('project', { clearTab5: true });
      stopPoseStream();
      stopMdPlayback();
      stopMdStoryboardPreview();

      activeComplex = null;
      activeLoadedPayload = null;
      activeLigandCentroid = [0, 0, 0];
      activeReceptorPrep = null;
      activeMutationCofactorTarget = null;
      activeGridBox = { center: [0, 0, 0], size: [20, 20, 20], padding_angstrom: 4.0, visible: true };
      activeDockingResult = null;
      activePose = null;
      showCrystalOverlay = true;
      activeInteractions = [];
      activeSequenceReport = null;
      activeMeasurementMode = 'off';
      pendingMeasureAtoms = [];
      activeMeasurements = [];
      activeResidueLabels = [];
      activeSelectedResidue = null;
      activeSelectedResidues = [];

      ligandLibrary = [];
      ligandUploadRevMap.clear();
      ligandLibrarySeq += 1;
      receptorUploadSeq += 1;
      activeBatchReport = null;
      activeBatchId = null;
      activeBatchLigandId = null;
      activeBatchLigandTopology = null;
      activeBatchRowFailed = null;
      receptorGridBoxes.clear();
      activeMultiProteinReport = null;
      activeMultiProteinMatrixId = null;
      activeDiagram2dReport = null;
      activePoseComparisonReport = null;
      latestSurfaceMetrics = null;
      latestSurfaceMetricsKey = null;
      cachedLigandMeshKey = null;
      cachedLigandMeshChunk = null;
      ligandStyleManuallyChosen = false;
      ligandStyleAutoRedock = false;

      mdSession = null;
      mdActiveViewMode = false;
      mdSyncedFrameKey = '';
      mdSyncedComplexId = '';
      mdPreViewPermanentComplexId = null;
      ephemeralComplexIds.clear();
      mdTopologyPdb = null;
      mdReport = null;
      mdFrameCache.clear();
      mdInflightFrames.clear();
      mdFrameIndex = 0;
      mdActiveRefFrame = 0;
      mdActiveAlignMode = MdAlignMode.Backbone;
      mdFrameStateRev += 1;
      mdPendingSeekIndex = null;
      mdGeometryReport = null;
      md2dOccupancyDiagram = null;
      mdRmsfHeatmapActive = false;
      mdRmsfPrevResidueColors = null;
      mdStoryboard = { version: 1, title: 'MD Scenario', templateId: null, shots: [], totalDurationSec: 0 };

      bridge._rawPdbCache?.clear?.();
      sessionMethodsLedger = createEmptyMethodsLedger();
      resetDocumentStudioSession({ resetAppearance: true });

      molstarLoadedComplexId = null;
      molstarShowingMd = false;
      if (molstarInitialized && typeof molstar.clearScene === 'function') {
        await molstar.clearScene().catch(() => {});
      }

      studioComplexId = null;
      studioLoadedEntityId = null;
      studioLoadedPoseKey = null;
      hasSyncedCamera = false;
      if (studioInitialized && typeof engine.clearScene === 'function') {
        await engine.clearScene().catch(() => {});
      }

      const freshComplexes = await bridge.listComplexes().catch(() => []);
      complexInventory = Array.isArray(freshComplexes)
        ? freshComplexes.map((c) => ({
            ...c,
            title: COMPLEX_CONFIGS[c.id]?.title || c.title || c.id,
          }))
        : [];
      ui.setComplexOptions(complexInventory, '');
      ui.setMeasurementMode?.('off');
      ui.resetWorkspaceUi?.();
      ui.setMdStoryboard?.(mdStoryboard);
      ui.setMdStoryboardKeyMoments?.([]);
      syncAnalyzeLigandTargetGuard();
      updateMolstarPill();
      return true;
    } catch (err) {
      reportError(err);
      return false;
    } finally {
      ui.setProjectBusy?.(false);
    }
  }

  async function switchTab(tab, options = {}) {
    if (!['docking', 'analyze', 'studio', 'md', 'affinity'].includes(tab)) {
      throw new Error(`Invalid tab: ${tab}`);
    }
    ui.hideViewerContextMenu?.();
    if (tab !== 'md' && mdPlaying) {
      stopMdPlayback();
    }
    if (tab !== 'md' && mdStoryboardPreviewing) {
      stopMdStoryboardPreview();
    }
    const explicitCameraSnap = normalizeBookmarkCameraSnapshot(options?.cameraSnapshot);
    const preSwitchWorldCam =
      molstarInitialized && (molstarShowingMd || molstarLoadedComplexId === activeComplex)
        ? molstar.getCameraSnapshot?.([0, 0, 0])
        : null;
    let preSwitchMolstarSnap = explicitCameraSnap;
    if (
      !preSwitchMolstarSnap &&
      tab === 'studio' &&
      activeComplex &&
      molstarInitialized &&
      !molstarShowingMd &&
      molstarLoadedComplexId === activeComplex
    ) {
      const voNow = normalizeViewOptics(activeSceneAppearance?.viewOptics);
      const viewDependentSlice =
        voNow.sliceMode === 'view-plane' ||
        voNow.sliceMode === 'view-slab' ||
        (voNow.sliceMode === 'pocket-sphere' && Math.abs(voNow.sliceOffset) > 1e-4);
      if (!hasSyncedCamera || viewDependentSlice) {
        preSwitchMolstarSnap = molstar.getCameraSnapshot(activeLigandCentroid);
      }
    }
    const useActiveMdFrame = Boolean(mdActiveViewMode && mdSession && mdTopologyPdb);
    activeTab = tab;
    ui.setActiveTab(tab);

    if (tab === 'docking' || tab === 'affinity') {
      // KS-33: Docking & Affinity tabs operate on permanent docking targets, never transient MD preview frames.
      mdActiveViewMode = false;
      if (isEphemeralComplexId(activeComplex)) {
        const restoreId =
          mdPreViewPermanentComplexId &&
          complexInventory.some((c) => c.id === mdPreViewPermanentComplexId)
            ? mdPreViewPermanentComplexId
            : complexInventory[0]?.id || null;
        if (restoreId) {
          molstarShowingMd = false;
          await selectComplex(restoreId, { preserveMdSession: true });
        }
      }
      if (!activeComplex) {
        ui.setWelcomeVisible?.(true);
      } else {
        ui.setWelcomeVisible?.(false);
        if (!molstarInitialized || molstarShowingMd || molstarLoadedComplexId !== activeComplex) {
          molstarShowingMd = false;
          await loadComplexIntoMolstar(activeComplex);
          await molstar.applySceneAppearance?.(activeSceneAppearance);
        }
        await molstar.setGridBox({
          center: activeGridBox.center,
          size: activeGridBox.size,
          visible: tab === 'docking' && activeGridBox.visible,
        });
        requestAnimationFrame(() => molstar.resize());
        updateMolstarPill();
      }
    } else if (tab === 'analyze') {
      if (useActiveMdFrame) {
        ui.setWelcomeVisible?.(false);
        await syncActiveMdFrameToWorkspace({ targetTab: tab, preserveWorldCam: preSwitchWorldCam });
        if (molstarInitialized) {
          await molstar.setGridBox({
            center: activeGridBox.center,
            size: activeGridBox.size,
            visible: false,
          });
          requestAnimationFrame(() => molstar.resize());
          updateMolstarPill();
        }
      } else if (!activeComplex) {
        ui.setWelcomeVisible?.(true);
      } else {
        ui.setWelcomeVisible?.(false);
        if (!molstarInitialized || molstarShowingMd || molstarLoadedComplexId !== activeComplex) {
          molstarShowingMd = false;
          await loadComplexIntoMolstar(activeComplex);
          await molstar.applySceneAppearance?.(activeSceneAppearance);
        }
        await molstar.setGridBox({
          center: activeGridBox.center,
          size: activeGridBox.size,
          visible: false,
        });
        requestAnimationFrame(() => molstar.resize());
        updateMolstarPill();
      }
    } else if (tab === 'md' && !isWebEdition) {
      if (mdSession && mdTopologyPdb) {
        mdActiveViewMode = true;
        ui.setWelcomeVisible?.(false);
      } else if (!activeComplex) {
        ui.setWelcomeVisible?.(true);
      }
      if (activeComplex || mdSession) {
        await ensureMolstar();
        if (mdSession && mdTopologyPdb && !molstarShowingMd) {
          await ensureMdIntoMolstar();
          await seekMdFrame(mdFrameIndex).catch(() => {});
          if (preSwitchWorldCam) {
            molstar.setCameraSnapshot?.(preSwitchWorldCam, [0, 0, 0]);
          }
        } else if (
          !mdSession &&
          activeComplex &&
          (molstarShowingMd || molstarLoadedComplexId !== activeComplex)
        ) {
          molstarShowingMd = false;
          await loadComplexIntoMolstar(activeComplex);
          await molstar.applySceneAppearance?.(activeSceneAppearance);
          await molstar.setGridBox({
            center: activeGridBox.center,
            size: activeGridBox.size,
            visible: false,
          });
        } else {
          await molstar.setGridBox({
            center: activeGridBox.center,
            size: activeGridBox.size,
            visible: false,
          });
        }
        requestAnimationFrame(() => molstar.resize());
        updateMolstarPill();
      }
    } else if (tab === 'studio') {
      if (useActiveMdFrame) {
        ui.setWelcomeVisible?.(false);
        const syncedOk = await syncActiveMdFrameToWorkspace({
          targetTab: 'studio',
          preserveWorldCam: preSwitchWorldCam,
        });
        if (syncedOk && activeComplex) {
          await ensureStudioReady({ cameraSnapshot: explicitCameraSnap || null });
        }
        if (studioInitialized && ui.canvas.parentElement) {
          const rect = ui.canvas.parentElement.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0 && !FIXED_WIDTH && !FIXED_HEIGHT) {
            engine.resize(rect.width, rect.height);
          }
        }
        if (studioInitialized && explicitCameraSnap) {
          await engine.applyCameraSnapshot(explicitCameraSnap);
          hasSyncedCamera = true;
          syncResidueLabels();
          refreshSideViewProfiles('studio');
          ui.setStudioSyncStatus('Restored from Project', 'ok');
        } else if (studioInitialized && preSwitchWorldCam) {
          const engCentroid = engine.getLigandCentroid?.() || activeLigandCentroid;
          const syncedSnap = crystalToStudioCamera(preSwitchWorldCam, engCentroid);
          await engine.applyCameraSnapshot(syncedSnap);
          hasSyncedCamera = true;
          syncResidueLabels();
          refreshSideViewProfiles('studio');
          ui.setStudioSyncStatus('Synced from MD Frame', 'ok');
        }
      } else if (!activeComplex) {
        ui.setWelcomeVisible?.(true);
      } else {
        ui.setWelcomeVisible?.(false);
        const prevStudioComplex = studioComplexId;
        await ensureStudioReady({ cameraSnapshot: preSwitchMolstarSnap });
        if (ui.canvas.parentElement) {
          const rect = ui.canvas.parentElement.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0 && !FIXED_WIDTH && !FIXED_HEIGHT) {
            engine.resize(rect.width, rect.height);
          }
        }
        if (explicitCameraSnap) {
          await engine.applyCameraSnapshot(explicitCameraSnap);
          hasSyncedCamera = true;
          syncResidueLabels();
          refreshSideViewProfiles('studio');
          ui.setStudioSyncStatus('Restored from Project', 'ok');
        } else if (preSwitchMolstarSnap && prevStudioComplex === activeComplex) {
          const engCentroid = engine.getLigandCentroid?.();
          const syncedSnap =
            molstarInitialized && molstarLoadedComplexId === activeComplex && Array.isArray(engCentroid)
              ? molstar.getCameraSnapshot(engCentroid)
              : preSwitchMolstarSnap;
          await engine.applyCameraSnapshot(syncedSnap || preSwitchMolstarSnap);
          hasSyncedCamera = true;
          syncResidueLabels();
          refreshSideViewProfiles('studio');
          ui.setStudioSyncStatus('Synced from Mol*', 'ok');
        } else if (preSwitchMolstarSnap) {
          refreshSideViewProfiles('studio');
        }
      }
    }
    bumpUiRevision();
    return activeTab;
  }

  async function loadComplexIntoMolstar(id, opts = {}) {
    await ensureMolstar();
    molstarShowingMd = false;
    const meta =
      complexInventory.find((c) => c.id.toUpperCase() === id.toUpperCase()) ||
      COMPLEX_CONFIGS[id] ||
      {};
    const ligandRes = meta.ligand_res || meta.ligandRes || undefined;
    const title = meta.title || id;

    let rawPdb = activeLoadedPayload?.pdbText || null;
    if (!rawPdb && !activeLoadedPayload?.parsedComplex) {
      rawPdb = await bridge.loadRawPdbText(id).catch(() => null);
    }

    const molMeta = {
      complexId: id,
      ligandRes,
      title,
    };
    if (Number.isFinite(Number(opts?.mdFrameIndex))) {
      molMeta.mdFrameIndex = Math.max(0, Math.round(Number(opts.mdFrameIndex)));
    }
    const molRes = await molstar.loadPdbText(rawPdb || activeLoadedPayload, molMeta);
    molstarLoadedComplexId = id;
    if (Array.isArray(molRes?.ligandCentroid) && molRes.ligandCentroid.length === 3) {
      activeLigandCentroid = molRes.ligandCentroid;
    }
    molstar.resize();
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => molstar.resize());
    }
  }

  function resetDocumentStudioSession({ resetAppearance = false } = {}) {
    studioDocumentEpoch += 1;
    if (studioInitialized) {
      engine.resetDocumentTransientState?.();
    }
    ui.resetStudioDocumentSession?.();
    if (resetAppearance) {
      activeSceneAppearance = resetArtisticStateForNewDocument(activeSceneAppearance);
      activePreset = activeSceneAppearance.presetId;
      if (activeSceneAppearance.presetId === 'active-scene') {
        lastActiveSceneAppearance = normalizeSceneAppearance(activeSceneAppearance);
      }
      ui.setSceneAppearance(activeSceneAppearance);
      ui.setViewOptics?.(activeSceneAppearance.viewOptics);
    }
  }

  async function selectComplex(id, options = {}) {
    if (!id) return;
    const prevComplexId = activeComplex;
    const isEph = Boolean(options?.ephemeralPreview || isEphemeralComplexId(id));
    const isDistinctPermanentComplex =
      !isEph &&
      !options?.fromProjectLoad &&
      !options?.fromMdSync &&
      !options?.preserveStudioMode &&
      prevComplexId &&
      String(prevComplexId).toUpperCase() !== String(id).toUpperCase();
    const isNewDocument = Boolean(options?.forceNewDocument) || isDistinctPermanentComplex;
    if (!options?.fromMdSync && !options?.preserveMdSession) {
      mdActiveViewMode = false;
    }
    if (!isEph) {
      mdPreViewPermanentComplexId = id;
    }
    ui.setWelcomeVisible?.(false);
    const selectRev = selectComplexGuard.next();
    try {
      stopPoseStream();
      ui.clearError();
      ui.clearStereoConfirmPrompt?.();
      activeComplex = id;
      if (isNewDocument) {
        // AR-04 + F01: Switching to a different independent complex or starting a new document
        // resets to clean Scientific default AND isolates Freestyle draft/Undo/Redo/A-B/HDRI/masks.
        resetDocumentStudioSession({ resetAppearance: true });
      }
      if (!isEph) {
        ui.setSelectedComplex(id);
      }

      activeDockingResult = null;
      if (
        !isEph &&
        activeBatchReport &&
        String(activeBatchReport.complex_id || '').toUpperCase() !== String(id).toUpperCase()
      ) {
        activeBatchReport = null;
        activeBatchId = null;
        ui.setBatchReport?.(null);
      }
      invalidateWorkContext('complex', {
        reason: `Switched target to ${id}`,
        clearTab5: !isEph,
      });
      activePoseComparisonReport = null;
      ui.setPoseComparisonReport?.(null);
      activePose = null;
      showCrystalOverlay = true;
      activeBatchLigandId = null;
      activeBatchLigandTopology = null;
      activeBatchRowFailed = null;
      syncAnalyzeLigandTargetGuard();
      studioLoadedPoseKey = null;
      hasSyncedCamera = false;
      activeMeasurements = [];
      pendingMeasureAtoms = [];
      if (Object.keys(activeResidueLabelConfig.labelOffsets || {}).length > 0) {
        activeResidueLabelConfig = normalizeResidueLabelConfig({
          ...activeResidueLabelConfig,
          labelOffsets: {},
        });
        ui.setResidueLabelConfig(activeResidueLabelConfig);
      }
      if (molstarInitialized) {
        void molstar.setPendingMeasurementAtoms?.([]);
      }
      activeSuperposeResult = null;
      latestSurfaceMetrics = null;
      latestSurfaceMetricsKey = null;
      surfaceMetricsReqSeq += 1;
      ligandSurfaceReqSeq += 1;
      cachedLigandMeshKey = null;
      cachedLigandMeshChunk = null;
      ligandStyleManuallyChosen = false;
      ligandColorManuallyChosen = false;
      activeAnalyzeLigandTarget = 'pose';
      ui.setAnalyzeLigandTarget?.('pose');
      if (ligandStyleAutoRedock || ligandColorAutoRedock) {
        const nextStyle = ligandStyleAutoRedock ? 'ball-and-stick' : activeSceneAppearance.ligandStyle;
        const nextLigColor = ligandColorAutoRedock
          ? '#d97706'
          : activeSceneAppearance.components?.ligand?.color;
        ligandStyleAutoRedock = false;
        ligandColorAutoRedock = false;
        activeSceneAppearance = normalizeSceneAppearance({
          ...activeSceneAppearance,
          ligandStyle: nextStyle,
          components: {
            ...activeSceneAppearance.components,
            ligand: {
              ...activeSceneAppearance.components?.ligand,
              color: nextLigColor,
            },
          },
        });
        if (activeSceneAppearance.presetId === 'active-scene') {
          lastActiveSceneAppearance = normalizeSceneAppearance(activeSceneAppearance);
        }
        ui.setSceneAppearance(activeSceneAppearance);
        if (molstarInitialized) {
          molstar.setRepresentations?.({
            ligandStyle: nextStyle,
            ligandColor: nextLigColor,
          });
        }
      }
      ui.setCrystalOverlayVisible?.(true);
      ui.setDockingResult(null);
      ui.setDockingProgress?.(null);
      ui.setPendingMeasurementAtoms([]);
      ui.setMeasurements([]);
      ui.clearSuperposeResult?.();
      ui.setSurfaceMetrics?.(null);
      if (molstarInitialized) {
        molstar.setMeasurements?.([]);
      }
      ui.setStudioSyncStatus('Default View', '');

      activeLoadedPayload = await bridge.loadComplexPdb(id);
      if (!selectComplexGuard.isCurrent(selectRev)) return;
      if (Array.isArray(activeLoadedPayload?.parsedComplex?.centroid)) {
        activeLigandCentroid = activeLoadedPayload.parsedComplex.centroid;
      }

      activeSelectedResidue = null;
      activeSelectedResidues = [];
      ui.setSelectedResidues?.([], { emit: false });
      activeSceneAppearance = normalizeSceneAppearance({
        ...activeSceneAppearance,
        residueOverrides: createDefaultResidueOverrides(),
      });
      if (activeSceneAppearance.presetId === 'active-scene') {
        lastActiveSceneAppearance = normalizeSceneAppearance(activeSceneAppearance);
      }
      ui.setSceneAppearance(activeSceneAppearance);
      if (molstarInitialized) {
        molstar.setSelectedResidues?.([]);
      }

      const isMolstarTab =
        activeTab === 'docking' ||
        activeTab === 'analyze' ||
        activeTab === 'affinity' ||
        (activeTab === 'md' && !isWebEdition && !(mdSession && mdTopologyPdb));
      if (isMolstarTab || molstarInitialized) {
        await loadComplexIntoMolstar(id, { mdFrameIndex: options?.mdFrameIndex });
        await molstar.applySceneAppearance?.(activeSceneAppearance);
        if (options?.preserveMolstarWorldCam) {
          molstar.setCameraSnapshot?.(options.preserveMolstarWorldCam, [0, 0, 0]);
        }
        if (activeSceneAppearance.ligandStyle === 'surface') {
          void refreshLigandSurfaceMesh();
        }
      }

      // Fetch deterministic Rust prep, auto grid box, interactions, sequence, and 2D diagram in parallel
      const [prep, autoBox, interactions, seqReport, diagramReport] = await Promise.all([
        bridge.getReceptorPrep(id, ui.getPrepConfig()).catch((err) => {
          if (selectComplexGuard.isCurrent(selectRev)) reportError(err);
          return null;
        }),
        bridge.autoGridBox(id, 4.0).catch(() => null),
        bridge.analyzeInteractions(id, null).catch(() => []),
        typeof bridge.getComplexSequence === 'function'
          ? bridge.getComplexSequence(id, { ligandId: null, centeredCoords: null }).catch(() => null)
          : Promise.resolve(null),
        typeof bridge.getInteractionDiagram2d === 'function'
          ? bridge.getInteractionDiagram2d(id, { ligandId: null, centeredCoords: null }).catch(() => null)
          : Promise.resolve(null),
      ]);
      if (!selectComplexGuard.isCurrent(selectRev)) return;

      if (prep) {
        activeReceptorPrep = prep;
        ui.setReceptorPrep(prep);
        syncAnalyzeLigandTargetGuard();
      }
      const savedBox = !isEph
        ? receptorGridBoxes.get(id) || receptorGridBoxes.get(String(id).toUpperCase())
        : null;
      if (savedBox) {
        await applyGridBox(
          { ...savedBox, visible: true },
          { boxMode: savedBox.box_mode || 'custom', syncMode: false, ephemeralPreview: isEph }
        );
      } else if (autoBox) {
        await applyGridBox(
          { ...autoBox, visible: true },
          { boxMode: 'auto', syncMode: false, skipBackendSync: true, ephemeralPreview: isEph }
        );
      } else if (prep && Number(prep.ligand_atoms || 0) === 0) {
        const blindBox = await bridge.wholeReceptorGridBox(id, 4.0).catch(() => null);
        if (blindBox && selectComplexGuard.isCurrent(selectRev)) {
          await applyGridBox(
            { ...blindBox, visible: true },
            { boxMode: 'blind', syncMode: false, skipBackendSync: true, ephemeralPreview: isEph }
          );
        }
      }
      activeInteractions = Array.isArray(interactions) ? interactions : [];
      ui.setInteractions(activeInteractions);
      activeSequenceReport = seqReport || null;
      ui.setSequenceReport(activeSequenceReport);
      activeDiagram2dReport = diagramReport || null;
      ui.setDiagram2dReport(activeDiagram2dReport);
      syncResidueLabels();
      updateMolstarPill();

      if (activeTab === 'studio' || studioInitialized) {
        await ensureStudioEngine();
        const seqMetals =
          activeSequenceReport?.selectable_atoms?.filter((a) => a.source === 'metal') || [];
        const hasCanonicalMetals =
          Array.isArray(activeLoadedPayload?.parsedComplex?.metal_atoms) &&
          activeLoadedPayload.parsedComplex.metal_atoms.length > 0;
        const metalAtoms = !hasCanonicalMetals && seqMetals.length > 0 ? seqMetals : null;
        const syncedStudioCam = options?.preserveMolstarWorldCam
          ? crystalToStudioCamera(options.preserveMolstarWorldCam, activeLigandCentroid)
          : null;
        const studioKey = isEph ? '__md_preview__' : id;
        await engine.setComplexFromPdb(studioKey, activeLoadedPayload, {
          sceneAppearance: activeSceneAppearance,
          resetCamera: !syncedStudioCam,
          cameraSnapshot: syncedStudioCam,
          metalAtoms,
          forceRebuild: true,
        });
        studioComplexId = studioKey;
        studioLoadedEntityId = id;
        studioAppliedAppearanceJson = JSON.stringify(activeSceneAppearance);
        const c = engine.getLigandCentroid?.();
        if (Array.isArray(c) && c.length === 3) {
          activeLigandCentroid = c;
        }
        syncResidueLabels();
      }
      notifyBlenderStudioStale();
      bumpUiRevision();
    } catch (err) {
      reportError(err);
    }
  }

  async function selectPreset(presetId, opts = {}) {
    try {
      ui.clearError();
      const applyVisibility = Boolean(opts?.applyVisibility);
      const preserveLighting = opts?.preserveLighting !== false;
      activePreset = presetId;
      if (!isPresetScientificallyNeutral(presetId)) {
        activeSceneAppearance = recallLegacyCinematicInArtistic(activeSceneAppearance, presetId);
      } else if (String(presetId || '').startsWith('sci-')) {
        const sciBase =
          activeSceneAppearance.studioMode === 'artistic'
            ? switchStudioModeInAppearance(activeSceneAppearance, 'scientific')
            : activeSceneAppearance;
        activeSceneAppearance = applyScientificPresetToAppearance(sciBase, presetId, {
          applyVisibility,
        });
      } else {
        const sciBase =
          activeSceneAppearance.studioMode === 'artistic'
            ? switchStudioModeInAppearance(activeSceneAppearance, 'scientific')
            : activeSceneAppearance;
        activeSceneAppearance = applyStylePresetToAppearance(sciBase, presetId, {
          applyVisibility,
          activeSceneSnapshot: lastActiveSceneAppearance,
          preserveLighting,
        });
      }
      if (activeSceneAppearance.presetId === 'active-scene' && activeSceneAppearance.studioMode === 'scientific') {
        lastActiveSceneAppearance = normalizeSceneAppearance(activeSceneAppearance);
      }
      ui.setSceneAppearance(activeSceneAppearance);
      if (molstarInitialized) {
        await molstar.applySceneAppearance?.(extractScientificAppearanceForMolstar(activeSceneAppearance));
      }
      await ensureStudioReady();
      await engine.setSceneAppearance(activeSceneAppearance, {
        resetCamera: !hasSyncedCamera,
      });
      studioAppliedAppearanceJson = JSON.stringify(activeSceneAppearance);
      syncResidueLabels();
      bumpUiRevision();
    } catch (err) {
      reportError(err);
    }
  }

  async function runIpcBench(sizeBytes = 4194304) {
    try {
      ui.clearError();
      const res = await bridge.benchBinaryRoundTrip(sizeBytes);
      lastBenchResult = res;
      ui.setBenchResult(res);
      return res;
    } catch (err) {
      ui.setBenchResult(null, err);
      reportError(err);
      throw err;
    }
  }

  function stopPoseStream() {
    if (activeStream) {
      activeStream.stop();
      ui.setPoseStreamState({
        streaming: false,
        poseInfo: engine.poseInfo,
        stats: activeStream.getStats(),
      });
      activeStream = null;
    }
  }

  async function startPoseStream(count = 60) {
    stopPoseStream();
    ui.clearError();
    await ensureStudioReady();
    const handle = await bridge.startPoseStream(
      activeComplex,
      count,
      async (pose) => {
        await engine.updateLigandPose(pose.coords, pose.scoreKcal, {
          runId: pose.runId,
          poseId: pose.poseId,
          checksumOk: pose.checksumOk,
        });
        ui.setPoseStreamState({
          streaming: Boolean(activeStream),
          poseInfo: engine.poseInfo,
          stats: handle.getStats(),
        });
      },
      {
        onComplete: (stats) => {
          if (activeStream === handle) activeStream = null;
          ui.setPoseStreamState({
            streaming: false,
            poseInfo: engine.poseInfo,
            stats,
          });
        },
        onError: (err) => {
          const isDeviceLoss =
            Boolean(engine._deviceLost) || /WebGPU device lost/i.test(String(err?.message || err || ''));
          if (isDeviceLoss) {
            ui.stopStudioWindPreview?.({ restoreFrozen: false });
          }
          reportError(err, { isDeviceLoss });
        },
      }
    );
    activeStream = handle;
    ui.setPoseStreamState({
      streaming: true,
      poseInfo: engine.poseInfo,
      stats: handle.getStats(),
    });
    return handle;
  }

  async function togglePoseStream(count = 60) {
    if (activeStream) {
      stopPoseStream();
    } else {
      try {
        await startPoseStream(count);
      } catch (err) {
        reportError(err);
      }
    }
  }

  try {
    await logStage('calling getManifest + listComplexes + getDockingCapabilities');
    manifest = await bridge.getManifest().catch(() => null);
    if (manifest?.version) {
      ui.setAppVersion?.(manifest.version);
    }
    try {
      const storage = globalThis.localStorage;
      const savedKite = storage?.getItem?.('kite_studio.kite_bin_path')?.trim() || '';
      const savedVina = storage?.getItem?.('kite_studio.vina_bin_path')?.trim() || '';
      const savedBlender = storage?.getItem?.('kite_studio.blender_bin_path')?.trim() || '';
      if (savedKite || savedVina) {
        const execPatch = {};
        if (savedKite) execPatch.kite_bin_path = savedKite;
        if (savedVina) execPatch.vina_bin_path = savedVina;
        ui.setDockingConfig({ execution: execPatch });
      }
      if (savedBlender) {
        ui.setBlenderConfig?.({ blender_bin_path: savedBlender });
      }
    } catch (_) {}
    activeCapabilities = await bridge.getDockingCapabilities().catch(() => null);
    ui.setCapabilities(activeCapabilities);
    let externalOpenQueue = Promise.resolve();
    const applyExternalOpenFilesPayload = async (openPayload) => {
      if (!openPayload || typeof openPayload !== 'object') return null;
      ui.clearError?.();
      try {
        if (openPayload.loaded_project) {
          ui.setWelcomeVisible?.(false);
          await applyLoadedProjectResponse(openPayload.loaded_project);
        } else if (openPayload.selected_complex_id) {
          const nextId = String(openPayload.selected_complex_id);
          const complexes = await bridge.listComplexes().catch(() => null);
          if (Array.isArray(complexes) && complexes.length > 0) {
            complexInventory = complexes;
            ui.setComplexOptions(complexes, nextId);
          }
          ui.setWelcomeVisible?.(false);
          await selectComplex(nextId);
          if (activeTab === 'studio') {
            await ensureStudioReady();
          }
        }
        if (Number(openPayload.added_ligands_count || 0) > 0) {
          await refreshLigandLibrary().catch(() => []);
          ui.setWelcomeVisible?.(false);
          if (activeTab !== 'docking') {
            await switchTab('docking');
          }
        }
        void refreshProjectAudit();
        if (Array.isArray(openPayload.errors) && openPayload.errors.length > 0) {
          reportError(new Error(openPayload.errors.join(' | ')));
        }
      } catch (err) {
        reportError(err);
      }
      return openPayload;
    };

    if (!isBrowserOnly) {
      void refreshBlenderCapabilities(ui.getBlenderConfig?.().blender_bin_path || null);
      if (typeof window !== 'undefined' && window.__TAURI_INTERNALS__) {
        await import('@tauri-apps/api/event')
          .then(async ({ listen }) => {
            await listen('blender-studio-request', async (evt) => {
              const req = evt?.payload;
              if (!req || typeof req !== 'object') return;
              if (req.action === 'sync_camera') {
                const centroid = studioInitialized
                  ? (engine.getLigandCentroid?.() || activeLigandCentroid)
                  : activeLigandCentroid;
                const cam = molstarInitialized
                  ? molstar.getCameraSnapshot(centroid)
                  : engine.getCameraSnapshot?.();
                if (cam) {
                  await bridge.updateBlenderRenderWindow({
                    type: 'camera_sync',
                    camera: cam,
                  });
                }
              } else if (req.action === 'update_scene') {
                try {
                  const stagedPayload = await stageCurrentSceneForMiniStudio();
                  await bridge.updateBlenderRenderWindow({
                    type: 'scene_updated',
                    status: 'ready',
                    ...stagedPayload,
                  });
                } catch (err) {
                  reportError(err);
                }
              }
            });
            await listen('kite-open-files', (evt) => {
              externalOpenQueue = externalOpenQueue.then(() =>
                applyExternalOpenFilesPayload(evt?.payload)
              );
            });
            await listen('kite-agent-approval-resolved', (evt) => {
              const resolved = evt?.payload;
              if (resolved?.approval_id && resolved.status !== 'pending') {
                pendingApprovals.delete(resolved.approval_id);
                ui.onAgentApprovalResolved?.(resolved);
              }
            });
            // KS-39: Keep UI MD analysis cache & export buttons strictly synchronized with direct Tauri IPC calls.
            await listen('md-report-invalidated', (evt) => {
              const p = evt?.payload;
              if (!p?.session_id || !mdSession || mdSession.session_id !== p.session_id) return;
              mdReport = null;
              ui.setMdAnalysisReport?.(null);
              ui.setMdAnalyzeError?.(
                p.reason || 'MD analysis report was invalidated by a failed/rejected analysis request.'
              );
            });
            await listen('md-report-updated', (evt) => {
              const p = evt?.payload;
              if (!p?.session_id || !mdSession || mdSession.session_id !== p.session_id) return;
              const evRev = p.report_revision != null ? Number(p.report_revision) : null;
              const uiRev = mdReport?.report_revision != null ? Number(mdReport.report_revision) : null;
              if (mdReport && evRev !== null && uiRev !== evRev) {
                ui.markMdReportOutdatedExternally?.(
                  `Backend MD analysis updated externally (Rev ${evRev}, Ref ${p.reference_frame ?? '?'}, ${p.analyzed_frames ?? '?'} frames)`
                );
              }
            });
          })
          .catch(() => {});
      }
    }
    let startupOpen =
      tauriInvoke && !isWeek1SelfTest && !HAS_HANDOFF_PARAM
        ? await tauriInvoke('consume_startup_files').catch((err) => ({
            opened: false,
            errors: [formatError(err)],
          }))
        : null;
    const hasExplicitComplexParam = params.has('complex');
    const hasStartupStructureOrProject = Boolean(
      startupOpen?.selected_complex_id || startupOpen?.loaded_project
    );
    const shouldStartAtWelcome =
      bridge.transportKind === 'tauri-ipc' &&
      !isWeek1SelfTest &&
      !HAS_HANDOFF_PARAM &&
      !hasExplicitComplexParam &&
      !hasStartupStructureOrProject;
    if (startupOpen?.selected_complex_id && !startupOpen?.loaded_project) {
      activeComplex = String(startupOpen.selected_complex_id);
    } else if (shouldStartAtWelcome) {
      activeComplex = '';
    }

    const complexes = await bridge.listComplexes().catch(() => defaultComplexList);
    if (Array.isArray(complexes) && complexes.length > 0) {
      complexInventory = complexes;
      ui.setComplexOptions(complexes, activeComplex);
    }
    await logStage(`manifest ok: ${manifest?.version}, complexes=${complexes?.length}, tab=${activeTab}`);

    let pendingHandoff = null;
    if (HAS_HANDOFF_PARAM && bridge.transportKind === 'ws-daemon') {
      pendingHandoff = await bridge.getStudioHandoff().catch(() => null);
      if (pendingHandoff && typeof pendingHandoff === 'object') {
        if (pendingHandoff.complexId) {
          activeComplex = String(pendingHandoff.complexId);
        }
        if (pendingHandoff.sceneAppearance) {
          activeSceneAppearance = normalizeSceneAppearance(pendingHandoff.sceneAppearance);
          activePreset = activeSceneAppearance.presetId;
          if (activeSceneAppearance.presetId === 'active-scene') {
            lastActiveSceneAppearance = normalizeSceneAppearance(activeSceneAppearance);
          }
        }
        if (pendingHandoff.residueLabelConfig) {
          activeResidueLabelConfig = normalizeResidueLabelConfig(pendingHandoff.residueLabelConfig);
        }
        if (Array.isArray(complexInventory) && complexInventory.length > 0) {
          ui.setComplexOptions(complexInventory, activeComplex);
        }
      }
    }

    if (activeTab === 'studio') {
      await ensureStudioEngine();
    }

    await logStage(`loading complex ${activeComplex || 'welcome'}...`);
    ui.setSceneAppearance(activeSceneAppearance);
    ui.setResidueLabelConfig(activeResidueLabelConfig);
    if (startupOpen?.loaded_project) {
      ui.setWelcomeVisible?.(false);
      await applyLoadedProjectResponse(startupOpen.loaded_project);
    } else if (shouldStartAtWelcome) {
      ui.setWelcomeVisible?.(true);
    } else {
      ui.setWelcomeVisible?.(false);
      await selectComplex(activeComplex);
    }

    if (pendingHandoff) {
      if (Array.isArray(pendingHandoff.measurements) && pendingHandoff.measurements.length > 0) {
        activeMeasurements = [...pendingHandoff.measurements];
        ui.setMeasurements(activeMeasurements);
      }
      if (pendingHandoff.pose?.coords_centered?.length) {
        const hp = pendingHandoff.pose;
        activePose = {
          pose_id: hp.pose_id ?? 1,
          affinity_kcal: hp.affinity_kcal ?? null,
          coords_centered: hp.coords_centered,
        };
        activeBatchLigandId = hp.ligand_id ?? null;
        await ensureStudioReady();
        await engine.setLigandPoseStatic(hp.coords_centered, hp.affinity_kcal ?? null, {
          runId: hp.run_id ?? 0,
          poseId: hp.pose_id ?? 0,
          ligandId: hp.ligand_id ?? null,
        });
      }
      if (pendingHandoff.cameraSnapshot) {
        await ensureStudioReady();
        await engine.applyCameraSnapshot(pendingHandoff.cameraSnapshot);
        hasSyncedCamera = true;
        ui.setStudioSyncStatus('Synced from Desktop', 'ok');
      }
      syncResidueLabels();
    }

    await refreshLigandLibrary().catch(() => []);
    void refreshProjectAudit();
    if (Array.isArray(startupOpen?.errors) && startupOpen.errors.length > 0) {
      reportError(new Error(startupOpen.errors.join(' | ')));
    }
    await logStage(`complex ${activeComplex} loaded`);

    window.__KITE_STUDIO__ = {
      // Workbench Phase-2 automation hooks
      switchTab: (tab) => switchTab(tab),
      getActiveTab: () => activeTab,
      uploadReceptor: (fileInfo) => uploadReceptorFile(fileInfo),
      uploadLigands: (files) => uploadLigandFiles(files),
      listLigands: () => refreshLigandLibrary(),
      runBatchDocking: (opts = {}) => runBatchDocking(opts),
      runBatchRescoreTop: (opts = {}) => runBatchRescoreTop(opts),
      cancelBatchDocking: (batchId = activeBatchId) => cancelBatchDocking(batchId),
      exportBatchResults: (format = BatchExportFormat.Csv) => exportBatchResults(format),
      exportTab5AffinityResults: (format = BatchExportFormat.AffinityCsv, target = null) =>
        exportTab5AffinityResults(format, target),
      exportRunAffinityBytes: (runId, format = BatchExportFormat.AffinityCsv) =>
        bridge.exportRunAffinityResults(runId, format),
      cancelRescoreState: (reason = 'Cancelled by user') => invalidateRescoreGuard({ reason }),
      runAutoBox: (padding = 4.0) => runAutoBox(padding),
      runBlindBox: (padding = 4.0) => runBlindBox(padding),
      setGridBox: (box) => applyGridBox(box),
      getGridBox: () => ({ ...activeGridBox }),
      getReceptorPrep: () => activeReceptorPrep,
      getDockingSpec: () => ui.getDockingSpec(),
      getDockingConfig: () => ui.getDockingConfig(),
      setDockingConfig: (cfg) => ui.setDockingConfig(cfg),
      getPrepConfig: () => ui.getPrepConfig(),
      setPrepConfig: (prep) => ui.setPrepConfig(prep),
      getDockingCapabilities: () => activeCapabilities,
      runApexDoctor: (req = {}) => runApexDoctor(req),
      runApexCalibrate: (req = {}) => runApexCalibrate(req),
      runApexScore: (req = {}) => runApexScore(req),
      runApexRescore: (opts = {}) => runApexRescore(opts),
      runTab5UniversalScoreBatch: (opts = {}) => runTab5UniversalScoreBatch(opts),
      evaluateTab5Benchmark: (opts = {}) => evaluateTab5Benchmark(opts),
      getTab5State: () => ui.getTab5State?.() || null,
      runApexTypeRaw: (req = {}) => runApexTypeRaw(req),
      runApexVerifyScores: (req = {}) => runApexVerifyScores(req),
      getApexCitations: (req = {}) => getApexCitations(req),
      getApexLicenses: (req = {}) => getApexLicenses(req),
      runDocking: (opts = {}) => runDocking(opts),
      getDockingResult: () => activeDockingResult,
      selectPose: (poseId) => selectPose(poseId),
      comparePoses: (opts = {}) => comparePoses(opts),
      getPoseComparisonReport: () => activePoseComparisonReport,
      setCrystalOverlayVisible: (visible) => setCrystalOverlayVisible(visible),
      getCrystalOverlayVisible: () => showCrystalOverlay,
      setAnalyzeLigandTarget: (target) => selectAnalyzeLigandTarget(target),
      getAnalyzeLigandTarget: () => activeAnalyzeLigandTarget,
      getInteractions: () => activeInteractions,
      getSequence: () => activeSequenceReport,
      getDiagram2d: () => activeDiagram2dReport,
      setDiagram2dTheme: (themeId) => {
        activeDiagram2dTheme = ui.setDiagram2dTheme(themeId);
        return activeDiagram2dTheme;
      },
      exportDiagram2dSvg: () => ui.getDiagram2dSvg('kd2-export', { isExport: true }),
      setMeasurementMode: (mode) => setMeasurementMode(mode),
      measureGeometry: (req) => measureGeometry(req),
      clearMeasurements: () => clearMeasurements(),
      getMeasurements: () => [...activeMeasurements],
      superposeComplexes: (opts = {}) => runSuperpose(opts),
      clearSuperposeOverlay: () => clearSuperpose(),
      getSuperposeResult: () => activeSuperposeResult,
      focusSequenceResidue: (chain, resSeq) => focusSequenceResidue(chain, resSeq),
      getSelectedResidues: () => [...activeSelectedResidues],
      setSelectedResidues: (keys = [], opts = {}) => {
        activeSelectedResidues = ui.setSelectedResidues?.(keys, opts) || [];
        if (activeSelectedResidues.length === 0) activeSelectedResidue = null;
        if (molstarInitialized) molstar.setSelectedResidues?.(activeSelectedResidues);
        return [...activeSelectedResidues];
      },
      focusResidues: (keys = []) => (molstarInitialized ? molstar.focusResidues?.(keys) : false),
      getResidueOverrides: () => normalizeResidueOverrides(activeSceneAppearance?.residueOverrides),
      setResidueOverrides: (overrides = {}) =>
        updateSceneAppearance({
          ...activeSceneAppearance,
          residueOverrides: normalizeResidueOverrides(overrides),
        }),
      setRepresentations: (reps) => setRepresentations(reps),
      applyViewShortcut: (shortcutId) => applyViewShortcut(shortcutId),
      setResidueLabelConfig: (cfg) => setResidueLabelConfig(cfg),
      getResidueLabelConfig: () => ({
        ...activeResidueLabelConfig,
        pinnedKeys: [...activeResidueLabelConfig.pinnedKeys],
        labelOffsets: { ...(activeResidueLabelConfig.labelOffsets || {}) },
      }),
      getResidueLabels: () => [...activeResidueLabels],
      setSceneAppearance: (app) => updateSceneAppearance(app),
      getSceneAppearance: () => normalizeSceneAppearance(activeSceneAppearance),
      setStudioMode: (mode) => switchStudioMode(mode),
      getStudioMode: () => activeSceneAppearance?.studioMode || 'scientific',
      setArtisticStyle: (styleId, opts = {}) => selectArtisticStyle(styleId, opts),
      resetScientificStudioMode: () =>
        updateSceneAppearance(resetScientificModeInAppearance(activeSceneAppearance), { syncMolstar: true, syncStudio: true }),
      resetArtisticStudioMode: (styleId = 'fur-wool') =>
        updateSceneAppearance(resetArtisticModeInAppearance(activeSceneAppearance, styleId), { syncMolstar: false, syncStudio: true }),
      setArtisticWindPhase: (phaseSec = 0) => engine.setArtisticWindPhase?.(phaseSec) ?? false,
      setViewOptics: (vo, opts = {}) => applyViewOptics(vo, opts),
      getViewOptics: () => normalizeViewOptics(activeSceneAppearance?.viewOptics),
      autoFitPocketSlab: () => autoFitPocketSlab(),
      setSideViewVisible: (visible, pane = 'all') => {
        ui.setSideViewVisible?.(visible, pane);
        if (visible) refreshSideViewProfiles(pane);
      },
      getSideViewDepthProfile: (pane = activeTab === 'studio' ? 'studio' : 'molstar') =>
        pane === 'studio'
          ? (studioInitialized ? engine.getSideViewDepthProfile?.() : null)
          : (molstarInitialized ? molstar.getSideViewDepthProfile?.() : null),
      computeMolecularSurface: (req) => bridge.computeMolecularSurface(req),
      getSurfaceMetrics: () => latestSurfaceMetrics,
      focusResidue: (chain, resSeq) => focusResidue(chain, resSeq),
      focusLigand: () => focusLigand(),
      resetCamera: () => (molstarInitialized ? molstar.resetCamera?.() : false),
      sendToStudio: () => sendToStudio(),
      syncFromMolstar: () => syncFromMolstar(),
      levelStudioCamera: () => levelStudioCamera(),
      openStudioInBrowser: () => openStudioInBrowser(),
      openBlenderStudio: () => openBlenderStudio(),
      stageCurrentBlenderScene: () => stageCurrentSceneForMiniStudio(),
      renderBlenderGalleryShot: (stageId, spec) => renderBlenderGalleryShot(stageId, spec),
      getBlenderCapabilities: () => activeBlenderCapabilities,
      refreshBlenderCapabilities: (p = null) => refreshBlenderCapabilities(p),
      getBlenderConfig: () => ui.getBlenderConfig?.() ?? null,
      getMolstarStats: () => (molstarInitialized ? molstar.getStats() : null),
      getCameraSnapshot: () => captureCurrentCameraSnapshot(),
      setCameraSnapshot: async (snap) => {
        await ensureStudioReady();
        return await engine.applyCameraSnapshot(snap);
      },
      setStudioOidn: async (enabled) => {
        await ensureStudioReady();
        return engine.setUseOidn?.(enabled) ?? false;
      },

      // Phase 3 Tab 4 MD Analysis automation hooks
      openMdSession: (req) => openMdSession(req),
      uploadMdSession: (req) => uploadMdSession(req),
      closeMdSession: () => closeMdSession(),
      getMdSession: () => mdSession,
      seekMdFrame: (frameIndex) => seekMdFrame(frameIndex),
      setMdPlaying: (playing) => setMdPlaying(playing),
      analyzeMdTrajectory: (req = {}) => analyzeMdTrajectory(req),
      getMdReport: () => mdReport,
      computeMdGeometrySeries: (req = {}) => computeMdGeometrySeries(req),
      getMdGeometryReport: () => mdGeometryReport,
      setMdRmsfHeatmap: (enabled = true) => setMdRmsfHeatmap(enabled),
      refreshMd2dOccupancyDiagram: (opts = {}) => refreshMd2dOccupancyDiagram(opts),
      getMd2dOccupancySvg: () => ui.getMd2dOccupancySvg?.() || '',
      scoreMdBindingEnergy: (req = {}) => scoreMdBindingEnergy(req),
      loadMdThermodynamics: (opts = {}) => loadMdThermodynamics(opts),
      compareMdRuns: (req = {}) => compareMdRuns(req),
      pinMdComparisonRun: (runEntry) => ui.pinMdComparisonRun?.(runEntry),
      getMdPublicationFigureSvg: () => ui.getMdPublicationFigureSvg?.() || '',
      getMdPublicationReportHtml: () => ui.getMdPublicationReportHtml?.() || '',
      setMdChartTab: (tab) => ui.setMdChartTab?.(tab),
      exportMdCsv: (kind = MdExportKind.TimeSeries) => exportMdCsv(kind),
      sendMdFrameToStudio: (frameIndex = mdFrameIndex) => snapshotMdFrameToComplex(frameIndex, 'studio'),
      promoteMdFrameToTarget: (frameIndex = mdFrameIndex, targetTab = 'docking') =>
        snapshotMdFrameToComplex(frameIndex, targetTab, { promoteToLibrary: true }),
      renderMdMovie: (cfg = null, opts = {}) => renderMdMovie(cfg, opts),
      cancelMdMovie: () => cancelMdMovie(),
      getMdStoryboard: () => mdStoryboard,
      setMdStoryboard: (sb) => {
        mdStoryboard = normalizeMdStoryboard(sb, { totalFrames: Math.max(1, Number(mdSession?.frame_count ?? 1)) });
        return syncMdStoryboardToUi(mdStoryboard.shots[0]?.id || null);
      },
      applyMdStoryboardTemplate: (templateId) => applyMdStoryboardTemplate(templateId),
      focusMdStoryboardShot: (shotId) => focusMdStoryboardShot(shotId),
      getMolstarWorldCamera: () => (molstarInitialized ? molstar.getCameraSnapshot?.([0, 0, 0]) : null),
      setMolstarWorldCamera: (cam) => (molstarInitialized ? molstar.setCameraSnapshot?.(cam, [0, 0, 0]) : false),
      captureMdStoryboardShot: (patch) => captureMdStoryboardShot(patch),
      previewMdStoryboard: () => previewMdStoryboard(),
      stopMdStoryboardPreview: () => stopMdStoryboardPreview(),
      saveProject: (opts = {}) => saveProject(opts),
      openProject: (fileOrNull = null) => openProject(fileOrNull),
      clearWorkspace: () => clearWorkspace(),
      openMethodsWriter: () => ui.openMethodsWriterModal?.(),
      getMethodsReport: () => ui.getMethodsWriterReport?.(),
      newProject: (complexId = null) => selectComplex(complexId || activeComplex || '3HTB', { forceNewDocument: true }),
      getDocumentEpoch: () => studioDocumentEpoch,
      getProjectAudit: () => refreshProjectAudit(),
      getProjectAuditState: () => lastProjectAudit,

      // Week-1 verified automation hooks (100% preserved)
      getState: () => ({
        ...(studioInitialized ? engine.getState() : { stage: 'standby', complete: false, complex: activeComplex, preset: activePreset }),
        activeTab,
        studioReady: studioInitialized,
        molstarReady: molstarInitialized,
        transport: bridge.transportKind,
        manifest,
        lastBenchResult,
        activePoseId: activePose?.pose_id ?? null,
        interactionsCount: activeInteractions.length,
        error: window.__KITE_ERROR__ || null,
      }),
      getDiagnostics: () => ({
        ...(studioInitialized ? engine.getDiagnostics() : { gpu: null, oidn: null, deviceLostCount: 0 }),
        activeTab,
        studioReady: studioInitialized,
        molstarReady: molstarInitialized,
        transport: bridge.transportKind,
        manifest,
        lastBenchResult,
      }),
      getTransportKind: () => bridge.transportKind,
      getManifest: () => manifest,
      runIpcBench: (sizeBytes = 4194304) => runIpcBench(sizeBytes),
      runPoseStreamTest: async (count = 30) => {
        const handle = await startPoseStream(count);
        const stats = await handle.donePromise;
        return {
          runId: handle.runId,
          stats,
          poseInfo: engine.poseInfo,
        };
      },
      setPreset: (presetId, opts = {}) => selectPreset(presetId, opts),
      setComplex: (complexId) => selectComplex(complexId),
      exportStudioPngDataUrl: () => engine.exportPngDataUrl(),
      renderHighResStudioPng: (opts = {}, hooks = {}) => renderHighResStudioPng(opts, hooks),
      cancelHighResStudioPng: () => cancelHighResStudioPng(),
      recoverStudioDevice: async (reason = 'manual') => performSingleFlightStudioRecovery(reason),
      simulateStudioDeviceLostForTest: (reason = 'Simulated WebGPU device lost (KS-43 test)') => {
        if (!studioInitialized) return false;
        ui.stopStudioWindPreview?.({ restoreFrozen: false });
        engine.simulateDeviceLostForTesting(reason);
        return true;
      },
      getStudioPngExportCapabilities: () => getStudioPngExportCapabilities(),
      fitStudioFullView: (opts = {}) => fitStudioFullView(opts),
      focusStudioPocketView: (opts = {}) => focusStudioPocketView(opts),
      revealStudioPocketView: (opts = {}) => revealStudioPocketView(opts),
      exposeStudioLigandCavity: () => exposeStudioLigandCavity(),
      restoreStudioPreRevealView: () => restoreStudioPreRevealView(),
      setStudioModelTransform: (opts = {}) => (studioInitialized ? engine.setModelTransform?.(opts) : null),
      getStudioWindPreviewState: () => ui.getStudioWindPreviewState?.() || null,
      enterFreestyleMode: (entryMode = 'current-look') =>
        updateSceneAppearance(enterFreestyleModeInAppearance(activeSceneAppearance, { entryMode }), {
          syncMolstar: false,
          syncStudio: true,
        }),
      switchArtisticSubMode: (subMode = 'freestyle', opts = {}) =>
        updateSceneAppearance(switchArtisticSubModeInAppearance(activeSceneAppearance, subMode, opts), {
          syncMolstar: false,
          syncStudio: true,
        }),
      setFreestyleDraft: (draft, opts = {}) =>
        updateSceneAppearance(patchFreestyleDraftInAppearance(activeSceneAppearance, draft, opts), {
          syncMolstar: false,
          syncStudio: true,
        }),
      getFreestyleDraft: () => activeSceneAppearance?.artisticProfile?.freestyle || null,
      applyFreestyleShowcase: (showcaseId) =>
        updateSceneAppearance(
          patchFreestyleDraftInAppearance(
            enterFreestyleModeInAppearance(activeSceneAppearance, { entryMode: 'neutral' }),
            buildFreestyleShowcaseDraft(showcaseId),
            { markDirty: true }
          ),
          { syncMolstar: false, syncStudio: true }
        ),
      exportFreestyleLookJson: () => {
        const draft =
          activeSceneAppearance?.artisticProfile?.freestyle ||
          enterFreestyleModeInAppearance(activeSceneAppearance, { entryMode: 'current-look' }).artisticProfile.freestyle;
        return serializeFreestyleLookFile(draft);
      },
      importFreestyleLookJson: async (jsonText) => {
        const parsed = parseFreestyleLookFile(jsonText);
        if (!parsed.ok) return parsed;
        await updateSceneAppearance(
          patchFreestyleDraftInAppearance(
            enterFreestyleModeInAppearance(activeSceneAppearance, { entryMode: 'neutral' }),
            parsed.draft,
            { markDirty: true }
          ),
          { syncMolstar: false, syncStudio: true }
        );
        return parsed;
      },
      loadStudioCustomHdri: (dataUrl, filename) => loadStudioCustomHdri(dataUrl, filename),
      exportStudioAuxiliaryPasses: (opts = {}) => exportStudioAuxiliaryPasses(opts),
      pickStudioFocusAtPoint: (clientX, clientY) =>
        studioInitialized ? engine.pickFocusDistanceAtClientPoint?.(clientX, clientY) : null,
      setStudioCameraRoll: (deg) => setStudioCameraRoll(deg),
      getFreestyleControlRegistry: () => FREESTYLE_CONTROL_REGISTRY,
      getStudioProjectedBounds: () => engine.projectBoundsToNdc?.() || null,
      sendPocketToGridBox: (pocket) => sendPocketToGridBoxHandler(pocket),
      getWorkContext: () => snapshotWorkContext(),
      toggleAiBridge: (next) => toggleAiBridge(next),
      getAiBridgeState: () => ({
        enabled: aiBridgeClient.enabled,
        connected: aiBridgeClient.connected,
        uiRevision,
      }),
      getPendingApprovals: () => Array.from(pendingApprovals.values()),
      resolveAgentApproval: (approvalId, approved) =>
        tauriInvoke
          ? tauriInvoke('resolve_agent_approval', {
              approvalId: String(approvalId || ''),
              approved: Boolean(approved),
            })
          : Promise.reject(new Error('Tauri IPC required for trusted UI approval resolution')),
    };

    window.addEventListener('keydown', (ev) => {
      if (!ev || ev.defaultPrevented) return;
      const target = ev.target;
      const tag = target && target.tagName ? String(target.tagName).toLowerCase() : '';
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }
      if (ev.ctrlKey || ev.metaKey || ev.altKey) {
        return;
      }
      const key = String(ev.key || '').toLowerCase();
      if (key === 'escape') {
        if (ui.isViewerContextMenuOpen?.()) {
          ui.hideViewerContextMenu?.();
          ev.preventDefault();
          return;
        }
        if (activeMeasurementMode !== 'off') {
          setMeasurementMode('off');
          ev.preventDefault();
          return;
        }
        if (activeSelectedResidues.length > 0 && (activeTab === 'docking' || activeTab === 'analyze')) {
          ui.triggerQuickSelect?.('clear');
          ev.preventDefault();
        }
        return;
      }
      if (activeTab !== 'docking' && activeTab !== 'analyze') {
        return;
      }
      if (!molstarInitialized || ui.isWelcomeVisible?.()) {
        return;
      }
      if (key === 'f') {
        if (activeSelectedResidues.length > 0) {
          molstar.focusResidues?.(activeSelectedResidues);
        } else if (!focusLigand()) {
          molstar.resetCamera?.();
        }
        ev.preventDefault();
      } else if (key === 'l') {
        focusLigand();
        ev.preventDefault();
      } else if (key === 'r') {
        molstar.resetCamera?.();
        ev.preventDefault();
      } else if (key === 's' && activeSelectedResidues.length > 0) {
        const ro = normalizeResidueOverrides(activeSceneAppearance?.residueOverrides);
        const sticksSet = new Set(ro.sticks);
        const allSticks = activeSelectedResidues.every((k) => sticksSet.has(k));
        ui.applyResidueOverrideAction?.({
          type: allSticks ? 'sticks-off' : 'sticks-on',
          keys: [...activeSelectedResidues],
        });
        ev.preventDefault();
      } else if (key === 'h' && activeSelectedResidues.length > 0) {
        const ro = normalizeResidueOverrides(activeSceneAppearance?.residueOverrides);
        const hiddenSet = new Set(ro.hidden);
        const allHidden = activeSelectedResidues.every((k) => hiddenSet.has(k));
        ui.applyResidueOverrideAction?.({
          type: allHidden ? 'show' : 'hide',
          keys: [...activeSelectedResidues],
        });
        ev.preventDefault();
      } else if (key === 'p' && activeSelectedResidues.length > 0) {
        ui.togglePinResidueLabels?.([...activeSelectedResidues]);
        ev.preventDefault();
      }
    });

    if (tauriInvoke) {
      const initAiSt = await tauriInvoke('get_ai_bridge_status').catch(() => null);
      aiBridgeClient.enabled = Boolean(initAiSt?.enabled);
      ui.setAiBridgeBadge?.({ enabled: aiBridgeClient.enabled, connected: false });
      if (aiBridgeClient.enabled && initAiSt?.ws_url && initAiSt?.ui_token) {
        connectAiBridgeWs(initAiSt.ws_url, initAiSt.ui_token);
      }
      if (bridge.isCopilotSupported() && !HIDE_HUD && !isWeek1SelfTest) {
        ui.setCopilotSupported?.(true);
        const [cfgView, history] = await Promise.all([
          bridge.getCopilotConfig().catch(() => null),
          bridge.getCopilotHistory().catch(() => []),
        ]);
        ui.setCopilotState?.({
          configView: cfgView,
          messages: Array.isArray(history) ? history : [],
        });
        if (cfgView?.config?.enabled) {
          await syncInAppUiRelay(true).catch(() => {});
        }
      }
      if (!HIDE_HUD && !isWeek1SelfTest) {
        setTimeout(async () => {
          const policyStatus = await bridge.getOfflinePolicyStatus().catch(() => null);
          if (policyStatus) {
            ui.setOfflinePolicyStatus?.(policyStatus);
          }
          const crashDetected = Boolean(policyStatus?.previous_crash_detected);
          let higherPriorityShown = crashDetected;
          if (!policyStatus?.offline_enforced) {
            await ui.checkAppUpdateNow?.({ silent: true, promptOnUpdate: !crashDetected });
            const updState = ui.getAppUpdateState?.();
            if (updState?.lastStartupPromptShown || updState?.modalOpen) {
              higherPriorityShown = true;
            }
          }
          ui.evaluateSurveyStartupPrompt?.({
            blockedByHigherPriorityModal: higherPriorityShown,
          });
        }, 350);
      }
    } else if (
      bridge.transportKind === 'ws-daemon' &&
      params.get('ai_bridge') === '1' &&
      params.get('token')
    ) {
      const daemonParam = params.get('daemon') || window.location.origin;
      const wsBase = daemonParam.replace(/^http:/i, 'ws:');
      aiBridgeClient.enabled = true;
      connectAiBridgeWs(`${wsBase.replace(/\/$/, '')}/api/agent/ui-ws`, params.get('token'));
    }

    // Optional Week-1 automated WebView2 verification when KITE_WEEK1_REPORT_PATH is set
    if (isWeek1SelfTest && tauriInvoke) {
      const invoke = tauriInvoke;
      const waitRenderComplete = async (label, timeoutMs = 120000) => {
        const deadline = performance.now() + timeoutMs;
        let lastLog = 0;
        while (performance.now() < deadline) {
          if (window.__KITE_ERROR__) throw new Error(window.__KITE_ERROR__);
          const st = engine.getState();
          if (performance.now() - lastLog > 3000) {
            lastLog = performance.now();
            await logStage(`${label} stage=${st.stage} samples=${st.samples?.avg?.toFixed(1) ?? 0}/${st.targetSamples}`);
          }
          if (st.complete) return st;
          await new Promise((r) => setTimeout(r, 250));
        }
        throw new Error(`Timeout waiting for WebView2 WebGPU render completion (${label})`);
      };

      try {
        const primaryState = await waitRenderComplete('2HYY', 90000);
        await logStage(`2HYY complete in ${primaryState.renderElapsedMs} ms!`);
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const pngBuf = await new Promise((resolve, reject) => {
          ui.canvas.toBlob((blob) => {
            if (!blob) reject(new Error('canvas.toBlob returned null'));
            else blob.arrayBuffer().then(resolve, reject);
          }, 'image/png');
        });
        const savedPngBytes = await invoke('save_week1_png', new Uint8Array(pngBuf));
        await logStage(`saved WebView2 PNG (${savedPngBytes} bytes)`);

        const ipcRuns = [];
        for (let i = 0; i < 3; i++) {
          ipcRuns.push(await runIpcBench(4194304));
        }
        await logStage(`IPC 4MiB runs: ${ipcRuns.map((r) => r.roundTripMs.toFixed(2)).join(', ')} ms`);

        const poseStreamRes = await window.__KITE_STUDIO__.runPoseStreamTest(24);
        await logStage(`Pose stream done: ${JSON.stringify(poseStreamRes.stats)}`);

        await selectComplex('3HTB');
        const htbState = await waitRenderComplete('3HTB', 90000);
        await logStage(`3HTB complete in ${htbState.renderElapsedMs} ms!`);

        const report = {
          status: 'PASS',
          timestamp: new Date().toISOString(),
          userAgent: navigator.userAgent,
          transport: bridge.transportKind,
          manifest,
          savedPngBytes,
          render2HYY: {
            preset: primaryState.preset,
            triangles: primaryState.triangles,
            geomBuildMs: primaryState.buildMs,
            renderElapsedMs: primaryState.renderElapsedMs,
            samples: primaryState.samples,
          },
          render3HTB: {
            preset: htbState.preset,
            triangles: htbState.triangles,
            geomBuildMs: htbState.buildMs,
            renderElapsedMs: htbState.renderElapsedMs,
            samples: htbState.samples,
          },
          ipc4MiBRuns: ipcRuns,
          poseStreamTest: poseStreamRes,
          diagnostics: window.__KITE_STUDIO__.getDiagnostics(),
        };
        const safeJson = (obj) =>
          JSON.stringify(obj, (_k, v) => (typeof v === 'bigint' ? v.toString() : v), 2);
        await invoke('finish_week1_self_test', { reportJson: safeJson(report) });
      } catch (err) {
        await logStage(`self-test inner FAIL: ${err?.stack || err}`);
        const failReport = {
          status: 'FAIL',
          error: err?.stack || err?.message || String(err),
          diagnostics: engine.getDiagnostics(),
        };
        await invoke('finish_week1_self_test', {
          reportJson: JSON.stringify(failReport, (_k, v) => (typeof v === 'bigint' ? v.toString() : v), 2),
        });
      }
    }
  } catch (err) {
    reportError(err);
    await logStage(`bootstrap outer FAIL: ${err?.stack || err}`);
    if (isWeek1SelfTest && tauriInvoke) {
      const failReport = {
        status: 'FAIL',
        stage: 'bootstrap',
        error: err?.stack || err?.message || String(err),
        diagnostics: engine.getDiagnostics(),
      };
      await tauriInvoke('finish_week1_self_test', {
        reportJson: JSON.stringify(failReport, (_k, v) => (typeof v === 'bigint' ? v.toString() : v), 2),
      }).catch(() => {});
    }
  }
}

bootstrap();
