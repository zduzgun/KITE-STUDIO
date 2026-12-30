# KITE Studio — Guided Virtual-Cursor Tutorials Roadmap (`Blok 3`)

**Date:** 2026-12-30  
**Baseline Release:** `v1.0.0-alpha.2` (`afd1e37`)  
**3-Model Council Sign-Off:** Unanimous `APPROVED` after 3 adversarial rounds:
- **Claude Opus** (`claude-opus-5-6` / `claude-opus-5`, session `429b1ab4`)
- **Codex (`gpt-6.3-astra`)** (thread `01a2c6f9`)
- **Antigravity** (coordinator & codebase verifier)

---

## 1. Product Vision & Non-Negotiable UX Invariants

KITE Studio spans five deeply technical scientific tabs (**Docking**, **Analyze & 3D**, **Studio Render**, **MD Analysis**, **Affinity**) plus Chemical Prep Inspector, GridBox, Hit Triage, KITE Script v2, Methods & Citations, and `.kiteproj` bundles. New users face **two simultaneous learning curves**: operational (*where is the button?*) and scientific (*why does this parameter matter?*).

Guided Virtual-Cursor Tutorials solve both simultaneously directly inside the live application (Desktop Tauri v2 & Browser Rust WASM `https://app.kitestudio.duzgunlab.com`) with zero file hunting:

1. **One-button `Next →` completion invariant:** Every scenario MUST be completable from start to finish using only `Next →` (never blocked on a mandatory hands-on quiz).
2. **Optional practice, never forced:** Every scenario provides at least one non-blocking *"Try It Yourself"* / open exploration prompt alongside a 1-click *"Watch Cursor Do It"* / `Next →` path; free Mol\* 3D camera rotation remains unlocked between steps (`pointer-events: none` spotlight over the 3D canvas).
3. **Orchestrate semantically, narrate visually:** Never drive workflows with brittle coordinate macros or synthetic `<input type="file">` clicks (blocked by `isTrusted` & file-picker sandboxes). Every step resolves a semantic `data-tour-id` target, animates the SVG virtual cursor + spotlight to that real UI element, executes the authoritative application command (`KiteBridge` / `ui` controller API), awaits a deterministic postcondition (`waitFor` + `AbortController` + monotonic `tourEpoch`), and narrates the scientific result.
4. **Honest scientific provenance (3 orthogonal tiers):** Every step and result displays **`LIVE`** (computed locally), **`REFERENCE`** (precomputed real benchmark/result with recorded provenance), or **`ILLUSTRATIVE`** (curated teaching fixture) on a separate axis from the **Astex85 benchmark scope pill** (`out_of_scope` during tutorial speed profiles such as `exhaustiveness = 4`). In Blok 3B+, provenance tier MUST propagate into LaTeX Booktabs captions, CSV headers, Methods & Citations, and `.kiteproj` metadata so illustrative values can never be misquoted as live research data.
5. **Never destroy user work:** A single authoritative `getWorkspaceDisposition()` pre-flight inspector checks all active workspace state (`activeComplex`, uploaded receptors, ligand library, docking/batch/multi-protein reports, MD session, storyboard, running jobs) and offers *Save `.kiteproj` First / Discard & Start / Cancel* with explicit `reasons[]`.
6. **Respect `Esc`, user input, reduced motion, and accessibility:**
   - Any `isTrusted` user click on non-canvas UI during an automated `watch` step pauses gracefully (*Resume / Exit*).
   - `Esc` respects active modals/context menus first, then pauses the tutorial with *Resume / Exit Tutorial* confirmation.
   - `prefers-reduced-motion` switches cursor glides to instant highlight + single pulse; full keyboard navigation (`→`/`Space`, `←`, `P`, `Esc`) and `aria-live="polite"` narration; `en` + `tr` locale dictionaries from day one.

---

## 2. Architecture & Hard CI Invariants

