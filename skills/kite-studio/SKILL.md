---
name: kite-studio
description: Control KITE Studio deterministically via the AI Harness & MCP Assistant Bridge (`kite-cli mcp`, `kite-cli ctl`, and `kite-cli replay --verify`) across live desktop/browser windows and headless Rust workspaces.
---

# KITE Studio AI Harness & Assistant Skill

Use this skill whenever the user wants an AI coding harness (Antigravity, Claude Code, Codex CLI, Cursor, Gemini CLI) to load structures, prepare receptors, configure 3D docking grid boxes, run AutoDock Vina / KITE Apex docking, compute sequence/measurements/2D pocket diagrams/SES+SASA surfaces, inspect or seek MD trajectories, drive a live KITE Studio 3D viewport, render publication PNG figures, or export reproducible `.kite.jsonl` recipes.

## 1. Safety & Session Discovery Rules

- **Opt-In Live Desktop Sync:** KITE Studio Desktop starts with `AI Bridge: OFF` (`aria-pressed="false"`) by default. To collaborate with an open KITE Studio window in real time, the user clicks **`AI Bridge: OFF` -> `AI Bridge: ON`** in the top toolbar (`%LOCALAPPDATA%\KITE-STUDIO\agent\live-session.json` / `~/.kite-studio/agent/live-session.json`).
- **Automatic Headless Fallback:** If no live window has the AI Bridge enabled, `kite-cli mcp` and `kite-cli ctl` (`--session auto`, default) automatically launch a single-flight `kite-cli daemon-headless` bound strictly to `127.0.0.1` with a 30-minute idle reaper.
- **No Unbounded Payloads:** Every tool reply is capped at `<= 4,096` UTF-8 bytes. Never ask tools to inline PDB/SDF/mesh/MD frame arrays; use `kite_export` to write managed artifacts into `artifact_dir` and report artifact paths + SHA-256 checksums.
- **No Binary or Path Overrides:** Executable paths (`kite_bin_path`, `vina_bin_path`, `blender_bin_path`, `execution`, `output_path`) are strictly rejected (`403 ACCESS_DENIED`). Output exports are sandboxed exclusively under the session `artifact_dir`.

## 2. MCP Client Configuration (`kite-cli mcp`)

Add KITE Studio as a stdio MCP server in your harness configuration:

### Antigravity / Cursor / Claude Code (`.mcp.json` or MCP settings)

```json
{
  "mcpServers": {
    "kite-studio": {
      "command": "kite-cli",
      "args": ["mcp", "--allow-root", "."]
    }
  }
}
```

### Codex CLI (`~/.codex/config.toml`)

```toml
[mcp_servers.kite_studio]
command = "kite-cli"
args = ["mcp", "--allow-root", "."]
```

> Pass `--session live` if you strictly require a live open desktop/browser window instead of headless fallback, or `--session headless` to isolate runs from an open GUI.

## 3. Canonical 24-Tool MCP Contract

