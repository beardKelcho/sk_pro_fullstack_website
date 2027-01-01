const { test } = require('node:test');
const assert = require('node:assert/strict');
const settings = require('../client/staging.cjs');
const config = require('../client/staging.json');
const { apiReady } = require('./verify-staging.cjs');
const { version } = require('../package.json');

test('develop never inherits live URLs', () => {
  assert.equal(settings({ ...config, backend: null }).NEXT_PUBLIC_API_URL, 'https://staging.invalid/api');
  assert.throws(() => settings({ ...config, backend: 'https://sk-pro-backend.onrender.com' }));
  assert.equal(settings({ ...config, backend: 'https://sk-pro-staging-api.onrender.com' }).NEXT_PUBLIC_API_URL,
    'https://sk-pro-staging-api.onrender.com/api');
  assert.equal(settings(config).NEXT_PUBLIC_SITE_URL, config.frontend);
});

test('staging requires matching commit, environment, database and CORS', async () => {
  const expectReady = (overrides, origin = config.frontend) => apiReady('abc', config, async () =>
    Response.json({ status: 'ready', environment: 'staging', database: 'connected', commit: 'abc', version, storage: 'verified', webPush: true, ...overrides },
      { headers: { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true' } }));
  assert.equal(await expectReady({}), true);
  assert.equal(await expectReady({ commit: 'old' }), false);
  assert.equal(await expectReady({ version: 'old' }), false);
  assert.equal(await expectReady({ environment: 'production' }), false);
  assert.equal(await expectReady({ database: 'disconnected' }), false);
  assert.equal(await expectReady({ storage: 'unverified' }), false);
  assert.equal(await expectReady({ webPush: false }), false);
  assert.equal(await expectReady({}, '*'), false);
  assert.equal(await apiReady('abc', config, async () => new Response(null, { status: 503 })), false);
});
