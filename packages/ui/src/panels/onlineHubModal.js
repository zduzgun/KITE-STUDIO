// SPDX-License-Identifier: Apache-2.0
// Topbar Modal: Live Online Scientific Database Hub (RCSB PDB · AlphaFold DB · PubChem 3D · ChEMBL).

function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export const MAX_QUICK_LIGAND_BATCH = 12;

export function looksLikeSmilesToken(token) {
  const q = String(token || '').trim();
  if (!q || /\s/.test(q) || /^\d+$/.test(q)) return false;
  if (
    q.startsWith('(+)-') ||
    q.startsWith('(-)-') ||
    q.startsWith('(±)-') ||
    q.startsWith('(R)-') ||
    q.startsWith('(S)-') ||
    q.startsWith('N-(') ||
    q.startsWith('2-(')
  ) {
    return false;
  }
  return (
    q.includes('=') ||
    q.includes('#') ||
    q.includes('[') ||
    q.includes('@') ||
    (q.includes('(') && q.includes(')') && /[cCNO]/.test(q) && !q.includes('-')) ||
    (q.includes('c') && q.includes('1'))
  );
}

/**
 * Classifies whether a single Quick Fetch token is a protein receptor identifier
 * (RCSB PDB 4-char ID or UniProt / AlphaFold DB accession). Never misclassifies
 * numeric PubChem CIDs (e.g. `5291`) or organic ring SMILES (e.g. `C1CCC1`).
 */
export function classifyQuickFetchStructure(token) {
  const raw = String(token || '').trim();
  if (!raw) return null;

  // Explicit ligand prefixes always route to PubChem/ligand
  if (/^(?:pubchem|cid|smiles)\s*:/i.test(raw)) return null;

  // Explicit RCSB PDB prefix (`pdb:3sre`, `rcsb:2HYY`, `pdb 3sre`, `pdb_00003sre`)
  const expPdb =
    raw.match(/^(?:pdb|rcsb)\s*[:\s]\s*([1-9][A-Za-z0-9]{3})$/i) ||
    raw.match(/^pdb_0000([1-9][A-Za-z0-9]{3})$/i);
  if (expPdb && /[A-Za-z]/.test(expPdb[1])) {
    return { source: 'pdb', query: expPdb[1].toUpperCase() };
  }

  // Explicit AlphaFold / UniProt prefix (`af:P00519`, `AF-P00519-F1`, `alphafold:P00519`, `uniprot:Q9Y233`)
  const expAf =
    raw.match(/^(?:af|alphafold|uniprot)\s*[:\s]\s*([A-Za-z0-9_-]{6,24})$/i) ||
    raw.match(/^AF-([A-Za-z0-9]{6,10})(?:-F\d+.*)?$/i);
  if (expAf) {
    const cleaned = expAf[1]
      .replace(/^AF-/i, '')
      .replace(/-F\d+.*$/i, '')
      .toUpperCase();
    if (/^[A-Z0-9]{6,10}$/.test(cleaned)) {
      return { source: 'alphafold', query: cleaned };
    }
  }

  // Bare 4-character RCSB PDB ID (`3sre`, `2HYY`, `1M17`) — must contain at least one letter so CIDs like `5291` stay ligands
  if (/^[1-9][A-Za-z0-9]{3}$/.test(raw) && /[A-Za-z]/.test(raw)) {
    return { source: 'pdb', query: raw.toUpperCase() };
  }

  // Bare 6- or 10-character UniProt accession (`P00519`, `Q9Y233`, `O15530`, `A0A024RBG1`)
  const uniprotRe =
    /^(?:[OPQ][0-9][A-Z0-9]{3}[0-9]|[A-NR-Z][0-9][A-Z][A-Z0-9]{2}[0-9](?:[A-Z][A-Z0-9]{2}[0-9])?)$/i;
  if (
    uniprotRe.test(raw) &&
    !looksLikeSmilesToken(raw) &&
    !/^[CNOSPFBI][1-9][CNOSPFBI]{2,3}[1-9]$/i.test(raw)
  ) {
    return { source: 'alphafold', query: raw.toUpperCase() };
  }

  return null;
}

