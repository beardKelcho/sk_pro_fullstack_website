const { execFileSync } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const config = require('../client/staging.json');
const { version } = require('../package.json');
const settings = require('../client/staging.cjs');

function github(path) {
  return JSON.parse(execFileSync('gh', ['api', 'repos/{owner}/{repo}/' + path], { encoding: 'utf8' }));
}

function previewReady(sha) {
  const preview = github('deployments?sha=' + sha + '&environment=Preview')
    .find(deployment => deployment.creator?.login === 'vercel[bot]' && deployment.sha === sha);
  return preview && github('deployments/' + preview.id + '/statuses')[0]?.state === 'success';
}

async function apiReady(sha, { frontend, backend }, request = fetch) {
  const response = await request(backend + '/api/readyz', {
    headers: { Origin: frontend }, redirect: 'error', signal: AbortSignal.timeout(30000),
  });
  if (response.status !== 200 || response.headers.get('access-control-allow-origin') !== frontend ||
      response.headers.get('access-control-allow-credentials') !== 'true') return false;
  const health = await response.json();
  return health.status === 'ready' && health.environment === 'staging' &&
    health.database === 'connected' && health.commit === sha && health.version === version &&
    health.storage === 'verified' && health.webPush === true;
}

async function verify() {
  const { GITHUB_SHA: sha, GITHUB_REF: ref } = process.env;
  if (ref !== 'refs/heads/develop' || !sha || settings(config).NEXT_PUBLIC_STAGING !== 'ready') {
    throw new Error('Missing develop staging configuration');
  }
  const deadline = Date.now() + 12 * 60 * 1000;
  do {
    try {
      if (previewReady(sha) && await apiReady(sha, config)) {
        console.log('Staging verified for ' + sha);
        return;
      }
    } catch (error) {
      console.warn('Staging verification retry:', error.message);
    }
    await delay(20000);
  } while (Date.now() < deadline);
  throw new Error('Vercel or Render not ready for ' + sha);
}

module.exports = { apiReady };
if (require.main === module) verify().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
