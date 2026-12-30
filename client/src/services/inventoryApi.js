import { apiDownloadBlob, apiFetch } from '../utils/api.js';

function appendIfPresent(params, key, value) {
  if (value !== undefined && value !== null && String(value).trim() !== '') {
    params.set(key, String(value).trim());
  }
}

export function fetchInventorySummary() {
  return apiFetch('/api/inventory/summary');
}

export function fetchLowStockAlerts(filters = {}) {
  const qs = new URLSearchParams();
  appendIfPresent(qs, 'q', filters.q);
  appendIfPresent(qs, 'category', filters.category);
  appendIfPresent(qs, 'unit', filters.unit);
  appendIfPresent(qs, 'page', filters.page);
  appendIfPresent(qs, 'limit', filters.limit);
  const query = qs.toString();
  return apiFetch(`/api/inventory/alerts/low-stock${query ? `?${query}` : ''}`);
}

export function fetchIngredients(filters = {}) {
  const qs = new URLSearchParams();
  appendIfPresent(qs, 'q', filters.q);
  appendIfPresent(qs, 'category', filters.category);
  appendIfPresent(qs, 'unit', filters.unit);
  if (filters.active !== undefined && filters.active !== '') {
    qs.set('active', String(filters.active));
  }
  if (filters.lowStock === true || filters.lowStock === 'true') {
    qs.set('lowStock', 'true');
  }
  appendIfPresent(qs, 'sortBy', filters.sortBy);
  appendIfPresent(qs, 'sortDir', filters.sortDir);
  appendIfPresent(qs, 'page', filters.page);
  appendIfPresent(qs, 'limit', filters.limit);
  const query = qs.toString();
  return apiFetch(`/api/inventory/ingredients${query ? `?${query}` : ''}`);
}

export function fetchIngredientById(id) {
  return apiFetch(`/api/inventory/ingredients/${id}`);
}

const MAX_REF_PAGES = 50;

export async function fetchAllIngredients(filters = {}) {
  const all = [];
  let page = 1;
  let totalPages = 1;
  do {
    const data = await fetchIngredients({ ...filters, page, limit: 100 });
    all.push(...(data.ingredients || []));
    totalPages = Number(data.pagination?.totalPages || 1);
    page += 1;
  } while (page <= totalPages && page <= MAX_REF_PAGES);
  if (page <= totalPages) {
    throw new Error(
      `Ingredient catalog exceeds the ${MAX_REF_PAGES * 100}-item dropdown limit. Use the paginated Ingredients table search instead.`
    );
  }
  return all;
}

export function createIngredient(payload) {
  return apiFetch('/api/inventory/ingredients', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateIngredient(id, payload) {
  return apiFetch(`/api/inventory/ingredients/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function updateIngredientStatus(id, active, reason) {
  return apiFetch(`/api/inventory/ingredients/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ active, ...(reason ? { reason } : {}) }),
  });
}

export function fetchSuppliers(filters = {}) {
  const qs = new URLSearchParams();
  appendIfPresent(qs, 'q', filters.q);
  if (filters.active !== undefined && filters.active !== '') {
    qs.set('active', String(filters.active));
  }
  appendIfPresent(qs, 'sortBy', filters.sortBy);
  appendIfPresent(qs, 'sortDir', filters.sortDir);
  appendIfPresent(qs, 'page', filters.page);
  appendIfPresent(qs, 'limit', filters.limit);
  const query = qs.toString();
  return apiFetch(`/api/inventory/suppliers${query ? `?${query}` : ''}`);
}

export function fetchSupplierById(id) {
  return apiFetch(`/api/inventory/suppliers/${id}`);
}

export async function fetchAllSuppliers(filters = {}) {
  const all = [];
  let page = 1;
  let totalPages = 1;
  do {
    const data = await fetchSuppliers({ ...filters, page, limit: 100 });
    all.push(...(data.suppliers || []));
    totalPages = Number(data.pagination?.totalPages || 1);
    page += 1;
  } while (page <= totalPages && page <= MAX_REF_PAGES);
  if (page <= totalPages) {
    throw new Error(
      `Supplier list exceeds the ${MAX_REF_PAGES * 100}-item dropdown limit. Use the paginated Suppliers table search instead.`
    );
  }
  return all;
}

export function createSupplier(payload) {
  return apiFetch('/api/inventory/suppliers', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateSupplier(id, payload) {
  return apiFetch(`/api/inventory/suppliers/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function updateSupplierStatus(id, active, reason) {
  return apiFetch(`/api/inventory/suppliers/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ active, ...(reason ? { reason } : {}) }),
  });
}

// ============================================================================
// PHASE 3 MILESTONE 2 — STOCK OPERATIONS, LEDGER, LOTS & RECONCILIATION
// ============================================================================