/**
 * Parses one or more quick ligand queries (separated by `;` or newlines — never commas,
 * preserving IUPAC names like `2,4-dichlorophenol`). Also supports Daylight `.smi`
 * `<SMILES><space/tab><Label>` lines when the first token is unambiguously SMILES.
 */
export function parseQuickLigandQueries(rawText, { maxEntries = MAX_QUICK_LIGAND_BATCH } = {}) {
  const parts = String(rawText || '')
    .split(/[;\r\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const entries = [];
  const seen = new Set();
  let truncatedCount = 0;

  for (const part of parts) {
    const wsMatch = part.match(/^(\S+)\s+(.+)$/);
    let query = part;
    let query_kind = 'auto';
    let label = null;
    if (wsMatch && looksLikeSmilesToken(wsMatch[1])) {
      query = wsMatch[1].trim();
      query_kind = 'smiles';
      label = wsMatch[2].trim();
    } else if (looksLikeSmilesToken(part)) {
      query_kind = 'smiles';
    }
    const dedupKey = `${query_kind}:${query.toLowerCase()}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    if (entries.length >= maxEntries) {
      truncatedCount += 1;
      continue;
    }
    entries.push(label ? { query, query_kind, label } : { query, query_kind });
  }
  return { entries, truncatedCount };
}

/**
 * Unified Quick Fetch 3D parser for Tab 1 Step 1 supporting RCSB PDB IDs (`3sre`),
 * AlphaFold / UniProt IDs (`P00519`, `AF-P00918-F1`), Drug Names (`Dasatinib`),
 * PubChem CIDs (`5291`), and SMILES — even mixed in one semicolon/newline query (`3sre; Imatinib`).
 */
export function parseQuickFetchQueries(rawText, { maxEntries = MAX_QUICK_LIGAND_BATCH } = {}) {
  const parts = String(rawText || '')
    .split(/[;\r\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const entries = [];
  const seen = new Set();
  let truncatedCount = 0;

  for (const part of parts) {
    const structureHit = classifyQuickFetchStructure(part);
    if (structureHit) {
      const dedupKey = `structure:${structureHit.source}:${structureHit.query.toLowerCase()}`;
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);
      if (entries.length >= maxEntries) {
        truncatedCount += 1;
        continue;
      }
      entries.push({
        target_kind: 'structure',
        source: structureHit.source,
        query: structureHit.query,
      });
      continue;
    }

    // Handle explicit ligand override prefixes (`pubchem:X`, `cid:5291`, `smiles:CCO`)
    let cleanedPart = part;
    let forcedKind = null;
    const prefixMatch = part.match(/^(pubchem|cid|smiles)\s*:\s*(.+)$/i);
    if (prefixMatch) {
      cleanedPart = prefixMatch[2].trim();
      forcedKind = prefixMatch[1].toLowerCase() === 'smiles' ? 'smiles' : 'auto';
    }
    if (!cleanedPart) continue;

    const wsMatch = cleanedPart.match(/^(\S+)\s+(.+)$/);
    let query = cleanedPart;
    let query_kind = forcedKind || 'auto';
    let label = null;
    if (!forcedKind && wsMatch && looksLikeSmilesToken(wsMatch[1])) {
      query = wsMatch[1].trim();
      query_kind = 'smiles';
      label = wsMatch[2].trim();
    } else if (!forcedKind && looksLikeSmilesToken(cleanedPart)) {
      query_kind = 'smiles';
    }
    const dedupKey = `ligand:${query_kind}:${query.toLowerCase()}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    if (entries.length >= maxEntries) {
      truncatedCount += 1;
      continue;
    }
    entries.push(
      label
        ? { target_kind: 'ligand', query, query_kind, label }
        : { target_kind: 'ligand', query, query_kind }
    );
  }
  return { entries, truncatedCount };
}

export function renderOnlineHubModalHtml() {
  return `
    <div id="online-hub-backdrop" style="display:none;position:fixed;inset:0;z-index:1200;background:rgba(15,23,42,0.42);align-items:center;justify-content:center;padding:16px">
      <div role="dialog" aria-modal="true" aria-label="Online Scientific Database Hub" style="background:#fff;border:1px solid #cbd5e1;border-radius:10px;width:min(680px,96vw);max-height:86vh;display:flex;flex-direction:column;box-shadow:0 20px 50px rgba(15,23,42,0.22);overflow:hidden">
        <div style="display:flex;align-items:center;justify-content:space-between;padding:12px 16px;border-bottom:1px solid #e2e8f0;background:#f8fafc">
          <div>
            <div style="font-size:14px;font-weight:700;color:#0f172a">Online Scientific Database Hub</div>
            <div style="font-size:11px;color:#64748b">Direct HTTPS fetch from RCSB PDB · AlphaFold DB · PubChem 3D · ChEMBL Bioactives</div>
          </div>
          <button type="button" id="btn-online-hub-close" class="kite-btn sm">Close</button>
        </div>
        <div style="display:flex;gap:6px;padding:10px 16px;border-bottom:1px solid #e2e8f0;background:#fff">
          <button type="button" class="kite-chip active" data-hub-tab="pdb">RCSB PDB</button>
          <button type="button" class="kite-chip" data-hub-tab="alphafold">AlphaFold DB</button>
          <button type="button" class="kite-chip" data-hub-tab="pubchem">PubChem 3D</button>
          <button type="button" class="kite-chip" data-hub-tab="chembl">ChEMBL Actives</button>
        </div>
        <div style="padding:14px 16px;overflow-y:auto;flex:1">
          <div data-hub-pane="pdb">
            <label class="kite-label" for="hub-pdb-input">4-Character RCSB PDB ID</label>
            <div style="display:flex;gap:8px;margin-top:4px">
              <input id="hub-pdb-input" class="kite-text-input mono" type="text" maxlength="4" placeholder="e.g. 7L10, 6LU7, 1M17" style="flex:1" />
              <button type="button" id="btn-hub-pdb-fetch" class="kite-btn primary">Fetch &amp; Load</button>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;font-size:11px;color:#64748b">
              <span>Quick examples:</span>
              <button type="button" class="kite-btn sm hub-quick-pdb" data-q="1M17">1M17 (EGFR)</button>
              <button type="button" class="kite-btn sm hub-quick-pdb" data-q="3HS4">3HS4 (hCA II)</button>
              <button type="button" class="kite-btn sm hub-quick-pdb" data-q="6LU7">6LU7 (Mpro)</button>
            </div>
          </div>

          <div data-hub-pane="alphafold" style="display:none">
            <label class="kite-label" for="hub-af-input">UniProt Accession ID (auto-colors surface by pLDDT confidence)</label>
            <div style="display:flex;gap:8px;margin-top:4px">
              <input id="hub-af-input" class="kite-text-input mono" type="text" maxlength="16" placeholder="e.g. P00519 (ABL1), P00918 (CA2)" style="flex:1" />
              <button type="button" id="btn-hub-af-fetch" class="kite-btn primary">Fetch AlphaFold</button>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;font-size:11px;color:#64748b">
              <span>Quick examples:</span>
              <button type="button" class="kite-btn sm hub-quick-af" data-q="P00519">P00519 (ABL1)</button>
              <button type="button" class="kite-btn sm hub-quick-af" data-q="P00918">P00918 (hCA II)</button>
              <button type="button" class="kite-btn sm hub-quick-af" data-q="P00533">P00533 (EGFR)</button>
            </div>
          </div>

          <div data-hub-pane="pubchem" style="display:none">
            <label class="kite-label" for="hub-pc-input">Drug Name, PubChem CID, or SMILES (imports 3D .sdf directly into Ligand Library)</label>
            <div style="display:flex;gap:8px;margin-top:4px">
              <input id="hub-pc-input" class="kite-text-input" type="text" placeholder="e.g. Imatinib, Osimertinib, 5291, or CC(=O)Oc1ccccc1C(=O)O" style="flex:1" />
              <button type="button" id="btn-hub-pc-fetch" class="kite-btn primary">Fetch 3D Ligand</button>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;font-size:11px;color:#64748b">
              <span>Quick drugs:</span>
              <button type="button" class="kite-btn sm hub-quick-pc" data-q="Imatinib">Imatinib</button>
              <button type="button" class="kite-btn sm hub-quick-pc" data-q="Dasatinib">Dasatinib</button>
              <button type="button" class="kite-btn sm hub-quick-pc" data-q="Nilotinib">Nilotinib</button>
              <button type="button" class="kite-btn sm hub-quick-pc" data-q="Acetazolamide">Acetazolamide</button>
            </div>
          </div>

          <div data-hub-pane="chembl" style="display:none">
            <label class="kite-label" for="hub-ch-input">Target Gene / Name or ChEMBL Target ID (fetches potent IC50 / Ki / Kd actives)</label>
            <div style="display:flex;gap:8px;margin-top:4px">
              <input id="hub-ch-input" class="kite-text-input" type="text" placeholder="e.g. ABL1, EGFR, CA2, CHEMBL1862" style="flex:1" />
              <button type="button" id="btn-hub-ch-search" class="kite-btn primary">Search ChEMBL</button>
            </div>
            <div id="hub-chembl-results" style="margin-top:10px"></div>
          </div>

          <div id="hub-status-box" style="margin-top:12px;font-size:11.5px;min-height:20px"></div>
        </div>
      </div>
    </div>
  `;
}

export function createOnlineHubController({
  root,
  onFetchStructure,
  onFetchLigand,
  onSearchChembl,
}) {
  const backdrop = root.querySelector('#online-hub-backdrop');
  const closeBtn = root.querySelector('#btn-online-hub-close');
  const statusBox = root.querySelector('#hub-status-box');
  const pdbInput = root.querySelector('#hub-pdb-input');
  const afInput = root.querySelector('#hub-af-input');
  const pcInput = root.querySelector('#hub-pc-input');
  const chInput = root.querySelector('#hub-ch-input');
  const chemblResults = root.querySelector('#hub-chembl-results');

  let activeTab = 'pdb';
  let busy = false;
  let lastChembl = null;
  let autoCloseTimer = null;

  function cancelAutoClose() {
    if (autoCloseTimer) {
      clearTimeout(autoCloseTimer);
      autoCloseTimer = null;
    }
  }

  function setStatus(msg, kind = 'info') {
    if (!statusBox) return;
    const color =
      kind === 'error'
        ? '#b91c1c'
        : kind === 'warn'
          ? '#b45309'
          : kind === 'ok'
            ? '#15803d'
            : '#334155';
    statusBox.innerHTML = msg ? `<div style="color:${color};font-weight:500">${esc(msg)}</div>` : '';
  }

  function setTab(tab) {
    cancelAutoClose();
    activeTab = tab;
    backdrop?.querySelectorAll('[data-hub-tab]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-hub-tab') === tab);
    });
    backdrop?.querySelectorAll('[data-hub-pane]').forEach((pane) => {
      pane.style.display = pane.getAttribute('data-hub-pane') === tab ? 'block' : 'none';
    });
    setStatus('');
  }

  function open(tab = null) {
    cancelAutoClose();
    if (tab) setTab(tab);
    if (backdrop) backdrop.style.display = 'flex';
  }

  function close() {
    cancelAutoClose();
    if (backdrop) backdrop.style.display = 'none';
  }

  backdrop?.querySelectorAll('[data-hub-tab]').forEach((btn) => {
    btn.addEventListener('click', () => setTab(btn.getAttribute('data-hub-tab')));
  });
  closeBtn?.addEventListener('click', close);
  backdrop?.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });

  backdrop?.querySelectorAll('.hub-quick-pdb').forEach((b) => {
    b.addEventListener('click', () => {
      if (pdbInput) pdbInput.value = b.getAttribute('data-q') || '';
    });
  });
  backdrop?.querySelectorAll('.hub-quick-af').forEach((b) => {
    b.addEventListener('click', () => {
      if (afInput) afInput.value = b.getAttribute('data-q') || '';
    });
  });
  backdrop?.querySelectorAll('.hub-quick-pc').forEach((b) => {
    b.addEventListener('click', () => {
      if (pcInput) pcInput.value = b.getAttribute('data-q') || '';
    });
  });

  async function doStructureFetch(source, query) {
    if (busy || !query.trim()) return;
    cancelAutoClose();
    const startTab = activeTab;
    busy = true;
    setStatus(`Fetching ${query.trim()} from ${source === 'alphafold' ? 'AlphaFold DB' : 'RCSB PDB'}...`);
    try {
      const rep = await onFetchStructure?.({ source, query: query.trim() });
      if (rep) {
        setStatus(`✓ Loaded ${rep.resolved_id} (${rep.title}) in ${rep.compute_ms} ms.`, 'ok');
        autoCloseTimer = setTimeout(() => {
          autoCloseTimer = null;
          if (activeTab === startTab) close();
        }, 550);
      }
    } catch (err) {
      setStatus(err?.message || String(err), 'error');
    } finally {
      busy = false;
    }
  }

  async function doPubchemFetch() {
    const q = (pcInput?.value || '').trim();
    if (busy || !q) return;
    const { entries } = parseQuickLigandQueries(q, { maxEntries: 1 });
    const req = entries[0] || { query_kind: 'auto', query: q };
    busy = true;
    setStatus(`Downloading 3D conformer for "${req.label || req.query}" from PubChem...`);
    try {
      const rep = await onFetchLigand?.(req);
      if (rep) {
        if (rep.is_3d_conformer) {
          setStatus(
            `✓ Added ${rep.added_count} ligand (3D conformer) to Docking Library in ${rep.compute_ms} ms.`,
            'ok',
          );
        } else {
          setStatus(
            `⚠ Added ${rep.added_count} ligand as 2D fallback (flat Z=0 coords) in ${rep.compute_ms} ms — PubChem had no 3D conformer; convert to 3D before docking for accurate bond geometry.`,
            'warn',
          );
        }
      }
    } catch (err) {
      setStatus(err?.message || String(err), 'error');
    } finally {
      busy = false;
    }
  }

  async function doChemblSearch() {
    const q = (chInput?.value || '').trim();
    if (busy || !q) return;
    busy = true;
    setStatus(`Searching ChEMBL bioactivities for "${q}"...`);
    try {
      const rep = await onSearchChembl?.({ query: q, limit: 12 });
      lastChembl = rep;
      renderChemblTable(rep);
      setStatus(
        `✓ Found ${rep?.compounds?.length || 0} potent actives for ${rep?.target_chembl_id} (${rep?.target_name}).`,
        'ok',
      );
    } catch (err) {
      setStatus(err?.message || String(err), 'error');
    } finally {
      busy = false;
    }
  }

  backdrop?.querySelector('#btn-hub-pdb-fetch')?.addEventListener('click', () => {
    void doStructureFetch('rcsb_pdb', pdbInput?.value || '');
  });
  pdbInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void doStructureFetch('rcsb_pdb', pdbInput.value || '');
    }
  });
  backdrop?.querySelector('#btn-hub-af-fetch')?.addEventListener('click', () => {
    void doStructureFetch('alphafold', afInput?.value || '');
  });
  afInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void doStructureFetch('alphafold', afInput.value || '');
    }
  });
  backdrop?.querySelector('#btn-hub-pc-fetch')?.addEventListener('click', () => {
    void doPubchemFetch();
  });
  pcInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void doPubchemFetch();
    }
  });
  backdrop?.querySelector('#btn-hub-ch-search')?.addEventListener('click', () => {
    void doChemblSearch();
  });
  chInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void doChemblSearch();
    }
  });

  function renderChemblTable(rep) {
    if (!chemblResults) return;
    const rows = Array.isArray(rep?.compounds) ? rep.compounds : [];
    if (rows.length === 0) {
      chemblResults.innerHTML = '<div class="kite-muted" style="font-size:11px">No potent bioactives (pChEMBL ≥ 6.0) found.</div>';
      return;
    }
    chemblResults.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
        <span style="font-size:11px;color:#334155"><strong>${esc(rep.target_chembl_id)}</strong> · ${esc(rep.target_name)} (${esc(rep.organism)})</span>
        <button type="button" id="btn-hub-ch-import-top" class="kite-btn sm primary">Import Top 5 (3D → Library)</button>
      </div>
      <div style="max-height:220px;overflow-y:auto;border:1px solid #e2e8f0;border-radius:6px">
        <table class="kite-table" style="font-size:11px">
          <thead><tr><th>Compound</th><th>Type</th><th class="num">nM</th><th class="num">pChEMBL</th><th>Action</th></tr></thead>
          <tbody>
            ${rows
              .map(
                (c, i) => `
                  <tr>
                    <td><strong>${esc(c.pref_name)}</strong> <span style="color:#64748b;font-size:10px">${esc(c.molecule_chembl_id)}</span></td>
                    <td>${esc(c.standard_type)}</td>
                    <td class="num">${Number(c.standard_value_nm).toFixed(1)}</td>
                    <td class="num" style="font-weight:700;color:#15803d">${Number(c.pchembl_value).toFixed(2)}</td>
                    <td><button type="button" class="kite-btn sm hub-ch-import-one" data-idx="${i}">+ 3D</button></td>
                  </tr>
                `,
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;

    chemblResults.querySelectorAll('.hub-ch-import-one').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const c = rows[Number(btn.getAttribute('data-idx'))];
        if (!c || busy) return;
        busy = true;
        btn.disabled = true;
        btn.textContent = '...';
        try {
          const rep = await onFetchLigand?.({
            query_kind: 'smiles',
            query: c.canonical_smiles,
            label: c.pref_name || c.molecule_chembl_id,
          });
          if (rep?.is_3d_conformer) {
            btn.textContent = '✓ 3D';
            setStatus(`✓ Imported ${c.pref_name} (3D SDF) into Docking Ligand Library.`, 'ok');
          } else {
            btn.textContent = '2D';
            setStatus(
              `⚠ Imported ${c.pref_name} as 2D fallback (flat Z=0 coords) — PubChem had no 3D conformer; convert to 3D before docking.`,
              'warn',
            );
          }
        } catch (err) {
          btn.disabled = false;
          btn.textContent = 'Retry';
          setStatus(err?.message || String(err), 'error');
        } finally {
          busy = false;
        }
      });
    });

    chemblResults.querySelector('#btn-hub-ch-import-top')?.addEventListener('click', async () => {
      if (busy) return;
      const topBtn = chemblResults.querySelector('#btn-hub-ch-import-top');
      const targets = rows.slice(0, 5);
      busy = true;
      if (topBtn) topBtn.disabled = true;
      let added3d = 0;
      let added2d = 0;
      let failed = 0;
      let lastErr = '';
      for (let idx = 0; idx < targets.length; idx += 1) {
        const c = targets[idx];
        const rowBtn = chemblResults.querySelector(`.hub-ch-import-one[data-idx="${idx}"]`);
        setStatus(`Importing ${c.pref_name} (${idx + 1}/${targets.length}) via PubChem 3D...`);
        try {
          const rep = await onFetchLigand?.({
            query_kind: 'smiles',
            query: c.canonical_smiles,
            label: c.pref_name || c.molecule_chembl_id,
          });
          if (rep?.is_3d_conformer) {
            added3d += 1;
            if (rowBtn) {
              rowBtn.disabled = true;
              rowBtn.textContent = '✓ 3D';
            }
          } else {
            added2d += 1;
            if (rowBtn) {
              rowBtn.disabled = true;
              rowBtn.textContent = '2D';
            }
          }
        } catch (err) {
          failed += 1;
          lastErr = err?.message || String(err);
          if (rowBtn) {
            rowBtn.disabled = false;
            rowBtn.textContent = 'Retry';
          }
        }
      }
      busy = false;
      if (topBtn) topBtn.disabled = false;
      const totalAdded = added3d + added2d;
      if (totalAdded === 0) {
        setStatus(`Failed to import ChEMBL actives (0/${targets.length}): ${lastErr || 'PubChem fetch error'}`, 'error');
      } else if (added2d > 0 || failed > 0) {
        setStatus(
          `⚠ Imported ${totalAdded}/${targets.length} ChEMBL actives (${added3d} 3D, ${added2d} 2D fallback, ${failed} failed).`,
          'warn',
        );
      } else {
        setStatus(`✓ Imported ${added3d}/${targets.length} ChEMBL actives (3D SDF) into Docking Ligand Library.`, 'ok');
      }
    });
  }

  return { open, close, setTab, getLastChembl: () => lastChembl };
}
