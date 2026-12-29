import { Router } from 'express';
import { handleReceptionistDashboard } from '../controllers/attendance.controller.js';
import { authenticate, requireRole } from '../middleware/auth.js';

const router = Router();

router.get(
  '/dashboard',
  authenticate,
  requireRole('OWNER', 'RECEPTIONIST'),
  handleReceptionistDashboard
);

export default router;

