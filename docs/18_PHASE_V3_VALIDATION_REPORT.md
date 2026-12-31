# KITE Studio `v1.0.0-beta.3` — Preregistered External Scientific Validation Report (Phase V3)

- **Report Date:** 2026-12-31
- **Preregistered Protocol:** [`docs/17_PHASE_V3_VALIDATION_PROTOCOL.md`](17_PHASE_V3_VALIDATION_PROTOCOL.md) *(locked at commit `22669c1` prior to execution)*
- **Frozen Software Under Test:** KITE Studio **`v1.0.0-beta.3`** (`git tag v1.0.0-beta.3`, commit `3606c19`) — **zero modifications** to `crates/` during Phase V3 data collection
- **Host & Independent Reference Environment:** Apple Silicon `arm64`, macOS · Isolated Python `3.11.18` audit environment (`Meeko 0.9.0`, `PROPKA 3.5.1`, `MDTraj 1.11.1`, `OpenMM 8.6.1` OpenCL, `PDBFixer 1.12.0`, `RDKit 2026.9.3`, `PoseBusters 0.7.1`, `NumPy 2.4.6`, `SciPy 1.17.1`)
- **Archived Public Artifacts (100% Public RCSB PDB & Open Metrics, Zero Licensed Coordinates):**
  - [`fixtures/validation_phase_v3/study_v3_1_meeko_propka_pka.json`](../fixtures/validation_phase_v3/study_v3_1_meeko_propka_pka.json)
  - [`fixtures/validation_phase_v3/study_v3_2_mdtraj_hbonds.json`](../fixtures/validation_phase_v3/study_v3_2_mdtraj_hbonds.json)
  - [`fixtures/validation_phase_v3/study_v3_3_openmm_hydrosite_gist.json`](../fixtures/validation_phase_v3/study_v3_3_openmm_hydrosite_gist.json)

---

## Executive Scorecard (Phase V3 Headline Results)

| Study | External Benchmark & Denominator | Independent Reference Standard | Verified `v1.0.0-beta.3` Outcome | Key Finding / Qualification Gate |
| --- | --- | --- | --- | --- |
| **V3.1A** | **Receptor PDBQT Parity** (`N = 25` public RCSB crystal receptors, **`51,998`** matched heavy atoms) | Official **`Meeko 0.9.0`** (`mk_prepare_receptor.py`) | **Exact AD4 Type: `99.75%`** (`51,866/51,998`); **Excl. symmetric `HIS` `HID/HIE` swap: `99.93%`** (`51,960/51,998`); **Polar `HD` Count: `99.80%`** (**`99.98%`** excl. `HIS` swap) | **Passes `≥ 99.0%` gate** across `25/25` receptors with **0 unexplained mismatches** (`94` `HIS` tautomer swaps, `28` `CYS:SG` `S` vs `SA`, `10` `HIS:ND1` `HIP/HID`, `1` N-term `CYS:N`) |
| **V3.1B** | **Protein Residue Titration** (`N = 30` crystal proteins, **`2,276`** titratable residues at `pH 7.4`) | Official **`PROPKA 3.5.1`** (`pH = 7.4`) | **Whole Protein: `98.95%`** (`2,252/2,276`: `LYS`/`ARG`/`CYS`/`TYR` `100.0%`, `ASP` `98.6%`, `GLU` `97.5%`, `HIS` `96.6%`); **Active Pocket (`< 6 Å`): `92.44%`** (`159/172`) | Quantifies exact microenvironment boundary: `7.56%` (`13/172`) of pocket residues show shifted `pKa` (`GLU 75.0%`, `HIS 84.0%`, `ASP 92.7%`, e.g. HIV-1 protease `1HSG B:ASP25` `pKa 9.06`) → use `CrystalAsIs` when catalytic shifts matter |
| **V3.1C** | **Ligand `pH 7.4` Ionization** (`N = 50` FDA drugs & medchem chemotypes) | Published Experimental Aqueous `pKa` (CRC / Avdeef / DrugBank) | **Overall: `45 / 50` (`90.0%`)**; **Clear (`\|pKa − 7.4\| ≥ 1`): `37 / 41` (`90.2%`)**; **Borderline (`6.4–8.4`): `8 / 9` (`88.9%`)** | **Passes `≥ 90%` gate**; all `5` misses come from `3` documented acidic bioisostere classes (5-substituted tetrazoles `Losartan`/`Valsartan`, heteroaryl sulfonamides `Sulfamethoxazole`/`Acetazolamide`, vinylogous acid `Warfarin`) |
| **V3.2** | **Multi-Frame MD H-Bond Occupancy** (`3 × 1,001`-frame real GROMACS trajectories + `3HTB` demo) | **`MDTraj 1.11.1`** (`≤ 3.5 Å` heavy-atom reference + explicit-H Baker–Hubbard `H···A ≤ 2.5 Å, ≥ 120°`) | **vs `MDTraj ≤ 3.5 Å`:** `r = 0.9809` (`CA1`), **`0.99999`** (`CA2_2fou`), `0.9838` (`CA2_Hcy`), `common MAE = 0.02–0.43 pp`; **vs Explicit-H Baker–Hubbard:** `CA1` `MAE 0.90 pp`, `CA2_Hcy` **`r = 0.9789` (`MAE 2.52 pp`)** | **Actionable finding surfaced on `CA2_2fou`:** `kite-md` treated ligand sulfonamide `S=O` (`O2`, zero attached H) as both donor and acceptor (`GLU106 OE1–O2 = 99.6%` vs Baker–Hubbard `0%`), directly motivating explicit-H donor gating in `kite-md` |
| **V3.3** | **Real Explicit-Solvent Hydrated MD & `HydroSite md_gist`** (`N = 6` apo crystal pockets, `22.8k–56.0k` atoms, `200` TIP3P frames each, **`103`** predicted sites) | **`OpenMM 8.6.1`** (`amber14` + `TIP3P`) + Independent NumPy/SciPy GIST (Kozachenko–Leonenko `−TΔS` + Amber/TIP3P `ΔE_sw`) + Blind Crystal `HOH` | **`ΔG` vs Ref `(ΔE_sw − TΔS_KL)`: `ρ = +0.8015`** (`101` sites); **`ΔH` vs `ΔE_sw`: `ρ = +0.7141`**; **`−TΔS` vs Ref KL: `r = +0.7411` (`ρ = +0.6551`)**; **Occupancy: `r = +0.7508`**; **Blind `HOH`: `3/5 (60%) ≤ 2.0 Å`** (`2HYY 0.149 Å`, `1HSG W301 1.035 Å`); **`379–1,013 ms`/pocket** | First real explicit-solvent MD validation of pure-Rust `HydroSite md_gist`: sub-second streaming execution (`≤ 1.01 s` for up to `17,074` waters × `120` frames) with strong rank concordance (`ρ = 0.80`) against full Amber/TIP3P + Kozachenko–Leonenko GIST |

