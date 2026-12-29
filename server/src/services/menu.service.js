import prisma from '../config/db.js';
import { AppError } from '../utils/AppError.js';
import { writeAuditLog } from '../utils/audit.js';
import { normalizeNameKey } from '../utils/normalize.js';

// Short-lived in-memory TTL cache for public, non-PII catalog data.
// Cuts repeated cross-region DB round-trips (Render -> Supabase Mumbai) from seconds to <5ms.
const PUBLIC_CACHE_TTL_MS = 30 * 1000;
const cache = {
  restaurantInfo: { value: null, expiresAt: 0 },
  publicCategories: { value: null, expiresAt: 0 },
  popularMap: { value: null, expiresAt: 0 },
};

function getCached(entry) {
  return entry.value !== null && Date.now() < entry.expiresAt ? entry.value : null;
}

function setCached(entry, value) {
  entry.value = value;
  entry.expiresAt = Date.now() + PUBLIC_CACHE_TTL_MS;
  return value;
}

export function invalidateRestaurantCache() {
  cache.restaurantInfo.value = null;
  cache.restaurantInfo.expiresAt = 0;
}

export function invalidateMenuCache() {
  cache.publicCategories.value = null;
  cache.publicCategories.expiresAt = 0;
  cache.popularMap.value = null;
  cache.popularMap.expiresAt = 0;
}

function formatMenuItem(item, orderedCount = undefined) {
  return {
    id: item.id,
    categoryId: item.categoryId,
    categoryName: item.category?.name ?? null,
    categoryActive: item.category?.active ?? true,
    name: item.name,
    description: item.description,
    price: Number(item.price).toFixed(2),
    isVeg: item.isVeg,
    imageUrl: item.imageUrl,
    available: item.available,
    active: item.active,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    ...(orderedCount !== undefined ? { orderedCount } : {}),
  };
}

function formatCategory(cat) {
  return {
    id: cat.id,
    name: cat.name,
    description: cat.description,
    sortOrder: cat.sortOrder,
    active: cat.active,
    itemCount: cat._count?.menuItems ?? undefined,
    createdAt: cat.createdAt,
    updatedAt: cat.updatedAt,
  };
}

// ============================================================================
// PUBLIC RESTAURANT PROFILE
// ============================================================================

export async function getPublicRestaurantInfo() {
  const cached = getCached(cache.restaurantInfo);
  if (cached) return cached;

  const settings = await prisma.setting.findFirst({ orderBy: { id: 'asc' } });
  if (!settings) {
    throw new AppError('Restaurant settings have not been configured.', 404, 'SETTINGS_NOT_FOUND');
  }

  return setCached(cache.restaurantInfo, {
    restaurantName: settings.restaurantName,
    address: settings.address,
    gstin: settings.gstin,
    fssaiNumber: settings.fssaiNumber,
    gstRate: Number(settings.gstRate).toFixed(2),
    serviceChargeRate: Number(settings.serviceChargeRate).toFixed(2),
    policies: settings.policies,
    timings: settings.timings,
    contactPhone: settings.contactPhone,
    contactEmail: settings.contactEmail,
    currency: 'INR',
    timezone: 'Asia/Kolkata',
  });
}

// ============================================================================
// CATEGORIES
// ============================================================================

export async function listCategories({ includeInactive = false, publicOnly = false } = {}) {
  if (publicOnly) {
    const cached = getCached(cache.publicCategories);
    if (cached) return cached;
  }

  const where = publicOnly || !includeInactive ? { active: true } : {};

  const categories = await prisma.category.findMany({
    where,
    orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    include: {
      _count: {
        select: {
          menuItems: publicOnly ? { where: { active: true } } : true,
        },
      },
    },
  });

  const formatted = categories.map(formatCategory);
  return publicOnly ? setCached(cache.publicCategories, formatted) : formatted;
}

export async function getCategoryById(id, { publicOnly = false } = {}) {
  const category = await prisma.category.findUnique({
    where: { id },
    include: {
      _count: {
        select: {
          menuItems: publicOnly ? { where: { active: true } } : true,
        },
      },
    },
  });

  if (!category || (publicOnly && !category.active)) {
    throw new AppError('Category not found.', 404, 'CATEGORY_NOT_FOUND');
  }

  return formatCategory(category);
}

