// SPDX-License-Identifier: Apache-2.0
/**
 * Module 6: Single-File Self-Contained Interactive "Living Figure" (.html) Exporter.
 * Generates a zero-CDN, offline-openable publication figure combining:
 *   1. Interactive rotatable/zoomable 3D molecular viewport (smooth ribbon + pocket sticks + CPK ligand + H-bond/metal dashes)
 *   2. Live 2-way synchronized 2D Pocket Diagram SVG (click residue in 2D -> focuses & highlights in 3D!)
 *   3. Filterable Non-Covalent Interactions Table & optional embedded MD / Discovery Analytics SVGs
 */

function escHtml(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function safeJsonEmbed(obj) {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/**
 * Extracts compact 3D scene JSON (backbone Cα trace, pocket sticks, active ligand atoms/bonds, contacts)
 * directly from raw PDB text + optional docked centered ligand coordinates.
 */
export function extractLivingSceneFromPdb(pdbText, { interactions = [], title = 'KITE Studio Complex' } = {}) {
  const caTrace = [];
  const pocketAtoms = [];
  const ligandAtoms = [];
  const metals = [];
  const contactResidues = new Set(
    (interactions || []).map((r) => `${String(r.chain || 'A').trim()}:${Number(r.res_seq)}`),
  );

  const lines = String(pdbText || '').split(/\r?\n/);
  for (const line of lines) {
    if (line.length < 54) continue;
    const rec = line.slice(0, 6).trim();
    if (rec !== 'ATOM' && rec !== 'HETATM') continue;
    const atomName = line.slice(12, 16).trim();
    const resName = line.slice(17, 20).trim().toUpperCase();
    const chain = (line.slice(21, 22).trim() || 'A');
    const resSeq = Number.parseInt(line.slice(22, 26).trim(), 10);
    const x = Number.parseFloat(line.slice(30, 38));
    const y = Number.parseFloat(line.slice(38, 46));
    const z = Number.parseFloat(line.slice(46, 54));
    const elem = (line.slice(76, 78).trim() || atomName.replace(/[^A-Za-z]/g, '').slice(0, 1) || 'C').toUpperCase();
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
    if (elem === 'H' || elem === 'D') continue;
    if (resName === 'HOH' || resName === 'WAT' || resName === 'SOL') continue;

    if (rec === 'ATOM') {
      if (atomName === 'CA') {
        caTrace.push({ chain, resSeq, resName, x, y, z });
      }
      if (contactResidues.has(`${chain}:${resSeq}`)) {
        pocketAtoms.push({ chain, resSeq, resName, atomName, elem, x, y, z });
      }
    } else if (['ZN', 'MG', 'FE', 'CA', 'MN', 'CU', 'CO', 'NI'].includes(resName) || ['ZN', 'MG', 'FE', 'MN', 'CU'].includes(elem)) {
      metals.push({ chain, resSeq, resName, atomName, elem, x, y, z });
    } else if (!['SO4', 'PO4', 'GOL', 'EDO', 'PEG', 'DMS', 'CL', 'NA', 'K', 'ACT'].includes(resName)) {
      ligandAtoms.push({ chain, resSeq, resName, atomName, elem, x, y, z });
    }
  }

  // Fallback pocket selection if no contact list provided: residues within 4.5 A of ligand
  if (pocketAtoms.length === 0 && ligandAtoms.length > 0) {
    const nearKeys = new Set();
    for (const ca of caTrace) {
      for (const la of ligandAtoms) {
        if (Math.hypot(ca.x - la.x, ca.y - la.y, ca.z - la.z) <= 7.5) {
          nearKeys.add(`${ca.chain}:${ca.resSeq}`);
          break;
        }
      }
    }
    for (const line of lines) {
      if (line.length < 54 || !line.startsWith('ATOM  ')) continue;
      const atomName = line.slice(12, 16).trim();
      const resName = line.slice(17, 20).trim().toUpperCase();
      const chain = line.slice(21, 22).trim() || 'A';
      const resSeq = Number.parseInt(line.slice(22, 26).trim(), 10);
      if (!nearKeys.has(`${chain}:${resSeq}`)) continue;
      const elem = (line.slice(76, 78).trim() || atomName.slice(0, 1)).toUpperCase();
      if (elem === 'H') continue;
      const x = Number.parseFloat(line.slice(30, 38));
      const y = Number.parseFloat(line.slice(38, 46));
      const z = Number.parseFloat(line.slice(46, 54));
      if (Number.isFinite(x)) pocketAtoms.push({ chain, resSeq, resName, atomName, elem, x, y, z });
    }
  }

  // Compute scene center (ligand centroid if present, else protein CA centroid)
  const centerSrc = ligandAtoms.length > 0 ? ligandAtoms : caTrace;
  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (const p of centerSrc) {
    cx += p.x;
    cy += p.y;
    cz += p.z;
  }
  const n = Math.max(1, centerSrc.length);
  cx /= n;
  cy /= n;
  cz /= n;

  const shift = (arr) =>
    arr.map((a) => ({
      ...a,
      x: Math.round((a.x - cx) * 100) / 100,
      y: Math.round((a.y - cy) * 100) / 100,
      z: Math.round((a.z - cz) * 100) / 100,
    }));

  const ligShifted = shift(ligandAtoms);
  const pktShifted = shift(pocketAtoms);
  const caShifted = shift(caTrace);
  const metShifted = shift(metals);

  // Infer covalent bonds for ligand & within each pocket residue
  const inferBonds = (atoms, sameResOnly = false) => {
    const bonds = [];
    for (let i = 0; i < atoms.length; i++) {
      for (let j = i + 1; j < atoms.length; j++) {
        if (sameResOnly && (atoms[i].chain !== atoms[j].chain || atoms[i].resSeq !== atoms[j].resSeq)) {
          continue;
        }
        const d = Math.hypot(atoms[i].x - atoms[j].x, atoms[i].y - atoms[j].y, atoms[i].z - atoms[j].z);
        if (d > 0.5 && d <= 1.92) bonds.push([i, j]);
      }
    }
    return bonds;
  };

  // Resolve 3D contact dashes
  const contactDashes = [];
  for (const r of interactions || []) {
    const pa = pktShifted.find(
      (a) => a.chain === r.chain && a.resSeq === r.res_seq && a.atomName === r.protein_atom,
    );
    const la = ligShifted.find((a) => a.atomName === r.ligand_atom);
    if (pa && la) {
      contactDashes.push({
        kind: String(r.kind || 'HydrogenBond'),
        resKey: `${r.chain}:${r.res_seq}`,
        label: `${r.chain}:${r.res_name}${r.res_seq} (${Number(r.distance_angstrom || 0).toFixed(2)} Å)`,
        a: [pa.x, pa.y, pa.z],
        b: [la.x, la.y, la.z],
      });
    }
  }

  return {
    title,
    caTrace: caShifted,
    pocketAtoms: pktShifted,
    pocketBonds: inferBonds(pktShifted, true),
    ligandAtoms: ligShifted,
    ligandBonds: inferBonds(ligShifted, false),
    metals: metShifted,
    contactDashes,
  };
}

/**
 * Generates a complete, zero-CDN, single-file interactive Living Figure HTML document.
 */
export function buildLivingFigureHtml({
  complexId = 'COMPLEX',
  title = 'KITE Studio Interactive Living Figure',
  sceneData = null,
  diagram2dSvg = '',
  interactions = [],
  summaryPills = [],
  extraCharts = [],
} = {}) {
  const dateStr = new Date().toISOString().slice(0, 10);
  const embedded = safeJsonEmbed({
    complexId,
    title,
    scene: sceneData || {
      caTrace: [],
      pocketAtoms: [],
      pocketBonds: [],
      ligandAtoms: [],
      ligandBonds: [],
      metals: [],
      contactDashes: [],
    },
    interactions: (interactions || []).slice(0, 120),
  });

  const pillsHtml = (summaryPills || [])
    .map((p) => `<span class="lf-pill"><strong>${escHtml(p.label)}:</strong> ${escHtml(p.value)}</span>`)
    .join('');

  const rowsHtml = (interactions || [])
    .map(
      (r) => `<tr class="lf-ct-row" data-res="${escHtml(`${r.chain}:${r.res_seq}`)}">
        <td><span class="lf-kind ${escHtml(String(r.kind || '').toLowerCase())}">${escHtml(r.kind)}</span></td>
        <td class="mono">${escHtml(`${r.chain}:${r.res_name}${r.res_seq}`)}</td>
        <td class="mono">${escHtml(`${r.protein_atom} ↔ ${r.ligand_atom}`)}</td>
        <td class="num mono">${Number(r.distance_angstrom || 0).toFixed(2)} Å</td>
      </tr>`,
    )
    .join('');

  const extraChartsHtml = (extraCharts || [])
    .filter((c) => c?.svg)
    .map(
      (c) => `<div class="lf-chart-card"><h4>${escHtml(c.title || 'Chart')}</h4><div class="lf-svg-box">${c.svg}</div></div>`,
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escHtml(title)} — KITE Studio Living Figure</title>
<style>
  :root{--bg:#f5f7fa;--card:#ffffff;--border:#d6dde8;--ink:#16202e;--muted:#5b6b7f;--accent:#0b63ce}
  *{box-sizing:border-box}
  body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:var(--bg);color:var(--ink)}
  header{background:#fff;border-bottom:1px solid var(--border);padding:12px 18px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px}
  .lf-brand{display:flex;align-items:center;gap:10px}
  .lf-logo{background:var(--accent);color:#fff;font-weight:800;font-size:12px;padding:5px 7px;border-radius:6px}
  .lf-title{font-size:15px;font-weight:700}
  .lf-sub{font-size:11.5px;color:var(--muted)}
  .lf-pills{display:flex;gap:6px;flex-wrap:wrap}
  .lf-pill{font-size:11px;padding:3px 8px;border-radius:999px;background:#eef4fc;border:1px solid #c7dbf7;color:#1e3a5f}
  main{display:grid;grid-template-columns:minmax(360px,1.25fr) minmax(340px,1fr);gap:14px;padding:14px;height:calc(100vh - 66px)}
  @media(max-width:960px){main{grid-template-columns:1fr;height:auto}}
  .lf-card{background:var(--card);border:1px solid var(--border);border-radius:10px;display:flex;flex-direction:column;overflow:hidden}
  .lf-card-hd{padding:9px 12px;border-bottom:1px solid var(--border);display:flex;align-items:center;justify-content:space-between;gap:8px;background:#f8fafc;flex-wrap:wrap}
  .lf-btn{padding:4px 9px;font-size:11.5px;border-radius:6px;border:1px solid var(--border);background:#fff;color:var(--ink);cursor:pointer;font-weight:600}
  .lf-btn:hover{background:#f1f5f9}
  .lf-btn.active{background:var(--accent);color:#fff;border-color:var(--accent)}
  .lf-canvas-wrap{position:relative;flex:1;min-height:420px;background:radial-gradient(circle at 50% 42%,#ffffff 0%,#edf2f8 100%)}
  canvas{display:block;width:100%;height:100%;cursor:grab}
  canvas:active{cursor:grabbing}
  .lf-hud{position:absolute;left:10px;bottom:10px;background:rgba(255,255,255,0.9);border:1px solid var(--border);border-radius:6px;padding:5px 9px;font-size:11px;color:var(--muted);pointer-events:none}
  .lf-tabs{display:flex;gap:4px}
  .lf-pane{flex:1;overflow:auto;padding:12px}
  .lf-svg-box svg{width:100%;height:auto;display:block}
  table{width:100%;border-collapse:collapse;font-size:11.5px}
  th,td{padding:5px 7px;border-bottom:1px solid #edf2f7;text-align:left}
  th{font-size:10.5px;color:var(--muted);text-transform:uppercase;background:#f8fafc;position:sticky;top:0}
  tr.lf-ct-row{cursor:pointer}
  tr.lf-ct-row:hover,tr.lf-ct-row.active{background:#eff6ff}
  .mono{font-family:ui-monospace,Consolas,monospace}
  .num{text-align:right}
  .lf-kind{display:inline-block;padding:1px 6px;border-radius:4px;font-size:10px;font-weight:700;background:#e2e8f0;color:#334155}
  .lf-kind.hydrogenbond{background:#dbeafe;color:#1d4ed8}
  .lf-kind.hydrophobic{background:#fef3c7;color:#b45309}
  .lf-kind.pistacking{background:#ede9fe;color:#6d28d9}
  .lf-kind.saltbridge{background:#fee2e2;color:#b91c1c}
  .lf-kind.metalcoordination{background:#ccfbf1;color:#0f766e}
  .lf-chart-card{border:1px solid var(--border);border-radius:8px;padding:10px;margin-bottom:10px;background:#fff}
  .lf-chart-card h4{margin:0 0 6px;font-size:12px;color:#334155}
</style>
</head>
<body>
<header>
  <div class="lf-brand">
    <span class="lf-logo">KS</span>
    <div>
      <div class="lf-title">${escHtml(title)}</div>
      <div class="lf-sub">Interactive Living Figure · Exported from KITE Studio (${dateStr}) · Works 100% offline</div>
    </div>
  </div>
  <div class="lf-pills">${pillsHtml}</div>
</header>
<main>
  <section class="lf-card">
    <div class="lf-card-hd">
      <strong style="font-size:12.5px">Interactive 3D Complex</strong>
      <div style="display:flex;gap:5px;flex-wrap:wrap">
        <button class="lf-btn active" id="btn-view-pocket">Pocket</button>
        <button class="lf-btn" id="btn-view-full">Full</button>
        <button class="lf-btn" id="btn-toggle-ribbon">Ribbon</button>
        <button class="lf-btn" id="btn-toggle-labels">Labels</button>
        <button class="lf-btn" id="btn-toggle-spin">Spin</button>
        <button class="lf-btn" id="btn-snap-png">Save .png</button>
      </div>
    </div>
    <div class="lf-canvas-wrap">
      <canvas id="lf-canvas"></canvas>
      <div class="lf-hud" id="lf-hud">Drag to orbit · Scroll to zoom · Click any residue in 2D or Table to focus in 3D</div>
    </div>
  </section>
  <section class="lf-card">
    <div class="lf-card-hd">
      <div class="lf-tabs">
        <button class="lf-btn active" data-tab="d2">2D Pocket Diagram</button>
        <button class="lf-btn" data-tab="contacts">Contacts (${interactions.length})</button>
        ${extraChartsHtml ? '<button class="lf-btn" data-tab="charts">Analytics</button>' : ''}
      </div>
      <span id="lf-focus-pill" style="font-size:11px;color:var(--accent);font-weight:700"></span>
    </div>
    <div class="lf-pane" data-pane="d2">
      <div class="lf-svg-box" id="lf-d2-host">${diagram2dSvg || '<p style="color:#64748b;font-size:12px">No 2D diagram embedded.</p>'}</div>
    </div>
    <div class="lf-pane" data-pane="contacts" style="display:none">
      <table>
        <thead><tr><th>Type</th><th>Residue</th><th>Atoms</th><th class="num">Dist</th></tr></thead>
        <tbody>${rowsHtml || '<tr><td colspan="4" style="color:#64748b">No contacts recorded.</td></tr>'}</tbody>
      </table>
    </div>
    ${extraChartsHtml ? `<div class="lf-pane" data-pane="charts" style="display:none">${extraChartsHtml}</div>` : ''}
  </section>
</main>
<script>
(() => {
  const DATA = ${embedded};
  const S = DATA.scene;
  const canvas = document.getElementById('lf-canvas');
  const ctx = canvas.getContext('2d');
  const focusPill = document.getElementById('lf-focus-pill');

  let yaw = 0.55, pitch = 0.25, zoom = 38, target = [0, 0, 0];
  let showRibbon = true, showLabels = true, spin = false, focusResKey = null;
  let dragging = false, lastX = 0, lastY = 0;

  const ELEM_COL = { C:'#334155', N:'#2563eb', O:'#dc2626', S:'#d97706', F:'#10b981', CL:'#059669', BR:'#991b1b', P:'#ea580c', ZN:'#0d9488', MG:'#16a34a', FE:'#b45309' };
  const LIG_C = '#0b63ce';
  const DASH_COL = { HydrogenBond:'#2563eb', Hydrophobic:'#d97706', PiStacking:'#7c3aed', SaltBridge:'#dc2626', HalogenBond:'#059669', MetalCoordination:'#0d9488' };

  function resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const r = canvas.getBoundingClientRect();
    canvas.width = Math.max(300, Math.round(r.width * dpr));
    canvas.height = Math.max(300, Math.round(r.height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener('resize', () => { resize(); draw(); });

  function project(x, y, z) {
    const px = x - target[0], py = y - target[1], pz = z - target[2];
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    const x1 = px * cy + pz * sy;
    const z1 = -px * sy + pz * cy;
    const y2 = py * cp - z1 * sp;
    const z2 = py * sp + z1 * cp;
    const w = canvas.clientWidth || 500, h = canvas.clientHeight || 420;
    const fov = 720;
    const depth = Math.max(4, 65 - z2);
    const sc = (fov / depth) * (zoom / 22);
    return { sx: w * 0.5 + x1 * sc, sy: h * 0.5 - y2 * sc, z: z2, sc };
  }

  function draw() {
    const w = canvas.clientWidth || 500, h = canvas.clientHeight || 420;
    ctx.clearRect(0, 0, w, h);
    const prims = [];

    if (showRibbon && S.caTrace.length > 1) {
      for (let i = 0; i < S.caTrace.length - 1; i++) {
        const a = S.caTrace[i], b = S.caTrace[i + 1];
        if (a.chain !== b.chain || Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) > 4.6) continue;
        const pa = project(a.x, a.y, a.z), pb = project(b.x, b.y, b.z);
        const isFoc = focusResKey && (focusResKey === a.chain + ':' + a.resSeq);
        prims.push({ type: 'line', z: (pa.z + pb.z) * 0.5 - 12, pa, pb, col: isFoc ? '#dc2626' : 'rgba(100,116,139,0.34)', lw: isFoc ? 4.2 : Math.max(1.4, pa.sc * 0.14) });
      }
    }
    for (const [i, j] of S.pocketBonds) {
      const a = S.pocketAtoms[i], b = S.pocketAtoms[j];
      const pa = project(a.x, a.y, a.z), pb = project(b.x, b.y, b.z);
      const isFoc = focusResKey === a.chain + ':' + a.resSeq;
      prims.push({ type: 'line', z: (pa.z + pb.z) * 0.5, pa, pb, col: isFoc ? '#ea580c' : '#94a3b8', lw: isFoc ? Math.max(2.6, pa.sc * 0.17) : Math.max(1.3, pa.sc * 0.09) });
    }
    for (const a of S.pocketAtoms) {
      const p = project(a.x, a.y, a.z);
      const isFoc = focusResKey === a.chain + ':' + a.resSeq;
      const col = a.elem === 'C' ? (isFoc ? '#f97316' : '#64748b') : (ELEM_COL[a.elem] || '#64748b');
      prims.push({ type: 'sphere', z: p.z, p, r: Math.max(2.2, p.sc * (isFoc ? 0.24 : 0.16)), col });
    }
    for (const [i, j] of S.ligandBonds) {
      const a = S.ligandAtoms[i], b = S.ligandAtoms[j];
      const pa = project(a.x, a.y, a.z), pb = project(b.x, b.y, b.z);
      prims.push({ type: 'line', z: (pa.z + pb.z) * 0.5 + 0.1, pa, pb, col: '#1e293b', lw: Math.max(2.4, pa.sc * 0.16) });
    }
    for (const a of S.ligandAtoms) {
      const p = project(a.x, a.y, a.z);
      prims.push({ type: 'sphere', z: p.z + 0.15, p, r: Math.max(3.4, p.sc * 0.28), col: a.elem === 'C' ? LIG_C : (ELEM_COL[a.elem] || LIG_C) });
    }
    for (const m of S.metals) {
      const p = project(m.x, m.y, m.z);
      prims.push({ type: 'sphere', z: p.z + 0.2, p, r: Math.max(5.5, p.sc * 0.44), col: ELEM_COL[m.elem] || '#0d9488' });
    }
    for (const d of S.contactDashes) {
      const pa = project(d.a[0], d.a[1], d.a[2]), pb = project(d.b[0], d.b[1], d.b[2]);
      const isFoc = focusResKey === d.resKey;
      prims.push({ type: 'dash', z: (pa.z + pb.z) * 0.5 + 0.25, pa, pb, col: DASH_COL[d.kind] || '#2563eb', lw: isFoc ? 2.8 : 1.7 });
    }

    prims.sort((a, b) => a.z - b.z);
    for (const pr of prims) {
      if (pr.type === 'line' || pr.type === 'dash') {
        ctx.save();
        ctx.strokeStyle = pr.col;
        ctx.lineWidth = pr.lw;
        ctx.lineCap = 'round';
        if (pr.type === 'dash') ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(pr.pa.sx, pr.pa.sy);
        ctx.lineTo(pr.pb.sx, pr.pb.sy);
        ctx.stroke();
        ctx.restore();
      } else {
        const g = ctx.createRadialGradient(pr.p.sx - pr.r * 0.32, pr.p.sy - pr.r * 0.32, pr.r * 0.12, pr.p.sx, pr.p.sy, pr.r);
        g.addColorStop(0, '#ffffff');
        g.addColorStop(0.32, pr.col);
        g.addColorStop(1, '#0f172a');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(pr.p.sx, pr.p.sy, pr.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (showLabels) {
      const seen = new Set();
      ctx.font = '600 10.5px ui-monospace,Consolas,monospace';
      for (const a of S.pocketAtoms) {
        const k = a.chain + ':' + a.resSeq;
        if (seen.has(k) || (a.atomName !== 'CA' && a.atomName !== 'CB')) continue;
        seen.add(k);
        const p = project(a.x, a.y, a.z);
        const lbl = a.resName + a.resSeq;
        const isFoc = focusResKey === k;
        const tw = ctx.measureText(lbl).width + 8;
        ctx.fillStyle = isFoc ? '#ea580c' : 'rgba(255,255,255,0.88)';
        ctx.fillRect(p.sx - tw * 0.5, p.sy - 16, tw, 14);
        ctx.fillStyle = isFoc ? '#ffffff' : '#1e293b';
        ctx.fillText(lbl, p.sx - tw * 0.5 + 4, p.sy - 5);
      }
    }
  }

  function focusResidue(resKey) {
    focusResKey = resKey;
    document.querySelectorAll('.lf-ct-row').forEach((tr) => tr.classList.toggle('active', tr.getAttribute('data-res') === resKey));
    const atoms = S.pocketAtoms.filter((a) => a.chain + ':' + a.resSeq === resKey);
    if (atoms.length > 0) {
      let sx = 0, sy = 0, sz = 0;
      for (const a of atoms) { sx += a.x; sy += a.y; sz += a.z; }
      target = [sx / atoms.length, sy / atoms.length, sz / atoms.length];
      zoom = 34;
      focusPill.textContent = 'Focused: ' + resKey;
    } else {
      target = [0, 0, 0];
      focusPill.textContent = '';
    }
    draw();
  }

  canvas.addEventListener('pointerdown', (e) => { dragging = true; lastX = e.clientX; lastY = e.clientY; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    yaw += (e.clientX - lastX) * 0.01;
    pitch = Math.max(-1.45, Math.min(1.45, pitch + (e.clientY - lastY) * 0.01));
    lastX = e.clientX; lastY = e.clientY;
    draw();
  });
  canvas.addEventListener('pointerup', () => { dragging = false; });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoom = Math.max(8, Math.min(75, zoom * (e.deltaY > 0 ? 0.92 : 1.09))); draw(); }, { passive: false });

  document.getElementById('btn-view-pocket').onclick = () => { target = [0, 0, 0]; zoom = 28; focusResKey = null; focusPill.textContent = ''; draw(); };
  document.getElementById('btn-view-full').onclick = () => { target = [0, 0, 0]; zoom = 14; focusResKey = null; focusPill.textContent = ''; draw(); };
  document.getElementById('btn-toggle-ribbon').onclick = (e) => { showRibbon = !showRibbon; e.target.classList.toggle('active', showRibbon); draw(); };
  document.getElementById('btn-toggle-labels').onclick = (e) => { showLabels = !showLabels; e.target.classList.toggle('active', showLabels); draw(); };
  document.getElementById('btn-toggle-spin').onclick = (e) => { spin = !spin; e.target.classList.toggle('active', spin); if (spin) tick(); };
  document.getElementById('btn-snap-png').onclick = () => {
    const a = document.createElement('a'); a.download = (DATA.complexId || 'living_figure') + '_3d.png'; a.href = canvas.toDataURL('image/png'); a.click();
  };

  document.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.onclick = () => {
      const t = btn.getAttribute('data-tab');
      document.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('active', b === btn));
      document.querySelectorAll('[data-pane]').forEach((p) => { p.style.display = p.getAttribute('data-pane') === t ? 'block' : 'none'; });
    };
  });
  document.querySelectorAll('.lf-ct-row').forEach((tr) => { tr.onclick = () => focusResidue(tr.getAttribute('data-res')); });
  // Sync clicks inside embedded 2D diagram SVG residues
  document.getElementById('lf-d2-host')?.querySelectorAll('[data-res-key],[data-chain]').forEach((el) => {
    el.style.cursor = 'pointer';
    el.addEventListener('click', () => {
      const rk = el.getAttribute('data-res-key') || (el.getAttribute('data-chain') + ':' + el.getAttribute('data-res-seq'));
      if (rk && rk.includes(':')) focusResidue(rk);
    });
  });

  function tick() { if (!spin) return; yaw += 0.012; draw(); requestAnimationFrame(tick); }
  resize();
  draw();
})();
</script>
</body>
</html>`;
}