---

## Study V3.1 — Receptor PDBQT Parity (`Meeko 0.9.0`), Protein Titration (`PROPKA 3.5.1`) & Experimental Ligand `pKa`

### 1.1 Receptor PDBQT Parity vs Official `Meeko 0.9.0` (`25/25` Receptors, `51,998` Heavy Atoms)

All `25` public RCSB receptors were prepared identically from stripped heavy-atom protein chains by KITE Studio `v1.0.0-beta.3` (`receptor-prep-v3-hnet`, `PhysiologicalPh74`) and official `Meeko 0.9.0` (`mk_prepare_receptor.py`). Every matched heavy atom (`51,998` total) was compared by `(chain, res_seq, res_name, atom_name)`:

- **Exact AD4 atom type match:** `51,866 / 51,998` (**`99.7461%`**); excluding symmetric neutral histidine `HID` vs `HIE` tautomer swaps (`47` residues = `94` atoms): **`51,960 / 51,998` (`99.9269%`)**.
- **Exact attached polar-`HD` count match:** `51,893 / 51,998` (**`99.7981%`**); excluding symmetric `HIS` tautomer swaps: **`51,987 / 51,998` (`99.9788%`)**.
- **Complete root-cause accounting of all `132` AD4 differences (`0` unexplained):**
  1. `HIS` neutral tautomer (`HID` vs `HIE`): `94` atoms (`47` residues).
  2. `CYS:SG` (`S` vs `SA`): `28` disulfide-bridged cysteines (`CYX`) correctly detected geometrically by KITE's `receptor_prep.rs` (`SG–SG 1.60–2.35 Å`) as non-thiol `S` (`0` polar H), whereas Meeko typed them `SA` because the cleaned input PDBs omitted `SSBOND` headers *(AutoDock Vina's empirical scoring function assigns identical radii/weights to `S` and `SA`)*.
  3. `HIS:ND1` (`N` vs `NA`): `10` salt-bridge-stabilized histidines assigned `HIP` by KITE's discrete H-bond network optimizer (`receptor_prep.rs`) vs Meeko's default `HIE`.
