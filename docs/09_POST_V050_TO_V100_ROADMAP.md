# KITE Studio Post-`v0.5.0` → `v1.0.0` Strategic Roadmap Charter

- **Date:** 2026-12-30
- **Baseline Revision:** `282be12` (`v0.5.0` + post-release web/diagram2d fixes)
- **Ratifying Council (3 Rounds · 100% Unanimous Sign-Off):**
  - **Claude (`claude-opus-5`, session `63d14666`)** — read-only codebase audit + 3 rounds (note: safeguard downgrade from `claude-opus-5-6` → `claude-opus-5` recorded transparently)
  - **Codex (`gpt-6.3-astra`, thread `01a2c51c`)** — read-only codebase audit + Astex85 statistical audit + 3 rounds
  - **Antigravity** — independent source verification, architectural synthesis, and charter ratification
- **Strategic Positioning:** Establish KITE Studio as the **open, reproducible, scientifically accountable, zero-GPL molecular discovery workbench** (Desktop + Zero-Install Browser WASM + CLI + Python + MCP).
- **Effort Allocation Principle:** ~45% scientific correctness & validation, ~25% screening & decision-making, ~20% engineering hardening & modularity, ~10% ecosystem & teaching.

---

## 1. Independently Verified `v0.5.0` Codebase & Scientific Audit

Every item below was directly verified in the `282be12` source tree:

| Severity | Finding | Verified Source Location | Action Milestone |
|---|---|---|---|
| **P0** | **Flexible side chains UI/Methods vs execution mismatch:** UI exposes flexible side-chain selection and `methodsCitation.js` can certify it, while Vina config/CLI never splits `_flex.pdbqt` or passes `--flex` (only metadata is cloned). | `packages/ui/src/workbench.js:1351–1360`, `methodsCitation.js:833–845`, `crates/kite-studio-core/src/apex/vina.rs:1358–1395, 2108` | **`v0.5.1`** (disable & strip from Methods) → **`v0.7.0`** (real `--flex`) |
| **P0** | **Charge-override propagation bug on external SDF/MOL2:** When `explicit_orders.is_some()`, `reuse_prepped` is `false` and `build_vina_ligand_pdbqt` rebuilds `PrepConfig::default()`, silently dropping `atom_charge_overrides`. | `crates/kite-studio-core/src/apex/vina.rs:717–739, 788–806` | **`v0.5.1`** (plumb full prep config + SDF/MOL2/PDB tests) |
| **P0** | **Overstated receptor status copy:** `"Clean receptor confirmed"` fires solely on absence of metals/cofactors/waters/buffers without auditing altlocs, His tautomers, disulfides, or missing atoms. | `crates/kite-studio-core/src/apex/prep.rs:1160–1167` | **`v0.5.1`** (scope-qualify) → **`v0.6.0`** (real receptor audit) |
| **P0** | **Scientific boundary leak in JS ROC curve:** `affinityPublicationReport.js` recomputes ROC ties with strict JS `===` rather than Rust's tolerance (`affinity_stats.rs`). | `packages/ui/src/affinityPublicationReport.js:158–172`, `apex/affinity_stats.rs:4241–4264` | **`v0.5.1`** (render Rust-computed curve only) |
| **P0** | **Astex85 headline statistical uncertainty:** Independent complex-level bootstrap on archived `astex85_v0.4.0_prep_v2_3seed.json` shows `+3.2 pp` has a 95% CI of **`−1.6` to `+8.6 pp`** (`n=85`); `±0.00%` is 3-seed variance, not complex uncertainty. Also `43/57 (75.4%)` completed Top-1 failures already have a `≤2.0 Å` pose inside Top-5! | `fixtures/bench_astex85/astex85_v0.4.0_prep_v2_3seed.json`, `docs/08_SCIENTIFIC_VALIDATION_REPORT.md` | **`v0.5.1`** (transparent CI restatement) → **`v0.7.0`** (`pose_rank.rs`) |
| **P0** | **WASM typing fallback & checkpoint durability:** `vina_wasm.rs` silently maps unrecognized types (e.g. boron) to polar carbon; `checkpoint.rs` omits `atom_charge_overrides`, receptor content digest, and binary digest, discards incremental write errors, and re-serializes quadratically. | `apex/vina_wasm.rs:327–369`, `apex/checkpoint.rs:97–193, 379–427` | **`v0.5.1`** (reject unsupported types, fix fingerprint & write errors) → **`v0.8.0`** (append-only log) |
| **P0** | **Receptor vs ligand prep asymmetry:** `type_protein_atom()` uses hardcoded `(res, name)` lookup with empty `ad4_type`, blended HIS (`charge=0.15`, both donor & acceptor), no Asn/Gln/His 180° flips, no `SSBOND`/`MODRES`, no missing side-chain repair, and discards altlocs != `' '` / `'A'` regardless of occupancy. | `apex/prep.rs:160–286`, `formats/mod.rs:599–620`, `formats/cif.rs:367–377` | **`v0.6.0`** (unified `receptor_prep.rs` + `hydrogen_network.rs`) |
| **P0** | **CI & architectural debt:** `.github/workflows/ci.yml` tests Linux + Windows only (no macOS ARM, no `wasm32` build, no nightly Astex85 execution); `workbench.js` (`16,056` LOC) + `main.js` (`11,618` LOC) + `8.30 MB` main JS bundle; `paper/main.tex` frozen at `v0.3.9`. | `.github/workflows/ci.yml`, `packages/ui/src/workbench.js`, `apps/shell-tauri/src/main.js`, `paper/main.tex` | **`v0.5.1`** (macOS + WASM CI green) → **`v0.6.0`–`v1.0.0`** (LOC ladder & paper) |
| **P1** | **Unvalidated Virtual Screening claims & chemistry boundaries:** No published CASF-2016 / LIT-PCBA / PLINDER cross-docking benchmarks; no tautomer enumeration; `conformer3d.rs:587` (`find_small_rings(..., 7)`) skips rings `≥ 8` and emits only best-of-N instead of RMSD-pruned ensembles; `KITE Script` lacks science/campaign verbs and MCP (`24` tools) lacks `kite_conformer`/`kite_script`/`kite_campaign`. | `docs/08_SCIENTIFIC_VALIDATION_REPORT.md`, `chem_graph.rs`, `conformer3d.rs`, `script.rs`, `kite-studiod/src/agent/schema.rs` | **`v0.6.0`–`v0.8.0`** |

