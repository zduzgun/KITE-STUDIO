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
  CURATED_TEACHING_LABS,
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
import { mountWorkbenchShellTemplate } from './controllers/workbenchTemplate.js';
import { createDockingPanelController } from './controllers/dockingPanelController.js';
import { createBatchTriageController } from './controllers/batchTriageController.js';
import { createMdPanelController } from './controllers/mdPanelController.js';
import { createStudioAppearanceController } from './controllers/studioAppearanceController.js';
import { createSequenceDiagramController } from './controllers/sequenceDiagramController.js';
import { buildWorkbenchPublicApi } from './controllers/workbenchPublicApi.js';

import { readStoredWelcomeSceneId, writeStoredWelcomeSceneId, formatBytesMiB, transportBadgeLabel, escapeHtml, triggerTextDownload, normalizeInteractionKind, formatSourceEngineBadge, TARGET_SELECTED_LIBRARY_BATCH, dockIdleRunLabel, dockBusyRunLabel, dockInitialStageLabel, parseResidueList, WORKBENCH_MOUNT_CLEANUPS, ensureToolbarControlVisible, bindToolbarFocusVisibility, COMPONENT_COLOR_MODE_LABELS } from './controllers/workbenchHelpers.js';
export { ensureToolbarControlVisible, bindToolbarFocusVisibility };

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
  onProbeMdMovieCapability,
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
  onStartTutorial,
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
  let activeAnalyzeSection, activeBatchTriageFilter, activeDockDrag, activeMdDockDrag, batchTriagePbValidOnly, currentInspectorWidth, hitTriageMap, inspectorResizeRaf, mdRmsfHeatmapActive, quickLigBusy, showAllDockingEngines, sideViewProfileMolstar, sideViewProfileStudio, sideViewVisibleMolstar, sideViewVisibleStudio, userPinnedPrepExpanded, viewerCtxKeyHandler, viewerCtxMenuEl, viewerCtxOutsideHandler;
  const __ctrlCtx = {
    get BUILTIN_EXAMPLE_COMPLEX_IDS() { return BUILTIN_EXAMPLE_COMPLEX_IDS; },
    get CARTOON_QUALITY_OPTIONS() { return CARTOON_QUALITY_OPTIONS; },
    get COMPONENT_COLOR_MODE_LABELS() { return COMPONENT_COLOR_MODE_LABELS; },
    get CRYSTAL_LIGAND_STYLE_OPTIONS() { return CRYSTAL_LIGAND_STYLE_OPTIONS; },
    get onStartTutorial() { return onStartTutorial; },
    get CURATED_SAMPLE_STUDIES() { return CURATED_SAMPLE_STUDIES; },
    get CURATED_TEACHING_LABS() { return CURATED_TEACHING_LABS; },
    get DEFAULT_D2_DOCK_HEIGHT() { return DEFAULT_D2_DOCK_HEIGHT; },
    get DEFAULT_DIAGRAM_2D_THEME_ID() { return DEFAULT_DIAGRAM_2D_THEME_ID; },
    get DEFAULT_MD_DOCK_HEIGHT() { return DEFAULT_MD_DOCK_HEIGHT; },
    get DEFAULT_RESIDUE_LABEL_CONFIG() { return DEFAULT_RESIDUE_LABEL_CONFIG; },
    get DIAGRAM_2D_THEMES() { return DIAGRAM_2D_THEMES; },
    get DIAGRAM_2D_THEME_LIST() { return DIAGRAM_2D_THEME_LIST; },
    get DOCK_COMP_TO_SEARCH_KEY() { return DOCK_COMP_TO_SEARCH_KEY; },
    get EngineInstallState() { return EngineInstallState; },
    get KiteProfile() { return KiteProfile; },
    get LIGAND_STYLE_OPTIONS() { return LIGAND_STYLE_OPTIONS; },
    get LIGAND_SURFACE_COLOR_OPTIONS() { return LIGAND_SURFACE_COLOR_OPTIONS; },
    get LIGAND_SURFACE_MODE_OPTIONS() { return LIGAND_SURFACE_MODE_OPTIONS; },
    get MATERIAL_TEXTURE_DEFINITIONS() { return MATERIAL_TEXTURE_DEFINITIONS; },
    get MATERIAL_TEXTURE_LIST() { return MATERIAL_TEXTURE_LIST; },
    get MAX_QUICK_LIGAND_BATCH() { return MAX_QUICK_LIGAND_BATCH; },
    get MD_ANALYZE_PARAM_LIMITS() { return MD_ANALYZE_PARAM_LIMITS; },
    get MIN_D2_DOCK_HEIGHT() { return MIN_D2_DOCK_HEIGHT; },
    get MIN_MD_DOCK_HEIGHT() { return MIN_MD_DOCK_HEIGHT; },
    get NON_SCIENTIFIC_MATERIAL_IDS() { return NON_SCIENTIFIC_MATERIAL_IDS; },
    get PROFILE_ENGINE_PRESETS() { return PROFILE_ENGINE_PRESETS; },
    get PROFILE_GENERATOR_NAMES() { return PROFILE_GENERATOR_NAMES; },
    get RESIDUE_LABEL_FORMATS() { return RESIDUE_LABEL_FORMATS; },
    get SCENE_COMPONENT_IDS() { return SCENE_COMPONENT_IDS; },
    get SCENE_COMPONENT_META() { return SCENE_COMPONENT_META; },
    get SCIENTIFIC_BACKGROUND_IDS() { return SCIENTIFIC_BACKGROUND_IDS; },
    get SCIENTIFIC_BACKGROUND_LABELS() { return SCIENTIFIC_BACKGROUND_LABELS; },
    get SCIENTIFIC_LIGHTING_IDS() { return SCIENTIFIC_LIGHTING_IDS; },
    get SCIENTIFIC_LIGHTING_LABELS() { return SCIENTIFIC_LIGHTING_LABELS; },
    get SCIENTIFIC_MATERIAL_LABELS() { return SCIENTIFIC_MATERIAL_LABELS; },
    get SCIENTIFIC_PUBLICATION_PRESETS() { return SCIENTIFIC_PUBLICATION_PRESETS; },
    get STUDIO_BACKGROUND_OPTIONS() { return STUDIO_BACKGROUND_OPTIONS; },
    get STUDIO_LIGHTING_OPTIONS() { return STUDIO_LIGHTING_OPTIONS; },
    get SURFACE_MODE_OPTIONS() { return SURFACE_MODE_OPTIONS; },
    get SURFACE_QUALITY_OPTIONS() { return SURFACE_QUALITY_OPTIONS; },
    get SideViewHud() { return SideViewHud; },
    get TARGET_SELECTED_LIBRARY_BATCH() { return TARGET_SELECTED_LIBRARY_BATCH; },
    get WELCOME_SCENES() { return WELCOME_SCENES; },
    get activeAnalyzeSection() { return activeAnalyzeSection; }, set activeAnalyzeSection(v) { activeAnalyzeSection = v; },
    get activeBatchTriageFilter() { return activeBatchTriageFilter; }, set activeBatchTriageFilter(v) { activeBatchTriageFilter = v; },
    get activeDockDrag() { return activeDockDrag; }, set activeDockDrag(v) { activeDockDrag = v; },
    get activeMdDockDrag() { return activeMdDockDrag; }, set activeMdDockDrag(v) { activeMdDockDrag = v; },
    get activeMultiLigandPickerComplexId() { return activeMultiLigandPickerComplexId; }, set activeMultiLigandPickerComplexId(v) { activeMultiLigandPickerComplexId = v; },
    get activeReceptorHasCrystalLigand() { return activeReceptorHasCrystalLigand; }, set activeReceptorHasCrystalLigand(v) { activeReceptorHasCrystalLigand = v; },
    get activeReferenceComplexId() { return activeReferenceComplexId; }, set activeReferenceComplexId(v) { activeReferenceComplexId = v; },
    get activeTab() { return activeTab; }, set activeTab(v) { activeTab = v; },
    get activeTuneComponent() { return activeTuneComponent; }, set activeTuneComponent(v) { activeTuneComponent = v; },
    get activeTuneRenderedMatId() { return activeTuneRenderedMatId; }, set activeTuneRenderedMatId(v) { activeTuneRenderedMatId = v; },
    get activeWelcomeSceneId() { return activeWelcomeSceneId; }, set activeWelcomeSceneId(v) { activeWelcomeSceneId = v; },
    get affPubStudioModal() { return affPubStudioModal; },
    get affinityPanel() { return affinityPanel; },
    get aiBridgeEnabled() { return aiBridgeEnabled; }, set aiBridgeEnabled(v) { aiBridgeEnabled = v; },
    get allInteractions() { return allInteractions; }, set allInteractions(v) { allInteractions = v; },
    get analyzeCrystalAppearance() { return analyzeCrystalAppearance; },
    get analyzeCrystalColor() { return analyzeCrystalColor; },
    get analyzeCrystalColormode() { return analyzeCrystalColormode; },
    get analyzeCrystalMaterial() { return analyzeCrystalMaterial; },
    get analyzeCrystalStyle() { return analyzeCrystalStyle; },
    get analyzeLigandColor() { return analyzeLigandColor; },
    get analyzeLigandColormode() { return analyzeLigandColormode; },
    get analyzeLigandMaterial() { return analyzeLigandMaterial; },
    get analyzeLigandStyleLabel() { return analyzeLigandStyleLabel; },
    get analyzeLigandTarget() { return analyzeLigandTarget; }, set analyzeLigandTarget(v) { analyzeLigandTarget = v; },
    get analyzeLigandTargetBar() { return analyzeLigandTargetBar; },
    get apexDiagDetails() { return apexDiagDetails; },
    get apexDiagOutput() { return apexDiagOutput; },
    get apexDiagSummary() { return apexDiagSummary; },
    get apexScoreBadge() { return apexScoreBadge; },
    get apexScoreResults() { return apexScoreResults; },
    get appUpdateModal() { return appUpdateModal; }, set appUpdateModal(v) { appUpdateModal = v; },
    get applyBatchScreeningMode() { return applyBatchScreeningMode; },
    get applyDiagram2dDockHeight() { return applyDiagram2dDockHeight; },
    get applyDockWorkflowMode() { return applyDockWorkflowMode; },
    get applyDockingConfig() { return applyDockingConfig; },
    get applyInspectorWidth() { return applyInspectorWidth; },
    get applyManualComponentOverrideInArtistic() { return applyManualComponentOverrideInArtistic; },
    get applyMaterialSubPresetToComponent() { return applyMaterialSubPresetToComponent; },
    get applyMdDockHeight() { return applyMdDockHeight; },
    get applyMdFieldErrors() { return applyMdFieldErrors; },
    get applyPrepConfig() { return applyPrepConfig; },
    get applyPreparedBadge() { return applyPreparedBadge; },
    get applyResidueOverrideAction() { return applyResidueOverrideAction; },
    get applySelectedResiduesList() { return applySelectedResiduesList; },
    get applyTabVisuals() { return applyTabVisuals; },
    get attachMdAdvancedPanels() { return attachMdAdvancedPanels; },
    get attachMdGeometryAnd2dPanels() { return attachMdGeometryAnd2dPanels; },
    get attachMdMoviePanel() { return attachMdMoviePanel; },
    get attachMdStoryboardPanel() { return attachMdStoryboardPanel; },
    get badge() { return badge; },
    get batchBusy() { return batchBusy; }, set batchBusy(v) { batchBusy = v; },
    get batchCheckpointDirInput() { return batchCheckpointDirInput; },
    get batchJobsSelect() { return batchJobsSelect; },
    get batchMultiPane() { return batchMultiPane; },
    get batchProgressFill() { return batchProgressFill; },
    get batchRescoreTopNInput() { return batchRescoreTopNInput; },
    get batchRowErrorDetail() { return batchRowErrorDetail; },
    get batchScreeningMode() { return batchScreeningMode; }, set batchScreeningMode(v) { batchScreeningMode = v; },
    get batchSinglePane() { return batchSinglePane; },
    get batchStatusBadge() { return batchStatusBadge; },
    get batchStatusText() { return batchStatusText; },
    get batchTriageBarEl() { return batchTriageBarEl; },
    get batchTriageNoteBarEl() { return batchTriageNoteBarEl; },
    get batchTriageNoteTitleEl() { return batchTriageNoteTitleEl; },
    get batchTriagePbValidChk() { return batchTriagePbValidChk; },
    get batchTriagePbValidOnly() { return batchTriagePbValidOnly; }, set batchTriagePbValidOnly(v) { batchTriagePbValidOnly = v; },
    get batchWizardLaunchRow() { return batchWizardLaunchRow; },
    get benchBtn() { return benchBtn; },
    get bindEngineInstallerActions() { return bindEngineInstallerActions; },
    get bindInteractionDiagram2dEvents() { return bindInteractionDiagram2dEvents; },
    get bindMdPubStudioModal() { return bindMdPubStudioModal; },
    get blenderBinInput() { return blenderBinInput; },
    get blenderCardDesc() { return blenderCardDesc; },
    get blenderPathInfo() { return blenderPathInfo; },
    get blenderProgressBox() { return blenderProgressBox; },
    get blenderProgressFill() { return blenderProgressFill; },
    get blenderProgressPct() { return blenderProgressPct; },
    get blenderProgressStage() { return blenderProgressStage; },
    get blenderStatusBadge() { return blenderStatusBadge; },
    get btnAiBridge() { return btnAiBridge; },
    get btnAiMenu() { return btnAiMenu; },
    get btnAnalyzeCrystalOverlay() { return btnAnalyzeCrystalOverlay; },
    get btnAnalyzeTargetCrystal() { return btnAnalyzeTargetCrystal; },
    get btnAnalyzeTargetPose() { return btnAnalyzeTargetPose; },
    get btnApexCalibrate() { return btnApexCalibrate; },
    get btnApexCite() { return btnApexCite; },
    get btnApexDoctor() { return btnApexDoctor; },
    get btnApexLicenses() { return btnApexLicenses; },
    get btnApexScore() { return btnApexScore; },
    get btnApexScoreRef() { return btnApexScoreRef; },
    get btnApexTypeRaw() { return btnApexTypeRaw; },
    get btnApexVerifyScores() { return btnApexVerifyScores; },
    get btnAutoBox() { return btnAutoBox; },
    get btnBatchModeMulti() { return btnBatchModeMulti; },
    get btnBatchModeSingle() { return btnBatchModeSingle; },
    get btnBatchPubTable() { return btnBatchPubTable; },
    get btnBatchRescoreTop() { return btnBatchRescoreTop; },
    get btnBlenderOpenViewport() { return btnBlenderOpenViewport; },
    get btnBlindBox() { return btnBlindBox; },
    get btnBrowseAutogridBin() { return btnBrowseAutogridBin; },
    get btnBrowseBlenderBin() { return btnBrowseBlenderBin; },
    get btnBrowseKiteBin() { return btnBrowseKiteBin; },
    get btnBrowseVinaBin() { return btnBrowseVinaBin; },
    get btnCancelBatch() { return btnCancelBatch; },
    get btnCancelDocking() { return btnCancelDocking; },
    get btnCancelMultiBatch() { return btnCancelMultiBatch; },
    get btnClearLigands() { return btnClearLigands; },
    get btnCompMatLabToggle() { return btnCompMatLabToggle; },
    get btnCopyBrowserUrl() { return btnCopyBrowserUrl; },
    get btnCopyDockMethods() { return btnCopyDockMethods; },
    get btnDetectBlender() { return btnDetectBlender; },
    get btnDiagPosesClear() { return btnDiagPosesClear; },
    get btnDiagPosesSdf() { return btnDiagPosesSdf; },
    get btnDiagRecClear() { return btnDiagRecClear; },
    get btnDiagRecPdbqt() { return btnDiagRecPdbqt; },
    get btnDockModeBatch() { return btnDockModeBatch; },
    get btnDockModeSingle() { return btnDockModeSingle; },
    get btnDockOpenOnlineHub() { return btnDockOpenOnlineHub; },
    get btnDockPubTable() { return btnDockPubTable; },
    get btnDockQuickLigandFetch() { return btnDockQuickLigandFetch; },
    get btnDockScorerBase() { return btnDockScorerBase; },
    get btnDockScorerBoltzHybrid() { return btnDockScorerBoltzHybrid; },
    get btnDockScorerBoltzStd() { return btnDockScorerBoltzStd; },
    get btnDockScorerVinardo() { return btnDockScorerVinardo; },
    get btnExportAffinityCsv() { return btnExportAffinityCsv; },
    get btnExportBoxJson() { return btnExportBoxJson; },
    get btnExportConfigTxt() { return btnExportConfigTxt; },
    get btnExportCsv() { return btnExportCsv; },
    get btnExportMultiBundle() { return btnExportMultiBundle; },
    get btnExportMultiCsv() { return btnExportMultiCsv; },
    get btnExportMultiXlsx() { return btnExportMultiXlsx; },
    get btnExportXlsx() { return btnExportXlsx; },
    get btnFocusLigand() { return btnFocusLigand; },
    get btnGridBoxToggle() { return btnGridBoxToggle; },
    get btnLevelStudioCamera() { return btnLevelStudioCamera; },
    get btnMdAnalyze() { return btnMdAnalyze; },
    get btnMdClose() { return btnMdClose; },
    get btnMdExportChartSvg() { return btnMdExportChartSvg; },
    get btnMdExportDssp() { return btnMdExportDssp; },
    get btnMdExportHbonds() { return btnMdExportHbonds; },
    get btnMdExportMedoids() { return btnMdExportMedoids; },
    get btnMdExportMetals() { return btnMdExportMetals; },
    get btnMdExportPca() { return btnMdExportPca; },
    get btnMdExportPubHtml() { return btnMdExportPubHtml; },
    get btnMdExportPubPng() { return btnMdExportPubPng; },
    get btnMdExportPubSvg() { return btnMdExportPubSvg; },
    get btnMdExportRmsf() { return btnMdExportRmsf; },
    get btnMdExportSid() { return btnMdExportSid; },
    get btnMdExportTs() { return btnMdExportTs; },
    get btnMdOpen() { return btnMdOpen; },
    get btnMdOpenAnalyze() { return btnMdOpenAnalyze; },
    get btnMdPickTopo() { return btnMdPickTopo; },
    get btnMdPickTraj() { return btnMdPickTraj; },
    get btnMdPlay() { return btnMdPlay; },
    get btnMdPrev() { return btnMdPrev; },
    get btnMdPubStudio() { return btnMdPubStudio; },
    get btnMdRmsf3d() { return btnMdRmsf3d; },
    get btnMdSendEnsemble() { return btnMdSendEnsemble; },
    get btnMdSendStudio() { return btnMdSendStudio; },
    get btnMeasureAdd() { return btnMeasureAdd; },
    get btnMeasureAngle() { return btnMeasureAngle; },
    get btnMeasureClear() { return btnMeasureClear; },
    get btnMeasureDihedral() { return btnMeasureDihedral; },
    get btnMeasureDist() { return btnMeasureDist; },
    get btnMeasureExportCsv() { return btnMeasureExportCsv; },
    get btnMeasureOff() { return btnMeasureOff; },
    get btnMultiAddReceptors() { return btnMultiAddReceptors; },
    get btnMultiClearReceptors() { return btnMultiClearReceptors; },
    get btnMultiLigModeCustom() { return btnMultiLigModeCustom; },
    get btnMultiLigModeShared() { return btnMultiLigModeShared; },
    get btnMultiLigPickerClose() { return btnMultiLigPickerClose; },
    get btnMultiLigSelectAll() { return btnMultiLigSelectAll; },
    get btnMultiLigSelectNone() { return btnMultiLigSelectNone; },
    get btnMultiOpenBundleDir() { return btnMultiOpenBundleDir; },
    get btnMultiOpenWizard() { return btnMultiOpenWizard; },
    get btnMultiPubTable() { return btnMultiPubTable; },
    get btnOpenBatchWizard() { return btnOpenBatchWizard; },
    get btnOpenBlenderStudio() { return btnOpenBlenderStudio; },
    get btnOpenBrowserStudio() { return btnOpenBrowserStudio; },
    get btnRefreshEngineRegistry() { return btnRefreshEngineRegistry; },
    get btnRlabelClearPinned() { return btnRlabelClearPinned; },
    get btnRlabelPinSelected() { return btnRlabelPinSelected; },
    get btnRunBatch() { return btnRunBatch; },
    get btnRunDocking() { return btnRunDocking; },
    get btnRunMultiBatch() { return btnRunMultiBatch; },
    get btnSendToStudio() { return btnSendToStudio; },
    get btnSeqPocketOnly() { return btnSeqPocketOnly; },
    get btnSeqToggle() { return btnSeqToggle; },
    get btnStudioFullView() { return btnStudioFullView; },
    get btnStudioPocketView() { return btnStudioPocketView; },
    get btnStudioResetLabelOffsets() { return btnStudioResetLabelOffsets; },
    get btnStudioRestoreCam() { return btnStudioRestoreCam; },
    get btnStudioRevealDismiss() { return btnStudioRevealDismiss; },
    get btnStudioRevealExposeLigand() { return btnStudioRevealExposeLigand; },
    get btnStudioRevealPocket() { return btnStudioRevealPocket; },
    get btnSuperposeClear() { return btnSuperposeClear; },
    get btnSuperposeExportPdb() { return btnSuperposeExportPdb; },
    get btnSuperposeRun() { return btnSuperposeRun; },
    get btnSuperposeUploadMobile() { return btnSuperposeUploadMobile; },
    get btnSyncFromMolstar() { return btnSyncFromMolstar; },
    get btnToggleCrystalOverlay() { return btnToggleCrystalOverlay; },
    get btnUploadLigands() { return btnUploadLigands; },
    get btnUploadReceptor() { return btnUploadReceptor; },
    get btnWelcomeAddLigands() { return btnWelcomeAddLigands; },
    get btnWelcomeOpenProject() { return btnWelcomeOpenProject; },
    get btnWelcomeOpenReceptor() { return btnWelcomeOpenReceptor; },
    get bugReportModal() { return bugReportModal; }, set bugReportModal(v) { bugReportModal = v; },
    get buildAppliedParamsFromReport() { return buildAppliedParamsFromReport; },
    get buildBatchTriageCsv() { return buildBatchTriageCsv; },
    get buildBatchTriageKey() { return buildBatchTriageKey; },
    get buildCuratedTriageShowcaseStudy() { return buildCuratedTriageShowcaseStudy; },
    get buildDiagram2dSvg() { return buildDiagram2dSvg; },
    get buildMdChartSvgString() { return buildMdChartSvgString; },
    get buildMdPublicationFigureSvg() { return buildMdPublicationFigureSvg; },
    get buildMdPublicationReportHtml() { return buildMdPublicationReportHtml; },
    get buildPoseTriageKey() { return buildPoseTriageKey; },
    get campaignWizard() { return campaignWizard; }, set campaignWizard(v) { campaignWizard = v; },
    get canvas() { return canvas; },
    get cardDockBatch() { return cardDockBatch; },
    get cardDockEngine() { return cardDockEngine; },
    get cardDockEngineHome() { return cardDockEngineHome; },
    get cartoonQualitySelect() { return cartoonQualitySelect; },
    get cartoonSmoothInput() { return cartoonSmoothInput; },
    get cartoonSmoothVal() { return cartoonSmoothVal; },
    get chkBatchResumeCheckpoint() { return chkBatchResumeCheckpoint; },
    get collectMdAnalyzeValidationErrors() { return collectMdAnalyzeValidationErrors; },
    get commitLabComponentEdit() { return commitLabComponentEdit; },
    get compMatCardBody() { return compMatCardBody; },
    get compMatCardTitle() { return compMatCardTitle; },
    get compMatLabExpandedInArtistic() { return compMatLabExpandedInArtistic; }, set compMatLabExpandedInArtistic(v) { compMatLabExpandedInArtistic = v; },
    get compTuneApplyColor() { return compTuneApplyColor; },
    get compTuneCartoonGeom() { return compTuneCartoonGeom; },
    get compTuneColormode() { return compTuneColormode; },
    get compTuneCrystalGeom() { return compTuneCrystalGeom; },
    get compTuneDispersion() { return compTuneDispersion; },
    get compTuneDispersionVal() { return compTuneDispersionVal; },
    get compTuneFresnel() { return compTuneFresnel; },
    get compTuneFresnelVal() { return compTuneFresnelVal; },
    get compTuneGlassOptics() { return compTuneGlassOptics; },
    get compTuneIor() { return compTuneIor; },
    get compTuneIorField() { return compTuneIorField; },
    get compTuneIorVal() { return compTuneIorVal; },
    get compTuneLigandGeom() { return compTuneLigandGeom; },
    get compTuneMetalness() { return compTuneMetalness; },
    get compTuneMetalnessField() { return compTuneMetalnessField; },
    get compTuneMetalnessVal() { return compTuneMetalnessVal; },
    get compTuneOpacity() { return compTuneOpacity; },
    get compTuneOpacityVal() { return compTuneOpacityVal; },
    get compTunePanelEl() { return compTunePanelEl; },
    get compTuneRoughness() { return compTuneRoughness; },
    get compTuneRoughnessVal() { return compTuneRoughnessVal; },
    get compTuneScale() { return compTuneScale; },
    get compTuneScaleField() { return compTuneScaleField; },
    get compTuneScaleVal() { return compTuneScaleVal; },
    get compTuneSubpresetChips() { return compTuneSubpresetChips; },
    get compTuneSubpresetSelect() { return compTuneSubpresetSelect; },
    get compTuneSubpresetTitle() { return compTuneSubpresetTitle; },
    get compTuneSubpresetsBox() { return compTuneSubpresetsBox; },
    get compTuneSurfaceGeom() { return compTuneSurfaceGeom; },
    get compTuneThickness() { return compTuneThickness; },
    get compTuneThicknessVal() { return compTuneThicknessVal; },
    get compTuneTitle() { return compTuneTitle; },
    get compTuneTransmission() { return compTuneTransmission; },
    get compTuneTransmissionVal() { return compTuneTransmissionVal; },
    get complexInventoryState() { return complexInventoryState; }, set complexInventoryState(v) { complexInventoryState = v; },
    get complexSelect() { return complexSelect; },
    get complexes() { return complexes; }, set complexes(v) { complexes = v; },
    get composePubFigure() { return composePubFigure; },
    get computeBenchmarkScopeState() { return computeBenchmarkScopeState; },
    get computeMdParamSignature() { return computeMdParamSignature; },
    get copilotPanel() { return copilotPanel; },
    get createCampaignWizardController() { return createCampaignWizardController; },
    get createDefaultLightRig() { return createDefaultLightRig; },
    get createDefaultResidueOverrides() { return createDefaultResidueOverrides; },
    get createDefaultViewOptics() { return createDefaultViewOptics; },
    get createDensityStudioController() { return createDensityStudioController; },
    get createHydrositeController() { return createHydrositeController; },
    get createMedchemLabController() { return createMedchemLabController; },
    get createMutationLabController() { return createMutationLabController; },
    get createOnlineHubController() { return createOnlineHubController; },
    get createPharmacophoreController() { return createPharmacophoreController; },
    get createPocketHunterController() { return createPocketHunterController; },
    get createResidueSelectionController() { return createResidueSelectionController; },
    get createTrustShieldController() { return createTrustShieldController; },
    get createViewOpticsPanelController() { return createViewOpticsPanelController; },
    get crystalOverlayVisible() { return crystalOverlayVisible; }, set crystalOverlayVisible(v) { crystalOverlayVisible = v; },
    get currentBatchReport() { return currentBatchReport; }, set currentBatchReport(v) { currentBatchReport = v; },
    get currentInspectorWidth() { return currentInspectorWidth; }, set currentInspectorWidth(v) { currentInspectorWidth = v; },
    get currentMultiProteinReport() { return currentMultiProteinReport; }, set currentMultiProteinReport(v) { currentMultiProteinReport = v; },
    get currentPoses() { return currentPoses; }, set currentPoses(v) { currentPoses = v; },
    get defaultMobileComplex() { return defaultMobileComplex; },
    get densityStudioCtrl() { return densityStudioCtrl; }, set densityStudioCtrl(v) { densityStudioCtrl = v; },
    get deserializeTriageFromProject() { return deserializeTriageFromProject; },
    get desktopOnly() { return desktopOnly; },
    get detectedBlenderPath() { return detectedBlenderPath; }, set detectedBlenderPath(v) { detectedBlenderPath = v; },
    get diagActualJsonInput() { return diagActualJsonInput; },
    get diagExpectedJsonInput() { return diagExpectedJsonInput; },
    get diagPosesSdfInput() { return diagPosesSdfInput; },
    get diagPosesSdfPayload() { return diagPosesSdfPayload; }, set diagPosesSdfPayload(v) { diagPosesSdfPayload = v; },
    get diagRecPdbqtInput() { return diagRecPdbqtInput; },
    get diagRecPdbqtPayload() { return diagRecPdbqtPayload; }, set diagRecPdbqtPayload(v) { diagRecPdbqtPayload = v; },
    get diagScoreTolInput() { return diagScoreTolInput; },
    get diagram2dDistanceMode() { return diagram2dDistanceMode; }, set diagram2dDistanceMode(v) { diagram2dDistanceMode = v; },
    get diagram2dDock() { return diagram2dDock; },
    get diagram2dDockHeight() { return diagram2dDockHeight; }, set diagram2dDockHeight(v) { diagram2dDockHeight = v; },
    get diagram2dExpanded() { return diagram2dExpanded; }, set diagram2dExpanded(v) { diagram2dExpanded = v; },
    get diagram2dFilter() { return diagram2dFilter; }, set diagram2dFilter(v) { diagram2dFilter = v; },
    get diagram2dPinnedContacts() { return diagram2dPinnedContacts; },
    get diagram2dPrint85mm() { return diagram2dPrint85mm; }, set diagram2dPrint85mm(v) { diagram2dPrint85mm = v; },
    get diagram2dReport() { return diagram2dReport; }, set diagram2dReport(v) { diagram2dReport = v; },
    get diagram2dSelectedContactId() { return diagram2dSelectedContactId; }, set diagram2dSelectedContactId(v) { diagram2dSelectedContactId = v; },
    get diagram2dShowBackbone() { return diagram2dShowBackbone; }, set diagram2dShowBackbone(v) { diagram2dShowBackbone = v; },
    get diagram2dShowPocketLinks() { return diagram2dShowPocketLinks; }, set diagram2dShowPocketLinks(v) { diagram2dShowPocketLinks = v; },
    get diagram2dShowSolventHalo() { return diagram2dShowSolventHalo; }, set diagram2dShowSolventHalo(v) { diagram2dShowSolventHalo = v; },
    get diagram2dThemeId() { return diagram2dThemeId; }, set diagram2dThemeId(v) { diagram2dThemeId = v; },
    get diagramSvgToBytes() { return diagramSvgToBytes; },
    get dismissedMultiTargetIds() { return dismissedMultiTargetIds; },
    get disposeWorkbench() { return disposeWorkbench; },
    get dockActiveGenerators() { return dockActiveGenerators; },
    get dockAdgpuControls() { return dockAdgpuControls; },
    get dockAdgpuDevnumSelect() { return dockAdgpuDevnumSelect; },
    get dockAdgpuNrunInput() { return dockAdgpuNrunInput; },
    get dockAdvancedDetails() { return dockAdvancedDetails; },
    get dockAffinityDetails() { return dockAffinityDetails; },
    get dockAllPosesChk() { return dockAllPosesChk; },
    get dockArtifactsBar() { return dockArtifactsBar; },
    get dockAutogridBinInput() { return dockAutogridBinInput; },
    get dockBatchEngineSummary() { return dockBatchEngineSummary; },
    get dockBatchJobsField() { return dockBatchJobsField; },
    get dockBatchTuningWrap() { return dockBatchTuningWrap; },
    get dockBusyRunLabel() { return dockBusyRunLabel; },
    get dockCalibrationPathInput() { return dockCalibrationPathInput; },
    get dockCalibrationWrap() { return dockCalibrationWrap; },
    get dockCapInfo() { return dockCapInfo; },
    get dockCnnDeviceField() { return dockCnnDeviceField; },
    get dockCnnModelDirInput() { return dockCnnModelDirInput; },
    get dockCompSectionLabel() { return dockCompSectionLabel; },
    get dockCpuBudgetField() { return dockCpuBudgetField; },
    get dockCrystalColor() { return dockCrystalColor; },
    get dockCudaDevicesInput() { return dockCudaDevicesInput; },
    get dockCurrentPercent() { return dockCurrentPercent; }, set dockCurrentPercent(v) { dockCurrentPercent = v; },
    get dockDeviceSelect() { return dockDeviceSelect; },
    get dockDiscoveredBinSelect() { return dockDiscoveredBinSelect; },
    get dockElapsedTimer() { return dockElapsedTimer; }, set dockElapsedTimer(v) { dockElapsedTimer = v; },
    get dockEngineInstallerSlot() { return dockEngineInstallerSlot; },
    get dockEngineTitle() { return dockEngineTitle; },
    get dockExhaustivenessInput() { return dockExhaustivenessInput; },
    get dockExportAllPoses() { return dockExportAllPoses; }, set dockExportAllPoses(v) { dockExportAllPoses = v; },
    get dockFallbackBanner() { return dockFallbackBanner; },
    get dockGninaPdbqtHint() { return dockGninaPdbqtHint; },
    get dockIdleRunLabel() { return dockIdleRunLabel; },
    get dockInitialStageLabel() { return dockInitialStageLabel; },
    get dockInputsTitle() { return dockInputsTitle; },
    get dockKiteBinInput() { return dockKiteBinInput; },
    get dockKiteBinSection() { return dockKiteBinSection; },
    get dockLigandSelect() { return dockLigandSelect; },
    get dockLigandStyleSelect() { return dockLigandStyleSelect; },
    get dockManagedEnginesSlot() { return dockManagedEnginesSlot; },
    get dockMmff94DataInput() { return dockMmff94DataInput; },
    get dockModeBatchPill() { return dockModeBatchPill; },
    get dockModePresetSection() { return dockModePresetSection; },
    get dockModesInput() { return dockModesInput; },
    get dockNextStepBar() { return dockNextStepBar; },
    get dockOrtDylibInput() { return dockOrtDylibInput; },
    get dockPassCnnPdbChk() { return dockPassCnnPdbChk; },
    get dockPipeline() { return dockPipeline; }, set dockPipeline(v) { dockPipeline = v; },
    get dockPipelineSelect() { return dockPipelineSelect; },
    get dockPocketFormatSelect() { return dockPocketFormatSelect; },
    get dockPoolCounts() { return dockPoolCounts; },
    get dockPoseBreakdown() { return dockPoseBreakdown; },
    get dockPoseColor() { return dockPoseColor; },
    get dockProfile() { return dockProfile; }, set dockProfile(v) { dockProfile = v; },
    get dockProgressElapsed() { return dockProgressElapsed; },
    get dockProgressFill() { return dockProgressFill; },
    get dockProgressNote() { return dockProgressNote; },
    get dockProgressPanel() { return dockProgressPanel; },
    get dockProgressPct() { return dockProgressPct; },
    get dockProgressStage() { return dockProgressStage; },
    get dockProgressSteps() { return dockProgressSteps; },
    get dockProgressStepsList() { return dockProgressStepsList; }, set dockProgressStepsList(v) { dockProgressStepsList = v; },
    get dockQuickLigandInput() { return dockQuickLigandInput; },
    get dockQuickLigandPresetBtns() { return dockQuickLigandPresetBtns; },
    get dockQuickLigandStatus() { return dockQuickLigandStatus; },
    get dockRedockBar() { return dockRedockBar; },
    get dockRedockCrystalLabel() { return dockRedockCrystalLabel; },
    get dockRedockPoseLabel() { return dockRedockPoseLabel; },
    get dockRedockRmsdBadge() { return dockRedockRmsdBadge; },
    get dockRegistryRefreshStatus() { return dockRegistryRefreshStatus; },
    get dockResourcesSelect() { return dockResourcesSelect; },
    get dockRmsdTh() { return dockRmsdTh; },
    get dockRunMeta() { return dockRunMeta; },
    get dockSearch() { return dockSearch; }, set dockSearch(v) { dockSearch = v; },
    get dockSeedHint() { return dockSeedHint; },
    get dockSeedInput() { return dockSeedInput; },
    get dockSeedLabel() { return dockSeedLabel; },
    get dockSingleLigandRow() { return dockSingleLigandRow; },
    get dockSingleRunWrap() { return dockSingleRunWrap; },
    get dockStartWallMs() { return dockStartWallMs; }, set dockStartWallMs(v) { dockStartWallMs = v; },
    get dockStereoConfirmBox() { return dockStereoConfirmBox; },
    get dockTableModal() { return dockTableModal; },
    get dockTargetLigandId() { return dockTargetLigandId; }, set dockTargetLigandId(v) { dockTargetLigandId = v; },
    get dockThreadsSelect() { return dockThreadsSelect; },
    get dockTimeoutInput() { return dockTimeoutInput; },
    get dockUseCalibrationChk() { return dockUseCalibrationChk; },
    get dockUserTouchedPipeline() { return dockUserTouchedPipeline; }, set dockUserTouchedPipeline(v) { dockUserTouchedPipeline = v; },
    get dockVinaBinInput() { return dockVinaBinInput; },
    get dockVinaControls() { return dockVinaControls; },
    get dockVinaScoringSelect() { return dockVinaScoringSelect; },
    get dockWorkflowMode() { return dockWorkflowMode; }, set dockWorkflowMode(v) { dockWorkflowMode = v; },
    get dockingBusy() { return dockingBusy; }, set dockingBusy(v) { dockingBusy = v; },
    get downloadDiagramPng() { return downloadDiagramPng; },
    get downloadDiagramSvg() { return downloadDiagramSvg; },
    get dropzoneFiles() { return dropzoneFiles; },
    get emitResidueLabelChange() { return emitResidueLabelChange; },
    get emitSceneAppearanceChange() { return emitSceneAppearanceChange; },
    get engineCatalog() { return engineCatalog; }, set engineCatalog(v) { engineCatalog = v; },
    get engineInstallProgress() { return engineInstallProgress; },
    get engineInstallerAttentionTimer() { return engineInstallerAttentionTimer; }, set engineInstallerAttentionTimer(v) { engineInstallerAttentionTimer = v; },
    get engineRegistryRefreshing() { return engineRegistryRefreshing; }, set engineRegistryRefreshing(v) { engineRegistryRefreshing = v; },
    get enginesToSearchConfig() { return enginesToSearchConfig; },
    get ensureMdDockHeightForTab() { return ensureMdDockHeightForTab; },
    get errorBanner() { return errorBanner; },
    get escapeHtml() { return escapeHtml; },
    get execProtocol() { return execProtocol; }, set execProtocol(v) { execProtocol = v; },
    get execTimeoutSecs() { return execTimeoutSecs; }, set execTimeoutSecs(v) { execTimeoutSecs = v; },
    get extractRepresentationsFromAppearance() { return extractRepresentationsFromAppearance; },
    get extractStructuredErrorCode() { return extractStructuredErrorCode; },
    get filterRowsByTriage() { return filterRowsByTriage; },
    get findCatalogEntryById() { return findCatalogEntryById; },
    get focusInlineEngineInstallerCard() { return focusInlineEngineInstallerCard; },
    get formatBatchRowErrorDetail() { return formatBatchRowErrorDetail; },
    get formatBytesMiB() { return formatBytesMiB; },
    get formatPoseScoreSummary() { return formatPoseScoreSummary; },
    get formatSourceEngineBadge() { return formatSourceEngineBadge; },
    get formatTriageLabel() { return formatTriageLabel; },
    get gbControls() { return gbControls; },
    get getActiveBatchComplexId() { return getActiveBatchComplexId; },
    get getActiveCandidatePoses() { return getActiveCandidatePoses; }, set getActiveCandidatePoses(v) { getActiveCandidatePoses = v; },
    get getActiveComplexId() { return getActiveComplexId; }, set getActiveComplexId(v) { getActiveComplexId = v; },
    get getActiveMdSessionId() { return getActiveMdSessionId; }, set getActiveMdSessionId(v) { getActiveMdSessionId = v; },
    get getEffectiveBinPath() { return getEffectiveBinPath; },
    get getEngineModelSetupNeeds() { return getEngineModelSetupNeeds; },
    get getEngineStatusDotClass() { return getEngineStatusDotClass; },
    get getExtraEntityMeta() { return getExtraEntityMeta; }, set getExtraEntityMeta(v) { getExtraEntityMeta = v; },
    get getMaterialSubPresets() { return getMaterialSubPresets; },
    get getMultiProteinTargetsSelection() { return getMultiProteinTargetsSelection; },
    get getNativeScoreUnitMeta() { return getNativeScoreUnitMeta; },
    get getPrimaryDockButtonMeta() { return getPrimaryDockButtonMeta; },
    get getSampleStudyById() { return getSampleStudyById; },
    get getSelectedLibraryIds() { return getSelectedLibraryIds; },
    get getTriageEntry() { return getTriageEntry; },
    get getVisibleMultiTargets() { return getVisibleMultiTargets; },
    get glbBtn() { return glbBtn; },
    get gridBoxState() { return gridBoxState; }, set gridBoxState(v) { gridBoxState = v; },
    get gridboxCoordsDetails() { return gridboxCoordsDetails; },
    get gridboxSummaryLine() { return gridboxSummaryLine; },
    get handleDroppedOrSelectedFiles() { return handleDroppedOrSelectedFiles; },
    get handleInstallEngine() { return handleInstallEngine; },
    get handleLinkKiteModels() { return handleLinkKiteModels; },
    get handlePrepareKiteMmff94() { return handlePrepareKiteMmff94; },
    get handleQuickSelectAction() { return handleQuickSelectAction; },
    get hideHud() { return hideHud; }, set hideHud(v) { hideHud = v; },
    get hideViewerContextMenu() { return hideViewerContextMenu; },
    get hitTriageMap() { return hitTriageMap; }, set hitTriageMap(v) { hitTriageMap = v; },
    get hoveredSeqKey() { return hoveredSeqKey; }, set hoveredSeqKey(v) { hoveredSeqKey = v; },
    get hydrositeCtrl() { return hydrositeCtrl; }, set hydrositeCtrl(v) { hydrositeCtrl = v; },
    get inferMissingEngineIdFromError() { return inferMissingEngineIdFromError; },
    get initialComplex() { return initialComplex; }, set initialComplex(v) { initialComplex = v; },
    get initialPreset() { return initialPreset; }, set initialPreset(v) { initialPreset = v; },
    get initialWelcomeScene() { return initialWelcomeScene; },
    get injectFigurePngDpi() { return injectFigurePngDpi; },
    get inputLigandFiles() { return inputLigandFiles; },
    get inputMdTopoFile() { return inputMdTopoFile; },
    get inputMdTrajFile() { return inputMdTrajFile; },
    get inputReceptorFile() { return inputReceptorFile; },
    get inspectorEl() { return inspectorEl; },
    get inspectorResizeRaf() { return inspectorResizeRaf; }, set inspectorResizeRaf(v) { inspectorResizeRaf = v; },
    get inspectorResizer() { return inspectorResizer; },
    get interactionFilter() { return interactionFilter; }, set interactionFilter(v) { interactionFilter = v; },
    get interceptUninstalledSelectedEngine() { return interceptUninstalledSelectedEngine; },
    get isBatchRowPoseAvailable() { return isBatchRowPoseAvailable; },
    get isBrowserWeb() { return isBrowserWeb; },
    get isEngineReadyState() { return isEngineReadyState; },
    get isPresetScientificallyNeutral() { return isPresetScientificallyNeutral; },
    get isRedockingActiveState() { return isRedockingActiveState; },
    get isVinaStylePipeline() { return isVinaStylePipeline; },
    get isWasmWeb() { return isWasmWeb; },
    get isWebEdition() { return isWebEdition; },
    get kiteMmffPreparing() { return kiteMmffPreparing; }, set kiteMmffPreparing(v) { kiteMmffPreparing = v; },
    get knownComplexTargetIds() { return knownComplexTargetIds; },
    get knownLigandIds() { return knownLigandIds; },
    get lastApexScoreRawJson() { return lastApexScoreRawJson; }, set lastApexScoreRawJson(v) { lastApexScoreRawJson = v; },
    get lastCampaignBundleDir() { return lastCampaignBundleDir; }, set lastCampaignBundleDir(v) { lastCampaignBundleDir = v; },
    get lastCapabilities() { return lastCapabilities; }, set lastCapabilities(v) { lastCapabilities = v; },
    get lastClickedSeqKey() { return lastClickedSeqKey; }, set lastClickedSeqKey(v) { lastClickedSeqKey = v; },
    get lastDockingResult() { return lastDockingResult; }, set lastDockingResult(v) { lastDockingResult = v; },
    get lastDoctorReport() { return lastDoctorReport; }, set lastDoctorReport(v) { lastDoctorReport = v; },
    get lastStudioEngineState() { return lastStudioEngineState; }, set lastStudioEngineState(v) { lastStudioEngineState = v; },
    get latestPrepProtocolVersion() { return latestPrepProtocolVersion; }, set latestPrepProtocolVersion(v) { latestPrepProtocolVersion = v; },
    get latestPrepUserOverrideCount() { return latestPrepUserOverrideCount; }, set latestPrepUserOverrideCount(v) { latestPrepUserOverrideCount = v; },
    get ligandLibBadge() { return ligandLibBadge; },
    get ligandLibTableWrap() { return ligandLibTableWrap; },
    get ligandLibraryItems() { return ligandLibraryItems; }, set ligandLibraryItems(v) { ligandLibraryItems = v; },
    get ligandSelectAll() { return ligandSelectAll; },
    get ligandSurfaceColormode() { return ligandSurfaceColormode; },
    get ligandSurfaceControls() { return ligandSurfaceControls; },
    get ligandSurfaceMode() { return ligandSurfaceMode; },
    get ligandSurfaceOpacity() { return ligandSurfaceOpacity; },
    get ligandSurfaceOpacityVal() { return ligandSurfaceOpacityVal; },
    get manualLightRigCtrl() { return manualLightRigCtrl; },
    get matchPresetForSearchConfig() { return matchPresetForSearchConfig; },
    get md2dOccupancyHost() { return md2dOccupancyHost; },
    get mdAdvancedPanel() { return mdAdvancedPanel; },
    get mdAlignSelect() { return mdAlignSelect; },
    get mdAnalyzeBadge() { return mdAnalyzeBadge; },
    get mdAnalyzeError() { return mdAnalyzeError; }, set mdAnalyzeError(v) { mdAnalyzeError = v; },
    get mdBusy() { return mdBusy; }, set mdBusy(v) { mdBusy = v; },
    get mdCaptionBanner() { return mdCaptionBanner; },
    get mdChartHost() { return mdChartHost; },
    get mdChartNote() { return mdChartNote; },
    get mdChartTab() { return mdChartTab; }, set mdChartTab(v) { mdChartTab = v; },
    get mdClusterCutoff() { return mdClusterCutoff; },
    get mdCompareHost() { return mdCompareHost; },
    get mdComputeSasa() { return mdComputeSasa; },
    get mdDockHeight() { return mdDockHeight; }, set mdDockHeight(v) { mdDockHeight = v; },
    get mdDockResizer() { return mdDockResizer; },
    get mdEndFrame() { return mdEndFrame; },
    get mdEnergyHost() { return mdEnergyHost; },
    get mdExternalOutdatedReason() { return mdExternalOutdatedReason; }, set mdExternalOutdatedReason(v) { mdExternalOutdatedReason = v; },
    get mdFelTemp() { return mdFelTemp; },
    get mdFieldErrors() { return mdFieldErrors; }, set mdFieldErrors(v) { mdFieldErrors = v; },
    get mdFrameState() { return mdFrameState; }, set mdFrameState(v) { mdFrameState = v; },
    get mdGeometryAnd2dPanel() { return mdGeometryAnd2dPanel; },
    get mdGeometryHost() { return mdGeometryHost; },
    get mdHbondCutoff() { return mdHbondCutoff; },
    get mdHbondsTbody() { return mdHbondsTbody; },
    get mdKeepPocketWaters() { return mdKeepPocketWaters; },
    get mdLigandResInput() { return mdLigandResInput; },
    get mdMetalCutoff() { return mdMetalCutoff; },
    get mdMetalsList() { return mdMetalsList; },
    get mdMoviePanel() { return mdMoviePanel; },
    get mdParamDefaultTitles() { return mdParamDefaultTitles; },
    get mdParamFeedback() { return mdParamFeedback; },
    get mdParamFieldEls() { return mdParamFieldEls; },
    get mdPickedTopoUpload() { return mdPickedTopoUpload; }, set mdPickedTopoUpload(v) { mdPickedTopoUpload = v; },
    get mdPickedTrajUpload() { return mdPickedTrajUpload; }, set mdPickedTrajUpload(v) { mdPickedTrajUpload = v; },
    get mdPlaying() { return mdPlaying; }, set mdPlaying(v) { mdPlaying = v; },
    get mdPubStudioModal() { return mdPubStudioModal; },
    get mdRefFrame() { return mdRefFrame; },
    get mdReportAppliedParams() { return mdReportAppliedParams; }, set mdReportAppliedParams(v) { mdReportAppliedParams = v; },
    get mdReportAppliedSig() { return mdReportAppliedSig; }, set mdReportAppliedSig(v) { mdReportAppliedSig = v; },
    get mdReportStale() { return mdReportStale; }, set mdReportStale(v) { mdReportStale = v; },
    get mdReportState() { return mdReportState; }, set mdReportState(v) { mdReportState = v; },
    get mdRmsfCbMax() { return mdRmsfCbMax; },
    get mdRmsfCbMin() { return mdRmsfCbMin; },
    get mdRmsfColorbar() { return mdRmsfColorbar; },
    get mdRmsfHeatmapActive() { return mdRmsfHeatmapActive; }, set mdRmsfHeatmapActive(v) { mdRmsfHeatmapActive = v; },
    get mdSasaSamples() { return mdSasaSamples; },
    get mdSelectedResKey() { return mdSelectedResKey; }, set mdSelectedResKey(v) { mdSelectedResKey = v; },
    get mdSessionBadge() { return mdSessionBadge; },
    get mdSessionMeta() { return mdSessionMeta; },
    get mdSessionState() { return mdSessionState; }, set mdSessionState(v) { mdSessionState = v; },
    get mdStartFrame() { return mdStartFrame; },
    get mdStoryboardHost() { return mdStoryboardHost; },
    get mdStoryboardPanel() { return mdStoryboardPanel; },
    get mdStride() { return mdStride; },
    get mdStripSolvent() { return mdStripSolvent; },
    get mdTopoPathInput() { return mdTopoPathInput; },
    get mdTrajPathInput() { return mdTrajPathInput; },
    get mdUnwrapPbc() { return mdUnwrapPbc; },
    get mdWorkbenchDock() { return mdWorkbenchDock; },
    get measureAtomA() { return measureAtomA; },
    get measureAtomB() { return measureAtomB; },
    get measureAtomC() { return measureAtomC; },
    get measureAtomD() { return measureAtomD; },
    get measureManualRow() { return measureManualRow; },
    get measurePendingBanner() { return measurePendingBanner; },
    get measurementMode() { return measurementMode; }, set measurementMode(v) { measurementMode = v; },
    get measurementsCountBadge() { return measurementsCountBadge; },
    get measurementsList() { return measurementsList; }, set measurementsList(v) { measurementsList = v; },
    get medchemLabCtrl() { return medchemLabCtrl; }, set medchemLabCtrl(v) { medchemLabCtrl = v; },
    get mergeRepresentationsIntoAppearance() { return mergeRepresentationsIntoAppearance; },
    get methodsWriterModal() { return methodsWriterModal; },
    get molstarHost() { return molstarHost; },
    get molstarLegendEl() { return molstarLegendEl; },
    get molstarSideViewHud() { return molstarSideViewHud; },
    get mount() { return mount; }, set mount(v) { mount = v; },
    get multiBatchBusy() { return multiBatchBusy; }, set multiBatchBusy(v) { multiBatchBusy = v; },
    get multiBundleStatusBar() { return multiBundleStatusBar; },
    get multiBundleStatusText() { return multiBundleStatusText; },
    get multiLigPickerBadge() { return multiLigPickerBadge; },
    get multiLigPickerList() { return multiLigPickerList; },
    get multiLigPickerSearch() { return multiLigPickerSearch; },
    get multiLigPickerTitle() { return multiLigPickerTitle; },
    get multiLigandPickerFilter() { return multiLigandPickerFilter; }, set multiLigandPickerFilter(v) { multiLigandPickerFilter = v; },
    get multiMatrixTbody() { return multiMatrixTbody; },
    get multiMatrixThead() { return multiMatrixThead; },
    get multiPoolTargetIds() { return multiPoolTargetIds; },
    get multiProgressFill() { return multiProgressFill; },
    get multiSelectMode() { return multiSelectMode; }, set multiSelectMode(v) { multiSelectMode = v; },
    get multiSelectedTargetIds() { return multiSelectedTargetIds; },
    get multiStatusText() { return multiStatusText; },
    get multiTargetBoxModes() { return multiTargetBoxModes; },
    get multiTargetBoxSummaryMap() { return multiTargetBoxSummaryMap; }, set multiTargetBoxSummaryMap(v) { multiTargetBoxSummaryMap = v; },
    get multiTargetCountBadge() { return multiTargetCountBadge; },
    get multiTargetLigandOverrides() { return multiTargetLigandOverrides; },
    get multiTargetLigandPicker() { return multiTargetLigandPicker; },
    get multiTargetSelectAll() { return multiTargetSelectAll; },
    get multiTargetsTbody() { return multiTargetsTbody; },
    get mutationLabCtrl() { return mutationLabCtrl; }, set mutationLabCtrl(v) { mutationLabCtrl = v; },
    get nativeDesktopOnly() { return nativeDesktopOnly; },
    get normalizeArtisticProfile() { return normalizeArtisticProfile; },
    get normalizeInteractionKind() { return normalizeInteractionKind; },
    get normalizeResidueKey() { return normalizeResidueKey; },
    get normalizeResidueLabelConfig() { return normalizeResidueLabelConfig; },
    get normalizeResidueOverrides() { return normalizeResidueOverrides; },
    get normalizeSceneAppearance() { return normalizeSceneAppearance; },
    get normalizeTriageMap() { return normalizeTriageMap; },
    get normalizeViewOptics() { return normalizeViewOptics; },
    get notifyDockingSettingsChanged() { return notifyDockingSettingsChanged; },
    get onAddManualMeasurement() { return onAddManualMeasurement; }, set onAddManualMeasurement(v) { onAddManualMeasurement = v; },
    get onAnalyzeHydrosite() { return onAnalyzeHydrosite; }, set onAnalyzeHydrosite(v) { onAnalyzeHydrosite = v; },
    get onAnalyzeMedchem() { return onAnalyzeMedchem; }, set onAnalyzeMedchem(v) { onAnalyzeMedchem = v; },
    get onAnalyzePoseStrain() { return onAnalyzePoseStrain; }, set onAnalyzePoseStrain(v) { onAnalyzePoseStrain = v; },
    get onAnalyzeProtonationSensitivity() { return onAnalyzeProtonationSensitivity; }, set onAnalyzeProtonationSensitivity(v) { onAnalyzeProtonationSensitivity = v; },
    get onApexCalibrate() { return onApexCalibrate; }, set onApexCalibrate(v) { onApexCalibrate = v; },
    get onApexCite() { return onApexCite; }, set onApexCite(v) { onApexCite = v; },
    get onApexDoctor() { return onApexDoctor; }, set onApexDoctor(v) { onApexDoctor = v; },
    get onApexLicenses() { return onApexLicenses; }, set onApexLicenses(v) { onApexLicenses = v; },
    get onApexScore() { return onApexScore; }, set onApexScore(v) { onApexScore = v; },
    get onApexTypeRaw() { return onApexTypeRaw; }, set onApexTypeRaw(v) { onApexTypeRaw = v; },
    get onApexVerifyScores() { return onApexVerifyScores; }, set onApexVerifyScores(v) { onApexVerifyScores = v; },
    get onAutoGridBox() { return onAutoGridBox; }, set onAutoGridBox(v) { onAutoGridBox = v; },
    get onAutoPocketSlab() { return onAutoPocketSlab; }, set onAutoPocketSlab(v) { onAutoPocketSlab = v; },
    get onBinaryPathChange() { return onBinaryPathChange; }, set onBinaryPathChange(v) { onBinaryPathChange = v; },
    get onBlenderPathChange() { return onBlenderPathChange; }, set onBlenderPathChange(v) { onBlenderPathChange = v; },
    get onBlindGridBox() { return onBlindGridBox; }, set onBlindGridBox(v) { onBlindGridBox = v; },
    get onBrowseBlenderBin() { return onBrowseBlenderBin; }, set onBrowseBlenderBin(v) { onBrowseBlenderBin = v; },
    get onCancelBatchDocking() { return onCancelBatchDocking; }, set onCancelBatchDocking(v) { onCancelBatchDocking = v; },
    get onCancelDocking() { return onCancelDocking; }, set onCancelDocking(v) { onCancelDocking = v; },
    get onCancelEngineInstall() { return onCancelEngineInstall; }, set onCancelEngineInstall(v) { onCancelEngineInstall = v; },
    get onCancelMdMovie() { return onCancelMdMovie; }, set onCancelMdMovie(v) { onCancelMdMovie = v; },
    get onCancelMultiProteinBatch() { return onCancelMultiProteinBatch; }, set onCancelMultiProteinBatch(v) { onCancelMultiProteinBatch = v; },
    get onClearError() { return onClearError; }, set onClearError(v) { onClearError = v; },
    get onClearLigands() { return onClearLigands; }, set onClearLigands(v) { onClearLigands = v; },
    get onClearMeasurements() { return onClearMeasurements; }, set onClearMeasurements(v) { onClearMeasurements = v; },
    get onClearMutationOverlay() { return onClearMutationOverlay; }, set onClearMutationOverlay(v) { onClearMutationOverlay = v; },
    get onClearRgroup3d() { return onClearRgroup3d; }, set onClearRgroup3d(v) { onClearRgroup3d = v; },
    get onClearSuperpose() { return onClearSuperpose; }, set onClearSuperpose(v) { onClearSuperpose = v; },
    get onComplexChange() { return onComplexChange; }, set onComplexChange(v) { onComplexChange = v; },
    get onDetectBlender() { return onDetectBlender; }, set onDetectBlender(v) { onDetectBlender = v; },
    get onDiagram2dContactClick() { return onDiagram2dContactClick; }, set onDiagram2dContactClick(v) { onDiagram2dContactClick = v; },
    get onDiagram2dThemeChange() { return onDiagram2dThemeChange; }, set onDiagram2dThemeChange(v) { onDiagram2dThemeChange = v; },
    get onDiagram2dWaterClick() { return onDiagram2dWaterClick; }, set onDiagram2dWaterClick(v) { onDiagram2dWaterClick = v; },
    get onDiscoverPockets() { return onDiscoverPockets; }, set onDiscoverPockets(v) { onDiscoverPockets = v; },
    get onDoubleClickSequenceResidue() { return onDoubleClickSequenceResidue; }, set onDoubleClickSequenceResidue(v) { onDoubleClickSequenceResidue = v; },
    get onDownloadArtifact() { return onDownloadArtifact; }, set onDownloadArtifact(v) { onDownloadArtifact = v; },
    get onEditMultiProteinTargetBox() { return onEditMultiProteinTargetBox; }, set onEditMultiProteinTargetBox(v) { onEditMultiProteinTargetBox = v; },
    get onExportAlignedPdb() { return onExportAlignedPdb; }, set onExportAlignedPdb(v) { onExportAlignedPdb = v; },
    get onExportBatchAffinityCsv() { return onExportBatchAffinityCsv; }, set onExportBatchAffinityCsv(v) { onExportBatchAffinityCsv = v; },
    get onExportBatchCsv() { return onExportBatchCsv; }, set onExportBatchCsv(v) { onExportBatchCsv = v; },
    get onExportBatchXlsx() { return onExportBatchXlsx; }, set onExportBatchXlsx(v) { onExportBatchXlsx = v; },
    get onExportCampaignBundle() { return onExportCampaignBundle; }, set onExportCampaignBundle(v) { onExportCampaignBundle = v; },
    get onExportDiscoveryCsv() { return onExportDiscoveryCsv; }, set onExportDiscoveryCsv(v) { onExportDiscoveryCsv = v; },
    get onExportGlb() { return onExportGlb; }, set onExportGlb(v) { onExportGlb = v; },
    get onExportMultiProteinCsv() { return onExportMultiProteinCsv; }, set onExportMultiProteinCsv(v) { onExportMultiProteinCsv = v; },
    get onExportMultiProteinXlsx() { return onExportMultiProteinXlsx; }, set onExportMultiProteinXlsx(v) { onExportMultiProteinXlsx = v; },
    get onExportPng() { return onExportPng; }, set onExportPng(v) { onExportPng = v; },
    get onExportPocketFile() { return onExportPocketFile; }, set onExportPocketFile(v) { onExportPocketFile = v; },
    get onExtractPharmacophore() { return onExtractPharmacophore; }, set onExtractPharmacophore(v) { onExtractPharmacophore = v; },
    get onFetchOnlineLigand() { return onFetchOnlineLigand; }, set onFetchOnlineLigand(v) { onFetchOnlineLigand = v; },
    get onFetchOnlineStructure() { return onFetchOnlineStructure; }, set onFetchOnlineStructure(v) { onFetchOnlineStructure = v; },
    get onFocusDiscoveryCoords() { return onFocusDiscoveryCoords; }, set onFocusDiscoveryCoords(v) { onFocusDiscoveryCoords = v; },
    get onFocusInteraction() { return onFocusInteraction; }, set onFocusInteraction(v) { onFocusInteraction = v; },
    get onFocusLigand() { return onFocusLigand; }, set onFocusLigand(v) { onFocusLigand = v; },
    get onFocusMeasurement() { return onFocusMeasurement; }, set onFocusMeasurement(v) { onFocusMeasurement = v; },
    get onFocusPocket() { return onFocusPocket; }, set onFocusPocket(v) { onFocusPocket = v; },
    get onFocusResidues() { return onFocusResidues; }, set onFocusResidues(v) { onFocusResidues = v; },
    get onFocusSuperposePair() { return onFocusSuperposePair; }, set onFocusSuperposePair(v) { onFocusSuperposePair = v; },
    get onGenerate3dConformer() { return onGenerate3dConformer; }, set onGenerate3dConformer(v) { onGenerate3dConformer = v; },
    get onGetStudioPngCapabilities() { return onGetStudioPngCapabilities; }, set onGetStudioPngCapabilities(v) { onGetStudioPngCapabilities = v; },
    get onGridBoxChange() { return onGridBoxChange; }, set onGridBoxChange(v) { onGridBoxChange = v; },
    get onHoverSequenceResidue() { return onHoverSequenceResidue; }, set onHoverSequenceResidue(v) { onHoverSequenceResidue = v; },
    get onInspectCampaignCheckpoint() { return onInspectCampaignCheckpoint; }, set onInspectCampaignCheckpoint(v) { onInspectCampaignCheckpoint = v; },
    get onInstallDockingEngine() { return onInstallDockingEngine; }, set onInstallDockingEngine(v) { onInstallDockingEngine = v; },
    get onInvalidateDensity() { return onInvalidateDensity; }, set onInvalidateDensity(v) { onInvalidateDensity = v; },
    get onInvalidateHydrosite() { return onInvalidateHydrosite; }, set onInvalidateHydrosite(v) { onInvalidateHydrosite = v; },
    get onLayoutResize() { return onLayoutResize; }, set onLayoutResize(v) { onLayoutResize = v; },
    get onLevelStudioCamera() { return onLevelStudioCamera; }, set onLevelStudioCamera(v) { onLevelStudioCamera = v; },
    get onLoadDensityMap() { return onLoadDensityMap; }, set onLoadDensityMap(v) { onLoadDensityMap = v; },
    get onLoadRegisteredMutant() { return onLoadRegisteredMutant; }, set onLoadRegisteredMutant(v) { onLoadRegisteredMutant = v; },
    get onMdAnalyze() { return onMdAnalyze; }, set onMdAnalyze(v) { onMdAnalyze = v; },
    get onMdCloseSession() { return onMdCloseSession; }, set onMdCloseSession(v) { onMdCloseSession = v; },
    get onMdCompareRuns() { return onMdCompareRuns; }, set onMdCompareRuns(v) { onMdCompareRuns = v; },
    get onMdComputeGeometry() { return onMdComputeGeometry; }, set onMdComputeGeometry(v) { onMdComputeGeometry = v; },
    get onMdExportCsv() { return onMdExportCsv; }, set onMdExportCsv(v) { onMdExportCsv = v; },
    get onMdFocusResidue() { return onMdFocusResidue; }, set onMdFocusResidue(v) { onMdFocusResidue = v; },
    get onMdLoadThermodynamics() { return onMdLoadThermodynamics; }, set onMdLoadThermodynamics(v) { onMdLoadThermodynamics = v; },
    get onMdOpenSession() { return onMdOpenSession; }, set onMdOpenSession(v) { onMdOpenSession = v; },
    get onMdPickFile() { return onMdPickFile; }, set onMdPickFile(v) { onMdPickFile = v; },
    get onMdPlayToggle() { return onMdPlayToggle; }, set onMdPlayToggle(v) { onMdPlayToggle = v; },
    get onMdPlaybackSettingsChange() { return onMdPlaybackSettingsChange; }, set onMdPlaybackSettingsChange(v) { onMdPlaybackSettingsChange = v; },
    get onMdRequest2dOccupancy() { return onMdRequest2dOccupancy; }, set onMdRequest2dOccupancy(v) { onMdRequest2dOccupancy = v; },
    get onMdScoreBindingEnergy() { return onMdScoreBindingEnergy; }, set onMdScoreBindingEnergy(v) { onMdScoreBindingEnergy = v; },
    get onMdSeekFrame() { return onMdSeekFrame; }, set onMdSeekFrame(v) { onMdSeekFrame = v; },
    get onMdSendEnsembleToMatrix() { return onMdSendEnsembleToMatrix; }, set onMdSendEnsembleToMatrix(v) { onMdSendEnsembleToMatrix = v; },
    get onMdSnapshotToAnalyze() { return onMdSnapshotToAnalyze; }, set onMdSnapshotToAnalyze(v) { onMdSnapshotToAnalyze = v; },
    get onMdSnapshotToStudio() { return onMdSnapshotToStudio; }, set onMdSnapshotToStudio(v) { onMdSnapshotToStudio = v; },
    get onMdStoryboardApplyTemplate() { return onMdStoryboardApplyTemplate; }, set onMdStoryboardApplyTemplate(v) { onMdStoryboardApplyTemplate = v; },
    get onMdStoryboardCaptureShot() { return onMdStoryboardCaptureShot; }, set onMdStoryboardCaptureShot(v) { onMdStoryboardCaptureShot = v; },
    get onMdStoryboardClear() { return onMdStoryboardClear; }, set onMdStoryboardClear(v) { onMdStoryboardClear = v; },
    get onMdStoryboardDeleteShot() { return onMdStoryboardDeleteShot; }, set onMdStoryboardDeleteShot(v) { onMdStoryboardDeleteShot = v; },
    get onMdStoryboardDuplicateShot() { return onMdStoryboardDuplicateShot; }, set onMdStoryboardDuplicateShot(v) { onMdStoryboardDuplicateShot = v; },
    get onMdStoryboardLoadFile() { return onMdStoryboardLoadFile; }, set onMdStoryboardLoadFile(v) { onMdStoryboardLoadFile = v; },
    get onMdStoryboardMoveShot() { return onMdStoryboardMoveShot; }, set onMdStoryboardMoveShot(v) { onMdStoryboardMoveShot = v; },
    get onMdStoryboardRecaptureCamera() { return onMdStoryboardRecaptureCamera; }, set onMdStoryboardRecaptureCamera(v) { onMdStoryboardRecaptureCamera = v; },
    get onMdStoryboardSave() { return onMdStoryboardSave; }, set onMdStoryboardSave(v) { onMdStoryboardSave = v; },
    get onMdStoryboardSelectShot() { return onMdStoryboardSelectShot; }, set onMdStoryboardSelectShot(v) { onMdStoryboardSelectShot = v; },
    get onMdStoryboardTogglePreview() { return onMdStoryboardTogglePreview; }, set onMdStoryboardTogglePreview(v) { onMdStoryboardTogglePreview = v; },
    get onMdStoryboardUpdateShot() { return onMdStoryboardUpdateShot; }, set onMdStoryboardUpdateShot(v) { onMdStoryboardUpdateShot = v; },
    get onMdToggleRmsfHeatmap() { return onMdToggleRmsfHeatmap; }, set onMdToggleRmsfHeatmap(v) { onMdToggleRmsfHeatmap = v; },
    get onMdTrackCrypticPockets() { return onMdTrackCrypticPockets; }, set onMdTrackCrypticPockets(v) { onMdTrackCrypticPockets = v; },
    get onMdUploadSession() { return onMdUploadSession; }, set onMdUploadSession(v) { onMdUploadSession = v; },
    get onMeasureInteractionContact() { return onMeasureInteractionContact; }, set onMeasureInteractionContact(v) { onMeasureInteractionContact = v; },
    get onMeasurementModeChange() { return onMeasurementModeChange; }, set onMeasurementModeChange(v) { onMeasurementModeChange = v; },
    get onMutateResidue() { return onMutateResidue; }, set onMutateResidue(v) { onMutateResidue = v; },
    get onMutateRgroup() { return onMutateRgroup; }, set onMutateRgroup(v) { onMutateRgroup = v; },
    get onOpenBlenderStudio() { return onOpenBlenderStudio; }, set onOpenBlenderStudio(v) { onOpenBlenderStudio = v; },
    get onOpenExternalUrl() { return onOpenExternalUrl; }, set onOpenExternalUrl(v) { onOpenExternalUrl = v; },
    get onOpenOutputFolder() { return onOpenOutputFolder; }, set onOpenOutputFolder(v) { onOpenOutputFolder = v; },
    get onOpenProject() { return onOpenProject; }, set onOpenProject(v) { onOpenProject = v; },
    get onOpenStudioInBrowser() { return onOpenStudioInBrowser; }, set onOpenStudioInBrowser(v) { onOpenStudioInBrowser = v; },
    get onPickBinaryFile() { return onPickBinaryFile; }, set onPickBinaryFile(v) { onPickBinaryFile = v; },
    get onPickCampaignOutputDir() { return onPickCampaignOutputDir; }, set onPickCampaignOutputDir(v) { onPickCampaignOutputDir = v; },
    get onPrepConfigChange() { return onPrepConfigChange; }, set onPrepConfigChange(v) { onPrepConfigChange = v; },
    get onPrepareKiteApexMmff94() { return onPrepareKiteApexMmff94; }, set onPrepareKiteApexMmff94(v) { onPrepareKiteApexMmff94 = v; },
    get onPresetChange() { return onPresetChange; }, set onPresetChange(v) { onPresetChange = v; },
    get onPreviewRgroup3d() { return onPreviewRgroup3d; }, set onPreviewRgroup3d(v) { onPreviewRgroup3d = v; },
    get onRecontourDensityMap() { return onRecontourDensityMap; }, set onRecontourDensityMap(v) { onRecontourDensityMap = v; },
    get onRefreshCapabilities() { return onRefreshCapabilities; }, set onRefreshCapabilities(v) { onRefreshCapabilities = v; },
    get onRefreshEngineRegistry() { return onRefreshEngineRegistry; }, set onRefreshEngineRegistry(v) { onRefreshEngineRegistry = v; },
    get onRegisterAnalogLibrary() { return onRegisterAnalogLibrary; }, set onRegisterAnalogLibrary(v) { onRegisterAnalogLibrary = v; },
    get onRemoveLigand() { return onRemoveLigand; }, set onRemoveLigand(v) { onRemoveLigand = v; },
    get onRemoveMeasurement() { return onRemoveMeasurement; }, set onRemoveMeasurement(v) { onRemoveMeasurement = v; },
    get onRenderHighResStudioPng() { return onRenderHighResStudioPng; }, set onRenderHighResStudioPng(v) { onRenderHighResStudioPng = v; },
    get onRenderMdMovie() { return onRenderMdMovie; }, set onRenderMdMovie(v) { onRenderMdMovie = v; },
    get onProbeMdMovieCapability() { return onProbeMdMovieCapability; },
    get onRepresentationChange() { return onRepresentationChange; }, set onRepresentationChange(v) { onRepresentationChange = v; },
    get onResidueLabelConfigChange() { return onResidueLabelConfigChange; }, set onResidueLabelConfigChange(v) { onResidueLabelConfigChange = v; },
    get onResidueOverridesChange() { return onResidueOverridesChange; }, set onResidueOverridesChange(v) { onResidueOverridesChange = v; },
    get onResidueSelectionChange() { return onResidueSelectionChange; }, set onResidueSelectionChange(v) { onResidueSelectionChange = v; },
    get onResolveCampaign() { return onResolveCampaign; }, set onResolveCampaign(v) { onResolveCampaign = v; },
    get onRunAlanineScan() { return onRunAlanineScan; }, set onRunAlanineScan(v) { onRunAlanineScan = v; },
    get onRunBatchDocking() { return onRunBatchDocking; }, set onRunBatchDocking(v) { onRunBatchDocking = v; },
    get onRunBatchRescoreTop() { return onRunBatchRescoreTop; }, set onRunBatchRescoreTop(v) { onRunBatchRescoreTop = v; },
    get onRunBench() { return onRunBench; }, set onRunBench(v) { onRunBench = v; },
    get onRunBlenderRender() { return onRunBlenderRender; }, set onRunBlenderRender(v) { onRunBlenderRender = v; },
    get onRunDocking() { return onRunDocking; }, set onRunDocking(v) { onRunDocking = v; },
    get onRunMultiProteinBatch() { return onRunMultiProteinBatch; }, set onRunMultiProteinBatch(v) { onRunMultiProteinBatch = v; },
    get onRunSuperpose() { return onRunSuperpose; }, set onRunSuperpose(v) { onRunSuperpose = v; },
    get onSaveAnalogSdf() { return onSaveAnalogSdf; }, set onSaveAnalogSdf(v) { onSaveAnalogSdf = v; },
    get onSaveExportFile() { return onSaveExportFile; }, set onSaveExportFile(v) { onSaveExportFile = v; },
    get onSaveMutantPdb() { return onSaveMutantPdb; }, set onSaveMutantPdb(v) { onSaveMutantPdb = v; },
    get onSceneAppearanceChange() { return onSceneAppearanceChange; }, set onSceneAppearanceChange(v) { onSceneAppearanceChange = v; },
    get onScreenPharmacophore() { return onScreenPharmacophore; }, set onScreenPharmacophore(v) { onScreenPharmacophore = v; },
    get onSearchChemblActives() { return onSearchChemblActives; }, set onSearchChemblActives(v) { onSearchChemblActives = v; },
    get onSelectAnalyzeLigandTarget() { return onSelectAnalyzeLigandTarget; }, set onSelectAnalyzeLigandTarget(v) { onSelectAnalyzeLigandTarget = v; },
    get onSelectBatchLigand() { return onSelectBatchLigand; }, set onSelectBatchLigand(v) { onSelectBatchLigand = v; },
    get onSelectMultiProteinCell() { return onSelectMultiProteinCell; }, set onSelectMultiProteinCell(v) { onSelectMultiProteinCell = v; },
    get onSelectPose() { return onSelectPose; }, set onSelectPose(v) { onSelectPose = v; },
    get onSelectSequenceResidue() { return onSelectSequenceResidue; }, set onSelectSequenceResidue(v) { onSelectSequenceResidue = v; },
    get onSendPharmacophoreHitsToBatch() { return onSendPharmacophoreHitsToBatch; }, set onSendPharmacophoreHitsToBatch(v) { onSendPharmacophoreHitsToBatch = v; },
    get onSendPocketToGridBox() { return onSendPocketToGridBox; }, set onSendPocketToGridBox(v) { onSendPocketToGridBox = v; },
    get onSendToStudio() { return onSendToStudio; }, set onSendToStudio(v) { onSendToStudio = v; },
    get onSetEngineBinaryOverride() { return onSetEngineBinaryOverride; }, set onSetEngineBinaryOverride(v) { onSetEngineBinaryOverride = v; },
    get onSetKiteApexModelsDir() { return onSetKiteApexModelsDir; }, set onSetKiteApexModelsDir(v) { onSetKiteApexModelsDir = v; },
    get onStudioExposeLigandCavity() { return onStudioExposeLigandCavity; }, set onStudioExposeLigandCavity(v) { onStudioExposeLigandCavity = v; },
    get onStudioFullView() { return onStudioFullView; }, set onStudioFullView(v) { onStudioFullView = v; },
    get onStudioPocketView() { return onStudioPocketView; }, set onStudioPocketView(v) { onStudioPocketView = v; },
    get onStudioRestorePreReveal() { return onStudioRestorePreReveal; }, set onStudioRestorePreReveal(v) { onStudioRestorePreReveal = v; },
    get onStudioRevealPocket() { return onStudioRevealPocket; }, set onStudioRevealPocket(v) { onStudioRevealPocket = v; },
    get onSuperposeInputsChange() { return onSuperposeInputsChange; }, set onSuperposeInputsChange(v) { onSuperposeInputsChange = v; },
    get onSuperposeStyleChange() { return onSuperposeStyleChange; }, set onSuperposeStyleChange(v) { onSuperposeStyleChange = v; },
    get onSyncFromMolstar() { return onSyncFromMolstar; }, set onSyncFromMolstar(v) { onSyncFromMolstar = v; },
    get onTabChange() { return onTabChange; }, set onTabChange(v) { onTabChange = v; },
    get onToggleAiBridge() { return onToggleAiBridge; }, set onToggleAiBridge(v) { onToggleAiBridge = v; },
    get onToggleCrystalOverlay() { return onToggleCrystalOverlay; }, set onToggleCrystalOverlay(v) { onToggleCrystalOverlay = v; },
    get onToggleDensityOverlay() { return onToggleDensityOverlay; }, set onToggleDensityOverlay(v) { onToggleDensityOverlay = v; },
    get onToggleHydrositeOverlay() { return onToggleHydrositeOverlay; }, set onToggleHydrositeOverlay(v) { onToggleHydrositeOverlay = v; },
    get onTogglePharmacophoreOverlay() { return onTogglePharmacophoreOverlay; }, set onTogglePharmacophoreOverlay(v) { onTogglePharmacophoreOverlay = v; },
    get onTogglePocketOverlay() { return onTogglePocketOverlay; }, set onTogglePocketOverlay(v) { onTogglePocketOverlay = v; },
    get onTogglePoseStream() { return onTogglePoseStream; }, set onTogglePoseStream(v) { onTogglePoseStream = v; },
    get onToggleSideView() { return onToggleSideView; }, set onToggleSideView(v) { onToggleSideView = v; },
    get onToggleStrainOverlay() { return onToggleStrainOverlay; }, set onToggleStrainOverlay(v) { onToggleStrainOverlay = v; },
    get onUninstallDockingEngine() { return onUninstallDockingEngine; }, set onUninstallDockingEngine(v) { onUninstallDockingEngine = v; },
    get onUploadLigands() { return onUploadLigands; }, set onUploadLigands(v) { onUploadLigands = v; },
    get onUploadMobileReceptor() { return onUploadMobileReceptor; }, set onUploadMobileReceptor(v) { onUploadMobileReceptor = v; },
    get onUploadReceptor() { return onUploadReceptor; }, set onUploadReceptor(v) { onUploadReceptor = v; },
    get onViewOpticsChange() { return onViewOpticsChange; }, set onViewOpticsChange(v) { onViewOpticsChange = v; },
    get onViewShortcut() { return onViewShortcut; }, set onViewShortcut(v) { onViewShortcut = v; },
    get onlineDbBtn() { return onlineDbBtn; },
    get orderedSeqKeys() { return orderedSeqKeys; }, set orderedSeqKeys(v) { orderedSeqKeys = v; },
    get paddingInput() { return paddingInput; },
    get panelDockingEl() { return panelDockingEl; },
    get parseQuickFetchQueries() { return parseQuickFetchQueries; },
    get parseResidueList() { return parseResidueList; },
    get pendingMeasureAtoms() { return pendingMeasureAtoms; }, set pendingMeasureAtoms(v) { pendingMeasureAtoms = v; },
    get pharmacophoreCtrl() { return pharmacophoreCtrl; }, set pharmacophoreCtrl(v) { pharmacophoreCtrl = v; },
    get pipelineSupportsUserSeed() { return pipelineSupportsUserSeed; },
    get pipelineToEngineId() { return pipelineToEngineId; },
    get pngBtn() { return pngBtn; },
    get pocketHunterCtrl() { return pocketHunterCtrl; }, set pocketHunterCtrl(v) { pocketHunterCtrl = v; },
    get populateSelectableAtoms() { return populateSelectableAtoms; },
    get poseBtn() { return poseBtn; },
    get poseComparisonPanel() { return poseComparisonPanel; },
    get poseCountInput() { return poseCountInput; },
    get prepAtomChargeOverrides() { return prepAtomChargeOverrides; }, set prepAtomChargeOverrides(v) { prepAtomChargeOverrides = v; },
    get prepChemicalAuditEl() { return prepChemicalAuditEl; },
    get prepCofactorMode() { return prepCofactorMode; },
    get prepCompactSummaryEl() { return prepCompactSummaryEl; },
    get prepFlexMode() { return prepFlexMode; },
    get prepFlexResidues() { return prepFlexResidues; },
    get prepHetDecisionsEl() { return prepHetDecisionsEl; },
    get prepLigAllowLossyStereoH() { return prepLigAllowLossyStereoH; },
    get prepLigCharges() { return prepLigCharges; },
    get prepLigCoordMode() { return prepLigCoordMode; },
    get prepLigStripH() { return prepLigStripH; },
    get prepLigStripHNote() { return prepLigStripHNote; },
    get prepLigTorsion() { return prepLigTorsion; },
    get prepMaxResidues() { return prepMaxResidues; }, set prepMaxResidues(v) { prepMaxResidues = v; },
    get prepMetalMode() { return prepMetalMode; },
    get prepProtonationMode() { return prepProtonationMode; },
    get prepSummaryMeta() { return prepSummaryMeta; },
    get prepWaterMode() { return prepWaterMode; },
    get preparedInputsState() { return preparedInputsState; }, set preparedInputsState(v) { preparedInputsState = v; },
    get presetBadge() { return presetBadge; },
    get presets() { return presets; }, set presets(v) { presets = v; },
    get projectPanel() { return projectPanel; },
    get pubFigureModal() { return pubFigureModal; },
    get quickLigBusy() { return quickLigBusy; }, set quickLigBusy(v) { quickLigBusy = v; },
    get readBlenderConfigFromUI() { return readBlenderConfigFromUI; },
    get readBrowserFile() { return readBrowserFile; },
    get readDockingConfig() { return readDockingConfig; },
    get readMdAnalyzeConfigUi() { return readMdAnalyzeConfigUi; },
    get readNumericInput() { return readNumericInput; },
    get readOptionalText() { return readOptionalText; },
    get readPrepConfig() { return readPrepConfig; },
    get readSuperposeRequestFromUI() { return readSuperposeRequestFromUI; },
    get refreshLigandAuditTargetNote() { return refreshLigandAuditTargetNote; },
    get refreshPrepBenchmarkScopePill() { return refreshPrepBenchmarkScopePill; },
    get renderAffinityConfigHtml() { return renderAffinityConfigHtml; },
    get renderAffinityPubStudioModalHtml() { return renderAffinityPubStudioModalHtml; },
    get renderAppUpdateModalHtml() { return renderAppUpdateModalHtml; },
    get renderAppUpdateTopbarChipHtml() { return renderAppUpdateTopbarChipHtml; },
    get renderBatchResultsTable() { return renderBatchResultsTable; },
    get renderBatchRowErrorDetail() { return renderBatchRowErrorDetail; },
    get renderBatchWizardOverlayHtml() { return renderBatchWizardOverlayHtml; },
    get renderBugReportModalHtml() { return renderBugReportModalHtml; },
    get renderBugReportTopbarBtnHtml() { return renderBugReportTopbarBtnHtml; },
    get renderBugReportWelcomeBtnHtml() { return renderBugReportWelcomeBtnHtml; },
    get renderCrashRecoveryBannerHtml() { return renderCrashRecoveryBannerHtml; },
    get renderDensityStudioCardHtml() { return renderDensityStudioCardHtml; },
    get renderDiagram2dViews() { return renderDiagram2dViews; },
    get renderDockProgressSteps() { return renderDockProgressSteps; },
    get renderDockingAffinityResultsHtml() { return renderDockingAffinityResultsHtml; },
    get renderDockingArtifactsBar() { return renderDockingArtifactsBar; },
    get renderDockingTable() { return renderDockingTable; },
    get renderDockingTableModalHtml() { return renderDockingTableModalHtml; },
    get renderHydrositeCardHtml() { return renderHydrositeCardHtml; },
    get renderImportAssignBarHtml() { return renderImportAssignBarHtml; },
    get renderInlineEngineInstallCardHtml() { return renderInlineEngineInstallCardHtml; },
    get renderInteractionDiagram2dSvg() { return renderInteractionDiagram2dSvg; },
    get renderInteractionsTable() { return renderInteractionsTable; },
    get renderLigandLibrary() { return renderLigandLibrary; },
    get renderManagedEnginesListHtml() { return renderManagedEnginesListHtml; },
    get renderManualLightRigHtml() { return renderManualLightRigHtml; },
    get renderMd2dOccupancyDockHtml() { return renderMd2dOccupancyDockHtml; },
    get renderMdChartView() { return renderMdChartView; },
    get renderMdClustersChartSvg() { return renderMdClustersChartSvg; },
    get renderMdCompareDockHtml() { return renderMdCompareDockHtml; },
    get renderMdDccmChartSvg() { return renderMdDccmChartSvg; },
    get renderMdDsspChartSvg() { return renderMdDsspChartSvg; },
    get renderMdEnergyDockHtml() { return renderMdEnergyDockHtml; },
    get renderMdFrameReadout() { return renderMdFrameReadout; },
    get renderMdGeometryDockHtml() { return renderMdGeometryDockHtml; },
    get renderMdMovieCardHtml() { return renderMdMovieCardHtml; },
    get renderMdParamFeedback() { return renderMdParamFeedback; },
    get renderMdPcaFelChartSvg() { return renderMdPcaFelChartSvg; },
    get renderMdPubStudioModalHtml() { return renderMdPubStudioModalHtml; },
    get renderMdReportDetails() { return renderMdReportDetails; },
    get renderMdRgSasaChartSvg() { return renderMdRgSasaChartSvg; },
    get renderMdRmsdChartSvg() { return renderMdRmsdChartSvg; },
    get renderMdRmsfChartSvg() { return renderMdRmsfChartSvg; },
    get renderMdSessionInfo() { return renderMdSessionInfo; },
    get renderMdSidChartSvg() { return renderMdSidChartSvg; },
    get renderMdStoryboardDockHtml() { return renderMdStoryboardDockHtml; },
    get renderMeasurementsTable() { return renderMeasurementsTable; },
    get renderMedchemLabCardHtml() { return renderMedchemLabCardHtml; },
    get renderMethodsWriterModalHtml() { return renderMethodsWriterModalHtml; },
    get renderMultiMatrixTable() { return renderMultiMatrixTable; },
    get renderMultiTargetLigandPicker() { return renderMultiTargetLigandPicker; },
    get renderMultiTargetsTable() { return renderMultiTargetsTable; },
    get renderMutationLabCardHtml() { return renderMutationLabCardHtml; },
    get renderOnlineHubModalHtml() { return renderOnlineHubModalHtml; },
    get renderPendingMeasureBanner() { return renderPendingMeasureBanner; },
    get renderPharmacophoreCardHtml() { return renderPharmacophoreCardHtml; },
    get renderPocketHunterCardHtml() { return renderPocketHunterCardHtml; },
    get renderPoseBreakdown() { return renderPoseBreakdown; },
    get renderPoseComparisonCardHtml() { return renderPoseComparisonCardHtml; },
    get renderProjectModalHtml() { return renderProjectModalHtml; },
    get renderProjectTopbarControlsHtml() { return renderProjectTopbarControlsHtml; },
    get renderPublicationFigureModalHtml() { return renderPublicationFigureModalHtml; },
    get renderResidueSelectionCardHtml() { return renderResidueSelectionCardHtml; },
    get renderScriptConsoleHtml() { return renderScriptConsoleHtml; },
    get renderSequenceStrip() { return renderSequenceStrip; },
    get renderStudioModeCardsHtml() { return renderStudioModeCardsHtml; },
    get renderStudioModeSwitcherHtml() { return renderStudioModeSwitcherHtml; },
    get renderStudioPngModalHtml() { return renderStudioPngModalHtml; },
    get renderSuperposeResult() { return renderSuperposeResult; },
    get renderSurfaceSasaReadout() { return renderSurfaceSasaReadout; },
    get renderTab5InspectorHtml() { return renderTab5InspectorHtml; },
    get renderTab5WorkbenchDockHtml() { return renderTab5WorkbenchDockHtml; },
    get renderTierCapabilitiesHtml() { return renderTierCapabilitiesHtml; },
    get renderTrustShieldCardHtml() { return renderTrustShieldCardHtml; },
    get renderUsageSurveyModalHtml() { return renderUsageSurveyModalHtml; },
    get renderUsageSurveyWelcomeCardHtml() { return renderUsageSurveyWelcomeCardHtml; },
    get renderViewOpticsCardHtml() { return renderViewOpticsCardHtml; },
    get repCrystalLigandBtn() { return repCrystalLigandBtn; },
    get repLigandBtn() { return repLigandBtn; },
    get repState() { return repState; }, set repState(v) { repState = v; },
    get resLabelCustomTemplate() { return resLabelCustomTemplate; },
    get resLabelCustomWrap() { return resLabelCustomWrap; },
    get resLabelFormat() { return resLabelFormat; },
    get resLabelSize() { return resLabelSize; },
    get resLabelStudioSync() { return resLabelStudioSync; },
    get resLabelStyle() { return resLabelStyle; },
    get resLabelsBadge() { return resLabelsBadge; },
    get resetAllAnalysisPanels() { return resetAllAnalysisPanels; },
    get residueLabelConfig() { return residueLabelConfig; }, set residueLabelConfig(v) { residueLabelConfig = v; },
    get residueLabelCount() { return residueLabelCount; }, set residueLabelCount(v) { residueLabelCount = v; },
    get residueSelectionCtrl() { return residueSelectionCtrl; }, set residueSelectionCtrl(v) { residueSelectionCtrl = v; },
    get resolveCartoonQualitySpec() { return resolveCartoonQualitySpec; },
    get resolveEffectiveStudioAppearance() { return resolveEffectiveStudioAppearance; },
    get resolveEntityMetaByKey() { return resolveEntityMetaByKey; },
    get resolveMaterialSubPreset() { return resolveMaterialSubPreset; },
    get resolveMdEmptyMessage() { return resolveMdEmptyMessage; },
    get resolveMolstarPosePillLabel() { return resolveMolstarPosePillLabel; },
    get sceneAppearanceState() { return sceneAppearanceState; }, set sceneAppearanceState(v) { sceneAppearanceState = v; },
    get scriptConsole() { return scriptConsole; }, set scriptConsole(v) { scriptConsole = v; },
    get searchConfigToEngineNames() { return searchConfigToEngineNames; },
    get selectedBatchLigandId() { return selectedBatchLigandId; }, set selectedBatchLigandId(v) { selectedBatchLigandId = v; },
    get selectedInteractionIdx() { return selectedInteractionIdx; }, set selectedInteractionIdx(v) { selectedInteractionIdx = v; },
    get selectedLigandIds() { return selectedLigandIds; },
    get selectedMultiCellKey() { return selectedMultiCellKey; }, set selectedMultiCellKey(v) { selectedMultiCellKey = v; },
    get selectedPoseId() { return selectedPoseId; }, set selectedPoseId(v) { selectedPoseId = v; },
    get selectedResiduesList() { return selectedResiduesList; }, set selectedResiduesList(v) { selectedResiduesList = v; },
    get selectedResiduesSet() { return selectedResiduesSet; }, set selectedResiduesSet(v) { selectedResiduesSet = v; },
    get selectedSeqKey() { return selectedSeqKey; }, set selectedSeqKey(v) { selectedSeqKey = v; },
    get seqChainFilter() { return seqChainFilter; }, set seqChainFilter(v) { seqChainFilter = v; },
    get seqChainSelect() { return seqChainSelect; },
    get seqCollapsed() { return seqCollapsed; }, set seqCollapsed(v) { seqCollapsed = v; },
    get seqPocketOnly() { return seqPocketOnly; }, set seqPocketOnly(v) { seqPocketOnly = v; },
    get seqSearchInput() { return seqSearchInput; },
    get seqSearchQuery() { return seqSearchQuery; }, set seqSearchQuery(v) { seqSearchQuery = v; },
    get seqStatusBadge() { return seqStatusBadge; },
    get sequenceReport() { return sequenceReport; }, set sequenceReport(v) { sequenceReport = v; },
    get sequenceResidueMap() { return sequenceResidueMap; }, set sequenceResidueMap(v) { sequenceResidueMap = v; },
    get sequenceResiduesEl() { return sequenceResiduesEl; },
    get sequenceStripBar() { return sequenceStripBar; },
    get serializeTriageForProject() { return serializeTriageForProject; },
    get setAnalyzeSection() { return setAnalyzeSection; },
    get setPrepCollapsed() { return setPrepCollapsed; },
    get setSideViewHudVisible() { return setSideViewHudVisible; },
    get setTriageDecision() { return setTriageDecision; },
    get setWelcomeScene() { return setWelcomeScene; },
    get showAllDockingEngines() { return showAllDockingEngines; }, set showAllDockingEngines(v) { showAllDockingEngines = v; },
    get showViewerContextMenu() { return showViewerContextMenu; },
    get sideViewProfileMolstar() { return sideViewProfileMolstar; }, set sideViewProfileMolstar(v) { sideViewProfileMolstar = v; },
    get sideViewProfileStudio() { return sideViewProfileStudio; }, set sideViewProfileStudio(v) { sideViewProfileStudio = v; },
    get sideViewVisibleMolstar() { return sideViewVisibleMolstar; }, set sideViewVisibleMolstar(v) { sideViewVisibleMolstar = v; },
    get sideViewVisibleStudio() { return sideViewVisibleStudio; }, set sideViewVisibleStudio(v) { sideViewVisibleStudio = v; },
    get studioAnnotSummary() { return studioAnnotSummary; },
    get studioAnnotationsQuick() { return studioAnnotationsQuick; },
    get studioAoSlider() { return studioAoSlider; },
    get studioAoVal() { return studioAoVal; },
    get studioArtisticCtrl() { return studioArtisticCtrl; },
    get studioBgCustomColor() { return studioBgCustomColor; },
    get studioBgSelect() { return studioBgSelect; },
    get studioBrowserHandoffBox() { return studioBrowserHandoffBox; },
    get studioBrowserStatus() { return studioBrowserStatus; },
    get studioBrowserUrlInput() { return studioBrowserUrlInput; },
    get studioBrowserUrlRow() { return studioBrowserUrlRow; },
    get studioCartoonQuality() { return studioCartoonQuality; },
    get studioCartoonReadout() { return studioCartoonReadout; },
    get studioCartoonSmooth() { return studioCartoonSmooth; },
    get studioCartoonSmoothVal() { return studioCartoonSmoothVal; },
    get studioCastShadows() { return studioCastShadows; },
    get studioCrystalLigandStyle() { return studioCrystalLigandStyle; },
    get studioFreestyleCtrl() { return studioFreestyleCtrl; },
    get studioIncludeLabels() { return studioIncludeLabels; },
    get studioLabelLayer() { return studioLabelLayer; },
    get studioLigandStyle() { return studioLigandStyle; },
    get studioLigandSurfaceColormode() { return studioLigandSurfaceColormode; },
    get studioLigandSurfaceMode() { return studioLigandSurfaceMode; },
    get studioLigandSurfaceOpacity() { return studioLigandSurfaceOpacity; },
    get studioLigandSurfaceOpacityVal() { return studioLigandSurfaceOpacityVal; },
    get studioLightingSelect() { return studioLightingSelect; },
    get studioPngModal() { return studioPngModal; },
    get studioPresetApplyVis() { return studioPresetApplyVis; },
    get studioPresetsCardTitle() { return studioPresetsCardTitle; },
    get studioRevealNotice() { return studioRevealNotice; },
    get studioRevealNoticeText() { return studioRevealNoticeText; },
    get studioRlabelSize() { return studioRlabelSize; },
    get studioRlabelStyle() { return studioRlabelStyle; },
    get studioShadowStrength() { return studioShadowStrength; },
    get studioShadowStrengthVal() { return studioShadowStrengthVal; },
    get studioSideViewHud() { return studioSideViewHud; },
    get studioSurfaceColormode() { return studioSurfaceColormode; },
    get studioSurfaceMode() { return studioSurfaceMode; },
    get studioSurfaceProbe() { return studioSurfaceProbe; },
    get studioSurfaceQuality() { return studioSurfaceQuality; },
    get studioSurfaceReadout() { return studioSurfaceReadout; },
    get studioSurfaceSmooth() { return studioSurfaceSmooth; },
    get studioSurfaceSmoothVal() { return studioSurfaceSmoothVal; },
    get summarizeTriageCounts() { return summarizeTriageCounts; },
    get superposeBadge() { return superposeBadge; },
    get superposeBusy() { return superposeBusy; }, set superposeBusy(v) { superposeBusy = v; },
    get superposeMetricsEl() { return superposeMetricsEl; },
    get superposeMobChain() { return superposeMobChain; },
    get superposeMobileFileInput() { return superposeMobileFileInput; },
    get superposeMobileSelect() { return superposeMobileSelect; },
    get superposeModeSelect() { return superposeModeSelect; },
    get superposeOverlayColor() { return superposeOverlayColor; },
    get superposeOverlayControls() { return superposeOverlayControls; },
    get superposeOverlayOpacity() { return superposeOverlayOpacity; },
    get superposeOverlayOpacityVal() { return superposeOverlayOpacityVal; },
    get superposeOverlayVisible() { return superposeOverlayVisible; },
    get superposePairsTbody() { return superposePairsTbody; },
    get superposePairsWrap() { return superposePairsWrap; },
    get superposePruneCheck() { return superposePruneCheck; },
    get superposePruneCutoff() { return superposePruneCutoff; },
    get superposeRefChain() { return superposeRefChain; },
    get superposeRefLabel() { return superposeRefLabel; },
    get superposeResultState() { return superposeResultState; }, set superposeResultState(v) { superposeResultState = v; },
    get superposeSortByDeviation() { return superposeSortByDeviation; }, set superposeSortByDeviation(v) { superposeSortByDeviation = v; },
    get superposeSortDevBtn() { return superposeSortDevBtn; },
    get superposeStatusEl() { return superposeStatusEl; },
    get supportsUniversalRescore() { return supportsUniversalRescore; },
    get surfaceColormodeSelect() { return surfaceColormodeSelect; },
    get surfaceMetricsState() { return surfaceMetricsState; }, set surfaceMetricsState(v) { surfaceMetricsState = v; },
    get surfaceModeSelect() { return surfaceModeSelect; },
    get surfaceProbeInput() { return surfaceProbeInput; },
    get surfaceQualitySelect() { return surfaceQualitySelect; },
    get surfaceSasaReadout() { return surfaceSasaReadout; },
    get surfaceSmoothInput() { return surfaceSmoothInput; },
    get surfaceSmoothVal() { return surfaceSmoothVal; },
    get svgMarkupToPngBytes() { return svgMarkupToPngBytes; },
    get syncAppearanceControls() { return syncAppearanceControls; },
    get syncBatchEngineSummary() { return syncBatchEngineSummary; },
    get syncDockLigandSelector() { return syncDockLigandSelector; },
    get syncDockProfileAndPipeline() { return syncDockProfileAndPipeline; },
    get syncFlexResiduesState() { return syncFlexResiduesState; },
    get syncGridBoxInputs() { return syncGridBoxInputs; },
    get syncMdControlsState() { return syncMdControlsState; },
    get syncMeasurementControls() { return syncMeasurementControls; },
    get syncMultiTargetInventory() { return syncMultiTargetInventory; },
    get syncMultiTargetLigandOverrides() { return syncMultiTargetLigandOverrides; },
    get syncPresetButtons() { return syncPresetButtons; },
    get syncRedockingDisplay() { return syncRedockingDisplay; },
    get syncResidueLabelControls() { return syncResidueLabelControls; },
    get syncRunDockingButtonLabel() { return syncRunDockingButtonLabel; },
    get syncScorerChips() { return syncScorerChips; },
    get syncSequenceResidueClasses() { return syncSequenceResidueClasses; },
    get syncViewOpticsAll() { return syncViewOpticsAll; },
    get tab5AffinityPanel() { return tab5AffinityPanel; },
    get toggleOrSelectResidueKey() { return toggleOrSelectResidueKey; },
    get togglePinResidueLabels() { return togglePinResidueLabels; },
    get transportKind() { return transportKind; }, set transportKind(v) { transportKind = v; },
    get triageKeyListenerCleanup() { return triageKeyListenerCleanup; }, set triageKeyListenerCleanup(v) { triageKeyListenerCleanup = v; },
    get triggerTextDownload() { return triggerTextDownload; },
    get trustShieldCtrl() { return trustShieldCtrl; }, set trustShieldCtrl(v) { trustShieldCtrl = v; },
    get tuneApplyColorOverrides() { return tuneApplyColorOverrides; },
    get updateBatchActionButtons() { return updateBatchActionButtons; },
    get updateMdChartCursor() { return updateMdChartCursor; },
    get updateMultiBatchActionButtons() { return updateMultiBatchActionButtons; },
    get updateSequenceStatusBadge() { return updateSequenceStatusBadge; },
    get usageSurveyModal() { return usageSurveyModal; }, set usageSurveyModal(v) { usageSurveyModal = v; },
    get userPinnedPrepExpanded() { return userPinnedPrepExpanded; }, set userPinnedPrepExpanded(v) { userPinnedPrepExpanded = v; },
    get viewerCtxKeyHandler() { return viewerCtxKeyHandler; }, set viewerCtxKeyHandler(v) { viewerCtxKeyHandler = v; },
    get viewerCtxMenuEl() { return viewerCtxMenuEl; }, set viewerCtxMenuEl(v) { viewerCtxMenuEl = v; },
    get viewerCtxOutsideHandler() { return viewerCtxOutsideHandler; }, set viewerCtxOutsideHandler(v) { viewerCtxOutsideHandler = v; },
    get welcomeOverlay() { return welcomeOverlay; },
    get welcomeSwitcherEl() { return welcomeSwitcherEl; },
    get workspaceEl() { return workspaceEl; },
    get writeMdAnalyzeInputsFromParams() { return writeMdAnalyzeInputsFromParams; },
  };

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

  mountWorkbenchShellTemplate(__ctrlCtx);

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
        errorCode: extra.errorCode || null,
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
    onOpenExternalUrl,
    getSessionSnapshot: () => {
      const appVer = appUpdateModal?.getState?.()?.currentVersion || '1.0.0-rc.2';
      const externalSnap =
        typeof getMethodsSessionSnapshot === 'function' ? getMethodsSessionSnapshot() || {} : {};
      const dockCfg = readDockingConfig();
      const tab5State = tab5AffinityPanel?.getState?.() || null;
      return {
        appVersion: appVer,
        transportMode: transportKind || null,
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

  const { applyTabVisuals, syncPresetButtons, syncGridBoxInputs, emitGridBoxFromInputs, wireAxisPair, engineSupportsFlexibleSideChains, syncFlexResiduesState, readPrepConfig, applyPrepConfig, getEffectiveBinPath, btnDockToggleAllEngines, cardDockPrep, btnPrepDetailsToggle, prepCompactSummaryEl, dockNextStepBar, btnDockNextContacts, btnDockNextStudio, panelAnalyzeEl, analyzeContactsTabPill, compTunePanelEl, btnCompTuneClose, studioViewOpticsCard, blenderBridgeCard, btnBlenderCardToggle, assignAnalyzeSectionGroups, btnStudioVoptToggle, setAnalyzeSection, setPrepCollapsed, findCatalogEntryById, renderEngineInstallerUI, focusInlineEngineInstallerCard, handleInstallEngine, handleCancelEngineInstall, handleUninstallEngine, handleBrowseEngineBinary, handleClearEngineOverride, handleSwitchAlternativeEngine, handlePrepareKiteMmff94, handleLinkKiteModels, handleRefreshEngineRegistry, engineActionHandlers, syncScorerChips, syncDockProfileAndPipeline, syncBatchEngineSummary, applyDockWorkflowMode, readNumericInput, readOptionalText, readDockingConfig, applyPreparedBadge, applyDockingConfig, renderPoseBreakdown, renderDockProgressSteps, renderDockingArtifactsBar, isRedockingActiveState, syncRedockingDisplay, renderDockingTable, renderInteractionsTable, getSelectedLibraryIds, syncRunDockingButtonLabel, syncDockLigandSelector, updateBatchActionButtons, renderLigandLibrary, renderBatchRowErrorDetail, batchTriageBarEl, batchTriagePbValidChk, batchTriageNoteBarEl, batchTriageNoteTitleEl } = createDockingPanelController(__ctrlCtx);
  const { batchTriageNoteInputEl, btnBatchTriageNoteSave, btnExportTriageCsv, batchCheckpointDirInput, btnBatchCheckpointBrowse, btnBatchCheckpointInspect, chkBatchResumeCheckpoint, batchCheckpointSummaryEl, getActiveBatchComplexId, updateBatchTriageNoteBar, commitActiveBatchTriageNote, renderBatchResultsTable, applyBatchScreeningMode, getVisibleMultiTargets, syncMultiTargetInventory, syncMultiTargetLigandOverrides, getEffectiveLigandIdsForTarget, buildMultiTargetSpec, getMultiProteinTargetsSelection, updateMultiBatchActionButtons, renderMultiTargetLigandPicker, formatTargetBoxSummary, renderMultiTargetsTable, renderMultiMatrixTable, readBrowserFile, handleDroppedOrSelectedFiles, mdSessionBadge, btnMdPickTopo, inputMdTopoFile, btnMdPickTraj, inputMdTrajFile, mdTopoPathInput, mdTrajPathInput, mdLigandResInput, mdStripSolvent, mdUnwrapPbc, btnMdOpen, btnMdClose, mdSessionMeta, mdAnalyzeBadge, mdAlignSelect, mdRefFrame, mdStride, mdStartFrame, mdEndFrame, mdComputeSasa, mdSasaSamples, mdHbondCutoff, mdMetalCutoff, mdClusterCutoff, mdFelTemp, mdParamFeedback, mdKeepPocketWaters, btnMdAnalyze, mdParamFieldEls, mdParamDefaultTitles, mdHbondsTbody, mdMetalsList, btnMdExportTs, btnMdExportRmsf, btnMdExportHbonds, btnMdExportMetals, btnMdExportSid, btnMdExportMedoids, btnMdExportPca, btnMdExportDssp, btnMdExportChartSvg, btnMdPubStudio, btnMdExportPubSvg, btnMdExportPubPng, btnMdExportPubHtml, btnMdRmsf3d, mdRmsfColorbar, mdRmsfCbMin, mdRmsfCbMax, btnMdSendStudio, btnMdOpenAnalyze, btnMdSendEnsemble, mdGeometryHost, md2dOccupancyHost, mdEnergyHost, mdCompareHost, mdStoryboardHost, mdChartNote, mdCaptionBanner, mdGeometryAnd2dPanel, mdAdvancedPanel, mdStoryboardPanel, mdMoviePanel, mdWorkbenchDock, mdDockResizer, btnMdPlay, btnMdPrev } = createBatchTriageController(__ctrlCtx);
  const { btnMdNext, mdFrameSlider, mdFrameReadout, mdSmoothInput, mdSmoothValue, mdStepSelect, mdFpsSelect, mdLoopCheck, mdLiveAlignCheck, mdChartHost, getMdDockMaxHeight, applyMdDockHeight, currentMdEmptyState, buildMdChartSvgString, renderMdChartView, roundMdFloat, computeMdParamSignature, buildAppliedParamsFromReport, describeMdStaleChanges, renderMdParamFeedback, applyMdFieldErrors, evaluateMdParamsLive, writeMdAnalyzeInputsFromParams, syncMdControlsState, readMdAnalyzeConfigUi, renderMdFrameReadout, renderMdSessionInfo, renderMdReportDetails, emitSliderSeek, emitPlaybackOpts, handleMdRefChange, ensureMdDockHeightForTab, composePubFigure, mdPubStudioModal, beginMdDockResize } = createMdPanelController(__ctrlCtx);

  const { resetAllAnalysisPanels, applyCustomSearchSelection, wirePreparedPicker, buildUtilityReqBase, buildDiagScorePayload, interceptUninstalledSelectedEngine, triggerSingleOrBatchDocking, btnCancelDocking, syncResidueLabelControls, emitResidueLabelChange, resolveTuneApplyColor, applyTuneSubPreset, syncTunePanel, syncAppearanceControls, renderSurfaceSasaReadout, emitSceneAppearanceChange, updateSurfaceModeFromControl, updateSurfaceQualityFromControl, updateSurfaceProbeFromControl, updateSurfaceSmoothFromControl, updateCartoonQualityFromControl, updateCartoonSmoothFromControl, btnMolstarSideView, btnStudioSideView, molstarSideViewHud, studioSideViewHud, setSideViewHudVisible, applyViewOpticsFromUi, analyzeViewOpticsCtrl, studioViewOpticsCtrl, syncViewOpticsAll, updateSurfaceColorModeFromControl, updateLigandStyleFromControl, updateLigandSurfModeFromControl, updateLigandSurfColorFromControl, updateLigandSurfOpacityFromControl, updateCrystalLigandStyleFromControl, setComponentMaterialKeepColor, bindComponentAppearanceControls, commitLabComponentEdit } = createStudioAppearanceController(__ctrlCtx);
  const { formatPickedAtomLabel, normalizeSsKind, resolveSeqEntryByKey, resolveEntityMetaByKey, applySelectedResiduesList, toggleOrSelectResidueKey, applyResidueOverrideAction, handleQuickSelectAction, togglePinResidueLabels, hideViewerContextMenu, showViewerContextMenu, updateSequenceStatusBadge, syncSequenceResidueClasses, renderSequenceStrip, renderPendingMeasureBanner, syncMeasurementControls, populateSelectableAtoms, renderMeasurementsTable, handleCrystalOverlayToggle, readBlenderConfigFromUI, readSuperposeRequestFromUI, renderSuperposeResult, handleSuperposeInputChange, emitSuperposeStyle, onlineHubCtrl, setQuickLigandStatus, setQuickLigandControlsBusy, runQuickLigandFetch, btnWelcomeCopyBibtex, INSPECTOR_WIDTH_STORAGE_KEY, INSPECTOR_DEFAULT_WIDTH, INSPECTOR_MIN_WIDTH, INSPECTOR_MAX_WIDTH, clampInspectorWidth, notifyLayoutResize, applyInspectorWidth, diagram2dHost, diagram2dDock, diagram2dDockResizer, diagram2dDockHead, diagram2dDockHost, diagram2dBadge, diagram2dStatus, diagram2dDockStatus, layerRibbonChk, layerLinksChk, layerSolventChk, dockLayerRibbonChk, dockLayerLinksChk, dockLayerSolventChk, btnDiagram2dPrint85, btnDiagram2dDockPrint85, btnDiagram2dExpand, buildDiagram2dSvg, bindDiagramHostEvents, setDiagram2dExportStatus, getDockStageHeight, applyDiagram2dDockHeight, syncDiagram2dPrint85State, renderDiagram2dViews, togglePrint85, beginDockResize, formatExportResultStatus, handleExport2dSvg, handleExport2dPng } = createSequenceDiagramController(__ctrlCtx);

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

  return buildWorkbenchPublicApi(__ctrlCtx);
}
