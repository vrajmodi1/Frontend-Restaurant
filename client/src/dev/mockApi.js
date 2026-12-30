import { DEV_MOCK_ROLES, isDevMockMode } from './mockConfig.js';
import { createInitialMockStore } from './mockData.js';

const DEV_SESSION_STORAGE_KEY = 'sc_dev_mock_role';
const DEV_USER_ID_STORAGE_KEY = 'sc_dev_mock_user_id';
const STATUS_LABELS = {
  PENDING_APPROVAL: 'Pending Approval',
  WAITING: 'Waiting',
  PREPARING: 'Preparing',
  READY: 'Ready',
  SERVED: 'Served',
  CANCELLED: 'Cancelled',
};

let store = null;
let memoryMockRole = 'OWNER';
let memoryMockUserId = null;

function getStore() {
  if (!store) {
    store = createInitialMockStore();
  }
  return store;
}

export function resetMockStore() {
  store = createInitialMockStore();
  memoryMockRole = 'OWNER';
  memoryMockUserId = null;
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.removeItem(DEV_USER_ID_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
}

function makeMockError(message, status = 400, code = 'MOCK_REQUEST_ERROR') {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

function requireRoles(actor, allowedRoles) {
  if (!actor) throw makeMockError('Unauthorized access.', 401, 'UNAUTHORIZED');
  if (!allowedRoles.includes(actor.role)) {
    throw makeMockError(
      `Role ${actor.role} is not permitted to perform this action.`,
      403,
      'FORBIDDEN'
    );
  }
}

function getStoredMockRole() {
  if (typeof window !== 'undefined') {
    try {
      const val = window.sessionStorage.getItem(DEV_SESSION_STORAGE_KEY);
      if (val === 'NONE') return null;
      if (val && DEV_MOCK_ROLES.includes(val)) return val;
    } catch {
      // fallback to memoryMockRole
    }
  }
  return memoryMockRole;
}

function setStoredMockRole(roleOrNull, userId = null) {
  const next = roleOrNull && DEV_MOCK_ROLES.includes(roleOrNull) ? roleOrNull : null;
  memoryMockRole = next;
  memoryMockUserId = next ? userId : null;
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.setItem(DEV_SESSION_STORAGE_KEY, next || 'NONE');
      if (next && userId) {
        window.sessionStorage.setItem(DEV_USER_ID_STORAGE_KEY, String(userId));
      } else {
        window.sessionStorage.removeItem(DEV_USER_ID_STORAGE_KEY);
      }
    } catch {
      // ignore storage access issues
    }
  }
}

function getStoredMockUserId() {
  if (typeof window !== 'undefined') {
    try {
      const raw = window.sessionStorage.getItem(DEV_USER_ID_STORAGE_KEY);
      if (raw) return Number(raw);
    } catch {
      // fallback
    }
  }
  return memoryMockUserId;
}

export function getActiveMockUser() {
  if (!isDevMockMode()) return null;
  const role = getStoredMockRole();
  if (!role) return null;
  const s = getStore();
  const specificId = getStoredMockUserId();
  if (specificId) {
    const exact = s.staffUsers.find((u) => u.id === specificId && u.role === role && u.active);
    if (exact) return exact;
  }
  return s.staffUsers.find((u) => u.role === role && u.active) || s.staffUsers[0];
}

export function devMockBootstrap() {
  if (!isDevMockMode()) return null;
  const user = getActiveMockUser();
  if (!user) return null;
  return {
    success: true,
    accessToken: `dev-mock-token-${user.role.toLowerCase()}`,
    csrfToken: 'dev-mock-csrf-token',
    user: { ...user },
  };
}

export function devMockLoginAsRole(role) {
  if (!isDevMockMode()) throw makeMockError('Dev mock mode is disabled.', 403);
  const targetRole = DEV_MOCK_ROLES.includes(role) ? role : 'OWNER';
  setStoredMockRole(targetRole);
  return devMockBootstrap();
}

export function devMockLogout() {
  if (!isDevMockMode()) return;
  setStoredMockRole(null);
}

function parseBody(options = {}) {
  if (!options.body) return {};
  if (typeof options.body === 'string') {
    try {
      return JSON.parse(options.body);
    } catch {
      return {};
    }
  }
  return options.body;
}

function paginate(list, pageParam, limitParam, defaultLimit = 20) {
  const limit = Math.max(1, Number(limitParam) || defaultLimit);
  const total = list.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const page = Math.min(Math.max(1, Number(pageParam) || 1), totalPages);
  const start = (page - 1) * limit;
  return {
    items: list.slice(start, start + limit),
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasPreviousPage: page > 1,
      hasNextPage: page < totalPages,
    },
  };
}

function formatMoney(num) {
  return Number(num || 0).toFixed(2);
}

function formatQty(num) {
  return Number(num || 0).toFixed(3);
}

function recomputeRecipe(s, recipe) {
  let estCost = 0;
  recipe.items = (recipe.items || []).map((ri) => {
    const ing = s.ingredients.find((x) => x.id === Number(ri.ingredientId));
    const unitCostNum = Number(ing?.avgUnitCost || ri.unitCost || 0);
    const qtyNum = Number(ri.quantity || 0);
    const lineCost = qtyNum * unitCostNum;
    estCost += lineCost;
    return {
      ingredientId: Number(ri.ingredientId),
      ingredientName: ing?.name || ri.ingredientName || 'Ingredient',
      unit: ing?.unit || ri.unit || 'g',
      quantity: formatQty(qtyNum),
      unitCost: unitCostNum.toFixed(4),
      lineCost: formatMoney(lineCost),
    };
  });
  const menuItem = s.menuItems.find((m) => m.id === recipe.menuItemId);
  const priceNum = Number(menuItem?.price || recipe.price || 0);
  recipe.ingredientCount = recipe.items.length;
  recipe.configured = recipe.items.length > 0;
  recipe.estimatedCost = recipe.configured ? formatMoney(estCost) : null;
  recipe.grossMarginPercent =
    recipe.configured && priceNum > 0
      ? (((priceNum - estCost) / priceNum) * 100).toFixed(1)
      : null;
  return recipe;
}

function deductOrderRecipeStock(s, order, actor) {
  if (order.stockDeducted) return [];
  const neededByIng = new Map();

  for (const item of order.items || []) {
    const recipe = s.recipes.find((r) => r.menuItemId === Number(item.menuItemId));
    if (!recipe || !recipe.configured || !recipe.items?.length) continue;
    for (const ri of recipe.items) {
      const addQty = Number(ri.quantity) * Number(item.quantity || 1);
      neededByIng.set(ri.ingredientId, (neededByIng.get(ri.ingredientId) || 0) + addQty);
    }
  }

  for (const [ingId, needed] of neededByIng.entries()) {
    const ing = s.ingredients.find((x) => x.id === ingId);
    if (!ing) throw makeMockError(`Ingredient #${ingId} not found for recipe deduction.`, 404);
    const avail = Number(ing.currentQty);
    if (avail - needed < -1e-6) {
      throw makeMockError(
        `Insufficient stock for ${ing.name}: available ${avail} ${ing.unit}, required ${needed.toFixed(3)} ${ing.unit}.`,
        409,
        'INSUFFICIENT_STOCK'
      );
    }
  }

  const movements = [];
  for (const [ingId, needed] of neededByIng.entries()) {
    const ing = s.ingredients.find((x) => x.id === ingId);
    const nextQty = Math.max(0, Number(ing.currentQty) - needed);
    ing.currentQty = formatQty(nextQty);
    ing.lowStock = nextQty <= Number(ing.minQty);
    ing.hasMovements = true;

    let rem = needed;
    const lots = s.purchaseLots
      .filter((l) => l.ingredientId === ingId && Number(l.remainingQty) > 0)
      .sort((a, b) => (a.expiryDate || '9999').localeCompare(b.expiryDate || '9999'));
    let lotBatch = null;
    for (const lot of lots) {
      if (rem <= 0) break;
      const take = Math.min(rem, Number(lot.remainingQty));
      lot.remainingQty = formatQty(Number(lot.remainingQty) - take);
      lotBatch = lotBatch || lot.batchNumber;
      rem -= take;
    }

    const mv = {
      id: ++s.nextId,
      ingredientId: ingId,
      ingredientName: ing.name,
      unit: ing.unit,
      type: 'ORDER',
      deltaQty: formatQty(-needed),
      balanceAfter: ing.currentQty,
      unitCost: ing.avgUnitCost,
      totalCost: formatMoney(needed * Number(ing.avgUnitCost || 0)),
      batchNumber: lotBatch,
      invoiceNumber: order.orderNumber,
      reason: `Recipe deduction for order ${order.orderNumber}`,
      createdByName: actor?.name || 'System',
      createdAt: new Date().toISOString(),
    };
    s.stockMovements.unshift(mv);
    movements.push(mv);

    if (nextQty <= 0) {
      for (const r of s.recipes) {
        if (r.items?.some((ri) => ri.ingredientId === ingId)) {
          const mi = s.menuItems.find((m) => m.id === r.menuItemId);
          if (mi) mi.available = false;
        }
      }
    }
  }

  order.stockDeducted = true;
  return movements;
}

function reverseOrderRecipeStock(s, order, actor, reason) {
  if (!order.stockDeducted) return [];
  const restoreByIng = new Map();
  for (const item of order.items || []) {
    const recipe = s.recipes.find((r) => r.menuItemId === Number(item.menuItemId));
    if (!recipe || !recipe.configured || !recipe.items?.length) continue;
    for (const ri of recipe.items) {
      const addQty = Number(ri.quantity) * Number(item.quantity || 1);
      restoreByIng.set(ri.ingredientId, (restoreByIng.get(ri.ingredientId) || 0) + addQty);
    }
  }

  const movements = [];
  for (const [ingId, restoreQty] of restoreByIng.entries()) {
    const ing = s.ingredients.find((x) => x.id === ingId);
    if (!ing) continue;
    const nextQty = Number(ing.currentQty) + restoreQty;
    ing.currentQty = formatQty(nextQty);
    ing.lowStock = nextQty <= Number(ing.minQty);
    ing.hasMovements = true;

    const mv = {
      id: ++s.nextId,
      ingredientId: ingId,
      ingredientName: ing.name,
      unit: ing.unit,
      type: 'ORDER_REVERSAL',
      deltaQty: formatQty(restoreQty),
      balanceAfter: ing.currentQty,
      unitCost: ing.avgUnitCost,
      totalCost: formatMoney(restoreQty * Number(ing.avgUnitCost || 0)),
      batchNumber: null,
      invoiceNumber: order.orderNumber,
      reason: reason || `Stock reversal for cancelled order ${order.orderNumber}`,
      createdByName: actor?.name || 'System',
      createdAt: new Date().toISOString(),
    };
    s.stockMovements.unshift(mv);
    movements.push(mv);
  }
  order.stockDeducted = false;
  return movements;
}

function formatOrder(o) {
  const subtotal = o.items.reduce((sum, it) => sum + Number(it.unitPrice) * it.quantity, 0);
  const cgst = subtotal * 0.025;
  const sgst = subtotal * 0.025;
  return {
    ...o,
    statusLabel: STATUS_LABELS[o.status] || o.status,
    canCancelByStaff: o.status === 'PENDING_APPROVAL' || o.status === 'WAITING',
    subtotal: formatMoney(subtotal),
    totals: {
      subtotal: formatMoney(subtotal),
      cgst: formatMoney(cgst),
      sgst: formatMoney(sgst),
      grandTotal: formatMoney(subtotal + cgst + sgst),
    },
  };
}