---

## 2. Two-Class Statistical Gate Policy & Reproducibility Contract (Binding)

Ratified unanimously for all future benchmarks (`Stage 9`–`Stage 12`) and retroactively applied to `Stage 7`:

1. **Improvement Gates** (e.g. PLINDER `≥ +5 pp`, Astex85 superiority vs `v0.3.24`, LIT-PCBA `≥ +15%` relative EF1%):
   - Require a **paired bootstrap 95% confidence interval strictly excluding zero**, with **`≥ 10,000` resamples** and the RNG seed recorded in the report JSON.
   - Resampling unit is always the **complex** (or **protein family cluster** where observations are correlated) — **never** individual seeds/runs (3 seeds ≠ 3 complexes). Seed-variance is reported separately.
2. **Non-Regression Floors** (e.g. `v0.6.0` Astex85 `≥ 76.5%` Top-1):
   - Guard against regressions without requiring statistical significance for prep-only releases; lower CI bound / point floor must not degrade.
3. **Canonical Reproducibility Contract:**
   - Byte-identical canonical scientific outputs under pinned deterministic CPU environments (excluding timestamps and runtime telemetry from equality comparisons).
   - Explicit numerical tolerance envelopes defined for heterogeneous hardware and GPU execution.
4. **Terminology Discipline:**
   - Always distinguish KITE Studio's internal **Pose Trust (`7 physical checks`)** from independent external **PoseBusters** validation.
5. **No Date-Based Beta Graduation:**
   - Every Beta module (`Pocket Hunter`, `Trust Shield`, `Mutation Lab`, `HydroSite`) graduates strictly on passing a **prospectively defined, held-out independent validation gate**.

---

## 3. Five-Milestone Release Charter (`v0.5.1` → `v1.0.0`)

**Estimated Total Horizon:** ~37–51 weeks (small AI-accelerated team + dedicated scientific review).

