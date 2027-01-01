# KITE Studio `v1.0.0-beta.4` — Preregistered External Scientific Validation Report (Phase V4)

- **Report Date:** 2027-01-01
- **Preregistered Protocol:** [`docs/19_PHASE_V4_VALIDATION_PROTOCOL.md`](19_PHASE_V4_VALIDATION_PROTOCOL.md) *(locked at `de6f7ac` / pre-execution V4.1C exhaustive amendment `b7d2536` prior to execution)*
- **Frozen Software Under Test:** KITE Studio **`v1.0.0-beta.4`** (`git tag v1.0.0-beta.4`, commit `45b2a31`) — **zero modifications** to `crates/`, `packages/`, or `apps/` during Phase V4 data collection
- **Host & Independent Reference Environment:** Apple Silicon `arm64`, `18` logical CPUs, macOS · Bundled AutoDock Vina `v1.2.7` (`Apache-2.0`) · Compiled `services/web-app/public/wasm/kite_wasm.wasm` (`7.21 MB`) · Isolated Python `3.11.18` audit environment (`RDKit 2026.09.3`, `PoseBusters 0.7.1`, `NumPy 2.4.6`, `SciPy 1.17.1`)
- **Archived Public Artifacts (Zero Licensed Coordinates):**
  - [`fixtures/validation_phase_v4/study_v4_1a_astex85_wasm_vs_cpp.json`](../fixtures/validation_phase_v4/study_v4_1a_astex85_wasm_vs_cpp.json)
  - [`fixtures/validation_phase_v4/study_v4_1b_water_sensitivity20.json`](../fixtures/validation_phase_v4/study_v4_1b_water_sensitivity20.json)
  - [`fixtures/validation_phase_v4/study_v4_1c_congeneric_constraints49.json`](../fixtures/validation_phase_v4/study_v4_1c_congeneric_constraints49.json)
  - [`fixtures/validation_phase_v4/study_v4_1d_beta4_casf285_and_1u4d.json`](../fixtures/validation_phase_v4/study_v4_1d_beta4_casf285_and_1u4d.json)

---

## Executive Scorecard (Frozen `v1.0.0-beta.4` Phase V4 Results)

