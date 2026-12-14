describe('Geçici kullanıcı ile oturum ve bildirimler', () => {
  const api = Cypress.env('NEXT_PUBLIC_API_URL') || 'http://localhost:5001/api';
  const password = 'RoleTest!937';
  let email: string, user: string;
  let tasks: string[];
  beforeEach(() => {
    email = 'account-' + Date.now() + '@example.com';
    tasks = [];
    user = '';
    cy.loginAsAdmin();
    cy.request('POST', api + '/users', {name:'Deneme Hesabı', email, password, role:'TEKNISYEN'})
      .then(r => {user = r.body.user._id;});
  });
  afterEach(() => {
    cy.loginAsAdmin();
    for (const id of tasks) cy.request('DELETE', api + '/tasks/' + id);
    if (user) cy.request('DELETE', api + '/users/' + user);
  });
  it('yeni hesabın iki aşamalı doğrulamasını tek kullanımlık yedek kodlarla açar ve kapatır', () => {
    cy.loginAsUser(email, password);
    const control = (name: string) => cy.get('[data-testid="two-factor-' + name + '"]');
    cy.intercept('POST','**/api/two-factor/setup').as('setup');
    cy.intercept('POST','**/api/two-factor/verify').as('verify');
    cy.intercept('POST','**/api/two-factor/disable').as('disable');
    cy.visit('/admin/two-factor/');
    control('enable-button').click();
    cy.wait('@setup', {log:false}).then(({response}) => {
      const codes = response?.body.backupCodes;
      control('backup-input').type(codes[0], {log:false});
      control('verify-submit').click();
      cy.wait('@verify').its('response.statusCode').should('eq',200);
      cy.reload();
      control('status-card').should('contain.text','2FA Aktif');
      control('disable-button').click();
      control('disable-password').type(password,{log:false});
      control('disable-backup').type(codes[1],{log:false});
      control('disable-submit').click();
      cy.wait('@disable').its('response.statusCode').should('eq',200);
      cy.reload();
      control('status-card').should('contain.text','2FA Devre Dışı');
    });
  });
  it('dashboard tercihini kullanıcıya kaydeder, iptalde korur ve geri açar', () => {
    cy.loginAsUser(email, password);
    cy.intercept('POST','**/api/widgets').as('createLayout');
    cy.intercept('PUT','**/api/widgets/*').as('editLayout');
    const edit = () => cy.contains('button','Özelleştir').click();
    const save = () => cy.contains('button','Düzeni Kaydet').click();
    const toggle = () => cy.get('fieldset input[name=projects]').click();
    cy.contains('h2','Son Projeler');
    edit();
    toggle();
    cy.contains('h2','Son Projeler').should('not.exist');
    cy.contains('fieldset button','İptal').click();
    cy.contains('h2','Son Projeler');
    edit();
    toggle();
    save();
    cy.wait('@createLayout').its('response.statusCode').should('eq',201);
    cy.reload();
    edit();
    cy.get('fieldset input[name=projects]').should('not.be.checked');
    cy.contains('fieldset button','Tümünü göster').click();
    save();
    cy.wait('@editLayout').its('response.statusCode').should('eq',200);
    cy.reload();
    cy.contains('h2','Son Projeler').should('be.visible');
  });
  it('yalnız diğer oturumları tek tek ve topluca sonlandırır', () => {
    for (let i = 0; i < 2; i++) {
      cy.request('POST', api + '/auth/login', { email, password });
    }
    cy.loginAsUser(email, password);
    cy.intercept('DELETE','**/api/sessions/*').as('terminate');
    cy.intercept('DELETE','**/api/sessions/all/others').as('others');
    cy.visit('/admin/sessions/');
    cy.contains('Bu Cihaz').should('be.visible');
    cy.request(api + '/sessions').then(r => {
      const current = r.body.currentSessionId;
      expect(r.body.sessions).to.have.length(3);
      cy.contains('button', /^Sonlandır$/).click();
      cy.wait('@terminate').its('response.statusCode').should('eq',200);
      cy.reload();
      cy.request(api + '/sessions').its('body.sessions').should('have.length', 2);
      cy.contains('button','Tüm Diğer Oturumları Sonlandır').click();
      cy.wait('@others').its('response.statusCode').should('eq',200);
      cy.reload();
      cy.contains('Bu Cihaz').should('be.visible');
      cy.request(api + '/sessions').then(res => {
        expect(res.body.sessions).to.have.length(1);
        expect(res.body.sessions[0]._id).to.eq(current);
      });
    });
  });
  it('atanan görevlerin bildirimlerini okur, tümünü işaretler ve siler', () => {
    for (const title of ['Ses kontrolü', 'Işık kontrolü']) {
      cy.request('POST',api + '/tasks',{title,assignedTo:user,description:'Deneme',priority:'MEDIUM',status:'TODO'})
        .then(r => { tasks.push(r.body.task._id); });
    }
    cy.loginAsUser(email,password);
    cy.intercept('PATCH','**/api/notifications/*/read').as('read');
    cy.intercept('PATCH','**/api/notifications/read-all').as('all');
    cy.intercept('DELETE','**/api/notifications/*').as('remove');
    cy.visit('/admin/notifications/');
    cy.contains('Ses kontrolü');
    cy.contains('Işık kontrolü');
    let initialCount: number;
    cy.request(api + '/notifications').then(r => {
      initialCount = r.body.unreadCount;
      expect(initialCount).to.be.at.least(2);
    });
    cy.contains('button', /^Okundu İşaretle$/).click();
    cy.wait('@read').its('response.statusCode').should('eq',200);
    cy.reload();
    cy.then(() => cy.contains((initialCount - 1) + ' okunmamış bildirim'));
    cy.contains('button', /Tümünü Okundu/).click();
    cy.wait('@all').its('response.statusCode').should('eq',200);
    cy.reload();
    cy.contains('Tüm bildirimler okundu');
    cy.contains('button', /^Sil$/).click();
    cy.wait('@remove').its('response.statusCode').should('eq',200);
    cy.reload();
    cy.request(api + '/notifications').then(r => {
      expect(r.body.unreadCount).to.eq(0);
      expect(r.body.notifications).to.have.length(initialCount - 1);
    });
  });
});
