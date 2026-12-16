# KITE Studio — 3 Turlu Çok-Ajanlı Mimari Tartışma ve Nihai Mavi Baskı

> [!NOTE]
> Bu rapor, **Claude** (`claude-delegate`, oturum `95bf0c18`) ve **Codex** (`codex-delegate`, oturum `01a24ee8`) arasında yürütülen 3 turlu (1: bağımsız öneri -> 2: çapraz eleştiri -> 3: nihai uzlaşma) mimari tartışmanın tam sentezini ve moderatör (Antigravity / Gemini 4 Neon) ek değerlendirmelerini içerir.
>
> **Telemetri notu:** Tur 1–2'de Claude `claude-opus-5-5` ile uyarısız yanıt verdi; Tur 3'te birikmiş biyoloji/docking bağlamı nedeniyle güvenlik süzgeci (`safety_stops=2`) tetiklenerek `claude-opus-5`'e geçiş yaptı (`SAFEGUARD_DOWNGRADE` köprü tarafından yakalandı). Codex tüm 3 turda `gpt-6.2-sol` (`high`) ile çalıştı.

---

## 1. Uzlaşılan Fizibilite Gerçeği

İki mimar da **ChimeraX / PyMOL kalitesinde protein–ligand görselleştirme ve yayın figürü üreten bir KITE Studio uygulamasının** küçük bir akademik ekip + AI destekli uzun soluklu geliştirme ile **gerçekçi ve yapılabilir** olduğu konusunda birleşti — ancak tek bir sert koşulla: **sıfırdan 3B render motoru yazmamak.**