| Tool | Purpose | Key Arguments & Notes |
| --- | --- | --- |
| `kite_status` | Query session mode, Vina/KITE/Apex+/Boltz-2/Blender/UI capabilities, complexes, runs, MD sessions | No required args |
| `kite_ui_state` | Read active tab, complex, `run_id`, `pose_id`, clicked residue, MD frame, `ui_revision` | Returns `{ ui_connected: false }` when headless |
| `kite_load_structure` | Load builtin fixture (`2HYY`, `3HTB`, `4DFR`) or local `.pdb`/`.cif`/`.mmcif` | `{ fixture_id }` or `{ path }` or `{ filename, content, sha256 }` |
| `kite_add_ligands` | Import `.sdf` / `.mol2` compounds into session screening library | `{ paths: [...] }` or `{ files: [...] }` |
| `kite_inspect_prep` | Inspect waters, metals, cofactors, and protonation retention | `{ complex_id, water_retention, metal_retention, cofactor_retention }` |
| `kite_set_box` | Set crystal-coordinate 3D `GridBox` (`auto`, `blind`, `manual`) | `{ complex_id, mode, padding_angstrom }` |
| `kite_dock` | Run single-ligand or batch docking (`vina`, `dock`, `dock_native`, `gnina_original`, profiles `hop`..`apex+`, optional `affinity`) | Bounded `wait_secs <= 25`, `seed` default `42`, `idempotency_key` |
| `kite_rescore` | Universal fixed-pose Boltz-2 GPU Affinity rescoring on stored `run_id` or pose file | `{ complex_id, run_id?, ligand_id?, poses_path?, affinity, wait_secs }` |
| `kite_batch_rescore` | Stage B warm-GPU Boltz-2 Affinity rescoring over Top-N batch screening hits | `{ batch_id, top_n_ligands?, affinity, wait_secs }` |
| `kite_affinity` | Execute Tab 5 Affinity workflows: experimental benchmark `validate` (`Spearman rho/Pearson r/Kendall tau/RMSE/ROC-AUC/EF`), warm multi-format `score_batch`, standalone `kite2` diffusion `apex_support`, safe preset `run_docker`, or GPU/`weights_path` `doctor` | `{ action, complex_id?, batch_id?, run_ids?, poses_paths?, experimental_csv_path?, default_unit?, active_cutoff_pk?, driver?, weights_path?, affinity? }` |
| `kite_job` | Poll, wait (`<= 25s`), cancel, or page background `kite_dock` / `kite_rescore` / `kite_md` / `kite_affinity` jobs | `{ job_id, wait_secs, offset, limit }` |
| `kite_poses` | Page compact pose scores and Boltz-2 GPU metrics for a stored `run_id` | `{ run_id, offset, limit }` |
| `kite_compare_poses` | Comparative Pose & IFP Explorer (`kite-ifp-v2`: symmetry RMSD, `HalogenBond`/`PiStacking`, Tanimoto, conserved contacts, `symmetry_search_capped`) | `{ complex_id, run_id?, ligand_id?, candidates? }` |
| `kite_interactions` | Analyze H-bonds, hydrophobic contacts, salt bridges, metal coordination | `{ complex_id, run_id?, pose_id?, offset, limit }` |
| `kite_analyze` | Extract paginated chain sequence + pocket + crystal ligand atoms, or measure distances/angles | `{ action: "sequence" \| "measure", complex_id, ... }` |
| `kite_superpose` | Align mobile onto reference complex (`BLOSUM62` NW + Horn/Kabsch) | `{ reference_id, mobile_id, mode, iterative_prune, apply_to_view }` |
| `kite_surface` | Compute pure-Rust EDT `ses`/`sas`/`vdw` surface + 92-pt Shrake-Rupley SASA | `{ complex_id, mode, resolution, smooth_passes, carve_mode }` |
| `kite_md` | Open, analyze, seek, snapshot, or close `.xtc`/`.dcd`/multi-`MODEL` `.pdb` sessions | `{ action: "open" \| "analyze" \| "seek" \| "snapshot" \| "close", ... }` |
| `kite_view` | Apply optimistic-concurrency patch (`expected_revision`) to live workbench | `{ tab: "docking"\|"analyze"\|"studio"\|"md"\|"affinity", complex_id, pose_id, focus_ligand, focus_residue, selected_residues, residue_overrides, view_optics, auto_pocket_slab, side_view, studio_preset }` (live UI) |
| `kite_render` | Render via `studio_webgpu`, `workbench_capture`, `blender_cycles`, `blender_eevee` | Requires live window (`428 REQUIRES_LIVE_WINDOW` when headless) |
| `kite_export` | Write managed `diagram_2d_json`, `diagram_2d_svg` (live), `poses_sdf`, `poses_pdbqt`, `batch_csv`, `affinity_csv`, `batch_xlsx`, `box_json`, `config_txt`, `md_*_csv`, `recipe_jsonl` | Returns `{ artifact: { path, sha256, bytes } }` |
| `kite_project_save` | Save SHA-256 content-addressed `.kiteproj` archive (`RunManifest`, blobs, boxes, batches, MD, provenance) | `{ title?, notes?, md_policy?: "auto_threshold" \| "always_embed" \| "external_ref_only", name? }` |
| `kite_project_inspect` | Verify `.kiteproj` manifest/blob SHA-256 integrity, fixture/binary drift & external MD files without mutating state | `{ path }` or `{ content_base64 }` |
| `kite_project_load` | Verify SHA-256 integrity and atomically restore a `.kiteproj` project bundle into KITE Studio | `{ path }` or `{ content_base64 }` (syncs live window when connected) |

