import type { Express } from 'express';

export const isStaging = () => process.env.APP_ENV === 'staging';

// Never inherit a production URI, including when staging is first provisioned.
export function configureStaging(env: NodeJS.ProcessEnv): boolean {
  if (env.APP_ENV !== 'staging') {
    if (env.RENDER_GIT_BRANCH === 'develop') throw new Error('develop requires APP_ENV=staging');
    return true;
  }
  if ((env.RENDER_GIT_BRANCH && env.RENDER_GIT_BRANCH !== 'develop') ||
      env.MONGO_URI || env.MONGODB_URI || env.REDIS_URL || env.SMTP_USER ||
      env.FRONTEND_URL !== 'https://sk-pro-fullstack-website-git-develop-sk-pros-projects.vercel.app') {
    throw new Error('Unexpected staging branch, origin or shared service settings');
  }
  if (!env.STAGING_MONGO_URI) return false;
  // Only accept a scoped Atlas connection. Never log the URL or parsing errors.
  let uri: URL;
  try {
    uri = new URL(env.STAGING_MONGO_URI);
  } catch {
    throw new Error('Invalid staging database address');
  }
  if (uri.protocol !== 'mongodb+srv:' || !uri.hostname.endsWith('.mongodb.net') ||
      uri.pathname !== '/skpro_staging' || uri.username !== 'skpro_staging' ||
      !uri.password || uri.hash || [...uri.searchParams.keys()].some(
        key => !['retryWrites', 'w', 'appName'].includes(key)
      )) {
    throw new Error('Expected a dedicated skpro_staging Atlas database and user');
  }
  env.MONGO_URI = env.STAGING_MONGO_URI;
  return true;
}

export function serveSetupOnly(app: Express) {
  app.get('/api/livez', (_req, res) => res.json({ status: 'live', environment: 'staging' }));
  app.use((_req, res) => res.status(503).json({ status: 'not-ready', environment: 'staging' }));
}

export async function bootstrapStagingAdmin() {
  const password = process.env.STAGING_INITIAL_PASSWORD;
  if (!isStaging() || !password) return;
  const { default: User } = await import('../models/User');
  if (await User.exists({})) return;
  if (password.length < 24) throw new Error('Use a generated staging password');
  await User.create({
    name: 'Staging Admin', email: 'admin@staging.example.com', role: 'ADMIN', password,
  });
}
