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
| **V4.3A (Cryo-EM `N = 50`)** | **`N = 50`** experimental EMDB/PDB Cryo-EM pairs (`30` Phase V1 + `20` brand-new `FULLOVERLAP` entries spanning **`1.79–4.20 Å`**) | Official EMDB author resolutions, `numpy.fft.fftn` (`9` maps vs `10` planned), Python Voronoi Q-score (`5` maps vs `6` planned) | **Decoy (`3.0 Å` shift): `50/50 (100%)`** (`20/20` new) · **Half-Map 3D FFT `FSC = 0.143` vs EMDB: `ρ = +0.9424` `[0.855, 0.981]` (`r = +0.9512`)** · **`numpy.fft.fftn` (`9/9`):** `\|Δres_0.143\| ≤ 4.78 × 10⁻⁵ Å` (`0.000000 Å` on `140³`/`144³`) · **Python Voronoi Q-Score (`5/5`):** `\|ΔQ\| ≤ 4 × 10⁻⁵` (`0.000000` on `2` new V4.3A maps; `1–4 × 10⁻⁵` on `3` V1 maps) · **Unfiltered `N = 50` Q-Score vs Res:** Spearman **`ρ = −0.7941` `[−0.893, −0.619]`** (PASS), **Pearson `r = −0.6645` `[−0.912, −0.397]` (BELOW preregistered `r ≤ −0.75` / CI `< −0.60` gate)** *(single EMDB deposited model/map frame offset `EMD-81311/27OV`; aligned `N = 49` sensitivity: **`r = −0.8621` `[−0.925, −0.768]`**, **`ρ = −0.8371`**, `FSC ρ = +0.9392`)* | **PARTIAL / MIXED** (Decoy `50/50`, FSC `ρ = 0.9424`, FFT/Python numerical parity & Spearman `ρ = −0.7941` **PASS**; primary unfiltered `N = 50` **Pearson `r` gate FAILS** due to `EMD-81311`; planned FFT/Q audits reached `9/10` and `5/6`) |
| **V4.3B (`10k` Real LIT-PCBA Scale)** | **`10,000` unique real PubChem/LIT-PCBA 3D compounds** (`ESR1_ago` + `MAPK1`, `35.18 MB` SDF) + live `vina --batch` `100 → 500 → 2,000` crash/resume + `10k` `enrichment.rs` / `StrictRdkitMurcko` | macOS `/usr/bin/time -l` kernel `ru_maxrss`, un-interrupted `50`-ligand pre-crash audit slice (`indices 0..49`), `RDKit.ML.Scoring` | **`stream_sdf` 10k:** `35.18 MB` indexed in **`104 ms`**, `500` random seeks **`4 ms`**, Peak RSS **`3.47 MiB`** · **Live `2,000` Crash-Resume:** `1,808` docked / `192` fail-closed cleanly (`2,000/2,000` handled; `192/192` intentional `stereo-defining H` safeguard), **`46/46` scored + `4/4` fail-closed (`50/50` pre-crash audit slice) bit-identical (`max \|Δ\| = 0.0000 kcal/mol`)**, Peak RSS **`1,258.2 MiB` (`1.23 GiB ≤ 2.0 GiB`)** · **`10k` `enrichment.rs`:** **`5 ms`** (`\|ΔEF1%\| = 0.000000`, `\|ΔBEDROC\| = 10⁻⁶`, `\|ΔAUC\| = 1.24×10⁻⁵`) · **`StrictRdkitMurcko`:** **`202 ms`** (`4,084` unique scaffolds / `10,000`) | **PASS** (all latency, RSS `≤ 2 GiB`, `RDKit` parity, and torn-tail resume integrity gates passed; pre-crash audit-slice scope disclosed below) |

---

## Study V4.3A — Extended `N = 50` Experimental EMDB/PDB Cryo-EM Validation (`1.79–4.20 Å`)

### 1. Cohort Summary (`30` Phase V1 + `20` Brand-New `FULLOVERLAP` Entries)

