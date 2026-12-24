# Envanter ve kasa QR işlemleri

## Hangi etiketi nerede okutmalıyım?

| Etiket | Ekran | Beklenen sonuç |
| --- | --- | --- |
| Envanterden yazdırılan ürün etiketi | Envanter → QR Tara | Kalıcı ekipman kartı açılır. Toplu stokta depodaki miktar ve projelere ayrılan adetler ayrı görünür. |
| Ekipman etiketi veya seri numarası | Proje veya kasa formu → Kamera ya da QR giriş alanı | Müsait ürün seçilir. Aynı kod tekrar okutulursa seçili kalır. Çıkarmak için listedeki kaldırma düğmesini kullanın. |
| QR Kodlar sayfasında oluşturulan ekipman veya proje etiketi | QR Kodlar → QR Tara | İlgili kayıt açılır. Pasif etiket reddedilir ve sayacı artmaz. |
| CASE ile başlayan kasa etiketi | Kasa Yönetimi → Kasa QR Tara | Yetkili kullanıcı kasa adını, projeyi ve adetleri kontrol edip onayladığında stok çıkışı yapılır. |

Ürün etiketleri tarayıcıda üretilir. Eski JSON etiketlerinde ürün kimliği okunur, güncel isim ve miktar sunucudan alınır. Envanterden basılan sabit kimlik etiketi ile QR Kodlar ekranında yönetilen, ayrı ayrı pasifleştirilebilen etiketlerin işlevleri farklıdır. Pasifleştirme yalnızca seçilen yönetilen kod için geçerlidir.

Toplu stok etiketi tek bir fiziksel parçayı ayırt etmez. Her parçanın ayrı izlenmesi gerekiyorsa seri numaralı takip kullanın. İadesi yapılmış ve silinmiş geçici bir satırın eski etiketi artık çözülemiyorsa ana stok kartından yeniden basın.

## Aynı QR kodu tekrar okutunca ne olur?

- Envanterde okutma kartı açar. Depoya giriş veya çıkış yapmaz.
- Yeni proje veya proje düzenleme formunda ilk okutma, müsait ekipmanı seçer. Adetli stokta başlangıç değeri 1’dir. Kaydetmeden yapılan ikinci okutma seçim ve miktarı korur. Kaydetmek seçilen adedi projeye aktarır.
- Kaydedilmiş projeyi yeniden açtığınızda mevcut satırda projedeki miktar görünür. Aynı toplu stok etiketini yeniden okutursanız depoda müsait miktar olması koşuluyla **ek çıkış** seçebilirsiniz. Eklenen miktar kaydedildiğinde mevcut proje satırıyla birleşir. Seri numaralı bir cihaz kullanımdayken ikinci defa çıkamaz.
- Düzenleme formunda projedeki mevcut satırı kaldırıp kaydetmek o satırın tamamını iade eder. Henüz kaydedilmemiş seçimi kaldırmak stok hareketi yapmaz. Başka bir kullanıcı proje stoğunu değiştirdiyse eski form reddedilir.
- Erken, kısmi, hasarlı veya kayıp iadeyi **Envanter → İade Al** üzerinden yapın. Hasarlı ekipman için bildiren kullanıcıya onarım kaydı açılır. Kayıp miktar depoda görünmez. Projeyi kapatmadan veya iptal etmeden önce hasar ve kayıpları bildirin. Kapanışta henüz projedeki miktar sağlam kabul edilerek otomatik iade edilir.

## Kasa nasıl kullanılır?

1. Yeni kasa oluşturun ve ekipman adetlerini girin. Bekleyen kasa rezervasyon yapmaz. Proje daha sonra da seçilebilir.
2. Kasa listesindeki çeşit ve adet özetini açarak içeriği kontrol edin. Bekleyen kasa düzenlenebilir ve silinebilir. Ekipmanı kalıcı olarak silmeden önce bekleyen kasalardan çıkarın.
3. Sevk için açık bir proje seçin. Kasa kodunu tarayın veya elle girin. Stok çıkışı için QR tarama ve ekipman güncelleme yetkileri birlikte gerekir.
4. Onayı iptal ederseniz stok değişmez. Onay sırasında kasa değişmişse tekrar okutun. Bir kalemde stok yetersizse bütün çıkış geri alınır.
5. İşlenmiş kasa tek bir sevkin kaydıdır. Aynı kodu tekrar okutmak yeni çıkış yapmaz. Kısmi iadeleri envanterden yapın. Proje kapatıldığında yalnızca kalan miktar iade edilir.

Örneğin 10 kablodan 4 adedi sahaya çıktıysa depoda 6 kalır. Birini elle iade ederseniz depoda 7, projede 3 olur. İş kapandığında depoda 10 adet görünür. Kapanan işi tekrar kaydetmek miktarı değiştirmez.

## Doğrulama kapsamı

- `inventory-lifecycle.cy.ts` yazıcıya giden SVG görselini sanal kameraya verir ve iade öncesinde ve sonrasında aynı stok kartının açıldığını kontrol eder.
- `case-lifecycle.cy.ts` kasa oluşturma, düzenleme, adet, silme, manuel giriş, iptal, kamera ile çıkış, yetki, mükerrer işlem ve kapanışı sınar.
- `maintenance-management.cy.ts` yönetilen ekipman etiketini okutma, geçmiş, pasifleştirme, yeniden etkinleştirme, silme ve bakım işlemlerini kontrol eder.
- `inventoryTransfer.service.test.ts` eşzamanlı okutma, eski onay, yetersiz stok, işlem hatası, otomatik kapanış ve takvim iptalini geçici MongoDB üzerinde sınar.

Fiziksel baskıda 60 × 30 mm etiket kullanın. Gerçek yazıcı ve telefonla denemede hem kodun kenar payını hem de açılan kaydın doğruluğunu kontrol edin.
