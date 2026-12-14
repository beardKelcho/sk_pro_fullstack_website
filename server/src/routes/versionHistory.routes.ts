import express from 'express';
import { authenticate, requirePermission } from '../middleware/auth.middleware';
import { Permission } from '../config/permissions';
import {
  getResourceVersionHistory,
  getVersionById,
  rollbackVersion,
} from '../controllers/versionHistory.controller';

const router = express.Router();

// Tüm route'lar authentication gerektirir
router.use(authenticate);

const resourcePermission = (action: 'view' | 'update'): express.RequestHandler => (req, res, next) => {
  if (!['Equipment', 'Project', 'Task', 'Client', 'Maintenance'].includes(req.params.resource)) {
    res.status(400).json({ success: false, message: 'Geçersiz kayıt türü' }); return;
  }
  requirePermission(`${req.params.resource.toLowerCase()}:${action}` as Permission)(req, res, next);
};

// Register the specific route before the two-parameter resource route.
router.get('/version/:id', getVersionById);
router.get('/:resource/:resourceId', resourcePermission('view'), getResourceVersionHistory);
router.post('/:resource/:resourceId/rollback/:version', resourcePermission('update'), rollbackVersion);
export default router;
