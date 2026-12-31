# KITE Studio `v1.0.0-beta.2` — Preregistered External Scientific Validation Protocol (Phase V1)

- **Protocol Freeze Date:** 2026-12-31 (authored & locked prior to executing Phase V1 runs)
- **Frozen Software Under Test:** KITE Studio **`v1.0.0-beta.2`** (`git tag v1.0.0-beta.2`, commit `f25bee0`, Zero-GPL pure-Rust core `crates/kite-studio-core` + `crates/kite-md` + `crates/kite-wasm`, unaltered production code)
- **Host Hardware:** Apple Silicon `arm64`, `18` logical CPUs, `36 GiB` RAM, macOS
- **External Reference Tooling (Isolated Python 3.11.18 `uv` env):**
  - `RDKit 2026.09.3`
  - `PoseBusters 0.7.1` (Buttenschoen *et al.*, *Chem. Sci.* 2024 — official external `redock` suite)
  - `NumPy 2.4.6` / `SciPy 1.17.1` / `mrcfile 1.5.4` / `gemmi 0.7.5`
  - Bundled AutoDock Vina `v1.2.7` (`Apache-2.0`, SHA-256 verified)

---

## Governance & Anti-Cherry-Picking Rules

1. **Zero Silent Exclusions:** Every benchmark complex in every preregistered suite is strictly retained in the aggregate denominator (`N = 85` for Astex85; `N = 285` for CASF-2016; `N = 30` for EMDB/PDB Cryo-EM). Fail-closed rejections (e.g., unsupported element `V` in Astex85 `1YV3`) and completed-only denominators are reported side by side.
2. **Unaltered Engine Under Test:** Zero modifications to `crates/kite-studio-core/src/`, `crates/kite-md/src/`, or `crates/kite-wasm/src/` during Phase V1 execution.
3. **Licensed Dataset Separation:** Public aggregate/per-complex JSON metrics and SHA-256 digests are archived in the repository (`docs/` & `fixtures/`); third-party licensed coordinate files (e.g., PDBbind CASF-2016 inputs) are read read-only from external local storage and NEVER copied into this Apache-2.0 repository.
4. **Statistical Rigor:** All paired deltas and confidence intervals use deterministic `10,000`-resample bootstrap (`SplitMix64`, fixed seed `20261231`) clustered at the complex (Astex85) or 5-ligand target-cluster level (`57` clusters for CASF-2016).

---

## Study V1.1 — Astex85 3-Seed Redocking (`v1.0.0-beta.2`) + Official External `PoseBusters 0.7.1` CLI

- **Dataset:** All `85` canonical Astex Diverse Set crystal complexes (`fixtures/bench_astex85/manifest.json`, Hartshorn *et al.*, *J. Med. Chem.* 2007).
- **Docking Protocol:** AutoDock Vina `v1.2.7` via KITE Studio `v1.0.0-beta.2` (`prep-v2-chemgraph` ligand + `receptor-prep-v3-hnet` receptor chemistry), `ProtonationMode::PhysiologicalPh74`, `padding = 4.0 Å`, `exhaustiveness = 8`, `num_modes = 9`, `seeds = [42, 43, 44]` (`255` total runs).
- **Primary Endpoints:**
  1. Multi-seed `Top-1 RMSD ≤ 2.0 Å` (`mean ± SD` across 3 seeds, full `N = 85` denominator) and `Top-5 RMSD ≤ 2.0 Å`.
  2. Paired complex-level ablation vs archived `v0.3.24` (`prep-v1`) and `v0.4.0` (`prep-v2`) via `kite-cli bench --compare` (`10,000`-resample 95% bootstrap CI).
  3. **Official External `PoseBusters 0.7.1` (`config="redock"`)** run on every exported Top-1 docked pose (`255` runs) paired with crystal ligand reference and receptor PDB:
     - Full `PB-Valid` rate (all `PoseBusters` checks passing) & `PB-Valid & RMSD ≤ 2.0 Å` (both `/255` all-attempts and `/completed` denominators).
     - Per-check failure breakdown across all 18+ PoseBusters criteria.
     - Direct confusion matrix comparing KITE's internal 7-check `PoseTrust` vs official external `PoseBusters 0.7.1`.

---

## Study V1.2 — CASF-2016 Core Set (`N = 285`, `57` Target Clusters) — Scoring, Ranking, Docking & Physics Reranking

