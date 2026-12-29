import { Router } from 'express';
import {
  handleCreateTable,
  handleDownloadAllQr,
  handleDownloadTableQr,
  handleGetTable,
  handleGetTableQr,
  handleListEligibleWaiters,
  handleListTables,
  handleRegenerateTableQr,
  handleSetTableStatus,
  handleUpdateTable,
} from '../controllers/table.controller.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { validateQuery } from '../utils/menuValidation.js';
import {
  createTableSchema,
  tableListQuerySchema,
  tableStatusSchema,
  updateTableSchema,
} from '../utils/tableValidation.js';
import { validateBody } from '../utils/validation.js';

const router = Router();

// Static routes before /:id
router.get(
  '/waiters/eligible',
  authenticate,
  requireRole('OWNER', 'RECEPTIONIST'),
  handleListEligibleWaiters
);
router.get(
  '/qr/download-all',
  authenticate,
  requireRole('OWNER', 'RECEPTIONIST'),
  handleDownloadAllQr
);

// Table listing (WAITER sees only their own assigned tables)
router.get(
  '/',
  authenticate,
  requireRole('OWNER', 'RECEPTIONIST', 'WAITER'),
  validateQuery(tableListQuerySchema),
  handleListTables
);

router.get(
  '/:id',
  authenticate,
  requireRole('OWNER', 'RECEPTIONIST', 'WAITER'),
  handleGetTable
);

// Table management — OWNER & RECEPTIONIST only (CHEF and WAITER blocked)
router.post(
  '/',
  authenticate,
  requireRole('OWNER', 'RECEPTIONIST'),
  validateBody(createTableSchema),
  handleCreateTable
);
router.patch(
  '/:id',
  authenticate,
  requireRole('OWNER', 'RECEPTIONIST'),
  validateBody(updateTableSchema),
  handleUpdateTable
);
router.patch(
  '/:id/status',
  authenticate,
  requireRole('OWNER', 'RECEPTIONIST'),
  validateBody(tableStatusSchema),
  handleSetTableStatus
);

// QR code management — OWNER & RECEPTIONIST only
router.get(
  '/:id/qr',
  authenticate,
  requireRole('OWNER', 'RECEPTIONIST'),
  handleGetTableQr
);
router.get(
  '/:id/qr/download',
  authenticate,
  requireRole('OWNER', 'RECEPTIONIST'),
  handleDownloadTableQr
);
router.post(
  '/:id/qr/regenerate',
  authenticate,
  requireRole('OWNER', 'RECEPTIONIST'),
  handleRegenerateTableQr
);

export default router;

