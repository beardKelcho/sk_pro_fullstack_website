import express from 'express';
import { dashboardController } from '../controllers';
import { authenticate } from '../middleware/auth.middleware';

const router = express.Router();

// Stock and project totals must reflect the latest committed transfer on refresh.
router.get('/stats', authenticate, dashboardController.getDashboardStats);
router.get('/charts', authenticate, dashboardController.getDashboardCharts);

export default router;
