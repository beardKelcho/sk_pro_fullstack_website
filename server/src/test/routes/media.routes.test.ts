import express from 'express';
import request from 'supertest';
import routes from '../../routes/media.routes';
import { uploadToCloudinary, cloudinary } from '../../services/cloudinaryService';

jest.mock('../../middleware/auth.middleware', () => ({
  authenticate: (_req: express.Request, _res: express.Response, next: express.NextFunction) => next(),
  authorize: () => (_req: express.Request, _res: express.Response, next: express.NextFunction) => next(),
}));
jest.mock('../../services/cloudinaryService', () => ({
  uploadToCloudinary: jest.fn(),
  cloudinary: { uploader: { destroy: jest.fn() } },
}));

const app = express();
app.use('/media', routes);

test('the library forwards the uploaded bytes, persists the URL and retains the record on provider failure', async () => {
  const bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
  const url = 'https://example.com/cover.png';
  (uploadToCloudinary as jest.Mock).mockResolvedValue({ secure_url: url, public_id: 'cover' });
  const uploaded = await request(app).post('/media/upload').attach('file', bytes, 'cover.png').expect(201);
  expect(uploadToCloudinary).toHaveBeenCalledWith(bytes, 'cover.png', expect.objectContaining({ resource_type: 'image' }));
  const list = () => request(app).get('/media?type=image').expect(200);
  const path = '/media/' + uploaded.body.data._id;
  expect((await list()).body.data[0]).toMatchObject({ url, name: 'cover.png' });
  const destroy = cloudinary.uploader.destroy as jest.Mock;
  destroy.mockResolvedValueOnce({ result: 'error' }).mockResolvedValueOnce({ result: 'ok' });
  await request(app).delete(path).expect(502);
  expect((await list()).body.data).toHaveLength(1);
  await request(app).delete(path).expect(200);
  expect((await list()).body.data).toHaveLength(0);
});

test('the public site media uploader rejects documents before contacting storage', async () => {
  jest.clearAllMocks();
  await request(app).post('/media/upload').attach('file', Buffer.from('document'), 'notes.pdf').expect(400);
  expect(uploadToCloudinary).not.toHaveBeenCalled();
});
