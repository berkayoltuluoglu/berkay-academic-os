# Android APK ve GitHub üzerinden güncelleme kararı — 12 Aralık 2026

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
