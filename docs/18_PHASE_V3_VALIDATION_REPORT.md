# KITE Studio `v1.0.0-beta.3` — Preregistered External Scientific Validation Report (Phase V3) & `v1.0.0-beta.4` Post-V3 Verification

- **Report Date:** 2026-12-31 *(Post-V3 `v1.0.0-beta.4` verification addendum & fixture reconciliation: 2027-01-01)*
- **Preregistered Protocol:** [`docs/17_PHASE_V3_VALIDATION_PROTOCOL.md`](17_PHASE_V3_VALIDATION_PROTOCOL.md) *(locked at commit `22669c1` prior to execution)*
- **Frozen Software Under Test (Phase V3 Baseline):** KITE Studio **`v1.0.0-beta.3`** (`git tag v1.0.0-beta.3`, commit `3606c19`) — **zero modifications** to `crates/` during Phase V3 data collection
- **Host & Independent Reference Environment:** Apple Silicon `arm64`, macOS · Isolated Python `3.11.18` audit environment (`Meeko 0.9.0`, `PROPKA 3.5.1`, `MDTraj 1.11.1`, `OpenMM 8.6.1` OpenCL, `PDBFixer 1.12.0`, `RDKit 2026.9.3`, `PoseBusters 0.7.1`, `NumPy 2.4.6`, `SciPy 1.17.1`)
- **Archived Public Artifacts (100% Public RCSB PDB & Open Metrics, Zero Licensed Coordinates):**
  - Frozen `v1.0.0-beta.3` Phase V3:
    - [`fixtures/validation_phase_v3/study_v3_1_meeko_propka_pka.json`](../fixtures/validation_phase_v3/study_v3_1_meeko_propka_pka.json)
    - [`fixtures/validation_phase_v3/study_v3_2_mdtraj_hbonds.json`](../fixtures/validation_phase_v3/study_v3_2_mdtraj_hbonds.json)
    - [`fixtures/validation_phase_v3/study_v3_3_openmm_hydrosite_gist.json`](../fixtures/validation_phase_v3/study_v3_3_openmm_hydrosite_gist.json)
  - Post-V3 `v1.0.0-beta.4` Verification (separate post-fix artifact):
    - [`fixtures/validation_phase_v3/post_v3_beta4_verification.json`](../fixtures/validation_phase_v3/post_v3_beta4_verification.json)

---

## Executive Scorecard (Frozen `v1.0.0-beta.3` Phase V3 Results)

