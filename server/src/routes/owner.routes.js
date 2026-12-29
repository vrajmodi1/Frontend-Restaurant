import { Router } from 'express';
import {
  handleGetOwnerSettings,
  handleListAuditLogs,
  handleOwnerDashboard,
  handleOwnerReportPdf,
  handleUpdateOwnerSettings,
} from '../controllers/owner.controller.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { validateQuery } from '../utils/menuValidation.js';
import {
  auditLogQuerySchema,
  ownerPeriodQuerySchema,
  ownerReportQuerySchema,
  updateSettingsSchema,
} from '../utils/ownerValidation.js';
import { validateBody } from '../utils/validation.js';

const router = Router();

// Strictly OWNER only across every endpoint (read-only audit logs, no delete/edit routes)
router.use(authenticate, requireRole('OWNER'));

router.get('/dashboard', validateQuery(ownerPeriodQuerySchema), handleOwnerDashboard);
router.get('/analytics', validateQuery(ownerPeriodQuerySchema), handleOwnerDashboard);
router.get('/reports/:type', validateQuery(ownerReportQuerySchema), handleOwnerReportPdf);

router.get('/settings', handleGetOwnerSettings);
router.patch('/settings', validateBody(updateSettingsSchema), handleUpdateOwnerSettings);

router.get('/audit-logs', validateQuery(auditLogQuerySchema), handleListAuditLogs);

export default router;

