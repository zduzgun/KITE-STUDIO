# KITE Studio — External KITE Apex CLI Integration Specification

## 1. Architectural Principles

1. **External-Only Scientific Execution (`kite` CLI Boundary)**:
   - KITE Studio never re-implements or synthesizes KITE Apex docking, scoring, or CNN rescoring in Rust or JavaScript. Built-in synthetic engines (`engines.rs`, `scoring.rs`) have been removed.
   - All single-ligand docking, batch virtual screening, 3-CNN rescoring, voxel channel inspection, parity verification, host calibration, system diagnostics, citations, and notices delegate to the external `kite` (`KITE Apex`) CLI binary via `crates/kite-studio-core/src/apex/external.rs` and `batch.rs`.
   - `ExecutionProfile::BuiltinApex` and `KiteProfile::Custom` are explicitly rejected with `KiteErrorCode::InvalidDockingConfig` across Rust (`apex/mod.rs`), HTTP daemon (`kite-studiod`), Tauri IPC, and client validation (`@kite/bridge`).

2. **Platform & Workspace Rules**:
   - Workspace crates: `crates/kite-proto`, `crates/kite-studio-core`, `crates/kite-studiod`, `crates/kite-cli`, and `apps/shell-tauri/src-tauri`.
   - Frontend ESM packages: `packages/bridge`, `packages/scene`, `packages/viewer-molstar`, `packages/studio-pathtracer`, `packages/ui`, and `apps/shell-tauri`.
   - Windows 11 / PowerShell 5.1 compatibility: `;` statement separators, `cmd /c npm ...`, optional `.cargo/config.toml` redirecting `target-dir` to a local non-synced directory (e.g. `%LOCALAPPDATA%/KITE-STUDIO-target/`).
   - **Zero GPL**: Only Apache-2.0 / MIT / BSD / ISC / BSL-1.0 (or `OR` expressions offering an approved permissive branch) dependencies across Cargo and npm.
   - Light-mode scientific UI tokens: `#f5f7fa` / `#ffffff` / `#d6dde8` / `#16202e` / `#0b63ce`.

---

## 2. External `kite` Binary Discovery & Environment Setup (`crates/kite-studio-core/src/apex/external.rs`)

- **Resolution Order (`resolve_kite_binary`)**:
  1. Explicit `DockingJobSpec.execution.kite_bin_path` (if provided and non-empty).
  2. `KITE_BIN_PATH` environment variable (if set and non-empty).
  3. Automatic host discovery (`discover_kite_binaries()`):
     - `KITE_BIN_PATH` and `KITE_APEX_BIN_DIR` environment variables
     - App-bundled / workspace directories (`<exe_dir>/kite[.exe]`, `<exe_dir>/bin`, `<cwd>/bin`)
     - Standard user/system locations (`%LOCALAPPDATA%\KITE\bin`, `%USERPROFILE%\.kite\bin`, `~/.kite/bin`, `~/.local/bin`, `/usr/local/bin`)
     - System `PATH`
- **Directory Expansion (`expand_kite_binary_candidate`)**:
  - Accepts either a full executable path (`...\kite.exe` / `kite`) or a root/platform `bin` directory (`...\bin`, `...\bin\windows`, `...\bin\linux`, `...\bin\macos`), resolving `<dir>/<bin_name>` or `<dir>/<platform>/<bin_name>`.
- **Runtime Environment Injection**:
  - Supports per-job/diagnostic `ORT_DYLIB_PATH` (plus Windows `PATH` directory injection for ONNX Runtime DLLs), `CUDA_VISIBLE_DEVICES`, `KITE_CNN_MODEL_DIR`, and `KITE_MMFF94_DATA`.
- **Supported `kite` Subcommands**:
  - `dock` (`hop | cruise | soar | apex`, `--output-poses N|all`, `--resources 60|80|100`, `--device auto|cpu|cuda`, `--calibration FILE`, `box.json` (`{"center_A":[x,y,z],"size_A":[sx,sy,sz]}`) & `config.txt`, `--vina-pdbqt`, `--ga-receptor-pdbqt`, `--reference-ligands`)
  - `dock-native`
  - `gnina-original` (`--cnn-receptor-pdb`)
  - `batch` (`MANIFEST.json`, `--mode`, `--jobs`, `--output-poses`, partial-failure harvesting, live progress polling, cancellation)
  - `doctor --json`
  - `calibrate` (`--mode MODE -- RECEPTOR.pdb LIGAND.sdf BOX.json NEW_OUT_DIR`)
  - `profiles` & `--version` (cached by canonical binary path & file mtime)
  - `score` / `score-reference`
  - `type-raw`
  - `verify-scores`
  - `cite` & `licenses` (`--full`)

