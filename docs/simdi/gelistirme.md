# Windows ve Linux'ta geliştirme

Gradle Wrapper 9.7.0, Gradle'ı JDK 21 veya JDK 25 ile çalıştırabilir. Makineye özgü
Java yolları ortak `gradle.properties` dosyasına yazılmaz. Gerekirse kendi
terminalinde `JAVA_HOME` değişkenini kurulu JDK'nın kök klasörüne ayarla.

Uygulama ve testler mevcut Java 21 araç zincirini kullanır. Gradle'ı JDK 25 ile
başlatmak uygulamanın Java hedefini değiştirmez. Java 21 JDK bulunamazsa mevcut
Foojay çözümleyicisi bunu Gradle önbelleğine otomatik indirir; sistemdeki JDK 25'i
değiştirmez. Wrapper dağıtımı SHA-256 ile doğrulanır. Gradle 9.7.0, Windows'ta
Türkçe karakter içeren klasörlerde test çalıştırmayı engelleyen sınıf yolu
kodlaması hatasının düzeltmesini de içerir. Bu nedenle Java 25 desteğini ilk
ekleyen 9.1.0 yerine 9.7.0 kullanılır.

## Windows PowerShell

Depo klasöründe:

```powershell
# Yalnızca varsayılan Java farklıysa, kendi kurulum yolunu kullan
$env:JAVA_HOME = 'C:\Program Files\Java\jdk-25'

.\gradlew.bat --version
.\gradlew.bat :app:test :app:installDist --no-daemon
.\gradlew.bat :app:run
```

## Linux Mint

JDK 21 veya 25 kurulu olmalı. Gerekirse `JAVA_HOME` değişkenini yerel JDK yoluna
ayarladıktan sonra depo kökünde:

```sh
./gradlew --version
./gradlew :app:test :app:installDist --no-daemon
./gradlew :app:run
```

İlk çalıştırmada Gradle, eklentiler, bağımlılıklar ve gerekirse Java 21 derleyicisi
için internet gerekir. Bir kez indirildikten sonra doğrulama komutuna `--offline`
eklenebilir. Varsayılan testler pencere açmaz; arayüz testleri için
[test kılavuzuna](testler.md) bak.

Süreç çalıştırma testleri Python 3 kullanır. Windows'ta `python` komutunun gerçek
kurulumdaki yorumlayıcıya çözülmesi gerekir. Uygulama yürütme kısayolu üzerinden
çalıştırmada süreç kapanışı geçici klasör temizliğini geciktirirse, gerçek
Python kurulum klasörünü test oturumunun `PATH` değişkeninin başına ekle.

## İşletim sistemi değiştirirken

Windows ve Linux'ta ayrı Git çalışma kopyaları kullan. `.gradle` ve `build`
klasörleri işletim sistemine özgüdür. Çalışmanı bulunduğun sistemde commit/push
ettikten sonra diğer sistemde aynı dalda `git pull --ff-only` çalıştır. Yalnızca
yerel commit oluşturmak diğer sistemdeki kopyayı güncellemez.

Kurulu uygulamanın kişisel profili, kaynak koddan çalıştırılan uygulamanın
profilinden ayrıdır. Kişisel kayıtlar ve Google tokenları Git ile taşınmaz.

## Wrapper'ı yeniden üretme

Resmî dağıtımın SHA-256 değerini doğrulayıp `wrapper` görevine
`--gradle-version 9.7.0 --distribution-type bin --gradle-distribution-sha256-sum <sha256>`
seçeneklerini ver. Görevi yeni sürümle yeniden çalıştırarak `gradlew`,
`gradlew.bat` ve `gradle-wrapper.jar` dosyalarını da güncelle.

Kaynaklar:
- https://docs.gradle.org/9.7.0/release-notes.html
- https://github.com/gradle/gradle/issues/30304
