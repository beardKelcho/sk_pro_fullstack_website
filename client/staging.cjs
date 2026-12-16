// Public build settings only. Never fall back to inherited production settings on develop.
module.exports = function stagingSettings(config) {
  const { frontend, backend } = config;
  if (backend !== null && !/^https:\/\/sk-pro-staging-api(?:-[a-z0-9]+)?\.onrender\.com$/.test(backend)) {
    throw new Error('Invalid staging API origin');
  }
  const origin = backend || 'https://staging.invalid';
  return {
    NEXT_PUBLIC_APP_URL: frontend,
    NEXT_PUBLIC_SITE_URL: frontend,
    NEXT_PUBLIC_API_URL: origin + '/api',
    NEXT_PUBLIC_BACKEND_URL: origin,
    NEXT_PUBLIC_STAGING: backend ? 'ready' : 'setup',
    NEXT_PUBLIC_VAPID_PUBLIC_KEY: '',
    NEXT_PUBLIC_GA_ID: '',
  };
};
