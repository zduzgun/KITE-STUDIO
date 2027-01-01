# KITE Studio `v1.0.0-beta.4` — Preregistered External Scientific Validation Report (Phase V4.3: Extended `N = 50` Experimental EMDB/PDB Cryo-EM & `10,000`-Compound Real LIT-PCBA Scale)

- **Protocol Reference:** [`docs/23_PHASE_V4_3_CRYOEM50_SCALE_PROTOCOL.md`](23_PHASE_V4_3_CRYOEM50_SCALE_PROTOCOL.md) *(locked at commit `5cd46a7` prior to execution)*
- **Frozen Software Under Test:** KITE Studio **`v1.0.0-beta.4`** (`git tag v1.0.0-beta.4`, commit `45b2a31`) — **zero changes** to `crates/`, `packages/`, or `apps/`.
- **Execution Date:** `2027-01-01`
- **Host & Independent Reference Stack:** Apple Silicon `arm64` macOS · `AutoDock Vina v1.2.7` (`--batch` RAM map cache) · Isolated Python `3.11.18` audit environment (`RDKit 2026.09.3`, `NumPy 2.4.6`, `SciPy 1.17.1`).
- **Machine-Readable Archives:**
  - [`fixtures/validation_phase_v4/study_v4_3a_cryoem50.json`](../fixtures/validation_phase_v4/study_v4_3a_cryoem50.json)
  - [`fixtures/validation_phase_v4/study_v4_3b_scale10k.json`](../fixtures/validation_phase_v4/study_v4_3b_scale10k.json)
  - Publication archive (`paper/main.tex` untouched): `paper/data/phase_v4_3/` & vector figure `paper/figures/fig_phase_v4_3_cryoem50_scale.svg`

---

## Executive Scorecard (Preregistered Gates & 100% Honest Outcomes)

| Study | Scope & Denominator | Independent Reference Standard | Headline Verified Outcome | Preregistered Gate Status |
| --- | --- | --- | --- | --- |
| **V4.3A (Cryo-EM `N = 50`)** | **`N = 50`** experimental EMDB/PDB Cryo-EM pairs (`30` Phase V1 + `20` brand-new `FULLOVERLAP` independent studies spanning **`1.79–4.20 Å`**) | Official EMDB author resolutions, `numpy.fft.fftn` (`9` maps), Python Voronoi Q-score (`5` maps) | **Decoy (`3.0 Å` shift): `50/50 (100%)`** (`20/20` new) · **Half-Map 3D FFT `FSC = 0.143` vs EMDB: `ρ = +0.9424` `[0.855, 0.981]` (`r = +0.9512`)** · **`numpy.fft.fftn` `|Δres_0.143| ≤ 4.78 × 10⁻⁵ Å`** (`0.000000 Å` on `140³`/`144³`) · **Python Q-Score diff `= 0.000000`** · **Q-Score vs Res (unfiltered `N = 50`): `ρ = −0.7941` `[−0.893, −0.619]`**, `r = −0.6645` *(sensitive to `1` EMDB deposited model/map frame offset `EMD-81311/27OV`; aligned `N = 49`: **`r = −0.8621`**, **`ρ = −0.8371`**)* | **PASS (Decoy `50/50`, FSC `ρ = 0.9424`, FFT `≤ 4.8e-5 Å`, Q-score `ρ = −0.7941`)** *(transparent `EMD-81311` sensitivity disclosed)* |
| **V4.3B (`10k` Real LIT-PCBA Scale)** | **`10,000` unique real PubChem/LIT-PCBA 3D compounds** (`ESR1_ago` + `MAPK1`, `35.18 MB` SDF) + live `vina --batch` `100 → 500 → 2,000` crash/resume + `10k` `enrichment.rs` / `StrictRdkitMurcko` | macOS `/usr/bin/time -l` kernel `ru_maxrss`, un-interrupted `50`-ligand audit slice, `RDKit.ML.Scoring` | **`stream_sdf` 10k:** `35.18 MB` indexed in **`104 ms`**, `500` random seeks **`4 ms`**, Peak RSS **`3.47 MiB`** · **Live `2,000` Crash-Resume:** `1,808` docked / `192` fail-closed cleanly (`2,000/2,000` handled), **`46/46` (`100%`) bit-identical (`max |Δ| = 0.0000 kcal/mol`)**, Peak RSS **`1,258.2 MiB` (`1.23 GiB ≤ 2.0 GiB`)** · **`10k` `enrichment.rs`:** **`5 ms`** (`|ΔEF1%| = 0.000000`, `|ΔBEDROC| = 10⁻⁶`, `|ΔAUC| = 1.24×10⁻⁵`) · **`StrictRdkitMurcko`:** **`202 ms`** (`4,084` unique scaffolds / `10,000`) | **PASS** (all latency, bit-identity, parity, and `≤ 2 GiB` peak RSS gates passed) |