export async function createCategory(data, { userId, ipAddress }) {
  const nameKey = normalizeNameKey(data.name);
  const existing = await prisma.category.findUnique({ where: { nameKey } });
  if (existing) {
    throw new AppError('A category with this name already exists.', 409, 'DUPLICATE_CATEGORY');
  }

  const created = await prisma.category.create({
    data: {
      name: data.name,
      nameKey,
      description: data.description ?? null,
      sortOrder: data.sortOrder ?? 0,
      active: true,
    },
    include: { _count: { select: { menuItems: true } } },
  });

  invalidateMenuCache();

  await writeAuditLog({
    userId,
    action: 'CATEGORY_CREATED',
    entity: 'categories',
    entityId: created.id,
    newValue: {
      name: created.name,
      description: created.description,
      sortOrder: created.sortOrder,
      active: created.active,
    },
    ipAddress,
  });

  return formatCategory(created);
}

export async function updateCategory(id, data, { userId, ipAddress }) {
  const existing = await prisma.category.findUnique({ where: { id } });
  if (!existing) {
    throw new AppError('Category not found.', 404, 'CATEGORY_NOT_FOUND');
  }

  const nextNameKey = data.name !== undefined ? normalizeNameKey(data.name) : existing.nameKey;
  if (data.name !== undefined && nextNameKey !== existing.nameKey) {
    const duplicate = await prisma.category.findUnique({ where: { nameKey: nextNameKey } });
    if (duplicate && duplicate.id !== id) {
      throw new AppError('A category with this name already exists.', 409, 'DUPLICATE_CATEGORY');
    }
  }

  const updated = await prisma.category.update({
    where: { id },
    data: {
      ...(data.name !== undefined ? { name: data.name, nameKey: nextNameKey } : {}),
      ...(data.description !== undefined ? { description: data.description } : {}),
      ...(data.sortOrder !== undefined ? { sortOrder: data.sortOrder } : {}),
    },
    include: { _count: { select: { menuItems: true } } },
  });

  invalidateMenuCache();

  await writeAuditLog({
    userId,
    action: 'CATEGORY_UPDATED',
    entity: 'categories',
    entityId: updated.id,
    oldValue: {
      name: existing.name,
      description: existing.description,
      sortOrder: existing.sortOrder,
    },
    newValue: {
      name: updated.name,
      description: updated.description,
      sortOrder: updated.sortOrder,
    },
    ipAddress,
  });

  return formatCategory(updated);
}

export async function setCategoryStatus(id, active, { userId, ipAddress }) {
  const existing = await prisma.category.findUnique({ where: { id } });
  if (!existing) {
    throw new AppError('Category not found.', 404, 'CATEGORY_NOT_FOUND');
  }

  const updated = await prisma.category.update({
    where: { id },
    data: { active },
    include: { _count: { select: { menuItems: true } } },
  });

  invalidateMenuCache();

  await writeAuditLog({
    userId,
    action: active ? 'CATEGORY_ACTIVATED' : 'CATEGORY_DEACTIVATED',
    entity: 'categories',
    entityId: updated.id,
    oldValue: { active: existing.active },
    newValue: { active: updated.active },
    ipAddress,
  });

  return formatCategory(updated);
}

// ============================================================================
// POPULAR / FEATURED DISHES (Aggregated safely from non-cancelled order_items)
// ============================================================================

async function getPopularCountsMap() {
  const cached = getCached(cache.popularMap);
  if (cached) return cached;

  const rows = await prisma.$queryRaw`
    SELECT oi.menu_item_id AS "menuItemId", COALESCE(SUM(oi.quantity), 0)::bigint AS "qtyOrdered"
    FROM order_items oi
    JOIN orders o ON o.id = oi.order_id
    WHERE o.status <> 'CANCELLED'
    GROUP BY oi.menu_item_id
  `;
  const map = new Map();
  for (const row of rows) {
    map.set(Number(row.menuItemId), Number(row.qtyOrdered));
  }
  return setCached(cache.popularMap, map);
}

export async function getFeaturedDishes(limit = 6) {
  const safeLimit = Math.min(Math.max(Number(limit) || 6, 1), 12);
  const [popularMap, activeItems] = await Promise.all([
    getPopularCountsMap(),
    prisma.menuItem.findMany({
      where: {
        active: true,
        category: { active: true },
      },
      include: {
        category: { select: { id: true, name: true, active: true, sortOrder: true } },
      },
    }),
  ]);

  const sorted = activeItems
    .map((item) => ({ item, count: popularMap.get(item.id) || 0 }))
    .sort((a, b) => b.count - a.count || a.item.name.localeCompare(b.item.name))
    .slice(0, safeLimit);

  return sorted.map(({ item, count }) => formatMenuItem(item, count));
}

// ============================================================================
// MENU ITEMS
// ============================================================================

