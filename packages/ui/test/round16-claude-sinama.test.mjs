// SPDX-License-Identifier: Apache-2.0
// Permanent regression suite for post-Claude Codex audit findings:
// T-6a (pre-run HETATM/cofactor transparency), T-6b (ligand coordinate mode & RunManifest audit),
// T-4/R-6 (Strip H honesty & stereo confirmation guard), T-5/R-5 (WORKING_DIR_ERROR code),
// C-03/C-04 (Interactions Rules & exceptions disclosure), and B-1/B-2/B-5/B-6/B-8 (four beta cards).

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { readWorkbenchAllSources } from './testSourceHelper.mjs';

import {
  KiteErrorCode,
  LigandCoordinateMode,
  createDefaultPrepConfig,
  normalizeDockingSpec,
} from '../../bridge/src/dockingConfig.js';
import { renderPocketHunterCardHtml } from '../src/panels/pocketHunterPanel.js';
import { renderTrustShieldCardHtml } from '../src/panels/trustShieldPanel.js';
import { renderHydrositeCardHtml } from '../src/panels/hydrositePanel.js';
import { renderMutationLabCardHtml } from '../src/panels/mutationLabPanel.js';

const ROOT = path.resolve(import.meta.dirname, '..', '..', '..');

test('dockingConfig exposes LigandCoordinateMode defaults and T-4/T-5 error codes', () => {
  assert.equal(LigandCoordinateMode.PreserveOriginal, 'preserve_original');
  assert.equal(LigandCoordinateMode.CenterInGridBox, 'center_in_grid_box');
  assert.equal(LigandCoordinateMode.AutoCenterIfOutsideBox, 'auto_center_if_outside_box');
  assert.equal(KiteErrorCode.WorkingDirError, 'WORKING_DIR_ERROR');
  assert.equal(KiteErrorCode.StereoDefiningHLoss, 'STEREO_DEFINING_H_LOSS');

  const prep = createDefaultPrepConfig();
  assert.equal(prep.ligand.coordinate_mode, 'preserve_original');
  assert.equal(prep.ligand.allow_lossy_stereo_h_strip, false);

  const spec = normalizeDockingSpec({
    complex_id: '5SD5_HWI',
    grid_box: { center: [1, 2, 3], size: [20, 20, 20] },
    prep: {
      ligand: {
        coordinateMode: 'center_in_grid_box',
        allowLossyStereoHStrip: true,
      },
    },
  });
  assert.equal(spec.prep.ligand.coordinate_mode, 'center_in_grid_box');
  assert.equal(spec.prep.ligand.allow_lossy_stereo_h_strip, true);
});

test('Four beta cards expose keyboard/mouse-accessible Validation & limits disclosures with prior-audit metrics', () => {
  const pocketHtml = renderPocketHunterCardHtml();
  assert.match(pocketHtml, /<details id="pocket-hunter-validation-details"/);
  assert.match(pocketHtml, /Validation &amp; limits \(prior audit\)/);
  assert.match(pocketHtml, /60\/100/);
  assert.match(pocketHtml, /25\/30 \(83\.3%\)/);
  assert.match(pocketHtml, /19\.12\.2026/);

  const trustHtml = renderTrustShieldCardHtml();
  assert.match(trustHtml, /<details id="trust-shield-validation-details"/);
  assert.match(trustHtml, /Spearman &rho; = 0\.84/);
  assert.match(trustHtml, /force-field energies/i);
  assert.match(trustHtml, /100\/100/);
  assert.match(trustHtml, /61\/100/);

  const hydroHtml = renderHydrositeCardHtml();
  assert.match(hydroHtml, /<details id="hydrosite-validation-details"/);
  assert.match(hydroHtml, /73\.3%/);
  assert.match(hydroHtml, /51\.2%/);
  assert.match(hydroHtml, /62\/90/);
  assert.match(hydroHtml, /130/);
  assert.match(hydroHtml, /62\.5%/);
  assert.match(hydroHtml, /63\.4%/);
  assert.match(hydroHtml, /66\.7%/);
  assert.match(hydroHtml, /\+0\.682/);
  assert.match(hydroHtml, /\+0\.673/);

  const mutHtml = renderMutationLabCardHtml();
  assert.match(mutHtml, /<details id="mutation-lab-validation-details"/);
  assert.match(mutHtml, /402/);
  assert.match(mutHtml, /Spearman &rho; = 0\.14/);
  assert.match(mutHtml, /pre-screening/i);
  assert.match(mutHtml, /not quantitative/i);
});

test('Workbench HTML exposes T-6a HETATM decisions, T-6b coord mode, T-4 Strip H/stereo controls, and C-03/04 rules disclosure', () => {
  const wbSrc = readWorkbenchAllSources();
  assert.match(wbSrc, /id="prep-het-decisions"/);
  assert.match(wbSrc, /id="prep-lig-coord-mode"/);
  assert.match(wbSrc, /value="preserve_original"/);
  assert.match(wbSrc, /value="center_in_grid_box"/);
  assert.match(wbSrc, /id="prep-lig-strip-h-note"/);
  assert.match(wbSrc, /id="prep-lig-allow-lossy-stereo-h"/);
  assert.match(wbSrc, /id="dock-stereo-confirm-box"/);
  assert.match(wbSrc, /id="interactions-rules-details"/);
  assert.match(wbSrc, /Rules &amp; exceptions/);
  assert.match(wbSrc, /D–H&middot;&middot;&middot;A &ge; 100&deg;/);
  assert.match(wbSrc, /R–D&middot;&middot;&middot;A &ge; 85&deg;/);
  assert.match(wbSrc, /0 heavy neighbors/);
  assert.match(wbSrc, /shared-metal/);
  assert.match(wbSrc, /1\.5–5\.5 &Aring;/);
  assert.match(wbSrc, /His is assumed neutral by default at pH 7\.4/);

  const projSrc = fs.readFileSync(path.join(ROOT, 'packages/ui/src/panels/projectPanel.js'), 'utf8');
  assert.match(projSrc, /input_prep_audit/);
  assert.match(projSrc, /ligand coord mode/);
  assert.match(projSrc, /HETATM audit/);
  assert.match(projSrc, /Lossy stereo-H strip confirmed/);
});
