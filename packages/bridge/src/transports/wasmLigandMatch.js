// SPDX-License-Identifier: Apache-2.0
// Authoritative ligand-record matching for the Browser WASM docking worker (`wasmDockWorker.js`).
//
// Prevents silent wrong-molecule substitution when main-thread collision suffixes (`dup`, `dup_2`,
// `dup_3`) shift inside a fresh worker registry that re-uploads only the single source file.

/**
 * Resolves the worker-local `ligand_id` corresponding to the exact molecule requested by the
 * main thread, verifying molecular content identity (`fnv1a_hex`, `formula`, `heavy_atom_count`)
 * and failing closed on missing, ambiguous, or mismatched records.
 *
 * @param {Array<object>} added Records returned by worker `upload_ligands`.
 * @param {object} ligandPayload Upload metadata (`itemIndex`, `expectedFnv1aHex`, `expectedFormula`, `expectedHeavyAtomCount`).
 * @param {string|null|undefined} requestedLigandId Main-thread `spec.ligand_id`.
 * @returns {string} Verified worker-local `ligand_id`.
 */
export function resolveWorkerLigandMatch(added, ligandPayload, requestedLigandId = null) {
  if (!Array.isArray(added) || added.length === 0) {
    const err = new Error('WASM docking worker upload_ligands produced no parsable ligand records');
    err.code = 'LIGAND_NOT_FOUND';
    err.field = 'ligandPayload';
    throw err;
  }

  let selected = null;
  const hasItemIndex =
    ligandPayload &&
    ligandPayload.itemIndex !== undefined &&
    ligandPayload.itemIndex !== null;

  if (hasItemIndex) {
    if (!Number.isInteger(ligandPayload.itemIndex) || ligandPayload.itemIndex < 0 || ligandPayload.itemIndex >= added.length) {
      const err = new Error(
        `WASM worker ligand itemIndex=${ligandPayload.itemIndex} out of range (uploaded ${added.length} record(s))`
      );
      err.code = 'LIGAND_IDENTITY_MISMATCH';
      err.field = 'ligandPayload.itemIndex';
      throw err;
    }
    // Authoritative record index within the original uploaded file ALWAYS wins over worker-local
    // collision-suffixed ligand_id strings.
    selected = added[ligandPayload.itemIndex];
  } else if (ligandPayload?.expectedFnv1aHex) {
    const matches = added.filter((it) => it?.fnv1a_hex === ligandPayload.expectedFnv1aHex);
    if (matches.length === 1) {
      selected = matches[0];
    } else if (matches.length > 1 && requestedLigandId) {
      const narrowed = matches.filter((it) => it?.ligand_id === requestedLigandId);
      if (narrowed.length === 1) {
        selected = narrowed[0];
      } else {
        const err = new Error(
          `Ambiguous WASM ligand upload: ${matches.length} records share digest ${ligandPayload.expectedFnv1aHex} without authoritative itemIndex`
        );
        err.code = 'AMBIGUOUS_LIGAND_UPLOAD';
        err.field = 'ligandPayload';
        throw err;
      }
    } else {
      const err = new Error(
        `WASM worker ligand digest ${ligandPayload.expectedFnv1aHex} not found uniquely in uploaded file (${matches.length} matches)`
      );
      err.code = 'LIGAND_IDENTITY_MISMATCH';
      err.field = 'ligandPayload.expectedFnv1aHex';
      throw err;
    }
  } else if (added.length === 1) {
    selected = added[0];
  } else {
    const err = new Error(
      `Ambiguous multi-record WASM ligand upload (${added.length} records) without authoritative itemIndex or content digest; refusing arbitrary fallback`
    );
    err.code = 'AMBIGUOUS_LIGAND_UPLOAD';
    err.field = 'ligandPayload';
    throw err;
  }

  if (!selected || !selected.ligand_id) {
    const err = new Error('WASM worker selected ligand record is missing ligand_id');
    err.code = 'LIGAND_IDENTITY_MISMATCH';
    err.field = 'ligandPayload';
    throw err;
  }

  if (ligandPayload?.expectedFnv1aHex && selected.fnv1a_hex !== ligandPayload.expectedFnv1aHex) {
    const err = new Error(
      `WASM worker ligand content digest mismatch for '${requestedLigandId || selected.ligand_id}': expected ${ligandPayload.expectedFnv1aHex}, got ${selected.fnv1a_hex}`
    );
    err.code = 'LIGAND_IDENTITY_MISMATCH';
    err.field = 'ligandPayload.expectedFnv1aHex';
    throw err;
  }

  if (ligandPayload?.expectedFormula && selected.formula && selected.formula !== ligandPayload.expectedFormula) {
    const err = new Error(
      `WASM worker ligand molecular formula mismatch for '${requestedLigandId || selected.ligand_id}': expected ${ligandPayload.expectedFormula}, got ${selected.formula}`
    );
    err.code = 'LIGAND_IDENTITY_MISMATCH';
    err.field = 'ligandPayload.expectedFormula';
    throw err;
  }

  if (
    Number.isInteger(ligandPayload?.expectedHeavyAtomCount) &&
    Number.isInteger(selected.heavy_atom_count) &&
    selected.heavy_atom_count !== ligandPayload.expectedHeavyAtomCount
  ) {
    const err = new Error(
      `WASM worker ligand heavy-atom count mismatch for '${requestedLigandId || selected.ligand_id}': expected ${ligandPayload.expectedHeavyAtomCount}, got ${selected.heavy_atom_count}`
    );
    err.code = 'LIGAND_IDENTITY_MISMATCH';
    err.field = 'ligandPayload.expectedHeavyAtomCount';
    throw err;
  }

  return selected.ligand_id;
}
