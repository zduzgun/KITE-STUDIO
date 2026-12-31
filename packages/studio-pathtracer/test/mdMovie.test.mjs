// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  MAX_PNG_ZIP_BYTES,
  appendMp4ProvenanceBox,
  applyCoordsToPdbText,
  buildStoredZip,
  compositeMdMovieFrame,
  computeMovieCameraSnapshot,
  createMdVideoSink,
  estimatePngZipExportMb,
  extractMp4ProvenanceBox,
  extractStoredZipEntryText,
  normalizeMdMovieConfig,
  planMdMovieFrames,
} from '../src/mdMovieExporter.js';
import { buildRibbonGeometry, parsePDB } from '../src/molGeometry.js';
import {
  MD_STORYBOARD_TEMPLATES,
  buildMdStoryboardFromTemplate,
  computeAutoScenarioCameras,
  detectMdKeyMoments,
  evaluateStoryboardAtTime,
  interpolateStoryboardCamera,
  normalizeMdStoryboard,
  parseMdStoryboardJson,
  planStoryboardFrames,
  resolveConservativeProvenanceTier,
  serializeMdStoryboard,
} from '../src/mdMovieStoryboard.js';

test('normalizeMdMovieConfig & planMdMovieFrames clamp bounds and compute exact duration', () => {
  const plan = planMdMovieFrames(
    {
      engine: 'studio',
      format: 'mp4',
      resolution: '1080p',
      fps: 24,
      startFrame: 10,
      endFrame: 9999,
      stride: 10,
      cameraMotion: 'turntable',
      studioSamples: 32,
    },
    { totalFrames: 101 }
  );
  assert.equal(plan.config.engine, 'studio');
  assert.equal(plan.config.endFrame, 100);
  assert.equal(plan.width, 1920);
  assert.equal(plan.height, 1080);
  assert.deepEqual(plan.frameIndices, [10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);
  assert.equal(plan.frameCount, 10);
  assert.equal(plan.durationSec, 0.42);

  const fallback = normalizeMdMovieConfig({ engine: 'bogus', format: 'avi', fps: 999 }, { totalFrames: 5 });
  assert.equal(fallback.engine, 'molstar');
  assert.equal(fallback.format, 'mp4');
  assert.equal(fallback.fps, 60);
  assert.equal(fallback.endFrame, 4);
});

test('applyCoordsToPdbText updates ATOM/HETATM XYZ columns without corrupting metadata', () => {
  const samplePdb = [
    'REMARK   1 KITE MD TEST',
    'ATOM      1  CA  ALA A   1       1.000   2.000   3.000  1.00 20.00           C',
    'HETATM    2  O1  LIG L 200       4.000   5.000   6.000  1.00 15.00           O',
    'END',
  ].join('\n');
  const coords = new Float32Array([12.345, -6.789, 100.125, -45.5, 0.25, 8.0]);
  const updated = applyCoordsToPdbText(samplePdb, coords);
  const lines = updated.split('\n');
  assert.equal(lines[0], 'REMARK   1 KITE MD TEST');
  assert.equal(lines[1].slice(0, 30), 'ATOM      1  CA  ALA A   1    ');
  assert.equal(lines[1].slice(30, 54), '  12.345  -6.789 100.125');
  assert.equal(lines[1].slice(54), '  1.00 20.00           C');
  assert.equal(lines[2].slice(30, 54), ' -45.500   0.250   8.000');
  assert.equal(lines[3], 'END');

  // Verify fixedCenter option in parsePDB locks origin across drifting ligand frames
  const parsedFixed = parsePDB(updated, 'LIG', { fixedCenter: [10, 0, 0] });
  assert.ok(Math.abs(parsedFixed.proteinAtoms[0].x - 2.345) < 1e-3);
  assert.ok(Math.abs(parsedFixed.ligandAtoms[0].x - -55.5) < 1e-3);
});

test('computeMovieCameraSnapshot preserves orbit radius for static, rock, and 360 turntable', () => {
  const base = {
    position: [0, 0, 50],
    target: [0, 0, 0],
    up: [0, 1, 0],
    fovDeg: 36,
    projection: 'perspective',
  };
  const s0 = computeMovieCameraSnapshot(base, 'static', 0.5);
  assert.deepEqual(s0.position, [0, 0, 50]);

  const qtr = computeMovieCameraSnapshot(base, 'turntable', 0.25);
  assert.ok(Math.abs(qtr.position[0] - 50) < 1e-5);
  assert.ok(Math.abs(qtr.position[1]) < 1e-5);
  assert.ok(Math.abs(qtr.position[2]) < 1e-5);

  const half = computeMovieCameraSnapshot(base, 'turntable', 0.5);
  assert.ok(Math.abs(half.position[2] - -50) < 1e-5);

  const rockPeak = computeMovieCameraSnapshot(base, 'rock', 0.25, { rockAmplitudeDeg: 30 });
  const dist = Math.hypot(...rockPeak.position);
  assert.ok(Math.abs(dist - 50) < 1e-5);
  assert.ok(Math.abs(rockPeak.position[0] - 50 * Math.sin(Math.PI / 6)) < 1e-5);

  const rockLoop = computeMovieCameraSnapshot(base, 'rock', 1.0, { rockAmplitudeDeg: 30 });
  assert.ok(Math.abs(rockLoop.position[2] - 50) < 1e-5);
});

test('buildStoredZip produces valid PKZIP local/central/EOCD headers & createMdVideoSink falls back to PNG-ZIP in Node', async () => {
  const zip = buildStoredZip([
    { name: 'frames/frame_0001.png', data: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]) },
    { name: 'movie_manifest.json', data: '{"ok":true}\n' },
  ]);
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  assert.equal(view.getUint32(0, true), 0x04034b50, 'local file header signature');
  assert.equal(view.getUint32(zip.byteLength - 22, true), 0x06054b50, 'EOCD signature');
  assert.equal(view.getUint16(zip.byteLength - 12, true), 2, 'entry count in EOCD');

  // In Node.js (no WebCodecs VideoEncoder), requesting mp4 falls back gracefully to png-zip
  const sink = await createMdVideoSink({ format: 'mp4', width: 640, height: 360, fps: 24 });
  assert.equal(sink.actualFormat, 'png-zip');
  assert.ok(sink.fallbackNotice);
  const fakeCanvas = {
    toDataURL: () => 'data:image/png;base64,iVBORw0KGgo=',
  };
  await sink.addFrame(fakeCanvas, 0);
  await sink.addFrame(fakeCanvas, 1);
  const out = await sink.finalize();
  assert.equal(out.actualFormat, 'png-zip');
  assert.equal(out.extension, 'zip');
  assert.equal(out.frameCount, 2);
  assert.ok(out.bytes instanceof Uint8Array && out.bytes.byteLength > 100);
  const outView = new DataView(out.bytes.buffer, out.bytes.byteOffset, out.bytes.byteLength);
  assert.equal(outView.getUint32(0, true), 0x04034b50);
  assert.equal(outView.getUint16(out.bytes.byteLength - 12, true), 5); // 2 frames + manifest + .sh + .ps1
});

