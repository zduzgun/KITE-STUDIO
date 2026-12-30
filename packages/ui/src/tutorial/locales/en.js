// SPDX-License-Identifier: Apache-2.0
// English string dictionary for KITE Studio Guided Virtual-Cursor Tutorials.

export const EN_STRINGS = Object.freeze({
  ui: {
    brand: 'Guided Tutorial',
    stepOf: 'Step {cur} / {total}',
    next: 'Next →',
    finish: 'Finish & Explore ✓',
    back: '‹ Back',
    replay: '↻ Replay',
    takeControl: 'Take Control',
    resume: 'Resume Tour',
    exit: 'Exit',
    watchCursor: 'Watch Cursor Do It',
    tryYourself: 'Try It Yourself',
    running: 'Running live calculation…',
    waitingTarget: 'Locating control…',
    pausedByUserTitle: 'You took control',
    pausedByUserBody: 'Explore the 3D scene or adjust controls freely. Click Resume Tour whenever you want the guided cursor to continue.',
    pauseConfirmTitle: 'Pause or exit tutorial?',
    pauseConfirmBody: 'You can resume right where you left off, or exit and return cleanly to the Welcome screen.',
    confirmExit: 'Exit to Welcome',
    cancelAction: 'Cancel Calculation',
    targetMissingTitle: 'Control temporarily unavailable',
    targetMissingBody: 'This control is hidden in the current layout or transport mode. You can retry or continue to the next step.',
    retry: 'Retry',
    skipStep: 'Skip Step →',
    badgeLive: 'LIVE',
    badgeReference: 'REFERENCE',
    badgeIllustrative: 'ILLUSTRATIVE',
    scopeOutOfScope: 'Tutorial speed profile · outside Astex85 benchmark scope (exh < 8)',
    scopeInScope: 'Matches Astex85 benchmark protocol',
    optionalChallengeTag: 'Optional Challenge',
    startNextTour: 'Start {code}: {title} →',
    preflightTitle: 'Active workspace detected',
    preflightBody: 'Starting a guided tutorial clears the current workspace so bundled tutorial data never mixes with your own project.',
    preflightReasonsLabel: 'Active items that will be cleared:',
    preflightSaveFirst: 'Save .kiteproj First',
    preflightDiscardStart: 'Discard & Start Tutorial',
    preflightCancel: 'Cancel',
    preflightBusyTitle: 'Operation in progress',
    preflightBusyBody: 'Please wait for the active calculation or export to finish before starting a tutorial.',
  },
  t0: {
    title: 'Your First Molecular Complex',
    subtitle: '90-second pipeline tour on T4 Lysozyme + JZ4 (3HTB)',
    steps: {
      load: {
        title: 'Load a real crystal structure (3HTB)',
        body: 'We start with T4 Lysozyme bound to a compact buried fragment (JZ4, PDB 3HTB). Loading happens locally in Rust — zero files leave your machine.',
        status: '3HTB loaded into the live workspace',
      },
      analyzeTab: {
        title: 'Inspect the complex in Analyze & 3D',
        body: 'KITE Studio organizes structural workflows into 5 tabs: Docking, Analyze & 3D, Studio Render, MD Analysis, and Affinity. Let us open Tab 2 first.',
        status: 'Tab 2 (Analyze & 3D) active',
      },
      focusPocket: {
        title: 'Focus directly on the binding pocket',
        body: 'Instead of hunting through 1,300+ protein atoms manually, Focus Ligand centers the 3D Mol* camera directly on JZ4 and its surrounding cavity.',
        status: '3D camera centered on JZ4 — try dragging the 3D view freely',
      },
      contacts: {
        title: 'Compute deterministic pocket interactions',
        body: 'Rust computes H-bonds, hydrophobic contacts, π-stacking, and salt bridges directly from 3D coordinates — calibrated against PLIP on 130 complexes.',
        status: 'Non-covalent pocket interactions computed live',
      },
      diagram2d: {
        title: 'View the synchronized 2D interaction map',
        body: 'Every 3D contact is simultaneously mapped onto a publication-ready 2D SVG pocket diagram. Clicking a residue in 2D highlights it in 3D.',
        status: '2D pocket diagram synchronized with 3D scene',
      },
      surface: {
        title: 'Inspect solvent-accessible surface (SES & SASA)',
        body: 'Pure-Rust Euclidean Distance Transform (EDT) builds the Connolly molecular surface and computes Shrake-Rupley SASA (0.11% median parity with FreeSASA).',
        status: 'SES surface mode enabled',
      },
      studio: {
        title: 'Switch to Studio Render — one unified scene',
        body: 'Tab 3 inherits your exact 3D camera, colors, and ligand pose to render publication figures via WebGPU Path Tracing + Intel OIDN (or WebGL2 fallback).',
        status: 'Tour complete! Rotate the 3D canvas freely, click Finish, or launch T1 Live Docking.',
        challenge: 'Click Export ▾ in the top bar or launch T1 to run live AutoDock Vina docking on this pocket.',
      },
    },
  },
  t1: {
    title: 'Live Vina Redocking & Pose Trust',
    subtitle: 'Run real local AutoDock Vina on 3HTB + JZ4 and verify 7 physical checks',
    steps: {
      load: {
        title: 'Open 3HTB in Tab 1: Docking',
        body: 'Redocking removes the known crystal ligand (JZ4) and asks AutoDock Vina to rediscover its binding pose from scratch — the gold standard for validating a docking setup.',
        status: '3HTB ready in Tab 1 (Docking)',
      },
      prep: {
        title: 'Verify receptor & ligand chemistry first',
        body: 'Before docking, KITE Studio runs unified pure-Rust preparation (prep-v2-chemgraph): waters, metals, protonation at pH 7.4, and Gasteiger-Marsili PEOE partial charges (100% AD4 parity with Meeko 0.9.0).',
        status: 'Receptor & ligand preparation audited',
      },
      autoBox: {
        title: 'Define the search box with Crystal Auto-Box',
        body: 'Auto-Box wraps the crystallographic ligand with a 4.0 Å padding margin, focusing sampling inside the true buried cavity instead of wasting search on the protein exterior.',
        status: '3D GridBox generated around JZ4',
      },
      tutorialProfile: {
        title: 'Configure a fast Tutorial Profile (and note scope honesty)',
        body: 'We select AutoDock Vina with exhaustiveness = 4 and fixed seed = 42 so this tutorial finishes in seconds on both Desktop and Browser WASM. Notice the benchmark pill honestly marks exh < 8 as outside the Astex85 protocol.',
        status: 'Vina Tutorial Profile set (exh=4, seed=42)',
      },
      runDocking: {
        title: 'Run live local AutoDock Vina docking',
        body: 'Now the cursor clicks Run Docking. Desktop runs bundled AutoDock Vina v1.2.7; Browser Web App runs our pure-Rust WebAssembly Vina worker locally — you can press Esc to cancel safely at any moment.',
        status: 'Live Vina docking completed locally',
      },
      poseTable: {
        title: 'Compare ranked poses and Ligand Efficiency',
        body: 'Vina returns multiple binding modes ranked by predicted affinity (kcal/mol). Compact fragments like JZ4 achieve strong Ligand Efficiency (LE = −ΔG / N_heavy) despite modest raw ΔG.',
        status: 'Ranked pose table populated',
      },
      crystalOverlay: {
        title: 'Overlay the crystal pose & check RMSD',
        body: 'A strong docking score alone never proves geometric accuracy. Enabling Crystal Overlay compares our redocked Top-1 pose directly against the experimental X-ray structure (success threshold: RMSD ≤ 2.0 Å).',
        status: 'Crystal reference overlay visible alongside Top-1 pose',
      },
      poseTrust: {
        title: 'Audit all 7 Pose Trust physical checks',
        body: 'KITE Studio checks bond lengths, bond angles, aromatic ring planarity, internal clashes, protein steric clashes, cofactor/metal clashes, and preserved chirality — catching unphysical poses that raw scores miss.',
        status: '7/7 Pose Trust physical sanity checks inspected',
      },
      inspectContacts: {
        title: 'Inspect the docked pose in Analyze & 3D',
        body: 'One click carries our docked Top-1 pose directly into Tab 2 to verify hydrogen bonds and hydrophobic packing inside the cavity.',
        status: 'Docked Top-1 contacts & 2D map synchronized',
      },
      challenge: {
        title: 'Redocking & Pose Trust complete!',
        body: 'You just ran an end-to-end live docking workflow from receptor audit to RMSD and Pose Trust verification — without uploading a single file.',
        status: 'All steps verified live',
        challenge: 'Try clicking Pose #2 in Tab 1 to compare its RMSD and contacts, or click Watch Cursor Do It to jump back to Tab 1.',
      },
    },
  },
  t2: {
    title: 'Chemistry Before Compute (pH 7.4)',
    subtitle: 'Why protonation & partial charges on 4DFR + Methotrexate separate 6.94 Å failure from 1.27 Å accuracy',
    steps: {
      load: {
        title: 'Load DHFR + Methotrexate (4DFR)',
        body: 'Dihydrofolate reductase bound to Methotrexate (MTX) is a classic protonation benchmark: MTX carries two carboxylic acids that are deprotonated (Net −2) at physiological pH 7.4.',
        status: '4DFR loaded into Tab 1 (Docking)',
      },
      prepOverview: {
        title: 'Audit receptor heavy atoms, waters & altlocs',
        body: 'Before any docking grid is built, Rust inspects protein heavy atoms, crystallographic waters, cofactors, alternate conformations, and H-bond flips automatically.',
        status: '4DFR receptor preparation audited in Rust',
      },
      chemicalAudit: {
        title: 'Inspect the pH 7.4 chemical-graph audit',
        body: 'Unified prep-v2-chemgraph detects both MTX carboxylates, assigns Net −2 (q = −2.00e) at pH 7.4, and computes Gasteiger–Marsili PEOE partial charges (100% AD4 type parity with Meeko 0.9.0).',
        status: 'MTX chemical audit shows Net −2 at pH 7.4',
      },
      atomInspector: {
        title: 'Open the per-atom Chemical Prep Inspector',
        body: 'Expand the 33-atom inspector table to examine every ligand atom’s AutoDock 4 atom type (OA, HD, A, NA), formal charge, and partial charge — and override individual atoms when needed.',
        status: 'Chemical Prep Inspector expanded (33 MTX heavy atoms)',
      },
      prepOptions: {
        title: 'Review Prep Options (Waters, Metals, pH, Flex)',
        body: 'Every chemistry decision — water retention, metal coordination, physiological pH protonation, and flexible side chains — lives transparently in Prep Options and is logged into RunManifest.',
        status: 'Prep Options panel open',
      },
      phCrystal: {
        title: 'Compare with Crystal As-Is (un-ionized) protonation',
        body: 'Watch what happens when we switch Protonation to Crystal As-Is: Rust re-runs preparation immediately without rule-based carboxylate deprotonation, changing the ligand’s electrostatic state.',
        status: 'Switched to Crystal As-Is protonation live',
      },
      phRestore: {
        title: 'Restore pH 7.4 — documented 6.94 Å → 1.27 Å prep-pipeline ablation',
        body: 'We restore pH 7.4 (Rule-Based). In our verified 4DFR preparation-pipeline smoke ablation (docs/08), the un-prepared/neutralized baseline drifted to 6.94 Å RMSD whereas the full physiological pH 7.4 Net −2 preparation recovered 1.27 Å accuracy.',
        status: 'pH 7.4 restored (REFERENCE prep ablation: 6.94 Å → 1.27 Å)',
      },
      autoBox: {
        title: 'Define the folate pocket with Crystal Auto-Box',
        body: 'Crystal Auto-Box wraps MTX with a 4.0 Å margin so search focuses cleanly on the catalytic site and positively charged arginine anchors.',
        status: '3D GridBox generated around MTX',
      },
      contacts: {
        title: 'Verify salt bridges & H-bonds in Analyze & 3D',
        body: 'Switching to Tab 2 reveals why ionization matters physically: the deprotonated MTX carboxylates form strong electrostatic interactions with pocket basic residues alongside pteridine H-bonds.',
        status: '4DFR pocket contacts & 2D diagram synchronized',
      },
      complete: {
        title: 'Chemistry audit complete!',
        body: 'Always inspect protonation and partial charges before trusting a docking score. Next, see how KITE Studio turns a binding pocket into a journal-ready figure.',
        status: 'All pH 7.4 audit steps completed',
        challenge: 'Jump back to Tab 1 via Watch Cursor Do It to try editing an individual atom charge in the Chemical Prep Inspector, or launch T3.',
      },
    },
  },
  t3: {
    title: 'From Binding Pocket to Publication Figure',
    subtitle: 'ABL1 Kinase + Imatinib (2HYY): MET318 hinge, 2D SVG, SES surface, Studio Render & Methods',
    steps: {
      load: {
        title: 'Load ABL1 Kinase + Imatinib (2HYY)',
        body: 'We load the classic oncology target ABL1 kinase bound to Imatinib (STI, PDB 2HYY) — a 37-heavy-atom Type-II inhibitor stabilizing the DFG-out conformation.',
        status: '2HYY loaded into the live workspace',
      },
      analyzeTab: {
        title: 'Open Tab 2: Analyze & 3D',
        body: 'Tab 2 unites 60+ FPS Mol* 3D inspection, deterministic non-covalent contact profiling, 2D pocket diagrams, and pure-Rust Connolly molecular surfaces.',
        status: 'Tab 2 (Analyze & 3D) active',
      },
      focusPocket: {
        title: 'Frame Imatinib inside the ATP/DFG-out cleft',
        body: 'Focus Ligand centers the 3D camera cleanly onto Imatinib and its immediate kinase hinge and gatekeeper residues. Try orbiting the 3D scene freely.',
        status: '3D camera framed on Imatinib pocket',
      },
      contacts: {
        title: 'Compute deterministic kinase contacts (kite-ifp-v2)',
        body: 'Rust profiles every H-bond, hydrophobic contact, π-stacking, and salt bridge directly from 3D coordinates — identifying the hallmark MET318 hinge H-bond and THR315/GLU286/ASP381 network.',
        status: '2HYY contacts computed locally in Rust',
      },
      interactionsTable: {
        title: 'Inspect exact distances & angles in the table',
        body: 'Every contact row reports donor–acceptor geometry and lets you pin 3D distance rulers or residue labels directly onto the publication scene.',
        status: 'Rust Interactions Table ready',
      },
      diagram2d: {
        title: 'Review the synchronized 2D SVG pocket map',
        body: 'The 2D diagram updates from the exact same interaction set, with colorblind-safe palettes (Okabe–Ito CVD, Nature Mineral) and journal-ready 85 mm single-column export.',
        status: '2D SVG pocket diagram synchronized',
      },
      surface: {
        title: 'Build the Connolly SES surface & SASA metrics',
        body: 'Pure-Rust Euclidean Distance Transform generates the smooth solvent-excluded surface and computes Shrake–Rupley SASA calibrated to 0.11% median parity with FreeSASA.',
        status: 'SES surface & SASA computed live',
      },
      studioTab: {
        title: 'Transfer one unified scene to Tab 3: Studio Render',
        body: 'Tab 3 inherits your exact 3D camera, colors, and surface without re-exporting files, rendering via WebGPU Path Tracing + Intel OIDN (or WebGL2 fallback when WebGPU is unavailable).',
        status: 'Tab 3 (Studio Render) synchronized',
      },
      presets: {
        title: 'Keep quantitative presets separate from artistic covers',
        body: 'Journal White (sci-journal-white) keeps clean studio lighting and crisp silhouette contrast for quantitative figures; Artistic Cover materials (SSS/glass) remain strictly separated for cover art.',
        status: 'Studio style presets inspected',
      },
      methodsModal: {
        title: 'Generate grounded Materials & Methods + BibTeX',
        body: 'Export ▾ → Methods & Citations drafts publication prose strictly from what you actually ran in this session, complete with verified inline references and BibTeX/RIS entries.',
        status: 'Methods & Citations modal opened live',
      },
      complete: {
        title: 'Publication workflow complete!',
        body: 'You walked from a raw crystal complex to 3D/2D pocket analysis, Studio Render, and auto-cited Methods. Click Export ▾ anytime for 300/600 DPI PNG/TIFF plates.',
        status: 'All publication figure steps completed',
        challenge: 'Click Watch Cursor Do It to open the multi-panel Publication Figure (A | B) composer, or launch T4 Virtual Screening.',
      },
    },
  },
  t4: {
    title: 'Virtual Screening, Hit Triage & Tab 5 Affinity',
    subtitle: 'Pose Trust gating, provenance-tagged Booktabs/CSV, and live Rust ROC-AUC / correlation stats',
    steps: {
      load: {
        title: 'Open ABL1 Kinase (2HYY) in Tab 1: Docking',
        body: 'Virtual screening ranks libraries of candidate ligands against a prepared receptor pocket, then triages hits by both binding score and physical validity.',
        status: '2HYY active in Tab 1 (Docking)',
      },
      seedShowcase: {
        title: 'Load the curated 4-hit ABL1 triage showcase',
        body: 'We switch to Batch Docking (1×N) and load a transparently labeled ILLUSTRATIVE 4-ligand kinase panel (Imatinib, Nilotinib analog, a caution lead, and a sterically clashing decoy).',
        status: 'ILLUSTRATIVE 4-hit triage showcase loaded',
      },
      inspectTable: {
        title: 'Compare affinity, LE, and 7-check Pose Trust',
        body: 'Notice row #4 (Steric_clash_decoy4): a decent docking score (−8.95 kcal/mol) hides a severe protein steric clash with gatekeeper THR315 (6/7 Invalid), which Pose Trust immediately flags.',
        status: 'Batch results & Pose Trust badges inspected',
      },
      filterKeep: {
        title: 'Filter to Keep-only hits for assay shortlist',
        body: 'Clicking Keep filters out rejected steric clashes and caution leads so only clean 7/7 PB-Valid hits with intact hinge H-bonds remain in your shortlist.',
        status: 'Filtered to Keep hits (2/4 clean hits)',
      },
      restoreAll: {
        title: 'Restore All rows for transparent reporting',
        body: 'Restoring All keeps every Keep, Review, and Reject decision plus medicinal-chemistry notes auditable for collaborators and reviewers.',
        status: 'All 4 triaged rows visible',
      },
      pubTable: {
        title: 'Inspect provenance-tagged LaTeX Booktabs & SAR',
        body: 'Pub Table & SAR builds ready-to-paste LaTeX Booktabs and Word tables. Notice the automatic [ILLUSTRATIVE TEACHING FIXTURE] disclosure in the caption and % KITE-PROVENANCE header so teaching data is never misquoted as live screening.',
        status: 'Booktabs table opened with ILLUSTRATIVE provenance disclosure',
      },
      triageCsv: {
        title: 'Export provenance-tagged Triage CSV',
        body: 'Triage CSV exports filtered hit decisions, notes, and Pose Trust status — and automatically prepends # provenance_tier=ILLUSTRATIVE whenever showcase fixtures are exported.',
        status: 'Triage CSV & provenance guard verified',
      },
      affinityTab: {
        title: 'Switch to Tab 5: Affinity Workbench',
        body: 'Scoring functions should always be benchmarked quantitatively against experimental Ki/IC50/pK data when assay labels are available.',
        status: 'Tab 5 (Affinity) active',
      },
      liveBenchmark: {
        title: 'Run live pure-Rust affinity benchmark statistics',
        body: 'Now we load an ILLUSTRATIVE 4-compound ABL1 teaching pKi panel and execute live Rust evaluateAffinityBenchmark() against the Vina scores — computing Spearman ρ, Kendall τ, Pearson r, and ROC-AUC locally (raw pK RMSE is intentionally omitted for kcal/mol docking scores).',
        status: 'Live Rust rank correlation (ρ, τ), Pearson r & ROC-AUC computed',
      },
      complete: {
        title: 'Virtual screening & validation tour complete!',
        body: 'Combine Pose Trust filtering, provenance-tagged Booktabs tables, and quantitative Tab 5 validation to make hit selection rigorous and transparent.',
        status: 'All triage & Tab 5 benchmark steps verified',
        challenge: 'Click Watch Cursor Do It to inspect how Methods & Citations automatically embeds the ILLUSTRATIVE provenance disclosure, or launch T5 MD Analysis.',
      },
    },
  },
  t5: {
    title: 'Explore a Molecular Dynamics Trajectory',
    subtitle: 'Stream a 60-frame (3.0 ns) 3HTB L99A/M102Q + JZ4 trajectory in pure-Rust kite-md: RMSD, RMSF, SID & GROMOS clusters',
    steps: {
      openMdTab: {
        title: 'Open Tab 4: MD Analysis',
        body: 'Docking gives a static snapshot. Molecular dynamics (MD) shows whether a ligand actually stays bound as protein loops breathe and water molecules compete over nanoseconds.',
        status: 'Tab 4 (MD Analysis) active',
      },
      loadDemo: {
        title: 'Stream the bundled 60-frame (3.0 ns) MD demo',
        body: 'We stream a compact 370 KiB redistributable teaching trajectory (ILLUSTRATIVE collective-mode dynamics derived from PDB 3HTB · T4 Lysozyme L99A/M102Q + JZ4) straight into our compiled Rust kite-md engine — zero uploads required.',
        status: '60 frames (0.0 → 2950.0 ps · 1,310 atoms) loaded into Rust kite-md',
      },
      runAnalytics: {
        title: 'Run live pure-Rust trajectory analytics',
        body: 'kite-md performs Kabsch backbone alignment, Backbone & Ligand RMSD, per-residue Cα RMSF, Radius of Gyration, Shrake–Rupley SASA, H-bond/SID occupancies, PCA/FEL, GROMOS clustering, and DSSP locally.',
        status: 'Live Rust MD analytics computed across 60 frames',
      },
      inspectKpis: {
        title: 'Read the quantitative stability KPIs',
        body: 'Check Backbone RMSD, Ligand RMSD, Mean Rg, Shrake–Rupley SASA, and Top H-Bond % occupancy at a glance — every number comes directly from your compiled Rust trajectory run.',
        status: 'MD stability KPIs populated live',
      },
      seekPeakFrame: {
        title: 'Scrub the 3D timeline to a conformational excursion',
        body: 'Jumping to Frame 32 (1550.0 ps) updates the 3D Mol* coordinates over our 32-byte binary frame stream and syncs the chart time cursor simultaneously.',
        status: 'Synced to Frame 32 / 60 (1550.0 ps)',
      },
      rmsfChart: {
        title: 'Inspect per-residue flexibility (Cα RMSF)',
        body: 'The RMSF chart separates rigid core helices around the buried pocket from high-mobility surface loops and N/C-termini — clicking any bar focuses that residue in 3D.',
        status: 'Per-residue Cα RMSF chart active',
      },
      rmsf3dHeatmap: {
        title: 'Color the 3D protein cartoon by RMSF flexibility',
        body: 'Toggling 3D RMSF maps per-residue mobility straight onto the 3D cartoon (blue = rigid core, red = flexible lid/loops) so structural dynamics jump out visually.',
        status: '3D RMSF flexibility heatmap mapped onto Mol*',
      },
      sidContacts: {
        title: 'Review Simulation Interaction Diagram (SID) & H-bond %',
        body: 'Static crystal H-bonds often break transiently during dynamics. The SID view and H-bond occupancy table quantify what fraction of the 3.0 ns timeline each contact persists.',
        status: 'SID interaction fraction & H-bond occupancies displayed',
      },
      clustersChart: {
        title: 'Identify dominant conformational clusters (GROMOS)',
        body: 'GROMOS RMSD clustering groups the 60 frames into distinct conformational basins and extracts representative medoids — ready to export into Tab 1 Ensemble Docking Matrix in one click.',
        status: 'GROMOS conformational clusters & medoids ready',
      },
      complete: {
        title: 'MD trajectory analysis complete!',
        body: 'You just streamed, aligned, analyzed, and visualized a 60-frame trajectory locally in Rust — including offline on the Web App. Click MD Pub Figure & Booktabs anytime for a 6-panel A–F journal figure.',
        status: 'All MD trajectory tutorial steps completed',
        challenge: 'Click Watch Cursor Do It to open the 6-panel MD Publication Figure & Booktabs studio, or launch T6 Reproducible Science.',
      },
    },
  },
  t6: {
    title: 'Reproducible Science (KITE Script & .kiteproj)',
    subtitle: 'Deterministic selections, offline SMILES→3D conformers, auto-cited Methods & SHA-256 RunManifests',
    steps: {
      load: {
        title: 'Load ABL1 Kinase (2HYY)',
        body: 'Every GUI action in KITE Studio can be paired with scriptable commands and cryptographic project bundles so collaborators can reproduce your exact analysis months later.',
        status: '2HYY loaded cleanly',
      },
      openScript: {
        title: 'Open the interactive KITE Script console',
        body: 'KITE Script runs locally in Rust on both Desktop and Browser WASM — supporting PyMOL-like selections, distance checks, surface styling, and offline SMILES→3D generation.',
        status: 'KITE Script console opened',
      },
      runSelection: {
        title: 'Define & select the 4.5 Å binding pocket by script',
        body: 'We execute `define pocket = byres (around 4.5 of ligand)` and `select pocket and protein` in Rust — logging exact deterministic atom and residue counts in the console.',
        status: 'Pocket selection executed in Rust',
      },
      runDistance: {
        title: 'Measure the MET318 hinge H-bond programmatically',
        body: 'Running `distance chain A and resn MET and resi 318 and name N, ligand and elem N` verifies exact hinge geometry directly from the script console.',
        status: 'MET318 hinge distance measured by script',
      },
      runSmiles3d: {
        title: 'Generate a 3D ligand from SMILES — 100% offline',
        body: 'Executing `smiles CC(=O)Oc1ccccc1C(=O)O Aspirin_Tutorial` builds a 3D conformer purely in Rust (no RDKit, OpenBabel, or internet needed) and adds it straight to the ligand library.',
        status: 'Aspirin_Tutorial 3D conformer built offline in Rust',
      },
      closeScript: {
        title: 'Close the console — workspace stays live',
        body: 'You can save any command sequence as a `.kitescript` file to replay on new structures or attach as Supplementary Information.',
        status: 'Script console closed; selections & ligand retained',
      },
      methodsAudit: {
        title: 'Audit auto-generated Methods & BibTeX citations',
        body: 'KITE Studio tracks every active module automatically so software versions, algorithms, and citations are never missed when writing your manuscript.',
        status: 'Methods & Citations verified',
      },
      projectAudit: {
        title: 'Inspect SHA-256 RunManifest & .kiteproj integrity',
        body: 'Project ▾ → RunManifest shows content-addressed SHA-256 bundle status and lists per-run docking fingerprints once docking jobs run. Saving a `.kiteproj` archives structures, ligands, camera, labels, and triage into one SHA-256 verified zip.',
        status: 'RunManifest & .kiteproj audit modal opened',
      },
      complete: {
        title: 'Reproducible science workflow complete!',
        body: 'You now have the full KITE Studio toolkit — from guided inspection and live docking to scripting, citations, and SHA-256 verified `.kiteproj` reproducibility bundles.',
        status: 'All guided tutorials completed!',
        challenge: 'Click Project ▾ → Save .kiteproj to archive this session, or click Watch Cursor Do It to reopen KITE Script and try your own commands.',
      },
    },
  },
});
