/**
 * Import Routes
 * Handles data import functionality
 */
import express from 'express';
import { importData, downloadTemplate } from '../controllers/import.controller';
import { authenticate as protect } from '../middleware/auth.middleware';
import multer from 'multer';
import { requireDataPermission } from '../middleware/dataPermission.middleware';
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 }, fileFilter: (_req, file, cb) => {
  if (/\.(xlsx|csv|json)$/i.test(file.originalname)) cb(null, true);
  else cb(new Error('Desteklenen dosyalar: XLSX, CSV, JSON'));
} });

const router = express.Router();

router.use(protect);


// Generic import route
// POST /api/import
router.post('/', upload.single('file'), requireDataPermission('create'), importData);

// GET /api/import/template?type=inventory
router.get('/template', requireDataPermission('create'), downloadTemplate);

export default router;
