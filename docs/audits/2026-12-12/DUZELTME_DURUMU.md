# SK Production düzeltme ve doğrulama raporu

14 Aralık 2026 tarihinde yerel çalışma alanında güncellendi. Testlerde geçici MongoDB replica seti ve sentetik hesaplar kullanıldı. Canlı veritabanı değiştirilmedi. Commit, push ve dağıtım yapılmadı. [İlk inceleme](../2026-12-11/PROJE_DENETIM_RAPORU.md) tarihsel karşılaştırma için saklandı.

## Son doğrulama

| Kontrol | Sonuç |
| --- | --- |
| Web ve sunucu üretim derlemesi | İkisi de geçti |
| İstemci Jest | 51 test dosyası, 377 başarılı |
| Sunucu Jest | 31 test dosyası, yerel SMTP dahil 149 başarılı |
| Mobil | 17 başarılı test, TypeScript kontrolü geçti |
| Tam tarayıcı koşusu | 41 Cypress dosyasında 169 başarılı, 0 başarısız, 0 atlanan |
| Son filtre değişikliği | Yeni web derlemesinde analiz ve aktivite kaydı dosyalarındaki 12 test yeniden geçti. Bunlar tam koşudan ayrı 12 yeni senaryo değil. |
| ESLint | Web, sunucu ve mobilde hata veya uyarı yok |
| Expo | iOS ve Android için Hermes paketleri üretildi |
| Git | `git diff --check` temiz |

Önceki kapsam ölçümünde istemcide Jest satır kapsamı %12,03 ve dal kapsamı %7,19. Tarayıcı testleri bu oranlara dahil değil. İlk taramada 159 senaryonun 112’si geçmiş, 40’ı başarısız olmuş, 7’si atlanmıştı. Eski seçiciler ve örnekler yenilendi. Bazı kontroller tek bir uçtan uca senaryoda birleştirildi. Yeni tarama eski 159 senaryonun bire bir tekrarı sayılmaz. Önceden hariç tutulan beş istemci test grubunu tekrar etkinleştirdik.

Cypress, Electron üzerinde yerel web üretim çıktısına ve geçici API’ye karşı çalıştı. Bazı bildirim, hata ve galeri durumlarında kontrollü yanıtlar kullanıldı. Dosya yüklemede gerçek API’den dönen PNG’nin baytları ve tarayıcı önizlemesi denetlendi. Otomatik erişilebilirlik denetimi ana sayfa ve yönetici giriş sayfasında WCAG 2 A ve AA etiketli axe kurallarını kapsıyor.

## Düğmeler ve kayıtların kalıcılığı

Web kaynak kodundaki 506 düğme tanımı TypeScript sözdizimi üzerinden tarandı. Bunların 401’inde doğrudan olay işleyicisi, 39’unda açık form gönderimi, 59’unda bağlantı sarmalayıcısı var. Kalan yedi tanımdan dördü bileşene iletilen özellikleri kullanıyor, biri formun varsayılan gönderimi, ikisi yükleme sırasında gösterilen pasif düğmeler. Proje detayındaki işlevsiz **Not Ekle** bu taramada bulundu ve düzeltildi. Bu sayılar kod tanımlarını gösterir. Tekrarlanan tablo satırları, ekranın farklı durumları ve rol kombinasyonları ayrı ayrı tıklanmış sayılmaz.

İlk envanter senaryoları atama ve iade pencerelerinin açıldığını kontrol ediyordu. Yeni senaryolarda işlemler form düğmeleriyle yapıldı. Sunucu yanıtlarına sahte veri verilmedi. Kaydedilen değerler sayfa yenileme, tekrar açma veya bağımsız API sorgusuyla karşılaştırıldı. Yardımcı hesaplar ve test verileri geçici ortamda oluşturuldu.