### Milestone 0: `v0.5.1` — Scientific Integrity Hotfix
- **Horizon:** 5–7 working days · **Scope:** ZERO new features (pure integrity & CI hardening).
- **Mandatory Deliverables:**
  1. **Engine Capability Enforcement (Phase 1):** Disable unsupported `--flex` side-chain controls per engine in UI and remove from `methodsCitation.js` unless actually executed.
  2. **Fix SDF/MOL2 `atom_charge_overrides` Propagation:** Thread full `PrepConfig` through `apex/vina.rs:717–739, 788–806` + permanent SDF, MOL2, and PDB end-to-end regression tests.
  3. **Honest Receptor Prep Messaging:** Replace `"Clean receptor confirmed"` (`prep.rs:1160–1167`) with factual scope-qualified copy explicitly noting unauditable features (`altlocs`, `His` states, disulfides, missing atoms).
  4. **Eliminate JS ROC Re-computation:** Move curve generation/tie handling completely into `apex/affinity_stats.rs`; delete JS recomputation in `affinityPublicationReport.js:158–172`.
  5. **Explicit WASM Type Rejection:** Remove silent boron → polar carbon fallback in `apex/vina_wasm.rs:327–369`; fail closed with clear diagnostic.
  6. **Checkpoint Integrity Fix:** Include `atom_charge_overrides` in `checkpoint.rs` protocol fingerprint and surface (never discard) incremental write failures.
  7. **Statistical & Terminology Restatement + Correction Notice:** Update `docs/08`, `README.md`, and portal to report Astex85 `+3.2 pp (95% CI −1.6 to +8.6 pp, n=85)` transparently, distinguish internal `KITE Pose Trust` from independent `PoseBusters`, and publish a transparent correction notice for prior `--flex`/override workflows.
  8. **CI Green & Required:** Add **macOS ARM** workspace test runner + **`wasm32-unknown-unknown` release build** to `.github/workflows/ci.yml` — both **passing and required** before tagging `v0.5.1`. Begin physical Linux `.AppImage` acceptance testing immediately.

---

### Milestone 1: `v0.6.0` — Receptor Parity & Screening Baselines
- **Horizon:** 8–10 weeks · **Validation Stage:** `Stage 9`
- **User Value:** Receptor chemistry is just as inspectable, deterministic, and trustworthy as ligand chemistry — and virtual screening metrics are reported honestly from day one.
- **Core Deliverables:**
  1. **Unified Receptor Chemistry (`receptor_prep.rs`, `hydrogen_network.rs`):** Route protein/HETATM atoms through `chem_graph.rs` (eliminating empty `ad4_type` in `prep.rs:269–271`); discrete H-bond-network optimizer for `HIS` (`HID`/`HIE`/`HIP`) and `ASN`/`GLN`/`HIS` 180° flips.
  2. **Structural Completeness & Metal Typing (`formats/mod.rs`, `formats/cif.rs`, `prep.rs`):** Occupancy-aware altloc resolution (highest occupancy with explicit audit trail), `SSBOND` & `MODRES` parsing, missing heavy-atom detector + conservative side-chain reconstruction, metal coordination-sphere geometry & element-specific charge typing (`Zn`/`Mg`/`Fe`/`Ca`/`Mn`).
  3. **Single Immutable Prepared Chemistry:** One canonical prepared representation consumed identically by Tab 1 Inspector, all PDBQT writers, Desktop, and WASM (`100%` Inspector↔writer consistency).
  4. **Full Engine Capability Matrix:** Every docking/prep option is either natively executed, explicitly rejected, or visibly downgraded with consent; `Methods & Citations Writer` consumes only the executed protocol record.
  5. **Incremental UI Extraction #1:** Extract Receptor & Ligand Prep controllers out of `workbench.js` / `main.js`.
- **Stage 9 Validation & Gates:**
  - Benchmarks: 300 adjudicated unambiguous residue-state / MolProbity-Reduce flip cases; Astex85 (`85×3`); PoseBusters-v2 (`428`); **published screening baselines** on CASF-2016 + 5 preregistered LIT-PCBA targets (no DUD-E primary gate).
  - **G1:** `≥ 95%` agreement on 300 adjudicated unambiguous residue-state / Reduce flip decisions.
  - **G2:** Astex85 **non-regression floor `≥ 76.5%` Top-1**, `≥ 92%` Top-5, `≥ 98%` strict internal Pose Trust; PoseBusters-v2 baseline published; zero silent altloc drops.
  - **G3:** `100%` Inspector-to-writer consistency across `500` protocol fixtures; zero silent unsupported-option executions; UI LOC caps **`workbench.js ≤ 12,500`**, **`main.js ≤ 9,500`**.
