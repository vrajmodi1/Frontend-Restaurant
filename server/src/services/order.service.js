import prisma from '../config/db.js';
import {
  emitOrderApproved,
  emitOrderCancelled,
  emitOrderCreated,
  emitOrderReady,
  emitOrderStatusChanged,
} from '../config/socket.js';
import { getFeaturedDishes, listCategories, listMenuItems } from './menu.service.js';
import { AppError } from '../utils/AppError.js';
import { calculateBillTotals, fromPaise, toPaise } from '../utils/billing.js';
import { sha256Hex } from '../utils/crypto.js';

export const STATUS_LABELS = {
  PENDING_APPROVAL: 'Pending Approval',
  WAITING: 'Waiting',
  PREPARING: 'Preparing',
  READY: 'Ready',
  SERVED: 'Served',
  CANCELLED: 'Cancelled',
};

const GUEST_CANCELLABLE_STATUSES = new Set(['PENDING_APPROVAL', 'WAITING']);

/**
 * Validate guest X-Session-Token and return the active table session.
 */
export async function requireActiveGuestSession(rawSessionToken) {
  if (!rawSessionToken || typeof rawSessionToken !== 'string' || rawSessionToken.trim().length < 16) {
    throw new AppError('A valid guest session token is required.', 401, 'SESSION_INVALID');
  }

  const sessionHash = sha256Hex(rawSessionToken.trim());
  const session = await prisma.tableSession.findUnique({
    where: { sessionTokenHash: sessionHash },
    include: {
      table: { select: { id: true, number: true, label: true, seats: true, active: true } },
      waiter: { select: { id: true, name: true } },
    },
  });

  if (!session) {
    throw new AppError('Invalid guest session token.', 401, 'SESSION_INVALID');
  }

  if (session.status === 'CLOSED') {
    throw new AppError(
      'This table session has been closed. Please scan the QR code again.',
      401,
      'SESSION_CLOSED'
    );
  }

  if (!session.table?.active) {
    throw new AppError('This table is currently inactive.', 409, 'TABLE_INACTIVE');
  }

  return session;
}

function formatOrderResponse(order, fallbackGstRate = '5.00') {
  const items = (order.items || []).map((it) => {
    const linePaise = toPaise(it.unitPrice) * it.quantity;
    return {
      id: it.id,
      menuItemId: it.menuItemId,
      name: it.name,
      unitPrice: Number(it.unitPrice).toFixed(2),
      taxRate: Number(it.taxRate).toFixed(2),
      quantity: it.quantity,
      lineTotal: fromPaise(linePaise),
      notes: it.notes,
    };
  });

  let totals = {
    subtotal: '0.00',
    taxableAmount: '0.00',
    discount: '0.00',
    serviceCharge: '0.00',
    cgst: '0.00',
    sgst: '0.00',
    grandTotal: '0.00',
    gstRate: fallbackGstRate,
  };

  if (items.length > 0) {
    const gstRate = items[0].taxRate || fallbackGstRate;
    const calc = calculateBillTotals({
      items: items.map((it) => ({ unitPrice: it.unitPrice, quantity: it.quantity })),
      discount: '0.00',
      gstRate,
      serviceChargeRate: '0.00',
      serviceChargeAccepted: false, // Never charge service charge without guest agreement
    });
    totals = {
      subtotal: calc.subtotal,
      taxableAmount: calc.subtotal,
      discount: calc.discount,
      serviceCharge: calc.serviceCharge,
      cgst: calc.cgst,
      sgst: calc.sgst,
      grandTotal: calc.total,
      gstRate,
    };
  }

  return {
    id: order.id,
    orderNumber: `ORD-${String(order.id).padStart(5, '0')}`,
    status: order.status,
    statusLabel: STATUS_LABELS[order.status] || order.status,
    canGuestCancel: GUEST_CANCELLABLE_STATUSES.has(order.status),
    notes: order.notes,
    cancelReason: order.cancelReason,
    approvedAt: order.approvedAt,
    preparingAt: order.preparingAt,
    readyAt: order.readyAt,
    servedAt: order.servedAt,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    items,
    totals,
  };
}

function buildOrderSocketPayload(order, session, extra = {}) {
  return {
    orderId: order.id,
    orderNumber: `ORD-${String(order.id).padStart(5, '0')}`,
    sessionId: session.id,
    tableId: session.tableId,
    tableNumber: session.table?.number,
    waiterId: session.waiterId,
    status: order.status,
    statusLabel: STATUS_LABELS[order.status] || order.status,
    itemCount: (order.items || []).reduce((sum, it) => sum + it.quantity, 0),
    ...extra,
  };
}

