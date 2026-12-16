# Android 0.5.0 · Kart dönemleri

16 Aralık 2026. Dönem borçları ve banka kartı hareketleri için [kullanım](../simdi/mobil.md).
Yerel masaüstü derlemesi, varsayılan testler, 17 mobil çekirdek testi, 14 tarayıcı
senaryosu, paketleme, 20 SQL testi (üst test dahil), Android testleri ve APK imzası
doğrulandı. Gerçek cihaz ve canlı hesap eşitlemesi denenmedi.

## Yayın adımları

Önce [kart borçları geçişini](../../supabase/migrations/20261216160000_card_debts.sql)
mevcut mobil finans tablolarının kurulu olduğu Supabase projesinde bir kez çalıştır.
Aşağıdaki komutları depo kökünde master dalında, her adım başarılı olunca sıradakine geçerek çalıştır.

```bash
git add android/AndroidManifest.xml mobile/ supabase/migrations/20261216160000_card_debts.sql supabase/tests/schema.test.mjs
git add app/src/main/java/org/example/FinanceModuleView.java app/src/main/java/org/example/SupabaseMobileApi.java app/src/test/java/org/example/SupabaseMobileApiTest.java
git add docs/gecmis/README.md docs/gecmis/android-0.5.0.md docs/gelecek/is-takibi.md docs/simdi/README.md docs/simdi/mobil.md docs/simdi/supabase.md
git diff --cached --stat
git commit -m "feat(finance): track monthly Worldcard and Bankkart Combo debt separately from TLcard purchases"
git push origin master
gh release create android-6 android/build/AcademicOS-0.5.0-preview.apk --repo berkayoltuluoglu/berkay-academic-os --target "$(git rev-parse HEAD)" --title "Academic OS Android 0.5.0" --notes "Worldcard ve Bankkart Combo dönem borçları, TLcard harcamaları ve aylık finans özeti." --prerelease --latest=false
gh workflow run mobile-pages.yml --repo berkayoltuluoglu/berkay-academic-os --ref master
```

Bu komutlar Windows paketi üretmez. Yeni masaüstü görünümü için güncel kaynak sürümü gerekir.
