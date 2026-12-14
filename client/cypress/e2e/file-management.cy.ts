describe('Dosya Yönetimi', () => {
  const file = { filename: 'test.pdf', path: 'general/test.pdf', size: 1024, type: 'document', url: '/test.pdf', mimetype: 'application/pdf', uploadedAt: '2026-01-01T00:00:00Z' };
  beforeEach(() => {
    cy.loginAsAdmin();
    cy.intercept('GET', '**/api/upload/list*', { success: true, files: [file], total: 1, page: 1, limit: 50, totalPages: 1 }).as('listFiles');
    cy.visit('/admin/files/');
    cy.wait('@listFiles');
  });

  it('dosya adı ve boyutu listelenir', () => {
    cy.contains('test.pdf').should('be.visible');
    cy.contains('1 KB').should('be.visible');
  });
  it('dosya tipi filtresi API sorgusuna uygulanır', () => {
    cy.get('select').select('site-images');
    cy.wait('@listFiles').its('request.query.type').should('eq', 'site-images');
  });
  it('arama API sorgusuna uygulanır', () => {
    cy.intercept({ method: 'GET', pathname: '/api/upload/list', query: { search: 'test' } }, { success: true, files: [], total: 0, page: 1, totalPages: 1 }).as('searchFinal');
    cy.get('input[placeholder="Dosya ara..."]').type('test');
    cy.wait('@searchFinal').its('request.query.search').should('eq', 'test');
    cy.get('input[placeholder="Dosya ara..."]').should('have.value', 'test');
  });
  it('dosya seçme düğmesi etkindir', () => {
    cy.contains('button', /Dosya Yükle/).should('be.enabled');
  });
  it('seçilen PDF yüklenir ve liste yenilenir', () => {
    cy.intercept('POST', '**/api/upload/single', { success: true, file }).as('upload');
    cy.get('input[type="file"]').selectFile({ contents: Cypress.Buffer.from('%PDF-1.4\nTest'), fileName: 'test.pdf', mimeType: 'application/pdf' }, { force: true });
    cy.contains('1 dosya seçildi').should('be.visible');
    cy.contains('button', /^Yükle$/).click();
    cy.wait('@upload').its('response.statusCode').should('eq', 200);
    cy.contains('başarıyla yüklendi').should('be.visible');
  });
  it('dosya görüntüleme bağlantısı kaydın adresini kullanır', () => {
    cy.contains('a', 'Görüntüle').should('have.attr', 'href', '/test.pdf');
  });
  it('onaylanan silme isteği doğru dosyaya gönderilir', () => {
    cy.intercept('DELETE', '**/api/upload/test.pdf?type=general', { success: true }).as('deleteFile');
    cy.on('window:confirm', text => { expect(text).to.include('silmek'); return true; });
    cy.contains('button', /^Sil$/).click();
    cy.wait('@deleteFile').its('response.statusCode').should('eq', 200);
    cy.contains('Dosya başarıyla silindi').should('be.visible');
  });
  it('dosya kategorileri arasında genel ve video bulunur', () => {
    cy.get('select option[value="general"]').should('exist');
    cy.get('select option[value="videos"]').should('exist');
  });
});