// ============================================================================
// GUEST MENU BROWSING (Reuses Phase 3 menu service; active session required)
// ============================================================================

export async function getGuestMenuBootstrap(rawSessionToken) {
  const session = await requireActiveGuestSession(rawSessionToken);
  const [settings, categories, featured] = await Promise.all([
    prisma.setting.findFirst({ orderBy: { id: 'asc' } }),
    listCategories({ publicOnly: true }),
    getFeaturedDishes(6),
  ]);

  return {
    restaurant: {
      name: settings?.restaurantName || 'Spice Courtyard',
      gstRate: settings ? Number(settings.gstRate).toFixed(2) : '5.00',
      serviceChargeRate: settings ? Number(settings.serviceChargeRate).toFixed(2) : '0.00',
      currency: 'INR',
      timezone: 'Asia/Kolkata',
    },
    session: {
      tableNumber: session.table.number,
      tableLabel: session.table.label,
      seats: session.table.seats,
      guestName: session.guestName,
      status: session.status,
      waiterName: session.waiter?.name ?? null,
    },
    categories,
    featured,
  };
}

export async function getGuestMenuItems(rawSessionToken, query) {
  await requireActiveGuestSession(rawSessionToken);
  // Guests only see active items inside active categories (unavailable items remain visible as Sold Out)
  return listMenuItems(query, { publicOnly: true });
}

// ============================================================================
// ORDER SUBMISSION (Atomic, server-calculated INR + GST, idempotent)
// ============================================================================

