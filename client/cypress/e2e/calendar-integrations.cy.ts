describe('Takvim bağlantıları ve dosya işlemleri', () => {
  const api = Cypress.env('NEXT_PUBLIC_API_URL') || 'http://localhost:5001/api';
  beforeEach(() => cy.loginAsAdmin());

  it('ayarlar açılır, sağlayıcı hatası görünür ve kullanıcı takvime dönebilir', () => {
    cy.intercept('GET', '**/calendar/google/auth', { statusCode: 503, body: { message: 'Google bağlantısı yapılandırılmamış.' } });
    cy.visit('/admin/calendar');
    cy.contains('a', 'Takvim Bağlantıları').click();
    cy.contains('button', 'Google İle Bağlan').click();
    cy.contains('[role="alert"]', 'Google bağlantısı yapılandırılmamış').should('be.visible');
    cy.contains('a', 'Takvime dön').click();
    cy.contains('h1', 'Proje Takvimi').should('be.visible');
  });

  for (const provider of ['google', 'outlook']) {
    it(`${provider} dönüşü doğru sağlayıcıya yalnızca bir kez iletilir`, () => {
      const state = `test-${provider}`;
      cy.intercept('GET', `**/calendar/${provider}/auth`, {
        url: `/admin/calendar/settings/?state=${state}&code=demo`, state,
      });
      cy.intercept('POST', `**/calendar/${provider}/callback`, { success: true }).as('callback');
      cy.visit('/admin/calendar/settings/');
      cy.contains('button', provider === 'google' ? 'Google İle Bağlan' : 'Outlook İle Bağlan').click();
      cy.wait('@callback').its('request.body').should('deep.equal', { code: 'demo', state });
      cy.location('search').should('eq', '');
      cy.reload();
      cy.contains('button', 'Google İle Bağlan').should('be.visible');
      cy.get('@callback.all').should('have.length', 1);
    });
  }

  it('bilinmeyen dönüş isteğinde bağlantı kurulmaz', () => {
    cy.intercept('POST', '**/calendar/*/callback').as('callback');
    cy.visit('/admin/calendar/settings/?code=demo&state=unknown');
    cy.contains('[role="alert"]', 'doğrulanamadı').should('be.visible');
    cy.get('@callback.all').should('have.length', 0);
  });

  it('iCal dosyasını indirir ve takvimde kalır', () => {
    cy.intercept('GET', '**/api/calendar/ics?*').as('export');
    cy.visit('/admin/calendar');
    cy.contains('button', 'iCal İndir').click();
    cy.wait('@export').its('response.statusCode').should('eq', 200);
    cy.readFile('cypress/downloads/skpro-calendar.ics').should('include', 'BEGIN:VCALENDAR').and('include', 'END:VCALENDAR');
    cy.get('h1').should('contain', 'Proje Takvimi');
  });

  it('bozuk dosyayı açıklar, geçerli projeyi tek gün olarak içe aktarır', () => {
    cy.visit('/admin/calendar');
    cy.contains('button', 'iCal İçe Aktar').click();
    cy.contains('h2', 'iCal Dosyası İçe Aktar').should('be.visible');
    cy.intercept('POST', '**/api/calendar/import').as('import');
    const upload = (contents: string) => cy.get('input[accept*=".ics"]').selectFile({
      contents: Cypress.Buffer.from(contents), fileName: 'takvim.ics', mimeType: 'text/calendar',
    });
    upload('invalid');
    cy.wait('@import').its('response.statusCode').should('eq', 400);
    cy.contains('[role="alert"]', 'geçerli etkinlik').should('be.visible');
    upload(['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'SUMMARY:E2E Takvim', 'DTSTART;VALUE=DATE:20261212',
      'DTEND;VALUE=DATE:20261213', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n'));
    cy.wait('@import').then(({ response }) => {
      expect(response?.statusCode).to.eq(200);
      const project = response?.body.result.projects[0];
      expect(project.endDate).to.equal(project.startDate);
      cy.contains('h2', 'iCal Dosyası İçe Aktar').should('not.exist');
      cy.request('DELETE', `${api}/projects/${project._id}`);
    });
  });
});
