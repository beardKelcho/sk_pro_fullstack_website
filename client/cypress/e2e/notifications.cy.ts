describe('Bildirim işlemleri', () => {
  beforeEach(() => cy.loginAsAdmin());
  function open() {
    let rows = [{ _id: 'notification-1', title: 'Test bildirimi', message: 'Kontrol mesajı', type: 'SYSTEM', read: false, createdAt: new Date().toISOString() }];
    cy.intercept('GET', '**/api/notifications?*', req => {
      const result = rows.filter(n => req.query.read == null || n.read === (req.query.read === 'true'));
      req.reply({ success: true, notifications: result, unreadCount: rows.filter(n => !n.read).length, total: result.length, count: result.length, page: 1, totalPages: 1 });
    }).as('list');
    cy.intercept('PATCH', '**/api/notifications/notification-1/read', req => { rows[0].read = true; req.reply({ success: true, notification: rows[0] }); }).as('read');
    cy.intercept('PATCH', '**/api/notifications/read-all', req => { rows.forEach(n => n.read = true); req.reply({ success: true, modifiedCount: rows.length }); }).as('all');
    cy.intercept('DELETE', '**/api/notifications/notification-1', req => { rows = []; req.reply({ success: true }); }).as('delete');
    cy.visit('/admin/notifications'); cy.wait('@list');
  }
  it('bildirimin içeriğini ve okunmamış sayısını gösterir', () => { open(); cy.contains('Test bildirimi').should('be.visible'); cy.contains('1 okunmamış bildirim').should('be.visible'); });
  it('okundu işlemi okunmamış filtresinden kaydı çıkarır', () => {
    open(); cy.contains('button', /^Okunmamış/).click(); cy.wait('@list');
    cy.contains('button', /^Okundu İşaretle$/).click(); cy.wait('@read'); cy.wait('@list');
    cy.contains('Test bildirimi').should('not.exist'); cy.contains('Okunmamış bildirim bulunmuyor').should('be.visible');
  });
  it('tümünü okundu işaretler', () => { open(); cy.contains('button', /Tümünü Okundu/).click(); cy.wait('@all'); cy.wait('@list'); cy.contains('Tüm bildirimler okundu').should('be.visible'); });
  it('silme listeyi ve sayacı günceller', () => { open(); cy.contains('button', /^Sil$/).click(); cy.wait('@delete'); cy.wait('@list'); cy.contains('Test bildirimi').should('not.exist'); });
});
