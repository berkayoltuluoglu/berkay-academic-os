# Academic OS mobil başlangıç sürümü

Bu klasör Supabase'e bağlanan, ana ekrana kurulabilir bir PWA'dır. Derleme adımı
ve uygulamayı çalıştırmak için Node/npm kurulumu gerektirmez. Statik dosyalarla
çalışır; Supabase istemcisi 2.120.0 yerel olarak paketlenmiştir.

## Finans ve Android

[1.0.0 sürüm adayı](../gecmis/android-0.6.0-1.0.0.md) önceki sürümleri kapsar.
Önce [finans ayrıntıları geçişini](supabase.md#finans-ayrıntıları) kontrol et.

- Finans → Ekstre yükle ile kartı ve harcama işaretini seç. CSV veya TSV dosyasında Tarih, Açıklama ve Tutar başlıklarını kullan. Borç ve Alacak ayrıysa yalnızca Borç alınır. En fazla 5 MB ve 1000 hareket desteklenir. PDF ve XLSX doğrudan okunmaz.
- Dosya cihazda açılır. Önizlemede daha önce aktarılan satırlar kilitlenir. Olası tekrarlar seçilmeden gelir. Seçili toplamı kontrol edip aktarımı onayla. Hareketler kartın dönem borcunu değiştirmez.
- Harcamayı düzenleyerek kategori seç. Aylık grafikleri ve işyeri toplamlarını kart filtresiyle incele.
- Worldcard ve Bankkart Combo için dönem borcuyla birlikte son ödeme tarihini girebilirsin. Borç sıfırlanınca uyarı kalkar.
- APK’da Profil → Hatırlatmalar bölümünde günlük, görev ve kart uyarılarını ayrı ayrı aç. Saat ve sessiz aralığı seçip kaydet. Saatsiz görevler seçilen saati kullanır. Uyarılar Türkiye saatine göre cihazda planlanır ve gecikebilir. Başka cihazdaki değişiklikler eşitlemeden sonra etkili olur. PWA bildirim göndermez.


0.5.0 ile Finans ekranında ayı seçip Worldcard veya Bankkart Combo satırına dokunarak
dönem borcunu gir, düzenle veya sil. Dönem bir takvim ayıdır. 0 TL girilebilir.
Girilmemiş borç toplamda sayılmaz. Dönemsiz Ziraat borcu, kaydı bulunmayan bir ayda
Bankkart Combo formundan kopyalanabilir. Ziraat bakiyesi artık gösterilmez.

Yapı Kredi harcamaları TLcard altında sayılır. Diğer kayıtlar ayrı listelenir.
Kart borçları ve TLcard harcamaları birbirine eklenmez. Masaüstünde Finans → Mobil finans
aynı dönemin kayıtlarını gösterir. [Kart geçişini](supabase.md) bir kez uygula.


0.4.0 APK’sında Finans → Yapı Kredi → SMS takibini aç ile yeni SMS izni istenir.
İzin verilirse tanınan TLCard işlemleri cihazda onay bekler. Onaylanan harcamalar
normal finans kuyruğuna girer. Ret işlemi bekleyen satırı kaldırır. Çıkış takibi kapatır.
İzin alınamıyorsa SMS yapıştır kullanılabilir. Geçmiş SMS’ler okunmaz.


0.3.0 kaynak sürümünde Bugün, Tüm işler, Günlük, Finans ve Profil aynı arayüzdedir.
APK güncellemelerini Profil → Sürüm üzerinden kontrol et. Eski telefondaki kayıtları
doğru hesapla giriş yaptıktan sonra Finans → Eski APK kayıtlarını aktar ile al.
Yalnızca onaylanan harcamalar, bakiye ve borç aktarılır. Mevcut Ziraat kaydı korunur.
Yeni telefonda ve tarayıcıda aynı hesap kullanılmalıdır. İlk giriş internet gerektirir.

[Finans tablosu](supabase.md) kurulmadan mobil finans işlemleri yerel kuyrukta kalır.
Eşitleme tamamlanana kadar oturumu kapatma veya uygulama verilerini temizleme.
Masaüstü kaynak sürümünde Araçlar → Senkronizasyon → Mobil ile eşitle, ardından
Finans → Mobil finans sekmesinden ayı seç. Masaüstü borç defterine hareket eklenmez.

## Mevcut akış

- E-posta/şifreyle giriş, oturum yenileme ve cihazdan çıkış.
- Alt menüdeki Profil sekmesi ve sağ üstteki avatar aynı ekranı açar. Burada
  hesap bilgileri, tamamlanan görev sayısı, tüm günlük kayıtlarının toplam süresi,
  eşitleme durumu ve çıkış bulunur.
- Bugün ve tüm işler; hızlı görev ekleme, tarih/liste seçme, tamamlama/silme.
- Bugün sayacı tarihsiz, gecikmiş ve bugüne ait açık görevleri gösterir. İleri
  tarihli görevler Tüm işler sekmesindedir. Görev satırındaki saat düğmesi
  o görev için süre girebileceğin Günlük ekranını açar.
- Elle faaliyet kaydı; süre veya saat aralığı, geçmiş gün ve günlük toplam.
- Hesaba özel IndexedDB önbelleği ve kalıcı gönderim kuyruğu.
- Aynı işlem kimliğiyle tekrar gönderim; sürüm çakışmasında açık kullanıcı seçimi.
- Arayüzün çevrimdışı açılması için service worker; kişisel API cevapları service
  worker önbelleğine alınmaz.

`supabase/migrations/20261212090000_initial_sync.sql` kurulmuş ve Authentication
hesabı oluşturulmuş olmalıdır. İstemci `aos_apply_change` RPC'sini kullanır.
`config.js` yalnızca herkese açık proje URL'sini ve publishable key'i içerir.
Secret/service_role anahtarı veya kullanıcı şifresi bu klasöre eklenmez.

## Masaüstüyle eşitleme

Kaynak koddan oluşturulan masaüstü sürümünde **Araçlar → Senkronizasyon → Mobil**
sekmesi bulunur. Bu özellik yayımlanmış 1.6.1 paketinde yoktur.

1. Telefonda kullanılan Academic OS hesabıyla giriş yapılır.
2. Hesap adresi ve bilgisayardaki görev, liste ve elle girilmiş faaliyet sayıları
   görülür. **Eşitlemeyi başlat** ile iki yöndeki aktarım başlar. Görev notları,
   alt görevler, tarih, saat, durum, öncelik, süre alanları ve liste ilişkisi dahildir.
3. Masaüstü oturumu açıkken 30 saniyede bir kontrol yapılır. **Şimdi eşitle**
   hemen kontrol eder. PWA açılışta, ön plana geldiğinde ve açıkken düzenli yenilenir.
4. Çakışmalarda iki sürüm gösterilir. Seçimden sonra kayıt yeniden değişmişse
   güncel sürümler tekrar karşılaştırılır. Ayrı kimlikli iki liste aynı adı taşıyorsa
   masaüstü listesine farklı bir ad verildikten sonra eşitleme yeniden başlatılabilir.

Şifre ve oturum anahtarları diske kaydedilmez. Masaüstü tamamen kapatıldığında
yeniden giriş gerekir. Çıkış yerel kayıtları ve profilin hesap bağlantısını korur.
Aynı profil başka bir hesapla eşitlenemez. Çevrimdışı düzenlemeler yerel dosyalarda
kalır. Son başarılı sürümle farklar bağlantı döndüğünde gönderilir. Yanıtı alınamayan
işlemler aynı kimlikle tekrarlanır. Sürüm, hesap kimliği, çakışmalar ve gönderim
kuyruğu profilin `data/sync/mobile.json` dosyasındadır.

Telefon ve masaüstü aynı Supabase projesini ve mevcut `aos_apply_change` işlevini
kullanır. Görevler için yeni SQL kurulumu gerekmez. Ders bağlantıları, odak günlüğü, belgeler ve masaüstü borç defteri bu aktarımın dışındadır.

## Bilgisayarda deneme

Depo kökünde Windows:

```powershell
python -m http.server 4173 --bind 127.0.0.1 --directory mobile
```

Linux:

```sh
python3 -m http.server 4173 --bind 127.0.0.1 --directory mobile
```

Tarayıcıda `http://127.0.0.1:4173` aç. Python yerine Node varsa:

```sh
node mobile/dev-server.mjs
```

İlk giriş internet gerektirir. Şifre yalnızca giriş isteği için kullanılır;
cihazda saklanmaz. Oturum belirteçlerini standart Supabase istemcisi yönetir.
Çıkışta bu hesabın önbelleği silinir; bekleyen değişiklik varsa önce kullanıcıya
sorulur. Uygulamayı tarayıcı verileriyle birlikte silmek, henüz gönderilmemiş
kayıtları da siler.

## Telefona kurma ve yayınlama

Telefonun erişmesi ve PWA kurulumu için HTTPS barındırma gerekir. Bilgisayardaki
`localhost` telefonun `localhost` adresi değildir. Statik yayında klasörün yalnızca
çalışma dosyaları gerekir: HTML, CSS, JS/MJS, manifest, `assets/` ve `vendor/`.
`tests/`, `test-artifacts/`, geliştirme kılavuzları ve yerel sunucu aracı yayımlanmamalıdır.
URL kök veya alt klasör olabilir; uygulama yolları görelidir. Chrome'da siteyi
açıp menüden Ana ekrana ekle/Uygulamayı yükle seçilir. Uygulama içindeki kurulum
düğmesi tarayıcı kurulum teklifi verdiğinde Profil sekmesinde görünür.

Pages paketlemesi shell sürümünü dosya içeriğinden otomatik üretir. İlk kurulumda
tüm shell dosyaları indirilir. Yeni service worker, mevcut sayfalar kapanınca etkinleşir.
Hesap verileri shell sürümü değişiminden ayrı saklanır.

## Doğrulama

```sh
node --test mobile/tests/core.test.mjs
```

Tarayıcı testi ayrı bir `playwright-core` ortamı ve Chromium/Edge kullanır.
15 Aralık 2026 tarihli yerel kontrolde Playwright Core 1.55.0 ve Chromium 140 kullanıldı.

```sh
node --test mobile/tests/browser.test.mjs
```

Gerekirse `PLAYWRIGHT_MODULE` değişkenine paketin `index.mjs` file URL'sini,
`BROWSER_EXECUTABLE` değişkenine test tarayıcısının yolunu ver. Ekran görüntüleri
`mobile/test-artifacts/` altına yazılır; `SCREENSHOT_DIR` ile değiştirilebilir.
Testler gerçek Supabase JavaScript istemcisini kullanır fakat ağı test
cevaplarıyla karşılar. Gerçek kullanıcı şifresi veya bulut verisi kullanılmaz.

Yerelde 14 veri/kuyruk testi ve 12 tarayıcı senaryosu (üst testle birlikte 13)
doğrulandı. Giriş, hatalı parola, kayıt, HTML enjeksiyonunun engellenmesi,
çevrimdışı yenileme, yeniden eşitleme, çakışma ve çıkış önbelleği sınanır.
Yerel gerçek hesap girişi kullanıcı tarafından doğrulandı; gerçek Android kurulumu kullanıcı kabul adımıdır.

## Kapsam sınırı

Ders/ödev/sınav kapsamı, odak günlüğü ve
telefon bildirimleri henüz uygulanmadı. Açık işler [iş takibinde](../gelecek/is-takibi.md),
APK ve kendi güncelleyicimiz [Android planında](../gelecek/android-apk.md) tutulur.

## GitHub Pages yayını

Telefon adresi: https://berkayoltuluoglu.github.io/berkay-academic-os/

Yayın yalnızca **Publish mobile web (Pages)** adlı `workflow_dispatch` akışı elle
başlatıldığında yapılır. Master'a normal push yapmak mobil yayını tetiklemez.
Akış mobil çekirdek ve paketleme testlerini çalıştırır, ardından
`scripts/build-mobile.mjs` ile izin verilen 17 dosya ve `.nojekyll` dosyasını
hazırlar. Testler, yerel sunucu aracı, geliştirme kılavuzları, Supabase SQL'i ve
masaüstü uygulaması Pages'e gönderilmez.

Yayın paketindeki service worker önbellek sürümü dosya içeriklerinden otomatik
üretilir. Pages yayınında elle shell sürümü artırmak gerekmez. Kaynak klasörden
elle yayın yapmak yerine `node scripts/build-mobile.mjs` sonrasında
`build/mobile-site/` klasörünü kullan.

Bu akış GitHub Release, sürüm etiketi veya Windows kurulum paketi oluşturmaz.

```sh
gh workflow run mobile-pages.yml --repo berkayoltuluoglu/berkay-academic-os --ref master
```