export async function placeGuestOrder(
  rawSessionToken,
  { items, notes = null, idempotencyKey: bodyIdemKey },
  { headerIdemKey, ipAddress, io }
) {
  const session = await requireActiveGuestSession(rawSessionToken);
  const effectiveIdemKey = (headerIdemKey || bodyIdemKey || '').trim() || null;

  if (effectiveIdemKey && (effectiveIdemKey.length < 8 || effectiveIdemKey.length > 128 || !/^[A-Za-z0-9._:-]+$/.test(effectiveIdemKey))) {
    throw new AppError('Invalid Idempotency-Key header format.', 400, 'VALIDATION_ERROR');
  }

  // Fast idempotency check before acquiring locks
  if (effectiveIdemKey) {
    const existing = await prisma.order.findUnique({
      where: { sessionId_idempotencyKey: { sessionId: session.id, idempotencyKey: effectiveIdemKey } },
      include: { items: true },
    });
    if (existing) {
      return {
        duplicate: true,
        order: formatOrderResponse(existing),
      };
    }
  }

  const settings = await prisma.setting.findFirst({ orderBy: { id: 'asc' } });
  const gstRateStr = settings ? Number(settings.gstRate).toFixed(2) : '5.00';

  let txOutcome;
  try {
    txOutcome = await prisma.$transaction(async (tx) => {
      // Lock the session row so concurrent order submissions serialize cleanly
      const lockedRows = await tx.$queryRaw`
        SELECT id, status, table_id, waiter_id
        FROM table_sessions
        WHERE id = ${session.id}
        FOR UPDATE
      `;
      const locked = Array.isArray(lockedRows) ? lockedRows[0] : null;
      if (!locked || locked.status === 'CLOSED') {
        throw new AppError('This table session is no longer active.', 401, 'SESSION_CLOSED');
      }

      // Re-check idempotency key inside lock
      if (effectiveIdemKey) {
        const dup = await tx.order.findUnique({
          where: { sessionId_idempotencyKey: { sessionId: session.id, idempotencyKey: effectiveIdemKey } },
          include: { items: true },
        });
        if (dup) {
          return { duplicate: true, order: dup };
        }
      }

      // Fetch authoritative menu item prices & status from PostgreSQL
      const uniqueIds = [...new Set(items.map((it) => it.menuItemId))];
      const dbItems = await tx.menuItem.findMany({
        where: { id: { in: uniqueIds } },
        include: { category: { select: { id: true, active: true } } },
      });
      const dbMap = new Map(dbItems.map((m) => [m.id, m]));

      const snapshotLines = [];
      for (const reqItem of items) {
        const menuItem = dbMap.get(reqItem.menuItemId);
        if (!menuItem || !menuItem.active || !menuItem.category?.active) {
          throw new AppError(
            'One or more selected dishes are inactive or unavailable.',
            400,
            'MENU_ITEM_INACTIVE'
          );
        }
        if (!menuItem.available) {
          throw new AppError(
            `"${menuItem.name}" is currently sold out. Please remove it from your cart.`,
            409,
            'MENU_ITEM_UNAVAILABLE'
          );
        }
        snapshotLines.push({
          menuItemId: menuItem.id,
          name: menuItem.name,
          unitPrice: Number(menuItem.price).toFixed(2),
          taxRate: gstRateStr,
          quantity: reqItem.quantity,
          notes: reqItem.notes || null,
        });
      }

      // Determine exact initial status:
      // First order (or no approved order yet in this session) -> PENDING_APPROVAL
      // Subsequent orders after session has been approved -> WAITING
      const priorApprovedOrder = await tx.order.findFirst({
        where: {
          sessionId: session.id,
          OR: [
            { approvedById: { not: null } },
            { status: { in: ['WAITING', 'PREPARING', 'READY', 'SERVED'] } },
          ],
        },
        select: { id: true },
      });
      const initialStatus = priorApprovedOrder ? 'WAITING' : 'PENDING_APPROVAL';

      const createdOrder = await tx.order.create({
        data: {
          sessionId: session.id,
          status: initialStatus,
          notes: notes || null,
          idempotencyKey: effectiveIdemKey,
          items: {
            create: snapshotLines,
          },
        },
        include: { items: true },
      });

      const serverTotals = calculateBillTotals({
        items: snapshotLines.map((l) => ({ unitPrice: l.unitPrice, quantity: l.quantity })),
        discount: '0.00',
        gstRate: gstRateStr,
        serviceChargeRate: '0.00',
        serviceChargeAccepted: false,
      });

      await tx.auditLog.create({
        data: {
          action: 'ORDER_CREATED',
          entity: 'orders',
          entityId: String(createdOrder.id),
          newValue: {
            sessionId: session.id,
            tableNumber: session.table.number,
            status: createdOrder.status,
            itemCount: snapshotLines.reduce((s, l) => s + l.quantity, 0),
            subtotal: serverTotals.subtotal,
            cgst: serverTotals.cgst,
            sgst: serverTotals.sgst,
            grandTotal: serverTotals.total,
          },
          ipAddress,
        },
      });

      return { duplicate: false, order: createdOrder };
    });
  } catch (err) {
    // Handle rare race on unique (session_id, idempotency_key)
    if (err?.code === 'P2002' && effectiveIdemKey) {
      const existing = await prisma.order.findUnique({
        where: { sessionId_idempotencyKey: { sessionId: session.id, idempotencyKey: effectiveIdemKey } },
        include: { items: true },
      });
      if (existing) {
        return { duplicate: true, order: formatOrderResponse(existing, gstRateStr) };
      }
    }
    throw err;
  }

  const formatted = formatOrderResponse(txOutcome.order, gstRateStr);
  if (!txOutcome.duplicate) {
    emitOrderCreated(io, {
      ...buildOrderSocketPayload(txOutcome.order, session),
      grandTotal: formatted.totals.grandTotal,
    });
  }

  return {
    duplicate: txOutcome.duplicate,
    order: formatted,
  };
}

// ============================================================================
// GUEST ORDER TRACKING & CANCELLATION
// ============================================================================

export async function listGuestOrders(rawSessionToken) {
  const session = await requireActiveGuestSession(rawSessionToken);
  const settings = await prisma.setting.findFirst({ orderBy: { id: 'asc' } });
  const gstRateStr = settings ? Number(settings.gstRate).toFixed(2) : '5.00';

  const orders = await prisma.order.findMany({
    where: { sessionId: session.id },
    orderBy: { createdAt: 'desc' },
    include: { items: { orderBy: { id: 'asc' } } },
  });

  const formattedOrders = orders.map((o) => formatOrderResponse(o, gstRateStr));

  // Combined running summary for non-cancelled orders in this session
  const activeItems = orders
    .filter((o) => o.status !== 'CANCELLED')
    .flatMap((o) => o.items.map((it) => ({ unitPrice: Number(it.unitPrice).toFixed(2), quantity: it.quantity })));

  let sessionSummary = {
    activeOrderCount: orders.filter((o) => o.status !== 'CANCELLED').length,
    subtotal: '0.00',
    cgst: '0.00',
    sgst: '0.00',
    grandTotal: '0.00',
    gstRate: gstRateStr,
  };

  if (activeItems.length > 0) {
    const calc = calculateBillTotals({
      items: activeItems,
      discount: '0.00',
      gstRate: gstRateStr,
      serviceChargeRate: '0.00',
      serviceChargeAccepted: false,
    });
    sessionSummary = {
      activeOrderCount: orders.filter((o) => o.status !== 'CANCELLED').length,
      subtotal: calc.subtotal,
      cgst: calc.cgst,
      sgst: calc.sgst,
      grandTotal: calc.total,
      gstRate: gstRateStr,
    };
  }

  return {
    tableNumber: session.table.number,
    waiterName: session.waiter?.name ?? null,
    orders: formattedOrders,
    summary: sessionSummary,
  };
}