function buildAttendanceTodayResponse(s, params) {
  const role = params.get('role') || '';
  const search = (params.get('search') || '').trim().toLowerCase();
  const missingOnly = params.get('missingCheckoutOnly') === 'true';

  const activeStaff = s.staffUsers.filter((u) => u.active && u.employmentStatus === 'ACTIVE');
  const todayMap = new Map(
    s.attendanceRecords.filter((r) => r.date === s.today).map((r) => [r.userId, r])
  );

  const allRows = activeStaff.map((u) => {
    const rec = todayMap.get(u.id) || null;
    const status = rec?.status ?? null;
    const missingCheckout = Boolean(
      rec && ['PRESENT', 'LATE', 'HALF_DAY'].includes(status) && rec.checkInAt && !rec.checkOutAt
    );
    return {
      userId: u.id,
      attendanceId: rec?.id ?? null,
      name: u.name,
      role: u.role,
      status,
      checkInAt: rec?.checkInAt ?? null,
      checkOutAt: rec?.checkOutAt ?? null,
      workedMinutes: rec?.workedMinutes ?? 0,
      missingCheckout,
      fromApprovedLeave: Boolean(rec?.fromApprovedLeave),
    };
  });

  const summary = {
    totalStaff: allRows.length,
    presentCount: allRows.filter((r) => r.status === 'PRESENT').length,
    lateCount: allRows.filter((r) => r.status === 'LATE').length,
    halfDayCount: allRows.filter((r) => r.status === 'HALF_DAY').length,
    absentCount: allRows.filter((r) => r.status === 'ABSENT').length,
    onLeaveCount: allRows.filter((r) => r.status === 'ON_LEAVE').length,
    unmarkedCount: allRows.filter((r) => !r.status).length,
    missingCheckoutCount: allRows.filter((r) => r.missingCheckout).length,
  };

  const filtered = allRows.filter((r) => {
    if (role && r.role !== role) return false;
    if (missingOnly && !r.missingCheckout) return false;
    if (search && !r.name.toLowerCase().includes(search)) return false;
    return true;
  });

  return { date: s.today, summary, staff: filtered };
}

function buildMonthlyAttendanceSummary(s, month) {
  const targetMonth = month || s.currentMonth;
  const [y, m] = targetMonth.split('-').map(Number);
  const daysInMonth = y && m ? new Date(Date.UTC(y, m, 0)).getUTCDate() : 30;
  const activeStaff = s.staffUsers.filter((u) => u.active && u.employmentStatus === 'ACTIVE');
  const monthRows = s.attendanceRecords.filter((r) => r.date.startsWith(targetMonth));

  return {
    month: targetMonth,
    daysInMonth,
    summaries: activeStaff.map((u) => {
      const recs = monthRows.filter((r) => r.userId === u.id);
      return {
        userId: u.id,
        name: u.name,
        role: u.role,
        presentDays: recs.filter((r) => r.status === 'PRESENT').length,
        lateDays: recs.filter((r) => r.status === 'LATE').length,
        halfDays: recs.filter((r) => r.status === 'HALF_DAY').length,
        absentDays: recs.filter((r) => r.status === 'ABSENT').length,
        onLeaveDays: recs.filter((r) => r.status === 'ON_LEAVE').length,
        missingCheckoutDays: recs.filter((r) => r.missingCheckout).length,
        totalWorkedMinutes: recs.reduce((sum, r) => sum + (r.workedMinutes || 0), 0),
      };
    }),
  };
}

function buildOwnerAnalytics(s, period = '12m') {
  const mult = period === '1m' ? 1 : period === '3m' ? 3 : period === '6m' ? 6 : 12;
  const paidBills = s.bills.filter((b) => b.status === 'PAID');
  const baselinePaidCount = 2;
  const baselinePaidRev = 3675; // initial mock PAID bills 700 (1176) + 699 (2499)
  const livePaidRev = paidBills.reduce((sum, b) => sum + Number(b.total || 0), 0);
  const livePaidCgst = paidBills.reduce((sum, b) => sum + Number(b.cgst || 0), 0);
  const livePaidSgst = paidBills.reduce((sum, b) => sum + Number(b.sgst || 0), 0);
  const liveDiscounts = paidBills.reduce((sum, b) => sum + Number(b.discount || 0), 0);
  const extraRev = Math.max(0, livePaidRev - baselinePaidRev);
  const extraBills = Math.max(0, paidBills.length - baselinePaidCount);

  const monthLabels = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthly = Array.from({ length: mult }, (_, i) => {
    const isLatest = i === mult - 1;
    const rev = 185000 + i * 14500 + (i % 3) * 9000 + (isLatest ? extraRev : 0);
    const prevRev = Math.round((185000 + i * 14500 + (i % 3) * 9000) * 0.88);
    const billsCount = 142 + i * 9 + (isLatest ? extraBills : 0);
    return {
      key: `2026-${String(((12 - mult + i) % 12) + 1).padStart(2, '0')}`,
      label: `${monthLabels[(12 - mult + i) % 12]} 2026`,
      revenue: formatMoney(rev),
      revenueNum: rev,
      prevRevenue: formatMoney(prevRev),
      prevRevenueNum: prevRev,
      paidBills: billsCount,
      avgBillValue: formatMoney(rev / billsCount),
      avgBillNum: Math.round(rev / billsCount),
      cgst: formatMoney(rev * 0.025 + (isLatest ? livePaidCgst - 91.88 : 0)),
      sgst: formatMoney(rev * 0.025 + (isLatest ? livePaidSgst - 91.88 : 0)),
      discount: formatMoney(billsCount * 22 + (isLatest ? liveDiscounts : 0)),
    };
  });

  const curRev = monthly.reduce((sum, m) => sum + m.revenueNum, 0);
  const prevRev = monthly.reduce((sum, m) => sum + m.prevRevenueNum, 0);
  const curBills = monthly.reduce((sum, m) => sum + m.paidBills, 0);
  const prevBills = Math.round(curBills * 0.91);

  const busyHours = Array.from({ length: 24 }, (_, h) => {
    const orders = h >= 12 && h <= 15 ? 38 + (h % 3) * 14 : h >= 19 && h <= 22 ? 64 + (h % 2) * 18 : h >= 10 && h <= 23 ? 12 : 0;
    return {
      hour: h,
      label: `${String(h).padStart(2, '0')}:00`,
      orders,
      revenue: formatMoney(orders * 920),
      revenueNum: orders * 920,
    };
  });

  const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const busiestDays = dayNames.map((day, dow) => {
    const orders = dow === 0 || dow === 6 ? 115 : dow === 5 ? 98 : 68 + dow * 4;
    return {
      dow,
      day,
      orders,
      revenue: formatMoney(orders * 1050),
      revenueNum: orders * 1050,
    };
  });

  const bestDishes = [
    { menuItemId: 5, name: 'Butter Chicken', orderCount: 182, quantitySold: 214, revenue: '98440.00', revenueNum: 98440 },
    { menuItemId: 6, name: 'Paneer Butter Masala', orderCount: 164, quantitySold: 192, revenue: '74880.00', revenueNum: 74880 },
    { menuItemId: 9, name: 'Garlic Naan', orderCount: 240, quantitySold: 540, revenue: '51300.00', revenueNum: 51300 },
    { menuItemId: 11, name: 'Hyderabadi Chicken Biryani', orderCount: 141, quantitySold: 168, revenue: '75600.00', revenueNum: 75600 },
  ];

  const worstDishes = [
    { menuItemId: 4, name: 'Mutton Seekh Kebab', orderCount: 14, quantitySold: 16, revenue: '7680.00', revenueNum: 7680 },
    { menuItemId: 8, name: 'Goan Prawn Curry', orderCount: 19, quantitySold: 22, revenue: '11880.00', revenueNum: 11880 },
  ];

  const waiterPerformance = s.staffUsers
    .filter((u) => u.role === 'WAITER')
    .map((w, i) => {
      const liveServed = s.orders.filter((o) => o.waiterId === w.id && o.status === 'SERVED').length;
      const liveBillRev = paidBills
        .filter((b) => b.waiterName === w.name)
        .reduce((sum, b) => sum + Number(b.total || 0), 0);
      const revNum = (285000 - i * 68000) + liveBillRev;
      return {
        waiterId: w.id,
        name: w.name,
        active: w.active,
        sessionsCount: (148 - i * 32) + s.tables.filter((t) => t.currentSession?.waiterId === w.id).length,
        servedOrders: (320 - i * 74) + liveServed,
        paidRevenue: formatMoney(revNum),
        paidRevenueNum: revNum,
        avgServiceMinutes: w.active ? Number((4.6 + i * 0.7).toFixed(1)) : null,
        timedOrdersCount: w.active ? 210 - i * 45 : 0,
      };
    });

  return {
    range: {
      period,
      label: `Last ${mult} month${mult > 1 ? 's' : ''}`,
      startDate: `${monthly[0].key}-01`,
      endDate: s.today,
    },
    summary: {
      totalRevenue: {
        current: formatMoney(curRev),
        previous: formatMoney(prevRev),
        delta: formatMoney(curRev - prevRev),
        percentChange: Number((((curRev - prevRev) / prevRev) * 100).toFixed(1)),
      },
      paidBillsCount: {
        current: curBills,
        previous: prevBills,
        delta: curBills - prevBills,
        percentChange: Number((((curBills - prevBills) / prevBills) * 100).toFixed(1)),
      },
      totalOrders: { current: curBills + 42, previous: prevBills + 30, delta: curBills - prevBills + 12, percentChange: 9.8 },
      avgBillValue: { current: formatMoney(curRev / curBills), previous: formatMoney(prevRev / prevBills), delta: '45.00', percentChange: 3.6 },
      feedbackCount: { current: 84 * mult, previous: 71 * mult, delta: 13 * mult, percentChange: 18.3 },
      avgRating: { current: 4.68, previous: 4.52, delta: 0.16, percentChange: 3.5 },
      occupiedTables: s.tables.filter((t) => t.status === 'OCCUPIED').length,
      activeStaff: s.staffUsers.filter((u) => u.active).length,
      totalCgst: formatMoney(curRev * 0.025),
      totalSgst: formatMoney(curRev * 0.025),
      totalDiscounts: formatMoney(curBills * 22 + liveDiscounts),
      liveTodayPaidRevenue: formatMoney(livePaidRev),
      liveTodayPaidBills: paidBills.length,
    },
    monthly,
    bestDishes,
    worstDishes,
    busyHours,
    busiestDays,
    busiestHour: busyHours[20],
    busiestDay: busiestDays[0],
    waiterPerformance,
    feedbackSummary: {
      totalCount: s.feedback.length,
      averageRating: '4.67',
      ratingDistribution: { 1: 0, 2: 0, 3: 0, 4: 1, 5: 2 },
    },
    feedbackItems: s.feedback,
  };
}