| Study | External Benchmark & Denominator | Independent Reference Standard | Verified `v1.0.0-beta.3` Outcome | Key Finding / Preregistered Gate Status |
| --- | --- | --- | --- | --- |
| **V3.1A** | **Receptor PDBQT Parity** (`N = 25` public RCSB crystal receptors, **`51,998`** matched heavy atoms) | Official **`Meeko 0.9.0`** (`mk_prepare_receptor.py`) | **Pooled Exact AD4 Type: `99.75%`** (`51,866/51,998`; per-receptor min `1LPZ = 98.37%`); **Excl. symmetric `HIS` `HID/HIE` swap: `99.93%`** (`51,960/51,998`); **Pooled Polar `HD` Count: `99.80%`** (`51,893/51,998`; **`99.98%`** excl. `HIS` swap) | **Passes pooled `≥ 99.0%` gate** across `25/25` receptors with **0 unexplained mismatches** (`132` AD4 diffs = `94` `HIS` swaps + `28` `CYS:SG` geometric `CYX` + `10` `HIS:ND1` `HIP`; `105` HD diffs = `94` `HIS` swaps + `10` `HIS:ND1` `HIP` + `1` N-term `CYS:N`) |
| **V3.1B** | **Protein Residue Titration** (`N = 30` crystal proteins, **`2,276`** titratable residues at `pH 7.4`) | Official **`PROPKA 3.5.1`** (`pH = 7.4`) | **Whole Protein: `98.95%`** (`2,252/2,276`: `LYS`/`ARG`/`CYS`/`TYR` `100.0%`, `ASP` `98.6%`, `GLU` `97.5%`, `HIS` `96.6%`); **Active Pocket (`< 6 Å`): `92.44%`** (`159/172`) | Evaluates fixed-template neutral-`HIS` baseline against `PROPKA 3.5.1` (production `receptor_prep.rs` also performs local H-bond `HIP` promotion). Quantifies `7.56%` (`13/172`) active-pocket `pKa` shifts (`1HSG B:ASP25` `pKa 9.06`) → convey external protonation via explicit Amber/CHARMM residue labels (`ASH`/`GLH`/`HID`/`HIE`/`HIP`/`HSD`/`HSE`/`HSP`) honored in `v1.0.0-beta.4` |
| **V3.1C** | **Ligand `pH 7.4` Ionization** (`N = 50` FDA drugs & medchem chemotypes) | Published Experimental Aqueous `pKa` (CRC / Avdeef / DrugBank) | **Overall: `45 / 50` (`90.00%`)**; **Clear (`\|pKa − 7.4\| ≥ 1`): `37 / 41` (`90.24%`)**; **Borderline (`6.4–8.4`): `8 / 9` (`88.89%`)** *(Excl. exact `pKa = 7.4` `50:50` tie `Phenobarbital`: **`44 / 49 = 89.80%`**)* | **Meets `90.0%` inclusive (`45/50`), borderline (`89.80%`) excluding exact `7.4` tie**; all `5` misses come from `3` documented acidic bioisostere classes (`Losartan`/`Valsartan` tetrazoles, `Sulfamethoxazole`/`Acetazolamide` heteroaryl sulfonamides, `Warfarin`) |
| **V3.2** | **Multi-Frame MD H-Bond Occupancy** (`3 × 1,001`-frame real GROMACS trajectories + `3HTB` demo) | **`MDTraj 1.11.1`** (`≤ 3.5 Å` heavy-atom reference + explicit-H Baker–Hubbard `H···A ≤ 2.5 Å, ≥ 120°`) | **vs `MDTraj ≤ 3.5 Å` (pair-level):** `union r = 0.9809` (`CA1`), `1.0000` (`CA2_2fou`), `0.9838` (`CA2_Hcy`), `common MAE = 0.023–0.430 pp` (`union ≥ 5% MAE = 0.050–1.748 pp`); **vs Explicit-H Baker–Hubbard:** `CA1` `MAE 0.90 pp`, `CA2_Hcy` `r = 0.9789` (`MAE 2.52 pp`), `CA2_2fou` `r = 0.2429` (`MAE 36.76 pp`) | **Preregistered residue-level `r ≥ 0.99` gate: Partial / Not established on `v1.0.0-beta.3`** *(4 protein–ligand trajectories evaluated; the 6 V3.3 OpenMM runs were apo pockets without ligands)*. Surfaced real `CA2_2fou` acceptor–acceptor bug (`GLU106 OE1–O2 = 99.6%` vs Baker–Hubbard `0%`), fixed & verified in `v1.0.0-beta.4` |
| **V3.3** | **Real Explicit-Solvent Hydrated MD & `HydroSite md_gist`** (`N = 6` apo crystal pockets, `22.8k–56.0k` atoms, `200` TIP3P frames each, **`103`** predicted sites / **`101`** complete-ref sites) | **`OpenMM 8.6.1`** (`amber14` + `TIP3P`) + Independent NumPy/SciPy GIST (Kozachenko–Leonenko `−TΔS` + Amber/TIP3P `ΔE_sw`) + Blind Crystal `HOH` (`n = 5`) | **`ΔG` vs `(ΔE_sw − TΔS_KL)` (`N = 101`): `ρ = +0.8015`**; **`ΔH` vs `ΔE_sw` (`N = 101`): `ρ = +0.7141`**; **`−TΔS` vs Ref KL (`N = 101`): `r = +0.7411` (`ρ = +0.6551`)**; **Site Occupancy (`N = 103`): vs sphere occ `r = +0.7508` (`ρ = +0.7563`), vs voxel density `r = +0.7683` (`ρ = +0.6931`)**; **Blind `HOH`: `3/5 (60%) ≤ 2.0 Å`** (`2HYY 0.149 Å`, `1HSG W301 1.035 Å`); **`379–1,013 ms`/pocket** | **Preliminary thermodynamic ranking validated (`ρ = 0.80`)** across `6` short restrained TIP3P simulations (`379–1,013 ms`/pocket for up to `17,074` waters × `120` frames). **Preregistered raw voxel-density `g_ratio r ≥ 0.98` gate and random-sphere recovery baseline remain unverified** (`HydroSiteReport` exposes clamped site `occupancy` rather than raw voxel `g_ratio`) |