| İşlem | Doğrulanan sonuç |
| --- | --- |
| Ürün ekle, düzenle ve sil | Temizlenen miktar alanında 10 artık 100 olmuyor. Ürün adı ve 12 adetlik yeni miktar yeniden açılışta korundu. Silme iptalinde kayıt kaldı, onayda sorgu 404 döndürdü. |
| Seri numaralı kamera | Projede kullanımdayken depo filtresi boş döndü. Satırda ve CSV dosyasında işin konumu göründü. İş tamamlanınca aynı seri numarası ilk depoda yeniden müsait oldu. |
| Adetli stok | 10 hoparlörden 4'ü çıktı. Panel, grafik ve analiz adetleri kontrol edildi. Bağlı ana stok silinemedi. 1 adet elle iade edildi. Proje iptali kalan 3 adedi geri getirdi. |
| Depo değişikliği | Ürün eklerken yeni depo oluşturuldu. Ürün detayından konum değiştirildi. Yenilemeden sonra hedef depo ve stok hareketinin başlangıç ve bitiş konumları doğrulandı. |
| Son adedin çıkışı | Boş stok satırı atamaya kapandı. Başka ürünle birleşmedi. Tamamlanınca aynı ürüne 3 adet döndü. |
| İki ayrı işe aynı stoktan çıkış | Sunucu testinde 10 adetten ilk işe 4, ikinci işe 5 ayrıldı. Fazladan 2 adet reddedildi. İlk işi iki kez kapatmak çift iadeye neden olmadı. İkinci iş silinince toplam 10 oldu. |
| Müşteri ve görev | Firma ile yetkili kişi ayrı saklandı. Görev son tarihi ve notu yeniden açılınca göründü. İki kayıtta da silme sonrası sunucu 404 döndürdü. |
| Proje | Firma sahibi rolüyle bütçe 12.500 TL olarak kaydedildi, 15.800 TL olarak güncellendi. Not Ekle düğmesi bağlandı. Form açıkken sunucuya gelen başka bir not da korunarak yeni not eklendi. Liste üzerinden kapatma ve silme doğrulandı. |
| Proje ve görev yorumları | Ortak editör açılırken oluşan hata giderildi. Yorumlar gerçek API ile kaydedildi ve silindi. Görev yorumlarında kalın yazı, sayfa yenilendikten sonra da korundu. |
| [Kasa ve QR](../../../client/cypress/e2e/case-lifecycle.cy.ts) | Projesiz oluşturulan kasa düzenlendi. İptal kaydı korudu, onay bekleyen kasayı sildi. 5 adetlik stokta 6 reddedildi. 3 adetlik kasa çıkışında depoda 2 kaldı. Aynı kod tekrar işlenemedi, işlenmiş kasa silinemedi, proje kapanınca stok 5 oldu. PNG verisi ve yazdırma için oluşturulan belge kontrol edildi. Fiziksel yazıcı kullanılmadı. |
| [Hesap ve Dashboard](../../../client/cypress/e2e/account-lifecycle.cy.ts) | Geçici kullanıcıda iki aşamalı doğrulama yedek kodlarla açıldı ve kapatıldı. Mevcut oturumu koruyarak diğer iki oturum sonlandırıldı. Görev bildirimleri tek tek ve topluca okundu, biri silindi. Dashboard bölümleri gizlendi, iptal edildi, kaydedildi ve yeniden açıldı. |
| [Ayarlar](../../../client/cypress/e2e/settings-lifecycle.cy.ts) | Kategori, pasif webhook ve e-posta şablonu eklendi, düzenlendi ve silindi. Şablonun HTML önizlemesi ve webhook geçmişi kontrol edildi. Harici adrese gönderim yapılmadı. |
| [Site yönetimi](../../../client/cypress/e2e/publishing-lifecycle.cy.ts) | Ana başlık, hakkımızda ve iletişim kayıtları ziyaretçi API’sinden doğrulandı. İptal kayıtları değiştirmedi. Hizmet ve vitrin projelerinde ekleme, düzenleme ve silme denendi. Görsel seçiciye örnek bir yerel dosya verildi. Global içerikleri değiştiren üç test yalnız geçici veritabanı için açıkça etkinleştiriliyor. |
| [Galeri ve dosyalar](../../../client/cypress/e2e/media-lifecycle.cy.ts) | Etkinlik durumu yenilemede korundu. Üç görselin seçilen ikisi silindi. İki PNG seçilen klasöre yüklendi ve baytları okundu. PDF bağlantısındaki içerik yüklenen dosyayla aynıydı. Silme sonrası 404 döndü. |
| [İçe aktarma ve raporlar](../../../client/cypress/e2e/data-lifecycle.cy.ts) | 7 adetlik stok ve ilk giriş hareketi doğrulandı. Hatalı satır ayrı gösterildi. Dört gerçek rapor dosyasının Excel ve PDF başlıkları okundu. Dönem filtresi proje raporuna aktarıldı. Paket listesi alınamadığında yerel masaüstü indirme adresleri kontrol edildi. |
| [Analiz](../../../client/cypress/e2e/analytics.cy.ts) ve [aktivite kayıtları](../../../client/cypress/e2e/audit-logs.cy.ts) | 30 günlük hızlı seçim ve tek günlük aralık test edildi. İndirilen JSON ile API yanıtında tarih aralığı eşleşti. Aynı günün başı ve sonu seçildiğinde o gün yapılan gerçek proje dışa aktarma işlemi listede kaldı. |
| [Zamanlanmış raporlar](../../../client/cypress/e2e/report-schedules.cy.ts) | Pasif raporun tipi ve sıklığı değiştirildi, kayıt API’den tekrar okundu. Listeden silme sonrası kayıt 404 döndürdü. |

