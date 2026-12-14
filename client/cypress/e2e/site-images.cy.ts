const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
describe('Medya kütüphanesi', () => {
  const api = Cypress.env('NEXT_PUBLIC_API_URL') || 'http://localhost:5001/api';
  let imageId: string | undefined;
  beforeEach(() => { imageId = undefined; cy.loginAsAdmin(); });
  afterEach(() => { if (imageId) cy.request({ method: 'DELETE', url: `${api}/site-images/${imageId}`, failOnStatusCode: false }); });
  it('gerçek görsel yükler, listeler ve siler', () => {
    const fileName = `e2e-image-${Date.now()}.png`;
    cy.intercept('GET', '**/api/site-images/public/*/image').as('preview');
    cy.intercept('GET', '**/api/site-images*').as('list');
    cy.visit('/admin/site-images'); cy.wait('@list');
    cy.get('input[type="file"]').selectFile({ contents: Cypress.Buffer.from(png, 'base64'), fileName, mimeType: 'image/png' }, { force: true });
    cy.contains('button', 'Yüklemeyi Başlat').click();
    cy.wait('@list').then(({ response }) => {
      imageId = response?.body.images.find((image: { originalName: string }) => image.originalName === fileName)?._id;
    });
    cy.contains('Yüklenecek Dosyalar').should('not.exist');
    cy.get('button[title="Sil"]').should('exist');
    cy.on('window:confirm', () => true); cy.intercept('DELETE', '**/api/site-images/*').as('delete');
    cy.then(() => {
      expect(imageId).to.match(/^[a-f0-9]{24}$/);
      const card = `[data-media-id="${imageId}"]`;
      cy.get(card).scrollIntoView();
      cy.wait('@preview').then(({ response, request }) => {
        expect(response?.statusCode).to.eq(200);
        expect(response?.headers['content-type']).to.contain('image/png');
        cy.request({ url: request.url, encoding: 'base64' }).its('body').should('eq', png);
      });
      cy.get(card).find('img').should(img => expect(img[0].naturalWidth).to.eq(1));
      cy.get(card).find('button[title="Sil"]').click({ force: true });
    }); cy.wait('@delete').its('response.statusCode').should('eq', 200);
  });
  it('yükleme hatasında dosyayı tutar ve tekrar dener', () => {
    cy.intercept({ method: 'POST', url: '**/api/site-images', times: 1 }, {
      statusCode: 500, body: { message: 'Test failure' },
    }).as('upload');
    cy.intercept('GET', '**/api/site-images*').as('list');
    cy.visit('/admin/site-images'); cy.wait('@list');
    cy.get('input[type="file"]').selectFile({ contents: Cypress.Buffer.from(png, 'base64'), fileName: 'retry-image.png', mimeType: 'image/png' }, { force: true });
    cy.contains('button', 'Yüklemeyi Başlat').click(); cy.wait('@upload');
    cy.contains('[role="alert"]', 'Yükleme tamamlanamadı').scrollIntoView().should('be.visible'); cy.contains('retry-image.png').scrollIntoView().should('be.visible');
    cy.contains('button', 'Yüklemeyi Başlat').click(); cy.wait('@list').then(({ response }) => {
      imageId = response?.body.images.find((image: { originalName: string }) => image.originalName === 'retry-image.png')?._id;
      expect(imageId).to.match(/^[a-f0-9]{24}$/);
      cy.get(`[data-media-id="${imageId}"] img`).should(img => expect((img[0] as HTMLImageElement).naturalWidth).to.eq(1));
    });
    cy.contains('Yüklenecek Dosyalar').should('not.exist');
  });
  it('filtre seçimini sunucuya gönderir', () => {
    cy.intercept('GET', '**/api/site-images?category=hero').as('hero');
    cy.visit('/admin/site-images'); cy.contains('button', /^Hero$/).click(); cy.wait('@hero').its('response.statusCode').should('eq', 200);
  });
});
