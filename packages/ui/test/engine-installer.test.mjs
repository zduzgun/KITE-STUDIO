import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  generateEngineRegistry,
  validateGeneratedManifest,
} from '../../../scripts/generate_engine_registry.mjs';

import {
  ApexPipeline,
  EngineId,
  EngineInstallState,
  formatPoseScoreSummary,
  getNativeScoreUnitMeta,
  isEngineReadyState,
  isVinaStylePipeline,
  normalizeDockingSpec,
  pipelineSupportsUserSeed,
  pipelineToEngineId,
  validateDockingSpecClient,
} from '../../bridge/src/dockingConfig.js';
import {
  formatEngineBytes,
  getEngineModelSetupNeeds,
  getEngineStatusDotClass,
  getPrimaryDockButtonMeta,
  inferMissingEngineIdFromError,
  renderBottomEngineActionBannerHtml,
  renderInlineEngineInstallCardHtml,
  renderManagedEnginesListHtml,
} from '../src/panels/engineInstallerCard.js';

const ROOT = path.resolve(import.meta.dirname, '..', '..', '..');

// 1. Bridge pipeline & engine ID contracts
{
  for (const pipe of [
    ApexPipeline.AutoDockVina,
    ApexPipeline.QuickVina2,
    ApexPipeline.QuickVinaW,
    ApexPipeline.Smina,
    ApexPipeline.GninaStandalone,
  ]) {
    const spec = normalizeDockingSpec({
      complex_id: '2HYY',
      pipeline: pipe,
      grid_box: { center: [14, 16, 17], size: [20, 20, 20], padding_angstrom: 4 },
      execution: { engine_bin_path: '/opt/engines/bin' },
    });
    assert.doesNotThrow(() => validateDockingSpecClient(spec));
    assert.equal(spec.pipeline, pipe);
    assert.equal(spec.execution.engine_bin_path, '/opt/engines/bin');
    assert.equal(pipelineSupportsUserSeed(pipe), true);
    assert.equal(isVinaStylePipeline(pipe), true);
  }

  assert.equal(pipelineToEngineId('dock'), EngineId.KiteApex);
  assert.equal(pipelineToEngineId('dock_native'), EngineId.KiteApex);
  assert.equal(pipelineToEngineId('gnina_original'), EngineId.KiteApex);
  assert.equal(pipelineToEngineId('vina'), EngineId.AutoDockVina);
  assert.equal(pipelineToEngineId('qvina2'), EngineId.QuickVina2);
  assert.equal(pipelineToEngineId('qvina_w'), EngineId.QuickVinaW);
  assert.equal(pipelineToEngineId('smina'), EngineId.Smina);
  assert.equal(pipelineToEngineId('gnina_standalone'), EngineId.GninaStandalone);
  assert.equal(pipelineToEngineId('autodock_gpu'), EngineId.AutoDockGpu);

  const qvMeta = getNativeScoreUnitMeta('qvina2', 'qvina2');
  assert.equal(qvMeta.unit, 'kcal/mol');
  assert.equal(qvMeta.shortLabel, 'QuickVina 2');

  const qvSummary = formatPoseScoreSummary(
    { native_score: -9.4, affinity_kcal: -9.4, source_engine: 'qvina2' },
    { pipeline: 'qvina2' }
  );
  assert.match(qvSummary.compactPill, /QuickVina 2 -9\.40 kcal\/mol/);

  // AutoDock-GPU Phase 3 runtime fields, validation bounds, and score formatting
  const adSpec = normalizeDockingSpec({
    complex_id: '2HYY',
    pipeline: ApexPipeline.AutoDockGpu,
    grid_box: { center: [14, 16, 17], size: [20, 20, 20], padding_angstrom: 4 },
    runtime: { gpu_device_index: 2, autodock_nrun: 40, autogrid_bin_path: '/usr/bin/autogrid4' },
  });
  assert.doesNotThrow(() => validateDockingSpecClient(adSpec));
  assert.equal(adSpec.runtime.gpu_device_index, 2);
  assert.equal(adSpec.runtime.autodock_nrun, 40);
  assert.equal(adSpec.runtime.autogrid_bin_path, '/usr/bin/autogrid4');
  assert.equal(pipelineSupportsUserSeed(ApexPipeline.AutoDockGpu), true);

  const badDevSpec = normalizeDockingSpec({
    complex_id: '2HYY',
    pipeline: ApexPipeline.AutoDockGpu,
    grid_box: { center: [14, 16, 17], size: [20, 20, 20], padding_angstrom: 4 },
    runtime: { gpu_device_index: 99 },
  });
  assert.throws(() => validateDockingSpecClient(badDevSpec), /gpu_device_index/);

  const adSummary = formatPoseScoreSummary(
    { native_score: -11.35, affinity_kcal: -11.35, source_engine: 'autodock_gpu' },
    { pipeline: 'autodock_gpu' }
  );
  assert.match(adSummary.compactPill, /AutoDock-GPU -11\.35 kcal\/mol/);
}

