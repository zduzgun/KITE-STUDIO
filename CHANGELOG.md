# Changelog

All notable changes to **KITE Studio** are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.2.3] - 2026-12-17

### Added
- **Maestro-SID-Grade MD Interaction Timeline & Water Bridges (Phase A, `crates/kite-md/src/interactions.rs`, `packages/ui/src/mdCharts.js`):** Pure-Rust frame-by-frame tracking of **7 non-covalent interaction classes** (`H-Bond`, `Hydrophobic`, `Salt Bridge`, `π–π Stacking`, `Halogen Bond`, `Metal Coordination`, and PBC-exact active-site `Water Bridges` computed from raw solvent oxygens even when `strip_solvent: true`), rendered as dual-panel stacked contact fraction bars + clickable `Residue × Time` heatmap + total-contacts sparkline, with `SID Timeline .csv` export.
- **% MD Occupancy-Annotated 2D Pocket Diagram (`packages/ui/src/diagram2d.js`, `packages/ui/src/panels/mdGeometryPanel.js`):** Renders the active MD snapshot across all 5 publication themes annotated with trajectory-wide `%` occupancy badges on pocket residue pills and interaction distance labels (`Dist: Å · MD %`), with 300 DPI `.png` and vector `.svg` export.
- **Custom Distance / Angle / Dihedral (CV) Monitor & 3D RMSF Flexibility Heatmap (`crates/kite-md`, `apps/shell-tauri/src/main.js`):** Auto-suggested Frame-0 collective variables (`Metal–Ligand`, `Key H-Bond`, rotatable `Ligand Torsion τ1/τ2`, `Pocket Width Cα–Cα`) + custom 2–4 atom selector syntax, circular dihedral statistics (`±180°` wraparound break), Y-aligned 24-bin distribution histogram, CSV export, and one-click `3D RMSF` perceptual Cobalt → Crimson 3D protein heatmap coloring with floating colorbar legend synced across Mol\* and Studio Render.
- **Conformational Dynamics Suite (Phase B, `crates/kite-md/src/{dynamics.rs, dssp.rs}`, `packages/ui/src/mdAdvancedCharts.js`):**
  - **Cα PCA & 2D Boltzmann Free Energy Landscape (`PCA/FEL`):** Deterministic block subspace iteration + Rayleigh–Ritz Jacobi eigen-decomposition, 32×32 KDE-smoothed $\Delta G = -k_B T \ln(P / P_{\max})$ surface, and up to 5 clickable local energy basins (`B1–B5`) that jump 3D Mol\* directly to the representative minimum-energy frame.
  - **Daura (1999) GROMOS RMSD Clustering (`Clusters`):** Configurable cutoff (`Cluster Cutoff Å`), population bars + membership swimlane timeline, one-click medoid jump, and **Multi-MODEL `.pdb`** medoid export (`Medoids .pdb`).
  - **Dynamic Cross-Correlation Matrix (`DCCM`):** Divergent Blue–White–Red $C_{ij} \in [-1, +1]$ allostery heatmap with clickable top correlated & anti-correlated non-local residue pairs.
  - **Kabsch–Sander (1983) DSSP Secondary Structure Timeline (`DSSP`):** Time-resolved `% α-Helix / β-Sheet / Turn / Coil` curves, `Residue × Time` DSSP matrix, and dynamic transition-count residue ranking.
- **Trajectory Binding Energy Curve, GROMACS `.edr/.xvg`, Multi-Replica Compare & 6-Panel Publication Report (Phase C, `crates/kite-md/src/{scoring.rs, edr.rs, compare.rs}`, `packages/ui/src/panels/mdAdvancedPanels.js`):**
  - **Binding Energy Curve (`Energy`):** Pure-Rust **AutoDock Vina (Trott & Olson 2010)** empirical ΔG + 6-term decomposition (`Gauss1`, `Gauss2`, `Hydrophobic`, `H-Bond`, `Metal`, `Repulsion`) and optional **KITE Apex 3-CNN (`CNNscore` + `pK`)** scoring across uniformly sampled frames or GROMOS cluster medoids.
  - **GROMACS `.edr` (XDR binary) & `.xvg` Parser:** Reads `Potential`, `Kinetic En.`, `Total Energy`, `Temperature`, `Pressure`, `Volume`, and `Density` curves directly in Rust.
  - **Multi-Replica & Apo–Holo Comparison (`Compare`):** Pin 2–8 MD runs for shaded `Mean ± SD` ensemble RMSD envelopes and per-residue divergent **ΔRMSF (`Holo − Apo`)** profiles.
  - **One-Click 6-Panel Publication Figure & Report (`Pub Figure .svg`, `Pub Figure .png`, `Pub Report .html`):** Composes an 1800×1140 A–F vector figure (RMSD, RMSF, SID, 2D FEL, 2D % Occupancy/Clusters, Binding Energy/DSSP) plus a self-contained printable HTML summary report, alongside optional `Keep pocket HOH (5 Å)` active-site water retention.

