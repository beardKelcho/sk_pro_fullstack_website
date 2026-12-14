import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { http } from '../api/http';

// Notification handler configuration
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

/**
 * Push notification izni iste
 */
export const requestPermissions = async (): Promise<boolean> => {
  if (!Device.isDevice) {
    console.warn('Push notifications sadece fiziksel cihazlarda çalışır');
    return false;
  }

  const { status: existingStatus } = await Notifications.getPermissionsAsync();
  let finalStatus = existingStatus;

  if (existingStatus !== 'granted') {
    const { status } = await Notifications.requestPermissionsAsync();
    finalStatus = status;
  }

  if (finalStatus !== 'granted') {
    console.warn('Push notification izni verilmedi');
    return false;
  }

  return true;
};

/**
 * Expo push token al
 */
export const getExpoPushToken = async (): Promise<string | null> => {
  try {
    if (!Device.isDevice) {
      console.warn('Push notifications sadece fiziksel cihazlarda çalışır');
      return null;
    }

    if (Platform.OS === 'android') await Notifications.setNotificationChannelAsync('default', { name: 'Bildirimler', importance: Notifications.AndroidImportance.MAX });
    const hasPermission = await requestPermissions();
    if (!hasPermission) {
      return null;
    }

    const projectId = Constants.expoConfig?.extra?.eas?.projectId || Constants.easConfig?.projectId;
    if (!projectId) throw new Error('Expo EAS projectId yapılandırılmamış');
    const tokenData = await Notifications.getExpoPushTokenAsync({ projectId });

    return tokenData.data;
  } catch (error) {
    console.error('Expo push token alma hatası:', error);
    return null;
  }
};

/**
 * Yalnızca bu cihazın aboneliğini kaldır
 */
export const unregisterPushToken = async () => {
  const token = await SecureStore.getItemAsync('skprod.pushEndpoint');
  if (!token) return;
  await http.post('/push/unsubscribe', { endpoint: token }, { timeout: 4000 });
  await SecureStore.deleteItemAsync('skprod.pushEndpoint');
};

export const registerPushToken = async (token: string): Promise<boolean> => {
  try {
    await http.post('/push/subscribe', {
      endpoint: token,
      platform: Platform.OS,
      type: 'expo',
    });
    await SecureStore.setItemAsync('skprod.pushEndpoint', token);
    return true;
  } catch (error) {
    console.error('Push token kaydetme hatası:', error);
    return false;
  }
};

/**
 * Push notification listener'ı başlat
 */
export const setupNotificationListeners = (
  onNotificationReceived?: (notification: Notifications.Notification) => void,
  onNotificationTapped?: (response: Notifications.NotificationResponse) => void
) => {
  // Foreground notification listener
  const receivedListener = Notifications.addNotificationReceivedListener((notification) => {
    if (onNotificationReceived) {
      onNotificationReceived(notification);
    }
  });

  // Notification tap listener
  const responseListener = Notifications.addNotificationResponseReceivedListener((response) => {
    if (onNotificationTapped) {
      onNotificationTapped(response);
    }
  });

  return () => {
    Notifications.removeNotificationSubscription(receivedListener);
    Notifications.removeNotificationSubscription(responseListener);
  };
};

/**
 * Badge sayısını güncelle
 */
export const setBadgeCount = async (count: number): Promise<void> => {
  await Notifications.setBadgeCountAsync(count);
};
