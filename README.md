<div align="center">

<img src="docs/assets/brand/kite-studio-icon.png" alt="KITE Studio Icon" width="64" height="64" />

# KITE Studio

**Open-source desktop workbench for single & multi-protein docking campaigns, Boltz-2 GPU affinity, 2D/3D structural analysis, streaming MD playback, AI assistant workflows, and GPU path-traced molecular figures**

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-0b63ce.svg)](LICENSE)
[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.25691064.svg)](https://doi.org/10.5281/zenodo.25691064)
[![Preprint](https://img.shields.io/badge/Preprint-ChemRxiv-b45309.svg)](https://doi.org/10.26434/chemrxiv.15015297/v1)
[![Website](https://img.shields.io/badge/Website-kitestudio.duzgunlab.com-118a7e.svg)](https://kitestudio.duzgunlab.com)
[![Core: Rust + Tauri v2](https://img.shields.io/badge/Core-Rust%20%2B%20Tauri%20v2-16202e.svg)](Cargo.toml)
[![Zero-GPL Dependency Graph](https://img.shields.io/badge/Dependencies-Zero--GPL%20Graph-16a34a.svg)](scripts/audit_licenses.mjs)

[Highlights](#highlights) · [Quick Start](#quick-start) · [Workspace Tour](#workspace-tour) · [AI Assistant & MCP](#ai-assistant--mcp-harness) · [2D Pocket Gallery](#2d-pocket-interaction-gallery) · [Render Gallery](#studio-render-gallery-webgpu--intel-oidn) · [Methods](#scientific-methods--parameters) · [Architecture](#architecture)

</div>

---

<p align="center">
  <img src="docs/assets/renders/01_2HYY_optical_ice_glass.png" alt="Human ABL1 Kinase bound to Imatinib rendered in Optical Ice Crystal Glass with internal satin ribbon and 24K Gold ligand" width="49%" />
  <img src="docs/assets/renders/02_2HYY_warm_beeswax_sss.png" alt="Human ABL1 Kinase bound to Imatinib rendered in Warm Beeswax Sculpt SSS with 3D interacting residue labels" width="49%" />
</p>
<p align="center">
  <sub><strong>Human ABL1 Kinase bound to Imatinib (PDB <code>2HYY</code>, Chain A):</strong> Calibrated thin-wall <em>Optical Ice Crystal</em> glass with internal satin ribbon &amp; 24K Gold Imatinib (left, 15.2 s) and <em>Warm Beeswax Sculpt SSS</em> with 3D interacting-residue labels (right, 15.4 s). Both rendered locally via Three.js WebGPU Path Tracing + Intel OIDN at 1440&times;1080 and 96 spp on an NVIDIA GeForce RTX 4070 Laptop GPU.</sub>
</p>

[Compare three views of a protein structure (PDB 2HYY) in Düzgün Lab’s interactive preview](https://duzgunlab.com/software/#kite-studio).

## Highlights

| Pillar | What Ships Out of the Box |
| --- | --- |
| **Docking & Campaigns (`Tab 1`)** | Built-in **AutoDock Vina `v1.2.7`** (pure-Rust `.pdbqt` prep, `vina`/`vinardo`), **1-Click Upstream-Verified Modular Engine Installer** (`QuickVina 2.1` & `QuickVina-W 1.2` from [`QVina/qvina`](https://github.com/QVina/qvina), `smina` from [SourceForge](https://sourceforge.net/projects/smina/), `GNINA v1.3.3` from [`gnina/gnina`](https://github.com/gnina/gnina), `AutoDock-GPU v1.6` from [`ccsb-scripps/AutoDock-GPU`](https://github.com/ccsb-scripps/AutoDock-GPU) + Windows WSL2 bridge; zero third-party binary re-hosting), optional **`KITE Apex` / `Apex+`** (`zduzgun/kite-apex`) & **`Boltz-2 GPU Affinity`** (`zduzgun/kite-affinity-fast`), **Single vs. Batch switcher**, **Multi-Protein Matrix (`M×N`)**, **4-Step Batch Setup Wizard** & automated **Campaign Output Folder**. |
| **3D Analysis & 2D Diagrams (`Tab 2`)** | 60+ FPS **Mol\* 5.13.1**, `kite-ifp-v2` chemical contacts (H-bonds, halogen bonds, &pi;-stacking, salt bridges, metals), persistent multi-residue selection (`Shift+Click`, Hide/Isolate/Custom Sticks/Colors/Labels), RDKit-free **5-theme 2D pocket diagrams**, EDT `SES`/`SAS`/`vdW` surfaces + 192-point SASA, BLOSUM62 superposition, **View/Slice/Depth-Fog** & Side View HUD. |
| **Studio Render (`Tab 3`)** | Camera-synced **Three.js WebGPU Path Tracer + Intel OIDN** plus **Universal Three.js WebGL2 Studio** (backlit SSS, velvet fur rim, thin-film glass + depth prepass, neutral GTAO & selective bloom for GPUs without WebGPU), **Scientific vs. Artistic (`Presets` + `Freestyle`)** modes, 12 curated artistic styles, **12 physical materials &times; 72 real-world finishes**, **Manual 3-Point Light Rig & 2D Light Dome Pad**, 53 Freestyle controls (`U01-U53`) + auxiliary passes, and optional external **Blender Cycles / EEVEE** studio. |
| **MD & Affinity (`Tabs 4 & 5`)** | Streaming Rust `kite-md` `.xtc`/`.dcd`/`.pdb` trajectory player (PBC unwrap, Kabsch, RMSD/RMSF/Rg/SASA/H-bond/metal SVG plots), **Zero-GPL Dual-Engine MD Movie & Video Export** (`.mp4` H.264 / PNG `.zip` with Mol\* Fast 3D or WebGPU + OIDN, camera motion, HUD & animated mini-RMSD plot) + **Boltz-2 GPU Affinity** dual-head benchmarking (`Spearman ρ`, `Pearson r`, `Kendall τ_B`, `ROC-AUC`, `EF5%/10%`). |
| **AI Assistant & Provenance** | Built-in resizable **`Ctrl+K` Conversational AI Assistant** (Claude, OpenAI, Gemini, Ollama/local endpoints with fail-closed policy-gated approvals), **27-tool MCP + `kite-cli ctl` harness**, canonical `kite-recipe-v1` deterministic replay (`kite-cli recipe --verify`), zero-dependency Python client (`packages/python-kitestudio/`), and open SHA-256 content-addressed **`.kiteproj`** archives. |

> [!IMPORTANT]
> **Built-In AutoDock Vina v1.2.7 & Optional KITE Apex:** Receptor preparation (with metal/cofactor retention alerts), interactive 3D grid setup (`box.json` / `config.txt`), **built-in AutoDock Vina `v1.2.7`** single & multi-protein docking (`vina` & `vinardo` scoring, pure-Rust `.pdbqt` preparation), structural analysis, MD playback, and path-traced rendering run standalone out of the box (run `npm run fetch:vina` once on source checkouts). Executing 3-CNN ensemble rescoring, `dock-native`, `gnina-original`, CUDA search, or Boltz-2 GPU affinity invokes the separate external **`kite` (`KITE Apex`)** / **`kite-apex-plus-aff`** executables when configured. KITE Studio's Zero-GPL policy covers this repository's bundled dependency graph and bundled Apache-2.0 `vina` binary, not optional external executables or OS-supplied runtime libraries.

---

## Quick Start

> **Note:** Current build **`v1.0.0-beta.5`** ("1.0 Beta · Release Candidate Stabilization") — desktop & WebAssembly workbench with zero GPL across the workspace & Tauri Cargo/npm dependency graphs (enforced by all-target permissive-only SPDX verification and CycloneDX 1.5 SBOM). Download cross-platform installers from GitHub Releases (latest stable `/releases/latest` remains `v0.5.0` until `v1.0.0` GA promotion), launch the zero-install **Rust WASM Web App & Tablet PWA** (`2.50 MiB` complete eager JS graph, lazy Mol\* & WebGPU/WebGL2 Studio, 8 guided virtual-cursor tours `T0–T7`, 5 browser classroom teaching labs) at [`https://app.kitestudio.duzgunlab.com`](https://app.kitestudio.duzgunlab.com), or automate canonical `kite-recipe-v1` workflows via `kite-cli` and the official zero-dependency Python client (`packages/python-kitestudio/`, verified on golden cross-language binary64 SHA-256 vectors). *(All 15 internal & external scientific validation campaigns — Stages 1–12 plus pre-registered Phases V1–V4.3 covering Astex85 C++/WASM, CASF-2016 `280/285`, LIT-PCBA `25,131` compounds, 30 atomic-resolution macrocycles, 40 cross-docking pairs, Meeko `0.9.0` `25` receptors, PROPKA `3.5.1`, `50` experimental `pKa` drugs, `N = 10` explicit-solvent MD parity, `6 × 1.0 ns` OpenMM HydroSite null baselines, `N = 50` experimental EMDB/PDB Cryo-EM, and `10k` LIT-PCBA scale/crash-resume — are complete and documented with full qualification boundaries in `docs/08_SCIENTIFIC_VALIDATION_REPORT.md`; physical Linux desktop GPU acceptance and external RC soak remain the final `v1.0.0` GA exit gates.)*
>
> **First-Launch Security Notice (Unsigned Open-Source Builds):** Prebuilt binaries are currently unsigned (verify downloads against `SHA256SUMS.txt`). On **Windows (SmartScreen)** click **More info -> Run anyway**; on **macOS (Gatekeeper)** open **System Settings -> Privacy & Security -> Open Anyway** or run `xattr -cr "/Applications/KITE Studio.app"` in Terminal.

### 1. Clone & Launch Desktop App

```bash
git clone https://github.com/zduzgun/KITE-STUDIO.git
cd KITE-STUDIO
npm ci
npm run fetch:vina   # Downloads & SHA-256 verifies official AutoDock Vina v1.2.7 (Apache-2.0)
npm run tauri -- dev
```

**First 5 minutes from a source checkout (no external binaries required):**

1. Click **ABL1 Kinase + Imatinib (`2HYY`)** on the Welcome Screen (or select it in the header bar alongside **T4 Lysozyme (`3HTB`)** and **DHFR + Methotrexate (`4DFR`)**).
2. Open **2 Analyze & 3D**, click **`A:MET318` (`N–N3 · 2.94 Å`)** in the *Rust Interactions Table* to focus the kinase hinge residue in 3D Mol\*, and inspect the synchronized **2D Pocket Interaction Diagram** (click any diagram contact edge to highlight that pair across 2D and 3D).
3. Click **Send View to Studio Render** to copy the exact camera framing into **3 Studio Render** and render a publication figure locally via WebGPU Path Tracing + Intel OIDN (or automatically via **Three.js WebGL2 Studio** on GPUs without WebGPU).

<details>
<summary>Preview: Welcome Screen with animated binding-cavity screening card, built-in AutoDock Vina v1.2.7, Validation Summary &amp; Citation Guide (<code>2HYY</code> · <code>3HTB</code> · <code>4DFR</code>)</summary>
<p align="center">
  <img src="docs/assets/app/welcome_screen.png" alt="KITE Studio Welcome Screen with golden-ratio logo, animated protein binding cavity to 4-engine kite diagram, built-in AutoDock Vina v1.2.7, scientific validation summary, and citation guide" width="90%" />
</p>
</details>

### 2. Other Run & Build Targets

- **Build production desktop bundle** (`beforeBuildCommand` builds frontend assets automatically; ensure `npm run fetch:vina` has run once so `vina` / `vina.exe` is bundled):
  ```bash
  npm run fetch:vina
  npm run build:desktop
  ```
- **Build frontend assets only** (Vite bundle check):
  ```bash
  npm run build
  ```
- **Run in WebGPU-capable browser (two terminals):**
  ```bash
  # Terminal 1: start local Rust HTTP/WebSocket daemon on 127.0.0.1:47821 (prints TOKEN=...)
  cargo run -p kite-cli -- serve fixtures

  # Terminal 2: start Vite dev UI on http://localhost:5180
  npm run dev
  ```
  Then open `http://localhost:5180/?daemon=http://127.0.0.1:47821&token=TOKEN_FROM_TERMINAL_1` (replacing the placeholder with the token printed by Terminal 1) so the header badge shows **WS Daemon**. Opening bare `http://localhost:5180` loads the lightweight static browser fallback (`StaticFallbackTransport`).
- **Built-in AutoDock Vina v1.2.7 discovery (Tab 1 docking execution):**
  Automatically discovers the bundled Apache-2.0 AutoDock Vina binary (`resources/bin/vina` or `vina.exe`) populated by `npm run fetch:vina`. Override via UI *Vina Binary Override*, `VINA_BIN_PATH`, `%LOCALAPPDATA%\KITE\bin` / `~/.kite/bin`, or `PATH`.
- **Optional external `kite` (`KITE Apex`) CLI setup (Tab 1 3-CNN ensemble & CUDA docking):**
  Set `KITE_BIN_PATH` (executable path) or `KITE_APEX_BIN_DIR` (bin directory), paste the path inside Tab 1's *KITE APEX CLI* card, or place `kite` / `kite.exe` in a standard binary location. Discovery order: UI `kite_bin_path` &rarr; `KITE_BIN_PATH` &rarr; `KITE_APEX_BIN_DIR` &rarr; app/working directories (`<exe_dir>`, `./bin`) &rarr; user/system paths (`%LOCALAPPDATA%\KITE\bin`, `~/.kite/bin`, `~/.local/bin`, `/usr/local/bin`, `PATH`). Note: `./bin` is resolved relative to the current working directory; in shared or untrusted directories, set `KITE_BIN_PATH` explicitly.

<details>
<summary>Prerequisites & Windows PowerShell 5.1 notes</summary>

- **Rust:** Current stable Rust with Cargo lockfile v4 (`clippy` installed; tested locally on `rustc 1.100.1`).
- **Node.js:** `^20.19.0 || >=22.12.0` (matches Vite 8 workspace requirement).
- **WebView / OS Dependencies:**
  - **Windows 10/11 (x64):** MSVC Build Tools & Edge WebView2 Runtime (pre-installed on Windows 11).
  - **Linux (Debian/Ubuntu):**
    ```bash
    sudo apt-get update && sudo apt-get install -y \
      libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev \
      libssl-dev libayatana-appindicator3-dev librsvg2-dev
    ```
  - **macOS:** Xcode Command Line Tools.
- **Windows PowerShell 5.1:** Separate statements with `;` instead of `&&` and invoke npm via `cmd /c npm ...` (for example `cmd /c npm ci; cmd /c "npm run tauri -- dev"`).
- **Cloud-synced checkouts:** Keep Rust build artifacts outside synced folders with a gitignored `.cargo/config.toml`:
  ```toml
  [build]
  target-dir = "/path/to/local/cache/KITE-STUDIO-target/workspace"
  ```

</details>

---

## Workspace Tour

> Screenshots below were captured at 1440&times;900 in a WebGPU browser session connected to the local loopback `WS Daemon`: Tabs 1–3 show **Human ABL1 Kinase + Imatinib (`2HYY`, Chain A)**, while Tab 4 shows a real **100 ns (`1001`-frame) GROMACS `.gro` / `.xtc` production trajectory** of **Human Carbonic Anhydrase II (`hCA II`) + catalytic `Zn²⁺` + bound inhibitor**.

### 1. Single & Multi-Protein Docking Campaigns (`Tab 1: Docking`)

<p align="center">
  <img src="docs/assets/app/tab1_docking.png" alt="Tab 1 Single Docking setup with Human ABL1 Kinase + Imatinib (2HYY), 3D Grid Box, and 4-engine docking controls" width="49%" />
  <img src="docs/assets/app/tab1_batch_wizard.png" alt="Tab 1 Multi-Protein 4-Step Batch Setup Wizard at Step 4 Preflight Ready with live engine ensemble and Campaign Output Folder controls" width="49%" />
</p>
<p align="center">
  <sub><strong>Tab 1 Docking (<code>2HYY</code>):</strong> Single Docking workspace with 3D Grid Box &amp; multi-engine switcher (left) and Step 4 (<em>Preflight Ready</em>) of the guided 4-step Multi-Protein Batch Setup Wizard with automated Campaign Output Folder deliverables (right).</sub>
</p>

- **Decluttered Single vs. Batch workflow & resizable inspector:** Switch cleanly between **Single Docking** and **Batch Docking** at the top of the left inspector (with a mouse-draggable width divider). Parse `.pdb`/`.cif` receptors with automated water/cofactor/metal detection (*Retain & Coord* default), load `.sdf`/`.mol2` libraries with Kekulé bond preservation, trigger *Auto-Box Ligand* (`0–40 Å` padding) or *Whole-Receptor (Blind)* boxes up to `200 Å` per axis, and run local docking via bundled **AutoDock Vina `v1.2.7`** (`vina`/`vinardo`, pure-Rust `.pdbqt` prep, `exhaustiveness 1–64`) with dual Crystal vs. Redocked RMSD overlays.
- **Multi-Protein Matrix (`M×N`) & 4-Step Batch Setup Wizard:** Screen ligand libraries across multiple targets simultaneously—each in its own binding pocket—or assign specific ligand sets to individual proteins or named protein groups via the guided **4-Step Setup Wizard** (`1 Proteins → 2 Pockets → 3 Ligands → 4 Engine & Run`, complete with apo-pocket safety gates and inline import assignment). Inspect selectivity heatmaps (`Best Target`, `Δ kcal/mol`, coverage %, honest `N/A` vs. `ERR` cells) and export an automated **Campaign Output Folder** (`01_top1_complexes/`, `02_docked_ligands/`, `03_data/` CSV/3-sheet XLSX, `04_diagrams_2d/`, `05_renders_3d/`, plus a self-contained offline HTML report).
- **Modular 1-Click Upstream Docking Engine Manager & External Backends:** Install SHA-256 verified **QuickVina `2.1`**, **QuickVina-W `1.2`** ([`QVina/qvina`](https://github.com/QVina/qvina)), **smina** ([SourceForge](https://sourceforge.net/projects/smina/)), **GNINA `v1.3.3`** ([`gnina/gnina`](https://github.com/gnina/gnina)), and **AutoDock-GPU `v1.6`** ([`ccsb-scripps/AutoDock-GPU`](https://github.com/ccsb-scripps/AutoDock-GPU)) directly from their official upstream origins into per-user storage via Tab 1's inline installer card or *Advanced → Managed Engines* (with Windows WSL2 bridging for Linux-only static binaries, zero third-party re-hosting, and `AutoGrid4` support). KITE-series backends (**KITE Apex / Apex+** from `zduzgun/kite-apex` and **Boltz-2 GPU Affinity** from `zduzgun/kite-affinity-fast`) connect natively in Tab 1, Wizard Step 4, and Tab 5, with 3-CNN rescoring tables, `type-raw` voxel diagnostics, and 25/33-column CSV & OOXML `.xlsx` exports.

---

### 2. Structural Analysis, Surfaces & 2D Diagrams (`Tab 2: Analyze & 3D`)

<p align="center">
  <img src="docs/assets/app/tab2_analyze_2d.png" alt="Tab 2 Analyze & 3D showing Human ABL1 Kinase hinge A:MET318 2.94 Å contact focused across Rust table, 3D Mol*, and 2D diagram" width="100%" />
</p>

- **Linked 1D–2D–3D inspection & persistent selection:** Clicking **`A:MET318` (`N–N3 · 2.94 Å`)** in the *Rust Interactions Table* or selecting multiple residues across the interactive sequence strip (`Shift+Click` range, chain/pocket/contact quick-selects) and Mol\* 3D canvas keeps persistent loci highlights active so you can **Hide / Show / Isolate (+Ligand)**, toggle **Custom Sticks** outside 5 Å, assign per-residue colors, or pin 3D labels — synced across Mol\* 5.13.1, *Studio Render*, `.kiteproj` bookmarks, and `kite_view`.
- **Chemical contacts (`kite-ifp-v2`), View Optics, surfaces & alignment:** Perceive H-bonds (donor/acceptor & `D–H···A` geometry), `HalogenBond` (`C–X···A >= 140°`), `PiStacking` (Newell plane normals + lateral offset), hydrophobic contacts, salt bridges, and metal coordination with 5-theme 2D pocket diagrams (`Contact Score`); adjust orthographic/perspective projection, Camera Slab, camera-aligned CSG Slice planes, hardware WebGL2 depth-cueing fog, and Side View Z-depth HUD (`ViewOptics`); style ligands as Sticks, Ball & Stick, Spacefill, or **Textured Surface-Only**; compute EDT `SES`/`SAS`/`vdW` surfaces with 92-point SASA; measure 3D distances/angles; and run sequence-guided Cα superposition.

---

### 3. Synchronized GPU Path Tracing, Artistic Freestyle Studio & 3-Point Light Rig (`Tab 3: Studio Render`)

<p align="center">
  <img src="docs/assets/app/tab3_studio_render.png" alt="Tab 3 Studio Render showing interactive 3-Point Light Dome Pad in Backlit Glass mode alongside live WebGPU + Intel OIDN Optical Ice Crystal Glass rendering of 2HYY" width="49%" />
  <img src="docs/assets/app/tab3_studio_freestyle.png" alt="Tab 3 Studio Render in Artistic Visualization Freestyle Studio mode showing 10-target layer controls, A/B compare, and live Fur & Wool rendering of 3HTB on Universal WebGL2 Studio" width="49%" />
</p>

- **WYSIWYG Dual-Backend Studio pipeline:** Imports the active Mol\* camera framing, crystal/docked/MD coordinates, residue overrides, View Optics (Slab/Slice/Depth Fog), and label overlays into Three.js `WebGPUPathTracer` + local Intel OIDN denoising (`oidn-webgpu` with Apache-2.0 neural weights; no `SharedArrayBuffer` / COOP-COEP required), and automatically runs the **Universal Three.js WebGL2 Studio** engine (backlit Beer-Lambert SSS, velvet fiber rim, thin-film glass with depth prepass, neutral GTAO, and selective bloom) on GPUs without WebGPU plus 1-click local browser WebGPU handoff.
- **Scientific vs. Artistic (`Presets (12)` + `Freestyle Studio`):** Keeps **Scientific Visualization** as the quantitative default (strictly disabling artistic shaders, depth fog, and decorative bloom on quantitative property scales), while **Artistic Visualization** unlocks 12 curated presets (*Fur & Wool*, *Frozen Ice*, *Chocolate*, *Carved Wood*, *Soap Bubble*, *Living Moss*, *Porcelain*, *Crystal Cave*, *Neon*, *Plush*, *Volcanic Lava*, *Origami*) and the full **Freestyle Studio** workspace (10 independent target layers with solo/lock/reorder, 53+ controls, procedural textures, 3D fibers/moss protrusions, A/B snapshot compare, 100-step Undo/Redo, and custom look JSON export).
- **12 Physical Materials &times; 72 Real-World Finishes:** Independently style *Protein Cartoon* (with resolution `fast`/`high`/`ultra`/`pub` & backbone smoothness `0–10`), *Molecular Surface*, *Pocket Residues*, *Ligand* (including surface-only textured mode), *Crystal Reference*, *H-Bonds*, and *Metals / Cofactors*. Clicking **`Tune`** opens contextual real-world finishes for the selected material—including **10 Subsurface Scattering finishes** (*Warm Beeswax Sculpt*, *Glazed Ivory Porcelain*, *Alabaster Marble*, *Celadon Jade*, *Milky Bio-Hydrogel*, *Rose Quartz*, etc.) and **6 physically calibrated thin-wall Crystal Glass finishes** (*Lab Borosilicate*, *Clear Quartz*, *Optical Ice*, *Sea Glass*, *Smoked*, *Ghost Veil*) with `IOR (1.00–2.40)`, `Fresnel Falloff`, `Transmission`, `Volume Thickness`, and `Prism Dispersion` controls.
- **Manual 3-Point Light Rig & Interactive 2D Light Dome Pad:** Click **`☀ 3-Point Dome`** beside `Lighting` to drag **`Key (K)`**, **`Rim (R)`**, and **`Fill (F)`** lights around a top-down protein dome (`Default`, `Rembrandt`, `Top Editorial`, `Backlit Glass`) and adjust `Elevation`, `Intensity`, flux-compensated `Softness / Size`, `Distance`, `Color Temp (2700K–10000K)` + tint swatch, and continuous `Shadow Strength (0–100%)`. Lights auto-scale to protein size, stay rigidly anchored to the protein during right-click pan/orbit, remain preserved across lower material/SSS presets, update in-place (<2 ms without BVH rebuild), persist in `.kiteproj`, and export directly to Blender.
- **Optional Render with Blender (`Cycles` / `EEVEE`):** Launch the dedicated external *KITE Studio — Render with Blender* window powered by the declarative [`kite_blender_bridge.py`](crates/kite-studio-core/scripts/kite_blender_bridge.py) (`Apache-2.0 OR MIT`) bridge, featuring a persistent live viewport worker, 9 Blender-native Principled BSDF v2 / Cycles shader templates, AgX color management, physical `mm @ DPI` journal presets, and `.png` / `.tiff` / `.exr` / `.blend` export using your locally installed Blender binary.

---

### 4. Streaming MD Trajectory Analysis (`Tab 4: MD Analysis`)

<p align="center">
  <img src="docs/assets/app/tab4_md_analysis.png" alt="Tab 4 MD Analysis workspace showing a 100 ns (1001-frame) hCA II GROMACS trajectory with Backbone/Ligand RMSD curve, Zn2+ coordination occupancy chips, and cursor at frame 601/1001 (60.0 ns)" width="100%" />
</p>

- **On-demand trajectory streaming (`kite-md`):** Builds a per-frame byte-offset index for `.xtc`, `.dcd`, and multi-`MODEL` `.pdb` trajectories alongside `.gro`/`.pdb`/`.cif` topologies so coordinate frames stream cleanly from disk without loading entire trajectories into RAM.
- **Interactive analytics & playback:** Play at `10–60 fps` (`1×–10×` stride) with display-only sliding-window coordinate smoothing (`0–10` frames), optional solvent/ion stripping, PBC unwrapping, and live Backbone (`N,CA,C,O`) / Cα Kabsch fitting; evaluate unsmoothed frames for Backbone RMSD (mean / max), Ligand RMSD, Cα RMSF, mass-weighted Rg, SASA / ΔSASA, directional H-bond occupancy, and metal coordination across 4 clickable SVG charts, CSV/SVG exports, and direct frame transfer to *Studio Render*.
- **Dual-engine MD movie director & video export (Zero-GPL):** Author multi-shot ChimeraX-style animations visually in the **Movie Scenario Wizard / Storyboard** (**6 auto-framed scientific scenarios** — *Publication Fly-In & MD Dynamics*, *360° Full Complex Turntable + MD*, *Active-Site Pocket Focus & MD*, *RMSD Peak Slow-Motion 0.25×*, *Start ↔ Final Conformation Morph*, and *Glass Shell to Active-Site Reveal* — each automatically detecting protein + ligand coordinates and an unobstructed pocket-opening camera angle, with zero-seam Arc-Fly SLERP shot chaining, translucent glass shell reveal, fading chapter captions, key-moment jump chips, `.kitemovie.json` save/load, and 60+ FPS live Mol\* preview), then export deterministic offline **H.264 `.mp4`** videos (WebCodecs `VideoEncoder` + MIT `mp4-muxer`, no external FFmpeg required) or lossless **PNG `.zip`** sequences via **Mol\* Fast 3D (`WebGL2`)** or **Studio GPU (`WebGPU + Intel OIDN`)** with BVH caching, **Time & RMSD HUD**, and an animated **Mini-RMSD Plot**.

---

### 5. Boltz-2 GPU Affinity Benchmarking (`Tab 5: Affinity`)

- **Fixed-pose GPU rescoring & validation:** Integrates optional external `kite-apex-plus-aff` (`Apex+` / Boltz-2 dual-head predictor) to compute `Hybrid pK`, `P_bind`, `head1`/`head2` predictions, and anchor ΔRMSD over docked poses or Stage-B Top-N batch screening hits.
- **Quantitative benchmark telemetry:** Compare predicted values against experimental affinity CSVs (`Spearman ρ`, `Pearson r`, `Kendall τ_B`, `RMSE`, `MAE`, `ROC-AUC`, `EF5%` / `EF10%`) with duplicate-ID weighted averaging, paired common-subset filtering (`paired_common_only`), interactive scatter/dual-head/benchmark SVG plots, MSA directory support, and 3D pose inspection.

---

## 2D Pocket Interaction Gallery

KITE Studio generates 2D ligand–pocket diagrams without a Python or cheminformatics runtime (`crates/kite-studio-core/src/diagram2d.rs` + `packages/ui/src/diagram2d.js`), using template-based ring/scaffold layout (stereo wedges, bridged cages, and large macrocycles remain known layout constraints). All exports include an opaque white plate for legibility across light and dark themes and offer five customizable pastel palettes inspired by scientific illustration conventions (no journal endorsement implied).

<p align="center">
  <a href="docs/assets/diagrams/2HYY_imatinib_2d.svg">
    <img src="docs/assets/diagrams/2HYY_imatinib_2d.svg" alt="Human ABL1 Kinase + Imatinib (2HYY) 2D Pocket Interaction Diagram" width="100%" />
  </a>
</p>
<p align="center">
  <sub><strong>Human ABL1 Kinase + Imatinib (<code>2HYY</code>, Chain A · DFG-out):</strong> Click to open full SVG. Displays the hinge <code>Met318</code> backbone N&ndash;H hydrogen bond, gatekeeper <code>Thr315</code> &amp; <code>Glu286</code>/<code>Asp381</code> H-bonds, <code>Phe317</code>/<code>Phe382</code> &pi;&ndash;&pi; stacking, and <code>HOH146</code> water bridge alongside the N&rarr;C backbone ribbon.</sub>
</p>

<table>
  <tr>
    <td align="center" valign="top" width="50%">
      <a href="docs/assets/diagrams/4DFR_methotrexate_2d.svg">
        <img src="docs/assets/diagrams/4DFR_methotrexate_2d.svg" alt="E. coli DHFR + Methotrexate (4DFR) 2D Pocket Diagram" width="100%" />
      </a><br/>
      <sub><strong><em>E. coli</em> DHFR + Methotrexate (<code>4DFR</code>, Chain B)</strong> — Pteridine <code>Asp27</code> salt bridge &amp; <code>Phe31</code> &pi;&ndash;&pi; stacking, <code>Ile5</code>/<code>Ile94</code> backbone H-bonds, <code>Arg57</code> carboxylate lock, and bridged waters. <a href="docs/assets/diagrams/4DFR_methotrexate_2d.svg">Open full SVG &rarr;</a></sub>
    </td>
    <td align="center" valign="top" width="50%">
      <a href="docs/assets/diagrams/1ATP_atp_mn_2d.svg">
        <img src="docs/assets/diagrams/1ATP_atp_mn_2d.svg" alt="cAMP-dependent PKA + ATP + Mn2+ (1ATP) 2D Pocket Diagram" width="100%" />
      </a><br/>
      <sub><strong>PKA Catalytic Subunit (with PKI) + ATP + 2&times;Mn<sup>2+</sup> (<code>1ATP</code>, Chain E)</strong> — Triphosphate <code>Mn351</code>/<code>Mn352</code> coordination, <code>Lys72</code>/<code>Lys168</code> salt bridges, P-loop <code>Ser53</code>/<code>Gly55</code> &amp; ribose <code>Glu127</code>/<code>Glu170</code> H-bonds, and water bridges (+14 secondary contacts). <a href="docs/assets/diagrams/1ATP_atp_mn_2d.svg">Open full SVG &rarr;</a></sub>
    </td>
  </tr>
</table>

---

## Studio Render Gallery (WebGPU + Intel OIDN)

Curated style presets plus **12 physical materials &times; 72 real-world finishes** and the **3-Point Light Dome** generated locally with `@kite-studio/studio-pathtracer` (adds ~3 MB web bundle assets including 1.84 MB `rt_hdr_alb_nrm.tza` denoiser weights). Dedicated publication presets keep bright neutral backgrounds (`f/32`, non-refractive pockets); expressive subsurface-scattering-look (`multiscatter`), calibrated thin-wall glass (`IOR`/`Fresnel`/`Dispersion`), and obsidian styles are separated for cover and presentation figures.

<table>
  <tr>
    <td align="center" valign="top" width="33%">
      <img src="docs/assets/renders/01_2HYY_optical_ice_glass.png" alt="Optical Ice Crystal Glass + Satin Ribbon & 24K Gold (2HYY Human ABL1 Kinase + Imatinib)" width="100%" /><br/>
      <sub><strong>Optical Ice Crystal Glass + 24K Gold</strong> · <code>2HYY</code> (ABL1 + Imatinib) · <strong>15.2 s</strong></sub>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/assets/renders/02_2HYY_warm_beeswax_sss.png" alt="Warm Beeswax Sculpt SSS with 3D Contact Residue Labels (2HYY Human ABL1 Kinase + Imatinib)" width="100%" /><br/>
      <sub><strong>Warm Beeswax Sculpt SSS + 3D Labels</strong> · <code>2HYY</code> (ABL1 + Imatinib) · <strong>15.4 s</strong></sub>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/assets/renders/03_2HYY_glazed_ivory_porcelain.png" alt="Glazed Ivory Porcelain SSS Light Studio (2HYY Human ABL1 Kinase + Imatinib)" width="100%" /><br/>
      <sub><strong>Glazed Ivory Porcelain SSS (Light)</strong> · <code>2HYY</code> (ABL1 + Imatinib) · <strong>11.7 s</strong></sub>
    </td>
  </tr>
  <tr>
    <td align="center" valign="top" width="33%">
      <img src="docs/assets/renders/04_4DFR_sea_glass_mist.png" alt="Sea Glass Mist Calibrated Thin-Wall Glass with Satin Ribbon & Copper (4DFR DHFR + Methotrexate)" width="100%" /><br/>
      <sub><strong>Sea Glass Mist + Satin Ribbon &amp; Copper</strong> · <code>4DFR</code> (DHFR + MTX) · <strong>13.1 s</strong></sub>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/assets/renders/05_4DFR_kintsugi_obsidian_gold.png" alt="Kintsugi Obsidian Glaze with 24K Gold & Ruby Crystal (4DFR DHFR + Methotrexate)" width="100%" /><br/>
      <sub><strong>Kintsugi Obsidian Glaze + 24K Gold &amp; Ruby</strong> · <code>4DFR</code> (DHFR + MTX) · <strong>8.4 s</strong></sub>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/assets/renders/06_3HTB_celadon_jade_cutaway.png" alt="Celadon Jade Porcelain SSS Pocket Cutaway (3HTB T4 Lysozyme L99A/M102Q)" width="100%" /><br/>
      <sub><strong>Celadon Jade Porcelain Cutaway</strong> · <code>3HTB</code> (T4 Lysozyme) · <strong>13.3 s</strong></sub>
    </td>
  </tr>
</table>

> **Benchmark context:** Warm single-run totals recorded at **1440&times;1080 · 96 spp** on an **NVIDIA GeForce RTX 4070 Laptop GPU (8 GB)** using Publication watertight 3D EDT Connolly SES meshes (`1.40M–1.90M` triangles; one-time Rust EDT SES build `2.08–2.77 s`; combined path-tracing + OIDN readback wall time).

### Universal Three.js WebGL2 Studio &amp; Artistic Presets Gallery (No WebGPU Required)

On laptops and lab workstations without hardware WebGPU support, KITE Studio runs the same **Scientific**, **Artistic Presets (12)**, and **Freestyle Studio** pipeline through its zero-dependency **Universal Three.js WebGL2 Studio** engine (`webgl2StudioShaders.js` + selective GTAO/bloom composer), supporting 1080p/4K export and transparent alpha PNGs:

<table>
  <tr>
    <td align="center" valign="top" width="33%">
      <img src="docs/assets/renders/webgl2_01_3HTB_fur_wool.png" alt="Universal WebGL2 Studio Fur & Wool preset on 3HTB T4 Lysozyme" width="100%" /><br/>
      <sub><strong>Fur &amp; Wool</strong> · <code>3HTB</code> (Velvet fiber rim &amp; 3D strands)</sub>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/assets/renders/webgl2_02_3HTB_frozen_ice.png" alt="Universal WebGL2 Studio Frozen Ice preset on 3HTB T4 Lysozyme" width="100%" /><br/>
      <sub><strong>Frozen Ice</strong> · <code>3HTB</code> (Depth-prepass frost shell &amp; amber ligand)</sub>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/assets/renders/webgl2_03_3HTB_volcanic_lava.png" alt="Universal WebGL2 Studio Volcanic Lava preset on 3HTB T4 Lysozyme" width="100%" /><br/>
      <sub><strong>Volcanic Lava</strong> · <code>3HTB</code> (Procedural magma veins &amp; selective bloom)</sub>
    </td>
  </tr>
  <tr>
    <td align="center" valign="top" width="33%">
      <img src="docs/assets/renders/webgl2_04_3HTB_soap_bubble.png" alt="Universal WebGL2 Studio Soap Bubble preset on 3HTB T4 Lysozyme" width="100%" /><br/>
      <sub><strong>Soap Bubble</strong> · <code>3HTB</code> (Thin-film iridescence &amp; internal cavity)</sub>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/assets/renders/webgl2_05_3HTB_living_moss.png" alt="Universal WebGL2 Studio Living Moss preset on 3HTB T4 Lysozyme" width="100%" /><br/>
      <sub><strong>Living Moss</strong> · <code>3HTB</code> (3D moss clusters &amp; soft organic rim)</sub>
    </td>
    <td align="center" valign="top" width="33%">
      <img src="docs/assets/renders/webgl2_06_3HTB_crystal_cave.png" alt="Universal WebGL2 Studio Crystal Cave preset on 3HTB T4 Lysozyme" width="100%" /><br/>
      <sub><strong>Crystal Cave</strong> · <code>3HTB</code> (Faceted crystal spikes &amp; specular glint)</sub>
    </td>
  </tr>
</table>

> **WebGL2 Studio hardware verification:** All six frames above were captured live from KITE Studio on a **2013 Intel HD Graphics 4600** integrated GPU (no WebGPU) at interactive WebGL2 Studio speeds (`1080p` Scientific PNG export `0.32 s`, `4K 300 DPI` Honey Gel `1.39 s`, `4K` transparent alpha `[0,0,0,0]` `2.92 s`).

### Photorealistic External Cycles Cover Gallery (Render with Blender · Cycles v3.0 `OPTIX`)

For cover-grade structural figures requiring **Oren-Nayar `Diffuse Roughness` + `Sheen` velvety `RANDOM_WALK` subsurface scattering**, **chromatic cavity Ambient Occlusion + `Pointiness`**, **low-IOR frosted sea-glass (`IOR 1.12`) with shadow-ray bypass**, **`smax`-beveled pocket cutaways**, **telephoto macro DOF**, and **Blender 5.3 GPU `Fog Glow` compositing**, KITE Studio exports its indexed `.glb` meshes and Å-normalized chiaroscuro lighting rig to locally installed **Blender (`Cycles` GPU / `EEVEE`)** via [`kite_blender_bridge.py`](crates/kite-studio-core/scripts/kite_blender_bridge.py) (reproducible via [`generate_blender_cover_gallery.mjs`](scripts/generate_blender_cover_gallery.mjs)):

<table>
  <tr>
    <td align="center" valign="top" width="50%">
      <img src="docs/assets/renders/blender_v3_01_2HYY_velvet_coral_gold.png" alt="Blender Cycles v3.0 Velvet Coral & Bioluminescent Gold (2HYY Human ABL1 Kinase + Imatinib)" width="100%" /><br/>
      <sub><strong>Velvet Coral &amp; Bioluminescent Gold</strong> · <code>2HYY</code> (ABL1 + Imatinib) · <strong>41.6 s</strong><br/>Full-kinase matte-sheen Random-Walk SSS, deep plum cavity AO, brushed-gold Imatinib (<code>STI</code>), bioluminescent cyan H-bonds &amp; macro DOF (<code>f/3.2</code>)</sub>
    </td>
    <td align="center" valign="top" width="50%">
      <img src="docs/assets/renders/blender_v3_02_2HYY_carved_basalt_ember.png" alt="Blender Cycles v3.0 Carved Basalt & Molten Ember (2HYY Human ABL1 Kinase + Imatinib)" width="100%" /><br/>
      <sub><strong>Carved Basalt &amp; Molten Ember</strong> · <code>2HYY</code> (ABL1 + Imatinib) · <strong>16.7 s</strong><br/>Mineral-roughness volcanic basalt with balanced icy moonlight rim, antique bronze ribbon &amp; inverted-Fresnel ruby-ember Imatinib</sub>
    </td>
  </tr>
  <tr>
    <td align="center" valign="top" width="50%">
      <img src="docs/assets/renders/blender_v3_03_4DFR_cryo_seaglass_copper.png" alt="Blender Cycles v3.0 Cryo Sea-Glass & Copper Ember (4DFR DHFR + Methotrexate)" width="100%" /><br/>
      <sub><strong>Cryo Sea-Glass &amp; Copper Ember</strong> · <code>4DFR</code> (DHFR + Methotrexate) · <strong>30.8 s</strong><br/><code>IOR 1.12</code> Facing-frosted sea-glass (<code>82%</code> clear core + shadow-ray bypass), bead-blasted titanium ribbons &amp; warm copper Methotrexate (<code>MTX</code>)</sub>
    </td>
    <td align="center" valign="top" width="50%">
      <img src="docs/assets/renders/blender_v3_04_3HTB_velvet_coral_gold.png" alt="Blender Cycles v3.0 T4 Lysozyme L99A/M102Q Pocket Cutaway Velvet Coral & Gold (3HTB)" width="100%" /><br/>
      <sub><strong>Pocket Cutaway · Velvet Coral &amp; Gold</strong> · <code>3HTB</code> (T4 Lysozyme) · <strong>31.8 s</strong><br/>Deep cavity AO + localized pocket spotlighting isolating the brushed-gold <code>JZ4</code> core inside warm backlit coral walls</sub>
    </td>
  </tr>
</table>

> **Cycles benchmark & attribution:** Rendered at **1440&times;1080 &middot; 192 spp (300 DPI)** (`16` max / `8` diffuse-glossy bounces, `AgX - Punchy` / `Medium High Contrast`, Blender 5.3 GPU Compositor `Fog Glow`) on an **NVIDIA GeForce RTX 4070 Laptop GPU** via KITE Studio's optional declarative [`kite_blender_bridge.py`](crates/kite-studio-core/scripts/kite_blender_bridge.py) (`Apache-2.0 OR MIT`) driving locally installed **Blender 5.3.1 (`CYCLES (OPTIX)` + GPU Intel OpenImageDenoise)**. Blender&reg; is a registered trademark of the Blender Foundation and is an optional user-installed external renderer (never bundled with KITE Studio).

---

## Where KITE Studio Fits & Known Limitations (`v1.0.0`)

| Workflow Need | Recommended Tool |
| --- | --- |
| General scripting API, cryo-EM/X-ray density maps, manual model building | **ChimeraX**, **PyMOL** |
| Mature trajectory analysis, selection languages, and plugin ecosystems | **VMD**, **MDAnalysis** |
| GUI workflow with bundled AutoDock Vina | **PyRx** |
| **Permissively licensed desktop workbench linking multi-protein docking &rarr; contact inspection &rarr; 2D diagram &rarr; WebGPU/Cycles figure &rarr; streaming MD preview &rarr; AI Assistant** | **KITE Studio** |

**Not in `v1.0.0`:** Full quantum-mechanical DFT/ab-initio or alchemical FEP+ free-energy calculations, proprietary ML weight hosting, `.trr` / `.psf` / AMBER NetCDF trajectory readers, or hardware ray-tracing (`DXR`/`RTX`) acceleration. (Standalone docking uses bundled Apache-2.0 AutoDock Vina `v1.2.7` including real `--flex` plus one-click user-space `QuickVina 2.1`, `QuickVina-W 1.2`, `smina`, `GNINA v1.3.3`, and `AutoDock-GPU`; programmatic Python automation uses the official zero-dependency protocol client in `packages/python-kitestudio/` speaking canonical `kite-recipe-v1` to `kite-cli` / `kite-studiod`.)

**Scientific Validation (`v1.0.0` · Historical Stages 1–8 External Parity + Stages 9–12 Software Qualification):** Historical external reference parity benchmarks — RDKit `2026.09.3` (`60/60`), wwPDB XML (`30` X-ray complexes), FreeSASA, PLIP `3.0.2`, MDTraj `1.11.2`, Biopython `1.89`, official Meeko `0.9.0` (`150` drugs), historical Astex85 `v0.3.24` vs `v0.4.0` (`85 × 3` seeds, `+3.14 pp`, `95% CI: −1.57 to +8.24 pp`, non-inferiority pass; protocol-specific), and Stage 8 offline SMILES→3D (`30/30` FDA drugs) — plus Stage 9–12 automated software & local Vina `--flex` suites (`receptor-prep-v3-hnet` 3-structure typing + `2HYY`/retained-`NDP` serialized polar-H PDBQT parity, `BEDROC`/`EF`/`PR-AUC`/Bemis-Murcko WL graph scaffold invariants, Vina `v1.2.7 --flex` with centralized moved side-chain overlays, Boltzmann docking-score consensus with distance-derived 3D graph & tetrahedral-parity ligand consistency checks, `100k` bounded streaming SDF index with blank-title preservation, production append-only `campaign_checkpoint.jsonl` binding resolved engine/auxiliary binary digests & `v4` scientific execution fingerprints, `kite-recipe-v1` SHA-256 input & content-digest ligand integrity + golden Python↔Rust SHA-256 parity, 27-tool fail-closed MCP, browser WASM collision-safe ligand resolution, synthetic MRC2014 Cryo-EM Q-score with Voronoi exclusion & 3D Fourier-space half-map FSC, real `kite-md` multi-frame H-bond occupancy, AF3/Boltz-2/Chai-1 interchange, and authentic pre-migration legacy `.kiteproj` verification) are documented with exact reproduction commands and per-gate deferred external-qualification boundaries in [`docs/08_SCIENTIFIC_VALIDATION_REPORT.md`](docs/08_SCIENTIFIC_VALIDATION_REPORT.md).

---

## Supported Formats & Scientific Methods

### Supported File Formats

| Domain | Input Formats | Export / Output Formats |
| --- | --- | --- |
| **Receptors** | `.pdb`, `.cif`, `.mmcif` | Prepared metadata, multi-target campaign manifests & search-box `box.json`, `config.txt` |
| **Ligands & Campaigns** | `.sdf` (V2000/V3000), `.mol2`, bound PDB `HETATM` | Docked `poses.sdf` / `poses.pdbqt`, ranked `.csv` (25/33 cols) & 3-sheet `.xlsx` reports, automated **Campaign Output Folder** (top-1 complex PDBs, docked ligands, 2D/3D renders, offline HTML report) |
| **Projects & Provenance** | `.kiteproj` (Stored-ZIP + SHA-256 blobs), `.kite.jsonl` | `.kiteproj` bookmarks (1:1 camera, scene appearance, light rig, View Optics, residue overrides & labels), `RunManifest` SHA-256 digests |
| **MD Trajectories** | `.xtc`, `.dcd`, multi-`MODEL` `.pdb` + `.gro`/`.pdb`/`.cif` topology | Frame CSVs (time-series, RMSF, H-bonds, metals), SVG charts, Studio/3D frame snapshot |
| **Graphics & 2D** | Active Mol\* scene / pose | `.png` (WebGPU + OIDN), `.glb` (optional Blender bridge), 2D `.svg` & 3&times; `.png` |

### Scientific Methods & Parameters

| Quantity | Implementation | Key Parameters & Assumptions | Self-Checks in Repo |
| --- | --- | --- | --- |
| **Docking (Built-in & Optional)** | Pure-Rust AD4 `.pdbqt` prep + **AutoDock Vina `v1.2.7`** (`vina.rs`) / optional external `kite` | `vina` & `vinardo` scoring, `exhaustiveness 1–64`, polar `HD` synthesis, nested `ROOT`/`BRANCH`/`ENDBRANCH` trees, 3D pose un-permutation | Real `2HYY`/`3HTB`/`4DFR` & `mini_library.sdf` tests; PDBQT nesting & atom bijection checks |
| **Molecular Surface** (`SES`, `SAS`, `vdW`) | Grid-sampled 3D Euclidean Distance Transform + Marching Tetrahedra (`surface.rs`) | Default probe `1.4 Å`; quality grids `0.50` / `0.35` / `0.28` / `0.22 Å`; displacement-clamped Taubin smoothing (`0–10` passes) | Watertight manifold & non-intersecting pocket tests |
| **SASA & &Delta;SASA** | Shrake–Rupley surface sampling | `192` Fibonacci points/atom, `1.4 Å` probe, Bondi/Mantina vdW heavy-atom radii | Single-sphere analytical check + FreeSASA parity (`0.11%` med err, `r = 0.999999`, `sasa_interactions_parity.rs`) |
| **3D Table & 2D Contacts** (`kite-ifp-v2`) | Heavy-atom + chemical perception rules (`lib.rs`, `diagram2d.rs`) | Covalent bond graph + planar 5/6 rings; metal `<= 2.8 Å`; charge-aware salt bridges `2.0–4.0 Å`; donor/acceptor + `D–H···A` directional H-bonds `2.4–3.5 Å`; halogen bonds (`C–X···A >= 140°`); `PiStacking` (Newell plane normals + lateral offset `2.8–5.5 Å`); hydrophobic `3.2–4.2 Å`; cation–π `2.5–5.0 Å`; water bridges `2.3–3.35 Å` | Deterministic fixture & synthetic chemistry tests (`2HYY`, `3HTB`, `4DFR`, `mini_metallo.cif`, amide/halogen/water cases) |
| **Superposition** | Sequence-guided C&alpha; rigid fit (`superpose.rs`) | Needleman–Wunsch with NCBI BLOSUM62 (`-10`/`-1` gap penalties) + Horn unit-quaternion solver; optional iterative outlier pruning (`0.5–20.0 Å`, max 10 rounds) | Exact rotation recovery & proper rotation (`det = +1`) tests |
| **MD Analytics** (`kite-md`) | Raw unsmoothed trajectory pass | PBC unwrap + Kabsch fit (`Backbone N,CA,C,O`, `Cα`, or `None`) vs. reference frame; RMSF vs. mean; mass-weighted heavy-atom Rg; directional `D–H···A` / N/O H-bonds `≤ 3.5 Å` | Synthetic & sample trajectory tests; `.xtc` bit-stream parity vs. Mol\* parser |

> **Deterministic algorithms & caveats:** Contact detection, surface meshing, 2D layout scoring, and MD metrics run deterministically without stochastic seeds. *Docking prep* reports unsupported AD4 elements explicitly (`unsupported_elements`) and stores protonation flags for downstream external CLI handoff rather than performing pKa prediction; the 2D pocket card **`Contact Score`** is a dimensionless contact-count heuristic distinct from docking affinity predictions.

---

## Architecture

> **Engineering invariant:** *"In desktop and daemon sessions, Rust supplies the scientific results (`crates/`), while `packages/` and `apps/shell-tauri` handle Mol\* WebGL2, WebGPU path tracing, Intel OIDN, and UI views"* (a lightweight JS fallback exists only for static standalone previews without the daemon).

```mermaid
flowchart LR
  DockUI["@kite-studio/ui<br/>Workbench + 2D SVG + MD Charts"] --> Scene["@kite-studio/scene<br/>Camera · GridBox · Appearance"]
  DockUI --> Mol["@kite-studio/viewer-molstar<br/>Engine 1: Mol* 5.13.1 WebGL2"]
  DockUI --> PT["@kite-studio/studio-pathtracer<br/>Engine 2: WebGPU Path Tracer + OIDN"]
  DockUI --> Bridge["@kite-studio/bridge<br/>Tauri IPC | WS Transport"]
  Scene --> Mol
  Scene --> PT
  Bridge <-->|"32-byte header + binary payload<br/>(FNV-1a checksum)"| Runtime["apps/shell-tauri / kite-studiod<br/>Desktop IPC & Local HTTP+WS"]
  Runtime --> Core["crates/kite-studio-core<br/>Formats · Contacts · Surface · Superpose"]
  Core --> MD["crates/kite-md<br/>Streaming XTC/DCD/PDB · Analytics"]
  Core -->|"PDBQT prep + config.txt"| Vina["Bundled AutoDock Vina v1.2.7<br/>(vina / vinardo · Apache-2.0)"]
  Core -.->|"subprocess + box.json"| Apex["Optional External CLI: kite<br/>(KITE Apex 3-CNN & CUDA)"]
  Proto["crates/kite-proto"] -.-> Bridge
  Proto -.-> Runtime
```

### Monorepo Layout

| Component | Path | Responsibility |
| --- | --- | --- |
| **Desktop Shell** | [`apps/shell-tauri`](apps/shell-tauri) | Tauri v2 desktop binary (`kite-studio-desktop`) bundling Vite/ESM workbench & Rust IPC |
| **Rust Scientific Core** | [`crates/kite-studio-core`](crates/kite-studio-core) | PDB/mmCIF/SDF/MOL2 parsing, Kekulé bonds, prep checks, contacts, EDT surface + SASA, sequence-guided Cα superposition, 2D contact graph, CSV/XLSX export, external `kite` orchestration |
| **Rust MD Engine** | [`crates/kite-md`](crates/kite-md) | Zero-GPL on-demand streaming `.xtc`, `.dcd`, multi-`MODEL` `.pdb` readers, PBC unwrap, RMSD/RMSF/Rg/SASA, H-bond/metal occupancies |
| **Binary Wire Protocol** | [`crates/kite-proto`](crates/kite-proto) | Fixed 32-byte little-endian headers + binary payloads (`TopologyBytes`, `PoseFrame`, `MeshChunk`, `BenchBlob`, `TrajectoryFrame`) + FNV-1a checksums |
| **Daemon & Runner CLI** | [`crates/kite-studiod`](crates/kite-studiod), [`crates/kite-cli`](crates/kite-cli) | Local Axum HTTP/WebSocket daemon and fixture/benchmark runner (`kite-cli` is KITE Studio's server/inspection CLI — distinct from the external `kite` docking executable) |
| **JS Bridge & State** | [`packages/bridge`](packages/bridge), [`packages/scene`](packages/scene) | Dual-transport bridge (`TauriTransport` / `WsTransport`), binary codec, camera math, GridBox bounds, 12-material schema |
| **Dual Render Engines** | [`packages/viewer-molstar`](packages/viewer-molstar), [`packages/studio-pathtracer`](packages/studio-pathtracer) | Interactive Mol\* 5.13.1 WebGL2 + GPU WebGPU Path Tracer & local Intel OIDN denoiser |
| **UI & Diagrams** | [`packages/ui`](packages/ui) | Workbench UI, RDKit-free interactive 2D pocket SVG renderer, interactive MD SVG charts |

> Historical architecture & milestone logs in [`docs/`](docs/) (`01_`–`07_`) are written in Turkish; the consolidated scientific validation report (Stages 1–12 + external Phases V1–V4.3) is in [`docs/08_SCIENTIFIC_VALIDATION_REPORT.md`](docs/08_SCIENTIFIC_VALIDATION_REPORT.md).

### Local-First Security

Desktop and local-daemon computational workflows execute locally without automatic usage analytics telemetry. At startup, the desktop application checks official `zduzgun/KITE-STUDIO` GitHub Releases for newer versions (configurable in the Updates modal, with **Skip This Version** support). Optional post-usage survey responses and IP-safe bug reports are transmitted only when the user explicitly clicks **Send** (never silently retried in the background); air-gapped and pharmaceutical deployments can enforce zero outbound network traffic via `KITE_OFFLINE=1` or a machine-wide `policy.json` file (`{"offline_mode": true}`) and still export reviewable offline diagnostic `.zip` bundles. When running in WebSocket daemon mode (`kite-studiod` via `kite-cli serve`), the server binds exclusively to `127.0.0.1`, requires a per-session bearer token, and validates request origins (`crates/kite-studiod`).

---

## AI Assistant & MCP Harness

KITE Studio combines an **in-app conversational AI Assistant** with a scoped **27-tool MCP & CLI Agent Broker** ([`skills/kite-studio/SKILL.md`](skills/kite-studio/SKILL.md)):

- **Built-in Conversational AI Assistant (`Ctrl+K` bottom dock):** Docked in a mouse-resizable split pane that smoothly scales the 3D canvas. Connects directly to your chosen provider—**Anthropic Claude**, **OpenAI**, **Google Gemini**, or local **Ollama / OpenAI-compatible** servers—with automatic model discovery after API key setup, natural folder/file-path docking workflows, live tool cards, and a hardened Rust approval/policy layer (`PendingApproval`, `UiCommandAck`, single-instance IPC lock).
- **MCP stdio server (`kite-cli mcp`):** Newline-delimited JSON-RPC 2.0 for external harnesses (Antigravity, Claude Code, Codex CLI, Cursor, Gemini CLI) connecting to an opt-in live window (`AI Bridge: OFF` default in the top toolbar) or auto-spawning a single-flight `127.0.0.1` `kite-cli daemon-headless` (30-minute idle exit). Replies stay compact (`<= 4,096` bytes); heavy `.sdf`/`.pdbqt`/`.csv`/`.xlsx`/`.svg`/PNG artifacts and content-addressed SHA-256 `.kiteproj` bundles write exclusively inside a managed `artifact_dir`.
- **Terminal CLI (`kite-cli ctl`):** Scriptable subcommands for all 27 tools (`load`, `add-ligands`, `prep`, `box`, `dock`, `rescore`, `batch-rescore`, `affinity`, `job`, `poses`, `compare-poses`, `interactions`, `analyze`, `superpose`, `surface`, `md`, `view` [with `--select-residues`, `--hide-residues`, `--show-sticks`, `--color-residues`, `--slab`, `--fog`, `--slice-mode`], `render`, `export`, `conformer`, `script`, `campaign`, `project save|inspect|load`, plus `daemon status|start|stop`).
- **Deterministic Provenance (`kite-cli replay <recipe.kite.jsonl> --verify [--strict]`):** Exports unified human + agent steps (`recipe.kite.jsonl`) and independently verifies structural reproducibility and output SHA-256 digests (`--strict` fails if external binary steps are skipped).

---

## Verification & Zero-GPL Compliance

Run all Rust workspace & desktop shell lints/tests, all **41** JavaScript ESM test suites, version consistency checks, and the dependency license audit from the repository root:

```bash
# Rust workspace lints & tests
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace

# Tauri desktop crate lint & unit tests
cargo clippy --manifest-path apps/shell-tauri/src-tauri/Cargo.toml --all-targets --features custom-protocol -- -D warnings
cargo test --manifest-path apps/shell-tauri/src-tauri/Cargo.toml --features custom-protocol

# All 41 JavaScript ESM test suites, tutorial targets & version consistency
npm test
node scripts/check_tour_targets.mjs
node scripts/check_version_consistency.mjs

# Zero-GPL dependency graph audit (Cargo workspace + Tauri desktop + package-lock.json)
npm run audit:licenses
```

- **Dependency license scope:** All first-party crates and npm workspace packages are **Apache-2.0**. `npm run audit:licenses` verifies zero GPL-only, LGPL-only, or AGPL-only entries across `Cargo.lock` and `package-lock.json` (the resolved graph uses Apache-2.0, MIT, BSD-2/3-Clause, ISC, Zlib, CC0-1.0, BSL-1.0, MPL-2.0, Unicode-3.0, 0BSD, Python-2.0, Unlicense, or dual-licensed `OR` branches with a permissive option). Runtime OS WebView libraries dynamically linked by Tauri (e.g., WebKitGTK/GTK on Linux) and optional external executables (`kite`) sit outside this repository's bundled dependency graph.

---

## Platform Status & Roadmap (`v1.0.0`)

| Platform | Desktop Build | Tabs 1 / 2 / 4 | Tab 3 (WebGPU + OIDN / WebGL2 Studio) | Verification Status |
| --- | --- | --- | --- | --- |
| **Windows 11 (x64)** | ✅ Installer + Portable ZIP | ✅ Tested | ✅ Tested (RTX 4070 WebGPU + Intel HD 4600 WebGL2 Studio) | **Tested locally on hardware** |
| **Windows 10 (x64)** | Compatible target | Expected with WebView2 | Expected with WebGPU GPU | Untested on hardware |
| **Linux (x64 · WebKitGTK 4.1 / WS Daemon)** | CI verified | Pending hardware test | WebKitGTK falls back to WebGL2 PBR (`libEGL` limits WebGPU); use **WS Daemon + Chromium/Edge** for full Linux WebGPU path tracing | Acceptance testing pending |
| **macOS (Universal · WKWebView)** | ✅ Universal `.dmg` / `.app.tar.gz` | ✅ Tab 1 + 1-click Vina 1.2.7 / QuickVina 2.1 / QuickVina-W 1.2 verified (`arm64`) | Pending full Studio Render hardware pass | **Apple Silicon (`arm64`) live-tested** |

**Next planned milestones:** Clean-machine bundled-fixture acceptance test, Linux/macOS hardware acceptance runs & WebKitGTK WebGPU validation, prebuilt GitHub Release binaries (with bundled full third-party license texts), and iPadOS offline Mol\* viewer with `rustls` QR-paired desktop streaming.

---

## Citation & References

If you use KITE Studio in academic work, please cite the [ChemRxiv preprint](https://doi.org/10.26434/chemrxiv.15015297/v1) (30 December 2026, not peer reviewed) and the software archive ([`CITATION.cff`](CITATION.cff); Zenodo Concept DOI for all versions: [`10.5281/zenodo.25691064`](https://doi.org/10.5281/zenodo.25691064); `v1.0.0-beta.1` archive, evaluated in the preprint: [`10.5281/zenodo.25802878`](https://doi.org/10.5281/zenodo.25802878)) alongside upstream scientific engines and methods (see [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) for PDB DOIs and component notices):

```bibtex
@article{duzgun_kite_studio_2026,
  title   = {KITE Studio 1.0 for molecular docking and analysis of protein-ligand structures and trajectories},
  author  = {Düzgün, Zekeriya},
  journal = {ChemRxiv},
  year    = {2026},
  doi     = {10.26434/chemrxiv.15015297/v1},
  url     = {https://doi.org/10.26434/chemrxiv.15015297/v1},
  note    = {Preprint}
}

@software{kite_studio_2026,
  title   = {KITE Studio: An Apache-2.0 Cross-Platform Desktop Workbench for Molecular Docking, Structural and Molecular Dynamics Trajectory Analysis, and GPU-Accelerated Rendering},
  author  = {Düzgün, Zekeriya},
  year    = {2026},
  version = {1.0.0-beta.5},
  license = {Apache-2.0},
  doi     = {10.5281/zenodo.25691064},
  url     = {https://github.com/zduzgun/KITE-STUDIO}
}
```

- **KITE Apex / KITE3 / KITE-GA (optional external ensemble):** Düzgün, Z. (2026, manuscript & citation forthcoming).
- **AutoDock Vina & Vinardo (built-in engine and upstream base for QuickVina 2 & GNINA):** Eberhardt, J. *et al.* *J. Chem. Inf. Model.* **61**(8), 3891–3898 (2021); Trott, O. & Olson, A. J. *J. Comput. Chem.* **31**(2), 455–461 (2010); Quiroga, R. & Villarreal, M. A. *PLoS ONE* **11**(5), e0155183 (2016).
- **QuickVina 2 & QuickVina-W (1-click managed engines):** Alhossary, A., Handoko, S. D., Mu, Y. & Kwoh, C.-K. *Bioinformatics* **31**(13), 2214–2216 (2015), [`doi:10.1093/bioinformatics/btv082`](https://doi.org/10.1093/bioinformatics/btv082); Hassan, N. M., Alhossary, A. A., Mu, Y. & Kwoh, C.-K. *Sci. Rep.* **7**, 15451 (2017), [`doi:10.1038/s41598-017-15571-7`](https://doi.org/10.1038/s41598-017-15571-7).
- **AutoDock-GPU (OpenCL/CUDA LGA engine):** Santos-Martins, D. *et al.* *J. Chem. Theory Comput.* **17**(2), 1060–1073 (2021), [`doi:10.1021/acs.jctc.0c01006`](https://doi.org/10.1021/acs.jctc.0c01006).
- **smina & GNINA (CNN scoring & docking, optional KITE Apex):** Koes, D. R., Baumgartner, M. P. & Camacho, C. J. *J. Chem. Inf. Model.* **53**(8), 1893–1904 (2013), [`doi:10.1021/ci300604z`](https://doi.org/10.1021/ci300604z); McNutt, A. T. *et al.* *J. Cheminform.* **13**, 43 (2021), [`doi:10.1186/s13321-021-00522-2`](https://doi.org/10.1186/s13321-021-00522-2).
- **Boltz-2 (GPU affinity, optional KITE Apex+):** Passaro, S. *et al.* *bioRxiv* (2025), [`doi:10.1101/2025.06.14.659707`](https://doi.org/10.1101/2025.06.14.659707).
- **Mol\* Viewer:** Sehnal, D. *et al.* *Nucleic Acids Res.* **49**(W1), W431–W437 (2021).
- **SASA & vdW Radii:** Shrake, A. & Rupley, J. A. *J. Mol. Biol.* **79**(2), 351–371 (1973); Bondi, A. *J. Phys. Chem.* **68**, 441–451 (1964); Mantina, M. *et al.* *J. Phys. Chem. A* **113**, 5806–5812 (2009).
- **Rigid-Body Superposition & BLOSUM62:** Kabsch, W. *Acta Crystallogr. A* **32**, 922–923 (1976); Horn, B. K. P. *J. Opt. Soc. Am. A* **4**(4), 629–642 (1987); Needleman, S. B. & Wunsch, C. D. *J. Mol. Biol.* **48**, 443–453 (1970); Henikoff, S. & Henikoff, J. G. *PNAS* **89**, 10915–10919 (1992).
- **EDTSurf Macromolecular Surfacing:** Xu, D. & Zhang, Y. *PLoS ONE* **4**(12), e8140 (2009).

---


### Open `.kiteproj` Archive Format (`kiteproj-v1`) & Reproducible Examples

`.kiteproj` project archives use an unencrypted, standard Stored-ZIP container (`crates/kite-proto/src/project.rs` and `crates/kite-studio-core/src/zip_archive.rs`) holding human-readable UTF-8 JSON (`kiteproj.json`, `kite-run-v1` provenance manifests) and content-addressed `blobs/<sha256>` structural/trajectory files, preventing vendor lock-in and allowing inspection with standard ZIP/JSON tools. Ready-to-open case studies and strictly replay-verified `.kite.jsonl` provenance recipes ship in [`examples/README.md`](examples/README.md).

## License, Commercial Use, Citation & Trademark

### License

KITE Studio is prepared for release under the [Apache License, Version 2.0](LICENSE) (`SPDX-License-Identifier: Apache-2.0`). The license permits academic and commercial use, modification, and redistribution subject to its terms.

Third-party software, model weights, datasets, and other materials retain their respective upstream licenses. See [`NOTICE`](NOTICE) and [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) for component-level details.

> **Repository access.** [KITE Studio](https://github.com/zduzgun/KITE-STUDIO) is public. The Apache-2.0 license covers the project's own desktop, WebGPU rendering, molecular dynamics, CLI and MCP code. Third-party components retain their own licenses.

### Citation

If you use KITE Studio in scientific research, please cite the software release ([`CITATION.cff`](CITATION.cff)) and associated publication as good scientific practice.

### Commercial use

Commercial use of the Apache-2.0-licensed software does not require a separate commercial agreement.

Optional enterprise support, custom integrations, and managed deployment services may be offered separately under independent agreements.

### Trademark

The Apache-2.0 software license does not grant rights to use `KITE` or `KITE Studio` names, logos, or branding beyond reasonable nominative attribution permitted by applicable law and Section 6 of the license. See [`TRADEMARK.md`](TRADEMARK.md).

## Governance & Contributing

- **License & Trademarks:** [Apache License, Version 2.0](LICENSE) · [`TRADEMARK.md`](TRADEMARK.md)
- **Contributor License Agreement & DCO (`git commit -s`):** [`CLA.md`](CLA.md) · [`CONTRIBUTING.md`](CONTRIBUTING.md) · [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md)
- **Citation Metadata, Notices & Changelog:** [`CITATION.cff`](CITATION.cff) · [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) · [`CHANGELOG.md`](CHANGELOG.md)

## Acknowledgments

- **Core Visualization, Rendering, Desktop & Simulation Ecosystem:** We thank the [Mol*](https://github.com/molstar/molstar), [Three.js](https://threejs.org), [`three-mesh-bvh`](https://github.com/gkjohnson/three-mesh-bvh), [`three-gpu-pathtracer`](https://github.com/gkjohnson/three-gpu-pathtracer), [Intel Open Image Denoise (OIDN)](https://github.com/RenderKit/oidn), [`oidn-webgpu`](https://github.com/pissang/oidn-webgpu), [`mp4-muxer`](https://github.com/Vanilagy/mp4-muxer), [Tauri](https://github.com/tauri-apps/tauri), and [Rust](https://www.rust-lang.org) communities, as well as the [AutoDock Vina](https://github.com/ccsb-scripps/AutoDock-Vina), [QuickVina 2](https://qvina.github.io), [GNINA](https://github.com/gnina/gnina), [Boltz-2](https://github.com/jwohlwend/boltz), [GROMACS](https://www.gromacs.org), and [Blender](https://www.blender.org) teams for the open-source molecular docking, trajectory, visualization, and rendering tools and conventions that power or interoperate with KITE Studio.
- **Open Scientific Data Resources & Live APIs:** We thank [RCSB PDB](https://www.rcsb.org) and the [wwPDB](https://www.wwpdb.org), [PDBe (EMBL-EBI)](https://www.ebi.ac.uk/pdbe) (CCP4 `2Fo−Fc`/`Fo−Fc` electron-density maps), the [AlphaFold Protein Structure Database](https://alphafold.ebi.ac.uk) (Google DeepMind & EMBL-EBI), [UniProt](https://www.uniprot.org), [PubChem (NCBI / NIH)](https://pubchem.ncbi.nlm.nih.gov), and [ChEMBL (EMBL-EBI)](https://www.ebi.ac.uk/chembl) for open structural biology, chemical structure, and bioactivity resources.
- **Independent Validation & Benchmark Standards:** For offline scientific parity verification and held-out benchmarking ([`docs/08_SCIENTIFIC_VALIDATION_REPORT.md`](docs/08_SCIENTIFIC_VALIDATION_REPORT.md); not bundled in KITE Studio), we thank the [RDKit](https://www.rdkit.org), [FreeSASA](https://freesasa.github.io), [PLIP](https://github.com/pharmai/plip), [MDTraj](https://www.mdtraj.org), [Biopython](https://biopython.org), [PoseBusters](https://github.com/maabuu/posebusters), and [Platinum](https://biosig.lab.uq.edu.au/platinum/) teams.
- **Development Environment & AI Tooling:** We also thank **Google** (Google Antigravity) and **Anthropic** (Claude) for providing free access to the AI-assisted engineering environment and tools used during the development, scientific auditing, and testing of KITE Studio.
