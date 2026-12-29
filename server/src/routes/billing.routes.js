import { Router } from 'express';
import {
  handleDownloadBillPdf,
  handleGenerateBill,
  handleGetBill,
  handleGuestBill,
  handleGuestDownloadReceipt,
  handleGuestServiceChargeConsent,
  handleListBills,
  handleRecordPayment,
} from '../controllers/billing.controller.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { orderRateLimiter } from '../middleware/rateLimit.js';
import {
  generateBillSchema,
  recordCashPaymentSchema,
  serviceChargeConsentSchema,
} from '../utils/billingValidation.js';
import { validateBody } from '../utils/validation.js';

const router = Router();

// Guest bill view, service charge consent, and post-payment receipt PDF
router.get('/guest', orderRateLimiter, handleGuestBill);
router.post(
  '/guest/service-charge',
  orderRateLimiter,
  validateBody(serviceChargeConsentSchema),
  handleGuestServiceChargeConsent
);
router.get('/guest/receipt', orderRateLimiter, handleGuestDownloadReceipt);

// Staff billing (never deletes bills)
router.get(
  '/',
  authenticate,
  requireRole('OWNER', 'RECEPTIONIST', 'WAITER'),
  handleListBills
);
router.get(
  '/:id',
  authenticate,
  requireRole('OWNER', 'RECEPTIONIST', 'WAITER'),
  handleGetBill
);
router.get(
  '/:id/receipt',
  authenticate,
  requireRole('OWNER', 'RECEPTIONIST', 'WAITER'),
  handleDownloadBillPdf
);
router.post(
  '/session/:sessionId/generate',
  authenticate,
  requireRole('OWNER', 'RECEPTIONIST', 'WAITER'),
  validateBody(generateBillSchema),
  handleGenerateBill
);
router.post(
  '/:billId/pay',
  authenticate,
  requireRole('OWNER', 'RECEPTIONIST', 'WAITER'),
  validateBody(recordCashPaymentSchema),
  handleRecordPayment
);

export default router;