export async function getGuestOrderById(rawSessionToken, orderId) {
  const session = await requireActiveGuestSession(rawSessionToken);
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { items: { orderBy: { id: 'asc' } } },
  });

  if (!order || order.sessionId !== session.id) {
    throw new AppError('Order not found for your table session.', 404, 'ORDER_NOT_FOUND');
  }

  return formatOrderResponse(order);
}

export async function cancelGuestOrder(rawSessionToken, orderId, reason, { ipAddress, io }) {
  const session = await requireActiveGuestSession(rawSessionToken);

  const txResult = await prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id: orderId },
      include: { items: true },
    });

    if (!order || order.sessionId !== session.id) {
      throw new AppError('Order not found for your table session.', 404, 'ORDER_NOT_FOUND');
    }

    if (!GUEST_CANCELLABLE_STATUSES.has(order.status)) {
      throw new AppError(
        `Orders in "${STATUS_LABELS[order.status]}" status cannot be cancelled by guests. Please speak with your waiter.`,
        409,
        'ORDER_NOT_CANCELLABLE'
      );
    }

    const updated = await tx.order.update({
      where: { id: orderId },
      data: {
        status: 'CANCELLED',
        cancelReason: reason,
      },
      include: { items: true },
    });

    await tx.auditLog.create({
      data: {
        action: 'ORDER_CANCELLED',
        entity: 'orders',
        entityId: String(orderId),
        oldValue: { status: order.status },
        newValue: {
          status: 'CANCELLED',
          cancelReason: reason,
          cancelledBy: 'guest',
          tableNumber: session.table.number,
        },
        ipAddress,
      },
    });

    return { previousStatus: order.status, order: updated };
  });

  emitOrderCancelled(
    io,
    buildOrderSocketPayload(txResult.order, session, {
      previousStatus: txResult.previousStatus,
      cancelReason: reason,
    })
  );

  return formatOrderResponse(txResult.order);
}

// ============================================================================
// MINIMAL STAFF APPROVAL (Unlocks subsequent orders -> WAITING; full KDS in Phase 6)
// ============================================================================

