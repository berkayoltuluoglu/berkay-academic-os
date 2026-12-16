# Academic OS Supabase başlangıcı

Depo kökündeki `supabase/` klasörü ilk veritabanı altyapısını kurar. İlk mobil istemci `mobile/` klasöründedir. [Masaüstü eşitlemesi](mobil.md#masaüstüyle-eşitleme) kullanıcı onayıyla görev, liste ve elle girilmiş faaliyetleri aktarır.
Telefon push bildirimi henüz uygulanmadı.
Bu dosyalarda proje URL'si, API anahtarı veya kullanıcı verisi bulunmaz.

## Finans ayrıntıları

Kart dönemleri kuruluysa SQL Editor içinde yalnızca
[finans ayrıntıları SQL dosyasını](../../supabase/migrations/20261216190000_finance_details.sql)
bir kez çalıştır. Kart dönemleri eksikse önce aşağıdaki kart geçişini uygula.
Bu güncelleme mevcut kayıtları korur, harcama kategorisi, kart adı ve son ödeme
tarihi için yazma işlevlerini günceller. 1.0.0 yeni alanları gerektiren işlemleri
geçiş tamamlanana kadar cihazda bekletir. Kurulumu kontrol etmek için şu sorgunun
sonucu true olmalı.

```sql
select public.aos_finance_details_ready();
```

## Kart dönemleri

Mobil finans kurulumu tamamlanmış projede
[kart borçları SQL dosyasını](../../supabase/migrations/20261216160000_card_debts.sql)
SQL Editor üzerinden bir kez çalıştır. Yeni tabloda kullanıcı, kart ve ay başına
tek tutar bulunur. Eski sürümler mevcut tabloyu kullanır. 0.5.0 yeni görünüm yoksa
kart borçlarını telefonda kuyrukta tutar ve harcama eşitlemesine devam eder.

## Mobil finans kurulumu

İlk şemanın kurulu olduğu projede SQL Editor üzerinden
[finans geçişini](../../supabase/migrations/20261216130000_mobile_finance.sql) bir kez çalıştır.
İlk şemayı tekrar çalıştırma. Yeni projede önce aşağıdaki başlangıç kurulumunu tamamla.
`aos_finance` tablosunda kullanıcıya özel expense ve bank satırları bulunur.
`aos_apply_finance` aynı işlem kimliğini tekrar uygulamaz. Tutarlar tam sayı kuruştur.
Görevlerden ayrı değişiklik sırası izlenir. Ham SMS metni ve kart numarası gönderilmez.

## Panelde yapılacaklar

1. Doğru Supabase projesinde SQL Editor → New query aç.
2. `supabase/migrations/20261212090000_initial_sync.sql` dosyasının tamamını yapıştır ve Run
   seç. Bir kez çalıştır; hata olursa tamamı transaction içinde geri alınır.
3. `supabase/verify.sql` dosyasını ayrı sorguda çalıştır. Sürüm `1`, RLS `true`,
   `signed_in_can_read` `true`; diğer erişim sütunları `false` olmalı.
4. Authentication → Users içinde kendi uygulama hesabını oluştur. Bu hesabın
   şifresi Supabase paneli ve veritabanı şifresinden ayrıdır; istemciden girişte
   kullanılacak, kaynak koda yazılmayacak.

SQL Editor yönetici olarak çalışır. Orada tüm kayıtları görebilmek, RLS'nin
bozuk olduğu anlamına gelmez. İstemci testleri kullanıcı JWT'siyle yapılmalıdır.
Publishable key tek başına veri yazamaz; kullanıcı oturumu da gerekir.

## Yerel doğrulama

`supabase/tests/schema.test.mjs`, Node'un yerleşik test çalıştırıcısıyla PGlite 0.6.3
üzerinde sınandı: 18 test başarılı. PostgreSQL rol/izinleri, RLS ile iki kullanıcı
ayrımı, anonim erişim, sürüm çakışması, işlem tekrarı, tombstone ve geçersiz
girişler doğrulanır. Auth şeması yalnızca yerel testte taklit edilir. Bu sonuç
bulut kurulumunun veya gerçek Supabase oturumunun doğrulandığı anlamına gelmez.

Node ve ayrı bir test ortamında `@electric-sql/pglite@0.6.3` gerekir. Paket bu
Java uygulamasının çalışma zamanı bağımlılığı değildir. Paket normal Node
çözümlemesinde bulunuyorsa depo kökünde `node --test supabase/tests/schema.test.mjs`
çalıştır. Ayrı klasördeyse `PGLITE_MODULE` ortam değişkenine paketin
`dist/index.js` dosyasının `file://` URL'sini ver. Gerçek çoklu bağlantı altında
kilit ve commit sırası ayrıca sunucu üzerinde sınanmalıdır.

## İlk veri sözleşmesi

`aos_records`, kullanıcıya ait sürümlü kayıtları tutar. `entity_kind` ilk aşamada
`task_list`, `task`, `activity`; `entity_id` mevcut Java kimliğidir. `payload`
yerel kaydın JSON nesnesidir. `task_list` için `name`, görev/faaliyet için `title`
gerekir. ID payload içinde varsa satır kimliğiyle aynı olmalıdır. Görevlerin
liste yerleşimleri görev payload'ına `listId` olarak taşınabilir; istemci bu
eşlemeyi uygulamadan mevcut dosyaları aktarmamalı. İlk kapsam elle girilen
faaliyetlerdir; odak sayacının süre kredileri ayrıca tasarlanacaktır.

Sadece oturum açan kullanıcının satırları okunabilir. Doğrudan INSERT/UPDATE/DELETE
yetkisi yoktur. Yazım `aos_apply_change` RPC'siyle yapılır:

| Parametre | Anlamı |
| --- | --- |
| `p_entity_kind`, `p_entity_id` | Tür ve mevcut kayıt kimliği |
| `p_payload` | JSON nesnesi; en fazla 64 KiB |
| `p_expected_version` | Yeni kayıtta 0; düzenlemede son okunan `row_version` |
| `p_operation_id` | Her yeni işlem için UUID; yeniden denemede aynı UUID ve içerik |
| `p_is_deleted` | Silme işleminde true; fiziksel silme yapılmaz |

Eski sürümle yazma `40001 / SYNC_CONFLICT` üretir. İstemci kaydı yenileyip
kullanıcının değişikliğini koruyarak çakışmayı çözer; yeni sürümü otomatik
alıp körlemesine tekrar yazmaz. Aynı işlem kimliğiyle aynı istek yeniden
gönderilirse önceki sonuç döner; ikinci kez yazılmaz. Sonuç eski bir sürümse
istemci daha yeni bildiği sürümün üzerine koymaz.

Silinen kayıt boş payload'lı tombstone olarak kalır. Böylece çevrimdışı cihaz
silinmeyi öğrenir. Delta okuma `change_seq > son_imlec`, artan sıralama ve sayfalama
ile yapılır; imleç yalnızca kayıtlar cihazda başarıyla saklandıktan sonra ilerler.
Değişim sırası kullanıcı başına kilitle transaction sonuna kadar korunur. Bu
kilit gerçek çoklu bağlantıyla ayrıca yük altında sınanmalıdır.

Tombstone ve işlem makbuzları ilk sürümde otomatik temizlenmez. Çoklu cihaz
onayları ve saklama politikası tasarlanmadan silinmemelidir. Veritabanı temel
şekil/erişim denetimini yapar; tarih/süre/listeler gibi mevcut uygulama alan
kuralları istemci bağdaştırıcılarında da uygulanmalıdır.

## Sürümleme

SQL Editor ilk kurulum yoludur. Daha sonra Supabase CLI kullanılırsa mevcut
kurulumun migration geçmişi `supabase migration repair --status applied
20261212090000` ile eşlenmeli; aynı migration tekrar uygulanmamalıdır.

Kaynaklar:
- https://supabase.com/docs/guides/database/postgres/row-level-security
- https://supabase.com/docs/guides/local-development/database-migrations