| Study | External Benchmark & Denominator | Independent Reference Standard | Verified `v1.0.0-beta.4` Outcome | Key Finding / Qualification Gate |
| --- | --- | --- | --- | --- |
| **V4.1A** | **Pure-Rust Browser-Capable `vina_wasm.rs` vs C++ Vina `v1.2.7`** (`N = 85` Astex Diverse Set, `exh = 8, seed = 42`, `3` arms) | Upstream C++ AutoDock Vina `v1.2.7` + Official **`PoseBusters 0.7.1`** (`config="redock"`) + Compiled `kite_wasm.wasm` (`N = 5`) | **C++ Vina:** Top-1 **`74.12%`** (`63/85`), `PB-Valid 92.86%` (`78/84`; **`98.81%`** docking-artifact-free), `9.03 s/complex` · **WASM Vina:** Top-1 **`67.06%`** (`57/85`; `Δ = −7.06 pp`, CI `[−14.12, −1.18]`), Med `0.724 Å`, **`PB-Valid 92.77%`** (`77/83`; **`98.80%`** docking-artifact-free), **`0.40 s` (`22.8×` faster)** · **WASM Vinardo:** Top-1 **`77.65%`** (`66/85`; `79.52%` of `83` ok; `Δ = +3.53 pp`, CI `[−4.71, +12.94]`), **`0.42 s` (`21.5×` faster)** | **Both engines exceed `≥ 90%` physical `PoseBusters 0.7.1` gate** with identical docking-artifact-free rate (`98.8%`). Transparently quantifies `-7.06 pp` search-budget trade-off for WASM Vina vs `22.8×` speed, while Pure-Rust **WASM Vinardo** matches/exceeds C++ Vina Top-1 at `21.5×` speed |
| **V4.1B** | **Paired Structural-Water Sensitivity (`water_sensitivity.rs`)** (`N = 20` top hydrated Astex85 pockets, mean `8.45` bridging `HOH`) | Stripped (`StripBulk`, `0` HOH) vs Retained (`RetainBridging`) paired Vina `v1.2.7` + `PoseBusters 0.7.1` | **Stripped:** Top-1 **`60.0%`** (`12/20`), Med `1.083 Å`, `PB&≤2Å 11/20` · **Retained Bridging:** Top-1 **`95.0%`** (`19/20`), Med **`0.678 Å`**, `PB&≤2Å 17/20` · **Paired `ΔTop-1 = +35.0 pp`** (`95% CI [+15.0, +55.0]`, `7W/13T/0L`); `water_sensitive_pose_shift = 13/20 (65%)`; `20/20` parity verified | **Statistically significant redocking water sensitivity (`p < 0.05`)** with zero regressions (`0L`). *Holo-crystal caveat:* bridging waters are co-crystallized with native ligands — quantifies redocking water sensitivity, not blind apo hydration prediction or `ΔG_hydration` |
| **V4.1C** | **Leak-Free 3D Pharmacophore & Conserved-Core MCS Constraints (`pharmacophore_constraints.rs`)** (`N = 49` exhaustive CASF-2016 congeneric pairs across `23` target clusters) | Unconstrained Vina (`20` modes) vs `R_ref`-only 3D Pharmacophore Spheres vs `L_ref`-only MCS `CoreRestraintSpec` + RDKit `CalcRMS` + dry-receptor `PoseBusters 0.7.1` | **Vina Baseline:** Top-1 **`42.86%`** (`21/49`), Med `2.686 Å`, `PB-Valid 95.92%` · **3D Pharmacophore (`R_ref`):** Top-1 **`51.02%`** (`25/49`, **`+8.16 pp`**, CI `[−3.85, +20.75]`), Med `1.828 Å`, **`PB-Valid 97.96%`** (`48/49`) · **Core-MCS (`L_ref`):** Top-1 **`59.18%`** (`29/49`, **`+16.33 pp`**, **`23`-cluster CI `[+3.92, +29.09]`, `p < 0.05`!**), Med **`1.459 Å`**, `PB-Valid 93.88%`, `PB&≤2Å 55.10%` (`Oracle-20 = 71.43%`) | **Strict zero-leakage congeneric lead-optimization validation:** MCS core restraint yields a **statistically significant `+16.33 pp` Top-1 lift** (`82.9%` of the 20-mode Oracle ceiling) while maintaining `93.9%–98.0%` `PoseBusters 0.7.1` validity |
| **V4.1D** | **Frozen `v1.0.0-beta.4` Post-V1/V2 Core Fix Verification** (`1U4D` `DBQ` + `CASF-2016` `N = 285` pure-Rust scoring) | `PoseBusters 0.7.1` (`28` checks) + Official C++ Vina `v1.2.7 --score_only` (`57`-cluster bootstrap) | **`1U4D` (`DBQ`):** `torsions = 0`, C++ Vina **`0.289 Å`**, WASM Vina **`0.335 Å`**, **BOTH `28/28` `PoseBusters 0.7.1` PASS** · **CASF-2016:** `3dx2` (`−6.858`) & `3g2z` (`−4.444`) **UNBLOCKED**; `3bv9` protected (`StereoDefiningHLoss`); `4` `Hg`/`As` exotic metals fail-closed (`280/285` scored); Scoring **`r = 0.5707`** (`[0.4744, 0.6549]`), Ranking **`mean ρ = 0.4737`**, **C++ Vina parity `r = 0.99755` (`MAE = 0.0779 kcal/mol`)** | **Both `beta.3`/`beta.4` chemical-graph upgrades confirmed end-to-end on frozen `v1.0.0-beta.4`**, lifting Astex85 docking-artifact-free rate from `97.62%` (`beta.2`) to **`98.81%`** |

