// SPDX-License-Identifier: Apache-2.0
// Permanent Round 10 Post-Beta Regression Suite covering KS-57 JS 3D Topology & Studio Metal Pipeline:
// - `parsedComplexToPdbText` preserves `metal_atoms` (serial, chain, res_seq, res_name, atom_name, elem,
//   2-letter PDB metal column alignment `CA  `, exact crystal coordinates without double centroid shift)
// - `parseComplexToMolData` (`@kite-studio/studio-pathtracer`) decodes canonical `ParsedAtom` metal_atoms
//   in ligand-centered coordinates WITHOUT double centroid subtraction and WITHOUT mixing into ligandAtoms.

import test from 'node:test';
import assert from 'node:assert/strict';
import { parsedComplexToPdbText } from '../../scene/src/index.js';
import { fromParsedComplex } from '../../studio-pathtracer/src/molGeometry.js';

function makeSample4dfrParsedComplex() {
  // Real 4DFR CA B:161 crystal coords: (-0.163, 59.862, 58.649), serial 2576
  // Sample centroid: (18.0, 68.0, 42.0) -> centered metal coords: (-18.163, -8.138, 16.649)
  const centroid = [18.0, 68.0, 42.0];
  return {
    summary: {
      id: '4DFR',
      title: 'E. coli DHFR + Methotrexate (4DFR)',
      ligand_res: 'MTX',
      protein_atom_count: 1,
      ligand_atom_count: 1,
      chain_ids: ['B'],
      fnv1a_hex: 'c762b2f8',
    },
    centroid,
    protein_atoms: [
      {
        id: { model: 1, chain: 'B', res_seq: 93, ins_code: ' ', res_name: 'GLY', atom_name: 'CA', alt_loc: ' ' },
        serial: 700,
        x: 1.0,
        y: 2.0,
        z: 3.0,
        elem: 'C',
        is_hetatm: false,
      },
    ],
    ligand_atoms: [
      {
        id: { model: 1, chain: 'B', res_seq: 162, ins_code: ' ', res_name: 'MTX', atom_name: 'N1', alt_loc: ' ' },
        serial: 2577,
        x: -1.276,
        y: -2.899,
        z: 3.857,
        elem: 'N',
        is_hetatm: true,
      },
    ],
    metal_atoms: [
      {
        id: { model: 1, chain: 'B', res_seq: 161, ins_code: ' ', res_name: 'CA', atom_name: 'CA', alt_loc: ' ' },
        serial: 2576,
        x: -0.163 - centroid[0],
        y: 59.862 - centroid[1],
        z: 58.649 - centroid[2],
        elem: 'CA',
        is_hetatm: true,
      },
    ],
    helices: [],
    sheets: [],
  };
}

test('KS-57: parsedComplexToPdbText preserves CA B:161 (serial 2576) with exact PDB 2-letter metal alignment & crystal coords', () => {
  const pc = makeSample4dfrParsedComplex();
  const pdb = parsedComplexToPdbText(pc);
  const caLines = pdb.split(/\r?\n/).filter((l) => l.startsWith('HETATM') && l.includes('2576'));
  assert.equal(caLines.length, 1, 'KS-57: reconstructed PDB must emit CA B:161 HETATM line (serial 2576)');
  const line = caLines[0];
  assert.equal(line.slice(12, 16), 'CA  ', 'KS-57: 2-letter metal atom CA must occupy cols 13-16 left-aligned (`CA  `), not ` CA `');
  assert.equal(line.slice(17, 20).trim(), 'CA');
  assert.equal(line.slice(21, 22), 'B');
  assert.equal(line.slice(22, 26).trim(), '161');
  assert.equal(line.slice(76, 78).trim(), 'CA');
  const x = parseFloat(line.slice(30, 38));
  const y = parseFloat(line.slice(38, 46));
  const z = parseFloat(line.slice(46, 54));
  assert.ok(Math.abs(x - (-0.163)) < 1e-2, `x mismatch: ${x}`);
  assert.ok(Math.abs(y - 59.862) < 1e-2, `y mismatch: ${y}`);
  assert.ok(Math.abs(z - 58.649) < 1e-2, `z mismatch: ${z}`);
});

test('KS-57: Studio fromParsedComplex decodes canonical ParsedAtom metal_atoms without double centroid shift', () => {
  const pc = makeSample4dfrParsedComplex();
  const mol = fromParsedComplex(pc);
  assert.equal(mol.ligandAtoms.length, 1, 'ligandAtoms count must stay strictly MTX-only');
  assert.equal(mol.metalAtoms.length, 1, 'KS-57: Studio molData must include 1 metal atom');
  const m = mol.metalAtoms[0];
  assert.equal(m.chain, 'B', 'KS-57: metal chain must come from m.id.chain ("B"), not fallback "M"');
  assert.equal(m.resSeq, 161, 'KS-57: metal resSeq must come from m.id.res_seq (161), not fallback 1');
  assert.equal(m.resName, 'CA');
  assert.equal(m.name, 'CA');
  assert.equal(m.elem, 'CA');
  // Centered coords must NOT have centroid subtracted twice!
  assert.ok(Math.abs(m.x - (-0.163 - 18.0)) < 1e-3, `KS-57 metal x must stay single-centered, got ${m.x}`);
  assert.ok(Math.abs(m.y - (59.862 - 68.0)) < 1e-3, `KS-57 metal y must stay single-centered, got ${m.y}`);
  assert.ok(Math.abs(m.z - (58.649 - 42.0)) < 1e-3, `KS-57 metal z must stay single-centered, got ${m.z}`);

  // Passing an empty extraMetalAtoms=[] MUST NOT wipe out canonical parsedComplex.metal_atoms!
  const molEmptyOverride = fromParsedComplex(pc, []);
  assert.equal(molEmptyOverride.metalAtoms.length, 1, 'KS-57: empty extraMetalAtoms=[] must fall back to parsedComplex.metal_atoms');

  // Protein alpha-carbon CA (elem='C') MUST stay ' CA ' (cols 13-16) while Calcium ion CA (elem='CA') stays 'CA  '
  const pdb = parsedComplexToPdbText(pc);
  const glyCa = pdb.split(/\r?\n/).find((l) => l.startsWith('ATOM') && l.includes('GLY'));
  assert.ok(glyCa, 'protein GLY CA line must exist');
  assert.equal(glyCa.slice(12, 16), ' CA ', 'protein alpha-carbon CA must remain space-padded (` CA `) to stay distinct from Calcium ion (`CA  `)');
});
