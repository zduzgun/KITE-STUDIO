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
  applyCoordsToPdbText,
  blurToFstop,
  buildMdStoryboardFromTemplate,
  compositeMdMovieFrame,
  compositePngBytesInBrowser,
  computeAutoScenarioCameras,
  computeMovieCameraSnapshot,
  computeStudioLightsFromRecipe,
  createMdVideoSink,
  detectWebCodecsMp4Support,
  createStoryboardShot,
  detectMdKeyMoments,
  evaluateStoryboardAtTime,
  extractMp4ProvenanceBox,
  extractStoredZipEntryText,
  normalizeMdStoryboard,
  parseMdStoryboardJson,
  planMdMovieFrames,
  planStoryboardFrames,
  resolveConservativeProvenanceTier,
  serializeMdStoryboard,
} from '@kite-studio/studio-pathtracer/helpers';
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
import { resolveInitialTab } from './startup.js';
import { buildCampaignReportHtml } from './campaignReportHtml.js';
import { createRevisionGuard } from './controllers/revisionGuard.js';
import { createAffinityController } from './controllers/affinityController.js';
import { createAiBridgeController } from './controllers/aiBridgeController.js';
import { createAnalyzeHandlers } from './controllers/analyzeHandlers.js';
import { createDockingHandlers } from './controllers/dockingHandlers.js';
import { createStudioAndBlenderHandlers } from './controllers/studioAndBlenderHandlers.js';
import { createMdController } from './controllers/mdController.js';
import { createProjectAndNavController } from './controllers/projectAndNavController.js';
import { createTutorialController } from './controllers/tutorialController.js';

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
  let activeDeviceLossErrorMsg, clickToFocusCleanup, studioRecoveryInFlight;
  const __ctrlCtx = {
    get BatchExportFormat() { return BatchExportFormat; },
    get COMPLEX_CONFIGS() { return COMPLEX_CONFIGS; },
    get FIXED_HEIGHT() { return FIXED_HEIGHT; },
    get FIXED_WIDTH() { return FIXED_WIDTH; },
    get FORCE_WEBGL2() { return FORCE_WEBGL2; },
    get FORCE_WEBGPU() { return FORCE_WEBGPU; },
    get HIDE_HUD() { return HIDE_HUD; },
    get LIGAND_TARGET_MODES() { return LIGAND_TARGET_MODES; },
    get MdAlignMode() { return MdAlignMode; },
    get MdExportKind() { return MdExportKind; },
    get MeasurementKind() { return MeasurementKind; },
    get TARGET_SAMPLES() { return TARGET_SAMPLES; },
    get USE_OIDN() { return USE_OIDN; },
    get VIEW_SHORTCUTS() { return VIEW_SHORTCUTS; },
    get activeAnalyzeLigandTarget() { return activeAnalyzeLigandTarget; }, set activeAnalyzeLigandTarget(v) { activeAnalyzeLigandTarget = v; },
    get activeBatchId() { return activeBatchId; }, set activeBatchId(v) { activeBatchId = v; },
    get activeBatchLigandId() { return activeBatchLigandId; }, set activeBatchLigandId(v) { activeBatchLigandId = v; },
    get activeBatchLigandTopology() { return activeBatchLigandTopology; }, set activeBatchLigandTopology(v) { activeBatchLigandTopology = v; },
    get activeBatchReport() { return activeBatchReport; }, set activeBatchReport(v) { activeBatchReport = v; },
    get activeBatchRowFailed() { return activeBatchRowFailed; }, set activeBatchRowFailed(v) { activeBatchRowFailed = v; },
    get activeBlenderCapabilities() { return activeBlenderCapabilities; }, set activeBlenderCapabilities(v) { activeBlenderCapabilities = v; },
    get activeCapabilities() { return activeCapabilities; }, set activeCapabilities(v) { activeCapabilities = v; },
    get activeComplex() { return activeComplex; }, set activeComplex(v) { activeComplex = v; },
    get activeDeviceLossErrorMsg() { return activeDeviceLossErrorMsg; }, set activeDeviceLossErrorMsg(v) { activeDeviceLossErrorMsg = v; },
    get activeDiagram2dReport() { return activeDiagram2dReport; }, set activeDiagram2dReport(v) { activeDiagram2dReport = v; },
    get activeDockingResult() { return activeDockingResult; }, set activeDockingResult(v) { activeDockingResult = v; },
    get activeGridBox() { return activeGridBox; }, set activeGridBox(v) { activeGridBox = v; },
    get activeInteractions() { return activeInteractions; }, set activeInteractions(v) { activeInteractions = v; },
    get activeLigandCentroid() { return activeLigandCentroid; }, set activeLigandCentroid(v) { activeLigandCentroid = v; },
    get activeLoadedPayload() { return activeLoadedPayload; }, set activeLoadedPayload(v) { activeLoadedPayload = v; },
    get activeMeasurementMode() { return activeMeasurementMode; }, set activeMeasurementMode(v) { activeMeasurementMode = v; },
    get activeMeasurements() { return activeMeasurements; }, set activeMeasurements(v) { activeMeasurements = v; },
    get activeMultiProteinMatrixId() { return activeMultiProteinMatrixId; }, set activeMultiProteinMatrixId(v) { activeMultiProteinMatrixId = v; },
    get activeMultiProteinReport() { return activeMultiProteinReport; }, set activeMultiProteinReport(v) { activeMultiProteinReport = v; },
    get activeMutationCofactorTarget() { return activeMutationCofactorTarget; }, set activeMutationCofactorTarget(v) { activeMutationCofactorTarget = v; },
    get activePose() { return activePose; }, set activePose(v) { activePose = v; },
    get activePoseCompareRev() { return activePoseCompareRev; }, set activePoseCompareRev(v) { activePoseCompareRev = v; },
    get activePoseComparisonReport() { return activePoseComparisonReport; }, set activePoseComparisonReport(v) { activePoseComparisonReport = v; },
    get activePreset() { return activePreset; }, set activePreset(v) { activePreset = v; },
    get activeReceptorPrep() { return activeReceptorPrep; }, set activeReceptorPrep(v) { activeReceptorPrep = v; },
    get activeRescoreOp() { return activeRescoreOp; }, set activeRescoreOp(v) { activeRescoreOp = v; },
    get activeResidueLabelConfig() { return activeResidueLabelConfig; }, set activeResidueLabelConfig(v) { activeResidueLabelConfig = v; },
    get activeResidueLabels() { return activeResidueLabels; }, set activeResidueLabels(v) { activeResidueLabels = v; },
    get activeSceneAppearance() { return activeSceneAppearance; }, set activeSceneAppearance(v) { activeSceneAppearance = v; },
    get activeSelectedResidue() { return activeSelectedResidue; }, set activeSelectedResidue(v) { activeSelectedResidue = v; },
    get activeSelectedResidues() { return activeSelectedResidues; }, set activeSelectedResidues(v) { activeSelectedResidues = v; },
    get activeSequenceReport() { return activeSequenceReport; }, set activeSequenceReport(v) { activeSequenceReport = v; },
    get activeStream() { return activeStream; }, set activeStream(v) { activeStream = v; },
    get activeSuperposeInputKey() { return activeSuperposeInputKey; }, set activeSuperposeInputKey(v) { activeSuperposeInputKey = v; },
    get activeSuperposeResult() { return activeSuperposeResult; }, set activeSuperposeResult(v) { activeSuperposeResult = v; },
    get activeSuperposeStyle() { return activeSuperposeStyle; }, set activeSuperposeStyle(v) { activeSuperposeStyle = v; },
    get activeTab() { return activeTab; }, set activeTab(v) { activeTab = v; },
    get activeTab5Op() { return activeTab5Op; }, set activeTab5Op(v) { activeTab5Op = v; },
    get aiBridgeClient() { return aiBridgeClient; },
    get aiBridgeRelaySuppress() { return aiBridgeRelaySuppress; }, set aiBridgeRelaySuppress(v) { aiBridgeRelaySuppress = v; },
    get aiCommandQueue() { return aiCommandQueue; }, set aiCommandQueue(v) { aiCommandQueue = v; },
    get applyArtisticStyleToAppearance() { return applyArtisticStyleToAppearance; },
    get applyCompletedDockingResult() { return applyCompletedDockingResult; },
    get applyCoordsToPdbText() { return applyCoordsToPdbText; },
    get applyGridBox() { return applyGridBox; },
    get applyLoadedProjectResponse() { return applyLoadedProjectResponse; },
    get applyScientificPresetToAppearance() { return applyScientificPresetToAppearance; },
    get applySssSurfacePresetToAppearance() { return applySssSurfacePresetToAppearance; },
    get applyStylePresetToAppearance() { return applyStylePresetToAppearance; },
    get applyViewOptics() { return applyViewOptics; },
    get applyViewShortcut() { return applyViewShortcut; },
    get autoFitPocketSlab() { return autoFitPocketSlab; },
    get batchGuard() { return batchGuard; },
    get batchSelectGuard() { return batchSelectGuard; },
    get blenderSceneRev() { return blenderSceneRev; }, set blenderSceneRev(v) { blenderSceneRev = v; },
    get blenderStudioOpened() { return blenderStudioOpened; }, set blenderStudioOpened(v) { blenderStudioOpened = v; },
    get blurToFstop() { return blurToFstop; },
    get bridge() { return bridge; },
    get buildCampaignReportHtml() { return buildCampaignReportHtml; },
    get buildMdStoryboardFromTemplate() { return buildMdStoryboardFromTemplate; },
    get buildPublicationSummaryData() { return buildPublicationSummaryData; },
    get buildSurfaceMetricsKey() { return buildSurfaceMetricsKey; },
    get bumpUiRevision() { return bumpUiRevision; },
    get cachedLigandMeshChunk() { return cachedLigandMeshChunk; }, set cachedLigandMeshChunk(v) { cachedLigandMeshChunk = v; },
    get cachedLigandMeshKey() { return cachedLigandMeshKey; }, set cachedLigandMeshKey(v) { cachedLigandMeshKey = v; },
    get captureCurrentCameraSnapshot() { return captureCurrentCameraSnapshot; },
    get clampGridBox() { return clampGridBox; },
    get clearMeasurements() { return clearMeasurements; },
    get clearSuperpose() { return clearSuperpose; },
    get clickToFocusCleanup() { return clickToFocusCleanup; }, set clickToFocusCleanup(v) { clickToFocusCleanup = v; },
    get complexEpoch() { return complexEpoch; }, set complexEpoch(v) { complexEpoch = v; },
    get complexInventory() { return complexInventory; }, set complexInventory(v) { complexInventory = v; },
    get compositeMdMovieFrame() { return compositeMdMovieFrame; },
    get compositePngBytesInBrowser() { return compositePngBytesInBrowser; },
    get computeAutoScenarioCameras() { return computeAutoScenarioCameras; },
    get computeDockingJobFingerprint() { return computeDockingJobFingerprint; },
    get computeMovieCameraSnapshot() { return computeMovieCameraSnapshot; },
    get computeRmsfHeatmapColors() { return computeRmsfHeatmapColors; },
    get computeStudioLightsFromRecipe() { return computeStudioLightsFromRecipe; },
    get createAffinityController() { return createAffinityController; },
    get createDefaultResidueOverrides() { return createDefaultResidueOverrides; },
    get createDefaultSceneAppearance() { return createDefaultSceneAppearance; },
    get createEmptyMethodsLedger() { return createEmptyMethodsLedger; },
    get createMdVideoSink() { return createMdVideoSink; },
    get detectWebCodecsMp4Support() { return detectWebCodecsMp4Support; },
    get createStoryboardShot() { return createStoryboardShot; },
    get crystalToStudioCamera() { return crystalToStudioCamera; },
    get densityGuard() { return densityGuard; },
    get detectMdKeyMoments() { return detectMdKeyMoments; },
    get diagram2dGuard() { return diagram2dGuard; },
    get dockingGuard() { return dockingGuard; },
    get downloadBinaryFile() { return downloadBinaryFile; },
    get drawPublicationFigureToCanvas() { return drawPublicationFigureToCanvas; },
    get encodeComposedFigureCanvas() { return encodeComposedFigureCanvas; },
    get engine() { return engine; },
    get ensureMdIntoMolstar() { return ensureMdIntoMolstar; },
    get ensureMolstar() { return ensureMolstar; },
    get ensureStudioEngine() { return ensureStudioEngine; },
    get ensureStudioReady() { return ensureStudioReady; },
    get ephemeralComplexIds() { return ephemeralComplexIds; },
    get evaluateStoryboardAtTime() { return evaluateStoryboardAtTime; },
    get extractMp4ProvenanceBox() { return extractMp4ProvenanceBox; },
    get extractStoredZipEntryText() { return extractStoredZipEntryText; },
    get extractRepresentationsFromAppearance() { return extractRepresentationsFromAppearance; },
    get extractScientificAppearanceForMolstar() { return extractScientificAppearanceForMolstar; },
    get findBestMultiProteinCell() { return findBestMultiProteinCell; },
    get finishOpenMdSession() { return finishOpenMdSession; },
    get focusLigand() { return focusLigand; },
    get focusResidue() { return focusResidue; },
    get focusSequenceResidue() { return focusSequenceResidue; },
    get formatBatchRowErrorDetail() { return formatBatchRowErrorDetail; },
    get formatError() { return formatError; },
    get formatPoseScoreSummary() { return formatPoseScoreSummary; },
    get getCurrentLigandRevision() { return getCurrentLigandRevision; },
    get getCurrentReceptorRevision() { return getCurrentReceptorRevision; },
    get getPoseOverlayOptions() { return getPoseOverlayOptions; },
    get handlePickAtomFrom3D() { return handlePickAtomFrom3D; },
    get hasSyncedCamera() { return hasSyncedCamera; }, set hasSyncedCamera(v) { hasSyncedCamera = v; },
    get highResPngAbortController() { return highResPngAbortController; }, set highResPngAbortController(v) { highResPngAbortController = v; },
    get hydrositeGuard() { return hydrositeGuard; },
    get inAppRelay() { return inAppRelay; },
    get interactionsGuard() { return interactionsGuard; },
    get invalidatePendingStereoConfirm() { return invalidatePendingStereoConfirm; },
    get invalidatePoseCompareGuard() { return invalidatePoseCompareGuard; },
    get invalidateRescoreGuard() { return invalidateRescoreGuard; },
    get invalidateWorkContext() { return invalidateWorkContext; },
    get isBatchRowPoseAvailable() { return isBatchRowPoseAvailable; },
    get isBrowserOnly() { return isBrowserOnly; },
    get isEphemeralComplexId() { return isEphemeralComplexId; },
    get isPresetScientificallyNeutral() { return isPresetScientificallyNeutral; },
    get isRedockingPose() { return isRedockingPose; },
    get isWebEdition() { return isWebEdition; },
    get isWeek1SelfTest() { return isWeek1SelfTest; }, set isWeek1SelfTest(v) { isWeek1SelfTest = v; },
    get isWorkContextCurrent() { return isWorkContextCurrent; },
    get lastActiveSceneAppearance() { return lastActiveSceneAppearance; }, set lastActiveSceneAppearance(v) { lastActiveSceneAppearance = v; },
    get lastBenchResult() { return lastBenchResult; }, set lastBenchResult(v) { lastBenchResult = v; },
    get lastProjectAudit() { return lastProjectAudit; }, set lastProjectAudit(v) { lastProjectAudit = v; },
    get latestBlenderPngBytes() { return latestBlenderPngBytes; }, set latestBlenderPngBytes(v) { latestBlenderPngBytes = v; },
    get latestBlenderPngFilename() { return latestBlenderPngFilename; }, set latestBlenderPngFilename(v) { latestBlenderPngFilename = v; },
    get latestBlenderPreviewUrl() { return latestBlenderPreviewUrl; }, set latestBlenderPreviewUrl(v) { latestBlenderPreviewUrl = v; },
    get latestBlenderRenderResult() { return latestBlenderRenderResult; }, set latestBlenderRenderResult(v) { latestBlenderRenderResult = v; },
    get latestSurfaceMetrics() { return latestSurfaceMetrics; }, set latestSurfaceMetrics(v) { latestSurfaceMetrics = v; },
    get latestSurfaceMetricsKey() { return latestSurfaceMetricsKey; }, set latestSurfaceMetricsKey(v) { latestSurfaceMetricsKey = v; },
    get ligandColorAutoRedock() { return ligandColorAutoRedock; }, set ligandColorAutoRedock(v) { ligandColorAutoRedock = v; },
    get ligandColorManuallyChosen() { return ligandColorManuallyChosen; }, set ligandColorManuallyChosen(v) { ligandColorManuallyChosen = v; },
    get ligandLibrary() { return ligandLibrary; }, set ligandLibrary(v) { ligandLibrary = v; },
    get ligandLibrarySeq() { return ligandLibrarySeq; }, set ligandLibrarySeq(v) { ligandLibrarySeq = v; },
    get ligandStyleAutoRedock() { return ligandStyleAutoRedock; }, set ligandStyleAutoRedock(v) { ligandStyleAutoRedock = v; },
    get ligandStyleManuallyChosen() { return ligandStyleManuallyChosen; }, set ligandStyleManuallyChosen(v) { ligandStyleManuallyChosen = v; },
    get ligandSurfaceReqSeq() { return ligandSurfaceReqSeq; }, set ligandSurfaceReqSeq(v) { ligandSurfaceReqSeq = v; },
    get ligandUploadRevMap() { return ligandUploadRevMap; },
    get loadComplexIntoMolstar() { return loadComplexIntoMolstar; },
    get logStage() { return logStage; },
    get md2dOccupancyDiagram() { return md2dOccupancyDiagram; }, set md2dOccupancyDiagram(v) { md2dOccupancyDiagram = v; },
    get mdActiveAlignMode() { return mdActiveAlignMode; }, set mdActiveAlignMode(v) { mdActiveAlignMode = v; },
    get mdActiveRefFrame() { return mdActiveRefFrame; }, set mdActiveRefFrame(v) { mdActiveRefFrame = v; },
    get mdActiveViewMode() { return mdActiveViewMode; }, set mdActiveViewMode(v) { mdActiveViewMode = v; },
    get mdAnalyzeGuard() { return mdAnalyzeGuard; },
    get mdFrameCache() { return mdFrameCache; },
    get mdFrameIndex() { return mdFrameIndex; }, set mdFrameIndex(v) { mdFrameIndex = v; },
    get mdFrameStateRev() { return mdFrameStateRev; }, set mdFrameStateRev(v) { mdFrameStateRev = v; },
    get mdGeometryReport() { return mdGeometryReport; }, set mdGeometryReport(v) { mdGeometryReport = v; },
    get mdInflightFrames() { return mdInflightFrames; },
    get mdLastTickMs() { return mdLastTickMs; }, set mdLastTickMs(v) { mdLastTickMs = v; },
    get mdLiveAlign() { return mdLiveAlign; }, set mdLiveAlign(v) { mdLiveAlign = v; },
    get activeDockingBusy() { return activeDockingBusy || (activeBusyCounts.get('docking') || 0) > 0; }, set activeDockingBusy(v) { activeDockingBusy = Boolean(v); },
    get activeBatchBusy() { return activeBatchBusy || (activeBusyCounts.get('batch') || 0) > 0; }, set activeBatchBusy(v) { activeBatchBusy = Boolean(v); },
    get activeMultiProteinBusy() { return (activeBusyCounts.get('multi_protein') || 0) > 0; },
    get activeMdBusy() { return activeMdBusy || (activeBusyCounts.get('md') || 0) > 0; }, set activeMdBusy(v) { activeMdBusy = Boolean(v); },
    get activeBlenderBusy() { return (activeBusyCounts.get('blender') || 0) > 0; },
    get workspaceResetEpoch() { return workspaceResetEpoch; }, set workspaceResetEpoch(v) { workspaceResetEpoch = Number(v) || 0; },
    get userWorkspaceMutationSeq() { return userWorkspaceMutationSeq; }, set userWorkspaceMutationSeq(v) { userWorkspaceMutationSeq = Number(v) || 0; },
    noteUserWorkspaceMutation() {
      userWorkspaceMutationSeq += 1;
    },
    beginBusyOp(kind) {
      const k = String(kind || 'unknown');
      activeBusyCounts.set(k, (activeBusyCounts.get(k) || 0) + 1);
      let released = false;
      return () => {
        if (released) return;
        released = true;
        const next = Math.max(0, (activeBusyCounts.get(k) || 1) - 1);
        if (next === 0) activeBusyCounts.delete(k);
        else activeBusyCounts.set(k, next);
      };
    },
    get mdBindingEnergyReport() { return mdBindingEnergyReport; }, set mdBindingEnergyReport(v) { mdBindingEnergyReport = v; },
    get mdThermodynamicsReport() { return mdThermodynamicsReport; }, set mdThermodynamicsReport(v) { mdThermodynamicsReport = v; },
    get mdComparisonReport() { return mdComparisonReport; }, set mdComparisonReport(v) { mdComparisonReport = v; },
    getActiveBlockingOperations() {
      const ops = [];
      if (activeDockingBusy || (activeBusyCounts.get('docking') || 0) > 0) ops.push('Docking calculation in progress');
      if (activeBatchBusy || (activeBusyCounts.get('batch') || 0) > 0) ops.push('Batch virtual screening in progress');
      if ((activeBusyCounts.get('multi_protein') || 0) > 0) ops.push('Multi-protein selectivity docking in progress');
      if (activeMdBusy || (activeBusyCounts.get('md') || 0) > 0) ops.push('MD trajectory loading or analysis in progress');
      if (mdMovieRendering) ops.push('MD movie rendering in progress');
      if (highResPngAbortController) ops.push('Studio high-resolution render in progress');
      if ((activeBusyCounts.get('blender') || 0) > 0) ops.push('Blender render in progress');
      return ops;
    },
    get mdMovieAbortController() { return mdMovieAbortController; }, set mdMovieAbortController(v) { mdMovieAbortController = v; },
    get mdMovieRendering() { return mdMovieRendering; }, set mdMovieRendering(v) { mdMovieRendering = v; },
    get mdPendingSeekIndex() { return mdPendingSeekIndex; }, set mdPendingSeekIndex(v) { mdPendingSeekIndex = v; },
    get mdPillTickCounter() { return mdPillTickCounter; }, set mdPillTickCounter(v) { mdPillTickCounter = v; },
    get mdPlayRaf() { return mdPlayRaf; }, set mdPlayRaf(v) { mdPlayRaf = v; },
    get mdPlayTimer() { return mdPlayTimer; }, set mdPlayTimer(v) { mdPlayTimer = v; },
    get mdPlaybackFps() { return mdPlaybackFps; }, set mdPlaybackFps(v) { mdPlaybackFps = v; },
    get mdPlaybackLoop() { return mdPlaybackLoop; }, set mdPlaybackLoop(v) { mdPlaybackLoop = v; },
    get mdPlaybackStep() { return mdPlaybackStep; }, set mdPlaybackStep(v) { mdPlaybackStep = v; },
    get mdPlaying() { return mdPlaying; }, set mdPlaying(v) { mdPlaying = v; },
    get mdPreViewPermanentComplexId() { return mdPreViewPermanentComplexId; }, set mdPreViewPermanentComplexId(v) { mdPreViewPermanentComplexId = v; },
    get mdReport() { return mdReport; }, set mdReport(v) { mdReport = v; },
    get mdRmsfHeatmapActive() { return mdRmsfHeatmapActive; }, set mdRmsfHeatmapActive(v) { mdRmsfHeatmapActive = v; },
    get mdRmsfPrevResidueColors() { return mdRmsfPrevResidueColors; }, set mdRmsfPrevResidueColors(v) { mdRmsfPrevResidueColors = v; },
    get mdSeekBusy() { return mdSeekBusy; }, set mdSeekBusy(v) { mdSeekBusy = v; },
    get mdSession() { return mdSession; }, set mdSession(v) { mdSession = v; },
    get mdSmoothWindow() { return mdSmoothWindow; }, set mdSmoothWindow(v) { mdSmoothWindow = v; },
    get mdStoryboard() { return mdStoryboard; }, set mdStoryboard(v) { mdStoryboard = v; },
    get mdStoryboardPreviewBusy() { return mdStoryboardPreviewBusy; }, set mdStoryboardPreviewBusy(v) { mdStoryboardPreviewBusy = v; },
    get mdStoryboardPreviewOrigCam() { return mdStoryboardPreviewOrigCam; }, set mdStoryboardPreviewOrigCam(v) { mdStoryboardPreviewOrigCam = v; },
    get mdStoryboardPreviewRaf() { return mdStoryboardPreviewRaf; }, set mdStoryboardPreviewRaf(v) { mdStoryboardPreviewRaf = v; },
    get mdStoryboardPreviewStartMs() { return mdStoryboardPreviewStartMs; }, set mdStoryboardPreviewStartMs(v) { mdStoryboardPreviewStartMs = v; },
    get mdStoryboardPreviewing() { return mdStoryboardPreviewing; }, set mdStoryboardPreviewing(v) { mdStoryboardPreviewing = v; },
    get mdSyncedComplexId() { return mdSyncedComplexId; }, set mdSyncedComplexId(v) { mdSyncedComplexId = v; },
    get mdSyncedFrameKey() { return mdSyncedFrameKey; }, set mdSyncedFrameKey(v) { mdSyncedFrameKey = v; },
    get mdTopologyPdb() { return mdTopologyPdb; }, set mdTopologyPdb(v) { mdTopologyPdb = v; },
    get medchemGuard() { return medchemGuard; },
    get mergeRepresentationsIntoAppearance() { return mergeRepresentationsIntoAppearance; },
    get molstar() { return molstar; },
    get molstarInitialized() { return molstarInitialized; }, set molstarInitialized(v) { molstarInitialized = v; },
    get molstarLoadedComplexId() { return molstarLoadedComplexId; }, set molstarLoadedComplexId(v) { molstarLoadedComplexId = v; },
    get molstarPillTimer() { return molstarPillTimer; }, set molstarPillTimer(v) { molstarPillTimer = v; },
    get molstarShowingMd() { return molstarShowingMd; }, set molstarShowingMd(v) { molstarShowingMd = v; },
    get mutationGuard() { return mutationGuard; },
    get normalizeBatchDockingSpec() { return normalizeBatchDockingSpec; },
    get normalizeBookmarkCameraSnapshot() { return normalizeBookmarkCameraSnapshot; },
    get normalizeCampaignOutputConfig() { return normalizeCampaignOutputConfig; },
    get normalizeDockingSpec() { return normalizeDockingSpec; },
    get normalizeFreestyleDraft() { return normalizeFreestyleDraft; },
    get normalizeMdAnalyzeRequest() { return normalizeMdAnalyzeRequest; },
    get normalizeMdStoryboard() { return normalizeMdStoryboard; },
    get normalizeMultiProteinBatchSpec() { return normalizeMultiProteinBatchSpec; },
    get normalizeResidueKey() { return normalizeResidueKey; },
    get normalizeResidueLabelConfig() { return normalizeResidueLabelConfig; },
    get normalizeResidueOverrides() { return normalizeResidueOverrides; },
    get normalizeSceneAppearance() { return normalizeSceneAppearance; },
    get normalizeSvgMarkupForRaster() { return normalizeSvgMarkupForRaster; },
    get normalizeViewOptics() { return normalizeViewOptics; },
    get notifyBlenderStudioStale() { return notifyBlenderStudioStale; },
    get parseMdStoryboardJson() { return parseMdStoryboardJson; },
    get patchFreestyleDraftInAppearance() { return patchFreestyleDraftInAppearance; },
    get pendingApprovals() { return pendingApprovals; },
    get pendingMeasureAtoms() { return pendingMeasureAtoms; }, set pendingMeasureAtoms(v) { pendingMeasureAtoms = v; },
    get performSingleFlightStudioRecovery() { return performSingleFlightStudioRecovery; },
    get pharmacophoreGuard() { return pharmacophoreGuard; },
    get planMdMovieFrames() { return planMdMovieFrames; },
    get planStoryboardFrames() { return planStoryboardFrames; },
    get pocketGuard() { return pocketGuard; },
    get poseCompareGuard() { return poseCompareGuard; },
    get prepareSceneAppearanceForProjectSave() { return prepareSceneAppearanceForProjectSave; },
    get projectEpoch() { return projectEpoch; }, set projectEpoch(v) { projectEpoch = v; },
    get pushAiUiState() { return pushAiUiState; },
    get recallLegacyCinematicInArtistic() { return recallLegacyCinematicInArtistic; },
    get receptorGridBoxes() { return receptorGridBoxes; },
    get receptorUploadSeq() { return receptorUploadSeq; }, set receptorUploadSeq(v) { receptorUploadSeq = v; },
    get refreshDiagram2d() { return refreshDiagram2d; },
    get refreshInteractions() { return refreshInteractions; },
    get refreshLigandLibrary() { return refreshLigandLibrary; },
    get refreshLigandSurfaceMesh() { return refreshLigandSurfaceMesh; },
    get refreshProjectAudit() { return refreshProjectAudit; },
    get refreshSequence() { return refreshSequence; },
    get refreshSideViewProfiles() { return refreshSideViewProfiles; },
    get refreshSurfaceMetrics() { return refreshSurfaceMetrics; },
    get renderHighResStudioPng() { return renderHighResStudioPng; },
    get renderInteractionDiagram2dSvg() { return renderInteractionDiagram2dSvg; },
    get reportError() { return reportError; },
    get rescoreGuard() { return rescoreGuard; },
    get resetArtisticStateForNewDocument() { return resetArtisticStateForNewDocument; },
    get resolveActiveAnalyzeLigandRequest() { return resolveActiveAnalyzeLigandRequest; },
    get resolveAnalyzeLigandTargetState() { return resolveAnalyzeLigandTargetState; },
    get resolveEffectiveStudioAppearance() { return resolveEffectiveStudioAppearance; },
    get resolveMolstarPosePillLabel() { return resolveMolstarPosePillLabel; },
    get resolveProjectMdRestorePlan() { return resolveProjectMdRestorePlan; },
    get resolvePublicationFigureLayout() { return resolvePublicationFigureLayout; },
    get resolveResidueLabels() { return resolveResidueLabels; },
    get resolveConservativeProvenanceTier() { return resolveConservativeProvenanceTier; },
    get resolveSceneAppearanceFromBookmark() { return resolveSceneAppearanceFromBookmark; },
    get seekMdFrame() { return seekMdFrame; },
    get selectAnalyzeLigandTarget() { return selectAnalyzeLigandTarget; },
    get selectBatchLigand() { return selectBatchLigand; },
    get selectComplex() { return selectComplex; },
    get selectComplexGuard() { return selectComplexGuard; },
    get selectMultiProteinCell() { return selectMultiProteinCell; },
    get selectPose() { return selectPose; },
    get selectPreset() { return selectPreset; },
    get sendToStudio() { return sendToStudio; },
    get sequenceGuard() { return sequenceGuard; },
    get serializeMdStoryboard() { return serializeMdStoryboard; },
    get sessionMethodsLedger() { return sessionMethodsLedger; }, set sessionMethodsLedger(v) { sessionMethodsLedger = v; },
    get setMeasurementMode() { return setMeasurementMode; },
    get setRepresentations() { return setRepresentations; },
    get setResidueLabelConfig() { return setResidueLabelConfig; },
    get showCrystalOverlay() { return showCrystalOverlay; }, set showCrystalOverlay(v) { showCrystalOverlay = v; },
    get snapshotWorkContext() { return snapshotWorkContext; },
    get stereoConfirmCtrl() { return stereoConfirmCtrl; },
    get stopMdPlayback() { return stopMdPlayback; },
    get stopMdStoryboardPreview() { return stopMdStoryboardPreview; },
    get studioAppliedAppearanceJson() { return studioAppliedAppearanceJson; }, set studioAppliedAppearanceJson(v) { studioAppliedAppearanceJson = v; },
    get studioComplexId() { return studioComplexId; }, set studioComplexId(v) { studioComplexId = v; },
    get studioDocumentEpoch() { return studioDocumentEpoch; }, set studioDocumentEpoch(v) { studioDocumentEpoch = v; },
    get studioInitPromise() { return studioInitPromise; }, set studioInitPromise(v) { studioInitPromise = v; },
    get studioInitialized() { return studioInitialized; }, set studioInitialized(v) { studioInitialized = v; },
    get studioLoadedEntityId() { return studioLoadedEntityId; }, set studioLoadedEntityId(v) { studioLoadedEntityId = v; },
    get studioLoadedPoseKey() { return studioLoadedPoseKey; }, set studioLoadedPoseKey(v) { studioLoadedPoseKey = v; },
    get studioRecoveryInFlight() { return studioRecoveryInFlight; }, set studioRecoveryInFlight(v) { studioRecoveryInFlight = v; },
    get superposeGuard() { return superposeGuard; },
    get surfaceMetricsReqSeq() { return surfaceMetricsReqSeq; }, set surfaceMetricsReqSeq(v) { surfaceMetricsReqSeq = v; },
    get svgMarkupToPngBytes() { return svgMarkupToPngBytes; },
    get switchStudioMode() { return switchStudioMode; },
    get switchStudioModeInAppearance() { return switchStudioModeInAppearance; },
    get switchTab() { return switchTab; },
    get syncActiveMdFrameToWorkspace() { return syncActiveMdFrameToWorkspace; },
    get syncAnalyzeLigandTargetGuard() { return syncAnalyzeLigandTargetGuard; },
    get syncFromMolstar() { return syncFromMolstar; },
    get syncResidueLabels() { return syncResidueLabels; },
    get tab5OpGuard() { return tab5OpGuard; },
    get tauriInvoke() { return tauriInvoke; }, set tauriInvoke(v) { tauriInvoke = v; },
    get trustShieldGuard() { return trustShieldGuard; },
    get ui() { return ui; },
    get uiRevision() { return uiRevision; }, set uiRevision(v) { uiRevision = v; },
    get uint8ArrayToBase64() { return uint8ArrayToBase64; },
    get updateMolstarPill() { return updateMolstarPill; },
    get updateSceneAppearance() { return updateSceneAppearance; },
    get userTabSwitchSeq() { return userTabSwitchSeq; }, set userTabSwitchSeq(v) { userTabSwitchSeq = v; },
  };

  const wasmUrl = import.meta.env?.VITE_KITE_WEB_WASM === '1' ? './wasm/kite_wasm.wasm' : null;
  const bridge = createKiteBridge(wasmUrl ? { wasmUrl } : {});
  const mount = document.getElementById('app');
  if (VIEW_MODE === 'blender-render') {
    document.title = 'KITE Studio — Blender Render Output';
    const { mountBlenderRenderWindow } = await import('./blenderRenderWindow.js');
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
  const engine = (() => {
    let impl = null;
    let loading = null;
    let pendingSurfaceProvider = null;
    const ensureImpl = async () => {
      if (!impl) {
        loading ||= import('@kite-studio/studio-pathtracer').then(({ StudioEngine }) => {
          impl = new StudioEngine();
          if (pendingSurfaceProvider) {
            impl.setSurfaceProvider?.(pendingSurfaceProvider);
          }
          return impl;
        });
        await loading;
      }
      return impl;
    };
    return new Proxy(
      {
        setSurfaceProvider(fn) {
          pendingSurfaceProvider = fn;
          if (impl) impl.setSurfaceProvider?.(fn);
        },
        async init(opts) {
          const inst = await ensureImpl();
          return inst.init(opts);
        },
      },
      {
        get(target, prop, receiver) {
          if (prop in target) return Reflect.get(target, prop, receiver);
          if (!impl) return undefined;
          const val = impl[prop];
          return typeof val === 'function' ? val.bind(impl) : val;
        },
        set(_target, prop, value) {
          if (impl) impl[prop] = value;
          return true;
        },
      }
    );
  })();
  const molstar = (() => {
    let impl = null;
    let loading = null;
    const ensureImpl = async () => {
      if (!impl) {
        loading ||= import('@kite-studio/viewer-molstar').then(({ MolstarViewer }) => {
          impl = new MolstarViewer();
          return impl;
        });
        await loading;
      }
      return impl;
    };
    return new Proxy(
      {
        async init(host) {
          const inst = await ensureImpl();
          return inst.init(host);
        },
        resize() {
          return impl?.resize?.();
        },
      },
      {
        get(target, prop, receiver) {
          if (prop in target) return Reflect.get(target, prop, receiver);
          if (!impl) return undefined;
          const val = impl[prop];
          return typeof val === 'function' ? val.bind(impl) : val;
        },
        set(_target, prop, value) {
          if (impl) impl[prop] = value;
          return true;
        },
      }
    );
  })();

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
  let activeDockingBusy = false;
  let activeBatchBusy = false;
  let activeMdBusy = false;
  const activeBusyCounts = new Map();
  let workspaceResetEpoch = 0;
  let userWorkspaceMutationSeq = 0;
  let mdBindingEnergyReport = null;
  let mdThermodynamicsReport = null;
  let mdComparisonReport = null;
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
      transportMode: bridge.transportKind || null,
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
    onProbeMdMovieCapability: (cfg) => void probeMdMovieCapability(cfg),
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
    onStartTutorial: (id, opts) => startTutorial(id, opts),
    getMethodsSessionSnapshot: () => buildMethodsSessionSnapshot(),
    onOpenExternalUrl: (url) => bridge.openExternalUrl(url),
    onClearError: () => {
      window.__KITE_ERROR__ = null;
      activeDeviceLossErrorMsg = null;
    },
    onRequestProjectAudit: () => refreshProjectAudit(),
    onCheckAppUpdate: () => bridge.checkAppUpdate(),
    onDownloadAppUpdate: (req) => bridge.downloadAppUpdate(req),
    onOpenDownloadedUpdate: (path, expectedSha256 = null) =>
      bridge.openDownloadedUpdate(path, expectedSha256),
    onPreviewDiagnostics: (req) => bridge.previewSanitizedDiagnostics(req),
    onSubmitBugReport: (req) => bridge.submitBugReport(req),
    onExportDiagnosticsZip: (req) => bridge.exportDiagnosticsZip(req),
    onSubmitUsageSurvey: (req) => bridge.submitUsageSurvey(req),
    getDiagnosticsContextSnapshot: () => {
      const caps = getStudioPngExportCapabilities();
      const tourFailCode = __ctrlCtx.getLastTutorialFailureCode?.() || null;
      return {
        renderer: caps?.renderBackend || 'unknown',
        gpuVendor: 'Unknown',
        operation: 'unknown',
        ...(tourFailCode ? { errorCode: tourFailCode } : {}),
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

  const { formatError, reportError, clearDeviceLossErrorIfCurrent, performSingleFlightStudioRecovery, captureCurrentCameraSnapshot, collectWorkbenchUiState, sendAiRelayMsg, pushAiUiState, pushAiHumanEvent, bumpUiRevision, syncInAppUiRelay, disconnectAiBridgeWs, handleAiServerCommand, connectAiBridgeWs, toggleAiBridge, isRedockingPose, getPoseOverlayOptions, setCrystalOverlayVisible, updateMolstarPill, openMolstarContextMenu, ensureMolstar } = createAiBridgeController(__ctrlCtx);

  const { ensureStudioEngine, ensureStudioReady, applyGridBox, runAutoBox, runBlindBox, refreshInteractions, refreshSequence, selectAnalyzeLigandTarget, refreshDiagram2d, syncResidueLabels, setResidueLabelConfig, setMeasurementMode, measureGeometry, measureInteractionContact, handlePickAtomFrom3D, removeMeasurement, clearMeasurements, superposeRequestKey, runSuperpose, clearSuperpose, applySuperposeOverlayStyle, exportAlignedPdb, focusSuperposePair, runPointMutationHandler, runAlanineScanHandler, loadRegisteredMutantHandler, saveMutantPdbHandler, discoverPocketsHandler, validatePocketContext, focusPocketHandler, sendPocketToGridBoxHandler, analyzeMedchemHandler, mutateRgroupHandler, saveAnalogSdfHandler, registerAnalogLibraryHandler, extractPharmacophoreHandler, collectCandidatePosesForAudit, resolveActiveCrystalLigandResName, resolveActiveAnalyzeLigandRequest, selectCrystalLigandForAnalyze, resolveActiveOrganicCofactors, syncAnalyzeLigandTargetGuard, loadDensityMapHandler, recontourDensityMapHandler, analyzeHydrositeHandler, analyzePoseStrainHandler, analyzeProtonationSensitivityHandler, sendMdMedoidsToEnsembleMatrixHandler, fetchOnlineStructureHandler, fetchOnlineLigandHandler, generate3dConformerHandler, runKiteScriptHandler, uploadMobileReceptorFile, inferFileFilter, downloadBinaryFile, refreshLigandLibrary, uploadReceptorFile, uploadLigandFiles, removeLigandItem, clearLigandLibrary, refreshReceptorPrep, runApexDoctor, runApexCalibrate } = createAnalyzeHandlers(__ctrlCtx);

  const { getApexCitations, getApexLicenses, runApexScore, runApexTypeRaw, runApexVerifyScores, resolveLigandTopology, applyCompletedDockingResult, resolveEffectiveDockingSpec, snapshotDockingJobFingerprint, runDocking, selectBatchLigand, runBatchDocking, cancelBatchDocking, exportBatchResults, exportTab5AffinityResults, findBestMultiProteinCell, editMultiProteinTargetBox, selectMultiProteinCell, resolveCampaignDryRun, runMultiProteinBatchDocking, cancelMultiProteinBatchDocking, exportMultiProteinResults, exportMultiProteinCampaignBundle, affinityController, runApexRescore, runBatchRescoreTop, comparePoses, runTab5ApexPlus, runTab5UniversalScoreBatch, runTab5Kite2Diffusion, runTab5ExternalDocker, evaluateTab5Benchmark, focusTab5TelemetryTarget, selectPose } = createDockingHandlers(__ctrlCtx);

  const { resolveEffectiveLigandColor, refreshLigandSurfaceMesh, updateSceneAppearance, switchStudioMode, selectArtisticStyle, refreshSideViewProfiles, applyViewOptics, autoFitPocketSlab, applyViewShortcut, setRepresentations, focusLigand, focusResidue, focusSequenceResidue, syncFromMolstar, levelStudioCamera, fitStudioFullView, focusStudioPocketView, revealStudioPocketView, exposeStudioLigandCavity, restoreStudioPreRevealView, loadStudioCustomHdri, toggleStudioClickToFocus, setStudioCameraRoll, exportStudioAuxiliaryPasses, getStudioPngExportCapabilities, cancelHighResStudioPng, renderHighResStudioPng, buildActivePublicationMetadata, collectPublicationFigurePreview, loadImageForFigure, loadSvgImageForFigure, renderAndSavePublicationFigure, sendToStudio, openStudioInBrowser, saveBlenderPathPreference, refreshBlenderCapabilities, browseBlenderBinary, openBlenderResultWindow, currentPoseLabel, buildBlenderGeometryKey, notifyBlenderStudioStale, stageCurrentSceneForMiniStudio, uint8ArrayToBase64, renderBlenderGalleryShot, openBlenderStudio, runBlenderRender, cancelBlenderRender, saveBlenderPng, pickMdFile } = createStudioAndBlenderHandlers(__ctrlCtx);

  const { mdCacheKey, cacheMdFrame, currentMdAlignMode, fetchMdFrameCached, prefetchMdFrames, ensureMdIntoMolstar, stopMdPlayback, scheduleNextMdTick, setMdPlaying, updateMdPlaybackSettings, seekMdFrame, probeMdMovieCapability, finishOpenMdSession, openMdSession, uploadMdSession, closeMdSession, analyzeMdTrajectory, computeMdGeometrySeries, setMdRmsfHeatmap, refreshMd2dOccupancyDiagram, scoreMdBindingEnergy, loadMdThermodynamics, compareMdRuns, exportMdCsv, syncActiveMdFrameToWorkspace, snapshotMdFrameToComplex, cancelMdMovie, captureMolstarThumbnailDataUrl, buildShotAppearanceFromEval, syncMolstarStoryboardShotAppearance, syncMdStoryboardToUi, applyMdStoryboardTemplate, captureMdStoryboardShot, focusMdStoryboardShot, updateMdStoryboardShot, recaptureMdStoryboardShotCamera, moveMdStoryboardShot, duplicateMdStoryboardShot, deleteMdStoryboardShot, clearMdStoryboard, saveMdStoryboardJson, loadMdStoryboardJson, stopMdStoryboardPreview, previewMdStoryboard, toggleMdStoryboardPreview, buildMdMovieRmsdSeries, formatMovieEta, renderMdMovie } = createMdController(__ctrlCtx);

  const { refreshProjectAudit, collectProjectBookmark, applyLoadedProjectResponse, saveProject, openProject, clearWorkspace, switchTab, loadComplexIntoMolstar, resetDocumentStudioSession, selectComplex, selectPreset, runIpcBench, stopPoseStream, startPoseStream, togglePoseStream } = createProjectAndNavController(__ctrlCtx);
  const { startTutorial, maybeAutoStartFromUrl, getTutorialDiagnostics, getLastTutorialFailureCode } = createTutorialController(__ctrlCtx, { runDocking, clearWorkspace, saveProject, runAutoBox, refreshReceptorPrep, setCrystalOverlayVisible, evaluateTab5Benchmark, uploadMdSession, analyzeMdTrajectory, seekMdFrame, setMdRmsfHeatmap, applyMdStoryboardTemplate, captureMdStoryboardShot, previewMdStoryboard, stopMdStoryboardPreview, renderMdMovie, saveMdStoryboardJson, cancelMdMovie, probeMdMovieCapability, mount });
  __ctrlCtx.getTutorialDiagnostics = getTutorialDiagnostics;
  __ctrlCtx.getLastTutorialFailureCode = getLastTutorialFailureCode;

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
    void maybeAutoStartFromUrl?.();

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
      getTutorialDiagnostics: () => getTutorialDiagnostics(),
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
    } else if (bridge.transportKind === 'wasm-local' && !HIDE_HUD && !isWeek1SelfTest) {
      bridge
        .getOfflinePolicyStatus()
        .then((policyStatus) => {
          if (policyStatus) {
            ui.setOfflinePolicyStatus?.(policyStatus);
          }
        })
        .catch(() => {})
        .finally(() => {
          ui.evaluateSurveyStartupPrompt?.({
            blockedByHigherPriorityModal: false,
          });
        });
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