Twenty brand-new single-particle Cryo-EM structures (`6` high `1.79–2.49 Å`, `7` mid `2.71–3.29 Å`, `7` low `3.40–4.20 Å`, zero overlap with Phase V1; `19` unique `int(emdb_num)//10` deposition buckets — noting transparently that `EMD-81311` at `2.78 Å` [mid] and `EMD-81312` at `3.44 Å` [low] share bucket `8131` because the bucket cap was applied per stratum rather than globally) were fetched from `files.wwpdb.org` and `files.rcsb.org`, evaluated with frozen `v1.0.0-beta.4` `cryoem.rs` (`compute_cryoem_qscore` with `σ = 0.60 Å` + `3.0 Å` shift decoy, and `compute_half_map_fsc` over `48` shells), and merged with Phase V1's `30` entries into a `50`-structure experimental cohort (`10,000`-bootstrap `95%` CIs):

| Cohort | `N` | Res. Range (`Å`) | `Q_med` vs Res. Spearman `ρ` (`95%` CI) | `Q_med` vs Res. Pearson `r` (`95%` CI) | Decoy `3.0 Å` (`%`) | Half-Map `FSC=0.143` vs EMDB `ρ` (`95%` CI) | Mean Q / FSC Time |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **V4.3A New Extension** | `20` | `1.79–4.20` | `−0.7851` `[−0.972, −0.415]` | `−0.5676` `[−0.961, −0.190]` | **`20/20 (100%)`** | **`+0.9556` `[+0.827, +0.994]`** | `32.3 ms` / `1.70 s` |
| **Pooled All Entries (Primary)** | **`50`** | **`1.79–4.20`** | **`−0.7941` `[−0.893, −0.619]`** | `−0.6645` `[−0.912, −0.397]` *(fails `≤ −0.75`)* | **`50/50 (100%)`** | **`+0.9424` `[+0.855, +0.981]`** | **`78.0 ms` / `1.94 s`** |
| *Sensitivity (`N = 49`, excl. mis-aligned `EMD-81311/27OV`)* | *`49`* | *`1.79–4.20`* | *`−0.8371` `[−0.910, −0.704]`* | *`−0.8621` `[−0.925, −0.768]`* | *`49/49 (100%)`* | *`+0.9392`* | *`79.0 ms` / `1.96 s`* |

*Honest Gate & Outlier Disclosure (`EMD-81311 / 27OV`, `2.78 Å`):* Despite carrying `in_frame: FULLOVERLAP` in EMDB metadata, deposited coordinates `27OV` sit partially offset from the density peak of `EMD-81311`, yielding `Q_median = 0.017` (still beating its `3.0 Å` decoy by `+0.014`, while its map-only half-map `FSC = 0.143` is normal at `3.14 Å`). Because `docs/23` preregistered primary unfiltered `N = 50` Pearson `r ≤ −0.75` with upper 95% CI `< −0.60`, Study V4.3A is scored honestly as **`PARTIAL / MIXED`** (`r = −0.6645`, CI `[−0.912, −0.397]`), while reporting the `N = 49` aligned sensitivity (`r = −0.8621`, `ρ = −0.8371`, `FSC ρ = +0.9392`) strictly as secondary context. Additionally, `EMD-61783` (`1.79 Å` nominal) is Nyquist-limited (`fsc_nyquist_angstrom = 1.775 Å`, `fsc_nyquist_limited_0143 = true`), handled explicitly by `cryoem.rs`'s Nyquist flag.

### 2. Exact Numerical Reference Parity (`numpy.fft.fftn` & Independent Python Voronoi Q-Score)

*Audit Coverage vs Protocol Targets:* `docs/23` targeted `10` FFT and `6` Q-score audits cumulatively across V1 + V4.3A; actual verified totals are **`9` FFT maps** (`6` V1 + `3` new V4.3A non-power-of-2 Bluestein maps) and **`5` Q-score maps** (`3` V1 + `2` new V4.3A maps):

- **3D FFT Half-Map FSC vs `numpy.fft.fftn` (`9/9` real maps; max `\|Δres_0.143\| = 4.78 × 10⁻⁵ Å` across V1 + V4.3A):**
  - `EMD-68820` (`23AY`, `224³` Bluestein): `max \|ΔFSC\| = 6.07 × 10⁻⁵`, **`\|Δres_0.143\| = 1.0 × 10⁻⁷ Å`**
  - `EMD-81322` (`27PK`, `140³` Bluestein): `max \|ΔFSC\| = 4.50 × 10⁻⁶`, **`\|Δres_0.143\| = 0.000000 Å`**
  - `EMD-70074` (`9O39`, `144³` Bluestein): `max \|ΔFSC\| = 4.30 × 10⁻⁵`, **`\|Δres_0.143\| = 0.000000 Å`**
  - *(Plus 6 Phase V1 non-power-of-2 maps `180³–240³`: `\|Δres_0.143\| = 1.04 × 10⁻⁶` to `4.78 × 10⁻⁵ Å`.)*
