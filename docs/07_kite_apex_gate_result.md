# KITE Studio — Gate 1 Verification Result (Final Tree)

- **Overall Status:** **PASS**
- **Timestamp:** 2026-12-07 16:06 +03:00
- **Working Directory:** `<workspace>` (repo root)

---

## 1. Rust Workspace & Tauri Tests (Offline)

| Command | Exit | Result | Breakdown |
| --- | --- | --- | --- |
| `cargo test --workspace --offline` | `0` | **31 passed, 0 failed, 0 ignored** | `kite-cli`: 0; `kite-proto` unit: 7; `kite-studio-core` unit: 11; `kite-studio-core` integration (`kite_apex_integration`, incl. `KiteCli` regression): 7; `kite-studiod` unit: 4; `kite-studiod` integration (`apex_daemon_integration`): 2; doctests: 0 |
| `cargo test -p kite-studio-core --test kite_apex_integration --offline fixed_seed` (3x repeat) | `0` | **3/3 runs passed** | Confirms repeatable cross-thread (`threads=1` vs `threads=4`) fixed-seed determinism |
| `Push-Location apps\shell-tauri\src-tauri; cargo test --offline --features custom-protocol; Pop-Location` | `0` | **0 passed, 0 failed** (15.52s) | Compiles `kite-studio-desktop` (`lib`, `bin`, `doctests`) cleanly with `--features custom-protocol` |

---

## 2. JavaScript Package Tests & Vite Production Build

| Command | Exit | Result | Notes |
| --- | --- | --- | --- |
| `cmd /c npm run test:proto` | `0` | **6 passed, 0 failed** (87.21ms) | `node packages/bridge/test/proto.test.mjs` |
| `node packages/bridge/test/dockingConfig.test.mjs` | `0` | **6 passed, 0 failed** (190.88ms) | M1 contract, no-clamping, preset divergence, `KiteStudioError`, `StaticFallbackTransport` |
| `node packages/ui/test/docking-ui.test.mjs` | `0` | **5 passed, 0 failed** (199.76ms) | M4 light-mode tokens, Tab 1 controls, 50-mode cap, state/result rendering, `setDockingConfig` retention, and `main.js` `window.__KITE_STUDIO__.runDocking({ profile: 'hop' })` regression |
| `cmd /c npm --workspace=@kite-studio/scene test` | `0` | **PASS** | `node test/scene.test.mjs` |
| `cmd /c npm --workspace=@kite-studio/viewer-molstar test` | `0` | **PASS** | `node test/viewer.test.mjs` (`molstar@5.13.1` MIT) |
| `cmd /c npm run build` | `0` | **Built in 1.37s** | `vite build` transformed 1494 modules; 2 non-fatal pre-existing warnings (>500 kB chunk & `THREE.GPUTimer` guarded import) |

---

## 3. Windows Release Executable (`--features custom-protocol`)

- **Command:** `cmd /c npm run build; Push-Location apps\shell-tauri\src-tauri; cargo build --release --offline --features custom-protocol; Pop-Location`
- **Exit Code:** `0` (`vite build` 1.37s + `cargo build --release` 19.32s)
- **Verified Binary:** `apps/shell-tauri/src-tauri/<target-dir>/release/kite-studio-desktop.exe`
- **File Size:** `13,726,208` bytes
- **Modified Timestamp:** `2026-12-07T16:04:48.0815846+03:00`

---

## 4. License Verification (Zero GPL / LGPL / AGPL)

Checks reject standalone copyleft and `AND`-conjunctive copyleft per `SPEC.md` §7:

| Scope | Exit | Verified Count | Result |
| --- | --- | --- | --- |
| Cargo workspace (`cargo metadata --offline --format-version 1`) | `0` | `82` packages | **PASS** (`Cargo OK: 82`) |
| Tauri Windows target (`cargo metadata --offline --filter-platform x86_64-pc-windows-msvc --format-version 1`) | `0` | `249` packages | **PASS** (`Cargo OK: 249`) |
| npm lockfile (`package-lock.json`) | `0` | `287` package entries | **PASS** (`NPM Lock OK: 287`) |

---

## 5. Fixture Smoke Check & Legacy Placeholder Scan

- **`cargo run --offline -p kite-cli -- inspect fixtures`:** Exit `0`
  - `app`: `"KITE Studio"`, `license`: `"Apache-2.0"`, `zero_gpl`: `true`, `fixtures_count`: `3` (`2HYY`, `3HTB`, `4DFR`)
  - `capabilities.builtin_engine_version`: `"kite-apex-builtin/0.1.0"`, `detected_cpu_cores`: `32`, `profiles`: `["hop", "cruise", "soar", "apex", "custom"]`
- **`"kite-preview-scorer"` scan across `crates/`, `packages/`, `apps/` (excluding `node_modules/`, `target/`, `dist/`):**
  - **0 hits in product code.**
  - Only hits are negative assertions (`assert_ne!` / `notEqual` / `false`) in acceptance tests (`crates/kite-studio-core/tests/kite_apex_integration.rs:96`, `packages/bridge/test/dockingConfig.test.mjs:330`, `packages/ui/test/docking-ui.test.mjs:414,417`) and 1 legacy backward-compatible JSON deserialization fixture in `crates/kite-proto/src/lib.rs:1286`.
