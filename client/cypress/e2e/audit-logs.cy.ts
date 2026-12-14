/**
 * Audit Logs E2E Testleri
 * 
 * Bu dosya audit logs modülünün tüm işlevlerini test eder
 */

describe('Audit Logs', () => {
  const ADMIN_EMAIL = Cypress.env('TEST_USER_EMAIL') || 'test@example.com';
  const ADMIN_PASSWORD = Cypress.env('TEST_USER_PASSWORD') || 'Test123!';

  beforeEach(() => {
    cy.loginAsAdmin();
    cy.url({ timeout: 20000 }).should('include', '/admin');
  });

  describe('Audit Log Listesi', () => {
    it('audit logs sayfası açılmalı', () => {
      cy.visit('/admin/audit-logs');
      cy.url().should('include', '/admin/audit-logs');
      cy.get('body', { timeout: 15000 }).should('be.visible');

      // Load olmasını bekle
      cy.contains('h1', 'Aktivite Logları', { timeout: 20000 }).should('be.visible');
    });

    it('audit log listesi görüntülenebilmeli', () => {
      cy.visit('/admin/audit-logs');
      cy.contains('h1', 'Aktivite Logları', { timeout: 20000 }).should('be.visible');

      // Log listesi veya boş durum mesajı
      cy.get('body').then($body => {
        if ($body.find('table').length > 0) {
          cy.get('table').should('be.visible');
        } else {
          cy.contains('Aktivite logu bulunamadı').should('be.visible');
        }
      });
    });
  });

  describe('Filtreleme', () => {
    it('kaynak filtresi çalışmalı', () => {
      cy.visit('/admin/audit-logs');
      cy.contains('h1', 'Aktivite Logları', { timeout: 20000 }).should('be.visible');

      // Kaynak filtresi
      cy.get('#resource-filter').should('be.visible');
    });

    it('aksiyon filtresi çalışmalı', () => {
      cy.visit('/admin/audit-logs');
      cy.contains('h1', 'Aktivite Logları', { timeout: 20000 }).should('be.visible');

      // Aksiyon filtresi
      cy.get('#action-filter').should('be.visible');
    });

    it('gerçek dışa aktarım kaydını aynı gün, kaynak ve işlemle filtreler', () => {
      const api = Cypress.env('NEXT_PUBLIC_API_URL') || 'http://localhost:5001/api';
      cy.request(api + '/export?type=projects&format=csv');
      cy.intercept('GET','**/api/audit-logs?*').as('logs');
      cy.visit('/admin/audit-logs/');
      cy.wait('@logs');
      cy.get('#resource-filter').select('Project');
      cy.wait('@logs');
      cy.get('#action-filter').select('EXPORT');
      cy.wait('@logs').then(({response}) => {
        const entry = response?.body.logs[0];
        expect(entry).to.include({resource:'Project',action:'EXPORT'});
        const time = new Date(entry.createdAt);
        const day = new Date(time.getTime() - time.getTimezoneOffset()*60000).toISOString().slice(0,10);
        cy.get('#start-date').type(day);
        cy.wait('@logs');
        cy.get('#end-date').type(day);
        cy.wait('@logs').then(result => {
          expect(result.response?.body.logs.map((row:{_id:string})=>row._id)).to.include(entry._id);
        });
        cy.contains('tr','Dışa Aktarıldı').should('contain','Proje');
      });
    });
  });

  describe('Detay Görüntüleme', () => {
    it('audit log detayı görüntülenebilmeli', () => {
      cy.intercept('GET', '**/api/audit-logs*', {
        success: true, logs: [{ _id: '507f1f77bcf86cd799439091', action: 'UPDATE', resource: 'Client',
          createdAt: new Date().toISOString(), user: { name: 'Test Admin', email: 'test@example.com' },
          changes: [{ field: 'name', oldValue: 'Eski Firma', newValue: 'Yeni Firma' }] }],
        total: 1, page: 1, totalPages: 1,
      }).as('auditDetails');
      cy.visit('/admin/audit-logs');
      cy.wait('@auditDetails');
      cy.get('details summary').click();
      cy.get('details[open]').should('contain.text', 'Eski Firma').and('contain.text', 'Yeni Firma');
    });
  });
});