- **Partial-charge note:** Receptor partial-charge correlation vs Meeko templates is `r = 0.5269` (`MAE = 0.1451 e`) because KITE uses compact pure-Rust template charges while Meeko assigns Amber/Gasteiger receptor templates; **AutoDock Vina `v1.2.7` empirical docking (`--scoring vina` / `vinardo`) does not use PDBQT partial charges** (charges affect only legacy AutoDock4 electrostatics).

### 1.2 Protein Residue Titration vs Official `PROPKA 3.5.1` (`N = 30` Proteins, `2,276` Titratable Residues at `pH 7.4`)

| Residue Class | Whole-Protein Concordance (`N = 30`) | Active-Site Pocket (`< 6.0 Å`) Concordance | Median `\|ΔpKa\|` Shift (Whole) | Scientific Takeaway |
| --- | --- | --- | --- | --- |
| **`LYS`** | **`100.00%`** (`434 / 434`) | **`100.00%`** (`18 / 18`) | `0.26` | Canonical `+1` always matches PROPKA |
| **`ARG`** | **`100.00%`** (`350 / 350`) | **`100.00%`** (`20 / 20`) | `0.36` | Canonical `+1` always matches PROPKA |
| **`CYS`** | **`100.00%`** (`145 / 145`) | **`100.00%`** (`13 / 13`) | `1.19` | Neutral `-SH` matches PROPKA (Zn-bound thiolates excluded) |
| **`TYR`** | **`100.00%`** (`264 / 264`) | **`100.00%`** (`31 / 31`) | `1.04` | Neutral `-OH` matches PROPKA |
| **`ASP`** | `98.62%` (`428 / 434`) | `92.68%` (`38 / 41`) | `0.55` | `3` buried catalytic shifts (incl. HIV-1 protease `1HSG B:ASP25` `pKa 9.06`, `1HVR A:ASP25` `pKa 9.11`, `1W1P A:ASP142` `pKa 11.76`) |
| **`GLU`** | `97.51%` (`430 / 441`) | `75.00%` (`18 / 24`) | `0.56` | `6` buried/H-bonded active-site carboxylates (`1ABE E14`, `1ACJ E199`, `1OQ5 E106`, `1R55 E346`, `1W1P E144`, `1XDN E159`) |
| **`HIS`** | `96.63%` (`201 / 208`) | `84.00%` (`21 / 25`) | `0.58` | `4` positively shifted histidines (`2HYY H361` `7.51`, `1IEP H361` `7.64`, `1OWE H54` `7.47`, `1XM6 H234` `8.84`) |
| **ALL (`7` classes)** | **`98.95%`** (`2,252 / 2,276`) | **`92.44%`** (`159 / 172`) | — | Fixed-template `PhysiologicalPh74` is reliable for bulk screening; for catalytic dyads / buried carboxylates, pre-protonate externally and select `CrystalAsIs` |

### 1.3 Ligand `pH 7.4` Ionization vs Experimental Aqueous `pKa` (`N = 50`)

- **Overall accuracy:** **`45 / 50` (`90.0%`)** — clears the `≥ 90.0%` gate.
  - Clear non-borderline compounds (`|pKa − 7.4| ≥ 1.0`): **`37 / 41` (`90.2%`)** (`10/10` carboxylic acids, `12/12` aliphatic/piperazine amines, `3/3` guanidines/amidines, `7/7` weak heteroaromatic bases, `3/3` zwitterions).
  - Borderline compounds (`pKa ∈ [6.4, 8.4]`): **`8 / 9` (`88.9%`)**.
- **All `5` mismatches (transparently scoped):** `Losartan` & `Valsartan` (acidic 5-substituted tetrazole bioisostere, `pKa 4.7–5.5`), `Sulfamethoxazole` (heteroaryl sulfonamide, `pKa 5.7`), `Warfarin` (4-hydroxycoumarin vinylogous acid, `pKa 5.1`), and borderline `Acetazolamide` (`pKa 7.2`).

---

## Study V3.2 — `kite-md` Multi-Frame H-Bond Occupancy vs `MDTraj 1.11.1`