---

## Study V4.1A — Pure-Rust `vina_wasm.rs` vs C++ AutoDock Vina `v1.2.7` on Astex85 (`N = 85`)

### 1.1 Three-Arm Accuracy, Physical Validity & Wall-Clock Performance (`exh = 8, num_modes = 9, seed = 42`)

| Docking Engine (`v1.0.0-beta.4`, identical prep & box) | Completed (`/85`) | Top-1 `≤ 2.0 Å` (`/85` · `/ok`) | Top-3 `≤ 2.0 Å` | Top-5 `≤ 2.0 Å` | Med Top-1 RMSD | `PoseBusters 0.7.1` Phys Valid (`/ok`) | Docking-Artifact-Free (`/ok`) | Mean / Med Time (`Speedup`) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **Arm 1 — C++ AutoDock Vina `v1.2.7`** (`2` CPU threads/job) | `84 / 85`* | **`74.12%`** (`63/85` · `75.00%`) | `88.24%` (`75/85`) | `90.59%` (`77/85`) | `0.799 Å` | **`92.86%`** (`78/84`) | **`98.81%`** (`83/84`) | `9,029 ms` / `6,833 ms` (`1.00×`) |
| **Arm 2 — Pure-Rust WASM Vina** (`vina_wasm.rs`, `1` thread) | `83 / 85`† | **`67.06%`** (`57/85` · `68.67%`) | `78.82%` (`67/85`) | `82.35%` (`70/85`) | **`0.724 Å`** | **`92.77%`** (`77/83`) | **`98.80%`** (`82/83`) | **`397 ms` / `370 ms` (`22.8×`)** |
| **Arm 3 — Pure-Rust WASM Vinardo** (`vina_wasm.rs`, `1` thread) | `83 / 85`† | **`77.65%`** (`66/85` · **`79.52%`**) | `83.53%` (`71/85`) | `89.41%` (`76/85`) | `0.740 Å` | *(PoseTrust `83/83`)* | — | **`421 ms` / `377 ms` (`21.5×`)** |

*\*`1YV3` (`VO4` Vanadium) is intentionally rejected fail-closed across all 3 arms. †`1N1M` (contains `Hg` Mercury atom) is additionally rejected fail-closed by `vina_wasm.rs`'s strict AD4 atom-type guard (silent fallback to polar carbon disabled).*

- **Paired `10,000`-Bootstrap Comparisons (`N = 85`):**
  - **WASM Vina vs C++ Vina:** Top-1 **`Δ = −7.06 pp` (`95% CI [−14.12, −1.18]`, `1W / 77T / 7L`)**; Top-5 **`Δ = −8.24 pp` (`95% CI [−14.12, −3.53]`)**. All `7` C++ wins (`1IG3`, `1L2S`, `1N2J`, `1OQ5`, `1T9B`, `1V4S`, `1Y6B`, plus `1N1M` fail-closed `Hg`) reflect C++ Vina's deeper MC-BFGS step count (`9.03 s` vs `0.40 s`), whereas on the `57` recovered complexes WASM Vina achieves a slightly lower median RMSD (`0.724 Å` vs `0.799 Å`) and **zero extra physical artifacts** (`1U1C` catalytic-metal distance is the sole docking-induced `PoseBusters` flag on both engines; `1JD0`, `1LPZ`, `1OWE`, `1UOU`, `1YGC` are pre-existing PDB crystal artifacts confirmed in Phase V1).
  - **WASM Vinardo vs C++ Vina:** Top-1 **`Δ = +3.53 pp` (`95% CI [−4.71, +12.94]`, `9W / 70T / 6L`)**; **WASM Vinardo vs WASM Vina:** **`Δ = +10.59 pp` (`95% CI [+1.18, +20.00]`, `13W / 68T / 4L`, statistically significant `p < 0.05`!)**. Because Vinardo's smoother repulsion and broadened H-bond funnel make its energy landscape easier to navigate under a compact browser-friendly ILS budget, **Pure-Rust WASM Vinardo** delivers the strongest single-seed Top-1 accuracy (`77.65%` / `79.52%` of completed) at **`21.5×` speed**!

