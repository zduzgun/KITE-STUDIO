# KITE Studio — Sinematik WebGPU & Blender Cycles Render Galerisi (RTX 4070)

> [!TIP]
> Aşağıdaki WebGPU görsellerinin tamamı **harici Blender kurulumu veya bulut GPU olmadan**, yalnızca **~3 MB** açık kaynak (**MIT + Apache-2.0**) WebGPU motoru (`three-gpu-pathtracer` + `oidn-webgpu` + `rt_hdr_alb_nrm.tza`) ve saf Rust `Publication` 3B EDT Connolly SES yüzeyi ile doğrudan **NVIDIA GeForce RTX 4070 Laptop GPU (8 GB)** üzerinde **1440×1080 · 96 spp + GPU Intel OIDN** ayarında **8,4 – 15,4 saniye** içinde üretildi.

## WebGPU + Intel OIDN Görsel Karşılaştırma Galerisi (`2HYY`, `4DFR`, `3HTB`)

````carousel
![1 · 2HYY (İnsan ABL1 Kinaz + İmatinib STI) — Optical Ice Crystal Cam + Satin Şerit & 24K Altın · 15,2 sn](assets/renders/01_2HYY_optical_ice_glass.png)
<!-- slide -->
![2 · 2HYY — Warm Beeswax Sculpt SSS + 3B Temas Rezidü Etiketleri · 15,4 sn](assets/renders/02_2HYY_warm_beeswax_sss.png)
<!-- slide -->
![3 · 2HYY — Glazed Ivory Porcelain SSS (Açık Yayın Stüdyosu) · 11,7 sn](assets/renders/03_2HYY_glazed_ivory_porcelain.png)
<!-- slide -->
![4 · 4DFR (E. coli DHFR + Metotreksat MTX) — Sea Glass Mist Cam + Satin Şerit & Bakır · 13,1 sn](assets/renders/04_4DFR_sea_glass_mist.png)
<!-- slide -->
![5 · 4DFR — Kintsugi Obsidian Glaze + 24K Altın & Yakut · 8,4 sn](assets/renders/05_4DFR_kintsugi_obsidian_gold.png)
<!-- slide -->
![6 · 3HTB (T4 Lizozim L99A/M102Q + JZ4) — Celadon Jade Porcelain SSS Cep Kesiti · 13,3 sn](assets/renders/06_3HTB_celadon_jade_cutaway.png)
````

---

## RTX 4070 Ölçüm Tablosu (1440×1080 · 96 spp · Intel OIDN)

| # | Kompleks | Stil Ön Ayarı | Materyal Tekniği | Üçgen | Rust SES Derleme | Path Trace + OIDN | Hız |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: |
| 1 | `2HYY` (ABL1 Kinaz + `STI`) | **Optical Ice Crystal Cam + 24K Altın** | İnce duvarlı kırınımlı optik buz camı (`IOR 1,28`, Fresnel, dispersiyon) + görünür satin şerit + 24K altın ligand (`0,29 Å` SES) | 1.897.856 | 2.481 ms | **15,2 sn** | 7,6 spp/sn |
| 2 | `2HYY` (ABL1 Kinaz + `STI`) | **Warm Beeswax Sculpt SSS + 3B Etiketler** | Sıcak balmumu hacimsel SSS + yumuşak gölge/AO + 3B etkileşim rezidü etiketleri | 1.597.184 | önbellek SES | **15,4 sn** | 7,6 spp/sn |
| 3 | `2HYY` (ABL1 Kinaz + `STI`) | **Glazed Ivory Porcelain SSS (Açık)** | Sırlı fildişi seramik porselen SSS (`clearcoat 0,92`) + açık beyaz yayın stüdyosu | 1.597.184 | 2.457 ms | **11,7 sn** | 8,7 spp/sn |
| 4 | `4DFR` (DHFR + `MTX`) | **Sea Glass Mist + Satin Şerit & Bakır** | Kalibre ince duvarlı deniz camı (`IOR 1,36`) + görünür iç şerit + fırçalanmış bakır `MTX` (`0,22 Å` SES) | 1.767.344 | 2.558 ms | **13,1 sn** | 10,6 spp/sn |
| 5 | `4DFR` (DHFR + `MTX`) | **Kintsugi Obsidian Glaze + Altın & Yakut** | Çizgisiz parlak obsidiyen seramik sır + 24K altın yan zincirler + yakut `MTX` | 1.585.328 | 2.772 ms | **8,4 sn** | 21,1 spp/sn |
| 6 | `3HTB` (T4 Lizozim + `JZ4`) | **Celadon Jade Porcelain SSS Kesiti** | Su geçirmez tüm-kalıntı pencere + arka-duvar mühürlü Connolly SES (`0,24 Å`) + yeşim porselen SSS + bakır `JZ4` | 1.396.556 | 2.084 ms | **13,3 sn** | 7,5 spp/sn |

---

## KITE Studio Mimarisi İçin Doğrulanan Bulgular

