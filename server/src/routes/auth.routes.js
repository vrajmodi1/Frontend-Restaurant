import { Router } from 'express';
import {
  confirm2FADisable,
  confirm2FAEnable,
  getCsrf,
  getMe,
  init2FASetup,
  login,
  logout,
  refresh,
  verify2FALogin,
} from '../controllers/auth.controller.js';
import { authenticate, requireOwnerOrSelf, requireRole } from '../middleware/auth.js';
import { requireCsrf } from '../middleware/csrf.js';
import {
  loginRateLimiter,
  refreshRateLimiter,
  twoFactorRateLimiter,
} from '../middleware/rateLimit.js';
import {
  disableTwoFactorSchema,
  enableTwoFactorSchema,
  loginSchema,
  validateBody,
  verifyTwoFactorLoginSchema,
} from '../utils/validation.js';

const router = Router();

// Public CSRF bootstrap
router.get('/csrf', getCsrf);

// Staff login & 2FA login verification
router.post('/login', loginRateLimiter, validateBody(loginSchema), login);
router.post(
  '/2fa/verify-login',
  twoFactorRateLimiter,
  validateBody(verifyTwoFactorLoginSchema),
  verify2FALogin
);

// Cookie-authenticated state-changing endpoints (CSRF protected)
router.post('/refresh', refreshRateLimiter, requireCsrf, refresh);
router.post('/logout', requireCsrf, logout);

// Authenticated profile
router.get('/me', authenticate, getMe);

// TOTP 2FA management (OWNER & RECEPTIONIST only)
router.post('/2fa/setup', authenticate, requireRole('OWNER', 'RECEPTIONIST'), init2FASetup);
router.post(
  '/2fa/enable',
  authenticate,
  requireRole('OWNER', 'RECEPTIONIST'),
  twoFactorRateLimiter,
  validateBody(enableTwoFactorSchema),
  confirm2FAEnable
);
router.post(
  '/2fa/disable',
  authenticate,
  requireRole('OWNER', 'RECEPTIONIST'),
  twoFactorRateLimiter,
  validateBody(disableTwoFactorSchema),
  confirm2FADisable
);

// Minimal Phase 2 RBAC verification endpoints (no Phase 3–9 dashboards built yet)
router.get('/rbac/owner', authenticate, requireRole('OWNER'), (req, res) => {
  res.json({ success: true, scope: 'owner', role: req.user.role });
});

router.get(
  '/rbac/operations',
  authenticate,
  requireRole('OWNER', 'RECEPTIONIST'),
  (req, res) => {
    res.json({ success: true, scope: 'operations', role: req.user.role });
  }
);

router.get('/rbac/kitchen', authenticate, requireRole('OWNER', 'CHEF'), (req, res) => {
  res.json({ success: true, scope: 'kitchen', role: req.user.role });
});

router.get('/rbac/waiter', authenticate, requireRole('OWNER', 'WAITER'), (req, res) => {
  res.json({ success: true, scope: 'waiter', role: req.user.role });
});

router.get(
  '/rbac/waiter/:waiterId',
  authenticate,
  requireRole('OWNER', 'WAITER'),
  requireOwnerOrSelf('waiterId'),
  (req, res) => {
    res.json({
      success: true,
      scope: 'waiter-owned',
      waiterId: Number(req.params.waiterId),
      role: req.user.role,
    });
  }
);

export default router;