---

## Study V3.1 — Receptor PDBQT Parity (`Meeko 0.9.0`), Protein Titration (`PROPKA 3.5.1`) & Experimental Ligand `pKa`

### 1.1 Receptor PDBQT Parity vs Official `Meeko 0.9.0` (`25/25` Receptors, `51,998` Heavy Atoms)

All `25` public RCSB receptors were prepared identically from stripped heavy-atom protein chains by KITE Studio `v1.0.0-beta.3` (`receptor-prep-v3-hnet`, `PhysiologicalPh74`) and official `Meeko 0.9.0` (`mk_prepare_receptor.py`). Every matched heavy atom (`51,998` total) was compared by `(chain, res_seq, res_name, atom_name)`:

- **Pooled exact AD4 atom type match:** `51,866 / 51,998` (**`99.7461%`**, per-receptor minimum `1LPZ = 98.365%`); excluding symmetric neutral histidine `HID` vs `HIE` tautomer swaps (`47` residues = `94` atoms): **`51,960 / 51,998` (`99.9269%`)**.
- **Pooled exact attached polar-`HD` count match:** `51,893 / 51,998` (**`99.7981%`**); excluding symmetric `HIS` tautomer swaps: **`51,987 / 51,998` (`99.9788%`)**.
- **Complete root-cause accounting (`0` unexplained):**
  - **`132` AD4 type differences:**
    1. `HIS` neutral tautomer (`HID` vs `HIE`): `94` atoms (`47` residues).
    2. `CYS:SG` (`S` vs `SA`): `28` disulfide-bridged cysteines (`CYX`) correctly detected geometrically by KITE's `receptor_prep.rs` (`SG–SG 1.60–2.35 Å`) as non-thiol `S` (`0` polar H), whereas Meeko typed them `SA` because the cleaned input PDBs omitted `SSBOND` headers *(AutoDock Vina's empirical scoring function assigns identical radii/weights to `S` and `SA`)*.
    3. `HIS:ND1` (`N` vs `NA`): `10` salt-bridge-stabilized histidines assigned `HIP` by KITE's discrete H-bond network optimizer (`receptor_prep.rs`) vs Meeko's default `HIE`.
  - **`105` polar-`HD` count differences:** `94` neutral `HIS` tautomer swaps, `10` `HIS:ND1` (`HIP` `1` vs `HIE` `0`), and `1` N-terminal `CYS:N` (`1` vs `3` protonated N-terminus `-NH3+`).
- **Partial-charge note:** Receptor partial-charge correlation vs Meeko templates is `r = 0.5269` (`MAE = 0.1451 e`) because KITE uses compact pure-Rust template charges while Meeko assigns Amber/Gasteiger receptor templates; **AutoDock Vina `v1.2.7` empirical docking (`--scoring vina` / `vinardo`) does not use PDBQT partial charges** (charges affect only legacy AutoDock4 electrostatics).

### 1.2 Protein Residue Titration vs Official `PROPKA 3.5.1` (`N = 30` Proteins, `2,276` Titratable Residues at `pH 7.4`)

> **Benchmark Scope Note:** V3.1B compares KITE's fixed-template `PhysiologicalPh74` canonical baseline (neutral `HIS`, deprotonated `ASP`/`GLU`, protonated `LYS`/`ARG`) directly against `PROPKA 3.5.1` at `pH 7.4`. Production `receptor_prep.rs` additionally promotes salt-bridge-stabilized histidines to `HIP` (`10` residues in V3.1A). Median `|ΔpKa|` shifts below are reconciled verbatim against [`study_v3_1_meeko_propka_pka.json`](../fixtures/validation_phase_v3/study_v3_1_meeko_propka_pka.json).

