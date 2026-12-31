# KITE Studio `v1.0.0-beta.2` — Preregistered External Scientific Validation Report (Phase V1)

- **Report Date:** 2026-12-31
- **Preregistered Protocol:** [`docs/13_VALIDATION_PROTOCOL.md`](13_VALIDATION_PROTOCOL.md) *(locked prior to execution)*
- **Frozen Software Under Test:** KITE Studio **`v1.0.0-beta.2`** (`git tag v1.0.0-beta.2`, commit `f25bee0`) — **zero modifications** to `crates/kite-studio-core/src/`, `crates/kite-md/src/`, or `crates/kite-wasm/src/` during validation
- **Host Environment:** Apple Silicon `arm64`, `18` logical CPUs, `36 GiB` RAM, macOS · Bundled AutoDock Vina `v1.2.7` (`Apache-2.0`) · Isolated Python `3.11.18` audit environment (`RDKit 2026.09.3`, `PoseBusters 0.7.1`, `NumPy 2.4.6`, `SciPy 1.17.1`, `mrcfile 1.5.4`, `gemmi 0.7.5`)
- **Archived Public Artifacts (Zero Licensed Coordinates):**
  - [`fixtures/bench_astex85/astex85_v1.0.0-beta.2_3seed.json`](../fixtures/bench_astex85/astex85_v1.0.0-beta.2_3seed.json)
  - [`fixtures/validation_phase_v1/study_v1_1_astex85_posebusters.json`](../fixtures/validation_phase_v1/study_v1_1_astex85_posebusters.json)
  - [`fixtures/validation_phase_v1/study_v1_2_casf2016_metrics.json`](../fixtures/validation_phase_v1/study_v1_2_casf2016_metrics.json)
  - [`fixtures/validation_phase_v1/study_v1_3_cryoem30_summary.json`](../fixtures/validation_phase_v1/study_v1_3_cryoem30_summary.json)
  - [`fixtures/validation_phase_v1/study_v1_4_scale_and_wasm.json`](../fixtures/validation_phase_v1/study_v1_4_scale_and_wasm.json)

---

## Executive Scorecard (Phase V1 Headline Results)

