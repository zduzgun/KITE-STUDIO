# KITE Studio — Rust Tabanlı Hibrit Mimari Kararı (Win / Linux / macOS / iOS)

> [!IMPORTANT]
> Bu mimari plan, **Fable 5.2** (`claude-fable-5-2`, `high`, oturum `efa68948`) ve **Astra 6.2** (`gpt-6.2-astra`, `high`, oturum `01a24faa`) ile yapılan **2 turlu karşılıklı eleştiri** ve aynı gün RTX 4070'te doğrulanan WebGPU Path Tracing + Intel OIDN (7,2–20,8 sn, ~3 MB, sıfır `SharedArrayBuffer`) sonuçları temelinde birleştirildi.

## 1. Altın Kural: "Rust'ta Piksel Yok, TypeScript'te Bilim Yok"

Her iki model de ilk turda bağımsız olarak aynı çizgide birleşti: **Mol\*** ve az önce RTX 4070'te doğrulanan **WebGPU Path Tracer + OIDN** motorunu Rust'ta sıfırdan yazmaya kalkmak (saf `wgpu` + `egui`/`iced`) 1–2 yıllık bir grafik motoru tuzağıdır. Bunun yerine tüm bilimsel çekirdek **Rust**'ta, tüm etkileşimli ve sinematik görselleştirme **TypeScript/WebGPU** katmanında yaşar.

```mermaid
flowchart TD
    subgraph CORE["Rust Çekirdek (MIT / Apache-2.0)"]
        KE["kite-engine (KITE docking crate / sidecar)"]
        KC["kite-studio-core (Atom ID, topoloji, pozlar, skorlar, SQLite, köken)"]
        KP["kite-proto (32B başlık + little-endian ikili çerçeve + ts-rs)"]
        KD["kite-studiod (Yerel WS/HTTP + rustls QR-pinned TLS sunucu)"]
        KE --> KC
        KC --> KP
        KP --> KD
    end

    subgraph WEB["Tek Paylaşılan Web Ön Yüzü (TypeScript)"]
        BR["KiteBridge (~100 satır: TauriTransport | WsTransport)"]
        SC["scene (Ortak kamera, seçim, atom ID senkronizasyonu)"]
        M1["Motor 1: Mol* (60 FPS etkileşimli analiz)"]
        M2["Motor 2: WebGPU Path Tracer + Intel OIDN (~3 MB, sıfır SAB)"]
        BR --> SC
        SC --> M1
        SC --> M2
    end

    subgraph SHELLS["Platform Kabukları"]
        WIN["Windows · Tauri v2 (WebView2)"]
        MAC["macOS · Tauri v2 (WKWebView / kaçış: Chromium)"]
        LIN["Linux · Tauri v2 + Chromium --app (WebKitGTK <30 FPS ise ince Electron)"]
        IOS["iOS / iPadOS · Tauri v2 Mobile (Çevrimdışı Mol* + Rust->Rust TLS eşleştirme)"]
    end

    KP -. "Tauri IPC (ham bayt)" .-> WIN
    KP -. "Tauri IPC (ham bayt)" .-> MAC
    KD -. "Localhost WS (token + Origin)" .-> LIN
    KD -. "Rust-to-Rust rustls (QR sertifika)" .-> IOS
    WIN --> BR
    MAC --> BR
    LIN --> BR
    IOS --> BR
```

### Sorumluluk Sınırı

| Katman | Kesin Sorumlulukları | Neden Burada? |
| --- | --- | --- |
| **Rust (`kite-studio-core`)** | KITE iş kuyruğu (başlat/iptal/ilerleme), kalıcı atom kimlikleri ve birimler, reseptör/ligand hazırlığı, poz/skor/RMSD/etkileşim analizi, SQLite proje veritabanı, köken kaydı (motor sürümü, parametre, tohum), dosya G/Ç, CLI ve HPC sunucu (`kite-studiod`). | Bellek güvenliği, yüksek hız, sıfır GC duraksaması, CLI/masaüstü/mobil ortak çekirdek. |
| **TypeScript (`packages/*`)** | **Mol\*** (etkileşimli 60 FPS inceleme, seçim, ölçüm), **WebGPU Path Tracer + Intel OIDN** (SSS/Cam/Metal/Yayın ön ayarları), kamera eşlemesi, kullanıcı arayüzü, 4K PNG ve opsiyonel Blender `.glb` ihracı. | Doğrulanmış 7–21 sn sinematik motor ve Mol* ekosistemi sıfır tekrar yazımla korunur. |
| **Görsel Geometri (İlk Sürüm)** | İlk sürümde TS'te kalır (ölçülen **184–228 ms** sahne açılışı darboğaz değildir; kamera hareketinde yüzey yeniden üretilmez). Büyük cryo-EM/MD sahnelerinde ihtiyaç doğarsa aynı ikili çerçeve üzerinden Rust'a kaydırılabilir. | Erken optimizasyonu önler, 1. Faz'ı 8–12 haftada teslim edilebilir tutar. |

---

