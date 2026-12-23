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
        if (section === 'hero') {
          cy.contains('button', 'Yeni Slogan Ekle').click();
          cy.get('input[placeholder^="Slogan "]').last().type('Slogan ' + tag);
          cy.contains('button', 'Yeni Slogan Ekle').click();
          cy.get('input[placeholder^="Slogan "]').last().type('Geçici').next('button').click();
        }
        if (section === 'about') {
          cy.contains('button', /^Ekle$/).click();
          cy.get('input[placeholder^="Etiket"]').last().type('Organizasyon ' + tag);
          cy.get('input[placeholder^="Değer"]').last().type('75');
          cy.contains('button', /^Ekle$/).click();
          cy.get('input[placeholder^="Değer"]').last().type('9876').next('button').click();
        }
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
        if (section === 'hero') cy.get('input[placeholder^="Slogan "]').last().should('have.value', 'Slogan ' + tag);
        if (section === 'about') {
          cy.get('input[placeholder^="Etiket"]').last().should('have.value', 'Organizasyon ' + tag);
          cy.get('input[placeholder^="Değer"]').last().should('have.value', '75');
        }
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
    if (Cypress.env('DISPOSABLE_DB') === true) {
      it(label + ' sırasını klavyeden değiştirir ve yayınlanan sırayı tekrar açar', () => {
        const url = api + '/' + route;
        const ids: string[] = [];
        const titles = [1, 2].map(n => label + ' Sıra ' + n + '-' + tag);
        titles.forEach((title, order) => {
          cy.request('POST', url, { title, order: order - 2, description: 'Test', type: 'photo', coverUrl: '/globe.svg' })
            .then(({body}) => { ids.push(body.data._id); });
        });
        cy.intercept('PUT', '**/api/' + route + '/reorder').as('reorder');
        open(label);
        const handles = () => cy.get('button[aria-label="Drag to reorder"]');
        cy.contains('h3', titles[0]).should('be.visible');
        // The keyboard sensor listens on the focused button's own document.
        const press = (code: string) => cy.focused().then(button => {
          const view = button[0].ownerDocument.defaultView!;
          button[0].dispatchEvent(new view.KeyboardEvent('keydown', {
            code, key: code === 'Space' ? ' ' : code, bubbles: true, cancelable: true,
          }));
        });
        handles().first().focus();
        press('Space');
        handles().first().should('have.attr', 'aria-pressed', 'true');
        const over = (index: number) => cy.get('[role="status"]').should(nodes => {
          expect(nodes.text()).to.include('over droppable area ' + ids[index]);
        });
        over(0);
        press('ArrowRight');
        over(1);
        press('Space');
        cy.wait('@reorder').its('response.statusCode').should('eq', 200);
        cy.request(url).its('body.data').then(rows => {
          expect(rows.slice(0, 2).map((r: { title: string }) => r.title)).to.deep.eq([titles[1], titles[0]]);
        });
        open(label);
        handles().first().parent().parent().should('contain', titles[1]);
        cy.then(() => { ids.forEach(id => cy.request('DELETE', url + '/' + id)); });
      });
    }

    it(label + ' ekler, yayınlanan kaydı değiştirir ve siler', () => {
      const title = label + ' ' + tag;
      const updated = title + ' yeni';
      const card = (name:string) => cy.contains('h3',name).parents().filter(':has(button:contains("Düzenle"))').first();
      cy.intercept('POST','**/api/' + route).as('create');
      cy.intercept('PUT','**/api/' + route + '/*').as('edit');
      cy.intercept('DELETE','**/api/' + route + '/*').as('remove');
      // Cloudinary is external. Supply a local library entry, keep project writes real.
      cy.intercept('GET','**/api/media?type=image',{body:{success:true,data:[
        {_id:'local',type:'image',name:'Örnek kapak',url:'/globe.svg'},
        {_id:'second',type:'image',name:'Yeni kapak',url:'/file.svg'}
      ]}});
      open(label);
      cy.contains('button','Yeni Ekle').click();
      change(titleField,title);
      if (route === 'services') {
        change('textarea[placeholder*="teknik açıklama"]','Teknik hizmet');
        cy.contains('label', 'İkon').parent().find('button').eq(1).click();
        for (const value of ['4K HDMI', 'Yedek']) {
          cy.get('input[placeholder*="4K 60Hz"]').type(value);
          cy.contains('button', /^Ekle$/).click();
        }
        cy.contains('span', 'Yedek').next('button').click();
      } else {
        cy.contains('button','Görselleri Seç').click();
        cy.get('img[alt="Örnek kapak"]').closest('button').click();
        cy.contains('button','1 Resim Ekle').click();
      }
      save();
      cy.wait('@create').its('response.statusCode').should('eq',201);
      open(label);
      card(title).contains('button','Düzenle').click();
      if (route === 'services') {
        cy.contains('span', '4K HDMI').should('exist');
        cy.contains('span', 'Yedek').should('not.exist');
        cy.contains('label', 'İkon').parent().find('button').eq(1).should('have.class', 'border-blue-600');
      }
      if (route === 'showcase-projects') {
        cy.contains('button', 'Daha Fazla Resim Ekle').click();
        cy.get('img[alt="Yeni kapak"]').closest('button').click();
        cy.contains('button', '1 Resim Ekle').click();
        cy.get('[aria-label="Resim 1 kaldır"]').click();
      }
      cy.get(titleField).should('have.value',title).clear().type(updated);
      save();
      cy.wait('@edit').its('response.statusCode').should('eq',200);
      cy.request(api + '/' + route).its('body.data').then(items => {
        if (route === 'showcase-projects') {
          const project = items.find((x: { title: string }) => x.title === updated);
          expect(project.coverUrl).to.eq('/file.svg');
          expect(project.imageUrls).to.deep.eq(['/file.svg']);
        }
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
