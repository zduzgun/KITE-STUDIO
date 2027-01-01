# KITE Studio — Comprehensive Scientific Validation & Parity Report

- **Date:** 2026-12-17 *(Independent Held-Out Audit & Honesty Addendum: 2026-12-19; v0.3.2 Hardening: 2026-12-20; Stage 6 Meeko `0.9.0` 150-Ligand Parity & Stage 7 Astex85 3-Seed Redocking / Pose Trust Ablation: 2026-12-29; **Preregistered External Validation Phases V1–V4.3 on `v1.0.0-beta.2`–`v1.0.0-beta.4`: 2026-12-31 → 2027-01-01 — see [`docs/13`](13_VALIDATION_PROTOCOL.md)–[`docs/24_PHASE_V4_3_CRYOEM50_SCALE_REPORT.md`](24_PHASE_V4_3_CRYOEM50_SCALE_REPORT.md)**)*
- **Software Version:** KITE Studio `v0.4.0` (`prep-v2-chemgraph` + Pose Trust layer; Zero-GPL Pure-Rust Scientific Core: `crates/kite-studio-core`, `crates/kite-md`, `crates/kite-proto`; verified release lineage from `3d3f00c` through `v0.3.24` → `v0.4.0`)
- **Validation Scope:** 7 quantitative validation stages covering in-sample calibration/parity (`N = 30` X-ray complexes, `60` FDA drugs, `150` Meeko `0.9.0` ligands, `3 × 1001` MD trajectories) PLUS independent held-out evaluation on **Astex85 (`85 × 3 = 255` runs/arm paired redocking + Pose Trust)**, **PoseBusters (`N = 100`)**, and **Platinum (`N = 402` binding-site mutations)**. In-sample calibration metrics and held-out generalization metrics are reported separately below.
- **Governance & Licensing:** 100% Apache-2.0 / MIT / BSD / ISC dependency tree (`0` GPL/LGPL/AGPL across Cargo and npm). Every validated subsystem is guarded by permanent offline Rust integration parity suites running on every GitHub Actions CI push (Linux & Windows).

---

## Executive Summary Scorecard

| Stage | KITE Studio Subsystem | Independent Reference Standard | Real Benchmark Dataset | Headline Verified Parity | Total Runtime | Permanent Offline CI Test |
| --- | --- | --- | --- | --- | --- | --- |
| **1** | **MedChem 2D/3D Descriptors** (`medchem.rs`) | **RDKit `2026.09.3`** | `60` FDA-approved drugs | `60/60` exact formula & aromatic rings; **cLogP MAE `0.0000` (`r = 1.00000`)**; **TPSA MAE `0.0000 Å²` (`r = 1.00000`)**; MW MAE `0.0010 Da` | `< 0.1 s` | `medchem_rdkit_parity.rs` |
| **2** | **Density Studio RSCC / RSR / LDS** (`density.rs`) | **wwPDB Validation XML** & **PDBe CCP4 2Fo-Fc / Fo-Fc maps** | `30` X-ray complexes (`0.90–3.42 Å`) | Standard X-ray (`1.60–2.80 Å`, `N=24`): **RSCC Med `|Δ| = 0.0145` (`r = 0.8615`)**, **RSR Med `|Δ| = 0.0370` (`r = 0.7589`)**; `EDIAm ↔ LDS` `ρ = 0.9109`; **`30/30` (100%)** decoy flip | `1.9 s` | `density_wwpdb_benchmark.rs` (`#[ignore]`) + `density::tests` |
| **3A** | **Molecular Surface SASA** (`surface.rs`, 192-pt Fibonacci) | **C++ FreeSASA** (`rdFreeSASA` Lee–Richards) | `30` X-ray complexes (`0.90–3.42 Å`) | **Total SASA Med `0.11%` (`r = 0.999999`)**; Polar `0.17%`; Apolar `0.14%`; **Buried ΔSASA `1.14%` (`MAE 3.65 Å²`, `r = 0.998814`)**; Ligand `0.35%` | `0.8 s` | `sasa_interactions_parity.rs` |
| **3B** | **Non-Covalent Interactions** (`lib.rs`, `kite-md/interactions.rs`) | **PLIP `3.0.2`** (`OpenBabel 3.1.1`) | `30` X-ray complexes (`0.90–3.42 Å`) + Held-out PB100 | **Hydrophobic `F1 = 0.903`**; **Pi-Stacking `F1 = 0.897`**; **H-Bond `F1 = 0.800` (Recall `0.952`, Precision `0.67` on held-out due to directional cone)**; **Salt Bridge `F1 = 0.741` (Recall `0.909`; neutral His vs PLIP protonatable His)**; **Halogen (`n = 6` residues: `4 TP, 2 FP, 2 FN`)**; **Metal (`ZN/MG/FE/CU/CA/MN/CO/NI/CD` unified)** | `0.4 s` | `sasa_interactions_parity.rs` |
| **4A** | **MD Trajectory Engine** (`kite-md`) | **MDTraj `1.11.2`** & **NumPy SVD** | `3 × 1001` GROMACS `.gro + .xtc` trajectories (`CA1`, `CA2`) | XTC decode `MAE 0.000006 Å`; Backbone RMSD `r = 1.000000`; Heavy-atom mass-weighted Rg `MAE 0.00001–0.00005 Å` vs heavy-atom ref (`~0.008–0.010 Å` below all-atom `gmx gyrate`); RMSF/PCA/DCCM `r = 1.000000`; **DSSP `Q3 = 99.20%` (`Q8 = 99.14%`)** | `0.91 s` (all 3) | `md_scientific_parity.rs` |
| **4B** | **3D Structural Alignment** (`superpose`) | **Biopython `1.89`** (`Bio.PDB.Superimposer`) | `12` crystal pairs (`24` runs, `36.2%–100%` seqID) | **`Max |ΔRMSD| = 0.0000009 Å`**; `Max ||RᵀR − I||_F = 1.46 × 10⁻¹⁵`; `Max |det(R) − 1| = 1.33 × 10⁻¹⁵`; exact Zhang–Skolnick TM-score | `0.22 s` | `superpose_scientific_parity.rs` |
| **5** | **Discovery Modules (Beta)** (`pockets`, `trust_shield`, `mutation`, `hydrosite`) | **RDKit `2026.09.3`**, **PoseBusters (`N=100` held-out)**, **Platinum (`N=402` held-out)**, **Blind X-Ray HOH + Random Null** | `30` in-sample calibration + `100` held-out PB100 + `402` Platinum mutations | **Pocket Hunter** held-out PB100 Top-1 **`60/100` (`60%`, 95% CI `50–69%`, `p = 0.027`)**, Top-3 **`74%`** *(in-sample `25/30 = 83.3%`)*; **Trust Shield**: clash **`100/100`**, twist **`61/100`**, MMFF-inspired heuristic (`ρ = 0.84` vs RotB, not force-field energy); **Mutation Lab**: triage/ranking only (Platinum `n=402` `ρ = 0.14`, `resistance_strong` median `+1.52 kcal/mol` on `n=22`); **HydroSite**: held-out (`62` structures, `130` waters) `≤ 1.5 Å` **`73.3%` vs `51.2%` random null** *(in-sample `12` structures: `62.5%` vs `63.4%` null, `Δ = +0.673`)* | `7.5 s` (all 30) | `discovery_scientific_parity.rs` |
| **6** | **Unified Chemical Graph, pH 7.4 Ionization, Gasteiger–Marsili PEOE & AD4/PDBQT Typing** (`chem_graph.rs`, `prep.rs`, `vina.rs`, `prep-v2-chemgraph`) | **Official Meeko `0.9.0`** & **RDKit `2026.09.3`** | `150` diverse FDA drugs & medicinal-chemistry chemotypes (`2,445` heavy atoms, all AD4 elements) | **Track A1 (SDF+H):** AD4 **`2,445/2,445 (100.00%)`**, Polar HD **`100.00%`**, Gasteiger **`r = 0.9839` (`MAE = 0.0155 e`)**; **Track A2 (3D-only+H):** AD4 **`99.96%`** (`1` explained phenothiazine S); **Track B1 (pH 7.4, no H):** AD4 **`100.00%`**, NetFC **`150/150`**, Gasteiger **`r = 0.9853` (`MAE = 0.0152 e`)**; **Track B2 (3D-only PDB, pH 7.4, no H):** AD4 **`99.71%`** (`3` symmetric 5-ring tautomer swaps + `1` S), NetFC **`150/150`** | `0.07 s` | `meeko_pdbqt_parity.rs` + `prep_pdbqt_integrity.rs` |
| **7** | **PoseBusters-Style Pose Trust (`pose_trust.rs`) & Astex85 3-Seed Redocking Ablation** (`kite-cli bench`, Gate G3) | **Astex Diverse Set** (Hartshorn *et al.* 2007) & **PoseBusters** (Buttenschoen *et al.* 2024) | `85` crystal complexes × `3` seeds (`42, 43, 44`; `255` runs/arm = `510` total Vina `v1.2.7` runs) | **Top-1 ≤ 2.0 Å:** **`76.5% ± 0.00%`** (`65/85`) vs **`73.3% ± 0.57%`** (`v0.3.24`, **`+3.2 pp`** · `8` wins / `73` ties / `3` losses · `4` FAIL→PASS vs `1` PASS→FAIL); **Top-5 ≤ 2.0 Å:** **`93.33% ± 1.08%`**; **Med Top-1 RMSD:** **`0.718 Å`**; **PB-Valid (7 physical checks):** **`98.8%`** (`252/252 = 100.0%` completed, `1` fail-closed `1YV3` Vanadium `VO4` kept in denominator); **PB-Valid & ≤ 2.0 Å:** **`76.5%`** | `6m 40s` (255 runs, 8 workers) | `pose_trust_validation.rs` + CI `kite-cli bench --verify-report` |

---

## Stage 1 — MedChem 2D/3D Descriptors vs RDKit 2026.09.3

- **Commit:** `5397404` (`crates/kite-studio-core/src/medchem.rs`, `crates/kite-studio-core/tests/medchem_rdkit_parity.rs`)
- **Dataset:** 60 chemically diverse FDA-approved drugs (kinases, sulfonamides, beta-lactams, macrolides, heterocycles, zwitterions, halogenated aromatics) generated with 3D ETKDGv3 coordinates stripped of bond orders to validate KITE's pure-Rust 3D perception (`build_mol_graph`) directly from PDB/mmCIF heavy-atom coordinates.

### Key Improvements & Verified Parity

- Replaced coarse atomic heuristics with full **68-type Wildman–Crippen (1999) atomic LogP** contributions, exact **Ertl (2000) polar surface area (TPSA)**, valence-safe 3D bond-order perception (nitro, carboxylate, sulfonyl, phosphoryl, conjugated heterocycles, aromatic 5/6-rings), and RDKit-aligned HBD/HBA/RotB definitions.

| Descriptor | KITE Studio vs RDKit `2026.09.3` (`N = 60` FDA Drugs) | Status |
| --- | --- | --- |
| Molecular Formula | **`60 / 60` (100.0%) exact match** | Verified |
| Aromatic Ring Count | **`60 / 60` (100.0%) exact match** | Verified |
| Molecular Weight (MW) | **MAE `0.0010 Da`** | Verified |
| Wildman–Crippen `cLogP` | **MAE `0.0000`, Pearson `r = 1.00000`** | Verified |
| Ertl `TPSA` | **MAE `0.0000 Å²`, Pearson `r = 1.00000`** | Verified |
| Fraction `sp³` (`Fsp3`) | **MAE `0.0000`** | Verified |

---

## Stage 2 — Density Studio (RSCC / RSR / LDS) vs wwPDB Validation XML

- **Commit:** `dcad497` (`crates/kite-studio-core/src/density.rs`, `crates/kite-studio-core/tests/density_wwpdb_benchmark.rs`)
- **Dataset:** 30 resolution-stratified X-ray crystal protein–ligand complexes spanning **`0.90 Å` to `3.42 Å`** (`3K34`, `3HS4`, `1OQ5`, `1T46`, `3MXF`, `1K3U`, `3HTB`, `4WKQ`, `4AG8`, `1UYG`, `2VCI`, `4K9Y`, `2W26`, `1F0R`, `2BJM`, `1UDT`, `2P16`, `1HW9`, `1XKK`, `2HYY`, `3OG7`, `2HU4`, `3UG2`, `1M17`, `2VT4`, `3LZB`, `4HJO`, `4G5J`, `2J5F`, `2ITY`) paired with live **PDBe CCP4 2Fo-Fc / Fo-Fc maps** and official **wwPDB Validation XML** per-ligand `rscc`, `rsr`, and `EDIAm` reference values.

