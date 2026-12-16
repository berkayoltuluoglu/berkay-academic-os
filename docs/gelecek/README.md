# Gelecek

16 Aralık 2026 kararıyla öncelik [0.3.0 APK’sında](../gecmis/android-0.3.0.md) Supabase finans tablosunun kurulması ve masaüstü kabulü. Ekstre aktarımı ardından ele alınacak.

| Sıra | Sonraki iş | Tamamlanma ölçütü |
| --- | --- | --- |
| 0 | APK ve GitHub güncellemesi | 0.3.0 mevcut kurulum üzerine yüklenir. Sonraki Android yayını uygulama içinden doğrulanıp kurulur. |
| 1 | [Yerel finans](android-apk.md) | Elle yapıştırılan TLCard mesajı onaydan sonra bir kez kaydedilir. Ziraat bakiye ve borcu çevrimdışı korunur. |
| 2 | Güncel PWA ve cihaz kabulü | Bugün, Tüm işler, Günlük, Finans ve Profil sekmeleri açılır. Android ana ekranından çevrimdışı açılış ve yeniden eşitleme doğrulanır. |
| 3 | Masaüstü–bulut bağlantısı ve mobil kapsam | Görev, liste ve faaliyetler korunarak aktarılır. İki cihazın çevrimdışı değişiklikleri veri kaybetmeden eşitlenir. |
| 4 | Ekstre aktarımı | Önizleme ve tekrar kontrolünden sonra seçilen hareketler bir kez kaydedilir. |
| 5 | Telefon hatırlatmaları | Günlük uyarı gerçek cihazda denenir. Tamamlanan, silinen veya ertelenen görevlerin eski uyarıları iptal edilir. |

İlk mobil PWA çalışıyor; yukarıdaki işler tamamlanmış sayılmaz.

- [Android APK ve GitHub güncelleme tasarımı](android-apk.md)
- [Tek açık iş ve fikir listesi](is-takibi.md)
- [Mevcut durum ve çalışan özellikler](../simdi/README.md)

Yeni bir istek önce iş takibine eklenir. Kodun bitmesi, cihaz kabulünün geçmesi ve
yeni sürüm yayımlanması ayrı durumlar olarak kaydedilir. Bu liste kendi başına
Release/tag veya bildirim saati oluşturma talimatı değildir.
