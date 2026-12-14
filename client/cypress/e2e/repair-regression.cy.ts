describe('Onarım regresyonları', () => {
  const api = () => Cypress.env('NEXT_PUBLIC_API_URL') || 'http://localhost:5001/api';

  it('şifremi unuttum sayfası oturumsuz açılır ve isteği gönderir', () => {
    cy.intercept('POST', '**/api/auth/forgot-password', {
      statusCode: 200, body: { success: true, message: 'E-posta adresiniz kayıtlıysa sıfırlama bağlantısı gönderildi.' },
    }).as('resetRequest');
    cy.visit('/admin/login/');
    cy.contains('a', 'Şifremi unuttum').click();
    cy.get('input[type="email"]').type('test@example.com');
    cy.get('button[type="submit"]').click();
    cy.wait('@resetRequest').its('request.body').should('deep.equal', { email: 'test@example.com' });
    cy.contains('İstek alındı').should('be.visible');
  });

  it('müşteri bilgilerini gerçek API ile kaydeder, detay ve CSV çıktısında korur', () => {
    cy.loginAsAdmin();
    const name = `Onarım Müşterisi ${Date.now()}`;
    cy.request('POST', `${api()}/clients`, {
      name, contactPerson: 'Ayşe Test', industry: 'Televizyon', status: 'Inactive', notes: 'Türkçe: ıİğĞşŞ',
      email: `repair-${Date.now()}@example.com`,
    }).then(({ body }) => {
      const id = body._id || body.client?._id;
      expect(id).to.be.a('string');
      cy.visit(`/admin/clients/view/?id=${id}`);
      cy.contains(name).should('be.visible');
      cy.contains('Televizyon').should('be.visible');
      cy.contains('Ayşe Test').should('be.visible');
      cy.request(`${api()}/export?type=clients&format=csv`).then(response => {
        expect(response.status).to.eq(200);
        expect(response.headers['content-type']).to.include('text/csv');
        expect(response.body).to.include(name);
      });
      cy.request('DELETE', `${api()}/clients/${id}`);
    });
  });

  it('yan menü çıkışı oturumu kapatır ve korunan sayfaya dönüşü engeller', () => {
    cy.loginAsAdmin();
    cy.intercept('POST', '**/api/auth/logout').as('logout');
    cy.contains('button', 'Çıkış Yap').click();
    cy.wait('@logout').its('response.statusCode').should('eq', 200);
    cy.location('pathname').should('include', '/admin/login');
    cy.visit('/admin/dashboard/');
    cy.location('pathname').should('include', '/admin/login');
    cy.get('input[name="password"]').should('be.visible');
  });
});