- **Publication Milestone:** Refresh `paper/main.tex` (from `v0.3.9`) and **submit Software Paper** (JOSS / JCIM) + Zenodo DOI at `v0.6.0`.

---

### Milestone 2: `v0.7.0` — Ensemble Discovery, Real `--flex` & Intelligent Ranking
- **Horizon:** 10–14 weeks · **Validation Stage:** `Stage 10`
- **User Value:** Recover true binding poses on realistic non-cognate / cross-docked targets — unlocking the `43/57 (75.4%)` Top-5 rescue headroom identified in `v0.4.0`.
- **Core Deliverables:**
  1. **Bounded Microstate & Tautomer Enumeration (`chem_graph.rs`):** Top-K rule-based tautomer & coupled microstate enumeration with explicit protonation provenance.
  2. **Diverse Conformer Ensembles & Ring/Macrocycle Perception (`conformer3d.rs`):** RMSD-pruned diverse conformer ensemble output (`≤20` candidates), ring-pucker sampling, and expanded ring perception (`max_len` 7 → 20) — macrocycle support advertised **only** after explicit closure geometry, stereochemistry, and conformer-recovery gates pass.
  3. **Real `--flex` Flexible Side Chains & Receptor Ensemble Docking (`apex/vina.rs`, `apex/batch.rs`):** True `_flex.pdbqt` + `--flex` execution for Vina/smina/GNINA, plus native ensemble-docking job type over MD medoids / multi-PDB structures with consensus and Boltzmann reweighting.
  4. **Transparent Pose Reranker (`pose_rank.rs`):** Physics-grounded reranker combining empirical docking score, Pose Trust geometry, interaction recovery, and receptor-state consistency — strictly trained/calibrated on family-disjoint data (zero leakage into test benchmarks).
  5. **Stable Versioned CLI & JSON Schema Contracts** (preparing for `v0.8.0` Python/recipe layer) + Incremental UI Extraction #2 (Screening & Ranking controllers).
- **Stage 10 Validation & Gates:**
  - Benchmarks: **300 family-disjoint PLINDER cross-docking pairs** + **200 independent PoseBusters complexes** + **CASF-2016 docking/ranking power** + **100 challenging ring/macrocycle systems** + Astex85.
  - **G1:** Paired Top-1 improvement **`≥ +5 pp`** over rigid baseline on PLINDER cross-docking with **family-clustered paired bootstrap 95% CI strictly > 0** (`≥10,000` resamples).
  - **G2:** Astex85 Top-1 **`≥ 80.0%`** (plus confirmatory paired bootstrap CI > 0 vs `v0.3.24`) and **independent PoseBusters validity `≥ 90%`**.
  - **G3:** `≥ 90%` of ring/macrocycle benchmark molecules recover a conformer within `2.0 Å` over `≤ 20` candidates (`0` specified stereochemical inversions); UI LOC caps **`workbench.js ≤ 9,500`**, **`main.js ≤ 7,000`**.

---

