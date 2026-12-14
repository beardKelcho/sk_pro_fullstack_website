import axios from 'axios';
import Constants from 'expo-constants';
import { tokenStorage } from '../auth/tokenStorage';
import { isOnline, addToQueue, setOfflineTransport, canQueueRequest } from '../services/offlineService';

const apiUrlFromExtra =
  Constants.expoConfig?.extra?.apiUrl ||
  (Constants.manifest2 as { extra?: { expoClient?: { extra?: { apiUrl?: unknown } } } } | null)?.extra?.expoClient?.extra?.apiUrl;

export const API_BASE_URL = [process.env.EXPO_PUBLIC_API_URL, apiUrlFromExtra]
  .find((url): url is string => typeof url === 'string' && /^https?:\/\/[^\s]+$/i.test(url.trim()))
  ?.trim().replace(/\/+$/, '') || 'http://localhost:5001/api';

export const http = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
    'x-client': 'mobile'
  }
});

declare module 'axios' { interface AxiosRequestConfig { offlineReplay?: boolean } }
setOfflineTransport(request => http.request({
  method: request.method, url: request.url, data: request.data, offlineReplay: true,
}));

let isRefreshing = false;
let refreshWaiters: Array<(token: string | null) => void> = [];

const notifyRefreshWaiters = (token: string | null) => {
  refreshWaiters.forEach((cb) => cb(token));
  refreshWaiters = [];
};

http.interceptors.request.use(async (config) => {
  const accessToken = await tokenStorage.getAccessToken();
  if (accessToken) {
    config.headers = config.headers || {};
    config.headers.Authorization = `Bearer ${accessToken}`;
  }

  // Offline mode kontrolü (GET request'ler hariç, sadece mutation'lar queue'ya eklenir)
  const method = config.method?.toUpperCase();
  const isMutation = method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE';
  if (isMutation) {
    const online = await isOnline();
    if (!online) {
      if (config.offlineReplay || !canQueueRequest(config.method || '', config.url || '')) {
        throw new Error('Bu işlem için internet bağlantısı gerekiyor');
      }
      // Offline mode: Request'i queue'ya ekle
      await addToQueue({
        method,
        url: config.url || '',
        data: config.data,
      });
      // Request'i iptal et (offline olduğu için göndermiyoruz)
      return Promise.reject(Object.assign(new Error('İşlem cihazda kaydedildi. Bağlantı geldiğinde gönderilecek.'), { code: 'OFFLINE_QUEUED' }));
    }
  }

  return config;
});

http.interceptors.response.use(
  (res) => res,
  async (error) => {
    const original = error?.config;
    const status = error?.response?.status;

    if (!original || status !== 401 || original._retry || ['/auth/login', '/two-factor/verify-login'].includes(original.url)) {
      return Promise.reject(error);
    }

    original._retry = true;

    if (isRefreshing) {
      const token = await new Promise<string | null>((resolve) => refreshWaiters.push(resolve));
      if (!token) return Promise.reject(error);
      original.headers = original.headers || {};
      original.headers.Authorization = `Bearer ${token}`;
      return http(original);
    }

    isRefreshing = true;
    try {
      const refreshToken = await tokenStorage.getRefreshToken();
      if (!refreshToken) {
        notifyRefreshWaiters(null);
        return Promise.reject(error);
      }

      const refreshRes = await axios.post(
        `${API_BASE_URL}/auth/refresh-token`,
        { refreshToken },
        { headers: { 'Content-Type': 'application/json', 'x-client': 'mobile' }, timeout: 15000 }
      );

      const newAccessToken: string | undefined = refreshRes.data?.accessToken;
      const newRefreshToken: string | undefined = refreshRes.data?.refreshToken;

      if (!newAccessToken) {
        notifyRefreshWaiters(null);
        return Promise.reject(error);
      }

      if (await tokenStorage.getRefreshToken() !== refreshToken) {
        notifyRefreshWaiters(null);
        return Promise.reject(error);
      }
      await tokenStorage.setAccessToken(newAccessToken);
      if (newRefreshToken) {
        await tokenStorage.setTokens({ accessToken: newAccessToken, refreshToken: newRefreshToken });
      }

      notifyRefreshWaiters(newAccessToken);
      original.headers = original.headers || {};
      original.headers.Authorization = `Bearer ${newAccessToken}`;
      return http(original);
    } catch (e) {
      notifyRefreshWaiters(null);
      return Promise.reject(e);
    } finally {
      isRefreshing = false;
    }
  }
);

