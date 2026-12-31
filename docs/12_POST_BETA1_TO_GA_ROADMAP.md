# KITE Studio — Post-`v1.0.0-beta.1` → `v1.0.0` GA Roadmap Charter

**Date:** 2026-12-31  
**Baseline:** `v1.0.0-beta.1` (`dd3aa25`) + live hardening (`7366596`, CI `#52827817696` `8/8` green)  
**3-AI Council Sign-Off:** Unanimous **`APPROVED`** after 3 adversarial rounds:
- **Claude Opus** (`claude-opus-5-6` / `claude-opus-5`, session `19be9ac2`)
- **Codex (`gpt-6.3-astra`)** (thread `01a2ca3f`)
- **Antigravity** (coordinator & codebase verifier)

> **Beta discipline:** Stay in Beta (`v1.0.0-beta.2` → `v1.0.0-beta.3`) until every correctness, validation, pedagogical clarity, and `T7: MD Movie` gate passes. Do not cut `rc.1` early; keep `/releases/latest` on `v0.5.0` until `v1.0.0` GA; keep `paper/main.tex` untouched.

---

## 1. Hard Invariants (Enforced Through GA)

- **Zero GPL:** `npm run audit:licenses` passes across Cargo workspace, Tauri desktop, npm, and Blender bridge (`0` non-permissive / `0` missing).
- **Architectural boundary:** *"No pixels in Rust, no science in TypeScript."*
- **Hot-file & eager budgets:** `workbench.js ≤ 4000 LOC`, `main.js ≤ 3000 LOC`, eager JS `≤ 5.00 MiB`, zero tutorial leakage into eager graph.
- **Dual Tutorial Chunk Budget (`scripts/check_arch_budgets.mjs`):**
  1. **Aggregate tutorial JS `≤ 150 KiB`** (tracked by Vite chunk graph/membership independently of filename globs so renamed chunks cannot bypass CI).
  2. **Max single-user cold-load path** (tutorial core + 1 locale + 1 scenario) **`≤ 110 KiB`** (advisory warnings: core `≤ 60 KiB`, individual chunk `≤ 30 KiB`).
- **Zero-Silent-Telemetry Privacy:** Bounded in-memory tutorial diagnostic ring buffer (`≤ 50` events; strictly allowlisted `scenarioId`, `stepId`, `targetId`, `kind`, duration bucket, failure category — zero raw `err.message`, filesystem paths, filenames, or chemical data), never persisted or auto-uploaded; attached **only** when the user explicitly clicks *"Send Privately"* / submits the survey with full allowlist preview.
- **Scientific qualification honesty:** Preserve `docs/08_SCIENTIFIC_VALIDATION_REPORT.md`'s external & hardware qualification boundary matrix unchanged and prominent.

---

## 2. Phase 1 — `v1.0.0-beta.2` ("Correctness, Data Safety & Scientific Truthfulness")

1. **P0 — User Data Safety (`fix(workspace): prevent tutorial-triggered data loss and mid-operation resets`):**
   - Persist `md_storyboard` inside `.kiteproj` `ProjectViewBookmark` (covered by `manifest_sha256`), round-tripping across Desktop, WS Daemon, and Browser WASM.
   - Propagate browser download failures in `WasmTransport` and return real `bytes_written` + explicit save outcomes (`written_disk | browser_download_started | cancelled | failed`).
   - Unify pre-flight `blockingOperations` across single docking, batch screening, multi-protein batch, MD open/analyze, MD movie render, and Studio high-res render; re-evaluate `getWorkspaceDisposition()` immediately before `clearWorkspace()`.
   - Complete `computeWorkspaceFingerprint()` to cover `mdReport`, `mdGeometryReport`, `mdThermodynamics`, `mdComparison`, and `mdStoryboard`.
2. **P0 — Scientific & Provenance Integrity:**
   - `apex/ensemble_dock.rs`: exclude zero-pose arms from Boltzmann/mean consensus (never substitute `0.0 kcal/mol`), report `scored_member_count`, `requested_member_count`, and `excluded_complex_ids`, and fail closed if zero conformations produce poses.
   - `cofold_import.rs`: fail closed on malformed/null/empty/duplicate/length-mismatched `chain_ids` and ragged or non-finite `pae`/`pde` matrices.
   - `cryoem.rs`: enforce exact voxel-count agreement, bounded memory ceiling (`MAX_FSC_VOXELS`), and zero-copy streaming `f32` Pearson correlation in `compute_half_map_fsc`.
   - **MD Movie & Storyboard Provenance Guard:** Burn an immutable `ILLUSTRATIVE` / `REFERENCE` provenance watermark into rendered movie frames (surviving disabled optional HUD), propagate `provenance_tier` + alignment/reference metadata into `.kitemovie.json`, PNG-ZIP `movie_manifest.json`, and MP4 metadata/sidecar, and assert in `Export Provenance Guard` tests.
