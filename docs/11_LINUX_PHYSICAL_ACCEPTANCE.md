# KITE Studio — Physical Linux Desktop Acceptance Guide (`v1.0.0-rc.1` → `v1.0.0` GA Support Gate)

Bu belge, Linux masaüstü paketlerinin **`v1.0.0` GA** sürümünde tam **"Supported"** etiketiyle çıkması için fiziksel bir Linux masaüstünde (Ubuntu 22.04/24.04 veya Fedora 40+, gerçek donanım hızlandırmalı GPU + X11/Wayland ekran; ör. RTX 4070 bilgisayarda harici SSD'den Ubuntu) yürütülecek son donanım kabul protokolünü ve otomatik doğrulama betiğini ([verify_linux_desktop.sh](../scripts/verify_linux_desktop.sh)) tanımlar.

> **Koşullu Çift-Yol Kuralı (3-AI Konseyi · 2027-01-02):** Fiziksel Linux GPU donanımında bu protokol son RC (`v1.0.0-rc.1`) ikilileriyle geçilirse Linux **"Supported"** olarak yayınlanır. Fiziksel Linux donanımı erişilebilir değilse Windows/macOS `v1.0.0` GA ertelenmez; Linux paketleri GitHub Releases, README, Portal ve güncelleyici metinlerinde açıkça **"Community Preview (CI-built; physical GPU acceptance pending)"** olarak etiketlenir. *(Ön erken uyarı için `v1.0.0-beta.5` üzerinde gayriresmî duman testi yapılabilir; resmî imza son RC SHA-256 artefaktlarına bağlanır.)*

---

## 1. İndirme ve SHA-256 Bütünlük Doğrulaması

Son RC (`v1.0.0-rc.1`, erken test için `v1.0.0-beta.5`) GitHub Release sayfasından `SHA256SUMS.txt` ve paketlerden en az birini indirin:
- `KITE.Studio_<VER>_amd64.AppImage`
- `KITE.Studio_<VER>_amd64.deb`
- `KITE.Studio-<VER>-1.x86_64.rpm`

```bash
bash scripts/verify_linux_desktop.sh --artifacts-dir ~/Downloads
```

**Kabul ölçütü:** Seçilen paket `SHA256SUMS.txt` ile birebir eşleşmelidir (`OK`).

---

## 2. Kurulum ve Başlatma Kapısı

- **AppImage:** `chmod +x KITE.Studio_*.AppImage && ./KITE.Studio_*.AppImage`
- **Debian/Ubuntu:** `sudo apt install ./KITE.Studio_*_amd64.deb && kite-studio-desktop`
- **Fedora/RHEL:** `sudo dnf install ./KITE.Studio-*.x86_64.rpm && kite-studio-desktop`

**Kabul ölçütü:**
- Eksik `.so` (ör. `libwebkit2gtk-4.1`, `libgtk-3`, `libayatana-appindicator`) veya açılış çökmesi yok.
- Welcome ekranında sürüm rozeti test edilen RC/sürüm etiketiyle (ör. `1.0.0-rc.1`) eşleşir; 8 rehber tur (`T0`–`T7`, **`T7: MD Movie`** dahil) ve 5 sınıf laboratuvarı listelenir.
- Çevre bilgisini kaydedin: dağıtım/çekirdek, X11 vs Wayland, GPU sürücüsü (`glxinfo -B` / `vulkaninfo --summary`), WebKitGTK sürümü.

---

## 3. WebKitGTK Mol\* 3B Performans Kapısı (`AGENTS.md` Mimari Kuralı)

1. `2HYY` (veya `3HTB`) kompleksini açın (`Tab 1: Docking` veya `Tab 2: Analyze & 3D`).
2. Kamerayı 10 saniye boyunca sürekli döndürün/yakınlaştırın ve sağ üst Mol\* FPS göstergesini gözleyin.

**Kabul ölçütü:**
- **GEÇTİ (Tauri v2 ile devam):** Mol\* etkileşimli WebGL2 kare hızı **≥ 30 FPS** ve siyah ekran / titreme yok.
- **KOŞULLU (Kaçış kapısı tetiklenir):** Gerçek donanım hızlandırmalı GPU üzerinde WebKitGTK Mol\* **< 30 FPS** kalır veya WebGL2 bağlamı kararsızsa, `AGENTS.md` kuralı gereği yalnızca Linux için ince `shell-electron` kabuğu planlanır (Windows/macOS Tauri v2 korunur).

---

## 4. Bilimsel Motor, MD ve Studio Render Kabul Kontrolleri

### 4A. Etkileşimli Rehber Turlar (`T5: MD Trajectory` & `T7: MD Movie`)
1. Welcome ekranından **`T5`** (`MD Trajectory`) ve **`T7`** (`MD Movie`) turlarını başlatın ve yalnızca **`Next →`** tuşuyla tamamlayın.
2. **Kabul ölçütü:** `3HTB L99A/M102Q` MD örneği (`60` kare) native `kite-md` ile analiz edilir (`GLN A:102 ↔ JZ4 %100`), `T7` senaryo panosu + yakılmış provönans filigranlı klip çıktısı (WebCodecs H.264 yoksa dürüstçe etiketlenmiş PNG-ZIP yedeğiyle) hatasız tamamlanır.

### 4B. Studio Render (`Tab 3`)
1. `2HYY` üzerinde `Tab 3: Studio Render` sekmesine geçin.
2. **Kabul ölçütü:**
   - WebGPU mevcutsa `studio_webgpu` (`publication-clean`) + Intel OIDN çıktısı boş/siyah olmadan üretilir.
   - Linux WebKitGTK üzerinde WebGPU kapalıysa otomatik **WebGL2 PBR** yedek yoluna düşer, bunu durum rozetinde şeffafça gösterir ve PNG dışa aktarım geçerli görüntü verir.

### 4C. AI Bridge + CLI Otomatik Duman Testi
Uygulama üst çubuğundan **`AI Bridge: ON`** konumuna getirin, ardından çalıştırın:

```bash
bash scripts/verify_linux_desktop.sh --live-bridge
```

Betik otomatik olarak şunları doğrular (`PYTHONOPTIMIZE=1` altında dahi atlanmayan koşulsuz denetimlerle):
1. `kite_status` → `ui_connected: true`, `vina: true`.
2. `3HTB` AutoDock Vina `v1.2.7` redocking (`status: "completed"`, `is_redocking: true`, `engine_mode` Vina; gerekirse `kite_job` ile yoklanır) → top-1 poz kristal RMSD'si sonlu **`[0.0, 1.5) Å`** (tipik ~`0.45 Å`).
3. `kite_render` geçersiz anahtar (`{"engine":"workbench_capture"}`) → fail-closed red ve `"engine"` alanını işaret eden yapısal doğrulama hatası.
4. `workbench_capture` PNG çıktısı → geçerli PNG başlığı (`≥ 10 KiB` / `10.240` bayt).
5. `.kiteproj` kayıt + `kite_project_inspect` SHA-256 doğrulaması (`manifest_sha256_ok: true`, `verified: true`, `tampered_blobs: []`).

---

## 5. Gizlilik ve Hata Bildirimi Kontrolü

1. Üst çubuktan **Report Issue / Send Privately** penceresini açın ve önizleme JSON'unu inceleyin.
2. **Kabul ölçütü:** `app_version`, `os: "Linux"` görünür; yerel dosya yolu, kullanıcı adı veya ham kimyasal yapı (SMILES/PDB) sızıntısı yoktur.

---

## 6. GA Onay Kayıt Şablonu

Test tamamlandığında çıktıyı `docs/08_SCIENTIFIC_VALIDATION_REPORT.md` ekine veya release notlarına işleyin:

```text
Linux Acceptance Sign-Off (v1.0.0-rc.1):
- Distro / Kernel / Session: <e.g., Ubuntu 24.04.1 / 6.8 / Wayland>
- GPU / Driver / WebKitGTK:  <e.g., RTX 4070 / 550.x / webkit2gtk-4.1 2.46>
- Package Tested:            <AppImage | deb | rpm> (SHA-256 OK)
- Mol* 3D FPS (2HYY):        <XX FPS> (Gate >= 30 FPS: PASS/FAIL)
- Vina v1.2.7 3HTB RMSD:     <0.XX Å>
- T5 MD & T7 MD Movie:       PASS/FAIL (MP4 H.264 / PNG-ZIP fallback)
- Studio Render Backend:     <WebGPU+OIDN | WebGL2 PBR fallback> (PNG OK)
- verify_linux_desktop.sh:   PASS/FAIL
```
