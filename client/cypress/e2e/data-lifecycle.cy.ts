describe('Dosyadan stok girişi ve raporlar', () => {
  const api = Cypress.env('NEXT_PUBLIC_API_URL') || 'http://localhost:5001/api';
  beforeEach(() => cy.loginAsAdmin());

  it('geçerli satırı tek kez aktarır ve hatalı satırı ayrı gösterir', () => {
    const tag = String(Date.now());
    const stock = api + '/inventory';
    cy.request('POST',stock + '/categories',{ name:'Kablo ' + tag }).then(({body}) => {
      const category = body.data._id;
      cy.request('POST',stock + '/locations',{name:'Merkez ' + tag, type:'WAREHOUSE'}).then(r => {
        const location = r.body.data._id;
        const data = [{name:'Ses ' + tag, quantity:7, category, location},{name:'Eksik',quantity:-1, category, location}];
        cy.intercept('POST','**/api/import').as('upload');
        cy.visit('/admin/import/');
        cy.get('#import-type').select('inventory');
        cy.contains('button','Dosya Yükle').click();
        cy.get('input[type=file]').selectFile({contents:Cypress.Buffer.from(JSON.stringify(data)),fileName:'stok.json',mimeType:'application/json'});
        cy.contains('button','Import Et').click();
        cy.wait('@upload').its('response.body.result').should('include',{success:1,failed:1});
        cy.contains('Satır 2:');
        cy.contains('button','Import Et').should('be.disabled');
        cy.request(stock + '/items?category=' + category).then(result => {
          expect(result.body.data).to.have.length(1);
          const item = result.body.data[0];
          expect(item.quantity).to.eq(7);
          cy.request(stock + '/history/' + item._id).its('body.data.0').should('include',{action:'CHECK_IN',quantityChanged:7});
          cy.request('DELETE',stock + '/items/' + item._id);
          cy.request('DELETE',stock + '/categories/' + category);
        });
      });
    });
  });

  it('iki raporun da Excel ve PDF dosyalarını indirir ve başlıklarını okur', () => {
    cy.visit('/admin/reports/');
    cy.contains('button','Aktif').click();
    for (const [index, type] of ['inventory','projects'].entries()) {
      for (const format of ['excel','pdf']) {
        const isExcel = format === 'excel';
        const alias = type + format;
        cy.intercept('GET','**/api/reports/' + type + '/export?format=' + format + '*').as(alias);
        cy.get('button').filter(isExcel ? ':contains("Excel Indir")' : ':contains("PDF Indir")').eq(index).click();
        cy.wait('@' + alias).then(({request,response}) => {
          expect(response?.statusCode).to.eq(200);
          if (index === 1) expect(new URL(request.url).searchParams.get('scope')).to.eq('active');
        });
        const filename = (index === 0 ? 'envanter' : 'projeler') + '-raporu.' + (isExcel?'xlsx':'pdf');
        cy.readFile('cypress/downloads/' + filename, 'binary').should('match',isExcel ? /^PK/ : /^%PDF/);
      }
    }
  });

  it('yayın listesi erişilemediğinde mevcut yerel kurulum paketlerini sunar', () => {
    cy.intercept('GET','https://api.github.com/repos/**',{statusCode:503,body:{}}).as('offline');
    cy.visit('/admin/downloads/');
    cy.wait('@offline');
    for (const name of ['SK-Production-mac-arm64.dmg','SK-Production-win-x64.exe']) {
      const href = '/downloads/' + name;
      cy.request({method:'HEAD',url:href,failOnStatusCode:false}).then(r => {
        if (r.status === 200 && !String(r.headers['content-type']).includes('text/html')) {
          cy.get('a[href="' + href + '"]').should('have.attr','download');
        } else cy.get('a[href="' + href + '"]').should('not.exist');
      });
    }
    cy.contains('Android APK paketi şu anda mevcut değil.');
  });
});