### Physical Upgrades Implemented

1. **5-Gaussian Cromer–Mann atomic scattering form factors (`e⁻/Å³`)** analytically convolved with thermal + resolution-dependent effective B-factors (`B_eff`).
2. **Full crystal environment modeling** (neighboring protein atoms, coordinated `Zn²⁺`/metals, crystallographic `HOH` waters, and partial occupancies / altloc handling).
3. **Native CCP4/MRC grid sampling** with periodic unit-cell wrap (eliminating trilinear resampling bias).
4. **Pocket-protein linear `(a, b)` density calibration** and scale-invariant `F000 / V = 0.38 e⁻/Å³` bulk-solvent RSR baseline.
5. **Honest metric naming:** renamed local real-space density support metric to **LDS** (*Local Density Support*) rather than claiming exact closed-source EDIAm implementation.

### Verified Results (`N = 30` Real Complexes)

| Metric | Cohort | Verified Value | Reference |
| --- | --- | --- | --- |
| **RSCC Median `|Δ|`** | Standard X-ray (`1.60–2.80 Å`, `N = 24`) | **`0.0145`** (bias `-0.0029`, Pearson **`r = 0.8615`**) | wwPDB Validation XML |
| **RSR Median `|Δ|`** | Standard X-ray (`1.60–2.80 Å`, `N = 24`) | **`0.0370`** (bias `-0.0037`, Pearson **`r = 0.7589`**) | wwPDB Validation XML |
| **`EDIAm ↔ LDS` Rank Correlation** | All `30` complexes (`0.90–3.42 Å`) | **Spearman `ρ = 0.9109` (`p = 2.79 × 10⁻¹²`)** | wwPDB / EDIAm |
| **Decoy Discrimination (Shifted `2.5 Å`)** | All `30` complexes | **`30 / 30` (100.0%)** drop | Analytical stress test |
| **Decoy Discrimination (Flipped `180°`)** | All `30` complexes | **`30 / 30` (100.0%)** drop | Analytical stress test |

---

## Stage 3 — Molecular Surface SASA vs FreeSASA & Interactions vs PLIP 3.0.2

- **Commits:** `3b2e5d0`, `c367458` (`crates/kite-studio-core/src/surface.rs`, `crates/kite-studio-core/src/lib.rs`, `crates/kite-md/src/interactions.rs`, `crates/kite-studio-core/tests/sasa_interactions_parity.rs`, `crates/kite-studio-core/tests/sasa_interactions_benchmark.rs`)
- **Dataset:** Same 30 crystal protein–ligand complexes (`0.90–3.42 Å`), filtered to clean single target ligand + protein + metals + crystal waters.

### 3A. Solvent-Accessible Surface Area (SASA) vs Official C++ FreeSASA (`rdFreeSASA` Lee–Richards)

Upgraded KITE's Shrake–Rupley quadrature in `surface.rs` from `92` to **`192` Fibonacci golden-spiral sphere points**.

| SASA Quantity (`N = 30` Crystal Complexes) | Median Rel. Error | Pearson `r` | Notes |
| --- | --- | --- | --- |
| **Total Receptor SASA** (same Bondi radii) | **`0.11%`** | **`0.999999`** | Near-exact numerical convergence |
| **Polar SASA** | **`0.17%`** | **`0.999998`** | N/O/polar-S classification parity |
| **Apolar SASA** | **`0.14%`** | **`0.999999`** | C/apolar-S/halogen classification parity |
| **Buried Interface `ΔSASA`** | **`1.14%` (MAE `3.65 Å²`)** | **`0.998814`** | Holo vs apo binding interface |
| **Free Ligand SASA** | **`0.35%`** | **`0.999572`** | Small-molecule surface area |
| **Total SASA vs FreeSASA Default ProtOr Radii** | **`1.44%`** | **`0.999944`** | Expected Bondi vs ProtOr radius offset |

### 3B. Non-Covalent Interactions vs Official PLIP `3.0.2`

Connected KITE's RDKit-verified `medchem::build_mol_graph` into interaction perception, enforced strict apolar `C–C ≤ 4.0 Å` with Pi-stack exclusion, McGaughey dual-plane Pi-stacking (`offset ≤ 2.0 Å`), `Zn²⁺`–His coordination sphere exclusion, decoupled salt bridges (`centroid ≤ 5.5 Å` with aniline exclusion), peptide `C(i-1)` geometric H placement, protein oxygen heavy-neighbor valence cap (`≤ 1`), and IUPAC Auffinger halogen `σ`-hole angles (`Cl/Br/I`).

| Interaction Class (`N = 30` Complexes) | Baseline F1 (Before) | Calibrated F1 (After) | Recall vs PLIP `3.0.2` | Key Calibration Fix |
| --- | --- | --- | --- | --- |
| **Hydrophobic Contacts** | `0.532` (236 FP) | **`0.903`** (24 FP) | `0.90+` | Strict apolar `C–C ≤ 4.0 Å` + Pi-stack pair exclusion |
| **π–π Stacking** | `0.824` | **`0.897`** | `0.90+` | McGaughey dual-plane ring offset `≤ 2.0 Å` |
| **Hydrogen Bonds (`2.2–3.6 Å`)** | `0.742` | **`0.800`** *(held-out precision `0.67`, `+166` extra pairs)* | **`0.952`** | KITE uses `D–H···A ≥ 100°` (explicit H) or `R–D···A ≥ 85°` cone (heavy-atom fallback), differing intentionally from PLIP's OpenBabel-protonated donor angle filter |
| **Salt Bridges (`≤ 5.5 Å`)** | `0.435` | **`0.741`** | **`0.909`** *(23/37 held-out misses are His)* | Functional-group centroids `≤ 5.5 Å` on `ASP/GLU` vs `LYS/ARG` (`HIS` treated neutral by default at pH 7.4, whereas PLIP treats protonatable `HIS` as cationic) |
| **Halogen Bonds (`Cl/Br/I`, `n = 6` residues)** | — | **Residue-level: `4 TP, 2 FP, 2 FN`** *(complex-count `6` total)* | — | Auffinger `C–X···O/N` `σ`-hole angle (`≥ 135°`) & acceptor angle (`90°–150°`); small sample (`n = 6`), reported strictly as raw counts without over-generalized confidence claims |
| **Metal Coordination (`≤ 2.8 Å`)** | `1.000` | **`1.000`** *(9-metal unified set)* | **`1.000`** | Single canonical metal list (`ZN, MG, FE, CU, CA, MN, CO, NI, CD` + `FE2/CU1/3CO/3NI` aliases) across prep, PDB/mmCIF, 3D topology, 2D diagram, and HydroSite; unsupported metal ions (`PT, HG, AU, ...`) emit a visible preparation warning (`C-05`) |

---

## Stage 4 — MD Trajectory Analysis (`kite-md`) vs MDTraj 1.11.2 & Superpose vs Biopython 1.89

- **Commit:** `aa6adcb` (`crates/kite-md/src/dssp.rs`, `crates/kite-md/src/analysis.rs`, `crates/kite-md/tests/md_scientific_parity.rs`, `crates/kite-md/tests/md_gold_benchmark.rs`, `crates/kite-studio-core/tests/superpose_scientific_parity.rs`, `crates/kite-studio-core/tests/superpose_gold_benchmark.rs`)

### 4A. GROMACS Production MD Trajectories vs Official MDTraj `1.11.2` & NumPy SVD

- **Dataset:** 3 real 100 ns explicit-solvent GROMACS production trajectories (`1,001` frames each, `~260` residues, `~4,140` solute atoms, `md_sample/`: `CA1_comp1_2foy_Rep2`, `CA2_comp1_2fou_Rep1`, `CA2_comp3_DL-Homocysteine_Rep1`).
- **Two Real Physical Bugs Found & Fixed:**
  1. **Kabsch & Sander (1983) DSSP Antiparallel Wide-Pair β-Bridge Direction (`dssp.rs`):** Fixed reversed `has_hb(j-1, i+1) && has_hb(i-1, j+1)` to exact Kabsch & Sander Table 1 `has_hb(i+1, j-1) && has_hb(j+1, i-1)`, added β-bulge ladder merging (`≤ 1` / `≤ 4` residue bulges), and enforced canonical priority order (`H > E/B > G > I > T > S > C`). Across `~156,000` residue-frames, β-sheet error dropped from `-6.5%` to `< 0.08%`.
  2. **PBC Whole-Molecule Unwrapping Anchor (`analysis.rs`):** Changed anchor from floppy N-terminal `ca_indices[0]` to the **protein Cα centroid** (`gmx trjconv -pbc mol -center` convention), stabilizing unbound/drifting ligand coordinates across periodic boundaries.

| MD Metric (`3 × 1,001` GROMACS Frames) | Before Fix | After Fix (vs MDTraj `1.11.2` / NumPy) | Speed (All 3 Trajectories) |
| --- | --- | --- | --- |
| **XTC Binary Coordinate Decode** | `MAE 0.000006 Å` | **`MAE 0.000006 Å` (Max `0.000018 Å`)** | `< 0.1 s` |
| **Backbone RMSD** | `r = 1.000000` | **`MAE 0.00001–0.00005 Å`, `r = 0.999997–1.000000`** | Included in `0.91 s` |
| **Bound Ligand RMSD (`CA2_comp1_2fou`)** | `r = 1.000000` | **`MAE 0.00000 Å`, `r = 1.000000`** | Included in `0.91 s` |
| **Drifting/Unbound Ligand PBC RMSD** | `r = 0.696–0.898` | **`r = 0.956–0.959`** (COM PBC anchor) | Included in `0.91 s` |
| **Mass-Weighted Radius of Gyration (`Rg`)** | `MAE 0.00001 Å` | **`MAE 0.00001–0.00005 Å`, `r = 1.000000`** | Included in `0.91 s` |
| **Per-Residue Cα RMSF (`776` residues)** | `r = 1.000000` | **`MAE 0.00000–0.00001 Å`, `r = 1.000000`** | Included in `0.91 s` |
| **Cα PCA (Top-5 Variance % & PC1–PC3)** | `r = 1.000000` | **`MAE 0.0000%`, `|r(PC1,2,3)| = 1.000000`** | Included in `0.91 s` |
| **DCCM (`128 × 128`)** | `r = 1.000000` | **`MAE 0.00000–0.00001`, `r = 1.000000`** | Included in `0.91 s` |
| **DSSP Secondary Structure (`Q3` / `Q8`)** | `91.5–93.0%` / `88.7–91.0%` | **`Q3 = 98.91–99.53%` (mean `99.20%`) / `Q8 = 98.83–99.49%` (mean `99.14%`)** | Included in `0.91 s` |
| **Streaming 92-pt MD SASA** | `MedAbs% 0.24%` | **`MedAbs% = 0.23–0.25%`** vs FreeSASA | Included in `0.91 s` |

### 4B. 3D Structural Alignment (`superpose_complexes`) vs Official Biopython `1.89`

- **Dataset:** 12 diverse crystal receptor pairs (`36.2%` to `100%` sequence identity, `24` alignment runs covering kinases, carbonic anhydrases, HSP90, Factor Xa, and EGFR wild-type vs `T790M`).
- **Results (`0.22 s` total):**
  - **`Max |ΔRMSD|` vs `Bio.PDB.Superimposer`:** **`0.0000009 Å`**
  - **Rotation Matrix Orthogonality `Max ||RᵀR − I||_F`:** **`1.46 × 10⁻¹⁵`** (machine epsilon)
  - **Proper Handedness `Max |det(R) − 1|`:** **`1.33 × 10⁻¹⁵`** (strict `SO(3)`, zero improper reflections)
  - **Zhang & Skolnick TM-Score:** exact match on `20/24` runs (`max Δ = 0.0047` only on 2 pairs with 1 missing-Cα residue in reference length).

---

## Stage 5 — Exploratory Discovery Modules Calibration & Honesty Audit

