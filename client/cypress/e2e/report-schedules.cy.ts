describe('Rapor zamanlaması', () => {
  const api = Cypress.env('NEXT_PUBLIC_API_URL') || 'http://localhost:5001/api';
  let id: string | undefined;
  beforeEach(() => { id = undefined; cy.loginAsAdmin(); });
  afterEach(() => { if (id) cy.request('DELETE', `${api}/report-schedules/${id}`); });
  it('rapor oluşturur, düzenler ve kaydedilen değerleri doğrular', () => {
    cy.visit('/admin/report-schedules/add');
    cy.get('input[name="name"]').type('E2E Haftalık Rapor');
    cy.get('select[name="reportType"]').select('PROJECTS');
    cy.get('input[type="email"]').type('test@example.com'); cy.contains('button', /^Ekle$/).click();
    cy.get('input[type="email"]').type('remove@example.com');
    cy.contains('button', /^Ekle$/).click();
    cy.contains('span', 'remove@example.com').find('button').click();
    cy.get('form select').eq(2).select('0').should('have.value', '0');
    cy.get('#isActive').uncheck();
    cy.intercept('POST', '**/api/report-schedules').as('create'); cy.get('button[type="submit"]').click();
    cy.wait('@create').then(r => { expect(r.response?.statusCode).to.eq(201); id = r.response?.body.schedule._id; expect(r.response?.body.schedule.schedule.dayOfWeek).to.eq(0); });
    cy.contains('E2E Haftalık Rapor').should('be.visible');
    cy.contains('h3', 'E2E Haftalık Rapor').parents().filter(':has(a)').first().contains('Düzenle').click();
    cy.contains('span', 'remove@example.com').should('not.exist');
    cy.contains('span', 'test@example.com').find('button').click();
    cy.get('input[type="email"]').type('edited@example.com');
    cy.contains('button', /^Ekle$/).click();
    cy.get('input[name="name"]').clear().type('E2E Aylık Rapor');
    cy.get('select[name="reportType"]').select('EQUIPMENT'); cy.get('select[name="type"]').select('MONTHLY');
    cy.intercept('PUT', '**/api/report-schedules/*').as('update'); cy.get('button[type="submit"]').click();
    cy.wait('@update').its('response.statusCode').should('eq', 200);
    cy.then(() => cy.request(`${api}/report-schedules/${id}`)).then(r => {
      expect(r.body.schedule.recipients).to.deep.equal(['edited@example.com']);
      expect(r.body.schedule).to.include({ name: 'E2E Aylık Rapor', reportType: 'EQUIPMENT', type: 'MONTHLY', isActive: false });
    });
    cy.then(() => cy.visit('/admin/report-schedules/edit/?id=' + id));
    cy.contains('span', 'edited@example.com').should('be.visible');
    cy.visit('/admin/report-schedules/');
    cy.intercept('DELETE', '**/api/report-schedules/*').as('remove');
    cy.contains('h3', 'E2E Aylık Rapor').parents().filter(':has(button)').first().contains('button', 'Sil').click();
    cy.wait('@remove').its('response.statusCode').should('eq', 200);
    cy.then(() => {
      const url = api + '/report-schedules/' + id;
      id = undefined;
      cy.request({url, failOnStatusCode:false}).its('status').should('eq', 404);
    });
    cy.reload();
    cy.contains('E2E Aylık Rapor').should('not.exist');
  });
  it('alıcı olmadan rapor oluşturmaz', () => {
    cy.visit('/admin/report-schedules/add'); cy.get('input[name="name"]').type('Eksik Alıcı'); cy.get('button[type="submit"]').click();
    cy.contains(/Lütfen tüm gerekli alanları doldurun/i).should('be.visible'); cy.location('pathname').should('contain', '/add');
  });
});
