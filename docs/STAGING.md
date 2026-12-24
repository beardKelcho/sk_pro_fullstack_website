# SK Production test ortamı

`develop` dalına gönderim Vercel Preview ve ayrı bir Render servisi tarafından izlenir. GitHub staging ortamı yalnızca bu dala açıktır. Ana sunucunun Blueprint dosyası `render.yaml` bu kurulumda kullanılmaz.

1. Render üzerinde `develop` dalından **render.staging.yaml** ile ücretsiz bir Blueprint oluşturun. Servis ilk açılışta yalnızca `/api/livez` için 200 döner. `/api/readyz` ve iş işlemleri için yanıt 503 olur.
2. Atlas üzerinde ayrı `skpro_staging` veritabanını ve yalnızca bu veritabanında readWrite rolü olan `skpro_staging` kullanıcısını oluşturun. Render servisinin çıkış adreslerini Atlas erişim listesine alın. Gerçek müşteri kayıtlarını aktarmayın.
3. Render servisinde `STAGING_MONGO_URI` değerini tanımlayın. Atlas SRV adresinin yolu `/skpro_staging` olmalıdır. Parolayı URL biçiminde kodlayın. İsteğe bağlı parametreler retryWrites, w ve appName ile sınırlıdır. Üretim ortamı değişken grubunu bağlamayın. İlk boş veritabanında `admin@staging.example.com` hesabının parolasını Render'da üretilen `STAGING_INITIAL_PASSWORD` belirler. İlk oturumda parolayı değiştirin ve bu değeri devre dışı bırakın.
4. Render'ın verdiği alan adı ve `/api/readyz` çıktısındaki staging, commit ve veritabanı bağlantısını doğrulayın. Ardından `client/staging.json` dosyasındaki backend alanını HTTPS kök adresiyle güncelleyin. `/api` eklemeyin. Bu ayar herkese açıktır ve gizli bilgi içeremez.
5. `develop` gönderiminde GitHub aynı commit için Vercel önizlemesini, Render hazır olma yanıtını ve tarayıcı erişimini denetler. Kurulum tamamlanmadıysa doğrulama ve APK yükleme atlanır. `node --test scripts/staging.test.cjs` yapılandırma kontrollerini çalıştırır. Gerçek kullanıcı işlemlerini ayrı test hesabıyla deneyin.

## Dosya saklama

Staging ortamındaki yeni dosyalar, site görselleri ve medya kütüphanesi yalnızca `skpro_staging` veritabanındaki GridFS alanında saklanır. Render geçici diski yalnızca yükleme sırasında kullanılır. Önceki geçici dosyalar otomatik taşınmaz. Büyük videolar Atlas kotasını tüketir. Denemelerde küçük dosyalar kullanın ve işlemden sonra silin.

Dosya yöneticisindeki özel içerikler için oturum ve `FILE_VIEW` izni gerekir. Herkese açık site görselleri ve kütüphane dosyaları ayrı kayıtlardan sunulur. Sunucu her başlangıçta kısa bir deneme verisi yazar, geri okur ve siler. Başarılı olduğunda `/api/readyz` yanıtında `storage` alanı `verified` olur. Bu kontrol kullanıcı dosyalarını okumaz.

E-posta ve zamanlanmış görevler bu kurulumda kapalıdır.

## Harici bağlantıları kontrol etme

- Hazırlık kontrolü Vercel önizlemesini ve aynı develop sürümünde çalışan Render API, tarayıcı erişim izni ve Atlas bağlantısını doğrular. Harici hizmetlerin teslimatını kapsamaz.
- Render, yalnızca staging için `STAGING_VAPID_SEED` üretir. Sunucu her başlangıçta bu değerden aynı VAPID anahtar çiftini oluşturur. Değeri yenilerseniz tarayıcı aboneliklerini de yenilemeniz gerekir. `/api/readyz` yanıtındaki `webPush` alanı anahtar çiftinin varlığını belirtir. `/api/push/vapid-key` yalnızca açık anahtarı döndürür. Telefon bildirimi için tarayıcı izni ve cihaz aboneliği gereklidir.
- Takvim ayarları için Google ve Outlook sağlayıcılarında ayrı test uygulamaları kullanın. Sunucuda `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `OUTLOOK_CLIENT_ID` ve `OUTLOOK_CLIENT_SECRET` tanımlayın. Varsayılan dönüş adresi iki sağlayıcı için de staging ön yüzündeki `/admin/calendar/settings/` adresidir. Entegrasyonlar sayfasının sağlayıcıya özel geri dönüşleri ayrıdır.
- Uygulama e-postaları `SMTP_PASSWORD` veya `SMTP_PASS` okur. İkisi de tanımlıysa `SMTP_PASSWORD` kullanılır. Staging ortak bir hesaptan gerçek e-posta göndermez.
- Webhook test düğmesi alıcıya hemen istek yapar. Otomatik gönderimler zamanlanmış görevlerin çalıştığı ortamlarda işlenir. Projenin elle veya otomatik kapanışı, yalnızca gerçek durum değiştiğinde ilgili aboneler için kayıt üretir. Alıcı, aynı teslimat kimliğiyle gelen tekrarları bir kez işlemelidir.