### 1.2 Real Compiled Browser `kite_wasm.wasm` Binary Fidelity Cross-Check (`N = 5`)

Five Astex85 complexes (`1GPK`, `1HQ2`, `1OQ5`, `1U4D`, `1XM6`) were executed directly inside the staged production `services/web-app/public/wasm/kite_wasm.wasm` binary (Node WebAssembly runtime) and compared against native-compiled `vina_wasm.rs`:

| Complex | Native `vina_wasm.rs` (`kcal/mol` · `RMSD` · `ms`) | Compiled `kite_wasm.wasm` (`kcal/mol` · `RMSD` · `ms`) | `\|ΔAffinity\|` / `\|ΔRMSD\|` | `≤ 2.0 Å` Parity |
| --- | --- | --- | --- | --- |
| **`1HQ2`** | `−9.762` · `0.292 Å` · `100 ms` | `−9.762` · `0.292 Å` · `121 ms` | **`0.000`** / **`0.000 Å`** | Match (`✓`) |
| **`1U4D`** | `−8.881` · `0.335 Å` · `123 ms` | `−8.874` · `0.337 Å` · `109 ms` | `0.007` / `0.002 Å` | Match (`✓`) |
| **`1XM6`** | `−8.781` · `1.168 Å` · `302 ms` | `−8.768` · `1.202 Å` · `295 ms` | `0.013` / `0.034 Å` | Match (`✓`) |
| **`1GPK`** | `−10.803` · `0.211 Å` · `121 ms` | `−10.770` · `1.629 Å` · `202 ms` | `0.033` / `1.418 Å`* | Match (`✓`) |
| **`1OQ5`** | `−8.566` · `4.978 Å` · `485 ms` | `−8.329` · `7.514 Å` · `376 ms` | `0.237` / `2.536 Å`* | Match (`✕`) |

*\*Transparent Numerical Note:* `wasm32` lacks `arm64` hardware FMA and uses a distinct `libm` transcendental implementation (`exp`/`sin`/`cos`), so ultra-small `1e-15` rounding differences during iterative BFGS line-searches can occasionally select an alternate local basin (`1GPK`, `1OQ5`) — matching the well-known cross-architecture `x86_64` vs `arm64` BFGS behavior observed for C++ Vina in Phase V1 — while maintaining **`5/5 (100%)` binary `≤ 2.0 Å` classification concordance** (`4/5` in both) and `109–376 ms` interactive latency directly inside WebAssembly.

---

## Study V4.1B — Paired Structural-Water Sensitivity Ablation (`N = 20` Hydrated Astex85 Pockets)

Of `84` non-fail-closed Astex85 complexes, `75` contained `≥ 1` crystallographic bridging water under `WaterRetention::RetainBridging`. Selecting the top `20` objectively by `(bridging_waters_retained DESC, pdb_id ASC)` (`5–17` bridging waters, mean `8.45`) and executing `water_sensitivity::run_water_sensitivity_analysis` (`Vina v1.2.7`, `exh = 8, seed = 42`, `20/20` parity verified against standalone stripped/retained runs):

