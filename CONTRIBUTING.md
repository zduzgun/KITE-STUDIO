# Contributing to KITE Studio

Thank you for your interest in contributing to **KITE Studio**!

## Core Engineering Rules

1. **"No pixels in Rust, no science in TypeScript."**
   - Scientific computation, canonical atom identity, file parsing (`.pdb`, `.cif`, `.sdf`, `.mol2`, `.gro`, `.xtc`, `.dcd`), surface meshing, SASA, superposition, contact detection, and external `kite` CLI orchestration live strictly inside [`crates/`](crates/).
   - Mol\* WebGL2 rendering, Three.js WebGPU path tracing, Intel OIDN denoising, 2D SVG interaction diagrams, and workbench UI live in [`packages/`](packages/) and [`apps/shell-tauri`](apps/shell-tauri).
2. **Enforce Zero GPL:**
   - All Rust and npm dependencies must remain Apache-2.0, MIT, BSD, ISC, Zlib, CC0, MPL-2.0, BSL-1.0, or Unicode permissive (or a dual-license `OR` expression offering an approved permissive license).
   - Never add GPL-only, LGPL-only, or AGPL-only dependencies. Run `npm run audit:licenses` before opening a PR.
3. **Two-Engine Visualization Discipline:**
   - Do not introduce custom native Vulkan/`wgpu`/C++ renderers or bundle Blender binaries. Blender export remains an optional `.glb` bridge only.
4. **Light-Mode Scientific Desktop UI:**
   - Keep quantitative UI tokens light, crisp, and legible (`#f5f7fa`, `#ffffff`, `#d6dde8`, `#16202e`, `#0b63ce` in `packages/ui/src/styles/theme.css`).

## Development Setup

### Prerequisites
- Rust stable toolchain (1.80+) with `clippy`
- Node.js 20+ (22 recommended) and `npm`
- Optional bundled docking engine (**AutoDock Vina v1.2.7**, Apache-2.0): run `npm run fetch:vina` to download and SHA-256-verify the official binary into `apps/shell-tauri/src-tauri/resources/bin/` (bundled automatically in release installers).
- Platform WebView build dependencies:
  - **Windows:** MSVC Build Tools & WebView2 Runtime (pre-installed on Windows 11)
  - **Linux (Debian/Ubuntu):** `libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev`
  - **macOS:** Xcode Command Line Tools

### Cloud-Synced Checkout Tip (Optional)
If your local clone lives inside a cloud-synced folder (Dropbox, OneDrive, iCloud, etc.), keep `target/` outside the synced workspace by creating a gitignored `.cargo/config.toml`:

```toml
[build]
target-dir = "/path/to/local/cache/KITE-STUDIO-target/workspace"
```

### Verification Checklist (Required Before PR)

Run all checks from the repository root:

```bash
cargo clippy --workspace --all-targets -- -D warnings
cargo clippy --manifest-path apps/shell-tauri/src-tauri/Cargo.toml --all-targets --features custom-protocol -- -D warnings
cargo test --workspace
npm test
npm run audit:licenses
npm run build
```

On Windows PowerShell 5.1, replace `&&` with `;` and invoke npm via `cmd /c npm ...`.

## Licensing, CLA, DCO Sign-Off & Trademarks

- **Open-Source Apache-2.0 Core:** KITE Studio is licensed under the [Apache License, Version 2.0](LICENSE) with **zero GPL-only dependencies**.
- **Contributor License Agreement (`CLA.md`):** Before any external Pull Request can be merged, Contributors must agree to the [**KITE Studio Contributor License Agreement (`CLA.md`)**](CLA.md) (non-exclusive copyright and patent license grant; You retain copyright ownership of Your Contributions while keeping KITE Studio permanently Zero-GPL and legally clean for both Apache-2.0 releases and optional open-core commercial/enterprise extensions). Corporate/institutional contributors may execute the CCLA confirmation template in [`CLA.md`](CLA.md).
- **Developer Certificate of Origin (DCO 1.1):** In addition to the CLA checkbox in the Pull Request template, all commits must be signed off with `git commit -s` (`Signed-off-by: Your Name <email>`) in accordance with [developercertificate.org](https://developercertificate.org/).
- **Trademarks:** All contributions remain subject to [`TRADEMARK_POLICY.md`](TRADEMARK_POLICY.md), [`TRADEMARK.md`](TRADEMARK.md), and Apache-2.0 Section 6; repository branding and official KITE Studio icons are reserved for unmodified official releases.

## Submitting Changes

- Fork the repository and create a focused feature/fix branch off `main`.
- Sign off all commits with `git commit -s` (DCO 1.1) and check the [`CLA.md`](CLA.md) confirmation box in the PR template.
- Add or update unit/integration tests in `crates/*/tests/` or `packages/*/test/` covering your changes.
- Verify no machine-specific paths or private datasets appear in tracked files or screenshots.
- Open a clear Pull Request summarizing motivation, testing performed, and visual screenshots if UI/rendering changed.
