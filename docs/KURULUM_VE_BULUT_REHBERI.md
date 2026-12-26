# Defterim — Kurulum, Çevrimdışı Kullanım ve Ücretsiz Bulut Eşitleme Rehberi

**Defterim**; tarayıcıda çalışan, bilgisayara masaüstü uygulaması (PWA) olarak kurulabilen ve Android telefonlarda `.apk` olarak kullanılabilen, otomatik LaTeX işleme destekli, arka plan rengi özelleştirilebilir ücretsiz bir kişisel not defteridir.

---

## 1. Web ve Bilgisayara (PC) Uygulama Olarak Kurulum (PWA)

Defterim, modern tarayıcılarda **Aşamalı Web Uygulaması (PWA)** standartlarına tam uyumludur. Kurulduktan sonra internet bağlantısı olmadan da açılır ve çalışır.

### Google Chrome veya Microsoft Edge ile PC'ye Kurulum
1. Uygulamayı tarayıcıda açın (`npm run dev` veya yayınladığınız adres / `npm run preview`).
2. Adres çubuğunun sağ tarafındaki **"Uygulamayı yükle"** (monitör + aşağı ok) simgesine tıklayın.
   - Alternatif olarak sağ üst menü (`⋮` veya `⋯`) → **Uygulamalar** → **Bu siteyi uygulama olarak yükle** yolunu izleyin.
3. Açılan pencerede **Yükle** düğmesine basın.
4. Defterim ayrı bir masaüstü penceresinde açılır; Başlat Menüsü'ne ve Masaüstü'ne kısayol olarak eklenir.

### Çevrimdışı Çalışma ve Kayıt Güvencesi
- İlk açılışta Service Worker (`sw.js`) uygulamanın tüm kabuğunu, editör kodunu ve KaTeX matematik yazı tiplerini (`.woff2`) cihaz önbelleğine alır.
- İnternet kesildiğinde dahi uygulama anında açılır.
- Yazdığınız her karakter önce anlık kurtarma günlüğüne (`localStorage`), hemen ardından (`250 ms`) kalıcı **IndexedDB** veritabanına yazılır.
- Üst durum çubuğunda her zaman güncel durumu görürsünüz:
  - **Kaydediliyor...**: Değişiklik diske yazılıyor.
  - **Cihazda kaydedildi**: Çevrimiçi durumda yerel diske güvenle kaydedildi.
  - **Çevrimdışı — cihazda güvende**: İnternet yok; veriniz yerel cihazda güvende, bağlantı gelince eşitlenecek.
  - **Bulutla eşitlendi**: Yerel ve bulut kopyaları güncel.

---

## 2. Ücretsiz Bulut Eşitleme Kurulumu (GitHub Gizli Gist)

Bilgisayarınız ve Android telefonunuz arasında notlarınızı ve arka plan temanızı ücretsiz eşitlemek için **GitHub Gizli Gist (Secret Gist)** altyapısı kullanılır. Verileriniz yalnızca sizin GitHub hesabınızdaki gizli (arama motorlarına kapalı) bir Gist içinde tutulur; üçüncü taraf bir sunucuya veya ücretli aboneliğe ihtiyaç yoktur.

