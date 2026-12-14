import { http } from './http';

export type MobileUser = { id?: string; _id?: string; name: string; email: string; role: string; permissions?: string[] };

export type LoginResponse =
  | { success: true; requires2FA: true; message?: string; challengeToken: string }
  | { success: true; accessToken: string; refreshToken?: string; user?: MobileUser }
  | { success: false; message?: string };

export const authApi = {
  login: async (payload: { email: string; password: string }): Promise<LoginResponse> => {
    const res = await http.post('/auth/login', payload);
    return res.data;
  },
  verify2FALogin: async (payload: { challengeToken: string; token?: string; backupCode?: string }) => {
    const res = await http.post('/two-factor/verify-login', payload);
    return res.data as { success: boolean; accessToken?: string; refreshToken?: string; user?: MobileUser; message?: string };
  },
  logout: async (payload?: { refreshToken?: string }) => {
    const res = await http.post('/auth/logout', payload || {});
    return res.data as { success: boolean; message?: string };
  },
  profile: async () => {
    const res = await http.get('/auth/profile');
    return res.data as { success: boolean; user?: MobileUser; message?: string };
  }
};