1. **Orta sıklet (middle-weight) mimari doğrulandı:** Intel OIDN HDR+Albedo+Normal ağ ağırlıkları yalnızca **1,84 MB** (`rt_hdr_alb_nrm.tza`, Apache-2.0); `three-gpu-pathtracer` (MIT) ile birlikte tüm stüdyo motoru masaüstü paketine **~3 MB** ek yük getirir, **sıfır GPL** bağımlılığı taşır.
2. **Gerçek fiziksel SSS, Cam ve Metal çalışıyor:** `2HYY`, `4DFR` ve `3HTB` görsellerinde ince kenarlarda arka ışık geçişi ve derin bölgelerde soğurulma (`attenuationDistance`), buzlu cam içinden şerit kırınımı ve yakut kristal/altın yansıması tek tıkla elde edildi.
3. **Yayın netliği + dergi kapağı ayrımı tek motorda:** Aynı Connolly SES geometrisi üzerinde *Porselen Yayın Stüdyosu* (**10,6 sn**) dergi makalesi netliğinde şeffaf/keskin bilim figürü verirken, SSS/cam/obsidyen ön ayarları sunum ve dergi kapağı kalitesinde sinematik render veriyor.
4. **Su geçirmez (watertight) kesit kritik:** Tüm-kalıntı cep/pencere + arka-duvar mühürlü skaler-alan kesiti (`0` açık kenar, `0` ligand çakışması) sayesinde hacimsel SSS ve cam kırınımında siyah delik veya düz kesit duvarı oluşmadı.

## Canlı Etkileşimli Önizleme ve Dosyalar

- Saf Rust 3B EDT Connolly SES & kesit motoru: [surface.rs](../crates/kite-studio-core/src/surface.rs)
- Geometri ve PDB ayrıştırıcı: [molGeometry.js](../packages/studio-pathtracer/src/molGeometry.js)
- WebGPU Path Tracer + OIDN + 12 materyal / 72 doku / 3-Noktalı Işık Kubbesi: [studioEngine.js](../packages/studio-pathtracer/src/studioEngine.js)
- WebGPU galeri render otomasyonu: [generate_studio_gallery.mjs](../scripts/generate_studio_gallery.mjs)
- Harici Blender Cycles köprüsü & otomasyonu: [kite_blender_bridge.py](../crates/kite-studio-core/scripts/kite_blender_bridge.py) · [generate_blender_cover_gallery.mjs](../scripts/generate_blender_cover_gallery.mjs)

---

### Yeni Nesil Harici Blender Cycles v3.0 Kapak Galerisi (RTX 4070 · OPTIX · 192 spp · 300 DPI · AgX)

Oren-Nayar `Diffuse Roughness` + `Sheen` kadife `RANDOM_WALK` SSS, kromatik oyuk AO + `Pointiness`, düşük-IOR (`1,12`) deniz camı, `SPOT` cep vurgusu, telefoto makrolens DOF ve Blender 5.3 GPU `Fog Glow` kompozitörü ile üretilen v3.0 kapak görselleri ([generate_blender_cover_gallery.mjs](../scripts/generate_blender_cover_gallery.mjs)):

````carousel
![1 · Cycles v3.0 · 2HYY — Velvet Coral & Bioluminescent Gold · 41,6 sn](assets/renders/blender_v3_01_2HYY_velvet_coral_gold.png)
<!-- slide -->
![2 · Cycles v3.0 · 2HYY — Carved Basalt & Molten Ember · 16,7 sn](assets/renders/blender_v3_02_2HYY_carved_basalt_ember.png)
<!-- slide -->
![3 · Cycles v3.0 · 4DFR — Cryo Sea-Glass & Copper Ember · 30,8 sn](assets/renders/blender_v3_03_4DFR_cryo_seaglass_copper.png)
<!-- slide -->
![4 · Cycles v3.0 · 3HTB — Pocket Cutaway Velvet Coral & Gold · 31,8 sn](assets/renders/blender_v3_04_3HTB_velvet_coral_gold.png)
````

| # | Kompleks | Kapak Stili | Motor (`1440×1080 · 192 spp`) | Süre | `fg_p50` | `fg_p90` | Kırpılma |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: |
| 1 | `2HYY` (ABL1 + `STI`) | **Velvet Coral & Bioluminescent Gold** | `CYCLES (OPTIX)` | **41,6 sn** | 88,3 | 178,9 | `%0,07` |
| 2 | `2HYY` (ABL1 + `STI`) | **Carved Basalt & Molten Ember** | `CYCLES (OPTIX)` | **16,7 sn** | 45,4 | 113,3 | `%0,03` |
| 3 | `4DFR` (DHFR + `MTX`) | **Cryo Sea-Glass & Copper Ember** | `CYCLES (OPTIX)` | **30,8 sn** | 148,4 | 208,9 | `%1,93` |
| 4 | `3HTB` (T4 Lizozim + `JZ4`) | **Pocket Cutaway · Velvet Coral & Gold** | `CYCLES (OPTIX)` | **31,8 sn** | 120,2 | 186,8 | `%0,17` |

Canlı olarak masaüstü kabuğunu geliştirme modunda başlatmak için:

```powershell
Set-Location apps\shell-tauri
cmd /c "npm run dev"
```