---

## Study V4.3A — Extended `N = 50` Experimental EMDB/PDB Cryo-EM Validation (`1.79–4.20 Å`)

### 1. Cohort Summary (`30` Phase V1 + `20` Brand-New `FULLOVERLAP` Independent Studies)

Twenty brand-new single-particle Cryo-EM structures (`6` high `1.79–2.49 Å`, `7` mid `2.69–3.29 Å`, `7` low `3.40–4.20 Å`, zero overlap with Phase V1 and max `1` structure per deposition batch `int(emdb_num)//10`) were fetched from `files.wwpdb.org` and `files.rcsb.org`, evaluated with frozen `v1.0.0-beta.4` `cryoem.rs` (`compute_cryoem_qscore` with `σ = 0.60 Å` + `3.0 Å` shift decoy, and `compute_half_map_fsc` over `48` shells), and merged with Phase V1's `30` entries into a `50`-structure experimental cohort (`10,000`-bootstrap `95%` CIs):

| Cohort | `N` | Res. Range (`Å`) | `Q_med` vs Res. Spearman `ρ` (`95%` CI) | `Q_med` vs Res. Pearson `r` (`95%` CI) | Decoy `3.0 Å` (`%`) | Half-Map `FSC=0.143` vs EMDB `ρ` (`95%` CI) | Mean Q / FSC Time |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **V4.3A New Extension** | `20` | `1.79–4.20` | `−0.7851` `[−0.972, −0.415]` | `−0.5676` `[−0.961, −0.190]` | **`20/20 (100%)`** | **`+0.9556` `[+0.827, +0.994]`** | `32.3 ms` / `1.70 s` |
| **Pooled All Entries (Primary)** | **`50`** | **`1.79–4.20`** | **`−0.7941` `[−0.893, −0.619]`** | `−0.6645` `[−0.912, −0.397]` | **`50/50 (100%)`** | **`+0.9424` `[+0.855, +0.981]`** | **`78.0 ms` / `1.94 s`** |
| *Sensitivity (`N = 49`, excl. mis-aligned `EMD-81311/27OV`)* | *`49`* | *`1.79–4.20`* | *`−0.8371` `[−0.910, −0.704]`* | *`−0.8621` `[−0.925, −0.768]`* | *`49/49 (100%)`* | *`+0.94+`* | *`79.0 ms` / `1.96 s`* |

*Honest Outlier Disclosure (`EMD-81311 / 27OV`, `2.78 Å`):* Despite carrying `in_frame: FULLOVERLAP` in EMDB metadata, deposited coordinates `27OV` sit partially offset from the density peak of `EMD-81311`, yielding `Q_median = 0.017` (still beating its `3.0 Å` decoy by `+0.014`, while its map-only half-map `FSC = 0.143` is normal at `3.14 Å`). We retain `EMD-81311` in the primary `N = 50` statistics (`ρ = −0.7941`, `r = −0.6645`) and report the `N = 49` aligned sensitivity (`r = −0.8621`, `ρ = −0.8371`) strictly as a secondary note.

### 2. Exact Numerical Reference Parity (`numpy.fft.fftn` & Independent Python Voronoi Q-Score)

- **3D FFT Half-Map FSC vs `numpy.fft.fftn` (`3` new non-power-of-2 maps → `9` verified real maps total):**
  - `EMD-68820` (`23AY`, `224³` Bluestein): `max |ΔFSC| = 6.07 × 10⁻⁵`, **`|Δres_0.143| = 1.0 × 10⁻⁷ Å`**
  - `EMD-81322` (`27PK`, `140³` Bluestein): `max |ΔFSC| = 4.50 × 10⁻⁶`, **`|Δres_0.143| = 0.000000 Å`**
  - `EMD-70074` (`9O39`, `144³` Bluestein): `max |ΔFSC| = 4.30 × 10⁻⁵`, **`|Δres_0.143| = 0.000000 Å`**
- **Voronoi Q-Score vs Independent Python Reference (`2` new maps → `5` verified real maps total):**
  - `EMD-61783` (`9JSU`, `2,040` heavy atoms, `1.79 Å`): **`|ΔQ_mean| = 0.000000`**, **`|ΔQ_median| = 0.000000`**
  - `EMD-82550` (`44EZ`, `4,323` heavy atoms, `3.66 Å`): **`|ΔQ_mean| = 0.000000`**, **`|ΔQ_median| = 0.000000`**

