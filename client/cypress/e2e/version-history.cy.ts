describe('Gerçek proje sürüm geçmişi', () => {
  const api = Cypress.env('NEXT_PUBLIC_API_URL') || 'http://localhost:5001/api';
  let projectId: string; let clientId: string;
  beforeEach(() => {
    cy.loginAsAdmin();
    cy.request('POST', `${api}/clients`, { name: 'Sürüm Testi', email: `version-${Date.now()}@example.com` }).then(r => {
      clientId = r.body._id || r.body.id;
      return cy.request('POST', `${api}/projects`, { name: 'Sürüm İlk Ad', client: clientId, startDate: '2026-12-15', status: 'PLANNING' });
    }).then(r => { projectId = r.body.project._id; return cy.request('PUT', `${api}/projects/${projectId}`, { name: 'Sürüm İkinci Ad' }); });
  });
  afterEach(() => {
    if (projectId) cy.request('DELETE', `${api}/projects/${projectId}`);
    if (clientId) cy.request('DELETE', `${api}/clients/${clientId}`);
  });
  function openHistory() {
    cy.visit(`/admin/projects/edit?id=${projectId}`);
    cy.contains('button', /Versiyon Geçmişi/).click();
    cy.get('[role="dialog"]').should('be.visible');
  }
  it('kaydedilmiş iki sürümü ve değişen alanları gösterir', () => {
    openHistory(); cy.get('[role="dialog"]').within(() => {
      cy.contains('v1').should('be.visible'); cy.contains('v2').should('be.visible');
      cy.contains('button', /Değişiklikleri Göster/).click(); cy.contains('Sürüm İlk Ad').should('be.visible'); cy.contains('Sürüm İkinci Ad').should('be.visible');
    });
  });
  it('ilk sürüme geri döner ve yenilenmiş formu gösterir', () => {
    openHistory(); cy.on('window:confirm', () => true);
    cy.intercept('POST', '**/version-history/Project/*/rollback/1').as('rollback');
    cy.get('[role="dialog"]').contains('span', /^v1$/).closest('div.border').contains('button', 'Bu Versiyona Geri Dön').click();
    cy.wait('@rollback').its('response.statusCode').should('eq', 200);
    cy.get('input[name="name"]').should('have.value', 'Sürüm İlk Ad');
    cy.request(`${api}/projects/${projectId}`).its('body.project.name').should('eq', 'Sürüm İlk Ad');
  });
  it('versiyon ID ucu doğru kaydı döndürür', () => {
    cy.request(`${api}/version-history/Project/${projectId}`).then(r => {
      cy.request(`${api}/version-history/version/${r.body.versions[0]._id}`).its('body.version.version').should('eq', 2);
    });
  });
});