| Study | External Benchmark & Denominator | Independent Reference Standard | Verified `v1.0.0-beta.2` Outcome | Key Finding / Qualification Gate |
| --- | --- | --- | --- | --- |
| **V1.1A** | **Astex Diverse Set** (`85 × 3 = 255` Vina `v1.2.7` runs) | Hartshorn *et al.* (2007) + paired `v0.3.24` / `v0.4.0` ablations | **Top-1 `≤ 2.0 Å`: `74.12% ± 0.98%`** (`189/255`; `75.00%` of `252` completed); **Top-5: `91.4% ± 0.57%`**; **Med Top-1 RMSD: `0.792 Å`** | `100.0%` (`252/252`) RMSD agreement with external `PoseBusters 0.7.1`; `80/85` complexes identical to `v0.4.0` (`Δ = −2.35 pp`, `95% CI [−7.06, +1.96]`, spans `0`) |
| **V1.1B** | **Astex85 Official `PoseBusters 0.7.1`** (`255` runs, `252` completed) | `PoseBusters 0.7.1` (`config="redock"`, 28 checks) | **Physical `PB-Valid`: `91.67%`** (`231/252`; `90.59%` of `255`); **Full `PB-Valid & ≤ 2.0 Å`: `70.59%`** (`180/255`); **Docking-artifact-free: `97.62%`** (`246/252`) | **Exceeds `≥ 90%` PB-Valid gate**; crystal control proved `15/21` failures are pre-existing PDB crystal artifacts (`6/252` docking-induced: `1U1C`, `1U4D`); `pose_rank.rs` `Δ = −3.14 pp` (non-sig → keep Vina default) |
| **V1.2A** | **CASF-2016 Scoring & Ranking Power** (`N = 285`, `57` target clusters) | Su *et al.* (*JCIM* 2019) + Official C++ Vina `v1.2.7 --score_only` | **Vina `v1.2.7`:** Scoring **`r = 0.5819`** (`[0.498, 0.660]`, `SD = 1.771 pKd`), Ranking **`mean ρ = 0.4965`** (`med 0.600`); **Pure-Rust Vina (`N = 282`):** **`r = 0.5688`** (`SD = 1.789`) | Pure-Rust zero-GPL browser-capable Vina scorer matches official C++ Vina `v1.2.7` across `282` real crystal complexes at **`r = 0.99758`**, **`MAE = 0.0773 kcal/mol`** |
| **V1.2B** | **CASF-2016 Unbiased Docking & `PoseBusters 0.7.1`** (`N = 285`, randomized `query.sdf`) | RDKit `rdMolAlign.CalcRMS` + `PoseBusters 0.7.1` (`config="redock"`) | **Top-1 `≤ 2.0 Å`: `53.33%`** (`152/285`; `54.29%` of `280` completed; Med `1.610 Å`); **Top-3: `67.37%`**; **Top-5: `71.58%`**; **Physical `PB-Valid`: `98.57%`** (`276/280`, `96.84%` of `285`) | **`98.57%` physical PB-Valid** & **`98.57%` PoseTrust↔PoseBusters agreement** (`TP=275, FP=3, FN=1, TN=1`); `151/152 (99.34%)` of `≤ 2.0 Å` poses are PB-Valid; `pose_rank.rs` `Δ = −1.40 pp` (`[−4.21, +1.40]`) |
| **V1.3** | **Real Experimental EMDB/PDB Cryo-EM** (`N = 30`, stratified `2.17–3.98 Å`) | EBI EMDB Deposited Maps/Half-Maps + `numpy.fft.fftn` + Python Pintilie Q-score | **Q-score vs Res:** **`r = −0.8355`** (`p = 9.25 × 10⁻⁹`), **`ρ = −0.8045`**; **Decoy `3.0 Å`:** **`30/30 (100%)`** (`ΔQ = +0.666`); **FSC=0.143 vs EMDB:** **`ρ = +0.9732`** (`p = 2.07 × 10⁻¹⁹`) | **Bit-level parity:** Python Pintilie Q-score `|Δ| ≤ 4 × 10⁻⁵`; `numpy.fft.fftn` 3D Bluestein FFT **`max |Δres_0.143| = 4.78 × 10⁻⁵ Å`** (`2.55 × 10⁻⁸` shell parity on exact grids); `2.10 s` mean full-box 3D FFT |
| **V1.4** | **Scale (`10k` SDF + Live `1k` Vina Checkpoint) & Real Chrome WASM** | macOS kernel `/usr/bin/time -l` RSS + Headless Chrome (`crossOriginIsolated: false`) | **`10k` SDF Index:** `55 ms`, **`3.28 MiB` peak RSS**; **Live `1k` Checkpoint + Torn-Tail Recovery:** `1000/1000`, **`50/50` bit-identical (`max_diff = 0`)**, **`596.8 MiB` RSS (`≤ 2 GiB`)**; **Chrome WASM:** **`1.751×`** (2w), **`3.044×`** (4w), `100%` deterministic | **Passes every scale, durability, RSS (`3.4×` margin), and zero-COOP-COEP browser parallelism (`≥ 1.7×` 2w) gate** |

---

## Study V1.1 — Astex85 3-Seed Redocking (`v1.0.0-beta.2`) & Official External `PoseBusters 0.7.1`

### 1.1 Multi-Seed Redocking Accuracy & Historical Ablations (`N = 85 × 3 = 255` Runs)

Protocol fingerprint: `c6c5894ab7b85672a567a9383fd33be7253542358e283a6bdf80f6c08d073940` (`AutoDock Vina v1.2.7`, `prep-v2-chemgraph`, `receptor-prep-v3-hnet`, `ProtonationMode::PhysiologicalPh74`, `padding = 4.0 Å`, `exhaustiveness = 8`, `num_modes = 9`, `seeds = [42, 43, 44]`). Zero complexes were excluded from the `85`-complex denominator; `1YV3` (`VO4` Vanadium) is intentionally rejected fail-closed across all 3 seeds (`252/255` completed).

