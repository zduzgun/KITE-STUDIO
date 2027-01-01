# KITE Studio `v1.0.0-beta.4` — Preregistered External Scientific Validation Protocol (Phase V4)

- **Protocol Version:** `v4.0-preregistered`
- **Lock Date:** `2027-01-01` *(locked prior to any Phase V4 data collection)*
- **Frozen Software Under Test:** KITE Studio **`v1.0.0-beta.4`** (`git tag v1.0.0-beta.4`, commit `45b2a31`) — **zero modifications** to `crates/`, `packages/`, or `apps/` are permitted during Phase V4 execution.
- **Host & Independent Reference Environment:** Apple Silicon `arm64`, `18` logical CPUs, macOS · Bundled AutoDock Vina `v1.2.7` (`Apache-2.0`) · Isolated Python `3.11.18` audit environment (`RDKit 2026.09.3`, `PoseBusters 0.7.1`, `NumPy 2.4.6`, `SciPy 1.17.1`).
- **Licensing & Data Hygiene:** Zero licensed PDBbind/CASF-2016 coordinate files may be copied into the repository. CASF-2016 structures are read strictly in-place from external local storage; only derived per-complex metrics, aggregate statistics, and protocol checksums are archived in `fixtures/validation_phase_v4/` and `paper/data/phase_v4/`.

---

## Motivation & Gap Coverage

Phases V1–V3 ([`docs/14`](14_PHASE_V1_VALIDATION_REPORT.md), [`docs/16`](16_PHASE_V2_VALIDATION_REPORT.md), [`docs/18`](18_PHASE_V3_VALIDATION_REPORT.md)) validated C++ AutoDock Vina orchestration on Astex85 (`v1.0.0-beta.2`), CASF-2016 (`v1.0.0-beta.2`), Cryo-EM (`N = 30`), LIT-PCBA (`5` targets / `25,131` compounds), macrocycle 3D conformers (`N = 30`), holo cross-docking (`N = 40`), receptor PDBQT parity (`Meeko 0.9.0`, `25` receptors), protein/ligand titration (`PROPKA 3.5.1` + `pKa50`), explicit-H MD H-bonds (`MDTraj 1.11.1`), and explicit-solvent `HydroSite md_gist` (`OpenMM 8.6.1`).

Phase V4 closes **four specific, previously untested scientific questions** on the frozen **`v1.0.0-beta.4`** release:

1. **Study V4.1A — Pure-Rust Browser-Capable Vina (`vina_wasm.rs`) vs Upstream C++ AutoDock Vina `v1.2.7` Full Redocking on Astex85 (`N = 85`):** Phase V1 proved single-point scoring parity (`r = 0.99758`) and browser multi-worker speedup (`3.044×`), but full de novo pose-search accuracy and `PoseBusters 0.7.1` physical validity of KITE Studio's clean-room pure-Rust Vina/Vinardo search engine (`run_wasm_vina_docking`) have never been benchmarked head-to-head against upstream C++ Vina `v1.2.7` across Astex85.
2. **Study V4.1B — Paired Structural-Water Sensitivity Ablation (`water_sensitivity::run_water_sensitivity_analysis`, `N = 20`):** Quantifies whether retaining crystallographic bridging waters (`WaterRetention::RetainBridging`) vs stripping waters (`WaterRetention::StripBulk`) under identical box/ligand/seed improves or shifts docking accuracy and affinity on objectively selected hydrated Astex85 pockets.
3. **Study V4.1C — Leak-Free 3D Pharmacophore & Conserved-Core RMSD Constraint Rescoring (`pharmacophore_constraints.rs`, `N = 40` Congeneric Cross-Docking Pairs):** Tests whether `evaluate_pose_constraints` (3D interaction pharmacophore spheres extracted solely from a distinct reference template complex `R_ref`, and/or conserved MCS scaffold `CoreRestraintSpec` mapped to `L_ref`) improves Top-1 pose recovery over unconstrained Vina ranking on real CASF-2016 congeneric medicinal-chemistry series.
4. **Study V4.1D — Frozen `v1.0.0-beta.4` Post-V1/V2 Regression & Coverage Verification:** Confirms end-to-end on frozen `v1.0.0-beta.4` that (a) `1U4D` (`DBQ`) passes `PoseBusters 0.7.1` inside full Astex85 redocking and (b) CASF-2016 `3dx2` and `3g2z` are unblocked in pure-Rust `score_input_pose_only` (`284 / 285` coverage, with only genuine imine `3bv9` retained under `StereoDefiningHLoss`).

---

## Preregistered Study Designs, Denominators & Statistical Plan

### Study V4.1A — Pure-Rust `vina_wasm.rs` vs C++ AutoDock Vina `v1.2.7` (`N = 85` Astex Diverse Set)

