# Android 0.6.0–1.0.0 · 16 Aralık 2026

Beş imzalı deneme paketi sırayla derlendi. Son paket önceki özellikleri kapsar.
0.5.0 ile paket adı ve imzalama sertifikası eşleşiyor. GitHub yayını yapılmadı.

| Sürüm | Android kodu | Eklenen özellik |
| --- | --- | --- |
| 0.6.0 | 7 | Ekstre seçimi, CSV/TSV önizlemesi, tekrar kontrolü ve seçili hareketleri aktarma |
| 0.7.0 | 8 | Kategoriler, karta göre aylık grafikler ve işyeri toplamları |
| 0.8.0 | 9 | Kredi kartlarının son ödeme tarihleri ve yerel ödeme uyarıları |
| 0.9.0 | 10 | Günlük ve görev uyarıları, sessiz saatler, görev zamanını düzenleme |
| 1.0.0-preview | 11 | Eksik SQL geçişinde bekleyen kayıtların sırasını koruma ve iki istemcili eşitleme testleri |

## Kurulum ve kabul

1. Supabase SQL Editor içinde `select to_regclass('public.aos_card_debts');` çalıştır. Sonuç boşsa ve `aos_finance` kuruluysa önce [kart geçişini](../../supabase/migrations/20261216160000_card_debts.sql) uygula. Ardından [finans ayrıntılarını](../../supabase/migrations/20261216190000_finance_details.sql) bir kez uygula. [Kurulum rehberi](../simdi/supabase.md) mevcut tabloları ve denetim sorgusunu açıklar.
2. Mevcut uygulamayı kaldırmadan `android/build/AcademicOS-1.0.0-preview.apk` ile yükselt. Hesap ve bekleyen kayıtların korunduğunu, Profil → Sürüm ekranını ve yeni TLcard SMS’inin onay akışını kontrol et.
3. [Mobil kullanım](../simdi/mobil.md) adımlarıyla gerçek bir ekstreyi önizle. Tutar işaretini ve toplamı kontrol et. Aynı dosyayı tekrar seçince aktarılan hareketler kilitli olmalı. Masaüstünde güncel kaynak sürümünde aynı hesapla kategori ve son ödeme tarihini kontrol et.
4. Bildirim iznini reddetme ve açma, kapalı uygulama, yeniden başlatma, sessiz saatler ve bildirime dokunma akışlarını dene. Ödenen borcun, tamamlanan ve ertelenen görevin eski uyarısı gelmemeli.
5. Telefon çevrimdışıyken görev düzenle. Masaüstünde aynı görevi değiştir. Telefon tekrar bağlanınca çakışmayı çöz ve iki cihazın aynı kaydı gösterdiğini kontrol et.

Yerel doğrulamada 22 mobil çekirdek testi, 18 tarayıcı senaryosu, 21 SQL testi
(üst test dahil), Android mantık testleri, PWA paketleme testi, masaüstü testleri
ve installDist geçti. Banka örnekleri sentetikti. Fiziksel Android, canlı Supabase
ve gerçek banka dosyalarıyla kabul açık. Bu nedenle 1.0.0 sürüm adayıdır.

## Kullanıcının çalıştıracağı yayın komutları

Depo kökünde master dalında her adım başarılı olduktan sonra devam et.
İmzalama anahtarını ve kişisel verileri ekleme. APK yalnızca Release eki olur.

```bash
git add android/AndroidManifest.xml android/build.sh android/test.sh android/src/ android/test/ mobile/
git add scripts/build-mobile.mjs scripts/tests/build-mobile.test.mjs supabase/migrations/20261216190000_finance_details.sql supabase/tests/schema.test.mjs
git add app/src/main/java/org/example/FinanceModuleView.java
git add docs/simdi/README.md docs/simdi/mobil.md docs/simdi/supabase.md docs/gelecek/README.md docs/gelecek/is-takibi.md docs/gecmis/README.md docs/gecmis/android-0.6.0-1.0.0.md
git diff --cached --stat
git diff --cached --check
git commit -m "feat(mobile): add statement import, spending analysis and local reminders"
git push origin master
gh release create android-11 android/build/AcademicOS-1.0.0-preview.apk --repo berkayoltuluoglu/berkay-academic-os --target "$(git rev-parse HEAD)" --title "Academic OS Android 1.0.0-preview" --notes "Ekstre aktarımı, harcama analizi, kart son ödeme tarihleri, günlük ve görev uyarıları." --prerelease --latest=false
gh workflow run mobile-pages.yml --repo berkayoltuluoglu/berkay-academic-os --ref master
```

Bu komutlar Windows kurulum paketi üretmez. GitHub üzerinden yükseltmeyi
doğrulamak için eski sürümün kurulu olduğu bir cihazdan Profil → Sürüm ekranını kullan.