| Arm / Version | Platform & Prep Stack | Completed (`N=255`) | Top-1 `≤ 2.0 Å` (All `255`) | Top-1 `≤ 2.0 Å` (Completed `252`) | Top-5 `≤ 2.0 Å` (All `255`) | Med Top-1 RMSD | Paired `ΔTop-1` vs `v1.0.0-beta.2` (`95%` Complex Bootstrap CI) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `v0.3.24` (archived) | Win x64 · `prep-v1-heuristic` | `252 / 255` | `73.33% ± 0.57%` | `74.21%` | `93.7% ± 1.13%` | `0.776 Å` | `+0.78 pp` (`[−5.10, +6.67] pp` · `12W / 64T / 9L`) |
| `v0.4.0` (archived) | Win x64 · `prep-v2-chemgraph` | `252 / 255` | `76.47% ± 0.00%` | `77.38%` | `93.3% ± 1.08%` | `0.718 Å` | `−2.35 pp` (`[−7.06, +1.96] pp` · `6W / 73T / 5L`, `med ΔRMSD = −0.001 Å`) |
| **`v1.0.0-beta.2` (this study)** | **macOS arm64 · `prep-v2-chemgraph` + `receptor-prep-v3-hnet`** | **`252 / 255`** | **`74.12% ± 0.98%`** (`189/255`) | **`75.00%`** (`189/252`) | **`91.4% ± 0.57%`** (`233/255`) | **`0.792 Å`** | **Reference (`62/85`, `63/85`, `64/85` across seeds `42/43/44`)** |

**Per-Complex Delta Audit (`v0.4.0` → `v1.0.0-beta.2`):** Exactly `80/85 (94.1%)` complexes showed identical seed pass counts across platforms and receptor prep upgrades. Only `5` complexes shifted:
- **Improved (`1`):** `1XM6` (`5RM`) flipped `0/3 (2.302 Å)` → `3/3 (1.154 Å)`.
- **Ranking near-ties (`2`):** `1MEH` (`MOA`, `0.946 → 3.134 Å`) and `1P62` (`GEO`, `0.382 → 5.694 Å`) dropped at Top-1 (`3/3 → 0/3`) while preserving **`Top-5 = 3/3`** on every seed — indicating Vina energy near-ties perturbed by multi-polar-`HD` orientation (`receptor-prep-v3-hnet`) and/or `arm64` vs `x86_64` BFGS trajectories.
- **Seed variance (`2`):** `1MZC` (`3/3 → 1/3`) and `1SJ0` (`3/3 → 2/3`).

### 1.2 Official External `PoseBusters 0.7.1` Audit & Crystal Control (`252/252` Evaluated)

Every completed Astex85 Top-1 docked pose (`252` poses; `0` build/sanitization errors) was exported with exact heavy-atom world coordinates, bond orders assigned from official RCSB CCD `*_ideal.sdf` templates (`237/252` CCD template, `15/252` PDB connect fallback), and audited via official Python `PoseBusters 0.7.1` (`config="redock"`, `28` checks: `27` physical/chemical/steric/energy/volume checks + `rmsd_≤_2å`):

| Metric | Count (`/255` All-Attempts) | Rate (`/255`) | Rate (`/252` Completed) |
| --- | --- | --- | --- |
| **KITE Rust Top-1 `RMSD ≤ 2.0 Å`** | `189 / 255` | `74.12%` | **`75.00%`** |
| **External `PoseBusters 0.7.1` `rmsd_≤_2å`** | `189 / 255` | `74.12%` | **`75.00%` (`252/252 = 100.0%` exact parity)** |
| **External `PoseBusters 0.7.1` Physical Valid (`27/27` checks)** | **`231 / 255`** | **`90.59%`** | **`91.67%` (Passes `≥ 90%` gate)** |
| **Full `PB-Valid & RMSD ≤ 2.0 Å`** | **`180 / 255`** | **`70.59%`** | **`71.43%`** |
| **Docking-Artifact-Free (excluding pre-existing crystal PDB fails)** | **`246 / 255`** | **`96.47%`** | **`97.62%`** |

**Zero-Failure Checks (`252/252 = 100.0%`):** `sanitization`, `inchi_convertible`, `all_atoms_connected`, `no_radicals`, `molecular_formula`, `molecular_bonds`, `tetrahedral_chirality`, `bond_lengths`, `bond_angles`, `aromatic_ring_flatness`, `internal_energy`, `protein-ligand_maximum_distance`, `minimum_distance_to_protein`, `minimum_distance_to_organic_cofactors`, `volume_overlap_with_protein`, `volume_overlap_with_organic_cofactors`, `volume_overlap_with_inorganic_cofactors`.

