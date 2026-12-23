import { hasPermission, Permission as P, Role } from './permissionCore';

const rules: Record<string, P> = {
  analytics: P.ANALYTICS_VIEW, 'audit-logs': P.VIEW_AUDIT_LOGS, webhooks: P.WEBHOOK_MANAGE,
  'email-templates': P.EMAIL_TEMPLATE_MANAGE, permissions: P.USER_MANAGE_ROLES,
  'report-schedules': P.EXPORT_DATA, export: P.EXPORT_DATA, reports: P.EXPORT_DATA,
  'users/add': P.USER_CREATE, 'users/edit': P.USER_UPDATE, users: P.USER_VIEW,
  'projects/add': P.PROJECT_CREATE, 'projects/edit': P.PROJECT_UPDATE,
  'clients/add': P.CLIENT_CREATE, 'clients/edit': P.CLIENT_UPDATE,
  'customers/add': P.CLIENT_CREATE, 'customers/edit': P.CLIENT_UPDATE,
  'tasks/add': P.TASK_CREATE, 'tasks/edit': P.TASK_UPDATE,
  'maintenance/add': P.MAINTENANCE_CREATE, 'maintenance/edit': P.MAINTENANCE_UPDATE,
};

export function canOpenAdminPath(path: string, role: string, grants: string[] = []) {
  const key = path.split(/[?#]/)[0].replace(/^\/admin\//, '').replace(/\/$/, '');
  const section = key.split('/')[0];
  const manager = role === Role.ADMIN || role === Role.FIRMA_SAHIBI;
  const can = (permission: P) => hasPermission(role, permission, grants);
  if (['site-management', 'monitoring'].includes(section)) return manager;
  if (key === 'cases/add') return manager || role === Role.PROJE_YONETICISI;
  if (key === 'import') return can(P.PROJECT_CREATE) || can(P.EQUIPMENT_CREATE);
  if (key === 'files') return can(P.FILE_VIEW) || can(P.FILE_UPLOAD);
  const required = rules[key] || rules[section];
  return !required || can(required);
}
