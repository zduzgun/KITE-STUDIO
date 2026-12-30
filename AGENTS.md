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
- Ayrıntılı geçmiş kararlar ve 7 aşamalı bilimsel doğrulama raporu: `docs/` klasöründe `01_`–`07_` (Türkçe mimari günlükleri) ve [`docs/08_SCIENTIFIC_VALIDATION_REPORT.md`](docs/08_SCIENTIFIC_VALIDATION_REPORT.md) (RDKit, wwPDB XML, FreeSASA, PLIP, MDTraj, Biopython, resmi Meeko `0.9.0` 150-ligand AD4/PDBQT eşleniği, Astex85 `85×3-seed` redocking & Pose Trust ablasyonu ve keşif modülleri kalibrasyonu) olarak kayıtlıdır.

## 4. Mevcut Durum (`v1.0.0` · 30.12.2026) ve Sıradaki Hedefler
- **Tamamlandı (`v1.0.0` — 12 Aşamalı Bilimsel Doğrulama & Üretim Sürümü):** `v0.5.0` çekirdeği üzerine 3-Model Strateji Konseyi'nin `v0.5.1 → v0.6.0 → v0.7.0 → v0.8.0 → v1.0.0` yol haritası (`docs/09_POST_V050_TO_V100_ROADMAP.md`) eksiksiz tamamlandı: `v0.5.1` bilimsel bütünlük yaması (SDF/MOL2 `atom_charge_overrides`, fail-closed WASM Boron reddi, Rust `roc_curve`, `10,000`-tekrarlı karmaşık-düzeyli Astex85 bootstrap CI, `macos-14` & `wasm-build` CI); `v0.6.0` birleşik reseptör kimyası (`receptor-prep-v3-hnet`, `300/300` kalıntı durumu, `0` boş AD4, `500/500` Inspector↔PDBQT tutarlılığı) ve Rust zenginleştirme metriği (`enrichment.rs`: `BEDROC`/`EF`/`PR-AUC`/kümelemeli bootstrap); `v0.7.0` gerçek AutoDock Vina `v1.2.7 --flex` yan zincir esnekliği, Boltzmann reseptör topluluğu (`ensemble_dock.rs`), 20-üyeli makrosikl uyumlu konformer toplulukları (`conformer3d.rs`), mikro-durum/tautomer numaralandırma (`chem_graph.rs`) ve şeffaf fizik tabanlı poz yeniden sıralayıcı (`pose_rank.rs`); `v0.8.0` O(1)-bellek `100k` akışlı SDF indeksleyici (`stream_sdf.rs`), kalıcı `sync_data()` eklemeli `campaign_checkpoint.jsonl` (`100/100` çökme kurtarma), eşli yapısal-su duyarlılığı (açık non-ΔG uyarılı) & 3B farmakofor/çekirdek kısıtları, kanonik `kite-recipe-v1` IR (`50/50` bayt-özdeş tekrar, `kite-cli recipe --verify`), `kite-script-v2` değişken/sınırlı döngüler, 27-araçlı MCP (`kite_conformer`, `kite_script`, `kite_campaign`), sıfır bağımlılıklı resmi Python istemcisi (`packages/python-kitestudio/`) + Snakemake/Nextflow/Jupyter şablonları, özyinelemeli SPDX lisans çözümleyicisi ve sıfır-COOP-COEP 1–4 Worker tarayıcı WASM havuzu (`wasmWorkerPool.js`); `v1.0.0` Cryo-EM Pintilie Q-skoru (`20/20` ayrım) & yarım-harita FSC (`cryoem.rs`), yerel AlphaFold 3 / Boltz-2 / Chai-1 güven JSON aktarımı (`cofold_import.rs`), `.kiteproj` şema göç kancası (`50/50` doğrulamalı döngü), 5 sıfır-kurulumlu sınıf laboratuvarı (`CURATED_TEACHING_LABS`), 14 modüler ES kontrolcüye ayrıştırılmış `workbench.js` (`3,079 LOC`) & `main.js` (`2,450 LOC`), `2.41 MiB` başlangıç Web JS yükü (Mol\* ve Three.js/Studio tembel yüklemeli), `check_arch_budgets.mjs`, CycloneDX 1.5 SBOM (`generate_sbom.mjs`) ve gece bilimsel kıyaslama CI hattı (`.github/workflows/nightly-bench.yml`).
- **Sıradaki öncelikler:**
  1. Fiziksel Linux masaüstü donanım kabul doğrulaması ve `paper/main.tex` makale son güncellemesi (preprint değerlendirme sonrası).
