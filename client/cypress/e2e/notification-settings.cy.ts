describe('Bildirim tercihleri', () => {
  beforeEach(() => cy.loginAsAdmin());
  it('e-posta tercihini kaydeder ve yeniden yüklemede korur', () => {
    cy.intercept('PUT', '**/api/notification-settings').as('save');
    cy.visit('/admin/notification-settings');
    cy.get('input[name="emailEnabled"]').then(input => {
      const original = input.prop('checked');
      cy.wrap(input).click(); cy.contains('button', /Kaydet/).click(); cy.wait('@save').its('response.statusCode').should('eq', 200);
      cy.contains('Ayarlar başarıyla kaydedildi!').scrollIntoView().should('be.visible');
      cy.reload(); cy.get('input[name="emailEnabled"]').should(original ? 'not.be.checked' : 'be.checked');
      cy.get('input[name="emailEnabled"]').click(); cy.contains('button', /Kaydet/).click(); cy.wait('@save');
    });
  });
  it('push desteği olmayan tarayıcıda durumu açıklar', () => {
    cy.visit('/admin/notification-settings', { onBeforeLoad(win) { delete (win as any).PushManager; } });
    cy.contains('Bu tarayıcı push bildirimlerini desteklemiyor').should('be.visible');
  });
});