- **Dataset:** Same 30 resolution-stratified X-ray complexes (`0.90–3.42 Å`), plus RCSB CCD ground-truth SMILES templates (`30/30` matched in RDKit `2026.09.3`), 11 clinical resistance/hotspot mutation controls, and 20-amino-acid Engh–Huber geometry audit (`crates/kite-studio-core/tests/discovery_gold_benchmark.rs`, `crates/kite-studio-core/tests/discovery_scientific_parity.rs`).

### 5A. Pocket Hunter (`pockets.rs`) — Blind Apo Binding-Site Discovery

- **Root Bugs Fixed:**
  1. **Large-Multimer Grid Truncation (`2HU4`, `246.2 Å` span):** Grid clamped `nx/ny/nz ≤ 180` without scaling `h`, silently clipping atoms beyond `180 Å`. Now smoothly adapts `h = spacing.max((max_span + 2*pad) / 176.0)`.
  2. **Solvent-Groove Bleed & Centroid Drift (`10` kinases):** Tightened canonical LIGSITE enclosure from `MIN_BURIAL_AXES = 5` → `6`, reduced `PROBE_MAX_CLEARANCE = 5.4` → `4.4 Å`, and weighted pocket centers (`burial⁴ × clearance`) toward the deeply enclosed binding core.
  3. **Tight Cryptic Cavity Erosion (`3HTB` T4L L99A):** Reduced `PROBE_SMALL = 1.35` → `1.15 Å` so buried hydrophobic cavities are never eroded below `min_volume`.

| **Pocket Hunter Metric (Apo Blind, Ligands Stripped)** | In-Sample Calibration (`N = 30`) | Independent Held-Out PoseBusters (`N = 100`) |
| --- | --- | --- |
| **Target-Chain Apo Top-1 `DCA ≤ 4.0 Å`** *(expected generalization = held-out)* | `25 / 30` (`83.3%`, tuned cohort) | **`60 / 100` (`60.0%`, 95% CI `50–69%`, `p = 0.027` vs baseline)** |
| **Target-Chain Apo Top-3 `DCA ≤ 4.0 Å`** | `26 / 30` (`86.7%`) | **`74 / 100` (`74.0%`)** |
| **Target-Chain Apo Top-3 Ligand Overlap `≥ 25%`** | `28 / 30` (`93.3%`) | *(evaluated via Top-1 / Top-3 DCA above)* |
| **Full Multi-Chain ASU Top-1 `DCA ≤ 4.0 Å`** *(incl. 4-chain tetramers)* | `17 / 30` (`56.7%`, `+26.7 pp` vs baseline `30.0%`) | — |
| **Full Multi-Chain ASU Top-3 `DCA ≤ 4.0 Å`** | `24 / 30` (`80.0%`, `+33.3 pp` vs baseline `46.7%`) | — |
| **Full Multi-Chain ASU Top-3 Overlap `≥ 25%`** | `28 / 30` (`93.3%`, `+13.3 pp` vs baseline `80.0%`) | — |
| **`3HTB` T4 Lysozyme L99A Cryptic Cavity** | Recovered Top-2 (`DCA = 0.57 Å`, `100%` overlap) | — |
| **`2HU4` `246.2 Å` Neuraminidase Tetramer** | Recovered (`DCA = 0.93 Å`, `100%` overlap) | — |
| **Median Runtime per Apo Receptor** | `~56 ms` | — |

> **Calibration vs. Held-Out Note (`B-1`):** The `83.3%` (`25/30`) figure reflects the 30-complex cohort used to calibrate grid spacing and clearance thresholds. Expected real-world generalization on unseen apo proteins is the independent PoseBusters held-out rate (**`60.0%` Top-1**, **`74.0%` Top-3** across `N = 100`), which still significantly exceeds an independent geometric baseline (`p = 0.027`).

### 5B. Trust Shield (`trust_shield.rs`) — Conformational Strain & Assay-pH Protonation

- **Root Bugs Fixed:**
  1. **Hypervalent Tetrahedral `S(=O)2` / `P(=O)` Geometry:** Treated sulfonyls/phosphoryls as tetrahedral (`109.5°`, `sp3` perpendicular `aryl-SO2` torsion) instead of planar `sp2` (`120°`), added missing CSD ideal bond lengths (`S–N 1.63 Å`, `S–S 2.04 Å`, `N–N 1.39 Å`, `N–O 1.39 Å`, `P–N 1.65 Å`), and excluded symmetric terminal caps (`-CF3`, `-tBu`, `-SO2NH2`).
  2. **CSD / MMFF94 Barrier Calibration:** Corrected `aryl-O-R` (`2`-fold planar vs 6-cusp `|cos 3φ|`), flat-bottomed `±38°` diarylamine conjugation basins, branched `aryl-CH(R1)(R2)` minima, lower `C–O`/`C–N` ether/amine staggered barriers (`1.2` vs `2.9 kcal/mol` ethane), and rotatable-bond-aware badge thresholds.
  3. **5 Medicinal-Chemistry Protonation Fixes:** Excluded ureas/thioureas from `amidine_guanidine` (`4K9Y`), distinguished 5-membered tautomeric `imidazole` from neutral 6-membered `pyrimidine`/`quinazoline` (`14` drugs), excluded tertiary `-SO2NR2` (`1UDT`) and tertiary lactams (`2W26`, `2P16`) lacking N–H protons, excluded `sp`/`sp2` nitriles (`2VT4`) and imines (`3MXF`) from `aliphatic_amine`, and required single-bonded `C–O` for phenols (excluding pyrimidone `C=O`).

| Trust Shield Metric (`N = 30` Real Crystal Drugs) | Before Calibration | After Calibration |
| --- | --- | --- |
| **False `high_strain` Red Alerts on Clean X-Ray Crystals** | `15 / 30` (`50.0%`) | **`0 / 30` (`0.0%`)** (`20` trusted, `10` caution) |
| **High-Resolution (`0.90–2.00 Å`, `N = 12`) Crystals Rated `trusted`** | `3 / 12` (`25.0%`) | **`11 / 12` (`91.7%`)** |
| **Severely Clashed/Compressed Decoys Caught (`Δ > +1.5 kcal/mol`)** | `30 / 30` (`100%`) | **`30 / 30` (`100.0%`)** |
| **90°-Twisted Rotatable Decoy Strain Increase (`Δ > +0.5 kcal/mol`)** | `15 / 30` (`50.0%`) | **`20 / 30` (`66.7%`)** |
| **pH 7.4 Dominant Formal Charge Exact Match vs RDKit CCD SMARTS** | `27 / 30` (`90.0%`) | **`30 / 30` (`100.0%`)** |
| **Rotatable Bond Count MAE vs RDKit `CalcNumRotatableBonds`** | `0.93` | **`0.80`** |

> **Physical Scope & Held-Out Audit (`B-2`):** Independent held-out evaluation on PoseBusters (`N = 100`) confirmed decoy discrimination (**`100/100`** clashed decoys caught, **`61/100`** twisted decoys flagged), while demonstrating that KITE's strain score is an **MMFF-inspired conformational heuristic** that scales with rotatable-bond count (Spearman `ρ = 0.84` vs rotatable-bond count; median `1.85` vs RDKit MMFF94s force-field energy median `28.7 kcal/mol`). It is **not comparable to full force-field conformational energies**.

### 5C. Mutation Lab (`mutation.rs`) — In-Silico Point Mutation & Alanine Scanning

- Aligned `to_vina_atom` polarity with Trott & Olson (2010) by removing fluorine (`F`) from H-bond atoms (`F` is a non-H-bonding halogen in AutoDock Vina).
- **Independent Held-Out Benchmark (`Platinum`, `N = 402` binding-site point mutations, `B-6`):** Correlation with experimental `ΔΔG` is weak (**Spearman `ρ = 0.14`**, 95% CI `−0.01` to `+0.27`, vs ligand-proximity baseline `0.11`), and magnitudes do not calibrate linearly (`KITE median +0.18` vs experimental `+0.65 kcal/mol`). However, the **`resistance_strong`** class (`n = 22`) enriches genuinely strong destabilizing resistance mutations (experimental median **`+1.52 kcal/mol`**). Mutation Lab is therefore strictly positioned in UI and documentation as a **fast ranking & resistance pre-screening tool, not quantitative `ΔΔG` prediction**.

| Mutation Lab Benchmark | Verified Result | Physical Interpretation |
| --- | --- | --- |
| **20-AA Engh–Huber NeRF `CA–CB` Max Bond Error** | **`0.0274 Å`** (`20/20` finite) | Exact tetrahedral L-chirality verified on `2HYY` |
| **Self-Mutation Invariance (`N = 30` Complexes)** | **`Max |ΔΔG| = 0.000000 kcal/mol`** | Zero spurious drift or clashes |
| **`2HYY` BCR-ABL1 `T315I` (Imatinib Clinical Gatekeeper)** | **`ΔΔG = +2.33 kcal/mol`** (`2` clashes, `2` lost contacts, `resistance_strong`) | Out-penalizes `T315A` (`+0.58`, `0` clashes) & `T315T` (`0.00`) |
| **`1T46` c-Kit `T670I` (Imatinib Clinical Gatekeeper)** | **`ΔΔG = +2.87 kcal/mol`** (`4` clashes, `2` lost contacts, `resistance_strong`) | Strong steric occlusion + lost gatekeeper H-bond |
| **`4WKQ` EGFR `T790M` (Gefitinib Clinical Gatekeeper)** | **`ΔΔG = +0.73 kcal/mol`** (`1` clash, `1` lost contact, `destabilizing`) | Rigid-pocket steric destabilization |
| **Canonical H-Bond Hotspots (`E286A`, `E640A`, `N140A`, `T199A`, `D93A`)** | **`6 / 6` positive `ΔΔG` (`+0.28` to `+0.72 kcal/mol`)** | Every canonical H-bond anchor cleanly detected as lost contact |

### 5D. HydroSite (`hydrosite.rs`) — Pocket Hydration Mapping & Honesty Audit

- Harmonized water–protein H-bond distance cutoff to `2.40–3.40 Å` and moderated van der Waals dispersion weight (`0.11 → 0.06`, cap `0.90`) so hydrophobic ligand-displaced cavities clearly separate from retained structural crystal waters.
- **Zero-Leakage Blind Protocol:** Explicitly stripped **100% of `HOH`/`WAT` records** (`assert_eq!(crystal_waters_found, 0)`) prior to running `crystal_probe_grid` against 18 complexes containing crystallographic pocket waters (`12` complexes with tightly-bound `≥ 2` H-bond pocket waters).

| HydroSite Metric (Zero-Input-HOH Blind Protocol) | In-Sample (`N = 12` tight-HOH / `18` HOH) | Held-Out PB (`N = 62` structures, `130` waters) | Matched Random-Point Null |
| --- | --- | --- | --- |
| **Static Honesty Guard (`is_thermodynamic_estimate == false`, `ΔG == 0`, `site_score ∈ [-1, +1]`)** | **`18 / 18` (`100.0%`)** | **`100.0%`** | — |
| **Blind Tight-Water Recall `≤ 1.5 Å`** *(post-KS-68/69/70 code, `B-5`, `B-8`)* | `62.5%` *(earlier pre-Tur13 snapshot was `66.7%`)* | **`73.3%`** | In-sample `63.4%` *(indistinguishable)*; Held-out **`51.2%`** (`+22.1 pp` above null) |
| **Blind Recall `≤ 1.0 Å` / `≤ 2.0 Å`** | `≤ 1.0 Å` difference vs null insignificant; `≤ 2.0 Å` threshold loose (null `~62%`) | — | Matched-count uniform random points drawn in identical pocket shell |
| **Structural vs Hydrophobic-Displaced Contrast `Δ`** | **`+0.673`** *(earlier snapshot `+0.682`)* | — | — |

> **Null-Baseline Transparency (`B-5`, `B-8`):** Matched random-point null testing (drawing the exact same number of random points inside the pocket volume) shows that on the small in-sample subset (`n = 12`), `≤ 1.5 Å` recall (`62.5%`) is indistinguishable from random density (`63.4%`), and `≤ 2.0 Å` has a high null baseline (`~62%`). On the larger independent held-out set (`n = 62` structures, `130` crystallographic waters), KITE achieves **`73.3%` vs `51.2%` random null** at `≤ 1.5 Å` (while `≤ 1.0 Å` remains statistically non-significant).

---

## Stage 6 — Unified Chemical Graph (`prep-v2-chemgraph`) & AD4/PDBQT Parity vs Official Meeko 0.9.0

