import type { TabParamList } from './TabNavigator';

export function notificationTarget(data: Record<string, unknown>): keyof TabParamList {
  const type = typeof data.type === 'string' ? data.type : '';
  const path = typeof data.url === 'string' ? data.url.split(/[?#]/)[0] : '';
  if (data.taskId || type.startsWith('TASK_') || path === '/admin/tasks') return 'Tasks';
  if (data.equipmentId || /^(EQUIPMENT|MAINTENANCE)_/.test(type) || path === '/admin/equipment') return 'Equipment';
  if (data.projectId || /^(PROJECT|CALENDAR)_/.test(type) || path === '/admin/calendar') return 'Calendar';
  return 'Dashboard';
}
