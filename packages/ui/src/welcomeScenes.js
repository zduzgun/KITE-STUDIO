/**
 * KITE Studio — Production Welcome Scene: Sculpted Protein Binding Cavity,
 * 4 Rotating Ligands, Luminous Light-Orb Pipeline & Cycle-Gated ΔpK Affinity Tail.
 */

export const DEFAULT_WELCOME_SCENE_ID = 'antigravity';
export const WELCOME_SCENE_STORAGE_KEY = 'kite_studio.welcome_scene.v7';

const AG_SCENE_SVG = `<svg class="ag-scene agx-plate" viewBox="0 0 560 315" xmlns="http://www.w3.org/2000/svg" role="img" aria-labelledby="ag-title ag-desc">
  <title id="ag-title">KITE Studio - Protein Cavity Docking, 4-Engine Ensemble &amp; Live Affinity Tail</title>
  <desc id="ag-desc">Sculpted protein binding cavity with alpha-helix and beta-sheet ribbons, 3D docking grid box, four rotating drug ligands condensing into a luminous orb that travels along the kite string to KITE3, GNINA, KITE-GA, and QVINA2, converges into the 3-CNN Boltz-2 core, and appends each affinity bead onto the waving ΔpK tail.</desc>
  <style>
    .agx-plate { display: block; width: 100%; height: auto; overflow: hidden; --agx-cycle: 6s; --agx-loop: 24s; --agx-ease: cubic-bezier(.45,.05,.55,.95); }
    .agx-plate .kite-svg-kite-group { animation: none !important; transform: none !important; }
    .agx-plate[data-paused] * { animation-play-state: paused !important; }
    .agx-plate text { font-family: ui-monospace, "Cascadia Mono", "JetBrains Mono", Consolas, monospace; }
    .agx-eng { font-size: 8.5px; font-weight: 700; letter-spacing: .06em; fill: #16202e; }
    .agx-hubt { font-size: 7.4px; font-weight: 700; letter-spacing: .04em; fill: #0d9488; }
    .agx-keyh { font-size: 6.3px; font-weight: 700; letter-spacing: .08em; fill: #64748b; }
    .agx-note { font-size: 6.9px; fill: #526277; }
    .agx-lead { font-size: 7.0px; font-weight: 700; fill: #0d9488; }
    .agx-res { font-size: 6.4px; font-weight: 700; letter-spacing: .02em; fill: #16325f; paint-order: stroke; stroke: #ffffff; stroke-width: 2.6px; stroke-linejoin: round; }
    .agx-atom { font-size: 6.1px; font-weight: 700; fill: #ffffff; }
    .agx-atom-sm { font-size: 5.3px; font-weight: 700; fill: #ffffff; }
    .agx-mol-lbl { font-size: 7.5px; font-weight: 700; letter-spacing: .02em; fill: #16325f; }
    .agx-mol-pk { font-size: 7.3px; font-weight: 700; fill: #e8643a; }
    .agx-mol-idx { font-size: 6.1px; font-weight: 700; fill: #64748b; }
    .agx-tail-tag { font-size: 6.1px; font-weight: 700; fill: #0f294a; paint-order: stroke; stroke: #ffffff; stroke-width: 2.4px; stroke-linejoin: round; }
    .agx-m { fill: #0b63ce; stroke: #ffffff; stroke-width: .4; }
    .agx-spine { fill: none; stroke: #18a595; stroke-width: 1.1; stroke-linecap: round; }

    /* Gentle organic kite flight and articulated tail sway */
    .agx-tether, .agx-bank, .agx-j { transform-box: view-box; }
    .agx-tether { transform-origin: 218px 128px; animation: agx-tether 8s var(--agx-ease) infinite alternate; }
    .agx-bank { transform-origin: 424px 70px; animation: agx-bank 4.6s var(--agx-ease) infinite alternate; }
    .agx-j { transform-origin: 0px 0px; animation: agx-wave 3.8s var(--agx-ease) infinite; }

    /* 4 Rotating Molecules inside Protein Cavity (24s master loop, 6s each) */
    .agx-mol-slot { opacity: 0; transform-box: fill-box; transform-origin: center; }
    .agx-mol-1 { animation: agx-mol-slot var(--agx-loop) ease-in-out infinite; animation-delay: 0s; }
    .agx-mol-2 { animation: agx-mol-slot var(--agx-loop) ease-in-out infinite; animation-delay: 6s; }
    .agx-mol-3 { animation: agx-mol-slot var(--agx-loop) ease-in-out infinite; animation-delay: 12s; }
    .agx-mol-4 { animation: agx-mol-slot var(--agx-loop) ease-in-out infinite; animation-delay: 18s; }

    /* Bottom Molecule Nameplate cycling synced with molecules */
    .agx-cap-slot { opacity: 0; }
    .agx-cap-1 { animation: agx-cap-slot var(--agx-loop) ease-in-out infinite; animation-delay: 0s; }
    .agx-cap-2 { animation: agx-cap-slot var(--agx-loop) ease-in-out infinite; animation-delay: 6s; }
    .agx-cap-3 { animation: agx-cap-slot var(--agx-loop) ease-in-out infinite; animation-delay: 12s; }
    .agx-cap-4 { animation: agx-cap-slot var(--agx-loop) ease-in-out infinite; animation-delay: 18s; }

    /* H-bond interaction shimmer during docked window */
    .agx-hbonds { animation: agx-hbonds var(--agx-cycle) ease-in-out infinite; }

    /* Molecule to Point of Light condensation bloom at pocket core (144,174) */
    .agx-condense-ring { opacity: 0; transform-box: fill-box; transform-origin: center; animation: agx-condense-ring var(--agx-cycle) ease-out infinite; }
    .agx-condense-core { opacity: 0; transform-box: fill-box; transform-origin: center; animation: agx-condense-core var(--agx-cycle) ease-in-out infinite; }

    /* Shared 3-layer luminous orb strokes (aura, vivid ball, white core, wake) */
    .agx-orb, .agx-wake { fill: none; stroke-linecap: round; opacity: 0; }
    .agx-orb { stroke-dasharray: .06 240; }
    .agx-wake { stroke-dasharray: 9 240; }
    .agx-aura { stroke: #ff9a6e; stroke-width: 10.5; }
    .agx-ball { stroke: #e8643a; stroke-width: 5.4; }
    .agx-core { stroke: #ffffff; stroke-width: 2.3; }
    .agx-wake-c { stroke: #ff9a6e; stroke-width: 2.2; }
    .agx-blue .agx-aura { stroke: #38bdf8; }
    .agx-blue .agx-ball { stroke: #0b63ce; }
    .agx-blue .agx-wake-c { stroke: #0b63ce; }
    .agx-teal .agx-aura { stroke: #2dd4bf; }
    .agx-teal .agx-ball { stroke: #18a595; }
    .agx-teal .agx-wake-c { stroke: #18a595; }
    .agx-s2-bridle .agx-aura { stroke-width: 8.6; }
    .agx-s2-bridle .agx-ball { stroke-width: 4.5; }
    .agx-s2-bridle .agx-core { stroke-width: 1.9; }
    .agx-s3-cnn .agx-aura { stroke-width: 8.8; }
    .agx-s3-cnn .agx-ball { stroke-width: 4.6; }
    .agx-s3-cnn .agx-core { stroke-width: 2.0; }

    /* Stage 0b: Pocket core (144,174) to Pocket exit eyelet (218,128) */
    .agx-s0-exit .agx-orb { animation: agx-s0-orb var(--agx-cycle) linear infinite; }
    .agx-s0-exit .agx-aura { animation: agx-s0-aura var(--agx-cycle) linear infinite; }
    .agx-s0-exit .agx-wake { animation: agx-s0-wake var(--agx-cycle) linear infinite; }

    /* Stage 1: Eyelet (218,128) along Kite string to Bridle knot (424,70) */
    .agx-s1-line .agx-orb { animation: agx-s1-orb var(--agx-cycle) linear infinite; }
    .agx-s1-line .agx-aura { animation: agx-s1-aura var(--agx-cycle) linear infinite; }
    .agx-s1-line .agx-wake { animation: agx-s1-wake var(--agx-cycle) linear infinite; }
    .agx-ping-exit { opacity: 0; transform-box: fill-box; transform-origin: center; animation: agx-ping-exit var(--agx-cycle) ease-out infinite; }
    .agx-ping-knot { opacity: 0; transform-box: fill-box; transform-origin: center; animation: agx-ping-knot var(--agx-cycle) ease-out infinite; }

    /* Stage 2: Bridle knot to 4 engine corners plus corner pings */
    .agx-s2-bridle .agx-orb { animation: agx-s2-orb var(--agx-cycle) linear infinite; }
    .agx-s2-bridle .agx-aura { animation: agx-s2-aura var(--agx-cycle) linear infinite; }
    .agx-s2-bridle .agx-wake { animation: agx-s2-wake var(--agx-cycle) linear infinite; }
    .agx-ping-corner { opacity: 0; transform-box: fill-box; transform-origin: center; animation: agx-ping-corner var(--agx-cycle) ease-out infinite; }
    .agx-corner-halo { opacity: 0; transform-box: fill-box; transform-origin: center; animation: agx-corner-halo var(--agx-cycle) ease-out infinite; }

    /* Stage 3: 4 engine corners to Central 3-CNN Boltz-2 hub plus leader glint */
    .agx-s3-cnn .agx-orb { animation: agx-s3-orb var(--agx-cycle) linear infinite; }
    .agx-s3-cnn .agx-aura { animation: agx-s3-aura var(--agx-cycle) linear infinite; }
    .agx-s3-cnn .agx-wake { animation: agx-s3-wake var(--agx-cycle) linear infinite; }
    .agx-ping-hub { opacity: 0; transform-box: fill-box; transform-origin: center; animation: agx-ping-hub var(--agx-cycle) ease-out infinite; }
    .agx-hub-glow { opacity: 0; transform-box: fill-box; transform-origin: center; animation: agx-hub-glow var(--agx-cycle) ease-in-out infinite; }
    .agx-cnn-leader { fill: none; stroke: #2dd4bf; stroke-width: 1.6; stroke-linecap: round; stroke-dasharray: 20 160; opacity: 0; animation: agx-cnn-glint var(--agx-cycle) linear infinite; }

    /* Stage 4: Center hub down South stem to Tail root (446,104) */
    .agx-s4-stem .agx-orb { animation: agx-s4-orb var(--agx-cycle) linear infinite; }
    .agx-s4-stem .agx-aura { animation: agx-s4-aura var(--agx-cycle) linear infinite; }
    .agx-s4-stem .agx-wake { animation: agx-s4-wake var(--agx-cycle) linear infinite; }

    /* Stage 5: Tail wave delivery gated per cycle so each orb stops precisely at its newly appended bead */
    .agx-s5a .agx-orb { animation: agx-s5a-orb var(--agx-cycle) linear infinite; }
    .agx-s5a .agx-aura { animation: agx-s5a-aura var(--agx-cycle) linear infinite; }
    .agx-s5a .agx-wake { animation: agx-s5a-wake var(--agx-cycle) linear infinite; }
    .agx-s5b .agx-orb { animation: agx-s5b-orb var(--agx-cycle) linear infinite; }
    .agx-s5b .agx-aura { animation: agx-s5b-aura var(--agx-cycle) linear infinite; }
    .agx-s5b .agx-wake { animation: agx-s5b-wake var(--agx-cycle) linear infinite; }
    .agx-s5c .agx-orb { animation: agx-s5c-orb var(--agx-cycle) linear infinite; }
    .agx-s5c .agx-aura { animation: agx-s5c-aura var(--agx-cycle) linear infinite; }
    .agx-s5c .agx-wake { animation: agx-s5c-wake var(--agx-cycle) linear infinite; }
    .agx-s5d .agx-orb { animation: agx-s5d-orb var(--agx-cycle) linear infinite; }
    .agx-s5d .agx-aura { animation: agx-s5d-aura var(--agx-cycle) linear infinite; }
    .agx-s5d .agx-wake { animation: agx-s5d-wake var(--agx-cycle) linear infinite; }

    .agx-gate-2 { animation: agx-gate-2 var(--agx-loop) step-end infinite; }
    .agx-gate-3 { animation: agx-gate-3 var(--agx-loop) step-end infinite; }
    .agx-gate-4 { animation: agx-gate-4 var(--agx-loop) step-end infinite; }

    .agx-aff-new { opacity: 0; transform-box: fill-box; transform-origin: center; }
    .agx-aff-1 { animation: agx-aff-1 var(--agx-loop) ease-out infinite; }
    .agx-aff-2 { animation: agx-aff-2 var(--agx-loop) ease-out infinite; }
    .agx-aff-3 { animation: agx-aff-3 var(--agx-loop) ease-out infinite; }
    .agx-aff-4 { animation: agx-aff-4 var(--agx-loop) ease-out infinite; }
    .agx-aff-ping { opacity: 0; transform-box: fill-box; transform-origin: center; }
    .agx-aff-ping-1 { animation: agx-aff-p1 var(--agx-loop) ease-out infinite; }
    .agx-aff-ping-2 { animation: agx-aff-p2 var(--agx-loop) ease-out infinite; }
    .agx-aff-ping-3 { animation: agx-aff-p3 var(--agx-loop) ease-out infinite; }
    .agx-aff-ping-4 { animation: agx-aff-p4 var(--agx-loop) ease-out infinite; }

    @keyframes agx-tether { from { transform: rotate(-.55deg); } to { transform: rotate(.55deg); } }
    @keyframes agx-bank { from { transform: rotate(-.85deg); } to { transform: rotate(.85deg); } }
    @keyframes agx-wave { 0%, 100% { transform: rotate(calc(var(--agx-a) * -1)); } 50% { transform: rotate(var(--agx-a)); } }

    /* Molecule enters at 0%, stays docked 1.2%-4.2%, collapses into light orb at 4.2%-6.0% (of 24s) */
    @keyframes agx-mol-slot {
      0% { opacity: 0; transform: scale(.82); }
      1.3% { opacity: 1; transform: scale(1); }
      4.2% { opacity: 1; transform: scale(1); }
      6.0% { opacity: 0; transform: scale(.14); }
      100% { opacity: 0; transform: scale(.14); }
    }
    @keyframes agx-cap-slot {
      0% { opacity: 0; }
      0.7% { opacity: 1; }
      23.8% { opacity: 1; }
      24.9%, 100% { opacity: 0; }
    }
    @keyframes agx-hbonds {
      0% { opacity: 0; }
      5% { opacity: .92; }
      17% { opacity: .92; }
      24.5%, 100% { opacity: .12; }
    }
    @keyframes agx-condense-ring {
      0%, 16% { opacity: 0; transform: scale(1.95); }
      20.5% { opacity: .92; transform: scale(.92); }
      25% { opacity: .96; transform: scale(.42); }
      28%, 100% { opacity: 0; transform: scale(2.2); }
    }
    @keyframes agx-condense-core {
      0%, 17% { opacity: 0; transform: scale(.25); }
      22% { opacity: 1; transform: scale(1.42); }
      25.5% { opacity: 1; transform: scale(.95); }
      27.5%, 100% { opacity: 0; transform: scale(.18); }
    }

    @keyframes agx-s0-orb { 0%, 24% { stroke-dashoffset: 0; opacity: 0; } 25.5% { stroke-dashoffset: -4; opacity: 1; } 31.5% { stroke-dashoffset: -97; opacity: 1; } 33%, 100% { stroke-dashoffset: -100; opacity: 0; } }
    @keyframes agx-s0-aura { 0%, 24% { stroke-dashoffset: 0; opacity: 0; } 25.5% { stroke-dashoffset: -4; opacity: .48; } 31.5% { stroke-dashoffset: -97; opacity: .48; } 33%, 100% { stroke-dashoffset: -100; opacity: 0; } }
    @keyframes agx-s0-wake { 0%, 24% { stroke-dashoffset: 9; opacity: 0; } 26% { stroke-dashoffset: 2; opacity: .88; } 31% { stroke-dashoffset: -86; opacity: .88; } 33%, 100% { stroke-dashoffset: -94; opacity: 0; } }
    @keyframes agx-ping-exit { 0%, 30.5% { opacity: 0; transform: scale(.7); } 32.5% { opacity: .95; transform: scale(1.38); } 38%, 100% { opacity: 0; transform: scale(2.3); } }

    @keyframes agx-s1-orb { 0%, 31.5% { stroke-dashoffset: 0; opacity: 0; } 33% { stroke-dashoffset: -2; opacity: 1; } 45% { stroke-dashoffset: -98; opacity: 1; } 46.5%, 100% { stroke-dashoffset: -100; opacity: 0; } }
    @keyframes agx-s1-aura { 0%, 31.5% { stroke-dashoffset: 0; opacity: 0; } 33% { stroke-dashoffset: -2; opacity: .44; } 45% { stroke-dashoffset: -98; opacity: .44; } 46.5%, 100% { stroke-dashoffset: -100; opacity: 0; } }
    @keyframes agx-s1-wake { 0%, 31.5% { stroke-dashoffset: 9; opacity: 0; } 33.5% { stroke-dashoffset: 4; opacity: .86; } 44.5% { stroke-dashoffset: -86; opacity: .86; } 46.5%, 100% { stroke-dashoffset: -94; opacity: 0; } }
    @keyframes agx-ping-knot { 0%, 44.5% { opacity: 0; transform: scale(.75); } 46.5% { opacity: .92; transform: scale(1.4); } 51%, 100% { opacity: 0; transform: scale(2.25); } }

    @keyframes agx-s2-orb { 0%, 45.5% { stroke-dashoffset: 0; opacity: 0; } 47% { stroke-dashoffset: -6; opacity: 1; } 55% { stroke-dashoffset: -96; opacity: 1; } 56.5%, 100% { stroke-dashoffset: -100; opacity: 0; } }
    @keyframes agx-s2-aura { 0%, 45.5% { stroke-dashoffset: 0; opacity: 0; } 47% { stroke-dashoffset: -6; opacity: .42; } 55% { stroke-dashoffset: -96; opacity: .42; } 56.5%, 100% { stroke-dashoffset: -100; opacity: 0; } }
    @keyframes agx-s2-wake { 0%, 45.5% { stroke-dashoffset: 9; opacity: 0; } 47% { stroke-dashoffset: 2; opacity: .84; } 54.5% { stroke-dashoffset: -84; opacity: .84; } 56.5%, 100% { stroke-dashoffset: -92; opacity: 0; } }
    @keyframes agx-ping-corner { 0%, 54% { opacity: 0; transform: scale(.75); } 56.5% { opacity: .98; transform: scale(1.58); } 62.5%, 100% { opacity: 0; transform: scale(2.4); } }
    @keyframes agx-corner-halo { 0%, 53.5% { opacity: 0; transform: scale(.8); } 56.5% { opacity: .55; transform: scale(1.35); } 61.5%, 100% { opacity: 0; transform: scale(1); } }

    @keyframes agx-s3-orb { 0%, 55.5% { stroke-dashoffset: 0; opacity: 0; } 57% { stroke-dashoffset: -6; opacity: 1; } 65.5% { stroke-dashoffset: -96; opacity: 1; } 67%, 100% { stroke-dashoffset: -100; opacity: 0; } }
    @keyframes agx-s3-aura { 0%, 55.5% { stroke-dashoffset: 0; opacity: 0; } 57% { stroke-dashoffset: -6; opacity: .46; } 65.5% { stroke-dashoffset: -96; opacity: .46; } 67%, 100% { stroke-dashoffset: -100; opacity: 0; } }
    @keyframes agx-s3-wake { 0%, 55.5% { stroke-dashoffset: 9; opacity: 0; } 57% { stroke-dashoffset: 2; opacity: .88; } 65% { stroke-dashoffset: -84; opacity: .88; } 67%, 100% { stroke-dashoffset: -92; opacity: 0; } }
    @keyframes agx-ping-hub { 0%, 64.5% { opacity: 0; transform: scale(.75); } 67.5% { opacity: .98; transform: scale(1.7); } 74%, 100% { opacity: 0; transform: scale(2.7); } }
    @keyframes agx-hub-glow { 0%, 64.5% { opacity: 0; transform: scale(.9); } 67.5% { opacity: .95; transform: scale(1.48); } 73.5%, 100% { opacity: 0; transform: scale(1); } }
    @keyframes agx-cnn-glint { 0%, 65.5% { stroke-dashoffset: 20; opacity: 0; } 67.5% { stroke-dashoffset: 4; opacity: .92; } 72.5% { stroke-dashoffset: -95; opacity: .92; } 75%, 100% { stroke-dashoffset: -115; opacity: 0; } }

    @keyframes agx-s4-orb { 0%, 67% { stroke-dashoffset: 0; opacity: 0; } 68.5% { stroke-dashoffset: -8; opacity: 1; } 73% { stroke-dashoffset: -96; opacity: 1; } 74.5%, 100% { stroke-dashoffset: -100; opacity: 0; } }
    @keyframes agx-s4-aura { 0%, 67% { stroke-dashoffset: 0; opacity: 0; } 68.5% { stroke-dashoffset: -8; opacity: .45; } 73% { stroke-dashoffset: -96; opacity: .45; } 74.5%, 100% { stroke-dashoffset: -100; opacity: 0; } }
    @keyframes agx-s4-wake { 0%, 67% { stroke-dashoffset: 9; opacity: 0; } 68.5% { stroke-dashoffset: 1; opacity: .88; } 72.5% { stroke-dashoffset: -84; opacity: .88; } 74.5%, 100% { stroke-dashoffset: -92; opacity: 0; } }

    /* Tail segments: s5a 73%-76.5%, s5b 76.5%-80%, s5c 80%-83.5%, s5d 83.5%-87% of 6s */
    @keyframes agx-s5a-orb { 0%, 73% { stroke-dashoffset: 0; opacity: 0; } 73.8% { stroke-dashoffset: -6; opacity: 1; } 76.2% { stroke-dashoffset: -96; opacity: 1; } 77%, 100% { stroke-dashoffset: -100; opacity: 0; } }
    @keyframes agx-s5a-aura { 0%, 73% { stroke-dashoffset: 0; opacity: 0; } 73.8% { stroke-dashoffset: -6; opacity: .44; } 76.2% { stroke-dashoffset: -96; opacity: .44; } 77%, 100% { stroke-dashoffset: -100; opacity: 0; } }
    @keyframes agx-s5a-wake { 0%, 73% { stroke-dashoffset: 9; opacity: 0; } 73.8% { stroke-dashoffset: 2; opacity: .86; } 76% { stroke-dashoffset: -84; opacity: .86; } 77%, 100% { stroke-dashoffset: -92; opacity: 0; } }
    @keyframes agx-s5b-orb { 0%, 76.5% { stroke-dashoffset: 0; opacity: 0; } 77.3% { stroke-dashoffset: -6; opacity: 1; } 79.7% { stroke-dashoffset: -96; opacity: 1; } 80.5%, 100% { stroke-dashoffset: -100; opacity: 0; } }
    @keyframes agx-s5b-aura { 0%, 76.5% { stroke-dashoffset: 0; opacity: 0; } 77.3% { stroke-dashoffset: -6; opacity: .44; } 79.7% { stroke-dashoffset: -96; opacity: .44; } 80.5%, 100% { stroke-dashoffset: -100; opacity: 0; } }
    @keyframes agx-s5b-wake { 0%, 76.5% { stroke-dashoffset: 9; opacity: 0; } 77.3% { stroke-dashoffset: 2; opacity: .86; } 79.5% { stroke-dashoffset: -84; opacity: .86; } 80.5%, 100% { stroke-dashoffset: -92; opacity: 0; } }
    @keyframes agx-s5c-orb { 0%, 80% { stroke-dashoffset: 0; opacity: 0; } 80.8% { stroke-dashoffset: -6; opacity: 1; } 83.2% { stroke-dashoffset: -96; opacity: 1; } 84%, 100% { stroke-dashoffset: -100; opacity: 0; } }
    @keyframes agx-s5c-aura { 0%, 80% { stroke-dashoffset: 0; opacity: 0; } 80.8% { stroke-dashoffset: -6; opacity: .44; } 83.2% { stroke-dashoffset: -96; opacity: .44; } 84%, 100% { stroke-dashoffset: -100; opacity: 0; } }
    @keyframes agx-s5c-wake { 0%, 80% { stroke-dashoffset: 9; opacity: 0; } 80.8% { stroke-dashoffset: 2; opacity: .86; } 83% { stroke-dashoffset: -84; opacity: .86; } 84%, 100% { stroke-dashoffset: -92; opacity: 0; } }
    @keyframes agx-s5d-orb { 0%, 83.5% { stroke-dashoffset: 0; opacity: 0; } 84.3% { stroke-dashoffset: -6; opacity: 1; } 86.7% { stroke-dashoffset: -96; opacity: 1; } 87.5%, 100% { stroke-dashoffset: -100; opacity: 0; } }
    @keyframes agx-s5d-aura { 0%, 83.5% { stroke-dashoffset: 0; opacity: 0; } 84.3% { stroke-dashoffset: -6; opacity: .44; } 86.7% { stroke-dashoffset: -96; opacity: .44; } 87.5%, 100% { stroke-dashoffset: -100; opacity: 0; } }
    @keyframes agx-s5d-wake { 0%, 83.5% { stroke-dashoffset: 9; opacity: 0; } 84.3% { stroke-dashoffset: 2; opacity: .86; } 86.5% { stroke-dashoffset: -84; opacity: .86; } 87.5%, 100% { stroke-dashoffset: -92; opacity: 0; } }

    /* Cycle gates: orb stops precisely at bead 1 in Cycle 1, bead 2 in Cycle 2, bead 3 in Cycle 3, bead 4 in Cycle 4 */
    @keyframes agx-gate-2 { 0% { opacity: 0; } 25% { opacity: 1; } 100% { opacity: 1; } }
    @keyframes agx-gate-3 { 0% { opacity: 0; } 50% { opacity: 1; } 100% { opacity: 1; } }
    @keyframes agx-gate-4 { 0% { opacity: 0; } 75% { opacity: 1; } 100% { opacity: 1; } }

    /* Exact bead arrival sync: Bead 1 at 19.0% (4.56s), Bead 2 at 44.9% (10.78s), Bead 3 at 70.8% (17.0s), Bead 4 at 96.6% (23.18s) */
    @keyframes agx-aff-1 { 0%, 18.8% { opacity: 0; transform: scale(.2); } 20.1% { opacity: 1; transform: scale(1.28); } 21.6%, 98.6% { opacity: 1; transform: scale(1); } 100% { opacity: 0; transform: scale(.7); } }
    @keyframes agx-aff-2 { 0%, 44.7% { opacity: 0; transform: scale(.2); } 46.0% { opacity: 1; transform: scale(1.28); } 47.5%, 98.6% { opacity: 1; transform: scale(1); } 100% { opacity: 0; transform: scale(.7); } }
    @keyframes agx-aff-3 { 0%, 70.6% { opacity: 0; transform: scale(.2); } 71.9% { opacity: 1; transform: scale(1.28); } 73.4%, 98.6% { opacity: 1; transform: scale(1); } 100% { opacity: 0; transform: scale(.7); } }
    @keyframes agx-aff-4 { 0%, 96.4% { opacity: 0; transform: scale(.2); } 97.6% { opacity: 1; transform: scale(1.32); } 98.8% { opacity: 1; transform: scale(1); } 100% { opacity: 0; transform: scale(.7); } }
    @keyframes agx-aff-p1 { 0%, 18.8% { opacity: 0; transform: scale(.6); } 20.2% { opacity: .95; transform: scale(1.75); } 23.4%, 100% { opacity: 0; transform: scale(2.5); } }
    @keyframes agx-aff-p2 { 0%, 44.7% { opacity: 0; transform: scale(.6); } 46.1% { opacity: .95; transform: scale(1.75); } 49.3%, 100% { opacity: 0; transform: scale(2.5); } }
    @keyframes agx-aff-p3 { 0%, 70.6% { opacity: 0; transform: scale(.6); } 72.0% { opacity: .95; transform: scale(1.75); } 75.2%, 100% { opacity: 0; transform: scale(2.5); } }
    @keyframes agx-aff-p4 { 0%, 96.4% { opacity: 0; transform: scale(.6); } 97.7% { opacity: .95; transform: scale(1.85); } 99.7%, 100% { opacity: 0; transform: scale(2.6); } }

    @media (prefers-reduced-motion: reduce) {
      .agx-plate * { animation: none !important; }
      .agx-mol-1, .agx-cap-1, .agx-aff-1, .agx-aff-2, .agx-aff-3, .agx-aff-4 { opacity: 1 !important; transform: none !important; }
    }
  </style>

  <defs>
    <linearGradient id="agx-bg" x1="1" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="100%" stop-color="#f4f7fb"/>
    </linearGradient>
    <linearGradient id="agx-prot-shell" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#dbeafe"/>
      <stop offset="52%" stop-color="#e0f2fe"/>
      <stop offset="100%" stop-color="#ccfbf1"/>
    </linearGradient>
    <linearGradient id="agx-helix-front" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#18a595"/>
      <stop offset="100%" stop-color="#0b63ce"/>
    </linearGradient>
    <linearGradient id="agx-helix-back" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#93c5fd"/>
      <stop offset="100%" stop-color="#5eead4"/>
    </linearGradient>
    <radialGradient id="agx-cavity-depth" cx="48%" cy="52%" r="55%">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="60%" stop-color="#f0f9ff"/>
      <stop offset="88%" stop-color="#cde8fd" stop-opacity=".72"/>
      <stop offset="100%" stop-color="#93c5fd" stop-opacity=".55"/>
    </radialGradient>
    <radialGradient id="agx-orb-rad" cx="45%" cy="45%" r="55%">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="42%" stop-color="#ff9a6e"/>
      <stop offset="100%" stop-color="#e8643a" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="agx-sail-l" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="100%" stop-color="#ebf2fb"/>
    </linearGradient>
    <linearGradient id="agx-sail-r" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#d9f4f0"/>
      <stop offset="100%" stop-color="#b8e5df"/>
    </linearGradient>
    <circle id="agx-gc" r="1"/>
    <rect id="agx-gs" x="-.886" y="-.886" width="1.772" height="1.772"/>
    <path id="agx-gt" d="M0-1.55L1.35.78H-1.35Z"/>
    <path id="agx-gd" d="M0-1.25L1.25 0 0 1.25-1.25 0Z"/>
  </defs>

  <rect width="560" height="315" rx="14" fill="url(#agx-bg)"/>
  <path d="M26 289H534" stroke="#dce3ed" stroke-width=".8"/>

  <!-- LEFT: SCULPTED PROTEIN BINDING CAVITY (ALPHA-HELIX + BETA-SHEET + CUTAWAY SURFACE CLEFT) -->
  <g aria-hidden="true">
    <ellipse cx="136" cy="176" rx="98" ry="92" fill="#e2edf8" opacity=".32"/>

    <!-- Outer globular protein Connolly cutaway surface (C-cleft opening toward upper-right exit) -->
    <path d="M188 76
             C160 56 110 58 74 84
             C38 110 28 160 42 204
             C54 242 94 264 144 262
             C188 260 226 232 236 194
             C241 176 234 160 220 154
             C205 148 196 164 190 184
             C182 212 158 227 130 225
             C98 223 78 198 80 168
             C82 136 108 112 142 110
             C162 109 176 116 186 112
             C198 107 202 86 188 76 Z"
          fill="url(#agx-prot-shell)" stroke="#7faee0" stroke-width="1.35"/>

    <!-- Inner hydrophobic pocket rim contour -->
    <path d="M186 112 C176 116 162 109 142 110 C108 112 82 136 80 168 C78 198 98 223 130 225 C158 227 182 212 190 184 C196 164 205 148 220 154 C224 138 212 114 186 112 Z"
          fill="url(#agx-cavity-depth)" stroke="#18a595" stroke-width="1.15" stroke-dasharray="3.2 2.2" opacity=".92"/>
    <path d="M104 134 C89 152 89 184 108 206 C126 222 158 221 176 200" fill="none" stroke="#18a595" stroke-width=".7" opacity=".35"/>

    <!-- Left Wall Alpha-Helix Ribbon -->
    <g stroke-linecap="round" stroke-linejoin="round">
      <path d="M51 124 C63 116 74 130 64 142" fill="none" stroke="url(#agx-helix-back)" stroke-width="5.6" opacity=".78"/>
      <path d="M47 152 C60 144 72 160 60 172" fill="none" stroke="url(#agx-helix-back)" stroke-width="5.6" opacity=".78"/>
      <path d="M51 182 C64 174 76 190 66 202" fill="none" stroke="url(#agx-helix-back)" stroke-width="5.6" opacity=".78"/>
      <path d="M64 112 C48 118 46 132 64 140" fill="none" stroke="url(#agx-helix-front)" stroke-width="6.6"/>
      <path d="M64 140 C44 146 44 162 62 170" fill="none" stroke="url(#agx-helix-front)" stroke-width="6.6"/>
      <path d="M62 170 C46 176 48 192 66 200" fill="none" stroke="url(#agx-helix-front)" stroke-width="6.6"/>
      <path d="M66 200 C54 210 62 224 82 232" fill="none" stroke="#18a595" stroke-width="3.6" opacity=".84"/>
    </g>

    <!-- Upper Beta-Strand Ribbon Arrow -->
    <path d="M84 94 C110 72 146 70 174 82" fill="none" stroke="#0b63ce" stroke-width="5.2" stroke-linecap="round" opacity=".76"/>
    <polygon points="185,86 169,76 166,89" fill="#0b63ce" opacity=".86"/>

    <!-- Lower Activation Loop Beta-Strand + Mini-Helix Turn -->
    <path d="M100 245 C138 255 184 242 208 212" fill="none" stroke="#18a595" stroke-width="4.5" stroke-linecap="round" opacity=".76"/>
    <polygon points="215,202 200,211 211,219" fill="#18a595" opacity=".86"/>
    <path d="M214 168 C227 174 226 188 214 195" fill="none" stroke="#0b63ce" stroke-width="3.4" stroke-linecap="round" opacity=".55"/>

    <!-- Subtle 3D Isometric Docking Grid Box centered on the cavity -->
    <g stroke-linejoin="round" stroke-linecap="round" opacity=".74">
      <path d="M126 106 L218 122 V204 L126 188 Z" fill="none" stroke="#94a3b8" stroke-width=".65" stroke-dasharray="2.4 2.4" opacity=".55"/>
      <path d="M84 134 L172 148 V230 L84 216 Z" fill="#ffffff" fill-opacity=".14" stroke="#0b63ce" stroke-width=".85"/>
      <path d="M172 148 L218 122 V204 L172 230 Z" fill="#e0f2fe" fill-opacity=".12" stroke="#0b63ce" stroke-width=".85"/>
      <path d="M84 134 L126 106 L218 122 L172 148 Z" fill="#ffffff" fill-opacity=".18" stroke="#0b63ce" stroke-width=".8"/>
      <circle cx="84" cy="134" r="1.8" fill="#0b63ce"/>
      <circle cx="172" cy="148" r="1.8" fill="#0b63ce"/>
      <circle cx="172" cy="230" r="1.8" fill="#0b63ce"/>
      <circle cx="84" cy="216" r="1.8" fill="#0b63ce"/>
      <circle cx="218" cy="204" r="1.8" fill="#0b63ce"/>
    </g>

    <!-- Protein Pocket Key Residues + Pulsing H-Bond Contacts -->
    <g class="agx-hbonds" stroke-linecap="round">
      <line x1="112" y1="168" x2="94" y2="156" stroke="#0b63ce" stroke-width="1.1" stroke-dasharray="2.5 2"/>
      <line x1="145" y1="158" x2="150" y2="122" stroke="#18a595" stroke-width="1.1" stroke-dasharray="2.5 2"/>
      <line x1="172" y1="183" x2="196" y2="188" stroke="#0b63ce" stroke-width="1.1" stroke-dasharray="2.5 2"/>
      <line x1="138" y1="190" x2="128" y2="216" stroke="#18a595" stroke-width="1.1" stroke-dasharray="2.5 2"/>
    </g>
    <g>
      <circle cx="94" cy="156" r="2.7" fill="#ffffff" stroke="#0b63ce" stroke-width="1.2"/>
      <text class="agx-res" x="98" y="148">Met318</text>
      <circle cx="150" cy="122" r="2.7" fill="#ffffff" stroke="#18a595" stroke-width="1.2"/>
      <text class="agx-res" x="155" y="122">Thr315</text>
      <circle cx="196" cy="188" r="2.7" fill="#ffffff" stroke="#0b63ce" stroke-width="1.2"/>
      <text class="agx-res" x="201" y="191">Asp381</text>
      <circle cx="128" cy="216" r="2.7" fill="#ffffff" stroke="#18a595" stroke-width="1.2"/>
      <text class="agx-res" x="114" y="232">Phe382</text>
    </g>

    <!-- 4 ROTATING DRUG MOLECULES INSIDE THE PROTEIN CAVITY -->
    <!-- Molecule 1: Imatinib (STI) -->
    <g class="agx-mol-slot agx-mol-1" stroke-linecap="round" stroke-linejoin="round">
      <polygon points="112,168 124,159 137,166 137,181 124,188 112,181" fill="#ffffff" fill-opacity=".95" stroke="#16325f" stroke-width="1.45"/>
      <line x1="116" y1="170" x2="124" y2="164" stroke="#0b63ce" stroke-width=".95"/>
      <polyline points="137,166 147,156 158,164" fill="none" stroke="#16325f" stroke-width="1.5"/>
      <polygon points="158,164 171,158 182,166 182,181 169,188 158,180" fill="#ffffff" fill-opacity=".95" stroke="#16325f" stroke-width="1.45"/>
      <circle cx="170" cy="173" r="5.5" fill="none" stroke="#18a595" stroke-width=".9" stroke-dasharray="2 1.6"/>
      <circle cx="112" cy="168" r="4.5" fill="#0b63ce" stroke="#ffffff" stroke-width="1"/>
      <text class="agx-atom" x="112" y="170.1" text-anchor="middle">N</text>
      <circle cx="147" cy="156" r="4.5" fill="#18a595" stroke="#ffffff" stroke-width="1"/>
      <text class="agx-atom" x="147" y="158.1" text-anchor="middle">N</text>
      <circle cx="169" cy="187" r="4.5" fill="#e8643a" stroke="#ffffff" stroke-width="1"/>
      <text class="agx-atom" x="169" y="189.1" text-anchor="middle">O</text>
    </g>

    <!-- Molecule 2: Dasatinib (1N1) -->
    <g class="agx-mol-slot agx-mol-2" stroke-linecap="round" stroke-linejoin="round">
      <polygon points="110,172 121,161 134,167 131,182 116,184" fill="#ffffff" fill-opacity=".95" stroke="#16325f" stroke-width="1.45"/>
      <polyline points="134,167 146,158 157,165" fill="none" stroke="#16325f" stroke-width="1.5"/>
      <polygon points="157,165 170,159 182,167 182,182 169,189 157,181" fill="#ffffff" fill-opacity=".95" stroke="#16325f" stroke-width="1.45"/>
      <line x1="182" y1="167" x2="191" y2="161" stroke="#16325f" stroke-width="1.35"/>
      <circle cx="121" cy="161" r="4.5" fill="#d97706" stroke="#ffffff" stroke-width="1"/>
      <text class="agx-atom" x="121" y="163.1" text-anchor="middle">S</text>
      <circle cx="146" cy="158" r="4.5" fill="#0b63ce" stroke="#ffffff" stroke-width="1"/>
      <text class="agx-atom" x="146" y="160.1" text-anchor="middle">N</text>
      <circle cx="191" cy="161" r="5.0" fill="#18a595" stroke="#ffffff" stroke-width="1"/>
      <text class="agx-atom-sm" x="191" y="162.9" text-anchor="middle">Cl</text>
    </g>

    <!-- Molecule 3: Methotrexate (MTX) -->
    <g class="agx-mol-slot agx-mol-3" stroke-linecap="round" stroke-linejoin="round">
      <polygon points="104,168 115,160 126,167 126,181 115,188 104,181" fill="#ffffff" fill-opacity=".95" stroke="#16325f" stroke-width="1.4"/>
      <polygon points="126,167 138,160 149,167 149,181 138,188 126,181" fill="#ffffff" fill-opacity=".95" stroke="#16325f" stroke-width="1.4"/>
      <polyline points="149,174 160,174 170,164 182,172 182,186" fill="none" stroke="#16325f" stroke-width="1.45"/>
      <circle cx="115" cy="160" r="4.4" fill="#0b63ce" stroke="#ffffff" stroke-width="1"/>
      <text class="agx-atom" x="115" y="162.1" text-anchor="middle">N</text>
      <circle cx="138" cy="188" r="4.4" fill="#0b63ce" stroke="#ffffff" stroke-width="1"/>
      <text class="agx-atom" x="138" y="190.1" text-anchor="middle">N</text>
      <circle cx="182" cy="186" r="4.5" fill="#e8643a" stroke="#ffffff" stroke-width="1"/>
      <text class="agx-atom" x="182" y="188.1" text-anchor="middle">O</text>
    </g>

    <!-- Molecule 4: Erlotinib (AQ4) -->
    <g class="agx-mol-slot agx-mol-4" stroke-linecap="round" stroke-linejoin="round">
      <polygon points="108,168 120,161 131,168 131,182 120,189 108,182" fill="#ffffff" fill-opacity=".95" stroke="#16325f" stroke-width="1.4"/>
      <polygon points="131,168 143,161 154,168 154,182 143,189 131,182" fill="#ffffff" fill-opacity=".95" stroke="#16325f" stroke-width="1.4"/>
      <line x1="154" y1="168" x2="166" y2="162" stroke="#16325f" stroke-width="1.5"/>
      <polygon points="166,162 178,159 185,169 179,180 167,181 162,171" fill="#ffffff" fill-opacity=".95" stroke="#16325f" stroke-width="1.4"/>
      <circle cx="108" cy="168" r="4.3" fill="#e8643a" stroke="#ffffff" stroke-width="1"/>
      <text class="agx-atom" x="108" y="170.1" text-anchor="middle">O</text>
      <circle cx="143" cy="161" r="4.4" fill="#0b63ce" stroke="#ffffff" stroke-width="1"/>
      <text class="agx-atom" x="143" y="163.1" text-anchor="middle">N</text>
      <circle cx="154" cy="168" r="4.4" fill="#18a595" stroke="#ffffff" stroke-width="1"/>
      <text class="agx-atom" x="154" y="170.1" text-anchor="middle">N</text>
    </g>

    <!-- Molecule to Point of Light Condensation Orb + Exit Beam -->
    <circle class="agx-condense-ring" cx="144" cy="174" r="15" fill="none" stroke="#ff9a6e" stroke-width="1.7"/>
    <circle class="agx-condense-core" cx="144" cy="174" r="10.5" fill="url(#agx-orb-rad)"/>
    <circle class="agx-condense-core" cx="144" cy="174" r="3.4" fill="#ffffff"/>
    <g class="agx-s0-exit">
      <path class="agx-wake agx-wake-c" d="M144 174 Q182 154 218 128" pathLength="100"/>
      <path class="agx-orb agx-aura" d="M144 174 Q182 154 218 128" pathLength="100"/>
      <path class="agx-orb agx-ball" d="M144 174 Q182 154 218 128" pathLength="100"/>
      <path class="agx-orb agx-core" d="M144 174 Q182 154 218 128" pathLength="100"/>
    </g>

    <!-- Cavity Exit Eyelet at (218, 128) -->
    <circle class="agx-ping-exit" cx="218" cy="128" r="4.4" fill="none" stroke="#ff9a6e" stroke-width="1.1"/>
    <circle cx="218" cy="128" r="4.3" fill="#eef6ff" stroke="#0b63ce" stroke-width="1.15"/>
    <circle cx="218" cy="128" r="1.8" fill="#18a595"/>

    <!-- Protein Scale Bar -->
    <g transform="translate(36 268)">
      <line x1="0" y1="7" x2="24" y2="7" stroke="#16325f" stroke-width="1.1"/>
      <line x1="0" y1="4.5" x2="0" y2="9.5" stroke="#16325f" stroke-width="1"/>
      <line x1="24" y1="4.5" x2="24" y2="9.5" stroke="#16325f" stroke-width="1"/>
      <text class="agx-keyh" x="29" y="9.3">5 Å · PROTEIN BINDING CAVITY</text>
    </g>

    <!-- Live Changing Molecule Nameplate Pill at Bottom -->
    <g transform="translate(28 293.5)">
      <rect x="0" y="0" width="286" height="16.5" rx="8.25" fill="#ffffff" stroke="#d6dde8" stroke-width=".8"/>
      <g class="agx-cap-slot agx-cap-1">
        <circle cx="10" cy="8.25" r="3.1" fill="#ff9a6e"/>
        <text class="agx-mol-lbl" x="18" y="10.7">Imatinib (STI) · ABL1</text>
        <text class="agx-mol-pk" x="256" y="10.7" text-anchor="end">pK 9.8 · 0.16 nM</text>
        <text class="agx-mol-idx" x="278" y="10.5" text-anchor="end">1/4</text>
      </g>
      <g class="agx-cap-slot agx-cap-2">
        <circle cx="10" cy="8.25" r="3.1" fill="#18a595"/>
        <text class="agx-mol-lbl" x="18" y="10.7">Dasatinib (1N1) · ABL1</text>
        <text class="agx-mol-pk" x="256" y="10.7" text-anchor="end">pK 10.1 · 0.08 nM</text>
        <text class="agx-mol-idx" x="278" y="10.5" text-anchor="end">2/4</text>
      </g>
      <g class="agx-cap-slot agx-cap-3">
        <circle cx="10" cy="8.25" r="3.1" fill="#0b63ce"/>
        <text class="agx-mol-lbl" x="18" y="10.7">Methotrexate (MTX) · DHFR</text>
        <text class="agx-mol-pk" x="256" y="10.7" text-anchor="end">pK 9.1 · 0.79 nM</text>
        <text class="agx-mol-idx" x="278" y="10.5" text-anchor="end">3/4</text>
      </g>
      <g class="agx-cap-slot agx-cap-4">
        <circle cx="10" cy="8.25" r="3.1" fill="#e8643a"/>
        <text class="agx-mol-lbl" x="18" y="10.7">Erlotinib (AQ4) · EGFR</text>
        <text class="agx-mol-pk" x="256" y="10.7" text-anchor="end">pK 8.4 · 4.0 nM</text>
        <text class="agx-mol-idx" x="278" y="10.5" text-anchor="end">4/4</text>
      </g>
    </g>
    <text class="agx-keyh" x="530" y="304.3" text-anchor="end">CAVITY → 4 ENGINES → 3-CNN → ΔpK TAIL</text>
  </g>

  <!-- RIGHT: CROSS-FREE ORIGAMI KITE + 4 ENGINES + 3-CNN HUB + GATED AFFINITY TAIL -->
  <g class="kite-svg-kite-group">
    <g class="agx-tether">
      <g class="agx-bank">
        <!-- L1: +/-1.0 pK Affinity Tolerance Ribbon -->
        <g transform="translate(446 104)">
          <g class="agx-j" style="--agx-a:1.1deg;animation-delay:-3.8s">
            <path d="M0 0C4 14 20 22 24 35" fill="none" stroke="#dcf1ee" stroke-width="12" stroke-dasharray="0 4 200"/>
            <g transform="translate(24 35)">
              <g class="agx-j" style="--agx-a:1.7deg;animation-delay:-2.8s">
                <circle r="6" fill="#dcf1ee"/>
                <path d="M0 0C4 12 -9 24 -4 37" fill="none" stroke="#dcf1ee" stroke-width="12"/>
                <g transform="translate(-4 37)">
                  <g class="agx-j" style="--agx-a:2.3deg;animation-delay:-1.9s">
                    <circle r="6" fill="#dcf1ee"/>
                    <path d="M0 0C4 12 24 20 28 34" fill="none" stroke="#dcf1ee" stroke-width="12"/>
                    <g transform="translate(28 34)">
                      <g class="agx-j" style="--agx-a:2.9deg;animation-delay:-.9s">
                        <circle r="6" fill="#dcf1ee"/>
                        <path d="M0 0C4 12 -2 23 10 35" fill="none" stroke="#dcf1ee" stroke-width="12" stroke-linecap="round"/>
                      </g>
                    </g>
                  </g>
                </g>
              </g>
            </g>
          </g>
        </g>

        <!-- L2: Cross-Free Folded Origami Kite Sail -->
        <polygon points="446,16 408,54 446,104" fill="url(#agx-sail-l)"/>
        <polygon points="446,16 484,54 446,104" fill="url(#agx-sail-r)"/>
        <polygon points="446,16 484,54 446,104 408,54" fill="none" stroke="#16325f" stroke-width="1.15" stroke-linejoin="round"/>
        <line x1="446" y1="18" x2="446" y2="102" stroke="#ffffff" stroke-width=".95" opacity=".85"/>

        <!-- L3: Stage 3 — 4 Engine Corners converging into Central 3-CNN Boltz-2 Hub -->
        <g class="agx-s3-cnn agx-teal">
          <path class="agx-wake agx-wake-c" d="M446 16L446 56" pathLength="100"/><path class="agx-orb agx-aura" d="M446 16L446 56" pathLength="100"/><path class="agx-orb agx-ball" d="M446 16L446 56" pathLength="100"/><path class="agx-orb agx-core" d="M446 16L446 56" pathLength="100"/>
          <path class="agx-wake agx-wake-c" d="M484 54L446 56" pathLength="100"/><path class="agx-orb agx-aura" d="M484 54L446 56" pathLength="100"/><path class="agx-orb agx-ball" d="M484 54L446 56" pathLength="100"/><path class="agx-orb agx-core" d="M484 54L446 56" pathLength="100"/>
          <path class="agx-wake agx-wake-c" d="M446 104L446 56" pathLength="100"/><path class="agx-orb agx-aura" d="M446 104L446 56" pathLength="100"/><path class="agx-orb agx-ball" d="M446 104L446 56" pathLength="100"/><path class="agx-orb agx-core" d="M446 104L446 56" pathLength="100"/>
          <path class="agx-wake agx-wake-c" d="M408 54L446 56" pathLength="100"/><path class="agx-orb agx-aura" d="M408 54L446 56" pathLength="100"/><path class="agx-orb agx-ball" d="M408 54L446 56" pathLength="100"/><path class="agx-orb agx-core" d="M408 54L446 56" pathLength="100"/>
        </g>

        <!-- Stage 4: Consensus Hub down South Stem to Affinity Tail Root -->
        <g class="agx-s4-stem">
          <path class="agx-wake agx-wake-c" d="M446 56V104" pathLength="100"/><path class="agx-orb agx-aura" d="M446 56V104" pathLength="100"/><path class="agx-orb agx-ball" d="M446 56V104" pathLength="100"/><path class="agx-orb agx-core" d="M446 56V104" pathLength="100"/>
        </g>

        <!-- Central 3-CNN Boltz-2 Consensus Core + Leader Glint -->
        <path d="M446 56L408 24H396" fill="none" stroke="#18a595" stroke-width=".7"/>
        <path class="agx-cnn-leader" d="M446 56L408 24H396" pathLength="100"/>
        <circle class="agx-hub-glow" cx="446" cy="56" r="8.2" fill="#ff9a6e" opacity="0"/>
        <circle class="agx-ping-hub" cx="446" cy="56" r="4.8" fill="none" stroke="#18a595" stroke-width="1.15"/>
        <circle cx="446" cy="56" r="3.8" fill="#18a595" stroke="#ffffff" stroke-width="1.15"/>
        <circle class="agx-hub-glow" cx="446" cy="56" r="2.2" fill="#ffffff" opacity="0"/>
        <text class="agx-hubt" x="392" y="26.5" text-anchor="end">3-CNN · Boltz-2</text>

        <!-- L4: 3-Point Aerodynamic Bridle + Stage 2 Corner Charge Orbs -->
        <g class="kite-bridle-3pt" data-bridle-targets="QVINA2,KITE3,GNINA">
          <g stroke="#ffffff" stroke-width="1.8" stroke-linecap="round" opacity=".88">
            <line x1="424" y1="70" x2="408" y2="54"/>
            <line x1="424" y1="70" x2="446" y2="16"/>
            <line x1="424" y1="70" x2="484" y2="54"/>
          </g>
          <g stroke="#16325f" stroke-width=".75" stroke-linecap="round" opacity=".72">
            <line x1="424" y1="70" x2="408" y2="54"/>
            <line x1="424" y1="70" x2="446" y2="16"/>
            <line x1="424" y1="70" x2="484" y2="54"/>
          </g>
          <g class="agx-s2-bridle agx-blue">
            <path class="agx-wake agx-wake-c" d="M424 70L408 54" pathLength="100"/><path class="agx-orb agx-aura" d="M424 70L408 54" pathLength="100"/><path class="agx-orb agx-ball" d="M424 70L408 54" pathLength="100"/><path class="agx-orb agx-core" d="M424 70L408 54" pathLength="100"/>
            <path class="agx-wake agx-wake-c" d="M424 70L446 16" pathLength="100"/><path class="agx-orb agx-aura" d="M424 70L446 16" pathLength="100"/><path class="agx-orb agx-ball" d="M424 70L446 16" pathLength="100"/><path class="agx-orb agx-core" d="M424 70L446 16" pathLength="100"/>
            <path class="agx-wake agx-wake-c" d="M424 70L484 54" pathLength="100"/><path class="agx-orb agx-aura" d="M424 70L484 54" pathLength="100"/><path class="agx-orb agx-ball" d="M424 70L484 54" pathLength="100"/><path class="agx-orb agx-core" d="M424 70L484 54" pathLength="100"/>
            <path class="agx-wake agx-wake-c" d="M424 70L446 104" pathLength="100"/><path class="agx-orb agx-aura" d="M424 70L446 104" pathLength="100"/><path class="agx-orb agx-ball" d="M424 70L446 104" pathLength="100"/><path class="agx-orb agx-core" d="M424 70L446 104" pathLength="100"/>
          </g>
          <circle cx="424" cy="70" r="2.1" fill="#16325f" stroke="#ffffff" stroke-width=".85"/>
        </g>

        <!-- L5: Articulated Delta-pK Affinity Tail with Cycle-Gated Bead Delivery -->
        <g class="agx-s5-tail" transform="translate(446 104)">
          <g class="agx-j agx-s5a" style="--agx-a:1.1deg;animation-delay:-3.8s">
            <path class="agx-spine" d="M0 0C4 14 20 22 24 35"/>
            <path class="agx-wake agx-wake-c" d="M0 0C4 14 20 22 24 35" pathLength="100"/><path class="agx-orb agx-aura" d="M0 0C4 14 20 22 24 35" pathLength="100"/><path class="agx-orb agx-ball" d="M0 0C4 14 20 22 24 35" pathLength="100"/><path class="agx-orb agx-core" d="M0 0C4 14 20 22 24 35" pathLength="100"/>
            <use class="agx-m" href="#agx-gd" transform="translate(6 12) scale(2.0)" opacity=".45"/>
            <g transform="translate(20 28)">
              <circle class="agx-aff-ping agx-aff-ping-1" r="5.2" fill="none" stroke="#ff9a6e" stroke-width="1.1"/>
              <g class="agx-aff-new agx-aff-1">
                <circle r="4.5" fill="#ff9a6e" stroke="#ffffff" stroke-width="1.15"/>
                <text class="agx-tail-tag" x="7.5" y="2.2">STI · 9.8</text>
              </g>
            </g>
            <g transform="translate(24 35)">
              <g class="agx-j agx-s5b" style="--agx-a:1.7deg;animation-delay:-2.8s">
                <path class="agx-spine" d="M0 0C4 12 -9 24 -4 37"/>
                <g class="agx-gate-2">
                  <path class="agx-wake agx-wake-c" d="M0 0C4 12 -9 24 -4 37" pathLength="100"/><path class="agx-orb agx-aura" d="M0 0C4 12 -9 24 -4 37" pathLength="100"/><path class="agx-orb agx-ball" d="M0 0C4 12 -9 24 -4 37" pathLength="100"/><path class="agx-orb agx-core" d="M0 0C4 12 -9 24 -4 37" pathLength="100"/>
                </g>
                <use class="agx-m" href="#agx-gt" transform="translate(-3 10) scale(2.0)" opacity=".45"/>
                <g transform="translate(-5 26)">
                  <circle class="agx-aff-ping agx-aff-ping-2" r="5.2" fill="none" stroke="#18a595" stroke-width="1.1"/>
                  <g class="agx-aff-new agx-aff-2">
                    <circle r="4.7" fill="#18a595" stroke="#ffffff" stroke-width="1.15"/>
                    <text class="agx-tail-tag" x="-8" y="2.2" text-anchor="end">1N1 · 10.1</text>
                  </g>
                </g>
                <g transform="translate(-4 37)">
                  <g class="agx-j agx-s5c" style="--agx-a:2.3deg;animation-delay:-1.9s">
                    <path class="agx-spine" d="M0 0C4 12 24 20 28 34"/>
                    <g class="agx-gate-3">
                      <path class="agx-wake agx-wake-c" d="M0 0C4 12 24 20 28 34" pathLength="100"/><path class="agx-orb agx-aura" d="M0 0C4 12 24 20 28 34" pathLength="100"/><path class="agx-orb agx-ball" d="M0 0C4 12 24 20 28 34" pathLength="100"/><path class="agx-orb agx-core" d="M0 0C4 12 24 20 28 34" pathLength="100"/>
                    </g>
                    <use class="agx-m" href="#agx-gs" transform="translate(8 10) scale(2.0)" opacity=".45"/>
                    <g transform="translate(22 25)">
                      <circle class="agx-aff-ping agx-aff-ping-3" r="5.2" fill="none" stroke="#0b63ce" stroke-width="1.1"/>
                      <g class="agx-aff-new agx-aff-3">
                        <circle r="4.4" fill="#0b63ce" stroke="#ffffff" stroke-width="1.15"/>
                        <text class="agx-tail-tag" x="7.5" y="2.2">MTX · 9.1</text>
                      </g>
                    </g>
                    <g transform="translate(28 34)">
                      <g class="agx-j agx-s5d" style="--agx-a:2.9deg;animation-delay:-.9s">
                        <path class="agx-spine" d="M0 0C4 12 -2 23 10 35"/>
                        <g class="agx-gate-4">
                          <path class="agx-wake agx-wake-c" d="M0 0C4 12 -2 23 10 35" pathLength="100"/><path class="agx-orb agx-aura" d="M0 0C4 12 -2 23 10 35" pathLength="100"/><path class="agx-orb agx-ball" d="M0 0C4 12 -2 23 10 35" pathLength="100"/><path class="agx-orb agx-core" d="M0 0C4 12 -2 23 10 35" pathLength="100"/>
                        </g>
                        <g transform="translate(9 31)">
                          <polygon points="0,-7.6 6.6,-3.8 6.6,3.8 0,7.6 -6.6,3.8 -6.6,-3.8" fill="none" stroke="#18a595" stroke-width=".65" opacity=".62"/>
                          <circle class="agx-aff-ping agx-aff-ping-4" r="5.4" fill="none" stroke="#e8643a" stroke-width="1.1"/>
                          <g class="agx-aff-new agx-aff-4">
                            <circle r="4.6" fill="#e8643a" stroke="#ffffff" stroke-width="1.15"/>
                            <text class="agx-tail-tag" x="-9.5" y="2.2" text-anchor="end">AQ4 · 8.4</text>
                          </g>
                        </g>
                      </g>
                    </g>
                  </g>
                </g>
              </g>
            </g>
          </g>
        </g>

        <!-- L6: 4 Engine Vertices with Synchronized Corner Pings and Halos -->
        <g>
          <circle class="agx-corner-halo" cx="446" cy="16" r="7.5" fill="#38bdf8"/>
          <circle class="agx-ping-corner" cx="446" cy="16" r="4.8" fill="none" stroke="#0b63ce" stroke-width="1.05"/>
          <use class="agx-m" href="#agx-gc" transform="translate(446 16) scale(3.4)"/>
          <text class="agx-eng" x="455" y="18.8">KITE3</text>
        </g>
        <g>
          <circle class="agx-corner-halo" cx="484" cy="54" r="7.5" fill="#38bdf8"/>
          <circle class="agx-ping-corner" cx="484" cy="54" r="4.8" fill="none" stroke="#0b63ce" stroke-width="1.05"/>
          <use class="agx-m" href="#agx-gs" transform="translate(484 54) scale(3.4)"/>
          <text class="agx-eng" x="493" y="57">GNINA</text>
        </g>
        <g>
          <circle class="agx-corner-halo" cx="446" cy="104" r="7.5" fill="#38bdf8"/>
          <circle class="agx-ping-corner" cx="446" cy="104" r="4.8" fill="none" stroke="#0b63ce" stroke-width="1.05"/>
          <use class="agx-m" href="#agx-gt" transform="translate(446 104) scale(3.4)"/>
          <text class="agx-eng" x="435" y="112" text-anchor="end">KITE-GA</text>
        </g>
        <g>
          <circle class="agx-corner-halo" cx="408" cy="54" r="7.5" fill="#38bdf8"/>
          <circle class="agx-ping-corner" cx="408" cy="54" r="4.8" fill="none" stroke="#0b63ce" stroke-width="1.05"/>
          <use class="agx-m" href="#agx-gd" transform="translate(408 54) scale(3.4)"/>
          <text class="agx-eng" x="399" y="57" text-anchor="end">QVINA2</text>
        </g>
      </g>

      <!-- Main Catenary Kite Line + Stage 1 Light Orb -->
      <path d="M218 128Q328 110 424 70" fill="none" stroke="#16325f" stroke-width="1.0" stroke-linecap="round"/>
      <g class="agx-s1-line">
        <path class="agx-wake agx-wake-c" d="M218 128Q328 110 424 70" pathLength="100"/>
        <path class="agx-orb agx-aura" d="M218 128Q328 110 424 70" pathLength="100"/>
        <path class="agx-orb agx-ball" d="M218 128Q328 110 424 70" pathLength="100"/>
        <path class="agx-orb agx-core" d="M218 128Q328 110 424 70" pathLength="100"/>
      </g>
      <circle class="agx-ping-knot" cx="424" cy="70" r="4.2" fill="none" stroke="#ff9a6e" stroke-width="1.05"/>
      <circle cx="424" cy="70" r="1.6" fill="#16325f"/>
    </g>
  </g>

  <!-- Right-Center Colophon & Legend -->
  <g transform="translate(260 238)">
    <path d="M0 0H184" stroke="#dce3ed" stroke-width=".65"/>
    <text class="agx-keyh" x="0" y="10">KITE ENSEMBLE · LIVE SCREENING (4 LIGANDS)</text>
    <path d="M0 20H10" stroke="#dcf1ee" stroke-width="5.5"/>
    <path d="M0 20H10" stroke="#18a595" stroke-width="1"/>
    <text class="agx-note" x="15" y="22.5">ΔpK affinity tail · ±1.0 pK band</text>
    <circle cx="5" cy="34" r="3" fill="#ff9a6e"/>
    <text class="agx-lead" x="15" y="36.5">● KITE3 ■ GNINA ▲ GA ◆ QVINA2 → Boltz-2 pK</text>
  </g>

  <rect x=".5" y=".5" width="559" height="314" rx="14" fill="none" stroke="#d6dde8" pointer-events="none"/>
</svg>`;

export const WELCOME_SCENES = [
  {
    id: 'antigravity',
    model: 'KITE Plate',
    title: 'Protein Cavity & Live Affinity Tail',
    trTitle: 'Protein Kavitesi · 4-Motor Uçurtma & Canlı ΔpK Kuyruğu',
    caption: 'Sculpted protein binding cavity · 4 rotating ligands → 4 engines → 3-CNN · Boltz-2 → ΔpK tail',
    svg: AG_SCENE_SVG,
  },
];

export function getWelcomeSceneById(id) {
  const key = String(id || '').trim().toLowerCase();
  return WELCOME_SCENES.find((s) => s.id === key) || WELCOME_SCENES[0];
}