## [0.2.2] - 2026-12-16

### Added
- **Dual-Engine MD Movie Export (Zero-GPL, `packages/studio-pathtracer/src/mdMovieExporter.js`, `packages/ui/src/panels/mdMoviePanel.js`):** Offline browser/WebView **H.264 `.mp4`** video encoding via WebCodecs `VideoEncoder` + MIT `mp4-muxer@5.2.2` (no external FFmpeg required) with lossless **PNG `.zip`** fallback across both **Mol\* Fast 3D (`WebGL2`)** and **Studio GPU (`WebGPU + Intel OIDN`)**, featuring BVH caching on unchanged frames, corner-sampled seamless margins, Time/RMSD/Rg HUD, animated Mini-RMSD curve, and fading chapter captions.
- **6 Curated Auto-Framed MD Movie Storyboard Scenarios (`packages/studio-pathtracer/src/mdMovieStoryboard.js`, `packages/ui/src/panels/mdStoryboardPanel.js`):** Interactive ChimeraX-style director dock with `computeAutoScenarioCameras()` automatic protein + ligand unobstructed pocket-direction framing (`Publication Fly-In & MD Dynamics`, `360° Full Complex Turntable + MD`, `Active-Site Pocket Focus & MD`, `RMSD Peak Slow-Motion 0.25×`, `Start ↔ Final Conformation Morph`, and `Glass Shell to Active-Site Reveal`), zero-seam Arc-Fly SLERP shot chaining, translucent WebGPU Fresnel glass shell override (`ghost-pocket-veil`), key-moment jump chips, live 60+ FPS preview, and `.kitemovie.json` save/load.
- **Kabsch–Sander (1983) DSSP & ChimeraX-Grade Cartoon Ribbons (`packages/studio-pathtracer/src/molGeometry.js`):** Deterministic backbone H-bond DSSP secondary-structure assignment for headerless PDBs and GROMACS `.gro` trajectories (`81–88%` Q3 agreement on `2HYY`/`3HTB`/`4DFR`) with Bishop parallel transport, helix local-axis alignment, and directional β-sheet arrowheads.
- **Cross-Tab Active MD Trajectory Persistence (`apps/shell-tauri/src/main.js`):** Switching from `Tab 4: MD Analysis` to `Docking`, `Analyze & 3D`, `Studio Render`, or `Affinity` now retains the currently scrubbed MD frame and exact 3D camera seamlessly.

### Changed
- **Refreshed Studio & Blender Galleries & Automated OS-Labeled Releases (`README.md`, `docs/04_render_spike_galeri.md`, `.github/workflows/release.yml`):** Updated README showcase renders to highlight the calibrated Glass, Porcelain, Warm Beeswax SSS, Celadon Jade, and Kintsugi Obsidian finishes; added automated per-platform asset labels (`Windows`, `macOS`, `Linux`) and `SHA256SUMS.txt` publishing in the release workflow.

### Fixed
- **Mol\* Instant Camera Snap (`packages/viewer-molstar/src/molstarViewer.js`):** `setCameraSnapshot()` now cancels any in-flight `CameraTransitionManager` animation before applying `durationMs = 0`, preventing delayed camera drift when surface representations appear/disappear on storyboard shot transitions.
- **Studio Movie Override Resize Guard (`packages/studio-pathtracer/src/studioEngine.js`):** Locked `ResizeObserver` callbacks while `setOverrideRenderSize()` is active during offline MD movie rendering so hidden Studio canvases never revert resolution mid-export.

## [0.2.1] - 2026-12-16