**Root-Cause Breakdown of All `21/252` Physical `PoseBusters` Failures (Crystal Control):**
- **Pre-existing Crystal PDB Artifacts (`15/21 = 71.4%` — `5` complexes × 3 seeds):** Running `PoseBusters 0.7.1` on the **unmodified experimental crystal pose** proved that `1JD0` (`AZM`, `internal_steric_clash`) and `1LPZ`, `1OWE`, `1UOU`, `1YGC` (`non-aromatic_ring_non-flatness` under PDB connectivity fallback) already fail those identical checks prior to docking.
- **Genuine Docking-Induced Flags (`6/252 = 2.38%` — `2` complexes × 3 seeds):**
  1. `1U1C` (`BAU`, ×3 seeds): `minimum_distance_to_inorganic_cofactors` (docked pose approaches catalytic metal closer than PoseBusters' generic vdW cutoff).
  2. `1U4D` (`DBQ`, ×3 seeds): `double_bond_flatness` & `double_bond_stereochemistry` — **actionable post-`beta.2` finding**: when PDB input lacks explicit SDF bond orders, a slightly elongated exocyclic C=C bond in `DBQ` was marked rotatable, allowing Vina to twist it out of plane.

**Confusion Matrix — Internal 7-Check `PoseTrust` vs External `PoseBusters 0.7.1` (Physical, `N = 252`):**
`TP = 231`, `FP = 21` (`15` crystal artifacts + `6` docking-induced), `FN = 0`, `TN = 0` → `91.67%` agreement, **`0` false negatives** (`PoseTrust` never falsely flags a PoseBusters-valid pose on Astex85, while external `PoseBusters` adds stricter non-aromatic ring flatness, double-bond stereochemistry, and inorganic cofactor distance checks).

### 1.3 `pose_rank.rs` Physics Reranker Ablation on Astex85 (`N = 85 × 3`)

- Standard AutoDock Vina Top-1: **`74.12%`** (`189/255`)
- Unfitted `pose_rank.rs` Top-1: **`70.98%`** (`181/255`) → **`Δ = −3.14 pp`**, `95%` complex-clustered bootstrap CI **`[−9.80, +3.53] pp`** (`5` complexes improved, `8` regressed, `72` tied).

---

## Study V1.2 — Official CASF-2016 Core Set (`N = 285`, `57` Protein Target Clusters)

All `285` official CASF-2016 crystal complexes (`57` congeneric 5-ligand protein clusters, Su *et al.*, *JCIM* 2019) were evaluated read-only from external local storage (`0` licensed coordinate files copied into this repository). All confidence intervals use `57`-cluster bootstrap (`10,000` resamples for Ranking/Docking; `2,000` resamples for Scoring Power).

### 2.1 Scoring Power (`N = 285` Crystal Poses) & Ranking Power (`57` Clusters)

| Scoring Engine (via KITE `v1.0.0-beta.2` Prep) | `N` Scored | Scoring Pearson `r` (`95%` Cluster CI) | Scoring `ρ` / `τ` | CASF `SD` (`pKd`) | Linear `RMSE` (`pKd`) | Ranking Mean `ρ` (`95%` CI · Med) | Ranking Mean `τ` (`95%` CI) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Bundled AutoDock Vina `v1.2.7` (`--score_only`)** | **`285 / 285`** | **`0.5819`** (`[0.4978, 0.6601]`, `p = 3.18 × 10⁻²⁷`) | `0.5752` / `0.4066` | **`1.7714`** | `1.7652` | **`0.4965`** (`[0.377, 0.607]` · `0.600`) | **`0.4281`** (`[0.319, 0.530]`) |
| **KITE Pure-Rust `vina_empirical` (Zero-GPL / WASM)** | `282 / 285`* | **`0.5688`** (`[0.4793, 0.6529]`, `p = 1.42 × 10⁻²⁵`) | `0.5627` / `0.3958` | **`1.7886`** | `1.7822` | `0.4667` (`[0.342, 0.584]` · `0.600`) | `0.4000` (`[0.285, 0.509]`) |
| **KITE Pure-Rust `Vinardo` (Zero-GPL / WASM)** | `282 / 285`* | `0.4902` (`[0.3933, 0.5846]`, `p = 1.87 × 10⁻¹⁸`) | `0.4705` / `0.3295` | `1.8954` | `1.8887` | `0.4789` (`[0.347, 0.605]` · `0.600`) | `0.4211` (`[0.305, 0.533]`) |
| *Literature Reference: Su et al. (2019) C++ AutoDock Vina* | *285* | *0.604* | — | *1.73* | — | *0.528* | *0.453* |

*\*Note on `3` excluded cases in pure-Rust `StudioCore` path (`3bv9`, `3dx2`, `3g2z`):* These are the exact `3/285` CASF-2016 SDF files containing explicit hydrogens; KITE Studio's fail-closed stereo-H stripping shield intentionally blocked default `Strip H` because stripping explicit H on `N1=C5` (`3bv9`), `S1=O1` (`3dx2`), or `O1=C6` (`3g2z`) triggers the Z/E double-bond stereo guard. *(Actionable post-`beta.2` refinement: `3bv9` oxime/imine is a genuine stereo-H guard, whereas protonated terminal `S=O–H` / `C=O–H` in `3dx2`/`3g2z` should be exempted from Z/E double-bond stereo warnings.)*

- **Direct Pure-Rust vs Official C++ Vina `v1.2.7` Parity (`N = 282` Paired Crystal Complexes):** **`Pearson r = 0.99758`**, **`MAE = 0.0773 kcal/mol`** — confirming that KITE Studio's clean-room pure-Rust/WASM scoring engine reproduces official C++ AutoDock Vina `v1.2.7` energies across diverse real crystal complexes with near-exact fidelity.

### 2.2 Unbiased Docking Power (`query.sdf`), `pose_rank.rs` Ablation & Official `PoseBusters 0.7.1`

Every complex was docked from its **de-biased, origin-centered randomized starting conformer (`query.sdf`)** with zero crystal-conformation memory (`seed = 42`, `exhaustiveness = 8`, `num_modes = 9`, `padding = 4.0 Å`). Five complexes did not complete (`3` stereo-H Trust-Shield blocks: `3bv9`, `3dx2`, `3g2z`; `2` large flexible ligands exceeding the `300 s` cap: `3ag9`, `3uri`); all `5` are strictly retained as failures in the `N = 285` denominator (`280/285 = 98.25%` completed).

| CASF-2016 Unbiased Docking Metric | Count | Rate (`N = 285` All) | Rate (`N = 280` Completed) | Notes |
| --- | --- | --- | --- | --- |
| **Vina Top-1 `RMSD ≤ 2.0 Å`** (`RDKit CalcRMS`) | **`152`** | **`53.33%`** | **`54.29%`** | Median Top-1 RMSD **`1.6101 Å`**; `100.0%` (`280/280`) agreement with `PoseBusters rmsd_≤_2å` |
| **Vina Top-3 `RMSD ≤ 2.0 Å`** | **`192`** | **`67.37%`** | **`68.57%`** | — |
| **Vina Top-5 `RMSD ≤ 2.0 Å`** | **`204`** | **`71.58%`** | **`72.86%`** | — |
| **`pose_rank.rs` Top-1 `RMSD ≤ 2.0 Å`** | `148` | `51.93%` | `52.86%` | `Δ = −1.40 pp` (`57`-cluster `95% CI [−4.21, +1.40] pp`; `6` improved, `10` regressed) |
| **External `PoseBusters 0.7.1` Physical Valid (`27/27`)** | **`276`** | **`96.84%`** | **`98.57%`** | **Only `4/280` physical failures** (`3o9i`, `2fxs`, `3gr2`, `4ciw`); `100%` pass on all `33` metalloproteins |
| **Full `PB-Valid & RMSD ≤ 2.0 Å`** | **`151`** | **`52.98%`** | **`53.93%`** | **`151 / 152 (99.34%)`** of all `≤ 2.0 Å` docked poses pass every `PoseBusters 0.7.1` check |

- **Confusion Matrix (`PoseTrust` vs `PoseBusters 0.7.1` Physical, `N = 280`):** `TP = 275`, `FP = 3` (`3o9i` internal clash/energy, `2fxs` non-aromatic ring flatness, `3gr2` chirality — all `> 3.9 Å` mis-docked poses), `FN = 1` (`3g0w`, `0.50 Å` pose flagged conservative `caution` by `PoseTrust` but valid by `PoseBusters`), `TN = 1` (`4ciw`, `1.49 Å` pose independently flagged by BOTH `PoseTrust` and `PoseBusters` `minimum_distance_to_protein`) → **`98.57%` (`276/280`) overall agreement**.
- **Cross-Benchmark Governance Conclusion on `pose_rank.rs`:** Across BOTH Astex85 (`−3.14 pp`, `95% CI [−9.80, +3.53]`) and independent CASF-2016 (`−1.40 pp`, `95% CI [−4.21, +1.40]`), the unfitted heuristic reranker sits slightly below raw Vina ranking without statistical significance. Raw AutoDock Vina affinity ranking therefore remains KITE Studio's authoritative default Top-1 ranker, with `pose_rank.rs` clearly positioned as an opt-in diagnostic breakdown.

---

## Study V1.3 — Experimental EMDB / PDB Cryo-EM Q-Score & 3D Fourier Half-Map FSC (`N = 30`)

Thirty public single-particle Cryo-EM structures (`10` High `2.17–2.50 Å`, `10` Mid `2.79–3.28 Å`, `10` Low `3.30–3.98 Å`; grids `180³–256³`, `2,271–29,680` heavy atoms) were objectively sampled from the EBI EMDB Search API with zero score-based cherry-picking (`30/30` completed in `18.4 s` total; mean Q-score `108.5 ms`, mean full-box 3D FFT FSC `2,102.6 ms`).

### 3.1 Resolution-Stratified Real-Space Q-Score & Decoy Discrimination

| Resolution Stratum (`N = 30`) | EMDB Resolution Range | Mean `Q_mean` (`± SD`) | Mean `Q_median` | Mean `3.0 Å` Decoy `Q` | Mean `ΔQ` (Native − Decoy) | Decoy Discriminated |
| --- | --- | --- | --- | --- | --- | --- |
| **High (`n = 10`)** | `2.17 – 2.50 Å` | **`0.7050 ± 0.0730`** | **`0.7505`** | `−0.1103` | `+0.8153` | **`10 / 10`** |
| **Mid (`n = 10`)** | `2.79 – 3.28 Å` | **`0.5558 ± 0.0795`** | **`0.6178`** | `−0.0922` | `+0.6481` | **`10 / 10`** |
| **Low (`n = 10`)** | `3.30 – 3.98 Å` | **`0.4759 ± 0.0621`** | **`0.5398`** | `−0.0577` | `+0.5336` | **`10 / 10`** |
| **All (`N = 30`)** | **`2.17 – 3.98 Å`** | **`0.5789`** | **`0.6360`** | **`−0.0867`** | **`+0.6656`** (`min +0.3471`) | **`30 / 30 (100.0%)`** |

- **Monotonic Correlation vs EMDB Author Resolution (`N = 30`):**
  - `Q_median` vs EMDB resolution: **`Pearson r = −0.8355` (`p = 9.25 × 10⁻⁹`)**, **`Spearman ρ = −0.8045` (`p = 8.44 × 10⁻⁸`)**
  - `Q_mean` vs EMDB resolution: **`Pearson r = −0.8188` (`p = 3.21 × 10⁻⁸`)**, **`Spearman ρ = −0.7880` (`p = 2.35 × 10⁻⁷`)**
- **Independent Python/SciPy Pintilie Voronoi Q-Score Parity (`3` Stratified Structures):**
  - `EMD-75715 / 11IJ` (`2.40 Å`, `4,035` atoms): Rust `0.7787` vs Python `0.7787` (`|Δmean| = 1 × 10⁻⁵`, `|Δmedian| = 4 × 10⁻⁵`)
  - `EMD-84430 / 47HE` (`2.79 Å`, `2,271` atoms): Rust `0.4922` vs Python `0.4922` (`|Δmean| = 1 × 10⁻⁵`, `|Δmedian| = 4 × 10⁻⁵`)
  - `EMD-79820 / 39VD` (`3.50 Å`, `2,976` atoms): Rust `0.4623` vs Python `0.4623` (`|Δmean| = 3 × 10⁻⁵`, `|Δmedian| = 2 × 10⁻⁵`)

### 3.2 Full-Box 3D Reciprocal-Space Half-Map FSC & Exact `numpy.fft.fftn` Parity

- **Full-Box Unmasked `FSC=0.143` vs EMDB Author Resolution (`N = 30`):** **`Spearman ρ = +0.9732` (`p = 2.07 × 10⁻¹⁹`)**, **`Pearson r = +0.9711` (`p = 5.76 × 10⁻¹⁹`)**. *(As expected physically, unmasked full-box `FSC=0.143` runs systematically ~`0.3–0.6 Å` more conservative than tight-masked EMDB author resolution while tracking it near-monotonically.)*
- **Exact Separable Bluestein 3D FFT Parity vs `numpy.fft.fftn` (`6` Non-Power-of-2 Experimental Half-Map Pairs, `48` Shells):**

| EMDB / PDB | Grid Dims (Bluestein) | Rust `FSC=0.143` | `numpy.fft.fftn` `FSC=0.143` | `|Δres_0.143|` | `max |ΔFSC|` across 48 Shells | Shell Pair Count Diff |
| --- | --- | --- | --- | --- | --- | --- |
| `EMD-67377 / 9XXZ` | `180³` | `2.4217 Å` | `2.4217 Å` | `1.04 × 10⁻⁶ Å` | `6.26 × 10⁻⁴` | `160`* |
| `EMD-67964 / 21SJ` | `216³` | `3.0896 Å` | `3.0896 Å` | `3.45 × 10⁻⁵ Å` | `1.75 × 10⁻⁴` | `550`* |
| `EMD-80166 / 25JT` | `192³` | `3.4761 Å` | `3.4761 Å` | `2.01 × 10⁻⁵ Å` | `3.13 × 10⁻⁴` | `432`* |
| `EMD-67996 / 21TZ` | `200³` | `3.4731 Å` | `3.4731 Å` | `5.24 × 10⁻⁶ Å` | **`2.75 × 10⁻⁸`** | **`0`** |
| `EMD-67731 / 21JE` | `240³` | `4.5040 Å` | `4.5040 Å` | `4.78 × 10⁻⁵ Å` | `4.10 × 10⁻⁴` | `96`* |
| `EMD-68866 / 23CQ` | `240³` | `4.1682 Å` | `4.1682 Å` | `3.35 × 10⁻⁵ Å` | **`2.55 × 10⁻⁸`** | **`0`** |

*\*Tiny pair-count shifts on 4 maps stem strictly from `f32` (`voxel_spacing_angstrom`) vs `f64` (`mrcfile.voxel_size`) lattice-shell edge rounding on exact integer bin boundaries, with `< 0.00005 Å` impact on `FSC=0.143`.*

---

## Study V1.4 — Production Scale (`10k` SDF / `1k` Durable Checkpoint) & Real-Browser Chrome Multi-Worker WASM

### 4.1 Streaming 10,000-Ligand Index & Live 1,000-Ligand Vina Checkpoint Crash-Recovery (`/usr/bin/time -l`)

| Workload (`v1.0.0-beta.2` Release Binary) | Throughput / Timing | Integrity & Recovery Verification | Kernel Peak RSS (`max rss` / `footprint`) | Qualification Gate |
| --- | --- | --- | --- | --- |
| **`10,000`-Record 3D SDF Streaming Index** (`16.82 MB`, `50` FDA drug scaffolds × `200` perturbed conformers) | **`55 ms`** (`181,818 lig/s`); `200` random-access `Seek` reads in **`1 ms`** | Exact SHA-256 match (`729e3bbe...4ed5`) with Python `hashlib.sha256`; `200/200` random `Seek` titles verified | **`3.28 MiB`** (`1.88 MiB` footprint — `5×` smaller than file size) | **PASS (`O(1)` streaming I/O proven)** |
| **Live `1,000`-Ligand Vina `v1.2.7` Campaign + Torn-Tail Crash Recovery** (`3HTB`, `parallel_jobs = 4`, `threads = 4`, `exhaustiveness = 1`, `num_modes = 3`) | Phase 1: `503/1000` in `172.2 s` → interrupted → torn JSONL tail injected + summary JSON deleted → Phase 2: resumed to **`1,000/1,000`** in `167.8 s` (**`2.94 lig/s`** = `10,586 lig/hr`) | **`50 / 50` audit slice** (`25` pre-crash + `25` post-crash) vs clean non-checkpointed run: **100% bit-identical (`max_diff = 0.0000 kcal/mol`)** | **`596.8 MiB`** (`316.0 MiB` footprint) | **PASS (`3.4×` below `≤ 2.0 GiB` gate)** |

### 4.2 Real Headless Chrome Multi-Worker Browser WASM Scaling (`crossOriginIsolated: false`)

Compiled `services/web-app/public` (`kite_wasm.wasm`, `7.17 MB`) served over HTTP with **zero COOP/COEP headers** (`crossOriginIsolated === false`) and executed in real Headless Chrome via `createBrowserWasmDockPool` (`16` diverse 3D FDA drug SDFs docked into `3HTB`, `exhaustiveness = 6`, `num_modes = 5`, `baseSeed = 42`):

| Chrome Worker Count | Wall-Clock Time | Throughput | Speedup vs 1 Worker | Determinism vs 1 Worker (All `16` Scores & Coords) |
| --- | --- | --- | --- | --- |
| **`1` Worker** | `2,795.8 ms` | `5.72 lig/s` | `1.000×` | Reference (`16/16` succeeded; e.g. `JZ4 = −7.254 kcal/mol`) |
| **`2` Workers** | `1,596.6 ms` | `10.02 lig/s` | **`1.751×`** (**Passes `≥ 1.7×` gate**) | **`100%` bit-identical (`true`)** |
| **`4` Workers** | **`918.5 ms`** | **`17.42 lig/s`** | **`3.044×`** | **`100%` bit-identical (`true`)** |

---

## Actionable Engineering Findings Surfaced by Phase V1 (Post-`beta.2` Backlog)

Phase V1 intentionally kept `v1.0.0-beta.2` frozen and surfaced three concrete, evidence-backed engineering insights for the next release cycle:
1. **PDB-Inferred Exocyclic Double-Bond Rigidity (`1U4D` `DBQ`):** Tightening C=C bond-order inference on conjugated/stilbene-like PDB ligands prevents the single `double_bond_flatness`/`double_bond_stereochemistry` Vina rotation seen in `1U4D`.
2. **Stereo-H Guard Precision on Terminal `S=O–H` / `C=O–H` (`3dx2`, `3g2z`):** While `3bv9` (`N=C`) is a true Z/E stereo-defining H, terminal protonated carbonyl/sulfonyl oxygens (`O=C`, `O=S`) should not trigger lossy Z/E stereo-H blocking when `Strip H` is enabled.
3. **`pose_rank.rs` Governance:** Both Astex85 (`−3.14 pp`) and CASF-2016 (`−1.40 pp`) confirm that unfitted heuristic physics reranking should remain strictly an opt-in diagnostic breakdown rather than replacing AutoDock Vina's primary ranking.

---

## Remaining Post-V1 External & Hardware Qualification Scope (Phases V2–V4)

The following external campaigns remain transparently deferred to subsequent phases:
- **Phase V2 (Virtual Screening & Cross-Docking):** `LIT-PCBA` (5–15 targets, `BEDROC` / `EF1%` / `PR-AUC` with Bemis–Murcko scaffold bootstrap), `PLINDER` holo/cross-docking (`--flex` and ensemble docking ablations), and independent `CSD`/`PDB` macrocycle conformer recovery (`≤ 2.0 Å`).
- **Phase V3 (Hydrated MD & Expert Residue Adjudication):** `10` explicit-solvent hydrated trajectories comparing `kite-md` H-bond occupancy & `HydroSite md_gist` against `CPPTRAJ GIST`, plus externally adjudicated protonation/tautomer benchmarks (`pK_a`/Protoss/PropKa).
- **Phase V4 (Physical Linux & Sustained Tablet Hardware Acceptance):** Physical Linux desktop (Wayland/X11, NVIDIA/Mesa), sustained iPadOS/Android tablet QA, cross-OS bit-reproducibility, and external unaided laboratory reproduction.
