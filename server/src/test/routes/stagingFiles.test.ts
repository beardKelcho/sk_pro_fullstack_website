import express from 'express';
import request from 'supertest';
import mongoose from 'mongoose';
import os from 'node:os';
import { serveFile, siteUrl, stagingStorageReady, verifyStagingStorage } from '../../services/stagingFiles';
import { uploadToCloudinary } from '../../services/cloudinaryService';
import Media from '../../models/Media';
import SiteImage from '../../models/SiteImage';

jest.mock('../../middleware/auth.middleware', () => {
  const pass = (_req: express.Request, _res: express.Response, next: express.NextFunction) => next();
  return { authenticate: pass, authorize: () => pass, requirePermission: () => pass };
});
jest.mock('../../services/cloudinaryService', () => ({ uploadToCloudinary: jest.fn() }));

const app = express();
const bytes = Buffer.from('0123456789');
const original = process.env;
let testUri: string;
async function reconnect() {
  await mongoose.disconnect();
  await mongoose.connect(testUri, { runtimeAdapters: { os } });
}

beforeAll(async () => {
  // Use only the local replica set created by the suite.
  const { port, host } = mongoose.connection;
  if (host !== '127.0.0.1' || !port) throw new Error('Expected local test database');
  testUri = 'mongodb://127.0.0.1:' + port + '/skpro_staging';
  process.env = { ...original, APP_ENV: 'staging', STORAGE_TYPE: 'local' };
  await expect(verifyStagingStorage()).rejects.toThrow('dedicated');
  await reconnect();
  app.use('/api/media', (await import('../../routes/media.routes')).default);
  app.use('/api/upload', (await import('../../routes/upload.routes')).default);
  app.use('/api/site-images', (await import('../../routes/siteImage.routes')).default);
  app.get('/uploads/:folder/:filename', (req, res, next) => {
    serveFile(req, res, req.params.folder + '/' + req.params.filename, 'private').catch(next);
  });
});
afterAll(() => { process.env = original; });

test('startup probe verifies write/read/delete and cannot run on main', async () => {
  await verifyStagingStorage();
  expect(stagingStorageReady()).toBe(true);
  for (const suffix of ['files', 'chunks']) {
    expect(await mongoose.connection.collection('stagingMedia.' + suffix).countDocuments()).toBe(0);
  }
  process.env.APP_ENV = 'production';
  try { await expect(verifyStagingStorage()).rejects.toThrow('dedicated'); }
  finally { process.env.APP_ENV = 'staging'; }
});

test('private uploads survive reconnect and cannot be fetched as public media', async () => {
  const result = await request(app).post('/api/upload/single').field('type', 'gallery')
    .attach('file', bytes, 'report.png').expect(200);
  const { filename, url, path } = result.body.file;
  await reconnect();
  const listed = await request(app).get('/api/upload/list?type=gallery&search=report').expect(200);
  expect(listed.body.files).toMatchObject([{ filename, path, size: bytes.length }]);
  expect((await request(app).get(url).expect(200)).body).toEqual(bytes);
  const fake = await Media.create({ url: 'https://sk-pro-staging-api.onrender.com/api/media/file/' + filename,
    type: 'image', name: 'test' });
  await request(app).get('/api/media/file/' + filename).expect(404);
  await fake.deleteOne();
  const id = new mongoose.Types.ObjectId().toHexString();
  const site = await SiteImage.create({ _id: id, path, url: siteUrl(id), filename });
  await request(app).get(new URL(siteUrl(id)).pathname).expect(404);
  await site.deleteOne();
  await request(app).delete('/api/upload/' + filename + '?type=gallery').expect(200);
  await request(app).get(url).expect(404);
  expect((await request(app).get('/api/upload/list')).body.total).toBe(0);
});

test('staging media uses Atlas, supports video seeking, and removes the file and its link', async () => {
  const result = await request(app).post('/api/media/upload').attach('file', bytes, 'test.mp4').expect(201);
  expect(uploadToCloudinary).not.toHaveBeenCalled();
  const { url, _id } = result.body.data;
  const route = new URL(url).pathname;
  await reconnect();
  expect((await request(app).get('/api/media')).body.data[0].url).toBe(url);
  await request(app).head(route).expect(200).expect('Content-Length', '10');
  await request(app).get(route).set('Range', 'bytes=2-5').expect(206)
    .expect('Content-Range', 'bytes 2-5/10').expect('Content-Length', '4');
  await request(app).get(route).set('Range', 'bytes=99-').expect(416);
  await request(app).delete('/api/media/' + _id).expect(200);
  await request(app).get(route).expect(404);
  expect(await mongoose.connection.collection('stagingMedia.chunks').countDocuments()).toBe(0);
});

test('site photos reopen by record and cannot be deleted through the file manager', async () => {
  const response = await request(app).post('/api/site-images').field('category', 'gallery')
    .attach('image', bytes, 'photo.png').expect(201);
  const { _id, filename } = response.body.image;
  const route = new URL(response.body.image.url).pathname;
  expect(route).toBe('/api/site-images/public/' + _id + '/image');
  expect((await request(app).get(route).expect(200)).body).toEqual(bytes);
  await request(app).delete('/api/upload/' + filename + '?type=gallery').expect(409);
  await request(app).delete('/api/site-images/' + _id).expect(200);
  await request(app).get(route).expect(404);
});
