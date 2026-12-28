// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PUBLICATION_FIGURE_PRESETS,
  FIGURE_LAYOUT_MODES,
  FIGURE_LABEL_STYLES,
  formatPanelLetter,
  resolvePublicationFigureLayout,
  buildPublicationSummaryData,
  drawPublicationFigureToCanvas,
  injectFigurePngDpi,
  encodeFigureTiff,
} from '../src/publicationFigure.js';
import { readPngPhysDpi } from '../../studio-pathtracer/src/imageComposite.js';

// Minimal valid 1x1 PNG (IHDR + IDAT + IEND)
const MINIMAL_1X1_PNG = Uint8Array.from(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64'
  )
);

test('resolvePublicationFigureLayout computes exact journal dimensions, panel rects, and GPU target bounds', () => {
  assert.equal(PUBLICATION_FIGURE_PRESETS.length, 6);
  assert.equal(FIGURE_LAYOUT_MODES.length, 3);
  assert.equal(FIGURE_LABEL_STYLES.length, 3);

  const nature300 = resolvePublicationFigureLayout({ presetId: 'nature_2col_300' });
  assert.equal(nature300.width, 2126);
  assert.equal(nature300.dpi, 300);
  assert.equal(nature300.widthMm, 180.0);
  assert.equal(nature300.layout, 'side_by_side');
  assert.equal(nature300.panelA.letter, 'A');
  assert.equal(nature300.panelB.letter, 'B');
  assert.equal(nature300.panelC, null);
  assert.ok(nature300.panelB.x > nature300.panelA.x + nature300.panelA.w);

  const nature600 = resolvePublicationFigureLayout({
    presetId: 'nature_2col_600',
    labelStyle: 'lower',
    maxTextureDimension2D: 2048,
  });
  assert.equal(nature600.width, 4252);
  assert.equal(nature600.dpi, 600);
  assert.equal(nature600.panelA.letter, 'a');
  assert.equal(nature600.panelB.letter, 'b');
  assert.ok(nature600.render3dWidth <= 2048 && nature600.render3dHeight <= 2048);
  assert.equal(nature600.render3dWidth % 2, 0);
  assert.equal(nature600.render3dHeight % 2, 0);

  const acs3Panel = resolvePublicationFigureLayout({ presetId: 'acs_2col_300' });
  assert.equal(acs3Panel.layout, 'three_panel');
  assert.ok(acs3Panel.panelC);
  assert.equal(acs3Panel.panelC.letter, 'C');
  assert.ok(acs3Panel.panelC.y > acs3Panel.panelA.y + acs3Panel.panelA.h);

  const singleStacked = resolvePublicationFigureLayout({ presetId: 'single_col_300', labelStyle: 'none' });
  assert.equal(singleStacked.layout, 'stacked');
  assert.equal(singleStacked.width, 1004);
  assert.equal(singleStacked.widthMm, 85.0);
  assert.equal(singleStacked.panelA.letter, '');
  assert.ok(singleStacked.panelB.y > singleStacked.panelA.y + singleStacked.panelA.h);
  assert.equal(formatPanelLetter(2, 'lower'), 'c');
});