export async function approveOrder(orderId, { actor, ipAddress, io }) {
  const txResult = await prisma.$transaction(async (tx) => {
    const orderRef = await tx.order.findUnique({
      where: { id: orderId },
      select: { id: true, sessionId: true },
    });
    if (!orderRef) {
      throw new AppError('Order not found.', 404, 'ORDER_NOT_FOUND');
    }

    // Lock table_sessions BEFORE orders to match closeTableSession / placeGuestOrder lock order
    const lockedRows = await tx.$queryRaw`
      SELECT id, status, waiter_id FROM table_sessions WHERE id = ${orderRef.sessionId} FOR UPDATE
    `;
    const lockedSession = Array.isArray(lockedRows) ? lockedRows[0] : null;
    if (!lockedSession) {
      throw new AppError('Table session not found.', 404, 'SESSION_NOT_FOUND');
    }

    const order = await tx.order.findUnique({
      where: { id: orderId },
      include: {
        items: true,
        session: {
          include: {
            table: { select: { id: true, number: true } },
          },
        },
      },
    });

    if (!order) {
      throw new AppError('Order not found.', 404, 'ORDER_NOT_FOUND');
    }

    if (actor.role === 'WAITER' && lockedSession.waiter_id !== actor.id) {
      throw new AppError('You can only approve orders for your assigned tables.', 403, 'FORBIDDEN');
    }

    if (lockedSession.status === 'CLOSED') {
      throw new AppError('Cannot approve an order on a closed session.', 409, 'SESSION_CLOSED');
    }

    if (order.status !== 'PENDING_APPROVAL') {
      throw new AppError(
        `Only Pending Approval orders can be approved (current: ${STATUS_LABELS[order.status]}).`,
        409,
        'INVALID_STATUS_TRANSITION'
      );
    }

    // Atomic conditional update prevents duplicate approvals under concurrent clicks
    const updatedCount = await tx.order.updateMany({
      where: { id: orderId, status: 'PENDING_APPROVAL' },
      data: {
        status: 'WAITING',
        approvedById: actor.id,
        approvedAt: new Date(),
      },
    });
    if (updatedCount.count === 0) {
      throw new AppError('Order has already been approved or updated.', 409, 'INVALID_STATUS_TRANSITION');
    }

    const updated = await tx.order.findUnique({
      where: { id: orderId },
      include: { items: { orderBy: { id: 'asc' } } },
    });

    await tx.auditLog.create({
      data: {
        userId: actor.id,
        action: 'ORDER_APPROVED',
        entity: 'orders',
        entityId: String(orderId),
        oldValue: { status: 'PENDING_APPROVAL' },
        newValue: { status: 'WAITING', approvedBy: actor.id, tableNumber: order.session.table.number },
        ipAddress,
      },
    });

    return { order: updated, session: order.session };
  });

  const payload = buildOrderSocketPayload(txResult.order, txResult.session, {
    approvedBy: actor.name,
  });
  emitOrderApproved(io, payload);
  emitOrderStatusChanged(io, payload);

  return formatOrderResponse(txResult.order);
}

/**
 * Staff reject/cancel a pending approval order with required reason (soft cancel).
 */
export async function rejectPendingOrder(orderId, reason, { actor, ipAddress, io }) {
  const txResult = await prisma.$transaction(async (tx) => {
    const orderRef = await tx.order.findUnique({
      where: { id: orderId },
      select: { id: true, sessionId: true },
    });
    if (!orderRef) {
      throw new AppError('Order not found.', 404, 'ORDER_NOT_FOUND');
    }

    // Lock table_sessions BEFORE orders to match closeTableSession / placeGuestOrder lock order
    const lockedRows = await tx.$queryRaw`
      SELECT id, status, waiter_id FROM table_sessions WHERE id = ${orderRef.sessionId} FOR UPDATE
    `;
    const lockedSession = Array.isArray(lockedRows) ? lockedRows[0] : null;
    if (!lockedSession) {
      throw new AppError('Table session not found.', 404, 'SESSION_NOT_FOUND');
    }

    const order = await tx.order.findUnique({
      where: { id: orderId },
      include: {
        items: true,
        session: { include: { table: { select: { id: true, number: true } } } },
      },
    });
    if (!order) {
      throw new AppError('Order not found.', 404, 'ORDER_NOT_FOUND');
    }
    if (actor.role === 'WAITER' && lockedSession.waiter_id !== actor.id) {
      throw new AppError('You can only reject orders for your assigned tables.', 403, 'FORBIDDEN');
    }
    if (lockedSession.status === 'CLOSED') {
      throw new AppError('Cannot reject an order on a closed session.', 409, 'SESSION_CLOSED');
    }

    const updatedCount = await tx.order.updateMany({
      where: { id: orderId, status: 'PENDING_APPROVAL' },
      data: { status: 'CANCELLED', cancelReason: reason },
    });
    if (updatedCount.count === 0) {
      throw new AppError(
        `Only Pending Approval orders can be rejected here (current: ${STATUS_LABELS[order.status]}).`,
        409,
        'INVALID_STATUS_TRANSITION'
      );
    }

    const updated = await tx.order.findUnique({
      where: { id: orderId },
      include: { items: { orderBy: { id: 'asc' } } },
    });

    await tx.auditLog.create({
      data: {
        userId: actor.id,
        action: 'ORDER_REJECTED',
        entity: 'orders',
        entityId: String(orderId),
        oldValue: { status: 'PENDING_APPROVAL' },
        newValue: { status: 'CANCELLED', cancelReason: reason, tableNumber: order.session.table.number },
        ipAddress,
      },
    });

    return { order: updated, session: order.session };
  });

  emitOrderCancelled(
    io,
    buildOrderSocketPayload(txResult.order, txResult.session, {
      previousStatus: 'PENDING_APPROVAL',
      cancelReason: reason,
    })
  );

  return formatOrderResponse(txResult.order);
}

