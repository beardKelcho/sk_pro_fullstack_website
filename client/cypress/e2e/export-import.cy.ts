describe('Export/Import Yönetimi', () => {
  beforeEach(() => cy.loginAsAdmin());

  it('export sayfası tüm veri türlerini sunar', () => {
    cy.visit('/admin/export/');
    cy.contains('h1', 'Veri Dışa Aktar').should('be.visible');
    ['inventory', 'projects', 'tasks', 'clients', 'maintenance', 'users'].forEach(type => {
      cy.get(`[data-testid="export-menu-trigger-${type}"]`).should('be.visible');
    });
  });

  ['inventory', 'projects'].forEach(type => {
    it(`${type} CSV çıktısını gerçek API üzerinden indirir`, () => {
      cy.intercept('GET', `**/api/export?type=${type}&format=csv*`).as('export');
      cy.visit('/admin/export/');
      cy.get(`[data-testid="export-menu-trigger-${type}"]`).click();
      cy.get(`[data-testid="export-option-${type}-csv"]`).click();
      cy.wait('@export').then(({ response }) => {
        expect(response?.statusCode).to.eq(200);
        expect(response?.headers['content-type']).to.include('text/csv');
      });
    });
  });

  it('export menüsünde CSV Excel PDF formatları seçilebilir', () => {
    cy.visit('/admin/export/');
    cy.get('[data-testid="export-menu-trigger-inventory"]').click();
    ['csv', 'excel', 'pdf'].forEach(format => cy.get(`[data-testid="export-option-inventory-${format}"]`).should('be.visible'));
  });

  it('import sayfası veri türünü seçtirir', () => {
    cy.visit('/admin/import/');
    cy.get('#import-type').select('inventory');
    cy.contains('button', 'Dosya Yükle').click();
    cy.contains('h2', 'Envanter İçe Aktar').should('be.visible');
  });

  it('JSON dosyası seçilir ve satır hataları modal kapanmadan gösterilir', () => {
    cy.intercept('POST', '**/api/import*', { statusCode: 200, body: {
      success: true, message: 'Bir satır aktarıldı', result: { success: 1, failed: 1, errors: [{ row: 2, field: 'general', message: 'Müşteri bulunamadı' }], warnings: [] },
    } }).as('import');
    cy.visit('/admin/import/');
    cy.contains('button', 'Dosya Yükle').click();
    cy.get('input[type="file"]').selectFile({ contents: Cypress.Buffer.from('[{"name":"Test"}]'), fileName: 'projects.json', mimeType: 'application/json' });
    cy.contains('button', 'Import Et').click();
    cy.wait('@import');
    cy.contains('h2', 'Proje İçe Aktar').should('be.visible');
    cy.contains('Müşteri bulunamadı').should('be.visible');
  });

  it('iCal bağlantısı takvimdeki içe aktarma akışına ulaşır', () => {
    cy.visit('/admin/import/');
    cy.contains('a', 'iCal').click();
    cy.contains('button', 'iCal İçe Aktar').click();
    cy.get('input[type="file"]').should('have.attr', 'accept').and('include', '.ics');
  });
});