[Düğmeler ve stok](../../../client/cypress/e2e/inventory-lifecycle.cy.ts) · [Müşteri ve görev](../../../client/cypress/e2e/record-lifecycle.cy.ts) · [Proje](../../../client/cypress/e2e/project-lifecycle.cy.ts)

Paneldeki stok sayaçlarının yenilemede güncel olması için istatistik ve grafik uç noktalarının beş dakikalık sunucu önbelleği kaldırıldı. Yoğun kullanım altında performans ölçülmedi. Geçmiş kayıtlar otomatik değiştirilmedi. Önceden yanlış adetle kaydedilmiş ürünler için fiziksel sayım gerekebilir.

## 14 Aralık doğrulamaları

- **Takvim dosyaları.** İndirme ve yükleme yapılandırılmış API adresini kullanıyor. İndirme seçilen tarih aralığını ve filtreleri koruyor. Tam günlük iCal etkinliklerinin bitişine fazladan gün eklenmiyor. Hatalı dosya ve kısmi aktarım sonuçları gösteriliyor. Ekipmanı belirlenemeyen bakım kaydı otomatik olarak aktarılmıyor.
- **Takvim bağlantıları.** Dönüş isteği sekme, kullanıcı, sağlayıcı, imza ve süreyle doğrulanıyor. Yeni etkinlikler kullanıcı ve sağlayıcı bazında eşleştiriliyor. Eski kayıtların sahibi belirlenemiyorsa otomatik silme yapılmıyor. Kişisel takvimler için sağlayıcıya kaydedilen dönüş adresi ve GOOGLE_REDIRECT_URI veya OUTLOOK_REDIRECT_URI aynı olmalı. Varsayılan yol /admin/calendar/settings/. Canlı hesaplar kullanılmadı.
- **Davet ve e-posta.** Aktif kullanıcı davetlerinde açık parola yerine 30 dakikalık tek kullanımlık bağlantı var. Pasif kullanıcıya davet gönderilmiyor. Başarısız davet bağlantısı iptal ediliyor. Dışarıya ileti aktarmayan yerel SMTP sunucusunda CSV eki ve kısmi alıcı reddi sınandı.
- **QR.** Geç gelen kamera izni, izin reddi, tekrar eden kareler ve kasa atamasından vazgeçme sınandı. Kasa okutulduğunda stok aktarımından önce onay isteniyor. Son kamera güncellemesinden sonra bakım ve takvim dosyalarındaki 16 senaryo yeniden geçti. API’nin ürettiği PNG tarayıcıda sanal video akışına çevrilerek okutuldu. Tek okuma ve akışın kapandığı doğrulandı. Tekrarlar toplama eklenmedi.
- **Mobil.** Ay ve yıl geçişleri, sayfa yükleme sırası, salt okuma ve ek işlem yetkileri düzeltildi. Temiz dizinde kilit dosyasıyla kurulum doğrulandı. Metro hem dosya yolundan hem de bellekten PNG boyutu okuyabildi.
- **Görevler ve envanter.** Tamamlanmış görev aynı durumla yeniden kaydedildiğinde ilk tamamlanma tarihi korunuyor. Görev yeniden açıldığında tarih temizleniyor. Envanterde ada göre sıralama destekleniyor. Aynı adlı ekipmanların sayfalar arasındaki sırası kimliklerine göre sabitleniyor.
- **Mobil düğmeler.** Arama metni düzenlenirken sonraki sayfa son uygulanan filtreyi koruyor. Geç gelen detay yanıtı son seçimin üzerine yazamıyor. Hızlı çift dokunma tek güncelleme gönderiyor. Android geri işlemi detay penceresini kapatıyor. Bu kontroller React bileşenlerinde, yerel arayüz ve ağ çağrıları taklit edilerek yapıldı. Görev durumları ve öncelikleri Türkçeleştirildi. Yetkili kullanıcı görev iptalini ve kayıp ekipmanın tekrar müsait olarak işaretlenmesini de yapabiliyor.