| Hedeflenen %20 (Görsel kalitenin %80'ini üretir) | Bilinçli Kapsam Dışı (Küçük ekip tuzağı) |
| --- | --- |
| Analitik DSSP cartoon/ribbon geometrisi | Sıfırdan `wgpu` / Vulkan / OpenGL moleküler motor |
| SSAO (ortam gölgelemesi) + yumuşak aydınlatma + temiz siluet çizgileri | Yerleşik PyMOL benzeri CPU ışın izleyici (ray-tracer) |
| Okunaklı cep yüzeyi (Gauss/SES) ve şeffaflık kontrolü | Kriyo-EM hacim haritaları ve uzun MD trajektori ekosistemi |
| Çakışmayan rezidü etiketleri (gerektiğinde PNG üzeri hizalı SVG) | ChimeraX/PyMOL komut diliyle %100 parite |
| 600 DPI (3600 px) şeffaf arka planlı, tekrarlanabilir PNG çıktısı | İlk sürümlerde üçüncü parti eklenti mağazası |

---

## 2. Üç Tur Boyunca Mimari Evrim ve Uzlaşma

| Karar Ekseni | Tur 1 · Claude | Tur 1 · Codex | Tur 2 Kırılması | Tur 3 Nihai Uzlaşma |
| --- | --- | --- | --- | --- |
| **Masaüstü Kabuk** | Tauri 2 (Linux riskli -> Electron yedeği) | Electron (tek Chromium/WebGL2) | Claude WebKitGTK tutarsızlığı ve başsız CLI nedeniyle **Electron'a geçti** | **Electron + React/TS** (varsayılan açık/sade bilimsel tema, `contextIsolation` + `sandbox`) |
| **3B Render Motoru** | Mol\* (MIT) | Mol\* v5 / WebGL2 (MIT) | İkisi de 5 yıllık görsel tavanı sorguladı | **Mol\* v5** + gerekirse hizalı SVG etiket; Faz 3 kör testi açık gösterirse ayrı GPL depoda opsiyonel `glTF -> Blender/Cycles` |
| **KITE Entegrasyonu** | Ayrı süreç (`--progress ndjson`) | Ayrı süreç (`stdio/NDJSON`, atomik çıktı) | Tam uyum | **Ayrı süreç (sidecar)**; çökme/GPU/lisans izolasyonu ve CLI paritesi korunur |
| **Sahne & Oturum** | Yalnız MolViewSpec (MVS) + `.kite` zip | Özel KITE JSON sahnesi + komut katmanı | İki taraf da melez modelde buluştu | **`.kite` arşivi**: alan manifesti (kutu, poz, skor, etkileşim kanıtı, yayın profili, hash) + **tek görsel kaynak MVS** |
| **Kimyasal Hazırlık** | `gemmi` + Python/RDKit/OpenMM sidecar | Boş bırakıldı (atom kimliği uyarısı) | Tur 2'de en sert çatışma: Claude Rust `kite prep` dedi, Codex CPython sidecar | **Sabit `prep` süreç sözleşmesi**; Faz 1'de doğrulanmış **CPython (`gemmi + OpenMM + RDKit`)**, saf Rust ancak eşdeğerlik testinden sonra (Faz 4 opsiyonu) |
| **macOS Desteği** | 3 OS tam destek | Başlangıçta inceleme modu | Claude `aarch64` Rust + ONNX CPU kolaylığını savundu | **macOS arm64 tam iş akışı** (hazırlık + CPU docking + ONNX CPU); CoreML yalnız skor toleransı doğrulanınca |
| **Başsız 600 DPI CLI** | `kite-studio render` | Electron offscreen | Claude ekransız Linux'ta SwiftShader sapmasını yakaladı | **Fail-closed GPU profili**: sabit Electron + ANGLE/GL; profil uyuşmazlığında hata ver, PNG'ye renderer/hash metadata göm |

---

## 3. Uzlaşılan Sistem Mimarisi

```mermaid
flowchart TD
    UI["Electron Renderer (React + TS, Açık Bilimsel Tema)"]
    MOL["Mol* v5 (WebGL2: SSAO, Siluet, Cartoon, Yüzey)"]
    SVG["Opsiyonel Hizalı SVG Vektör Etiket Katmanı"]
    MAIN["Electron Main Process (Dar IPC, İş Kuyruğu, Oturum Yönetimi)"]
    BUNDLE[".kite Oturum Paketi (ZIP: manifest.json + scene.mvsj + yapılar + pozlar)"]
    PREP["prep Süreç Sözleşmesi (Faz 1: CPython gemmi + OpenMM + RDKit)"]
    KITE["KITE Rust İkilisi (kite.exe / kite — stdio NDJSON, Atomik Çıktı)"]
    CLI["Başsız Render CLI (Aynı Electron + Sabit ANGLE/GL -> 3600 px 600 DPI PNG)"]
    BLENDER["Opsiyonel Harici Kaçış Kapısı (Ayrı GPL Repo: glTF -> Blender/Cycles)"]

    UI <--> MOL
    UI --> SVG
    UI <--> MAIN
    MAIN <--> BUNDLE
    BUNDLE -->|"MVS Projeksiyonu"| MOL
    MAIN -->|"Atom Kimliği Haritası + Hazır Yapı"| PREP
    MAIN -->|"NDJSON İlerleme / İptal"| KITE
    BUNDLE --> CLI
    MOL -.->|"Yalnız Faz 3 Kör Testi Gerektirirse"| BLENDER
```

### Temel Sözleşmeler
1. **Atom Kimliği Anahtarı (tek kaynak, UI asla türetmez):**
   `(model, auth_asym_id, auth_seq_id, ins_code, comp_id, atom_name, altloc)` — eklenen hidrojen atomları ebeveyn ağır atomun kimliğini taşır; ham PDB -> hazırlık -> KITE poz çıktıları arasında uçtan uca korunur.
2. **Sanal Tarama (10.000+ poz) Bellek Disiplini:**
   Pozlar diskte indekslenir, arayüz tablosu sanallaştırılır ve GPU belleğine yalnız etkin karşılaştırma kümesi yüklenir.
3. **Lisans & Dağıtım Hijyeni:**
   - KITE Studio çekirdeği: **Apache-2.0** (veya MIT/Apache-2.0).
   - Yasaklı gömme listesi: OpenBabel (GPL-2), ChimeraX kod/varlıkları (ticari kısıtlı), Blender `bpy` (ayrı GPL depoda ve kullanıcının kendi kurulumunda süreç çağrısıyla kalır).
   - CI kapısı: `cargo-deny`, npm lisans denetimi ve kurulum paketinden üretilen **CycloneDX SBOM** (Chromium/FFmpeg, ONNX/MMFF94 veri hakları ve GPU kütüphaneleri dahil).

---

## 4. 10 Maddelik Mimari Anayasa

**YAP**
1. Açık/sade bilimsel temalı **Electron + React/TS + Mol\* v5** yığınıyla başla; `contextIsolation` ve `sandbox` zorunlu olsun.
2. KITE ve `prep` katmanlarını ayrı süreçlerde, sürümlü **stdio/NDJSON** protokolü ve **atomik çıktı yayımlama** ile çalıştır.
3. Atom kimliği eşlemesini yalnız `prep` katmanında üretip ham yapıdan poz tablosuna kadar kesintisiz taşı.
4. `.kite` arşivinde alan manifestini (kutu, pozlar, skorlar, etkileşim kanıtları, yayın profili, SHA-256 özetleri) ve görsel tek kaynak olarak **MVS** kaydını birlikte sakla.
5. Etkileşimli önizleme ile başsız 600 DPI CLI çıktısında aynı Electron/Mol\* sürümünü, paketli fontları ve sabitlenmiş GPU profilini kullan (profil tutmazsa sessizce SwiftShader'a düşme, hata ver).
6. Her sürümde gerçek kurulum paketinden SBOM üret ve lisans/yeniden dağıtım haklarını doğrula.

**ASLA YAPMA**
7. Ölçülmüş ve çözülemeyen bir darboğaz kanıtlanmadan sıfırdan 3B render motoru (`wgpu`/OpenGL) yazma.
8. Mol\* iç durum ağacını `.kite`/MVS kaydından bağımsız ikinci bir doğruluk kaynağına dönüştürme.
9. GPL veya ticari kısıtlı bağımlılıkları (OpenBabel, ChimeraX varlıkları, Blender köprüsü) ana kurulum paketine gömme.
10. Referans sette atom-atom ve skor eşdeğerliği kanıtlanmadan doğrulanmış kimyasal hazırlığı "kurulum küçülsün" diye özel koda geçirme.

---

## 5. Fazlandırılmış Yol Haritası

| Faz | Kapsam | Zorunlu Çıkış (Geçme/Kalma) Ölçütü |
| --- | --- | --- |
| **Faz 0 · Fizibilite Spike (6 Hafta)** | Electron + Mol\* + KITE sidecar + `prep` prototipi + başsız CLI + macOS paketi | 1) 3 OS'ta 3HTB 60 fps (SSAO+siluet); 2) Masaüstü ve ekransız Linux'ta 3600 px 600 DPI şeffaf PNG (arka uç uyuşmazsa fail); 3) KITE canlı ilerleme + iptal + çökmede yarım çıktı yok; 4) 20 yapıda `prep` atom kimliği %100 korunur; 5) Temiz Windows/Linux/macOS kurulumu + SBOM temiz. *(Biri kalırsa Faz 1'e geçilmez.)* |
| **Faz 1 · Hazırlık & Arama Kutusu** | Ham PDB/mmCIF yükleme, varsayılan yalnız protein + seçili ligand (diğerleri manuel eklenir), otomatik kavite / referans ligand -> etkileşimli 3B kutu | Kutu merkezi/boyutu Å cinsinden KITE girdisiyle birebir eşleşir; `.kite` yeniden açılınca seçili atomlar ve kutu kayıpsız geri gelir. |
| **Faz 2 · Hesaplama & Kuyruk** | Parametre paneli, çok çekirdekli CPU + desteklenen GPU seçimi, canlı ilerleme, iş kuyruğu, iptal/kurtarma | 20 PDB benchmark setinde UI'dan ve ham CLI'dan elde edilen poz/skorlar birebir eşleşir; fiili CPU/GPU/ONNX sağlayıcısı kayda geçer. |
| **Faz 3 · İnceleme & Yayın Figürü** | Sanallaştırılmış poz tablosu, üst üste kıyas, 4,5 Å temas rezidüleri (stick + seçili etiketler), H-bağ/π etkileşimleri, yayın ön ayarları, hizalı SVG etiket, başsız CLI | 6 referans sahnede ChimeraX ile kör görsel kıyas geçilir; aynı `.kite` dosyası iki farklı makinede görsel tolerans içinde 600 DPI figürü yeniden üretir. *(Açık kalırsa ayrı GPL depoda Blender/Cycles köprüsü açılır.)* |

---

## 6. Moderatör (Antigravity) Ek Gözlemleri

İki mimarın tartışmasında yeterince vurgulanmayan üç pratik nokta:

1. **Mevcut KITE Apex ağırlık/veri lisans sınırı:** KITE Apex Alpha.5 çalışmanızda ONNX CNN ağırlıkları ile MMFF94 verilerinin yeniden dağıtım dayanağı henüz açık tutulmuştu. KITE Studio kurulum paketi bunları körlemesine gömmemeli; ilk açılışta **kullanıcı yerel ağırlık klasörü seçimi veya ayrı "model/veri paketi" indirme adımı** desteklemeli (CUDA/cuDNN GPU paketiyle aynı modüler model).
2. **"ChimeraX hissi"nin gizli anahtarı — 4–5 kilitli Yayın Ön Ayarı:** Kullanıcıya 80 shader kaydırıcısı vermek yerine tek tıkla çalışan küratörlü profiller (*"Dergi Cep Yakın Plan — Açık Zemin"*, *"Genel Protein + Şeffaf Yüzey"*, *"Çoklu Poz Kıyas"*) ve seçili birkaç rezidü için çakışmayan hizalı etiket yerleşimi, ilk günden ChimeraX düzeyinde estetik sonuç verir.
3. **Etkileşimli 3B arama kutusu (gizmo) riskini Faz 0'a çekin:** Mol\* mükemmel bir moleküler görüntüleyicidir ama CAD tarzı sürüklenebilir 6 yüzeyli kutu gizmosu yerel özelliği değildir. Kutu sürükleme ile kamera döndürme/seçim olaylarının çakışmadığını Faz 1'i beklemeden Faz 0'ın 3. haftasında kanıtlamak gerekir.

---

> [!TIP]
> **Ham tartışma kayıtları** (oturum arşivinde korunur):
> - Claude oturumu: `kite-studio-debate` (`95bf0c18`) — Tur 1–3 çıktıları `scratch/ks_r{1,2,3}_claude_out.md`
> - Codex oturumu: `kite-studio-debate` (`01a24ee8`) — Tur 1–3 çıktıları `scratch/ks_r{1,2,3}_codex_out.md`