export function recordStockIn(payload) {
  return apiFetch('/api/inventory/stock-in', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function recordWastage(payload) {
  return apiFetch('/api/inventory/wastage', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function recordStockAdjustment(payload) {
  return apiFetch('/api/inventory/adjustments', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchStockMovements(filters = {}) {
  const qs = new URLSearchParams();
  appendIfPresent(qs, 'ingredientId', filters.ingredientId);
  appendIfPresent(qs, 'purchaseId', filters.purchaseId);
  appendIfPresent(qs, 'type', filters.type);
  appendIfPresent(qs, 'startDate', filters.startDate);
  appendIfPresent(qs, 'endDate', filters.endDate);
  appendIfPresent(qs, 'q', filters.q);
  appendIfPresent(qs, 'page', filters.page);
  appendIfPresent(qs, 'limit', filters.limit);
  const query = qs.toString();
  return apiFetch(`/api/inventory/movements${query ? `?${query}` : ''}`);
}

export function fetchPurchaseLots(filters = {}) {
  const qs = new URLSearchParams();
  appendIfPresent(qs, 'ingredientId', filters.ingredientId);
  appendIfPresent(qs, 'supplierId', filters.supplierId);
  if (filters.onlyAvailable !== undefined && filters.onlyAvailable !== '') {
    qs.set('onlyAvailable', String(filters.onlyAvailable));
  }
  if (filters.includeExpired !== undefined && filters.includeExpired !== '') {
    qs.set('includeExpired', String(filters.includeExpired));
  }
  appendIfPresent(qs, 'expiringWithinDays', filters.expiringWithinDays);
  appendIfPresent(qs, 'page', filters.page);
  appendIfPresent(qs, 'limit', filters.limit);
  const query = qs.toString();
  return apiFetch(`/api/inventory/lots${query ? `?${query}` : ''}`);
}

export function fetchInventoryReconciliation(filters = {}) {
  const qs = new URLSearchParams();
  appendIfPresent(qs, 'ingredientId', filters.ingredientId);
  if (filters.onlyDiscrepancies === true || filters.onlyDiscrepancies === 'true') {
    qs.set('onlyDiscrepancies', 'true');
  }
  appendIfPresent(qs, 'page', filters.page);
  appendIfPresent(qs, 'limit', filters.limit);
  const query = qs.toString();
  return apiFetch(`/api/inventory/reconciliation${query ? `?${query}` : ''}`);
}

// ============================================================================
// PHASE 3 MILESTONE 4 — PURCHASE ORDERS & GOODS RECEIVED NOTES (GRN)
// ============================================================================

export function fetchPurchaseOrderSummary() {
  return apiFetch('/api/inventory/purchase-orders/summary');
}

export function fetchPurchaseOrders(filters = {}) {
  const qs = new URLSearchParams();
  appendIfPresent(qs, 'q', filters.q);
  appendIfPresent(qs, 'supplierId', filters.supplierId);
  appendIfPresent(qs, 'status', filters.status);
  appendIfPresent(qs, 'startDate', filters.startDate);
  appendIfPresent(qs, 'endDate', filters.endDate);
  appendIfPresent(qs, 'sortBy', filters.sortBy);
  appendIfPresent(qs, 'sortDir', filters.sortDir);
  appendIfPresent(qs, 'page', filters.page);
  appendIfPresent(qs, 'limit', filters.limit);
  const query = qs.toString();
  return apiFetch(`/api/inventory/purchase-orders${query ? `?${query}` : ''}`);
}

export function fetchPurchaseOrderById(id) {
  return apiFetch(`/api/inventory/purchase-orders/${id}`);
}

export function createPurchaseOrder(payload) {
  return apiFetch('/api/inventory/purchase-orders', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updatePurchaseOrder(id, payload) {
  return apiFetch(`/api/inventory/purchase-orders/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function submitPurchaseOrder(id) {
  return apiFetch(`/api/inventory/purchase-orders/${id}/submit`, {
    method: 'POST',
  });
}

export function cancelPurchaseOrder(id, reason) {
  return apiFetch(`/api/inventory/purchase-orders/${id}/cancel`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
}

export function receivePurchaseOrder(id, payload) {
  return apiFetch(`/api/inventory/purchase-orders/${id}/receive`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchGoodsReceipts(filters = {}) {
  const qs = new URLSearchParams();
  appendIfPresent(qs, 'purchaseOrderId', filters.purchaseOrderId);
  appendIfPresent(qs, 'supplierId', filters.supplierId);
  appendIfPresent(qs, 'ingredientId', filters.ingredientId);
  appendIfPresent(qs, 'startDate', filters.startDate);
  appendIfPresent(qs, 'endDate', filters.endDate);
  appendIfPresent(qs, 'q', filters.q);
  appendIfPresent(qs, 'page', filters.page);
  appendIfPresent(qs, 'limit', filters.limit);
  const query = qs.toString();
  return apiFetch(`/api/inventory/purchase-orders/receipts${query ? `?${query}` : ''}`);
}

// ============================================================================
// PHASE 3 MILESTONE 5 — INVENTORY ANALYTICS & REPORTING
// ============================================================================

function buildAnalyticsQs(filters = {}) {
  const qs = new URLSearchParams();
  appendIfPresent(qs, 'period', filters.period);
  appendIfPresent(qs, 'startDate', filters.startDate);
  appendIfPresent(qs, 'endDate', filters.endDate);
  appendIfPresent(qs, 'ingredientId', filters.ingredientId);
  appendIfPresent(qs, 'supplierId', filters.supplierId);
  appendIfPresent(qs, 'category', filters.category);
  appendIfPresent(qs, 'unit', filters.unit);
  appendIfPresent(qs, 'lookbackDays', filters.lookbackDays);
  appendIfPresent(qs, 'targetDays', filters.targetDays);
  if (filters.onlyNeedsReorder === true || filters.onlyNeedsReorder === 'true') {
    qs.set('onlyNeedsReorder', 'true');
  }
  appendIfPresent(qs, 'page', filters.page);
  appendIfPresent(qs, 'limit', filters.limit);
  return qs.toString();
}

export function fetchAnalyticsOverview(filters = {}) {
  const query = buildAnalyticsQs(filters);
  return apiFetch(`/api/inventory/analytics/overview${query ? `?${query}` : ''}`);
}

export function fetchConsumptionAnalytics(filters = {}) {
  const query = buildAnalyticsQs(filters);
  return apiFetch(`/api/inventory/analytics/consumption${query ? `?${query}` : ''}`);
}

export function fetchWastageAnalytics(filters = {}) {
  const query = buildAnalyticsQs(filters);
  return apiFetch(`/api/inventory/analytics/wastage${query ? `?${query}` : ''}`);
}

export function fetchAdjustmentAnalytics(filters = {}) {
  const query = buildAnalyticsQs(filters);
  return apiFetch(`/api/inventory/analytics/adjustments${query ? `?${query}` : ''}`);
}

export function fetchPurchaseAnalytics(filters = {}) {
  const query = buildAnalyticsQs(filters);
  return apiFetch(`/api/inventory/analytics/purchases${query ? `?${query}` : ''}`);
}

export function fetchSupplierPerformanceAnalytics(filters = {}) {
  const query = buildAnalyticsQs(filters);
  return apiFetch(`/api/inventory/analytics/suppliers${query ? `?${query}` : ''}`);
}

export function fetchValuationAnalytics(filters = {}) {
  const query = buildAnalyticsQs(filters);
  return apiFetch(`/api/inventory/analytics/valuation${query ? `?${query}` : ''}`);
}

export function fetchReorderRecommendations(filters = {}) {
  const query = buildAnalyticsQs(filters);
  return apiFetch(`/api/inventory/analytics/reorder-recommendations${query ? `?${query}` : ''}`);
}

export function downloadInventoryReport(type, format = 'csv', filters = {}) {
  const qs = new URLSearchParams(buildAnalyticsQs(filters));
  qs.set('format', format);
  return apiDownloadBlob(`/api/inventory/reports/${encodeURIComponent(type)}?${qs.toString()}`, `inventory-${type}.${format}`);
}


// ============================================================================
// PHASE 3 MILESTONE 6.1 — RECIPE MANAGEMENT CRUD
// ============================================================================

export function fetchRecipes(filters = {}) {
  const qs = new URLSearchParams();
  appendIfPresent(qs, 'q', filters.q);
  appendIfPresent(qs, 'categoryId', filters.categoryId);
  if (filters.configured !== undefined && filters.configured !== '') {
    qs.set('configured', String(filters.configured));
  }
  if (filters.active !== undefined && filters.active !== '') {
    qs.set('active', String(filters.active));
  }
  appendIfPresent(qs, 'page', filters.page);
  appendIfPresent(qs, 'limit', filters.limit);
  const query = qs.toString();
  return apiFetch(`/api/inventory/recipes${query ? `?${query}` : ''}`);
}

export function fetchRecipeByMenuItem(menuItemId) {
  return apiFetch(`/api/inventory/recipes/${menuItemId}`);
}

export function createRecipe(menuItemId, items) {
  return apiFetch(`/api/inventory/recipes/${menuItemId}`, {
    method: 'POST',
    body: JSON.stringify({ items }),
  });
}

export function replaceRecipe(menuItemId, items) {
  return apiFetch(`/api/inventory/recipes/${menuItemId}`, {
    method: 'PUT',
    body: JSON.stringify({ items }),
  });
}

export function addRecipeIngredient(menuItemId, payload) {
  return apiFetch(`/api/inventory/recipes/${menuItemId}/ingredients`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateRecipeIngredient(menuItemId, ingredientId, quantity) {
  return apiFetch(`/api/inventory/recipes/${menuItemId}/ingredients/${ingredientId}`, {
    method: 'PATCH',
    body: JSON.stringify({ quantity }),
  });
}

export function removeRecipeIngredient(menuItemId, ingredientId) {
  return apiFetch(`/api/inventory/recipes/${menuItemId}/ingredients/${ingredientId}`, {
    method: 'DELETE',
  });
}

export function clearRecipe(menuItemId) {
  return apiFetch(`/api/inventory/recipes/${menuItemId}`, {
    method: 'DELETE',
  });
}
