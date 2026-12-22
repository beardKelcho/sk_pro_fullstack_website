describe('Webhook yönetimi', () => {
  it('yönetici oturumuyla webhook sayfasını açar', () => {
    cy.loginAsAdmin();
    cy.visit('/admin/webhooks/');
    cy.location('pathname').should('match', /^\/admin\/webhooks\/?$/);
    cy.contains('h1', 'Webhook Yönetimi').should('be.visible');
  });
});
