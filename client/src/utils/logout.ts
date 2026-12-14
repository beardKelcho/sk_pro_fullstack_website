import { authApi } from '@/services/api/auth';
import { clearStoredAuth } from '@/utils/authStorage';
import { queryClient } from '@/lib/react-query';

export async function logout() {
  // Do not pretend to log out when the server cannot invalidate its HttpOnly cookies.
  await authApi.logout();
  clearStoredAuth();
  queryClient.clear();
  window.location.replace('/admin/login');
}
