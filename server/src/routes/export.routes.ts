/**
 * Export Routes
 * Handles data export functionality
 */
import express from 'express';
import { exportData } from '../controllers/export.controller';
import { authenticate as protect, requirePermission } from '../middleware/auth.middleware';

import { Permission } from '../config/permissions';
import { requireDataPermission } from '../middleware/dataPermission.middleware';

const router = express.Router();

router.use(protect);
router.use(requirePermission(Permission.EXPORT_DATA));
router.use(requireDataPermission('view'));

// Generic export route
// GET /api/export?type=inventory&format=csv
router.get('/', exportData);

export default router;
