describe('Gerçek proje kaydı', { scrollBehavior: 'center' }, () => {
  const api = Cypress.env('NEXT_PUBLIC_API_URL') || 'http://localhost:5001/api';
  let userId: string, clientId: string, projectId: string;
  afterEach(() => {
    cy.loginAsAdmin();
    if (projectId) cy.request('DELETE', api + '/projects/' + projectId);
    if (clientId) cy.request('DELETE', api + '/clients/' + clientId);
    if (userId) cy.request('DELETE', api + '/users/' + userId);
  });

  it('firma sahibi proje ekler, bütçe ve notları değiştirir, listeden kapatıp siler', () => {
    const tag = Date.now();
    const company = 'Firma' + tag;
    const title = 'Etkinlik ' + tag;
    const password = 'Visit!' + tag + 'x';
    cy.loginAsAdmin();
    cy.request('POST', api + '/clients', {
      name: company, companyName: company, contactPerson: 'Ece Test', email: `event-${tag}@example.com`,
    }).then(({ body }) => { clientId = body._id; });
    cy.request('POST', api + '/users', {
      name: 'Test Sahibi', email: `owner-${tag}@example.com`, password, role: 'FIRMA_SAHIBI',
    }).then(({ body }) => {
      userId = body.user._id;
      cy.loginAsUser(body.user.email, password);
    });
    cy.intercept('POST', '**/api/projects').as('createProject');
    cy.intercept('PUT', '**/api/projects/*').as('editProject');
    cy.intercept('DELETE', '**/api/projects/*').as('deleteProject');
    cy.visit('/admin/projects/add/');
    cy.get('#name').type(title);
    cy.get('#customerName').type(company);
    cy.contains('[data-testid="customer-option"]', company).click();
    cy.get('#location').type('İzmir');
    cy.get('#startDate').clear().type('2027-12-16');
    cy.get('#endDate').clear().type('2027-12-23');
    cy.get('#budget').type('12500');
    cy.contains('button', 'Ekip Seç').click();
    cy.contains('label', 'Test Sahibi').find('input[type=checkbox]').check();
    cy.contains('main span:has(button)', 'Test Sahibi').find('button').click();
    cy.contains('label', 'Test Sahibi').find('input[type=checkbox]').should('not.be.checked');
    cy.get('#notes').type('İlk kayıt');
    cy.get('#description').type('Kısa');
    cy.get('[data-testid="project-submit"]').click();
    cy.contains('Proje açıklaması en az 10 karakter olmalıdır').should('exist');
    cy.get('#description').clear();
    cy.get('[data-testid="project-submit"]').click();
    cy.wait('@createProject').then(({ response }) => {
      expect(response?.statusCode).to.eq(201);
      projectId = response?.body.project._id;
      const url = api + '/projects/' + projectId;
      cy.request(url).its('body.project.team').should('be.empty');
      cy.request(url).its('body.project').should('include', {
        name: title, contactPerson: 'Ece Test', budget: 12500, notes: 'İlk kayıt',
      });
      cy.visit('/admin/projects/');
      cy.contains('tr', title).should('contain', '23.12.2027').and('contain', 'Ece Test').contains('Düzenle').click();
      cy.get('#endDate').should('have.value', '2027-12-23');
      cy.get('#description').type('Kısa');
      cy.get('form button[type=submit]').click();
      cy.contains('Proje açıklaması en az 10 karakter olmalıdır').should('exist');
      cy.get('#description').clear().type('Canlı yayın projesi');
      cy.get('#budget').should('have.value', '12500').clear().type('15800');
      cy.get('#notes').should('have.value', 'İlk kayıt').clear().type('Yeni not');
      cy.get('form button[type=submit]').click();
      cy.wait('@editProject').its('response.statusCode').should('eq', 200);
      cy.request(url).its('body.project').should('include', { budget: 15800, notes: 'Yeni not', description: 'Canlı yayın projesi' });
      const task = 'Hazırlık ' + tag;
      const openTasks = () => {
        cy.visit('/admin/projects/view/?id=' + projectId);
        cy.contains('main button', /^Görevler$/).click();
        cy.contains('h3', 'Proje Görevleri').should('exist');
      };
      cy.intercept('POST', '**/api/tasks').as('newTask');
      cy.intercept('DELETE', '**/api/tasks/*').as('removeTask');
      openTasks();
      cy.contains('button', 'Görev Ekle').click();
      cy.get('#relatedProject').should('have.value', projectId);
      cy.get('#title').type(task);
      cy.get('#description').type('Test görevi');
      cy.get('#assignedTo').select(userId);
      cy.get('#dueDate').clear().type('2027-12-17');
      cy.get('[data-testid="task-submit"]').click();
      cy.wait('@newTask').then(({ response: added }) => {
        expect(added?.statusCode).to.eq(201);
        const taskUrl = api + '/tasks/' + added?.body.task._id;
        cy.request(taskUrl).its('body.task.project._id').should('eq', projectId);
        openTasks();
        let confirm = false;
        const remove = () => cy.contains('tr', task).contains('button', 'Sil').click();
        const answer = () => confirm;
        cy.on('window:confirm', answer);
        remove();
        cy.request(taskUrl).its('body.task.title').should('eq', task);
        cy.then(() => { confirm = true; });
        remove();
        cy.wait('@removeTask').its('response.statusCode').should('eq', 200);
        cy.request({ url: taskUrl, failOnStatusCode: false }).its('status').should('eq', 404);
        openTasks();
        cy.contains('tr', task).should('not.exist');
      });
      cy.visit('/admin/projects/view/?id=' + projectId);
      cy.contains('button', /^Notlar$/).click();
      cy.get('#note').type('   ');
      cy.contains('button','Not Ekle').should('be.disabled');
      cy.get('#note').clear().type('Kurulum saati değişti');
      // Another user has added a note since this page loaded.
      cy.request('PUT', url, {appendNote:'Sahne hazır'});
      cy.contains('button','Not Ekle').click();
      cy.wait('@editProject').its('response.statusCode').should('eq',200);
      cy.get('#note').should('have.value','');
      cy.reload();
      cy.contains('button', /^Notlar$/).click();
      cy.contains('Sahne hazır');
      cy.contains('Kurulum saati değişti');
      cy.request(url).its('body.project').should('include',{budget:15800,notes:'Yeni not\n\nSahne hazır\n\nKurulum saati değişti'});
      cy.intercept('POST','**/api/comments').as('comment');
      cy.intercept('DELETE','**/api/comments/*').as('removeComment');
      cy.contains('button','Yorumlar').click();
      cy.get('.ql-editor').click().should('have.focus').type('Deneme yorumu');
      cy.get('.ql-editor').should('have.text', 'Deneme yorumu');
      cy.contains('button','Yorum Ekle').click();
      cy.wait('@comment').its('response.statusCode').should('eq',201);
      cy.reload();
      cy.contains('button','Yorumlar').click();
      cy.contains('Deneme yorumu');
      cy.get('[aria-label="Yorumu sil"]').click();
      cy.wait('@removeComment').its('response.statusCode').should('eq',200);
      cy.reload();
      cy.contains('button','Yorumlar').click();
      cy.contains('Yorum Ekle');
      cy.contains('Deneme yorumu').should('not.exist');
      cy.visit('/admin/projects/');
      cy.contains('tr', title).find('select').select('Tamamlandı');
      cy.wait('@editProject').its('response.statusCode').should('eq', 200);
      cy.reload();
      cy.contains('tr', title).find('select').should('have.value', 'Tamamlandı');
      cy.contains('tr', title).contains('button', /^Sil$/).click();
      cy.contains('button', 'Evet, Sil').click();
      cy.wait('@deleteProject').its('response.statusCode').should('eq', 200);
      cy.then(() => { projectId = ''; });
      cy.request({ url, failOnStatusCode: false }).its('status').should('eq', 404);
    });
  });
});
