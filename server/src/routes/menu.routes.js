import { Router } from 'express';
import {
  publicCategories,
  publicFeatured,
  publicItems,
  publicRestaurant,
  staffCreateCategory,
  staffCreateItem,
  staffGetCategory,
  staffGetItem,
  staffListCategories,
  staffListItems,
  staffSetCategoryStatus,
  staffSetItemAvailability,
  staffSetItemStatus,
  staffUpdateCategory,
  staffUpdateItem,
} from '../controllers/menu.controller.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import {
  availabilitySchema,
  createCategorySchema,
  createMenuItemSchema,
  menuListQuerySchema,
  statusSchema,
  updateCategorySchema,
  updateMenuItemSchema,
  validateQuery,
} from '../utils/menuValidation.js';
import { validateBody } from '../utils/validation.js';

const router = Router();

// ============================================================================
// PUBLIC ENDPOINTS (no staff login required; active records only)
// ============================================================================
router.get('/public/restaurant', publicRestaurant);
router.get('/public/categories', publicCategories);
router.get('/public/featured', publicFeatured);
router.get('/public/items', validateQuery(menuListQuerySchema), publicItems);

// ============================================================================
// STAFF ENDPOINTS — CATEGORIES
// ============================================================================
router.get(
  '/categories',
  authenticate,
  requireRole('OWNER', 'RECEPTIONIST', 'CHEF', 'WAITER'),
  staffListCategories
);
router.get(
  '/categories/:id',
  authenticate,
  requireRole('OWNER', 'RECEPTIONIST', 'CHEF', 'WAITER'),
  staffGetCategory
);
router.post(
  '/categories',
  authenticate,
  requireRole('OWNER', 'RECEPTIONIST'),
  validateBody(createCategorySchema),
  staffCreateCategory
);
router.patch(
  '/categories/:id',
  authenticate,
  requireRole('OWNER', 'RECEPTIONIST'),
  validateBody(updateCategorySchema),
  staffUpdateCategory
);
router.patch(
  '/categories/:id/status',
  authenticate,
  requireRole('OWNER', 'RECEPTIONIST'),
  validateBody(statusSchema),
  staffSetCategoryStatus
);

// ============================================================================
// STAFF ENDPOINTS — MENU ITEMS (never physically deleted)
// ============================================================================
router.get(
  '/items',
  authenticate,
  requireRole('OWNER', 'RECEPTIONIST', 'CHEF', 'WAITER'),
  validateQuery(menuListQuerySchema),
  staffListItems
);
router.get(
  '/items/:id',
  authenticate,
  requireRole('OWNER', 'RECEPTIONIST', 'CHEF', 'WAITER'),
  staffGetItem
);
router.post(
  '/items',
  authenticate,
  requireRole('OWNER', 'RECEPTIONIST'),
  validateBody(createMenuItemSchema),
  staffCreateItem
);
router.patch(
  '/items/:id',
  authenticate,
  requireRole('OWNER', 'RECEPTIONIST'),
  validateBody(updateMenuItemSchema),
  staffUpdateItem
);
router.patch(
  '/items/:id/availability',
  authenticate,
  requireRole('OWNER', 'RECEPTIONIST', 'CHEF'),
  validateBody(availabilitySchema),
  staffSetItemAvailability
);
router.patch(
  '/items/:id/status',
  authenticate,
  requireRole('OWNER', 'RECEPTIONIST'),
  validateBody(statusSchema),
  staffSetItemStatus
);

export default router;