// ============================================================================
// PHASE 6 — KITCHEN KDS (CHEF)
// ============================================================================

export async function listKitchenOrders() {
  const orders = await prisma.order.findMany({
    where: {
      status: { in: ['WAITING', 'PREPARING', 'READY'] },
      session: { status: { not: 'CLOSED' } },
    },
    orderBy: { createdAt: 'asc' }, // Oldest orders first!
    include: {
      items: { orderBy: { id: 'asc' } },
      session: {
        select: {
          id: true,
          guestName: true,
          waiterId: true,
          table: { select: { id: true, number: true, label: true } },
          waiter: { select: { id: true, name: true } },
        },
      },
    },
  });

  const nowMs = Date.now();
  const formatted = orders.map((o) => ({
    ...formatOrderResponse(o),
    sessionId: o.session.id,
    tableId: o.session.table.id,
    tableNumber: o.session.table.number,
    tableLabel: o.session.table.label,
    guestName: o.session.guestName,
    waiterId: o.session.waiterId,
    waiterName: o.session.waiter?.name ?? null,
    elapsedSeconds: Math.max(0, Math.floor((nowMs - new Date(o.createdAt).getTime()) / 1000)),
  }));

  return {
    waiting: formatted.filter((o) => o.status === 'WAITING'),
    preparing: formatted.filter((o) => o.status === 'PREPARING'),
    ready: formatted.filter((o) => o.status === 'READY'),
  };
}

export async function transitionKitchenOrder(orderId, targetStatus, { actor, ipAddress, io }) {
  const validFrom = targetStatus === 'PREPARING' ? 'WAITING' : targetStatus === 'READY' ? 'PREPARING' : null;
  if (!validFrom) {
    throw new AppError('Invalid kitchen status transition.', 400, 'INVALID_STATUS_TRANSITION');
  }

  const now = new Date();
  const txResult = await prisma.$transaction(async (tx) => {
    const existing = await tx.order.findUnique({
      where: { id: orderId },
      include: {
        session: {
          include: {
            table: { select: { id: true, number: true } },
          },
        },
      },
    });
    if (!existing) {
      throw new AppError('Order not found.', 404, 'ORDER_NOT_FOUND');
    }
    if (existing.session.status === 'CLOSED') {
      throw new AppError('Cannot update an order on a closed session.', 409, 'SESSION_CLOSED');
    }

    const updateData =
      targetStatus === 'PREPARING'
        ? { status: 'PREPARING', preparingById: actor.id, preparingAt: now }
        : { status: 'READY', readyById: actor.id, readyAt: now };

    const countRes = await tx.order.updateMany({
      where: { id: orderId, status: validFrom },
      data: updateData,
    });
    if (countRes.count === 0) {
      throw new AppError(
        `Cannot move order from "${STATUS_LABELS[existing.status]}" to "${STATUS_LABELS[targetStatus]}".`,
        409,
        'INVALID_STATUS_TRANSITION'
      );
    }

    const updated = await tx.order.findUnique({
      where: { id: orderId },
      include: { items: { orderBy: { id: 'asc' } } },
    });

    await tx.auditLog.create({
      data: {
        userId: actor.id,
        action: targetStatus === 'PREPARING' ? 'ORDER_PREPARING' : 'ORDER_READY',
        entity: 'orders',
        entityId: String(orderId),
        oldValue: { status: validFrom },
        newValue: { status: targetStatus, tableNumber: existing.session.table.number },
        ipAddress,
      },
    });

    return { order: updated, session: existing.session };
  });

  const payload = buildOrderSocketPayload(txResult.order, txResult.session, {
    items: txResult.order.items.map((it) => ({ name: it.name, quantity: it.quantity })),
    updatedBy: actor.name,
  });

  if (targetStatus === 'READY') {
    emitOrderReady(io, payload);
  }
  emitOrderStatusChanged(io, payload);

  return formatOrderResponse(txResult.order);
}

// ============================================================================
// PHASE 6 — WAITER DASHBOARD & SERVED ACTION
// ============================================================================

