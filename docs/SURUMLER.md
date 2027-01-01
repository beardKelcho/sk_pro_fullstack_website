# SK Production sürümleri

Web sitesi, yönetim paneli, sunucu, Windows, macOS, Android ve iOS aynı ürün sürümünü kullanır. [Kök package.json](../package.json) içindeki `version` hedef sürümü, `mobileBuild` mobil paketlerin ortak derleme sayacını belirler. Yayımlanan sürümü [GitHub Releases](https://github.com/beardKelcho/sk_pro_fullstack_website/releases/latest) gösterir.

## Hangi numara ne anlama geliyor?

- Örneğin `v22.2.0` bütün ürün için tek Git etiketidir. Windows ve macOS dosyaları aynı sürümün altında yer alır. Mobil mağazalarda müşterinin gördüğü sürüm de `22.2.0` olur.
- Android `versionCode` ve iOS `CFBundleVersion` ortak mobil sayacı kullanır. Mağazaya yeniden yükleme gerektiğinde sayacı artırın. İlk mağaza yüklemesinden önce daha önce kullanılmış numaraları kontrol edin.
- `develop` bir sonraki sürümün deneme ortamıdır. Birden fazla deneme aynı hedef numarayı kullanabilir. Android deneme paketinin adında sürüm, sayaç ve kısa Git kimliği bulunur. Bu APK staging sunucusunu kullanır ve mağazaya yüklenmez.
- API protokolü `v1` olarak kalır. Ürünün sürümü `GET /api/` yanıtında, panelin yan menüsünde ve Expo giriş ekranında görülebilir.

## Geliştirme sırasında

Proje kökünde `npm run release:check` ile sürümleri doğrulayın. Yeni bir sürüm döngüsüne başlarken aşağıdaki komutlardan yalnızca birini çalıştırın. Her commit için tekrarlamayın.

| Amaç | Komut | 22.2.0 üzerinden örnek |
| --- | --- | --- |
| Hata düzeltmesi | `npm run release:prepare -- patch` | 22.2.1 |
| Uyumlu yeni özellik | `npm run release:prepare -- minor` | 22.3.0 |
| Uyumsuz büyük değişiklik | `npm run release:prepare -- major` | 23.0.0 |
| Aynı mobil sürümü tekrar paketleme | `npm run release:prepare -- build` | 22.2.0, sayaç bir artar |

Komut dört paketi, kilit dosyalarını, Expo, Gradle ve Xcode ayarlarını eşler. Her seçenekte sayaç bir artar. Değişiklikler yerel dosyalarda kalır. `npm run release:test` ve `npm run release:check` çalıştırıp farkları inceleyin. Değişiklikleri birlikte commit edin.

## Yayın gününde

1. Onaylanan sürümü her zamanki canlıya geçiş süreciyle yayınlayın. Web dağıtımı tek başına ürün etiketi oluşturmaz. Eski tarihli dağıtım etiketleri geçmişi korumak için yerinde durur.
2. Canlı web, API ve yönetim panelini doğrulayın. GitHub'da doğrulanan `main` commit'ini ve sürüm numarasını karşılaştırın.
3. **Yalnızca masaüstü dağıtımına da onay verildiğinde** aynı commit için `vX.Y.Z` biçiminde tek açıklamalı etiket oluşturun ve yalnızca bu etiketi gönderin. Bu işlem Windows ve macOS yayın işlerini başlatır. Etiket ile paket sürümü uyuşmalı ve etiket o sıradaki `main` ucunu göstermelidir.
4. GitHub'daki sürüm sayfasında iki platformun paketlerini ve güncelleme dosyalarını kontrol edin. Taslaksa doğrulama sonrası yayınlayın. Mobil imzalama ve mağaza yayını ayrı işlemlerdir. İmzalı paketleri aynı etiketteki koddan üretin.
5. Yayımlanmış etiketi taşımayın. Yeni bir ürün düzeltmesi için `patch` kullanın. Sadece mobil paketi yeniden derlediğinizde yeni bir masaüstü etiketi oluşturmayın. Kullanılan commit ve sayacı sürüm notlarına kaydedin.