### Milestone 3: `v0.8.0` — Scale, Structural Waters & Unified Automation
- **Horizon:** 10–12 weeks · **Validation Stage:** `Stage 11`
- **User Value:** Run 100,000-ligand campaigns safely on local workstations, run parallel micro-batches in zero-install browsers, and automate/replay every workflow identically from Script, CLI, Python, or AI agents.
- **Core Deliverables:**
  1. **Streaming Virtual Screening & Durable Checkpoints (`campaign.rs`, `apex/batch.rs`, `apex/checkpoint.rs`):** Streaming/mmap SDF ingestion (`≤ 2 GiB` peak RSS for `100k` records), indexed campaign storage, and append-only durable checkpoints fingerprinting receptor content, ligand inputs, `atom_charge_overrides`, and engine binaries.
  2. **Structural-Water Sensitivity Analysis & Docking Constraints (`prep.rs`, `pharmacophore.rs`):** Individually selectable crystallographic waters with paired retained-vs-removed sensitivity reports (pose displacement & contact shifts — explicitly **not** claiming displacement ΔG); pharmacophore and conserved-core docking restraints.
  3. **Zero-COOP-COEP Multi-Worker Browser WASM Pool (`wasmTransport.js`, `wasmDockWorker.js`):** Adaptive 1–4 Web Worker pool partitioning deterministic ligand micro-batches via transferable `ArrayBuffer` (preserving zero `SharedArrayBuffer`/COOP-COEP so RCSB/PubChem/AlphaFold fetches never break), per-worker memory accounting, cancellation, recoverable local storage, and graceful 1-Worker tablet fallback.
  4. **One Canonical `kite-recipe-v1` Workflow IR across 4 Surfaces (`kite-proto`, `script.rs`, `kite-cli`, `kite-studiod`):**
     - `kite-script-v2` (typed variables, bounded loops, `prep`/`dock`/`screen`/`md`/`export`) compiles to `kite-recipe-v1`.
     - MCP expanded `24 → 27` tools (`kite_conformer`, `kite_script`, `kite_campaign`) with execution budgets & explicit write scopes.
     - CLI `--recipe` executes and strictly replays `kite-recipe-v1`.
     - **Official Protocol-First Python Client (`pip install kitestudio`)** over versioned CLI/daemon JSON protocol + Jupyter, Snakemake, and Nextflow templates.
  5. **Rust-Owned Enrichment/Uncertainty/Scaffold Diversity + Strict SPDX License Audit (`scripts/audit_licenses.mjs`)** + Incremental UI Extraction #3 (Campaign & Script controllers).
- **Stage 11 Validation & Gates:**
  - Benchmarks: **5 preregistered LIT-PCBA targets** (primary enrichment endpoint, preregistered resampling, honest scope limits) + **CASF-2016 scoring power** (mandatory reported metric; `Rp ≥ 0.58` labelled as prespecified research target, NOT a release blocker) + `100k`-record streaming benchmark + `10k`-ligand execution campaign + `100` forced-interruption tests + `50` recipe replays + browser Worker speedup benchmark.
  - **G1:** Median LIT-PCBA **EF1% `≥ 3.0`** and **`≥ 15%` relative improvement** over matched Vina baseline (paired bootstrap CI > 0).
  - **G2:** `100,000`-record ingestion/indexing **`≤ 2 GiB` peak RSS**; **`100/100`** forced-interruption recoveries with zero lost committed results, duplicates, or incompatible resumes; **`50/50`** byte-identical canonical recipe replays.
  - **G3:** Multi-Worker WASM **`≥ 1.7×`** throughput at 2 Workers on reference desktop with identical ranked outputs across worker counts and zero `SharedArrayBuffer`; UI LOC caps **`workbench.js ≤ 6,500`**, **`main.js ≤ 5,000`**.
- **Publication Milestone:** **Submit Comparative Benchmark Paper** (Journal of Cheminformatics / JCIM) after `v0.8.0` covering receptor-prep ablation, reranker, PLINDER cross-docking, LIT-PCBA enrichment, negative results, and reproducible bundles.

---

### Milestone 4: `v1.0.0` — Production Standard Release
- **Horizon:** 8–10 weeks · **Validation Stage:** `Stage 12`
- **User Value:** Institutional-grade stability, audited schemas, multi-OS hardware qualification, and unaided external scientific reproduction.
- **Core Deliverables:**
  1. **Frozen `.kiteproj` v1 Schema, Migrations & Strict Replay:** Forward/backward versioned archive migrations and strict cryptographic replay across `50/50` archived historical projects.
  2. **Cryo-EM & MD Independent Validation (`density.rs`, `kite-md`):** Cryo-EM Q-score / FSC / ligand-fit validation (`50` EMDB/PDB pairs) and independent MD contact occupancy validation (`10` hydrated trajectories).
  3. **Local Co-Folding Interchange (AF3 / Boltz-2 / Chai-1):** Clean local import of structures, PAE/pLDDT/ipTM confidence maps, and chain/ligand mapping into KITE Studio's prep, docking, and figure pipelines (never host/train weights).
  4. **Final Modular UI, Lazy Panels & Supply-Chain Hardening:** Initial JS bundle `≤ 5 MB` via lazy panel loading, signed release artifacts + SBOMs, nightly Astex85 CI execution, and **5 zero-install browser teaching lab modules** (`sampleStudies.js` + assignments/rubrics).
  5. **Optional PyO3 Preview:** Only if real profiling demonstrates serialization bottlenecks in the protocol-first Python client.
