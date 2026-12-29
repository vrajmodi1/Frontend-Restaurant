import { Router } from 'express';
import {
  handleApproveOrder,
  handleCancelGuestOrder,
  handleGetGuestOrder,
  handleGuestMenuBootstrap,
  handleGuestMenuItems,
  handleListGuestOrders,
  handleListKitchenOrders,
  handleListPendingOrders,
  handleMarkReady,
  handleMarkServed,
  handlePlaceGuestOrder,
  handleRejectOrder,
  handleStaffCancelOrder,
  handleStartPreparing,
  handleWaiterDashboard,
} from '../controllers/order.controller.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { orderRateLimiter } from '../middleware/rateLimit.js';
import { staffCancelOrderSchema } from '../utils/attendanceValidation.js';
import { menuListQuerySchema, validateQuery } from '../utils/menuValidation.js';
import {
  cancelGuestOrderSchema,
  placeOrderSchema,
  rejectOrderSchema,
} from '../utils/orderValidation.js';
import { validateBody } from '../utils/validation.js';

const router = Router();

// Guest menu (active session required via X-Session-Token)
router.get('/guest/menu', orderRateLimiter, handleGuestMenuBootstrap);
router.get(
  '/guest/menu/items',
  orderRateLimiter,
  validateQuery(menuListQuerySchema),
  handleGuestMenuItems
);

// Guest ordering & tracking (scoped strictly to caller's own active session)
router.post(
  '/guest',
  orderRateLimiter,
  validateBody(placeOrderSchema),
  handlePlaceGuestOrder
);
router.get('/guest', orderRateLimiter, handleListGuestOrders);
router.get('/guest/:id', orderRateLimiter, handleGetGuestOrder);
router.post(
  '/guest/:id/cancel',
  orderRateLimiter,
  validateBody(cancelGuestOrderSchema),
  handleCancelGuestOrder
);

// Staff approval queue & approve/reject actions (OWNER, RECEPTIONIST, or assigned WAITER)
router.get(
  '/pending',
  authenticate,
  requireRole('OWNER', 'RECEPTIONIST', 'WAITER'),
  handleListPendingOrders
);
router.post(
  '/:id/approve',
  authenticate,
  requireRole('OWNER', 'RECEPTIONIST', 'WAITER'),
  handleApproveOrder
);
router.post(
  '/:id/reject',
  authenticate,
  requireRole('OWNER', 'RECEPTIONIST', 'WAITER'),
  validateBody(rejectOrderSchema),
  handleRejectOrder
);
router.post(
  '/:id/cancel',
  authenticate,
  requireRole('OWNER', 'RECEPTIONIST'),
  validateBody(staffCancelOrderSchema),
  handleStaffCancelOrder
);

// Kitchen KDS routes (CHEF only for transitions; CHEF can view)
router.get(
  '/kitchen',
  authenticate,
  requireRole('CHEF'),
  handleListKitchenOrders
);
router.post(
  '/:id/start-preparing',
  authenticate,
  requireRole('CHEF'),
  handleStartPreparing
);
router.post(
  '/:id/mark-ready',
  authenticate,
  requireRole('CHEF'),
  handleMarkReady
);

// Waiter dashboard & serve action (WAITER only, server-enforced ownership)
router.get(
  '/waiter',
  authenticate,
  requireRole('WAITER'),
  handleWaiterDashboard
);
router.post(
  '/:id/mark-served',
  authenticate,
  requireRole('WAITER'),
  handleMarkServed
);

export default router;

