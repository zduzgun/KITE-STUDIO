# KITE Studio `v1.0.0-beta.2` — Preregistered External Scientific Validation Protocol (Phase V2)

- **Protocol Freeze Date:** 2026-12-31 (authored & locked prior to executing Phase V2 benchmarks)
- **Frozen Software Under Test:** KITE Studio **`v1.0.0-beta.2`** (`git tag v1.0.0-beta.2`, commit `f25bee0`, Zero-GPL pure-Rust core `crates/kite-studio-core`, **zero edits** to `src/`)
- **Host Hardware:** Apple Silicon `arm64`, `18` logical CPUs, `36 GiB` RAM, macOS
- **External Reference Tooling:** Bundled AutoDock Vina `v1.2.7` (`Apache-2.0`), isolated Python `3.11.18` audit environment (`RDKit 2026.09.3`, `PoseBusters 0.7.1`, `NumPy 2.4.6`, `SciPy 1.17.1`, `gemmi 0.7.5`).

---

## Governance & Anti-Cherry-Picking Rules

1. **Zero Silent Exclusions:** Every compound/structure in every preregistered panel is strictly retained in the aggregate denominator (`25,131` LIT-PCBA compounds across `5` targets; `N = 30` X-ray macrocycles; `N = 40` cross-docking pairs across `10` families). Failed/rejected compounds in virtual screening receive a worst-rank sentinel penalty (`+1000.0 kcal/mol`) rather than being dropped.
2. **Unaltered Engine Under Test:** Zero modifications to `crates/kite-studio-core/src/`, `crates/kite-md/src/`, or `crates/kite-wasm/src/` during Phase V2 execution.
3. **Zero Crystal-Pose Leakage:**
   - Macrocycle recovery (`Study V2.2`) takes **SMILES only** (zero 3D coordinate memory).
   - Cross-docking (`Study V2.3`) starts every query ligand from a **de-biased, origin-centered RDKit ETKDGv3 randomized conformer**, uses strictly **non-native alternate holo receptors** (`R_j ≠ R_i`), and defines each docking grid box solely from the non-native receptor's own crystal ligand.
4. **Statistical Rigor:** All paired deltas and confidence intervals use deterministic `10,000`-resample bootstrap (`seed = 20261231`) clustered by Bemis–Murcko scaffold (virtual screening), molecule (macrocycles), or protein family (`10` families for cross-docking).

---

## Study V2.1 — Official LIT-PCBA Virtual Screening (`5` Diverse Targets, `25,131` Experimental HTS Compounds) + Pure-Rust `enrichment.rs` Parity

- **Dataset:** Official Tran-Nguyen *et al.* (*JCIM* 2020) LIT-PCBA archive (`https://drugdesign.unistra.fr/LIT-PCBA/Files/full_data.tgz`), unbiased assay-verified actives & inactives, using each target's **single highest-resolution official crystal structure** (objectively selected by ascending X-ray resolution):
  1. **`TP53`** (`3ZME`, `1.35 Å`) — **100% full official set:** `79` actives + `4,168` inactives = **`4,247`**
  2. **`ESR1_ant`** (`5UFX`, `1.55 Å`) — **100% full official set:** `102` actives + `4,948` inactives = **`5,050`**
  3. **`PPARG`** (`3B1M`, `1.60 Å`) — **100% full official set:** `27` actives + `5,211` inactives = **`5,238`**
  4. **`ESR1_ago`** (`2QZO`, `1.72 Å`) — **100% full official set:** `13` actives + `5,583` inactives = **`5,596`**
  5. **`MAPK1`** (`4ZZN`, `1.33 Å`) — **All `308` official actives** + deterministic seeded (`seed = 20261231`) `4,692` unbiased official inactives = **`5,000`**
- **Protocol:** Receptor prepared via KITE Studio `receptor-prep-v3-hnet` (`PhysiologicalPh74`), all `25,131` ligands embedded to 3D via RDKit ETKDGv3 + MMFF94s and prepared to PDBQT via KITE Studio `prep-v2-chemgraph` (`build_vina_ligand_pdbqt`), docked with bundled AutoDock Vina `v1.2.7` (`--batch`, `exhaustiveness = 4`, `num_modes = 1`, `seed = 42`, `padding = 4.0 Å`, min box `22.0 Å`).
- **Primary Endpoints:**
  1. Per-target and macro-averaged **`ROC-AUC`**, exact step-interpolated **`PR-AUC`**, **`BEDROC (α = 20)`**, **`EF1%`**, **`EF5%`**, **`EF10%`** computed natively by KITE Studio's **`enrichment.rs`**.
  2. **Independent Python Parity Check:** Verify every `enrichment.rs` metric (`ROC-AUC`, `PR-AUC`, `BEDROC α=20`, `EF1%`, `EF5%`, `EF10%`) against independent `RDKit.ML.Scoring.Scoring` + `NumPy`/`SciPy` (`max |Δ|`).
  3. **Bemis–Murcko Scaffold Diversity & MW-Null Control:** Report unique active scaffolds (`enrichment::compute_scaffold_diversity` vs RDKit `MurckoScaffold`) and scaffold-clustered paired bootstrap 95% CIs vs random (`ROC-AUC = 0.50`, `EF = 1.0`) and heavy-atom-count / MW-only null baselines.