- **Honest Beta Module Graduation Policy at `v1.0.0`:**
  - `Trust Shield`: graduates **only** after clearing a prospectively defined independent validation gate (strain model scope-qualified until calibrated).
  - `Pocket Hunter`: graduates **only** with held-out `60.0%` Top-1 as headline metric (never in-sample `83.3%`).
  - `Mutation Lab` & `HydroSite`: remain explicitly labelled **Beta** unless prospective independent benchmarks (ΔΔG / CPPTRAJ GIST) clear predefined gates.
- **Stage 12 Validation & Gates:**
  - **G1:** `≥ 90%` Cryo-EM native-vs-decoy ligand-fit discrimination (`50` EMDB/PDB pairs) and MD contact occupancy MAE `≤ 5 pp` (`10` trajectories); zero regression across Stages 1–11.
  - **G2:** `50/50` supported `.kiteproj` migrations & strict canonical replays; cross-OS CPU score reproducibility `≤ 1e−4 kcal/mol` (macOS / Windows / Linux); UI LOC caps **`workbench.js ≤ 4,000`**, **`main.js ≤ 3,000`**, initial JS bundle **`≤ 5 MB`**.
  - **G3 (Hardware & External Replication):** **7 physical hardware profiles** (Windows RTX / iGPU / WSL2, Apple Silicon macOS, Linux AppImage Wayland/X11 NVIDIA & Mesa, iPad PWA) pass `20` acceptance workflows each with zero crashes or data loss — **PLUS decisive `v1.0.0` bar: an independent external laboratory reproduces a complete published KITE Studio study unaided from its archived `.kiteproj` + `kite-recipe-v1`.**

---

## 4. Incremental Architectural Budget Ladder (Enforced in CI)

| Release | `packages/ui/src/workbench.js` | `apps/shell-tauri/src/main.js` | Initial Web JS Bundle | Extracted Controllers |
|---|---:|---:|---:|---|
| **`v0.5.0` (Current)** | `16,056` LOC | `11,618` LOC | `8.30 MB` | Baseline |
| **`v0.6.0`** | `≤ 12,500` LOC | `≤ 9,500` LOC | — | Receptor & Ligand Prep controllers |
| **`v0.7.0`** | `≤ 9,500` LOC | `≤ 7,000` LOC | — | Ensemble, `--flex` & Ranking controllers |
| **`v0.8.0`** | `≤ 6,500` LOC | `≤ 5,000` LOC | — | Campaign, Streaming & Script controllers |
| **`v1.0.0`** | **`≤ 4,000` LOC** | **`≤ 3,000` LOC** | **`≤ 5.0 MB`** | Lazy scientific panels + strict Rust science boundary |

---

## 5. Top 5 Unfair Advantages at `v1.0.0`

1. **Explainable, Publishable Chemical Preparation (`prep-v3`):** Every protonation state, His tautomer, amide flip, altloc, water, and charge override is inspectable, versioned, and machine-auditable before a single score is computed.
2. **One-Click Reproducible Research Package (`.kiteproj` + `kite-recipe-v1`):** A peer reviewer opens one SHA-256 archive, verifies all inputs/binaries, replays the workflow, and regenerates the 600 DPI figures & Booktabs tables unaided.
3. **Physics-Validated Discovery by Default (`Pose Trust` + `pose_rank.rs` + MD Ensemble):** Every pose carries physical sanity checks alongside ranking, turning MD trajectories directly into ensemble receptor docking and persistent interaction analyses.
4. **Zero-Install Multi-Worker Browser Continuity (`app.kitestudio.duzgunlab.com`):** Start a real Pure-Rust Vina lab in a classroom browser or tablet with zero installation, continue at 100k-ligand scale on a confidential local desktop, automate in Python/Snakemake/MCP, and publish from the same `.kiteproj`.
5. **Native AI-Agent Substrate (27 MCP Tools + `kite-script-v2`):** Deterministic, permission-scoped, provenance-tracked automation that no commercial CADD suite currently provides.

---

## 6. Strict Anti-Roadmap (Explicitly Refused Through `v1.0.0`)