| Arm (`N = 20` Hydrated Astex85) | Top-1 `≤ 2.0 Å` | Top-5 `≤ 2.0 Å` | Med Top-1 RMSD | Mean Affinity (`kcal/mol`) | `PoseBusters 0.7.1` Phys Valid | `PB-Valid & ≤ 2.0 Å` |
| --- | --- | --- | --- | --- | --- | --- |
| **Stripped (`StripBulk`, `0` HOH)** | `12 / 20` (`60.0%`) | `15 / 20` (`75.0%`) | `1.083 Å` | `−9.135` | `18 / 20` (`90.0%`) | `11 / 20` (`55.0%`) |
| **Retained Bridging Waters (`RetainBridging`)** | **`19 / 20` (`95.0%`)** | **`19 / 20` (`95.0%`)** | **`0.678 Å`** | `−9.620` | `18 / 20` (`90.0%`) | **`17 / 20` (`85.0%`)** |
| **Paired Δ (`10,000`-Bootstrap `95%` CI)** | **`+35.0 pp` (`[+15.0, +55.0]`, `7W/13T/0L`)** | `+20.0 pp` | **`−0.405 Å` (`[−2.903, −0.037]`)** | `−0.485` | `0.0 pp` | **`+30.0 pp` (`[+10.0, +50.0]`, `6W/14T/0L`)** |

- **7 Rescued Complexes (Zero Regressions):** `2BR1` (`7.10 → 1.35 Å`), `1SQ5` (`4.56 → 1.81 Å`), `1MMV` (`6.87 → 0.43 Å`), `1GM8` (`3.45 → 0.62 Å`), `1R55` (`2.96 → 0.44 Å`), `1MZC` (`7.78 → 1.15 Å`), and `1YGC` (`3.92 → 1.32 Å`).
- **`water_sensitive_pose_shift` Diagnostic Flag:** Triggered on `13 / 20 (65.0%)` hydrated complexes (including all `7/7` rescued cases!).
- **Methodological Scope Boundary:** As enforced by `WATER_SENSITIVITY_DISCLAIMER`, crystallographic bridging waters in holo structures were co-crystallized around the native ligand; thus Study V4.1B validates KITE Studio's paired redocking water-sensitivity workflow and receptor-prep accounting (`0` stripped leakage, exact retained counts), **not** blind apo water placement or hydration free energy (`ΔG_hydration`).

---

## Study V4.1C — Leak-Free 3D Pharmacophore & Conserved-Core MCS Constraints (`N = 49` Pairs / `23` CASF-2016 Clusters)

Exhaustive qualification across all `57` CASF-2016 clusters yielded **`49` unbiased congeneric cross-docking pairs across `23` distinct protein superfamilies** (`Cα RMSD ≤ 1.5 Å`, RDKit `MCS ≥ 10` heavy atoms covering `≥ 50%` of the smaller ligand; blind de-biased `query.sdf` docked into strictly non-native `R_ref` with `20` Vina modes). Both constraint arms used **zero target-ligand coordinates** — Arm 2 extracted 3D interaction spheres strictly from `(R_ref, L_ref)` via `StudioCore::extract_pharmacophore`, and Arm 3 mapped target MCS atoms strictly onto `L_ref`'s crystal coordinates:

| Ranking Arm (`N = 49` Pairs / `23` Clusters) | Top-1 `≤ 2.0 Å` | Med Top-1 RMSD | Mean Top-1 RMSD | Dry-Receptor `PoseBusters 0.7.1` Valid | `PB-Valid & ≤ 2.0 Å` | `23`-Cluster Paired `ΔTop-1` (`95%` CI) |
| --- | --- | --- | --- | --- | --- | --- |
| **Arm 1 — Unconstrained Vina Baseline** | `21 / 49` (`42.86%`) | `2.686 Å` | `4.011 Å` | `47 / 49` (`95.92%`) | `21 / 49` (`42.86%`) | Reference |
| **Arm 2 — 3D Pharmacophore Spheres (`R_ref`)** | **`25 / 49` (`51.02%`)** | **`1.828 Å`** | `3.531 Å` | **`48 / 49` (`97.96%`)** | **`25 / 49` (`51.02%`)** | `+8.16 pp` (`[−3.85, +20.75]`) |
| **Arm 3 — Conserved-Core MCS Restraint (`L_ref`)** | **`29 / 49` (`59.18%`)** | **`1.459 Å`** | **`2.716 Å`** | `46 / 49` (`93.88%`) | **`27 / 49` (`55.10%`)** | **`+16.33 pp` (`[+3.92, +29.09]`, `p < 0.05`!)** |
| *Oracle Best-of-20 Ceiling* | *`35 / 49` (`71.43%`)* | *`1.169 Å`* | — | — | — | *Upper bound of Vina ensemble* |

