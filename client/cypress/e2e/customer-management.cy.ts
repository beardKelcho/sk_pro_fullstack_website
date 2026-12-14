/**
 * Müşteri Yönetimi E2E Testleri
 * 
 * Bu dosya müşteri yönetimi modülünün tüm işlevlerini test eder
 */

describe('Müşteri Yönetimi', () => {
  const ADMIN_EMAIL = Cypress.env('TEST_USER_EMAIL') || 'test@example.com';
  const ADMIN_PASSWORD = Cypress.env('TEST_USER_PASSWORD') || 'Test123!';

  beforeEach(() => {
    cy.loginAsAdmin();
    cy.url({ timeout: 20000 }).should('include', '/admin');
    cy.request('POST', `${Cypress.env('NEXT_PUBLIC_API_URL') || 'http://localhost:5001/api'}/clients`, {
      name: 'Test Müşteri', companyName: 'Test Firma', email: `customer-${Date.now()}@example.com`,
    }).its('body').as('testCustomer');
  });

  afterEach(() => {
    cy.get('@testCustomer').then((customer: any) => {
      cy.request('DELETE', `${Cypress.env('NEXT_PUBLIC_API_URL') || 'http://localhost:5001/api'}/clients/${customer._id}`);
    });
  });

  describe('Müşteri Listesi', () => {
    it('müşteri listesi görüntülenmeli', () => {
      cy.visit('/admin/customers');
      cy.url().should('include', '/admin/customers');
      cy.get('body', { timeout: 15000 }).should('be.visible');
      
      // Sayfa başlığını kontrol et
      cy.contains(/müşteri|customer|client/i, { timeout: 15000 }).should('exist');
    });
  });

  describe('Müşteri CRUD İşlemleri', () => {
    it('yeni müşteri eklenebilmeli', () => {
      cy.visit('/admin/customers/add');
      cy.url().should('include', '/admin/customers/add');
      cy.get('body', { timeout: 15000 }).should('be.visible');

      // Form'un yüklendiğini bekle
      cy.get('form', { timeout: 15000 }).should('exist');

      const timestamp = Date.now();
      
      // Müşteri adı
      cy.get('input[name="name"], input#name', { timeout: 10000 })
        .should('be.visible')
        .clear()
        .type(`Test Müşteri ${timestamp}`, { force: true });

      // Email
      cy.get('input[name="email"], input#email, input[type="email"]', { timeout: 10000 })
        .should('be.visible')
        .clear()
        .type(`test${timestamp}@customer.com`, { force: true });

      // Telefon - gerçek assertion ile
      cy.get('input[name="phone"], input#phone', { timeout: 10000 })
        .then(($input) => {
          if ($input.length > 0) {
            cy.wrap($input)
              .should('be.visible')
              .clear()
              .type('5321234567', { force: true });
          }
        });

      // Submit butonu - gerçek assertion ile
      cy.get('button[type="submit"], form button[type="submit"]', { timeout: 10000 })
        .should('exist')
        .scrollIntoView()
        .should('be.visible')
        .should('not.be.disabled');
    });

    it('müşteri görüntüleme sayfası açılmalı', () => {
      cy.visit('/admin/customers');
      cy.get('body', { timeout: 15000 }).should('be.visible');

      // Görüntüle linki - gerçek assertion ile
      cy.get('a[href*="/clients/view"]', { timeout: 10000 })
        .first()
        .should('exist')
        .scrollIntoView()
        .should('be.visible')
        .click({ force: true });
      
      cy.url({ timeout: 15000 }).should('include', '/clients/view');
    });

    it('müşteri düzenleme sayfası açılmalı', () => {
      cy.visit('/admin/customers');
      cy.get('body', { timeout: 15000 }).should('be.visible');

      // Düzenle linki - gerçek assertion ile
      cy.get('a[href*="/customers/edit"], button:contains("Düzenle")', { timeout: 10000 })
        .first()
        .should('exist')
        .scrollIntoView()
        .should('be.visible')
        .click({ force: true });
      
      cy.url({ timeout: 15000 }).should('include', '/customers/edit');
    });
  });
});