- **Date:** 2026-12-29 (`crates/kite-studio-core/src/chem_graph.rs`, `crates/kite-studio-core/src/apex/prep.rs`, `crates/kite-studio-core/src/apex/vina.rs`, `crates/kite-studio-core/tests/meeko_pdbqt_parity.rs`, `crates/kite-studio-core/tests/prep_pdbqt_integrity.rs`)
- **Architecture Consolidation (Gate G1):** Collapsed three previously independent chemical perception paths (`medchem.rs`, `apex/prep.rs`, `apex/vina.rs`) into one canonical pure-Rust module (`chem_graph.rs`, shared identically by Desktop and Browser WASM Vina) and deleted legacy heuristic perception code while preserving `60/60` Stage 1 RDKit MedChem parity (`cLogP MAE 0.0000`, `TPSA MAE 0.0000`).
- **Benchmark Dataset:** `N = 150` chemically diverse FDA-approved drugs and medicinal-chemistry chemotypes (`2,445` heavy atoms; offline generator `scripts/generate_meeko_parity_gold.py`, pinned gold fixture `fixtures/validation/meeko_ad4_pdbqt_gold.json`) spanning all standard AutoDock4 atom types (`A`, `C`, `N`, `NA`, `OA`, `S`, `SA`, `P`, `F`, `Cl`, `Br`, `I`, `B`, `HD`), generated with RDKit `2026.09.3` ETKDGv3/MMFF94s and prepared with official **Meeko `0.9.0`** (`MoleculePreparation(rigid_macrocycles=True)`).

### Root AD4 Typing & pH 7.4 Ionization Fixes Calibrated Against Meeko `0.9.0`

1. **Hückel 6-π Fused-Ring Aromaticity & AD4 `'A'` Boundary:** Upgraded explicit Kekulé aromaticity to recognize fused 5–6 / 6–6 bicycles (`quinazoline`, `quinoline`, `indole`, `benzimidazole`, `purine`) while excluding carbonyl-containing lactam/pyridone/uracil/xanthine/quinolone rings from AD4 `'A'` (matching Meeko `'C'` without breaking RDKit Stage 1 aromatic ring counts).
2. **Aryl-Amine / Enamine vs Sulfonamide Nitrogen Typing (`N` vs `NA`):** Delocalized aryl-amines (`anilines`, `aminopyrimidines`, `enamines`, `amidine -NH2`) and resonance-positive amidiniums/guanidiniums are typed AD4 `'N'` (non-acceptor); pyramidal sulfonamide nitrogens (`-SO2-NH2`, `-SO2-NR2`) remain AD4 `'NA'`; aromatic imine `=N-` (`pyridine`, `pyrimidine`, `quinazoline`) stays `'NA'` even in 3D-only PDB mode (`!g.is_aromatic[i]` guard).
3. **Aromatic Ring Sulfur (`S` vs `SA`):** Thiophene/thiazole/thiadiazole sulfurs (`is_aromatic == true`) are typed AD4 `'S'` (delocalized lone pair), while aliphatic thiols/thioethers stay `'SA'`.
4. **Physiological pH 7.4 Ionization Rules & Gasteiger–Marsili (1980) PEOE:** Carboxylate/sulfonate/phosphate deprotonation, diamine `pKa2` suppression (`≤ 3` bonds; prevents double-charging piperazines such as Imatinib & Indinavir), α,α'-dicarbonyl-flanked amine guard (Lisinopril), acyclic amidine/guanidine protonation with cyanoguanidine (Cimetidine), biguanide `pKa2` (Metformin), and cyclic-amidine (Olanzapine/Risperidone/Benzimidazole) guards, exact tetrahedral `109.47°` `-NH3⁺` 3-H cone geometry, and 6-iteration Gasteiger–Marsili PEOE charges conserving net formal charge across united-atom heavy + polar `HD` lines.

### Verified Stage 6 Parity Results (`N = 150` Ligands, `2,445` Heavy Atoms)

| Evaluation Track | Input Information | AD4 Atom Type Match vs Meeko `0.9.0` | Polar `HD` Count Match | Net Formal Charge Exact | Gasteiger PEOE vs RDKit/Meeko |
| --- | --- | --- | --- | --- | --- |
| **Track A1** (`CrystalAsIs`) | Explicit SDF bonds + explicit H | **`2,445 / 2,445` (`100.00%`)** | **`2,445 / 2,445` (`100.00%`)** | `150 / 150` | **`r = 0.9839`**, **`MAE = 0.0155 e`** |
| **Track A2** (`CrystalAsIs`) | 3D heavy coords ONLY + explicit H | **`2,444 / 2,445` (`99.96%`)** | **`2,445 / 2,445` (`100.00%`)** | `150 / 150` | — |
| **Track B1** (`PhysiologicalPh74`) | Explicit SDF bonds, **NO** explicit H | **`2,445 / 2,445` (`100.00%`)** | **`2,445 / 2,445` (`100.00%`)** | **`150 / 150` (`100.00%`)** | **`r = 0.9853`**, **`MAE = 0.0152 e`** |
| **Track B2** (`PhysiologicalPh74`) | 3D heavy coords ONLY, **NO** bonds/H *(PDB)* | **`2,438 / 2,445` (`99.71%`)** | **`2,439 / 2,445` (`99.75%`)** | **`150 / 150` (`100.00%`)** | — |

> **Explained Residual Differences (0 Unexplained):** Across all `2,445` heavy atoms, Track A1 & B1 have **0 mismatches**. Track A2 has `1` explained mismatch (`Chlorpromazine#13`, nearly planar 8-π phenothiazine ring S inferred aromatic from 3D coordinates alone). Track B2 (zero bond orders, zero hydrogens) has `7` explained mismatches: `3` chemically equivalent symmetric 5-ring `[nH]`/`=n-` tautomer swaps (`Cimetidine` imidazole, `Pyrazole`, `Losartan` tetrazole — indistinguishable without input H/bond orders) plus `Chlorpromazine#13`. For `TORSDOF`, KITE's heavy-atom torsion tree excludes terminal polar `-OH`/`-NH2` rotor branches (`MAE = 0.80` vs Meeko's terminal-HD rotor counting; documented intentionally).
>
> **Paired AutoDock Vina `v1.2.7` Smoke Ablation (`fixtures/bench_smoke/`):** Moving from `prep-v1-heuristic` (`baseline_v0.3.24.json`) to `prep-v2-chemgraph` (`ablation_v0.4.0_chemgraph.json`) slashed `4DFR` Methotrexate Top-1 RMSD from **`6.943 Å` → `1.272 Å`** (seed 42; 3-seed Top-5 `1.053–1.272 Å`), improved `2HYY` (`0.391 → 0.371 Å`, 3-seed mean `0.357 Å`) and `1HSG` (`0.503 → 0.379 Å`, 3-seed mean `0.407 Å`), and confirmed a clean `1M17` scoring funnel (`1.601 Å` at `-6.959 kcal/mol` on seed 44 vs `8.565 Å` at `-6.554 kcal/mol` sampling local minimum on seed 42).

---

## Stage 7 — PoseBusters-Style Pose Trust & Astex85 (`85/85`, 3-Seed) Paired Redocking Ablation (Gate G3)

- **Date:** 2026-12-29 (`crates/kite-studio-core/src/pose_trust.rs`, `crates/kite-studio-core/tests/pose_trust_validation.rs`, `crates/kite-cli/src/bench.rs`, `fixtures/bench_astex85/`)
- **PoseBusters-Style Pose Trust Layer (7 Deterministic Checks):** Every docked pose across all engines (built-in Vina/Vinardo single & batch, Browser WASM Vina, Vina-family, AutoDock-GPU, external KITE Apex) is audited in pure Rust for (1) covalent bond lengths (`[0.75, 1.25] ×` covalent sum), (2) valence bond angles (`±25°` / `≥ 50°` non-3-ring), (3) aromatic ring planarity (Newell plane RMSD `≤ 0.25 Å`), (4) intramolecular steric clashes (`BFS ≥ 3` bonds, `≥ 0.70 ×` Bondi vdW sum), (5) protein heavy-atom clashes (`≥ 0.75 ×` Bondi vdW sum, H-bond donor–acceptor pair allowance), (6) cofactor & catalytic metal clashes (with valid metal-coordination donor allowance), and (7) tetrahedral chirality preservation (signed volume inversion check vs input 3D conformer). Offline unit & decoy suite (`pose_trust_validation.rs`) verifies all 5 bundled crystal poses pass (`0` severe clashes, `0` chirality inversions) while stretched-bond, steric-clash, and inverted-enantiomer decoys fail with `status == "invalid"`.
- **Native Crystal False-Positive Audit (All `85/85` Astex85 X-Ray Crystal Structures):** Running `astex85_native_crystal_pose_trust_false_positive_audit` directly on the 85 native experimental X-ray poses yields **`82 / 85` (`96.47%`) `valid` (`0` caution)** and **`0` non-covalent false positives (`82 / 82 = 100.0%`)**. The `3 / 85` (`3.53%`) flagged structures are genuine covalent/transition-state adducts extracted as `HETATM`: `1HWW` & `1N1M` (covalent N-glycosidic `ASN:ND2–NAG:C1` at `1.45–1.46 Å`) and `1YV3` (covalently/bipyramidally coordinated `VO4` vanadate at `2.10 Å`).
- **Benchmark Protocol (Zero-Dead-Code Paired Ablation):** All 85 canonical **Astex Diverse Set** crystal structures (Hartshorn *et al.*, *J. Med. Chem.* 2007; manifest `fixtures/bench_astex85/manifest.json`, fetched reproducibly via `scripts/fetch_astex85.mjs`) were docked identically across **3 independent seeds (`42, 43, 44`, `255` runs per arm = `510` total AutoDock Vina `v1.2.7` runs)** with `exhaustiveness = 8`, `padding = 4.0 Å`, `PhysiologicalPh74`, symmetry-corrected heavy-atom RMSD, and canonical CCD ligand selection. The baseline arm (`astex85_v0.3.24_prep_v1_3seed.json`) executed unmodified `v0.3.24` (`prep-v1-heuristic`) from a detached git worktree; the candidate arm (`astex85_v0.4.0_prep_v2_3seed.json`) executed `v0.4.0` (`prep-v2-chemgraph` + Pose Trust).

### Verified Astex85 Paired 3-Seed Ablation Results (`85` Complexes × `3` Seeds = `255` Runs/Arm)

| Metric (Protocol: AutoDock Vina `v1.2.7`, `exh=8`, `pad=4.0 Å`, `pH 7.4`) | `v0.3.24` (`prep-v1-heuristic`) | `v0.4.0` (`prep-v2-chemgraph`) | Paired Delta (`v2 − v1`) |
| --- | --- | --- | --- |
| **Completed / Total Runs (Denominator Always `85`)** | `252 / 255` (`84 / 85` complexes; `1` fail-closed `1YV3`) | `252 / 255` (`84 / 85` complexes; `1` fail-closed `1YV3`) | Identical denominator (zero inflation) |
| **Top-1 RMSD `≤ 2.0 Å` (`mean ± std`, 3 seeds)** | `73.33% ± 0.57%` (`~62.3 / 85`) | **`76.47% ± 0.00%`** (`65 / 85` on all 3 seeds; `77.4%` of 84 Vina-supported) | **`+3.14 pp`** (`95% paired complex bootstrap CI on per-complex seed fractions: −1.57 to +8.24 pp, n=85, 10,000 resamples`; statistically inconclusive at `n=85`, **Gate G3 non-inferiority PASS**) |
| **Top-5 RMSD `≤ 2.0 Å` (`mean ± std`, 3 seeds)** | `93.70% ± 1.13%` | **`93.33% ± 1.08%`** | `-0.37 pp` *(43/57 = 75.4% of completed Top-1 failures are rescued inside Top-5)* |
| **Median Top-1 RMSD (Mean Across 3 Seeds)** | `0.776 Å` | **`0.718 Å`** (`0.746` / `0.699` / `0.710 Å`) | **`-0.058 Å`** |
| **Internal KITE Pose Trust Valid (Top-1, 7 Physical Checks)** | *n/a* | **`98.8%`** (`252 / 252 = 100.0%` of completed poses; distinct from external PoseBusters) | New in `v0.4.0` |
| **Joint Internal Pose Trust Valid & `RMSD ≤ 2.0 Å` (Top-1)** | *n/a* | **`76.5%`** (`65 / 85`) | New in `v0.4.0` |
| **Paired Complex Outcome (`kite-cli bench --compare`)** | — | **`8` Wins · `73` Ties · `3` Losses** (`Mean ΔRMSD = −0.061 Å`) | **`4` FAIL→PASS vs `1` PASS→FAIL** |

