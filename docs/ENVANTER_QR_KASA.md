# Envanter ve kasa QR işlemleri

## Hangi etiketi nerede okutmalıyım?

| Etiket | Ekran | Beklenen sonuç |
| --- | --- | --- |
| Envanterden yazdırılan ürün etiketi | Envanter → QR Tara | Kalıcı ekipman kartı açılır. Toplu stokta depodaki miktar ve projelere ayrılan adetler ayrı görünür. |
| Ekipman etiketi veya seri numarası | Proje veya kasa formu → Kamera ya da QR giriş alanı | Müsait ürün seçilir. Aynı kod tekrar okutulursa seçili kalır. Çıkarmak için listedeki kaldırma düğmesini kullanın. |
| QR Kodlar sayfasında oluşturulan ekipman veya proje etiketi | QR Kodlar → QR Tara | İlgili kayıt açılır. Pasif etiket reddedilir ve sayacı artmaz. |
| CASE ile başlayan kasa etiketi | Kasa Yönetimi → Kasa QR Tara | Bekleyen kasada çıkış onayı, sevk edilmiş kasada teslim sayımı açılır. Envanter ve QR Kodlar ekranından okutunca eşleşen kasa gösterilir. |

Ürün etiketleri tarayıcıda üretilir. Eski JSON etiketlerinde ürün kimliği okunur, güncel isim ve miktar sunucudan alınır. Envanterden basılan sabit kimlik etiketi ile QR Kodlar ekranında yönetilen, ayrı ayrı pasifleştirilebilen etiketlerin işlevleri farklıdır. Pasifleştirme yalnızca seçilen yönetilen kod için geçerlidir.

Toplu stok etiketi tek bir fiziksel parçayı ayırt etmez. Her parçanın ayrı izlenmesi gerekiyorsa seri numaralı takip kullanın. İadesi yapılmış ve silinmiş geçici bir satırın eski etiketi artık çözülemiyorsa ana stok kartından yeniden basın.

## Aynı QR kodu tekrar okutunca ne olur?

- Envanterde okutma kartı açar. Depoya giriş veya çıkış yapmaz.
- Yeni proje veya proje düzenleme formunda ilk okutma, müsait ekipmanı seçer. Adetli stokta başlangıç değeri 1’dir. Kaydetmeden yapılan ikinci okutma seçim ve miktarı korur. Kaydetmek seçilen adedi projeye aktarır.
- Kaydedilmiş projeyi yeniden açtığınızda mevcut satırda projedeki miktar görünür. Aynı toplu stok etiketini yeniden okutursanız depoda müsait miktar olması koşuluyla **ek çıkış** seçebilirsiniz. Eklenen miktar aynı projedeki kullanımda olan kasasız satırla birleşir. Kasa çıkışları ve daha önce iadesi istenen adetler ayrı izlenir. Seri numaralı bir cihaz kullanımdayken ikinci defa çıkamaz.
- Düzenleme formunda kayıtlı bir satırı kaldırıp kaydetmek o satırı **İade bekliyor** durumuna getirir. Kaydetmeden kaldırılan yeni seçim stok hareketi yapmaz. Eski bir stok bilgisiyle kaydetmeye çalışırsanız formu yenileyin.

## Depo teslimi

Proje tamamlandığında veya iptal edildiğinde ekipmanlar teslim bekler. Zamanlanmış kapanış ve takvim iptali de aynı kuralı kullanır. Bekleyen ekipman son proje konumunda görünür. Başka bir işe atanamaz. Üzerinde ekipman kalan proje silinemez.

1. Depoda ürünün QR kodunu okutun. Seri numaralı üründe **İade al veya kayıp bildir** düğmesini kullanın. Adetli üründe ilgili projeyi ve varsa kasa kodunu kontrol edip doğru satırda **İade al** seçin. Etiket okunamıyorsa **Envanter → İade bekliyor** filtresinden de ulaşabilirsiniz.
2. Teslim edilen miktar ve durumunu seçin. Sağlam adetler stoğa döner. Hasarlı adette onarım kaydı açılır. Kayıp miktar ayrıca izlenir. Henüz gelmeyen adedi saymayın.
3. Kaydı onaylayın. Proje hâlâ açıkken erken veya kısmi iade yapılabilir. Kalan adetleri teslim aldıkça aynı işlemi yineleyin.

## Kasa nasıl kullanılır?

1. Yeni kasa oluşturun ve ekipman adetlerini girin. Bekleyen kasa rezervasyon yapmaz. Proje daha sonra da seçilebilir.
2. Kasa listesindeki çeşit ve adet özetini açarak içeriği kontrol edin. Bekleyen kasa düzenlenebilir ve silinebilir. Ekipmanı kalıcı olarak silmeden önce bekleyen kasalardan çıkarın.
3. Sevk için açık bir proje seçin. Kasa kodunu tarayın veya elle girin. Stok çıkışı için QR tarama ve ekipman güncelleme yetkileri birlikte gerekir.
4. Onayı iptal ederseniz stok değişmez. Onay sırasında kasa değişmişse tekrar okutun. Bir kalemde stok yetersizse bütün çıkış geri alınır.
5. Dönüşte aynı etiketi okutun veya kasanın **Teslim al** düğmesini kullanın. Her satıra bu sefer saydığınız sağlam, hasarlı ve kayıp adetlerini yazın. **Kalanı sağlam işaretle** kalan miktarı doldurur. **Teslimi kaydet** ile onaylayın. Boş bırakılan adetler bekler.
6. Kasa içeriğini açıp toplam sonuçları kontrol edin. Envanterden tek ürün teslim almak da ilgili kasa bakiyesini günceller. Aynı kasa iki kez sevk edilemez. Yeni bir sevk için yeni kasa kaydı oluşturun.

**Örnek** 10 kablodan 4 adedi sahaya çıktıysa depoda 6 kalır. Birini erken teslim alırsanız depoda 7, projede 3 olur. Proje kapandığında depoda hâlâ 7, iade bekleyenlerde 3 görünür. Kalan üçünden biri sağlamsa, biri hasarlıysa ve biri kayıpsa sayım sonunda 8 müsait, 1 bakımda ve 1 kayıp görünür.

**Eski kayıtlar** Kasa ile çıkış satırı arasındaki bağlantıyı içermeyen eski sevklerde ürünleri envanterden tek tek kontrol edin. Sistem geriye dönük eşleştirme yapmaz. Önceki sürümün kapanışta otomatik olarak depoya yazdığı adetleri fiziksel sayımla karşılaştırın.

## Doğrulama kapsamı

- `inventory-lifecycle.cy.ts` yazıcıya giden SVG görselini sanal kameraya verir ve aynı stok kartından bekleyen miktarın teslimini ve sayfa yenilendiğinde depodaki sonucu doğrular.
- `case-lifecycle.cy.ts` kasa oluşturma, düzenleme, adet, silme, manuel giriş, iptal, kamera ile çıkış, yetki, mükerrer işlem, kısmi sayım ve hasarlı ürünün bakımını sınar.
- `maintenance-management.cy.ts` yönetilen ekipman etiketini okutma, geçmiş, pasifleştirme, yeniden etkinleştirme, silme ve bakım işlemlerini kontrol eder.
- `inventoryTransfer.service.test.ts` eşzamanlı okutma, eski onay, yetersiz stok, işlem hatası, otomatik kapanış ve takvim iptalini geçici MongoDB üzerinde sınar.

Fiziksel baskıda 60 × 30 mm etiket kullanın. Gerçek yazıcı ve telefonla denemede hem kodun kenar payını hem de açılan kaydın doğruluğunu kontrol edin.