| Residue Class | Whole-Protein Concordance (`N = 30`) | Active-Site Pocket (`< 6.0 Å`) Concordance | Median `\|ΔpKa\|` Shift (Whole / Pocket) | Scientific Takeaway |
| --- | --- | --- | --- | --- |
| **`LYS`** | **`100.00%`** (`434 / 434`) | **`100.00%`** (`18 / 18`) | `0.27` / `0.51` | Canonical `+1` always matches PROPKA |
| **`ARG`** | **`100.00%`** (`350 / 350`) | **`100.00%`** (`20 / 20`) | `0.34` / `0.59` | Canonical `+1` always matches PROPKA |
| **`CYS`** | **`100.00%`** (`145 / 145`) | **`100.00%`** (`13 / 13`) | `2.93` / `2.74` | Neutral `-SH` matches PROPKA (Zn-bound thiolates excluded) |
| **`TYR`** | **`100.00%`** (`264 / 264`) | **`100.00%`** (`31 / 31`) | `1.28` / `2.86` | Neutral `-OH` matches PROPKA |
| **`ASP`** | `98.62%` (`428 / 434`) | `92.68%` (`38 / 41`) | `0.46` / `0.97` | `3` buried catalytic shifts (incl. HIV-1 protease `1HSG B:ASP25` `pKa 9.06`, `1HVR A:ASP25` `pKa 9.11`, `1W1P A:ASP142` `pKa 11.76`) |
| **`GLU`** | `97.51%` (`430 / 441`) | `75.00%` (`18 / 24`) | `0.34` / `0.97` | `6` buried/H-bonded active-site carboxylates (`1ABE E14`, `1ACJ E199`, `1OQ5 E106`, `1R55 E346`, `1W1P E144`, `1XDN E159`) |
| **`HIS`** | `96.63%` (`201 / 208`) | `84.00%` (`21 / 25`) | `0.52` / `1.01` | `4` positively shifted histidines (`2HYY H361` `7.51`, `1IEP H361` `7.64`, `1OWE H54` `7.47`, `1XM6 H234` `8.84`) |
| **ALL (`7` classes)** | **`98.95%`** (`2,252 / 2,276`) | **`92.44%`** (`159 / 172`) | — | Fixed-template `PhysiologicalPh74` is reliable for bulk screening; for shifted catalytic dyads/carboxylates, assign explicit Amber/CHARMM residue names (`ASH`/`GLH`/`HID`/`HIE`/`HIP`/`HSD`/`HSE`/`HSP`/`CYM`/`LYN`) |

> **Important Receptor Protonation Workflow Note (`v1.0.0-beta.4`):** Heavy-atom receptor staging (`crates/kite-studio-core/src/apex/prep.rs`) strips raw PDB hydrogen atom coordinates and rebuilds polar `HD` atoms from canonical residue templates. Simply adding explicit `H` coordinates to an `ASP`/`GLU` residue and choosing `CrystalAsIs` does **not** protonate `OD2`/`OE2`; instead, convey externally computed `PROPKA`/`PDB2PQR` states using explicit Amber/CHARMM residue names (`ASH`, `GLH`, `HID`/`HSD`, `HIE`/`HSE`, `HIP`/`HSP`, `CYM`, `LYN`), which `receptor_prep.rs` (`v1.0.0-beta.4`) honors directly across both `CrystalAsIs` and `PhysiologicalPh74` (or use `AcidicPh55` for globally protonated acidic pockets).

### 1.3 Ligand `pH 7.4` Ionization vs Experimental Aqueous `pKa` (`N = 50`)

