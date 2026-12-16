# Şimdi

Durum tarihi: **16 Aralık 2026**. Kaynak kodun durumu ile kurulu/yayımlanmış
paketin durumu birbirinden ayrılır.

| Alan | Mevcut durum | Ayrıntı |
| --- | --- | --- |
| Masaüstü | Java 21 / JavaFX; yayımlanmış Windows sürümü 1.6.1 | [Windows](windows.md), [1.6.1 teslim kaydı](../gecmis/surum-1.6.1.md) |
| Geliştirme | Windows ve Linux çalışma kopyaları; Gradle 9.7.0, başlatıcı JDK 21/25, derleme hedefi Java 21 | [Geliştirme](gelistirme.md) |
| Mobil | İlk PWA yayında. Yenilenen giriş, görev, günlük ve profil ekranları yerelde doğrulandı. | [Mobil kullanım ve yayın](mobil.md) |
| Bulut | Supabase kullanıcı girişi, kullanıcıya özel kayıtlar, sürümlü RPC yazımları | [Supabase](supabase.md) |
| Android APK | [1.0.0 sürüm adayı](../gecmis/android-0.6.0-1.0.0.md) yerelde derlendi. Ekstre önizlemesi ve harcama analizi eklendi. Worldcard ve Bankkart Combo dönem borçları ile TLcard harcamaları ayrı gösteriliyor. İsteğe bağlı SMS alımı cihaz kabulü bekliyor. Tek mobil arayüzde Finans alt menüde, sürüm kontrolü Profil içinde. 0.1.1 finans ekranı kullanıcı tarafından görüldü. GitHub güncellemesi cihazda denenmedi. | [APK planı](../gelecek/android-apk.md) |
| Masaüstü–telefon eşitleme | Görev, liste ve elle girilmiş faaliyetler kaynak sürümde iki yönlü eşitlenir. Mobil finans için Supabase kurulumu ve cihaz kabulü bekleniyor. Masaüstünde Finans → Mobil finans salt okunur. | [Mobil](mobil.md#masaüstüyle-eşitleme) |
| Telefon bildirimleri | APK’da isteğe bağlı yerel kart, görev ve günlük uyarılar var. Cihaz kabulü bekliyor. | [Açık işler](../gelecek/is-takibi.md) |

## Günlük kullanım

Mobil adres: **https://berkayoltuluoglu.github.io/berkay-academic-os/** . Aynı
Supabase hesabıyla giriş yapılır. Chrome menüsünden ana ekrana eklenebilir.
Görev/liste ekleme, tamamlama/silme, tarih seçimi ve elle faaliyet kaydı vardır.
İlk giriş internet gerektirir; sonrasında çevrimdışı önbellek ve bekleyen işlem
kuyruğu kullanılır. Bilgisayarın açık olması gerekmez. Masaüstündeki kayıtlar yeni sürümde ilk bağlantı onayıyla eşitlenir. Kullanıcı gerçek hesabıyla yerel istemciye girişini doğruladı;
canlı Android kurulumu ve cihazdaki bildirim kabulü yapılmış sayılmaz.

Masaüstünde dersler, görev/haftalık plan, odak, faaliyet günlüğü ve finans ekranları
mevcuttur. Dış ajanlar CLI ve kullanıcı onaylı öneriler üzerinden çalışır;
uygulama içine model, LLM istemcisi veya AI anahtarı eklenmez.

## Kılavuzlar

- [Geliştirme](gelistirme.md) ve [testler](testler.md)
- [Windows kurulumu](windows.md), [Linux paketleme](linux.md), [paket üretimi](paketleme.md)
- [Windows güncelleme ve yayınlama](guncelleme-yayinlama.md)
- [Sınavlar ve ders iptalleri](sinavlar-ders-iptalleri.md)
- [Ajan kuralları](ajan/AGENTS.md), [CLI](ajan/CLI.md), [haftalık plan isteği](ajan/prompts/bu-haftayi-planla.md), [yeniden dağıtma isteği](ajan/prompts/sinavlara-gore-yeniden-dagit.md)
- [Logo varlıkları](logo.md), [Supabase lisans bildirimi](lisanslar/supabase.md)

## Son doğrulamanın sınırları

Gradle/JDK uyumu `23f1aed`, ilk mobil istemci ve Pages akışı `e96f81d`, APK kararı
`8315097` commit'lerinde kaydedildi. Son masaüstü yerel kontrolde 210 test geçti,
61 arayüz testi pencere açmamak için atlandı. Önceki tam 271 testlik sürüm kabulü
[1.6.1 kaydındadır](../gecmis/surum-1.6.1.md); bu iki çalışma aynı koşu değildir.
Mobilde 14 çekirdek ve 11 tarayıcı senaryosu (üst testle 12), Supabase şemasında
18 test doğrulandı. Pages CI'da çekirdek/paketleme toplam 15 test geçti.
Canlı HTTPS, manifest, service worker ve çevrimdışı açılış geçici tarayıcıda kontrol edildi.
Bu kaynak değişiklikleri yeni bir masaüstü Release/tag oluşturmadı.