## 2. Dört Platform Kabuk Stratejisi (Windows · Linux · macOS · iOS/iPadOS)

İki tur sonunda Fable 5.2 ve Astra 6.2'nin ortaklaştığı en temiz, düşük bakım maliyetli strateji **tek Tauri v2 temeli + Linux için ölçüm bazlı kaçış kapısı**dır:

| Platform | Birincil Kabuk | Etkileşimli (Mol\*) | Sinematik Stüdyo (WebGPU + OIDN) | Kaçış Kapısı (1. Hafta Ölçümüne Göre) |
| --- | --- | --- | --- | --- |
| **Windows** | **Tauri v2** (WebView2 · ~20 MB) | Süreç içi WebView2 | Süreç içi WebView2 (Chromium Dawn) | Gerekmez (RTX 4070'te doğrulandı) |
| **macOS** | **Tauri v2** (WKWebView · ~20 MB) | Süreç içi WKWebView | 1. hafta testini geçerse WKWebView içi | WKWebView başarısız olursa Linux ile aynı yerel Chromium `--app` veya ince Electron |
| **Linux** | **Tauri v2** (AppImage / `.deb`, Flatpak değil) | WebKitGTK (WebGL2) | `kite-studiod` (`127.0.0.1`, tek kullanımlık token) → ayrı `--user-data-dir` ile sistem Chromium `--app` penceresi | **Kritik Kapı:** 1. haftada WebKitGTK'da Mol\* NVIDIA/Mesa'da **< 30 FPS** veya görsel bozulma verirse **yalnızca Linux için ince `shell-electron`** 1–2 günde devreye alınır |
| **iOS / iPadOS** | **Tauri v2 Mobile** (WKWebView) | Çevrimdışı Mol\* + kayıtlı poz/skor inceleme | **Faz 1:** Masaüstündeki `kite-studiod` ile eşleştirme (docking + 4K Stüdyo masaüstünde koşar, bağlantı kopsa da sürer) | Gerçek iPad'de 1024×768·96 spp testi çökmeden geçerse hafif yerel Stüdyo opsiyonu açılır |

> [!NOTE]
> **iOS / App Store Güvenlik ve Sertifika Çözümü (Fable 5.2 Katkısı):**
> iPad üzerindeki WKWebView hiçbir zaman doğrudan masaüstüne kendinden imzalı WSS bağlantısı açmaz. Bunun yerine **WKWebView yalnızca kendi süreç içi Rust çekirdeğiyle (Tauri IPC)** konuşur; masaüstündeki `kite-studiod`'ye bağlantıyı **Rust'tan Rust'a `rustls` (QR kodla sabitlenmiş sertifika)** kurar. Böylece WKWebView sertifika reddi, karışık içerik ve mobil port dinleme sorunları tamamen ortadan kalkar; App Store için yalnızca `NSLocalNetworkUsageDescription` izni gerekir.

---

## 3. İkili Veri Köprüsü (`kite-proto` + `KiteBridge`)

- **Tek protokol, iki ince adaptör (~100 satır):**
  - `TauriTransport`: WebView içi (Windows/macOS/iPadOS) ham bayt (`ipc::Response` + `Channel`).
  - `WsTransport`: Süreç dışı istemciler (Linux Stüdyo/Electron, eşlenmiş iPad Rust çekirdeği, uzak HPC `kite-studiod`).
- **Sıfır JSON darboğazı:** JSON yalnızca komutlar ve küçük durum mesajlarında kullanılır. Tip güvenliği Rust'tan **`ts-rs`** ile otomatik üretilir.
- **İkili çerçeve düzeni:** Sürümlü **32 baytlık başlık** (tür, kimlik, sayılar) + little-endian `Float32` / `Uint32` dizileri. JS tarafı `ArrayBuffer` üzerine sıfır kopyalı typed-array görünümü açar.
- **Canlı docking poz akışı:** Topoloji oturum başında bir kez gider. Her poz güncellemesi yalnızca hareketli atom koordinatlarını + skoru taşır (50 atomlu ligand ≈ **600 bayt**). Önizleme akışı **30 Hz "son gelen kazanır"** ile kısılır; Rust ise tüm pozları eksiksiz kaydeder.
- **Doğrulanmış `SharedArrayBuffer` özgürlüğü:** Kaynak kod taramasıyla hem `oidn-webgpu@0.6.2` hem de `three-gpu-pathtracer/webgpu`'nun `SharedArrayBuffer` / `crossOriginIsolated` gerektirmediği doğrulandı.

---

## 4. Monorepo İskeleti ve 12 Haftalık Yol Haritası

```text
kite-studio/
├─ crates/
│  ├─ kite-engine/        # KITE docking çekirdeği (kütüphane crate veya sidecar adaptörü)
│  ├─ kite-studio-core/   # Atom ID, proje/SQLite, iş kuyruğu, RMSD/etkileşim, köken
│  ├─ kite-proto/         # Sürümlü 32B ikili çerçeve + ts-rs tip üretici
│  ├─ kite-studiod/       # Yerel WS/HTTP + rustls QR-pinned uzak/HPC sunucu
│  └─ kite-cli/           # Başlıksız toplu docking ve CLI araçları
├─ packages/
│  ├─ bridge/             # KiteBridge (TauriTransport | WsTransport)
│  ├─ scene/              # Ortak kamera, seçim ve atom ID eşlemesi
│  ├─ viewer-molstar/     # Motor 1: Etkileşimli Mol*
│  ├─ studio-pathtracer/  # Motor 2: WebGPU Path Tracer + Intel OIDN (~3 MB)
│  └─ ui/                 # Aydınlık bilimsel masaüstü/tablet arayüzü
├─ apps/
│  ├─ shell-tauri/        # Windows, macOS, iOS/iPadOS (+ Linux varsayılan)
│  └─ shell-electron/     # Yalnızca Linux WebKitGTK <30 FPS olursa açılacak ince kabuk
└─ fixtures/              # 2HYY, 3HTB, 4DFR + referans renderlar (SSIM CI)
```

### Aşamalı Teslim Planı
- **Faz 1 (8–12 hafta):**
  - **Hafta 1:** Aşağıdaki 4 objektif kabul testi (kabuk ve Apple/Linux kararları veriye bağlanır).
  - **Hafta 2–4:** `kite-studio-core` + `kite-proto` + `KiteBridge`; `2HYY` Mol\*'da açılır, KITE canlı poz akıtır.
  - **Hafta 5–8:** 6 sinematik ön ayar ürünleşir, Mol\* → Stüdyo kamera/seçim senkronu, 4K PNG ve Blender `.glb` ihracı tamamlanır.
  - **Hafta 9–12:** Windows/macOS/Linux paketleri + gerçek iPad'de çevrimdışı Mol\* ve masaüstü eşleştirme + CI'da sıfır GPL lisans kapısı ve SSIM görsel regresyon testi.
- **Faz 2:** Mobil bağlantıda kaldığı yerden sürdürme, etkileşim/kümeleme analiz panelleri, döner tabla (turntable) video ihracı, HPC (SLURM) uzak oturumları, gerekirse büyük yörüngelerde yüzey üretiminin Rust'a alınması.

---

## 5. 1. Hafta Objektif Kabul Testleri (Karar Kapıları)

| Test | Platform / Hedef | Geçme Eşiği | Kalırsa Otomatik Karar |
| --- | --- | --- | --- |
| **1. Windows Tauri + WebGPU** | RTX 4070 · Tauri v2 (WebView2) | `2HYY` SSS + `3HTB` makro kesit 1440×1080·96 spp + OIDN, 0 cihaz kaybı, 4 MB IPC <10 ms | — (birincil platform) |
| **2. Linux WebKitGTK + Chromium** | Ubuntu (Snap) & Fedora (NVIDIA + Mesa) | WebKitGTK'da Mol\* **≥ 30 FPS** ve hatasız çizim + Chromium `--app` WebGPU + OIDN | **< 30 FPS veya çizim hatası → Linux için `shell-electron` açılır** |
| **3. macOS WKWebView WebGPU** | Apple Silicon Mac · Tauri v2 | 0 cihaz kaybı ve aynı Mac'te Chromium hızının ≥ %50'si | Altında kalırsa macOS'ta Chromium `--app` (veya Linux'taki ince Electron) |
| **4. Gerçek iPad Testi** | iPadOS · Tauri v2 Mobile | Çevrimdışı Mol\* + `rustls` masaüstü eşleştirme zorunlu; ek olarak 1024×768·96 spp yerel test | Çökerse/yavaşsa yerel Stüdyo kapalı kalır; tüm sinematik render masaüstünden akar |

