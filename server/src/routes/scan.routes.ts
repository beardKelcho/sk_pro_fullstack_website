import express from 'express';
import scanController from '../controllers/scan.controller';
import { Permission } from '../config/permissions';
import { authenticate, requirePermission } from '../middleware/auth.middleware';

const router = express.Router();

router.use(authenticate); // All scan routes require authentication

router.get('/:code', requirePermission(Permission.QR_SCAN), scanController.scanItem);

export default router;