function buildReceptionistDashboard(s) {
  const formattedTables = s.tables.map((t) => {
    const sess = t.currentSession;
    if (!sess) return t;
    const sessOrders = s.orders.filter((o) => o.sessionId === sess.id);
    return {
      ...t,
      currentSession: {
        ...sess,
        orderSummary: {
          total: sessOrders.length,
          pendingApproval: sessOrders.filter((o) => o.status === 'PENDING_APPROVAL').length,
          waiting: sessOrders.filter((o) => o.status === 'WAITING').length,
          preparing: sessOrders.filter((o) => o.status === 'PREPARING').length,
          ready: sessOrders.filter((o) => o.status === 'READY').length,
          served: sessOrders.filter((o) => o.status === 'SERVED').length,
          cancelled: sessOrders.filter((o) => o.status === 'CANCELLED').length,
        },
      },
    };
  });

  const orderCounts = {
    PENDING_APPROVAL: s.orders.filter((o) => o.status === 'PENDING_APPROVAL').length,
    WAITING: s.orders.filter((o) => o.status === 'WAITING').length,
    PREPARING: s.orders.filter((o) => o.status === 'PREPARING').length,
    READY: s.orders.filter((o) => o.status === 'READY').length,
    SERVED: s.orders.filter((o) => o.status === 'SERVED').length,
    CANCELLED: s.orders.filter((o) => o.status === 'CANCELLED').length,
  };

  const todayAtt = buildAttendanceTodayResponse(s, new URLSearchParams());
  const waiters = s.staffUsers
    .filter((u) => u.role === 'WAITER' && u.active)
    .map((w) => {
      const attRow = todayAtt.staff.find((r) => r.userId === w.id);
      const assigned = formattedTables.filter((t) => t.currentSession?.waiterId === w.id);
      return {
        id: w.id,
        name: w.name,
        attendanceStatus: attRow?.status ?? null,
        onApprovedLeave: attRow?.status === 'ON_LEAVE',
        checkInAt: attRow?.checkInAt ?? null,
        checkOutAt: attRow?.checkOutAt ?? null,
        missingCheckout: Boolean(attRow?.missingCheckout),
        openTablesCount: assigned.length,
        pendingApprovalCount: assigned.reduce((acc, t) => acc + (t.currentSession?.orderSummary?.pendingApproval || 0), 0),
        readyOrdersCount: assigned.reduce((acc, t) => acc + (t.currentSession?.orderSummary?.ready || 0), 0),
        availableForAssignment: ['PRESENT', 'LATE', 'HALF_DAY'].includes(attRow?.status),
      };
    });

  const paidBills = s.bills.filter((b) => b.status === 'PAID');
  const paidRevenueNum = paidBills.reduce((sum, b) => sum + Number(b.total), 0);
  const recentPayments = paidBills.flatMap((b) =>
    (b.payments || []).map((p) => ({
      ...p,
      billNumber: b.billNumber,
      billStatus: b.status,
      tableNumber: b.tableNumber,
      guestName: b.guestName,
    }))
  );

  return {
    date: s.today,
    overview: {
      totalTables: formattedTables.length,
      availableTables: formattedTables.filter((t) => t.status === 'AVAILABLE').length,
      occupiedTables: formattedTables.filter((t) => t.status === 'OCCUPIED').length,
      inactiveTables: formattedTables.filter((t) => t.status === 'INACTIVE').length,
      awaitingBillTables: formattedTables.filter((t) => t.currentSession?.status === 'BILL_REQUESTED').length,
      awaitingApprovalTables: formattedTables.filter((t) => (t.currentSession?.orderSummary?.pendingApproval || 0) > 0).length,
      activeSessions: formattedTables.filter((t) => t.status === 'OCCUPIED').length,
      activeOrders: orderCounts.PENDING_APPROVAL + orderCounts.WAITING + orderCounts.PREPARING + orderCounts.READY,
      readyOrders: orderCounts.READY,
      pendingApprovalOrders: orderCounts.PENDING_APPROVAL,
      pendingWaiterAssignments: formattedTables.filter((t) => t.currentSession?.pendingWaiterAssignment).length,
      presentWaitersCount: waiters.filter((w) => w.availableForAssignment).length,
      missingCheckoutStaffCount: todayAtt.summary.missingCheckoutCount,
    },
    tables: formattedTables,
    waiters,
    orders: {
      counts: orderCounts,
      items: s.orders.map(formatOrder),
    },
    revenue: {
      todayPaidRevenue: formatMoney(paidRevenueNum),
      todayPaidCgst: formatMoney(paidRevenueNum * 0.025),
      todayPaidSgst: formatMoney(paidRevenueNum * 0.025),
      todayPaidBillsCount: paidBills.length,
      pendingBillsCount: s.bills.filter((b) => b.status === 'PENDING').length,
      todayCashCollected: formatMoney(paidRevenueNum),
      todayCashPaymentsCount: recentPayments.length,
      recentPayments,
    },
    feedback: {
      summary: {
        totalCount: s.feedback.length,
        averageRating: '4.67',
        ratingDistribution: { 1: 0, 2: 0, 3: 0, 4: 1, 5: 2 },
      },
      feedback: s.feedback,
    },
  };
}

