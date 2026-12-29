import { Router } from 'express';
import { handleListFeedback, handleSubmitFeedback } from '../controllers/billing.controller.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { orderRateLimiter } from '../middleware/rateLimit.js';
import { submitFeedbackSchema } from '../utils/billingValidation.js';
import { validateBody } from '../utils/validation.js';

const router = Router();

// Guest feedback (after PAID bill, once per session)
router.post(
  '/guest',
  orderRateLimiter,
  validateBody(submitFeedbackSchema),
  handleSubmitFeedback
);

// Staff feedback overview (OWNER & RECEPTIONIST)
router.get(
  '/',
  authenticate,
  requireRole('OWNER', 'RECEPTIONIST'),
  handleListFeedback
);

export default router;

