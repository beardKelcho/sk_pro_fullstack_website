describe('Kalıcı dosya ve galeri işlemleri', () => {
  const api = Cypress.env('NEXT_PUBLIC_API_URL') || 'http://localhost:5001/api';
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  beforeEach(() => cy.loginAsAdmin());

  it('proje galerisinde toplu silmeyi iptal eder, sonra yalnız seçilenleri siler', () => {
    const tag = Date.now();
    const names = [1, 2, 3].map(n => 'galeri-' + tag + '-' + n + '.png');
    const checkbox = (name: string) => cy.contains('p', name).parent().parent().find('input[type=checkbox]');
    cy.intercept('POST', '**/api/site-images').as('upload');
    cy.intercept('DELETE', '**/api/site-images/bulk/delete').as('bulk');
    cy.visit('/admin/project-gallery/');
    cy.contains('button', 'Görsel Ekle').click();
    cy.get('input[type=file]').selectFile(names.map(fileName => ({
      contents: Cypress.Buffer.from(png, 'base64'), fileName, mimeType: 'image/png'
    })), { force: true });
    cy.contains('button', '3 Görseli Yükle').click();
    names.forEach(() => cy.wait('@upload').its('response.statusCode').should('eq', 201));
    cy.reload();
    checkbox(names[0]).check();
    checkbox(names[1]).check();
    let confirm = false;
    cy.on('window:confirm', () => confirm);
    cy.contains('button', 'Seçili Görselleri Sil (2)').click();
    cy.reload();
    names.forEach(name => checkbox(name).should('not.be.checked'));
    cy.then(() => { confirm = true; });
    checkbox(names[0]).check();
    checkbox(names[1]).check();
    cy.contains('button', 'Seçili 2 Görseli Sil').click();
    cy.wait('@bulk').its('response.statusCode').should('eq', 200);
    cy.reload();
    checkbox(names[2]).check();
    cy.contains(names[0]).should('not.exist');
    cy.contains(names[1]).should('not.exist');
    cy.contains('button', 'Seçili Görselleri Sil (1)').click();
    cy.wait('@bulk').its('response.statusCode').should('eq', 200);
    cy.reload();
    cy.contains('button', 'Görsel Ekle').should('be.visible');
    cy.contains(names[2]).should('not.exist');
  });

  it('galeriye yükler, pasif ve aktif yapar, dosyayı siler', () => {
    const fileName = 'proje-' + Date.now() + '.png';
    cy.intercept('POST','**/api/site-images').as('upload');
    cy.intercept('PUT','**/api/site-images/*').as('update');
    cy.intercept('DELETE','**/api/site-images/*').as('del');
    cy.visit('/admin/project-gallery/');
    cy.contains('button','Görsel Ekle').click();
    cy.get('input[type=file]').selectFile({ contents: Cypress.Buffer.from(png,'base64'), fileName, mimeType:'image/png' }, { force:true });
    cy.contains('button','1 Görseli Yükle').click();
    cy.wait('@upload').its('response.statusCode').should('be.oneOf',[200,201]);
    const actions = () => cy.contains('p',fileName).parent();
    for (const label of ['Pasif Yap','Aktif Yap']) {
      cy.reload();
      actions().contains('button',label).click();
      cy.wait('@update').its('response.statusCode').should('eq',200);
    }
    cy.reload();
    actions().contains('button','Pasif Yap').should('exist');
    actions().contains('button','Sil').click();
    cy.wait('@del').its('response.statusCode').should('eq',200);
    cy.reload();
    cy.contains(fileName).should('not.exist');
  });

  it('kütüphanedeki iki görseli seçer ve yalnızca seçilenleri siler', () => {
    const ids: string[] = [];
    const tag = Date.now();
    cy.intercept('POST','**/api/site-images').as('image');
    cy.intercept('DELETE','**/api/site-images/bulk/delete').as('bulk');
    cy.visit('/admin/site-images/');
    cy.get('input[type=file]').selectFile([1,2,3].map(n => ({
      contents: Cypress.Buffer.from(png,'base64'), fileName:'kutuphane-' + tag + '-' + n + '.png', mimeType:'image/png'
    })), {force:true});
    cy.contains('button','Yüklemeyi Başlat').click();
    for (let i=0; i<3; i++) {
      cy.wait('@image').then(({response}) => {
        expect(response?.statusCode).to.eq(201);
        ids.push(response?.body.image._id);
      });
    }
    cy.contains('button','Seçim Yap').click();
    cy.then(() => {
      const card = (n: number) => cy.get('[data-media-id="' + ids[n] + '"]');
      card(0).click();
      card(1).click();
      cy.contains('button','Seçilileri Sil (2)').click();
      cy.wait('@bulk').its('response.statusCode').should('eq',200);
      cy.reload();
      card(2).should('exist');
      for (const n of [0,1]) {
        card(n).should('not.exist');
        cy.request({url:api + '/site-images/' + ids[n],failOnStatusCode:false}).its('status').should('eq',404);
      }
      cy.request('DELETE', api + '/site-images/' + ids[2]);
    });
  });

  it('çoklu yüklemede klasör seçimini korur ve iki dosyayı da açar', () => {
    const suffix = String(Date.now());
    cy.intercept('POST','**/api/upload/multiple').as('multiple');
    cy.visit('/admin/files/');
    cy.get('#fileType').select('site-images');
    cy.get('input[type=file]').selectFile([1,2].map(n => ({
      contents:Cypress.Buffer.from(png,'base64'), fileName:'toplu-' + suffix + '-' + n + '.png',mimeType:'image/png'
    })), {force:true});
    cy.contains('button',/^Yükle$/).click();
    cy.wait('@multiple').then(({response}) => {
      expect(response?.statusCode).to.eq(200);
      expect(response?.body.files).to.have.length(2);
      cy.reload();
      cy.get('#fileType').select('site-images');
      for (const file of response?.body.files) {
        expect(file.path).to.eq('site-images/' + file.filename);
        cy.contains('tr',file.filename).find('a').then(el => {
          cy.request({url:(el[0] as HTMLAnchorElement).href, encoding:'base64'}).its('body').should('eq',png);
        });
        cy.request('DELETE',api + '/upload/' + file.filename + '?type=site-images');
      }
    });
  });

  it('dosya yükler, görüntüleme bağlantısındaki içeriği okur ve siler', () => {
    const fileName = 'kontrol-' + Date.now() + '.pdf';
    const pdf = '%PDF-1.4\n% ' + fileName + '\n%%EOF';
    cy.intercept('POST','**/api/upload/single').as('upload');
    cy.intercept('DELETE','**/api/upload/**').as('del');
    cy.visit('/admin/files/');
    cy.get('input[type=file]').selectFile({ contents: Cypress.Buffer.from(pdf), fileName, mimeType:'application/pdf' },{force:true});
    cy.contains('button',/^Yükle$/).click();
    cy.wait('@upload').then(({response}) => {
      expect(response?.statusCode).to.eq(200);
      const filename = response?.body.file.filename;
      cy.reload();
      cy.contains('tr',filename).find('a').then(link => {
        const url = (link[0] as HTMLAnchorElement).href;
        expect(new URL(url).origin).to.eq(new URL(api).origin);
        cy.request({url, encoding:'binary', failOnStatusCode:false}).its('body').should('eq', pdf);
        cy.contains('tr',filename).contains('button','Sil').click();
        cy.wait('@del').its('response.statusCode').should('eq',200);
        cy.request({ url, failOnStatusCode: false }).its('status').should('eq',404);
      });
    });
  });
});
