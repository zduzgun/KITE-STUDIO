# KITE Studio `v1.0.0-beta.4` — Preregistered External Scientific Validation Protocol (Phase V4.3: Extended `N = 50` Experimental EMDB/PDB Cryo-EM & `10,000`-Compound Real HTS Scale Benchmark)

- **Protocol Version:** `v4.3-preregistered`
- **Lock Date:** `2027-01-01` *(locked in git prior to running any Phase V4.3 fetch, docking, or analysis)*
- **Frozen Software Under Test:** KITE Studio **`v1.0.0-beta.4`** (`git tag v1.0.0-beta.4`, commit `45b2a31`) — **zero modifications** to `crates/`, `packages/`, or `apps/` during Phase V4.3 execution.
- **Host & Independent Reference Stack:** Apple Silicon `arm64` macOS · `AutoDock Vina v1.2.7` (`--batch` RAM map cache) · Isolated Python `3.11.18` audit environment (`RDKit 2026.09.3`, `NumPy 2.4.6`, `SciPy 1.17.1`, `mrcfile`).
- **Data Hygiene:** Multi-GB raw Cryo-EM `.map` files and temporary `.sdf` files are deleted after verification; only compact machine-readable JSON results, SHA-256 digests, and vector figures are archived in `fixtures/validation_phase_v4/` and `paper/data/phase_v4_3/`.

---

## Study V4.3A — Extended `N = 50` Experimental EMDB/PDB Cryo-EM Validation (`1.5–4.5 Å`)

- **Gap Closed:** Phase V1 (`docs/14`) validated `30` EMDB/PDB pairs (`2.17–3.98 Å`), whereas `docs/09` §3.4 specified a `50`-pair experimental EMDB/PDB target across the full single-particle resolution spectrum.
- **Objective Cohort Extension (`+20` Brand-New Public EMDB/PDB Entries → Total `N = 50`):**
  - Query the official EBI EMDB REST API (`https://www.ebi.ac.uk/emdb/api/search/...`) for **`20` brand-new single-particle Cryo-EM entries** with zero overlap with Phase V1's `30` EMDB IDs (`fixtures/validation_phase_v1/study_v1_3_cryoem30_summary.json`), box dimensions `≤ 256³` (matching `MAX_FSC_VOXELS`), deposited half-maps (`emd_XXXXX_half_map_{1,2}.map.gz`), primary map (`emd_XXXXX.map.gz`), and fitted RCSB PDB/mmCIF coordinates (`≥ 1,000` heavy atoms), stratified across:
    - High / ultra-high resolution (`1.50–2.49 Å`): `6` new entries
    - Mid resolution (`2.50–3.29 Å`): `7` new entries
    - Low resolution (`3.30–4.50 Å`): `7` new entries
- **Evaluated Metrics (Reported Both on the Independent `N = 20` Extension & Pooled `N = 50` Cohort with `10,000`-Bootstrap `95%` CIs):**
  1. **Voronoi Q-Score vs EMDB Author Resolution:** Pearson `r` & Spearman `ρ` for `q_mean` and `q_median` (`sigma = 0.60 Å`, `8`-direction Fibonacci radial shells).
  2. **`3.0 Å` Rigid-Shift Decoy Discrimination:** Exact fraction of maps where `Q_native > Q_decoy` (`target: 20/20` extension, `50/50` pooled).
  3. **Pure-Rust 3D FFT Half-Map `FSC = 0.143` vs EMDB Author Resolution:** Spearman `ρ` & Pearson `r` across all `50` half-map pairs.
  4. **Exact Reference Parity Sub-Audit:** Full 3D FFT curve & `res_0.143` diff vs `numpy.fft.fftn` on `4` new non-power-of-2 / power-of-2 maps (expanding total FFT parity proofs to `10` real maps) + independent Python Voronoi Q-score parity on `3` new entries (total `6`).
- **Pre-Specified Qualification Gates:**
  - Pooled `N = 50` `q_median` vs resolution `r ≤ −0.75` (`95% CI` strictly `< −0.60`).
  - Decoy discrimination `50 / 50` (`100%`).
  - Pooled `N = 50` half-map `FSC = 0.143` vs EMDB resolution `ρ ≥ 0.90`.
  - Exact `numpy.fft.fftn` `|Δres_0.143| ≤ 0.001 Å`.

---

## Study V4.3B — `10,000`-Compound Real LIT-PCBA HTS Scale, Live Vina `--batch` Throughput & Kernel Peak RSS Stress Test

- **Gap Closed:** Phase V1 (`docs/14`) tested `10,000` synthetic SDF repeats (`16 × 625`) for streaming indexing and `1,000` ligands with legacy per-ligand Vina (`2.94 lig/s`). Phase V4.3B evaluates **10,000 unique real PubChem/LIT-PCBA drug-like compounds** (`ESR1_ago` + `MAPK1` official SMILES converted to unique 3D conformers via RDKit ETKDGv3) on **`v1.0.0-beta.4`** with native **AutoDock Vina `v1.2.7 --batch`** RAM map caching.
- **Four Measured Production Benchmarks:**
  1. **`10,000`-Unique-Compound `stream_sdf.rs` Index & Random Access:** File size (MB), SHA-256, full streaming index time (ms), `500` random-access record fetches (ms), and OS kernel peak RSS (`ru_maxrss`).
  2. **Live `vina --batch` Scaling Curve (`100 → 500 → 2,000` Unique Real LIT-PCBA Compounds on `3HTB`, `exh = 4, seed = 42`):** Wall time, throughput (`ligands/s`), speedup over Phase V1 per-ligand baseline (`2.94 lig/s`), and OS kernel peak RSS (`≤ 2.0 GiB` hard ceiling).
  3. **Live `2,000`-Unique-Ligand Torn-Tail Crash & Resume Audit:** Interrupt mid-run (`~1,000` ligands), append corrupted truncated JSONL bytes to `campaign_checkpoint.jsonl`, delete summary JSON, resume to **`2,000 / 2,000`**, and verify **`50 / 50` bit-identical scores (`max |Δ| = 0.0000 kcal/mol`)** against clean un-interrupted runs.
  4. **`10,000`-Compound `enrichment.rs` + `StrictRdkitMurcko` Scaling:** Full `10,000`-compound ROC-AUC, PR-AUC, EF1%, BEDROC(20), and Bemis–Murcko scaffold clustering latency + exact numerical parity vs `RDKit.ML.Scoring`.
- **Pre-Specified Qualification Gates:**
  - `10,000`-compound real SDF index `≤ 500 ms` and kernel peak RSS `≤ 64 MiB`.
  - Live `2,000`-ligand `vina --batch` crash-resume `2,000 / 2,000` completed, `50 / 50` bit-identical (`max |Δ| = 0.0000`), and kernel peak RSS `≤ 2.0 GiB`.
  - `10,000`-compound `enrichment.rs` runtime `≤ 2.0 s` with `max |Δ| ≤ 0.0005` vs `RDKit.ML.Scoring`.

---

## Archival Outputs

- Machine-readable results: `fixtures/validation_phase_v4/study_v4_3{a,b}_*.json`
- Full report: `docs/24_PHASE_V4_3_CRYOEM50_SCALE_REPORT.md` (+ summary row in `docs/08_SCIENTIFIC_VALIDATION_REPORT.md`)
- Publication archive (`paper/main.tex` untouched): `paper/data/phase_v4_3/` + vector figure `paper/figures/fig_phase_v4_3_cryoem50_scale.svg` + master `paper/data/MANIFEST.md`.
