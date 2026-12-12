# Academic OS belgeleri

Belgeler üç ana yapıda tutulur. Projeye devam ederken önce **Şimdi**, ardından
**Gelecek** okunur. Eski teslim ve karar ayrıntıları **Geçmiş** içindedir.

| Yapı | Ne zaman okunur? | Başlangıç |
| --- | --- | --- |
| Geçmiş | Nelerin, ne zaman ve hangi doğrulamayla yapıldığını araştırırken | [Geçmiş](gecmis/README.md) |
| Şimdi | Mevcut durumu, kullanım ve geliştirme adımlarını öğrenirken | [Şimdi](simdi/README.md) |
| Gelecek | Öncelikleri, açık işleri ve henüz uygulanmayan kararları seçerken | [Gelecek](gelecek/README.md) |

## Belge düzenleme kuralı

- Güncel durum tek yerde, `simdi/README.md` içinde özetlenir; ayrıntı kılavuzlarına bağlantı verilir.
- İş ve fikirler `gelecek/is-takibi.md` içinde izlenir. Fikir, uygulama kararı, kod tamamlanması ve kullanıcı kabulü ayrı belirtilir.
- Tamamlanan işin teslim kaydı `gecmis/` içine yazılır; güncel durum ve açık işler aynı değişiklikte güncellenir.
- Tarihsel belgelerdeki eski gelecek planları bugünkü iş listesi sayılmaz; asıl metin bağlam için korunur.
- Komutlar aksi belirtilmedikçe depo kökünden çalıştırılır. Windows ve Linux için dosya yollarında taşınabilir adlar kullanılır.
- Kişisel veriler, şifreler, tokenlar ve imzalama anahtarları belgelere eklenmez.

## İşlevsel dosyalar

Kökteki `AGENTS.md` ve `CLAUDE.md`, araçların otomatik bulabilmesi için yalnızca bu
merkeze yönlendirir. Asıl ajan kılavuzları [Şimdi / Ajan](simdi/ajan/AGENTS.md)
altındadır; derleme ve paketleme bunlardan çalışma zamanı kopyalarını üretir.
`data/topics/**/*.md` uygulamanın ders/not verileridir, proje belgesi değildir;
bu düzenleme onları taşımaz veya değiştirmez. Build çıktıları da bu belge ağacının parçası değildir.