export async function listMenuItems(query, { publicOnly = false } = {}) {
  const where = {};

  if (publicOnly) {
    where.active = true;
    where.category = { active: true };
  } else if (query.active !== undefined) {
    where.active = query.active;
  } else if (!query.includeInactive) {
    where.active = true;
  }

  if (query.categoryId !== undefined) {
    where.categoryId = query.categoryId;
  }

  if (query.isVeg !== undefined) {
    where.isVeg = query.isVeg;
  }

  if (query.available !== undefined) {
    where.available = query.available;
  }

  if (query.minPrice !== undefined || query.maxPrice !== undefined) {
    where.price = {
      ...(query.minPrice !== undefined ? { gte: query.minPrice } : {}),
      ...(query.maxPrice !== undefined ? { lte: query.maxPrice } : {}),
    };
  }

  if (query.search) {
    where.OR = [
      { name: { contains: query.search, mode: 'insensitive' } },
      { description: { contains: query.search, mode: 'insensitive' } },
    ];
  }

  const orderDir = query.sortOrder === 'desc' ? 'desc' : 'asc';
  const orderBy =
    query.sortBy === 'price'
      ? [{ price: orderDir }, { name: 'asc' }]
      : query.sortBy === 'category'
        ? [{ category: { sortOrder: orderDir } }, { name: 'asc' }]
        : [{ name: orderDir }];

  const skip = (query.page - 1) * query.limit;

  let total;
  let items;
  let popularMap = null;

  if (query.sortBy === 'popular') {
    const [fetchedCount, fetchedMap, allMatches] = await Promise.all([
      prisma.menuItem.count({ where }),
      getPopularCountsMap(),
      prisma.menuItem.findMany({
        where,
        include: { category: { select: { id: true, name: true, active: true } } },
      }),
    ]);
    total = fetchedCount;
    popularMap = fetchedMap;
    allMatches.sort((a, b) => {
      const diff = (popularMap.get(b.id) || 0) - (popularMap.get(a.id) || 0);
      return query.sortOrder === 'asc' ? -diff || a.name.localeCompare(b.name) : diff || a.name.localeCompare(b.name);
    });
    items = allMatches.slice(skip, skip + query.limit);
  } else {
    [total, items] = await Promise.all([
      prisma.menuItem.count({ where }),
      prisma.menuItem.findMany({
        where,
        orderBy,
        skip,
        take: query.limit,
        include: { category: { select: { id: true, name: true, active: true } } },
      }),
    ]);
  }

  const totalPages = Math.max(1, Math.ceil(total / query.limit));

  return {
    items: items.map((item) => formatMenuItem(item, popularMap ? popularMap.get(item.id) || 0 : undefined)),
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages,
      hasNextPage: query.page < totalPages,
      hasPreviousPage: query.page > 1,
    },
  };
}

export async function getMenuItemById(id, { publicOnly = false } = {}) {
  const item = await prisma.menuItem.findUnique({
    where: { id },
    include: { category: { select: { id: true, name: true, active: true } } },
  });

  if (!item || (publicOnly && (!item.active || !item.category?.active))) {
    throw new AppError('Menu item not found.', 404, 'MENU_ITEM_NOT_FOUND');
  }

  return formatMenuItem(item);
}

export async function createMenuItem(data, { userId, ipAddress }) {
  const category = await prisma.category.findUnique({ where: { id: data.categoryId } });
  if (!category || !category.active) {
    throw new AppError('Selected category does not exist or is inactive.', 400, 'INVALID_CATEGORY');
  }

  const nameKey = normalizeNameKey(data.name);
  const duplicate = await prisma.menuItem.findUnique({
    where: {
      categoryId_nameKey: {
        categoryId: data.categoryId,
        nameKey,
      },
    },
  });
  if (duplicate) {
    throw new AppError('A menu item with this name already exists in the selected category.', 409, 'DUPLICATE_MENU_ITEM');
  }

  const created = await prisma.menuItem.create({
    data: {
      categoryId: data.categoryId,
      name: data.name,
      nameKey,
      description: data.description ?? null,
      price: data.price, // Server-validated INR Decimal string
      isVeg: data.isVeg,
      imageUrl: data.imageUrl ?? null,
      available: data.available ?? true,
      active: true,
    },
    include: { category: { select: { id: true, name: true, active: true } } },
  });

  invalidateMenuCache();

  await writeAuditLog({
    userId,
    action: 'MENU_ITEM_CREATED',
    entity: 'menu_items',
    entityId: created.id,
    newValue: {
      name: created.name,
      categoryId: created.categoryId,
      price: Number(created.price).toFixed(2),
      isVeg: created.isVeg,
      available: created.available,
      active: created.active,
    },
    ipAddress,
  });

  return formatMenuItem(created);
}

