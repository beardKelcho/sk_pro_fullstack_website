describe('Oturum yönetimi', () => {
  beforeEach(() => cy.loginAsAdmin());
  function open() {
    const date = new Date().toISOString();
    let sessions = ['current', 'other'].map(_id => ({ _id, createdAt: date, lastActivity: date, expiresAt: date, deviceInfo: { browser: 'Chrome', os: 'macOS', ipAddress: '127.0.0.1' } }));
    cy.intercept('GET', '**/api/sessions', req => req.reply({ success: true, currentSessionId: 'current', sessions })).as('sessions');
    cy.intercept('DELETE', '**/api/sessions/other', req => { sessions = sessions.slice(0, 1); req.reply({ success: true }); }).as('terminate');
    cy.intercept('DELETE', '**/api/sessions/all/others', req => { sessions = sessions.slice(0, 1); req.reply({ success: true, terminatedCount: 1 }); }).as('others');
    cy.visit('/admin/sessions'); cy.wait('@sessions');
  }
  it('mevcut oturumu tanır ve kapatma seçeneğini yalnız diğer oturumda gösterir', () => {
    open(); cy.contains('Bu Cihaz').should('be.visible');
    cy.contains('Chrome').should('be.visible');
    cy.contains('button', /^Sonlandır$/).should('have.length', 1);
  });
  it('diğer oturumu sonlandırır ve listeyi yeniler', () => {
    open(); cy.on('window:confirm', () => true);
    cy.contains('button', /^Sonlandır$/).click(); cy.wait('@terminate'); cy.wait('@sessions');
    cy.contains('button', /^Sonlandır$/).should('not.exist'); cy.contains('Bu Cihaz').should('be.visible');
  });
  it('tüm diğer oturumları kapatırken mevcut oturumu korur', () => {
    open(); cy.on('window:confirm', () => true);
    cy.contains('button', 'Tüm Diğer Oturumları Sonlandır').click(); cy.wait('@others'); cy.wait('@sessions');
    cy.contains('Bu Cihaz').should('be.visible'); cy.contains('button', 'Tüm Diğer Oturumları Sonlandır').should('not.exist');
  });
  it('iptal edilen sonlandırma isteği gönderilmez', () => {
    open(); const confirm = cy.stub().returns(false); cy.on('window:confirm', confirm);
    cy.contains('button', /^Sonlandır$/).click().then(() => expect(confirm).to.have.been.calledOnce);
    cy.get('@terminate.all').should('have.length', 0);
  });
});
