import mongoose from 'mongoose';
import axios from 'axios';
import webpush from 'web-push';
import PushSubscription from '../../models/PushSubscription';
import { sendPushNotification } from '../../utils/pushNotificationService';
jest.mock('axios');
jest.mock('web-push');
const userId = new mongoose.Types.ObjectId().toString();

beforeEach(() => { jest.clearAllMocks(); delete process.env.VAPID_PUBLIC_KEY; delete process.env.VAPID_PRIVATE_KEY; });

test('Expo delivery works without VAPID keys and preserves navigation data', async () => {
  await PushSubscription.create({ userId, type: 'expo', endpoint: 'ExpoPushToken[test-token]' });
  (axios.post as jest.Mock).mockResolvedValue({ data: { data: { status: 'ok' } } });
  expect(await sendPushNotification(userId, { title: 'Görev', body: 'Atandı', data: { url: '/admin/tasks' } })).toBe(true);
  expect(axios.post).toHaveBeenCalledWith('https://exp.host/--/api/v2/push/send', expect.objectContaining({ to: 'ExpoPushToken[test-token]', data: { url: '/admin/tasks' } }), expect.objectContaining({ timeout: 15000 }));
  expect(webpush.sendNotification).not.toHaveBeenCalled();
});

test('unregistered Expo devices are removed and failed delivery is not counted as success', async () => {
  await PushSubscription.create({ userId, type: 'expo', endpoint: 'ExpoPushToken[test-token]' });
  (axios.post as jest.Mock).mockResolvedValue({ data: { data: { status: 'error', details: { error: 'DeviceNotRegistered' } } } });
  expect(await sendPushNotification(userId, { title: 'Test', body: 'Test' })).toBe(false);
  expect(await PushSubscription.countDocuments()).toBe(0);
});