export async function updateMenuItem(id, data, { userId, ipAddress }) {
  const existing = await prisma.menuItem.findUnique({ where: { id } });
  if (!existing) {
    throw new AppError('Menu item not found.', 404, 'MENU_ITEM_NOT_FOUND');
  }

  const nextCategoryId = data.categoryId ?? existing.categoryId;
  const nextNameKey = data.name !== undefined ? normalizeNameKey(data.name) : existing.nameKey;

  if (data.categoryId !== undefined && data.categoryId !== existing.categoryId) {
    const category = await prisma.category.findUnique({ where: { id: data.categoryId } });
    if (!category || !category.active) {
      throw new AppError('Selected category does not exist or is inactive.', 400, 'INVALID_CATEGORY');
    }
  }

  if (nextCategoryId !== existing.categoryId || nextNameKey !== existing.nameKey) {
    const duplicate = await prisma.menuItem.findUnique({
      where: { categoryId_nameKey: { categoryId: nextCategoryId, nameKey: nextNameKey } },
    });
    if (duplicate && duplicate.id !== id) {
      throw new AppError('A menu item with this name already exists in the selected category.', 409, 'DUPLICATE_MENU_ITEM');
    }
  }

  // Note: Historical order_items snapshots (name, unit_price, tax_rate) are NEVER modified.
  const updated = await prisma.menuItem.update({
    where: { id },
    data: {
      ...(data.categoryId !== undefined ? { categoryId: data.categoryId } : {}),
      ...(data.name !== undefined ? { name: data.name, nameKey: nextNameKey } : {}),
      ...(data.description !== undefined ? { description: data.description } : {}),
      ...(data.price !== undefined ? { price: data.price } : {}),
      ...(data.isVeg !== undefined ? { isVeg: data.isVeg } : {}),
      ...(data.imageUrl !== undefined ? { imageUrl: data.imageUrl } : {}),
      ...(data.available !== undefined ? { available: data.available } : {}),
    },
    include: { category: { select: { id: true, name: true, active: true } } },
  });

  invalidateMenuCache();

  await writeAuditLog({
    userId,
    action: 'MENU_ITEM_UPDATED',
    entity: 'menu_items',
    entityId: updated.id,
    oldValue: {
      categoryId: existing.categoryId,
      name: existing.name,
      price: Number(existing.price).toFixed(2),
      isVeg: existing.isVeg,
      available: existing.available,
    },
    newValue: {
      categoryId: updated.categoryId,
      name: updated.name,
      price: Number(updated.price).toFixed(2),
      isVeg: updated.isVeg,
      available: updated.available,
    },
    ipAddress,
  });

  return formatMenuItem(updated);
}

export async function setMenuItemAvailability(id, available, { userId, ipAddress, io }) {
  const existing = await prisma.menuItem.findUnique({ where: { id } });
  if (!existing) {
    throw new AppError('Menu item not found.', 404, 'MENU_ITEM_NOT_FOUND');
  }

  const updated = await prisma.menuItem.update({
    where: { id },
    data: { available },
    include: { category: { select: { id: true, name: true, active: true } } },
  });

  invalidateMenuCache();

  await writeAuditLog({
    userId,
    action: 'MENU_ITEM_AVAILABILITY_CHANGED',
    entity: 'menu_items',
    entityId: updated.id,
    oldValue: { available: existing.available },
    newValue: { available: updated.available },
    ipAddress,
  });

  if (io) {
    io.emit('menu:availability', {
      menuItemId: updated.id,
      available: updated.available,
      name: updated.name,
    });
  }

  return formatMenuItem(updated);
}

export async function setMenuItemStatus(id, active, { userId, ipAddress, io }) {
  const existing = await prisma.menuItem.findUnique({ where: { id } });
  if (!existing) {
    throw new AppError('Menu item not found.', 404, 'MENU_ITEM_NOT_FOUND');
  }

  const updated = await prisma.menuItem.update({
    where: { id },
    data: { active },
    include: { category: { select: { id: true, name: true, active: true } } },
  });

  invalidateMenuCache();

  await writeAuditLog({
    userId,
    action: active ? 'MENU_ITEM_ACTIVATED' : 'MENU_ITEM_DEACTIVATED',
    entity: 'menu_items',
    entityId: updated.id,
    oldValue: { active: existing.active },
    newValue: { active: updated.active },
    ipAddress,
  });

  if (io) {
    io.emit('menu:availability', {
      menuItemId: updated.id,
      active: updated.active,
      available: updated.available,
    });
  }

  return formatMenuItem(updated);
}

