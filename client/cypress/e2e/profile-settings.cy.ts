/**
 * Profile Settings E2E Testleri
 * 
 * Bu dosya profile settings modülünün tüm işlevlerini test eder
 */

describe('Profile Settings', () => {
  const api = Cypress.env('NEXT_PUBLIC_API_URL') || 'http://localhost:5001/api';

  beforeEach(() => {
    cy.loginAsAdmin();
    cy.url({ timeout: 20000 }).should('include', '/admin');
  });

  describe('Profile Sayfası', () => {
    it('profile sayfası açılmalı', () => {
      cy.visit('/admin/profile');
      cy.url().should('include', '/admin/profile');
      cy.get('body', { timeout: 15000 }).should('be.visible');
      
      // Sayfa başlığını kontrol et
      cy.contains(/profil|profile/i, { timeout: 15000 }).should('exist');
    });

    it('profil bilgileri görüntülenebilmeli', () => {
      cy.visit('/admin/profile');
      cy.get('body', { timeout: 15000 }).should('be.visible');
      
      // Profil formu
      cy.get('form', { timeout: 15000 }).should('exist');
      
      // İsim ve email alanları
      cy.get('input[name="name"], input#name', { timeout: 10000 })
        .should('exist');
      
      cy.get('input[name="email"], input#email, input[type="email"]', { timeout: 10000 })
        .should('exist');
    });
  });

  describe('Profil Güncelleme', () => {
    it('profil bilgilerini kaydeder ve yeniden açar', () => {
      cy.visit('/admin/profile');
      cy.get('input[name="name"]').should('not.have.value', '').then(input => {
        const original = String(input.val());
        cy.intercept('PUT', '**/api/auth/profile').as('save');
        for (const name of ['Güncel Test Adı', original]) {
          cy.get('input[name="name"]').clear().type(name);
          cy.contains('button', 'Değişiklikleri Kaydet').click();
          cy.wait('@save').its('response.statusCode').should('eq', 200);
          cy.reload();
          cy.get('input[name="name"]').should('have.value', name);
        }
      });
    });

    it('geçici hesabın şifresini değiştirir ve yeni şifre ile giriş yapar', () => {
      const email = `profile-${Date.now()}@example.com`;
      const password = 'TmpProfile!793';
      cy.request('POST', `${api}/users`, { name: 'E2E Profil', email, password, role: 'TEKNISYEN' }).then(({ body }) => {
        cy.loginAsUser(email, password);
        cy.visit('/admin/profile');
        cy.get('[name="currentPassword"]').type(password);
        cy.get('[name="newPassword"]').type('NewPassword123!');
        cy.get('[name="confirmPassword"]').type('NewPassword123!');
        cy.intercept('PUT', '**/api/auth/change-password').as('change');
        cy.contains('button', 'Değişiklikleri Kaydet').click();
        cy.wait('@change').its('response.statusCode').should('eq', 200);
        cy.request('POST', `${api}/auth/login`, { email, password: 'NewPassword123!' }).its('body.user.email').should('eq', email);
        cy.loginAsAdmin();
        cy.request('DELETE', `${api}/users/${body.user._id}`);
      });
    });
  });
});
