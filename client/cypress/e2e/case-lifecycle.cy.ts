import { useLabelCamera } from '../support/qrCamera';

describe('Kasa ve proje stok döngüsü', () => {
  const api = Cypress.env('NEXT_PUBLIC_API_URL') || 'http://localhost:5001/api';
  const cases = api + '/cases';
  const tag = String(Date.now());
  const name = 'Kasa ' + tag;
  const item = 'Kablo ' + tag;
  let client: string, project: string, category: string, equipment: string;
  let id: string, qrCode: string;
  let extraProject = '';
  const accounts: string[] = [];
  const row = () => cy.contains('tr', name);
  const checkStock = (count: number) => cy.request(api + '/inventory/items/' + equipment)
    .its('body.data.quantity').should('eq', count);

  beforeEach(() => {
    cy.loginAsAdmin();
    cy.request('POST', api + '/clients', { name, email: 'case-' + tag + '@example.com' }).then(r => {
      client = r.body._id;
      return cy.request('POST', api + '/projects', {
        name, location: 'Sahne', client, status: 'ACTIVE', startDate: '2027-02-01', endDate: '2027-02-02'
      });
    }).then(r => { project = r.body.project._id; });
    cy.request('POST', api + '/inventory/categories', { name }).then(r => {
      category = r.body.data._id;
      return cy.request('POST', api + '/inventory/items', {
        name: item, category, trackingType: 'BULK', quantity: 5
      });
    }).then(r => { equipment = r.body.data._id; });
    cy.intercept('POST', '**/api/cases').as('create');
    cy.intercept('PUT', '**/api/cases/*').as('save');
    cy.intercept('DELETE', '**/api/cases/*').as('remove');
    cy.intercept('POST', '**/api/cases/receive').as('receive');
    cy.intercept('POST', '**/api/cases/process-qr').as('scan');
    cy.visit('/admin/cases/');
    cy.contains('Yeni Kasa Ekle').click();
    cy.get('#name').type(name);
    cy.contains('h3', item).click();
    cy.contains('li', item).find('input[type=number]').should('have.attr', 'max', '5');
    cy.get('form input[type=number]').clear().type('2').should('have.value', '2');
    cy.contains('button', 'Kasa Oluştur').then(button => {
      button[0].click();
      button[0].click();
    });
    cy.wait('@create').then(({response}) => {
      expect(response?.statusCode, response?.body.message).to.eq(201);
      id = response?.body.case._id;
      qrCode = response?.body.case.qrCode;
      expect(response?.body.case.items[0].quantity).to.eq(2);
    });
    cy.get('@create.all').should('have.length', 1);
    row().should('contain', 'Atanmadı');
    row().contains('summary', '1 çeşit · 2 adet').click();
    row().contains('li', '2 × ' + item).should('be.visible');
  });

  afterEach(() => {
    if (accounts.length) cy.loginAsAdmin();
    if (id) cy.request({ url: cases + '/' + id, failOnStatusCode: false }).then(r => {
      if (r.body.case?.status === 'PENDING') cy.request('DELETE', cases + '/' + id);
    });
    if (extraProject) {
      cy.request('DELETE', api + '/projects/' + extraProject);
      extraProject = '';
    }
    if (project) cy.request('DELETE', api + '/projects/' + project);
    if (equipment) cy.request('DELETE', api + '/inventory/items/' + equipment);
    if (category) cy.request('DELETE', api + '/inventory/categories/' + category);
    if (client) cy.request('DELETE', api + '/clients/' + client);
    for (const user of accounts.splice(0)) cy.request('DELETE', api + '/users/' + user);
  });

  it('bekleyen kasayı silmeden önce iptal eder, onayla siler ve stok değişmez', () => {
    const confirm = cy.stub().onFirstCall().returns(false).onSecondCall().returns(true);
    cy.on('window:confirm', confirm);
    row().contains('button', 'Sil').click();
    cy.get('@remove.all').should('have.length', 0);
    row().contains('button', 'Sil').click();
    cy.wait('@remove').its('response.statusCode').should('eq', 200);
    cy.reload();
    cy.request({url: cases + '/' + id, failOnStatusCode:false}).its('status').should('eq', 404);
    cy.contains('tr', name).should('not.exist');
    checkStock(5);
  });

  it('ekipman seçimi tekrarlı QR ile silinmez, kasa etiketi formdan stok düşmez', () => {
    cy.request({ method: 'DELETE', url: api + '/inventory/items/' + equipment, failOnStatusCode: false })
      .its('status').should('eq', 409);
    cy.visit('/admin/projects/add/');
    const qr = 'input[placeholder="QR kod okutun..."]';
    cy.get(qr).type(JSON.stringify({ id: equipment, name: 'Eski isim' }), { parseSpecialCharSequences: false });
    cy.get(qr).type('{enter}');
    cy.contains('Seçilenler (1)').should('be.visible');
    cy.get(qr).should('have.value', '').type(equipment + '{enter}');
    cy.get(qr).should('have.value', '');
    cy.contains('Seçilenler (1)').should('be.visible');
    cy.contains('button', 'Kamera').click();
    cy.get('input[name=qrContent]').type(qrCode + '{enter}');
    cy.contains('[role=alert]', 'Kasa Yönetimi').should('be.visible');
    cy.get('@scan.all').should('have.length', 0);
    checkStock(5);
  });

  it('proje QR ile yalnız seçilen adedi çıkarır, tekrar okumada korur ve satır kaldırılınca teslim onayı bekler', () => {
    const qr = 'input[placeholder="QR kod okutun..."]';
    const amount = 'input[aria-label="' + item + ' çıkış adedi"]';
    cy.intercept('POST', '**/api/projects').as('addJob');
    cy.intercept('PUT', '**/api/projects/*').as('editJob');
    cy.visit('/admin/projects/add/');
    cy.get('#name').type('Çekim ' + tag);
    cy.get('#customerName').type(name);
    cy.contains('[data-testid="customer-option"]', name).click();
    cy.get('#location').type('İzmir');
    cy.get('#startDate').clear().type('2027-02-03');
    cy.get('#endDate').clear().type('2027-02-04');
    cy.get(qr).type(equipment + '{enter}');
    cy.get(amount).should('have.value', '1').and('have.attr', 'max', '5');
    cy.get(amount).clear().type('2');
    cy.get(qr).type(equipment + '{enter}').should('have.value', '');
    cy.get(amount).should('have.value', '2');
    checkStock(5);
    cy.get('[data-testid="project-submit"]').click();
    cy.wait('@addJob').then(({ response }) => {
      expect(response?.statusCode).to.eq(201);
      extraProject = response?.body.project._id;
      const edit = () => cy.visit('/admin/projects/edit/?id=' + extraProject);
      checkStock(3);
      edit();
      cy.contains('Projede · 2 adet').scrollIntoView({ offset: { top: -160, left: 0 } }).should('be.visible');
      cy.get(qr).type(equipment + '{enter}');
      cy.get(amount).should('have.value', '1');
      cy.get('form button[type=submit]').click();
      cy.wait('@editJob').its('response.statusCode').should('eq', 200);
      checkStock(2);
      edit();
      cy.contains('Projede · 3 adet').scrollIntoView({ offset: { top: -160, left: 0 } }).should('be.visible');
      cy.get('[aria-label="Ekipmanı çıkar"]').focus().click();
      cy.get('form button[type=submit]').click();
      cy.wait('@editJob').its('response.statusCode').should('eq', 200);
      checkStock(2);
      edit();
      cy.contains('İade bekliyor · 3 adet').should('exist');
      cy.request(api + '/inventory/items/' + equipment).then(({ body }) => {
        const allocation = body.data.allocations[0];
        expect(allocation.status).to.eq('RETURN_PENDING');
        cy.request('POST', api + '/inventory/return-to-warehouse', {
          equipmentId: allocation._id, quantity: 3, expectedUpdatedAt: allocation.updatedAt,
        });
      });
      checkStock(5);
    });
  });

  it('teknisyen etiketi okuyabilir ama kasayı depodan çıkaramaz', () => {
    cy.request('PUT', cases + '/' + id, { name, project, items: [{ equipment, quantity: 2 }] });
    cy.request('POST', api + '/users', {
      name: 'Kasa Test', email: 'case-roles-' + tag + '@example.com', password: 'RoleTest!937', role: 'TEKNISYEN',
    }).then(({ body }) => {
      cy.loginAsUser(body.user.email, 'RoleTest!937');
      cy.request(api + '/scan/' + equipment).its('body.equipment._id').should('eq', equipment);
      cy.request({ method: 'POST', url: cases + '/process-qr', body: { qrCode }, failOnStatusCode: false })
        .its('status').should('eq', 403);
      cy.request({ method: 'POST', url: cases + '/receive', body: { qrCode }, failOnStatusCode: false })
        .its('status').should('eq', 403);
      cy.loginAsAdmin();
      cy.request('DELETE', api + '/users/' + body.user._id);
      checkStock(5);
    });
  });

  it('proje yöneticisi kasayı hazırlar, depo çıkarır, firma sahibi projeyi kapatır', () => {
    const password = 'CaseTest!' + tag;
    const login = (role: string) => {
      const email = 'case-' + role.toLowerCase() + '-' + tag + '@example.com';
      cy.loginAsAdmin();
      cy.request('POST', api + '/users', { name: 'Kasa ' + role, email, password, role })
        .then(({ body }) => { accounts.push(body.user._id); });
      cy.loginAsUser(email, password);
      cy.request(api + '/auth/profile').its('body.user.role').should('eq', role);
      cy.visit('/admin/cases/');
      row().should('contain', qrCode);
    };

    login('PROJE_YONETICISI');
    cy.contains('button', 'Kasa QR Tara').should('not.exist');
    row().contains('Düzenle').click();
    cy.get('#project').select(project);
    cy.get('form input[type=number]').clear().type('3');
    cy.contains('button', 'Kaydet').click();
    cy.wait('@save').its('response.statusCode').should('eq', 200);
    cy.visit('/admin/cases/');
    row().contains('li', '3 × ' + item).should('be.visible');
    cy.request(cases + '/' + id).its('body.case.project._id').should('eq', project);
    checkStock(5);

    login('TEKNISYEN');
    cy.contains('button', 'Kasa QR Tara').should('not.exist');
    row().should('not.contain', 'Düzenle').and('not.contain', 'Sil');
    checkStock(5);

    login('DEPO_SORUMLUSU');
    row().should('not.contain', 'Düzenle').and('not.contain', 'Sil');
    cy.contains('button', 'Kasa QR Tara').click();
    cy.get('input[name=qrContent]').type(qrCode);
    cy.contains('button', /^Tara$/).click();
    cy.wait('@scan').its('response.statusCode').should('eq', 200);
    cy.reload();
    row().should('contain', 'Çıkış Yapıldı');
    checkStock(2);
    cy.visit('/admin/inventory/');
    cy.get('[data-testid="inventory-edit-' + equipment + '"]').closest('tr').should('contain', '2 Adet');
    cy.request(api + '/inventory/items?category=' + category).then(({ body }) => {
      expect(body.data).to.have.length(2);
      const assigned = body.data.find((entry: { status: string }) => entry.status === 'IN_USE');
      expect(assigned).to.include({ quantity: 3, sourceEquipment: equipment });
    });

    login('FIRMA_SAHIBI');
    row().should('contain', 'Çıkış Yapıldı');
    cy.intercept('PUT', '**/api/projects/*').as('closeProject');
    cy.visit('/admin/projects/edit/?id=' + project);
    cy.get('#status').select('COMPLETED');
    cy.get('form button[type=submit]').click();
    cy.wait('@closeProject').its('response.statusCode').should('eq', 200);
    cy.visit('/admin/cases/');
    row().should('contain', 'Proje kapandı').and('contain', 'İade bekliyor');
    checkStock(2);
    cy.loginAsUser('case-depo_sorumlusu-' + tag + '@example.com', password);
    cy.visit('/admin/cases/');
    cy.contains('button', 'Kasa QR Tara').click();
    cy.get('input[name=qrContent]').type(qrCode + '{enter}');
    cy.get('dialog button[type=submit]').should('be.disabled');
    cy.contains('button', 'Kalanı sağlam işaretle').click();
    cy.contains('button', 'Vazgeç').click();
    checkStock(2);
    cy.visit('/admin/inventory/');
    cy.contains('button', 'QR Tara').click();
    cy.get('input[name=qrContent]').type(qrCode + '{enter}');
    cy.location('search').should('eq', '?qr=' + qrCode);
    cy.contains('Okutulan kasa').should('exist');
    checkStock(2);
    row().contains('button', 'Teslim al').click();
    cy.get('dialog input').first().type('1');
    cy.contains('button', 'Teslimi kaydet').click();
    cy.wait('@receive').its('response.statusCode').should('eq', 200);
    cy.reload();
    row().should('contain', 'İade bekliyor · 2 adet');
    checkStock(3);
    row().contains('button', 'Teslim al').click();
    cy.contains('button', 'Kalanı sağlam işaretle').click();
    cy.contains('button', 'Teslimi kaydet').click();
    cy.wait('@receive').its('response.statusCode').should('eq', 200);
    cy.reload();
    row().should('contain', 'Teslim alındı');
    row().find('button').should('not.contain', 'Teslim al');
    cy.visit('/admin/qr-codes/');
    cy.contains('button', 'QR Tara').click();
    cy.get('input[name=qrContent]').type(qrCode + '{enter}');
    cy.location('search').should('eq', '?qr=' + qrCode);
    row().should('contain', 'Teslim alındı');
    checkStock(5);
    cy.visit('/admin/inventory/');
    cy.get('[data-testid="inventory-edit-' + equipment + '"]').closest('tr')
      .should('contain', '5 Adet').and('contain', 'Müsait');
    checkStock(5);
    cy.request(api + '/inventory/items?category=' + category).its('body.data').should('have.length', 1);
  });

  it('proje ve adedi günceller, QR çıktısı alır, çıkış ve kapanışı doğrular', () => {
    const body = {name, project, items: [{equipment, quantity: 6}]};
    cy.request({method:'POST', url:cases, body, failOnStatusCode:false}).its('status').should('eq',400);
    row().contains('Düzenle').click();
    cy.get('#project').select(project);
    cy.get('form input[type=number]').should('have.value', '2').clear().type('3');
    cy.contains('button','Kaydet').click();
    cy.wait('@save').its('response.statusCode').should('eq', 200);
    row().should('contain', qrCode);
    cy.reload();
    cy.request(cases + '/' + id).then(r => {
      expect(r.body.case.project._id).to.eq(project);
      expect(r.body.case.items[0].quantity).to.eq(3);
    });
    checkStock(5);
    row().find('[data-tip="QR Kod Yazdır"]').click();
    cy.get<HTMLCanvasElement>('canvas').should('be.visible').then($canvas => {
      useLabelCamera($canvas[0].toDataURL('image/png'));
    });
    const write = cy.stub();
    cy.window().then(win => {
      cy.stub(win, 'open').returns({document: {write,close: cy.stub()}});
      cy.stub(win.HTMLAnchorElement.prototype, 'click').as('png').callsFake(function(this: HTMLAnchorElement) {
        expect(this.href).to.match(/^data:image\/png;base64,iVBOR/);
        expect(this.download).to.match(/-qr.png$/);
      });
    });
    cy.contains('button','PNG İndir').click();
    cy.get('@png').should('have.been.calledOnce');
    cy.contains('button','Yazdır').click().then(() => {
      expect(write.firstCall.args[0]).to.contain(qrCode).and.contain('window.print()');
    });
    cy.get('[aria-label="Kapat"]').filter(':visible').last().click();
    const confirm = cy.stub().onFirstCall().returns(false).onSecondCall().returns(true);
    cy.on('window:confirm', confirm);
    cy.contains('button','Kasa QR Tara').click();
    cy.get('input[name=qrContent]').type(qrCode.toLowerCase());
    cy.contains('button', /^Tara$/).click();
    cy.wrap(confirm).should('have.been.calledOnce').then(() => {
      expect(confirm.firstCall.args[0]).to.contain('Proje: ' + name).and.contain('3 × ' + item);
    });
    cy.get('@scan.all').should('have.length', 0);
    checkStock(5);
    cy.get('input[name=qrContent]').clear();
    cy.contains('button', 'Kamerayı Başlat').click();
    cy.wait('@scan', { requestTimeout: 15000 }).its('response.statusCode').should('eq',200);
    checkStock(2);
    cy.request({method:'POST',url:cases + '/process-qr',body:{qrCode},failOnStatusCode:false}).its('status').should('eq',409);
    cy.request({method:'DELETE',url:cases + '/' + id,failOnStatusCode:false}).its('status').should('eq',409);
    row().should('contain','Çıkış Yapıldı').and('not.contain','Düzenle');
    cy.request('PUT', api + '/projects/' + project, {status:'COMPLETED'});
    checkStock(2);
    cy.reload();
    row().should('contain', 'Proje kapandı');
    cy.contains('button', 'Kasa QR Tara').click();
    cy.get('input[name=qrContent]').type(qrCode + '{enter}');
    cy.get('dialog input').eq(0).type('1');
    cy.get('dialog input').eq(1).type('1');
    cy.get('dialog input').eq(2).type('2');
    cy.get('dialog button[type=submit]').should('be.disabled');
    cy.get('dialog input').eq(2).clear().type('1');
    cy.contains('button', 'Teslimi kaydet').click();
    cy.wait('@receive').its('response.statusCode').should('eq', 200);
    cy.reload();
    row().should('contain', 'Hasar veya kayıp');
    row().contains('summary', '1 çeşit').click();
    row().should('contain', 'Sağlam 1 · Hasarlı 1 · Kayıp 1 · Bekleyen 0');
    checkStock(3);
    cy.request(api + '/inventory/items?category=' + category).then(({ body: records }) => {
      expect(records.data.map((e: { status: string }) => e.status).sort()).to.deep.eq(['AVAILABLE', 'MAINTENANCE', 'MISSING']);
      expect(records.data.reduce((n: number, e: { quantity: number }) => n + e.quantity, 0)).to.eq(5);
      for (const record of records.data) {
        if (record.status === 'MAINTENANCE') {
          cy.request(api + '/maintenance?equipment=' + record._id).then(({ body: repairs }) => {
            expect(repairs.maintenances).to.have.length(1);
            const repair = repairs.maintenances[0];
            expect(repair.status).to.eq('IN_PROGRESS');
            const url = api + '/maintenance/' + repair._id;
            cy.request('PUT', url, { status: 'COMPLETED' });
            cy.request(api + '/inventory/items/' + record._id).its('body.data.status').should('eq', 'AVAILABLE');
            cy.request('DELETE', url);
          });
        }
        if (record._id !== equipment) cy.request('DELETE', api + '/inventory/items/' + record._id);
      }
    });
    cy.request({method:'POST',url:cases,body:{name,project,items:[{equipment,quantity:1}]},failOnStatusCode:false}).its('status').should('eq',400);
  });
});
