# Android APK ve GitHub üzerinden güncelleme kararı — 12 Aralık 2026

16 Aralık 2026. [0.2.0 yerel denemesi](../gecmis/android-0.2.0.md) ile sürüm kontrolü eklendi.
0.1.1 üzerine ilk yükleme elle yapılır. 0.3.0 ile sonraki güncelleme için Profil → Sürüm → Güncellemeleri kontrol et kullanılır.

## Android yayın sözleşmesi

- GitHub Releases üzerinde yalnızca yayımlanmış ön sürümler taranır. Etiket android- ve ardından sayısal versionCode içerir. Windows için latest korunur.
- Örneğin bir sonraki sürüm için versionCode 4, versionName 0.3.0-preview, etiket android-4 ve tek APK dosyası AcademicOS-0.3.0-preview.apk olabilir. Bu bir örnektir. Sürüm notları yayın açıklamasında gösterilir.
- Aynı uygulama kimliği ve aynı imza gereklidir. Yerel deneme anahtarını içeren android/build/preview.jks dosyasını koru. Git’e veya yayın varlıklarına ekleme.
- İstemci GitHub API digest alanındaki SHA-256 değerini, paket kimliğini, sürüm adını, kodunu ve sertifikayı doğrular. Kurulum Android onayı gerektirir. Supabase bu akışın dışındadır.
- Cihazda kaynak izni reddini, kurulum iptalini, başarılı güncellemeyi ve yerel kayıtların korunmasını doğrula. Yayın için ayrı kullanıcı talimatı gerekir.

## Banka SMS’lerinden yerel harcama takibi

**AOS-021 · 16 Aralık 2026** Kullanıcı Ziraat Bankası’nı yalnızca hesap ve borç takibi için kullanıyor. Bakiye ve kart borcu elle girilir. Ziraat alışveriş SMS’i takip edilmez. Yapı Kredi için yalnızca YAPIKREDI başlıklı, örneği doğrulanan TLCard alışveriş biçimi desteklenir. Ekstre bildirimi harcama oluşturmaz.

### Cihaz kabulü

0.1.1 paketinde SMS izni ve otomatik alıcı yok. Kurulumu, elle yapıştırılan mesajın önizlemesini, iptali ve onay sonrası tekrar kontrolünü dene. Yapıştırılan mesajın göndericisi doğrulanamaz.

### 0.4.0 otomatik alım için cihaz kabulü

- Android kurulumundan sonra SMS izninin verilebildiğini kontrol et. İzin reddedildiğinde, kaldırıldığında veya takip kapatıldığında yeni kayıt oluşmamalı. Android’in [RECEIVE_SMS](https://developer.android.com/reference/android/Manifest.permission#RECEIVE_SMS) izni kısıtlıdır. Elle giriş otomatik alım testinin yerine geçmez.
- Bilgisayar ve mobil internet kapalı, SMS alımı açıkken uygulama arayüzünü kapat. Yeni alışveriş tek bekleyen kayıt oluşturmalı. Aynı mesajın tekrar teslimi ikinci kayıt üretmemeli. Aynı firmada aynı tutarlı ayrı işlemler korunmalı.
- Firma ve tutarı düzenle, onayla, firma toplamını kontrol et ve sil. Ekstre, doğrulama, iade ve reddedilen işlemler harcama oluşturmamalı. Ziraat tutarları bağımsız kalmalı.
- Yeniden açılışta kayıtlar korunmalı. Ham mesaj, kart bilgileri ve kodlar kaydedilmemeli. Onaylanan işlem alanları hesaba eşitlenir. Ham SMS ve kart bilgileri Supabase kuyruğuna aktarılmaz.

## APK yayın kaynakları

- https://docs.github.com/en/rest/releases/assets
- https://developer.android.com/reference/android/content/pm/PackageManager#canRequestPackageInstalls()
- https://developer.android.com/studio/publish/app-signing
- https://developer.android.com/studio/publish/versioning
