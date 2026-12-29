const CATEGORY_FALLBACK_IMAGES = {
  Starters: '/images/dish-tandoor.jpg',
  'Main Course': '/images/dish-curry.jpg',
  'Breads & Rice': '/images/dish-biryani.jpg',
  Desserts: '/images/dish-dessert.jpg',
};

/**
 * Checks whether a dish carries a genuine backend signature/featured flag or real order demand.
 * Prevents falsely branding unranked fallback items as "Chef Signature" or "Bestseller".
 */
export function hasGenuineSignatureSignal(item) {
  if (!item) return false;
  if (item.isSignature || item.isFeatured || item.signature || item.featured) {
    return true;
  }
  return typeof item.orderedCount === 'number' && item.orderedCount > 0;
}

/**
 * Matches a dish photograph only when the visual match is genuinely reasonable.
 * Returns null when no supplied culinary photograph fits so DishCard renders an emblem card.
 */
export function resolveDishImage(item) {
  if (!item) return null;
  if (item.imageUrl) return item.imageUrl;

  const nameLower = String(item.name || '').toLowerCase();
  const categoryName = String(item.categoryName || '');
  const categoryLower = categoryName.toLowerCase();

  // Explicit dish-keyword matching first (prevents e.g. Naan showing Biryani or Chai showing Dal)
  if (/\b(biryani|pulao|fried rice|jeera rice|steamed rice)\b/.test(nameLower)) {
    return '/images/dish-biryani.jpg';
  }
  if (
    /\b(tikka|kebab|tandoor|seekh|pakora|bhajji|chaat|samosa|paneer chilly|chilli paneer|starter)\b/.test(
      nameLower
    )
  ) {
    return '/images/dish-tandoor.jpg';
  }
  if (
    /\b(gulab|jamun|kheer|halwa|rasmalai|kulfi|dessert|jalebi|payasam|masala chai|chai)\b/.test(
      nameLower
    )
  ) {
    return '/images/dish-dessert.jpg';
  }
  if (
    /\b(dal|makhani|curry|masala|korma|kadai|palak|kofta|butter chicken|rogan|naan|roti|paratha|kulcha)\b/.test(
      nameLower
    )
  ) {
    return '/images/dish-curry.jpg';
  }

  // Beverages with unrelated names (e.g. "Fresh Lime Soda", "Sparkling Water") use bespoke card crest
  if (categoryLower.includes('beverage') || categoryLower.includes('drink')) {
    return null;
  }

  return CATEGORY_FALLBACK_IMAGES[categoryName] || null;
}

function isActiveAvailableDish(item) {
  return Boolean(
    item &&
    item.id !== undefined &&
    item.id !== null &&
    item.active !== false &&
    item.categoryActive !== false &&
    item.available === true
  );
}

/**
 * Selects up to `limit` unique active, available dishes for Signature Dishes:
 * 1. Keeps explicit DB signature/featured items or genuinely ordered dishes first.
 * 2. Fills remaining slots round-robin across categories from available catalog items without duplicates.
 */
export function selectSignatureDishes({ featuredItems = [], fallbackItems = [], limit = 6 } = {}) {
  const safeLimit = Math.max(1, limit);
  const availableFeatured = (featuredItems || []).filter(isActiveAvailableDish);
  const availableFallback = (fallbackItems || []).filter(isActiveAvailableDish);

  const selected = [];
  const seenIds = new Set();

  // Rank explicit DB flags first, then descending genuine order counts
  const prioritizedFeatured = [...availableFeatured].sort((a, b) => {
    const aFlag = a.isSignature || a.isFeatured || a.signature || a.featured ? 1 : 0;
    const bFlag = b.isSignature || b.isFeatured || b.signature || b.featured ? 1 : 0;
    if (bFlag !== aFlag) return bFlag - aFlag;
    return (Number(b.orderedCount) || 0) - (Number(a.orderedCount) || 0);
  });

  for (const item of prioritizedFeatured) {
    if (selected.length >= safeLimit) break;
    if (!hasGenuineSignatureSignal(item) && availableFallback.length > 0) continue;
    const key = String(item.id);
    if (seenIds.has(key)) continue;
    seenIds.add(key);
    selected.push(item);
  }

  if (selected.length >= safeLimit) return selected;

  // Diversify remaining candidates round-robin across categories (preserving server ordering inside each)
  const pool = [...availableFeatured, ...availableFallback];
  const byCategory = new Map();
  for (const item of pool) {
    const key = String(item.id);
    if (seenIds.has(key)) continue;
    const catKey = String(item.categoryId ?? item.categoryName ?? 'general');
    if (!byCategory.has(catKey)) byCategory.set(catKey, []);
    byCategory.get(catKey).push(item);
  }

  const queues = Array.from(byCategory.values());
  let addedInRound = true;
  while (selected.length < safeLimit && addedInRound) {
    addedInRound = false;
    for (const queue of queues) {
      if (selected.length >= safeLimit) break;
      while (queue.length > 0) {
        const candidate = queue.shift();
        const key = String(candidate.id);
        if (seenIds.has(key)) continue;
        seenIds.add(key);
        selected.push(candidate);
        addedInRound = true;
        break;
      }
    }
  }

  return selected;
}
