# Adding New Docking Engines to KITE Studio

KITE Studio uses a modular, **Zero-GPL** engine catalog architecture so new open-source docking engines can be added cleanly without bloating the base desktop installer or introducing copyleft dependencies into KITE Studio builds.

---

## 1. Architecture & Zero-GPL Boundary

- **Core distribution rule:** KITE Studio installers bundle only **Apache-2.0 AutoDock Vina `v1.2.7`**. Every additional engine (`QuickVina 2`, `QuickVina-W`, `smina`, `GNINA v1.3`, `AutoDock-GPU`, `KITE Apex`, `Boltz-2 GPU Affinity`, or future engines) is installed **on demand** by the user into their per-user data directory (no admin privileges):
  - **macOS:** `~/Library/Application Support/KITE-STUDIO/engines/<engine_id>/`
  - **Windows:** `%LOCALAPPDATA%\KITE-STUDIO\engines\<engine_id>\`
  - **Linux:** `~/.local/share/kite-studio/engines/<engine_id>/`
- **Supply-chain security:**
  1. Download URLs are validated strictly against the compiled-in `allowed_https_prefixes` in [`crates/kite-studio-core/resources/engine-registry.v1.json`](../crates/kite-studio-core/resources/engine-registry.v1.json). Remote registry refreshes (`Check Registry Updates`) **cannot** widen this allowlist.
  2. Every downloadable package must carry an exact `size_bytes` and a canonical 64-character lowercase **FIPS 180-4 SHA-256** digest verified via streaming hash before extraction.
  3. Archives (`.zip` / `.tar.gz`) are audited for **Zip-Slip** path traversal (`..`, absolute paths, drive letters) and symlinks before extraction, staged into a private temp directory, set `0755` on Unix, and atomically promoted into place.

---

## 2. Adding a Vina-Compatible Engine (Fast Path)

If a new engine accepts standard AutoDock Vina CLI flags (`--receptor`, `--ligand`, `--config`, `--out`) and writes multi-`MODEL` PDBQT output (like `QuickVina 2`, `QuickVina-W`, or `smina`), integration takes five small, well-typed steps:

### Step 1 — Register the ID & Pipeline in `kite-proto`
- Add the new variant to `EngineId` in [`crates/kite-proto/src/engine_manager.rs`](../crates/kite-proto/src/engine_manager.rs) and add it to `EngineId::all()`, `as_str()`, `parse_id()`, and `from_pipeline()`.
- Add the matching variant to `ApexPipeline` in [`crates/kite-proto/src/docking.rs`](../crates/kite-proto/src/docking.rs) (and include it in `is_vina_family_external()` / `supports_user_seed()`).

### Step 2 — Add the Catalog Entry to `engine-registry.v1.json`
Add one JSON entry under `"engines"` in [`crates/kite-studio-core/resources/engine-registry.v1.json`](../crates/kite-studio-core/resources/engine-registry.v1.json):

```json
{
  "id": "my_engine",
  "name": "My Docking Engine",
  "short_label": "MyEngine",
  "pipeline": "my_engine",
  "category": "docking",
  "version": "1.0.0",
  "license": "Apache-2.0",
  "is_permissive_license": true,
  "description": "Concise one-line scientific summary.",
  "homepage_url": "https://github.com/org/my-engine",
  "citation": "Author et al. (2026) J. Chem. Inf. Model. doi:...",
  "binary_stems": ["my_engine"],
  "windows_wsl2_artifact_key": "linux-x86_64",
  "unsupported_os": [],
  "supports_gpu": false,
  "supports_cnn": false,
  "supports_batch": true,
  "alternative_engines": ["vina", "qvina2"],
  "platform_notes": {
    "macos": "...",
    "linux": "...",
    "windows": "..."
  },
  "artifacts": {
    "linux-x86_64": {
      "url": "https://github.com/org/my-engine/releases/download/v1.0.0/my-engine-linux-x86_64",
      "sha256": "<64-hex-lowercase-sha256>",
      "size_bytes": 1234567,
      "archive_format": "raw_binary",
      "binary_rel_path": "my_engine"
    }
  }
}
```

- Set `windows_wsl2_artifact_key: "linux-x86_64"` if the upstream binary is Linux-only so Windows users automatically get one-click WSL2 bridging (`wsl_bridge.rs`).
- Set `unsupported_os: ["macos"]` if the engine requires CUDA/Linux-only runtimes; KITE Studio will automatically display the platform note and clickable `alternative_engines` pills in the inline card.

### Step 3 — Wire the Runner in `kite-studio-core`
- For Vina-compatible CLI binaries, add the match arms in [`crates/kite-studio-core/src/apex/vina_family.rs`](../crates/kite-studio-core/src/apex/vina_family.rs) (`engine_display_name`, `engine_source_tag`, `engine_citations`, `write_family_config_txt`). Single-ligand, batch screening, multi-protein campaigns, and optional Boltz-2 Stage-B rescoring are inherited automatically.
- For non-Vina formats (like AutoGrid4 + `.dlg` in [`crates/kite-studio-core/src/apex/autodock_gpu.rs`](../crates/kite-studio-core/src/apex/autodock_gpu.rs) or SDF CNN tags in `vina_family.rs`), add a dedicated driver module under `crates/kite-studio-core/src/apex/` reusing the shared pure-Rust PDBQT (`write_vina_receptor_pdbqt`, `build_vina_ligand_pdbqt`) and `GridBox` preparation helpers, then dispatch to it in `apex/mod.rs` and `apex/batch.rs`.

### Step 4 — Expose in Bridge & UI
- Add the enum constants to [`packages/bridge/src/dockingConfig.js`](../packages/bridge/src/dockingConfig.js) (`ApexPipeline`, `EngineId`, `pipelineToEngineId`, `getNativeScoreUnitMeta`).
- Add the engine chip with `<span class="kite-engine-dot unknown" data-engine-dot="<engine_id>"></span>` in [`packages/ui/src/workbench.js`](../packages/ui/src/workbench.js). The inline Install card (`engineInstallerCard.js`) and *Advanced -> Managed Engines* row render automatically from the catalog entry.

### Step 5 — Pin Official Upstream Digest (Never Re-Host Third-Party Binaries)
- Add the official upstream HTTPS prefix to `allowed_https_prefixes` in [`crates/kite-studio-core/resources/engine-registry.v1.json`](../crates/kite-studio-core/resources/engine-registry.v1.json) and pin the exact upstream `url`, `sha256`, and `size_bytes`. Third-party docking engines are **never** mirrored or re-hosted under `zduzgun/*` (enforced by permanent CI assertions in `engine_manager::tests::embedded_registry_parses_with_all_eight_engines` and `packages/ui/test/engine-installer.test.mjs`).
- When a new `engine-registry.v1.json` is attached to a `zduzgun/KITE-STUDIO` release, existing KITE Studio users can click **Check Registry Updates** in *Tab 1 -> Docking Engine -> Advanced -> Managed Engines* to pick up newly pinned upstream URLs with zero app upgrade.

---

## 3. Mandatory Verification Checklist

Before merging any new engine integration, run and verify:

1. `cargo clippy --workspace --all-targets -- -D warnings` (0 warnings)
2. `cargo test --workspace` (unit tests for parser, GPF/config writer, WSL2 path translation, mock-executable single & batch integration)
3. `npm test` (including `packages/ui/test/engine-installer.test.mjs`)
4. `npm run audit:licenses` (**0 GPL** across Cargo workspace, Tauri desktop, npm, and Blender scripts)
5. `npm run build` and `cargo clippy --manifest-path apps/shell-tauri/src-tauri/Cargo.toml --all-targets --features custom-protocol -- -D warnings`