## Düzeltilen işlevler

- **Envanter ve kasalar.** Atama ve iade ortak veritabanı işlemi kullanıyor. Eşzamanlı kasa taramasında tekrar atama engellendi. Adetli stok bölünürken QR etiketi çoğaltılmıyor. Proje kapanınca veya silinince stok geri dönüyor. Konum ve miktar değişiklikleri kaydediliyor.
- **Bakım ve QR.** Bakım oluşturma, başlatma, tamamlama ve ekipmanın tekrar müsait olması doğrulandı. QR listesi, oluşturma, indirme bağlantısı, projede okutma, başlık düzenleme ve silme çalıştırıldı. Proje ve ekipman tarama geçmişi sayaçla birlikte kaydediliyor. Geçersiz taramada sayaç değişmiyor.
- **Projeler.** Görev, ekipman ve sürüm kayıtları birlikte kaydediliyor. Bildirim ve takvim işlemleri kayıt başarılı olduktan sonra başlıyor. Önceki sürüme dönüşte başka projedeki ekipman alınamıyor.
- **Oturumlar.** Parola sıfırlama, tek kullanımlık bağlantı, eski oturumları iptal etme ve ortak çıkış işlemi eklendi. Aktif oturum sunucudaki doğrulanmış kayıtla belirleniyor.
- **Kullanıcı ve müşteri yönetimi.** Ek profil alanları, pasif durum ve müşteri iletişim bilgileri korunuyor. Profildeki projeler ekip üyeliğine göre sorgulanıyor. Örnek aktivitelerin yerini yetkiye bağlı işlem kayıtları aldı. Rol değişimi, iki farklı rolle giriş ve geçici hesapta parola değişimi sınandı.
- **Raporlar.** PDF tabloları ve Türkçe karakterler, Excel ve CSV çıktıları, alıcı doğrulama, ekler ve zamanlama düzeltildi. Pasif zamanlama korunuyor ve pazar günü pazartesiye dönüşmüyor. İçe aktarmada satır bazlı işlemler ve kısmi hata listesi eklendi.
- **Web ve içerik.** Hatalı yükleme yeniden denenebiliyor. Görsel değiştiğinde eski hata durumu temizleniyor. Ana sayfa başlığı, paylaşım bilgileri, slogan, harita ve sosyal bağlantıların erişilebilir adları düzeltildi. Bağlantı hatasında izleme paneli örnek ölçümler göstermiyor.
- **Mobil.** Envanter ve iki aşamalı giriş API ile eşleştirildi. Çevrimdışı değişiklikler kullanıcıya göre ayrılıyor ve ancak başarılı gönderimden sonra siliniyor. Bildirim hedefleri, çıkışta cihaza özel aboneliğin kaldırılması ve geçersiz sunucu adresi ayarının ele alınması güncellendi. React Navigation 7 geçişi Expo 52 ve mevcut React Native sürümüyle paketlendi.