export async function handleMockApiFetch(rawUrl, options = {}) {
  if (!isDevMockMode()) {
    throw makeMockError('Mock API handler called outside local dev mock mode.', 403);
  }

  const s = getStore();
  const actor = getActiveMockUser();
  const method = (options.method || 'GET').toUpperCase();
  const parsed = new URL(rawUrl, 'http://localhost:5173');
  const path = parsed.pathname;
  const params = parsed.searchParams;
  const body = parseBody(options);

  // Yield one microtask so callers see standard Promise behavior without artificial delay
  await Promise.resolve();

  // ---------- AUTH ----------
  if (path === '/api/auth/csrf') {
    return { success: true, csrfToken: 'dev-mock-csrf-token' };
  }
  if (path === '/api/auth/refresh') {
    return devMockBootstrap() || (() => { throw makeMockError('No mock session.', 401, 'REFRESH_MISSING'); })();
  }
  if (path === '/api/auth/login' && method === 'POST') {
    const idf = String(body.identifier || '').trim().toLowerCase();
    const matched =
      s.staffUsers.find(
        (u) =>
          u.active &&
          (u.email.toLowerCase() === idf || u.phone === idf || u.role.toLowerCase() === idf)
      ) || s.staffUsers[0];
    setStoredMockRole(matched.role, matched.id);
    return {
      success: true,
      requires2FA: false,
      requires2FASetup: false,
      mustEnrollTwoFactor: false,
      accessToken: `dev-mock-token-${matched.role.toLowerCase()}`,
      csrfToken: 'dev-mock-csrf-token',
      user: { ...matched },
    };
  }
  if (path === '/api/auth/logout' && method === 'POST') {
    devMockLogout();
    return { success: true };
  }
  if (path === '/api/auth/me' && method === 'GET') {
    if (!actor) throw makeMockError('Unauthorized', 401, 'UNAUTHORIZED');
    return { success: true, user: { ...actor } };
  }
  if (path === '/api/auth/2fa/setup' && method === 'POST') {
    const svg = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160"><rect width="160" height="160" fill="%23ffffff"/><rect x="20" y="20" width="40" height="40" fill="%23111"/><rect x="100" y="20" width="40" height="40" fill="%23111"/><rect x="20" y="100" width="40" height="40" fill="%23111"/><rect x="70" y="70" width="20" height="20" fill="%23b45309"/></svg>';
    return {
      qrDataUrl: svg,
      qrCodeDataUrl: svg,
      manualEntryKey: 'MOCKDEV2FASECRET1234',
      secret: 'MOCKDEV2FASECRET1234',
      expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
    };
  }
  if (path.startsWith('/api/auth/')) {
    return { success: true, message: 'Action simulated in local dev mock mode.', user: actor ? { ...actor } : null };
  }

  // ---------- ORDERS ----------
  if (path === '/api/orders/pending' && method === 'GET') {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST', 'WAITER']);
    const pending = s.orders.filter((o) => o.status === 'PENDING_APPROVAL');
    const scoped = actor.role === 'WAITER' ? pending.filter((o) => o.waiterId === actor.id) : pending;
    return { orders: scoped.map(formatOrder) };
  }
  if (path === '/api/orders/kitchen' && method === 'GET') {
    requireRoles(actor, ['CHEF']);
    return {
      waiting: s.orders.filter((o) => o.status === 'WAITING').map(formatOrder),
      preparing: s.orders.filter((o) => o.status === 'PREPARING').map(formatOrder),
      ready: s.orders.filter((o) => o.status === 'READY').map(formatOrder),
    };
  }
  if (path === '/api/orders/waiter' && method === 'GET') {
    requireRoles(actor, ['WAITER']);
    const uid = actor.id;
    const assignedTables = s.tables.filter((t) => t.currentSession?.waiterId === uid);
    const tablesData = assignedTables.map((t) => {
      const tableOrders = s.orders.filter((o) => o.sessionId === t.currentSession.id && o.status !== 'CANCELLED').map(formatOrder);
      return {
        sessionId: t.currentSession.id,
        sessionStatus: t.currentSession.status,
        tableId: t.id,
        tableNumber: t.number,
        tableLabel: t.label,
        seats: t.seats,
        guestName: t.currentSession.guestName,
        openedAt: t.currentSession.openedAt,
        billRequested: t.currentSession.status === 'BILL_REQUESTED',
        activeOrderCount: tableOrders.filter((o) => o.status !== 'SERVED').length,
        readyOrderCount: tableOrders.filter((o) => o.status === 'READY').length,
        pendingApprovalCount: tableOrders.filter((o) => o.status === 'PENDING_APPROVAL').length,
        orders: tableOrders,
      };
    });
    const readyOrders = s.orders.filter((o) => o.waiterId === uid && o.status === 'READY').map(formatOrder);
    return {
      tables: tablesData,
      readyOrders,
      recentAlerts: [
        { id: 'al-1', type: 'BILL_REQUESTED', tableNumber: 3, at: new Date(Date.now() - 8 * 60000).toISOString() },
        { id: 'al-2', type: 'CALL_WAITER', tableNumber: 1, note: 'Extra water', at: new Date(Date.now() - 14 * 60000).toISOString() },
      ],
    };
  }

  let match = path.match(/^\/api\/orders\/(\d+)\/(approve|reject|cancel|start-preparing|mark-ready|mark-served)$/);
  if (match && method === 'POST') {
    const orderId = Number(match[1]);
    const action = match[2];
    if (action === 'approve' || action === 'reject') requireRoles(actor, ['OWNER', 'RECEPTIONIST', 'WAITER']);
    else if (action === 'cancel') requireRoles(actor, ['OWNER', 'RECEPTIONIST']);
    else if (action === 'start-preparing' || action === 'mark-ready') requireRoles(actor, ['CHEF']);
    else if (action === 'mark-served') requireRoles(actor, ['WAITER']);

    const order = s.orders.find((o) => o.id === orderId);
    if (!order) throw makeMockError('Order not found.', 404, 'ORDER_NOT_FOUND');

    if (actor.role === 'WAITER' && order.waiterId !== actor.id) {
      throw makeMockError('You can only act on orders assigned to your tables.', 403, 'WAITER_FORBIDDEN');
    }

    const validFromMap = {
      approve: ['PENDING_APPROVAL'],
      reject: ['PENDING_APPROVAL'],
      cancel: ['PENDING_APPROVAL', 'WAITING'],
      'start-preparing': ['WAITING'],
      'mark-ready': ['PREPARING'],
      'mark-served': ['READY'],
    };
    const allowedFrom = validFromMap[action];
    if (!allowedFrom.includes(order.status)) {
      throw makeMockError(
        `Cannot ${action} order from "${STATUS_LABELS[order.status] || order.status}".`,
        409,
        'INVALID_STATUS_TRANSITION'
      );
    }

    const statusMap = {
      approve: 'WAITING',
      reject: 'CANCELLED',
      cancel: 'CANCELLED',
      'start-preparing': 'PREPARING',
      'mark-ready': 'READY',
      'mark-served': 'SERVED',
    };

    if (action === 'start-preparing') {
      deductOrderRecipeStock(s, order, actor);
    }
    if ((action === 'cancel' || action === 'reject') && order.stockDeducted) {
      reverseOrderRecipeStock(s, order, actor, body.reason);
    }

    order.status = statusMap[action];
    if (body.reason) order.cancelReason = body.reason;
    order.updatedAt = new Date().toISOString();
    return { success: true, order: formatOrder(order) };
  }

  // ---------- TABLES & SESSIONS ----------
  if (path === '/api/tables/waiters/eligible' && method === 'GET') {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST']);
    const dash = buildReceptionistDashboard(s);
    return { waiters: dash.waiters };
  }
  if (path === '/api/tables' && method === 'GET') {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST', 'WAITER']);
    const includeInactive = params.get('includeInactive') === 'true';
    let tablesList = includeInactive ? s.tables : s.tables.filter((t) => t.active);
    if (actor.role === 'WAITER') {
      tablesList = tablesList.filter((t) => t.currentSession?.waiterId === actor.id);
    }
    return { tables: tablesList };
  }
  if (path === '/api/tables' && method === 'POST') {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST']);
    const dup = s.tables.find((t) => t.number === Number(body.number));
    if (dup) throw makeMockError(`Table #${body.number} already exists.`, 409, 'TABLE_EXISTS');
    const newId = ++s.nextId;
    const table = {
      id: newId,
      number: Number(body.number),
      label: body.label || null,
      seats: Number(body.seats) || 4,
      active: true,
      qrToken: `mock-qr-table-${newId}`,
      qrVersion: 1,
      status: 'AVAILABLE',
      currentSession: null,
    };
    s.tables.push(table);
    return { success: true, table };
  }
  match = path.match(/^\/api\/tables\/(\d+)$/);
  if (match && method === 'PATCH') {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST']);
    const t = s.tables.find((x) => x.id === Number(match[1]));
    if (!t) throw makeMockError('Table not found.', 404);
    if (body.number !== undefined) t.number = Number(body.number);
    if (body.label !== undefined) t.label = body.label;
    if (body.seats !== undefined) t.seats = Number(body.seats);
    return { success: true, table: t };
  }
  match = path.match(/^\/api\/tables\/(\d+)\/status$/);
  if (match && method === 'PATCH') {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST']);
    const t = s.tables.find((x) => x.id === Number(match[1]));
    if (!t) throw makeMockError('Table not found.', 404);
    t.active = Boolean(body.active);
    t.status = !t.active ? 'INACTIVE' : t.currentSession ? 'OCCUPIED' : 'AVAILABLE';
    return { success: true, table: t };
  }
  match = path.match(/^\/api\/tables\/(\d+)\/qr(?:\/regenerate)?$/);
  if (match) {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST']);
    const t = s.tables.find((x) => x.id === Number(match[1]));
    if (!t) throw makeMockError('Table not found.', 404);
    if (path.endsWith('/regenerate')) t.qrVersion += 1;
    const qrSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180" viewBox="0 0 180 180"><rect width="180" height="180" fill="#ffffff"/><rect x="16" y="16" width="44" height="44" fill="#1c1917"/><rect x="120" y="16" width="44" height="44" fill="#1c1917"/><rect x="16" y="120" width="44" height="44" fill="#1c1917"/><text x="90" y="96" text-anchor="middle" font-size="14" font-family="sans-serif" fill="#b45309">Table ${t.number}</text></svg>`;
    return {
      qr: {
        tableId: t.id,
        tableNumber: t.number,
        label: t.label,
        seats: t.seats,
        restaurantName: s.settings.restaurantName,
        qrVersion: t.qrVersion,
        guestUrl: `http://localhost:5173/t/${t.qrToken}`,
        qrDataUrl: `data:image/svg+xml;utf8,${encodeURIComponent(qrSvg)}`,
        qrSvgDataUrl: `data:image/svg+xml;utf8,${encodeURIComponent(qrSvg)}`,
      },
    };
  }
  match = path.match(/^\/api\/sessions\/(\d+)\/(assign-waiter|transfer|close)$/);
  if (match && method === 'POST') {
    const sessionId = Number(match[1]);
    const action = match[2];
    if (action === 'assign-waiter' || action === 'transfer') {
      requireRoles(actor, ['OWNER', 'RECEPTIONIST']);
    } else {
      requireRoles(actor, ['OWNER', 'RECEPTIONIST', 'WAITER']);
    }

    const table = s.tables.find((t) => t.currentSession?.id === sessionId);
    if (!table) throw makeMockError('Session not found.', 404);

    if (action === 'assign-waiter') {
      const waiter = s.staffUsers.find((u) => u.id === Number(body.waiterId) && u.role === 'WAITER' && u.active);
      if (!waiter) throw makeMockError('Eligible active waiter not found.', 404);
      const todayAtt = buildAttendanceTodayResponse(s, new URLSearchParams());
      const attRow = todayAtt.staff.find((r) => r.userId === waiter.id);
      if (attRow && !['PRESENT', 'LATE', 'HALF_DAY'].includes(attRow.status) && !body.overrideAttendance) {
        throw makeMockError(`${waiter.name} is not checked in today (${attRow.status || 'UNMARKED'}).`, 409, 'WAITER_NOT_ON_SHIFT');
      }
      table.currentSession.waiterId = waiter.id;
      table.currentSession.waiterName = waiter.name;
      table.currentSession.pendingWaiterAssignment = false;
      for (const o of s.orders) {
        if (o.sessionId === sessionId) {
          o.waiterId = waiter.id;
          o.waiterName = waiter.name;
        }
      }
      return { success: true, session: { ...table.currentSession } };
    }
    if (action === 'transfer') {
      const target = s.tables.find((t) => t.id === Number(body.targetTableId));
      if (!target || !target.active || target.status !== 'AVAILABLE' || target.currentSession) {
        throw makeMockError('Target table is not available.', 409, 'TARGET_TABLE_UNAVAILABLE');
      }
      if (target.id === table.id) {
        throw makeMockError('Cannot transfer a table to itself.', 400);
      }
      target.currentSession = { ...table.currentSession };
      target.status = 'OCCUPIED';
      table.currentSession = null;
      table.status = table.active ? 'AVAILABLE' : 'INACTIVE';
      for (const o of s.orders) {
        if (o.sessionId === sessionId) {
          o.tableId = target.id;
          o.tableNumber = target.number;
        }
      }
      for (const b of s.bills) {
        if (b.sessionId === sessionId) {
          b.tableId = target.id;
          b.tableNumber = target.number;
        }
      }
      return { success: true, toTableNumber: target.number };
    }
    if (action === 'close') {
      if (actor.role === 'WAITER' && table.currentSession.waiterId !== actor.id) {
        throw makeMockError('Waiters can only close their own assigned tables.', 403, 'WAITER_FORBIDDEN');
      }
      const sessBill = s.bills.find((b) => b.sessionId === sessionId);
      const sessOrders = s.orders.filter((o) => o.sessionId === sessionId && o.status !== 'CANCELLED');
      const isAbandoned = Boolean(body.abandoned);
      if (!isAbandoned) {
        if (sessBill && sessBill.status !== 'PAID') {
          throw makeMockError('Cannot close session while bill payment is pending.', 409, 'BILL_UNPAID');
        }
        if (!sessBill && sessOrders.some((o) => o.status === 'SERVED')) {
          throw makeMockError('Cannot close session with unbilled served orders. Generate and settle the bill or mark abandoned.', 409, 'UNBILLED_ORDERS');
        }
        if (sessOrders.some((o) => ['PENDING_APPROVAL', 'WAITING', 'PREPARING', 'READY'].includes(o.status))) {
          throw makeMockError('Cannot close session while active orders are still open.', 409, 'ACTIVE_ORDERS_OPEN');
        }
      }
      const cancelledOrderIds = [];
      const preservedUnpaidOrderIds = [];
      for (const o of sessOrders) {
        if (['PENDING_APPROVAL', 'WAITING'].includes(o.status)) {
          o.status = 'CANCELLED';
          o.cancelReason = body.reason || 'Session closed';
          cancelledOrderIds.push(o.id);
        } else if (!sessBill || sessBill.status !== 'PAID') {
          preservedUnpaidOrderIds.push(o.id);
        }
      }
      if (isAbandoned) {
        s.abandonedSessions.unshift({
          id: sessionId,
          tableId: table.id,
          tableNumber: table.number,
          tableLabel: table.label,
          guestName: table.currentSession.guestName,
          waiterName: table.currentSession.waiterName,
          closedAt: new Date().toISOString(),
          closedBy: { id: actor.id, name: actor.name, role: actor.role },
          reason: body.reason || 'Closed as abandoned',
          bill: sessBill ? { id: sessBill.id, billNumber: sessBill.billNumber, status: sessBill.status, total: sessBill.total } : null,
          unpaidOrderCount: preservedUnpaidOrderIds.length,
          unpaidEstimate: formatMoney(
            sessOrders.reduce((sum, o) => sum + o.items.reduce((s2, it) => s2 + Number(it.unitPrice) * it.quantity, 0), 0)
          ),
          orders: sessOrders,
        });
      }
      table.currentSession = null;
      table.status = table.active ? 'AVAILABLE' : 'INACTIVE';
      return { success: true, session: { id: sessionId, preservedUnpaidOrderIds, cancelledOrderIds } };
    }
  }

  // ---------- MENU ----------
  if (path === '/api/menu/public/restaurant' && method === 'GET') {
    return { restaurant: s.settings };
  }
  if (path === '/api/menu/categories' && method === 'GET') {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST', 'CHEF', 'WAITER']);
    return { categories: s.categories };
  }
  if (path === '/api/menu/categories' && method === 'POST') {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST']);
    const cat = { id: ++s.nextId, name: body.name, description: body.description || '', sortOrder: Number(body.sortOrder) || 0, active: true, itemCount: 0 };
    s.categories.push(cat);
    return { success: true, category: cat };
  }
  match = path.match(/^\/api\/menu\/categories\/(\d+)(?:\/status)?$/);
  if (match && method === 'PATCH') {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST']);
    const cat = s.categories.find((c) => c.id === Number(match[1]));
    if (!cat) throw makeMockError('Category not found.', 404);
    Object.assign(cat, body);
    return { success: true, category: cat };
  }
  if (path === '/api/menu/items' && method === 'GET') {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST', 'CHEF', 'WAITER']);
    const search = (params.get('search') || '').trim().toLowerCase();
    const catId = params.get('categoryId');
    const isVeg = params.get('isVeg');
    const avail = params.get('available');
    const active = params.get('active');
    const filtered = s.menuItems.filter((it) => {
      if (search && !it.name.toLowerCase().includes(search)) return false;
      if (catId && String(it.categoryId) !== catId) return false;
      if (isVeg === 'true' && !it.isVeg) return false;
      if (isVeg === 'false' && it.isVeg) return false;
      if (avail === 'true' && !it.available) return false;
      if (avail === 'false' && it.available) return false;
      if (active === 'true' && !it.active) return false;
      if (active === 'false' && it.active) return false;
      return true;
    });
    const paged = paginate(filtered, params.get('page'), params.get('limit'), 15);
    return { items: paged.items, pagination: paged.pagination };
  }
  if (path === '/api/menu/items' && method === 'POST') {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST']);
    const cat = s.categories.find((c) => c.id === Number(body.categoryId));
    const item = {
      id: ++s.nextId,
      categoryId: Number(body.categoryId),
      categoryName: cat?.name || 'Menu',
      name: body.name,
      description: body.description || '',
      price: formatMoney(body.price),
      isVeg: Boolean(body.isVeg),
      available: body.available !== false,
      active: true,
      imageUrl: body.imageUrl || '/images/menu/butter-chicken.png',
    };
    s.menuItems.push(item);
    return { success: true, item };
  }
  match = path.match(/^\/api\/menu\/items\/(\d+)(?:\/(availability|status))?$/);
  if (match && method === 'PATCH') {
    const sub = match[2];
    if (sub === 'availability') requireRoles(actor, ['OWNER', 'RECEPTIONIST', 'CHEF']);
    else requireRoles(actor, ['OWNER', 'RECEPTIONIST']);
    const item = s.menuItems.find((i) => i.id === Number(match[1]));
    if (!item) throw makeMockError('Menu item not found.', 404);
    Object.assign(item, body);
    if (body.price !== undefined) item.price = formatMoney(body.price);
    return { success: true, item };
  }

  // ---------- BILLING & FEEDBACK ----------
  if (path === '/api/bills' && method === 'GET') {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST', 'WAITER']);
    const scopedBills = actor.role === 'WAITER'
      ? s.bills.filter((b) => b.waiterName === actor.name)
      : s.bills;
    const billRequests = s.tables
      .filter((t) => {
        if (!t.currentSession || t.currentSession.status !== 'BILL_REQUESTED' || t.currentSession.bill) return false;
        return actor.role !== 'WAITER' || t.currentSession.waiterId === actor.id;
      })
      .map((t) => ({
        sessionId: t.currentSession.id,
        tableId: t.id,
        tableNumber: t.number,
        guestName: t.currentSession.guestName,
        waiterName: t.currentSession.waiterName,
      }));
    const paidBills = scopedBills.filter((b) => b.status === 'PAID');
    const pendingBills = scopedBills.filter((b) => b.status === 'PENDING');
    return {
      bills: scopedBills,
      billRequests,
      summary: {
        paidBillCount: paidBills.length,
        pendingBillCount: pendingBills.length,
        paidRevenue: formatMoney(paidBills.reduce((sum, b) => sum + Number(b.total), 0)),
        totalCgst: formatMoney(paidBills.reduce((sum, b) => sum + Number(b.cgst), 0)),
        totalSgst: formatMoney(paidBills.reduce((sum, b) => sum + Number(b.sgst), 0)),
      },
    };
  }
  match = path.match(/^\/api\/bills\/(\d+)$/);
  if (match && method === 'GET') {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST', 'WAITER']);
    const bill = s.bills.find((b) => b.id === Number(match[1]));
    if (!bill) throw makeMockError('Bill not found.', 404);
    return { bill };
  }
  match = path.match(/^\/api\/bills\/session\/(\d+)\/generate$/);
  if (match && method === 'POST') {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST', 'WAITER']);
    const sessionId = Number(match[1]);
    const table = s.tables.find((t) => t.currentSession?.id === sessionId);
    if (!table) throw makeMockError('Session not found.', 404);
    if (actor.role === 'WAITER' && table.currentSession.waiterId !== actor.id) {
      throw makeMockError('Waiters can only generate bills for their own tables.', 403, 'WAITER_FORBIDDEN');
    }
    const existingBill = s.bills.find((b) => b.sessionId === sessionId);
    if (existingBill) {
      throw makeMockError('A bill has already been generated for this session.', 409, 'BILL_ALREADY_EXISTS');
    }
    const servedOrders = s.orders.filter((o) => o.sessionId === sessionId && o.status === 'SERVED');
    if (servedOrders.length === 0) {
      throw makeMockError('At least one served order is required before generating a bill.', 409, 'NO_SERVED_ORDERS');
    }
    const subtotalPaise = servedOrders.reduce(
      (sum, o) => sum + o.items.reduce((isum, it) => isum + Math.round(Number(it.unitPrice) * 100) * it.quantity, 0),
      0
    );
    const discountPaise = Math.round(Number(body.discount || 0) * 100);
    if (discountPaise < 0 || discountPaise > subtotalPaise) {
      throw makeMockError('Discount cannot exceed subtotal or be negative.', 400);
    }
    const netPaise = Math.max(0, subtotalPaise - discountPaise);
    const gstRate = Number(s.settings.gstRate || 5);
    const totalGstPaise = Math.round((netPaise * gstRate) / 100);
    const cgstPaise = Math.floor(totalGstPaise / 2);
    const sgstPaise = totalGstPaise - cgstPaise;
    const totalPaise = netPaise + totalGstPaise;

    const billId = ++s.nextId;
    const bill = {
      id: billId,
      billNumber: `SC-2026-0${billId}`,
      sessionId,
      tableId: table.id,
      tableNumber: table.number,
      guestName: table.currentSession.guestName,
      waiterName: table.currentSession.waiterName,
      status: 'PENDING',
      subtotal: formatMoney(subtotalPaise / 100),
      discount: formatMoney(discountPaise / 100),
      discountReason: body.discountReason || null,
      cgst: formatMoney(cgstPaise / 100),
      sgst: formatMoney(sgstPaise / 100),
      serviceCharge: '0.00',
      total: formatMoney(totalPaise / 100),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      payments: [],
    };
    s.bills.unshift(bill);
    table.currentSession.bill = { id: bill.id, billNumber: bill.billNumber, status: bill.status, total: bill.total };
    return { success: true, bill };
  }
  match = path.match(/^\/api\/bills\/(\d+)\/pay$/);
  if (match && method === 'POST') {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST', 'WAITER']);
    const bill = s.bills.find((b) => b.id === Number(match[1]));
    if (!bill) throw makeMockError('Bill not found.', 404);
    const idemKey = body.idempotencyKey ? String(body.idempotencyKey) : null;
    if (idemKey && s.idempotency.payments[idemKey]) {
      return { success: true, duplicate: true, bill, payment: s.idempotency.payments[idemKey] };
    }
    if (bill.status === 'PAID') {
      throw makeMockError('This bill has already been paid.', 409, 'BILL_ALREADY_PAID');
    }
    const received = Number(body.amountReceived || bill.total);
    const total = Number(bill.total);
    if (received < total) throw makeMockError('Amount received is less than bill total.', 400);
    bill.status = 'PAID';
    bill.updatedAt = new Date().toISOString();
    const payment = {
      id: ++s.nextId,
      referenceNumber: `CASH-MOCK-${bill.id}`,
      method: body.method || 'CASH',
      amount: bill.total,
      amountReceived: formatMoney(received),
      changeReturned: formatMoney(received - total),
      receivedByName: actor.name,
      createdAt: new Date().toISOString(),
    };
    bill.payments = [payment];
    if (idemKey) s.idempotency.payments[idemKey] = payment;
    const table = s.tables.find((t) => t.currentSession?.id === bill.sessionId);
    if (table?.currentSession?.bill) table.currentSession.bill.status = 'PAID';
    s.auditLogs.unshift({
      id: ++s.nextId,
      userId: actor.id,
      userName: actor.name,
      userRole: actor.role,
      action: 'BILL_PAYMENT_CASH',
      entity: 'bills',
      entityId: String(bill.id),
      oldValue: { status: 'PENDING' },
      newValue: { status: 'PAID', amount: bill.total },
      ipAddress: '127.0.0.1',
      createdAt: new Date().toISOString(),
    });
    return { success: true, duplicate: false, bill, payment };
  }
  if (path === '/api/feedback' && method === 'GET') {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST']);
    return {
      summary: { totalCount: s.feedback.length, averageRating: '4.67', ratingDistribution: { 1: 0, 2: 0, 3: 0, 4: 1, 5: 2 } },
      feedback: s.feedback,
    };
  }

  // ---------- RECEPTIONIST ----------
  if (path === '/api/receptionist/dashboard' && method === 'GET') {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST']);
    return buildReceptionistDashboard(s);
  }

  // ---------- OWNER & EMPLOYEES ----------
  if (path.startsWith('/api/owner/')) {
    requireRoles(actor, ['OWNER']);
  }
  if ((path === '/api/owner/analytics' || path === '/api/owner/dashboard') && method === 'GET') {
    return buildOwnerAnalytics(s, params.get('period') || '12m');
  }
  if (path === '/api/owner/settings') {
    if (method === 'GET') return { settings: s.settings };
    if (method === 'PATCH') {
      const prev = { gstRate: s.settings.gstRate, serviceChargeRate: s.settings.serviceChargeRate };
      Object.assign(s.settings, body, { updatedAt: new Date().toISOString() });
      s.auditLogs.unshift({
        id: ++s.nextId,
        userId: actor.id,
        userName: actor.name,
        userRole: actor.role,
        action: 'SETTINGS_UPDATED',
        entity: 'settings',
        entityId: '1',
        oldValue: prev,
        newValue: body,
        ipAddress: '127.0.0.1',
        createdAt: new Date().toISOString(),
      });
      return { success: true, settings: s.settings };
    }
  }
  if (path === '/api/owner/abandoned-sessions' && method === 'GET') {
    return { sessions: s.abandonedSessions };
  }
  if (path === '/api/owner/audit-logs' && method === 'GET') {
    const paged = paginate(s.auditLogs, params.get('page'), params.get('limit'), 25);
    return {
      logs: paged.items,
      pagination: paged.pagination,
      filterOptions: {
        actions: [...new Set(s.auditLogs.map((l) => l.action))],
        entities: [...new Set(s.auditLogs.map((l) => l.entity))],
        staff: s.staffUsers.map((u) => ({ id: u.id, name: u.name, role: u.role })),
      },
    };
  }
  if (path === '/api/owner/employees' && method === 'GET') {
    const q = (params.get('q') || '').trim().toLowerCase();
    const role = params.get('role');
    const status = params.get('status');
    const filtered = s.staffUsers.filter((u) => {
      if (q && !u.name.toLowerCase().includes(q) && !u.email.toLowerCase().includes(q)) return false;
      if (role && u.role !== role) return false;
      if (status && u.employmentStatus !== status) return false;
      return true;
    });
    const paged = paginate(filtered, params.get('page'), params.get('limit'), 20);
    return { employees: paged.items, pagination: paged.pagination };
  }
  if (path === '/api/owner/employees' && method === 'POST') {
    const normalizedEmail = String(body.email || '').trim().toLowerCase();
    if (s.staffUsers.some((u) => u.email.toLowerCase() === normalizedEmail)) {
      throw makeMockError('An employee with this email already exists.', 409, 'EMPLOYEE_EMAIL_EXISTS');
    }
    const emp = {
      id: ++s.nextId,
      name: body.name,
      email: normalizedEmail || `staff${s.nextId}@spicecourtyard.local`,
      phone: body.phone,
      role: body.role || 'WAITER',
      active: true,
      employmentStatus: 'ACTIVE',
      joinedOn: body.joinedOn || s.today,
      shift: body.shift || 'Day',
      salary: body.salary ? formatMoney(body.salary) : null,
      twoFactorEnabled: false,
      mustEnrollTwoFactor: false,
      remainingRecoveryCodes: 0,
      createdAt: new Date().toISOString(),
    };
    s.staffUsers.push(emp);
    return { success: true, employee: emp };
  }
  match = path.match(/^\/api\/owner\/employees\/(\d+)(?:\/(status|reset-2fa|require-2fa))?$/);
  if (match) {
    const emp = s.staffUsers.find((u) => u.id === Number(match[1]));
    if (!emp) throw makeMockError('Employee not found.', 404);
    const sub = match[2];
    if (method === 'GET' && !sub) return { employee: emp };
    if (method === 'PATCH' && !sub) {
      Object.assign(emp, body);
      return { success: true, employee: emp };
    }
    if (method === 'PATCH' && sub === 'status') {
      emp.employmentStatus = body.status;
      emp.active = body.status === 'ACTIVE';
      return { success: true, employee: emp };
    }
    if (method === 'POST' && sub === 'reset-2fa') {
      emp.twoFactorEnabled = false;
      emp.mustEnrollTwoFactor = true;
      return { success: true, employee: emp };
    }
    if (method === 'POST' && sub === 'require-2fa') {
      emp.mustEnrollTwoFactor = true;
      return { success: true, employee: emp };
    }
  }

  // ---------- ATTENDANCE & LEAVES ----------
  if (path === '/api/attendance/me' && method === 'GET') {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST', 'CHEF', 'WAITER']);
    const uid = actor.id;
    const recs = s.attendanceRecords.filter((r) => r.userId === uid);
    const paged = paginate(recs, params.get('page'), params.get('limit'), 31);
    return {
      records: paged.items,
      pagination: paged.pagination,
      summary: {
        presentDays: recs.filter((r) => r.status === 'PRESENT').length,
        lateDays: recs.filter((r) => r.status === 'LATE').length,
        halfDays: recs.filter((r) => r.status === 'HALF_DAY').length,
        absentDays: recs.filter((r) => r.status === 'ABSENT').length,
        onLeaveDays: recs.filter((r) => r.status === 'ON_LEAVE').length,
        totalWorkedMinutes: recs.reduce((sum, r) => sum + (r.workedMinutes || 0), 0),
      },
    };
  }
  if ((path === '/api/attendance/me/check-in' || path === '/api/attendance/check-in') && method === 'POST') {
    const isMe = path.includes('/me/');
    if (isMe) requireRoles(actor, ['OWNER', 'RECEPTIONIST', 'CHEF', 'WAITER']);
    else requireRoles(actor, ['OWNER', 'RECEPTIONIST']);
    const uid = isMe ? actor.id : Number(body.userId);
    const u = s.staffUsers.find((x) => x.id === uid && x.active);
    if (!u) throw makeMockError('Active staff member not found.', 404);
    const existing = s.attendanceRecords.find((r) => r.userId === uid && r.date === s.today);
    if (existing) {
      if (existing.status === 'ON_LEAVE') {
        throw makeMockError(`${u.name} is on approved leave today.`, 409, 'ON_APPROVED_LEAVE');
      }
      throw makeMockError(`${u.name} has already checked in today.`, 409, 'ALREADY_CHECKED_IN');
    }
    const rec = {
      id: ++s.nextId,
      userId: u.id,
      userName: u.name,
      userRole: u.role,
      date: s.today,
      status: body.status === 'LATE' ? 'LATE' : 'PRESENT',
      checkInAt: new Date().toISOString(),
      checkOutAt: null,
      workedMinutes: 1,
      missingCheckout: true,
      fromApprovedLeave: false,
      correctionReason: null,
    };
    s.attendanceRecords.unshift(rec);
    return { success: true, record: rec };
  }
  if ((path === '/api/attendance/me/check-out' || path === '/api/attendance/check-out') && method === 'POST') {
    const isMe = path.includes('/me/');
    if (isMe) requireRoles(actor, ['OWNER', 'RECEPTIONIST', 'CHEF', 'WAITER']);
    else requireRoles(actor, ['OWNER', 'RECEPTIONIST']);
    const uid = isMe ? actor.id : Number(body.userId);
    const rec = s.attendanceRecords.find((r) => r.userId === uid && r.date === s.today);
    if (!rec || !rec.checkInAt) {
      throw makeMockError('No active check-in found for today.', 409, 'NOT_CHECKED_IN');
    }
    if (rec.checkOutAt) {
      throw makeMockError('Already checked out for today.', 409, 'ALREADY_CHECKED_OUT');
    }
    rec.checkOutAt = new Date().toISOString();
    rec.missingCheckout = false;
    const elapsedMins = Math.max(1, Math.round((Date.now() - new Date(rec.checkInAt).getTime()) / 60000));
    rec.workedMinutes = Math.max(rec.workedMinutes || 0, elapsedMins);
    return { success: true, record: rec };
  }
  if (path === '/api/attendance/today' && method === 'GET') {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST']);
    return buildAttendanceTodayResponse(s, params);
  }
  if (path === '/api/attendance/summary' && method === 'GET') {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST']);
    return buildMonthlyAttendanceSummary(s, params.get('month'));
  }
  if (path === '/api/attendance' && method === 'GET') {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST']);
    const uid = params.get('userId');
    const role = params.get('role');
    const status = params.get('status');
    const filtered = s.attendanceRecords.filter((r) => {
      if (uid && String(r.userId) !== uid) return false;
      if (role && r.userRole !== role) return false;
      if (status && r.status !== status) return false;
      return true;
    });
    const paged = paginate(filtered, params.get('page'), params.get('limit'), 30);
    return { records: paged.items, pagination: paged.pagination };
  }
  if (path === '/api/attendance' && method === 'POST') {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST']);
    const uid = Number(body.userId);
    const u = s.staffUsers.find((x) => x.id === uid);
    if (!u) throw makeMockError('Staff member not found.', 404);
    const existing = s.attendanceRecords.find((r) => r.userId === uid && r.date === (body.date || s.today));
    if (existing) {
      throw makeMockError('Attendance record already exists for that date. Use correction instead.', 409, 'ATTENDANCE_EXISTS');
    }
    const rec = {
      id: ++s.nextId,
      userId: uid,
      userName: u.name,
      userRole: u.role,
      date: body.date || s.today,
      status: body.status || 'PRESENT',
      checkInAt: body.checkInAt ? new Date().toISOString() : null,
      checkOutAt: body.checkOutAt ? new Date().toISOString() : null,
      workedMinutes: 0,
      missingCheckout: Boolean(body.checkInAt && !body.checkOutAt),
      fromApprovedLeave: false,
      correctionReason: null,
    };
    s.attendanceRecords.unshift(rec);
    return { success: true, record: rec };
  }
  match = path.match(/^\/api\/attendance\/(\d+)\/correct$/);
  if (match && method === 'PATCH') {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST']);
    const rec = s.attendanceRecords.find((r) => r.id === Number(match[1]));
    if (!rec) throw makeMockError('Attendance record not found.', 404);
    if (body.status) rec.status = body.status;
    rec.correctionReason = body.reason || 'Corrected';
    return { success: true, record: rec };
  }

  if (path === '/api/leaves/me' && method === 'GET') {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST', 'CHEF', 'WAITER']);
    const uid = actor.id;
    const filtered = s.leaveRequests.filter((l) => l.userId === uid);
    const paged = paginate(filtered, params.get('page'), params.get('limit'), 20);
    return { leaves: paged.items, pagination: paged.pagination };
  }
  if (path === '/api/leaves' && method === 'GET') {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST']);
    const uid = params.get('userId');
    const status = params.get('status');
    const filtered = s.leaveRequests.filter((l) => {
      if (uid && String(l.userId) !== uid) return false;
      if (status && l.status !== status) return false;
      return true;
    });
    const paged = paginate(filtered, params.get('page'), params.get('limit'), 20);
    return { leaves: paged.items, pagination: paged.pagination };
  }
  if (path === '/api/leaves' && method === 'POST') {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST', 'CHEF', 'WAITER']);
    const leave = {
      id: ++s.nextId,
      userId: actor.id,
      userName: actor.name,
      userRole: actor.role,
      type: body.type || 'CASUAL',
      status: 'PENDING',
      startDate: body.startDate || s.today,
      endDate: body.endDate || body.startDate || s.today,
      totalDays: 1,
      reason: body.reason || '',
      rejectionReason: null,
      reviewedByName: null,
      reviewedAt: null,
      createdAt: new Date().toISOString(),
    };
    s.leaveRequests.unshift(leave);
    return { success: true, leave };
  }
  match = path.match(/^\/api\/leaves\/(\d+)\/(approve|reject|cancel)$/);
  if (match && method === 'POST') {
    const action = match[2];
    if (action === 'approve' || action === 'reject') requireRoles(actor, ['OWNER', 'RECEPTIONIST']);
    else requireRoles(actor, ['OWNER', 'RECEPTIONIST', 'CHEF', 'WAITER']);
    const lv = s.leaveRequests.find((l) => l.id === Number(match[1]));
    if (!lv) throw makeMockError('Leave request not found.', 404);
    if ((action === 'approve' || action === 'reject') && lv.userId === actor.id) {
      throw makeMockError('You cannot approve or reject your own leave request.', 403, 'SELF_APPROVAL_FORBIDDEN');
    }
    if (lv.status !== 'PENDING') {
      throw makeMockError(`Leave request is already ${lv.status}.`, 409, 'INVALID_LEAVE_STATE');
    }
    lv.status = action === 'approve' ? 'APPROVED' : action === 'reject' ? 'REJECTED' : 'CANCELLED';
    if (body.reason) lv.rejectionReason = body.reason;
    lv.reviewedByName = actor.name;
    lv.reviewedAt = new Date().toISOString();
    return { success: true, leave: lv };
  }

  // ---------- INVENTORY ----------
  if (path === '/api/inventory/summary' && method === 'GET') {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST', 'CHEF']);
    const activeIngs = s.ingredients.filter((i) => i.active);
    const lowStockCount = activeIngs.filter((i) => Number(i.currentQty) <= Number(i.minQty)).length;
    const outOfStockCount = activeIngs.filter((i) => Number(i.currentQty) <= 0).length;
    const totalValuation = activeIngs.reduce(
      (sum, i) => sum + Number(i.currentQty) * Number(i.avgUnitCost || 0),
      0
    );
    const categories = [...new Set(s.ingredients.map((i) => i.category).filter(Boolean))].sort();
    return {
      summary: {
        totalIngredients: s.ingredients.length,
        activeIngredients: activeIngs.length,
        lowStockCount,
        outOfStockCount,
        activeSuppliers: s.suppliers.filter((sup) => sup.active).length,
        expiringLotsCount: s.purchaseLots.filter((l) => Number(l.remainingQty) > 0).length,
        totalValuation: formatMoney(totalValuation),
        totalStockValue: formatMoney(totalValuation),
        categories,
      },
    };
  }
  if (path === '/api/inventory/alerts/low-stock' && method === 'GET') {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST', 'CHEF']);
    const alerts = s.ingredients.filter((i) => i.active && Number(i.currentQty) <= Number(i.minQty));
    const paged = paginate(alerts, params.get('page'), params.get('limit'), 20);
    return { alerts: paged.items, pagination: paged.pagination };
  }
  if (path === '/api/inventory/ingredients' && method === 'GET') {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST', 'CHEF']);
    const q = (params.get('q') || '').trim().toLowerCase();
    const catFilter = (params.get('category') || '').trim();
    const filtered = s.ingredients.filter((i) => {
      if (q && !i.name.toLowerCase().includes(q) && !(i.sku || '').toLowerCase().includes(q)) return false;
      if (catFilter && i.category !== catFilter) return false;
      if (params.get('lowStock') === 'true' && Number(i.currentQty) > Number(i.minQty)) return false;
      return true;
    });
    const paged = paginate(filtered, params.get('page'), params.get('limit'), 20);
    return { ingredients: paged.items, pagination: paged.pagination };
  }
  if (path === '/api/inventory/ingredients' && method === 'POST') {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST']);
    if (!['g', 'ml', 'piece'].includes(body.unit || 'g')) {
      throw makeMockError('Unit must be one of: g, ml, piece.', 400, 'INVALID_UNIT');
    }
    const initQty = body.currentQty !== undefined ? Number(body.currentQty) : 0;
    const minQty = Number(body.minQty || 0);
    const ing = {
      id: ++s.nextId,
      name: body.name,
      sku: body.sku || null,
      category: body.category || 'General',
      storageLocation: body.storageLocation || '',
      unit: body.unit || 'g',
      currentQty: formatQty(initQty),
      minQty: formatQty(minQty),
      avgUnitCost: body.avgUnitCost ? Number(body.avgUnitCost).toFixed(4) : '0.0000',
      active: true,
      lowStock: initQty <= minQty,
      lotCount: 0,
      hasMovements: false,
    };
    s.ingredients.push(ing);
    return { success: true, ingredient: ing };
  }
  match = path.match(/^\/api\/inventory\/ingredients\/(\d+)(?:\/status)?$/);
  if (match) {
    const ing = s.ingredients.find((i) => i.id === Number(match[1]));
    if (!ing) throw makeMockError('Ingredient not found.', 404);
    if (method === 'GET') {
      requireRoles(actor, ['OWNER', 'RECEPTIONIST', 'CHEF']);
      return { ingredient: ing };
    }
    if (method === 'PATCH') {
      requireRoles(actor, ['OWNER', 'RECEPTIONIST']);
      Object.assign(ing, body);
      ing.lowStock = Number(ing.currentQty) <= Number(ing.minQty);
      return { success: true, ingredient: ing };
    }
  }
  if (path === '/api/inventory/suppliers' && method === 'GET') {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST']);
    const paged = paginate(s.suppliers, params.get('page'), params.get('limit'), 20);
    return { suppliers: paged.items, pagination: paged.pagination };
  }
  if (path === '/api/inventory/suppliers' && method === 'POST') {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST']);
    const sup = { id: ++s.nextId, ...body, active: true };
    s.suppliers.push(sup);
    return { success: true, supplier: sup };
  }
  match = path.match(/^\/api\/inventory\/suppliers\/(\d+)(?:\/status)?$/);
  if (match) {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST']);
    const sup = s.suppliers.find((x) => x.id === Number(match[1]));
    if (!sup) throw makeMockError('Supplier not found.', 404);
    if (method === 'GET') return { supplier: sup };
    if (method === 'PATCH') {
      Object.assign(sup, body);
      return { success: true, supplier: sup };
    }
  }
  if (path === '/api/inventory/movements' && method === 'GET') {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST', 'CHEF']);
    const ingFilter = params.get('ingredientId');
    const typeFilter = params.get('type');
    const filtered = s.stockMovements.filter((m) => {
      if (ingFilter && String(m.ingredientId) !== ingFilter) return false;
      if (typeFilter && m.type !== typeFilter) return false;
      return true;
    });
    const paged = paginate(filtered, params.get('page'), params.get('limit'), 25);
    return { movements: paged.items, pagination: paged.pagination };
  }
  if (path === '/api/inventory/lots' && method === 'GET') {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST', 'CHEF']);
    const paged = paginate(s.purchaseLots, params.get('page'), params.get('limit'), 25);
    return { lots: paged.items, pagination: paged.pagination };
  }
  if (path === '/api/inventory/reconciliation' && method === 'GET') {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST']);
    const items = s.ingredients.map((i) => ({
      ingredientId: i.id,
      ingredientName: i.name,
      unit: i.unit,
      cachedQty: i.currentQty,
      ledgerQty: i.currentQty,
      discrepancy: '0.000',
      hasDiscrepancy: false,
    }));
    const paged = paginate(items, params.get('page'), params.get('limit'), 50);
    return {
      summary: { totalChecked: items.length, discrepancyCount: 0 },
      items: paged.items,
      pagination: paged.pagination,
    };
  }
  if (path === '/api/inventory/stock-in' && method === 'POST') {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST']);
    const ing = s.ingredients.find((x) => x.id === Number(body.ingredientId));
    if (!ing) throw makeMockError('Ingredient not found.', 404);
    const qty = Number(body.quantity || 0);
    if (qty <= 0) throw makeMockError('Quantity must be greater than 0.', 400);
    const sup = s.suppliers.find((x) => x.id === Number(body.supplierId));
    const unitCost = body.unitCost !== undefined ? Number(body.unitCost) : Number(ing.avgUnitCost || 0);
    const prevQty = Number(ing.currentQty);
    const newQty = prevQty + qty;
    if (unitCost > 0) {
      ing.avgUnitCost = (((prevQty * Number(ing.avgUnitCost || 0)) + qty * unitCost) / newQty).toFixed(4);
    }
    ing.currentQty = formatQty(newQty);
    ing.lowStock = newQty <= Number(ing.minQty);
    ing.lotCount = (ing.lotCount || 0) + 1;
    ing.hasMovements = true;
    const lot = {
      id: ++s.nextId,
      ingredientId: ing.id,
      ingredientName: ing.name,
      unit: ing.unit,
      supplierId: sup?.id || null,
      supplierName: sup?.name || 'Direct Purchase',
      batchNumber: body.batchNumber || `LOT-${s.nextId}`,
      receivedQty: formatQty(qty),
      remainingQty: formatQty(qty),
      unitCost: unitCost.toFixed(4),
      expiryDate: body.expiryDate || null,
      receivedAt: new Date().toISOString(),
    };
    s.purchaseLots.unshift(lot);
    const mv = {
      id: ++s.nextId,
      ingredientId: ing.id,
      ingredientName: ing.name,
      unit: ing.unit,
      type: 'PURCHASE',
      deltaQty: formatQty(qty),
      balanceAfter: ing.currentQty,
      unitCost: unitCost.toFixed(4),
      totalCost: formatMoney(qty * unitCost),
      batchNumber: lot.batchNumber,
      invoiceNumber: body.invoiceNumber || null,
      reason: body.notes || 'Stock-in receipt',
      createdByName: actor.name,
      createdAt: new Date().toISOString(),
    };
    s.stockMovements.unshift(mv);
    return { success: true, ingredient: ing, lot, movement: mv };
  }
  if (path === '/api/inventory/wastage' && method === 'POST') {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST', 'CHEF']);
    const ing = s.ingredients.find((x) => x.id === Number(body.ingredientId));
    if (!ing) throw makeMockError('Ingredient not found.', 404);
    const qty = Number(body.quantity || 0);
    if (qty <= 0) throw makeMockError('Wastage quantity must be positive.', 400);
    const avail = Number(ing.currentQty);
    if (avail - qty < -1e-6) {
      throw makeMockError(`Wastage exceeds available stock (${avail} ${ing.unit}).`, 409, 'INSUFFICIENT_STOCK');
    }
    const nextQty = Math.max(0, avail - qty);
    ing.currentQty = formatQty(nextQty);
    ing.lowStock = nextQty <= Number(ing.minQty);
    ing.hasMovements = true;
    const mv = {
      id: ++s.nextId,
      ingredientId: ing.id,
      ingredientName: ing.name,
      unit: ing.unit,
      type: 'WASTAGE',
      deltaQty: formatQty(-qty),
      balanceAfter: ing.currentQty,
      unitCost: ing.avgUnitCost,
      totalCost: formatMoney(qty * Number(ing.avgUnitCost || 0)),
      batchNumber: null,
      invoiceNumber: null,
      reason: body.reason || 'Recorded wastage',
      createdByName: actor.name,
      createdAt: new Date().toISOString(),
    };
    s.stockMovements.unshift(mv);
    return { success: true, ingredient: ing, movement: mv };
  }
  if (path === '/api/inventory/adjustments' && method === 'POST') {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST']);
    const ing = s.ingredients.find((x) => x.id === Number(body.ingredientId));
    if (!ing) throw makeMockError('Ingredient not found.', 404);
    const oldQty = Number(ing.currentQty);
    const delta = body.mode === 'PHYSICAL_COUNT'
      ? Number(body.countedQty) - oldQty
      : Number(body.quantity || 0);
    const newQty = oldQty + delta;
    if (newQty < -1e-6) {
      throw makeMockError(
        `Adjustment would result in negative stock (available: ${oldQty} ${ing.unit}, adjustment: ${delta} ${ing.unit}).`,
        409,
        'INSUFFICIENT_STOCK'
      );
    }
    ing.currentQty = formatQty(Math.max(0, newQty));
    ing.lowStock = newQty <= Number(ing.minQty);
    ing.hasMovements = true;
    const mv = {
      id: ++s.nextId,
      ingredientId: ing.id,
      ingredientName: ing.name,
      unit: ing.unit,
      type: 'COUNT',
      deltaQty: formatQty(delta),
      balanceAfter: ing.currentQty,
      unitCost: ing.avgUnitCost,
      totalCost: formatMoney(Math.abs(delta) * Number(ing.avgUnitCost || 0)),
      batchNumber: null,
      invoiceNumber: null,
      reason: body.reason || body.reasonCategory || 'Stock adjustment',
      createdByName: actor.name,
      createdAt: new Date().toISOString(),
    };
    s.stockMovements.unshift(mv);
    return { success: true, ingredient: ing, movement: mv };
  }
  if (path === '/api/inventory/purchase-orders/summary' && method === 'GET') {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST']);
    return {
      summary: {
        draftCount: s.purchaseOrders.filter((p) => p.status === 'DRAFT').length,
        submittedCount: s.purchaseOrders.filter((p) => p.status === 'SUBMITTED').length,
        partiallyReceivedCount: s.purchaseOrders.filter((p) => p.status === 'PARTIALLY_RECEIVED').length,
        receivedCount: s.purchaseOrders.filter((p) => p.status === 'RECEIVED').length,
      },
    };
  }
  if (path === '/api/inventory/purchase-orders/receipts' && method === 'GET') {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST']);
    return { receipts: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 1 } };
  }
  if (path === '/api/inventory/purchase-orders' && method === 'GET') {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST']);
    const paged = paginate(s.purchaseOrders, params.get('page'), params.get('limit'), 20);
    return { purchaseOrders: paged.items, pagination: paged.pagination };
  }
  if (path === '/api/inventory/purchase-orders' && method === 'POST') {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST']);
    const sup = s.suppliers.find((x) => x.id === Number(body.supplierId));
    const items = (body.items || []).map((it, idx) => {
      const ing = s.ingredients.find((x) => x.id === Number(it.ingredientId));
      const qty = Number(it.orderedQty || 0);
      const cost = Number(it.unitCost || ing?.avgUnitCost || 0);
      return {
        id: idx + 1,
        ingredientId: Number(it.ingredientId),
        ingredientName: ing?.name || 'Ingredient',
        unit: ing?.unit || 'g',
        orderedQty: formatQty(qty),
        receivedQty: '0.000',
        unitCost: cost.toFixed(4),
        lineTotal: formatMoney(qty * cost),
      };
    });
    const totalAmount = formatMoney(items.reduce((sum, it) => sum + Number(it.lineTotal), 0));
    const po = {
      id: ++s.nextId,
      poNumber: `PO-2026-0${s.nextId}`,
      supplierId: Number(body.supplierId),
      supplierName: sup?.name || 'Supplier',
      status: 'DRAFT',
      expectedDate: body.expectedDate || null,
      notes: body.notes || '',
      totalAmount,
      createdAt: new Date().toISOString(),
      items,
    };
    s.purchaseOrders.unshift(po);
    return { success: true, purchaseOrder: po };
  }
  match = path.match(/^\/api\/inventory\/purchase-orders\/(\d+)(?:\/(submit|cancel|receive))?$/);
  if (match) {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST']);
    const po = s.purchaseOrders.find((p) => p.id === Number(match[1]));
    if (!po) throw makeMockError('Purchase order not found.', 404);
    const sub = match[2];
    if (method === 'GET' && !sub) return { purchaseOrder: po };
    if (method === 'PATCH' && !sub) {
      Object.assign(po, body);
      return { success: true, purchaseOrder: po };
    }
    if (method === 'POST' && sub === 'submit') {
      po.status = 'SUBMITTED';
      return { success: true, purchaseOrder: po };
    }
    if (method === 'POST' && sub === 'cancel') {
      po.status = 'CANCELLED';
      return { success: true, purchaseOrder: po };
    }
    if (method === 'POST' && sub === 'receive') {
      const lines = body.items || po.items.map((it) => ({ ingredientId: it.ingredientId, quantity: it.orderedQty }));
      for (const ln of lines) {
        const poItem = po.items.find((it) => it.ingredientId === Number(ln.ingredientId));
        const ing = s.ingredients.find((x) => x.id === Number(ln.ingredientId));
        const qty = Number(ln.quantity || 0);
        if (poItem && ing && qty > 0) {
          poItem.receivedQty = formatQty(Number(poItem.receivedQty) + qty);
          const nextQty = Number(ing.currentQty) + qty;
          ing.currentQty = formatQty(nextQty);
          ing.lowStock = nextQty <= Number(ing.minQty);
          ing.hasMovements = true;
          s.stockMovements.unshift({
            id: ++s.nextId,
            ingredientId: ing.id,
            ingredientName: ing.name,
            unit: ing.unit,
            type: 'PURCHASE',
            deltaQty: formatQty(qty),
            balanceAfter: ing.currentQty,
            unitCost: poItem.unitCost,
            totalCost: formatMoney(qty * Number(poItem.unitCost || 0)),
            batchNumber: `GRN-${po.poNumber}`,
            invoiceNumber: po.poNumber,
            reason: `Received via ${po.poNumber}`,
            createdByName: actor.name,
            createdAt: new Date().toISOString(),
          });
        }
      }
      po.status = 'RECEIVED';
      return { success: true, purchaseOrder: po };
    }
  }
  if (path.startsWith('/api/inventory/analytics/')) {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST', 'CHEF']);
    const valuation = s.ingredients.reduce((sum, i) => sum + Number(i.currentQty) * Number(i.avgUnitCost || 0), 0);
    return {
      period: { label: 'Last 30 days' },
      summary: {
        totalPurchaseSpend: '14850.00',
        totalConsumptionValue: '11240.00',
        totalWastageValue: '480.00',
        netAdjustmentValue: '0.00',
        totalValuation: formatMoney(valuation),
        reorderCount: s.ingredients.filter((i) => i.lowStock).length,
      },
      series: [
        { label: 'Week 1', purchaseSpend: 4200, consumptionValue: 2800, wastageValue: 120 },
        { label: 'Week 2', purchaseSpend: 3800, consumptionValue: 2950, wastageValue: 90 },
        { label: 'Week 3', purchaseSpend: 3650, consumptionValue: 2790, wastageValue: 140 },
        { label: 'Week 4', purchaseSpend: 3200, consumptionValue: 2700, wastageValue: 130 },
      ],
      items: s.ingredients.map((i) => ({
        ingredientId: i.id,
        ingredientName: i.name,
        category: i.category,
        unit: i.unit,
        currentQty: i.currentQty,
        minQty: i.minQty,
        avgUnitCost: i.avgUnitCost,
        valuation: formatMoney(Number(i.currentQty) * Number(i.avgUnitCost || 0)),
        consumedQty: '450.000',
        consumedValue: '145.00',
        wastageQty: i.lowStock ? '250.000' : '0.000',
        wastageValue: i.lowStock ? '85.00' : '0.00',
        needsReorder: i.lowStock,
        recommendedOrderQty: i.lowStock ? '12000.000' : '0.000',
      })),
      suppliers: s.suppliers.map((sup) => ({
        supplierId: sup.id,
        supplierName: sup.name,
        purchaseCount: 4,
        totalSpend: '6200.00',
        wastageRatePercent: '1.2',
      })),
      pagination: { page: 1, limit: 20, total: s.ingredients.length, totalPages: 1 },
    };
  }
  if (path === '/api/inventory/recipes' && method === 'GET') {
    requireRoles(actor, ['OWNER', 'RECEPTIONIST', 'CHEF']);
    const q = (params.get('q') || '').trim().toLowerCase();
    const allRecipes = s.menuItems.map((m) => {
      const existing = s.recipes.find((r) => r.menuItemId === m.id);
      if (existing) return existing;
      return {
        menuItemId: m.id,
        menuItemName: m.name,
        categoryName: m.categoryName,
        price: m.price,
        active: m.active,
        configured: false,
        ingredientCount: 0,
        estimatedCost: null,
        grossMarginPercent: null,
        items: [],
      };
    });
    const filtered = allRecipes.filter((r) => (!q ? true : r.menuItemName.toLowerCase().includes(q)));
    const paged = paginate(filtered, params.get('page'), params.get('limit'), 20);
    return { recipes: paged.items, pagination: paged.pagination };
  }
  match = path.match(/^\/api\/inventory\/recipes\/(\d+)(?:\/ingredients(?:\/(\d+))?)?$/);
  if (match) {
    const menuItemId = Number(match[1]);
    const ingredientId = match[2] ? Number(match[2]) : null;
    if (method === 'GET') {
      requireRoles(actor, ['OWNER', 'RECEPTIONIST', 'CHEF']);
      const recipe = s.recipes.find((r) => r.menuItemId === menuItemId);
      if (!recipe) throw makeMockError('Recipe not found.', 404);
      return { recipe };
    }
    requireRoles(actor, ['OWNER']);
    const mi = s.menuItems.find((m) => m.id === menuItemId);
    if (!mi) throw makeMockError('Menu item not found.', 404);
    let recipe = s.recipes.find((r) => r.menuItemId === menuItemId);
    if (!recipe) {
      recipe = {
        menuItemId,
        menuItemName: mi.name,
        categoryName: mi.categoryName,
        price: mi.price,
        active: mi.active,
        configured: false,
        ingredientCount: 0,
        estimatedCost: null,
        grossMarginPercent: null,
        items: [],
      };
      s.recipes.push(recipe);
    }

    if ((method === 'POST' || method === 'PUT') && !path.includes('/ingredients')) {
      recipe.items = (body.items || []).map((it) => ({
        ingredientId: Number(it.ingredientId),
        quantity: it.quantity,
      }));
      recomputeRecipe(s, recipe);
      return { success: true, recipe };
    }
    if (method === 'POST' && path.endsWith('/ingredients')) {
      if (recipe.items.some((i) => i.ingredientId === Number(body.ingredientId))) {
        throw makeMockError('Ingredient already exists in this recipe.', 409);
      }
      recipe.items.push({ ingredientId: Number(body.ingredientId), quantity: body.quantity });
      recomputeRecipe(s, recipe);
      return { success: true, recipe };
    }
    if (method === 'PATCH' && ingredientId) {
      const target = recipe.items.find((i) => i.ingredientId === ingredientId);
      if (!target) throw makeMockError('Ingredient not found in recipe.', 404);
      target.quantity = body.quantity;
      recomputeRecipe(s, recipe);
      return { success: true, recipe };
    }
    if (method === 'DELETE' && ingredientId) {
      recipe.items = recipe.items.filter((i) => i.ingredientId !== ingredientId);
      recomputeRecipe(s, recipe);
      return { success: true, recipe };
    }
    if (method === 'DELETE' && !ingredientId) {
      recipe.items = [];
      recomputeRecipe(s, recipe);
      return { success: true, recipe };
    }
  }

  return { success: true };
}