// 2. Inline Engine Installer Card rendering states
{
  const readyEntry = {
    id: EngineId.AutoDockVina,
    name: 'AutoDock Vina',
    short_label: 'Vina 1.2.7',
    version: '1.2.7',
    license: 'Apache-2.0',
    is_permissive_license: true,
    description: 'Bundled Vina',
    state: EngineInstallState.Bundled,
    can_install: false,
    can_uninstall: false,
  };
  assert.equal(isEngineReadyState(readyEntry.state), true);
  assert.equal(getEngineStatusDotClass(readyEntry), 'ready');
  assert.equal(renderInlineEngineInstallCardHtml(readyEntry), '');

  const installableEntry = {
    id: EngineId.QuickVina2,
    name: 'QuickVina 2',
    short_label: 'QuickVina 2',
    version: '2.1',
    license: 'Apache-2.0',
    is_permissive_license: true,
    description: 'Fast Vina search',
    homepage_url: 'https://github.com/QVina/qvina',
    state: EngineInstallState.AvailableToInstall,
    can_install: true,
    can_uninstall: false,
    download_size_bytes: 2 * 1024 * 1024,
    sha256: 'a'.repeat(64),
  };
  const cardHtml = renderInlineEngineInstallCardHtml(installableEntry);
  assert.match(cardHtml, /Install QuickVina 2/);
  assert.match(cardHtml, /Browse Existing/);
  assert.match(cardHtml, /SHA-256 aaaaaaaaaaaa/);
  assert.match(cardHtml, /2\.0 MB/);

  // Live progress + Cancel state
  const busyHtml = renderInlineEngineInstallCardHtml(installableEntry, {
    active: true,
    percent: 48,
    message: 'Downloading 1.0 / 2.0 MB...',
  });
  assert.match(busyHtml, /width:48%/);
  assert.match(busyHtml, /data-eic-cancel="qvina2"/);
  assert.doesNotMatch(busyHtml, /data-eic-install="qvina2"/);

  // Unsupported OS (e.g. GNINA on macOS) shows alternatives + Browse Existing
  const unsupportedMac = {
    id: EngineId.GninaStandalone,
    name: 'GNINA v1.3 (Standalone)',
    short_label: 'GNINA v1.3',
    version: '1.3',
    license: 'Apache-2.0 / GPL-2.0 (external)',
    is_permissive_license: false,
    description: 'CNN docking',
    state: EngineInstallState.UnsupportedPlatform,
    can_install: false,
    can_uninstall: false,
    platform_note: 'GNINA requires Linux/CUDA. Use Vina or QuickVina 2 on macOS.',
    alternative_engines: ['vina', 'qvina2'],
  };
  const unsupHtml = renderInlineEngineInstallCardHtml(unsupportedMac);
  assert.match(unsupHtml, /Unsupported OS/);
  assert.match(unsupHtml, /data-eic-switch-alt="vina"/);
  assert.match(unsupHtml, /data-eic-switch-alt="qvina2"/);
  assert.match(unsupHtml, /Browse Existing/);

  // Managed Engines list supports Update + Uninstall + Reset
  const managedHtml = renderManagedEnginesListHtml([
    readyEntry,
    {
      ...installableEntry,
      state: EngineInstallState.Installed,
      can_install: false,
      can_uninstall: true,
      resolved_binary_path: '/Users/demo/engines/qvina2/qvina2',
      source: 'managed',
    },
  ]);
  assert.match(managedHtml, /data-eic-uninstall="qvina2"/);
  assert.match(managedHtml, /Bundled/);
  assert.equal(formatEngineBytes(1171704), '1.1 MB');

  // 2b. Missing-engine error inference, smart primary Install button, and bottom action banner
  assert.equal(
    inferMissingEngineIdFromError(
      '[UNAVAILABLE_KITE_BINARY] unavailable KITE binary: No KITE Apex (`kite`) executable found.'
    ),
    EngineId.KiteApex
  );
  assert.equal(
    inferMissingEngineIdFromError(
      '[UNAVAILABLE_KITE_BINARY] QuickVina 2 binary not found',
      EngineId.AutoDockVina
    ),
    EngineId.QuickVina2
  );
  assert.equal(
    inferMissingEngineIdFromError(
      '[UNAVAILABLE_KITE_BINARY] AutoGrid4 executable not found next to AutoDock-GPU'
    ),
    EngineId.AutoDockGpu
  );
  assert.equal(
    inferMissingEngineIdFromError('[INVALID_PDB] Malformed ATOM coordinate line 14'),
    null
  );

  // Smart primary Run/Install button transforms for uninstalled repo-installable engines
  const installCta = getPrimaryDockButtonMeta(installableEntry, null, 'Run QuickVina 2');
  assert.equal(installCta.mode, 'install');
  assert.equal(installCta.disabled, false);
  assert.match(installCta.label, /Install QuickVina 2 \(2\.0 MB\)/);

  const busyCta = getPrimaryDockButtonMeta(
    installableEntry,
    { active: true, percent: 62 },
    'Run QuickVina 2'
  );
  assert.equal(busyCta.mode, 'installing');
  assert.equal(busyCta.disabled, true);
  assert.match(busyCta.label, /Installing QuickVina 2… 62%/);

  const readyCta = getPrimaryDockButtonMeta(readyEntry, null, 'Run Vina 1.2.7');
  assert.equal(readyCta.mode, 'run');
  assert.equal(readyCta.label, 'Run Vina 1.2.7');

  const kiteApexManual = {
    id: EngineId.KiteApex,
    name: 'KITE Apex CLI',
    short_label: 'KITE Apex',
    version: '1.0.0',
    license: 'Apache-2.0',
    is_permissive_license: true,
    description: 'Consensus docking suite',
    state: EngineInstallState.ManualDownloadOnly,
    can_install: false,
    can_uninstall: false,
    platform_note: 'Browse an existing local kite executable or use bundled Vina 1.2.7.',
    alternative_engines: ['vina', 'qvina2'],
  };
  const setupCta = getPrimaryDockButtonMeta(kiteApexManual, null, 'Run KITE Apex Docking');
  assert.equal(setupCta.mode, 'setup');
  assert.match(setupCta.label, /Install \/ Link KITE Apex/);

  // Bottom actionable banner for installable engine shows 1-click Install from official upstream
  const bannerInstallHtml = renderBottomEngineActionBannerHtml(installableEntry);
  assert.match(bannerInstallHtml, /data-eic-install="qvina2"/);
  assert.match(bannerInstallHtml, /github\.com\/QVina\/qvina/);
  assert.doesNotMatch(bannerInstallHtml, /kite-engines/);
  assert.match(bannerInstallHtml, /data-eic-dismiss-banner="1"/);

  // Bottom actionable banner for private/unlinked engine shows Check Repo Updates + Browse + Use Alt
  const bannerManualHtml = renderBottomEngineActionBannerHtml(kiteApexManual);
  assert.match(bannerManualHtml, /data-eic-refresh-registry="kite_apex"/);
  assert.match(bannerManualHtml, /data-eic-browse="kite_apex"/);
  assert.match(bannerManualHtml, /data-eic-switch-alt="vina"/);
  assert.doesNotMatch(bannerManualHtml, /UNAVAILABLE_KITE_BINARY/);

  // Just-installed banner flips cleanly to Run Now CTA
  const bannerReadyHtml = renderBottomEngineActionBannerHtml(
    { ...installableEntry, state: EngineInstallState.Installed, can_install: false },
    null,
    { justInstalled: true }
  );
  assert.match(bannerReadyHtml, /data-eic-run-now="qvina2"/);
  assert.match(bannerReadyHtml, /Run QuickVina 2/);

  // 2c. Classic KITE Apex runtime models readiness: KITE Native stays ready while 3-CNN modes show inline setup
  const kiteApexMissingModels = {
    id: EngineId.KiteApex,
    name: 'KITE Apex CLI',
    short_label: 'KITE Apex',
    version: '1.0.0-alpha.4',
    installed_version: '1.0.0-alpha.4',
    license: 'Apache-2.0',
    is_permissive_license: true,
    description: 'Consensus docking suite',
    state: EngineInstallState.Installed,
    can_install: false,
    can_uninstall: true,
    runtime_assets: {
      requires_external_models: true,
      mmff94_ready: false,
      mmff94_path: null,
      cnn_models_found: 0,
      cnn_models_required: 3,
      cnn_models_ready: false,
      cnn_model_dir: null,
      missing_cnn_models: [
        'dense_1_3.logits.opset17.onnx',
        'dense_1_3_PT_KD_3.logits.opset17.onnx',
        'crossdock_default2018_KD_4.logits.opset17.onnx',
      ],
    },
  };
  assert.equal(getEngineModelSetupNeeds(kiteApexMissingModels, 'dock_native').needsSetup, false);
  assert.equal(getEngineStatusDotClass(kiteApexMissingModels, { pipeline: 'dock_native' }), 'ready');
  assert.equal(
    getPrimaryDockButtonMeta(kiteApexMissingModels, null, 'Run KITE Native Docking', {
      pipeline: 'dock_native',
    }).mode,
    'run'
  );
  assert.equal(
    renderInlineEngineInstallCardHtml(kiteApexMissingModels, null, { pipeline: 'dock_native' }),
    ''
  );

  assert.equal(getEngineModelSetupNeeds(kiteApexMissingModels, 'dock').needsSetup, true);
  assert.equal(getEngineStatusDotClass(kiteApexMissingModels, { pipeline: 'dock' }), 'missing');
  const linkModelsCta = getPrimaryDockButtonMeta(
    kiteApexMissingModels,
    null,
    'Run KITE Apex Docking',
    { pipeline: 'dock' }
  );
  assert.equal(linkModelsCta.mode, 'link_models');
  assert.match(linkModelsCta.label, /Link KITE Apex Models Folder/);

  const modelsCardHtml = renderInlineEngineInstallCardHtml(kiteApexMissingModels, null, {
    pipeline: 'dock',
  });
  assert.match(modelsCardHtml, /data-engine-models-card="1"/);
  assert.match(modelsCardHtml, /data-eic-prepare-mmff94="kite_apex"/);
  assert.match(modelsCardHtml, /data-eic-link-models="kite_apex"/);
  assert.match(modelsCardHtml, /data-eic-switch-alt="dock_native"/);
  assert.match(modelsCardHtml, /GNINA ONNX: 0\/3/);

  // Only MMFF94 missing (all 3 ONNX ready) -> primary CTA offers 1-click MMFF94 prep
  const kiteApexOnlyMmffMissing = {
    ...kiteApexMissingModels,
    runtime_assets: {
      ...kiteApexMissingModels.runtime_assets,
      cnn_models_found: 3,
      cnn_models_ready: true,
      missing_cnn_models: [],
    },
  };
  assert.equal(
    getPrimaryDockButtonMeta(kiteApexOnlyMmffMissing, null, 'Run KITE Apex Docking', {
      pipeline: 'dock',
    }).mode,
    'prepare_mmff94'
  );
  // gnina_original only needs ONNX, not MMFF94
  assert.equal(getEngineModelSetupNeeds(kiteApexOnlyMmffMissing, 'gnina_original').needsSetup, false);

  // Error inference routes raw MMFF94 & CNN model errors cleanly to kite_apex
  assert.equal(
    inferMissingEngineIdFromError(
      '[EXTERNAL_BINARY_FAILED] KITE3: Cannot read MMFF94 data at .../mmff94-rdkit-2025.09.4.json'
    ),
    EngineId.KiteApex
  );
  assert.equal(
    inferMissingEngineIdFromError(
      '[EXTERNAL_BINARY_FAILED] KITE3: Cannot read CNN model .../dense_1_3.logits.opset17.onnx'
    ),
    EngineId.KiteApex
  );
}