## Denetimi tekrarlama

Cypress senaryoları test hesabıyla kayıt oluşturur, değiştirir ve siler. Geçici veritabanının ve yerel dosya dizininin uygulama verilerinden ayrı olması gerekir. Ana başlık, hakkımızda ve iletişim verilerini değiştiren senaryolar yalnızca Cypress ortamında `DISPOSABLE_DB=true` değeriyle çalışır. Canlı içerik üzerinde bu seçeneği açmayın.

## Bu turdaki test sınırları

Dosya yöneticisinde yerel depolama ile yükleme, açma ve silme çalıştırıldı. Cloudinary ve S3 için sağlayıcı çağrıları taklit edildi, listeleme, arama ve silme kayıtları geçici MongoDB ile doğrulandı. Yeni bulut kayıtları dosya yöneticisinden yükleme sırasında oluşturuluyor. Sitenin görsel kütüphanesine bağlı bir dosyanın genel dosya ekranından kaldırılması engellendi. Eski bulut nesneleri otomatik içe aktarılmadı. Uygulama paketlerinin kurulumu ve gerçek e-posta, cihaz bildirimi veya webhook teslimatı bu taramanın dışında.

## Üretim bağımlılıkları ve doğrulama sınırları

| Üretim bağımlılıkları | Orta | Yüksek | Kritik |
| --- | ---: | ---: | ---: |
| Kök | 0 | 0 | 0 |
| Web | 0 | 0 | 0 |
| Sunucu | 0 | 0 | 0 |
| Mobil | 0 | 0 | 0 |

`npm run audit:ci` artık mobil projeyi de kapsıyor. 14 Aralık tarihli `npm audit --omit=dev` taramasında dört dizinde de bulgu kalmadı. Önceki taramada webde 5, sunucuda 7, mobilde 31 orta düzey kayıt vardı. Bunlar iki ortak bağımlılıktan kaynaklanıyordu. Geliştirme paketleri bu taramanın dışında. Kurulumda bazı eski araçlar için destek süresi uyarıları devam ediyor.

Webde Sentry, sunucuda Swagger ve Excel arşivleme araçları için `glob` 14.0.9 kullanılıyor. Mobilde aynı sürümün eski çağrı biçimini bekleyen `rimraf` ve `test-exclude` için `compat/legacy-glob` eklendi. Metro 0.81.5, `compat/metro-image-size` üzerinden `image-size` 2.3.0 kullanıyor. Node.js 24 ile üç uygulama için ayrı dizinlerde kilit dosyasından temiz kurulum sınandı. Sunucudaki 33 Mongoose güncellemesi `returnDocument: 'after'` seçeneğine taşındı. Testlerde önceki kullanım dışı seçenek uyarısı tekrarlanmadı.

Canlı posta kutusuna teslimat, Google ve Outlook sağlayıcı onayı, fiziksel cihazda bildirim ve kamera, bağlantı kesikken çıkış sonrası abonelik durumu, imzalı Electron ve mobil kurulumlar ile üretim yapılandırması doğrulanmadı. Mobilde açık görev ve ekipman listesinden çevrimdışı detay gösterimi ve değişiklik kuyruğu var. Bütün ekranların çevrimdışı kalıcı kopyaları ve cihazın yeniden başlatılması ayrıca ele alınmalı. Testler her düğmenin her rol ve veri kombinasyonunda çalıştığını garanti etmez.