function makeMockResponse(data, status = 200) {
  const ok = status >= 200 && status < 300;
  const res = {
    ok,
    status,
    headers: { get: () => null },
    json: async () => data,
    text: async () => JSON.stringify(data),
    clone: () => makeMockResponse(data, status),
  };
  return res;
}

export async function handleMockGuestFetch(rawUrl, options = {}) {
  if (!isDevMockMode()) {
    return makeMockResponse({ error: { message: 'Mock mode disabled', code: 'FORBIDDEN' } }, 403);
  }
  const s = getStore();
  const method = (options.method || 'GET').toUpperCase();
  const parsed = new URL(rawUrl, 'http://localhost:5173');
  const path = parsed.pathname;
  const body = parseBody(options);
  await Promise.resolve();

  if (path === '/api/auth/csrf') {
    return makeMockResponse({ success: true, csrfToken: 'dev-mock-csrf-token' });
  }

  let match = path.match(/^\/api\/sessions\/qr\/([^/]+)$/);
  if (match && method === 'GET') {
    const t = s.tables.find((x) => x.qrToken === decodeURIComponent(match[1]) && x.active);
    if (!t) return makeMockResponse({ error: { message: 'Invalid table QR.', code: 'INVALID_QR' } }, 404);
    return makeMockResponse({
      table: { id: t.id, number: t.number, label: t.label, seats: t.seats, status: t.status },
      activeSession: t.currentSession,
    });
  }

  if (path === '/api/sessions/open' && method === 'POST') {
    const t = s.tables.find((x) => (body.tableId ? x.id === Number(body.tableId) : x.qrToken === body.qrToken));
    if (!t || !t.active) return makeMockResponse({ error: { message: 'Table not found.', code: 'TABLE_NOT_FOUND' } }, 404);
    if (t.currentSession) {
      s.guestSessionId = t.currentSession.id;
      return makeMockResponse({ success: true, session: t.currentSession });
    }
    const sess = {
      id: ++s.nextId,
      status: 'OPEN',
      guestName: body.guestName || 'Walk-in Guest',
      guestPhone: body.guestPhone || '9000000000',
      waiterId: body.waiterId || null,
      waiterName: body.waiterId ? s.staffUsers.find((u) => u.id === Number(body.waiterId))?.name || null : null,
      pendingWaiterAssignment: !body.waiterId,
      openedAt: new Date().toISOString(),
      bill: null,
    };
    t.currentSession = sess;
    t.status = 'OCCUPIED';
    s.guestSessionId = sess.id;
    return makeMockResponse({ success: true, session: sess }, 201);
  }

  if (path === '/api/sessions/current' && method === 'GET') {
    const table = s.tables.find((t) => t.currentSession?.id === s.guestSessionId);
    if (!table) return makeMockResponse({ session: null });
    return makeMockResponse({ session: { ...table.currentSession, tableId: table.id, tableNumber: table.number } });
  }

  if (path === '/api/orders/guest' && method === 'GET') {
    const orders = s.orders.filter((o) => o.sessionId === s.guestSessionId).map(formatOrder);
    return makeMockResponse({ orders });
  }

  if (path === '/api/orders/guest' && method === 'POST') {
    const sessionId = Number(body.sessionId || s.guestSessionId);
    const table = s.tables.find((t) => t.currentSession?.id === sessionId);
    if (!table) {
      return makeMockResponse({ error: { message: 'No active table session.', code: 'SESSION_NOT_FOUND' } }, 404);
    }
    const idemKey = body.idempotencyKey ? String(body.idempotencyKey) : null;
    if (idemKey && s.idempotency.orders[idemKey]) {
      return makeMockResponse({ success: true, duplicate: true, order: formatOrder(s.idempotency.orders[idemKey]) });
    }
    const reqItems = Array.isArray(body.items) ? body.items : [];
    if (reqItems.length === 0) {
      return makeMockResponse({ error: { message: 'Order must include at least one item.', code: 'EMPTY_ORDER' } }, 400);
    }
    const items = reqItems.map((it, idx) => {
      const mi = s.menuItems.find((m) => m.id === Number(it.menuItemId));
      if (!mi || !mi.available || !mi.active) {
        throw makeMockError(`${mi?.name || 'Menu item'} is unavailable.`, 409, 'ITEM_UNAVAILABLE');
      }
      return {
        id: idx + 1,
        menuItemId: mi.id,
        name: mi.name,
        quantity: Number(it.quantity || 1),
        unitPrice: mi.price,
      };
    });
    const autoApprove = Boolean(table.currentSession.waiterId);
    const orderId = ++s.nextId;
    const order = {
      id: orderId,
      orderNumber: `ORD-0${orderId}`,
      sessionId,
      tableId: table.id,
      tableNumber: table.number,
      guestName: table.currentSession.guestName,
      waiterId: table.currentSession.waiterId,
      waiterName: table.currentSession.waiterName,
      status: autoApprove ? 'PENDING_APPROVAL' : 'PENDING_APPROVAL',
      notes: body.notes || null,
      cancelReason: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      stockDeducted: false,
      items,
    };
    s.orders.unshift(order);
    if (idemKey) s.idempotency.orders[idemKey] = order;
    return makeMockResponse({ success: true, duplicate: false, order: formatOrder(order) }, 201);
  }

  match = path.match(/^\/api\/orders\/guest\/(\d+)\/cancel$/);
  if (match && method === 'POST') {
    const order = s.orders.find((o) => o.id === Number(match[1]));
    if (!order) return makeMockResponse({ error: { message: 'Order not found.', code: 'ORDER_NOT_FOUND' } }, 404);
    if (!['PENDING_APPROVAL', 'WAITING'].includes(order.status)) {
      return makeMockResponse({ error: { message: 'Order is already being prepared and cannot be cancelled.', code: 'INVALID_STATUS_TRANSITION' } }, 409);
    }
    order.status = 'CANCELLED';
    order.cancelReason = body.reason || 'Cancelled by guest';
    order.updatedAt = new Date().toISOString();
    return makeMockResponse({ success: true, order: formatOrder(order) });
  }

  if (path === '/api/sessions/current/request-bill' && method === 'POST') {
    const table = s.tables.find((t) => t.currentSession?.id === s.guestSessionId);
    if (!table) return makeMockResponse({ error: { message: 'Session not found.', code: 'SESSION_NOT_FOUND' } }, 404);
    table.currentSession.status = 'BILL_REQUESTED';
    return makeMockResponse({ success: true, session: table.currentSession });
  }

  if (path === '/api/bills/guest' && method === 'GET') {
    const bill = s.bills.find((b) => b.sessionId === s.guestSessionId) || null;
    return makeMockResponse({ bill });
  }

  return makeMockResponse({ success: true });
}

export async function handleMockDownloadBlob(url, fallbackFilename) {
  if (!isDevMockMode()) {
    throw makeMockError('Mock download called outside local dev mock mode.', 403);
  }
  const filename = fallbackFilename || `mock-export-${Date.now()}.txt`;
  const content = `Spice Courtyard — Local Dev Mock Export\nSource URL: ${url}\nGenerated: ${new Date().toISOString()}\nNote: Local mock preview only; no live server request was made.\n`;
  if (typeof document !== 'undefined' && typeof URL !== 'undefined') {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  }
  return { filename, truncated: false, totalRows: 0, exportedRows: 0, limit: 0 };
}
