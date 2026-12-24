import { createServer } from 'node:http';
import { once } from 'node:events';
import { createHmac } from 'node:crypto';
import { Project, Webhook, WebhookDelivery } from '../../models';
import projects from '../../services/project.service';
import { deliverPendingWebhooks, sendTestWebhook } from '../../services/webhook.service';
import * as guard from '../../utils/ssrfGuard';

test('a signed test and a retried project change reach a local HTTP receiver', async () => {
  const secret = 'test-only';
  const received: Array<{ valid: boolean; id: string; body: string }> = [];
  const receiver = createServer((req, res) => {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      const timestamp = req.headers['x-skpro-timestamp'];
      const signature = createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
      received.push({
        valid: req.headers['x-skpro-signature'] === 'sha256=' + signature,
        id: String(req.headers['x-skpro-delivery-id']), body,
      });
      res.writeHead(received.length === 2 ? 503 : 204).end();
    });
  });
  receiver.listen(0, '127.0.0.1');
  await once(receiver, 'listening');
  try {
    const addr = receiver.address();
    if (!addr || typeof addr === 'string') throw new Error('Missing local test port');
    const url = 'http://127.0.0.1:' + addr.port + '/test';
    // Only the isolated receiver is allowed in this test. The application
    // continues to block local destinations in all environments.
    expect(await guard.isValidWebhookUrl(url)).toBe(false);
    jest.spyOn(guard, 'isValidWebhookUrl').mockImplementation(async input => input === url);
    const wh = await Webhook.create({ name: 'Local', events: ['PROJECT_STATUS_CHANGED'], secret, url });
    expect((await Webhook.findById(wh._id).lean())).not.toHaveProperty('secret');
    expect(await sendTestWebhook(String(wh._id))).toMatchObject({ ok: true, status: 204 });
    const p = await Project.create({ name: 'Event', status: 'ACTIVE', startDate: new Date(), location: 'Test' });
    const id = String(p._id);
    await projects.updateProject(id, { status: 'COMPLETED' });
    await projects.updateProject(id, { status: 'COMPLETED' });
    expect(await WebhookDelivery.countDocuments()).toBe(1);
    await deliverPendingWebhooks();
    const queued = await WebhookDelivery.findOne().orFail();
    expect(queued).toMatchObject({ status: 'RETRYING', attempts: 1, lastStatusCode: 503 });
    await deliverPendingWebhooks();
    expect(received).toHaveLength(2);
    await WebhookDelivery.updateOne({ _id: queued._id }, { nextAttemptAt: new Date(0) });
    await deliverPendingWebhooks();
    expect(await WebhookDelivery.findById(queued._id)).toMatchObject({ status: 'SUCCESS', attempts: 2, lastStatusCode: 204 });
    expect(received).toHaveLength(3);
    expect(received.every(r => r.valid)).toBe(true);
    expect(received[2]).toEqual(received[1]);
    expect(JSON.parse(received[1].body).data).toEqual({ projectId: id, previousStatus: 'ACTIVE', status: 'COMPLETED' });
  } finally {
    jest.restoreAllMocks();
    await new Promise<void>(resolve => receiver.close(() => resolve()));
  }
}, 20000);

test('repeated automatic closure creates one status event for subscribed webhooks only', async () => {
  const url = 'https://example.invalid/events';
  await Webhook.create({ name: 'Active', url, events: ['PROJECT_STATUS_CHANGED'] });
  await Webhook.create({ name: 'Disabled', url, events: ['PROJECT_STATUS_CHANGED'], enabled: false });
  await Webhook.create({ name: 'Tasks', url, events: ['TASK_ASSIGNED'] });
  const p = await Project.create({ name: 'Event', status: 'ACTIVE', startDate: new Date(0), endDate: new Date(1000), location: 'Test' });
  for (let n = 0; n < 2; n++) await projects.closeAutomatically(String(p._id), { before: new Date() });
  expect(await WebhookDelivery.countDocuments()).toBe(1);
  expect(await WebhookDelivery.findOne()).toMatchObject({ payload: { source: 'scheduler', data: { status: 'COMPLETED' } } });
});
