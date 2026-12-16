# KITE Studio — Sinematik WebGPU & Blender Cycles Render Galerisi (RTX 4070)

> [!TIP]
> Aşağıdaki WebGPU görsellerinin tamamı **harici Blender kurulumu veya bulut GPU olmadan**, yalnızca **~3 MB** açık kaynak (**MIT + Apache-2.0**) WebGPU motoru (`three-gpu-pathtracer` + `oidn-webgpu` + `rt_hdr_alb_nrm.tza`) ve saf Rust `Publication` 3B EDT Connolly SES yüzeyi ile doğrudan **NVIDIA GeForce RTX 4070 Laptop GPU (8 GB)** üzerinde **1440×1080 · 96 spp + GPU Intel OIDN** ayarında **6,9 – 21,0 saniye** içinde üretildi.

## WebGPU + Intel OIDN Görsel Karşılaştırma Galerisi (`2HYY`, `4DFR`, `3HTB`)

````carousel
![1 · 2HYY (İnsan ABL1 Kinaz + İmatinib STI) — Mumsu Organik SSS + Fırçalanmış Altın Ligand · 18,3 sn](assets/renders/01_2HYY_waxy_sss_gold.png)
<!-- slide -->
![2 · 2HYY — Buzlu Kristal Cam Cep + Metal Ligand · 14,5 sn](assets/renders/02_2HYY_frosted_glass_metal.png)
<!-- slide -->
![3 · 2HYY — Sıvı Yeşim SSS + Fırçalanmış Bakır Ligand (Açık Stüdyo) · 13,8 sn](assets/renders/03_2HYY_jade_sss_copper_light.png)
<!-- slide -->
![4 · 2HYY — Porselen Yayın Stüdyosu (Açık Arka Plan, f/32) · 10,6 sn](assets/renders/04_2HYY_porcelain_publication.png)
<!-- slide -->
![5 · 4DFR (E. coli DHFR + Metotreksat MTX) — Obsidyen & Altın + Yakut Kristal Ligand · 6,9 sn](assets/renders/05_4DFR_obsidian_gold_ruby.png)
<!-- slide -->
![6 · 3HTB (T4 Lizozim L99A/M102Q + JZ4) — Anatomik Hidrofobik Cep Mumsu SSS Kesiti + Altın Ligand · 21,0 sn](assets/renders/06_3HTB_waxy_sss_gold.png)
````

---

## RTX 4070 Ölçüm Tablosu (1440×1080 · 96 spp · Intel OIDN)

| # | Kompleks | Stil Ön Ayarı | Materyal Tekniği | Üçgen | Rust SES Derleme | Path Trace + OIDN | Hız |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: |
| 1 | `2HYY` (ABL1 Kinaz + `STI`) | **Mumsu Organik SSS + Altın** | Çoklu saçılımlı hacimsel SSS (`KHR_materials_scatter`) + fırçalanmış altın ligand (`0,29 Å` Connolly SES) | 1.597.184 | 2.383 ms | **18,3 sn** | 6,0 spp/sn |
| 2 | `2HYY` (ABL1 Kinaz + `STI`) | **Buzlu Kristal Cam + Metal** | Fiziksel kırınımlı buzlu cam (`IOR`, Fresnel) + açık cep metal ligand | 1.597.184 | önbellek SES | **14,5 sn** | 8,7 spp/sn |
| 3 | `2HYY` (ABL1 Kinaz + `STI`) | **Sıvı Yeşim SSS + Bakır (Açık)** | Zümrüt-yeşim hacimsel SSS + vernik katmanı (`clearcoat`) + fırçalanmış bakır ligand (aydınlık stüdyo) | 1.597.184 | önbellek SES | **13,8 sn** | 7,2 spp/sn |
| 4 | `2HYY` (ABL1 Kinaz + `STI`) | **Porselen Yayın Stüdyosu (Açık)** | Mat akademik porselen + kırınımsız cep tülü + keskin `f/32` yayın zemini | 1.597.184 | önbellek SES | **10,6 sn** | 9,5 spp/sn |
| 5 | `4DFR` (DHFR + `MTX`) | **Obsidyen & Altın + Yakut** | Fırçalanmış obsidyen kabuk + altın cep yan zincirleri + dağılımlı yakut kristal `MTX` (`0,22 Å` Connolly SES) | 1.585.328 | 2.495 ms | **6,9 sn** | 15,0 spp/sn |
| 6 | `3HTB` (T4 Lizozim + `JZ4`) | **Anatomik Cep Mumsu SSS Kesiti** | Su geçirmez tüm-kalıntı pencere + arka-duvar mühürlü Connolly SES (`0,24 Å`) + mercan SSS + altın `JZ4` | 1.346.408 | 2.300 ms | **21,0 sn** | 5,1 spp/sn |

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
![1 · Cycles v3.0 · 2HYY — Velvet Coral & Bioluminescent Gold · 31,1 sn](assets/renders/blender_v3_01_2HYY_velvet_coral_gold.png)
<!-- slide -->
![2 · Cycles v3.0 · 2HYY — Carved Basalt & Molten Ember · 13,9 sn](assets/renders/blender_v3_02_2HYY_carved_basalt_ember.png)
<!-- slide -->
![3 · Cycles v3.0 · 4DFR — Cryo Sea-Glass & Copper Ember · 33,3 sn](assets/renders/blender_v3_03_4DFR_cryo_seaglass_copper.png)
<!-- slide -->
![4 · Cycles v3.0 · 3HTB — Pocket Cutaway Velvet Coral & Gold · 33,9 sn](assets/renders/blender_v3_04_3HTB_velvet_coral_gold.png)
````

| # | Kompleks | Kapak Stili | Motor (`1440×1080 · 192 spp`) | Süre | `fg_p50` | `fg_p90` | Kırpılma |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: |
| 1 | `2HYY` (ABL1 + `STI`) | **Velvet Coral & Bioluminescent Gold** | `CYCLES (OPTIX)` | **31,1 sn** | 69,7 | 184,4 | `%0,00` |
| 2 | `2HYY` (ABL1 + `STI`) | **Carved Basalt & Molten Ember** | `CYCLES (OPTIX)` | **13,9 sn** | 68,8 | 120,6 | `%0,00` |
| 3 | `4DFR` (DHFR + `MTX`) | **Cryo Sea-Glass & Copper Ember** | `CYCLES (OPTIX)` | **33,3 sn** | 172,6 | 215,4 | `%1,96` |
| 4 | `3HTB` (T4 Lizozim + `JZ4`) | **Pocket Cutaway · Velvet Coral & Gold** | `CYCLES (OPTIX)` | **33,9 sn** | 120,6 | 186,2 | `%0,12` |

Canlı olarak masaüstü kabuğunu geliştirme modunda başlatmak için:

```powershell
Set-Location apps\shell-tauri
cmd /c "npm run dev"
```