---

## 6. Tartışma Evrimi ve Model Telemetrisi

- **1. Tur:** Her iki model bağımsız olarak *"Rust bilimsel verinin, TS görüntünün sahibi; geometri v1'de TS'te kalsın; yerel/uzak Rust daemon + iPad eşlikçi"* çizgisinde birleşti. Tek ayrım Linux Stüdyo kabuğuydu (Astra: sıfır Electron + localhost Chrome; Fable: yalnızca Linux için Electron).
- **2. Tur Çapraz Eleştiri:** Kaynak kodumuzda `SharedArrayBuffer` gereksinimi olmadığı kanıtlandıktan sonra Astra `KiteBridge` (tek `kite-proto` + iki adaptör) tasarımını kabul etti; Fable ise Linux'ta Faz 1'de Electron'u beklemeye alıp asıl risk olan **WebKitGTK Mol\* FPS'ini** 1. hafta ölçüm kapısına bağladı ve iOS için **Rust-to-Rust `rustls` QR eşleştirme** çözümünü ekledi.
- **Katılımcı Modeller:**
  - **Fable 5.2** (`claude-fable-5-2`, `high`, 2 tur, oturum `efa68948-b960-4610-ba74-fd578cbdb20f`)
  - **Astra 6.2** (`gpt-6.2-astra`, `high`, 2 tur, thread `01a24faa-db32-73e2-91ab-44e64f5a966a`)