### Added
- **Bundled Leukemia & Classic Benchmark Fixtures (`fixtures/`, `examples/`):** Replaced built-in sample defaults with official RCSB PDB biological assemblies **Human ABL1 Kinase + Imatinib (`2HYY`, Chain A)**, **T4 Lysozyme L99A/M102Q (`3HTB`)**, and ***E. coli* DHFR + Methotrexate (`4DFR`, Chain B)**, accompanied by refreshed `1440×900` UI captures, `1440×1080` WebGPU+OIDN & Blender Cycles v3.0 galleries, and strictly replay-verified `.kiteproj` / `.kite.jsonl` case studies (`01_2HYY` Vina `v1.2.7` redocking `0.422 Å` RMSD; `03_2HYY_4DFR` `FULLY_VERIFIED` under `--strict`).

### Changed
- **Scientific Welcome Screen (`packages/ui/src/welcomeScenes.js`):** Redesigned the launch illustration around an isometric 3D active-site docking grid box (`ABL1 · STI`, `Met318`/`Thr315`/`Asp381`/`Phe382`, `5 Å` scale bar) linked to the animated 4-engine KITE pipeline (`KITE3`, `GNINA`, `KITE-GA`, `VINA`, `3-CNN · Boltz-2`, `ΔpK` residual tail).

### Fixed
- **Mol\* Residue-Focus Camera Clock (`packages/viewer-molstar/src/molstarViewer.js`):** Aligned `_flushCanvasSync()` strictly with `PluginAnimationLoop.properTimeT` so clicking interaction-table rows never causes negative transition `t` extrapolation on camera focus.
- **Standalone PDB Auto-Ligand Perception (`packages/studio-pathtracer/src/molGeometry.js`):** `parsePDB()` now automatically selects the primary non-water, non-metal organic `HETATM` ligand when no explicit residue name is supplied.

## [0.2.0] - 2026-12-16

### Added
- **Multi-Protein Batch Campaigns & 4-Step Setup Wizard (`crates/kite-studio-core`, `packages/bridge`, `packages/ui/src/panels/campaignWizardPanel.js`):** Added top `Single Docking` / `Batch Docking` workflow switcher, mouse-draggable left inspector width resizer, `M×N` multi-protein selectivity matrix (`Best Target`, `Δ kcal/mol`, coverage %, honest `N/A` vs. `ERR` cells, clickable cell inspection), guided 4-step Setup Wizard (`Proteins → Pockets → Ligands → Engine & Run`) with protein groups, inline ligand import & assignment bar, apo-pocket safety gates, live Step 4 engine / `Apex+` / Boltz-2 controls, and automated **Campaign Output Folder** export (top-1 complex PDBs, docked ligands, CSV/3-sheet XLSX, 2D diagrams, 3D renders, offline self-contained HTML report, and `Open Folder` banner).
- **Built-In Conversational AI Co-Pilot & Security Hardening (`crates/kite-studiod/src/copilot/`, `packages/ui/src/panels/copilotPanel.js`, `apps/shell-tauri`):** Added resizable `Ctrl+K` bottom AI Co-Pilot split pane scaling the 3D viewport cleanly, 4-provider LLM orchestration (Anthropic Claude, OpenAI, Google Gemini, Ollama/OpenAI-compatible) with automatic model discovery, folder-driven batch docking workflows, single-instance IPC lock, and deterministic Rust policy/bound approvals (`PendingApproval`, `UiCommandAck`).
- **Studio Render 12×72 Material Sub-Presets, Calibrated Glass & Manual 3-Point Light Dome (`packages/scene`, `packages/studio-pathtracer`, `packages/ui/src/panels/lightRigPanel.js`):**
  - Added contextual **12 Materials × 72 Real-World Finishes** inside `Tune` (including **10 Subsurface Scattering finishes** such as Warm Beeswax Sculpt, Glazed Ivory Porcelain, Alabaster Marble, Celadon Jade, Milky Bio-Hydrogel, and Rose Quartz, plus **6 physically recalibrated thin-wall Glass finishes** with `IOR 1.00–2.40`, `Fresnel Falloff`, `Transmission`, `Volume Thickness`, `Prism Dispersion`, and zero procedural bump/brown-AO artifacts).
  - Added collapsible **`Manual Light Rig · 3-Point Dome`** (`☀ 3-Point Dome` toggle) with interactive top-down 2D Light Dome Pad (`Key`, `Rim`, `Fill`), 4 quick lighting templates (`Default`, `Rembrandt`, `Top Editorial`, `Backlit Glass`), per-light `Elevation`, `Intensity`, flux-compensated `Softness / Size`, `Distance`, `Color Temp (2700K–10000K)` + tint swatch, continuous `Shadow Strength (0–100%)`, protein-anchored auto-scaled lights that follow right-click pan/orbit, lighting preservation across lower material/SSS presets, and <2 ms in-place light updates without BVH/mesh rebuilds.
  - Added **Surface-Only Textured Ligand** mode across Mol\* and Studio Render, **Cartoon Resolution & Smoothness** (`fast`/`high`/`ultra`/`pub`, `0–10`), hardware WebGL2 depth-fog pass synced with camera-aligned CSG slices, and 1:1 `.kiteproj` bookmark camera, appearance, and residue label persistence.
