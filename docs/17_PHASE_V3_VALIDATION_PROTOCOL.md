# KITE Studio `v1.0.0-beta.3` — Preregistered External Scientific Validation Protocol (Phase V3)

- **Protocol Date:** 2026-12-31
- **Status:** **LOCKED PRIOR TO EXECUTION** *(committed before running Phase V3 experiments; zero cherry-picking or post-hoc threshold tuning)*
- **Frozen Software Under Test:** KITE Studio **`v1.0.0-beta.3`** (`git tag v1.0.0-beta.3`, commit `3606c19`, Zero-GPL pure-Rust core `crates/kite-studio-core` + `crates/kite-md` + `crates/kite-wasm`, unaltered during Phase V3 data collection)
- **Independent External Reference Stack (Isolated Validation Environment, Zero Bundled Dependencies):**
  - `Meeko 0.9.0` (`Polymer` / `mk_prepare_receptor` AD4 receptor preparation)
  - `PROPKA 3.5.1` (`propka.run.single` empirical protein `pKa` adjudication)
  - `MDTraj 1.11.1` (trajectory I/O & independent geometric / Baker–Hubbard H-bond occupancy)
  - `OpenMM 8.6.1` (`amber14-all` + explicit `TIP3P` solvent MD on Apple Silicon)
  - `RDKit 2026.9.3`, `PoseBusters 0.7.1`, `NumPy 2.4.6`, `SciPy 1.17.1`
- **Public-Only Artifact Policy:** Zero licensed PDBbind/CASF coordinates are copied into this repository. All Phase V3 receptors come strictly from public RCSB PDB entries (`CC0`), and only aggregated JSON metrics & reports are committed under `fixtures/validation_phase_v3/` and `docs/18_PHASE_V3_VALIDATION_REPORT.md`.

---

## Study V3.1 — Receptor PDBQT Parity (`Meeko 0.9.0`), Protein Titration (`PROPKA 3.5.1`) & Experimental Aqueous Ligand `pKa`