### Transparent Fail-Closed & Regression Root-Cause Audit

1. **Fail-Closed Complex Retained in Denominator (`1YV3`, `VO4`):** Both `v0.3.24` and `v0.4.0` reject `1YV3` (`1YV3_BIT`) deterministically because its receptor contains an orthovanadate cofactor (`VO4`, vanadium `V`), which is outside AutoDock Vina's standard AD4 force-field element table (`silent fallback typing is disabled`). `1YV3` is intentionally retained in the `85`-complex denominator rather than filtered out.
2. **4 FAIL → PASS Improvements Driven by `prep-v2-chemgraph` Ionization:** `1N2J` (`PAF`, pantoate carboxylate `-COO⁻`: `5.970 → 1.455 Å`, `−4.515 Å`), `1MEH` (`MOA`, mycophenolic acid `-COO⁻`: `3.689 → 0.946 Å`, `−2.743 Å`), `1L2S` (`STC`, carboxylate + sulfonamide: `2.289 → 0.729 Å`, `−1.560 Å`), and `1R1H` (`BIR`, phosphinate `-PO₂⁻` + carboxylate + `-NH₃⁺`: `2.467 → 1.038 Å`, `−1.429 Å`).
3. **Full Audit of All 3 Notable Losses (0 Typing Bugs Found):**
   - **`2BR1` (`PFP`, `1.825 → 7.101 Å` Top-1, `1.55–1.85 Å` Top-5):** Direct inspection of all 29 heavy atoms confirms `29/29 (100%)` exact Meeko/textbook AD4 typing (`18 A`, `4 C`, `2 NA` pyrimidine, `1 N` exocyclic aryl-amine `NAQ` with `1 HD`, `4 OA` including furan `OAT` and ethanolamine `OAC` with `1 HD`). Because `PFP` is a pseudo-symmetric bis-(4-methoxyphenyl)-furo[2,3-d]pyrimidine in the Chk1 hinge, AutoDock Vina's empirical scoring function ranks a flipped orientation `~0.1 kcal/mol` ahead of the crystal-like pose present in Top-5 (`1.553 Å`).
   - **`1UOU` (`CMU`, Tipiracil, `2.483 → 6.608 Å` Top-1, `0.518–0.536 Å` Top-5):** Already failed Top-1 in `v0.3.24` (`2.48 Å`); `prep-v2` recovers the exact crystal pose at `0.52 Å` in Top-5 while Vina's scoring function favors an inverted `-8.14 kcal/mol` pose. *(Note: cyclic 2-iminopyrrolidine `N10` remains neutral under the cyclic-amidine `pKa` guard; tracked as a future cyclic-amidine refinement.)*
   - **`1YGC` (`905`, `3.122 → 3.843 Å` mean Top-1, `1.014–1.674 Å` Top-5):** On seeds `43` and `44`, both `v0.3.24` (`3.857`, `3.831 Å`, `-10.98 / -11.00 kcal/mol`) and `v0.4.0` (`3.845`, `3.825 Å`, `-10.76 / -10.96 kcal/mol`) converge to the exact same Vina scoring minimum; on seed `42`, `v0.4.0` also finds that deeper `-10.97 kcal/mol` minimum (`3.858 Å`) while improving Top-5 crystal recovery (`1.014 Å` vs `1.599 Å`).

---

## Stage 8 — Pure-Rust Offline 3D Conformer Generator & `KITE Script` Validation (`v0.5.0`)

