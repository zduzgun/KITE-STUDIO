# KITE Studio `v1.0.0-beta.4` — Preregistered External Scientific Validation Protocol (Phase V4.2: Full `kite-md` Analytical Parity & Extended `1.0 ns` Null-Baseline `HydroSite`)

- **Protocol Version:** `v4.2-preregistered`
- **Lock Date:** `2027-01-01` *(locked prior to any Phase V4.2 simulation or analysis)*
- **Frozen Software Under Test:** KITE Studio **`v1.0.0-beta.4`** (`git tag v1.0.0-beta.4`, commit `45b2a31`) — **zero modifications** to `crates/`, `packages/`, or `apps/` are permitted during Phase V4.2 execution.
- **Host & Independent Reference Environment:** Apple Silicon `arm64`, macOS (`OpenCL` GPU) · Isolated Python `3.11.18` audit environment (`OpenMM 8.6.1`, `PDBFixer 1.12.0`, `MDTraj 1.11.1`, `NumPy 2.4.6`, `SciPy 1.17.1`).
- **Licensing & Data Hygiene:** All newly simulated structures are 100% public RCSB PDB structures (`amber14-all` + `TIP3P`). No large binary `.xtc` trajectories are committed to the repository; only derived machine-readable metrics and protocol checksums are archived in `fixtures/validation_phase_v4/` and `paper/data/phase_v4_2/`.

---

## Motivation & Gap Closure (Directly Addressing Phase V3 Open Caveats)

Phase V3 ([`docs/18`](18_PHASE_V3_VALIDATION_REPORT.md)) surfaced and transparently disclosed two open limitations:
1. **Study V3.2 Denominator & Breadth:** Only `3` real GROMACS trajectories + `1` demo trajectory were evaluated, and only H-bond occupancies were audited against `MDTraj 1.11.1`. `kite-md`'s full conformational dynamics suite (**PCA/FEL, DCCM, Kabsch–Sander DSSP, Water Bridges, Metal Coordination, RMSD, RMSF, Rg, Shrake–Rupley SASA**) had not been externally benchmarked across a 10-trajectory explicit-solvent corpus on frozen `v1.0.0-beta.4`.
2. **Study V3.3 Duration, Crystal-Water Denominator & Missing Null Baseline:** Phase V3.3 ran short `200 ps` (`200`-frame) explicit-solvent `OpenMM` simulations where only `n = 5` crystallographic pocket waters were present (`3/5 = 60% ≤ 2.0 Å`) and **no random-sphere null baseline** was evaluated to establish statistical significance of blind crystal `HOH` recovery.

Phase V4.2 directly closes both gaps via two preregistered studies:

---

## Study V4.2A — Full 9-Module `kite-md` Analytical Parity vs `MDTraj 1.11.1` & `SciPy` (`N = 10` Explicit-Solvent MD Trajectories)

