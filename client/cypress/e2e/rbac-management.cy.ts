/**
 * RBAC (Role-Based Access Control) E2E Testleri
 * 
 * Bu dosya yetki yönetimi modülünün tüm işlevlerini test eder
 */

describe('RBAC Yönetimi', () => {
  const api = Cypress.env('NEXT_PUBLIC_API_URL') || 'http://localhost:5001/api';
  const createMember = (role: string) => cy.request('POST', `${api}/users`, {
    name: 'E2E Yetki', email: `roles-${Date.now()}@example.com`, password: 'RoleTest!937', role,
  });

  beforeEach(() => {
    cy.loginAsAdmin();
    cy.url({ timeout: 20000 }).should('include', '/admin');
  });

  describe('Yetki Sayfası', () => {
    it('yetki sayfası açılmalı', () => {
      cy.visit('/admin/permissions');
      cy.url().should('include', '/admin/permissions');
      cy.get('body', { timeout: 15000 }).should('be.visible');
      
      // Sayfa başlığını kontrol et
      cy.contains(/yetki|permission|rol/i, { timeout: 15000 }).should('exist');
    });

    it('kullanıcı listesi görüntülenmeli', () => {
      cy.visit('/admin/permissions');
      cy.get('body', { timeout: 15000 }).should('be.visible');
      
      // Kullanıcı listesi - gerçek assertion ile
      cy.get('table, ul, [class*="user"]', { timeout: 10000 })
        .first()
        .should('exist')
        .should('be.visible');
      
      // En az bir kullanıcı satırı olmalı
      cy.get('table tbody tr, ul li, [class*="user-item"]', { timeout: 10000 })
        .should('have.length.at.least', 1);
    });
  });

  describe('Rol Atama', () => {
    it('kullanıcı seçilebilmeli', () => {
      cy.visit('/admin/permissions');
      cy.get('body', { timeout: 15000 }).should('be.visible');
      
      cy.contains('Kullanıcı Seçin')
        .parent()
        .find('select', { timeout: 10000 })
        .should('exist')
        .scrollIntoView()
        .should('be.visible')
        .find('option')
        .should('have.length.at.least', 2);
      
      cy.contains('Kullanıcı Seçin')
        .parent()
        .find('select')
        .select(1, { force: true });

      cy.contains('Rol Seçin', { timeout: 10000 }).should('exist');
    });

    it('rol seçilebilmeli', () => {
      cy.visit('/admin/permissions');
      cy.get('body', { timeout: 15000 }).should('be.visible');
      
      cy.contains('Kullanıcı Seçin')
        .parent()
        .find('select', { timeout: 10000 })
        .select(1, { force: true });
      
      cy.contains('Rol Seçin')
        .parent()
        .find('select', { timeout: 10000 })
        .should('exist')
        .scrollIntoView()
        .should('be.visible')
        .find('option')
        .should('have.length.at.least', 1);
      
      cy.contains('Rol Seçin')
        .parent()
        .find('select')
        .select(1, { force: true })
        .invoke('val')
        .should('not.be.empty');
    });

    it('rol atamasını kaydeder', () => {
      createMember('DEPO_SORUMLUSU').then(({ body }) => {
        const id = body.user._id;
        cy.visit('/admin/permissions');
        cy.contains('Kullanıcı Seçin').parent().find('select').select(id);
        cy.contains('Rol Seçin').parent().find('select').select('Teknisyen');
        cy.get('[id="task:view"]').should('be.checked').and('be.disabled');
        cy.intercept('PUT', '**/api/users/*').as('role');
        cy.contains('button', 'Yetkileri Kaydet').click();
        cy.wait('@role').its('response.statusCode').should('eq', 200);
        cy.request(`${api}/users/${id}`).its('body.user').then(user => {
          expect(user.role).to.eq('TEKNISYEN');
          expect(user.permissions).to.deep.eq([]);
        });
        cy.request('DELETE', `${api}/users/${id}`);
      });
    });
  });

  describe('Yetki Kontrolü', () => {
    it('yetki detayları görüntülenebilmeli', () => {
      cy.visit('/admin/permissions');
      cy.get('body', { timeout: 15000 }).should('be.visible');
      
      // Yetki detayları tab'ı - gerçek assertion ile
      cy.get('button:contains("Detay"), button:contains("Details"), [role="tab"]', { timeout: 10000 })
        .first()
        .should('exist')
        .scrollIntoView()
        .should('be.visible')
        .click({ force: true });
      
      cy.wait(1000);
      
      // Yetki detaylarının görüntülendiğini doğrula
      cy.get('body').then(($body) => {
        const hasDetails = $body.find('[class*="detail"], [class*="permission"], ul, table').length > 0;
        expect(hasDetails).to.be.true;
      });
    });

    it('yetki kategorileri görüntülenebilmeli', () => {
      cy.visit('/admin/permissions');
      cy.get('body', { timeout: 15000 }).should('be.visible');
      
      // Yetki kategorileri - gerçek assertion ile
      cy.get('body', { timeout: 10000 }).should(($body) => {
        const hasCategories = $body.text().includes('Ekipman') || 
                             $body.text().includes('Proje') || 
                             $body.text().includes('Görev') ||
                             $body.text().includes('Equipment') ||
                             $body.text().includes('Project') ||
                             $body.text().includes('Task');
        expect(hasCategories).to.be.true;
      });
    });
  });

  for (const role of ['TEKNISYEN', 'DEPO_SORUMLUSU']) {
    it(`${role} oturum açar ve profilinde doğru rolü görür`, () => {
      createMember(role).then(({ body }) => {
        cy.loginAsUser(body.user.email, 'RoleTest!937');
        cy.request(`${api}/auth/profile`).its('body.user.role').should('eq', role);
        cy.loginAsAdmin();
        cy.request('DELETE', `${api}/users/${body.user._id}`);
      });
    });
  }
});
