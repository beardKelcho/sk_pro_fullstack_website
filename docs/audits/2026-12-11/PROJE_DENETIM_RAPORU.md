# SK Production — kapsamlı proje denetimi

Tarih: **11 Aralık 2026** · İncelenen checkout: **e97d82c** · Uygulama sürümü: **22.1.4**

## Sonuç

Proje derleniyor ve temel yönetim akışlarının önemli bir bölümü çalışıyor. Ancak **“bütün modüller ve butonlar doğru çalışıyor” denemez**. Gerçek stok kaybına yol açan bir işlem, mobilde gönderilmeden silinen çevrimdışı kayıtlar, çalışmayan raporlar, eksik şifre sıfırlama ve birden fazla arayüz–API uyumsuzluğu doğrulandı. Bu sorunlar giderilmeden envanter ve mobil senkronizasyon akışlarını güvenilir kabul etmek doğru olmaz.

Bu çalışma bir **tespit ve doğrulama denetimidir**. Uygulama kaynak kodu düzeltilmedi. Çalıştırma ve veri değiştiren kontroller geçici MongoDB replica set üzerinde, sentetik kullanıcı ve kayıtlarla yapıldı. Canlı veritabanında işlem yapılmadı; gerçek SMTP/OAuth/bulut depolama teslimatları denenmedi. Kalıcı çıktılar bu rapor ve yanındaki `evidence.json` dosyasıdır.

Kanıt türleri: **Çalıştırıldı** = yerel API/modül kontrolü; **UI** = tarayıcıda gözlendi; **Kod** = kaynak akışı incelendi; **Koşullu** = veri veya dağıtım ayarına bağlı.

Öncelikler: **P1** = veri bütünlüğü, temel iş akışı veya sürüm yayınını etkileyen yüksek öncelik; **P2** = belirli işlevi bozan hata; **P3** = bakım/dokümantasyon. Güvenlik paketlerinin “critical” sınıfı bu iş önceliklerinden ayrıdır.

## Doğrulama özeti

| Kontrol | Sonuç | Ne anlama geliyor? |
|---|---|---|
| Client/server TypeScript | Geçti | Derleme türleri tutarlı; iş davranışını garanti etmez. |
| Mobil TypeScript | Geçti | API sözleşmesi hatalarını yakalamamış. |
| Client/server lint | Geçti | Statik kurallar temiz. |
| Client/server build | Geçti | Web static export ve API derleniyor. Native paketleme ayrıca doğrulanmadı. |
| Client Jest | 28 suite, 196 test geçti; komut başarısız | Branch coverage %4,91; gerekli %5 altında. Satır kapsamı %7,03. |
| Server Jest | 25 suite, 110 test geçti | Satır kapsamı %17,06. Coverage eşikleri sıfır. |
| İlk Cypress grubu | 24 test: 20 geçti, 4 başarısız | Temel yönetici, görev, ekipman ve profil senaryoları dahil. |
| Geniş Cypress grubu | 135 test: 84 geçti, 44 başarısız, 7 atlandı | 24 ek dosya; başarısızlıklar doğrudan 44 ürün hatası anlamına gelmez. |
| Toplam ilk tarayıcı taraması | **159 test: 104 geçti, 48 başarısız, 7 atlandı** | Aşağıdaki test güvenilirliği sınırlamalarıyla okunmalı. |
| Normal web kimliğiyle hedefli tekrar | **13 test: 12 geçti, 1 başarısız** | Smoke 5/5, responsive 6/6; accessibility 1/2, ana sayfa axe kontrolü zaman aşımı. İlk koşunun yerine tam 159 test yeniden çalıştırılmadı. |
| API kontrolleri | Listeleme, sentetik CRUD, stok atama/iade, rapor, import, origin ve yetki kontrolleri | Ayrıntılı HTTP sonuçları `evidence.json` içinde. |
| Mobil çevrimdışı modül | 1 kuyruk kaydı → 0; ağ isteği 0 | Gerçek kaynak modülü, taklit AsyncStorage/NetInfo ile çalıştırıldı. |

API denemelerindeki her başarısız beklenti ürün hatası değildir: örneğin tarih parametresiz takvim isteği 400 döndü; `startDate/endDate` ile 200 doğrulandı. Müşteri arama API’sinin parametreleri yok sayması gözlendi, ancak etkin müşteri listesi aramayı tarayıcıda yaptığından bunu “ekrandaki arama çalışmıyor” şeklinde yorumlamadım.

