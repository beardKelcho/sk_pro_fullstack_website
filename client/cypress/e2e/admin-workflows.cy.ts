// Successful create/update/delete paths are exercised by the lifecycle specs.
// Cancellation must leave no record, even when the draft is valid.
describe('Admin panelinde iptal ve vazgeçme', () => {
  beforeEach(() => { cy.loginAsAdmin(); });

  it('kullanıcı eklemeyi iptal ettiğinde listeye döner ve kayıt oluşturmaz', () => {
    cy.intercept('POST', '**/api/users').as('createUser');
    cy.visit('/admin/users/add/');
    cy.get('#name').type('Geçici Kullanıcı');
    cy.get('#email').type(`cancel-${Date.now()}@example.com`);
    cy.get('#role').select('Teknisyen');
    cy.get('#password').type('TestOnly!83746', { log: false });
    cy.contains('form button', 'İptal').click();
    cy.location('pathname').should('match', /^\/admin\/users\/?$/);
    cy.get('@createUser.all').should('have.length', 0);
  });

  it('taslak projeyi seçili durumuyla birlikte iptal eder', () => {
    cy.intercept('POST', '**/api/projects').as('createProject');
    cy.visit('/admin/projects/add/');
    cy.get('#name').type('Taslak proje');
    cy.get('#status').select('Onay Bekleyen');
    cy.contains('form button', /^İptal$/).click();
    cy.location('pathname').should('match', /^\/admin\/projects\/?$/);
    cy.get('@createProject.all').should('have.length', 0);
  });

  it('medya seçiminden vazgeçmek silme isteği göndermez', () => {
    cy.intercept('DELETE', '**/api/site-images*').as('removeImage');
    cy.visit('/admin/site-images/');
    cy.contains('button', 'Seçim Yap').click();
    cy.contains('button', 'Vazgeç').click();
    cy.contains('button', 'Seçim Yap').should('be.visible');
    cy.get('@removeImage.all').should('have.length', 0);
  });

  it('ilişkisiz etiket oluşturmaz, QR taslağını ve tarayıcıyı kapatır', () => {
    cy.intercept('POST', '**/api/qr-codes').as('createQr');
    cy.visit('/admin/qr-codes/');
    cy.contains('button', 'Yeni QR Kod').click();
    cy.get('select[aria-label="Kayıt türü"]').select('Proje');
    cy.contains('button', 'QR Kod Oluştur').should('be.disabled');
    cy.contains('button', 'Vazgeç').click();
    cy.contains('button', 'QR Kod Oluştur').should('not.exist');
    cy.get('@createQr.all').should('have.length', 0);
    cy.contains('button', 'QR Tara').click();
    cy.get('input[name=qrContent]').type('{bad}', { parseSpecialCharSequences: false });
    cy.contains('button', /^Tara$/).click();
    cy.contains('[role=alert]', 'Geçerli bir ekipman kodu').should('be.visible');
    cy.get('button[aria-label="QR tarayıcıyı kapat"]').click();
    cy.get('input[name=qrContent]').should('not.exist');
  });
});
