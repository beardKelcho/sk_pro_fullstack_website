describe('Rol bazında işlem ve kayıt kontrolleri', () => {
  const api = Cypress.env('NEXT_PUBLIC_API_URL') || 'http://localhost:5001/api';
  let cleanup: string[];
  beforeEach(() => {
    cleanup = [];
    cy.loginAsAdmin();
  });
  afterEach(() => {
    cy.loginAsAdmin();
    for (const path of cleanup.reverse()) cy.request('DELETE', api + path);
  });

  it('mobil menüdeki kapat düğmesine doğrudan tıklanabilir', () => {
    cy.viewport(390, 844);
    cy.visit('/admin/dashboard/');
    cy.get('button[aria-label="Menüyü daralt"]').should('be.visible').click().should('not.be.visible');
  });

  for (const role of ['ADMIN', 'FIRMA_SAHIBI', 'PROJE_YONETICISI', 'DEPO_SORUMLUSU', 'TEKNISYEN']) {
    it(`${role} için müşteri, görev ve bakım işlemlerini denetler`, () => {
      const manager = role === 'ADMIN' || role === 'FIRMA_SAHIBI';
      const writer = manager || role === 'PROJE_YONETICISI';
      const maintenance = manager || role === 'DEPO_SORUMLUSU';
      const stamp = Date.now();
      const name = 'Müşteri ' + stamp;
      const title = 'Görev ' + stamp;
      const password = 'Role!' + stamp + 'x';
      let client: string, project: string, task: string, assignee: string;
      if (role !== 'ADMIN') {
        cy.request('POST', api + '/users', {
          name: 'Rol Test', email: `action-${stamp}@example.com`, password, role,
        }).then(({ body }) => {
          assignee = body.user._id;
          cleanup.push('/users/' + assignee);
        });
      } else {
        cy.request(api + '/auth/profile').then(({ body }) => { assignee = body.user._id || body.user.id; });
      }
      cy.request('POST', api + '/clients', { name, email: `client-${stamp}@example.com` }).then(({ body }) => {
        client = body._id;
        cleanup.push('/clients/' + client);
        cy.request('POST', api + '/projects', {
          name: 'Sahne ' + stamp, location: 'Sahne', client, status: 'ACTIVE',
          team: role === 'PROJE_YONETICISI' ? [assignee] : [],
          startDate: new Date(stamp + 86400000), endDate: new Date(stamp + 172800000),
        }).then(({ body }) => {
          project = body.project._id;
          cleanup.push('/projects/' + project);
          cy.request('POST', api + '/tasks', { title, project, assignedTo: assignee }).then(({ body }) => {
            task = body.task._id;
            cleanup.push('/tasks/' + task);
            if (role === 'PROJE_YONETICISI') {
              cy.request('POST', api + '/comments', {
                resourceType: 'TASK', resourceId: task, message: 'Yönetici notu',
              }).then(({ body }) => { cleanup.push('/comments/' + body.comment._id); });
            }
          });
        });
      });
      if (role !== 'ADMIN') cy.loginAsUser(`action-${stamp}@example.com`, password);
      cy.request(api + '/auth/profile').its('body.user.role').should('equal', role);
      cy.visit('/admin/clients/');
      cy.contains('tr', name).within(() => {
        if (writer) {
          cy.contains('button', 'Düzenle').scrollIntoView().should('be.visible');
          cy.contains('button', /^Sil$/).scrollIntoView().should('be.visible').click();
        } else {
          cy.contains('button', 'Düzenle').should('not.exist');
          cy.contains('button', /^Sil$/).should('not.exist');
        }
      });
      if (writer) {
        cy.contains('h3', 'Müşteriyi Sil').parent().parent().contains('button', 'İptal').click();
        cy.contains('tr', name).contains('button', 'Düzenle').click();
        cy.get('#name').should('have.value', name).type(' güncel');
        cy.intercept('PUT', '**/api/clients/*').as('updateClient');
        cy.get('form button[type=submit]').click();
        cy.wait('@updateClient').its('response.statusCode').should('eq', 200);
        cy.then(() => cy.request(api + '/clients/' + client)).its('body.name').should('eq', name + ' güncel');
        cy.then(() => cy.visit('/admin/clients/edit/?id=' + client));
        cy.get('#name').should('have.value', name + ' güncel');
      }
      cy.intercept('GET', '**/api/tasks?*').as('mine');
      cy.visit('/admin/tasks/?assignedToMe=true');
      cy.wait('@mine').then(({ request }) => expect(request.query.assignedTo).to.eq(assignee));
      cy.contains('tr', title).should('be.visible');
      cy.contains('button', 'Dışa Aktar').should(role === 'TEKNISYEN' ? 'not.exist' : 'be.visible');
      cy.contains('tr', title).contains('Görüntüle').click();
      cy.contains('h1, h2, h3', title).should('be.visible');
      cy.get('a[href*="/tasks/edit"]').should(writer ? 'exist' : 'not.exist');
      const openComments = () => cy.contains('button', /^Yorumlar$/).click();
      openComments();
      // Only the project manager was added to the project team in this fixture.
      if (!manager && role !== 'PROJE_YONETICISI') {
        cy.contains('[role="alert"]', 'yorumlarına erişim yetkiniz yok').should('be.visible');
        cy.contains('button', 'Yorum Ekle').should('not.exist');
        cy.get('.ql-editor').should('not.exist');
      } else if (role === 'PROJE_YONETICISI') {
        cy.contains('.rich-text-content', 'Yönetici notu').should('exist');
        cy.get('[aria-label="Yorumu sil"]').should('not.exist');
        cy.intercept('POST', '**/api/comments').as('addComment');
        cy.get('.ql-editor').type('Ekip notu');
        cy.contains('button', 'Yorum Ekle').click();
        cy.wait('@addComment').its('response.statusCode').should('eq', 201);
        cy.reload();
        openComments();
        cy.contains('.rich-text-content', 'Ekip notu').should('exist');
        cy.intercept('DELETE', '**/api/comments/*').as('removeComment');
        cy.get('[aria-label="Yorumu sil"]').should('have.length', 1).click();
        cy.wait('@removeComment').its('response.statusCode').should('eq', 200);
        cy.contains('.rich-text-content', 'Ekip notu').should('not.exist');
        cy.reload();
        openComments();
        cy.contains('.rich-text-content', 'Yönetici notu').should('exist');
        cy.contains('.rich-text-content', 'Ekip notu').should('not.exist');
      } else {
        cy.contains('button', 'Yorum Ekle').should('exist');
      }
      if (writer) {
        cy.get('a[href*="/tasks/edit"]').first().click();
        cy.get('#title').should('have.value', title).type(' güncel');
        cy.intercept('PUT', '**/api/tasks/*').as('save');
        cy.get('form button[type=submit]').click();
        cy.wait('@save').its('response.statusCode').should('eq', 200);
        cy.then(() => cy.request(api + '/tasks/' + task)).its('body.task.title').should('eq', title + ' güncel');
        cy.then(() => cy.visit('/admin/tasks/edit/?id=' + task));
        cy.get('#title').should('have.value', title + ' güncel');
      }
      cy.then(() => cy.visit('/admin/tasks/add/?project=' + project));
      if (writer) cy.get('#relatedProject').should($select => expect($select.val()).to.eq(project));
      else cy.location('pathname').should('include', '/admin/forbidden');
      cy.intercept('GET', '**/api/maintenance/assignees').as('assignees');
      cy.visit('/admin/maintenance/add/');
      if (maintenance) {
        cy.wait('@assignees').then(({ response }) => {
          expect(response?.statusCode).to.eq(200);
          expect(response?.body.users[0]).to.have.keys('_id', 'name', 'role');
        });
        cy.get('#assignedTo option').should('have.length.at.least', 2);
      } else {
        cy.location('pathname').should('include', '/admin/forbidden');
        cy.request({ url: api + '/maintenance/assignees', failOnStatusCode: false }).its('status').should('eq', 403);
      }
    });
  }
});
