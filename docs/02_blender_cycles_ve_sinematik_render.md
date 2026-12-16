# KITE Studio + Blender / Cycles — Fable 5.2 vs Astra 6.2 (3 Turlu Mimari & Lisans Tartışması)

> [!NOTE]
> Bu rapor, **Fable 5.2** (`claude-fable-5-2`, `high`, oturum `7aab23f6`, **3 turda 0 güvenlik uyarısı**) ve **Astra 6.2** (`gpt-6.2-astra`, `high`, oturum `01a24ef5`) arasında yürütülen 3 turlu tartışmanın nihai sentezidir.

---

## 1. Tek Paragraflık Nihai Hüküm

**Evet, Blender ekosisteminin taç mücevheri olan ışın izleme (path tracing) render motorunu hukuken temiz biçimde KITE Studio'ya katabiliriz — ama Blender'ın kendisini değil, yalnızca Apache-2.0 lisanslı `Cycles Standalone` + `Embree` + `OpenImageDenoise (OIDN)` üçlüsünü.** Blender çekirdeği, `EEVEE Next`, `Geometry Nodes`, `Freestyle`, `bpy` ve `MolecularNodes` **GPL** lisanslıdır; bunları gömmek KITE Studio'yu geri dönüşsüz biçimde GPL-3'e kilitler ve etkileşimli görünümde zaten `Mol* v5`'in yaptığı işi ikiye katlar. Bu nedenle doğru yol iki kademelidir: **Faz 3'te** sıfır GPL riskli tek tık **"Blender'a Aktar (.glb)"** (animasyon/özel kapak isteyen kullanıcı kendi Blender'ında açar), **Faz 4'te** ise ayrı depoda isteğe bağlı indirilen, Apache-2.0 **`kite-render` (Cycles + Embree + OIDN, v1'de yalnız CPU)** "Stüdyo Render" sidecar'ı.

---

## 2. Lisans Gerçeği: "Açık Kaynak" ≠ "Apache-2.0 İçine Gömülebilir"

| Bileşen | Lisans | Apache-2.0 KITE Studio İçinde Durumu |
| --- | --- | --- |
| **Cycles Standalone**, **Intel Embree**, **OIDN**, **OpenImageIO**, **TBB** | **Apache-2.0** *(OIIO/OSL/OCIO BSD-3)* | Doğrudan bağlanabilir ve ayrı sidecar olarak dağıtılabilir (`NOTICE` + lisans metinleri korunur) |
| **OpenVDB** | v11 MPL-2.0 · v12+/v14 Apache-2.0 | İlk sürümde tamamen kapalı tutulur; ileride açılırsa Apache-2.0 sürümü sabitlenir |
| **Blender çekirdeği**, **EEVEE Next**, **Geometry Nodes**, **Freestyle**, **`bpy`** | **GPL-2+ / GPL-3+** | Gömülemez, linklenemez, kod/düğüm ağacı kopyalanamaz |
| **MolecularNodes** | **GPL-3.0-or-later** | Kodu/düğüm düzeni kopyalanamaz; kullanıcı kendi Blender'ında `.glb` açarsa tam özgürdür |
| **NVIDIA OptiX / CUDA / AMD HIP** | Üretici özel koşulları | Açık kaynak değildir; v1'de kapalı kalır, sonradan platform bazında ayrı yeniden dağıtım onayıyla açılır |

> [!IMPORTANT]
> **Katkı ve Temiz-Oda Kuralı:** Fikri bağımsız uygulamak serbesttir, ancak GPL kaynak kodu, shader düğüm ağacı, `.blend` varlığı veya ön ayar dosyası kopyalanamaz (başka dile çevirmek dahil). Her PR üçüncü taraf malzemenin kaynağını ve lisansını DCO ile beyan eder; dağıtım öncesi kurumun hukuk/TTO birimiyle teyit edilir.

---

## 3. Hangi Figürde Cycles Fark Yaratır, Hangisinde Mol\* Zaten Yeterlidir?

| Figür Tipi | Mol\* v5 (Faz 3) | Cycles + OIDN (Faz 4) | Öneri |
| --- | --- | --- | --- |
| 85 mm tek sütun docking cebi (stick + kesikli H-bağ + etiket) | Yeterli ve hızlı | Marjinal fark | **Mol\* + hizalı SVG etiket** |
| pLDDT / elektrostatik nicel renk haritası | Birebir veri rengi | GI renk sızdırma riski (özel veri-güvenli mod gerekir) | **Mol\*** (veya Cycles *Nicel Harita* profili) |
| Beyaz zeminde konturlu illüstratif şema | Doğal ve keskin | Yalnız AOV kontur geçişiyle eşitlenir | **Mol\*** |
| **İç içe saydam cep / membran + derin kanal / tünel** | OIT şeffaflığı sınırlı | **Açık ara üstün** (gerçek şeffaflık + yumuşak derinlik gölgeleri) | **Cycles (`kite-render`)** |
| **180 mm çift sütun kahraman figür / dergi kapağı / poster** | Sınırlı ışık/gölge | **Açık ara üstün** (alan derinliği, yumuşak alan ışıkları) | **Cycles** veya **`.glb` -> Blender** |

---

## 4. İki Kademeli Entegrasyon Mimarisi (Faz 3 + Faz 4)

```mermaid
flowchart TD
    MVS[".kite Oturum + MVS Görsel Sahnesi"]
    MOL["Mol* v5 (Etkileşimli 60 fps Görünüm)"]
    EXP["KITE Sahne Dışa Aktarıcı (Å Birimi, sRGB)"]
    GLB["Faz 3: Saf .glb Dışa Aktarım (Sıfır bpy / Sıfır GPL -> Kullanıcının Blender'ı)"]
    PKG["Faz 4: Sürümlü scene.json + buffers.bin (Spheres/Cylinders/Meshes/Camera/Clip)"]
    KR["kite-render Sidecar (Ayrı Repo · Apache-2.0 · Cycles + Embree + OIDN · v1 CPU)"]
    AOV["AOV Katmanları (Albedo + Normal -> OIDN; Normal/Depth/ID -> 2B Kontur)"]
    SVG["Aynı Kamera Matrisiyle Hizalı Vektör Etiket Katmanı (SVG / PDF)"]
    OUT["600 DPI Yayın Çıktısı (PNG + Ham Yedek + Renderer/Hash Metaverisi)"]

    MVS --> MOL
    MOL -->|"Yalnız Cartoon & Yüzey Mesh Adaptörü"| EXP
    MVS -->|"Atom & Bağ Seçim/Tema Çözümü"| EXP
    EXP --> GLB
    EXP --> PKG
    PKG --> KR
    KR --> AOV
    AOV --> OUT
    EXP --> SVG
    SVG --> OUT
```

### İki Modelin Uzlaştığı Kritik Grafik Mühendisliği Kuralları
1. **Aktarım Kontratı (`scene.json` + `buffers.bin`):** Atomlar (merkez, yarıçap, renk, kimlik) Cycles **point cloud (analitik küre)** olarak, bağlar (uç noktalar, yarıçap, uç renkleri) instancing olarak aktarılır; yalnız cartoon ve moleküler yüzeyler tek bir izole Mol\* mesh adaptöründen gelir. Desteklenmeyen temsil parametresi sessizce bozulmaz, mesh yoluna düşer veya açıkça uyarır.
2. **Kırılmasız ve Gölgesiz Saydam Cep Kabuğu:** Saydam cep yüzeyinde kırılma **kapalıdır (`IOR = 1,0`)** — aksi hâlde cam kırılımı ligandın cep içindeki fiziksel konumunu saptırır. Yalnız saydam cep kabuğunun **gölge ışınlarına görünürlüğü kapatılır**, ligandın kendi gölgeleri açık kalır (cep içi karanlığa düşmeden derinlik korunur).
3. **Kesit Düzlemleri:** Kamera yakın kesit düzlemi Cycles kamerasına birebir aktarılır; kapalı moleküler yüzeylerde arka yüz ışıksız kesit dolgu rengiyle kapaklanır, açık şerit/cartoon yüzeylere asla otomatik kapak uydurulmaz. Keyfi kesit cisimleri v1'de açık uyarıyla reddedilir.
4. **OIDN ve İnce Bağ Koruması:** OIDN mutlaka Albedo + Normal AOV rehberiyle çalıştırılır; yalnız şematik bağların çizim kalınlığı hedef baskı boyutunda `1,5 px` tabanına çekilir (atom yarıçapı ve Å mesafe ölçümleri asla değiştirilmez). Ham (filtresiz) çıktı yedeklenir; ince bağ kaybı saptanırsa filtre kapatılıp örnekleme artırılır.
5. **GPL'siz Kontur + Vektör Etiket:** GPL Freestyle yerine normal/derinlik/object-ID AOV geçişlerinden 2B kenar filtresiyle kontur üretilir. Etiketler Cycles'ta rasterleştirilmez; aynı kamera matrisiyle **SVG/PDF vektör katmanı** olarak bindirilir.

---

## 5. Dört Kilitli Stüdyo Yayın Ön Ayarı (Shader Düğümü Olmadan Tek Tık)

| Ön Ayar | Işık / Dolaylı Difüz Sıçrama | Yüzey ve Materyal | OIDN / Kontur | Hedef Kullanım |
| --- | --- | --- | --- | --- |
| **1. Nicel / Veri-Güvenli** | Nötr beyaz kubbe · difüz sıçrama **0** · `Standard` / doğrudan doğrusal->sRGB | Opak, aydınlatmasız veri rengi (lejantla birebir) | OIDN kapalı | pLDDT, elektrostatik, B-faktör haritaları |
| **2. Cep Yakın Plan (Saydam)** | Yumuşak anahtar + geniş nötr dolgu · difüz 0–2 · saydam sıçrama ≥32 | Saydam cep kabuğu (`alfa ≈ 0,3`, `IOR 1,0`, **gölgesiz**), opak ligand | Albedo+Normal OIDN + ince bağ testi + ham yedek | Bağlanma cebi ve ligand derinliği |
| **3. İllüstratif + Kontur** | Düz nötr dolgu · sıçrama **0** | Tam mat, şematik bağlarda `1,5 px` baskı tabanı | OIDN kapalı · **AOV kenar konturu açık** | Şematik panel, grafik özet |
| **4. Dergi Kapağı / Hero** | 3 alan ışığı · tam GI (difüz ≥2) · zemin gölgesi · isteğe bağlı alan derinliği | Hafif parlak protein/ligand, seçici saydamlık | Albedo+Normal OIDN | Kapak, poster *(arayüzde "veri figürü değildir" etiketiyle)* |

---

## 6. Faz 4 `kite-render` Go / Kill (Geçme / İptal) Deney Listesi

`kite-render` ayrı bir C++ deposunda yaşar (ana KITE Studio CI'ı hiç C++ derlemez). İlk sürümde **OSL, OpenVDB, USD/Hydra, OCIO ve tüm GPU SDK'ları kapalı** tutulur.

| # | Deney | Somut Geçme Ölçütü |
| --- | --- | --- |
| **1. Derleme Spike'ı** | 1 kişi, **15 iş günü (3 hafta)**, sabit Cycles etiketi | Birincil pilot platformda (ör. `win-x64`) temiz CPU (Embree+OIDN) derleme + uçtan uca render + paket ≤150 MB + SBOM'da 0 izin-verici-olmayan lisans. *(Kalırsa Faz 4 iptal edilir, Faz 3'teki `.glb` aktarımı kalır.)* |
| **2. Nicel Renk Doğruluğu** | *Nicel / Veri-Güvenli* ön ayarda renk yamaları | Lejantla karşılaştırmada sRGB kanal başına ≤1/255 (veya ΔE2000 ≤3) sapma. |
| **3. Kamera & Kesit Paritesi** | Perspektif + ortografik referans sahneler | Mol\* ile izdüşüm ve SVG etiket çapası hatası ≤1 px; yakın kesitte açık kabuk pikseli 0; beklenen tüm ligand temasları görünür. |
| **4. Baskı Ölçeği & İnce Bağ** | Çift sütun (180 mm × 600 ppi = 4.252 px, ~100k atomlu sahne), pilot dizüstü (8 çekirdek / 16 GB) | Önerilen süre bütçesi ≤10–15 dk, tepe bellek ≤8 GB; rehberli OIDN sonrası kesikli H-bağları (saydam yüzey arkası dahil) 4096-örnekli referansa karşı kesintisiz (`SSIM ≥ 0,95`) veya otomatik ham yedek devrede. |
| **5. Çoklu Platform GA Kapısı** | Genel sürümden önce | Aynı 4 testin `win-x64`, `macos-arm64` ve `linux-x64` üzerinde geçmesi. *(GPU açılımı ancak pilot donanım dağılımı gerektirirse sonradan: Metal / OptiX / HIP.)* |

---

---

## 7. Orta-Ağırlık (Middle-Weight) Sinematik Doku Stres Testi: SSS + Metal + Cam

**Fable 5.2** ve **Astra 6.2**, *"uygulama orta ağırlıkta kalsın ama protein/ligand üzerinde yüksek kaliteli sinematik SSS, metal ve cam üretebilelim"* hedefi için 2 turlu ek stres testinde **`Three.js + three-gpu-pathtracer` (MIT)**, **`Google Filament` (Apache-2.0)** ve **`Cycles Standalone` (Apache-2.0)** adaylarını çarpıştırdı.

### 7.1 Ortak Çıkarımlar ve Elenenler

- **`Google Filament` oybirliğiyle elendi:** Ekran-uzayı cam kırılımı iç içe moleküler yüzeylerde bozuluyor, yaklaşık SSS arkadan aydınlanan protein kenarlarında gerçek ışık geçirgenliğini veremiyor ve ikinci bir WASM/`matc` motorunu taşımaya değmiyor.
- **Asla 3 ayrı render motoru taşınmayacak:** Fable 5.2 Tur 2'de geri adım atarak `Mol*` + `Three.js` + `Cycles` üçlüsünün materyal/görünüm eşliğini bozacağını kabul etti. Nihai mimari **`Mol* v5` + yalnız TEK bir sinematik Stüdyo motoru** olacak.
- **İki aday arasındaki gerçek gerilim:**
  - **`Three.js / three-gpu-pathtracer` (WebGPU) + resmî hazır `oidnDenoise` (MIT + Apache-2.0):** C++ derlemesi yok, HDRI/metal/cam ayarı anlık/akıcı ve RTX 4070'te hızlı; **ancak** çoklu-saçılma SSS ve `oidn-webgpu` taşıyan dalı henüz deneysel (kararlılık taahhüdü yok), raster Albedo/Normal kılavuzları camın arkasındaki kırılmış liganda yanlış kılavuzluk edebilir ve 100k atomluk spacefill üçgen patlamasına açık.
  - **`Cycles Standalone` (Apache-2.0, kalıcı NDJSON önizleme oturumu):** Gerçek **Random-Walk** ve daha hızlı **Christensen-Burley** SSS + Principled BSDF ile önizleme–baskı materyal birliği kesin; **ancak** Random-Walk SSS + buzlu cam eklendiğinde 4252 px baskıda CPU-only Embree 30–60 dakikaya sarkabilir (GPU desteği gerekebilir) ve küçük önizleme "sürgü" değil "ayarla–bekle" (1–3 sn) hızındadır.
- **Bilimsel sınır:** Buzlu/kırılmalı cam ve sanatsal SSS yalnız **Hero / Kapak / Sunum** ön ayarlarında açılır; nicel veri figürlerine karıştırılmaz.

### 7.2 5 İş Günlük Kafa Kafaya Karar Deneyi (Sıfır C++ Yazmadan, RTX 4070 Windows Makinesinde)

İki mimar da kâğıt üzerinde tahmin yürütmek yerine tek bir gerçek protein–ligand sahnesinde **5 günlük ölçümle tek sinematik motoru seçmekte** birleşti:

- **Gün 1 — Sabit Test Sahnesi:** Gerçek bir kompleks `Mol*`'dan aktarılır; tek bir ortak `scene.json` (saçılma mesafesi Å ölçeğinde, pürüzlülük, IOR, kabuk kalınlığı, HDRI yönü, pozlama) hazırlanır: **kapalı mumsu SSS protein yüzeyi + metalik ligand + buzlu cam cep**. Arkadan aydınlanan ince protein kenarı ve cam arkasındaki en ince ligand bağı iki sabit değerlendirme bölgesi olarak işaretlenir.
- **Gün 2–3 — İki Adayı Ölç:**
  - **Aday 1 (Cycles — stok Blender yalnız ölçüm aleti olarak, sıfır C++ kodu!):** CPU Embree ve RTX 4070 GPU üzerinde 480p/720p önizleme gecikmesi + 4252 px baskı süresi/tepe RAM; **Random-Walk SSS** ile daha ucuz **Christensen-Burley SSS** ayrı ayrı koşulur.
  - **Aday 2 (`three-gpu-pathtracer` WebGPU + hazır `oidnDenoise`):** Aynı sahnede 720p önizleme gecikmesi, 4252 px karolu baskı süresi/RAM; **OIDN yalnız renk vs Albedo+Normal kılavuzlu** çıktılar yan yana alınır.
- **Gün 4–5 — Kör Görsel Değerlendirme ve Karar Kuralı:** Motor adları gizlenerek proje lideri çıktıları 2048-örnekli referansla karşılaştırır.

| Karar Durumu | Sonuç |
| --- | --- |
| **İkisi de eşikleri geçerse** *(kullanılabilir önizleme ≤1–3 sn, 4252 px baskı ≤15 dk, mumsu kenar geçirgenliği belirgin, cam arkasındaki bağ kesintisiz)* | Canlı ayar akıcılığı ve sıfır C++ maliyetiyle **Three.js/WebGPU + hazır OIDN** *(API kararlılığı doğrulandıysa)* veya görsel üstünlüğü açıksa **Cycles** seçilir |
| **Yalnız Cycles geçerse** *(SSS/cam kalitesi belirleyici çıkarsa)* | **Cycles Standalone** tek sinematik motor olur *(CPU yetmezse GPU öne çekilir; Burley kör testte ayırt edilemiyorsa varsayılan Burley olur)* |
| **İkisi de kalırsa** | Faz 3'ün `Mol*` yayın çıktısı + sıfır GPL riskli **`.glb` -> Blender** aktarımıyla devam edilir |

---

> [!TIP]
> **Ham tartışma kayıtları** (oturum arşivinde korunur):
> - Fable 5.2 oturumu: `kite-blender-debate` (`7aab23f6`) — `scratch/kb_r{1,2,3}_fable_out.md` ve `scratch/kmw_r{1,2}_fable_out.md`
> - Astra 6.2 oturumu: `kite-blender-debate` (`01a24ef5`) — `scratch/kb_r{1,2,3}_astra_out.md` ve `scratch/kmw_r{1,2}_astra_out.md`