test('Kabsch-Sander DSSP recovers alpha-helices and beta-sheets from headerless PDBs and builds arrowheads', () => {
  const pdb2hyy = fs.readFileSync(new URL('../../../fixtures/2HYY.pdb', import.meta.url), 'utf8');
  const headerless = pdb2hyy
    .split(/\r?\n/)
    .filter((l) => !l.startsWith('HELIX') && !l.startsWith('SHEET'))
    .join('\n');

  const withHeaders = parsePDB(pdb2hyy, 'STI');
  const inferred = parsePDB(headerless, 'STI');
  assert.ok(inferred.secondaryStructure instanceof Map && inferred.secondaryStructure.size > 200);

  let hCount = 0;
  let eCount = 0;
  let agree = 0;
  let total = 0;
  const refChain = withHeaders.chains.get('A') || [];
  const infChain = inferred.chains.get('A') || [];
  const refMap = new Map(refChain.map((r) => [r.resSeq, r.ss]));
  for (const r of infChain) {
    if (r.ss === 'H') hCount += 1;
    else if (r.ss === 'E') eCount += 1;
    if (refMap.has(r.resSeq)) {
      total += 1;
      if (refMap.get(r.resSeq) === r.ss) agree += 1;
    }
  }
  assert.ok(hCount >= 70, `Expected >=70 helix residues on headerless 2HYY, got ${hCount}`);
  assert.ok(eCount >= 25, `Expected >=25 sheet residues on headerless 2HYY, got ${eCount}`);
  const agreement = total > 0 ? agree / total : 0;
  assert.ok(agreement >= 0.78, `Expected >=78% Q3 agreement with PDB HELIX/SHEET headers, got ${(agreement * 100).toFixed(1)}%`);

  // Verify ribbon builds cleanly with finite normals & real sheet arrowhead width (> 1.5 A half-width)
  const rib = buildRibbonGeometry(infChain, { quality: 'high', smoothness: 5 });
  assert.ok(rib && rib.attributes.position.count > 2000);
  const pos = rib.attributes.position;
  for (let i = 0; i < Math.min(pos.count, 500); i += 1) {
    assert.ok(Number.isFinite(pos.getX(i)) && Number.isFinite(pos.getY(i)) && Number.isFinite(pos.getZ(i)));
  }
  rib.dispose();
});

