import { Router } from 'express';
import attendanceRoutes from './attendance.routes.js';
import authRoutes from './auth.routes.js';
import billingRoutes from './billing.routes.js';
import feedbackRoutes from './feedback.routes.js';
import healthRoutes from './health.routes.js';
import menuRoutes from './menu.routes.js';
import orderRoutes from './order.routes.js';
import ownerRoutes from './owner.routes.js';
import receptionistRoutes from './receptionist.routes.js';
import sessionRoutes from './session.routes.js';
import tableRoutes from './table.routes.js';

const router = Router();

router.use('/health', healthRoutes);
router.use('/auth', authRoutes);
router.use('/menu', menuRoutes);
router.use('/tables', tableRoutes);
router.use('/sessions', sessionRoutes);
router.use('/orders', orderRoutes);
router.use('/bills', billingRoutes);
router.use('/feedback', feedbackRoutes);
router.use('/attendance', attendanceRoutes);
router.use('/receptionist', receptionistRoutes);
router.use('/owner', ownerRoutes);

// All planned specification routes (Phases 1–9) are now implemented.

export default router;
