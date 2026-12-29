import {
  createCategory,
  createMenuItem,
  getCategoryById,
  getFeaturedDishes,
  getMenuItemById,
  getPublicRestaurantInfo,
  listCategories,
  listMenuItems,
  setCategoryStatus,
  setMenuItemAvailability,
  setMenuItemStatus,
  updateCategory,
  updateMenuItem,
} from '../services/menu.service.js';
import { getClientIp } from '../utils/audit.js';
import { parsePositiveIntId } from '../utils/menuValidation.js';

// ---------------------------------------------------------------------------
// PUBLIC (Guest — active records only)
// ---------------------------------------------------------------------------

export async function publicRestaurant(_req, res, next) {
  try {
    const restaurant = await getPublicRestaurantInfo();
    res.setHeader('Cache-Control', 'public, max-age=15, stale-while-revalidate=30');
    return res.json({ success: true, restaurant });
  } catch (err) {
    return next(err);
  }
}

export async function publicCategories(_req, res, next) {
  try {
    const categories = await listCategories({ publicOnly: true });
    res.setHeader('Cache-Control', 'public, max-age=15, stale-while-revalidate=30');
    return res.json({ success: true, categories });
  } catch (err) {
    return next(err);
  }
}

export async function publicFeatured(req, res, next) {
  try {
    const limit = req.query.limit ? Number(req.query.limit) : 6;
    const items = await getFeaturedDishes(limit);
    res.setHeader('Cache-Control', 'public, max-age=15, stale-while-revalidate=30');
    return res.json({ success: true, items });
  } catch (err) {
    return next(err);
  }
}

export async function publicItems(req, res, next) {
  try {
    const result = await listMenuItems(req.validatedQuery, { publicOnly: true });
    res.setHeader('Cache-Control', 'public, max-age=10, stale-while-revalidate=20');
    return res.json({ success: true, ...result });
  } catch (err) {
    return next(err);
  }
}

// ---------------------------------------------------------------------------
// STAFF — CATEGORIES
// ---------------------------------------------------------------------------

export async function staffListCategories(req, res, next) {
  try {
    const includeInactive = req.query.includeInactive === 'true';
    const categories = await listCategories({ includeInactive, publicOnly: false });
    return res.json({ success: true, categories });
  } catch (err) {
    return next(err);
  }
}

export async function staffGetCategory(req, res, next) {
  try {
    const id = parsePositiveIntId(req.params.id, 'category ID');
    const category = await getCategoryById(id, { publicOnly: false });
    return res.json({ success: true, category });
  } catch (err) {
    return next(err);
  }
}

export async function staffCreateCategory(req, res, next) {
  try {
    const category = await createCategory(req.validatedBody, {
      userId: req.user.id,
      ipAddress: getClientIp(req),
    });
    return res.status(201).json({ success: true, category });
  } catch (err) {
    return next(err);
  }
}

export async function staffUpdateCategory(req, res, next) {
  try {
    const id = parsePositiveIntId(req.params.id, 'category ID');
    const category = await updateCategory(id, req.validatedBody, {
      userId: req.user.id,
      ipAddress: getClientIp(req),
    });
    return res.json({ success: true, category });
  } catch (err) {
    return next(err);
  }
}

export async function staffSetCategoryStatus(req, res, next) {
  try {
    const id = parsePositiveIntId(req.params.id, 'category ID');
    const category = await setCategoryStatus(id, req.validatedBody.active, {
      userId: req.user.id,
      ipAddress: getClientIp(req),
    });
    return res.json({ success: true, category });
  } catch (err) {
    return next(err);
  }
}

// ---------------------------------------------------------------------------
// STAFF — MENU ITEMS
// ---------------------------------------------------------------------------

export async function staffListItems(req, res, next) {
  try {
    const result = await listMenuItems(req.validatedQuery, { publicOnly: false });
    return res.json({ success: true, ...result });
  } catch (err) {
    return next(err);
  }
}

export async function staffGetItem(req, res, next) {
  try {
    const id = parsePositiveIntId(req.params.id, 'menu item ID');
    const item = await getMenuItemById(id, { publicOnly: false });
    return res.json({ success: true, item });
  } catch (err) {
    return next(err);
  }
}

export async function staffCreateItem(req, res, next) {
  try {
    const item = await createMenuItem(req.validatedBody, {
      userId: req.user.id,
      ipAddress: getClientIp(req),
    });
    return res.status(201).json({ success: true, item });
  } catch (err) {
    return next(err);
  }
}

export async function staffUpdateItem(req, res, next) {
  try {
    const id = parsePositiveIntId(req.params.id, 'menu item ID');
    const item = await updateMenuItem(id, req.validatedBody, {
      userId: req.user.id,
      ipAddress: getClientIp(req),
    });
    return res.json({ success: true, item });
  } catch (err) {
    return next(err);
  }
}

export async function staffSetItemAvailability(req, res, next) {
  try {
    const id = parsePositiveIntId(req.params.id, 'menu item ID');
    const item = await setMenuItemAvailability(id, req.validatedBody.available, {
      userId: req.user.id,
      ipAddress: getClientIp(req),
      io: req.app.get('io'),
    });
    return res.json({ success: true, item });
  } catch (err) {
    return next(err);
  }
}

export async function staffSetItemStatus(req, res, next) {
  try {
    const id = parsePositiveIntId(req.params.id, 'menu item ID');
    const item = await setMenuItemStatus(id, req.validatedBody.active, {
      userId: req.user.id,
      ipAddress: getClientIp(req),
      io: req.app.get('io'),
    });
    return res.json({ success: true, item });
  } catch (err) {
    return next(err);
  }
}