| Trajectory (`kite-md` vs `MDTraj 1.11.1`) | Frames (`Explicit H`) | vs `MDTraj ≤ 3.5 Å` (`common MAE` / `union r`) | vs `MDTraj` Explicit-H Baker–Hubbard (`pair MAE` / `r`) | Diagnostic Finding |
| --- | --- | --- | --- | --- |
| **`CA1_2foy_Rep2`** (`md_sample`) | `1,001` (`Yes`) | **`0.15 pp`** / **`r = 0.9809`** | **`0.90 pp`** (`GLN92 14.0% vs 12.9%`, `THR199 11.6% vs 10.9%`) | Exact match across all 6 top contacts (`≤ 1.1 pp` vs Baker–Hubbard) |
| **`CA2_2fou_Rep1`** (`md_sample`) | `1,001` (`Yes`) | **`0.02 pp`** / **`r = 0.99999`** | `36.76 pp` (`r = 0.2429`) | **Actionable bug found:** `GLU106 OE1` (acceptor) ↔ sulfonamide `S=O` `O2` (acceptor, `0` attached H, `2.84 Å`) counted `99.6%` in heavy-atom mode vs `0%` in explicit-H Baker–Hubbard |
| **`CA2_DL_Homocysteine_Rep1`** (`md_sample`) | `1,001` (`Yes`) | **`0.43 pp`** / **`r = 0.9838`** | **`2.52 pp`** / **`r = 0.9789`** | Strong explicit-H agreement (`ASP175 OD1/OD2`, `GLN92`, `ASN67`) |
| **`3HTB_pocket_demo`** (`fixtures`) | `60` (`No`) | `GLN102 OE1–OAB`: **`100.0%`** exact | N/A (heavy-atom demo) | Heavy-atom antecedent cone (`≥ 90°`) cleanly filters backwards `ALA99 O` contacts (`8.3%` vs `30%` distance-only) |

---

## Study V3.3 — Real Explicit-Solvent Hydrated MD (`OpenMM 8.6.1` TIP3P) & `HydroSite md_gist`

Six diverse apo crystal pockets (`3HTB`, `2HYY`, `4DFR`, `1HSG`, `1STP`, `1ABE`) were simulated in explicit `TIP3P` water (`amber14-all`, `22,770–55,989` atoms, `6,743–17,074` water molecules, `10 kcal/mol/Å²` heavy-solute restraints, `200 ps` / `200` frames on Apple Silicon `OpenCL`) with crystallographic `HOH` stripped beforehand as blind ground truth:

| Target (`Ligand Ref`) | OpenMM System (`TIP3P` Waters) | `HydroSite md_gist` Sites / Runtime (`120` frames) | Blind Crystal `HOH` (`≤ 6 Å`) Recovery (`≤ 1.5 Å` / `≤ 2.0 Å`) |
| --- | --- | --- | --- |
| **`3HTB`** (`JZ4`, hydrophobic cavity) | `34,700` atoms (`10,674` waters) | `1` site (`654 ms`) | `0 / 0` (dry hydrophobic cavity) |
| **`2HYY`** (`STI`, ABL1 kinase) | `45,096` atoms (`13,588` waters) | `24` sites (`857 ms`) | **`1 / 1`** / **`1 / 1`** (**`0.149 Å`**!) |
| **`4DFR`** (`MTX`, DHFR cleft) | `22,770` atoms (`6,743` waters) | `24` sites (`379 ms`) | `0 / 0` |
| **`1HSG`** (`MK1`, HIV-1 protease) | `47,036` atoms (`14,608` waters) | `24` sites (`885 ms`) | **`1 / 1`** / **`1 / 1`** (**`1.035 Å`**, iconic flap water `W301`!) |
| **`1STP`** (`BTN`, streptavidin) | `28,626` atoms (`8,944` waters) | `24` sites (`532 ms`) | `0 / 0` |
| **`1ABE`** (`ARA`, closed clamshell) | `55,989` atoms (`17,074` waters) | `6` sites (`1,013 ms`) | `0 / 3` / `1 / 3` *(occluded cavity limits 200 ps bulk ingress)* |
| **Pooled (`6` pockets, `103` sites)** | `234,217` total atoms | **`379–1,013 ms`/pocket** | **`2/5 (40.0%) ≤ 1.5 Å` · `3/5 (60.0%) ≤ 2.0 Å`** |

### Independent Reference GIST Correlation Across `101` Audited Hydration Sites (`OpenMM` + NumPy/SciPy)

| `HydroSite md_gist` Quantity | Independent Reference Standard | Pooled Correlation (`N = 101` sites) |
| --- | --- | --- |
| **Site Occupancy** (`0.50 Å` peak voxel) | Independent PBC-unwrapped `1.0 Å` sphere occupancy / `g(r)` | **`Pearson r = +0.7508`** (`Spearman ρ = +0.6931`) |
| **Entropy Penalty (`−TΔS`)** | Exact 1st-NN Kozachenko–Leonenko `−TΔS_trans + −TΔS_orient` (`SO(3)/C₂ᵥ`) | **`Pearson r = +0.7411`** (`Spearman ρ = +0.6551`; `ρ_trans = +0.6567`) |
| **Enthalpy (`ΔH`)** | Exact Amber14/TIP3P solute–water Coulomb + LJ energy (`ΔE_sw`) | **`Spearman ρ = +0.7141`** |
| **Net Free Energy (`ΔG`)** | Reference `ΔE_sw + (−TΔS_KL)` | **`Spearman ρ = +0.8015`** |

