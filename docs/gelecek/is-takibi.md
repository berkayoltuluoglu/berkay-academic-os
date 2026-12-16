# Açık işler ve fikirler

Son düzenleme: **16 Aralık 2026**. Bu dosya güncel iş takibinin tek başlangıcıdır.
Eski ayrıntılar [23 Kasım günlüğünde](../gecmis/kararlar-2026-11-23.md) ve
[13 Kasım listesindedir](../gecmis/kalan-isler-2026-11-13.md). Eski notun varlığı
bir özelliğin hâlâ eksik veya bugün yeniden doğrulanmış olduğu anlamına gelmez.

## Öncelikli mobil işler

| ID | Durum | Kapsam ve kabul |
| --- | --- | --- |
| AOS-024 | [0.5.0 yerelde hazır](../gecmis/android-0.5.0.md) | Worldcard ve Bankkart Combo dönem borçları, TLcard harcamaları. Canlı SQL geçişi ile telefon ve masaüstü kabulü bekleniyor. |
| AOS-023 | Kaynak hazır | Supabase finans geçişi ve masaüstü Mobil finans sekmesinde gerçek hesap kabulü bekliyor. |
| AOS-022 | Sıradaki finans işi | Kullanıcının paylaşacağı ekstreleri incele, kayıtlarla karşılaştır ve tekrarsız aktarım için önizleme hazırla. |
| AOS-019 | [0.3.0 yerel APK](../gecmis/android-0.3.0.md), finans tablosu kurulumu ve birleşik arayüz cihaz kabulü açık | Görev, liste, faaliyet ve Profil ekranları için [Pages yayını](../simdi/mobil.md) ve gerçek telefonda kurulum kabulü bekliyor. Ders, ödev ve sınav kapsamı açık. [GitHub güncelleyicisi](android-apk.md) için gerçek yükseltme bekleniyor. |
| AOS-021 | [0.4.0 kaynakta hazır](../gecmis/android-0.4.0.md) | Play Protect ilk kurulumu engelledi. Yeni pakette kurulum, izin, gerçek SMS alımı, onay ve ret cihazda denenecek. Ziraat için yalnızca Bankkart Combo dönem borcu izlenir. |
| AOS-020 | Yapılacak | Kullanıcının seçtiği günlük hatırlatma ve görev uyarıları. Saat, sıklık ve sessiz saatler henüz seçilmedi. Önce telefonda yerel zamanlama; cihazlar arası değişiklikler için gerekirse sunucu bildirimi ayrıca tasarlanacak. Gerçek cihazda kapalı arayüz, yeniden başlatma, izin ve iptal/erteleme akışları denenmeli. |
| AOS-014 | Kaynakta hazır, cihaz kabulü bekliyor | [Masaüstü ve PWA](../simdi/mobil.md#masaüstüyle-eşitleme) görev, liste ve elle girilmiş faaliyetleri eşitliyor. Gerçek cihazlarda iki yönlü değişiklik, çevrimdışı kullanım ve çakışma seçimi kontrol edilecek. Ders/ödev/sınav/haftalık plan ve odak günlüğü ayrı kapsam. |

## Önceki isteklerden açık kalanlar

| ID | Durum | İş |
| --- | --- | --- |
| AOS-001 | Kullanıcı kabulü bekliyor | Windows CI ve 1.6.1 yayını mevcut. Kullanıcının kendi kurulumunda indirme → onay → kapanış → kurulum → yeniden açılış ve tepsi akışının kabulü kaynak kayıtta açık. Yerelde 1.6.1 kurulu görülmesi bu akışın doğrulandığı anlamına gelmez. |
| AOS-004 | Önce kod/durum kontrolü, sonra uygulama | Ödev/sınav listesinin görsel düzeni; işleyiş korunacak. |
| AOS-005 | Önce kod/durum kontrolü, sonra uygulama | Son teslim saati için kontrollü saat/dakika girişi; isteğe bağlı boş değer korunacak. |
| AOS-006 | Yapılacak; kapsam kesinleşmeli | Haftalık planı tek işlemle Google Takvim'e aktarma; tekrar aktarımda çoğalmayı önleme ve değişiklik eşleme. Otomatik/çift yönlü takip kapsamı açık. |
| AOS-007 | Önce kod/durum kontrolü, sonra uygulama | Google etkinlik formundaki kesilen alan etiketleri ve genişlikler. |
| AOS-008 | Önce kod/durum kontrolü | Saatli sınav bloklarını koruyarak sınavları Son teslimler şeridinden ayırma. Tür yalnızca başlığa bakılarak değiştirilmez. |
| AOS-011 | Kısmen ele alındı, özgün hata doğrulanmadı | 0,01 TL kaydetme/detay/yeniden yükleme geçti, kayıt hatası yolu korundu. Kullanıcının bildirdiği özgün kapanma tekrar üretilemedi; tam kapatılmadı. |

## Tamamlanan kimlikler

AOS-009/010 (kart dönem/toplam borcu ve sıfır giriş), AOS-012 (hesaba bağlı nakit
akışı), AOS-015 (hızlı listeler/faaliyet günlüğü), AOS-016 (taksit çizelgesi),
AOS-017 (transfer), AOS-018 (ekstre karşılaştırması) kaynak kodda teslim edildi.
Yeni mobil ihtiyaçlar için bu kimlikler yeniden kullanılmaz. Ayrıntı ve test
sınırları [23 Kasım günlüğü](../gecmis/kararlar-2026-11-23.md) ve
[1.6.1 kaydında](../gecmis/surum-1.6.1.md) korunur.

## Ertelenen fikirler

- AOS-002: OneNote ders/not bağlantıları; geliştirme kararı verilmedi.
- AOS-003: Kalem/çizim/PDF üzerine not ve otomatik kayıt; ertelendi, kapsam kesinleşmedi.
- AOS-013: Ödev açıklaması/eklerinden aşamalı süre tahmini; yalnızca fikir. Uygulama içine LLM/model ekleme kararı yok.

## Eski teknik takip maddeleri

Bu maddeler 13 Kasım ve eski yol haritasından devralındı. Önce mevcut kod ve son
teslimlerle karşılaştırılacak; bu belge için yeniden hata üretimi yapılmadı.

- Ana pencereyi bölmeyen bildirim alanı; dar Bugün görünümünde küçük odak çubuğu ve haftalık havuz çekmecesi.
- Elle planlamada son tarih politikası ile ajan doğrulamasının tutarlılığı; Türkçe işlem adları ve alan bazlı hata açıklamaları.
- Windows kod imzalama ve gerçek kullanıcı dağıtım kabulü; Android'in kalıcı imzalama anahtarı ayrı yönetilecek.
- UART log/hex/filtre/yeniden bağlantı ve Windows uyarlaması; ürün hatası rapor paneli.
- PDF/Markdown önizleme, belgelerde arama, büyük içe aktarımlarda ilerleme/iptal; Referans arama/etiket/kategori.
- Google entegrasyonlarının olgunlaştırılması ve sesli kullanım gibi daha sonraki genişletmeler.

## Takip kuralı

Fikir doğrudan geliştirme kararı sayılmaz. İş tamamlandı işaretlenirken kaynak
commit'i, doğrulama ve cihaz/kullanıcı kabulünün sınırı yazılır. Kişisel veri veya
güncel olduğu doğrulanmamış sağlayıcı kotaları bu listeye kopyalanmaz.
