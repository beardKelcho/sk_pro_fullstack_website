describe('Ziyaretçi ve yönetim akışları', () => {
  it('ana sayfa bölümleri ve menü bağlantıları açılır', () => {
    cy.visit('/'); cy.get('nav a').should('have.length.at.least', 3);
    cy.get('#contact').scrollIntoView(); cy.get('#contact form input[type="email"]').should('be.visible');
    cy.get('#contact form textarea').should('be.visible'); cy.get('#contact form button[type="submit"]').should('be.visible');
  });
  it('proje görselini büyütür ve kapatır', () => {
    cy.intercept('GET', '**/api/showcase-projects', { data: [{ _id: 'lightbox-test', type: 'photo', title: 'E2E Galeri', category: 'Test', coverUrl: '/logo.png', imageUrls: ['/logo.png'], order: 0 }] }).as('projects');
    cy.visit('/'); cy.wait('@projects');
    cy.get('#projects').scrollIntoView(); cy.get('img[alt="E2E Galeri"]').click({ force: true });
    cy.get('[role="dialog"][aria-label="E2E Galeri"]').should('be.visible');
    cy.get('button[aria-label="Görseli kapat"]').click(); cy.get('[role="dialog"]').should('not.exist');
  });
  it('bilinmeyen adres 404 sayfasına gider', () => {
    cy.visit('/nonexistent-page', { failOnStatusCode: false }); cy.contains(/404|bulunamadı/i).should('be.visible');
  });
  it('hatalı parola yönetim paneline erişim vermez', () => {
    cy.visit('/admin/login'); cy.get('input[name="email"]').type('wrong@example.com'); cy.get('input[name="password"]').type('wrongpassword');
    cy.intercept('POST', '**/api/auth/login').as('login'); cy.get('button[type="submit"]').click();
    cy.wait('@login').its('response.statusCode').should('eq', 401); cy.location('pathname').should('contain', '/admin/login');
  });
  for (const width of [375, 768, 1440]) {
    it(`${width}px görünümde ana içerik taşmaz`, () => {
      cy.viewport(width, 900); cy.visit('/');
      cy.get('body').should('be.visible');
      cy.document().then(doc => expect(doc.documentElement.scrollWidth).to.be.at.most(width + 1));
    });
  }
  for (const [route, heading] of [['users', 'Kullanıcı'], ['projects', 'Proje'], ['qr-codes', 'QR'], ['site-images', 'Medya Kütüphanesi']]) {
    it(`${route} yönetim ekranı açılır`, () => {
      cy.loginAsAdmin(); cy.visit(`/admin/${route}`); cy.get('h1').should('contain.text', heading);
    });
  }
  it('pasif kullanıcı oluşturur ve ek profil alanlarını tekrar açar', () => {
    const api = Cypress.env('NEXT_PUBLIC_API_URL') || 'http://localhost:5001/api';
    cy.loginAsAdmin();
    cy.visit('/admin/users/add');
    cy.get('[name="name"]').type('E2E Kullanıcı');
    cy.get('[name="email"]').type(`profile-${Date.now()}@example.com`);
    cy.get('[name="password"]').type('TestOnly!83746');
    cy.get('[name="status"]').select('Pasif');
    cy.get('[name="department"]').select('Medya');
    cy.get('[name="bio"]').type('E2E biyografi');
    cy.get('[name="emergencyContact"]').type('Test 5555555555');
    cy.intercept('POST', '**/api/users').as('createUser');
    cy.get('form button[type="submit"]').click();
    cy.wait('@createUser').then(({ response }) => {
      expect(response?.statusCode).to.eq(201);
      const user = response?.body.user;
      expect(user).to.include({ department: 'Medya', isActive: false, bio: 'E2E biyografi', emergencyContact: 'Test 5555555555' });
      cy.visit(`/admin/users/view?id=${user._id}`);
      cy.contains('E2E biyografi').should('be.visible');
      cy.intercept('GET', '**/api/projects?*teamMember=*').as('assigned');
      cy.contains('button', /^Projeler$/).click();
      cy.wait('@assigned').its('response.body.total').should('eq', 0);
      cy.contains('Bu kullanıcı henüz hiçbir projeye atanmamış.').should('be.visible');
      cy.intercept('GET', '**/api/audit-logs?user=*').as('activity');
      cy.contains('button', /^Aktivite$/).click();
      cy.wait('@activity').its('response.statusCode').should('eq', 200);
      cy.contains('Bu kullanıcı için kayıtlı aktivite yok.').should('be.visible');
      cy.visit(`/admin/users/edit?id=${user._id}`);
      cy.get('[name="department"]').should('have.value', 'Medya');
      cy.get('[name="bio"]').clear().type('Güncel biyografi');
      cy.intercept('PUT', '**/api/users/*').as('editUser');
      cy.get('form button[type="submit"]').click();
      cy.wait('@editUser').its('response.statusCode').should('eq', 200);
      cy.request(`${api}/users/${user._id}`).its('body.user').should('include', { isActive: false, bio: 'Güncel biyografi' });
      cy.intercept('DELETE', '**/api/users/*').as('removeUser');
      cy.visit('/admin/users/');
      cy.get('#search').type(user.email);
      cy.contains('tr', user.email).contains('button', /^Sil$/).click();
      cy.contains('h3', 'Kullanıcıyı Sil').parent().parent().contains('button', /^Sil$/).click();
      cy.wait('@removeUser').its('response.statusCode').should('eq', 200);
      cy.request({url: api + '/users/' + user._id, failOnStatusCode:false}).its('status').should('eq',404);
    });
  });
});