export async function getWaiterDashboard(actor) {
  const sessionWhere = {
    status: { not: 'CLOSED' },
    waiterId: actor.id,
  };

  const sessions = await prisma.tableSession.findMany({
    where: sessionWhere,
    orderBy: { createdAt: 'asc' },
    include: {
      table: { select: { id: true, number: true, label: true, seats: true } },
      orders: {
        where: { status: { not: 'CANCELLED' } },
        orderBy: { createdAt: 'asc' },
        include: { items: { orderBy: { id: 'asc' } } },
      },
    },
  });

  const tables = sessions.map((s) => ({
    sessionId: s.id,
    sessionStatus: s.status,
    billRequested: s.status === 'BILL_REQUESTED',
    tableId: s.table.id,
    tableNumber: s.table.number,
    tableLabel: s.table.label,
    seats: s.table.seats,
    guestName: s.guestName,
    openedAt: s.createdAt,
    activeOrderCount: s.orders.filter((o) => o.status !== 'SERVED').length,
    readyOrderCount: s.orders.filter((o) => o.status === 'READY').length,
    pendingApprovalCount: s.orders.filter((o) => o.status === 'PENDING_APPROVAL').length,
    orders: s.orders.map((o) => ({
      ...formatOrderResponse(o),
      tableNumber: s.table.number,
      guestName: s.guestName,
    })),
  }));

  const readyOrders = tables
    .flatMap((t) => t.orders)
    .filter((o) => o.status === 'READY')
    .sort((a, b) => new Date(a.readyAt || a.createdAt) - new Date(b.readyAt || b.createdAt));

  // Recent waiter calls & bill requests from audit logs for this waiter's open sessions
  const openSessionIds = sessions.map((s) => String(s.id));
  const recentAlerts =
    openSessionIds.length > 0
      ? await prisma.auditLog.findMany({
          where: {
            action: { in: ['WAITER_CALLED', 'BILL_REQUESTED'] },
            entity: 'table_sessions',
            entityId: { in: openSessionIds },
          },
          orderBy: { createdAt: 'desc' },
          take: 15,
        })
      : [];

  return {
    tables,
    readyOrders,
    recentAlerts: recentAlerts.map((a) => ({
      id: a.id,
      type: a.action,
      sessionId: Number(a.entityId),
      tableNumber: a.newValue?.tableNumber ?? null,
      note: a.newValue?.note ?? null,
      at: a.createdAt,
    })),
  };
}

export async function markOrderServed(orderId, { actor, ipAddress, io }) {
  const now = new Date();
  const txResult = await prisma.$transaction(async (tx) => {
    const existing = await tx.order.findUnique({
      where: { id: orderId },
      include: {
        session: {
          include: { table: { select: { id: true, number: true } } },
        },
      },
    });
    if (!existing) {
      throw new AppError('Order not found.', 404, 'ORDER_NOT_FOUND');
    }
    if (actor.role === 'WAITER' && existing.session.waiterId !== actor.id) {
      throw new AppError('You can only mark orders SERVED for your assigned tables.', 403, 'FORBIDDEN');
    }
    if (existing.session.status === 'CLOSED') {
      throw new AppError('Cannot update an order on a closed session.', 409, 'SESSION_CLOSED');
    }

    const countRes = await tx.order.updateMany({
      where: { id: orderId, status: 'READY' },
      data: {
        status: 'SERVED',
        servedById: actor.id,
        servedAt: now,
      },
    });
    if (countRes.count === 0) {
      throw new AppError(
        `Only READY orders can be marked SERVED (current: ${STATUS_LABELS[existing.status]}).`,
        409,
        'INVALID_STATUS_TRANSITION'
      );
    }

    const updated = await tx.order.findUnique({
      where: { id: orderId },
      include: { items: { orderBy: { id: 'asc' } } },
    });

    await tx.auditLog.create({
      data: {
        userId: actor.id,
        action: 'ORDER_SERVED',
        entity: 'orders',
        entityId: String(orderId),
        oldValue: { status: 'READY' },
        newValue: { status: 'SERVED', tableNumber: existing.session.table.number },
        ipAddress,
      },
    });

    return { order: updated, session: existing.session };
  });

  emitOrderStatusChanged(
    io,
    buildOrderSocketPayload(txResult.order, txResult.session, { updatedBy: actor.name })
  );

  return formatOrderResponse(txResult.order);
}

/**
 * List orders currently awaiting approval (PENDING_APPROVAL).
 * - OWNER & RECEPTIONIST see all tables' pending orders.
 * - WAITER sees only pending orders for tables assigned to them.
 */