- **Voronoi Q-Score vs Independent Python Reference (`5/5` real maps; max `\|ΔQ\| ≤ 4 × 10⁻⁵` across V1 + V4.3A):**
  - `EMD-61783` (`9JSU`, `2,040` heavy atoms, `1.79 Å`, V4.3A): **`\|ΔQ_mean\| = 0.000000`**, **`\|ΔQ_median\| = 0.000000`**
  - `EMD-82550` (`44EZ`, `4,323` heavy atoms, `3.66 Å`, V4.3A): **`\|ΔQ_mean\| = 0.000000`**, **`\|ΔQ_median\| = 0.000000`**
  - *(Plus 3 Phase V1 maps `EMD-75715`, `EMD-84430`, `EMD-79820`: `\|ΔQ_mean\| = 1–3 × 10⁻⁵`, `\|ΔQ_median\| = 2–4 × 10⁻⁵`.)*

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

*Scientific, Failure-Attribution & Audit-Slice Notes:*
- Unlike Phase V1's synthetic 16-fragment repeat set (`~150 Da`, `2–3` torsions, `2.94 lig/s`), real drug-like LIT-PCBA compounds average `~350–500 Da` with `5–10` rotatable bonds (`~2–4×` larger Vina BFGS search space per compound).
- **Verified Fail-Closed Attribution (`192 / 192 = 100%`):** Direct audit of `ckpt_2000/campaign_checkpoint.jsonl` confirmed that **all `192` fail-closed ligands (`9.6%`)** were rejected by KITE's intentional **`stripping explicit hydrogens removes stereo-defining H`** stereochemical safety guard on RDKit-generated explicit-H `E/Z` double-bond structures (not salts, metals, or bad valences). Each rejection was isolated per ligand without aborting the batch campaign.
- **Torn-Tail Crash-Resume Integrity & Audit-Slice Scope:** After hard-crashing (`exit 99`) at `1,193` JSONL records, appending truncated corrupted JSON bytes to `campaign_checkpoint.jsonl`, and deleting `campaign_checkpoint.json`, resuming cleanly truncated the torn tail, skipped completed items, retried failed entries deterministically, and finished all remaining items to `2,000 / 2,000` (`1,808` docked, `192` fail-closed). Against the clean un-interrupted `50`-ligand reference slice (`indices 0..49`), **`46 / 46` scored ligands matched bit-identically (`max \|Δ\| = 0.0000 kcal/mol`)** and **`4 / 4` fail-closed ligands matched status**. *(Transparent scope note: `indices 0..49` completed prior to the `1,193`-record crash injection, so this slice verifies pre-crash record preservation across torn-tail recovery and resume; post-resume score equivalence is separately verified in `crates/kite-studio-core/tests/campaign_checkpoint_resume.rs`.)*

### 3. `10,000`-Compound `enrichment.rs` & `StrictRdkitMurcko` Scaling vs `RDKit.ML.Scoring`

| Metric (`N = 10,000` Real LIT-PCBA Compounds, `313` Actives) | KITE Pure-Rust (`v1.0.0-beta.4`) | `RDKit.ML.Scoring` Reference | Abs. Diff (`\|Δ\|`) | Runtime |
| --- | --- | --- | --- | --- |
| `ROC-AUC` | `0.686656` | `0.686669` | **`1.24 × 10⁻⁵`** | **`5 ms`** (all metrics) |
| `BEDROC (α = 20)` | `0.053906` | `0.053905` | **`1.00 × 10⁻⁶`** | included in `5 ms` |
| `EF 1%` | `0.319489` | `0.319489` | **`0.000000`** | included in `5 ms` |
| `PR-AUC` (exact step AP) | `0.047319` | — | — | included in `5 ms` |
| `StrictRdkitMurcko` Scaffold Clustering (`10,000` SMILES) | **`4,084` unique scaffolds** (`ratio = 0.4084`) | — | — | **`202 ms`** |
