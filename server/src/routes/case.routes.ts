import { Router } from 'express';
import {
    saveCase,
    deletePendingCase,
    getCases,
    getCaseById,
    processCaseQR,
    receiveCase,
} from '../controllers/case.controller';
import { authenticate, authorize, requirePermission } from '../middleware/auth.middleware';
import { Permission } from '../config/permissions';

const router = Router();

// Bütün route'lar login olmayı gerektirir
router.use(authenticate);
const manageCases = authorize('ADMIN', 'FIRMA_SAHIBI', 'PROJE_YONETICISI');

// Kasa çıkışı stok değiştirir. Salt okunur tarama yetkisi yeterli değildir.
router.post('/receive', requirePermission(Permission.QR_SCAN), requirePermission(Permission.EQUIPMENT_UPDATE), receiveCase);
router.post('/process-qr', requirePermission(Permission.QR_SCAN), requirePermission(Permission.EQUIPMENT_UPDATE), processCaseQR);

router
    .route('/')
    .post(manageCases, saveCase)
    .get(requirePermission(Permission.QR_VIEW), getCases);

router
    .route('/:id')
    .put(manageCases, saveCase)
    .delete(manageCases, deletePendingCase)
    .get(requirePermission(Permission.QR_VIEW), getCaseById);

export default router;
