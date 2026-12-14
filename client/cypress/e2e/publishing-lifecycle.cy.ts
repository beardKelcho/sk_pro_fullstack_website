// Global content is only modified in an explicitly disposable test database.
describe('Site yönetimi ve yayınlanan içerik', () => {
  const api = Cypress.env('NEXT_PUBLIC_API_URL') || 'http://localhost:5001/api';
  const open = (label:string) => {
    cy.visit('/admin/site-management/');
    cy.contains('h3',label).click();
  };
  const save = () => cy.contains('button', /^Kaydet$/).click();
  const change = (selector: string, text: string) => cy.get(selector).clear().type(text);
  const tag = String(Date.now());
  beforeEach(() => {
    cy.loginAsAdmin();
    cy.intercept('POST', '**/api/admin/site-content').as('publish');
  });

  if (Cypress.env('DISPOSABLE_DB') === true) {
    for (const {section, label, field, key, value} of [
      {section:'hero', label:'Hero Bölümü',field:'input[placeholder*="Piksellerin"]',key:'title',value:'Sahne ' + tag},
      {section:'about', label:'Hakkımızda',field:'input[placeholder*="SK Production Hakkında"]',key:'title',value:'Ekibimiz ' + tag},
      {section:'contact', label:'İletişim',field:'input[placeholder="info@example.com"]',key:'email',value:'info-' + tag + '@example.com'}
    ]) {
      it(label + ' kaydını yayınlar, yeniden açar ve iptalde korur', () => {
        cy.intercept('GET','https://www.google.com/maps/**',{body:''});
        cy.intercept('PUT','**/api/cms/' + section).as('cms');
        open(label);
        change(field,value);
        if (section === 'hero') change('textarea[placeholder="Kısa açıklama..."]','Canlı gösteri');
        if (section === 'about') change('textarea[placeholder*="Şirket hakkında"]','Yeni ekip açıklaması');
        if (section === 'contact') {
          change('textarea[placeholder*="Şişli"]','Şişli İstanbul');
          change('input[type=tel]','+905321234567');
          change('input[placeholder*="google.com/maps"]','https://www.google.com/maps/embed?pb=test');
        }
        save();
        cy.wait('@publish').its('response.statusCode').should('be.oneOf',[200,201]);
        if (section !== 'hero') cy.wait('@cms').its('response.statusCode').should('eq',200);
        cy.request(api + '/public/site-content/' + section).its('body.data.' + key).should('eq',value);
        open(label);
        cy.get(field).should('have.value',value).clear().type('iptal@example.com');
        cy.contains('button','İptal').click();
        cy.get(field).should('not.exist');
        cy.request(api + '/public/site-content/' + section).its('body.data.' + key).should('eq',value);
      });
    }
  }

  for (const {label, route, titleField} of [
    {label:'Hizmetler',route:'services',titleField:'input[placeholder*="Analog Way"]'},
    {label:'Projeler',route:'showcase-projects',titleField:'input[placeholder*="Harbiye"]'}
  ]) {
    it(label + ' ekler, yayınlanan kaydı değiştirir ve siler', () => {
      const title = label + ' ' + tag;
      const updated = title + ' yeni';
      const card = (name:string) => cy.contains('h3',name).parents().filter(':has(button:contains("Düzenle"))').first();
      cy.intercept('POST','**/api/' + route).as('create');
      cy.intercept('PUT','**/api/' + route + '/*').as('edit');
      cy.intercept('DELETE','**/api/' + route + '/*').as('remove');
      // Cloudinary is external. Supply a local library entry, keep project writes real.
      cy.intercept('GET','**/api/media?type=image',{body:{success:true,data:[
        {_id:'local',type:'image',name:'Örnek kapak',url:'/globe.svg'}
      ]}});
      open(label);
      cy.contains('button','Yeni Ekle').click();
      change(titleField,title);
      if (route === 'services') {
        change('textarea[placeholder*="teknik açıklama"]','Teknik hizmet');
      } else {
        cy.contains('button','Görselleri Seç').click();
        cy.get('img[alt="Örnek kapak"]').closest('button').click();
        cy.contains('button','1 Resim Ekle').click();
      }
      save();
      cy.wait('@create').its('response.statusCode').should('eq',201);
      open(label);
      card(title).contains('button','Düzenle').click();
      cy.get(titleField).should('have.value',title).clear().type(updated);
      save();
      cy.wait('@edit').its('response.statusCode').should('eq',200);
      cy.request(api + '/' + route).its('body.data').then(items => {
        expect(items.map((x:{title:string})=>x.title)).to.include(updated);
      });
      open(label);
      card(updated).contains('button','Düzenle').siblings('button').click();
      cy.wait('@remove').its('response.statusCode').should('eq',200);
      cy.request(api + '/' + route + '/admin/all').then(r => {
        expect(r.body.data.map((x:{title:string})=>x.title)).not.to.include(updated);
      });
    });
  }
});