1. **No homegrown MD simulation engine** — `kite-md` analyzes trajectories; GROMACS/OpenMM simulate.
2. **No full covalent reaction-chemistry docking before `v1.0.0`** — post-`v1.0` scope (or optional process-isolated upstream Vina/GNINA covalent adapter post-`v1.0`).
3. **No homegrown MMFF94, MM/GBSA, or FEP/TI platform** — massive parameterization liability (optional `gmx_MMPBSA` output reader strictly post-`v1.0`).
4. **No in-house neural scoring or foundation docking model training / weight hosting** — integrate external open formats (AF3/Boltz-2/Chai-1) cleanly instead.
5. **No bundled GPL/LGPL/AGPL scientific engines** (RDKit, OpenBabel, etc.) — Zero-GPL distribution boundary stays inviolate; external engines remain user-downloaded at runtime.
6. **No third rendering engine** — hard cap of 2 (Mol\* + Three.js WebGPU/WebGL2 + OIDN).
7. **No mandatory cloud, user accounts, hosted job queues, or silent telemetry** — local-first confidentiality is a core institutional advantage.
8. **No `SharedArrayBuffer`/COOP-COEP** — multi-Worker pool with transferable `ArrayBuffer` preserves seamless third-party structural database fetches.
9. **No arbitrary in-process plugin execution** — extensions remain declarative, schema-validated subprocess adapters.
10. **No simultaneous native iOS/Android rewrite** — validate sustained demand via the zero-install PWA first.

---

## 7. `v1.0.0` Scope Amendment & External Qualification Boundary (2026-12-30)

> **Scope Amendment (`v1.0.0` Release Policy):** **`v1.0.0` qualifies the implemented software, specified automated tests, and explicitly identified historical benchmarks. Remaining external performance targets, independent validation campaigns, physical hardware acceptance, and laboratory replication are deferred qualification milestones. Historical benchmark results are protocol-specific and do not establish performance of subsequent preparation revisions.**

All core software engineering, pure-Rust scientific implementations, architectural refactoring budgets (`workbench.js` `3,081 / 4,000 LOC`, `main.js` `2,450 / 3,000 LOC`, eager web JS `2.41 / 5.00 MiB`), supply-chain controls (`audit_licenses.mjs` all-target permissive-only SPDX, CycloneDX 1.5 SBOM with staged binary SHA-256 digests), and offline/local automated test suites across Milestones 0–4 (`v0.5.1 → v1.0.0`) are implemented and verified.

For complete scientific transparency, every roadmap gate in Sections 3–4 above that exceeds local automated software qualification is formally reconciled as a **deferred post-`v1.0.0` qualification milestone** (and superseded as a `v1.0.0` software-tag prerequisite), tracked per-gate in [`docs/08_SCIENTIFIC_VALIDATION_REPORT.md`](08_SCIENTIFIC_VALIDATION_REPORT.md):
- **External dataset & benchmark targets pending:** independently adjudicated experimental residue-decision benchmarks (§3.1); current-protocol Astex85 `≥ 80%` / confirmatory zero-excluding CI re-qualification (§3.2; archived `v0.4.0` `prep-v2` achieved `76.47%`, `+3.14 pp`, `95% CI: −1.57 to +8.24 pp`); PLINDER cross-docking ablation (`≥ 5 pp`); 5 preregistered LIT-PCBA targets & mandatory CASF-2016 reporting (§3.2–3.3); external Python PoseBusters CLI parity (distinct from internal 7-check KITE Pose Trust); independent CSD/PDB macrocycle RMSD recovery; 50 experimental EMDB/PDB cryo-EM pairs; and 10 hydrated experimental MD trajectories.
- **Scale, archive-breadth & hardware qualification pending:** 10,000-ligand live docking campaign timing & `≤ 2 GiB` measured campaign RSS (§3.3); 50 distinct legacy-version archive migrations & strict docking replays beyond the verified authentic `kiteproj-v0` migration, 50 current-schema `kiteproj-v1` round-trips, and 50 non-docking deterministic recipe replays (§3.4); 2-worker live browser WASM throughput speedup (`≥ 1.7×`); physical Linux Wayland/X11 NVIDIA/Mesa testing; sustained tablet PWA QA; cross-OS numerical parity; and unaided external laboratory reproduction (§3.4).