- **Dataset:** Complete official CASF-2016 Core Set (`285` crystal protein–ligand complexes organized into `57` protein target clusters of `5` congeneric ligands each, Su *et al.*, *J. Chem. Inf. Model.* 2019), read read-only from external local CASF-2016 archive.
- **Sub-Benchmarks:**
  1. **Scoring Power (Crystal Pose):** Score all `285` crystal complexes with KITE Studio `v1.0.0-beta.2` (`AutoDock Vina v1.2.7 --score_only` via KITE prepared receptor/ligand AND pure-Rust `vina_empirical` scorer). Report Pearson `r`, Spearman `ρ`, Kendall `τ`, linear-fit RMSE & SD against experimental `pKd/pKi` (with `57`-cluster `10,000`-resample bootstrap 95% CI).
  2. **Ranking Power (`57` Target Clusters):** Per-cluster Spearman `ρ` and Kendall `τ` across the `57` 5-ligand clusters (mean, median, and `95%` cluster bootstrap CI).
  3. **Docking Power (`N = 285`, `seed = 42`, `exhaustiveness = 8`, `num_modes = 9`, `padding = 4.0 Å`):**
     - Standard Vina ranking: `Top-1 / Top-3 / Top-5 RMSD ≤ 2.0 Å` (symmetry-corrected), median Top-1 RMSD.
     - **`pose_rank.rs` Physics Reranker Ablation:** Compare Vina Top-1 vs KITE `pose_rank.rs` composite physics Top-1 on the exact same pose pool (`ΔTop-1`, `57`-cluster paired bootstrap 95% CI).
     - **Official External `PoseBusters 0.7.1` (`config="redock"`)** on all `285` Top-1 docked poses (`PB-Valid`, `PB-Valid & RMSD ≤ 2.0 Å`, and per-check breakdown).

---

## Study V1.3 — Experimental EMDB / PDB Cryo-EM Q-Score & 3D Fourier Half-Map FSC (`N = 30`)

- **Dataset:** `30` public single-particle Cryo-EM structures objectively sampled from EBI EMDB Search API across 3 resolution strata (`10` High `1.8–2.5 Å`, `10` Mid `2.5–3.3 Å`, `10` Low `3.3–4.5 Å`), selecting the smallest voxel grids (`≤ 256³`) having both a fitted RCSB PDB model and deposited `half_map_1` + `half_map_2` (zero cherry-picking by score).
- **Primary Endpoints:**
  1. **Real-Space Q-Score (`cryoem::compute_cryoem_qscore`, `σ = 0.6 Å`):**
     - Monotonic correlation (`Spearman ρ`, `Pearson r`, `p`-value) between per-structure mean/median KITE Q-score and EMDB author-reported resolution across `N = 30` experimental structures (Pintilie *et al.*, *Nature Methods* 2020 benchmark expectation: strong negative correlation).
     - **Decoy Discrimination:** `30/30` (100% target) drop when coordinates are rigidly shifted by `3.0 Å`.
     - **Independent Python Reference Parity:** Compare KITE's Rust Voronoi-excluded Pintilie Q-score on a stratified subset against an independent Python/NumPy implementation (`MAE`, `r`).
  2. **3D Reciprocal-Space Half-Map FSC (`cryoem::compute_half_map_fsc`):**
     - Exact numerical parity of KITE's Rust separable Cooley-Tukey/Bluestein 3D FFT FSC curve (`max |ΔFSC|`, `Δres_0.143`) against independent `numpy.fft.fftn` on real experimental EMDB half-maps (cropped 96³–128³ central molecular box for fast exact full-3D parity + full-box check where `≤ 180³`).
     - Correlation of computed half-map `FSC=0.143` resolution against EMDB reported resolution across the `30`-structure panel.

---

## Study V1.4 — Production Scale (`10,000`-Ligand Campaign RSS & Crash Recovery) & Real-Browser WASM Multi-Worker Speedup

- **10,000-Ligand Scale & Durability:**
  - Build a `10,000`-record chemically diverse 3D SDF library (derived from the `60` FDA drug scaffolds + unique named/perturbed conformers).
  - Measure `stream_sdf.rs` `O(1)` buffer streaming index build time, random-access SHA-256 verification, and peak RSS (`/usr/bin/time -l`).
  - Run a live `1,000`-ligand AutoDock Vina `v1.2.7` batch campaign with `AppendOnlyCheckpointLog` (`campaign_checkpoint.jsonl`), simulate a mid-campaign process kill (`SIGKILL` / torn-tail), resume from checkpoint, and assert **bit-identical** merged scores + peak RSS strictly `≤ 2.0 GiB`.
- **Real Chrome Multi-Worker Browser WASM Throughput (`v1.0.0-beta.2` Web App):**
  - Serve the compiled `services/web-app/public` (`kite_wasm.wasm`, `7.17 MB`) in headless Chrome (`zero COOP/COEP`).
  - Dock `16` drug-like ligands into `3HTB` using `1`, `2`, and `4` workers via `createBrowserWasmDockPool`.
  - Report wall-clock time, speedup ratio (`2-worker` target `≥ 1.7×`; `4-worker` scaling), and **100% deterministic score/pose identity** across `1`, `2`, and `4` workers.