- **Trajectory Corpus (`N = 10` real explicit-solvent trajectories, `4,753` total frames):**
  1. **Three Production GROMACS Protein–Ligand + Zn Metalloenzyme Trajectories (`1,001` frames each, explicit H, full triclinic PBC):** `CA1_comp1_2foy_Rep2`, `CA2_comp1_2fou_Rep1`, `CA2_comp3_DL-Homocysteine_Rep1` (evaluated at `stride = 1` for H-bonds/metals/RMSD/RMSF/Rg and `stride = 5` [`201` frames] for full `N×N` PCA/DCCM/DSSP/SASA parity, matching KITE Studio's interactive MD analysis defaults).
  2. **Seven Newly Simulated Unrestrained `OpenMM 8.6.1` Explicit-Solvent Trajectories (`amber14-all` + `TIP3P`, `0.15 M` NaCl, `300 K` Langevin, PME, `2 fs` step, `25 ps` NVT equilibration + `250 ps` unrestrained production, `250` frames at `1 ps` stride):** `1TOW`, `1G9V`, `1HQ2`, `1STP`, `3HTB`, `4DFR`, `1HSG` (all single/dimer public crystal structures stripped of ligands/waters before `PDBFixer` protonation at `pH 7.4`, simulated unrestrained to produce genuine backbone drift, loop fluctuations, correlated motions, and secondary-structure breathing).
- **Nine Evaluated `kite-md` Modules vs Independent Reference Implementations:**
  1. **Backbone RMSD (`N, CA, C, O`):** Pearson `r` & `MAE (Å)` vs `mdtraj.rmsd` on identical `N, CA, C, O` (excl. `OXT`) heavy backbone atoms.
  2. **Cα RMSF:** Pearson `r` & `MAE (Å)` vs `mdtraj.rmsf` on Kabsch-superposed Cα atoms.
  3. **Radius of Gyration (`Rg`):** Pearson `r` & `MAE (Å)` vs IUPAC heavy-atom mass-weighted `Rg` (`protein_indices` incl. `OXT`, excl. `H`/`D`).
  4. **Shrake–Rupley SASA:** Pearson `r` & `MAE (Å²)` / relative `%` error vs `mdtraj.shrake_rupley` (heavy-atom protein subset).
  5. **Cα Principal Component Analysis (`PCA`):** Absolute Pearson `|r|` of `PC1` and `PC2` frame projections (sign-invariant) and top-2 cumulative explained variance difference (`|Δ%|`) vs independent `NumPy/SciPy` SVD on Kabsch-aligned Cα coordinates.
  6. **Dynamic Cross-Correlation Matrix (`DCCM`):** Full upper-triangle `Pearson r` & `MAE` across all `N_res × (N_res − 1) / 2` residue pairs vs independent NumPy Cα displacement covariance correlation.
  7. **Secondary Structure (`DSSP`):** Per-frame `Helix%`, `Sheet%`, and `Coil+Turn%` `MAE (pp)` AND residue×frame 3-state (`H/E/C`) concordance vs `mdtraj.compute_dssp(..., simplified=True)`.
  8. **Explicit-H Protein–Ligand H-Bond Occupancy & Water Bridges (`3` GROMACS holo trajectories):** Pearson `r` & `MAE (pp)` vs `mdtraj.baker_hubbard` (`H···A ≤ 2.5 Å, D–H···A ≥ 120°`), plus water-bridge occupancy parity (`D–O_w ≤ 3.5 Å` & `O_w–A ≤ 3.5 Å`) against an independent PBC-aware Python water-bridge detector.
  9. **Metal Coordination (`3` GROMACS `ZN` trajectories):** Mean `ZN–HIS` and `ZN–LIG` coordination distance `Pearson r` & `MAE (Å)` vs `mdtraj.compute_distances`.
- **Pre-Specified Qualification Gates:**
  - `RMSD`, `RMSF`, `Rg`, `DCCM`, `PCA |PC1|`, and `Metal Coordination` mean `r ≥ 0.99` (with `RMSD/RMSF/Rg MAE ≤ 0.05 Å` and `DCCM MAE ≤ 0.02`).
  - `SASA` mean `r ≥ 0.95`; `DSSP` 3-state (`H/E/C`) accuracy reported transparently against `mdtraj.compute_dssp` (noting KITE's pure-Rust Kabsch–Sander H-bond geometry vs MDTraj's native DSSP).
  - Explicit-H H-bonds vs `MDTraj Baker–Hubbard`: `CA2_2fou r ≥ 0.95`, `CA2_Hcy r ≥ 0.99`, `CA1 MAE ≤ 1.0 pp`.

---

## Study V4.2B — Extended `1.0 ns` Explicit-Solvent `OpenMM` Hydrated MD & Cavity-Aware Null-Baseline `HydroSite md_gist` (`N = 6` Heavily Hydrated Pockets, `n = 27` Blind Crystal `HOH`)

- **Objective Pre-Registered Target Selection (Zero Cherry-Picking):**
  - Scan all `85` Astex85 crystal structures for compact single-chain standard-AA receptors (`100–270` residues) containing `≥ 4` low-B-factor (`B ≤ 35 Å²`) crystallographic `HOH` oxygen atoms within `6.0 Å` of the held-out crystal ligand centroid.
  - All **`6` qualifying targets** are included exhaustively: **`1TOW`** (`131` res, `5` HOH), **`1G9V`** (`141` res, `5` HOH), **`1HQ2`** (`158` res, `4` HOH), **`1YGC`** (`231` res, `4` HOH), **`1OWE`** (`245` res, `4` HOH), **`1TT1`** (`251` res, `5` HOH) — totaling **`n = 27` blind crystallographic pocket waters** (`5.4×` larger than V3.3's `n = 5` denominator!).
- **Simulation Protocol (`5×` Longer Than V3.3):**
  - Strip ligand and ALL crystallographic `HOH` waters prior to solvation (`0` crystal water leakage).
  - `PDBFixer` (`pH 7.4`) + `amber14-all` + `TIP3P` (`0.9 nm` padding, `0.15 M` NaCl, neutralized), PME (`1.0 nm`), `HBonds` constraints, `10 kcal/mol/Å²` heavy-protein positional restraints, `2 fs` timestep, energy minimization (`300` steps) + `50 ps` NVT equilibration (`300 K`) + **`1.0 ns` production (`500` frames at `2 ps` stride)**.
- **Two Independent External Benchmarks:**
  1. **Cavity-Aware `1,000`-Trial Random-Sphere Null Baseline (Permutation Test):** For each pocket, sample `K = n_predicted_sites` uniform random 3D points strictly inside the same solvent-accessible pocket cavity (`≤ 6.0 Å` of held-out ligand centroid AND `≥ 2.2 Å` from every protein heavy atom — eliminating trivial inside-protein rejection) across `1,000` independent random trials (`seed = 42`). Compute observed vs null crystal `HOH` recovery at `≤ 1.0 Å`, `≤ 1.5 Å`, and `≤ 2.0 Å`, **Enrichment Factor (`Obs / Null`)**, and **exact one-sided permutation $p$-value** (`(count(null ≥ obs) + 1) / 1001`).
  2. **Independent NumPy/SciPy Reference GIST (`N ≈ 140` sites):** Exact PBC-unwrapped `1.0 Å` sphere occupancy, `0.50 Å` peak voxel density `g(r)`, exact 1st-NN Kozachenko–Leonenko translational + orientational entropy (`−TΔS_KL`), exact Amber14/TIP3P solute–water energy (`ΔE_sw`), and net `ΔG = ΔE_sw − TΔS_KL`, with **`10,000`-resample bootstrap `95%` CIs** on pooled correlations (`r`, `ρ`).
- **Pre-Specified Qualification & Honesty Gates:**
  - Blind crystal `HOH` recovery at `≤ 1.5 Å` and/or `≤ 2.0 Å` must significantly outperform the cavity-aware random-sphere null (`p < 0.05`, `EF > 1.0×`).
  - Pooled `ΔG` Spearman `ρ ≥ 0.70` vs Amber14/TIP3P `ΔE_sw − TΔS_KL` with `10,000`-bootstrap `95%` CI excluding `0`.

---

## Archival Outputs

- Machine-readable results: `fixtures/validation_phase_v4/study_v4_2{a,b}_*.json`
- Full report: `docs/22_PHASE_V4_2_MD_HYDROSITE_REPORT.md` (+ summary row in `docs/08_SCIENTIFIC_VALIDATION_REPORT.md`)
- Publication archive (without modifying `paper/main.tex`): `paper/data/phase_v4_2/` + vector SVG figure `paper/figures/fig_phase_v4_2_md_hydrosite.svg`
