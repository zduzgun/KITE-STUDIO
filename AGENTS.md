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
- Ayrıntılı geçmiş kararlar ve 5 aşamalı bilimsel doğrulama raporu: `docs/` klasöründe `01_`–`07_` (Türkçe mimari günlükleri) ve [`docs/08_SCIENTIFIC_VALIDATION_REPORT.md`](docs/08_SCIENTIFIC_VALIDATION_REPORT.md) (RDKit, wwPDB XML, FreeSASA, PLIP, MDTraj, Biopython ve keşif modülleri kalibrasyonu) olarak kayıtlıdır.

## 4. Mevcut Durum (`v0.3.10` · 26.12.2026) ve Sıradaki Hedefler
- **Tamamlandı:** Rust + Tauri v2 monorepo (`0` GPL - Cargo/Tauri/npm + Blender R1-R7 denetimli); yeni altın oran ($\varphi = 1.618$) KITE Studio marka logosu ve tam platform ikon seti; 4 dönüşümlü ligandlı protein kavitesi animasyonlu Welcome ekranı + İngilizce karşılama, çevrimdışı 5 aşamalı doğrulama özeti, Citation Guide ve Contributor kredisi; dahili Apache-2.0 **AutoDock Vina `v1.2.7`** (`vina`/`vinardo`, saf Rust `.pdbqt`) + **Modüler Doğrudan-Upstream Docking Motor Yöneticisi** (sıfır 3. parti barındırma, SHA-256 & Zip-Slip korumalı tek-tık kurulum: `forlilab/AutoDock-Vina`, `QVina/qvina`, `sourceforge.net/projects/smina`, `gnina/gnina`, `ccsb-scripps/AutoDock-GPU` + Windows WSL2 köprüsü; yalnızca KITE serisi `zduzgun/kite-apex` & `zduzgun/kite-affinity-fast` Apple Silicon Metal 3.1 / M5 Metal 4 MPP paketleri, `docs/ADDING_NEW_DOCKING_ENGINES.md`) + opsiyonel harici `kite` entegrasyonu; 4 adımlı çoklu protein **Batch Setup Wizard** ve kampanya çıktı klasörü; Tab 2 Mol\* 5.13.1, `kite-ifp-v2` etkileşimleri, 5 temalı RDKit'siz 2B diyagram, saf Rust EDT `SES`/`SAS`/`vdW` yüzeyi + **192 noktalı FreeSASA-kalibreli SASA** (`surface.rs`), BLOSUM62 + Horn/Kabsch `superpose`, **Density Studio** (Cromer-Mann CCP4/MRC `RSCC`/`RSR`/`LDS`), **MedChem ADMET/R-Group**, ve `Beta` etiketli **Pocket Hunter**, **Trust Shield**, **Mutation Lab**, **HydroSite** modülleri; Tab 3 kamera senkronlu WebGPU + Intel OIDN ve **Evrensel Three.js WebGL2 Studio** katmanı (`webgl2StudioShaders.js`, backlit SSS, kadife lif rim, ince-film cam + depth prepass, GTAO ve seçici bloom), **Scientific / Artistic (`Presets` + `Freestyle`)** modları (`12` stil, `12 x 72` materyal, `53` çekirdek + `8` uzman kontrol, `F01-F10` Rev.6 sertleştirme) + opsiyonel harici Blender Cycles/EEVEE köprüsü; Tab 4 `kite-md` akışlı MD yörünge analizi (Kabsch-Sander DSSP `Q3 = 99.20%`, COM PBC, RMSD/RMSF/Rg/PCA/FEL/DCCM/SID ve Zero-GPL H.264 `.mp4` senaryo video ihracı); Tab 5 Boltz-2 Affinity kıyaslama; yerleşik `Ctrl+K` AI Assistant + otonom yerel hesaplamalı 24 araçlı MCP / `kite-cli ctl` köprüsü; saf-Rust GitHub Releases SHA-256 uygulama güncelleme denetleyicisi ve kurucu indiricisi; 5 aşamalı bilimsel doğrulama, 22 turluk bağımsız masaüstü beta sertleştirmesi (`KS-01..KS-99`), kalıcı çevrimdışı CI parite testleri, canlı macOS `arm64` Metal doğrulaması ve Windows Portable `.zip` dahil `v0.3.10` çapraz platform release hattı (`CLA.md`, `TRADEMARK.md`, `SECURITY.md`).
- **Sıradaki öncelikler:**
  1. Kamuya açılma öncesi son kabul doğrulaması, Linux / macOS donanım testleri ve Zenodo yazılım DOI entegrasyonu.
