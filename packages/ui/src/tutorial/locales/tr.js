// SPDX-License-Identifier: Apache-2.0
// Turkish string dictionary for KITE Studio Guided Virtual-Cursor Tutorials.

export const TR_STRINGS = Object.freeze({
  ui: {
    brand: 'Etkileşimli Rehber',
    stepOf: 'Adım {cur} / {total}',
    next: 'İleri →',
    finish: 'Bitir ve Keşfet ✓',
    back: '‹ Geri',
    replay: '↻ Tekrarla',
    takeControl: 'Kontrolü Al',
    resume: 'Rehbere Dön',
    exit: 'Çık',
    watchCursor: 'İmleçle İzle',
    tryYourself: 'Kendin Dene',
    running: 'Canlı hesaplama çalışıyor…',
    waitingTarget: 'Kontrol bulunuyor…',
    pausedByUserTitle: 'Kontrol sizde',
    pausedByUserBody: '3B sahneyi özgürce döndürüp inceleyebilirsiniz. Rehber imlecinin devam etmesi için Rehbere Dön düğmesine tıklayın.',
    pauseConfirmTitle: 'Rehberi duraklat veya çık?',
    pauseConfirmBody: 'Kaldığınız adımdan devam edebilir ya da temiz biçimde başlangıç ekranına dönebilirsiniz.',
    confirmExit: 'Başlangıç Ekranına Dön',
    cancelAction: 'Hesaplamayı İptal Et',
    targetMissingTitle: 'Kontrol geçici olarak gizli',
    targetMissingBody: 'Bu kontrol mevcut pencere boyutunda veya ortamda görünür değil. Tekrar deneyebilir veya sonraki adıma geçebilirsiniz.',
    retry: 'Tekrar Dene',
    skipStep: 'Adımı Geç →',
    badgeLive: 'CANLI',
    badgeReference: 'REFERANS',
    badgeIllustrative: 'ÖRNEK VERİ',
    scopeOutOfScope: 'Rehber hız profili · Astex85 kıyaslama kapsamı dışında (exh < 8)',
    scopeInScope: 'Astex85 kıyaslama protokolüyle uyumlu',
    optionalChallengeTag: 'İsteğe Bağlı Deneme',
    startNextTour: '{code} Başlat: {title} →',
    preflightTitle: 'Açık çalışma alanı tespit edildi',
    preflightBody: 'Rehber turu başlatıldığında hazır eğitim dosyalarının kendi çalışmanızla karışmaması için mevcut çalışma alanı temizlenir.',
    preflightReasonsLabel: 'Temizlenecek mevcut öğeler:',
    preflightSaveFirst: 'Önce .kiteproj Kaydet',
    preflightDiscardStart: 'Temizle ve Rehberi Başlat',
    preflightCancel: 'İptal',
    preflightBusyTitle: 'Devam eden işlem var',
    preflightBusyBody: 'Rehber başlatmadan önce devam eden hesaplamanın veya dışa aktarımın bitmesini bekleyin.',
  },
  t0: {
    title: 'İlk Moleküler Kompleksiniz',
    subtitle: 'T4 Lizozim + JZ4 (3HTB) üzerinde 90 saniyelik hızlı tur',
    steps: {
      load: {
        title: 'Gerçek kristal yapıyı yükle (3HTB)',
        body: 'Gömülü küçük bir bağlanma cebinde JZ4 ligandı taşıyan T4 Lizozim (PDB 3HTB) ile başlıyoruz. Yapı tamamen yerel Rust çekirdeğinde işlenir — hiçbir veri cihazınızdan çıkmaz.',
        status: '3HTB canlı çalışma alanına yüklendi',
      },
      analyzeTab: {
        title: 'Kompleksi Analyze & 3D sekmesinde incele',
        body: 'KITE Studio yapısal iş akışlarını 5 sekmede toplar: Docking, Analyze & 3D, Studio Render, MD Analysis ve Affinity. Önce 2. sekmeye geçelim.',
        status: '2. sekme (Analyze & 3D) etkin',
      },
      focusPocket: {
        title: 'Bağlanma cebine tek tıkla odaklan',
        body: '1.300+ protein atomu arasında elle aramak yerine Focus Ligand kamerayı doğrudan JZ4 ve çevresindeki aktif cebe odaklar.',
        status: '3B kamera JZ4 cebine odaklandı — sahneyi fareyle serbestçe döndürebilirsiniz',
      },
      contacts: {
        title: 'Deterministik cep etkileşimlerini hesapla',
        body: 'Rust motoru 3B koordinatlardan H-bağları, hidrofobik temaslar, π-istifleme ve tuz köprülerini doğrudan hesaplar (130 komplekste PLIP ile doğrulanmıştır).',
        status: 'Bağlanma cebi etkileşimleri canlı hesaplandı',
      },
      diagram2d: {
        title: 'Eşzamanlı 2B etkileşim haritasını gör',
        body: 'Her 3B temas anında yayın kalitesinde 2B SVG cep diyagramına yansır. 2B diyagramda bir kalıntıya tıklamak 3B görünümde de vurgular.',
        status: '2B cep diyagramı 3B sahneyle senkronlandı',
      },
      surface: {
        title: 'Çözücüye erişilebilir yüzeyi incele (SES & SASA)',
        body: 'Saf-Rust EDT algoritması Connolly moleküler yüzeyini oluşturur ve Shrake-Rupley SASA değerlerini hesaplar (FreeSASA ile %0,11 medyan uyum).',
        status: 'SES yüzey görünümü etkinleştirildi',
      },
      studio: {
        title: 'Studio Render sekmesine geç — tek birleşik sahne',
        body: '3. sekme aynı kamera, renkler ve ligand pozunu devralarak WebGPU Path Tracing + Intel OIDN (veya WebGL2) ile yayın figürü üretir.',
        status: 'Tur tamamlandı! 3B sahneyi özgürce inceleyin, Bitir deyin veya T1 Canlı Docking turuna geçin.',
        challenge: 'Üst çubuktaki Export ▾ menüsünü inceleyin veya bu cepte canlı AutoDock Vina çalıştırmak için T1 turunu başlatın.',
      },
    },
  },
  t1: {
    title: 'Canlı Vina Redocking & Pose Trust',
    subtitle: '3HTB + JZ4 üzerinde gerçek yerel AutoDock Vina çalıştır ve 7 fiziksel kontrolü doğrula',
    steps: {
      load: {
        title: '3HTB yapısını 1. Sekme (Docking) içinde aç',
        body: 'Redocking, bilinen kristal ligandı (JZ4) çıkarıp AutoDock Vina\'dan bağlanma pozunu sıfırdan bulmasını ister — bir docking kurulumunu doğrulamanın altın standardıdır.',
        status: '3HTB 1. sekmede (Docking) hazır',
      },
      prep: {
        title: 'Önce reseptör ve ligand kimyasını denetle',
        body: 'Docking öncesi KITE Studio birleşik saf-Rust hazırlığı (prep-v2-chemgraph) çalıştırır: sular, metaller, pH 7,4 protonasyonu ve Gasteiger-Marsili PEOE kısmi yükleri (Meeko 0.9.0 ile %100 AD4 eşleniği).',
        status: 'Reseptör ve ligand kimya hazırlığı denetlendi',
      },
      autoBox: {
        title: 'Crystal Auto-Box ile arama kutusunu kur',
        body: 'Auto-Box kristal ligandın etrafına 4,0 Å güvenlik payı koyarak aramayı proteinin dış yüzeyi yerine gerçek bağlanma cebine odaklar.',
        status: 'JZ4 etrafında 3B GridBox oluşturuldu',
      },
      tutorialProfile: {
        title: 'Hızlı Rehber Profili ayarla (ve kapsam dürüstlüğünü gör)',
        body: 'Hem Masaüstü hem Tarayıcı WASM\'da saniyeler içinde bitmesi için AutoDock Vina, exhaustiveness = 4 ve sabit seed = 42 seçiyoruz. Kıyaslama rozeti exh < 8 ayarının Astex85 protokolü dışında olduğunu dürüstçe gösterir.',
        status: 'Vina Rehber Profili ayarlandı (exh=4, seed=42)',
      },
      runDocking: {
        title: 'Gerçek yerel AutoDock Vina docking çalıştır',
        body: 'İmleç şimdi Run Docking düğmesine tıklar. Masaüstünde gömülü AutoDock Vina v1.2.7, Web App\'te saf-Rust WASM Vina yerel olarak çalışır — istediğiniz an Esc ile güvenle iptal edebilirsiniz.',
        status: 'Canlı Vina docking yerel olarak tamamlandı',
      },
      poseTable: {
        title: 'Sıralı poz tablosunu ve Ligand Verimliliğini incele',
        body: 'Vina bağlanma afinitesine (kcal/mol) göre sıralı birden çok poz döndürür. JZ4 gibi kompakt fragmanlar düşük atom sayısına rağmen yüksek Ligand Verimliliği (LE = −ΔG / N_heavy) gösterir.',
        status: 'Sıralı poz tablosu dolduruldu',
      },
      crystalOverlay: {
        title: 'Kristal referans pozunu üst üste bindir ve RMSD\'yi gör',
        body: 'İyi bir bağlanma skoru tek başına doğru geometriyi kanıtlamaz. Crystal Overlay, Top-1 pozunu deneysel X-ışını yapısıyla üst üste koyarak RMSD değerini (başarı eşiği ≤ 2,0 Å) gösterir.',
        status: 'Kristal referans overlay Top-1 poz ile birlikte görünür',
      },
      poseTrust: {
        title: '7 fiziksel Pose Trust kontrolünü denetle',
        body: 'KITE Studio bağ uzunlukları, açılar, aromatik halka düzlemselliği, iç çakışma, protein çakışması, kofaktör/metal çakışması ve kiraliteyi kontrol ederek yalnızca skora bakıldığında kaçacak fiziksel hataları yakalar.',
        status: '7/7 Pose Trust fiziksel doğruluk kontrolü incelendi',
      },
      inspectContacts: {
        title: 'Docking pozunu Analyze & 3D içinde incele',
        body: 'Tek tıkla Top-1 pozunu 2. sekmeye taşıyarak cep içindeki H-bağlarını ve hidrofobik paketlenmeyi 3B + 2B olarak doğruluyoruz.',
        status: 'Top-1 poz etkileşimleri ve 2B harita senkronlandı',
      },
      challenge: {
        title: 'Redocking ve Pose Trust turu tamamlandı!',
        body: 'Hiç dosya aramadan reseptör denetiminden canlı Vina docking, RMSD ve 7-kontrol Pose Trust doğrulamasına kadar uçtan uca gerçek bir iş akışını tamamladınız.',
        status: 'Tüm adımlar canlı doğrulandı',
        challenge: '1. sekmede Poz #2\'ye tıklayıp RMSD ve temas farkını karşılaştırabilir veya İmleçle İzle ile 1. sekmeye dönebilirsiniz.',
      },
    },
  },
  t2: {
    title: 'Hesaplamadan Önce Kimya (pH 7,4)',
    subtitle: '4DFR + Metotreksat üzerinde protonasyon ve kısmi yükler neden 6,94 Å hatayı 1,27 Å doğruluğa çevirir?',
    steps: {
      load: {
        title: 'DHFR + Metotreksat yapısını yükle (4DFR)',
        body: 'Metotreksat (MTX) bağlı Dihidrofolat redüktaz klasik bir protonasyon testidir: MTX üzerindeki iki karboksilik asit fizyolojik pH 7,4\'te deprotone (Net −2) hâldedir.',
        status: '4DFR 1. sekmeye (Docking) yüklendi',
      },
      prepOverview: {
        title: 'Reseptör atomlarını, suları ve altloc\'ları denetle',
        body: 'Arama kutusu kurulmadan önce Rust motoru protein ağır atomlarını, kristal sularını, kofaktörleri, alternatif konformasyonları ve H-bağı çevirmelerini otomatik denetler.',
        status: '4DFR reseptör hazırlığı Rust ile denetlendi',
      },
      chemicalAudit: {
        title: 'pH 7,4 kimyasal-graf denetimini incele',
        body: 'Birleşik prep-v2-chemgraph iki MTX karboksilatını da tanıyarak pH 7,4\'te Net −2 (q = −2,00e) atar ve Gasteiger–Marsili PEOE kısmi yüklerini hesaplar (Meeko 0.9.0 ile %100 AD4 eşleniği).',
        status: 'MTX kimya denetimi pH 7,4\'te Net −2 gösteriyor',
      },
      atomInspector: {
        title: 'Atom bazlı Chemical Prep Inspector\'ı aç',
        body: '33 atomluk tabloyu açarak her ligand atomunun AutoDock 4 tipini (OA, HD, A, NA), formal yükünü ve kısmi yükünü görebilir, gerekirse tekil atomlara müdahale edebilirsiniz.',
        status: 'Chemical Prep Inspector açıldı (33 MTX ağır atomu)',
      },
      prepOptions: {
        title: 'Prep Options panelini gör (Sular, Metaller, pH, Flex)',
        body: 'Su koruma, metal koordinasyonu, fizyolojik pH protonasyonu ve esnek yan zincir seçimi şeffafça Prep Options altında yer alır ve RunManifest\'e kaydedilir.',
        status: 'Prep Options paneli açıldı',
      },
      phCrystal: {
        title: 'Crystal As-Is (iyonlaşmamış) durumla canlı karşılaştır',
        body: 'Protonasyonu Crystal As-Is yaptığımızda ne olduğunu izleyin: Rust hazırlığı kural tabanlı karboksilat deprotonasyonu olmadan yeniden çalıştırır ve elektrostatik durum değişir.',
        status: 'Crystal As-Is protonasyonuna canlı geçildi',
      },
      phRestore: {
        title: 'pH 7,4\'e dön — belgelenmiş 6,94 Å → 1,27 Å hazırlık ablasyonu',
        body: 'Tekrar pH 7,4 (Rule-Based) seçiyoruz. Doğrulanmış 4DFR hazırlık hattı ablasyonunda (docs/08) nötrleştirilmiş temel hat 6,94 Å saparken fizyolojik pH 7,4 Net −2 hazırlığı 1,27 Å doğruluğa ulaşır.',
        status: 'pH 7,4 geri yüklendi (REFERANS hazırlık ablasyonu: 6,94 Å → 1,27 Å)',
      },
      autoBox: {
        title: 'Crystal Auto-Box ile folat cebini çerçevele',
        body: 'Crystal Auto-Box, MTX etrafına 4,0 Å güvenlik payı koyarak aramayı katalitik cebe ve pozitif yüklü arjinin çapalarına odaklar.',
        status: 'MTX etrafında 3B GridBox oluşturuldu',
      },
      contacts: {
        title: 'Tuz köprülerini ve H-bağlarını Analyze & 3D\'de doğrula',
        body: '2. sekmeye geçtiğimizde iyonlaşmanın fiziksel karşılığı görünür: deprotone MTX karboksilatları bazik cep kalıntılarıyla güçlü elektrostatik temaslar kurar.',
        status: '4DFR cep temasları ve 2B diyagram senkronlandı',
      },
      complete: {
        title: 'Kimya denetimi tamamlandı!',
        body: 'Bir docking skoruna güvenmeden önce mutlaka protonasyon ve kısmi yükleri denetleyin. Sıradaki turda bağlanma cebinden yayın figürüne geçişi göreceğiz.',
        status: 'Tüm pH 7,4 denetim adımları tamamlandı',
        challenge: 'Chemical Prep Inspector\'da tekil atom yükü düzenlemeyi denemek için İmleçle İzle ile 1. sekmeye dönün veya T3 turunu başlatın.',
      },
    },
  },
  t3: {
    title: 'Bağlanma Cebinden Yayın Figürüne',
    subtitle: 'ABL1 Kinaz + İmatinib (2HYY): MET318 menteşesi, 2B SVG, SES yüzeyi, Studio Render ve Yöntem Metni',
    steps: {
      load: {
        title: 'ABL1 Kinaz + İmatinib yapısını yükle (2HYY)',
        body: 'DFG-out konformasyonunu stabilize eden 37 ağır atomlu Tip-II inhibitör İmatinib (STI) bağlı insan ABL1 kinazını (PDB 2HYY) yüklüyoruz.',
        status: '2HYY canlı çalışma alanına yüklendi',
      },
      analyzeTab: {
        title: '2. Sekmeyi (Analyze & 3D) aç',
        body: 'Analyze & 3D sekmesi 60+ FPS Mol* 3B inceleme, deterministik etkileşim profili, 2B cep diyagramı ve saf-Rust Connolly yüzeyini birleştirir.',
        status: '2. sekme (Analyze & 3D) etkin',
      },
      focusPocket: {
        title: 'İmatinib\'i ATP / DFG-out cebinde çerçevele',
        body: 'Focus Ligand 3B kamerayı doğrudan İmatinib, kinaz menteşesi ve bekçi kalıntılara odaklar. 3B sahneyi fareyle özgürce döndürebilirsiniz.',
        status: '3B kamera İmatinib cebine odaklandı',
      },
      contacts: {
        title: 'Deterministik kinaz etkileşimlerini hesapla (kite-ifp-v2)',
        body: 'Rust motoru 3B koordinatlardan tüm H-bağlarını, hidrofobik temasları ve π-istifleme bağlarını hesaplayarak karakteristik MET318 menteşe H-bağını ve THR315/GLU286/ASP381 ağını çıkarır.',
        status: '2HYY temasları Rust ile yerel hesaplandı',
      },
      interactionsTable: {
        title: 'Tabloda kesin mesafe ve açıları incele',
        body: 'Her satır donör-akseptör geometrisini gösterir ve tek tıkla 3B mesafe cetveli veya kalıntı etiketi sabitlemenizi sağlar.',
        status: 'Rust Etkileşim Tablosu hazır',
      },
      diagram2d: {
        title: 'Eşzamanlı 2B SVG cep diyagramını incele',
        body: '2B diyagram aynı temas verisinden otomatik çizilir; renk körlüğü dostu paletler (Okabe–Ito CVD, Nature Mineral) ve dergi tek-sütun (85 mm) çıktısı sunar.',
        status: '2B SVG cep diyagramı senkronlandı',
      },
      surface: {
        title: 'Connolly SES yüzeyi ve SASA değerlerini oluştur',
        body: 'Saf-Rust EDT algoritması pürüzsüz çözücüden arındırılmış yüzeyi ve FreeSASA ile %0,11 medyan uyumlu Shrake–Rupley SASA değerlerini hesaplar.',
        status: 'SES yüzeyi ve SASA canlı hesaplandı',
      },
      studioTab: {
        title: 'Tek birleşik sahneyi 3. Sekmeye (Studio Render) taşı',
        body: '3. sekme dosya aktarmadan aynı 3B kamerayı, renkleri ve yüzeyi devralarak WebGPU Path Tracing + Intel OIDN (veya WebGL2 yedek) ile yayın görüntüsü üretir.',
        status: '3. sekme (Studio Render) senkronlandı',
      },
      presets: {
        title: 'Nicel yayın ön ayarlarını kapak stillerinden ayır',
        body: 'Journal White (sci-journal-white) veri figürleri için net ışık ve yüksek okunabilirlik korurken; SSS/cam kapak malzemeleri yalnızca sanatsal kapak ön ayarlarında ayrı tutulur.',
        status: 'Stüdyo stil ön ayarları incelendi',
      },
      methodsModal: {
        title: 'Oturuma dayalı Yöntem Metni ve BibTeX üret',
        body: 'Export ▾ → Methods & Citations bu oturumda gerçekten kullandığınız araçlara göre metin içi atıflı Yöntem paragrafı ve tam BibTeX/RIS kaynakçası hazırlar.',
        status: 'Methods & Citations penceresi açıldı',
      },
      complete: {
        title: 'Yayın figürü iş akışı tamamlandı!',
        body: 'Kristal yapıdan 3B/2B cep analizine, Studio Render\'a ve otomatik kaynakçalı yöntem metnine tek akışta ulaştınız. 300/600 DPI PNG/TIFF için dilediğiniz an Export ▾ kullanabilirsiniz.',
        status: 'Tüm yayın figürü adımları tamamlandı',
        challenge: 'Çok panelli Publication Figure (A | B) düzenleyicisini açmak için İmleçle İzle\'ye tıklayın veya T4 Sanal Tarama turunu başlatın.',
      },
    },
  },
  t4: {
    title: 'Sanal Tarama, Hit Triyajı ve 5. Sekme Afinite',
    subtitle: 'Pose Trust elemesi, kaynak etiketli Booktabs/CSV ve canlı Rust ROC-AUC / korelasyon hesabı',
    steps: {
      load: {
        title: 'ABL1 Kinazını (2HYY) 1. Sekmede aç',
        body: 'Sanal tarama, aday ligand kütüphanelerini hazırlanan bağlanma cebine göre sıralar; ardından hem bağlanma skoru hem fiziksel geçerlilikle triyaj yapar.',
        status: '2HYY 1. sekmede (Docking) etkin',
      },
      seedShowcase: {
        title: '4 adaylı ABL1 triyaj örnek setini yükle',
        body: 'Batch Docking (1×N) moduna geçip şeffafça ÖRNEK VERİ (ILLUSTRATIVE) olarak işaretli 4 ligandlık kinaz panelini yüklüyoruz (İmatinib, Nilotinib analoğu, dikkat gerektiren aday ve çakışan tuzak).',
        status: 'ÖRNEK VERİ (ILLUSTRATIVE) 4 adaylı triyaj seti yüklendi',
      },
      inspectTable: {
        title: 'Afinite, LE ve 7-kontrol Pose Trust değerlerini karşılaştır',
        body: '4. satıra (Steric_clash_decoy4) dikkat: −8,95 kcal/mol skoru bekçi kalıntı THR315 ile ciddi sterik çakışmayı gizler (6/7 Invalid); Pose Trust bunu anında yakalar.',
        status: 'Toplu sonuçlar ve Pose Trust rozetleri incelendi',
      },
      filterKeep: {
        title: 'Deney kısa listesi için yalnızca Keep adaylarını süz',
        body: 'Keep süzgeci sterik çakışmalı tuzakları ve uyarı alan pozları eleyerek geriye yalnızca temiz 7/7 PB-Valid menteşe bağlayıcılarını bırakır.',
        status: 'Yalnızca Keep adayları süzüldü (2/4 temiz hit)',
      },
      restoreAll: {
        title: 'Şeffaf raporlama için tüm satırları geri göster',
        body: 'All görünümü her Keep, Review ve Reject kararını ve tıbbi kimya notlarını hakem ve ekip denetimine açık tutar.',
        status: 'Tüm 4 triyaj satırı görünür',
      },
      pubTable: {
        title: 'Kaynak etiketli LaTeX Booktabs ve SAR tablosunu aç',
        body: 'Pub Table & SAR hazır LaTeX Booktabs ve Word tablosu üretir. Örnek verinin gerçek tarama gibi alıntılanmaması için başlıkta [ILLUSTRATIVE TEACHING FIXTURE] ve % KITE-PROVENANCE etiketi otomatik korunur.',
        status: 'ILLUSTRATIVE kaynak açıklamalı Booktabs tablosu açıldı',
      },
      triageCsv: {
        title: 'Kaynak etiketli Triage CSV ihracını gör',
        body: 'Triage CSV kararları, notları ve Pose Trust durumunu dışa aktarır — örnek setlerde dosyanın başına otomatik # provenance_tier=ILLUSTRATIVE satırı ekler.',
        status: 'Triage CSV ve kaynak koruma kalkanı doğrulandı',
      },
      affinityTab: {
        title: '5. Sekmeye (Affinity) geç',
        body: 'Deneysel Ki/IC50/pK verisi bulunduğunda skorlama fonksiyonları mutlaka nicel korelasyon ve erken zenginleştirme metrikleriyle kıyaslanmalıdır.',
        status: '5. sekme (Affinity) etkin',
      },
      liveBenchmark: {
        title: 'Canlı saf-Rust afinite kıyaslama istatistiği çalıştır',
        body: '4 bileşikli ABL1 için ÖRNEK VERİ (ILLUSTRATIVE) öğretici pKi tablosunu yükleyip gerçek Rust evaluateAffinityBenchmark() çağırıyoruz — Spearman ρ, Kendall τ, Pearson r ve ROC-AUC yerel hesaplanır (kcal/mol Vina skorlarında ham pK RMSE bilinçli olarak hesaplanmaz).',
        status: 'Canlı Rust sıra korelasyonu (ρ, τ), Pearson r ve ROC-AUC hesaplandı',
      },
      complete: {
        title: 'Sanal tarama ve doğrulama turu tamamlandı!',
        body: 'Pose Trust elemesi, kaynak korumalı Booktabs tabloları ve 5. sekme nicel kıyaslaması sanal tarama kampanyalarınızı titiz ve şeffaf kılar.',
        status: 'Tüm triyaj ve 5. sekme kıyaslama adımları doğrulandı',
        challenge: 'Methods & Citations penceresinin ILLUSTRATIVE kaynak uyarısını otomatik eklediğini görmek için İmleçle İzle\'ye tıklayın veya T5 MD Analizi turuna geçin.',
      },
    },
  },
  t5: {
    title: 'Moleküler Dinamik Yörüngesi Keşfi',
    subtitle: 'Saf-Rust kite-md ile 60 karelik (3,0 ns) 3HTB L99A/M102Q + JZ4 yörüngesi: RMSD, RMSF, SID ve GROMOS kümeleri',
    steps: {
      openMdTab: {
        title: '4. Sekmeyi (MD Analysis) aç',
        body: 'Docking tek bir donuk fotoğraf verir. Moleküler dinamik (MD) ise protein halkaları nefes alırken ligandın nanosaniyeler boyunca gerçekten cepte kalıp kalmadığını gösterir.',
        status: '4. sekme (MD Analysis) etkin',
      },
      loadDemo: {
        title: 'Gömülü 60 karelik (3,0 ns) MD demosunu akıt',
        body: '370 KiB\'lık kompakt eğitim yörüngesini (PDB 3HTB · T4 Lizozim L99A/M102Q + JZ4 kaynaklı, şeffafça ÖRNEK VERİ etiketli kolektif-mod dinamiği) dosya yüklemeden doğrudan Rust kite-md motoruna akıtıyoruz.',
        status: '60 kare (0,0 → 2950,0 ps · 1.310 atom) Rust kite-md\'ye yüklendi',
      },
      runAnalytics: {
        title: 'Canlı saf-Rust yörünge analizini çalıştır',
        body: 'kite-md Kabsch omurga hizalaması, Omurga ve Ligand RMSD, kalıntı bazlı Cα RMSF, Rg, Shrake–Rupley SASA, H-bağı/SID doluluğu, PCA/FEL, GROMOS kümeleme ve DSSP analizlerini yerel olarak hesaplar.',
        status: '60 kare boyunca canlı Rust MD analizi tamamlandı',
      },
      inspectKpis: {
        title: 'Nicel kararlılık KPI değerlerini oku',
        body: 'Omurga RMSD, Ligand RMSD, ortalama Rg, Shrake–Rupley SASA ve en baskın H-bağı % doluluğu tek bakışta karşınızda — her sayı canlı Rust hesabından gelir.',
        status: 'MD kararlılık KPI değerleri canlı dolduruldu',
      },
      seekPeakFrame: {
        title: '3B zaman çizelgesini konformasyonel sapma anına kaydır',
        body: '32. kareye (1550,0 ps) atlamak 32 baytlık ikili akışla 3B Mol* koordinatlarını ve grafik imlecini eşzamanlı günceller.',
        status: '32 / 60. kareye senkronlandı (1550,0 ps)',
      },
      rmsfChart: {
        title: 'Kalıntı bazlı esnekliği incele (Cα RMSF)',
        body: 'RMSF grafiği gömülü cebin sert çekirdek sarmallarını hareketli yüzey ilmeklerinden ayırır — herhangi bir çubuğa tıklamak o kalıntıya 3B odaklanır.',
        status: 'Kalıntı bazlı Cα RMSF grafiği etkin',
      },
      rmsf3dHeatmap: {
        title: '3B protein şeridini RMSF esnekliğine göre boya',
        body: '3D RMSF seçeneği hareketliliği doğrudan 3B şerit üzerine işler (mavi = sert çekirdek, kırmızı = esnek kapak/ilmekler).',
        status: '3B RMSF esneklik ısı haritası Mol* üzerine uygulandı',
      },
      sidContacts: {
        title: 'Etkileşim Diyagramı (SID) ve H-bağı % doluluğunu gör',
        body: 'Kristal H-bağları dinamik sırasında geçici olarak kopabilir. SID ve H-bağı doluluk tablosu 3,0 ns boyunca her temasın yüzde kaç sürdüğünü nicelleştirir.',
        status: 'SID etkileşim oranları ve H-bağı dolulukları görüntülendi',
      },
      clustersChart: {
        title: 'Baskın konformasyon kümelerini belirle (GROMOS)',
        body: 'GROMOS RMSD kümelemesi 60 kareyi konformasyonel havzalara ayırıp temsili medoidleri çıkarır — tek tıkla 1. Sekme Ensemble Docking Matrisine aktarılabilir.',
        status: 'GROMOS konformasyon kümeleri ve medoidler hazır',
      },
      complete: {
        title: 'MD yörünge analizi turu tamamlandı!',
        body: 'Hiç dosya aramadan 60 karelik bir yörüngeyi Web App dâhil tamamen yerel Rust üzerinde akıtıp analiz ettiniz. 6 panelli A–F dergi figürü için MD Pub Figure & Booktabs kullanabilirsiniz.',
        status: 'Tüm MD yörünge rehber adımları tamamlandı',
        challenge: '6 panelli MD Yayın Figürü ve Booktabs stüdyosunu açmak için İmleçle İzle\'ye tıklayın veya T6 Tekrarlanabilir Bilim turuna geçin.',
      },
    },
  },
  t6: {
    title: 'Tekrarlanabilir Bilim (KITE Script & .kiteproj)',
    subtitle: 'Deterministik seçimler, çevrimdışı SMILES→3B konformer, otomatik atıf ve SHA-256 RunManifest',
    steps: {
      load: {
        title: 'ABL1 Kinazını (2HYY) yükle',
        body: 'KITE Studio\'daki her arayüz adımı, aylar sonra birebir tekrarlanabilmesi için betik komutları ve kriptografik proje paketleriyle eşleştirilebilir.',
        status: '2HYY temiz biçimde yüklendi',
      },
      openScript: {
        title: 'Etkileşimli KITE Script konsolunu aç',
        body: 'KITE Script hem Masaüstü hem Tarayıcı WASM\'da yerel Rust üzerinde çalışır — PyMOL benzeri seçimler, mesafe ölçümü, yüzey boyama ve çevrimdışı SMILES→3B üretimi destekler.',
        status: 'KITE Script konsolu açıldı',
      },
      runSelection: {
        title: '4,5 Å bağlanma cebini betikle tanımla ve seç',
        body: '`define pocket = byres (around 4.5 of ligand)` ve `select pocket and protein` komutlarını Rust üzerinde çalıştırıp kesin atom/kalıntı sayılarını konsolda görüyoruz.',
        status: 'Bağlanma cebi seçimi Rust üzerinde çalıştı',
      },
      runDistance: {
        title: 'MET318 menteşe H-bağını betikle ölç',
        body: '`distance chain A and resn MET and resi 318 and name N, ligand and elem N` komutu menteşe geometrisini doğrudan konsoldan doğrular.',
        status: 'MET318 menteşe mesafesi betikle ölçüldü',
      },
      runSmiles3d: {
        title: 'SMILES dizgisinden %100 çevrimdışı 3B ligand üret',
        body: '`smiles CC(=O)Oc1ccccc1C(=O)O Aspirin_Tutorial` komutu RDKit, OpenBabel veya internet olmadan saf Rust ile 3B konformer üretip ligand kütüphanesine ekler.',
        status: 'Aspirin_Tutorial 3B konformeri Rust ile çevrimdışı üretildi',
      },
      closeScript: {
        title: 'Konsolu kapat — çalışma alanı canlı kalır',
        body: 'Komut dizilerinizi `.kitescript` dosyası olarak kaydedip yeni yapılarda tekrar oynatabilir veya makale ek dosyası (SI) olarak paylaşabilirsiniz.',
        status: 'Betik konsolu kapatıldı; seçimler ve ligand korundu',
      },
      methodsAudit: {
        title: 'Otomatik Yöntem ve BibTeX kaynakçasını denetle',
        body: 'KITE Studio oturum boyunca kullanılan tüm modülleri izleyerek makale yazımında yazılım sürümü veya kaynakça atlanmasını önler.',
        status: 'Methods & Citations doğrulandı',
      },
      projectAudit: {
        title: 'SHA-256 RunManifest ve .kiteproj bütünlüğünü incele',
        body: 'Project ▾ → RunManifest içerik-adresli SHA-256 paket durumunu ve docking çalıştırıldığında her koşunun parmak izini gösterir. `.kiteproj` kaydı yapıları, ligandları, kamerayı, etiketleri ve triyajı tek SHA-256 doğrulanmış zip paketinde saklar.',
        status: 'RunManifest ve .kiteproj denetim penceresi açıldı',
      },
      complete: {
        title: 'Tekrarlanabilir bilim turu tamamlandı!',
        body: 'Artık rehberli incelemeden canlı docking\'e, betiklemeden kaynakça ve SHA-256 doğrulanmış `.kiteproj` paketlerine kadar tüm KITE Studio araç setine hâkimsiniz.',
        status: 'Tüm rehberli turlar tamamlandı!',
        challenge: 'Bu oturumu arşivlemek için Project ▾ → Save .kiteproj kullanın veya kendi komutlarınızı denemek için İmleçle İzle ile KITE Script\'i tekrar açın.',
      },
    },
  },
});