### Adım 1: Ücretsiz GitHub Kişisel Erişim Anahtarı (PAT) Oluşturma
1. [GitHub](https://github.com/) hesabınıza giriş yapın (yoksa ücretsiz hesap açın).
2. Sağ üstten profil fotoğrafınıza tıklayın → **Settings** (Ayarlar).
3. Sol menünün en altına inin → **Developer settings** → **Personal access tokens** → **Tokens (classic)**.
4. **Generate new token** → **Generate new token (classic)** seçeneğine tıklayın.
5. **Note** alanına örneğin `Defterim Eşitleme` yazın.
6. **Expiration** bölümünden süreyi seçin (ör. `No expiration` veya `90 days`).
7. **Select scopes** altında **yalnızca `gist`** kutucuğunu işaretleyin (diğer depo/hesap izinlerine gerek yoktur).
8. Sayfanın altındaki **Generate token** düğmesine tıklayın ve oluşan `ghp_...` ile başlayan anahtarı kopyalayın.

> **Güvenlik Notu:** GitHub erişim anahtarınız (`githubToken`) yalnızca cihazınızın kendi yerel ayar deposunda saklanır; hiçbir zaman bulut yedeğinin (`SyncVault`) içine yazılmaz.

### Adım 2: İlk Cihazda (PC/Web) Eşitlemeyi Etkinleştirme
1. Defterim içinde üst çubuktaki **Bulut Eşitleme / Ayarlar** düğmesine tıklayın.
2. **Eşitleme Sağlayıcısı** olarak **GitHub Gizli Gist** seçin.
3. Kopyaladığınız `ghp_...` anahtarını **GitHub Erişim Anahtarı (PAT)** kutusuna yapıştırın.
4. **Gist ID** alanını **boş bırakın** (ilk eşitlemede otomatik oluşturulur).
5. **Bağlantıyı Test Et** düğmesine basarak anahtarın çalıştığını doğrulayın.
6. **Kaydet ve Şimdi Eşitle** düğmesine tıklayın.
7. Eşitleme tamamlandığında ayarlar penceresinde oluşan **Gist ID** kodunu (ör. `a1b2c3d4e5f6...`) not alın.

### Adım 3: İkinci Cihazı (Android Telefon veya Başka Bir PC) Bağlama
1. İkinci cihazda Defterim uygulamasını açın ve **Bulut Eşitleme / Ayarlar** penceresine girin.
2. Sağlayıcı olarak **GitHub Gizli Gist** seçin.
3. Aynı **GitHub Erişim Anahtarını (PAT)** ve ilk cihazda oluşan **Gist ID** değerini girin.
4. **Kaydet ve Şimdi Eşitle** düğmesine basın.
5. Tüm defterleriniz, bölümleriniz, LaTeX notlarınız ve tema ayarlarınız saniyeler içinde ikinci cihaza aktarılır.

### Çakışma Koruması ve Büyük Arşiv Desteği
- İki cihaz çevrimdışıyken aynı sayfayı farklı şekilde düzenlerse Defterim **sessiz veri ezmesi yapmaz**.
- Güncel düzenleme ana sayfada korunur; diğer sürüm aynı bölüm altında **`Sayfa Başlığı (Çakışma Kopyası - YYYY-AA-GG SS:DD)`** adıyla yeni bir sayfa olarak kaydedilir.
- Not arşiviniz 1 MB sınırını aşsa bile (ör. 38+ ders notu), istemci GitHub Gist'in `raw_url` akışı üzerinden tüm içeriği kayıpsız çeker.

---

## 3. Alternatif Eşitleme: Kendi HTTP Sunucunuz & Manuel Yedekleme

### Özel HTTP Sync Uç Noktası (`http-sync`)
Kendi yerel ağ sunucunuzu veya özel bir REST depolama servisini kullanmak isterseniz:
1. Bulut ayarlarından **Özel HTTP Sunucusu** seçeneğini işaretleyin.
2. `GET` ve `PUT` JSON (`SyncVault`) isteklerini kabul eden uç nokta adresini (ör. `https://sunucum.local/vault`) ve varsa Bearer Token bilgisini girin.
3. **Bağlantıyı Test Et** ile doğrulayıp eşitleyin.

### Manuel `.json` ve `.md` Yedekleme
- Tek bir notu `.md` olarak dışa aktarmak için editör araç çubuğundaki **Markdown Dışa Aktar** düğmesini kullanın.
- Tüm not defterini tek seferde yedeklemek için **Tümünü JSON Yedekle** / **JSON Yedek Yükle** seçeneklerini kullanabilirsiniz.

---

## 4. Android `.apk` Kurulumu ve Kaynak Koddan Derleme

### A) Hazır `.apk` Dosyasını Telefona Kurma
Derlenmiş kurulabilir Android paketi şu konumda bulunur:
```
android/release/defterim-debug.apk
```
1. `defterim-debug.apk` dosyasını USB, Google Drive veya yerel ağ üzerinden Android telefonunuza aktarın.
2. Dosya yöneticisinden `.apk` dosyasına dokunun.
3. Android sizden izin isterse **Ayarlar → Bu kaynaktan izin ver** (Bilinmeyen uygulamaları yükle) seçeneğini açın.
4. **Yükle** düğmesine dokunup kurulumu tamamlayın. Uygulama **Defterim** adıyla uygulama çekmecenize eklenir.

### B) Kaynak Koddan `.apk` Derleme (Windows PowerShell)
Bilgisayarınızda yalnızca **JDK 21** ve **Node.js** olması yeterlidir. `scripts/build-apk.ps1` betiği Android SDK (API 34), Build Tools `34.0.0` ve Gradle `8.7` araçlarını eksikse otomatik olarak `%LOCALAPPDATA%` altına kurar, web çıktısını `android/app/src/main/assets/public/` içine eşitler ve imzalı `.apk` üretir:

```powershell
# 1) Web bağımlılıklarını kurun ve ikonları/web paketini hazırlayın
npm install
npm run build

# 2) Android APK derleyin (gerekirse SDK ve Gradle otomatik önyüklenir)
powershell -ExecutionPolicy Bypass -File scripts/build-apk.ps1

# 3) Üretilen APK'nın ZIP, KaTeX font, imza ve manifest bütünlüğünü doğrulayın
python scripts/verify-apk.py android/release/defterim-debug.apk
```

---

## 5. LaTeX ve Arka Plan Özelleştirme İpuçları
- **Satır içi formül:** `$E = mc^2$` veya `$i \uparrow \implies \text{Kredi maliyeti } \uparrow$`
- **Blok formül:**
  ```latex
  $$\text{Hisse başına kazanç} = \frac{\text{Net kâr}}{\text{Hisse sayısı}}$$
  ```
- **Türkçe ondalık ve yüzde yazımı:** `{,}` ve `\%` doğrudan desteklenir:
  ```latex
  $$\text{Oran} = \frac{1}{5} = 0{,}20 = \%20$$
  ```
- **Kod blokları (```` ``` ````) içindeki `$` işaretleri** formül olarak işlenmez; ASCII grafik ve kodlar bozulmadan korunur.
- **Arka plan rengi:** Üst araç çubuğundaki palet simgesinden OneNote pastel tonlarını, koyu gece modunu veya özel renk seçiciyi kullanabilirsiniz. Arka plan koyulaştığında metin, tablo ve LaTeX formül rengi okunabilirlik için otomatik açılır.
