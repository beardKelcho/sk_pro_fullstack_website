import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';

const OFFLINE_QUEUE_KEY = '@skpro:offline_queue';
const OFFLINE_DATA_KEY = '@skpro:offline_data';

export interface OfflineRequest {
  id: string;
  method: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH';
  url: string;
  data?: any;
  timestamp: number;
  retries: number;
  userId?: string;
  lastError?: string;
}

export interface OfflineData {
  key: string;
  data: any;
  timestamp: number;
}

/**
 * Network durumunu kontrol et
 */
export const isOnline = async (): Promise<boolean> => {
  try {
    const state = await NetInfo.fetch();
    return state.isConnected === true && state.isInternetReachable !== false;
  } catch (error) {
    console.error('Network durumu kontrol hatası:', error);
    return false;
  }
};

/**
 * Network durumu listener'ı ekle
 */
export const addNetworkListener = (callback: (isConnected: boolean) => void) => {
  return NetInfo.addEventListener((state) => {
    callback(state.isConnected === true && state.isInternetReachable !== false);
  });
};

let ownerId: string | null = null;
let queueWrite: Promise<unknown> = Promise.resolve();
let syncInFlight: Promise<void> | null = null;
let transport: ((request: OfflineRequest) => Promise<unknown>) | null = null;
export const setOfflineOwner = (userId: string | null) => { ownerId = userId; };
export const setOfflineTransport = (send: (request: OfflineRequest) => Promise<unknown>) => { transport = send; };

// Only absolute-state updates exposed by the mobile UI can be safely replayed.
// Authentication, credentials and non-idempotent actions must never enter this queue.
export const canQueueRequest = (method: string, url: string) =>
  method.toUpperCase() === 'PUT' && /^\/(tasks|inventory\/items)\/[a-f0-9]{24}$/i.test(url);

export const getQueue = async (): Promise<OfflineRequest[]> => {
  const raw = await AsyncStorage.getItem(OFFLINE_QUEUE_KEY);
  const queue = raw ? JSON.parse(raw) : [];
  if (!Array.isArray(queue)) throw new Error('Çevrimdışı kayıtlar okunamadı');
  return queue;
};

const changeQueue = (change: (queue: OfflineRequest[]) => OfflineRequest[]) => {
  const next = queueWrite.then(async () => {
    const queue = await getQueue();
    await AsyncStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(change(queue)));
  });
  queueWrite = next.catch(() => undefined);
  return next;
};

export const addToQueue = async (request: Pick<OfflineRequest, 'method' | 'url' | 'data'>): Promise<void> => {
  if (!ownerId || !canQueueRequest(request.method, request.url)) throw new Error('Bu işlem için internet bağlantısı gerekiyor');
  const entry: OfflineRequest = {
    ...request, userId: ownerId, id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    timestamp: Date.now(), retries: 0,
  };
  await changeQueue(queue => [...queue, entry]);
};

export const removeFromQueue = (requestId: string): Promise<void> =>
  changeQueue(queue => queue.filter(request => request.id !== requestId));
export const clearQueue = (): Promise<void> => changeQueue(() => []);

/**
 * Offline data kaydet
 */
export const saveOfflineData = async (key: string, data: any): Promise<void> => {
  try {
    const offlineData = await getOfflineData();
    offlineData[key] = {
      key,
      data,
      timestamp: Date.now(),
    };
    await AsyncStorage.setItem(OFFLINE_DATA_KEY, JSON.stringify(offlineData));
  } catch (error) {
    console.error('Offline data kaydetme hatası:', error);
  }
};

/**
 * Offline data getir
 */
export const getOfflineData = async (): Promise<Record<string, OfflineData>> => {
  try {
    const data = await AsyncStorage.getItem(OFFLINE_DATA_KEY);
    return data ? JSON.parse(data) : {};
  } catch (error) {
    console.error('Offline data getirme hatası:', error);
    return {};
  }
};

/**
 * Belirli bir offline data getir
 */
export const getOfflineDataByKey = async (key: string): Promise<any | null> => {
  try {
    const offlineData = await getOfflineData();
    return offlineData[key]?.data || null;
  } catch (error) {
    console.error('Offline data getirme hatası:', error);
    return null;
  }
};

/**
 * Offline data sil
 */
export const removeOfflineData = async (key: string): Promise<void> => {
  try {
    const offlineData = await getOfflineData();
    delete offlineData[key];
    await AsyncStorage.setItem(OFFLINE_DATA_KEY, JSON.stringify(offlineData));
  } catch (error) {
    console.error('Offline data silme hatası:', error);
  }
};

/** Replay in order; retain failures and records belonging to other accounts. */
export const syncQueue = (): Promise<void> => {
  if (syncInFlight) return syncInFlight;
  syncInFlight = (async () => {
    const userId = ownerId;
    if (!userId || !transport || !await isOnline()) return;
    await queueWrite;
    for (const request of await getQueue()) {
      if (ownerId !== userId) break;
      if (request.userId !== userId || !canQueueRequest(request.method, request.url)) continue;
      try {
        await transport(request);
        await removeFromQueue(request.id);
      } catch (error) {
        await changeQueue(queue => queue.map(entry => entry.id === request.id ? {
          ...entry, retries: entry.retries + 1,
          lastError: error instanceof Error ? error.message : 'Gönderim başarısız',
        } : entry));
        // Preserve ordering; a later update must not overtake a failed earlier one.
        break;
      }
    }
  })().finally(() => { syncInFlight = null; });
  return syncInFlight;
};