- **Denominator:** All `85` complexes in [`fixtures/bench_astex85/manifest.json`](../fixtures/bench_astex85/manifest.json). Failed or fail-closed complexes (e.g., `1YV3` Vanadium) remain strictly in the `85`-complex denominator as misses; both `/85` (all-attempts) and `/completed` rates are reported.
- **Identical Input Protocol:** `v1.0.0-beta.4` unified `prep-v2-chemgraph` + `receptor-prep-v3-hnet`, `ProtonationMode::PhysiologicalPh74`, `WaterRetention::StripBulk`, `MetalRetention::RetainAndCoordinate`, `auto_grid_box` (`padding = 4.0 Å`), `exhaustiveness = 8`, `num_modes = 9`, `seed = 42`.
- **Three Arms:**
  1. **Arm 1 (`C++ Vina v1.2.7`):** `StudioCore::run_docking_job` (`Vina`, `VinaEmpirical`).
  2. **Arm 2 (`Pure-Rust WASM Vina`):** `vina_wasm::run_wasm_vina_docking` (`VinaEmpirical`).
  3. **Arm 3 (`Pure-Rust WASM Vinardo`):** `vina_wasm::run_wasm_vina_docking` (`Vinardo`).
- **WASM-Target Fidelity Check (`N = 5`):** Execute `5` Astex85 complexes (`1HSG`, `1HVR`, `1OQ5`, `1U4D`, `1XM6`) directly inside compiled `services/web-app/public/wasm/kite_wasm.wasm` (Node WebAssembly runtime) and compare Top-1 affinity & RMSD against native-compiled `vina_wasm.rs` (expected `max |Δaffinity| ≤ 1e-3 kcal/mol`, `max |ΔRMSD| ≤ 1e-3 Å`).
- **External Audits & Statistics:**
  - Heavy-atom symmetry RMSD (`≤ 2.0 Å` Top-1, Top-3, Top-5; median Top-1 RMSD).
  - Official **`PoseBusters 0.7.1`** (`config="redock"`, 28 checks) on all completed Top-1 poses of Arm 1 (`C++ Vina`) and Arm 2 (`Pure-Rust WASM Vina`).
  - Paired `10,000`-resample complex-level bootstrap `95%` CIs for `ΔTop-1`, `ΔTop-5`, `ΔMedian RMSD`, and `ΔPB-Valid` (Arm 2 vs Arm 1; Arm 3 vs Arm 2), plus mean/median wall-clock runtime per complex.
- **Pre-Specified Qualification & Honesty Gates:**
  - Physical `PoseBusters 0.7.1` validity **`≥ 90.0%`** on both `C++ Vina` and `Pure-Rust WASM Vina`.
  - Report exact `ΔTop-1(WASM − C++)` with `95%` CI transparently; if a search-convergence gap exists relative to C++ Vina `v1.2.7`, disclose exact magnitude and per-complex breakdown honestly without retuning `vina_wasm.rs`.

### Study V4.1B — Paired Structural-Water Sensitivity Ablation (`N = 20` Hydrated Astex85 Complexes)

- **Objective Pre-Registered Selection Rule (Zero Cherry-Picking):**
  - Run `prepare_receptor_snapshot(..., WaterRetention::RetainBridging)` on all `85` Astex85 complexes.
  - Exclude any fail-closed receptor/ligand complexes (`1YV3`).
  - Sort all qualifying complexes with `bridging_waters_retained ≥ 1` by **`bridging_waters_retained` descending, tie-broken lexicographically by ascending PDB ID**, and select the **top `20`** complexes prior to running any docking.
- **Paired Execution:** Run `water_sensitivity::run_water_sensitivity_analysis` (`Vina v1.2.7`, `VinaEmpirical`, `exhaustiveness = 8`, `num_modes = 9`, `seed = 42`, `explicit_water_ids = []` automatic `RetainBridging`), verifying `stripped_waters == 0` and `retained_waters == bridging_waters_retained` on every complex.
- **Metrics & Statistics:**
  - Crystal Top-1 `≤ 2.0 Å`, Top-5 `≤ 2.0 Å`, Median Top-1 RMSD, Mean Top-1 Affinity (`kcal/mol`), and `PoseBusters 0.7.1` physical validity for **Stripped** vs **Retained Bridging Waters** arms.
  - `water_sensitive_pose_shift` rate (`pose_shift_rmsd ≥ 1.5 Å || |Δaffinity| ≥ 0.8 kcal/mol`), win/tie/loss table (`±0.5 Å` & `2.0 Å` threshold flips), and `10,000`-resample paired bootstrap `95%` CI on `ΔTop-1` and `ΔRMSD`.
  - Explicitly retains `WATER_SENSITIVITY_DISCLAIMER` (comparative pose/contact sensitivity only; NOT hydration `ΔG`).

### Study V4.1C — Leak-Free 3D Pharmacophore & Conserved-Core RMSD Rescoring (`N = 49` Congeneric Cross-Docking Pairs Across `23` Protein Families)

