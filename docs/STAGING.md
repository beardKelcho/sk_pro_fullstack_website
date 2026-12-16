# SK Production test ortamı

`develop` dalına gönderim Vercel Preview ve ayrı bir Render servisi tarafından izlenir. GitHub staging ortamı yalnızca bu dala açıktır. Ana sunucunun Blueprint dosyası `render.yaml` bu kurulumda kullanılmaz.

1. Render üzerinde `develop` dalından **render.staging.yaml** ile ücretsiz bir Blueprint oluşturun. Servis ilk açılışta yalnızca `/api/livez` için 200 döner. `/api/readyz` ve iş işlemleri için yanıt 503 olur.
2. Atlas üzerinde ayrı `skpro_staging` veritabanını ve yalnızca bu veritabanında readWrite rolü olan `skpro_staging` kullanıcısını oluşturun. Render servisinin çıkış adreslerini Atlas erişim listesine alın. Gerçek müşteri kayıtlarını aktarmayın.
3. Render servisinde `STAGING_MONGO_URI` değerini tanımlayın. Atlas SRV adresinin yolu `/skpro_staging` olmalıdır. Parolayı URL biçiminde kodlayın. İsteğe bağlı parametreler retryWrites, w ve appName ile sınırlıdır. Üretim ortamı değişken grubunu bağlamayın. İlk boş veritabanında `admin@staging.example.com` hesabının parolasını Render'da üretilen `STAGING_INITIAL_PASSWORD` belirler. İlk oturumda parolayı değiştirin ve bu değeri devre dışı bırakın.
4. Render'ın verdiği alan adı ve `/api/readyz` çıktısındaki staging, commit ve veritabanı bağlantısını doğrulayın. Ardından `client/staging.json` dosyasındaki backend alanını HTTPS kök adresiyle güncelleyin. `/api` eklemeyin. Bu ayar herkese açıktır ve gizli bilgi içeremez.
5. `develop` gönderiminde GitHub aynı commit için Vercel önizlemesini, Render hazır olma yanıtını ve tarayıcı erişimini denetler. Kurulum tamamlanmadıysa doğrulama ve APK yükleme atlanır. `node --test scripts/staging.test.cjs` yapılandırma kontrollerini çalıştırır. Gerçek kullanıcı işlemlerini ayrı test hesabıyla deneyin.

Atlas kayıtları kalıcıdır. Ücretsiz Render servisinin yerel dosyaları yeniden başlatma veya dağıtımda silinebilir. Kalıcı medya için ayrı depolama gerekir. E-posta ve zamanlanmış görevler bu kurulumda kapalıdır.