- **Overall accuracy:** **`45 / 50` (`90.00%`)** counting exact-boundary `Phenobarbital` (`pKa = 7.4`) as neutral (`0`) — **excluding the `50:50` equilibrium tie: `44 / 49` (`89.80%`)**; **scoring the tie as a miss: `44 / 50` (`88.00%`)** *(sensitivity reported transparently since preregistered protocol `docs/17` did not pre-specify exact `pKa = 7.4` tie-breaking)*.
  - **Clear non-borderline compounds (`|pKa − 7.4| ≥ 1.0`, `N = 41`):** **`37 / 41` (`90.24%`)** — `10/10` carboxylic acids, `9/9` aliphatic/piperazine amines, `3/3` guanidines/amidines, `7/7` weak heteroaromatic bases, `2/2` zwitterions (`Ciprofloxacin`, `Phenylalanine`), `6/6` neutral/phenolic/primary-sulfonamide controls (`Phenol`, `Acetaminophen`, `Celecoxib`, `Acyclovir`, `Simvastatin`, `Apixaban`), and `4` misses (`Losartan`, `Valsartan`, `Sulfamethoxazole`, `Warfarin`).
  - **Borderline compounds (`pKa ∈ [6.4, 8.4]`, `N = 9`):** **`8 / 9` (`88.89%`)** — `4/4` aliphatic/piperazine amines (`Lidocaine`, `Imatinib`, `Oseltamivir`, `Sitagliptin`), `1/1` zwitterion (`Lisinopril`), `2/2` weak bases (`Trimethoprim`, `Imidazole`), `1/1` exact-tie barbiturate (`Phenobarbital`, `pKa = 7.4`, counted neutral), and `1` miss (`Acetazolamide`, `pKa = 7.2`).
- **All `5` mismatches (transparently scoped):** `Losartan` & `Valsartan` (acidic 5-substituted tetrazole bioisostere, `pKa 4.7–5.5`), `Sulfamethoxazole` (heteroaryl sulfonamide, `pKa 5.7`), `Warfarin` (4-hydroxycoumarin vinylogous acid, `pKa 5.1`), and borderline `Acetazolamide` (`pKa 7.2`).

---

## Study V3.2 — `kite-md` Multi-Frame H-Bond Occupancy vs `MDTraj 1.11.1` (Frozen `v1.0.0-beta.3`)

> **Denominator & Scope Disclosure:** Four protein–ligand trajectories were evaluated (`3 × 1,001`-frame real GROMACS trajectories + `3HTB` demo; the `6` OpenMM trajectories in Study V3.3 were apo crystal pockets containing no ligand, so protein–ligand H-bond evaluation did not apply). Two pair-level MAE definitions are archived in [`study_v3_2_mdtraj_hbonds.json`](../fixtures/validation_phase_v3/study_v3_2_mdtraj_hbonds.json): `common_pair_mae` averages `|occ_kite − occ_mdtraj|` over all pairs observed (`> 0%`) in both methods (`0.153 pp` on `CA1`), whereas `union_pair_mae` averages over the union of pairs `≥ 5%` in either method (`0.409 pp` across the `11` displayed `CA1` pairs). The preregistered residue-level `r ≥ 0.99` gate was **not established** across all datasets on `v1.0.0-beta.3`.

| Trajectory (`kite-md` vs `MDTraj 1.11.1`) | Frames (`Explicit H`) | vs `MDTraj ≤ 3.5 Å` (`common MAE` / `union ≥5% MAE` / `union r`) | vs `MDTraj` Explicit-H Baker–Hubbard (`pair MAE` / `r`) | Diagnostic Finding |
| --- | --- | --- | --- | --- |
| **`CA1_2foy_Rep2`** (`md_sample`) | `1,001` (`Yes`) | `0.153 pp` / `0.409 pp` / `r = 0.9809` | **`0.90 pp`** (`GLN92 14.0% vs 12.9%`, `THR199 11.6% vs 10.9%`) | Close agreement across top contacts (`≤ 1.1 pp` vs Baker–Hubbard) |
| **`CA2_2fou_Rep1`** (`md_sample`) | `1,001` (`Yes`) | `0.023 pp` / `0.050 pp` / **`r = 1.0000`** | `36.76 pp` (`r = 0.2429`) | **Actionable bug found:** `GLU106 OE1` (acceptor) ↔ sulfonamide `S=O` `O2` (acceptor, `0` attached H, `2.84 Å`) counted `99.6%` in heavy-atom mode vs `0%` in explicit-H Baker–Hubbard |
| **`CA2_DL_Homocysteine_Rep1`** (`md_sample`) | `1,001` (`Yes`) | `0.430 pp` / `1.748 pp` / `r = 0.9838` | **`2.52 pp`** / **`r = 0.9789`** | Strong explicit-H agreement (`ASP175 OD1/OD2`, `GLN92`, `ASN67`) |
| **`3HTB_pocket_demo`** (`fixtures`) | `60` (`No`) | `GLN102 OE1–OAB`: **`100.0%`** exact | N/A (heavy-atom demo) | Heavy-atom antecedent cone (`≥ 90°`) cleanly filters backwards `ALA99 O` contacts (`8.3%` vs `30%` distance-only) |

