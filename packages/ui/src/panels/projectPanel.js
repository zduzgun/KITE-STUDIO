function shortSha(sha, len = 12) {
  const s = String(sha || '').trim();
  if (!s) return '—';
  return s.length > len ? `${s.slice(0, len)}...` : s;
}

export function formatGradeMeta(grade) {
  const g = String(grade || '').trim().toLowerCase();
  if (g === 'exact_deterministic') {
    return { label: 'Exact Deterministic (CPU)', cls: 'ok' };
  }
  if (g === 'cpu_seeded') {
    return { label: 'CPU Seeded', cls: 'ok' };
  }
  if (g === 'mixed_cpu_gpu_seeded') {
    return { label: 'CPU Docking + GPU Affinity (Seeded)', cls: 'accent' };
  }
  if (g === 'gpu_stochastic_seeded') {
    return { label: 'GPU Stochastic Seeded', cls: 'accent' };
  }
  if (g === 'external_unpinned') {
    return { label: 'External Unpinned', cls: 'warn' };
  }
  return { label: 'Device Unknown (Seeded)', cls: 'warn' };
}

function formatBytesSummary(bytes) {
  const n = Number(bytes || 0);
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MiB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KiB`;
  return `${n} B`;
}

export function renderProjectTopbarControlsHtml({ desktopOnly = '' } = {}) {
  return `
          <div class="kite-project-toolbar kite-topbar-menu-wrap"${desktopOnly}>
            <button id="btn-project-menu" data-tour-id="topbar.projectMenu" data-topbar-menu-trigger="project-menu-pop" class="kite-btn sm kite-topbar-menu-trigger" type="button" aria-haspopup="menu" aria-expanded="false" title="Open/Save .kiteproj bundles &amp; inspect SHA-256 RunManifests">Project <span class="kite-caret" aria-hidden="true">▾</span></button>
            <input id="input-project-file" type="file" accept=".kiteproj" style="display:none" />
            <div id="project-menu-pop" class="kite-topbar-menu" role="menu" hidden>
              <button id="btn-open-project" class="kite-topbar-menu-item" role="menuitem" type="button" title="Open signed .kiteproj reproducibility bundle">
                <span class="kite-menu-item-title">Open .kiteproj</span>
                <span class="kite-menu-item-sub">Restore saved workspace bundle</span>
              </button>
              <button id="btn-save-project" class="kite-topbar-menu-item" role="menuitem" type="button" title="Save signed .kiteproj reproducibility bundle">
                <span class="kite-menu-item-title">Save .kiteproj</span>
                <span class="kite-menu-item-sub">Archive structures, poses &amp; views</span>
              </button>
              <div class="kite-topbar-menu-sep" role="separator"></div>
              <button id="btn-project-audit" class="kite-topbar-menu-item" role="menuitem" type="button" title="Inspect SHA-256 RunManifests &amp; bundle integrity">
                <span class="kite-menu-item-title">RunManifest</span>
                <span class="kite-menu-item-sub">Inspect SHA-256 provenance audit</span>
              </button>
              <div class="kite-topbar-menu-sep" role="separator"></div>
              <button id="btn-menu-tour-t0" class="kite-topbar-menu-item" role="menuitem" type="button" data-welcome-tour="t0-quick-tour" title="Start 90-second Guided Virtual-Cursor Tour on 3HTB">
                <span class="kite-menu-item-title">&#9654; T0: 90s Quick Tour (3HTB)</span>
                <span class="kite-menu-item-sub">Hands-free cursor tour across 3D, 2D &amp; Studio</span>
              </button>
              <button id="btn-menu-tour-t1" class="kite-topbar-menu-item" role="menuitem" type="button" data-welcome-tour="t1-live-docking" title="Start Live AutoDock Vina Redocking &amp; Pose Trust Guided Tutorial">
                <span class="kite-menu-item-title">&#9654; T1: Live Vina Docking &amp; Pose Trust</span>
                <span class="kite-menu-item-sub">Run real Vina redocking + 7 physical checks</span>
              </button>
              <button id="btn-menu-tour-t2" class="kite-topbar-menu-item" role="menuitem" type="button" data-welcome-tour="t2-ph74-chemistry" title="Start pH 7.4 Ionization &amp; Receptor Chemistry Audit Tutorial on 4DFR">
                <span class="kite-menu-item-title">&#9654; T2: Chemistry &amp; pH 7.4 Audit (4DFR)</span>
                <span class="kite-menu-item-sub">Inspect Net -2 ionization &amp; 33-atom PEOE audit</span>
              </button>
              <button id="btn-menu-tour-t3" class="kite-topbar-menu-item" role="menuitem" type="button" data-welcome-tour="t3-publication-figure" title="Start Binding Pocket to Publication Figure &amp; Methods Tutorial on 2HYY">
                <span class="kite-menu-item-title">&#9654; T3: Publication Figure &amp; Methods (2HYY)</span>
                <span class="kite-menu-item-sub">MET318 hinge, 2D SVG, SES, Studio &amp; BibTeX</span>
              </button>
              <button id="btn-menu-tour-t4" class="kite-topbar-menu-item" role="menuitem" type="button" data-welcome-tour="t4-virtual-screening" title="Start Virtual Screening, Hit Triage, Booktabs &amp; Tab 5 Affinity Tutorial">
                <span class="kite-menu-item-title">&#9654; T4: Hit Triage, Booktabs &amp; Tab 5 Affinity</span>
                <span class="kite-menu-item-sub">Pose Trust filter, LaTeX &amp; live Rust ROC-AUC</span>
              </button>
              <button id="btn-menu-tour-t5" class="kite-topbar-menu-item" role="menuitem" type="button" data-welcome-tour="t5-md-trajectory" title="Start Interactive Molecular Dynamics Trajectory Analysis Tutorial (60 frames, 3.0 ns)">
                <span class="kite-menu-item-title">&#9654; T5: MD Trajectory Analysis (3HTB 3 ns)</span>
                <span class="kite-menu-item-sub">Live Rust RMSD, 3D RMSF, SID &amp; GROMOS clusters</span>
              </button>
              <button id="btn-menu-tour-t6" class="kite-topbar-menu-item" role="menuitem" type="button" data-welcome-tour="t6-reproducible-science" title="Start Reproducible KITE Script &amp; .kiteproj RunManifest Tutorial">
                <span class="kite-menu-item-title">&#9654; T6: KITE Script &amp; .kiteproj</span>
                <span class="kite-menu-item-sub">Selection script, offline SMILES→3D &amp; SHA-256</span>
              </button>
              <button id="btn-menu-tour-t7" class="kite-topbar-menu-item" role="menuitem" type="button" data-welcome-tour="t7-md-movie" title="Start MD Movie &amp; Multi-Shot Storyboard Guided Tutorial">
                <span class="kite-menu-item-title">&#9654; T7: MD Movie &amp; Storyboard</span>
                <span class="kite-menu-item-sub">Multi-shot camera, live preview &amp; watermarked clip</span>
              </button>
              <div class="kite-topbar-menu-sep" role="separator"></div>
              <button id="btn-clear-workspace" class="kite-topbar-menu-item kite-topbar-menu-danger" role="menuitem" type="button" title="Clear Scene — remove all loaded PDBs, ligands, docking poses, MD sessions &amp; overlays">
                <span class="kite-menu-item-title">Clear Scene</span>
                <span class="kite-menu-item-sub">Remove all PDBs, ligands, poses &amp; reset view</span>
              </button>
            </div>
          </div>`;
}

export function renderProjectModalHtml({ desktopOnly = '' } = {}) {
  return `
      <div id="project-audit-modal" class="kite-modal-backdrop"${desktopOnly} style="display:none" role="dialog" aria-modal="true" aria-labelledby="project-modal-title">
        <div class="kite-modal-dialog">
          <div class="kite-modal-header">
            <div class="kite-modal-title-wrap">
              <h2 id="project-modal-title" class="kite-modal-title">SHA-256 Verified Project (.kiteproj) &amp; RunManifest Audit</h2>
              <span class="kite-badge" id="project-integrity-badge">Session Unsaved</span>
            </div>
            <button id="btn-close-project-modal" class="kite-btn sm" type="button" aria-label="Close RunManifest Audit">Close</button>
          </div>

          <div class="kite-modal-body">
            <section class="kite-card">
              <div class="kite-card-header">
                <span class="kite-card-title">Bundle Capture &amp; Storage Policy</span>
                <span class="kite-mono-meta" id="project-counts-meta">0 runs · 0 ligands · 0 MD · 0 provenance</span>
              </div>
              <div class="kite-prep-grid" style="margin-bottom:6px;">
                <div class="kite-field">
                  <label for="project-title-input">Project Title</label>
                  <input id="project-title-input" class="kite-text-input" type="text" value="KITE Studio Session" placeholder="Project bundle title" />
                </div>
                <div class="kite-field">
                  <label for="project-md-policy">MD Trajectory Policy</label>
                  <select id="project-md-policy" class="kite-select-sm">
                    <option value="auto_threshold" selected>Auto (embed &le; 64 MiB, external &gt; 64 MiB)</option>
                    <option value="always_embed">Always Embed Trajectory</option>
                    <option value="external_ref_only">External File Ref + Cached Report</option>
                  </select>
                </div>
              </div>
              <div class="kite-field" style="margin-bottom:8px;">
                <label for="project-notes-input">Notes / Reproducibility Log (optional)</label>
                <input id="project-notes-input" class="kite-text-input" type="text" placeholder="e.g. Apex+ + Boltz-2 redock benchmark (seed 42)" />
              </div>
              <div class="kite-action-row">
                <button id="btn-modal-save-project" class="kite-btn primary sm" type="button">Save .kiteproj</button>
                <button id="btn-modal-open-project" class="kite-btn sm" type="button">Open .kiteproj</button>
              </div>
            </section>

            <section class="kite-card" id="project-integrity-section">
              <div class="kite-card-header">
                <span class="kite-card-title">SHA-256 Archive Integrity &amp; Host Environment</span>
                <span class="kite-mono-meta" id="project-manifest-sha">manifest: unsaved</span>
              </div>
              <div id="project-integrity-body" class="kite-callout">
                Save or open a signed <code>.kiteproj</code> bundle to verify manifest SHA-256, content-addressed blobs, and host binary/fixture parity.
              </div>
            </section>

            <section class="kite-card">
              <div class="kite-card-header">
                <span class="kite-card-title">Cryptographic RunManifests</span>
                <span class="kite-badge" id="project-runs-badge">0 runs</span>
              </div>
              <div id="project-run-manifests-list" class="kite-run-manifest-list">
                <div class="kite-empty-row">Run docking or open a signed <code>.kiteproj</code> bundle to inspect per-run SHA-256 provenance digests.</div>
              </div>
            </section>
          </div>
        </div>
      </div>`;
}

export function bindProjectPanel({
  mount,
  transportKind,
  escapeHtml,
  onSaveProject,
  onOpenProject,
  onRequestProjectAudit,
  onClearWorkspace,
}) {
  const btnOpen = mount.querySelector('#btn-open-project');
  const inputFile = mount.querySelector('#input-project-file');
  const btnSave = mount.querySelector('#btn-save-project');
  const btnAudit = mount.querySelector('#btn-project-audit');
  const btnClearWorkspace = mount.querySelector('#btn-clear-workspace');

  const modal = mount.querySelector('#project-audit-modal');
  const btnClose = mount.querySelector('#btn-close-project-modal');
  const integrityBadge = mount.querySelector('#project-integrity-badge');
  const countsMeta = mount.querySelector('#project-counts-meta');
  const titleInput = mount.querySelector('#project-title-input');
  const mdPolicySelect = mount.querySelector('#project-md-policy');
  const notesInput = mount.querySelector('#project-notes-input');
  const btnModalSave = mount.querySelector('#btn-modal-save-project');
  const btnModalOpen = mount.querySelector('#btn-modal-open-project');
  const manifestShaEl = mount.querySelector('#project-manifest-sha');
  const integrityBody = mount.querySelector('#project-integrity-body');
  const runsBadge = mount.querySelector('#project-runs-badge');
  const runsList = mount.querySelector('#project-run-manifests-list');

  let busy = false;
  let lastSnapshot = null;

  function getProjectSaveOptions() {
    const title = String(titleInput?.value || '').trim() || 'KITE Studio Session';
    const notesRaw = String(notesInput?.value || '').trim();
    const policy = String(mdPolicySelect?.value || 'auto_threshold');
    return {
      title,
      notes: notesRaw || null,
      md_trajectory_policy: ['auto_threshold', 'always_embed', 'external_ref_only'].includes(policy)
        ? policy
        : 'auto_threshold',
    };
  }

  function setProjectBusy(nextBusy) {
    busy = Boolean(nextBusy);
    for (const el of [btnOpen, btnSave, btnModalSave, btnModalOpen, btnClearWorkspace]) {
      if (el) el.disabled = busy;
    }
  }

  function openModal() {
    if (modal) modal.style.display = 'flex';
  }

  function closeModal() {
    if (modal) modal.style.display = 'none';
  }

  function isModalOpen() {
    return Boolean(modal && modal.style.display && modal.style.display !== 'none');
  }

  function triggerOpenFlow() {
    if (busy) return;
    if (transportKind === 'tauri-ipc') {
      onOpenProject?.(null);
      return;
    }
    if (inputFile) {
      inputFile.click();
    } else {
      onOpenProject?.(null);
    }
  }

  function triggerSaveFlow() {
    if (busy) return;
    onSaveProject?.(getProjectSaveOptions());
  }

  function renderWarningsBlock(label, items, cls = 'warn') {
    if (!Array.isArray(items) || items.length === 0) return '';
    return `
      <div class="kite-callout ${cls}" style="margin-top:6px;">
        <strong>${escapeHtml(label)} (${items.length})</strong>
        <ul style="margin:4px 0 0 16px;">
          ${items.map((w) => `<li>${escapeHtml(w)}</li>`).join('')}
        </ul>
      </div>`;
  }

  function renderRunManifestCard(rm) {
    const grade = formatGradeMeta(rm?.reproducibility_grade);
    const binaries = Array.isArray(rm?.binaries) ? rm.binaries : [];
    const reqSeed = rm?.requested_seed != null ? String(rm.requested_seed) : null;
    const effSeed = rm?.effective_seed ?? 0;
    const seedSourceTag = rm?.seed_source ? ` (${rm.seed_source})` : '';
    const seedDisplay =
      reqSeed !== null && Number(reqSeed) !== Number(effSeed)
        ? `${effSeed}${seedSourceTag} · requested ${reqSeed}`
        : `${effSeed}${seedSourceTag}`;
    const dockDev =
      rm?.docking_device ||
      binaries.find((b) => b.role === 'docking')?.compute_device ||
      binaries.find((b) => b.role === 'docking')?.gpu_device ||
      'unknown';
    const affDev =
      rm?.affinity_device ||
      binaries.find((b) => b.role === 'boltz2_affinity')?.compute_device ||
      binaries.find((b) => b.role === 'boltz2_affinity')?.gpu_device ||
      null;
    const deviceSummary = affDev ? `docking: ${dockDev} · affinity: ${affDev}` : `docking: ${dockDev}`;
    return `
      <article class="kite-run-manifest-card">
        <div class="kite-run-manifest-head">
          <div>
            <strong>Run #${escapeHtml(rm?.run_id ?? 0)}</strong>
            <span class="kite-mono-meta" style="margin-left:6px;">${escapeHtml(rm?.complex_id || '—')}${rm?.ligand_id ? ` · ${escapeHtml(rm.ligand_id)}` : ''}</span>
          </div>
          <div class="kite-header-actions">
            <span class="kite-badge">${escapeHtml(rm?.pipeline || 'vina')} · ${escapeHtml(rm?.profile || 'apex')}</span>
            <span class="kite-badge ${grade.cls}">${escapeHtml(grade.label)}</span>
          </div>
        </div>
        <div class="kite-digest-grid">
          <span class="kite-kv-k">compute device</span>
          <span class="kite-digest-hash">${escapeHtml(deviceSummary)}</span>
          <span class="kite-kv-k">effective seed</span>
          <span class="kite-digest-hash">${escapeHtml(seedDisplay)}</span>
          <span class="kite-kv-k">receptor SHA-256</span>
          <span class="kite-digest-hash" title="${escapeHtml(rm?.receptor_sha256 || '')}">${escapeHtml(shortSha(rm?.receptor_sha256, 20))}</span>
          <span class="kite-kv-k">ligand SHA-256</span>
          <span class="kite-digest-hash" title="${escapeHtml(rm?.ligand_sha256 || '')}">${escapeHtml(rm?.ligand_sha256 ? shortSha(rm.ligand_sha256, 20) : 'crystal / inline')}</span>
          <span class="kite-kv-k">prep SHA-256</span>
          <span class="kite-digest-hash" title="${escapeHtml(rm?.prep_sha256 || '')}">${escapeHtml(shortSha(rm?.prep_sha256, 20))}</span>
          <span class="kite-kv-k">grid_box SHA-256</span>
          <span class="kite-digest-hash" title="${escapeHtml(rm?.grid_box_sha256 || '')}">${escapeHtml(shortSha(rm?.grid_box_sha256, 20))}</span>
          <span class="kite-kv-k">output poses SHA-256</span>
          <span class="kite-digest-hash" title="${escapeHtml(rm?.output_poses_sha256 || '')}">${escapeHtml(shortSha(rm?.output_poses_sha256, 20))}</span>
        </div>
        ${(() => {
          const aud = rm?.input_prep_audit;
          if (!aud) return '';
          const tv = Array.isArray(aud.translation_vector_angstrom)
            ? aud.translation_vector_angstrom.map((v) => Number(v || 0).toFixed(4)).join(', ')
            : '0.0000, 0.0000, 0.0000';
          const hets = Array.isArray(aud.het_group_decisions)
            ? aud.het_group_decisions.filter((d) => d.role !== 'water')
            : [];
          const hetStr = hets.length
            ? hets
                .map((d) => `${d.res_name} ${d.chain}:${d.res_seq}${d.ins_code || ''}(${d.atom_count})=${d.action}`)
                .join(', ')
            : 'none';
          const stereoWarn = aud.lossy_stereo_h_stripped
            ? `<div style="margin-top:4px;padding:4px 6px;border-radius:4px;background:#fef3c7;color:#92400e;font-size:10px;"><strong>Lossy stereo-H strip confirmed:</strong> ${escapeHtml((aud.affected_stereo_bonds || []).join('; '))}</div>`
            : '';
          return `<div class="kite-digest-grid" style="margin-top:6px;padding-top:6px;border-top:1px dashed #cbd5e1;">
            <span class="kite-kv-k">ligand coord mode</span>
            <span class="kite-digest-hash">${escapeHtml(aud.coordinate_mode || 'preserve_original')} (${escapeHtml(aud.coordinate_frame || 'original_input')}) · shift [${escapeHtml(tv)}] Å</span>
            <span class="kite-kv-k">staged receptor</span>
            <span class="kite-digest-hash" title="${escapeHtml(aud.receptor_sha256_staged || '')}">${Number(aud.receptor_atoms_staged || 0)} atoms (H stripped: ${Number(aud.receptor_explicit_h_stripped || 0)}) · ${escapeHtml(shortSha(aud.receptor_sha256_staged, 16))}</span>
            <span class="kite-kv-k">staged ligand</span>
            <span class="kite-digest-hash" title="${escapeHtml(aud.ligand_sha256_staged || '')}">${Number(aud.ligand_atoms_staged || 0)} atoms · ${Number(aud.ligand_bonds_staged || 0)} bonds · ${escapeHtml(aud.ligand_dim_tag || '3D')} · stereo ${Number(aud.ligand_stereo_bonds_preserved || 0)} · q=${Number(aud.ligand_formal_charge_sum || 0)} · ${escapeHtml(shortSha(aud.ligand_sha256_staged, 16))}</span>
            <span class="kite-kv-k">HETATM audit</span>
            <span class="kite-digest-hash">${escapeHtml(hetStr)}</span>
          </div>${stereoWarn}`;
        })()}
        ${
          binaries.length > 0
            ? `<div class="kite-bin-fp-list">
                ${binaries
                  .map((b) => {
                    const devTag = b.compute_device || b.gpu_device || '';
                    return `
                  <div class="kite-bin-fp-row">
                    <span class="kite-badge">${escapeHtml(b.role || 'binary')}</span>
                    <span class="kite-mono-meta">${escapeHtml(b.binary_version || 'unknown')} · ${escapeHtml(b.host_os || '?')}/${escapeHtml(b.host_arch || '?')}${devTag ? ` · ${escapeHtml(devTag)}` : ''}</span>
                    <span class="kite-digest-hash" title="${escapeHtml(b.sha256 || '')}">${escapeHtml(shortSha(b.sha256, 16))}</span>
                  </div>`;
                  })
                  .join('')}
              </div>`
            : ''
        }
      </article>`;
  }

  function setProjectAuditSnapshot(snapshot) {
    lastSnapshot = snapshot || null;
    const proj = snapshot?.active_project || null;
    const integrity = snapshot?.integrity || null;
    const runs = Array.isArray(snapshot?.run_manifests) ? snapshot.run_manifests : [];

    if (titleInput && proj?.title && !titleInput.value.trim()) {
      titleInput.value = proj.title;
    }
    if (notesInput && proj?.notes && !notesInput.value.trim()) {
      notesInput.value = proj.notes;
    }

    if (countsMeta) {
      const receptors = snapshot?.uploaded_receptors ?? 0;
      const ligands = snapshot?.ligands ?? 0;
      const batches = snapshot?.batch_reports ?? 0;
      const mds = snapshot?.md_sessions ?? 0;
      const prov = snapshot?.provenance_entries ?? 0;
      countsMeta.textContent = `${runs.length} runs · ${receptors} uploaded rec · ${ligands} ligands · ${batches} batch · ${mds} MD · ${prov} prov`;
    }

    if (runsBadge) {
      runsBadge.textContent = `${runs.length} run${runs.length === 1 ? '' : 's'}`;
      runsBadge.className = runs.length > 0 ? 'kite-badge ok' : 'kite-badge';
    }

    const driftCount =
      (integrity?.binary_drift_warnings?.length || 0) +
      (integrity?.fixture_drift_warnings?.length || 0) +
      (integrity?.missing_external_trajectories?.length || 0);

    if (integrityBadge) {
      if (integrity?.verified) {
        integrityBadge.textContent = driftCount > 0 ? 'Verified (Drift Warnings)' : 'Verified SHA-256';
        integrityBadge.className = `kite-badge ${driftCount > 0 ? 'warn' : 'ok'}`;
      } else if (proj) {
        integrityBadge.textContent = 'Integrity Failed';
        integrityBadge.className = 'kite-badge err';
      } else {
        integrityBadge.textContent = runs.length > 0 ? `${runs.length} Live RunManifests` : 'Session Unsaved';
        integrityBadge.className = 'kite-badge';
      }
    }

    if (btnAudit) {
      if (integrity?.verified) {
        btnAudit.textContent = driftCount > 0 ? 'RunManifest (!)' : 'RunManifest Verified';
      } else if (runs.length > 0) {
        btnAudit.textContent = `RunManifest (${runs.length})`;
      } else {
        btnAudit.textContent = 'RunManifest';
      }
    }

    if (manifestShaEl) {
      manifestShaEl.textContent = proj?.manifest_sha256
        ? `manifest ${shortSha(proj.manifest_sha256, 16)}`
        : 'manifest: unsaved';
      manifestShaEl.title = proj?.manifest_sha256 || '';
    }

    if (integrityBody) {
      if (!proj && !integrity) {
        integrityBody.className = 'kite-callout';
        integrityBody.innerHTML =
          'Save or open a signed <code>.kiteproj</code> bundle to verify manifest SHA-256, content-addressed blobs, and host binary/fixture parity.';
      } else {
        const blobs = Array.isArray(proj?.blobs) ? proj.blobs : [];
        const totalBlobBytes = blobs.reduce((acc, b) => acc + Number(b?.bytes || 0), 0);
        const cls = !integrity?.verified ? 'err' : driftCount > 0 ? 'warn' : 'ok';
        integrityBody.className = `kite-callout ${cls}`;
        integrityBody.innerHTML = `
          <div class="kite-digest-grid">
            <span class="kite-kv-k">Bundle</span>
            <span class="kite-digest-hash">${escapeHtml(proj?.title || 'Project')} (${escapeHtml(proj?.schema_version || 'kiteproj-v1')})</span>
            <span class="kite-kv-k">Manifest SHA-256</span>
            <span class="kite-digest-hash" title="${escapeHtml(proj?.manifest_sha256 || '')}">${escapeHtml(proj?.manifest_sha256 || '—')}</span>
            <span class="kite-kv-k">Verified Blobs</span>
            <span class="kite-digest-hash">${escapeHtml(integrity?.verified_blob_count ?? 0)} blobs · ${escapeHtml(formatBytesSummary(totalBlobBytes))}</span>
          </div>
          ${renderWarningsBlock('Tampered Blobs', integrity?.tampered_blobs, 'err')}
          ${renderWarningsBlock('Host Binary Drift', integrity?.binary_drift_warnings, 'warn')}
          ${renderWarningsBlock('Host Fixture Drift', integrity?.fixture_drift_warnings, 'warn')}
          ${renderWarningsBlock('Detached External MD Trajectories', integrity?.missing_external_trajectories, 'warn')}
        `;
      }
    }

    if (runsList) {
      if (runs.length === 0) {
        runsList.innerHTML =
          '<div class="kite-empty-row">Run docking or open a signed <code>.kiteproj</code> bundle to inspect per-run SHA-256 provenance digests.</div>';
      } else {
        runsList.innerHTML = runs.map((rm) => renderRunManifestCard(rm)).join('');
      }
    }
  }

  btnOpen?.addEventListener('click', triggerOpenFlow);
  btnModalOpen?.addEventListener('click', triggerOpenFlow);
  btnSave?.addEventListener('click', triggerSaveFlow);
  btnModalSave?.addEventListener('click', triggerSaveFlow);

  inputFile?.addEventListener('change', async () => {
    const file = inputFile.files?.[0];
    inputFile.value = '';
    if (file) {
      await onOpenProject?.(file);
    }
  });

  btnAudit?.addEventListener('click', () => {
    openModal();
    onRequestProjectAudit?.();
  });

  btnClearWorkspace?.addEventListener('click', () => {
    if (busy) return;
    closeModal();
    onClearWorkspace?.();
  });

  btnClose?.addEventListener('click', closeModal);
  modal?.addEventListener('click', (ev) => {
    if (ev?.target === modal) {
      closeModal();
    }
  });
  closeModal();

  return {
    setProjectAuditSnapshot,
    getProjectSaveOptions,
    setProjectBusy,
    openModal,
    closeModal,
    isModalOpen,
    getLastSnapshot: () => lastSnapshot,
  };
}