- **Lazy isolated module:** `packages/ui/src/tutorial/` + `apps/shell-tauri/src/controllers/tutorialController.js`, reached strictly via dynamic `import()`.
- **Vite manual chunk rule (`apps/shell-tauri/vite.config.js`):** Explicit `if (norm.includes('/packages/ui/src/tutorial/')) return 'kite-tutorial';` placed **before** the `/packages/ui/` → `kite-ui` rule so tutorial code is never hoisted into the eager bundle.
- **Arch budget CI assertions (`scripts/check_arch_budgets.mjs`):**
  1. Static import lint forbidding files outside `packages/ui/src/tutorial/` from statically importing `tutorial/`.
  2. `dist/assets/kite-tutorial-*.js` MUST exist when built.
  3. `kite-tutorial-*.js` MUST NOT appear in the eager `visited` import graph.
  4. Combined `kite-tutorial-*.js` ≤ `150 KiB` uncompressed.
  5. Hot-file integration budget: `≤ 10 LOC` added to `packages/ui/src/workbench.js` and `≤ 10 LOC` to `apps/shell-tauri/src/main.js`.
- **Static + runtime target validation (`scripts/check_tour_targets.mjs`):** Renders `workbenchTemplate.js` in Node for both Desktop (`tauri-ipc`) and Web App (`wasm-local`) variants and fails CI if any scenario `data-tour-id` is missing or duplicated.
- **Modal z-index ceiling:** Existing ceiling is `2625` (`affinityPubStudioModal.js`); tutorial layers reserve `--kite-tour-z-backdrop: 3000` and `--kite-tour-z-card: 3010`.
- **Unified Welcome Screen:** Consolidate the existing 4 `CURATED_SAMPLE_STUDIES` + 5 `CURATED_TEACHING_LABS` (wiring dead `starterScript` fields to **Open in Script Console**) into one clean learning hierarchy: top **90-Second Quick Tour (`T0`)** banner + unified study cards with **`Open`** and **`▶ Guide`** actions + collapsible **Classroom Labs**.
- **Native single-docking cancellation parity:** Implement real subprocess cancellation (`cancel_docking_job`) in `StudioCore` + Tauri + `TauriTransport` so `KiteBridge.cancelDockingJob()` returns `true` and terminates active native Vina / external subprocesses on Desktop identically to `WasmTransport`.

---

## 3. Seven-Scenario Progressive Curriculum (~15–20 min total)

| ID | Scenario | Fixture | Target Time / Steps | Desktop vs Web | Scientific "Aha!" |
|---|---|---|---|---|---|
| **T0** | **Your First Molecular Complex (Quick Tour)** | `3HTB.pdb` | ~90 s · 7 steps | `LIVE` both | Five tabs form one continuous pipeline: inspect → dock → analyze → render → cite. |
| **T1** | **Live Vina Redocking & 7-Check Pose Trust** | `3HTB.pdb` (`JZ4`) | ~2.5 min · 10 steps | `LIVE` Vina both (`exh=4, seed=42`; 10.4× faster than `2HYY` with 8 poses) | Docking energy, crystal RMSD recovery, and 7 Pose Trust physical checks answer three separate scientific questions. |
| **T2** | **Chemistry Before Compute (pH 7.4 Ionization)** | `4DFR.pdb` (`MTX`) | ~3 min · 10 steps | `LIVE` Prep Inspector + `REFERENCE` ablation comparison | Rule-based pH 7.4 carboxylate deprotonation (`Net −2`) separates `6.94 Å` failure from `1.27 Å` accuracy. |
| **T3** | **From Binding Pocket to Publication Figure** | `2HYY.pdb` (`Imatinib`) | ~3 min · 11 steps | `LIVE` Mol\*, 2D SVG, SASA, Studio preview (honest WebGPU/WebGL2 fallback) | Hinge `MET318` H-bond geometry, 2D diagram, and 3D figure derive from one unified scene. |
| **T4** | **Virtual Screening, Hit Triage, Booktabs & Tab 5 Affinity** | `2HYY` batch + reference Affinity CSV | ~3 min · 10 steps | `ILLUSTRATIVE` triage batch (authentic rank-1 coords/score) + `LIVE` `evaluateAffinityBenchmark()` | High docking score with a `THR315` steric clash gets rejected; shortlist exports carry provenance into Booktabs & ROC/enrichment. |
| **T5** | **Explore a Molecular Dynamics Trajectory** | **New** `fixtures/samples/md/pocket_demo.{gro,xtc}` + `provenance.json` | ~3 min · 10 steps | `LIVE` `kite-md` (`uploadMdSession`) both | Static poses are single snapshots; real physical timestamps (`ps`/`ns`) reveal RMSD, RMSF, and contact occupancy over time. |
| **T6** | **Reproducible Science (`KITE Script` & `.kiteproj`)** | `2HYY.pdb` + script + `.kiteproj` | ~2.5 min · 9 steps | `LIVE` both | Selections, Auto-Box, auto-cited Methods, and SHA-256 verified `.kiteproj` make analyses genuinely reproducible. |

