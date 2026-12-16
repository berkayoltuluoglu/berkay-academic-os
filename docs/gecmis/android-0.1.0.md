# Android finans denemesi 0.1.0

16 Aralık 2026. Android 9 ve üzeri için yerel deneme paketi
`android/build/AcademicOS-preview.apk` üretildi. GitHub yayını yapılmadı.
Deneme kimliği `tr.academic.os.preview` ve yerel deneme anahtarı kullanıldı.
Aynı kurulumun üzerine deneme güncellemesi için `android/build/preview.jks` korunmalı.
Bu anahtar kalıcı dağıtım için kullanılmayacak. Uygulamayı kaldırmak yerel verileri siler.

Finans giriş gerektirmez. Bu Android profilini kullananlar aynı finans kayıtlarını görür.
Görevler ve günlük ayrı bir WebView içinde mevcut Supabase hesabıyla çalışır.
Ziraat hesap bakiyesi ve kart borcu elle güncellenir. Boş bırakılan tutar silinir.
Yapı Kredi SMS takibi başlangıçta kapalıdır. Açıldığında izin alınır ve yalnızca
yeni, desteklenen TLCard alışverişleri onay bekler. İşlem ayı İstanbul saatine göredir.
Onaylanan TL harcamaları firma adına göre süzülebilir. Silinen mesajların tekrar
işlenmesini önlemek için yalnızca teslim özeti saklanmaya devam eder.

Linux üzerinde JDK 21, Android SDK platform 36, Build Tools 36.0.0 ve zip ile
depo kökünden çalıştırılır. ANDROID_HOME SDK dizinini göstermelidir.

```sh
bash android/test.sh
bash android/build.sh
```

Kişisel bilgiler değiştirilmiş örneklerle tutar, işlem tarihi, firma, ekstre,
iade, ret ve geçersiz giriş kontrolleri geçti. APK derleme ve v3 imza kontrolü
başarılı. [Gerçek cihaz kabulü](../gelecek/android-apk.md#cihaz-kabulü), WebView
oturumu ve GitHub güncelleyicisi açık. Masaüstü kodu değişmedi.