### V3.1A — Receptor Heavy-Atom AD4 Typing & Polar-`HD` Parity vs Official `Meeko 0.9.0` (`N = 25` Public Crystal Receptors)
- **Dataset:** `25` diverse public RCSB PDB crystal structures spanning kinases, proteases, nuclear receptors, transferases, hydrolases, and metalloproteins (`2HYY`, `3HTB`, `4DFR`, `1HSG`, `1STP`, `1U4D`, `1M17`, `1IEP`, `1HVR`, `1ABE`, `1ACJ`, `1G9V`, `1HWI`, `1LPZ`, `1MMV`, `1N2J`, `1OQ5`, `1OWE`, `1Q1G`, `1R55`, `1S19`, `1T40`, `1UNL`, `1W1P`, `1XM6`).
- **Protocol:** Strip waters/ligands identically on the primary biological chain(s) so both `KITE Studio v1.0.0-beta.3` (`prepare_docking_inputs` + `write_vina_receptor_pdbqt`, `receptor-prep-v3-hnet`, `PhysiologicalPh74`) and official `Meeko 0.9.0` (`Polymer` with standard `RDKit` template hydrogenation at pH 7.4) prepare identical heavy receptor atoms. Match atoms canonically by `(chain, res_seq, res_name, atom_name)`.
- **Metrics & Gate:**
  - Exact heavy-atom AD4 type agreement (`A, C, N, NA, OA, S, SA`) across all matched standard receptor heavy atoms (**target gate: `≥ 99.0%`**).
  - Exact attached polar-`HD` count agreement per heavy atom (accounting separately for neutral histidine `HID`/`HIE` tautomer symmetry vs true typing mismatches).
  - Partial charge correlation (`Pearson r`) and `MAE` (noting KITE's pure-Rust Gasteiger/template partial charges vs Meeko/AutoDock Amber/Gasteiger templates).

### V3.1B — Protein Residue Titration Adjudication vs Official `PROPKA 3.5.1` (`N = 30` Crystal Proteins, `pH 7.4`)
- **Dataset:** The `25` public crystal receptors above plus `5` classic pKa-shift benchmarks (`1XDN`, `2CBA`, `1LZT`, `3ERT`, `1M48` -> `N = 30` total).
- **Protocol:** Run `PROPKA 3.5.1` (`pH = 7.4`) on every crystal receptor. Compare KITE's fixed-template `PhysiologicalPh74` protonation states (`ASP-`, `GLU-`, `LYS+`, `ARG+`, `HIS0`, `CYS0`, `TYR0`) against `PROPKA 3.5.1` microenvironment-predicted states across all titratable residues.
- **Metrics & Scientific Transparency:**
  - Per-residue-class concordance (`ASP`, `GLU`, `LYS`, `ARG`, `HIS`, `CYS`, `TYR`) and overall fraction of residues with shifted buried/catalytic `pKa` (`|pKa_shift|`) across both whole proteins and `< 6.0 Å` active-site pockets.
  - Explicit quantitative guidance defining when KITE's built-in `PhysiologicalPh74` suffices vs when users should pre-protonate catalytic residues externally (`CrystalAsIs`).

### V3.1C — Ligand `pH 7.4` Ionization vs Experimental Aqueous `pKa` Benchmark (`N = 50` Drug & Medicinal Chemotypes)
- **Dataset:** `50` diverse drugs and medicinal-chemistry functional groups with published experimental aqueous `pKa` values (CRC Handbook / Avdeef / DrugBank), covering carboxylic acids, aliphatic primary/secondary/tertiary amines, piperazines, amidines, guanidines, anilines, pyridines, imidazoles, phenols, sulfonamides, tetrazoles, barbiturates/imides, phosphonates, zwitterions, and neutral amides/esters.
- **Metrics & Gate:** Dominant microstate net-formal-charge concordance at `pH 7.4` (**target gate: `≥ 90.0%`** overall; separate breakdown for clear `|pKa − 7.4| ≥ 1.0` vs borderline `pKa ∈ (6.4, 8.4)` chemotypes).

---

## Study V3.2 — `kite-md` Multi-Frame H-Bond Occupancy vs `MDTraj 1.11.1`

- **Datasets:**
  1. All `3 × 1,001`-frame real GROMACS MD trajectories (`md_sample/CA1_comp1_2foy_Rep2`, `CA2_comp1_2fou_Rep1`, `CA2_comp3_DL-Homocysteine_Rep1`) plus the `60`-frame `3HTB` demo (`fixtures/samples/md/pocket_demo`).
  2. All `6` newly generated explicit-solvent hydrated `OpenMM 8.6.1` trajectories from Study V3.3 (backbone/pocket intra-protein H-bonds).
- **Independent Reference:**
  1. **Geometric Parity Reference (`MDTraj 1.11.1`):** Exact donor–acceptor distance (`≤ 3.5 Å`) and D–H···A angle (`≥ 120°`, matching `kite-md`'s documented criterion) computed directly from `MDTraj`-loaded `.gro + .xtc` coordinates.
  2. **Standard Literature Reference (`MDTraj.baker_hubbard`):** Strict `H···A ≤ 2.5 Å`, `D–H···A ≥ 120°` criterion to measure practical cross-tool agreement.
- **Metrics & Gate:** Exact-criterion residue-level H-bond occupancy **`Pearson r ≥ 0.99`**, **`MAE ≤ 1.0 pp`**; cross-criterion `baker_hubbard` concordance reported transparently.

---

## Study V3.3 — Real Explicit-Solvent Hydrated MD (`OpenMM 8.6.1` TIP3P) — `HydroSite md_gist` vs Reference GIST & Blind Crystal Waters

- **Dataset (`N = 6` Diverse Public Apo Crystal Pockets — Crystallographic `HOH` Strictly Held Out Before Solvation):**
  1. `3HTB` (T4 Lysozyme L99A/M102Q — hydrophobic cavity + polar `Gln102`)
  2. `2HYY` (Human ABL1 Kinase — deep hinge/DFG binding pocket)
  3. `4DFR` (E. coli DHFR — polar folate/cofactor cleft)
  4. `1HSG` (HIV-1 Protease — iconic catalytic `Asp25`/flap water `W301` pocket)
  5. `1STP` (Streptavidin — ordered biotin-site water network)
  6. `1ABE` (L-Arabinose-binding protein — high-resolution `1.7 Å` buried polar water network)
- **OpenMM `8.6.1` Explicit-Solvent Protocol (Nguyen *et al.* 2012 Restrained-Solute GIST Setup):**
  - Strip ligands & crystallographic waters (`HOH` saved separately as blind ground truth); add missing hydrogens at `pH 7.4` with `OpenMM Modeller`; solvate in orthorhombic `TIP3P` water box (`10.0 Å` padding, `0.15 M` NaCl); `amber14-all.xml` + `amber14/tip3p.xml`; PME (`1.0 nm` cutoff); harmonic positional restraints (`10.0 kcal/mol/Å²`) on all heavy protein atoms; energy minimization + `20 ps` NVT equilibration (`300 K`, LangevinMiddleIntegrator `2 fs` step) + **`200 ps` production (`200` snapshots at `1 ps` intervals)** exported to `.gro + .xtc` via `MDTraj 1.11.1`.
- **KITE Studio Evaluation:** Run `StudioCore::open_md_session` + `StudioCore::analyze_hydrosite` (`md_gist`, `radius = 8.0 Å` around the held-out crystal ligand centroid, `spacing = 0.50 Å`, `max_frames = 200`, `temperature_k = 300.0`).
- **Independent Reference Evaluations:**
  1. **Voxel Oxygen Density `g(r)` Parity:** Compare KITE's `md_gist` `g_ratio` at every predicted site against an independent NumPy/SciPy PBC-unwrapped, Kabsch-aligned `0.50 Å` voxel density grid (`target: r ≥ 0.98`).
  2. **Reference GIST Entropy & Solute–Water Energy Ranking:** Compute exact 1st-nearest-neighbor Kozachenko–Leonenko translational entropy (`−TΔS_trans`), 3D quaternion orientational entropy (`−TΔS_orient` from explicit TIP3P `O–H1/O–H2` vectors), and Amber/TIP3P solute–water Coulomb+LJ interaction energy (`ΔE_sw`) at each hydration site. Report `Spearman ρ` and `Pearson r` against KITE's `HydroSite md_gist` `ΔG`, `ΔH`, and `−TΔS`, plus transparent calibration residual reporting.
  3. **Blind Crystallographic Water Recovery:** Fraction of held-out X-ray pocket `HOH` waters (`≤ 6.0 Å` from ligand centroid) recovered within `≤ 1.5 Å` and `≤ 2.0 Å` by KITE's `md_gist` peaks vs uniform random sphere expectation.