test('MD Movie Storyboard: 6 curated auto-framed scenarios, zero-seam shot chaining, slow-mo peak detection & JSON round-trip', () => {
  assert.equal(MD_STORYBOARD_TEMPLATES.length, 6);

  // Automatic protein + ligand 3D camera framing on real 2HYY crystal complex
  const pdb2hyy = fs.readFileSync(new URL('../../../fixtures/2HYY.pdb', import.meta.url), 'utf8');
  const parsed2hyy = parsePDB(pdb2hyy, 'STI');
  const autoCam = computeAutoScenarioCameras(parsed2hyy, { fovDeg: 36 });
  assert.equal(autoCam.hasLigand, true);
  assert.ok(autoCam.proteinRadius >= 18 && autoCam.proteinRadius <= 60);
  assert.ok(autoCam.overviewDist > autoCam.proteinRadius * 2.5, `overviewDist ${autoCam.overviewDist} too close`);
  assert.ok(autoCam.pocketDist >= 20 && autoCam.pocketDist < autoCam.overviewDist * 0.72, `pocketDist ${autoCam.pocketDist} out of range`);

  // Verify camera orthogonality & ligand-centered pocket target
  for (const cam of [autoCam.overviewCamera, autoCam.pocketCamera, autoCam.sideCamera]) {
    const dir = [
      cam.position[0] - cam.target[0],
      cam.position[1] - cam.target[1],
      cam.position[2] - cam.target[2],
    ];
    const dLen = Math.hypot(...dir);
    assert.ok(dLen > 15, 'camera distance must be >15 A');
    const dot = (dir[0] * cam.up[0] + dir[1] * cam.up[1] + dir[2] * cam.up[2]) / dLen;
    assert.ok(Math.abs(dot) < 1e-3, `camera up not orthogonal to view dir: dot=${dot}`);
  }

  const fakeReport = {
    frames: [
      { frame_index: 0, time_ps: 0, backbone_rmsd_angstrom: 0.0, ligand_rmsd_angstrom: 0.2, hbond_count: 1 },
      { frame_index: 50, time_ps: 50000, backbone_rmsd_angstrom: 1.8, ligand_rmsd_angstrom: 4.9, hbond_count: 4 },
      { frame_index: 75, time_ps: 75000, backbone_rmsd_angstrom: 1.5, ligand_rmsd_angstrom: 2.8, hbond_count: 7 },
      { frame_index: 100, time_ps: 100000, backbone_rmsd_angstrom: 1.6, ligand_rmsd_angstrom: 2.1, hbond_count: 2 },
    ],
  };

  // Key moment detection locates peak ligand RMSD at frame 50 & max H-bonds at frame 75
  const moments = detectMdKeyMoments(fakeReport, 101);
  assert.equal(moments[0].id, 'peak-ligand-rmsd');
  assert.equal(moments[0].frameIndex, 50);
  assert.equal(moments.find((m) => m.id === 'max-hbonds')?.frameIndex, 75);

  // Every one of the 6 curated templates must build valid auto-framed shots with zero-seam shot chaining
  for (const tpl of MD_STORYBOARD_TEMPLATES) {
    const sb = buildMdStoryboardFromTemplate(tpl.id, {
      totalFrames: 101,
      autoCameras: autoCam,
      mdReport: fakeReport,
      title: 'hCA II 100 ns',
    });
    assert.equal(sb.templateId, tpl.id);
    assert.equal(sb.autoFramed, true);
    assert.ok(sb.shots.length >= 1, `Template ${tpl.id} must have >=1 shot`);
    assert.ok(sb.totalDurationSec >= 7.0 && sb.totalDurationSec <= 12.0, `Template ${tpl.id} duration ${sb.totalDurationSec}s out of range`);
    for (const frac of [0, 0.25, 0.5, 0.75, 1.0]) {
      const ev = evaluateStoryboardAtTime(sb, sb.totalDurationSec * frac);
      assert.ok(ev && ev.mdFrameIndex >= 0 && ev.mdFrameIndex <= 100, `${tpl.id} bad frame at ${frac}`);
      assert.ok(ev.camera.position.every(Number.isFinite), `${tpl.id} non-finite camera pos`);
      assert.ok(ev.camera.up.every(Number.isFinite), `${tpl.id} non-finite camera up`);
    }
    // Verify continuous camera across every shot boundary (zero snap/jump)
    let cursor = 0;
    for (let i = 0; i < sb.shots.length - 1; i += 1) {
      cursor += sb.shots[i].durationSec;
      const before = evaluateStoryboardAtTime(sb, cursor - 1e-4);
      const after = evaluateStoryboardAtTime(sb, cursor + 1e-4);
      const jump = Math.hypot(
        before.camera.position[0] - after.camera.position[0],
        before.camera.position[1] - after.camera.position[1],
        before.camera.position[2] - after.camera.position[2]
      );
      assert.ok(jump < 0.25, `Template ${tpl.id} camera jumped ${jump.toFixed(3)} A at shot ${i + 1}→${i + 2} boundary`);
    }
  }

  // Spot-check each of the 6 curated scenarios
  const turn = buildMdStoryboardFromTemplate('turntable-md', { totalFrames: 101, autoCameras: autoCam });
  assert.equal(turn.shots.length, 1);
  assert.equal(turn.totalDurationSec, 8.0);
  assert.equal(evaluateStoryboardAtTime(turn, 0).mdFrameIndex, 0);
  assert.equal(evaluateStoryboardAtTime(turn, 8.0).mdFrameIndex, 100);

  const focus = buildMdStoryboardFromTemplate('active-site-focus', { totalFrames: 101, autoCameras: autoCam, mdReport: fakeReport });
  assert.equal(focus.shots.length, 3);
  assert.equal(focus.shots[0].startFrame, 75, 'Starts on Max H-Bonds frame when report is available');
  assert.deepEqual(focus.shots[0].camera.target, autoCam.pocketCamera.target);

  const slowSb = buildMdStoryboardFromTemplate('rmsd-peak-slowmo', { totalFrames: 101, autoCameras: autoCam, mdReport: fakeReport });
  assert.equal(slowSb.shots.length, 3);
  assert.ok(slowSb.shots[1].startFrame <= 50 && slowSb.shots[1].endFrame >= 50);

  const morph = buildMdStoryboardFromTemplate('start-final-morph', { totalFrames: 101, autoCameras: autoCam });
  assert.equal(morph.shots.length, 4);
  assert.equal(evaluateStoryboardAtTime(morph, 5.5).mdFrameIndex, 100);
  assert.equal(evaluateStoryboardAtTime(morph, 7.0).mdFrameIndex, 0);
  assert.equal(evaluateStoryboardAtTime(morph, 8.5).mdFrameIndex, 100);

  const glass = buildMdStoryboardFromTemplate('shell-to-core', { totalFrames: 101, autoCameras: autoCam });
  assert.equal(glass.shots.length, 3);
  assert.equal(evaluateStoryboardAtTime(glass, 0.5).surfaceVisible, true);
  assert.equal(evaluateStoryboardAtTime(glass, 0.5).surfaceOpacity, 0.35);
  assert.equal(evaluateStoryboardAtTime(glass, 3.0).surfaceVisible, false);
  assert.equal(evaluateStoryboardAtTime(glass, 6.0).surfaceVisible, false);

  // Arc-Fly SLERP on 180-deg antipodal cameras orbits AROUND protein (radius stays 60 A, never clips through 0!)
  const baseCam = { position: [0, 0, 60], target: [0, 0, 0], up: [0, 1, 0], fovDeg: 36, projection: 'perspective' };
  const oppCam = { position: [0, 0, -60], target: [0, 0, 0], up: [0, 1, 0], fovDeg: 36, projection: 'perspective' };
  const midArc = interpolateStoryboardCamera(baseCam, oppCam, 0.5, 'arc');
  const midDist = Math.hypot(...midArc.position);
  assert.ok(Math.abs(midDist - 60) < 1e-4, `Expected Arc-Fly midpoint to maintain 60 A radius, got ${midDist}`);

  // Publication Fly-In & Dynamics schedule expansion, BVH reuse & JSON round-trip
  const flySb = buildMdStoryboardFromTemplate('fly-in-dynamics', {
    totalFrames: 101,
    autoCameras: autoCam,
    mdReport: fakeReport,
    title: 'hCA II 100 ns',
  });
  assert.equal(flySb.shots.length, 4);
  assert.equal(flySb.totalDurationSec, 10.0);
  assert.equal(evaluateStoryboardAtTime(flySb, 0.5).surfaceVisible, false);
  const evPlay = evaluateStoryboardAtTime(flySb, 6.25);
  assert.equal(evPlay.shotIndex, 2);
  assert.ok(evPlay.mdFrameIndex >= 40 && evPlay.mdFrameIndex <= 60);
  assert.equal(evPlay.showRmsdPlot, true);

  const sched = planStoryboardFrames(flySb, { fps: 10, totalFrames: 101 });
  assert.equal(sched.frameCount, Math.round(flySb.totalDurationSec * 10));
  assert.ok(sched.uniqueMdFrameCount < sched.frameCount, 'Hold shots reuse MD frames for BVH caching');

  const json = serializeMdStoryboard(flySb);
  const restored = parseMdStoryboardJson(json, { totalFrames: 101 });
  assert.equal(restored.autoFramed, true);
  assert.equal(restored.shots.length, flySb.shots.length);
  assert.equal(restored.shots[2].caption, flySb.shots[2].caption);
});