---

## 3. Data Contracts & Validation

- **`crates/kite-proto/src/lib.rs`**:
  - `ApexPipeline`: `Dock | DockNative | GninaOriginal`
  - `PocketFormat`: `BoxJson | ConfigTxt`
  - `ApexScoreMode`: `Score | ScoreReference`
  - `ComputeDevice`: `Auto | Cpu | Cuda` (`#[serde(alias = "gpu")]`)
  - `KiteProfile`: `Hop` (`kite3`), `Cruise` (`qvina2 + kite_ga`), `Soar` (`kite3 + qvina2 + kite_ga`), `Apex` (`kite3 + qvina2 + gnina + kite_ga`); `Custom` retained only for deserialization-time rejection.
  - Bounds: `grid_box.size` in `(0, 200]` Å (`padding_angstrom` in `[0, 40]`), `num_modes` in `1..=500` (unless `export_all_poses == true`), `runtime.resources_pct` in `1..=100`, `execution.timeout_secs` in `1..=7200`, `BatchDockingSpec.parallel_jobs` `None` or `1..=64`.
- **`crates/kite-studio-core/src/formats/`**:
  - Parses PDB/mmCIF receptors and V2000/V3000 SDF & MOL2 ligands, preserving explicit bond orders (`ParsedLigand.bond_orders`) and Kekulizing aromatic bonds cleanly before passing SDF inputs to `kite`.
- **`crates/kite-studio-core/src/export.rs`**:
  - Exports 25-column RFC-4180 CSV and pure-`std` OOXML `.xlsx` reports including `best_cnn_score`, `best_cnn_affinity_pk`, and `best_native_score`.
- **`packages/bridge` (`@kite/bridge`)**:
  - Mirrors `kite-proto` normalization/validation in `dockingConfig.js`.
  - Exposes `wholeReceptorGridBox` and all `runApex*`/`getApex*` methods across `TauriTransport`, `WsTransport`, and `KiteBridge`.
  - `StaticFallbackTransport` implements deterministic geometry sizing (`autoGridBox`, `wholeReceptorGridBox`), receptor/ligand inspection, 2D diagram, and sequence/measurement analysis, while rejecting docking/batch/CLI calls with `KiteErrorCode.UnavailableKiteBinary`.

---

## 4. API & Frontend Architecture

- **`crates/kite-studiod/src/lib.rs`**: Exposes `POST /api/grid-box/blind`, `/api/apex/doctor`, `/api/apex/calibrate`, `/api/apex/score`, `/api/apex/type-raw`, `/api/apex/verify-scores`, `/api/apex/cite`, and `/api/apex/licenses` inside `tokio::task::spawn_blocking` alongside existing complex, prep, sequence, 2D diagram, docking, and batch routes.
- **`apps/shell-tauri/src-tauri/src/lib.rs`**: Exposes matching async `#[tauri::command]` handlers backed by `tauri::async_runtime::spawn_blocking`.
- **`packages/ui` & `apps/shell-tauri/src/main.js`**:
  - Tab 1 `3D Grid Box`: `12–200 Å` sizing, `Whole-Receptor (Blind)`, `Export box.json`, and `Export config.txt`.
  - Tab 1 `KITE Apex CLI`: discovered binary dropdown + override input, `Doctor` / `Calibrate Host` / `Citations` / `Licenses` drawer, target ligand selector (`Bound Crystal Ligand` or uploaded `ligand_id`), pipeline & mode selector with read-only active generators pill, `--output-poses all`, CUDA/CPU device & `60/80/100%` resource presets, `box.json`/`config.txt` pocket format, calibration toggle, prepared `.pdbqt`/`.sdf` overrides, and `ORT_DYLIB_PATH`/`CUDA_VISIBLE_DEVICES`/`KITE_CNN_MODEL_DIR`/`KITE_MMFF94_DATA`.
  - `3-CNN Rescoring & Voxel Diagnostics` card (`score`, `score-reference`, `type-raw`, `verify-scores`), Batch `Parallel Jobs` + CNN ranking columns, and Docking Results telemetry (`CNN`, `pK`, `Native`, 3-model scores, CUDA fallback banner, and 1-click output artifact downloads).

---

## 5. Verification Commands (Windows PowerShell 5.1)

```powershell
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
cmd /c npm run test:proto
node packages/bridge/test/dockingConfig.test.mjs
node packages/ui/test/docking-ui.test.mjs
node packages/ui/test/diagram2d.test.mjs
node packages/scene/test/scene.test.mjs
Set-Location apps\shell-tauri; cmd /c npm run build
Set-Location apps\shell-tauri\src-tauri; cargo build --release --features custom-protocol
```
