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
  getEngineStatusDotClass,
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

// 4. Phase 2 engine-registry.v1.json & SHA256SUMS.txt generator dry-run & security checks
{
  const baseManifest = JSON.parse(
    fs.readFileSync(
      path.join(ROOT, 'crates', 'kite-studio-core', 'resources', 'engine-registry.v1.json'),
      'utf8'
    )
  );
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kite-eng-gen-'));
  try {
    const fakeAssets = {
      'qvina2-macos-universal.tar.gz': Buffer.from('mock-qvina2-universal-tar-gz'),
      'qvina2-linux-x86_64.tar.gz': Buffer.from('mock-qvina2-linux-tar-gz'),
      'qvina2-windows-x86_64.zip': Buffer.from('mock-qvina2-win-zip'),
      'qvina-w-macos-universal.tar.gz': Buffer.from('mock-qvinaw-universal-tar-gz'),
      'smina-macos-universal.tar.gz': Buffer.from('mock-smina-universal-tar-gz'),
      'smina-linux-x86_64.tar.gz': Buffer.from('mock-smina-linux-tar-gz'),
    };
    for (const [name, buf] of Object.entries(fakeAssets)) {
      fs.writeFileSync(path.join(tmpDir, name), buf);
    }

    const gninaPin = {
      engine_id: 'gnina_standalone',
      platform: 'linux-x86_64',
      url: 'https://github.com/gnina/gnina/releases/download/v1.3/gnina',
      sha256: 'c'.repeat(64),
      size_bytes: 512_000_000,
      archive_format: 'raw_binary',
      binary_rel_path: 'gnina',
    };

    const generated = generateEngineRegistry({
      baseManifest,
      artifactsDir: tmpDir,
      tag: 'v2026.12.25',
      repo: 'zduzgun/kite-engines',
      upstreamPins: [gninaPin],
    });

    assert.equal(generated.matchedAssets.length, 6);
    const qv2 = generated.manifest.engines.find((e) => e.id === 'qvina2');
    assert.ok(qv2.artifacts['macos-aarch64'], 'macOS Universal must populate macos-aarch64');
    assert.ok(qv2.artifacts['macos-x86_64'], 'macOS Universal must populate macos-x86_64');
    assert.equal(
      qv2.artifacts['macos-aarch64'].sha256,
      crypto.createHash('sha256').update(fakeAssets['qvina2-macos-universal.tar.gz']).digest('hex')
    );
    assert.equal(qv2.artifacts['windows-x86_64'].archive_format, 'zip');
    assert.equal(qv2.artifacts['windows-x86_64'].binary_rel_path, 'qvina2.exe');

    const gnina = generated.manifest.engines.find((e) => e.id === 'gnina_standalone');
    assert.equal(gnina.artifacts['linux-x86_64'].sha256, 'c'.repeat(64));

    // Bundled Vina v1.2.7 entries must stay intact
    const vina = generated.manifest.engines.find((e) => e.id === 'vina');
    assert.equal(
      vina.artifacts['macos-aarch64'].sha256,
      '823c2bbacf26d72183861322345f0a89736aca66c8e81054c66f93af5ad623f1'
    );

    // SHA256SUMS.txt includes all assets + engine-registry.v1.json
    assert.match(generated.sha256SumsText, /qvina2-macos-universal\.tar\.gz/);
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