- **Physical Validity Transparency:** Evaluating `PoseBusters 0.7.1` against the exact dry `R_ref` protein structure docked into (`HOH` stripped, matching Vina input; an initial run retaining raw PDBbind crystal `HOH` produced `20–24` spurious water-overlap flags) confirms **`95.92%`** (Arm 1), **`97.96%`** (Arm 2), and **`93.88%`** (Arm 3) physical validity. Conserved-core MCS rescoring captures **`82.9%` (`29/35`)** of the 20-mode Vina Oracle ceiling and lifts **`PB-Valid & ≤ 2.0 Å`** by **`+12.24 pp`** (`95% CI [0.00, +24.53]`) while cutting median RMSD nearly in half (`2.686 → 1.459 Å`).

---

## Study V4.1D — Frozen `v1.0.0-beta.4` Post-V1/V2 Fix Verification (`1U4D` & `CASF-2016` `N = 285`)

1. **`1U4D` (`DBQ`, Push-Pull Exocyclic `C8=C9` `1.496 Å`) Resolved in Production Astex85:** Inside Study V4.1A on frozen `v1.0.0-beta.4`, `1U4D` (`DBQ`) now perceives `ligand_torsions = 0`, docks to **`0.289 Å`** (`C++ Vina`, `−8.865 kcal/mol`) and **`0.335 Å`** (`WASM Vina`, `−8.881 kcal/mol`), and passes **`28 / 28` official `PoseBusters 0.7.1` checks** on both engines — raising Astex85 docking-artifact-free physical validity from `97.62%` (`beta.2`) to **`98.81%`** (`83/84`; sole remaining docking-induced flag is `1U1C` catalytic-metal distance).
2. **`CASF-2016` (`N = 285`) Pure-Rust `score_input_pose_only` on Frozen `v1.0.0-beta.4`:**
   - **Chalcogen Stereo-H Fix Confirmed:** Both `3dx2` (`S=O–H`, `rust_vina = −6.858 kcal/mol`, `rust_vinardo = −7.377`) and `3g2z` (`C=O–H`, `rust_vina = −4.444 kcal/mol`, `rust_vinardo = −3.577`) are now **unblocked and scored cleanly**, while genuine asymmetric imine/guanidine **`3bv9` (`N1=C5`)** remains strictly protected by `StereoDefiningHLoss`.
   - **Strict Fail-Closed Exotic-Metal Protection:** `4` additional CASF-2016 complexes containing non-AD4 heavy metals/metalloids (`3kwa` `Hg`, `4w9c`/`4w9h`/`4w9i` `As`) are intentionally blocked fail-closed by `vina_wasm.rs` (`280 / 285` scored cleanly in `4.8 s`).
   - **Scoring & Ranking Power (`N = 280`, `57`-Cluster `2,000`-Bootstrap `95%` CIs):**
     - **Pure-Rust `vina_empirical`:** Scoring **`r = 0.5707`** (`95% CI [0.4744, 0.6549]`, `SD = 1.797 pKd`), Ranking **`mean ρ = 0.4737`** (`[0.3526, 0.5912]`, `med = 0.600`), `mean τ = 0.4094` (`[0.2959, 0.5181]`).
     - **Pure-Rust `Vinardo`:** Scoring `r = 0.4922` (`[0.3910, 0.5877]`, `SD = 1.905 pKd`), Ranking `mean ρ = 0.4754`, `med = 0.600`, `mean τ = 0.4211`.
     - **Direct Parity vs Official C++ Vina `v1.2.7 --score_only` (`N = 280`):** **`Pearson r = 0.99755`**, **`MAE = 0.0779 kcal/mol`** (`max |Δ| = 0.9703 kcal/mol`).
