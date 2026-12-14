import { Request, Response, NextFunction } from 'express';
import { Permission } from '../config/permissions';
import { requirePermission } from './auth.middleware';

export const requireDataPermission = (action: 'view' | 'create') => (req: Request, res: Response, next: NextFunction) => {
  const type = String(req.body?.type || req.query.type || '');
  const entities: Record<string, string> = { inventory: 'equipment', equipment: 'equipment', projects: 'project', clients: 'client', tasks: 'task', maintenance: 'maintenance', users: 'user' };
  const entity = entities[type];
  if (!entity) return res.status(400).json({ success: false, message: 'Geçersiz veri tipi' });
  return requirePermission(`${entity}:${action}` as Permission)(req, res, next);
};