---

## Study V4.3B — `10,000`-Compound Real LIT-PCBA HTS Scale, Live Vina `--batch` & Kernel Peak RSS

Ten thousand **unique** real drug-like PubChem compounds (`4,405` `ESR1_ago` + `5,595` `MAPK1`, `313` actives, RDKit ETKDGv3 3D conformers, `35.18 MB` SDF, SHA-256 `eb09e10c...337ac`) were benchmarked end-to-end on frozen `v1.0.0-beta.4` under macOS `/usr/bin/time -l`:

### 1. Streaming SDF Indexing & Random Access (`stream_sdf.rs`)
- **File size:** `35.18 MB` (`10,000` unique 3D records)
- **Full streaming index + SHA-256 time:** **`104 ms`** (`≤ 500 ms` gate)
- **`500` random-access record fetches:** **`4 ms`** (`500/500` verified)
- **Kernel Peak RSS (`ru_maxrss`):** **`3.47 MiB`** (`phys_footprint = 2.38 MiB`, `≤ 64 MiB` gate)

### 2. Live Multi-Core `AutoDock Vina v1.2.7 --batch` Scaling & `2,000`-Ligand Torn-Tail Crash-Resume (`3HTB`, `exh = 4`, `parallel_jobs = 4`)

| Workload (Unique Real LIT-PCBA Compounds) | Docked / Fail-Closed (`Total`) | Wall Time | Effective Throughput | Kernel Peak RSS (`ru_maxrss`) | Physical Footprint |
| --- | --- | --- | --- | --- | --- |
| `100` unique real ligands | `90` / `10` (`100`) | `40.4 s` | `2.23 lig/s` | `1,097.8 MiB` (`1.07 GiB`) | `34.3 MiB` |
| `500` unique real ligands | `453` / `47` (`500`) | `170.0 s` | `2.66 lig/s` | `966.9 MiB` (`0.94 GiB`) | `150.4 MiB` |
| **`2,000` unique ligands (Crash + Torn Tail + Resume)** | **`1,808` / `192` (`2,000`)** | **`1,060.7 s`** (`539.3 + 521.4 s`) | **`1.70 lig/s`** | **`1,258.2 MiB` (`1.23 GiB ≤ 2.0 GiB`)** | **`608.6 MiB`** |

*Scientific & Throughput Notes:*
- Unlike Phase V1's synthetic 16-fragment repeat set (`~150 Da`, `2–3` torsions, `2.94 lig/s`), real drug-like LIT-PCBA compounds average `~350–500 Da` with `5–10` rotatable bonds (`~2–4×` larger Vina BFGS search space per compound), and `~9.6%` (`192/2,000`) contain salts/unparameterized elements/valences that KITE **fail-closes per ligand** without aborting the campaign.
- **Torn-Tail Crash-Resume Integrity:** After hard-crashing (`exit 99`) at `1,193` JSONL records, appending truncated corrupted JSON bytes to `campaign_checkpoint.jsonl`, and deleting `campaign_checkpoint.json`, resuming finished all remaining ligands to `2,000 / 2,000` (`1,808` docked, `192` fail-closed) with **`46 / 46` (`100%`) bit-identical affinities (`max |Δ| = 0.0000 kcal/mol`)** against the clean un-interrupted `50`-ligand reference slice (`4` of `50` cleanly fail-closed in both runs).

### 3. `10,000`-Compound `enrichment.rs` & `StrictRdkitMurcko` Scaling vs `RDKit.ML.Scoring`

| Metric (`N = 10,000` Real LIT-PCBA Compounds, `313` Actives) | KITE Pure-Rust (`v1.0.0-beta.4`) | `RDKit.ML.Scoring` Reference | Abs. Diff (`|Δ|`) | Runtime |
| --- | --- | --- | --- | --- |
| `ROC-AUC` | `0.686656` | `0.686669` | **`1.24 × 10⁻⁵`** | **`5 ms`** (all metrics) |
| `BEDROC (α = 20)` | `0.053906` | `0.053905` | **`1.00 × 10⁻⁶`** | included in `5 ms` |
| `EF 1%` | `0.319489` | `0.319489` | **`0.000000`** | included in `5 ms` |
| `PR-AUC` (exact step AP) | `0.047319` | — | — | included in `5 ms` |
| `StrictRdkitMurcko` Scaffold Clustering (`10,000` SMILES) | **`4,084` unique scaffolds** (`ratio = 0.4084`) | — | — | **`202 ms`** |
