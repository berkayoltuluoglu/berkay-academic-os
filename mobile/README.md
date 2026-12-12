# Academic OS mobil başlangıç sürümü

Bu klasör Supabase'e bağlanan, ana ekrana kurulabilir bir PWA'dır. Derleme adımı
ve uygulamayı çalıştırmak için Node/npm kurulumu gerektirmez. Statik dosyalarla
çalışır; Supabase istemcisi 2.120.0 yerel olarak paketlenmiştir.

## Mevcut akış

- E-posta/şifreyle giriş, oturum yenileme ve cihazdan çıkış.
- Bugün ve tüm işler; hızlı görev ekleme, tarih/liste seçme, tamamlama/silme.
- Elle faaliyet kaydı; süre veya saat aralığı, geçmiş gün ve günlük toplam.
- Hesaba özel IndexedDB önbelleği ve kalıcı gönderim kuyruğu.
- Aynı işlem kimliğiyle tekrar gönderim; sürüm çakışmasında açık kullanıcı seçimi.
- Arayüzün çevrimdışı açılması için service worker; kişisel API cevapları service
  worker önbelleğine alınmaz.

`supabase/migrations/20261212090000_initial_sync.sql` kurulmuş ve Authentication
hesabı oluşturulmuş olmalıdır. İstemci `aos_apply_change` RPC'sini kullanır.
`config.js` yalnızca herkese açık proje URL'sini ve publishable key'i içerir.
Secret/service_role anahtarı veya kullanıcı şifresi bu klasöre eklenmez.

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
`tests/`, `test-artifacts/`, bu kılavuz ve yerel sunucu aracı yayımlanmamalıdır.
URL kök veya alt klasör olabilir; uygulama yolları görelidir. Chrome'da siteyi
açıp menüden Ana ekrana ekle/Uygulamayı yükle seçilir. Uygulama içindeki kurulum
düğmesi tarayıcı kurulum teklifi verdiğinde hesap menüsünde görünür.

Pages paketlemesi shell sürümünü dosya içeriğinden otomatik üretir. İlk kurulumda
tüm shell dosyaları indirilir. Yeni service worker, mevcut sayfalar kapanınca etkinleşir.
Hesap verileri shell sürümü değişiminden ayrı saklanır.

## Doğrulama

```sh
node --test mobile/tests/core.test.mjs
```

Tarayıcı testi ayrı bir `playwright-core` 1.66.0 ortamı ve Chromium/Edge kullanır:

```sh
node --test mobile/tests/browser.test.mjs
```

Gerekirse `PLAYWRIGHT_MODULE` değişkenine paketin `index.mjs` file URL'sini,
`BROWSER_EXECUTABLE` değişkenine test tarayıcısının yolunu ver. Ekran görüntüleri
`mobile/test-artifacts/` altına yazılır; `SCREENSHOT_DIR` ile değiştirilebilir.
Testler gerçek Supabase JavaScript istemcisini kullanır fakat ağı test
cevaplarıyla karşılar. Gerçek kullanıcı şifresi veya bulut verisi kullanılmaz.

Yerelde 14 veri/kuyruk testi ve 9 tarayıcı senaryosu (üst testle birlikte 10)
doğrulandı. Giriş, hatalı parola, kayıt, HTML enjeksiyonunun engellenmesi,
çevrimdışı yenileme, yeniden eşitleme, çakışma ve çıkış önbelleği sınanır.
Yerel gerçek hesap girişi kullanıcı tarafından doğrulandı; gerçek Android kurulumu kullanıcı kabul adımıdır.

## Sonraki bağlantılar

Bu sürüm mevcut masaüstü JSON dosyalarını henüz Supabase'e aktarmıyor. Masaüstü
bağdaştırıcısı, yerel işlem kuyruğunu korumalı planlama yazımlarına bağlamalıdır.
Ders/ödev/sınav, odak sayacının süre kredileri ve telefon push bildirimleri bu
ilk istemcide yoktur. Supabase projesi tek başına telefon hatırlatması göndermez;
sunucu zamanlayıcısı, bildirim aboneliği ve gönderim fonksiyonu ayrıca gerekir.

Kaynaklar:
- https://supabase.com/docs/reference/javascript/auth-signinwithpassword
- https://supabase.com/docs/reference/javascript/auth-onauthstatechange
- https://web.dev/learn/pwa/installation

## GitHub Pages yayını

Telefon adresi: https://berkayoltuluoglu.github.io/berkay-academic-os/

Yayın yalnızca **Publish mobile web (Pages)** adlı `workflow_dispatch` akışı elle
başlatıldığında yapılır. Master'a normal push yapmak mobil yayını tetiklemez.
Akış mobil çekirdek ve paketleme testlerini çalıştırır, ardından
`scripts/build-mobile.mjs` ile izin verilen 14 dosya ve `.nojekyll` dosyasını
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

## Android APK ve GitHub üzerinden güncelleme kararı — 12 Aralık 2026

Kullanıcının tercih ettiği sonraki dağıtım biçimi APK'dır. Amaç uygulama içindeki
Güncellemeleri kontrol et / İndir ve güncelle düğmeleriyle yalnızca GitHub Releases
üzerinden sürüm dağıtmak; ek bir güncelleme hizmetine veya Play Store'a ihtiyaç duymamaktır.
Bu bölüm uygulama planıdır; Android projesi, APK ve güncelleyici henüz uygulanmadı.

- Mevcut mobil arayüz APK içine paketlenecek. Capacitor adaydır; güncelleme kontrolü,
  indirme ve Android kurulumuna geçiş uygulamanın kendi Android kodunda yapılacak.
- Güncelleyici yalnızca bu herkese açık deponun Android yayınlarını sorgulayacak;
  ürün içine GitHub tokenı konulmayacak. Sürüm ve yayın notları indirmeden önce gösterilecek.
- Yayındaki sürüm bilgisi ile kurulu versionCode karşılaştırılacak. İndirilen APK'nın
  SHA-256 değeri, uygulama kimliği, sürümü ve imzalama sertifikası kuruluma geçmeden doğrulanacak.
  Tüm güncellemeler aynı uygulama kimliği ve korunup yedeklenen imzalama anahtarıyla üretilecek.
- Gerekli kaynak izni kullanıcıya açıklanacak ve Android'in kurulum/onay ekranı açılacak.
  Sessiz kurulum veya yeni sürüm için uygulamayı kaldırma gereksinimi tasarlanmayacak.
- Android yayınları ayrı bir etiket/varlık sözleşmesiyle seçilecek. Mevcut Windows
  güncelleyicisi releases/latest kullandığından Android yayını deponun latest sürümü
  yapılmayacak; Android istemcisi uygun yayınları listeleyip kendi kanalını seçecek.
  Kanal ayrımı her iki güncelleyici açısından doğrulanmadan APK yayını yapılmayacak.
- Supabase hesap ve veri eşitleme için kalacak; APK güncelleme dağıtımına katılmayacak.
  Masaüstü veri bağlantısı ve telefon hatırlatmaları ayrıca uygulanacak.

Bu kararı kaydetmek veya kaynakları push etmek Release/tag oluşturmaz ve yeni bir
masaüstü ya da mobil paket yayımlamaz.

Kaynaklar:
- https://docs.github.com/en/rest/releases/assets
- https://developer.android.com/reference/android/content/pm/PackageManager#canRequestPackageInstalls()
- https://developer.android.com/studio/publish/app-signing
- https://developer.android.com/studio/publish/versioning