---

## 4. Phased Implementation Roadmap

### Blok 3A (`v1.0.0-alpha.3`) — Tutorial Engine, Native Cancel Fix, Unified Welcome, `T0` & `T1`
- Lazy `packages/ui/src/tutorial/` engine (state machine, `AbortController`, `tourEpoch`, SVG virtual cursor, spotlight, draggable coach card, `en`/`tr` locales, `prefers-reduced-motion`, full keyboard controls).
- `apps/shell-tauri/src/controllers/tutorialController.js` (`getWorkspaceDisposition()`, pre-flight dialog, semantic command host).
- Unified Welcome Screen (`Quick Tour` banner + `Open` / `▶ Guide` cards + wired `starterScript` Classroom Labs).
- Native single-docking subprocess cancellation (`StudioCore::cancel_docking_job` + Tauri `cancel_docking_job` + `TauriTransport.cancelDockingJob()` + Desktop Cancel button parity).
- Vite `kite-tutorial` manual chunk + `check_arch_budgets.mjs` lazy-chunk invariants + `scripts/check_tour_targets.mjs` Node CI gate + unit tests.
- Scenarios **`T0`** (Quick Tour on `3HTB`) and **`T1`** (Live Vina Redocking & Pose Trust on `3HTB`).

### Blok 3B (`v1.0.0-alpha.4`) — Core Scientific Depth (`T2`, `T3`, `T4`, `T6`), Export Provenance & Headless E2E
- Scenarios **`T2`** (`4DFR` pH 7.4), **`T3`** (`2HYY` Publication Figure), **`T4`** (`2HYY` Hit Triage + authentic rank-1 coordinates + live Tab 5 `evaluateAffinityBenchmark()`), and **`T6`** (`KITE Script` + `.kiteproj`).
- Export-propagated `LIVE` / `REFERENCE` / `ILLUSTRATIVE` provenance in Booktabs captions, CSV headers, Methods & Citations, and `.kiteproj` metadata.
- Tutorial engine `--headless --assert` mode providing automated Desktop + Web App E2E regression tests.

### Blok 3C (`v1.0.0-alpha.5`) — MD (`T5`), Reviewer Deep-Links & Smart Offline Caching
- Compact redistributable `fixtures/samples/md/pocket_demo.{gro,xtc}` (`< 2 MiB`, `60–100` frames, documented `provenance.json` & `expected_metrics.json`) + **`T5`** (unlocking ready-to-run MD analysis on Web App and Desktop).
- Allowlisted reviewer deep-links (`https://app.kitestudio.duzgunlab.com/?tour=t2-ph74`), topbar **Guided Tours** launcher, cache-on-first-use + opt-in offline warm (`sw.js` with build-ID cache busting), and nightly 7-scenario CI verification.