- **Chemically Aware Interaction Engine (`kite-ifp-v2`):** Upgraded 3D contact extraction, 2D pocket layout, and IFP pose comparison (`crates/kite-studio-core/src/{lib.rs, diagram2d.rs, compare.rs}`) with covalent bond perception, planar 5/6-membered ring detection, charge-aware `SaltBridge`, donor/acceptor directional `HydrogenBond`, `HalogenBond` (`C–X···A >= 140°`), Newell plane-normal `PiStacking`, uncapped contact rows, and `PosePairComparison.symmetry_search_capped` telemetry.
- **Tab 2 Persistent Multi-Residue Selection & WYSIWYG Actions (`packages/ui/src/panels/residueSelectionPanel.js`, `viewer-molstar`, `studio-pathtracer`, `shell-tauri`):** Added persistent multi-residue loci marks, Sequence Strip `Shift+Click` range & multi-select, Hide / Show / Isolate (+Ligand) / Show All Hidden, Show/Hide Custom Sticks outside 5 Å, per-residue highlight swatches, 3D label pinning, `.kiteproj` bookmark persistence, and AI Bridge (`kite_view`) / `kite-cli ctl view` flags (`--select-residues`, `--hide-residues`, `--show-sticks`, `--hide-sticks`, `--color-residues`, `--show-all-residues`).
- **View Optics, Camera Slab & Depth-Cueing Fog (`packages/ui/src/panels/viewOpticsPanel.js`):** Perspective/orthographic projection switching, Slab Near/Far & Auto-Fit Pocket Slab, CSG slice planes/spheres, front/back smoothstep depth-cueing fog, and interactive Side View Z-depth profile HUD synced across Mol\*, WebGPU Path Tracer, and Blender Cycles/EEVEE.
- **Strict Provenance Replay & Affinity Statistics (`crates/kite-cli/src/replay.rs`, `crates/kite-studio-core/src/apex/affinity_stats.rs`):** Added `--strict` verification flag (`FAILED` exit non-zero if external binary steps are skipped), explicit `unsupported_elements` AD4 validation (`vina.rs`, `prep.rs`), duplicate experimental key/ID checks, weighted compound averaging, and `paired_common_only` benchmark mode.
- **Community Governance:** Added Contributor Covenant [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md) and pre-test `scripts/fetch_vina.mjs` setup in CI workflows.

### Changed
- **MD & 2D Diagram Scientifically Calibrated Reporting (`crates/kite-md/src/analysis.rs`, `packages/ui/src/workbench.js`):** Switched trajectory $R_g$ calculation to mass-weighted heavy-atom mass, enforced directional MD H-bond geometry checks, and replaced the misleading `kcal/mol` label on the 2D Pocket Diagram badge with dimensionless `Contact Score`.
- **Documentation & Schema Synchronization:** Updated `README.md`, `CHANGELOG.md`, and `skills/kite-studio/SKILL.md` for all 5 tabs, 24 MCP tools, `kite-ifp-v2`, SHA-256 content-addressed `.kiteproj` wording, and valid built-in fixture IDs (`2HYY`, `3HTB`, `4DFR`).

## [0.1.0] - 2026-12-13

Official `v0.1.0` release of **KITE Studio** under the Apache-2.0 License with verified zero-GPL dependencies.

