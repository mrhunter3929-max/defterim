# Defterim — OneNote Kalitesinde LaTeX Destekli Kişisel Not Defteri

**Defterim**; web tarayıcısı, bilgisayara kurulabilir masaüstü uygulaması (PWA) ve Android `.apk` üzerinden çalışan, hızlı açılan, çevrimdışı öncelikli ve ücretsiz bulut eşitlemeli bir not alma uygulamasıdır.

## Öne Çıkan Özellikler

- **OneNote Tarzı 3 Panelli Düzen:** Renkli Not Defterleri ve Bölümler, hızlı arama/sabitleme destekli Sayfa Listesi ve geniş, akıcı yazı tuvali (mobilde çekmece düzeni).
- **Kayıpsız Otomatik LaTeX & Canlı Editör:** CodeMirror 6 üzerinde `$...$` ve `$$...$$` ifadelerini anında KaTeX ile işler; `\text{Hisse başına kazanç}`, `\dfrac`, `\%`, `{,}` gibi Türkçe akademik ifadeleri bit düzeyinde kayıpsız saklar.
- **Zengin Metin Şerit Araç Çubuğu:** Başlıklar (`H1`–`H3`), kalın, italik, altı/üstü çizili, madde/numaralı/onay listeleri, tablo ekleme, alıntı, kod bloğu ve hazır Türkçe LaTeX şablonları.
- **Anlık Arka Plan Özelleştirme:** Sayfa bazlı veya uygulama genelinde hazır pastel/koyu kâğıt renkleri ve özel renk seçici (`#RRGGBB`); WCAG parlaklık hesabıyla otomatik mürekkep kontrastı ve flaşsız açılış.
- **Güvenilir Çevrimdışı Yerel Kayıt:** Anlık kurtarma günlüğü + 250 ms IndexedDB yazımı + açık Türkçe durum göstergesi (`Kaydediliyor...`, `Cihazda kaydedildi`, `Çevrimdışı — cihazda güvende`, `Bulutla eşitlendi`).
- **Ücretsiz Bulut Eşitleme:** GitHub Gizli Gist (PAT ile) ve özel HTTP Sync desteği, 3-yönlü çakışma koruması (veri ezmeden çakışma kopyası oluşturma) ve `.md`/`.json` içe-dışa aktarım.
- **Gerçek Android APK:** `WebViewAssetLoader` tabanlı yerel sunucu, sistem çubuğu renk uyumu, yerel dosya seçici ve dışa aktarma köprüsü (`com.defterim.notes`).

---

## Proje Yapısı

```text
latex_not_defteri/
├── src/
│   ├── types/          # Paylaşılan veri modelleri, Android köprüsü ve servis sözleşmeleri
│   ├── storage/        # IndexedDB deposu, kurtarma günlüğü ve .md/.json içe-dışa aktarım
│   ├── sync/           # GitHub Gist, HTTP Sync ve 3-yönlü çakışma motoru
│   ├── editor/         # LaTeX ayrıştırıcı, markdown-it işleyici ve CodeMirror canlı önizleme
│   ├── theme/          # WCAG kontrast hesaplayıcı ve kalıcı tema yöneticisi
│   └── components/     # OneNote 3 panelli arayüz ve şerit araç çubuğu
├── public/             # PWA manifest, Service Worker (sw.js) ve uygulama ikonları
├── android/            # Tam Gradle Kotlin Android projesi ve release/defterim-debug.apk
├── scripts/
│   ├── generate-icons.mjs      # SVG -> PNG uygulama ikon üreticisi
│   ├── sync-android-assets.mjs # dist/ -> android/app/src/main/assets/public/ eşitleyici
│   ├── build-apk.ps1           # Otomatik Android SDK/Gradle önyükleyici ve APK derleyici
│   └── verify-apk.py           # APK ZIP, KaTeX font, imza ve aapt2 doğrulayıcı
├── tests/              # Birim, 38-not Türkçe korpus ve Playwright E2E/PWA testleri
└── docs/
    └── KURULUM_VE_BULUT_REHBERI.md  # Ayrıntılı Türkçe kurulum ve bulut eşitleme rehberi
```

---

## Hızlı Başlangıç (Geliştirme ve Derleme)

### Gereksinimler
- **Node.js 20+** (test edilen sürüm: `v24.21.0`)
- **Android APK derlemesi için:** JDK 17 veya 21 (`C:\Program Files\Java\jdk-21.0.11`) ve Python 3.10+ (`verify-apk.py` için)

### Komutlar

```bash
# Bağımlılıkları kurun
npm install

# Geliştirme sunucusunu başlatın
npm run dev

# Tip kontrolü yapın
npm run typecheck

# Web + PWA üretim derlemesi alın (dist/)
npm run build

# Birim ve 38-not korpus testlerini çalıştırın
npm run test:unit

# Uçtan uca Playwright + PWA + performans testlerini çalıştırın
npm run test:e2e
```

### Android APK Derleme ve Doğrulama

```powershell
# Android APK derleyin (Android SDK ve Gradle eksikse otomatik indirip kurar)
powershell -ExecutionPolicy Bypass -File scripts/build-apk.ps1

# Üretilen APK'yı doğrulayın
python scripts/verify-apk.py android/release/defterim-debug.apk
```

Ayrıntılı **PC PWA kurulumu**, **GitHub Gizli Gist ile ücretsiz bulut eşitleme adımları** ve **Android `.apk` yükleme rehberi** için [`docs/KURULUM_VE_BULUT_REHBERI.md`](docs/KURULUM_VE_BULUT_REHBERI.md) belgesine bakın.