test('KS-28: compositeMdMovieFrame HUD never fabricates 0.00 Å for null/undefined metrics while preserving genuine 0.00 Å', () => {
  const texts = [];
  const mockCtx = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'top',
    globalAlpha: 1,
    imageSmoothingEnabled: true,
    imageSmoothingQuality: 'high',
    save() {},
    restore() {},
    fillRect() {},
    drawImage() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    closePath() {},
    arc() {},
    arcTo() {},
    fill() {},
    stroke() {},
    setLineDash() {},
    measureText(s) {
      return { width: String(s).length * 8 };
    },
    fillText(s) {
      texts.push(String(s));
    },
  };

  const mockSource = { width: 1280, height: 720 };
  // Missing ligandRmsdAngstrom (null) and missing rgAngstrom (undefined) MUST NOT print "0.00 Å"
  compositeMdMovieFrame(
    mockCtx,
    mockSource,
    {
      frameIndex: 241,
      totalFrames: 1001,
      timePs: 24100,
      totalDurationPs: 100000,
      rmsdAngstrom: 0.73,
      ligandRmsdAngstrom: null,
      rgAngstrom: undefined,
    },
    { width: 1280, height: 720, showHud: true, showRmsdPlot: false, title: 'CA1' }
  );
  const hud1 = texts.join(' | ');
  assert.ok(hud1.includes('Backbone RMSD 0.73 Å'), `expected Backbone RMSD 0.73 Å, got ${hud1}`);
  assert.ok(!hud1.includes('Ligand 0.00'), `KS-28: must not fabricate Ligand 0.00 Å for null, got ${hud1}`);
  assert.ok(!hud1.includes('Rg 0.00'), `KS-28: must not fabricate Rg 0.00 Å for undefined, got ${hud1}`);

  // Genuine numeric 0.0 on reference frame MUST still print 0.00 Å
  texts.length = 0;
  compositeMdMovieFrame(
    mockCtx,
    mockSource,
    {
      frameIndex: 242,
      totalFrames: 1001,
      timePs: 24200,
      totalDurationPs: 100000,
      rmsdAngstrom: 0,
      ligandRmsdAngstrom: 0,
      rgAngstrom: 17.51,
    },
    { width: 1280, height: 720, showHud: true, showRmsdPlot: false, title: 'CA1' }
  );
  const hud2 = texts.join(' | ');
  assert.ok(hud2.includes('Backbone RMSD 0.00 Å'), `reference frame must show 0.00 Å, got ${hud2}`);
  assert.ok(hud2.includes('Ligand 0.00 Å'), `reference frame must show Ligand 0.00 Å, got ${hud2}`);
  assert.ok(hud2.includes('Rg 17.51 Å'), `reference frame must show Rg 17.51 Å, got ${hud2}`);
});

