describe('Proje galerisi', () => {
  beforeEach(() => cy.loginAsAdmin());
  it('boş galeride anlaşılır durum gösterir', () => {
    cy.intercept('GET', '**/api/site-images?category=project', { images: [], count: 0 });
    cy.visit('/admin/project-gallery'); cy.contains('h1', 'Proje Görselleri Yönetimi').should('be.visible');
    cy.contains(/henüz.*görsel/i).should('be.visible');
  });
  it('görsel ekleme penceresi açılır ve iptal edilir', () => {
    cy.visit('/admin/project-gallery'); cy.contains('button', /^Görsel Ekle$/).click();
    cy.get('input[type="file"]').should('exist'); cy.contains('button', /^İptal$/).click();
    cy.get('input[type="file"]').should('not.exist');
  });
  it('medya kütüphanesine geçer', () => {
    cy.visit('/admin/project-gallery'); cy.contains('Tüm Resimler').click(); cy.location('pathname').should('contain', '/admin/site-images');
    cy.contains('h1', 'Medya Kütüphanesi').should('be.visible');
  });
});