- **Objective Pre-Registered Selection Rule (Zero Cherry-Picking, Strict Zero-Leakage; Pre-Execution Exhaustive Pair Qualification):**
  - Scan all `57` CASF-2016 `5`-complex protein clusters in ascending cluster-ID order (`1..57`).
  - Within each cluster, designate the **highest experimental affinity (`max pKd`, tie-broken by PDB ID)** complex as the **reference template `(R_ref, L_ref)`** and evaluate every remaining member `L_i` independently (because requiring all `4` cluster members simultaneously to share `MCS ≥ 10` qualified only `3` clusters due to scaffold hops within CASF-2016).
  - Superpose each test complex onto `R_ref` via backbone Cα Kabsch alignment purely to obtain ground-truth reference ligand coordinates `L_i_truth` in the `R_ref` coordinate frame; randomize/de-bias each test ligand's input pose (`query_i.sdf`: centered at origin + deterministic random 3D rotation) before docking into `R_ref`.
  - A pair `(R_ref, L_i)` qualifies if: (1) `(R_i, R_ref)` aligns with backbone Cα RMSD `≤ 1.5 Å` (≥ 50 matched Cα), (2) `(L_ref, L_i)` shares an RDKit Maximum Common Substructure (`MCS`, `ringMatchesRingOnly=True, completeRingsOnly=True`) of **`≥ 10` heavy atoms** covering **`≥ 50%`** of the smaller ligand's heavy atoms, and (3) both ligands contain standard organic AD4 elements (`C,N,O,S,P,F,Cl,Br,I`) and are not fail-closed (`3bv9`).
  - Retain **100% of all qualifying pairs exhaustively**: **`N = 49` unbiased congeneric cross-docking pairs across `23` distinct protein target clusters** (no arbitrary cap or subsampling).
- **Three Paired Ranking Arms (Over Identical `20`-Mode Vina `v1.2.7` Pose Ensembles, `exhaustiveness = 8`, `seed = 42`):**
  1. **Arm 1 — Unconstrained Vina Baseline:** Rank `20` docked modes strictly by raw `affinity_kcal`.
  2. **Arm 2 — 3D Pharmacophore Sphere Rescoring (`pharmacophore_constraints.rs`):** Extract 3D interaction pharmacophore features strictly from `(R_ref, L_ref)` via `StudioCore::extract_pharmacophore` (zero information from `L_i`!), convert top up to `6` features (prioritizing polar/aromatic directional features ahead of hydrophobic) into `PharmacophoreFeatureSphere` (`radius = 2.0 Å`, `penalty_kcal = 2.5`), evaluate all `20` modes with `evaluate_pose_constraints`, and rank by `affinity_kcal + total_penalty_kcal`.
  3. **Arm 3 — Conserved-Core MCS RMSD Restraint (`CoreRestraintSpec`):** Map `L_i`'s RDKit MCS heavy-atom indices to `L_ref`'s crystal world coordinates (zero target-ligand coordinates leaked!), evaluate all `20` modes with `CoreRestraintSpec` (`max_rmsd_angstrom = 1.5`, `penalty_per_angstrom_kcal = 2.0`), and rank by `affinity_kcal + total_penalty_kcal`.
- **Metrics & Statistics:** Top-1 `≤ 2.0 Å`, Median Top-1 RMSD, Oracle Best-of-20 ceiling, `PoseBusters 0.7.1` physical validity of Top-1 poses across all 3 arms, and **`23`-cluster `10,000`-resample paired bootstrap `95%` CIs** for `ΔTop-1` and `ΔMed RMSD` (Arm 2 vs Arm 1; Arm 3 vs Arm 1).

### Study V4.1D — Frozen `v1.0.0-beta.4` Post-V1/V2 Fix Verification (`1U4D` + `285`-Complex CASF-2016 Pure-Rust Scoring)

- **1U4D Check:** Verify from Study V4.1A Arm 1 (`C++ Vina v1.2.7` on `v1.0.0-beta.4`) that `1U4D` (`DBQ`) now passes all `28/28` `PoseBusters 0.7.1` checks (`double_bond_flatness` & `double_bond_stereochemistry` resolved) and report updated Astex85 docking-artifact-free rate.
- **CASF-2016 (`N = 285`) Pure-Rust Scoring Parity on `v1.0.0-beta.4`:** Run `vina_wasm::score_input_pose_only` (`VinaEmpirical` and `Vinardo`) across all `285` CASF-2016 crystal complexes, verifying that `3dx2` and `3g2z` are unblocked (`284 / 285` scored; only genuine oxime/imine `3bv9` blocked by `StereoDefiningHLoss`), and report Scoring Power (`r`, `SD`, `57`-cluster `95%` CI), Ranking Power (`mean ρ`, `τ`), and direct parity (`r`, `MAE`) vs C++ AutoDock Vina `v1.2.7 --score_only`.

---

## Archival Outputs

- Machine-readable results: `fixtures/validation_phase_v4/study_v4_1{a,b,c,d}_*.json` (public metrics only, zero licensed coordinates)
- Full validation report: `docs/20_PHASE_V4_VALIDATION_REPORT.md` (+ summary row in `docs/08_SCIENTIFIC_VALIDATION_REPORT.md`)
- Publication archive (without modifying `paper/main.tex`): `paper/data/phase_v4/` + vector SVG figures in `paper/figures/`