// 3. Workbench & Tab 5 integration wiring check
{
  const workbenchSrc = fs.readFileSync(
    path.join(ROOT, 'packages', 'ui', 'src', 'workbench.js'),
    'utf8'
  );
  for (const needle of [
    'id="dock-engine-installer-slot"',
    'id="dock-managed-engines-slot"',
    'id="btn-refresh-engine-registry"',
    'focusInlineEngineInstallerCard',
    "livePipeline === 'dock'",
    'data-dock-pipeline="qvina2"',
    'data-dock-pipeline="qvina_w"',
    'data-dock-pipeline="smina"',
    'data-dock-pipeline="gnina_standalone"',
    'data-dock-pipeline="autodock_gpu"',
    'id="dock-adgpu-controls"',
    'id="dock-adgpu-devnum-select"',
    'id="dock-adgpu-nrun-input"',
    'id="dock-autogrid-bin-path"',
  ]) {
    assert.ok(workbenchSrc.includes(needle), `workbench.js missing expected marker: ${needle}`);
  }

  const tab5Src = fs.readFileSync(
    path.join(ROOT, 'packages', 'ui', 'src', 'panels', 'tab5AffinityPanel.js'),
    'utf8'
  );
  assert.ok(
    tab5Src.includes('id="aff5-engine-installer-slot"'),
    'tab5AffinityPanel.js missing aff5-engine-installer-slot'
  );
}