3. **P1 — MD Movie Reliability, Platform Honesty & Studio WebGL2 Parity:**
   - Probe WebCodecs H.264 capability at MD session open and config change; relabel format option honestly before render (no silent MP4→ZIP surprise on Linux WebKitGTK).
   - Bound PNG-ZIP memory with pre-render size estimation and explicit safe frame/pixel budget.
   - Honor `AbortSignal` at every await boundary (`encodeQueueSize`, Mol\* rAF, post-`finalize()` pre-download), await original frame restore, and unconditionally clean/invalidate Studio `__md_movie__` scene cache on `finally`.
   - Fix `StudioEngine.waitForRenderComplete()` WebGL2 empty-scene ordering parity with WebGPU (`triangles === 0` rejects on both backends).
   - Rename `"✦ Movie Scenario Wizard"` (static & dynamic labels) to `"Open Storyboard"` (`Senaryo Panosunu Aç`).
4. **P1 — Tutorial Engine Truthfulness, Auto-Reveal & Structural Live-DOM E2E:**
   - Make `evaluateCondition` fail-closed on unknown types; adopt `{ ok, facts }` with strict `result === true || result?.ok === true` checking in `engine.js`.
   - Tighten `T5` / `T6` postconditions (`mdFrameIndex`, selected `mdChart`, RMSF 3D state, visible modals) and complete `restoreCheckpoint` for all `T5` and `T1` keys without re-running expensive compute.
   - Add `targets.js` auto-reveal for `data-md-card-collapsed="1"` + storyboard host visibility, and add semantic `data-tour-id` hooks for MD Movie & Storyboard controls.
   - Add **structural Live-DOM E2E** (decoupled from prose) verifying `T0–T6` target measurability, zero `target_missing`, and real postconditions across Desktop/Web and EN/TR.

---

## 3. Phase 2 — `v1.0.0-beta.3` ("Tutorial Clarity, Accessibility & `T7: MD Movie`")

1. **Lazy Locale & Scenario Chunk Splitting:** Dynamic `import()` for `locales/en.js`, `locales/tr.js`, and individual scenarios while keeping a tiny allowlisted metadata registry (`scenarios/index.js`); enforce dual budget (`≤ 150 KiB` aggregate AND `≤ 110 KiB` max single-user cold-load path).
2. **`T0–T6` Pedagogical Clarity & Accessibility Overhaul (EN + TR):**
   - 3-slot scannable coach card: **Do** (imperative 1-liner) + **See** (concrete screen observation) + collapsible **Why it matters / Neden önemli?** (scientific depth; strip internal plumbing jargon like 32-byte binary frames from learner copy).
   - Live computed `<dl>` fact strip displaying real Top-1 affinity, crystal RMSD, Pose Trust pass/fail count, measured distances, and active frame/RMSD values.
   - Measured rect-intersection overlap avoidance, `14 px` body font, adjustable cursor pacing (`Normal / Fast / Instant`), collapsible step rail with `~Xs` hints.
   - Dedicated `aria-live="polite"` status region (not whole card), localized close/language tooltips & aria-labels, instant-jump visible pointer + outline under `prefers-reduced-motion`, consistent TR button convention (`Türkçe açıklama (English Button)`), and zero dead locale strings.
   - Privacy-safe bounded in-memory diagnostic ring buffer attached only via explicit user `"Send Privately"` preview.
3. **New Advanced Tutorial `T7: From MD Trajectory to Scientific Movie & Storyboard` (`?tour=t7-md-movie`):**
   - Reuses bundled 60-frame `3HTB` `ILLUSTRATIVE` fixture (`LIVE` analytics + `LIVE` render), applies `fly-in-dynamics` storyboard template, captures/inspects a custom shot, previews live in Mol\*, expands MD Movie Export, explains Mol\* Fast vs Studio WebGPU + OIDN and honest H.264/PNG-ZIP capability, runs a short bounded `720p / 15 fps / Mol* Fast` clip (`skipDownload` in automated runs; optional explicit user save/recipe challenge), and inspects the burned-in provenance watermark.

---

## 4. Later Milestones (`rc.1` → `1.0.0` GA & Deferred `v1.1+`)

- **`v1.0.0-rc.1` (Strict Feature Freeze — only after Beta exit gates pass):** Zero new features/tours; physical Linux Desktop acceptance (`docs/11_LINUX_PHYSICAL_ACCEPTANCE.md`, Mol\* `≥ 30 FPS`), Windows + Apple Silicon packaged smoke, 2-hour cross-OS soak, 6–8 independent beta testers (`≥ 75%` unaided completion, target `≥ 15/18`, `≥ 4/6` per task), 7 consecutive clean days.
- **`v1.0.0` GA:** Promote `rc.1`, flip `/releases/latest` `v0.5.0 → v1.0.0`, publish SBOM + `SHA256SUMS.txt` + `docs/08` qualification matrix.
- **Deferred to `v1.1+`:** `T8` (MD Medoids → Flex & Ensemble Docking), `T9` (Checkpointed Screening / Cryo-EM + Co-Fold once externally qualified), Beta discovery-module tutorials (Mutation Lab/HydroSite/Pocket Hunter/Trust Shield), external benchmark campaigns (Astex85 ≥80%, PLINDER, LIT-PCBA, CASF-2016, 50 EMDB pairs), new engines, mobile/tablet tour layouts, and `paper/main.tex`.
