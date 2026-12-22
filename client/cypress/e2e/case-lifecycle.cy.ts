import { useLabelCamera } from '../support/qrCamera';

describe('Kasa ve proje stok döngüsü', () => {
  const api = Cypress.env('NEXT_PUBLIC_API_URL') || 'http://localhost:5001/api';
  const cases = api + '/cases';
  const tag = String(Date.now());
  const name = 'Kasa ' + tag;
  const item = 'Kablo ' + tag;
  let client: string, project: string, category: string, equipment: string;
  let id: string, qrCode: string;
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
    cy.intercept('POST', '**/api/cases/process-qr').as('scan');
    cy.visit('/admin/cases/');
    cy.contains('Yeni Kasa Ekle').click();
    cy.get('#name').type(name);
    cy.contains('h3', item).click();
    cy.contains('li', item).find('input[type=number]').should('have.attr', 'max', '5');
    cy.get('form input[type=number]').clear().type('2').should('have.value', '2');
    cy.contains('button', 'Kasa Oluştur').click();
    cy.wait('@create').then(({response}) => {
      expect(response?.statusCode, response?.body.message).to.eq(201);
      id = response?.body.case._id;
      qrCode = response?.body.case.qrCode;
      expect(response?.body.case.items[0].quantity).to.eq(2);
    });
    row().should('contain', 'Atanmadı');
    row().contains('summary', '1 çeşit · 2 adet').click();
    row().contains('li', '2 × ' + item).should('be.visible');
  });

  afterEach(() => {
    if (id) cy.request({ url: cases + '/' + id, failOnStatusCode: false }).then(r => {
      if (r.body.case?.status === 'PENDING') cy.request('DELETE', cases + '/' + id);
    });
    if (project) cy.request('DELETE', api + '/projects/' + project);
    if (equipment) cy.request('DELETE', api + '/inventory/items/' + equipment);
    if (category) cy.request('DELETE', api + '/inventory/categories/' + category);
    if (client) cy.request('DELETE', api + '/clients/' + client);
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

  it('teknisyen etiketi okuyabilir ama kasayı depodan çıkaramaz', () => {
    cy.request('PUT', cases + '/' + id, { name, project, items: [{ equipment, quantity: 2 }] });
    cy.request('POST', api + '/users', {
      name: 'Kasa Test', email: 'case-roles-' + tag + '@example.com', password: 'RoleTest!937', role: 'TEKNISYEN',
    }).then(({ body }) => {
      cy.loginAsUser(body.user.email, 'RoleTest!937');
      cy.request(api + '/scan/' + equipment).its('body.equipment._id').should('eq', equipment);
      cy.request({ method: 'POST', url: cases + '/process-qr', body: { qrCode }, failOnStatusCode: false })
        .its('status').should('eq', 403);
      cy.loginAsAdmin();
      cy.request('DELETE', api + '/users/' + body.user._id);
      checkStock(5);
    });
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
    checkStock(5);
    cy.reload();
    row().should('contain', 'Proje kapandı');
    cy.request({method:'POST',url:cases,body:{name,project,items:[{equipment,quantity:1}]},failOnStatusCode:false}).its('status').should('eq',400);
  });
});
