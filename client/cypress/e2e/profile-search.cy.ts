describe('Kullanıcı hesabı ve kişisel aramalar', { scrollBehavior: 'center' }, () => {
  const api = Cypress.env('NEXT_PUBLIC_API_URL') || 'http://localhost:5001/api';
  let id = '';
  beforeEach(() => {
    id = '';
    cy.loginAsAdmin();
  });
  afterEach(() => {
    if (id) {
      cy.loginAsAdmin();
      cy.request('DELETE', api + '/users/' + id);
    }
  });

  it('yetenek ve adresi tekrar açar, iptal edilen şifreyi temizler ve yeni şifreyle giriş yapar', () => {
    const email = 'skills-' + Date.now() + '@example.com';
    const password = 'NewTest!' + Date.now();
    const skill = (value: string) => {
      cy.get('input[placeholder="Yeni yetenek ekle"]').type(value);
      cy.contains('form button', /^Ekle$/).click();
    };
    cy.intercept('POST', '**/api/users').as('add');
    cy.intercept('PUT', '**/api/users/*').as('save');
    cy.visit('/admin/users/add/');
    cy.get('#name').type('Ekip Test');
    cy.get('#email').type(email);
    cy.get('#password').type('TestOnly!83746', { log: false });
    cy.get('#address').type('Çiçek Sokak');
    cy.get('#city').click();
    cy.get('[aria-label="İl ara"]').type('izmir');
    cy.contains('button', /^İzmir$/).click();
    cy.get('#district').click();
    cy.contains('button', /^Bornova$/).click();
    cy.get('#address').should('have.value', 'Çiçek Sokak');
    skill('Kamera');
    skill('Işık');
    cy.contains('span', 'Işık').find('button').click();
    cy.get('form button[type=submit]').click();
    cy.wait('@add').then(({ response }) => {
      expect(response?.statusCode).to.eq(201);
      id = response?.body.user._id;
      const url = api + '/users/' + id;
      cy.visit('/admin/users/edit/?id=' + id);
      cy.get('#district').should('have.value', 'Bornova');
      cy.contains('span', 'Işık').should('not.exist');
      cy.contains('span', 'Kamera').find('button').click();
      skill('Ses');
      cy.get('form button[type=submit]').click();
      cy.wait('@save').its('response.statusCode').should('eq', 200);
      cy.request(url).its('body.user.skills').should('deep.eq', ['Ses']);
      cy.visit('/admin/users/view/?id=' + id);
      cy.contains('Çiçek Sokak, Bornova, İzmir').should('be.visible');
      cy.contains('button', /^Şifre Değiştir$/).click();
      cy.get('#newPassword').type('Cancelled!41', { log: false });
      cy.contains('[role=dialog] button', 'İptal').click();
      cy.contains('button', /^Şifreyi Değiştir$/).click();
      cy.get('#newPassword').should('have.value', '').type(password, { log: false }).should('have.focus');
      cy.get('#confirmPassword').type(password, { log: false }).should('have.focus');
      cy.get('[role=dialog] button[type=submit]').click();
      cy.wait('@save').its('response.statusCode').should('eq', 200);
      cy.get('#newPassword').should('not.exist');
      // This newly created account has no cached Cypress session.
      cy.loginAsUser(email, password);
      cy.request(api + '/auth/profile').its('body.user.email').should('eq', email);
    });
  });

  it('iki aşamalı girişi geri alıp yeni doğrulama isteğiyle oturum açar', () => {
    const email = 'two-step-' + Date.now() + '@example.com';
    const password = 'Test!' + Date.now() + 'a';
    const control = (name: string) => cy.get('[data-testid="two-factor-' + name + '"]');
    const signIn = () => {
      cy.get('input[name=email]').clear().type(email);
      cy.get('input[name=password]').clear().type(password, { log: false });
      cy.get('form button[type=submit]').click();
      cy.get('#twoFactorBackupCode').should('be.visible');
    };
    cy.request('POST', api + '/users', { name: 'Test Hesap', email, password, role: 'TEKNISYEN' }).then(({ body }) => {
      id = body.user._id;
      cy.loginAsUser(email, password);
    });
    cy.intercept('POST', '**/api/two-factor/setup').as('setup');
    cy.intercept('POST', '**/api/two-factor/verify').as('verify');
    cy.intercept('POST', '**/api/two-factor/verify-login').as('login2');
    cy.visit('/admin/two-factor/');
    control('enable-button').click();
    cy.wait('@setup', { log: false }).then(({ response }) => {
      const codes = response?.body.backupCodes;
      control('backup-input').type(codes[0], { log: false });
      control('verify-submit').click();
      cy.wait('@verify').its('response.statusCode').should('eq', 200);
      cy.reload();
      control('disable-button').click();
      cy.contains('button', 'İptal').click();
      cy.reload();
      control('status-card').should('contain.text', '2FA Aktif');
      cy.get('[aria-label="Profil menüsü"]').click();
      cy.contains('header button', 'Çıkış Yap').click();
      cy.location('pathname').should('include', '/admin/login');
      signIn();
      cy.contains('button', /^Geri$/).click();
      signIn();
      cy.get('#twoFactorBackupCode').type(codes[1], { log: false });
      cy.contains('button', 'Doğrula ve Giriş Yap').click();
      cy.wait('@login2', { log: false }).its('response.statusCode').should('eq', 200);
      cy.location('pathname').should('include', '/dashboard');
      cy.reload();
      cy.request(api + '/auth/profile').its('body.user.email').should('eq', email);
    });
  });

  it('teknisyenin kaydettiği aramayı yeniden açar, siler ve kendi geçmişini temizler', () => {
    const term = 'Kayit' + Date.now();
    const email = term.toLowerCase() + '@example.com';
    const password = 'Test!' + Date.now() + 'a';
    const search = () => cy.get('input[aria-label="Global arama"]');
    const open = () => cy.get('button[aria-label="Arama"]').click();
    const saved = () => cy.contains('button', 'Kaydedilmiş').click();
    cy.request('POST', api + '/users', { name: 'Test Teknisyen', email, password, role: 'TEKNISYEN' }).then(({ body }) => {
      id = body.user._id;
      cy.loginAsUser(email, password);
    });
    cy.intercept('POST', '**/api/search/saved').as('save');
    cy.intercept('GET', '**/api/search?q=' + term + '*').as('query');
    cy.intercept('DELETE', '**/api/search/saved/*').as('delete');
    cy.intercept('DELETE', '**/api/search/history').as('clear');
    cy.visit('/admin/dashboard/');
    open();
    search().type(term);
    cy.wait('@query').its('response.statusCode').should('be.oneOf', [200, 304]);
    cy.get('[aria-label="Aramayı kaydet"]').click();
    cy.wait('@save').its('response.statusCode').should('eq', 201);
    cy.contains('button', 'Tüm Modüller').should('be.visible');
    cy.request(api + '/search/saved').its('body.savedSearches.0.filters.query').should('eq', term);
    cy.reload();
    open();
    saved();
    cy.contains('button', 'Tüm Modüller').click();
    search().should('have.value', term);
    cy.wait('@query').its('response.statusCode').should('be.oneOf', [200, 304]);
    cy.get('[aria-label="Aramayı temizle"]').click();
    saved();
    cy.get('[aria-label="' + term + ' aramasını sil"]').click();
    cy.wait('@delete').its('response.statusCode').should('eq', 200);
    cy.contains('button', /^Geçmiş/).click();
    cy.contains('button', term).filter(':visible').should('be.visible');
    cy.contains('button', /^Temizle$/).click();
    cy.wait('@clear').its('response.statusCode').should('eq', 200);
    cy.reload();
    open();
    saved();
    cy.contains('Henüz kaydedilmiş arama yok').should('be.visible');
    cy.request(api + '/search/saved').its('body.savedSearches').should('be.empty');
    cy.request(api + '/search/history').its('body.history').should('be.empty');
  });
});