---

## Study V2.2 — Independent Real X-Ray Macrocycle Conformer Recovery (`N = 30`, Ring Size `12–20`, `0.80–1.30 Å`)

- **Dataset:** `30` distinct high-resolution (`0.80–1.30 Å`) experimental X-ray drug-like/natural-product macrocycles (`ring size 12..=20`, `27–58` heavy atoms, `MW 395–811`, including Milvexian, Azithromycin, Erythromycin A, Latrunculin B, and cyclic peptidomimetics) objectively sampled from RCSB PDB strictly by ascending X-ray resolution (`0` cherry-picking).
- **Arms (Equal `20`-Conformer Budget, SMILES-Only Input):**
  1. **KITE Studio `v1.0.0-beta.2` Pure-Rust `conformer3d::generate_conformer_ensemble`:** `trials = 24`, `max_out = 20`, `rmsd_cutoff = 0.25 Å`, `seed = 42`.
  2. **Independent Gold-Standard Baseline — Official `RDKit 2026.09.3` `ETKDGv3` (`useMacrocycleTorsions=True`, `20` conformers + MMFF94s)**.
- **Primary Endpoints:**
  - Best-of-ensemble symmetry-corrected heavy-atom aligned RMSD (`rdMolAlign.GetBestRMS`): `≤ 2.0 Å` and `≤ 1.5 Å` crystal conformer recovery rates (`/30` all-attempts & `/completed`), median/mean best RMSD, paired `10,000`-resample bootstrap 95% CI, ring-size stratification (`12–14`, `15–17`, `18–20`), stereocenter preservation (`chirality_inverted_count == 0`), and internal `PoseBusters 0.7.1` geometry validity.

---

## Study V2.3 — Real Multi-Conformational Holo Cross-Docking Ablation (`10` Protein Families × `4` Holo PDBs = `40` Pairs)

- **Dataset:** `40` real experimental X-ray holo protein–ligand complexes across `10` distinct drug-target families (`TP53`, `ESR1_ant`, `PPARG`, `ESR1_ago`, `MAPK1`, `ADRB2` GPCR, `ALDH1`, `GBA`, `IDH1`, `PKM2`; `4` highest-resolution distinct-ligand PDBs per family, Cα superposed onto family reference receptor via `gemmi::calculate_superposition`).
- **Arms (All Starting From De-Biased Origin-Centered `query.sdf`, `exhaustiveness = 8`, `num_modes = 9`, `seed = 42`):**
  1. **Arm 1 — Rigid Cross-Docking:** Dock ligand `L_i` into cyclic non-native alternate holo receptor `R_{(i+1) mod 4}` (`FlexibleSideChainMode::Rigid`).
  2. **Arm 2 — Real AutoDock Vina `--flex` Cross-Docking:** Dock `L_i` into identical non-native receptor `R_{(i+1) mod 4}` using KITE Studio `FlexibleSideChainMode::PocketPolarAuto` (`max_residues = 3`, real split rigid/flex PDBQT).
  3. **Arm 3 — Native Receptor Ensemble Cross-Docking (`ensemble_dock.rs`):** Dock `L_i` across all `3` non-native holo receptors `{R_j : j ≠ i}` (strictly excluding native `R_i`!) and aggregate via KITE Studio's `aggregate_ensemble_outcomes` (best-of-ensemble selection + Boltzmann consensus `E_Boltz` at `300 K`).
- **Primary Endpoints:**
  - Symmetry-corrected non-superposed cross-docking RMSD (`rdMolAlign.CalcRMS` in aligned receptor frame): `Top-1 ≤ 2.0 Å`, `Top-5 ≤ 2.0 Å`, median Top-1 RMSD across all `40` cases.
  - **`10`-Family Clustered Paired `10,000`-Resample Bootstrap 95% CIs:** `ΔTop-1 (--flex − Rigid)` and `ΔTop-1 (Ensemble − Rigid)`.
  - **Official External `PoseBusters 0.7.1`** physical validity across all 3 arms.
