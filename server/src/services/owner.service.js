import prisma from '../config/db.js';
import { invalidateRestaurantCache } from './menu.service.js';
import { AppError } from '../utils/AppError.js';
import { writeAuditLog } from '../utils/audit.js';
import { fromPaise, toPaise } from '../utils/billing.js';
import { buildOwnerReportPdf } from '../utils/ownerReportsPdf.js';

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const SENSITIVE_AUDIT_KEYS = /password|token|secret|hash|authorization|cookie|recovery|qrToken/i;

function redactAuditValue(value) {
  if (!value || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(redactAuditValue);
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = SENSITIVE_AUDIT_KEYS.test(k) ? '[REDACTED]' : redactAuditValue(v);
  }
  return out;
}

function getIstParts(dateObj) {
  const ist = new Date(dateObj.getTime() + IST_OFFSET_MS);
  return {
    year: ist.getUTCFullYear(),
    month: ist.getUTCMonth(), // 0-11
    day: ist.getUTCDate(),
    hour: ist.getUTCHours(),
    dow: ist.getUTCDay(),
  };
}

function istMidnightToUtc(year, month, day) {
  return new Date(Date.UTC(year, month, day, 0, 0, 0) - IST_OFFSET_MS);
}

function formatDateYmd(year, month, day) {
  const d = new Date(Date.UTC(year, month, day));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

function formatMonthKey(year, month) {
  const d = new Date(Date.UTC(year, month, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function formatMonthLabel(year, month) {
  const d = new Date(Date.UTC(year, month, 1));
  return `${MONTH_SHORT[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/**
 * Resolves IST calendar boundaries for predefined periods (1m, 3m, 6m, 12m)
 * or custom YYYY-MM-DD ranges, plus the equal-length immediately preceding period.
 */
export function resolvePeriodRanges({ period = '3m', startDate, endDate } = {}) {
  const nowParts = getIstParts(new Date());

  if (startDate && endDate) {
    const [sy, sm, sd] = startDate.split('-').map(Number);
    const [ey, em, ed] = endDate.split('-').map(Number);
    const curStart = istMidnightToUtc(sy, sm - 1, sd);
    const curEnd = new Date(istMidnightToUtc(ey, em - 1, ed + 1).getTime() - 1);
    const spanMs = curEnd.getTime() - curStart.getTime() + 1;
    const prevEnd = new Date(curStart.getTime() - 1);
    const prevStart = new Date(curStart.getTime() - spanMs);
    return {
      period: 'custom',
      label: `${startDate} to ${endDate}`,
      startDate,
      endDate,
      curStart,
      curEnd,
      prevStart,
      prevEnd,
      months: buildMonthBucketsBetween(curStart, curEnd),
    };
  }

  const monthCountMap = { '1m': 1, '3m': 3, '6m': 6, '12m': 12 };
  const labelMap = {
    '1m': 'Last 1 month',
    '3m': 'Last 3 months',
    '6m': 'Last 6 months',
    '12m': 'Last 12 months',
  };
  const count = monthCountMap[period] || 3;

  // Include current IST month + (count - 1) preceding full calendar months
  const startMonthIndex = nowParts.year * 12 + nowParts.month - (count - 1);
  const startY = Math.floor(startMonthIndex / 12);
  const startM = startMonthIndex % 12;

  const prevStartMonthIndex = startMonthIndex - count;
  const prevStartY = Math.floor(prevStartMonthIndex / 12);
  const prevStartM = prevStartMonthIndex % 12;

  const curStart = istMidnightToUtc(startY, startM, 1);
  const curEnd = new Date(istMidnightToUtc(nowParts.year, nowParts.month + 1, 1).getTime() - 1);
  const prevStart = istMidnightToUtc(prevStartY, prevStartM, 1);
  const prevEnd = new Date(curStart.getTime() - 1);

  const months = [];
  for (let i = 0; i < count; i++) {
    const idx = startMonthIndex + i;
    const y = Math.floor(idx / 12);
    const m = idx % 12;
    months.push({
      key: formatMonthKey(y, m),
      label: formatMonthLabel(y, m),
      year: y,
      month: m,
    });
  }

  const lastDayUtc = new Date(Date.UTC(nowParts.year, nowParts.month + 1, 0));
  return {
    period,
    label: labelMap[period] || 'Last 3 months',
    startDate: formatDateYmd(startY, startM, 1),
    endDate: formatDateYmd(nowParts.year, nowParts.month, lastDayUtc.getUTCDate()),
    curStart,
    curEnd,
    prevStart,
    prevEnd,
    months,
  };
}

function buildMonthBucketsBetween(startUtc, endUtc) {
  const s = getIstParts(startUtc);
  const e = getIstParts(endUtc);
  const startIdx = s.year * 12 + s.month;
  const endIdx = e.year * 12 + e.month;
  const list = [];
  for (let idx = startIdx; idx <= endIdx; idx++) {
    const y = Math.floor(idx / 12);
    const m = idx % 12;
    list.push({ key: formatMonthKey(y, m), label: formatMonthLabel(y, m), year: y, month: m });
  }
  return list;
}

/**
 * Safe period-over-period delta calculator (never produces NaN or Infinity).
 */
export function computeDelta(current, previous, { isMoney = false } = {}) {
  const curNum = Number(current || 0);
  const prevNum = Number(previous || 0);
  const diff = isMoney ? fromPaise(toPaise(current || '0.00') - toPaise(previous || '0.00')) : curNum - prevNum;
  let percentChange = null;
  if (prevNum !== 0) {
    percentChange = Number((((curNum - prevNum) / Math.abs(prevNum)) * 100).toFixed(1));
  }
  return {
    current: isMoney ? fromPaise(toPaise(current || '0.00')) : curNum,
    previous: isMoney ? fromPaise(toPaise(previous || '0.00')) : prevNum,
    delta: diff,
    percentChange,
  };
}

function sumBillsPaise(bills) {
  let total = 0;
  let cgst = 0;
  let sgst = 0;
  let discount = 0;
  for (const b of bills) {
    total += toPaise(b.total);
    cgst += toPaise(b.cgst);
    sgst += toPaise(b.sgst);
    discount += toPaise(b.discount);
  }
  return { total, cgst, sgst, discount };
}

// ============================================================================
// OWNER ANALYTICS & DASHBOARD
// ============================================================================

export async function getOwnerAnalytics(query = {}) {
  const range = resolvePeriodRanges(query);

  const [
    curPaidBills,
    prevPaidBills,
    curOrders,
    prevOrdersCount,
    curFeedback,
    prevFeedbackAgg,
    occupiedTablesCount,
    activeStaffCount,
    allWaiters,
  ] = await Promise.all([
    // STRICT RULE: PAID bills ONLY for all revenue analytics
    prisma.bill.findMany({
      where: { status: 'PAID', createdAt: { gte: range.curStart, lte: range.curEnd } },
      select: {
        id: true,
        sessionId: true,
        subtotal: true,
        discount: true,
        cgst: true,
        sgst: true,
        total: true,
        createdAt: true,
        session: { select: { waiterId: true } },
      },
    }),
    prisma.bill.findMany({
      where: { status: 'PAID', createdAt: { gte: range.prevStart, lte: range.prevEnd } },
      select: { id: true, total: true, createdAt: true },
    }),
    prisma.order.findMany({
      where: {
        status: { not: 'CANCELLED' },
        createdAt: { gte: range.curStart, lte: range.curEnd },
      },
      select: {
        id: true,
        sessionId: true,
        status: true,
        createdAt: true,
        readyAt: true,
        servedAt: true,
        session: { select: { waiterId: true } },
        items: {
          select: {
            menuItemId: true,
            name: true,
            unitPrice: true,
            quantity: true,
          },
        },
      },
    }),
    prisma.order.count({
      where: {
        status: { not: 'CANCELLED' },
        createdAt: { gte: range.prevStart, lte: range.prevEnd },
      },
    }),
    prisma.feedback.findMany({
      where: { createdAt: { gte: range.curStart, lte: range.curEnd } },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        rating: true,
        comment: true,
        createdAt: true,
        session: { select: { guestName: true, table: { select: { number: true } } } },
        bill: { select: { billNumber: true } },
      },
    }),
    prisma.feedback.aggregate({
      where: { createdAt: { gte: range.prevStart, lte: range.prevEnd } },
      _avg: { rating: true },
      _count: { _all: true },
    }),
    prisma.tableSession.count({ where: { status: { not: 'CLOSED' } } }),
    prisma.user.count({ where: { active: true } }),
    prisma.user.findMany({
      where: { role: 'WAITER' },
      select: { id: true, name: true, active: true },
    }),
  ]);

  // Summary metrics (exact integer paise)
  const curSums = sumBillsPaise(curPaidBills);
  const prevTotalPaise = prevPaidBills.reduce((s, b) => s + toPaise(b.total), 0);

  const curAvgBillPaise = curPaidBills.length > 0 ? Math.round(curSums.total / curPaidBills.length) : 0;
  const prevAvgBillPaise = prevPaidBills.length > 0 ? Math.round(prevTotalPaise / prevPaidBills.length) : 0;

  const curFbCount = curFeedback.length;
  const curFbAvg =
    curFbCount > 0
      ? Number((curFeedback.reduce((s, f) => s + f.rating, 0) / curFbCount).toFixed(2))
      : 0;
  const prevFbCount = prevFeedbackAgg._count._all || 0;
  const prevFbAvg = prevFeedbackAgg._avg.rating ? Number(Number(prevFeedbackAgg._avg.rating).toFixed(2)) : 0;

  const summary = {
    totalRevenue: computeDelta(fromPaise(curSums.total), fromPaise(prevTotalPaise), { isMoney: true }),
    paidBillsCount: computeDelta(curPaidBills.length, prevPaidBills.length),
    totalOrders: computeDelta(curOrders.length, prevOrdersCount),
    avgBillValue: computeDelta(fromPaise(curAvgBillPaise), fromPaise(prevAvgBillPaise), { isMoney: true }),
    feedbackCount: computeDelta(curFbCount, prevFbCount),
    avgRating: computeDelta(curFbAvg, prevFbAvg),
    occupiedTables: occupiedTablesCount,
    activeStaff: activeStaffCount,
    totalCgst: fromPaise(curSums.cgst),
    totalSgst: fromPaise(curSums.sgst),
    totalDiscounts: fromPaise(curSums.discount),
  };

  // Monthly revenue & comparison series
  const monthBuckets = new Map();
  for (const m of range.months) {
    monthBuckets.set(m.key, {
      key: m.key,
      label: m.label,
      revenuePaise: 0,
      prevRevenuePaise: 0,
      paidBills: 0,
      cgstPaise: 0,
      sgstPaise: 0,
      discountPaise: 0,
    });
  }

  for (const b of curPaidBills) {
    const p = getIstParts(b.createdAt);
    const bucket = monthBuckets.get(formatMonthKey(p.year, p.month));
    if (!bucket) continue;
    bucket.revenuePaise += toPaise(b.total);
    bucket.cgstPaise += toPaise(b.cgst);
    bucket.sgstPaise += toPaise(b.sgst);
    bucket.discountPaise += toPaise(b.discount);
    bucket.paidBills += 1;
  }

  // Pair previous-period paid bills index-for-index when using predefined month counts
  const prevMonthlyTotals = new Map();
  for (const b of prevPaidBills) {
    const p = getIstParts(b.createdAt);
    const k = formatMonthKey(p.year, p.month);
    prevMonthlyTotals.set(k, (prevMonthlyTotals.get(k) || 0) + toPaise(b.total));
  }
  const prevKeysSorted = Array.from(prevMonthlyTotals.keys()).sort();

  const monthly = Array.from(monthBuckets.values()).map((bucket, idx) => {
    const matchedPrevKey =
      range.period !== 'custom' && idx < prevKeysSorted.length ? prevKeysSorted[idx] : null;
    const prevRevPaise = matchedPrevKey ? prevMonthlyTotals.get(matchedPrevKey) || 0 : 0;
    const avgBillPaise = bucket.paidBills > 0 ? Math.round(bucket.revenuePaise / bucket.paidBills) : 0;
    return {
      key: bucket.key,
      label: bucket.label,
      revenue: fromPaise(bucket.revenuePaise),
      revenueNum: Number(fromPaise(bucket.revenuePaise)),
      prevRevenue: fromPaise(prevRevPaise),
      prevRevenueNum: Number(fromPaise(prevRevPaise)),
      paidBills: bucket.paidBills,
      avgBillValue: fromPaise(avgBillPaise),
      avgBillNum: Number(fromPaise(avgBillPaise)),
      cgst: fromPaise(bucket.cgstPaise),
      sgst: fromPaise(bucket.sgstPaise),
      discount: fromPaise(bucket.discountPaise),
    };
  });

  // Best & worst performing dishes (historical order_items snapshots; cancelled orders already excluded)
  const dishMap = new Map();
  for (const o of curOrders) {
    const seenInOrder = new Set();
    for (const it of o.items) {
      const key = it.menuItemId;
      let entry = dishMap.get(key);
      if (!entry) {
        entry = { menuItemId: key, name: it.name, quantitySold: 0, revenuePaise: 0, orderCount: 0 };
        dishMap.set(key, entry);
      }
      entry.quantitySold += it.quantity;
      entry.revenuePaise += toPaise(it.unitPrice) * it.quantity;
      if (!seenInOrder.has(key)) {
        entry.orderCount += 1;
        seenInOrder.add(key);
      }
    }
  }
  const allDishes = Array.from(dishMap.values()).map((d) => ({
    menuItemId: d.menuItemId,
    name: d.name,
    quantitySold: d.quantitySold,
    orderCount: d.orderCount,
    revenue: fromPaise(d.revenuePaise),
    revenueNum: Number(fromPaise(d.revenuePaise)),
  }));
  const bestDishes = [...allDishes]
    .sort((a, b) => b.quantitySold - a.quantitySold || b.revenueNum - a.revenueNum)
    .slice(0, 8);
  const worstDishes = [...allDishes]
    .sort((a, b) => a.quantitySold - b.quantitySold || a.revenueNum - b.revenueNum)
    .slice(0, 8);

  // Busy hours & day of week (Asia/Kolkata)
  const hourBuckets = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    label: `${String(hour).padStart(2, '0')}:00`,
    orders: 0,
    revenuePaise: 0,
  }));
  const dayBuckets = DAY_NAMES.map((day, dow) => ({ dow, day, orders: 0, revenuePaise: 0 }));

  for (const o of curOrders) {
    const p = getIstParts(o.createdAt);
    hourBuckets[p.hour].orders += 1;
    dayBuckets[p.dow].orders += 1;
  }
  for (const b of curPaidBills) {
    const p = getIstParts(b.createdAt);
    hourBuckets[p.hour].revenuePaise += toPaise(b.total);
    dayBuckets[p.dow].revenuePaise += toPaise(b.total);
  }

  const busyHours = hourBuckets.map((h) => ({
    hour: h.hour,
    label: h.label,
    orders: h.orders,
    revenue: fromPaise(h.revenuePaise),
    revenueNum: Number(fromPaise(h.revenuePaise)),
  }));
  const busiestDays = dayBuckets.map((d) => ({
    dow: d.dow,
    day: d.day,
    orders: d.orders,
    revenue: fromPaise(d.revenuePaise),
    revenueNum: Number(fromPaise(d.revenuePaise)),
  }));
  const busiestHour = [...busyHours].sort((a, b) => b.orders - a.orders || b.revenueNum - a.revenueNum)[0] || null;
  const busiestDay = [...busiestDays].sort((a, b) => b.orders - a.orders || b.revenueNum - a.revenueNum)[0] || null;

  // Waiter performance (strictly real timestamps; null if missing)
  const waiterMap = new Map();
  for (const w of allWaiters) {
    waiterMap.set(w.id, {
      waiterId: w.id,
      name: w.name,
      active: w.active,
      sessions: new Set(),
      servedOrders: 0,
      paidRevenuePaise: 0,
      serviceTimeSumMin: 0,
      timedOrdersCount: 0,
    });
  }
  for (const o of curOrders) {
    const wId = o.session?.waiterId;
    if (!wId || !waiterMap.has(wId)) continue;
    const entry = waiterMap.get(wId);
    entry.sessions.add(o.sessionId);
    if (o.status === 'SERVED') entry.servedOrders += 1;
    // Honest service time ONLY when both readyAt & servedAt exist
    if (o.readyAt && o.servedAt && o.servedAt.getTime() >= o.readyAt.getTime()) {
      entry.serviceTimeSumMin += (o.servedAt.getTime() - o.readyAt.getTime()) / 60000;
      entry.timedOrdersCount += 1;
    }
  }
  for (const b of curPaidBills) {
    const wId = b.session?.waiterId;
    if (!wId || !waiterMap.has(wId)) continue;
    const entry = waiterMap.get(wId);
    entry.sessions.add(b.sessionId);
    entry.paidRevenuePaise += toPaise(b.total);
  }
  const waiterPerformance = Array.from(waiterMap.values())
    .map((w) => ({
      waiterId: w.waiterId,
      name: w.name,
      active: w.active,
      sessionsCount: w.sessions.size,
      servedOrders: w.servedOrders,
      paidRevenue: fromPaise(w.paidRevenuePaise),
      paidRevenueNum: Number(fromPaise(w.paidRevenuePaise)),
      avgServiceMinutes:
        w.timedOrdersCount > 0 ? Number((w.serviceTimeSumMin / w.timedOrdersCount).toFixed(1)) : null,
      timedOrdersCount: w.timedOrdersCount,
    }))
    .sort((a, b) => b.paidRevenueNum - a.paidRevenueNum || b.servedOrders - a.servedOrders);

  // Feedback summary & distribution
  const ratingDistribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const f of curFeedback) {
    if (ratingDistribution[f.rating] !== undefined) ratingDistribution[f.rating] += 1;
  }

  return {
    range: {
      period: range.period,
      label: range.label,
      startDate: range.startDate,
      endDate: range.endDate,
    },
    summary,
    monthly,
    bestDishes,
    worstDishes,
    busyHours,
    busiestDays,
    busiestHour: busiestHour?.orders > 0 ? busiestHour : null,
    busiestDay: busiestDay?.orders > 0 ? busiestDay : null,
    waiterPerformance,
    feedbackSummary: {
      totalCount: curFbCount,
      averageRating: curFbAvg.toFixed(2),
      ratingDistribution,
    },
    feedbackItems: curFeedback.slice(0, 50).map((f) => ({
      id: f.id,
      rating: f.rating,
      comment: f.comment,
      guestName: f.session?.guestName ?? 'Guest',
      tableNumber: f.session?.table?.number ?? null,
      billNumber: f.bill?.billNumber ?? null,
      createdAt: f.createdAt,
    })),
  };
}

export async function generateOwnerReportPdf(type, query = {}) {
  const [data, restaurant] = await Promise.all([
    getOwnerAnalytics(query),
    prisma.setting.findFirst({ orderBy: { id: 'asc' } }),
  ]);
  const buffer = await buildOwnerReportPdf({
    type,
    data,
    restaurant: restaurant || { restaurantName: 'Spice Courtyard', address: '' },
  });
  const filename = `spice-courtyard-${type}-${data.range.startDate}-to-${data.range.endDate}.pdf`;
  return { filename, buffer };
}

// ============================================================================
// RESTAURANT SETTINGS (OWNER ONLY — never alters historical bills!)
// ============================================================================

export async function getOwnerSettings() {
  const row = await prisma.setting.findFirst({ orderBy: { id: 'asc' } });
  if (!row) {
    throw new AppError('Restaurant settings record not found.', 404, 'SETTINGS_NOT_FOUND');
  }
  return {
    id: row.id,
    restaurantName: row.restaurantName,
    address: row.address,
    contactPhone: row.contactPhone,
    contactEmail: row.contactEmail,
    gstin: row.gstin,
    fssaiNumber: row.fssaiNumber,
    timings: row.timings,
    gstRate: Number(row.gstRate).toFixed(2),
    serviceChargeRate: Number(row.serviceChargeRate).toFixed(2),
    policies: row.policies,
    updatedAt: row.updatedAt,
  };
}

export async function updateOwnerSettings(data, { actor, ipAddress }) {
  const existing = await prisma.setting.findFirst({ orderBy: { id: 'asc' } });
  if (!existing) {
    throw new AppError('Restaurant settings record not found.', 404, 'SETTINGS_NOT_FOUND');
  }

  const oldSnapshot = {
    restaurantName: existing.restaurantName,
    address: existing.address,
    contactPhone: existing.contactPhone,
    contactEmail: existing.contactEmail,
    gstin: existing.gstin,
    fssaiNumber: existing.fssaiNumber,
    timings: existing.timings,
    gstRate: Number(existing.gstRate).toFixed(2),
    serviceChargeRate: Number(existing.serviceChargeRate).toFixed(2),
    policies: existing.policies,
  };

  const updated = await prisma.setting.update({
    where: { id: existing.id },
    data,
  });
  invalidateRestaurantCache();

  const newSnapshot = {
    restaurantName: updated.restaurantName,
    address: updated.address,
    contactPhone: updated.contactPhone,
    contactEmail: updated.contactEmail,
    gstin: updated.gstin,
    fssaiNumber: updated.fssaiNumber,
    timings: updated.timings,
    gstRate: Number(updated.gstRate).toFixed(2),
    serviceChargeRate: Number(updated.serviceChargeRate).toFixed(2),
    policies: updated.policies,
  };

  await writeAuditLog({
    userId: actor.id,
    action: 'SETTINGS_UPDATED',
    entity: 'settings',
    entityId: updated.id,
    oldValue: oldSnapshot,
    newValue: newSnapshot,
    ipAddress,
  });

  return {
    id: updated.id,
    ...newSnapshot,
    updatedAt: updated.updatedAt,
  };
}

// ============================================================================
// AUDIT LOGS (READ-ONLY, PAGINATED, REDACTED)
// ============================================================================

export async function listAuditLogs(query = {}) {
  const where = {};
  if (query.startDate || query.endDate) {
    where.createdAt = {};
    if (query.startDate) {
      const [y, m, d] = query.startDate.split('-').map(Number);
      where.createdAt.gte = istMidnightToUtc(y, m - 1, d);
    }
    if (query.endDate) {
      const [y, m, d] = query.endDate.split('-').map(Number);
      where.createdAt.lte = new Date(istMidnightToUtc(y, m - 1, d + 1).getTime() - 1);
    }
  }
  if (query.userId) where.userId = query.userId;
  if (query.action) where.action = query.action;
  if (query.entity) where.entity = query.entity;

  const page = query.page || 1;
  const limit = query.limit || 25;
  const skip = (page - 1) * limit;

  const [total, rows, actions, entities, staff] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip,
      take: limit,
      include: {
        user: { select: { id: true, name: true, role: true } },
      },
    }),
    prisma.auditLog.findMany({ distinct: ['action'], orderBy: { action: 'asc' }, select: { action: true } }),
    prisma.auditLog.findMany({ distinct: ['entity'], orderBy: { entity: 'asc' }, select: { entity: true } }),
    prisma.user.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true, role: true } }),
  ]);

  return {
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
    filterOptions: {
      actions: actions.map((a) => a.action),
      entities: entities.map((e) => e.entity),
      staff,
    },
    logs: rows.map((r) => ({
      id: r.id,
      userId: r.userId,
      userName: r.user?.name ?? 'System / Guest',
      userRole: r.user?.role ?? null,
      action: r.action,
      entity: r.entity,
      entityId: r.entityId,
      oldValue: redactAuditValue(r.oldValue),
      newValue: redactAuditValue(r.newValue),
      ipAddress: r.ipAddress,
      createdAt: r.createdAt,
    })),
  };
}

