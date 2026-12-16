# KITE-STUDIO — Agent & Engineering Guide

Bu dosya, KITE-STUDIO çalışma alanında açılan her yeni ajan oturumunun (Antigravity, Claude Code, Codex) proje mimarisini, kesin kurallarını ve çalışma düzenini saniyeler içinde kavraması için tek kaynak kılavuzdur.

## 1. Ürün Vizyonu (3 Sütun)
1. **PyRx tarzı KITE Docking & Sanal Tarama (`Tab 1: Docking`)**: Reseptör hazırlık (su/kofaktör/metal koruma uyarılı), 3B etkileşimli Arama Kutusu (`GridBox`, Crystal Auto-Box & Whole-Receptor Blind + `box.json`/`config.txt` ihracı), harici `kite` (`KITE Apex`) CLI alt süreç entegrasyonu (`dock`: `hop | cruise | soar | apex`, `dock-native`, `gnina-original`, `batch`, `doctor`, `calibrate`, `score`/`score-reference`, `type-raw`, `verify-scores`, `cite`, `licenses`), sıralı 3-CNN poz tablosu, yapay sinir ağı & voksel tanılama ve toplu ligand tarama.
2. **ChimeraX tarzı Görselleştirme, Yapısal Analiz ve Stüdyo Render (`Tab 2: Analyze & 3D` + `Tab 3: Studio Render`)**: 60+ FPS Mol\* inceleme, deterministik Rust etkileşim analizi (H-bağı, hidrofobik, tuz köprüsü, metal koordinasyonu), sekans/hizalama ve tek tıkla kamera senkronlu WebGPU Path Tracer + Intel OIDN çıktısı (7–20 sn).
3. **MD Simülasyon Analizi (`Tab 4: MD Analysis — Faz 3`)**: Rust `kite-md` akışlı yörünge okuyucu (`.xtc`/`.gro`/`.tpr`/`.dcd`), RMSD/RMSF/Rg/SASA/H-bağı yüzdesi/metal koordinasyon grafikleri ve `kite-proto` 32B ikili kare akışıyla zaman çizelgesi oynatma.

## 2. Değişmez Mimari Kurallar
- **Sınır:** *"Rust'ta piksel yok, TypeScript'te bilim yok."* Tüm bilimsel veri, kanonik atom kimlikleri, docking, hazırlık ve etkileşim mantığı `crates/` altında; Mol\*, WebGPU Path Tracer ve arayüz `packages/` + `apps/` altındadır.
- **En fazla 2 render motoru:** Motor 1 = **Mol\* 5.13.1** (etkileşimli WebGL2); Motor 2 = **Three.js WebGPU Path Tracer + `oidn-webgpu`** (`rt_hdr_alb_nrm.tza`, ~3 MB, sıfır `SharedArrayBuffer`/COOP-COEP). Sıfırdan `wgpu`/Filament yazılmaz; Blender yalnızca opsiyonel `.glb` ihracı ve kullanıcı kurulumlu harici CLI render köprüsüdür (`Apache-2.0 OR MIT` betik, asla paketlenmez).
- **Kabuk stratejisi:** 4 platformda Tauri v2 (`apps/shell-tauri`); Linux'ta WebKitGTK Mol\* <30 FPS olursa yalnızca Linux için ince `shell-electron` kaçış kapısı; iOS/iPadOS v1 çevrimdışı Mol\* + Rust-to-Rust `rustls` QR-pinned masaüstü eşleştirme.
- **Sıfır GPL:** Yalnızca Apache-2.0 / MIT / BSD / ISC bağımlılıkları. Her yeni bağımlılık eklemesinde hem `cargo metadata` hem `package-lock.json` sıfır GPL/LGPL/AGPL kontrolünden geçer.
- **Tasarım:** Aydınlık, sade bilimsel masaüstü teması (`#f5f7fa` / `#ffffff`, `#d6dde8`, `#16202e`, `#0b63ce`). Sinematik SSS/Cam/Metal yalnız kapak/sunum ön ayarlarındadır; nicel veri figürlerine karıştırılmaz.
- **İkili protokol:** `crates/kite-proto` 32 bayt little-endian başlık + `KiteBridge` (`TauriTransport` | `WsTransport`); büyük mesh/poz verisi asla JSON'dan geçmez.

## 3. Yerel Geliştirme Ortamı (Windows 11 · RTX 4070)
- Kabuk: Windows PowerShell 5.1 (`&&` yerine `;`, `npm` yerine `cmd /c npm ...`).
- **Bulut senkron koruması:** `.cargo/config.toml` (kök ve `apps/shell-tauri/src-tauri/.cargo/config.toml`, ikisi de gitignored) `target-dir`'ı yerel bir dizine (`%LOCALAPPDATA%/KITE-STUDIO-target/`) yönlendirir. Çalışma alanı köküne asla `target/` bırakmayın.
- **Temel doğrulama komutları:**
  - `cargo clippy --workspace --all-targets -- -D warnings`
  - `cargo test --workspace`
  - `cmd /c npm run test:proto`
  - `node packages/bridge/test/dockingConfig.test.mjs`
  - `node packages/ui/test/docking-ui.test.mjs`
  - `Set-Location apps\shell-tauri; cmd /c npm run build`
  - `Set-Location apps\shell-tauri\src-tauri; cargo build --release --features custom-protocol`
- Ayrıntılı geçmiş kararlar ve doğrulama raporları: `docs/` klasöründe `01_`–`07_` sırasıyla kayıtlıdır.

## 4. Mevcut Durum (09.12.2026) ve Sıradaki Hedefler
- **Tamamlandı:** Rust + Tauri v2 monorepo; Mol\* 5.13.1 + 3B Grid Box (Auto-Box & Blind + `box.json`/`config.txt` ihracı) + kamera senkronlu WebGPU/OIDN Stüdyo; sahte dahili engine (`engines.rs` / `scoring.rs`) kaldırılıp 100% gerçek harici `kite` (`KITE Apex` CLI — `KITE_BIN_PATH` / `KITE_APEX_BIN_DIR` / standart dizinler & `PATH` keşfi) entegrasyonu; tüm `kite` alt komutları (`dock`, `dock-native`, `gnina-original`, `batch`, `doctor`, `calibrate`, `score`/`score-reference`, `type-raw`, `verify-scores`, `cite`, `licenses`); Kekulé bağ koruma, yerel `.pdb`/`.cif` ve `.sdf`/`.mol2` yükleme + 25 sütun CSV/XLSX CNN tarama ihracı; Tab 2 sekans şeridi, mesafe/açı ölçüm, 5 temalı 2B etkileşim diyagramı, saf Rust su-geçirmez EDT SES/SAS/vdW yüzeyi + 92 noktalı SASA (`surface.rs`) ve Horn/Kabsch + BLOSUM62 yapısal hizalama (`superpose`); Tab 4 MD yörünge analiz modülü (`crates/kite-md` akışlı `.gro/.pdb/.cif` + `.xtc/.dcd`/multi-`MODEL` `.pdb` okuyucu, PBC unwrap, Kabsch, RMSD/RMSF/Rg/SASA/H-bağı/metal koordinasyonu, `TrajectoryFrame` akışı, 4 etkileşimli SVG grafik ve tek tıkla Studio aktarımı) (`0` GPL).
- **Sıradaki öncelikler:**
  1. GitHub `v0.1.0` public release doğrulaması ve Linux / macOS / iPadOS kabul testleri.
