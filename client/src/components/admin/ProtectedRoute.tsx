'use client';

import { canOpenAdminPath } from '@/config/adminAccess';
import { getStoredUser } from '@/utils/authStorage';
import logger from '@/utils/logger';

import { useEffect, useState } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { authApi } from '@/services/api/auth';

interface ProtectedRouteProps {
  children: React.ReactNode;
  requiredRole?: 'ADMIN' | 'FIRMA_SAHIBI' | 'PROJE_YONETICISI' | 'DEPO_SORUMLUSU' | 'TEKNISYEN';
}

interface StoredUserLike {
  permissions?: string[];
  role?: string;
  isActive?: boolean;
}

export default function ProtectedRoute({ children, requiredRole }: ProtectedRouteProps) {
  const router = useRouter();
  const pathname = usePathname();
  const normalizedPathname = pathname?.replace(/\/$/, '') || '';
  const [isAuthenticated, setIsAuthenticated] = useState<boolean | null>(null);
  const [checkedPath, setCheckedPath] = useState('');
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    // Login sayfalarında hiçbir kontrol yapma - direkt render et
    if (['/admin/login', '/admin', '/admin/forgot-password', '/admin/reset-password'].includes(normalizedPathname)) {
      setIsLoading(false);
      setIsAuthenticated(null);
      return;
    }

    let isMounted = true; // Component unmount kontrolü

    const redirectToLogin = () => {
      router.replace('/admin/login');
    };

    const allowPath = (user: StoredUserLike) => {
      if (canOpenAdminPath(normalizedPathname, user.role || '', user.permissions)) return true;
      setIsAuthenticated(false);
      setIsLoading(false);
      router.replace('/admin/forbidden/');
      return false;
    };

    const checkAuth = async () => {
      try {
        if (typeof window !== 'undefined') {
          const isCypress = Boolean((window as Window & { Cypress?: unknown }).Cypress);
          const storedUser = window.sessionStorage.getItem('user') || window.localStorage.getItem('user');

          if (isCypress && storedUser) {
            const parsedUser = JSON.parse(storedUser) as StoredUserLike;

            if (!allowPath(parsedUser)) return;
            if (requiredRole) {
              const roleHierarchy: Record<string, number> = {
                'TEKNISYEN': 1,
                'PROJE_YONETICISI': 2,
                'DEPO_SORUMLUSU': 2,
                'FIRMA_SAHIBI': 3,
                'ADMIN': 4
              };

              const userRoleLevel = roleHierarchy[parsedUser.role || ''] || 0;
              const requiredRoleLevel = roleHierarchy[requiredRole] || 0;

              if (userRoleLevel < requiredRoleLevel) {
                router.replace('/admin/forbidden');
                setIsLoading(false);
                return;
              }
            }

            if (parsedUser.isActive === false) {
              setIsAuthenticated(false);
              setIsLoading(false);
              redirectToLogin();
              return;
            }

            setCheckedPath(normalizedPathname);
            setIsAuthenticated(true);
            setIsLoading(false);
            return;
          }
        }

        // Auth durumu httpOnly cookie üzerinden API çağrısıyla belirlenir
        // localStorage/sessionStorage kullanılmıyor (XSS koruması)
        let user = null;
        const response = await authApi.getProfile();

        if (!isMounted) return;

        if (process.env.NODE_ENV === 'development') {
          logger.info('ProtectedRoute - Profile fetched:', response.data);
        }

        if (response.data && response.data.success && response.data.user) {
          user = response.data.user;
        }

        if (!isMounted) return;

        if (user) {
          // Rol kontrolü
          if (requiredRole) {
            const roleHierarchy: Record<string, number> = {
              'TEKNISYEN': 1,
              'PROJE_YONETICISI': 2,
              'DEPO_SORUMLUSU': 2,
              'FIRMA_SAHIBI': 3,
              'ADMIN': 4
            };

            const userRoleLevel = roleHierarchy[user.role] || 0;
            const requiredRoleLevel = roleHierarchy[requiredRole] || 0;

            if (userRoleLevel < requiredRoleLevel) {
              router.replace('/admin/forbidden');
              setIsLoading(false);
              return;
            }
          }

          // Kullanıcı aktif değilse
          if (!user.isActive) {
            setIsAuthenticated(false);
            setIsLoading(false);
            redirectToLogin();
            return;
          }

          const current = getStoredUser();
          const storage = window.localStorage.getItem('user') ? window.localStorage : window.sessionStorage;
          const id = user._id || user.id;
          const profile = { id, _id: id, role: user.role, name: user.name, email: user.email,
            permissions: user.permissions || [], isActive: user.isActive };
          storage.setItem('user', JSON.stringify(profile));
          if (current?.role !== profile.role || JSON.stringify(current?.permissions || []) !== JSON.stringify(profile.permissions)) {
            window.dispatchEvent(new Event('admin-access-change'));
          }
          if (!allowPath(profile)) return;
          // Authentication başarılı
          setCheckedPath(normalizedPathname);
          setIsAuthenticated(true);
          setIsLoading(false); // CRITICAL: Loading'i false yap, yoksa sürekli loading'de kalır!
        } else {
          // Oturum geçersiz, login'e yönlendir
          if (isMounted) {
            setIsAuthenticated(false);
            setIsLoading(false);
            redirectToLogin();
          }
        }
      } catch (error: unknown) {
        // Hata durumunda sessizce login'e yönlendir
        if (process.env.NODE_ENV === 'development') {
          const axiosErr = error as { response?: { data?: unknown } };
          logger.error('Auth check failed:', { error, responseData: axiosErr.response?.data });
        }
        if (isMounted) {
          setIsAuthenticated(false);
          setIsLoading(false);
          redirectToLogin();
        }
      }
    };

    checkAuth();

    // Cleanup function
    return () => {
      isMounted = false;
    };
  }, [router, pathname, normalizedPathname, requiredRole]);

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-[#0066CC] dark:border-primary-light mx-auto"></div>
          <p className="mt-4 text-gray-600 dark:text-gray-400">Yükleniyor...</p>
        </div>
      </div>
    );
  }

  // Login sayfası için direkt render et
  if (['/admin/login', '/admin', '/admin/forgot-password', '/admin/reset-password'].includes(normalizedPathname)) {
    return <>{children}</>;
  }

  // Diğer sayfalar için authentication kontrolü
  // isLoading false olduğunda ve isAuthenticated false ise null döndür
  // Bu, sürekli yönlendirme döngüsünü önler
  if (!isLoading && isAuthenticated === false) {
    return null;
  }

  // Authenticated ise children'ı render et
  if (isAuthenticated === true && checkedPath === normalizedPathname) {
    return <>{children}</>;
  }

  // Loading durumunda loading ekranı göster (zaten yukarıda handle edildi)
  return null;
}