## Öncelikli bulgular

### D01 — P1: Kasa QR işlemi hata verdiği halde stok eksiliyor

**Çalıştırıldı + Kod.** Stok 10, kasa içeriği 2 adet. `POST /api/cases/process-qr` ilk çağrıda 500 döndü; stok **8**, kasa hâlâ `PENDING`. Aynı kod yeniden okutulduğunda yine 500; stok **6**. Kullanıcı hata gördüğü için tekrar denedikçe stok kaybediyor.

Önce `equip.quantity` azaltılıp kaydediliyor. Ardından `InventoryLog.create` çağrısı modele uygun olmayan `type: 'OUT'` ve `quantity` alanlarını gönderiyor; zorunlu `action` eksik. İşlem transaction içinde değil. Kaynak: [server/src/controllers/case.controller.ts:195](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/server/src/controllers/case.controller.ts#L195), [server/src/models/InventoryLog.ts:29](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/server/src/models/InventoryLog.ts#L29).

**Düzeltme ve kabul koşulu:** Stok, proje, kasa ve log tek transaction içinde değişmeli; doğru alanlar kullanılmalı; aynı kasa ikinci kez işlendiğinde etkisiz veya açıkça reddedilen işlem olmalı. Log yazımı başarısızsa stok değişmemeli. Yetersiz stok ve çok kalemli kısmi başarısızlık ayrıca sınanmalı.

### D02 — P1: Mobil çevrimdışı kayıtlar gönderilmeden siliniyor

**Çalıştırıldı + Kod; fiziksel cihazda denenmedi.** `syncQueue()` yalnızca log yazıp `removeFromQueue()` çağırıyor; HTTP isteği yok. Ağ geri geldiğinde AuthContext bu fonksiyonu çağırıyor. Kaynak modülü çalıştırıldığında kuyruk uzunluğu **1 → 0**, ağ isteği **0** oldu. Kaynak: [mobile/src/services/offlineService.ts:170](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/mobile/src/services/offlineService.ts#L170), [mobile/src/auth/AuthContext.tsx:101](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/mobile/src/auth/AuthContext.tsx#L101).

**Kabul koşulu:** Kayıt ancak sunucu başarı cevabı verdikten sonra silinmeli; bağlantı hatasında korunmalı; retry sayısı kalıcı tutulmalı; tekrar gönderim aynı kaydı iki kez oluşturmamalı.

### D03 — P1: PDF raporları ve proje Excel raporu çalışmıyor

**Çalıştırıldı + UI + Kod.** Envanter PDF indirme 500 döndü; arayüzde “Envanter raporu indirilemedi” bildirimi görüldü. `doc.autoTable is not a function` hatası var: kurulu `jspdf-autotable` kullanım biçimi ile kod uyuşmuyor. Proje PDF/Excel raporları kayıt bulunan veritabanında `populate('customer')` nedeniyle 500 veriyor; modelde alan `client`. Envanter Excel isteği 200 döndü; bu bütün hücrelerin içerik doğrulaması anlamına gelmiyor. Kaynak: [server/src/services/report.service.ts:58](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/server/src/services/report.service.ts#L58), [server/src/services/report.service.ts:137](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/server/src/services/report.service.ts#L137), [server/src/services/report.service.ts:150](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/server/src/services/report.service.ts#L150).

**Kabul koşulu:** Boş ve dolu veriyle her rapor formatı açılmalı; müşteri/kategori adları, Türkçe karakterler ve toplamlar doğrulanmalı.

### D04 — P1: Otomatik rapor zamanlama tamamlanmamış

**Kod.** Zamanlanmış görevde gerçek rapor üretimi yerine placeholder var. E-posta, karşılığı bulunmayan `/api/reports/{scheduleId}` bağlantısını oluşturuyor. `cron.schedule()` görev referansı saklanmıyor; güncellemede yeni görev başlatılırken eskisi durdurulmuyor, pasife alma/silmede de mevcut görev iptal edilmiyor. Başlangıçta aktif görevleri yükleme çağrısı mevcut; eksik olan yaşam döngüsü ve gerçek rapor üretimi. Kaynak: [server/src/controllers/reportSchedule.controller.ts:163](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/server/src/controllers/reportSchedule.controller.ts#L163), [server/src/controllers/reportSchedule.controller.ts:283](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/server/src/controllers/reportSchedule.controller.ts#L283), [server/src/utils/scheduledTasks.ts:300](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/server/src/utils/scheduledTasks.ts#L300).

**Kabul koşulu:** Gerçek dosya oluşturulmalı; indirme yetkili ve geçerli olmalı; düzenleme tek cron bırakmalı; pasife alma/silme sonraki gönderimleri durdurmalı. Gerçek e-posta gönderilmedi.

### D05 — P1: QR alanı dolu toplu ekipmanın kısmi ataması başarısız

**Çalıştırıldı + Kod; koşullu.** `trackingType=BULK`, `quantity=10`, dolu ve benzersiz `qrCode` olan kayıttan 2 adet projeye atamada 500 ve `E11000 qrCode_1` oluştu. Klonlama `qrCode` alanını koruduğu için benzersizlik çakışıyor. Bu işlemde transaction geri alındı; D01’deki gibi stok kaybı gözlenmedi. QR alanı boş toplu ekipman ile seri takipli ekipmanın atama/iadesi geçti. Ekranda basılan her QR etiketi veritabanındaki `qrCode` alanını doldurmadığından hata bütün QR etiketlerine genellenmemeli. Kaynak: [server/src/controllers/inventory.controller.ts:376](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/server/src/controllers/inventory.controller.ts#L376).

**Kabul koşulu:** Bölünen stok kayıtlarının benzersiz kimlikleri doğru üretilmeli; atama ve kısmi iade sonrası toplam miktar korunmalı.

### D06 — P1: “Şifremi unuttum” ekranının API karşılığı yok

**Çalıştırıldı + Kod.** Form `/auth/forgot-password` çağırıyor; API 404 dönüyor. Auth router’da sıfırlama akışı yok. Ayrıca oturumsuz kullanıcı login ekranındaki bağlantıya tıklayınca tekrar login ekranında kalıyor: admin layout ve ProtectedRoute yalnızca `/admin` ile `/admin/login` yollarını herkese açık kabul ediyor. Dolayısıyla sıfırlama sayfası da oturum kontrolüne takılıyor. Kaynak: [client/src/components/admin/auth/ForgotPasswordPageClient.tsx:35](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/client/src/components/admin/auth/ForgotPasswordPageClient.tsx#L35), [client/src/services/api/auth.ts:13](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/client/src/services/api/auth.ts#L13), [server/src/routes/auth.routes.ts:1](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/server/src/routes/auth.routes.ts#L1).

**Kabul koşulu:** Sıfırlama sayfası oturumsuz erişilebilir olmalı; tek kullanımlık ve süreli sıfırlama belirteci, tamamlama endpoint’i ve ekranı birlikte uygulanıp test edilmeli; başarı mesajı gerçek iş akışıyla eşleşmeli.

### D07 — P2: Genel arama sonuçları yanlış detay adresine gidiyor

**Çalıştırıldı + Kod.** Sonuç tıklaması `/admin/projects/view/{id}` oluşturuyor; mevcut sayfa `/admin/projects/view/?id={id}`. Üretilen adres HTTP **404** döndü. Aynı üretim ekipman, görev, müşteri ve kullanıcı yollarına da uygulanıyor. Kaynak: [client/src/components/admin/GlobalSearch.tsx:36](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/client/src/components/admin/GlobalSearch.tsx#L36), [client/src/components/admin/GlobalSearch.tsx:106](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/client/src/components/admin/GlobalSearch.tsx#L106).

**Kabul koşulu:** Her sonuç tipi mevcut sayfaya doğru ID ile gitmeli; bakım için de geçerli hedef seçilmeli.

### D08 — P2: Bildirimleri okundu yapma isteği CORS tarafından engelleniyor

**Çalıştırıldı + UI + Kod; farklı origin dağıtımında.** Client `PATCH` gönderiyor fakat API’nin izin verdiği yöntemler arasında `PATCH` yok. Preflight 204 dönse de `Access-Control-Allow-Methods` listesinde bu yöntem bulunmuyor. Doğrudan HTTP PATCH 200; tarayıcıdaki “Tümünü Okundu İşaretle” denemesinde hata kaydı oluştu ve okunmamış sayaç **1** kaldı. Yeni görev bildiriminin canlı olarak gelmesi ise doğrulandı. Aynı ayar diğer PATCH kullanan ekranları da etkileyebilir. Kaynak: [server/src/index.ts:71](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/server/src/index.ts#L71), [client/src/services/notificationService.ts:67](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/client/src/services/notificationService.ts#L67).

**Kabul koşulu:** İzinli origin’den PATCH preflight ve gerçek istek geçmeli; tekli/tümünü okundu işlemleri yenileme sonrasında da kalıcı görünmeli.

### D09 — P2: İkinci müşteri ekranında görüntüle/düzenle/sil bozuk

**UI + Kod.** `/admin/clients` yanında `/admin/customers` da var. İkinci ekran `_id` dönen kaydı `id` olarak kullanıyor. Gerçek sentetik kayıt için tarayıcıdaki bağlantılar `/admin/customers/view/?id=undefined` ve `/admin/customers/edit/?id=undefined` oldu. Ayrıca `customers/view` sayfası yok. Silmede aynı boş ID guard nedeniyle işlem başlamıyor; silme düğmesiyle gerçek veri silinmedi. Bu bulgu etkin `/admin/clients` ekranının bütün CRUD işlemlerinin bozuk olduğu anlamına gelmiyor. Kaynak: [client/src/components/admin/customers/CustomerListPageClient.tsx:40](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/client/src/components/admin/customers/CustomerListPageClient.tsx#L40), [client/src/components/admin/customers/CustomerListPageClient.tsx:69](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/client/src/components/admin/customers/CustomerListPageClient.tsx#L69), [client/src/components/admin/customers/CustomerListPageClient.tsx:286](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/client/src/components/admin/customers/CustomerListPageClient.tsx#L286).

**Kabul koşulu:** Tek müşteri ekranı/sözleşmesi kullanılmalı veya iki ekran da aynı ID ve detay yollarına bağlanmalı.

### D10 — P2: Müşteri formundaki bazı bilgiler saklanmıyor; dışa aktarma bağlantısı yanlış

**Çalıştırıldı + Kod.** Yetkili kişi, sektör ve durum alanlarının bir kısmı submit payload’ına konmuyor; `notes`, `taxNumber`, `industry`, `status` gibi alanlar Client modelinde yok. API güncellemesi 200 dönmesine rağmen sonraki okumada bu ek alanlar yok. Etkin liste sektörü “Diğer”, durumu “Active”, proje sayısını **0** olarak sabitliyor; bunlar gerçek kayıt bilgisi değil. “Dışa Aktar” `/export/clients` çağırıyor ve **404** alıyor; mevcut genel CSV yolu `/export?type=clients&format=csv` çalışıyor. Kaynak: [client/src/components/admin/clients/AddClientPageClient.tsx:148](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/client/src/components/admin/clients/AddClientPageClient.tsx#L148), [client/src/components/admin/clients/ClientListPageClient.tsx:64](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/client/src/components/admin/clients/ClientListPageClient.tsx#L64), [client/src/components/admin/clients/ClientListPageClient.tsx:136](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/client/src/components/admin/clients/ClientListPageClient.tsx#L136), [server/src/models/Client.ts:21](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/server/src/models/Client.ts#L21).

**Kabul koşulu:** Görünen ve düzenlenebilen her alanın kalıcılığı net olmalı; sahte sabitler kaldırılmalı; kaydet–yenile ve CSV içerik kontrolleri yapılmalı.

### D11 — P2: Kullanıcı telefon/adres düzenlemesi sessizce kayboluyor

**Çalıştırıldı + Kod.** Yeni kullanıcının telefonu/adresi kaydediliyor; düzenlemede servis bu alanları işlemiyor. API’ye yeni telefon ve `After` adresi gönderildi; **200** cevabında eski telefon ve `Before` adresi kaldı. Kaynak: [server/src/services/user.service.ts:167](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/server/src/services/user.service.ts#L167).

**Kabul koşulu:** Telefon ve adres create/update sözleşmelerinde tutarlı olmalı; ekrandan değiştirip yeniden açınca yeni değerler görünmeli.

### D12 — P1: İçe aktarmada dosya ve model sözleşmeleri uyuşmuyor

**Çalıştırıldı + Kod; depolamaya bağlı alt durumlar var.** Arayüz CSV kabul ediyor fakat ortak upload filtresi CSV’yi reddediyor; kendi CSV dışa aktarımını geri yükleme **500** ile sonuçlandı. `STORAGE_TYPE=local` altında XLSX diske yazılıyor; parser `file.buffer` beklediğinden indirilen XLSX şablonu yüklenince **500** döndü. Ayrıca envanter mapping’i eski `type` alanını kullanıyor; kategori, takip türü ve miktar eşlemesi eksik, konum metnini ObjectId’ye çözmüyor. Bu ikinci katman dosya okuma düzeltildikten sonra ayrıca doğrulanmalı. Kaynak: [server/src/middleware/upload.middleware.ts:18](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/server/src/middleware/upload.middleware.ts#L18), [server/src/controllers/import.controller.ts:17](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/server/src/controllers/import.controller.ts#L17), [server/src/controllers/import.controller.ts:76](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/server/src/controllers/import.controller.ts#L76).

**Kabul koşulu:** Her ilan edilen format ve desteklenen storage modu için şablondan gerçek kayıt oluşmalı; export→import alan/miktar kaybetmemeli; satır hatası 500 yerine anlaşılır sonuç vermeli.

### D13 — P1: Expo mobil ekipman ekranı mevcut olmayan API’yi kullanıyor

**Çalıştırıldı + Kod; fiziksel cihazda denenmedi.** Mobil liste/detay/düzenleme `/equipment` çağırıyor; sunucudaki kaynak `/inventory/items`. Eski yol **404** döndü. Yanıt biçimleri de farklı (`equipment` ile `data`). Kaynak: [mobile/src/api/equipment.ts:59](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/mobile/src/api/equipment.ts#L59), [server/src/routes/inventory.routes.ts:22](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/server/src/routes/inventory.routes.ts#L22).

**Kabul koşulu:** Mobil adaptör gerçek envanter endpoint, alan ve yanıtlarını kullanmalı; liste, detay, filtre ve güncelleme aynı sunucuya karşı sınanmalı.

### D14 — P1: Mobil 2FA girişi sunucuyla uyumsuz

**Çalıştırıldı + Kod.** Mobil `email/token/backupCode` gönderiyor; güncel backend `challengeToken` istiyor. Mobil biçimindeki istek **400**, “challengeToken ve doğrulama kodu gereklidir” döndü. AuthContext giriş yanıtından challenge’ı taşımıyor. Web login ile aynı sorun varsayılmadı. Kaynak: [mobile/src/api/auth.ts:13](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/mobile/src/api/auth.ts#L13), [mobile/src/auth/AuthContext.tsx:116](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/mobile/src/auth/AuthContext.tsx#L116), [server/src/controllers/twoFactor.controller.ts:323](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/server/src/controllers/twoFactor.controller.ts#L323).

**Kabul koşulu:** Challenge mobil akışta taşınmalı; OTP, yedek kod, süresi dolmuş challenge ve tekrar kullanım senaryoları denenmeli.

### D15 — P2: Mobil push kaydı Web Push sözleşmesine uymuyor

**Çalıştırıldı + Kod.** Expo token’ı Web Push endpoint’i gibi gönderiliyor; `p256dh/auth` boş. Sunucu bu alanları zorunlu tuttuğundan kayıt **400**. Backend web-push gönderimi Expo token teslimatı sağlamıyor. Kaynak: [mobile/src/services/notificationService.ts:71](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/mobile/src/services/notificationService.ts#L71).

**Kabul koşulu:** Expo ve Web Push abonelikleri ayrılmalı; gerçek cihazda kayıt, izin reddi, token yenileme ve bildirim teslimi doğrulanmalı.

### D16 — P1: Paketlenmiş masaüstü/mobil origin izinleri eksik

**Çalıştırıldı + Kod + Koşullu.** Electron prod URL’si `app://-/admin/login`; varsayılan whitelist `app://.`. Preflight: `app://-` **500**, `app://.` **204**. Capacitor’un `capacitor://localhost`, `http://localhost`, `https://localhost` origin’leri de incelenen ayarda reddedildi. Canlı ortamın ek CORS ayarı bunu değiştirebilir; kurulu native paketler çalıştırılmadı. Kaynak: [client/electron/main.js:83](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/client/electron/main.js#L83), [server/src/config/clientOrigins.ts:41](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/server/src/config/clientOrigins.ts#L41).

**Kabul koşulu:** Gerçek paket origin’leri açıkça ve dar kapsamla izinli olmalı; kurulu uygulamada login/refresh/API/oturum kapatma sınanmalı.

### D17 — P2: Boş kurulumda Hakkımızda CMS isteği 500 dönüyor

**Çalıştırıldı + Kod; boş veri koşulunda.** Default About verisi `imageUrl: ''`; model bu alanı zorunlu tutuyor. GET sırasında default kayıt oluşturulmaya çalışılırken validasyon hatası oluştu. Mevcut içerikle doldurulmuş üretim verisinin aynı hatayı verdiği iddia edilmiyor. Kaynak: [server/src/controllers/cms.controller.ts:7](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/server/src/controllers/cms.controller.ts#L7), [server/src/models/About.ts:41](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/server/src/models/About.ts#L41).

**Kabul koşulu:** Sıfır veritabanıyla CMS açılmalı; default içerik model kurallarına uymalı veya eksik kayıt güvenle temsil edilmeli.

### D18 — P2: Özel yetkiler ile bazı API rol kontrolleri uyuşmuyor

**Çalıştırıldı + Kod.** `client:create` verilen teknisyenin müşteri oluşturma isteği **403**; ilgili router yalnızca proje yöneticisi rolünü kontrol ediyor. Envanter yazma uçlarında da rol kilidi bulunuyor. Import router `admin/manager` küçük harflerini kullanıyor; sistemdeki rollerle uyuşmuyor (admin/firma sahibi bypass ayrı). Bu, yetki verildiği halde butonun işlem yapamamasına yol açabilir. Kaynak: [server/src/routes/client.routes.ts:12](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/server/src/routes/client.routes.ts#L12), [server/src/routes/inventory.routes.ts:12](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/server/src/routes/inventory.routes.ts#L12), [server/src/routes/import.routes.ts:14](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/server/src/routes/import.routes.ts#L14), [server/src/middleware/auth.middleware.ts:112](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/server/src/middleware/auth.middleware.ts#L112).

**Kabul koşulu:** Arayüz ve API aynı izin modelini kullanmalı; rol × özel izin × endpoint matrisiyle olumlu/olumsuz test yapılmalı.

### D19 — P1: Testlerin yeşil olması mevcut haliyle yeterli güvence vermiyor

**Çalıştırıldı + Kod.** Client test ayarı servis ve sayfa test klasörlerini ve bazı bileşen testlerini hariç tutuyor. Server coverage eşikleri 0. CI yalnızca smoke Cypress dosyasını çalıştırıyor. Cypress global `uncaught:exception` handler’ı bütün yakalanmamış hataları yutuyor. Bazı testler kayıt yoksa asıl işlemi yapmadan geçiyor; bazıları yalnızca modal/button varlığını veya mock yanıtı kontrol ediyor. Accessibility testleri `skipFailures=true` kullanıyor. Kaynak: [client/jest.config.js:29](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/client/jest.config.js#L29), [server/jest.config.js:20](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/server/jest.config.js#L20), [client/cypress/support/e2e.ts:24](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/client/cypress/support/e2e.ts#L24), [.github/workflows/ci.yml:186](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/.github/workflows/ci.yml#L186), [client/cypress/e2e/accessibility.cy.ts:65](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/client/cypress/e2e/accessibility.cy.ts#L65).

Somut test altyapısı sorunları: eksik `sse-response.json` fixture’ı; Cypress zincirinde geçersiz `.or()` çağrısı; eski seçiciler; veri hazırlanmayan galeri/düzenleme testleri. Electron user-agent’ı ana sayfayı admin girişine yönlendiriyor; ilk responsive testleri bu yüzden yanlış ekranı kontrol etmiş. Normal web user-agent ile tekrarda smoke 5/5 ve responsive 6/6 geçti. Accessibility 1/2; ana sayfada axe promise 10 saniye zaman aşımına uğradı. Bu hata doğrulanmış erişilebilirlik ihlali değildir; geçen testte de skipFailures açık olduğundan WCAG uygunluğu onaylanmış sayılmaz. Takvim içe aktarma penceresinin İptal düğmesi manuel kontrolde doğru çalıştı; otomatik başarısızlık bu düğme için doğrulanmış ürün hatası sayılmadı.

**Kabul koşulu:** Kritik senaryolar gerçek API ve deterministik fixture ile CI’a alınmalı; hatalar genel olarak bastırılmamalı; ürün hatası ve test altyapısı hatası ayrı raporlanmalı; coverage ölçümü düzenli zorunlu hale gelmeli.

### D20 — P1: Üretim bağımlılıklarında yüksek önem dereceli güvenlik uyarıları var

**Çalıştırıldı.** `npm audit --omit=dev --json` çıktıları:

| Paket grubu | Critical | High | Moderate | Low | Toplam etkilenen paket girdisi |
|---|---:|---:|---:|---:|---:|
| Client | 5 | 13 | 16 | 1 | 35 |
| Server | 3 | 22 | 26 | 1 | 52 |
| Mobil | 3 | 21 | 39 | 1 | 64 |

Bunlar registry’nin bu tarihte kurulu bağımlılık ağacına verdiği sonuçlardır; toplamlar birbirinden bağımsız açık sayısı değildir ve projeler arasında tekrarlar olabilir. Her uyarının bu dağıtımda sömürülebilir olduğu doğrulanmadı. Örneğin static export kullanılan web dağıtımı ile Next sunucu özelliğine bağlı bir uyarının erişilebilirliği farklıdır. Doğrudan etkilenen paket listesi `evidence.json` içinde.

**Kabul koşulu:** Önce doğrudan bağımlılıklar ve erişilebilir kod yolları incelenmeli; kontrollü güncelleme sonrası build, sözleşme ve kritik iş akışı testleri çalıştırılmalı. Otomatik `audit fix --force` uygulanmadı.

### D21 — P3: Proje dokümantasyonu sürüm ve teknoloji bakımından geride

**Kod/doküman.** README 2.0.1 ve Next.js 14 diyor; uygulama 22.1.4 ve incelenen build Next.js 15.5.15. Kurulum, desteklenen modüller ve yayın hazır olma açıklamaları gerçek durumla eşleştirilmeli. Kaynak: [README.md:3](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/README.md#L3), [README.md:50](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/README.md#L50).

### D22 — P2: Sol menüdeki “Çıkış Yap” düğmesi hiçbir işlem yapmıyor

**UI + Kod.** Sol menüdeki düğmeye tıklandı; sayfa ve oturum değişmedi. `AdminSidebar` içindeki düğmenin `onClick` bağlantısı yok. Profil menüsündeki ayrı çıkış düğmesinde ise logout çağrısı var; bu düğme elle denendi ve giriş ekranına dönüş doğrulandı. Kullanıcı sol menüden çıkış yaptığını düşünürken oturumu açık bırakabilir. Kaynak: [client/src/components/admin/AdminSidebar.tsx:421](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/client/src/components/admin/AdminSidebar.tsx#L421), [client/src/components/admin/AdminHeader.tsx:225](https://github.com/beardKelcho/sk_pro_fullstack_website/blob/e97d82c94ed2f70aa53e35d209fcbff39fb1d56e/client/src/components/admin/AdminHeader.tsx#L225).

**Kabul koşulu:** İki çıkış düğmesi de aynı logout işlemini çağırmalı; sunucu oturumu ve istemci kimliği temizlenmeli; geri/yenile ile korumalı sayfa yeniden açılamamalı.

## Çalıştığı doğrulanan alanlar ve sınırları

| Alan | Geçen kontrol | Kalan sınır / bilinen eksik |
|---|---|---|
| Web giriş ve dashboard | Sentetik admin girişi, profil, istatistik/grafik API’leri, dashboard görünümü | Şifre sıfırlama eksik; native/2FA ayrı değerlendirilmeli. |
| Proje | Oluşturma/listeleme; filtre sorgusunu gönderen UI testleri | Rapor, arama detay linki ve kasa akışı bozuk; bütün proje yaşam döngüsü sertifikası değil. |
| Envanter | Kategori/konum/kayıt oluşturma; QR alanı boş BULK atama/iade; seri takipli atama/iade | Kasa stok kaybı, QR alanı dolu bölme, import ve mobil sözleşme sorunları. |
| Görev | Oluşturma, durum güncelleme ve tekrar okuma; listede filtre testleri | Çevrimdışı mobil işlemler güvenilir değil. |
| Bakım | Bakım kaydı oluşturma, liste API’si, mevcut UI testleri | Tam bakım–envanter yaşam döngüsü ve otomatik hatırlatma teslimatı ayrıca gerekli. |
| Müşteri | Ana alanlarla create/get/update; etkin listede yerel arama kodu | Alan kaybı, ikinci ekran, export yolu ve özel yetki uyumsuzluğu. |
| Takvim | Tarih aralığı ile etkinlik API’si; ay/hafta/gün ve checkbox testleri; import penceresi aç/kapat | Gerçek Google/Microsoft OAuth ve ICS veri içeriğinin round-trip kontrolü yapılmadı. |
| Bildirim | Listeleme; canlı görev bildiriminin ulaşması; doğrudan API read-all | Tarayıcı PATCH başarısız; mobil push uyumsuz. |
| Genel CSV dışa aktarma | inventory/projects/clients/tasks/maintenance uçları 200 | Tüm dosya hücrelerinin doğruluğu ve tekrar içe aktarım garanti değil. |
| CMS/medya/site | Liste API’leri; site-content UI testleri | Boş About ilk kurulum hatası; gerçek Cloudinary/S3 yükleme-silme sınanmadı. |
| RBAC, analytics, e-posta şablonları, webhook ekranları | İlgili mevcut Cypress dosyaları geçti; liste uçları yanıt verdi | Uçtan uca her rol/teslimat/entegrasyon çalışıyor anlamına gelmez. |
| Oturumlar, monitoring, audit, sürüm geçmişi | API listelemeleri; kısmi UI kontrolleri | Başarısız testlerin fixture/seçici düzeltmesi ve gerçek revoke/rollback/health davranış testleri gerekli. |

## Düzeltme sırası

1. **Veriyi koru:** D01 kasa transaction/idempotency, D02 offline gönderim, D05 stok bölme. Bu senaryolar için önce başarısızlığı yakalayan test ekle.
2. **Temel işlemleri tamamla:** raporlar ve zamanlama, şifre sıfırlama, import, mobil endpoint/2FA, native origin.
3. **Arayüz–API sözleşmesini birleştir:** arama adresleri, müşteri ekranları/alanları, kullanıcı güncelleme, PATCH CORS, özel yetkiler ve sol menüden çıkış.
4. **Yayın güvenini artır:** güvenlik bağımlılıklarını ele al; CI ve testleri düzelt; gerçek cihaz/entegrasyon kabul testi yap; dokümantasyonu güncelle.

## Bu denetimin kapsamadıkları

Canlı üretim ortamının erişilebilirliği ve logları, gerçek müşteri verisinin doğruluğu, fiziksel Android/iOS kamera ve push, imzalı Electron kurulumu/güncellemesi, gerçek e-posta teslimatı, Google/Microsoft OAuth, dış webhook teslimatı, Cloudinary/S3 işlemleri, geri yüklenebilir yedek, yük testi ve kapsamlı sızma testi bu raporla doğrulanmış değildir. Responsive ve erişilebilirlik testlerinin kısıtları yukarıda belirtildi. “Her buton her rol ve her veri durumunda çalışıyor” iddiası için bu kalan kabul kontrolleri gerekir.

## Yeniden doğrulama

- Kök dizin: `npm run type-check`, `npm run lint`.
- Client: `npm run build`, `npm run test:ci:stable -- --coverage`.
- Server: `npm run build`, mevcut coverage test komutu (`npm run test:coverage:ci`). Mongo test sunucusu için yerel socket erişimi gerekir.
- Mobile: mevcut `type-check` script’i.
- Cypress: test kullanıcı seed’i ve API adresi **yalnızca geçici test veritabanına** yönlendirilerek mevcut e2e dosyaları çalıştırılmalı. Ana sayfa testlerinde Electron yönlendirmesi dikkate alınmalı.
- Güvenlik envanteri: her uygulama dizininde `npm audit --omit=dev --json`.

HTTP kontrollerinin durum kodları, stok sırası, offline modül sonucu, ek API doğrulamaları ve bağımlılık sayımları: `evidence.json`. İncelemenin geçici ham logları `/tmp/skpro-audit` altındadır; bu raporun okunması için gerekli değildir.
