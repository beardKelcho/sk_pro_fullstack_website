import express from 'express';
import request from 'supertest';
import { version } from '../../../package.json';
import { apiVersioning } from '../../middleware/apiVersioning';
import routes from '../../routes';
import specs from '../../config/swagger';

it('reports the product version while retaining v1 API compatibility', async () => {
  const app = express();
  app.use('/api', apiVersioning, routes);
  const response = await request(app).get('/api/').expect(200).expect('X-API-Version', '1');
  expect(response.body.version).toBe(version);
  expect(specs).toMatchObject({ info: { version } });
});