test('Beta.2 MD Movie provenance: burned-in watermark survives showHud=false, MP4 free-box & storyboard JSON round-trip, AbortSignal & RAM cap enforced', async () => {
  const texts = [];
  const mockCtx = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'top',
    globalAlpha: 1,
    imageSmoothingEnabled: true,
    imageSmoothingQuality: 'high',
    save() {},
    restore() {},
    fillRect() {},
    drawImage() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    closePath() {},
    arc() {},
    arcTo() {},
    fill() {},
    stroke() {},
    setLineDash() {},
    measureText(s) {
      return { width: String(s).length * 8 };
    },
    fillText(s) {
      texts.push(String(s));
    },
  };
  const mockSource = { width: 1280, height: 720 };

  // 1. Immutable ILLUSTRATIVE watermark even when showHud === false
  compositeMdMovieFrame(
    mockCtx,
    mockSource,
    { frameIndex: 0, totalFrames: 60, timePs: 0, totalDurationPs: 2950 },
    { width: 1280, height: 720, showHud: false, showRmsdPlot: false, provenanceTier: 'ILLUSTRATIVE' }
  );
  assert.ok(
    texts.some((t) => /ILLUSTRATIVE/i.test(t)),
    `ILLUSTRATIVE watermark must burn in even with showHud=false; got ${texts.join(' | ')}`
  );

  // REFERENCE watermark also survives showHud === false
  texts.length = 0;
  compositeMdMovieFrame(
    mockCtx,
    mockSource,
    { frameIndex: 0, totalFrames: 60, timePs: 0, totalDurationPs: 2950 },
    { width: 1280, height: 720, showHud: false, showRmsdPlot: false, provenanceTier: 'REFERENCE' }
  );
  assert.ok(
    texts.some((t) => /REFERENCE/i.test(t)),
    `REFERENCE watermark must burn in even with showHud=false; got ${texts.join(' | ')}`
  );

  // LIVE tier does NOT stamp watermark when showHud === false
  texts.length = 0;
  compositeMdMovieFrame(
    mockCtx,
    mockSource,
    { frameIndex: 0, totalFrames: 60, timePs: 0, totalDurationPs: 2950 },
    { width: 1280, height: 720, showHud: false, showRmsdPlot: false, provenanceTier: 'LIVE' }
  );
  assert.equal(texts.length, 0, 'LIVE frame with showHud=false must not stamp provenance watermark');

  // 2. ISO-BMFF MP4 `free` box provenance append & extract round-trip
  const fakeFtyp = new Uint8Array([0, 0, 0, 12, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
  const withBox = appendMp4ProvenanceBox(fakeFtyp, {
    provenance_tier: 'ILLUSTRATIVE',
    session_id: 'md_demo_3htb',
    align_mode: 'backbone',
    reference_frame: 0,
  });
  assert.ok(withBox.byteLength > fakeFtyp.byteLength);
  const extracted = extractMp4ProvenanceBox(withBox);
  assert.equal(extracted?.provenance_tier, 'ILLUSTRATIVE');
  assert.equal(extracted?.session_id, 'md_demo_3htb');
  assert.equal(extracted?.align_mode, 'backbone');
  assert.equal(extractMp4ProvenanceBox(fakeFtyp), null);

  // 3. Storyboard JSON carries provenance_tier & rejects corrupt payloads cleanly
  const sb = buildMdStoryboardFromTemplate('turntable-md', { totalFrames: 60 });
  const sbJson = serializeMdStoryboard(sb, { provenanceTier: 'ILLUSTRATIVE' });
  const sbParsedObj = JSON.parse(sbJson);
  assert.equal(sbParsedObj.provenance_tier, 'ILLUSTRATIVE');
  assert.match(sbParsedObj.provenance_disclosure || '', /ILLUSTRATIVE/i);
  const sbRestored = parseMdStoryboardJson(sbJson, { totalFrames: 60 });
  assert.equal(sbRestored.provenanceTier, 'ILLUSTRATIVE');
  for (const bad of ['{broken', 'null', '[]', '{"shots":[]}', '{"shots":"nope"}']) {
    assert.throws(() => parseMdStoryboardJson(bad, { totalFrames: 60 }), 'Corrupt storyboard JSON must throw');
  }

  // 4. PNG-ZIP estimate & 512 MiB cap + 50-cycle AbortSignal cancellation stability
  assert.equal(MAX_PNG_ZIP_BYTES, 512 * 1024 * 1024);
  assert.ok(estimatePngZipExportMb({ frameCount: 60, width: 1920, height: 1080 }) > 10);

  const sinkWithProv = await createMdVideoSink({
    format: 'png-zip',
    width: 640,
    height: 360,
    fps: 15,
    manifest: { title: 'Demo', provenance_tier: 'ILLUSTRATIVE' },
  });
  const fakeCanvas = { toDataURL: () => 'data:image/png;base64,iVBORw0KGgo=' };
  await sinkWithProv.addFrame(fakeCanvas, 0);
  const out = await sinkWithProv.finalize();
  const zipStr = new TextDecoder('latin1').decode(out.bytes);
  assert.ok(zipStr.includes('"provenance_tier": "ILLUSTRATIVE"'), 'ZIP manifest must embed provenance_tier');

  // 50-cycle rapid cancellation loop must abort cleanly without unhandled rejections
  for (let i = 0; i < 50; i += 1) {
    const ac = new AbortController();
    const s = await createMdVideoSink({ format: 'png-zip', width: 320, height: 180, fps: 15, signal: ac.signal });
    ac.abort();
    await assert.rejects(() => s.addFrame(fakeCanvas, 0, ac.signal), /cancelled/i);
    await assert.rejects(() => s.finalize(ac.signal), /cancelled/i);
  }

  // Oversized PNG-ZIP frame exceeding safety ceiling must fail closed and clear buffered frames
  const capSink = await createMdVideoSink({
    format: 'png-zip',
    width: 1280,
    height: 720,
    fps: 24,
    maxPngZipBytes: 4 * 1024 * 1024,
  });
  const bigPng = new Uint8Array(4 * 1024 * 1024 + 4096);
  const hugeCanvas = {
    toBlob: (cb) => cb({ arrayBuffer: async () => bigPng.buffer }),
  };
  await assert.rejects(() => capSink.addFrame(hugeCanvas, 0), /safety ceiling|MiB/i);
});

test('Round-2 MD Movie hardening: UTF-8 Turkish MP4 provenance box, 2x peak-RAM PNG-ZIP cap, conservative provenance ordering & storyboard alignment preservation', async () => {
  // 1. UTF-8 Turkish title survives MP4 free-box append & extract with zero mojibake
  const fakeFtyp = new Uint8Array([0, 0, 0, 12, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
  const trTitle = '3HTB Bağlanma Cebi — Örnek MD (İÜĞŞÇÖ)';
  const mp4WithUtf8 = appendMp4ProvenanceBox(fakeFtyp, {
    title: trTitle,
    provenance_tier: 'ILLUSTRATIVE',
    align_mode: 'pocket',
    reference_frame: 12,
  });
  const parsedBox = extractMp4ProvenanceBox(mp4WithUtf8);
  assert.equal(parsedBox?.title, trTitle, 'UTF-8 Turkish title must round-trip without mojibake');
  assert.equal(parsedBox?.align_mode, 'pocket');
  assert.equal(parsedBox?.reference_frame, 12);

  // 2. Peak-RAM ceiling accounts for 2x (retained frames + ZIP buffer): 2.1 MiB raw exceeds 4 MiB peak cap!
  const peakSink = await createMdVideoSink({
    format: 'png-zip',
    width: 640,
    height: 360,
    fps: 15,
    maxPngZipBytes: 4 * 1024 * 1024,
  });
  const halfCapPng = new Uint8Array(Math.floor(2.2 * 1024 * 1024));
  const mediumCanvas = {
    toBlob: (cb) => cb({ arrayBuffer: async () => halfCapPng.buffer }),
  };
  await assert.rejects(
    () => peakSink.addFrame(mediumCanvas, 0),
    /peak in-memory safety ceiling|MiB/i,
    '2.2 MiB single frame (~4.4 MiB peak with output ZIP) must fail closed against 4 MiB peak cap'
  );

  // 3. Conservative provenance tier ordering: ILLUSTRATIVE > REFERENCE > LIVE
  assert.equal(resolveConservativeProvenanceTier('LIVE', 'REFERENCE'), 'REFERENCE');
  assert.equal(resolveConservativeProvenanceTier('LIVE', 'REFERENCE', 'ILLUSTRATIVE'), 'ILLUSTRATIVE');
  assert.equal(resolveConservativeProvenanceTier('ILLUSTRATIVE', 'LIVE'), 'ILLUSTRATIVE');
  assert.equal(resolveConservativeProvenanceTier(null, undefined, 'LIVE'), 'LIVE');

  // 4. normalizeMdStoryboard & serialize/parse preserve REFERENCE provenanceTier, alignMode & referenceFrame
  const rawSb = buildMdStoryboardFromTemplate('turntable-md', { totalFrames: 60 });
  const normRef = normalizeMdStoryboard(
    { ...rawSb, provenanceTier: 'REFERENCE', alignMode: 'ca', referenceFrame: 15 },
    { totalFrames: 60 }
  );
  assert.equal(normRef.provenanceTier, 'REFERENCE');
  assert.equal(normRef.alignMode, 'ca');
  assert.equal(normRef.referenceFrame, 15);
  const serialized = serializeMdStoryboard(normRef);
  const restored = parseMdStoryboardJson(serialized, { totalFrames: 60 });
  assert.equal(restored.provenanceTier, 'REFERENCE');
  assert.equal(restored.alignMode, 'ca');
  assert.equal(restored.referenceFrame, 15);

  // 5. O(entries) PKZIP Central Directory manifest reader extracts movie_manifest.json without decoding PNG payloads
  const zipSink = await createMdVideoSink({
    format: 'png-zip',
    width: 320,
    height: 180,
    fps: 15,
    manifest: { title: '3HTB Türkçe Örnek', provenance_tier: 'ILLUSTRATIVE' },
  });
  await zipSink.addFrame({ toDataURL: () => 'data:image/png;base64,iVBORw0KGgo=' }, 0);
  const zipOut = await zipSink.finalize();
  const manifestRaw = extractStoredZipEntryText(zipOut.bytes, 'movie_manifest.json');
  assert.ok(manifestRaw, 'extractStoredZipEntryText must locate movie_manifest.json');
  const manifestJson = JSON.parse(manifestRaw);
  assert.equal(manifestJson.provenance_tier, 'ILLUSTRATIVE');
  assert.equal(manifestJson.title, '3HTB Türkçe Örnek');
  assert.equal(extractStoredZipEntryText(zipOut.bytes, 'missing.json'), null);

  // 6. compositeMdMovieFrame returns verified watermark draw evidence
  const mockCtx2 = {
    fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: 'left', textBaseline: 'top',
    globalAlpha: 1, imageSmoothingEnabled: true, imageSmoothingQuality: 'high',
    save() {}, restore() {}, fillRect() {}, drawImage() {}, beginPath() {}, moveTo() {}, lineTo() {},
    quadraticCurveTo() {}, closePath() {}, arc() {}, arcTo() {}, fill() {}, stroke() {}, setLineDash() {},
    measureText: (s) => ({ width: String(s).length * 8 }),
    fillText() {},
  };
  const wmMeta = compositeMdMovieFrame(
    mockCtx2,
    { width: 1280, height: 720 },
    { frameIndex: 0, totalFrames: 60, timePs: 0, totalDurationPs: 2950 },
    { width: 1280, height: 720, showHud: false, showRmsdPlot: false, provenanceTier: 'ILLUSTRATIVE' }
  );
  assert.equal(wmMeta.watermarkTier, 'ILLUSTRATIVE');
  assert.equal(wmMeta.watermarkBurned, true);
  assert.ok(wmMeta.watermarkRect && wmMeta.watermarkRect.w > 100 && wmMeta.watermarkRect.h >= 20);
});