// 4. Phase 2 engine-registry.v1.json & SHA256SUMS.txt generator dry-run & upstream-only provenance checks
{
  const baseManifest = JSON.parse(
    fs.readFileSync(
      path.join(ROOT, 'crates', 'kite-studio-core', 'resources', 'engine-registry.v1.json'),
      'utf8'
    )
  );
  // Zero third-party binaries may ever point to zduzgun/*
  for (const id of ['vina', 'qvina2', 'qvina_w', 'smina', 'gnina_standalone', 'autodock_gpu']) {
    const eng = baseManifest.engines.find((e) => e.id === id);
    assert.ok(eng, `missing third-party engine ${id}`);
    assert.ok(!eng.homepage_url.includes('zduzgun/'), `${id} homepage must point upstream`);
    for (const [plat, art] of Object.entries(eng.artifacts || {})) {
      assert.ok(
        !art.url.includes('zduzgun/'),
        `third-party artifact ${id}/${plat} must download from official upstream: ${art.url}`
      );
    }
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-eng-gen-'));
  try {
    const fakeAssets = {
      'kite-apex-macos-universal.tar.gz': Buffer.from('mock-kite-apex-universal-tar-gz'),
      'kite-apex-plus-aff-macos-aarch64.tar.gz': Buffer.from('mock-kite-apex-plus-metal-tar-gz'),
      'KITE-Apex-1.0.0-alpha.4-linux-x86_64.zip': Buffer.from('mock-kite-apex-linux-zip'),
      'KITE-Apex-1.0.0-alpha.4-windows-x86_64.zip': Buffer.from('mock-kite-apex-win-zip'),
    };
    for (const [name, buf] of Object.entries(fakeAssets)) {
      fs.writeFileSync(path.join(tmpDir, name), buf);
    }

    const gninaPin = {
      engine_id: 'gnina_standalone',
      platform: 'linux-x86_64',
      url: 'https://github.com/gnina/gnina/releases/download/v1.3.3/gnina.cuda12.8.static',
      sha256: 'c'.repeat(64),
      size_bytes: 512_000_000,
      archive_format: 'raw_binary',
      binary_rel_path: 'gnina',
    };

    const generated = generateEngineRegistry({
      baseManifest,
      artifactsDir: tmpDir,
      tag: 'v1.0.0-alpha.4',
      repo: 'zduzgun/kite-apex',
      upstreamPins: [gninaPin],
    });

    assert.equal(generated.matchedAssets.length, 4);
    const apex = generated.manifest.engines.find((e) => e.id === 'kite_apex');
    assert.ok(apex.artifacts['macos-aarch64'], 'Apex+ bundle must populate macos-aarch64');
    assert.ok(apex.artifacts['macos-x86_64'], 'Universal bundle must populate macos-x86_64');
    assert.equal(
      apex.artifacts['macos-aarch64'].sha256,
      crypto
        .createHash('sha256')
        .update(fakeAssets['kite-apex-plus-aff-macos-aarch64.tar.gz'])
        .digest('hex')
    );
    assert.equal(apex.artifacts['windows-x86_64'].archive_format, 'zip');
    assert.equal(apex.artifacts['windows-x86_64'].binary_rel_path, 'kite.exe');

    const gnina = generated.manifest.engines.find((e) => e.id === 'gnina_standalone');
    assert.equal(gnina.artifacts['linux-x86_64'].sha256, 'c'.repeat(64));

    // Bundled Vina v1.2.7 entries must stay intact
    const vina = generated.manifest.engines.find((e) => e.id === 'vina');
    assert.equal(
      vina.artifacts['macos-aarch64'].sha256,
      '823c2bbacf26d72183861322345f0a89736aca66c8e81054c66f93af5ad623f1'
    );

    // SHA256SUMS.txt includes all assets + engine-registry.v1.json
    assert.match(generated.sha256SumsText, /kite-apex-plus-aff-macos-aarch64\.tar\.gz/);
    assert.match(generated.sha256SumsText, /engine-registry\.v1\.json/);

    // Rejects non-allowlisted URLs
    const tampered = structuredClone(generated.manifest);
    tampered.engines[0].artifacts['macos-aarch64'].url = 'https://evil.example.com/vina';
    assert.throws(() => validateGeneratedManifest(tampered), /outside allowed_https_prefixes/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

console.log('[PASS] engine-installer unit & integration checks passed.');
