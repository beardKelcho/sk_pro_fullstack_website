import type { MobileUser } from '../api/auth';

export function canEdit(user: MobileUser | null, permission: 'task:update' | 'equipment:update') {
  if (!user) return false;
  if (user.permissions?.includes(permission) || ['ADMIN', 'FIRMA_SAHIBI'].includes(user.role)) return true;
  return user.role === (permission === 'task:update' ? 'PROJE_YONETICISI' : 'DEPO_SORUMLUSU');
}