- **Date:** 2026-12-29 (`crates/kite-studio-core/src/{conformer3d.rs,script.rs}`, `crates/kite-studio-core/tests/{conformer3d_validation.rs,kite_script_validation.rs}`)
- **Algorithm (Zero-GPL, Zero-Network, Desktop + CLI + WASM Identical):** Clean-room SMILES parser (organic subset, bracket atoms, formal charges, `@`/`@@` chirality, `/` & `\` E/Z stereo, `%10` multi-digit rings, disconnected salt fragments) → MRV-backtracking aromatic Kekulizer → Crippen–Havel distance-bounds matrix with Floyd–Warshall triangle smoothing → seeded `SplitMix64` metric-matrix Jacobi eigen-embedding → analytical-gradient L-BFGS (`m = 8`) geometric force field (bond stretch, ring- & fusion-bridgehead-calibrated cosine angle bend, `sp2`/aromatic ring flatness, amide/alkene/E–Z torsions, signed chiral-volume barriers, and soft-core Bondi vdW repulsion) → explicit 3D hydrogen placement → canonical V2000 SDF (`M  CHG`) + automatic Pose Trust self-audit.
- **Verified Stage 8 Results (`conformer3d_validation.rs` & `kite_script_validation.rs`):**
  - **30-Drug FDA & MedChem SMILES Benchmark (`30` drugs spanning Ethanol → Imatinib, Dasatinib, Osimertinib, Methotrexate, Indinavir, Sildenafil, Diazepam, Benzamidine·HCl salt):** **`30 / 30` (`100.0%`)** strictly `valid` internal Pose Trust (`0` caution, `0` invalid, `0` clashes, mean `58.2 ms` debug / `< 10 ms` release per molecule).
  - **Stereochemical Fidelity:** `100%` opposite signed chiral handedness verified on `L-` vs `D-Alanine` and `(S)-` vs `(R)-Ibuprofen`, and exact `trans` vs `cis` separation verified on `F/C=C/F` vs `F/C=C\F`.
  - **Blind SMILES → Pure-Rust 3D Conformer → Pure-Rust Vina Redocking (`3HTB`, zero crystal ligand coordinates supplied):** Starting solely from `"CCCc1ccccc1O"`, KITE Studio generated a `7/7 valid` 3D conformer and docked it via pure-Rust Vina to **`−7.276 kcal/mol`** (`0.381 Å` heavy-atom centroid error vs X-ray crystal; official AutoDock Vina `v1.2.7` crystal redock `−7.260 kcal/mol`).
  - **`KITE Script` (`kite-script-v1`):** Verified deterministic recursive-descent boolean & spatial selection (`define pocket = byres (around 4.5 of ligand)` → `206` atoms / `25` residues on `2HYY`), exact 3D `distance` measurement (`A:MET318:N — A:STI600:N3 = 2.94 Å`), inline `smiles` 3D generation, viewer/GridBox/triage commands, and syntax-error diagnostics.

---

## Stage 9 — Unified Receptor Chemistry (`receptor-prep-v3-hnet`) & Screening Enrichment (`v0.6.0` / `v1.0.0`)

- **Date:** 2026-12-30 (`crates/kite-studio-core/src/{receptor_prep.rs,enrichment.rs}`, `crates/kite-studio-core/src/apex/{vina.rs,vina_wasm.rs}`, `crates/kite-studio-core/tests/receptor_prep_validation.rs`)
- **Verified Stage 9 Software Suite (`receptor_prep_validation.rs`):**
  - **Automated Microenvironment & Structural Decision Suite (`300 / 300` deterministic unit test cases):** Exercises discrete `HIS` (`HID`/`HIE`/`HIP`) H-bond/metal/salt-bridge microenvironments, `ASN`/`GLN` 180° amide flips, disulfide `CYX` (`SSBOND` with observed `SG–SG` distance + geometric `SG–SG ≤ 2.35 Å`) thiol suppression, occupancy-aware PDB & mmCIF altloc selection (highest mean occupancy wins), 20-AA missing heavy-atom audit, `MODRES` reporting, and element-specific metal charges (`Na/K=+1`, `Zn/Mg/Ca/Mn/Fe/Cu=+2`, `Al=+3`) & coordination geometry. *(Note: these 300 cases are programmatic/synthetic unit fixtures rather than 300 manually curated independent PDB crystal systems; external PDB expert-adjudication calibration remains post-1.0 validation scope.)*
  - **Unified Authoritative Receptor Typing & Polar-H Parity (`2HYY`, `4DFR`, `3HTB`):** Verified `0` empty protein AD4 types across `2HYY`, `4DFR`, and `3HTB`; exact `PreppedAtom` AD4 & authoritative `polar_h_count` consumption in rigid PDBQT, flexible PDBQT, and pure-Rust WASM Vina (including acidic pH 5.5 `ASP/GLU OD1` carbonyl `0 HD` vs `OD2` hydroxyl `1 HD` parity and retained `NDP` cofactor amide `NH2 = 2 HD` / hydroxyl `OH = 1 HD` / carbonyl `=O = 0 HD` typing); and exact serialized receptor PDBQT polar-`HD` count & charge parity verified on `2HYY` + retained `NDP` (`LYS NZ = 3 × +0.330`, `ASN ND2 = 2 × +0.240`, total written `HD` == `Σ polar_h_count`).
  - **Ligand Parameter Grid & Rust Screening Analytics (`enrichment.rs`):** `500` parameterized Inspector↔PDBQT consistency executions cycling across `48` ionization/override parameter combinations on acetate, plus Rust-owned `BEDROC (α=20)`, `EF1/5/10%`, exact step-interpolated Average Precision (`PR-AUC`, rejecting non-finite inputs), `ROC-AUC`, Bemis-Murcko graph scaffold reduction (`extract_bemis_murcko_scaffold_signature` via iterative terminal-chain pruning + 3-round Weisfeiler-Lehman graph invariant), and strictly validated (`Result`-returning) family-clustered `≥10,000`-resample paired bootstrap CIs. *(Prospective 5-target LIT-PCBA external dataset screening and CASF-2016 reporting remain pending external qualification.)*

---

## Stage 10 — Real Vina `--flex`, Boltzmann Ensemble Consensus, Diverse Conformers & `pose_rank.rs` (`v0.7.0` / `v1.0.0`)

- **Date:** 2026-12-30 (`crates/kite-studio-core/src/apex/{vina.rs,ensemble_dock.rs,pose_rank.rs}`, `crates/kite-studio-core/src/{conformer3d.rs,chem_graph.rs}`, `crates/kite-studio-core/tests/stage10_ensemble_flex_ranking.rs`)
- **Verified Stage 10 Software & Live Vina Suite (`stage10_ensemble_flex_ranking.rs`):**
  - **Authentic AutoDock Vina `v1.2.7` `--flex` Execution & Moved-Side-Chain Coordinates:** Split rigid + `BEGIN_RES`/`ROOT`/`BRANCH`/`END_RES` flexible receptor PDBQT writer (with full authoritative polar `HD` counts/charges) verified live against AutoDock Vina `v1.2.7` on `2HYY` (`THR A:315`). Per-pose moved flexible side-chain heavy-atom coordinates (`flex_receptor_coords`) are parsed from Vina output and overlaid centrally (`overlay_flex_receptor_coords`) onto H-bond interaction analysis, Pose Trust evaluation, `pose_rank.rs` reranking, recipe `AnalyzeInteractions`, and exported top-1 complex PDBs; batch screening and pre-staged single rigid receptor PDBQT explicitly reject `--flex` (fail-closed) rather than silently running rigid.
  - **Diverse Ring / Macrocycle Conformer Ensembles & Graph-Validated Microstates:** Expanded ring perception up to 20-membered macrocycles (`conformer3d.rs`) with Horn-quaternion Kabsch-aligned heavy-atom RMSD pruning (rejecting invalid fallback candidates; `0` chirality inversions across the 10-compound internal ring/macrocycle/chiral test suite; independent external CSD/PDB macrocycle RMSD recovery benchmark pending), plus rule-based tautomer/protomer microstate enumeration (`enumerate_ligand_microstates`) enforcing valid input SMILES, explicit-H-aware valence checks on both input and candidates, graph-verified terminal carboxylic-acid/amidine matching (leaving esters such as `CC(=O)OC` untouched), and mapped heavy-atom adjacency isomorphism verification (`n ≤ 24`, WL fallback above 24).
  - **Boltzmann Docking-Score Consensus & Transparent Physics Reranker (`pose_rank.rs`):** Numerically stable log-sum-exp Boltzmann-weighted **docking-score consensus** across receptor conformations (running a distance-derived 3D chemical-graph and tetrahedral-parity consistency check on co-crystallized ligands when `ligand_id` is omitted, and recommending an explicit shared `ligand_id` for authoritative bond-order/stereochemical identity; explicitly NOT an experimental thermodynamic binding free energy `ΔG°`), plus non-ML composite pose reranking combining Vina affinity, Pose Trust physical penalties, and `kite-ifp-v2` directional recognition on effective per-pose receptor coordinates. *(Prospective PLINDER cross-docking benchmark remains pending external qualification.)*

---

## Stage 11 — Streaming SDF Index, Append-Only Crash Recovery, `kite-recipe-v1`, 27-Tool MCP & Python Client (`v0.8.0` / `v1.0.0`)

- **Date:** 2026-12-30 (`crates/kite-proto/src/recipe.rs`, `crates/kite-studio-core/src/{stream_sdf.rs,recipe_runner.rs,script.rs}`, `crates/kite-studio-core/src/apex/{checkpoint.rs,water_sensitivity.rs,pharmacophore_constraints.rs}`, `packages/python-kitestudio/`, `packages/bridge/src/transports/wasmWorkerPool.js`, `crates/kite-studio-core/tests/stage11_scale_automation.rs`)
- **Verified Stage 11 Software Suite (`stage11_scale_automation.rs`, `copilot_24_tools_e2e.rs`, `wasmWorkerPool.test.mjs`, `test_client.py`):**
  - **100,000-Record Streaming SDF Indexer (`stream_sdf.rs`):** Uses a fixed 64 KiB (`O(1)`) `BufReader` streaming buffer with strictly incremental chunk-level `64 MiB` per-record bounding (prior to line allocation) and a compact `O(N)` byte-offset span index with streaming SHA-256, exact preservation of valid blank V2000/V3000 title lines, and on-demand `Seek` random access verified across 100,000 SDF records. *(Note: this verifies streaming indexing/random access; an end-to-end 10,000-ligand live docking campaign benchmark and `≤ 2 GiB` peak campaign RSS measurement remain pending external scale qualification.)*
  - **Production Durable Append-Only Crash Recovery (`checkpoint.rs`, `batch.rs`):** `AppendOnlyCheckpointLog` (`campaign_checkpoint.jsonl` with per-item `sync_data()`) is wired directly into `SingleBatchCheckpointHandle` with fsync'd atomic JSON summary flushes, resolving & hashing every selected engine + subordinate/auxiliary executables & recursive nested asset directories (`vina`, Vina-family, `autodock-gpu` + `autogrid4`, `kite` + calibration/affinity/CNN/MMFF94, and every planned `KiteProfile::Custom` subordinate executable including standalone `qvina2`, `kite2` diffusion + weights, and classic `kite` 3-CNN scorer; failing closed on missing/unreadable files or directory cycles), binding exact IEEE-754 `GridBox` bits and complete `prep`/`search`/`scoring`/`runtime`/`affinity` scientific configs into the `v4` protocol fingerprint (across both single-target and top-level multi-protein checkpoints), persisting & SHA-256-verifying Stage A auxiliary artifacts (`hybrid_candidates.sdf`, `run.json`) for cross-session Hybrid resumes, running global Stage B Boltz-2 GPU Affinity selection/rescoring only AFTER merging complete Stage A results (requiring 100% Top-N coverage without partial failures before marking `stage_b_completed`, and restoring cached results in canonical screening-rank order), validating inner JSONL result payloads on recovery, allowing `failed → completed` retry persistence, refusing both interior and newline-terminated committed EOF corruptions, and verified across `100/100` simulated torn-tail log-recovery cycles plus live Vina Stage A + simulated `kite-affinity` / `kite-apex-plus-aff` subprocess test-harness resume/partial-failure/fresh-session-hybrid equivalence tests (`campaign_checkpoint_resume.rs`).
  - **Verified `kite-recipe-v1` Integrity, Step Chaining, `kite-script-v2`, 27-Tool MCP & Python Parity:** Verifies all declared `input_digests` SHA-256 hashes against actual input bytes before step 0, registers generated conformers by actual SDF content SHA-256 (allocating distinct `ligand_id`s whenever different molecules share a name) and records consumed ligand digests in `Dock`, enforces strict prerequisites and duplicate-target rejection on `Export` (distinguishing `persisted` vs `digest_only` and failing closed when `interactions_json` precedes `AnalyzeInteractions` or two steps collide on the same output name), replays `kite-cli recipe --verify` in an isolated fresh `StudioCore` session with an exclusively created OS temp directory (canonicalizing nondeterministic wall-clock fields separately), runs single-pass bounded `kite-script-v2` expansion (`<=100` iterations, `<=500` expanded statements, `<=64 KiB`), enforces fail-closed policy across all `27/27` MCP tools (`policy.rs`), and passes cross-language Python↔Rust canonical SHA-256 parity across binary64 `RecipeGridBox` & golden canonicalization vectors (default `prep`, `prep={}`, non-default `prep` overrides, Unicode names `Δ`, decimal `3.7`, scientific `1e-5`/`1e-7`, 7–9 decimal high-precision negative/positive `grid_box` coords with omitted or explicit nested padding) plus `50/50` deterministic replays on the non-docking `stage11` fixture.
  - **Structural-Water Sensitivity, Strict Pharmacophore/Core Constraints, Strict SPDX & WASM Worker Pool:** Paired explicit-water / bridging-water sensitivity analysis (rejecting pre-staged `vina_receptor_pdbqt`, resolving tokens to unique canonical water identities, rejecting missing or ambiguous multi-chain tokens, verifying exact prepared `HOH` receptor atom sets on both stripped and retained arms, preserving identical protocol parameters across arms; explicitly non-ΔG), strict coordinate/index validation in 3D pharmacophore & core-RMSD constraints, strict complete-token permissive-only SPDX parser (`audit_licenses.mjs`, rejecting unreviewed `FILE:` licenses and running full all-target Cargo metadata without platform narrowing), and zero-COOP-COEP 1–4 Worker JS scheduler + `createBrowserWasmDockPool` production `wasmDockWorker.js` wire-contract adapter + authoritative `resolveWorkerLigandMatch` (verified against the actual staged `kite_wasm.wasm` binary in both local runs and `nightly-bench.yml` CI; real multi-worker browser WASM throughput speedup benchmark pending browser qualification).

---

## Stage 12 — Cryo-EM Q-Score & 3D Fourier FSC, Real `kite-md` Occupancy, Co-Folding Interchange, `.kiteproj` Migration & Modular Budgets (`v1.0.0`)

- **Date:** 2026-12-30 (`crates/kite-studio-core/src/{cryoem.rs,cofold_import.rs,project/archive.rs}`, `crates/kite-studio-core/tests/stage12_production_qualification.rs`, `scripts/{check_arch_budgets.mjs,generate_sbom.mjs}`)
- **Verified Stage 12 Software Suite (`stage12_production_qualification.rs` & `check_arch_budgets.mjs`):**
  - **Cryo-EM Pintilie-Style Q-Score & Genuine 3D Fourier-Space Half-Map FSC (`cryoem.rs`):** Implements radial Gaussian Q-score with nearest-neighbor Voronoi sample exclusion (`20/20` native-vs-decoy discrimination on synthetic MRC2014 maps) plus exact separable 3D DFT (Cooley-Tukey radix-2 + Bluestein chirp-z for arbitrary grid sizes) reciprocal-space FSC with strict CCP4 orthogonal XYZ header validation (`MAPC/MAPR/MAPS == 1/2/3`, grid starts, unit-cell angles/lengths, finite origins, both spacing arrays), explicit Nyquist-limited censoring flags (`nyquist_limited_0143`/`nyquist_limited_0500`), and first-downward-crossing `0.143`/`0.500` resolution interpolation (verified with both signal+noise cutoff recovery and strict `resolution_0143_angstrom == None` pure-noise negative controls). *(Experimental 50-pair EMDB/PDB cryo-EM validation remains pending external qualification.)*
  - **Real `kite-md` H-Bond Contact Occupancy Verification:** Executes `kite_md::MdSession::open_memory` and `MdSession::analyze` directly on a 20-frame multi-MODEL trajectory with known analytical ground-truth contact schedules (`100%`, `75%`, `50%`, `25%`), verifying exact `MAE < 0.001 pp` (`<= 5.0 pp` gate) through the production MD engine. *(Multi-trajectory hydrated experimental MD benchmarking remains pending external qualification.)*
  - **Local Co-Folding Interchange (`cofold_import.rs`):** Unified local JSON confidence parser verified on AlphaFold 3, Boltz-2, and Chai-1 formats with strictly separated `pae_mean_angstrom` vs `pde_mean_angstrom`, explicit Boltz-2 `[0, 1]` vs AF3 `[0, 100]` pLDDT scaling, positional chain keys without invented alphabetic IDs, clash & low-ipTM warnings, and zero hosted third-party weights.
  - **Authentic Pre-Migration Legacy `.kiteproj` Verification & `50 / 50` Current-Schema Round-Trips:** `parse_and_verify_archive` strictly verifies legacy `kiteproj-v0` ZIP archives against their genuine pre-migration `kiteproj-v0` SHA-256 digest before migrating to `kiteproj-v1` (explicitly rejecting schema-relabeling attacks that retain a `kiteproj-v1` digest, tampered archives, and unrecognized future schemas like `kiteproj-v99`), complemented by `50/50` current-schema `kiteproj-v1` save → inspect → reload round-trips.
  - **Architectural, Bundle & Supply-Chain Hardening:** `workbench.js` refactored from `16,077` → **`3,082 LOC`** (`<= 4,000`), `main.js` refactored from `11,695` → **`2,451 LOC`** (`<= 3,000`), complete eager web JS import graph reduced from `8.30 MiB` → **`2.41 MiB`** (`<= 5.00 MiB`; Mol\* `3.19 MiB` and Three.js/Studio `2.76 MiB` lazy-loaded, enforced in CI via `check_arch_budgets.mjs --require-dist`), CycloneDX 1.5 SBOM covering root Cargo + Tauri Cargo + npm + staged bundled file artifacts (enforced per-host in `nightly-bench.yml` via `generate_sbom.mjs --require-artifacts` for `kite_wasm.wasm`, host `vina`, and `kite_blender_bridge.py`, and verified locally across all `4` staged cross-platform artifacts including `vina.exe` via `--require-all-platforms`), and 5 zero-install browser classroom teaching labs wired into the Welcome screen (`CURATED_TEACHING_LABS`).

---

## External & Hardware Qualification Boundary (`v1.0.0` Scope Matrix)

> **Scope Amendment (`v1.0.0` Release Policy):** **`v1.0.0` qualifies the implemented software, specified automated tests, and explicitly identified historical benchmarks. Remaining external performance targets, independent validation campaigns, physical hardware acceptance, and laboratory replication are deferred post-`v1.0.0` qualification milestones. Historical benchmark results are protocol-specific and do not establish performance of subsequent preparation revisions.**

To prevent any conflation between automated software verification and external dataset/hardware qualification, the table below reconciles every roadmap gate from [`docs/09_POST_V050_TO_V100_ROADMAP.md`](09_POST_V050_TO_V100_ROADMAP.md) against what is verified for `v1.0.0` vs deferred:

| Roadmap Gate / Qualification Area | Current `v1.0.0` Status & Exact Coverage |
| --- | --- |
| **Stages 1–8 Offline & Historical Gold Parity** (RDKit `60/60`, wwPDB `30`, FreeSASA, PLIP, MDTraj, Biopython, Meeko `0.9.0` `150`, historical Astex85 `85×3` `prep-v1` vs `prep-v2`, SMILES→3D `30/30`) | **Completed & verified** (archived golden files + offline CI suites; historical Astex85 results are protocol-specific to `v0.3.24` vs `v0.4.0`) |
| **Stages 9–12 Automated Software & Local Live Vina Suites** (`receptor_prep_validation`, `stage10`, `stage11`, `stage12`, `campaign_checkpoint_resume`, `methodsCitation` Vina/WASM/Vinardo, real `kite_wasm.wasm` ligand-match collision guard, Python↔Rust golden SHA-256, `check_arch_budgets --require-dist`, `audit_licenses`, SBOM `--require-artifacts`) | **Completed & verified locally & wired in CI** (live Vina `--flex` / batch resume tests require the fetched Apache-2.0 Vina binary; `ci.yml` runs `fetch_vina.mjs` and supplies `KITE_CLI_BIN` for live Python parity; `nightly-bench.yml` stages host Vina + web WASM, runs `wasmWorkerPool.test.mjs` against staged `kite_wasm.wasm`, and enforces host-platform `generate_sbom.mjs --require-artifacts`, while full 4-artifact `--require-all-platforms` coverage is verified locally) |
| **Receptor PDBQT Parity (`Meeko 0.9.0`) & Protein/Ligand Titration (`PROPKA 3.5.1` + Exp. `pKa`)** | **Completed in Phase V3 (`docs/18`)** — **`25/25`** public crystal receptors (`51,998` heavy atoms) vs official `Meeko 0.9.0`: pooled **`99.75%`** AD4 (min `1LPZ 98.37%`; `99.93%` excl. neutral `HIS` tautomer swap, `0` unexplained mismatches) & pooled **`99.80%`** polar-`HD` (`99.98%` excl. `HIS` swap); **`30`** proteins (`2,276` residues) vs `PROPKA 3.5.1`: **`98.95%`** whole-protein / **`92.44%`** `< 6 Å` active-pocket concordance (fixed-template baseline; explicit Amber/CHARMM `ASH`/`GLH`/`HSD`/`HSE`/`HSP`/`CYM`/`LYN` labels supported in `beta.4`); **`50`** experimental aqueous `pKa` drugs: **`45/50` (`90.00%`)** inclusive (`44/49 = 89.80%` excluding exact `pKa = 7.4` `50:50` tie `Phenobarbital`) |
| **Astex85 Under Current `v1.0.0-beta.2` Protocol (`receptor-prep-v3-hnet`)** | **Completed & archived in Phase V1 (`docs/14`)** — `74.12% ± 0.98%` (`189/255`; `75.00%` of `252` completed), Top-5 `91.4%`, Med `0.792 Å` (`+0.78 pp` vs `v0.3.24` `[-5.10, +6.67]`; `-2.35 pp` vs `v0.4.0` `[-7.06, +1.96]`, `80/85` identical; does not reach aspirational `≥ 80%` Vina ceiling) |
| **Cross-Docking Ablation (`≥ 5 pp` target; Rigid vs `--flex` vs `ensemble_dock.rs`)** | **Completed & PASSED in Phase V2 (`docs/16`)** — `10` LIT-PCBA drug-target families × `4` holo PDBs (`40` real unbiased pairs, `40/40` all arms): Rigid Top-1 `22.5%` / Top-5 `32.5%` (`95.0%` PB-Valid); `--flex` (`PocketPolarAuto`, 3 res) Top-1 `25.0%` (`+2.5 pp`, `92.5%` PB-Valid); **`3`-Member `ensemble_dock.rs` Top-1 `32.5%` (`+10.0 pp`, `+44%` rel.) & Top-5 `45.0%` (`+12.5 pp`, `95% CI [+2.5, +25.0]`, sig. > 0!), `95.0%` PB-Valid** *(full cluster-scale PLINDER dataset optional future expansion)* |
| **External `PoseBusters 0.7.1` CLI (`≥ 90%` validity) vs Internal 7-Check Pose Trust** | **Completed & PASSED across Phases V1 & V2 (`docs/14`, `docs/16`)** — Official `PoseBusters 0.7.1`: **Astex85 `91.67%`** (`97.62%` docking-artifact-free), **CASF-2016 `98.57%`** (`98.57%` `PoseTrust↔PoseBusters` agreement), **Cross-Docking `95.0%`** (Rigid & Ensemble) / `92.5%` (`--flex`), **Macrocycles `96.67%`** (`29/30`) |
| **Mandatory CASF-2016 Core Set (`N = 285`, `57` Clusters) & 5 Preregistered LIT-PCBA Targets** | **BOTH COMPLETED in Phases V1 & V2 (`docs/14`, `docs/16`)** — **CASF-2016:** Scoring `r = 0.5819` (`SD = 1.771 pKd`), Ranking `mean ρ = 0.4965`, Pure-Rust vs C++ Vina `r = 0.99758` (`MAE 0.0773 kcal/mol`), Unbiased Docking Top-1 `53.33%` / Top-5 `71.58%`. **LIT-PCBA (`5` targets, `25,131` HTS compounds, `4/5` at `100%` full official set):** Macro **`EF1% = 4.60×`** (`10.3×` MW-null `0.44×`; `5/5` targets beat both `1.0×` random & MW-null), Macro `BEDROC(20) = 0.1312` (`+57%` vs MW-null), `PR-AUC = 0.0370` (`+28%`), `ROC-AUC = 0.6207`, and exact `enrichment.rs ↔ RDKit.ML.Scoring` parity (`max \|Δ\| = 0.00000` on `EF`/`PR-AUC`, `≤ 0.0002` on `BEDROC`/`AUC` across `10,596` live compounds) |
| **Independent RCSB PDB Macrocycle Conformer Recovery (`≤ 2 Å`)** | **Completed in Phase V2 (`docs/16`) & refined in `v1.0.0-beta.4` (`docs/18`, `post_v3_beta4_verification.json`)** — `30` atomic-resolution (`0.80–1.30 Å`) X-ray macrocycles (rings `12–20`, SMILES-only, `20` confs): KITE zero-dep pure-Rust `conformer3d.rs` (exact Blondel–Karplus gradients, normalized ring-closure E/Z, 20-ring perception) **`29/30 (96.67%)` `PoseBusters 0.7.1` valid**, **`30/30` zero chirality inversions**, **`12/30 (40.0%) ≤ 1.5 Å`**, **`23/30 (76.67%) ≤ 2.0 Å`** (`Med 1.711 Å`, `102.8 ms/mol` = `3.9×` faster) vs official `RDKit 2026.09.3 ETKDGv3 + MMFF94s` (`28/30 = 93.33%`, `Med 1.351 Å`, `405.0 ms/mol`) |
| **10,000-Ligand Scale, `≤ 2 GiB` Peak RSS & 2-Worker Real Browser WASM Speedup (`≥ 1.7×`)** | **Completed & PASSED in Phase V1 (`docs/14`)** — `10k` SDF streaming index `55 ms` / **`3.28 MiB` kernel peak RSS**; Live `1,000`-ligand Vina checkpoint + torn-tail crash recovery `1000/1000`, `50/50` bit-identical (`max_diff = 0`), **`596.8 MiB` kernel peak RSS (`≤ 2 GiB`)**; Real Chrome zero-COOP-COEP WASM **`1.751×`** (2w) / **`3.044×`** (4w), `100%` bit-identical |
| **50 Legacy Archive Migrations & Strict Docking Replays (`docs/09` §3.4)** | **Narrower software coverage verified** (authentic pre-migration `kiteproj-v0` ZIP migration + schema-relabeling rejection verified; `50/50` round-trips cover current `kiteproj-v1`; `50/50` deterministic replays cover non-docking `stage11` recipe; isolated `kite-cli recipe --verify` implemented) |
| **Experimental EMDB/PDB Cryo-EM (`N = 30`) & Real Explicit-Solvent Hydrated MD (`OpenMM TIP3P` + `MDTraj` H-Bonds)** | **BOTH COMPLETED in Phases V1 & V3 (`docs/14`, `docs/18`, `post_v3_beta4_verification.json`)** — **Cryo-EM (`30/30`, `2.17–3.98 Å`):** Q-score vs res **`r = −0.8355`**, decoy **`30/30 (100%)`**, FSC=0.143 vs EMDB **`ρ = +0.9732`**, `numpy.fft.fftn` **`max \|Δres_0.143\| = 4.78 × 10⁻⁵ Å`**. **Hydrated MD (`OpenMM 8.6.1` `amber14+TIP3P`, `6` apo pockets, `103` sites / `101` complete-ref, `379–1,013 ms`/pocket):** `HydroSite md_gist` **`ΔG` vs Amber/TIP3P + Kozachenko–Leonenko ref `ρ = +0.8015`**, `ΔH` `ρ = +0.7141`, `−TΔS` `r = +0.7411`, occupancy vs sphere occ `r = +0.7508` / voxel density `ρ = +0.6931` *(raw `g_ratio r ≥ 0.98` gate unverified)*, blind crystal `HOH` `3/5 (60%) ≤ 2.0 Å` (`2HYY 0.149 Å`, `1HSG W301 1.035 Å`). **`kite-md` Explicit-H H-Bonds (`3 × 1,001` GROMACS frames, `beta.4`):** vs `MDTraj Baker–Hubbard`: `CA1 MAE = 0.10 pp`, `CA2_2fou` **`r = 0.9723`** (`MAE = 4.03 pp`, `TP=3/FP=0/FN=0`), `CA2_Hcy` **`r = 0.9998`** (`MAE = 0.67 pp`, `TP=1/FP=0/FN=0`) |
| **Pure-Rust Browser WASM Vina/Vinardo (`Astex85`), Paired Structural Waters (`N = 20`) & Congeneric 3D Pharmacophore/Core-MCS Constraints (`N = 49 / 23` Clusters)** | **Completed & archived in Phase V4 on frozen `v1.0.0-beta.4` (`docs/19`, `docs/20`, `fixtures/validation_phase_v4/`)** — **Astex85 (`N = 85`, `exh = 8, seed = 42`):** C++ Vina `v1.2.7` Top-1 `74.12%` (`92.86%` PB-Valid, **`98.81%`** docking-artifact-free as **`1U4D` now passes `28/28` PB**); Pure-Rust WASM Vina Top-1 `67.06%` (`Δ = −7.06 pp`, CI `[−14.12, −1.18]`, Med `0.724 Å`, **`92.77%`** PB-Valid / **`98.80%`** docking-artifact-free, **`22.8×` faster**); Pure-Rust WASM Vinardo Top-1 **`77.65%`** (`79.52%` of `83` ok, `Δ = +3.53 pp`, **`21.5×` faster**); compiled `kite_wasm.wasm` `5/5` binary `≤ 2 Å` parity. **Structural Waters (`N = 20` hydrated Astex85):** `60.0% → 95.0%` (`+35.0 pp`, CI `[+15.0, +55.0]`, `7W/0L`, redocking sensitivity). **Leak-Free Congeneric Constraints (`N = 49` / `23` CASF clusters):** Unconstrained Vina `42.86%` (`95.9%` PB) → 3D Pharmacophore (`R_ref`) `51.02%` (`+8.16 pp`, `98.0%` PB) → **Conserved-Core MCS (`L_ref`) `59.18%` (`+16.33 pp`, `23`-cluster CI `[+3.92, +29.09]`, `p < 0.05`!, `93.9%` PB)**. **CASF-2016 `beta.4` Pure-Rust Scoring:** `3dx2`/`3g2z` unblocked, `3bv9` + `4` `Hg`/`As` fail-closed (`280/285` scored, **`r = 0.99755`**, `MAE = 0.0779 kcal/mol` vs C++ Vina) |
| **Full 9-Module `kite-md` Parity (`N = 10`, `4,753` total / `2,353` core-dynamics frames) & Extended `1.0 ns` Cavity-Aware Null-Baseline `HydroSite md_gist` (`N = 6`, `n = 27` Blind `HOH`)** | **Completed & archived in Phase V4.2 on frozen `v1.0.0-beta.4` (`docs/21`, `docs/22`, `fixtures/validation_phase_v4/study_v4_2{a,b}_*.json`)** — **Study V4.2A (`3` GROMACS `1,001`-frame Zn holo + `7` unrestrained `250 ps` OpenMM `amber14+TIP3P` = `4,753` total / `2,353` core-dynamics frames [`stride=5` on GROMACS core dynamics, `stride=1` on `3,003` H-bond/metal frames]):** Backbone RMSD **`r = 0.99991` (`0.00081 Å`)**, Cα RMSF **`r = 1.00000` (`0.00013 Å`)**, Mass-wtd Rg **`r = 1.00000` (`0.00001 Å`)**, SASA **`0.297%` rel. MAE (`r = 0.96562`)**, PCA `PC1/PC2 \|r\| = 1.00000` (`ΔVar₂ 0.0002 pp`), DCCM **`r = 1.00000` (`MAE 0.00019`)**, DSSP 3-state **`99.48%`** (`H 0.43` / `E 0.07 pp`), Explicit-H H-Bonds **`Baker–Hubbard r = 0.9912`** (`MAE 1.50 pp`) / **`Luzar–Chandler r = 0.9959`** (`MAE 0.30 pp`), Metal `ZN` **`100.0%` exact per-frame CN (`0.00000 Å` MAE)** *(water bridges N/A on pre-stripped dry GROMACS `.gro`)*. **Study V4.2B (`6 × 1.0 ns` OpenMM TIP3P, `151,465` atoms, `n = 27` blind crystal `HOH`, `258–645 ms`/pocket):** Blind `HOH` recovery vs `1,000`-trial cavity-aware random nulls: **`≤ 1.0 Å` `11/27 (40.74%)`** (`R=6 Å` prot. `EF = 2.57×, p = 0.002`; `R=8 Å` `EF = 3.77×, p = 0.001`), **`≤ 1.5 Å` `17/27 (62.96%)`** (`R=6 Å` `1.61×, p = 0.003`; `R=8 Å` `2.18×, p = 0.001`), **`≤ 2.0 Å` `23/27 (85.19%)`** (`R=6 Å` `1.37×, p = 0.004`; `R=8 Å` `1.73×, p = 0.001`); Same-frame Reference GIST (`n = 142`, `10k`-boot `95%` CI): **`−TΔS ρ = +0.7451` `[0.659, 0.809]`**, **`ΔH ρ = +0.6434` `[0.529, 0.739]`**, **net `ΔG ρ = +0.5474` `[0.419, 0.661]`** *(honestly below `0.70` stretch gate; diagnosed `87.5%` single-voxel `0.05` occupancy floor at `hydrosite.rs:604`, subsequently fixed post-freeze via exact individual-oxygen frame-deduplicated `1.0 Å` sphere integration + symmetric `r_vox` halo — verified in paired ablation `hydrosite_sphere_occ_ablation.json`: exact `120f` Rust↔Python `r = 0.9999` (`144/144` within `±0.005`), `120f→500f` convergence `r = 0.9943`, `g(r) ρ = 0.4446 → 0.9288`, `≤ 0.05` `87.5% → 4.86%`, `min = 0.01`, `0/144` exact zeros, `= 1.00` `0.69%`; independent blind `HOH` recovery unchanged within noise at `+1/0/−1` sites and `ΔG ρ` remained within baseline `95%` CI (`0.5474 → 0.5099`))* |
| **Extended `N = 50` Experimental EMDB/PDB Cryo-EM (`1.79–4.20 Å`) & `10,000`-Compound Real LIT-PCBA Scale / Crash-Resume** | **Completed & archived in Phase V4.3 on frozen `v1.0.0-beta.4` (`docs/23`, `docs/24`, `fixtures/validation_phase_v4/study_v4_3{a,b}_*.json`)** — **Cryo-EM (`N = 50`: `30` V1 + `20` new `FULLOVERLAP` entries — `PARTIAL / MIXED` gate):** Decoy **`50/50 (100%)`**, Half-Map 3D FFT `FSC = 0.143` vs EMDB **`ρ = +0.9424` `[0.855, 0.981]` (`r = +0.9512`)**, `9/9` real maps vs `numpy.fft.fftn` **`\|Δres_0.143\| ≤ 4.78 × 10⁻⁵ Å`**, `5/5` Python Voronoi Q-score **`\|ΔQ\| ≤ 4 × 10⁻⁵`** (`0.000000` on `2` new V4.3A maps; `1–4 × 10⁻⁵` on `3` V1 maps), unfiltered `N = 50` Q-score vs res Spearman **`ρ = −0.7941`** (PASS) & Pearson `r = −0.6645` `[−0.912, −0.397]` *(fails preregistered `r ≤ −0.75` gate due to `1` mis-aligned EMDB deposition `EMD-81311/27OV`; aligned `N = 49` sensitivity **`r = −0.8621`**, **`ρ = −0.8371`**, `FSC ρ = +0.9392`)*, mean `78 ms` Q / `1.94 s` FSC. **`10,000` Unique Real LIT-PCBA Scale (`PASS`):** `35.18 MB` SDF streaming index **`104 ms` / `3.47 MiB` RSS** (`500` seeks `4 ms`), live `2,000`-ligand `vina --batch` torn-tail crash-resume (`1,808` docked + `192/192` intentional `stereo-defining H` fail-closed = `2,000/2,000`, **`46/46` scored + `4/4` fail-closed pre-crash audit slice bit-identical `max \|Δ\| = 0.0000`**, Peak RSS **`1.23 GiB ≤ 2.0 GiB`**), `10k` `enrichment.rs` **`5 ms`** (`\|ΔEF1%\| = 0`, `\|ΔBEDROC\| = 10⁻⁶`) + `StrictRdkitMurcko` **`202 ms`** (`4,084` unique scaffolds) |
| **Physical Linux Desktop (Wayland/X11, NVIDIA/Mesa), Sustained Tablet QA, Cross-OS Reproducibility & Unaided External Lab Reproduction (`docs/09` §3.4)** | **Superseded as software-tag prerequisite; deferred external/hardware qualification** (macOS Apple Silicon & Windows x64 verified locally) |

---

## Reproducibility: Permanent Offline CI & Gold Benchmark Commands

All offline parity suites run automatically in GitHub Actions CI (Linux & Windows) with zero external downloads:

```powershell
# 1. Full Rust workspace clippy + tests (includes all 8 stages' offline parity suites)
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace

# 2. Individual offline scientific parity suites (< 2 s each)
cargo test -p kite-studio-core --test medchem_rdkit_parity
cargo test -p kite-studio-core --test sasa_interactions_parity
cargo test -p kite-studio-core --test superpose_scientific_parity
cargo test -p kite-studio-core --test discovery_scientific_parity
cargo test -p kite-studio-core --test meeko_pdbqt_parity
cargo test -p kite-studio-core --test prep_pdbqt_integrity
cargo test -p kite-studio-core --test pose_trust_validation
cargo test -p kite-studio-core --test conformer3d_validation
cargo test -p kite-studio-core --test kite_script_validation
cargo test -p kite-md --test md_scientific_parity

# 3. Verify pinned smoke & Astex85 3-seed benchmark reports (CI-checked)
cargo run --bin kite-cli -- bench --verify-report fixtures/bench_smoke/baseline_v0.3.24.json
cargo run --bin kite-cli -- bench --verify-report fixtures/bench_smoke/ablation_v0.4.0_chemgraph.json
cargo run --bin kite-cli -- bench --verify-report fixtures/bench_astex85/astex85_v0.3.24_prep_v1_3seed.json
cargo run --bin kite-cli -- bench --verify-report fixtures/bench_astex85/astex85_v0.4.0_prep_v2_3seed.json
cargo run --bin kite-cli -- bench --compare fixtures/bench_astex85/astex85_v0.3.24_prep_v1_3seed.json fixtures/bench_astex85/astex85_v0.4.0_prep_v2_3seed.json

# 4. Full external 30-complex, 3x1001-frame MD & 85x3-seed Astex85 benchmarks (requires cached PDBs/maps/MD)
node scripts/fetch_astex85.mjs --out /tmp/kite-astex85-cache
cargo run --release --bin kite-cli -- bench --suite astex85 --engine vina --seeds 42,43,44 --exhaustiveness 8 --jobs 8 --pdb-dir /tmp/kite-astex85-cache --out fixtures/bench_astex85/astex85_v0.4.0_prep_v2_3seed.json
cargo test -p kite-studio-core --release --test density_wwpdb_benchmark -- --ignored --nocapture
cargo test -p kite-studio-core --release --test sasa_interactions_benchmark -- --ignored --nocapture
cargo test -p kite-studio-core --release --test superpose_gold_benchmark -- --ignored --nocapture
cargo test -p kite-studio-core --release --test discovery_gold_benchmark -- --ignored --nocapture
cargo test -p kite-md --release --test md_gold_benchmark -- --ignored --nocapture
```

---

## Transparent Residual Limitations & Scope Boundaries

To uphold rigorous scientific transparency, KITE Studio explicitly documents and labels the following physical boundaries:

1. **Exploratory `Beta` Modules (`HydroSite`, `Trust Shield`, `Mutation Lab`, `Pocket Hunter`):** All four panels carry explicit `Beta` indicators in the UI. Static `crystal_probe_grid` HydroSite reports **strictly unitless frustration scores (`site_score ∈ [-1, +1]`)** and never outputs `kcal/mol` `ΔG` or `−TΔS` without an explicit-solvent MD trajectory. Explicit-solvent `md_gist` mode has been externally benchmarked in Phase V3 (`docs/18`, `200 ps`, `101` sites: `ΔG ρ = +0.8015`) and extended in Phase V4.2 (`docs/22`, `6 × 1.0 ns` `OpenMM 8.6.1` `amber14+TIP3P`, `n = 27` blind crystal `HOH`, `258–645 ms`/pocket): blind crystal `HOH` spatial recovery beats `1,000`-trial cavity-aware random nulls at every cutoff (`≤ 1.0/1.5/2.0 Å`: `40.7%/63.0%/85.2%`; `R=6 Å` protocol-exact `EF = 2.57×/1.61×/1.37×`, `p = 0.002/0.003/0.004`; `R=8 Å` `EF = 3.77×/2.18×/1.73×`, `p = 0.001`), while `1.0 ns` thermodynamics achieve `−TΔS ρ = +0.7451`, `ΔH ρ = +0.6434`, and net `ΔG ρ = +0.5474` (with `87.5%` single-voxel `0.05` occupancy floor saturation documented on `beta.4` and resolved post-freeze via exact individual-oxygen frame-deduplicated `1.0 Å` sphere integration: `500f occ r = 0.9943`, `120f r = 0.9999`), confirming it as a fast interactive hydration locator/triage proxy distinct from multi-nanosecond full-PME `CPPTRAJ GIST` absolute `ΔG`.
2. **Rigid-Backbone Mutation Triage:** `mutation.rs` uses Dunbrack/Lovell rotamer packing + Trott & Olson (2010) Vina scoring on a rigid backbone. It reliably flags direct steric resistance (`T315I`, `T670I`, `T790M`) and sidechain H-bond losses, but cannot capture kinetic ATP-`K_m` shifts (`1M17 T766M` Erlotinib), backbone-NH-only contacts (`D381A`), or large loop/DFG rearrangements; it is a fast triage filter, not an alchemical FEP+ replacement.
3. **Density Studio Resolution Extremes:** On standard X-ray structures (`1.60–2.80 Å`), KITE matches wwPDB RSCC within `Med|Δ| = 0.0145`. At ultra-high atomic resolution (`≤ 1.1 Å`, e.g., `3K34`, `3HS4`), isotropic Gaussian form factors cannot capture anisotropic ADP ellipsoids or explicit valence bonding density; at low resolution (`≥ 3.0 Å`), bulk-solvent masks dominate RSR variance.
4. **MD Periodic Boundary Geometry & Heavy-Atom `Rg` Selection (`C-02`, `C-06`):** `kite-md` supports **general triclinic and orthorhombic minimum-image PBC unwrapping** anchored to the protein Cα center of mass (`box_angstrom` full 3×3 matrix via fractional lattice reduction; earlier `v0.3.0` orthorhombic-only limitation has been resolved). For atom selection vs calculation (`C-06`): `MdTopology::solute_atoms` retains explicit `H`/`D` atoms whether `strip_solvent` is enabled or disabled (`strip_solvent` removes solvent residues such as `HOH` only); `H`/`D` are excluded when constructing index masks (`backbone_indices` selects `N, CA, C, O` excluding `OXT`; `protein_indices` / `rg_selection_indices` selects all heavy protein/nucleic atoms **including** C-terminal `OXT` and excluding `H`/`D`). `compute_mass_weighted_rg_subset_opt` computes exact IUPAC mass-weighted `Rg` over any supplied index slice; when evaluated on `rg_selection_indices`, it matches heavy-atom reference calculations to `< 1e-4 Å`, while in Claude's local audit on protonated MD trajectories it sat `0.008–0.010 Å` below all-atom `gmx gyrate` (`Protein` group including explicit `H`).
5. **Desktop External Engines vs Browser Pure-Rust WASM Engine:** KITE Studio contains **zero placeholder/fake docking scorers**. Desktop production docking invokes real external engines (`vina`, `qvina2`, `qvina-w`, `smina`, `gnina`, `autodock-gpu`, optional `kite` / KITE Apex) via audited subprocess manifests, while the zero-install Web App executes KITE Studio's clean-room pure-Rust WebAssembly implementation of the AutoDock Vina / Vinardo empirical scoring function (`vina_wasm.rs`, explicitly distinguished from upstream C++ AutoDock Vina in generated Methods text).
