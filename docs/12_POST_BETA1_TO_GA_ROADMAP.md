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

> **3-AI Council Amendment (2027-01-02 · Unanimous `UNANIMOUS_SIGN_OFF` · Claude Opus `cc8adff3` + Codex `gpt-6.3-astra` `01a2d4c8` + Antigravity):** Following completion of all 15 internal & external scientific validation campaigns (Stages 1–12 + Phases V1–V4.3), the GA exit criteria below supersede the earlier aspirational tester/Linux draft targets and reconcile `docs/08`, `docs/11`, and `docs/12`:

- **Pre-`v1.0.0-rc.1` Stabilization (Completed in Phase A):** Fix dead external links (`ChemRxiv` DOI + portal allowlist), Rust-authoritative updater binding + URL traversal/redirect hardening (`app_updater.rs`), restrictive Desktop CSP (`tauri.conf.json`), full Apache-2.0 §4 notices (`LICENSE`, `NOTICE`, `THIRD_PARTY_NOTICES.md`) in all installers & Portable ZIP, cross-platform CycloneDX 1.5 SBOM upload in `release.yml`, `src-tauri` 12 Rust tests in CI, SemVer↔PEP 440 version consistency gate (`scripts/check_version_consistency.mjs`), pinned `tauri-action` SHA, draft-only manual GA publication, and Windows NSIS + Portable ZIP parity (`.msi` deferred to `v1.0.1`).
- **`v1.0.0-rc.1` (Strict Feature Freeze — Hardware & External Acceptance on RC Artifacts):**
  - **Windows x64 & macOS Universal (Mandatory):** Clean install, `v0.5.0` & `beta.5` upgrade smoke, Gatekeeper/SmartScreen first launch, bundled Vina, Studio Render pass, plus one 2-hour continuous session per GA-supported OS.
  - **Physical Linux Desktop (Conditional Support Label):** Passing `docs/11_LINUX_PHYSICAL_ACCEPTANCE.md` (`≥ 30 FPS`, `T5`/`T7`, `--live-bridge`, 2-hour soak) on real-GPU hardware qualifies Linux as **"Supported"**. If physical Linux hardware is unavailable, Windows/macOS `v1.0.0` GA proceeds while Linux assets are labeled **"Community Preview (CI-built; physical GPU acceptance pending)"** everywhere.
  - **External Testers & Clean Soak:** **`3` independent testers (`2` minimum)** across `≥ 2` OS completing Docking + Analysis + MD/Movie (`T0`/`T1`/`T5` or own molecule) unaided with zero blocking failures, plus **`5` consecutive clean days** on the final RC with `0` unresolved P0/P1 (any shipped-code change cuts `rc.2` and restarts the 5-day clock; `6–8` testers remains an aspirational reporting target).
- **`v1.0.0` GA Promotion:** Version/docs-only bump to `1.0.0` → tag `v1.0.0` lands as Draft → human smoke-test of final draft installers + SBOM + `SHA256SUMS.txt` → manual publication flipping `/releases/latest` `v0.5.0 → v1.0.0` → live upgrade verification from `v0.5.0` & `rc.1` → same-day Zenodo, `CITATION.cff`, Landing Portal, and Web App sync. All 4 exploratory Discovery modules (`Pocket Hunter`, `Trust Shield`, `Mutation Lab`, `HydroSite`) intentionally retain their **`Beta`** badges inside `v1.0.0` GA.
- **Deferred to `v1.0.1` / `v1.1+`:** Windows `.msi` installer (if enterprise IT requests it), code signing / Apple Notarization, `T8` (MD Medoids → Flex & Ensemble Docking), `T9` (Checkpointed Screening / Cryo-EM + Co-Fold), full cluster-scale PLINDER, new engines, mobile/tablet tour layouts, and `paper/main.tex` (locked during ChemRxiv review).
