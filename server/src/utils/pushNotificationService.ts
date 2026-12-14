import webpush from 'web-push';
import PushSubscription, { IPushSubscription } from '../models/PushSubscription';
import axios from 'axios';
import logger from './logger';

let vapidConfigured = false;
let vapidMissingLogged = false;

const ensureVapidConfigured = (): boolean => {
  const VAPID_PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY;
  const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY;
  const VAPID_SUBJECT = process.env.VAPID_SUBJECT || 'mailto:info@skpro.com.tr';
  const isProd = process.env.NODE_ENV === 'production';

  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) {
    if (!vapidMissingLogged) {
      vapidMissingLogged = true;
      // Dev ortamında push opsiyonel: warn yerine info (log gürültüsünü azalt).
      const msg = 'VAPID keys ayarlanmamış. Push notification gönderilemeyecek.';
      if (isProd) logger.warn(msg);
      else logger.info(msg);
    }
    return false;
  }

  if (!vapidConfigured) {
    webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
    vapidConfigured = true;
  }

  return true;
};

export interface PushNotificationPayload {
  title: string;
  body: string;
  icon?: string;
  badge?: string;
  data?: unknown;
  tag?: string;
  requireInteraction?: boolean;
  actions?: Array<{
    action: string;
    title: string;
    icon?: string;
  }>;
}

async function deliver(subscription: IPushSubscription, payload: string): Promise<boolean> {
  if (subscription.type === 'expo') {
    const { title, body, data } = JSON.parse(payload);
    const response = await axios.post<{ data?: { status?: string; message?: string; details?: { error?: string } } }>('https://exp.host/--/api/v2/push/send', {
      to: subscription.endpoint, title, body, data, sound: 'default', channelId: 'default',
    }, { timeout: 15000, headers: { 'Content-Type': 'application/json', ...(process.env.EXPO_ACCESS_TOKEN ? { Authorization: `Bearer ${process.env.EXPO_ACCESS_TOKEN}` } : {}) } });
    const ticket = response.data?.data;
    if (ticket?.status === 'error') {
      if (ticket.details?.error === 'DeviceNotRegistered') await PushSubscription.findByIdAndDelete(subscription._id);
      throw new Error(ticket.message || 'Expo bildirimi kabul etmedi');
    }
    if (ticket?.status !== 'ok') throw new Error('Expo geçersiz yanıt döndürdü');
    return true;
  }
  if (!ensureVapidConfigured()) return false;
  await webpush.sendNotification({ endpoint: subscription.endpoint, keys: subscription.keys }, payload);
  return true;
}

/**
 * Kullanıcıya push notification gönder
 */
export const sendPushNotification = async (
  userId: string,
  payload: PushNotificationPayload
): Promise<boolean> => {
  try {

    // Kullanıcının tüm subscription'larını al
    const subscriptions = await PushSubscription.find({ userId });

    if (subscriptions.length === 0) {
      logger.debug(`Kullanıcı ${userId} için push subscription bulunamadı`);
      return false;
    }

    const notificationPayload = JSON.stringify({
      title: payload.title,
      body: payload.body,
      icon: payload.icon || '/images/sk-logo.png',
      badge: payload.badge || '/images/sk-logo.png',
      data: payload.data || {},
      tag: payload.tag,
      requireInteraction: payload.requireInteraction || false,
      actions: payload.actions || [],
    });

    // Tüm subscription'lara gönder
    const results = await Promise.allSettled(
      subscriptions.map(async (subscription) => {
        try {
          return await deliver(subscription, notificationPayload);
        } catch (error: unknown) {
          // Subscription geçersizse sil
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          if ((error as any).statusCode === 410 || (error as any).statusCode === 404) {
            logger.info(`Geçersiz subscription siliniyor: ${subscription._id}`);
            await PushSubscription.findByIdAndDelete(subscription._id);
          } else {
            logger.error(`Push notification gönderme hatası:`, error);
          }
          return false;
        }
      })
    );

    const successCount = results.filter((r) => r.status === 'fulfilled' && r.value === true).length;
    logger.info(`Push notification gönderildi: ${successCount}/${subscriptions.length} başarılı`);

    return successCount > 0;
  } catch (error) {
    logger.error('Push notification gönderme hatası:', error);
    return false;
  }
};

/**
 * Çoklu kullanıcıya push notification gönder
 */
export const sendPushNotificationToUsers = async (
  userIds: string[],
  payload: PushNotificationPayload
): Promise<{ success: number; failed: number }> => {
  const results = await Promise.allSettled(
    userIds.map((userId) => sendPushNotification(userId, payload))
  );

  const success = results.filter((r) => r.status === 'fulfilled' && r.value === true).length;
  const failed = results.length - success;

  return { success, failed };
};

/**
 * Tüm kullanıcılara push notification gönder (broadcast)
 */
export const broadcastPushNotification = async (
  payload: PushNotificationPayload
): Promise<{ success: number; failed: number }> => {
  try {

    const subscriptions = await PushSubscription.find({});

    if (subscriptions.length === 0) {
      logger.debug('Hiç push subscription bulunamadı');
      return { success: 0, failed: 0 };
    }

    const notificationPayload = JSON.stringify({
      title: payload.title,
      body: payload.body,
      icon: payload.icon || '/images/sk-logo.png',
      badge: payload.badge || '/images/sk-logo.png',
      data: payload.data || {},
      tag: payload.tag,
      requireInteraction: payload.requireInteraction || false,
      actions: payload.actions || [],
    });

    const results = await Promise.allSettled(
      subscriptions.map(async (subscription) => {
        try {
          return await deliver(subscription, notificationPayload);
        } catch (error: unknown) {
          // Subscription geçersizse sil
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          if ((error as any).statusCode === 410 || (error as any).statusCode === 404) {
            logger.info(`Geçersiz subscription siliniyor: ${subscription._id}`);
            await PushSubscription.findByIdAndDelete(subscription._id);
          } else {
            logger.error(`Push notification gönderme hatası:`, error);
          }
          return false;
        }
      })
    );

    const success = results.filter((r) => r.status === 'fulfilled' && r.value === true).length;
    const failed = results.length - success;

    logger.info(`Broadcast push notification: ${success}/${subscriptions.length} başarılı`);

    return { success, failed };
  } catch (error) {
    logger.error('Broadcast push notification hatası:', error);
    return { success: 0, failed: 0 };
  }
};