test('buildPublicationSummaryData and drawPublicationFigureToCanvas render 3 panels with booktabs metrics & measurements', () => {
  const summary = buildPublicationSummaryData({
    complexId: '2HYY',
    complexTitle: 'ABL1 Kinase + Imatinib',
    ligandLabel: 'Imatinib (STI)',
    pose: { pose_id: 1, affinity_kcal: -11.42, cnn_score: 0.871, cnn_affinity_pk: 8.55, source_engine: 'vina' },
    dockingResult: { pipeline: 'AutoDock Vina' },
    interactions: [
      { kind: 'HydrogenBond', chain: 'A', res_seq: 318, res_name: 'MET', protein_atom: 'N', ligand_atom: 'N3', distance_angstrom: 2.94 },
      { kind: 'Hydrophobic', chain: 'A', res_seq: 256, res_name: 'VAL', protein_atom: 'CG1', ligand_atom: 'C12', distance_angstrom: 3.65 },
    ],
    measurements: [
      {
        measurement_id: 'dih_1',
        kind: 'dihedral',
        value: -62.4,
        unit: '°',
        label: '-62.4°',
        atoms: [
          { label: 'MET A:318.N' },
          { label: 'MET A:318.CA' },
          { label: 'MET A:318.C' },
          { label: 'THR A:319.N' },
        ],
      },
    ],
  });

  assert.ok(summary.metrics.some((m) => m.value.includes('-11.42 kcal/mol')));
  assert.ok(summary.metrics.some((m) => m.value.includes('1 H-Bond')));
  assert.equal(summary.tableRows[0].kind, 'Dihedral');
  assert.equal(summary.tableRows[0].value, '-62.4°');
  assert.equal(summary.tableRows[1].kind, 'H-Bond');
  assert.equal(summary.tableRows[1].value, '2.94 Å');

  const layout = resolvePublicationFigureLayout({
    presetId: 'acs_2col_300',
    layout: 'three_panel',
    includeFooter: true,
  });

  const drawnText = [];
  let drawnImages = 0;
  let strokedRules = 0;
  const mockCtx = {
    save() {},
    restore() {},
    fillRect() {},
    strokeRect() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    stroke() { strokedRules += 1; },
    drawImage() { drawnImages += 1; },
    fillText(t) { drawnText.push(String(t)); },
    measureText(t) { return { width: String(t).length * 9 }; },
  };

  drawPublicationFigureToCanvas(mockCtx, layout, {
    image3d: { width: 1200, height: 900 },
    image2d: { width: 800, height: 800 },
    title: '2HYY — Imatinib Binding Mode',
    subtitle: 'PDB 2HYY · -11.42 kcal/mol',
    panelATitle: '3D Binding Mode',
    panelBTitle: '2D Pocket Interactions',
    summaryData: summary,
    footerText: 'Generated with KITE Studio',
  });

  assert.equal(drawnImages, 2);
  assert.ok(strokedRules >= 3, 'booktabs top, mid, and bottom rules should be drawn');
  assert.ok(drawnText.includes('A'));
  assert.ok(drawnText.includes('B'));
  assert.ok(drawnText.includes('C'));
  assert.ok(drawnText.some((t) => t.includes('2HYY — Imatinib')));
  assert.ok(drawnText.includes('-62.4°'));
  assert.ok(drawnText.includes('2.94 Å'));
  assert.ok(drawnText.includes('Generated with KITE Studio'));
});

test('injectFigurePngDpi and encodeFigureTiff write exact 300/600 DPI journal metadata', () => {
  const png300 = injectFigurePngDpi(MINIMAL_1X1_PNG, 300);
  assert.equal(readPngPhysDpi(png300), 300);

  const png600 = injectFigurePngDpi(png300, 600);
  assert.equal(readPngPhysDpi(png600), 600);

  const rgba = new Uint8Array(4 * 3 * 4);
  for (let i = 0; i < 12; i += 1) {
    rgba[i * 4] = 11;
    rgba[i * 4 + 1] = 99;
    rgba[i * 4 + 2] = 206;
    rgba[i * 4 + 3] = 255;
  }
  const tiff = encodeFigureTiff(rgba, 4, 3, { dpi: 600 });
  const dv = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
  assert.equal(tiff[0], 0x49);
  assert.equal(tiff[1], 0x49);
  assert.equal(dv.getUint16(2, true), 42);
  assert.equal(dv.getUint16(8, true), 12); // 12 IFD entries
  // Verify pixel RGB tail matches (11, 99, 206)
  assert.equal(tiff[tiff.length - 3], 11);
  assert.equal(tiff[tiff.length - 2], 99);
  assert.equal(tiff[tiff.length - 1], 206);
});