export async function listPendingApprovalOrders(actor) {
  const where = {
    status: 'PENDING_APPROVAL',
    session: {
      status: { not: 'CLOSED' },
      ...(actor.role === 'WAITER' ? { waiterId: actor.id } : {}),
    },
  };

  const orders = await prisma.order.findMany({
    where,
    orderBy: { createdAt: 'asc' },
    include: {
      items: { orderBy: { id: 'asc' } },
      session: {
        select: {
          id: true,
          guestName: true,
          waiterId: true,
          table: { select: { id: true, number: true, label: true } },
          waiter: { select: { id: true, name: true } },
        },
      },
    },
  });

  return orders.map((o) => ({
    ...formatOrderResponse(o),
    sessionId: o.session.id,
    tableId: o.session.table.id,
    tableNumber: o.session.table.number,
    tableLabel: o.session.table.label,
    guestName: o.session.guestName,
    waiterId: o.session.waiterId,
    waiterName: o.session.waiter?.name ?? null,
  }));
}

/**
 * Authorized staff cancellation (OWNER / RECEPTIONIST) with mandatory reason.
 * Never bypasses kitchen prep rules: allowed only for PENDING_APPROVAL or WAITING orders.
 */
export async function cancelOrderByStaff(orderId, reason, { actor, ipAddress, io }) {
  if (!['OWNER', 'RECEPTIONIST'].includes(actor.role)) {
    throw new AppError('Only the Owner or Receptionist may cancel orders here.', 403, 'FORBIDDEN');
  }

  const cleanReason = String(reason || '').trim();
  if (cleanReason.length < 3) {
    throw new AppError('A cancellation reason of at least 3 characters is required.', 400, 'REASON_REQUIRED');
  }

  const txResult = await prisma.$transaction(async (tx) => {
    const orderRef = await tx.order.findUnique({
      where: { id: orderId },
      select: { id: true, sessionId: true },
    });
    if (!orderRef) {
      throw new AppError('Order not found.', 404, 'ORDER_NOT_FOUND');
    }

    // Lock table_sessions BEFORE orders to match closeTableSession / placeGuestOrder lock order
    const lockedRows = await tx.$queryRaw`
      SELECT id, status, waiter_id FROM table_sessions WHERE id = ${orderRef.sessionId} FOR UPDATE
    `;
    const lockedSession = Array.isArray(lockedRows) ? lockedRows[0] : null;
    if (!lockedSession) {
      throw new AppError('Table session not found.', 404, 'SESSION_NOT_FOUND');
    }
    if (lockedSession.status === 'CLOSED') {
      throw new AppError('Cannot cancel an order on a closed session.', 409, 'SESSION_CLOSED');
    }

    const existing = await tx.order.findUnique({
      where: { id: orderId },
      include: {
        items: { orderBy: { id: 'asc' } },
        session: {
          include: {
            table: { select: { id: true, number: true } },
            waiter: { select: { id: true, name: true } },
          },
        },
      },
    });
    if (!existing) {
      throw new AppError('Order not found.', 404, 'ORDER_NOT_FOUND');
    }
    if (!GUEST_CANCELLABLE_STATUSES.has(existing.status)) {
      throw new AppError(
        `Cannot cancel an order in ${existing.status} status. Only PENDING_APPROVAL or WAITING orders may be cancelled.`,
        409,
        'ORDER_NOT_CANCELLABLE'
      );
    }

    const updated = await tx.order.update({
      where: { id: orderId },
      data: {
        status: 'CANCELLED',
        cancelReason: cleanReason,
      },
      include: { items: { orderBy: { id: 'asc' } } },
    });

    await tx.auditLog.create({
      data: {
        userId: actor.id,
        action: 'ORDER_CANCELLED_BY_STAFF',
        entity: 'orders',
        entityId: String(orderId),
        oldValue: { status: existing.status },
        newValue: {
          status: 'CANCELLED',
          reason: cleanReason,
          tableNumber: existing.session.table.number,
        },
        ipAddress,
      },
    });

    return { order: updated, previousStatus: existing.status, session: existing.session };
  });

  emitOrderCancelled(
    io,
    buildOrderSocketPayload(txResult.order, txResult.session, {
      previousStatus: txResult.previousStatus,
      reason: cleanReason,
      cancelledBy: actor.name,
    })
  );

  return formatOrderResponse(txResult.order);
}

