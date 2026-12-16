# KITE Studio — Faz 1 Çift Motorlu Çalışma Alanı Teslim Raporu

> [!TIP]
> **Carbon + Neon** swarm ekibi KITE Studio'nun 3 aktif çalışma sekmesini (`Docking` · `Analyze & 3D` · `Studio Render`) ve `MD Analysis (Phase 3)` iskeletini tek aydınlık masaüstü uygulamasında birleştirdi. Tüm **Mol\* 5.13.1**, **WebGPU Path Tracer**, **Intel OIDN ağırlıkları**, **Rust çekirdek** ve test kompleksleri gömülü hâlde tek parça Windows ikilisi (`kite-studio-desktop.exe`) yalnızca **12,52 MB**.

## Doğrulanmış 3 Sekmeli Arayüz Galerisi (1440×960)

````carousel
![1 · Docking (PyRx Akışı) — Reseptör hazırlık/metal uyarısı, canlı 3B cyan Arama Kutusu (Grid Box), KITE docking koşucusu ve tıklanabilir 9 sıralı poz tablosu (Poz #2 etkin)](assets/phase1/kite_tab1_docking.png)
<!-- slide -->
![2 · Analyze & 3D (ChimeraX / Mol* Akışı) — 92 FPS paylaşımlı Mol* tuvali, deterministik Rust Etkileşim Tablosu (22 temas: ASP25/ASP29/ARG8/GLY27 H-bağları, hidrofobik, tuz köprüsü) ve tek tık Stüdyo aktarımı](assets/phase1/kite_tab2_analyze.png)
<!-- slide -->
![3 · Studio Render (WebGPU + Intel OIDN) — Mol* kamerası ve Poz #2 birebir aktarılmış, 96/96 spp + OIDN (7,4–9,5 sn), 0 WGSL hatası, deviceLostCount: 0](assets/phase1/kite_tab3_studio_render.png)
````

---

## Doğrulanan Metrikler ve Kalite Kapıları

| Kontrol | Ölçülen Sonuç |
| --- | --- |
| **Gömülü Tauri v2 Tek İkili (`kite-studio-desktop.exe`)** | **12,52 MB** (`13.130.752` bayt — Mol\* 5.13.1 + WebGPU Path Tracer + OIDN + Rust çekirdek dâhil) |
| **Rust Lint & Birim Testleri** | `cargo clippy -- -D warnings`: **0 uyarı** (workspace + Tauri) · `cargo test`: **22 / 22 geçti** |
| **JS / Sahne / Mol\* Testleri & Derleme** | `proto`: **6 / 6**, `@kite-studio/scene` & `@kite-studio/viewer-molstar`: **PASS**, Vite: **1.491 modül · 0 hata** |
| **Sıfır-GPL Lisans Denetimi** | **75** workspace + **249** Tauri Rust crate + **280** npm paketi (`molstar@5.13.1` MIT): **0 GPL/LGPL/AGPL** |
| **Canlı Tauri WebView2 Öz-Testi (`tauri-ipc`)** | **PASS** — Yerleşik referans kompleks 96 spp + OIDN **7,44 sn**, `3HTB` **12,61 sn**, 3× 4 MiB IPC `32,3–33,1 ms` (`checksumOk`), 24 kare poz akışı OK, `deviceLostCount: 0` |
| **Canlı 3 Sekme E2E + Kamera Senkronu** | `Mol*` (92 FPS) + 3B Grid Box + 9 sıralı poz + 22 Rust teması (`8` H-bağı, `12` hidrofobik, `2` tuz köprüsü) → Stüdyo kamera/poz aktarımı **0 WGSL hatası**, **0 konsol hatası** |

## Swarm Ekibi ve Teslimatlar

| Ajan | Model | Teslim Edilen Katman |
| --- | --- | --- |
| **`rust-dock`** | Gemini 4 Carbon (High) | `crates/*` — `GridBox`, `ReceptorPrepReport` (su/metal koruma), `analyze_interactions`, `run_docking_job` (`KITE_BIN_PATH` kancası hazır), `kite-studiod` HTTP uçları |
| **`molstar-view`** | Gemini 4 Carbon (High) | `packages/scene`, `packages/viewer-molstar` — Mol\* 5.13.1 başsız aydınlık tuval, 3B etkileşimli Grid Box, `<2 ms` poz güncelleme, `0.0000` hata kamera dönüşümü |
| **`studio-sync`** | Gemini 4 Neon (High) | `packages/studio-pathtracer` — `applyCameraSnapshot` + kamera bazlı stüdyo ışık hizalaması + FIFO `setScene` kilidi (WGSL `bvh_GeometryStruct` hatası kalıcı çözüldü) |
| **`workbench-ui`** | Gemini 4 Neon (High) | `packages/bridge`, `packages/ui`, `apps/shell-tauri` — 3 aktif sekme + Faz 3 MD planı, yeni Tauri v2 komutları, `12,52 MB` release ikilisi |
| **`verifier`** | Gemini 4 Neon (Medium) | Bağımsız QA — tüm test/lisans/WebView2/Chrome E2E doğrulaması + 1 HTML varlık hatasını yakalayıp (`#12`/`#13`) doğrulama |

## Uygulamayı Hemen Başlatmak İçin

```powershell
Set-Location apps\shell-tauri
cmd /c "npm run tauri -- build"
```

