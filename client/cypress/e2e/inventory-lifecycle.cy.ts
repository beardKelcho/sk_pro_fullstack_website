import { useLabelCamera } from '../support/qrCamera';

// Intercepts observe real requests. No response fixtures for stock or project changes.
describe('Gerçek stok hareketleri', () => {
  const api = Cypress.env('NEXT_PUBLIC_API_URL') || 'http://localhost:5001/api';
  const stock = api + '/inventory';
  let category: string, warehouse: string, project: string, client: string, tag: string;
  const created = new Set<string>();
  const row = (id: string) => cy.get(`[data-testid="inventory-edit-${id}"]`).closest('tr');
  const save = () => cy.get('form button[type="submit"]').click();
  const getItem = (id: string) => cy.request(`${stock}/items/${id}`).its('body.data');

  beforeEach(() => {
    tag = String(Date.now());
    project = client = category = warehouse = '';
    created.clear();
    cy.loginAsAdmin();
    cy.request('POST', stock + '/categories', { name: 'Ses ' + tag }).then(r => { category = r.body.data._id; });
    cy.request('POST', stock + '/locations', { name: 'Depo ' + tag, type: 'WAREHOUSE' }).then(r => { warehouse = r.body.data._id; });
    cy.request('POST', api + '/clients', { name: 'Test ' + tag, email: `stock-${tag}@example.com` }).then(r => {
      client = r.body._id;
      return cy.request('POST', api + '/projects', {
        name: 'Konser ' + tag, location: 'Sahne ' + tag, client, status: 'ACTIVE',
        startDate: '2027-02-01', endDate: '2027-02-02',
      });
    }).then(r => { project = r.body.project._id; });
    cy.intercept('POST', '**/api/inventory/items').as('createStock');
    cy.intercept('POST', '**/api/inventory/assign-to-project').as('assignStock');
    cy.intercept('POST', '**/api/inventory/return-to-warehouse').as('returnStock');
    cy.intercept('PUT', '**/api/inventory/items/*').as('updateStock');
    cy.intercept('DELETE', '**/api/inventory/items/*').as('removeStock');
    cy.intercept('PUT', '**/api/projects/*').as('updateProject');
    cy.visit('/admin/inventory/');
  });

  afterEach(() => {
    if (project) cy.request('DELETE', api + '/projects/' + project);
    for (const id of created) cy.request('DELETE', stock + '/items/' + id);
    if (category) cy.request('DELETE', stock + '/categories/' + category);
    if (client) cy.request('DELETE', api + '/clients/' + client);
  });

  function add(name: string, quantity: number, serial?: string, doubleSubmit = false) {
    cy.get(`[data-testid="inventory-category-filter"] option[value="${category}"]`).should('exist');
    cy.get('[data-testid="inventory-add-trigger"]').click();
    cy.get('form input[type=text]').first().type(name);
    cy.get('form select').eq(0).select(category);
    cy.get('form select').eq(1).select(warehouse);
    if (serial) {
      cy.contains('form button', 'Seri No').click();
      cy.get('input[placeholder="SN-12345678"]').type(serial);
    } else {
      cy.get('form input[type=number]').first().clear().type(String(quantity));
    }
    if (doubleSubmit) {
      // Both calls happen before the browser can paint a disabled button.
      cy.get('form button[type="submit"]').then(button => {
        button[0].click();
        button[0].click();
      });
    } else save();
    return cy.wait('@createStock').then(({ response }) => {
      expect(response?.statusCode, response?.body.message).to.eq(201);
      const id: string = response?.body.data._id;
      created.add(id);
      return id;
    });
  }

  function assign(id: string, count?: number) {
    cy.get(`[data-testid="inventory-assign-${id}"]`).click();
    cy.get(`form select option[value="${project}"]`).should('exist');
    cy.get('form select').select(project);
    if (count) cy.get('form input[type=number]').clear().type(String(count));
    save();
    cy.wait('@assignStock').its('response.statusCode').should('eq', 200);
  }

  function closeProject(status: 'COMPLETED' | 'CANCELLED') {
    cy.visit('/admin/projects/edit/?id=' + project);
    cy.get('#status').select(status);
    save();
    cy.wait('@updateProject').its('response.statusCode').should('eq', 200);
    cy.request(api + '/projects/' + project).then(r => {
      expect(r.body.project.status).to.eq(status);
      expect(r.body.project.equipment).to.have.length(1);
      expect(r.body.project.equipment[0].status).to.eq('RETURN_PENDING');
      cy.request({ method: 'DELETE', url: api + '/projects/' + project, failOnStatusCode: false })
        .its('status').should('eq', 409);
    });
    cy.visit('/admin/inventory/');
  }

  function receivePending(id: string, count: number) {
    cy.get('[data-testid=inventory-status-filter]').select('RETURN_PENDING');
    row(id).should('contain', 'İade bekliyor').and('contain', 'Sahne ' + tag);
    row(id).find('[title="Projeye Çık"], [title="Sil"]').should('not.exist');
    cy.request(stock + '/items?location=' + warehouse + '&status=RETURN_PENDING').its('body.pagination.total').should('eq', 0);
    cy.get(`[data-testid="inventory-return-${id}"]`).click();
    if (count > 1) cy.get('form input[type=number]').clear().type(String(count));
    save();
    cy.wait('@returnStock').its('response.statusCode').should('eq', 200);
    cy.reload();
    cy.request(api + '/projects/' + project).its('body.project.equipment').should('have.length', 0);
  }

  it('dosya seçimini geri alır, stoğu bir kez içe aktarır ve üç dosya türünü indirir', () => {
    const name = 'Import ' + tag;
    const file = () => cy.get('input[type=file]').selectFile({
      contents: Cypress.Buffer.from(JSON.stringify([{ name, category, location: warehouse, quantity: 9 }])),
      fileName: 'stock.json', mimeType: 'application/json',
    });
    cy.intercept('POST', '**/api/import').as('import');
    cy.get('[data-testid="inventory-import-trigger"]').click();
    file();
    cy.get('[aria-label="Seçilen dosyayı kaldır"]').click();
    cy.get('input[type=file]').should('have.value', '');
    file();
    cy.contains('button', 'Import Et').click();
    cy.wait('@import').its('response.body.result').should('include', { success: 1, failed: 0 });
    cy.reload();
    cy.request(stock + '/items?category=' + category).then(({ body }) => {
      expect(body.data).to.have.length(1);
      const id = body.data[0]._id;
      created.add(id);
      row(id).should('contain', name).and('contain', '9 Adet');
      cy.visit('/admin/export/');
      for (const format of ['excel', 'pdf', 'json']) {
        cy.intercept('GET', '**/api/export?type=inventory&format=' + format).as('download' + format);
        cy.get('[data-testid="export-menu-trigger-inventory"]').click();
        cy.get('[data-testid="export-option-inventory-' + format + '"]').click();
        cy.wait('@download' + format).its('response.statusCode').should('eq', 200);
        const path = 'cypress/downloads/equipment-export.' + (format === 'excel' ? 'xlsx' : format);
        if (format === 'json') {
          cy.readFile(path).should(items => {
            expect(items.find((item: { _id: string }) => item._id === id)).to.include({ name, quantity: 9 });
          });
        } else {
          const magic = format === 'excel' ? 'PK' : '%PDF';
          cy.readFile(path, null).should(bytes => {
            expect(bytes.slice(0, magic.length).toString()).to.eq(magic);
          });
        }
      }
    });
  });

  it('kategori eklerken taslağı, takip tipi seçiminde adedi ve iptalde parçayı korur', () => {
    const name = 'Bilgisayar ' + tag;
    const edit = (id: string) => cy.get('[data-testid="inventory-edit-' + id + '"]').click();
    const amount = () => cy.get('form input[type=number]').first();
    const part = () => cy.get('input[placeholder^="Parça Adı"]');
    cy.intercept('POST', '**/api/inventory/categories').as('createCategory');
    cy.get('[data-testid="inventory-add-trigger"]').click();
    cy.get('form input[type=text]').first().type(name);
    amount().clear().type('6');
    cy.contains('form button', 'Adetli').click();
    amount().should('have.value', '6');
    cy.contains('form button', 'Seri No').click();
    cy.contains('form button', 'Adetli').click();
    amount().should('have.value', '6');
    cy.get('form button[title="Yeni Kategori Ekle"]').click();
    cy.get('input[placeholder="Yeni kategori adı"]').type('PC ' + tag).next('button').click();
    cy.wait('@createCategory').then(({response}) => {
      expect(response?.statusCode).to.eq(201);
      const newCategory = response?.body.data._id;
      cy.get('form select').first().should('have.value', newCategory);
      cy.get('form input[type=text]').first().should('have.value', name);
      cy.get('#systemBuilderToggle').should('be.checked');
      for (const value of ['CPU deneme', 'Çıkarılacak']) {
        cy.get('input[placeholder^="Bileşen Adı"]').type(value);
        cy.contains('form button', /^Ekle$/).click();
      }
      cy.contains('span', 'Çıkarılacak').parent().next('button').click();
      cy.get('form select[aria-label="Konum"]').select(warehouse);
      save();
      cy.wait('@createStock').then(({ response: item }) => {
        expect(item?.statusCode).to.eq(201);
        const id = item?.body.data._id;
        created.add(id);
        cy.reload();
        edit(id);
        cy.get('form select').first().should('have.value', newCategory);
        cy.contains('form button', 'Seri No').should('be.disabled');
        amount().should('have.value', '6');
        part().should('have.length', 1).and('have.value', 'CPU deneme');
        cy.get('form button[title="Sil"]').click();
        cy.contains('button', 'Parça Ekle').click();
        part().type('GPU');
        cy.get('input[placeholder^="Tür"]').type('GPU');
        save();
        cy.wait('@updateStock').its('response.statusCode').should('eq', 200);
        cy.reload();
        edit(id);
        part().should('have.value', 'GPU').clear().type('Vazgeç');
        cy.contains('form button', 'İptal').click();
        edit(id);
        part().should('have.value', 'GPU');
        cy.get('form button[title="Sil"]').click();
        cy.get('form button[title="Yeni Kategori Ekle"]').click();
        cy.get('form button[type=submit]').should('be.disabled');
        cy.get('input[placeholder="Yeni kategori adı"]').type('Yeni ' + tag).next('button').click();
        cy.wait('@createCategory').then(({ response: second }) => {
          const secondId = second?.body.data._id;
          cy.get('form select').first().should('have.value', secondId);
          save();
          cy.wait('@updateStock').its('response.statusCode').should('eq', 200);
          cy.reload();
          edit(id);
          cy.get('form select').first().should('have.value', secondId).select(category);
          save();
          cy.wait('@updateStock').its('response.statusCode').should('eq', 200);
          cy.request('DELETE', stock + '/categories/' + secondId);
        });
        cy.reload();
        edit(id);
        part().should('not.exist');
        getItem(id).should('include', { name, quantity: 6 }).its('subComponents').should('have.length', 0);
        cy.request('DELETE', stock + '/categories/' + newCategory);
      });
    });
  });

  it('ekler, düzenler, sayfayı yeniler, silmeyi iptal eder ve onaylayınca gerçekten siler', () => {
    add('Kablo ' + tag, 10).then(id => {
      cy.reload();
      row(id).should('contain', '10 Adet').and('contain', 'Kablo ' + tag);
      cy.get(`[data-testid="inventory-edit-${id}"]`).click();
      cy.get('form input[type=text]').first().clear().type('Mikrofon ' + tag);
      cy.get('form input[type=number]').first().clear().type('12');
      save();
      cy.wait('@updateStock').its('response.statusCode').should('eq', 200);
      cy.reload();
      row(id).should('contain', 'Mikrofon ' + tag).and('contain', '12 Adet');
      getItem(id).should('include', { name: 'Mikrofon ' + tag, quantity: 12 });
      let confirm = false;
      cy.on('window:confirm', () => confirm);
      row(id).find('button[title="Sil"]').click();
      getItem(id).its('quantity').should('eq', 12);
      cy.then(() => { confirm = true; });
      row(id).find('button[title="Sil"]').click();
      cy.wait('@removeStock').its('response.statusCode').should('eq', 200);
      cy.then(() => { created.delete(id); });
      cy.request({ url: stock + '/items/' + id, failOnStatusCode: false }).its('status').should('eq', 404);
      cy.reload();
      cy.get(`[data-testid="inventory-category-filter"]`).select(category);
      cy.contains('Kayıt bulunamadı').should('exist');
      cy.contains('Toplam: 0 Kayıt').should('exist');
    });
  });

  it('kayıp adedi ayırır, eski formu reddeder ve kapanış sonrası yalnız sağlamları teslim alır', () => {
    add('Kayıp kontrolü ' + tag, 5, undefined, true).then(id => {
      cy.get('@createStock.all').should('have.length', 1);
      assign(id, 3);
      getItem(id).then(source => {
        const allocation = source.allocations[0]._id;
        cy.reload();
        cy.get(`[data-testid="inventory-return-${allocation}"]`).click();
        cy.get('form select').select('MISSING');
        save();
        cy.wait('@returnStock').then(({ request, response }) => {
          expect(response?.statusCode).to.eq(200);
          expect(request.body.expectedUpdatedAt).to.be.a('string');
          cy.request({
            method: 'POST', url: stock + '/return-to-warehouse', body: request.body, failOnStatusCode: false,
          }).its('status').should('eq', 409);
        });
        getItem(allocation).its('quantity').should('eq', 2);
        getItem(id).its('quantity').should('eq', 2);
        closeProject('COMPLETED');
        getItem(id).its('quantity').should('eq', 2);
        receivePending(allocation, 2);
        getItem(id).its('quantity').should('eq', 4);
        cy.request(stock + '/items?category=' + category + '&status=MISSING').then(({ body }) => {
          expect(body.data).to.have.length(1);
          const missing = body.data[0];
          created.add(missing._id);
          expect(missing.quantity).to.eq(1);
          row(missing._id).should('contain', 'Kayıp').and('contain', 'Konum bilinmiyor');
        });
        cy.request(stock + '/items?category=' + category + '&location=' + warehouse)
          .its('body.data').should('have.length', 1);
      });
    });
  });

  it('seri numaralı cihaz depodan çıkar ve iş bitince teslim onayıyla aynı depoya döner', () => {
    add('Kamera ' + tag, 1, 'SN' + tag).then(id => {
      assign(id);
      cy.reload();
      row(id).should('contain', 'Kullanımda').and('contain', 'Sahne ' + tag);
      getItem(id).its('currentProject._id').should('eq', project);
      cy.request(stock + '/items?location=' + warehouse).its('body.pagination.total').should('eq', 0);
      cy.request(api + '/export?type=equipment&format=csv').then(({ body }) => {
        const line = String(body).split('\n').find(text => text.includes('SN' + tag));
        expect(line).to.include('Sahne ' + tag).and.include(project).and.not.include('Depo ' + tag);
      });
      cy.get('[data-testid="inventory-location-filter"]').select(warehouse);
      cy.contains('Kayıt bulunamadı').should('exist');
      closeProject('COMPLETED');
      cy.request(stock + '/items?location=' + warehouse).its('body.pagination.total').should('eq', 0);
      cy.contains('button', 'QR Tara').click();
      cy.get('input[name=qrContent]').type('SN' + tag + '{enter}');
      cy.contains('button', 'İade al veya kayıp bildir').click();
      cy.contains('button', 'İptal').click();
      cy.reload();
      cy.contains('İade bekliyor').should('exist');
      getItem(id).its('status').should('eq', 'RETURN_PENDING');
      cy.contains('button', 'İade al veya kayıp bildir').click();
      save();
      cy.wait('@returnStock').its('response.statusCode').should('eq', 200);
      cy.visit('/admin/inventory/');
      row(id).should('contain', 'Müsait').and('contain', 'Depo ' + tag);
      getItem(id).should('include', { quantity: 1, status: 'AVAILABLE', serialNumber: 'SN' + tag });
      cy.request(stock + '/items?location=' + warehouse).its('body.pagination.total').should('eq', 1);
    });
  });

  it('ilk kare gelmeden durdurunca ve yeniden açıp kapatınca kamerayı serbest bırakır', () => {
    const tracks: MediaStreamTrack[] = [];
    cy.window().then(win => {
      cy.stub(win.navigator.mediaDevices, 'getUserMedia').callsFake(async () => {
        // A camera permission was granted, but no frame has been drawn yet.
        const stream = win.document.createElement('canvas').captureStream(0);
        tracks.push(stream.getVideoTracks()[0]);
        return stream;
      });
    });
    cy.contains('button', 'QR Tara').click();
    cy.contains('button', 'Kamerayı Başlat').click();
    cy.contains('button', 'Durdur').click();
    cy.get('#qr-reader video').should('not.exist');
    cy.then(() => expect(tracks[0].readyState).to.eq('ended'));
    cy.contains('button', 'Kamerayı Başlat').click();
    cy.contains('button', 'Durdur').should('be.visible');
    cy.get('[aria-label="QR tarayıcıyı kapat"]').click();
    cy.get('#qr-reader').should('not.exist');
    cy.then(() => expect(tracks.map(track => track.readyState)).to.deep.eq(['ended', 'ended']));
  });

  it('proje etiketini QR Kodlar sayfasından okutur ve doğru işi açar', () => {
    cy.request('POST', api + '/qr-codes', { type: 'PROJECT', relatedType: 'Project', relatedId: project }).then(({ body }) => {
      cy.visit('/admin/qr-codes/');
      cy.contains('button', 'QR Tara').click();
      cy.get('input[name=qrContent]').type(body.qrCode.code + '{enter}');
      cy.location('pathname').should('include', '/projects/view');
      cy.location('search').should('eq', '?id=' + project);
      cy.contains('Konser ' + tag).should('be.visible');
      cy.request('DELETE', api + '/qr-codes/' + body.qrCode._id);
    });
  });

  it('projeye ayrılan adedin yazıcı etiketini okutur ve iade sonrası aynı stok kaydını açar', () => {
    add('Etiket ' + tag, 5).then(id => {
      assign(id, 2);
      cy.request(stock + '/items?category=' + category).then(({ body }) => {
        const part = body.data.find((entry: { sourceEquipment?: string }) => entry.sourceEquipment === id);
        cy.get(`[data-testid="inventory-qr-${part._id}"]`).click();
        cy.window().then(win => { cy.stub(win, 'print').as('print'); });
        cy.contains('button', 'Yazdır').click();
        cy.get('@print').should('have.been.calledOnce');
        cy.get('[data-inventory-label] svg').then($svg => {
          const markup = new XMLSerializer().serializeToString($svg[0]);
          const label = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(markup);
          cy.get('[aria-label="QR kodu kapat"]').click();
          const scanLabel = () => {
            const checkStopped = useLabelCamera(label);
            cy.intercept('GET', '**/api/scan/*').as('scanStock');
            cy.contains('button', 'QR Tara').click();
            cy.contains('button', 'Kamerayı Başlat').click();
            cy.wait('@scanStock', { requestTimeout: 15000 }).then(({ response }) => {
              expect(response?.statusCode).to.eq(200);
              expect(response?.headers['cache-control']).to.contain('no-store');
              expect(response?.body.equipment._id).to.eq(id);
            });
            checkStopped();
            cy.location('search').should('eq', '?id=' + id);
            cy.contains('h1', 'Etiket ' + tag).should('be.visible');
          };
          scanLabel();
          cy.contains('section', 'Projelerdeki adetler').should('contain', '2 Adet').and('contain', 'Konser ' + tag);
          cy.contains('3 Adet').should('be.visible');
          closeProject('COMPLETED');
          scanLabel();
          cy.contains('section', 'Projelerdeki adetler').should('contain', 'İade bekliyor').and('contain', '2 Adet');
          cy.get('[data-testid="allocation-return-' + part._id + '"]').click();
          cy.get('form input[type=number]').clear().type('2');
          save();
          cy.wait('@returnStock').its('response.statusCode').should('eq', 200);
          cy.reload();
          cy.contains('5 Adet').should('be.visible');
          cy.contains('Projelerdeki adetler').should('not.exist');
        });
      });
    });
  });

  it('10 adetten 4 çıkar, 1 iade edilir, iptal sonrası kalan 3 adet teslim bekler', () => {
    add('Hoparlör ' + tag, 10).then(id => {
      cy.request(api + '/dashboard/stats').its('body.stats.equipment').as('initialStats');
      assign(id, 4);
      cy.get<{ total: number; available: number; inUse: number }>('@initialStats').then(initial => {
        cy.request(api + '/dashboard/stats').its('body.stats.equipment').should('include', {
          total: initial.total, available: initial.available - 4, inUse: initial.inUse + 4,
        });
        cy.request(api + '/dashboard/charts').its('body.charts.equipmentStatus').should('deep.include', {
          name: 'IN_USE', value: initial.inUse + 4,
        });
        cy.request(api + '/analytics/dashboard').then(({ body }) => {
          expect(body.equipment.byType).to.deep.include({ type: 'Ses ' + tag, count: 10 });
          expect(body.equipment.inUseByProject.find((p: { projectId: string }) => p.projectId === project)?.count).to.eq(4);
        });
      });
      cy.request({ method: 'DELETE', url: stock + '/items/' + id, failOnStatusCode: false }).its('status').should('eq', 409);
      cy.reload();
      row(id).should('contain', '6 Adet').and('contain', 'Depo ' + tag);
      cy.request(stock + '/items?category=' + category).then(r => {
        expect(r.body.pagination.total).to.eq(2);
        const part = r.body.data.find((entry: { status: string }) => entry.status === 'IN_USE');
        expect(part).to.include({ quantity: 4, sourceEquipment: id });
        row(part._id).should('contain', '4 Adet').and('contain', 'Sahne ' + tag);
        cy.get(`[data-testid="inventory-return-${part._id}"]`).click();
        cy.get('form input[type=number]').should('have.value', '1');
        save();
        cy.wait('@returnStock').its('response.statusCode').should('eq', 200);
        cy.reload();
        row(id).should('contain', '7 Adet');
        row(part._id).should('contain', '3 Adet');
        closeProject('CANCELLED');
        getItem(id).its('quantity').should('eq', 7);
        cy.get<{ total: number; available: number; inUse: number; pendingReturn: number }>('@initialStats').then(initial => {
          cy.request(api + '/dashboard/stats').its('body.stats.equipment').should('include', {
            total: initial.total, available: initial.available - 3, inUse: initial.inUse, pendingReturn: initial.pendingReturn + 3,
          });
          cy.request(api + '/dashboard/charts').its('body.charts.equipmentStatus').should('deep.include', {
            name: 'RETURN_PENDING', value: initial.pendingReturn + 3,
          });
        });
        receivePending(part._id, 3);
        cy.get('@initialStats').then(initial => {
          cy.request(api + '/dashboard/stats').its('body.stats.equipment').should('deep.equal', initial);
        });
        row(id).should('contain', '10 Adet').and('contain', 'Müsait');
        cy.request(stock + '/items?category=' + category).then(result => {
          expect(result.body.data).to.have.length(1);
          expect(result.body.data[0]).to.include({ _id: id, status: 'AVAILABLE', quantity: 10 });
        });
      });
    });
  });

  it('ürün formunda depo oluşturur, detaydan konum değiştirir ve hareketi kaydeder', () => {
    const destination = 'İkinci Depo ' + tag;
    cy.intercept('POST', '**/api/inventory/locations').as('newLocation');
    cy.get(`[data-testid="inventory-category-filter"] option[value="${category}"]`).should('exist');
    cy.get('[data-testid="inventory-add-trigger"]').click();
    cy.get('form input[type=text]').first().type('Sehpa ' + tag);
    cy.get('form select').first().select(category);
    cy.get('button[aria-label="Yeni depo ekle"]').click();
    cy.get('input[placeholder="Yeni depo adı"]').type(destination);
    cy.get('button[aria-label="Depoyu kaydet"]').click();
    cy.wait('@newLocation').then(({ response }) => {
      expect(response?.statusCode).to.eq(201);
      cy.get('form select[aria-label="Konum"]').should('have.value', response?.body.data._id);
    });
    save();
    cy.wait('@createStock').then(({ response }) => {
      expect(response?.statusCode).to.eq(201);
      const id = response?.body.data._id;
      created.add(id);
      cy.reload();
      row(id).should('contain', destination);
      cy.visit('/admin/inventory/view/?id=' + id);
      cy.contains('button', 'Düzenle').click();
      cy.get(`#edit-location option[value="${warehouse}"]`).should('exist');
      cy.get('#edit-location').select(warehouse);
      save();
      cy.wait('@updateStock').its('response.statusCode').should('eq', 200);
      cy.reload();
      getItem(id).its('location._id').should('eq', warehouse);
      cy.request(stock + '/history/' + id).then(({ body }) => {
        const move = body.data.find((log: { action: string }) => log.action === 'MOVE');
        expect(move.fromLocation.name).to.eq(destination);
        expect(move.toLocation._id).to.eq(warehouse);
      });
    });
  });

  it('son adet de çıktığında stokta yok gösterir, ikinci adetli kayıtla karıştırmaz', () => {
    add('Stand ' + tag, 3).then(id => {
      add('Kablo ' + tag, 2).then(other => {
        assign(id, 3);
        cy.reload();
        row(id).should('contain', 'Stokta yok').and('contain', '0 Adet');
        row(id).find('[title="Projeye Çık"]').should('not.exist');
        cy.request(stock + '/items?location=' + warehouse).then(({ body }) => {
          expect(body.data).to.have.length(1);
          expect(body.data[0]).to.include({ _id: other, quantity: 2 });
        });
        closeProject('COMPLETED');
        getItem(id).then(source => {
          expect(source.quantity).to.eq(0);
          receivePending(source.allocations[0]._id, 3);
        });
        row(id).should('contain', '3 Adet').and('contain', 'Müsait');
        row(other).should('contain', '2 Adet');
      });
    });
  });
});