---

## Study V3.3 — Real Explicit-Solvent Hydrated MD (`OpenMM 8.6.1` TIP3P) & `HydroSite md_gist`

Six diverse apo crystal pockets (`3HTB`, `2HYY`, `4DFR`, `1HSG`, `1STP`, `1ABE`) were simulated in explicit `TIP3P` water (`amber14-all`, `22,770–55,989` atoms, `6,743–17,074` water molecules, `10 kcal/mol/Å²` heavy-solute restraints, `200 ps` / `200` frames on Apple Silicon `OpenCL`) with crystallographic `HOH` stripped beforehand as blind ground truth:

| Target (`Ligand Ref`) | OpenMM System (`TIP3P` Waters) | `HydroSite md_gist` Sites / Runtime (`120` frames) | Blind Crystal `HOH` (`≤ 6 Å`) Recovery (`≤ 1.5 Å` / `≤ 2.0 Å`) |
| --- | --- | --- | --- |
| **`3HTB`** (`JZ4`, hydrophobic cavity) | `34,700` atoms (`10,674` waters) | `1` site (`654 ms`) | `0 / 0` (dry hydrophobic cavity) |
| **`2HYY`** (`STI`, ABL1 kinase) | `45,096` atoms (`13,588` waters) | `24` sites (`857 ms`) | **`1 / 1`** / **`1 / 1`** (**`0.149 Å`**) |
| **`4DFR`** (`MTX`, DHFR cleft) | `22,770` atoms (`6,743` waters) | `24` sites (`379 ms`) | `0 / 0` |
| **`1HSG`** (`MK1`, HIV-1 protease) | `47,036` atoms (`14,608` waters) | `24` sites (`885 ms`) | **`1 / 1`** / **`1 / 1`** (**`1.035 Å`**, flap water `W301`) |
| **`1STP`** (`BTN`, streptavidin) | `28,626` atoms (`8,944` waters) | `24` sites (`532 ms`) | `0 / 0` |
| **`1ABE`** (`ARA`, closed clamshell) | `55,989` atoms (`17,074` waters) | `6` sites (`1,013 ms`) | `0 / 3` / `1 / 3` *(hypothesis: occluded cavity may limit 200 ps bulk ingress; untested)* |
| **Pooled (`6` pockets, `103` sites)** | `234,217` total atoms | **`379–1,013 ms`/pocket** | **`2/5 (40.0%) ≤ 1.5 Å` · `3/5 (60.0%) ≤ 2.0 Å`** *(small `n = 5` denominator)* |

### Independent Reference GIST Correlation (`OpenMM` + NumPy/SciPy; Exact Site Denominators Separated)

> **Denominator & Gate Note:** `101` of `103` predicted sites had complete reference GIST values (`2` very-low-occupancy sites had `< 2` water visits inside the `1.0 Å` reference sphere, leaving 1st-NN Kozachenko–Leonenko entropy undefined). No fixed preregistered correlation threshold was set for `−TΔS`/`ΔH`/`ΔG` ranking in `docs/17` (only raw voxel `g_ratio r ≥ 0.98`, marked unverified below).

