import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { tokenStorage } from './tokenStorage';
import { isAxiosError } from 'axios';
import { navigationRef } from '../navigation/navigationRef';
import { notificationTarget } from '../navigation/notificationTarget';
import { authApi, type MobileUser } from '../api/auth';
import { getExpoPushToken, registerPushToken, unregisterPushToken, setupNotificationListeners } from '../services/notificationService';
import { addNetworkListener, syncQueue, setOfflineOwner } from '../services/offlineService';

type AuthState = {
  isBootstrapping: boolean;
  isAuthenticated: boolean;
  user: MobileUser | null;
};

type AuthContextValue = AuthState & {
  signIn: (payload: { email: string; password: string }) => Promise<{ requires2FA: boolean; challengeToken?: string }>;
  verify2FA: (payload: { challengeToken: string; token?: string; backupCode?: string }) => Promise<void>;
  signOut: () => Promise<void>;
  refreshUser: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<AuthState>({
    isBootstrapping: true,
    isAuthenticated: false,
    user: null
  });

  const registration = useRef<Promise<boolean> | null>(null);
  const signingOut = useRef(false);

  const bootstrap = async () => {
    try {
      const access = await tokenStorage.getAccessToken();
      const refresh = await tokenStorage.getRefreshToken();
      if (access && refresh) {
        setState((s) => ({ ...s, isAuthenticated: true }));
        await refreshUser();
      } else {
        setState((s) => ({ ...s, isAuthenticated: false, user: null }));
      }
    } finally {
      setState((s) => ({ ...s, isBootstrapping: false }));
    }
  };

  const refreshUser = async () => {
    try {
      const res = await authApi.profile();
      const user = res.user;
      if (res.success && user && !signingOut.current) {
        setOfflineOwner(user._id || user.id || null);
        setState((s) => ({ ...s, user }));
        await syncQueue();
      }
    } catch (error) {
      if (isAxiosError(error) && error.response?.status === 401) {
        setOfflineOwner(null);
        await tokenStorage.clear();
        setState({ isBootstrapping: false, isAuthenticated: false, user: null });
      }
    }
  };

  useEffect(() => {
    bootstrap();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Push notification setup
  useEffect(() => {
    if (!state.isAuthenticated || !state.user) return;
    let disposed = false;
    void getExpoPushToken().then(token => {
      if (token && !disposed && !signingOut.current) registration.current = registerPushToken(token);
    });
    const unsubscribe = setupNotificationListeners(undefined, response => {
      if (navigationRef.isReady() && !signingOut.current) {
        const data = response.notification.request.content.data;
        navigationRef.navigate('Main', { screen: notificationTarget(data || {}) });
      }
    });
    return () => {
      disposed = true;
      unsubscribe();
    };
  }, [state.isAuthenticated, state.user]);

  // Offline mode setup
  useEffect(() => {
    const unsubscribe = addNetworkListener(async (isConnected) => {
      if (isConnected && state.isAuthenticated) {
        // Online olduğunda queue'yu sync et
        try {
          if (state.user) await syncQueue();
          else await refreshUser();
        } catch (error) {
          console.error('Queue sync hatası:', error);
        }
      }
    });

    return () => {
      unsubscribe();
    };
  }, [state.isAuthenticated, state.user]);

  const signIn: AuthContextValue['signIn'] = async ({ email, password }) => {
    const res = await authApi.login({ email, password });

    if (!res || !res.success) throw new Error(res?.message || 'Giriş başarısız');
    if ('requires2FA' in res) {
      return { requires2FA: true, challengeToken: res.challengeToken };
    }
    if (!res.accessToken || !res.refreshToken) throw new Error('Oturum bilgileri eksik');
    await tokenStorage.setTokens({ accessToken: res.accessToken, refreshToken: res.refreshToken });
    setState((s) => ({ ...s, isAuthenticated: true }));
    await refreshUser();
    return { requires2FA: false };
  };

  const verify2FA: AuthContextValue['verify2FA'] = async ({ challengeToken, token, backupCode }) => {
    const res = await authApi.verify2FALogin({ challengeToken, token, backupCode });
    if (!res.success || !res.accessToken || !res.refreshToken) {
      throw new Error(res.message || '2FA doğrulama başarısız');
    }
    await tokenStorage.setTokens({ accessToken: res.accessToken, refreshToken: res.refreshToken });
    setState((s) => ({ ...s, isAuthenticated: true }));
    await refreshUser();
  };

  const signOut: AuthContextValue['signOut'] = async () => {
    if (signingOut.current) return;
    signingOut.current = true;
    setOfflineOwner(null);
    try {
      await registration.current;
      registration.current = null;
      await unregisterPushToken().catch(() => undefined);
      const refreshToken = await tokenStorage.getRefreshToken();
      await authApi.logout({ refreshToken: refreshToken || undefined });
    } catch {
      // Local sign-out still works when the server cannot be reached.
    } finally {
      try {
        await tokenStorage.clear();
      } finally {
        signingOut.current = false;
        setState({ isBootstrapping: false, isAuthenticated: false, user: null });
      }
    }
  };

  const value: AuthContextValue = { ...state, signIn, verify2FA, signOut, refreshUser };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
};

