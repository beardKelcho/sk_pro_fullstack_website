import express from 'express';
import request from 'supertest';
import { randomBytes } from 'crypto';
import webpush from 'web-push';
import { configureStaging, serveSetupOnly, bootstrapStagingAdmin } from '../../config/staging';
import { getAllowedClientOrigins } from '../../config/clientOrigins';
import User from '../../models/User';

const frontend = 'https://sk-pro-fullstack-website-git-develop-sk-pros-projects.vercel.app';
const settings = { APP_ENV: 'staging', RENDER_GIT_BRANCH: 'develop', FRONTEND_URL: frontend };
const database = 'mongodb+srv://skpro_staging:example@cluster.mongodb.net/skpro_staging?retryWrites=true&w=majority';

it('keeps production unchanged', () => {
  const env: NodeJS.ProcessEnv = { MONGO_URI: 'original', RENDER_GIT_BRANCH: 'main',
    STAGING_VAPID_SEED: randomBytes(32).toString('hex') };
  expect(configureStaging(env)).toBe(true);
  expect(env.MONGO_URI).toBe('original');
  expect(env.VAPID_PUBLIC_KEY).toBeUndefined();
});

it('preserves valid push keys across staging restarts without sharing production keys', () => {
  const start = (seed: string) => {
    const env: NodeJS.ProcessEnv = { ...settings, STAGING_MONGO_URI: database, STAGING_VAPID_SEED: seed };
    configureStaging(env);
    return env;
  };
  const seed = randomBytes(32).toString('hex');
  const first = start(seed);
  expect(first.VAPID_SUBJECT).toBe(frontend);
  expect(first.VAPID_PUBLIC_KEY).toHaveLength(87);
  expect(first.VAPID_PRIVATE_KEY).toHaveLength(43);
  webpush.setVapidDetails(frontend, first.VAPID_PUBLIC_KEY || '', first.VAPID_PRIVATE_KEY || '');
  expect(start(seed).VAPID_PUBLIC_KEY).toBe(first.VAPID_PUBLIC_KEY);
  expect(start(randomBytes(32).toString('hex')).VAPID_PUBLIC_KEY).not.toBe(first.VAPID_PUBLIC_KEY);
  expect(() => start('weak')).toThrow();
});

it('only accepts the dedicated Atlas database for staging', () => {
  const env: NodeJS.ProcessEnv = { ...settings, STAGING_MONGO_URI: database };
  expect(configureStaging(env)).toBe(true);
  expect(env.MONGO_URI).toBe(database);
  for (const invalid of [
    { APP_ENV: undefined }, { RENDER_GIT_BRANCH: 'main' }, { MONGO_URI: 'shared' },
    { MONGODB_URI: 'shared' }, { FRONTEND_URL: 'https://skpro.com.tr' },
    { STAGING_MONGO_URI: database.replace('/skpro_staging?', '/skproduction?') },
    { STAGING_MONGO_URI: database.replace('skpro_staging:', 'admin:') },
    { STAGING_MONGO_URI: database + '&dbName=other' },
  ]) expect(() => configureStaging({ ...settings, ...invalid })).toThrow();
});

it('serves no business endpoints until the database is configured', async () => {
  expect(configureStaging({ ...settings })).toBe(false);
  const app = express();
  serveSetupOnly(app);
  await request(app).get('/api/livez').expect(200);
  await request(app).get('/api/readyz').expect(503);
  await request(app).post('/api/auth/login').expect(503);
});

it('isolates the origin and never resets an existing staging account', async () => {
  const previous = process.env;
  const initialPassword = randomBytes(24).toString('hex');
  try {
    process.env = { ...previous, ...settings, STAGING_INITIAL_PASSWORD: initialPassword };
    expect(getAllowedClientOrigins()).toContain(frontend);
    expect(getAllowedClientOrigins()).not.toContain('https://skpro.com.tr');
    await bootstrapStagingAdmin();
    const user = await User.findOne().select('+password').orFail();
    expect(await user.comparePassword(initialPassword)).toBe(true);
    process.env.STAGING_INITIAL_PASSWORD = randomBytes(24).toString('hex');
    await bootstrapStagingAdmin();
    expect(await User.countDocuments()).toBe(1);
    expect((await User.findOne().select('+password').orFail()).password).toBe(user.password);
  } finally {
    process.env = previous;
  }
});
