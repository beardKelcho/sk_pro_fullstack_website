import { useLabelCamera } from '../support/qrCamera';

describe('Bakım yaşam döngüsü', () => {
  const api = Cypress.env('NEXT_PUBLIC_API_URL') || 'http://localhost:5001/api';
  let equipmentId: string; let categoryId: string; let technician: string; let maintenanceId: string | undefined;
  beforeEach(() => {
    maintenanceId = undefined; cy.loginAsAdmin();
    cy.request(`${api}/users`).then(r => { technician = (r.body.users[0]._id || r.body.users[0].id); });
    cy.request('POST', `${api}/inventory/categories`, { name: `Bakım Testi ${Date.now()}`, slug: `bakim-${Date.now()}` }).then(r => {
      categoryId = r.body.data._id;
      return cy.request('POST', `${api}/inventory/locations`, { name: `Test Deposu ${Date.now()}`, type: 'WAREHOUSE' });
    }).then(r => cy.request('POST', `${api}/inventory/items`, { name: 'Bakım Test Ekipmanı', category: categoryId, location: r.body.data._id, trackingType: 'SERIALIZED', serialNumber: `TEST-${Date.now()}`, quantity: 1 }))
      .then(r => { equipmentId = r.body.data._id; });
  });
  afterEach(() => {
    if (maintenanceId) {
      cy.request('PUT', `${api}/maintenance/${maintenanceId}`, { status: 'CANCELLED' });
      cy.request('DELETE', `${api}/maintenance/${maintenanceId}`);
    }
    if (equipmentId) cy.request('DELETE', `${api}/inventory/items/${equipmentId}`);
    if (categoryId) cy.request('DELETE', `${api}/inventory/categories/${categoryId}`);
  });
  it('bakım oluşturur, başlatır ve tamamlayarak ekipmanı müsait yapar', () => {
    cy.visit('/admin/maintenance/add');
    cy.get('#equipmentId').select(equipmentId); cy.get('#assignedTo').select(technician);
    cy.get('#startDate').clear().type('2026-12-15'); cy.get('#description').type('E2E bakım kontrolü');
    cy.get('#endDate').type('2026-12-16');
    cy.get('#nextMaintenanceDate').type('2028-01-10');
    const partInput = () => cy.get('input[placeholder="Parça adı ve detayı"]');
    partInput().type('Yedek').next('button').click();
    cy.get('[aria-label="Yedek parçasını kaldır"]').click();
    partInput().type('Fan').next('button').click();
    cy.intercept('POST', '**/api/maintenance').as('create'); cy.get('button[type="submit"]').click();
    cy.wait('@create').then(r => { expect(r.response?.statusCode).to.eq(201); maintenanceId = r.response?.body.maintenance._id; });
    cy.contains('tr', 'E2E bakım kontrolü').should('be.visible');
    cy.intercept('GET', '**/api/export?type=maintenance&format=csv').as('download');
    cy.contains('button', 'Dışa Aktar').click();
    cy.wait('@download').its('response.statusCode').should('eq', 200);
    cy.readFile('cypress/downloads/maintenance-export.csv').should('contain', 'E2E bakım kontrolü');
    cy.contains('tr', 'E2E bakım kontrolü').contains('Görüntüle').click();
    cy.contains('h1', 'Bakım detayı').should('be.visible');
    cy.reload();
    cy.contains('dd', 'Yedek').should('not.exist');
    cy.contains('dd', 'Fan').should('be.visible');
    cy.contains('dd', '10.01.2028').should('be.visible');
    cy.contains('a', 'Düzenle').click();
    cy.get('#startDate').should('have.value', '2026-12-15');
    cy.get('#endDate').should('have.value', '2026-12-16');
    cy.get('#nextMaintenanceDate').should('have.value', '2028-01-10').clear();
    cy.get('button[aria-label="Fan parçasını kaldır"]').click();
    partInput().type('Sigorta').next('button').click();
    cy.get('#status').select('Devam Ediyor'); cy.intercept('PUT', '**/api/maintenance/*').as('update'); cy.get('button[type="submit"]').click();
    cy.wait('@update').its('response.statusCode').should('eq', 200);
    cy.request(`${api}/inventory/items/${equipmentId}`).its('body.data.status').should('eq', 'MAINTENANCE');
    cy.then(() => cy.visit(`/admin/maintenance/edit?id=${maintenanceId}`));
    cy.get('#startDate').should('have.value', '2026-12-15');
    cy.get('#nextMaintenanceDate').should('have.value', '');
    cy.get('button[aria-label="Sigorta parçasını kaldır"]').should('exist');
    cy.get('button[aria-label="Fan parçasını kaldır"]').should('not.exist');
    cy.get('#status').select('Tamamlandı'); cy.get('button[type="submit"]').click(); cy.wait('@update').its('response.statusCode').should('eq', 200);
    cy.request(`${api}/inventory/items/${equipmentId}`).its('body.data.status').should('eq', 'AVAILABLE');
    cy.contains('tr', 'E2E bakım kontrolü').contains('button', /^Sil$/).click();
    cy.intercept('DELETE', '**/api/maintenance/*').as('deleteMaintenance');
    cy.contains('h3', 'Bakım Kaydını Sil').parent().parent().contains('button', /^Sil$/).click();
    cy.wait('@deleteMaintenance').its('response.statusCode').should('eq', 200);
    cy.then(() => {
      cy.request({ url: api + '/maintenance/' + maintenanceId, failOnStatusCode: false }).its('status').should('eq', 404);
      maintenanceId = undefined;
    });
  });
  it('geçersiz tarihleri reddeder ve tamamlanma tarihini tekrar kaydederken korur', () => {
    const body = {
      equipment: equipmentId, assignedTo: technician, type: 'REPAIR', description: 'Geçmiş bakım',
      scheduledDate: '2026-01-12', plannedEndDate: '2026-01-13', status: 'COMPLETED',
    };
    cy.request({
      method: 'POST', url: api + '/maintenance', failOnStatusCode: false,
      body: { ...body, plannedEndDate: '2026-01-11' },
    }).its('status').should('eq', 400);
    cy.request('POST', api + '/maintenance', body).then(({ body: { maintenance } }) => {
      maintenanceId = maintenance._id;
      expect(maintenance.completedDate).to.be.a('string');
      const url = api + '/maintenance/' + maintenanceId;
      cy.request({
        method: 'PUT', url, failOnStatusCode: false, body: { nextMaintenanceDate: '2026-01-10' },
      }).its('status').should('eq', 400);
      cy.request('PUT', url, { status: 'COMPLETED', notes: 'Kontrol edildi' })
        .its('body.maintenance.completedDate').should('eq', maintenance.completedDate);
    });
  });
  it('eksik form kaydedilmez', () => {
    cy.visit('/admin/maintenance/add'); cy.get('button[type="submit"]').click();
    cy.get('#equipmentId').should('have.value', ''); cy.location('pathname').should('contain', '/add');
  });
  it('QR kodunu oluşturur, projeye okutur, düzenler ve siler', () => {
    cy.visit('/admin/qr-codes');
    cy.contains('button', 'Yeni QR Kod').click();
    cy.get('select[aria-label="İlişkili kayıt"]').select(equipmentId);
    cy.intercept('POST', '**/api/qr-codes').as('createQr');
    cy.contains('button', 'QR Kod Oluştur').click();
    cy.wait('@createQr').then(({ response }) => {
      expect(response?.statusCode).to.eq(201);
      const { _id, code } = response?.body.qrCode;
      cy.get('a[download]').should('have.attr', 'href').and('match', /^data:image\/png;base64,/);
      cy.visit('/admin/projects/add');
      cy.get('input[placeholder="QR kod okutun..."]').type(`${code}{enter}`);
      cy.contains('Seçilenler (1)').should('be.visible');
      cy.location('pathname').should('include', '/projects/add');
      cy.request(`${api}/qr-codes/${_id}`).its('body.scanHistory').should('have.length', 1);
      // Supply a real encoded label as a video stream without requesting a device camera.
      cy.intercept('GET', '**/api/inventory/items*').as('projectInventory');
      cy.visit('/admin/projects/add');
      cy.wait('@projectInventory').its('response.statusCode').should('be.oneOf', [200, 304]);
      cy.contains('button', 'Kamera').click();
      cy.contains('h2', 'QR Kod Tarama').should('be.visible');
      const checkStopped = useLabelCamera(response?.body.qrImage);
      cy.intercept('POST', '**/api/qr-codes/scan').as('cameraScan');
      cy.contains('button', 'Kamerayı Başlat').click();
      cy.wait('@cameraScan', { requestTimeout: 15000 }).then(({ request, response: scan }) => {
        expect(request.body.qrContent).to.eq(code);
        expect(scan?.statusCode).to.eq(200);
        expect(scan?.body.relatedItem._id).to.eq(equipmentId);
      });
      cy.contains('Seçilenler (1)').should('be.visible');
      cy.contains('QR Kod Tarama').should('not.exist');
      checkStopped();
      cy.request(`${api}/qr-codes/${_id}`).its('body.scanHistory').should('have.length', 2);
      cy.visit(`/admin/qr-codes?id=${_id}`);
      cy.contains('button', /^Düzenle$/).click();
      cy.contains('h3', 'QR Kod Düzenle').parent().find('input[type="text"]').clear().type('Yeni Başlık');
      cy.contains('h3', 'QR Kod Düzenle').parent().find('input[type=checkbox]').uncheck();
      cy.intercept('PUT', '**/api/qr-codes/*').as('editQr');
      cy.contains('button', /^Kaydet$/).click();
      cy.wait('@editQr').its('response.statusCode').should('eq', 200);
      cy.contains('Yeni Başlık').should('be.visible');
      cy.reload();
      cy.contains('Pasif').should('be.visible');
      cy.request({ method: 'POST', url: api + '/qr-codes/scan', body: { qrContent: code }, failOnStatusCode: false })
        .its('status').should('eq', 403);
      cy.request(api + '/qr-codes/' + _id).its('body.qrCode.scanCount').should('eq', 2);
      cy.contains('button', /^Düzenle$/).click();
      cy.contains('h3', 'QR Kod Düzenle').parent().find('input[type=checkbox]').check();
      cy.contains('button', /^Kaydet$/).click();
      cy.wait('@editQr').its('response.body.qrCode.isActive').should('eq', true);
      cy.request('POST', api + '/qr-codes/scan', { qrContent: code }).its('body.relatedItem._id').should('eq', equipmentId);
      cy.contains('button', /^Sil$/).click();
      cy.intercept('DELETE', '**/api/qr-codes/*').as('deleteQr');
      cy.contains('h3', 'QR Kod Sil').parent().contains('button', /^Sil$/).click();
      cy.wait('@deleteQr').its('response.statusCode').should('eq', 200);
    });
  });
});
