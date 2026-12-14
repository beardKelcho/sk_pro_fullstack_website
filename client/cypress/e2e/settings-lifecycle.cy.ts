describe('Kalıcı yönetim işlemleri', () => {
  const api = Cypress.env('NEXT_PUBLIC_API_URL') || 'http://localhost:5001/api';
  const submit = () => cy.get('form button[type=submit]').click();
  let cleanup: string;
  beforeEach(() => { cleanup = ''; cy.loginAsAdmin(); });
  afterEach(() => { if (cleanup) cy.request({ method: 'DELETE', url: cleanup, failOnStatusCode: false }); });

  it('kategori ekler, yeniden adlandırır ve iptalden sonra onayla siler', () => {
    const name = 'Deneme ' + Date.now();
    const open = () => { cy.visit('/admin/settings/'); cy.contains('button', 'Kategoriler').click(); };
    cy.intercept('POST', '**/api/inventory/categories').as('add');
    cy.intercept('PUT', '**/api/inventory/categories/*').as('edit');
    cy.intercept('DELETE', '**/api/inventory/categories/*').as('del');
    open();
    cy.contains('button', 'Yeni Kategori').click();
    cy.get('input[placeholder="Kategori adı..."]').type(name);
    submit();
    cy.wait('@add').then(({response}) => {
      expect(response?.statusCode).to.eq(201);
      cleanup = api + '/inventory/categories/' + response?.body.data._id;
    });
    open();
    cy.contains('span', name).parent().find('[title="Düzenle"]').click();
    cy.focused().type(' Ek').parent().find('button').first().click();
    cy.wait('@edit').its('response.statusCode').should('eq',200);
    open();
    let ok = false;
    cy.on('window:confirm', () => ok);
    const remove = () => cy.contains('span', name + ' Ek').parent().find('[title="Sil"]').click();
    remove();
    cy.get('@del.all').should('have.length', 0);
    cy.then(() => { ok = true; });
    remove();
    cy.wait('@del').its('response.statusCode').should('eq',200);
    cy.then(() => { cleanup = ''; });
    open();
    cy.contains(name).should('not.exist');
  });

  it('pasif webhook ekler, düzenler, logları getirir ve siler', () => {
    const name = 'Yerel ' + Date.now();
    cy.intercept('POST', '**/api/webhooks').as('add');
    cy.intercept('PUT', '**/api/webhooks/*').as('edit');
    cy.intercept('GET', '**/api/webhooks/*/deliveries*').as('logs');
    cy.intercept('DELETE', '**/api/webhooks/*').as('del');
    cy.visit('/admin/webhooks/');
    cy.contains('button', 'Yeni Webhook').click();
    cy.get('form input').eq(0).type(name);
    cy.get('form input').eq(1).type('https://example.com/skpro');
    cy.get('form input[type=checkbox]').uncheck();
    cy.contains('form button','Görev Atandı').click();
    submit();
    cy.wait('@add').then(({response}) => {
      expect(response?.statusCode, response?.body.message).to.eq(201);
      expect(response?.body.webhook.enabled).to.eq(false);
      cleanup = api + '/webhooks/' + response?.body.webhook._id;
    });
    cy.reload();
    cy.contains('tr', name).contains('Düzenle').click();
    cy.get('form input').eq(0).type(' Ek');
    submit();
    cy.wait('@edit').its('response.statusCode').should('eq',200);
    cy.reload();
    cy.contains('tr', name + ' Ek').contains('Loglar').click();
    cy.wait('@logs').its('response.statusCode').should('eq',200);
    cy.contains('tr', name).contains('button', 'Sil').click();
    cy.wait('@del').its('response.statusCode').should('eq',200);
    cy.then(() => { cleanup = ''; });
    cy.reload();
    cy.contains('tr', name).should('not.exist');
  });

  it('e-posta şablonunu önizler, günceller ve siler', () => {
    const key = 'e2e_' + Date.now();
    cy.intercept('POST', '**/api/email-templates').as('add');
    cy.intercept('POST', '**/api/email-templates/preview').as('preview');
    cy.intercept('PUT', '**/api/email-templates/*').as('edit');
    cy.intercept('DELETE', '**/api/email-templates/*').as('del');
    cy.visit('/admin/email-templates/');
    cy.contains('button', 'Yeni Şablon').click();
    cy.get('input[placeholder*="task_assigned"]').type(key);
    cy.get('input[placeholder*="Görev Atandı"]').type('Deneme');
    const subject = () => cy.get('input[placeholder*="Görev Güncellendi"]');
    subject().type('Hatırlatma');
    cy.get('textarea[placeholder*="<div>"]').type('<p>Merhaba {{userName}}</p>', { parseSpecialCharSequences: false });
    cy.contains('button', 'Çalıştır').click();
    cy.wait('@preview').its('response.statusCode').should('eq',200);
    cy.get('iframe[title="Email template preview"]').should('have.attr', 'srcdoc').and('contain','Merhaba Ahmet');
    submit();
    cy.wait('@add').then(({response}) => {
      expect(response?.statusCode,response?.body.message).to.eq(201);
      cleanup = api + '/email-templates/' + response?.body.data._id;
    });
    cy.reload();
    cy.contains('tr', key).contains('Düzenle').click();
    subject().should('have.value','Hatırlatma').clear().type('Yeni konu');
    submit();
    cy.wait('@edit').its('response.statusCode').should('eq',200);
    cy.reload();
    cy.contains('tr', key).contains('Düzenle').click();
    subject().should('have.value','Yeni konu');
    cy.contains('tr', key).contains('button','Sil').click();
    cy.wait('@del').its('response.statusCode').should('eq',200);
    cy.then(() => { cleanup = ''; });
    cy.request(api + '/email-templates').its('body.data').then(rows => expect(rows.map((r: { key: string }) => r.key)).not.to.include(key));
  });
});
