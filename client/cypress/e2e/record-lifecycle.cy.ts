describe('Gerçek müşteri ve görev kayıtları', () => {
  const api = Cypress.env('NEXT_PUBLIC_API_URL') || 'http://localhost:5001/api';
  const submit = () => cy.get('form button[type="submit"]').click();
  const remove = (label: string, heading: string) => {
    cy.contains('tr', label).contains('button', /^Sil$/).click();
    cy.contains('h3', heading).parent().parent().contains('button', /^Sil$/).click();
    cy.wait('@remove').its('response.statusCode').should('eq', 200);
  };
  let cleanup: string;
  beforeEach(() => {
    cleanup = '';
    cy.loginAsAdmin();
  });
  afterEach(() => {
    if (cleanup) cy.request('DELETE', cleanup);
  });

  it('müşteri ekler, firma ve yetkiliyi ayrı ayrı değiştirir, kaydı siler', () => {
    const suffix = Date.now();
    const company = 'Prodüksiyon ' + suffix;
    const renamed = 'Organizasyon ' + suffix;
    cy.intercept('POST', '**/api/clients').as('add');
    cy.intercept('PUT', '**/api/clients/*').as('update');
    cy.intercept('DELETE', '**/api/clients/*').as('remove');
    cy.visit('/admin/customers/add/');
    cy.get('#companyName').type(company);
    cy.get('#name').type('Ada Test');
    cy.get('#email').type(`customer-${suffix}@example.com`);
    cy.get('#phone').type('5321234567');
    submit();
    cy.wait('@add').then(({ response }) => {
      expect(response?.statusCode).to.eq(201);
      const id = response?.body._id;
      const url = api + '/clients/' + id;
      cleanup = url;
      cy.visit('/admin/customers/');
      cy.contains('tr', company).contains('Düzenle').click();
      cy.get('#name').should('have.value', 'Ada Test').clear().type('Deniz Test');
      cy.get('#companyName').clear().type(renamed);
      cy.get('#notes').type('İkinci görüşme');
      submit();
      cy.wait('@update').its('response.statusCode').should('eq', 200);
      cy.request(url).its('body').should('include', {
        companyName: renamed, contactPerson: 'Deniz Test', notes: 'İkinci görüşme',
      });
      cy.visit('/admin/customers/edit/?id=' + id);
      cy.get('#companyName').should('have.value', renamed);
      cy.get('#name').should('have.value', 'Deniz Test');
      cy.visit('/admin/customers/');
      remove(renamed, 'Müşteriyi Sil');
      cy.then(() => { cleanup = ''; });
      cy.request({ url, failOnStatusCode: false }).its('status').should('eq', 404);
    });
  });

  it('görev oluşturur, son tarih ve notu kaydeder, detayda doğrular ve siler', () => {
    const title = 'Kurulum ' + Date.now();
    const due = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
    cy.intercept('POST', '**/api/tasks').as('add');
    cy.intercept('PUT', '**/api/tasks/*').as('update');
    cy.intercept('DELETE', '**/api/tasks/*').as('remove');
    cy.visit('/admin/tasks/add/');
    cy.get('#title').type(title);
    cy.get('#description').type('Salon kurulumu');
    cy.get('#assignedTo option').should('have.length.at.least', 2);
    cy.get('#assignedTo').select(1);
    cy.get('#dueDate').clear().type(due);
    cy.get('[data-testid="task-submit"]').click();
    cy.wait('@add').then(({ response }) => {
      expect(response?.statusCode).to.eq(201);
      const id = response?.body.task._id;
      const url = api + '/tasks/' + id;
      cleanup = url;
      cy.visit('/admin/tasks/');
      cy.intercept('GET', '**/api/export?type=tasks&format=csv').as('taskDownload');
      cy.contains('button', 'Dışa Aktar').click();
      cy.wait('@taskDownload').its('response.statusCode').should('eq', 200);
      cy.readFile('cypress/downloads/tasks-export.csv').should('contain', title);
      cy.contains('tr', title).contains('Düzenle').click();
      cy.get('#dueDate').should('have.value', due);
      cy.get('#title').clear().type(title + ' güncel');
      cy.get('#notes').type('Önce kablolar');
      cy.get('#status').select('Tamamlandı');
      submit();
      cy.wait('@update').its('response.statusCode').should('eq', 200);
      cy.request(url).its('body.task').should('include', {
        title: title + ' güncel', status: 'COMPLETED', notes: 'Önce kablolar',
      });
      cy.visit('/admin/tasks/view/?id=' + id);
      cy.contains('button', 'Notlar ve Ekler').click();
      cy.contains('Önce kablolar').should('be.visible');
      cy.intercept('POST', '**/api/comments').as('addComment');
      cy.intercept('DELETE', '**/api/comments/*').as('removeComment');
      cy.contains('button', 'Yorumlar').click();
      // Apply bold to a selection. Clicking an empty editor again while typing
      // can reset Quill's cursor format before the first character is inserted.
      cy.get('.ql-editor').type('Kablolar hazır{selectall}');
      cy.get('.ql-toolbar .ql-bold').click();
      cy.contains('.ql-editor strong', 'Kablolar hazır').should('be.visible');
      cy.contains('button', 'Yorum Ekle').click();
      cy.wait('@addComment').then(({ request, response }) => {
        expect(response?.statusCode).to.eq(201);
        for (const html of [request.body.message, response?.body.comment.message]) {
          const doc = new DOMParser().parseFromString(html, 'text/html');
          expect(doc.querySelector('strong')?.textContent?.replace(/\u00a0/g, ' ')).to.eq('Kablolar hazır');
        }
      });
      cy.get('.ql-editor').should('have.text', '');
      cy.reload();
      cy.contains('button', 'Yorumlar').click();
      cy.contains('.rich-text-content strong', 'Kablolar hazır').scrollIntoView().should('be.visible');
      cy.get('[aria-label="Yorumu sil"]').click();
      cy.wait('@removeComment').its('response.statusCode').should('eq', 200);
      cy.visit('/admin/tasks/');
      remove(title + ' güncel', 'Görevi Sil');
      cy.then(() => { cleanup = ''; });
      cy.request({ url, failOnStatusCode: false }).its('status').should('eq', 404);
    });
  });
});
