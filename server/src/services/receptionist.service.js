import prisma from '../config/db.js';
import { getTodayIstDateString, parseIstDateToSqlDate } from './attendance.service.js';
import { listFeedbackOverview } from './billing.service.js';
import { STATUS_LABELS } from './order.service.js';
import { fromPaise, toPaise } from '../utils/billing.js';

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

function getTodayIstUtcBounds() {
  const todayStr = getTodayIstDateString();
  const [y, m, d] = todayStr.split('-').map(Number);
  const startUtc = new Date(Date.UTC(y, m - 1, d, 0, 0, 0) - IST_OFFSET_MS);
  const endUtc = new Date(startUtc.getTime() + 24 * 60 * 60 * 1000 - 1);
  return { todayStr, startUtc, endUtc };
}

/**
 * Unified Receptionist Dashboard snapshot reusing Phase 4–7 models and PAID-only revenue rules.
 * Never returns private guest phone numbers for unrelated roles or deletes/modifies data.
 */
export async function getReceptionistDashboard() {
  const { todayStr, startUtc, endUtc } = getTodayIstUtcBounds();
  const todaySqlDate = parseIstDateToSqlDate(todayStr);

  const [
    tables,
    activeWaiters,
    activeOrders,
    orderStatusGroups,
    paidBillsTodayAgg,
    pendingBillsCount,
    cashCollectedTodayAgg,
    recentPayments,
    feedbackOverview,
    staffAttendanceToday,
  ] = await Promise.all([
    prisma.diningTable.findMany({
      orderBy: { number: 'asc' },
      include: {
        sessions: {
          where: { status: { not: 'CLOSED' } },
          take: 1,
          include: {
            waiter: { select: { id: true, name: true } },
            bill: {
              select: { id: true, billNumber: true, status: true, total: true },
            },
            orders: {
              orderBy: { createdAt: 'desc' },
              select: {
                id: true,
                status: true,
                createdAt: true,
                items: { select: { id: true, name: true, quantity: true, unitPrice: true } },
              },
            },
          },
        },
      },
    }),
    prisma.user.findMany({
      where: { role: 'WAITER', active: true },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        attendanceRecords: {
          where: { date: todaySqlDate },
          take: 1,
          select: { id: true, status: true, checkInAt: true, checkOutAt: true },
        },
        assignedSessions: {
          where: { status: { not: 'CLOSED' } },
          select: {
            id: true,
            status: true,
            orders: {
              where: { status: { in: ['PENDING_APPROVAL', 'READY'] } },
              select: { id: true, status: true },
            },
          },
        },
      },
    }),
    prisma.order.findMany({
      where: {
        OR: [
          { status: { in: ['PENDING_APPROVAL', 'WAITING', 'PREPARING', 'READY'] } },
          { createdAt: { gte: startUtc, lte: endUtc } },
        ],
      },
      orderBy: { createdAt: 'desc' },
      take: 80,
      include: {
        items: { orderBy: { id: 'asc' } },
        session: {
          select: {
            id: true,
            guestName: true,
            status: true,
            waiterId: true,
            table: { select: { id: true, number: true, label: true } },
            waiter: { select: { id: true, name: true } },
          },
        },
      },
    }),
    prisma.order.groupBy({
      by: ['status'],
      where: {
        OR: [
          { status: { in: ['PENDING_APPROVAL', 'WAITING', 'PREPARING', 'READY'] } },
          { createdAt: { gte: startUtc, lte: endUtc } },
        ],
      },
      _count: { _all: true },
    }),
    // STRICT RULE: revenue MUST come from PAID bills only
    prisma.bill.aggregate({
      where: { status: 'PAID', updatedAt: { gte: startUtc, lte: endUtc } },
      _sum: { total: true, cgst: true, sgst: true },
      _count: { _all: true },
    }),
    prisma.bill.count({ where: { status: 'PENDING' } }),
    prisma.payment.aggregate({
      where: {
        method: 'CASH',
        createdAt: { gte: startUtc, lte: endUtc },
        bill: { status: 'PAID' },
      },
      _sum: { amount: true },
      _count: { _all: true },
    }),
    prisma.payment.findMany({
      orderBy: { createdAt: 'desc' },
      take: 10,
      include: {
        receivedBy: { select: { id: true, name: true } },
        bill: {
          select: {
            billNumber: true,
            status: true,
            total: true,
            session: { select: { guestName: true, table: { select: { number: true } } } },
          },
        },
      },
    }),
    listFeedbackOverview(),
    prisma.attendance.findMany({
      where: { date: todaySqlDate },
      select: { status: true, checkInAt: true, checkOutAt: true },
    }),
  ]);

  // Build table cards & live KPI counts
  let availableTables = 0;
  let occupiedTables = 0;
  let inactiveTables = 0;
  let awaitingBillTables = 0;
  let awaitingApprovalTables = 0;
  let pendingWaiterAssignments = 0;

  const formattedTables = tables.map((t) => {
    const open = t.sessions[0] || null;
    const status = !t.active ? 'INACTIVE' : open ? 'OCCUPIED' : 'AVAILABLE';

    if (status === 'INACTIVE') inactiveTables += 1;
    else if (status === 'AVAILABLE') availableTables += 1;
    else occupiedTables += 1;

    const orderSummary = {
      total: 0,
      pendingApproval: 0,
      waiting: 0,
      preparing: 0,
      ready: 0,
      served: 0,
      cancelled: 0,
    };

    if (open) {
      for (const ord of open.orders) {
        orderSummary.total += 1;
        if (ord.status === 'PENDING_APPROVAL') orderSummary.pendingApproval += 1;
        else if (ord.status === 'WAITING') orderSummary.waiting += 1;
        else if (ord.status === 'PREPARING') orderSummary.preparing += 1;
        else if (ord.status === 'READY') orderSummary.ready += 1;
        else if (ord.status === 'SERVED') orderSummary.served += 1;
        else if (ord.status === 'CANCELLED') orderSummary.cancelled += 1;
      }
      if (open.status === 'BILL_REQUESTED' || open.bill?.status === 'PENDING') {
        awaitingBillTables += 1;
      }
      if (orderSummary.pendingApproval > 0) {
        awaitingApprovalTables += 1;
      }
      if (!open.waiterId) {
        pendingWaiterAssignments += 1;
      }
    }

    return {
      id: t.id,
      number: t.number,
      label: t.label,
      seats: t.seats,
      active: t.active,
      status,
      currentSession: open
        ? {
            id: open.id,
            status: open.status,
            guestName: open.guestName,
            guestPhone: open.guestPhone,
            waiterId: open.waiterId,
            waiterName: open.waiter?.name ?? null,
            pendingWaiterAssignment: open.waiterId === null,
            openedAt: open.createdAt,
            orderSummary,
            bill: open.bill
              ? {
                  id: open.bill.id,
                  billNumber: open.bill.billNumber,
                  status: open.bill.status,
                  total: Number(open.bill.total).toFixed(2),
                }
              : null,
          }
        : null,
    };
  });

  // Order status counts
  const orderCounts = {
    PENDING_APPROVAL: 0,
    WAITING: 0,
    PREPARING: 0,
    READY: 0,
    SERVED: 0,
    CANCELLED: 0,
  };
  for (const g of orderStatusGroups) {
    if (Object.prototype.hasOwnProperty.call(orderCounts, g.status)) {
      orderCounts[g.status] = g._count._all;
    }
  }

  const activeOrderTotal =
    orderCounts.PENDING_APPROVAL + orderCounts.WAITING + orderCounts.PREPARING + orderCounts.READY;

  const formattedOrders = activeOrders.map((o) => {
    const subtotalPaise = o.items.reduce((s, it) => s + toPaise(it.unitPrice) * it.quantity, 0);
    return {
      id: o.id,
      orderNumber: `ORD-${String(o.id).padStart(5, '0')}`,
      sessionId: o.session.id,
      tableId: o.session.table.id,
      tableNumber: o.session.table.number,
      guestName: o.session.guestName,
      waiterId: o.session.waiterId,
      waiterName: o.session.waiter?.name ?? null,
      status: o.status,
      statusLabel: STATUS_LABELS[o.status] || o.status,
      canCancelByStaff: o.status === 'PENDING_APPROVAL' || o.status === 'WAITING',
      notes: o.notes,
      cancelReason: o.cancelReason,
      subtotal: fromPaise(subtotalPaise),
      items: o.items.map((it) => ({
        id: it.id,
        name: it.name,
        quantity: it.quantity,
        unitPrice: Number(it.unitPrice).toFixed(2),
      })),
      createdAt: o.createdAt,
      updatedAt: o.updatedAt,
    };
  });

  // Waiter workload
  const waiters = activeWaiters
    .map((w) => {
      const att = w.attendanceRecords[0] || null;
      const isPresent = att?.status === 'PRESENT';
      let pendingApprovalCount = 0;
      let readyOrdersCount = 0;
      for (const s of w.assignedSessions) {
        for (const o of s.orders) {
          if (o.status === 'PENDING_APPROVAL') pendingApprovalCount += 1;
          else if (o.status === 'READY') readyOrdersCount += 1;
        }
      }
      const openTablesCount = w.assignedSessions.length;
      return {
        id: w.id,
        name: w.name,
        attendanceStatus: att?.status ?? null, // null = UNMARKED
        checkInAt: att?.checkInAt ?? null,
        checkOutAt: att?.checkOutAt ?? null,
        missingCheckout: Boolean(isPresent && att?.checkInAt && !att?.checkOutAt),
        openTablesCount,
        pendingApprovalCount,
        readyOrdersCount,
        availableForAssignment: isPresent,
      };
    })
    .sort((a, b) => {
      if (a.availableForAssignment !== b.availableForAssignment) {
        return a.availableForAssignment ? -1 : 1;
      }
      return a.openTablesCount - b.openTablesCount || a.id - b.id;
    });

  const missingCheckoutStaffCount = staffAttendanceToday.filter(
    (a) => a.status === 'PRESENT' && a.checkInAt !== null && a.checkOutAt === null
  ).length;

  return {
    date: todayStr,
    overview: {
      totalTables: tables.length,
      availableTables,
      occupiedTables,
      inactiveTables,
      awaitingBillTables,
      awaitingApprovalTables,
      activeSessions: occupiedTables,
      activeOrders: activeOrderTotal,
      readyOrders: orderCounts.READY,
      pendingApprovalOrders: orderCounts.PENDING_APPROVAL,
      pendingWaiterAssignments,
      presentWaitersCount: waiters.filter((w) => w.availableForAssignment).length,
      missingCheckoutStaffCount,
    },
    tables: formattedTables,
    waiters,
    orders: {
      counts: orderCounts,
      items: formattedOrders,
    },
    revenue: {
      todayPaidRevenue: Number(paidBillsTodayAgg._sum.total || 0).toFixed(2),
      todayPaidCgst: Number(paidBillsTodayAgg._sum.cgst || 0).toFixed(2),
      todayPaidSgst: Number(paidBillsTodayAgg._sum.sgst || 0).toFixed(2),
      todayPaidBillsCount: paidBillsTodayAgg._count._all || 0,
      pendingBillsCount,
      todayCashCollected: Number(cashCollectedTodayAgg._sum.amount || 0).toFixed(2),
      todayCashPaymentsCount: cashCollectedTodayAgg._count._all || 0,
      recentPayments: recentPayments.map((p) => ({
        id: p.id,
        referenceNumber: p.referenceNumber,
        method: p.method,
        amount: Number(p.amount).toFixed(2),
        amountReceived: p.amountReceived !== null ? Number(p.amountReceived).toFixed(2) : Number(p.amount).toFixed(2),
        changeReturned: p.changeReturned !== null ? Number(p.changeReturned).toFixed(2) : '0.00',
        billNumber: p.bill?.billNumber ?? null,
        billStatus: p.bill?.status ?? null,
        tableNumber: p.bill?.session?.table?.number ?? null,
        guestName: p.bill?.session?.guestName ?? null,
        receivedByName: p.receivedBy?.name ?? null,
        createdAt: p.createdAt,
      })),
    },
    feedback: feedbackOverview,
  };
}

