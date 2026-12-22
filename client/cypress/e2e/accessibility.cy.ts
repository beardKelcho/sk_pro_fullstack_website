describe('Erişilebilirlik', () => {
  for (const path of ['/', '/admin/login']) {
    // Axe can wait up to 60s for an embedded frame. Let the audit finish
    // before Cypress times out, without changing the rules or page timeout.
    it(`${path} WCAG A ve AA kuralları`, { defaultCommandTimeout: 70000 }, () => {
      cy.visit(path);
      cy.get(path === '/' ? '#contact form' : 'input[name="password"]').should('exist');
      cy.injectAxe();
      cy.checkA11y(undefined, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } }, violations => {
        const details = violations.map(v => `${v.id} ${v.nodes.map(n => n.target.join(' ')).join(', ')}`);
        expect(details, details.join(' | ')).to.be.empty;
      });
    });
  }
});
