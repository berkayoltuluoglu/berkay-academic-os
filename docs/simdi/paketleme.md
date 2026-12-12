# Paket üretimi ve dağıtım

Komutlar depo kökünden çalıştırılır. Paket üretmek, kaynakları push etmek ve
Release yayımlamak ayrı işlemlerdir. Mevcut Windows sürümü 1.6.1'dir.

| Hedef | Üretim / doğrulama | Kılavuz |
| --- | --- | --- |
| Java kaynak dağıtımı | `./gradlew :app:test :app:installDist --offline --no-daemon` | [Geliştirme](gelistirme.md), [testler](testler.md) |
| Windows x64 | `python packaging/build_windows.py`; JDK 21, Python 3, NSIS 3 ve Windows JavaFX/JRE gerekir | [Windows](windows.md), [güncelleme/yayınlama](guncelleme-yayinlama.md) |
| Linux x64 | `python3 packaging/build_linux.py`; Linux x64 ve JDK 21 gerekir | [Linux](linux.md) |
| Mobil PWA | `node scripts/build-mobile.mjs`; çıktı `build/mobile-site/` | [Mobil](mobil.md) |
| Android APK | Henüz üretim aracı veya paket yok | [Gelecek APK planı](../gelecek/android-apk.md) |

Windows paketleyici `--java-home`, `--makensis`, gerekirse `--nsis-dir` kabul eder.
`--google-client` yalnızca açıkça yetkilendirilmiş uygulama Desktop OAuth istemcisi
içindir; token/kişisel profil değildir. Bu seçenek verilmezse kullanıcı kendi
istemci dosyasını Ayarlar'dan seçer. İstemci sırları kaynak commit'ine eklenmez.

`packaging/verify_windows.ps1` gerçek kurulum/açılış/güncelleme/kaldırma yapar;
temiz test hesabında çalıştırılır. Birim testleri geçici dizinlerle sınanır:

Windows'ta:

```powershell
python -m unittest discover -s packaging -p "test_windows_builder.py"
```

Linux'ta tüm paketleme/kurucu testleri:

```sh
python3 -m unittest discover -s packaging -p "test_*.py"
```

Linux kurucu testleri `fcntl` kullandığından Windows'ta çalıştırılmaz.

Ajan kılavuzlarının tek kaynağı `docs/simdi/ajan/` içindeki AGENTS/CLAUDE/CLI
dosyalarıdır. Gradle bunları JAR'ın `agent-guide/` kaynağına, paketleyiciler
kurulumdaki `agent-guide/` dizinine alır. JSON örneği mevcut kaynak dizinindedir.
Paket içindeki Windows/Linux kılavuz adları ve kullanıcının profilindeki ajan
girişleri korunur. Logo kaynakları [logo kılavuzundadır](logo.md).

Eski sürümlerin karma üretim/teslim anlatımı [geçmişe taşındı](../gecmis/paketleme-surum-gecmisi.md).