| `HydroSite md_gist` Quantity | Independent Reference Standard | Site Count (`N`) | Pooled Correlation |
| --- | --- | --- | --- |
| **Site Occupancy** (clamped `[0, 1]`) | Independent PBC-unwrapped `1.0 Å` sphere occupancy | `N = 103` (`N = 101` complete-ref) | **`Pearson r = +0.7508`**, `Spearman ρ = +0.7563` *(`N = 101`: `r = +0.7541`, `ρ = +0.7592`)* |
| **Site Occupancy** (clamped `[0, 1]`) | Independent `0.50 Å` peak voxel density (`g(r)`) | `N = 103` (`N = 101` complete-ref) | **`Pearson r = +0.7683`**, `Spearman ρ = +0.6931` *(`N = 101`: `r = +0.7678`, `ρ = +0.6940`)* |
| **Entropy Penalty (`−TΔS`)** | Exact 1st-NN Kozachenko–Leonenko `−TΔS_trans + −TΔS_orient` (`SO(3)/C₂ᵥ`) | `N = 101` | **`Pearson r = +0.7411`**, `Spearman ρ = +0.6551` (`ρ_trans = +0.6567`) |
| **Enthalpy (`ΔH`)** | Exact Amber14/TIP3P solute–water Coulomb + LJ energy (`ΔE_sw`) | `N = 101` | **`Spearman ρ = +0.7141`** |
| **Net Free Energy (`ΔG`)** | Reference `ΔE_sw + (−TΔS_KL)` | `N = 101` | **`Spearman ρ = +0.8015`** |

> **Transparent Calibration Boundary:** `HydroSite md_gist` streams heavy-oxygen positions in **`379–1,013 ms`/pocket** without computing full water–water pair PME energies (`ΔE_ww`), approximating bulk desolvation via local burial and neighbor density. Its **`ρ = +0.8015`** rank agreement against explicit Amber14/TIP3P `ΔE_sw + (−TΔS_KL)` validates its utility as a fast interactive hydration triage tool (`Beta`) across `6` short restrained simulations, while remaining distinct from multi-nanosecond AmberTools `CPPTRAJ GIST` absolute `ΔG` calculations. Because `HydroSiteReport` outputs clamped site `occupancy` rather than raw voxel `g_ratio`, the preregistered `g_ratio r ≥ 0.98` gate and random-sphere recovery baseline remain **unverified** in this pass.

---

## Post-V3 Engineering Fixes & Archived Verification (`v1.0.0-beta.4`)

All post-V3 improvements below were independently audited and verified against archived observations in [`fixtures/validation_phase_v3/post_v3_beta4_verification.json`](../fixtures/validation_phase_v3/post_v3_beta4_verification.json) (separate from the frozen `v1.0.0-beta.3` Phase V3 fixtures above):

