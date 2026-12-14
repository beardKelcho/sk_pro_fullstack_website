describe('Sistem izleme', () => {
  beforeEach(() => cy.loginAsAdmin());
  it('gerçek API verilerini ve veritabanı durumunu gösterir', () => {
    cy.intercept('GET', '**/api/monitoring/dashboard*').as('metrics');
    cy.visit('/admin/monitoring'); cy.wait('@metrics').its('response.statusCode').should('eq', 200);
    cy.contains('h1', 'Monitoring Dashboard').should('be.visible');
    cy.contains('Veritabanı: Bağlı').should('be.visible');
    cy.contains('Ölçüm yok').should('be.visible');
  });
  it('zaman aralığı seçimini APIye gönderir ve yeniler', () => {
    cy.intercept('GET', '**/api/monitoring/dashboard*').as('metrics');
    cy.visit('/admin/monitoring'); cy.wait('@metrics');
    cy.contains('button', '7 Gün').click(); cy.wait('@metrics').its('request.query.timeRange').should('eq', '7d');
    cy.contains('button', /^Yenile$/).click(); cy.wait('@metrics');
  });
  it('404 hatasında sahte metrik göstermez ve yeniden denemeyi sağlar', () => {
    cy.intercept('GET', '**/api/monitoring/dashboard*', { statusCode: 404, body: { message: 'Unavailable' } }).as('failed');
    cy.visit('/admin/monitoring');
    cy.contains('Sistem verileri alınamadı', { timeout: 25000 }).should('be.visible');
    cy.contains('API Başarı Oranı').should('not.exist');
    cy.contains('button', 'Tekrar Dene').should('be.enabled');
  });
});