## 4. Terminal CLI (`kite-cli ctl`) & Provenance Replay (`kite-cli replay`)

All 24 tools work identically from shell scripts or subagents via `kite-cli ctl`:

```bash
# Inspect sessions or manage background daemon
kite-cli ctl daemon status
kite-cli ctl daemon start --allow-root .
kite-cli ctl daemon stop

# Deterministic structure -> box -> dock / Apex+ / Boltz-2 rescore -> compare -> export workflow
kite-cli ctl load 2HYY
kite-cli ctl prep 2HYY --water strip_bulk --metal retain_and_coordinate
kite-cli ctl box 2HYY --mode auto --padding 4.0
kite-cli ctl dock 2HYY --pipeline dock --profile apex+ --affinity --seed 42 --wait 25
kite-cli ctl rescore 2HYY --run-id 1 --affinity-mode hybrid --affinity-top-k 3 --wait 25
kite-cli ctl compare-poses 2HYY --run-id 1
kite-cli ctl interactions 2HYY --run-id 1 --pose-id 1
kite-cli ctl surface 2HYY --mode ses --resolution 0.35 --smooth 6
kite-cli ctl export affinity_csv --batch-id <batch_id>
kite-cli ctl export diagram_2d_json --complex 2HYY
kite-cli ctl export recipe_jsonl --name workflow

# Tab 5 Affinity: validate experimental pK, run universal score-batch, standalone kite2 diffusion, or external docker + GPU rescore
kite-cli ctl affinity doctor --weights ./bf16_fast.kaff2
kite-cli ctl affinity validate <batch_id> --exp-csv experimental_pk.csv --unit pk --cutoff-pk 7.0
kite-cli ctl affinity score-batch 5Q0D --poses poses_a.sdf --poses poses_b.pdbqt --wait 25
kite-cli ctl affinity apex-support 2HYY --seed 20261201 --wait 25
kite-cli ctl affinity run-docker 2HYY --driver vina --wait 25

# Tab 2 persistent residue selection, overrides & ViewOptics
kite-cli ctl view --tab analyze --select-residues A:318,A:315 --show-sticks A:318,A:381 --color-residues A:318=#e11d48
kite-cli ctl view --tab studio --slab on --slab-near -8 --slab-far 8 --fog on --fog-back 0.7 --side-view on
kite-cli ctl view --show-all-residues

# Save, cryptographically inspect, or restore .kiteproj bundles
kite-cli ctl project save --title "2HYY ABL1 Benchmark" --md-policy auto --name 2hyy_bundle
kite-cli ctl project inspect <artifact_dir>/2hyy_bundle.kiteproj
kite-cli ctl project load <artifact_dir>/2hyy_bundle.kiteproj

# Verify deterministic steps & SHA-256 digests independently (--strict fails if external binary steps are skipped)
kite-cli replay <artifact_dir>/workflow.jsonl --verify
kite-cli replay <artifact_dir>/workflow.jsonl --verify --strict
```

### WebGPU export from a live Studio session

Open the complex in the desktop app, choose the Studio Render camera and enable the local AI Bridge. Use the CLI from the same build.

~~~sh
kite-cli ctl --session live render --backend studio_webgpu --width 3840 --height 2160 --samples 192 --name complex-4k
~~~

The Studio path tracer renders to the requested target and waits for completion. The bridge checks the PNG dimensions and minimum and maximum sample counts before saving the artifact. The reply includes `render_backend`, `render_ms` and `sample_counts` (min, max and avg). WebGPU must be available. The supported width is 256 to 3840 pixels, height 256 to 2160 pixels and sample count 1 to 512. The default is 1440 by 1080 at 96 samples per pixel. Use `workbench_capture` when a screenshot of the current viewport is intended. The renderer allows 240 seconds for convergence. The Studio relay allows 300 seconds and the CLI allows 330 seconds for the render response.

## 5. Browser Session Bridge (`kite-cli serve --enable-ai-bridge`)

When running in Chromium/Edge (`WS Daemon`), pass `--enable-ai-bridge` on `kite-cli serve` and add `&ai_bridge=1` to the browser URL so the browser tab enrolls on `/api/agent/ui-ws`.