1. **Per-Residue & Chemically Informed Explicit-H H-Bond Gating in `kite-md` (`crates/kite-md/src/{analysis.rs,topology.rs}`):** Added per-residue (Protein/Nucleic-separated) and per-ligand-instance explicit-H gating (`N/O–H ≤ 1.30 Å`, `S–H ≤ 1.45 Å`, `D–H···A ≥ 120°`, broken-PBC `hd_len ≤ 1.8 Å` guard), CHARMM/Amber protonation aliases (`HSD`/`HSE`/`HSP`/`ASH`/`GLH`/`CYX`), `CYS:SG` inclusion in `protein_polar_indices`, precomputed `(donor, acceptor)` tables, and chemically informed ligand acceptor rules (rejecting oxidized sulfonyl/sulfoxide `S`, planar carboxamide `N`, and planar conjugated `[nH]`/`[nH+]` while preserving pyramidal `sp³` sulfonamide `NH2` lone pairs). Re-evaluated on the exact same `3 × 1,001`-frame GROMACS trajectories: eliminated `CA2_2fou` `GLU106 OE1 ↔ LIG O2 (S=O)` (`99.6% → 0%`), lifting `CA2_2fou` Baker–Hubbard concordance from `r = 0.2429` (`MAE 36.76 pp`) to **`r = 0.9723` (`MAE 4.03 pp`, `TP=3/FP=0/FN=0`)**, `CA2_DL_Homocysteine` to **`r = 0.9998` (`MAE 0.67 pp`, `TP=1/FP=0/FN=0`)**, and `CA1_2foy` to **`MAE = 0.10 pp`**, while preserving heavy-atom fallback (`3HTB_pocket_demo` `GLN102 = 100.0%`).
2. **Hückel Kekulé-Normalized, Charge-Aware `StrictRdkitMurcko` Scaffolds (`crates/kite-studio-core/src/enrichment.rs`):** Added `MurckoScaffoldMode::{StrictRdkitMurcko, PrunedExocyclic}` with 5/6-ring Hückel `4n+2` aromaticity normalization (so explicit Kekulé `C1=CC=CC=C1` matches `c1ccccc1`), formal charge in initial WL-3 colors (`N1CCCCC1 ≠ [NH2+]1CCCCC1`), canonical aromatic bond tag `4`, and exocyclic double-bond retention matching `RDKit 2026.09.3` `Chem.MurckoDecompose` — verified across **all 15 public LIT-PCBA active sets (`N = 10,033` molecules)**: exact `+0` scaffold-count match on **`13 / 15` targets** (`ADRB2 14/14`, `ESR1_ago 12/12`, `ESR1_ant 70/70`, `FEN1 274/274`, `GBA 120/120`, `IDH1 36/36`, `KAT2A 167/167`, `MAPK1 281/281`, `MTORC1 77/77`, `OPRK1 22/22`, `PPARG 20/20`, `TP53 46/46`, `VDR 617/617`) and **`7,379 / 7,387` (`99.89%`)** pooled agreement vs 2D non-isomeric RDKit `MurckoScaffold` *(retaining documented 3-round WL graph-invariant caveats)*.
3. **Exact Blondel–Karplus Torsion Gradients, Ring-Closure E/Z Normalization & 20-Ring Macrocycle Refinement (`crates/kite-studio-core/src/conformer3d.rs`):** Corrected central-atom Blondel–Karplus torsion gradients (`gb`, `gc`; verified against central finite differences across all 12 Cartesian components × 4 torsion kinds to `< 1e-7`), normalized closing-atom SMILES `/` `\` ring-closure stereo signs (rejecting contradictory closures), added post-minimization E/Z Pose Trust validation (with degenerate-torsion failure) and finite-coordinate guards, fixed exact `20`-membered ring perception (`path.len() == max_len` closure), added `Staggered3` + gentle trans-amide/Z-ester torsions, explicit E/Z `1–4` DG bounds, multi-compactness `u64` bias schedule, and `d = 3`/`d ≥ 4` soft-core vdW repulsion (`110`/`180`). Re-evaluated on all `30` RCSB atomic-resolution X-ray macrocycles (rings `12–20`, `seed = 42`, `20` confs): relative to frozen Phase V2 (`docs/16`: `14/30 = 46.7% ≤ 1.5 Å`, median `1.6269 Å`, `23/30 ≤ 2.0 Å`, `29/30` PoseBusters valid, `143.9 ms/mol`), recovery at `≤ 1.5 Å` decreased from `14/30` to **`12/30 (40.0%)`** and median RMSD increased from `1.6269 Å` to **`1.7109 Å`** (mean `1.6681 Å`), while `≤ 2.0 Å` recovery (**`23/30 = 76.67%`**), official `PoseBusters 0.7.1` validity (**`29/30 = 96.67%`**; `3SU0/TSV` steric clash resolved, single remaining clash on 20-ring `3SU6/SU3`), and zero chirality inversions (**`30/30`**) remained unchanged, and mean runtime improved from `143.9` to **`102.8 ms/mol`** (`3.94×` faster than RDKit `ETKDGv3 + MMFF94s`).
4. **Explicit Amber/CHARMM Protonation Label Support in Receptor Prep (`crates/kite-studio-core/src/receptor_prep.rs`):** Confirmed all `28` `CYS:SG` (`S` vs `SA`) and `10` `HIS:ND1` (`N` vs `NA`) differences vs stripped-PDB Meeko were intentional geometric disulfide (`CYX`) and H-bond-optimized `HIP` upgrades, and added explicit `ASH`, `GLH`, `HSD`, `HSE`, `HSP`, `CYM`, and `LYN` handling across both `CrystalAsIs` and `PhysiologicalPh74` with dedicated unit coverage.
