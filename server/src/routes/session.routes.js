import { Router } from 'express';
import {
  handleAssignWaiter,
  handleCallWaiter,
  handleCloseSession,
  handleGetCurrentSession,
  handleOpenSession,
  handleRequestBill,
  handleTransferSession,
  handleValidateQr,
} from '../controllers/session.controller.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { publicQrRateLimiter, sessionOpenRateLimiter } from '../middleware/rateLimit.js';
import { transferSessionSchema } from '../utils/attendanceValidation.js';
import { waiterCallSchema } from '../utils/orderValidation.js';
import {
  assignWaiterSchema,
  closeSessionSchema,
  openSessionSchema,
} from '../utils/tableValidation.js';
import { validateBody } from '../utils/validation.js';

const router = Router();

// Public guest QR entry & session endpoints (rate-limited, minimum PII)
router.get('/qr/:qrToken', publicQrRateLimiter, handleValidateQr);
router.post('/open', sessionOpenRateLimiter, validateBody(openSessionSchema), handleOpenSession);
router.get('/current', publicQrRateLimiter, handleGetCurrentSession);
router.post(
  '/current/call-waiter',
  sessionOpenRateLimiter,
  validateBody(waiterCallSchema),
  handleCallWaiter
);
router.post('/current/request-bill', sessionOpenRateLimiter, handleRequestBill);

// Staff session operations
router.post(
  '/:id/assign-waiter',
  authenticate,
  requireRole('OWNER', 'RECEPTIONIST'),
  validateBody(assignWaiterSchema),
  handleAssignWaiter
);
router.post(
  '/:id/transfer',
  authenticate,
  requireRole('OWNER', 'RECEPTIONIST'),
  validateBody(transferSessionSchema),
  handleTransferSession
);
router.post(
  '/:id/close',
  authenticate,
  requireRole('OWNER', 'RECEPTIONIST', 'WAITER'),
  validateBody(closeSessionSchema),
  handleCloseSession
);

export default router;