> **Transparent Calibration Boundary:** `HydroSite md_gist` streams heavy-oxygen positions in `< 1.0 s` without computing full water–water pair PME energies (`ΔE_ww`), approximating bulk desolvation via local burial and neighbor density. Its **`ρ = +0.8015`** rank agreement against explicit Amber14/TIP3P `ΔE_sw + (−TΔS_KL)` validates its utility as a fast interactive hydration triage tool (`Beta`), while remaining distinct from multi-nanosecond AmberTools `CPPTRAJ GIST` absolute `ΔG` calculations.

---

## Actionable Engineering Findings Surfaced by Phase V3 & Post-V3 Verification (`v1.0.0-beta.4`)

1. **Explicit-H Donor Gating & `D–H···A ≥ 120°` in `kite-md` (`crates/kite-md/src/analysis.rs`):** Implemented and verified on the exact same `3 × 1,001`-frame GROMACS trajectories — eliminated the `CA2_2fou` `GLU106 OE1 ↔ LIG O2 (S=O)` false positive (`99.6% → 0%`), lifting `CA2_2fou` Baker–Hubbard concordance from `r = 0.2429` (`MAE 36.76 pp`) to **`r = 0.9723` (`MAE 4.03 pp`, `TP=3/FP=0/FN=0`)**, `CA2_DL_Homocysteine` to **`r = 0.9998` (`MAE 0.67 pp`, `TP=1/FP=0/FN=0`)**, and `CA1_2foy` to **`MAE 0.10 pp`**, while preserving heavy-atom antecedent-cone fallback (`3HTB_pocket_demo` `GLN102 = 100.0%`).
2. **Canonical Aromatic-Bond Hashing & `StrictRdkitMurcko` Mode (`crates/kite-studio-core/src/enrichment.rs`):** Added `MurckoScaffoldMode::{StrictRdkitMurcko, PrunedExocyclic}` with Kekulé-invariant aromatic bond hashing (`tag = 4`) and exocyclic double-bond retention matching `RDKit 2026.09.3` `Chem.MurckoDecompose` — verified across **all 15 LIT-PCBA active sets (`N = 10,033` molecules)**: exact `+0` scaffold-count match on `10 / 15` targets (including `ESR1_ago`: **`12/12`**, `MAPK1`: **`281/281`** strict and **`279/279`** pruned-exocyclic, `KAT2A`: `167/167`, `GBA`: `120/120`, `ESR1_ant`: `70/70`) and **`7,360 / 7,387` (`99.63%`)** pooled agreement vs 2D non-isomeric RDKit `MurckoScaffold`.
3. **Macrocycle Torsion, E/Z `1–4` DG Bounds & Steric Refinement (`crates/kite-studio-core/src/conformer3d.rs`):** Added `Staggered3` `sp³–sp³` macrocycle torsions, gentle `s-trans` amide/ester preference (`w = 3.5` alongside planar `w = 18.0`), explicit `E/Z` `1–4` Distance Geometry bounds + `count_flipped_ez_bonds` ranking, multi-compactness bias spectrum (`[0.68..1.50]`), and strengthened `d ≥ 4` soft-core vdW repulsion (`weight = 160.0`), lifting the `30` RCSB atomic-resolution X-ray macrocycle benchmark to **`30 / 30 (100.0%)` official `PoseBusters 0.7.1` valid** (`3SU0/TSV` steric clash resolved, `30/30` zero chirality inversions, median RMSD improved `1.6269 → 1.6197 Å`, `23/30 = 76.7% ≤ 2.0 Å`, `102.5 ms/mol` = `3.9×` faster than RDKit `ETKDGv3 + MMFF94s`).
4. **Disulfide & Histidine `receptor_prep.rs` Verification:** Audit confirmed that all `28` `CYS:SG` (`S` vs `SA`) and `10` `HIS:ND1` differences vs stripped-PDB Meeko were intentional geometric disulfide (`CYX`) and H-bond-optimized `HIP` upgrades rather than typing bugs (`0` unexplained mismatches across `51,998` heavy atoms).