### Added
- **Five-Tab Desktop Workbench (`apps/shell-tauri`, `packages/ui`, `packages/bridge`):**
  - **Tab 1 (`Docking`):** Receptor preparation (water, cofactor, metal, protonation, and flexible side-chain controls), interactive 3D Grid Box (`Auto-Box Ligand`, `Whole-Receptor Blind`, `box.json` / `config.txt` export), multi-engine docking (`KITE Apex`, `KITE Native`, `GNINA v1.3.3`, and built-in `AutoDock Vina v1.2.7` with `vina`/`vinardo` scoring), multi-threaded batch virtual screening with 25-column CSV/XLSX export, 3-CNN rescoring & voxel diagnostics, and dual crystal vs. redocked ligand overlay with RMSD and per-layer styling.
  - **Tab 2 (`Analyze & 3D`):** 60+ FPS Mol* 5.13.1 interactive 3D inspection, sequence strip, distance/angle measurements, deterministic Rust interaction analysis (H-bonds, hydrophobic contacts, salt bridges, metal coordination) with 5-theme 2D ligand pocket diagrams, Interaction Fingerprint Explorer (`kite-ifp-v1`), watertight EDT SES/SAS/vdW surface generation + 92-point SASA (`surface.rs`), and Horn/Kabsch + BLOSUM62 structural superposition (`superpose`).
  - **Tab 3 (`Studio Render`):** Camera-synced Three.js WebGPU Path Tracer with `oidn-webgpu` denoising (`rt_hdr_alb_nrm.tza`, automatic WebGL2 PBR fallback, 1-click WS browser Studio handoff for Linux/WSL2), plus an external Blender (`Cycles` / `EEVEE`) Studio bridge with cutaway shader support and first-use attribution dialog.
  - **Tab 4 (`MD Analysis`):** Streaming Rust `kite-md` trajectory reader (`.gro`/`.pdb`/`.cif` topologies + `.xtc`/`.dcd`/multi-`MODEL` `.pdb`), PBC unwrapping, Kabsch alignment, RMSD/RMSF/Rg/SASA/H-bond/metal-coordination plots, binary `TrajectoryFrame` timeline playback, and 1-click transfer to Studio Render.
  - **Tab 5 (`Affinity`):** Boltz-2 GPU affinity benchmark & dual-head telemetry (`Apex+` / `kite-apex-plus-aff`) with Spearman/Pearson/Kendall/RMSE/MAE/ROC-AUC/EF metrics, interactive scatter & method comparison charts, MSA path support, and 3D pose inspection.
- **Built-In AutoDock Vina `v1.2.7` (Apache-2.0) Integration:**
  - Pure-Rust AD4 receptor and ligand `.pdbqt` preparation (`crates/kite-studio-core/src/apex/vina.rs`) with polar `HD` placement, Kekule/planar aromatic detection, and strict nested `ROOT`/`BRANCH`/`ENDBRANCH` torsion trees + heavy-atom permutation mapping.
  - SHA-256 verified downloader ([`scripts/fetch_vina.mjs`](scripts/fetch_vina.mjs), `npm run fetch:vina`), Tauri `resources/bin/*` bundling, and automated pre-bundle download in [`.github/workflows/release.yml`](.github/workflows/release.yml).
- **AI Harness & MCP Bridge (`crates/kite-cli`, `packages/bridge`):**
  - Headless `kite-cli mcp` and `kite-cli ctl` interfaces with live desktop window synchronization (`AI Bridge: ON`), scriptable `replay` verification, and repository `SKILL.md` integration.
- **Project Persistence, File Associations & Welcome Experience:**
  - Content-addressed `.kiteproj` project bundles with `RunManifest` SHA-256 integrity audit verification.
  - OS file associations for `.kiteproj`, `.pdb`, `.cif`, `.mmcif`, `.sdf`, `.mol2`, and `.pdbqt`, plus bundled demo fixtures and an animated welcome screen.
- **Release Infrastructure & Zero-GPL Governance:**
  - High-throughput 32-byte little-endian binary IPC (`crates/kite-proto`) and Zero-GPL Apache-2.0 / MIT / BSD / ISC dependency audits (`npm run audit:licenses` and `cargo metadata`).
  - Academic citation metadata ([`CITATION.cff`](CITATION.cff)), trademark policy ([`TRADEMARK.md`](TRADEMARK.md)), Developer Certificate of Origin (DCO 1.1, `git commit -s`) in [`CONTRIBUTING.md`](CONTRIBUTING.md), and cross-platform CI + Tauri installer workflows for Windows, macOS Universal, and Linux.
