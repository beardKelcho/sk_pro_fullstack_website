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
    cy.intercept('POST', '**/api/maintenance').as('create'); cy.get('button[type="submit"]').click();
    cy.wait('@create').then(r => { expect(r.response?.statusCode).to.eq(201); maintenanceId = r.response?.body.maintenance._id; });
    cy.contains('E2E bakım kontrolü').should('be.visible');
    cy.then(() => cy.visit(`/admin/maintenance/edit?id=${maintenanceId}`));
    cy.get('#status').select('Devam Ediyor'); cy.intercept('PUT', '**/api/maintenance/*').as('update'); cy.get('button[type="submit"]').click();
    cy.wait('@update').its('response.statusCode').should('eq', 200);
    cy.request(`${api}/inventory/items/${equipmentId}`).its('body.data.status').should('eq', 'MAINTENANCE');
    cy.then(() => cy.visit(`/admin/maintenance/edit?id=${maintenanceId}`));
    cy.get('#status').select('Tamamlandı'); cy.get('button[type="submit"]').click(); cy.wait('@update').its('response.statusCode').should('eq', 200);
    cy.request(`${api}/inventory/items/${equipmentId}`).its('body.data.status').should('eq', 'AVAILABLE');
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
      cy.visit('/admin/projects/add');
      let track: MediaStreamTrack;
      cy.window().then(async win => {
        const canvas = win.document.createElement('canvas');
        canvas.width = 640;
        canvas.height = 480;
        const context = canvas.getContext('2d')!;
        const image = win.document.createElement('img');
        image.src = response?.body.qrImage;
        await image.decode();
        const frame = () => {
          context.fillStyle = 'white';
          context.fillRect(0, 0, 640, 480);
          context.drawImage(image, 220, 140, 200, 200);
        };
        frame();
        const stream = canvas.captureStream(10);
        track = stream.getVideoTracks()[0];
        const timer = win.setInterval(() => {
          if (track.readyState === 'ended') win.clearInterval(timer);
          else frame();
        }, 100);
        Cypress.sinon.stub(win.navigator.mediaDevices, 'getUserMedia').resolves(stream);
      });
      cy.intercept('POST', '**/api/qr-codes/scan').as('cameraScan');
      cy.contains('button', 'Kamera').click();
      cy.contains('button', 'Kamerayı Başlat').click();
      cy.wait('@cameraScan', { requestTimeout: 15000 }).its('response.statusCode').should('eq', 200);
      cy.contains('Seçilenler (1)').should('be.visible');
      cy.contains('QR Kod Tarama').should('not.exist');
      cy.then(() => expect(track.readyState).to.eq('ended'));
      cy.request(`${api}/qr-codes/${_id}`).its('body.scanHistory').should('have.length', 2);
      cy.visit(`/admin/qr-codes?id=${_id}`);
      cy.contains('button', /^Düzenle$/).click();
      cy.contains('h3', 'QR Kod Düzenle').parent().find('input[type="text"]').clear().type('Yeni Başlık');
      cy.intercept('PUT', '**/api/qr-codes/*').as('editQr');
      cy.contains('button', /^Kaydet$/).click();
      cy.wait('@editQr').its('response.statusCode').should('eq', 200);
      cy.contains('Yeni Başlık').should('be.visible');
      cy.contains('button', /^Sil$/).click();
      cy.intercept('DELETE', '**/api/qr-codes/*').as('deleteQr');
      cy.contains('h3', 'QR Kod Sil').parent().contains('button', /^Sil$/).click();
      cy.wait('@deleteQr').its('response.statusCode').should('eq', 200);
    });
  });
});
