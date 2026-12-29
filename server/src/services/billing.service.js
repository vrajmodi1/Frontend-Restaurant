import prisma from '../config/db.js';
import {
  emitBillGenerated,
  emitBillPaid,
  emitFeedbackSubmitted,
  emitPaymentReceived,
} from '../config/socket.js';
import { AppError } from '../utils/AppError.js';
import { writeAuditLog } from '../utils/audit.js';
import { calculateBillTotals, fromPaise, toPaise } from '../utils/billing.js';
import { sha256Hex } from '../utils/crypto.js';
import { buildReceiptPdfBuffer } from '../utils/receiptPdf.js';

function getIstYear() {
  const istMs = Date.now() + (5 * 60 + 30) * 60 * 1000;
  return new Date(istMs).getUTCFullYear();
}

const BILL_GENERATE_TX_OPTIONS = {
  maxWait: 5000,
  timeout: 10000,
};

async function generateNextBillNumber(tx) {
  const year = getIstYear();
  const prefix = `INV-${year}-`;
  const likePattern = `inv-${year}-%`;
  const regexPattern = `^inv-${year}-([0-9]{1,9})$`;
  const rows = await tx.$queryRaw`
    SELECT COALESCE(
      MAX((SUBSTRING(LOWER(bill_number) FROM ${regexPattern}))::int),
      0
    ) AS max_seq
    FROM bills
    WHERE LOWER(bill_number) LIKE ${likePattern}
  `;
  const maxSeq = Number(rows?.[0]?.max_seq || 0);
  return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
}

async function generateNextPaymentRef(tx) {
  const year = getIstYear();
  const prefix = `PAY-${year}-`;
  const existing = await tx.payment.findMany({
    where: { referenceNumber: { startsWith: prefix, mode: 'insensitive' } },
    select: { referenceNumber: true },
  });
  let maxSeq = 0;
  for (const row of existing) {
    const m = row.referenceNumber?.match(/^PAY-\d{4}-(\d+)$/);
    if (m) {
      const n = Number(m[1]);
      if (n > maxSeq) maxSeq = n;
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
}

function collectServedItems(orders) {
  return orders
    .filter((o) => o.status === 'SERVED')
    .flatMap((o) =>
      (o.items || []).map((it) => ({
        id: it.id,
        orderId: o.id,
        name: it.name,
        unitPrice: Number(it.unitPrice).toFixed(2),
        taxRate: Number(it.taxRate).toFixed(2),
        quantity: it.quantity,
        lineTotal: fromPaise(toPaise(it.unitPrice) * it.quantity),
        notes: it.notes,
      }))
    );
}

function formatBill(bill) {
  const items = bill.session?.orders ? collectServedItems(bill.session.orders) : [];
  return {
    id: bill.id,
    sessionId: bill.sessionId,
    billNumber: bill.billNumber,
    tableId: bill.session?.table?.id ?? null,
    tableNumber: bill.session?.table?.number ?? null,
    guestName: bill.session?.guestName ?? null,
    sessionStatus: bill.session?.status ?? null,
    waiterId: bill.session?.waiterId ?? null,
    waiterName: bill.session?.waiter?.name ?? null,
    subtotal: Number(bill.subtotal).toFixed(2),
    discount: Number(bill.discount).toFixed(2),
    discountReason: bill.discountReason,
    serviceCharge: Number(bill.serviceCharge).toFixed(2),
    serviceChargeAccepted: bill.serviceChargeAccepted,
    gstRate: Number(bill.gstRate).toFixed(2),
    cgst: Number(bill.cgst).toFixed(2),
    sgst: Number(bill.sgst).toFixed(2),
    total: Number(bill.total).toFixed(2),
    status: bill.status,
    cancelReason: bill.cancelReason,
    items,
    payments: (bill.payments || []).map((p) => ({
      id: p.id,
      method: p.method,
      amount: Number(p.amount).toFixed(2),
      amountReceived: p.amountReceived !== null ? Number(p.amountReceived).toFixed(2) : Number(p.amount).toFixed(2),
      changeReturned: p.changeReturned !== null ? Number(p.changeReturned).toFixed(2) : '0.00',
      referenceNumber: p.referenceNumber,
      receivedById: p.receivedById,
      receivedByName: p.receivedBy?.name ?? null,
      createdAt: p.createdAt,
    })),
    feedbackSubmitted: Boolean(bill.feedback || bill.session?.feedback),
    createdAt: bill.createdAt,
    updatedAt: bill.updatedAt,
  };
}

const BILL_INCLUDE = {
  session: {
    include: {
      table: { select: { id: true, number: true, label: true } },
      waiter: { select: { id: true, name: true } },
      feedback: { select: { id: true, rating: true, comment: true, createdAt: true } },
      orders: {
        orderBy: { createdAt: 'asc' },
        include: { items: { orderBy: { id: 'asc' } } },
      },
    },
  },
  payments: {
    orderBy: { createdAt: 'desc' },
    include: { receivedBy: { select: { id: true, name: true } } },
  },
  feedback: { select: { id: true, rating: true, comment: true, createdAt: true } },
};

async function requireGuestSessionByToken(rawSessionToken, { allowClosed = false } = {}) {
  if (!rawSessionToken || typeof rawSessionToken !== 'string' || rawSessionToken.trim().length < 16) {
    throw new AppError('Valid guest session token is required.', 401, 'SESSION_INVALID');
  }
  const session = await prisma.tableSession.findUnique({
    where: { sessionTokenHash: sha256Hex(rawSessionToken.trim()) },
    include: {
      table: { select: { id: true, number: true } },
      waiter: { select: { id: true, name: true } },
    },
  });
  if (!session) {
    throw new AppError('Invalid guest session token.', 401, 'SESSION_INVALID');
  }
  if (!allowClosed && session.status === 'CLOSED') {
    throw new AppError('This table session has been closed.', 401, 'SESSION_CLOSED');
  }
  return session;
}

// ============================================================================
// BILL GENERATION
// ============================================================================

function isUniqueTarget(err, columnName) {
  if (err?.code !== 'P2002') return false;
  const target = err?.meta?.target;
  if (Array.isArray(target)) return target.some((t) => String(t).toLowerCase().includes(columnName.toLowerCase()));
  return String(target || '').toLowerCase().includes(columnName.toLowerCase());
}

export async function generateBillForSession(
  sessionId,
  { discount = '0.00', discountReason = null, serviceChargeAccepted = false },
  { actor, ipAddress, io }
) {
  if (Number(discount) > 0 && !['OWNER', 'RECEPTIONIST'].includes(actor.role)) {
    throw new AppError(
      'Only the Owner or Receptionist may apply discounts.',
      403,
      'DISCOUNT_NOT_AUTHORIZED'
    );
  }

  // Read-only settings lookup outside the transaction to minimize lock duration
  const settings = await prisma.setting.findFirst({
    orderBy: { id: 'asc' },
    select: { gstRate: true, serviceChargeRate: true },
  });
  const gstRateStr = settings ? Number(settings.gstRate).toFixed(2) : '5.00';
  const scRateStr = settings ? Number(settings.serviceChargeRate).toFixed(2) : '0.00';
  const scAccepted = Boolean(serviceChargeAccepted) && Number(scRateStr) > 0;

  let createdBillId;
  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      createdBillId = await prisma.$transaction(async (tx) => {
        // Lock ONLY table_sessions (not dining_tables) to serialize concurrent bill generation
        const lockedRows = await tx.$queryRaw`
          SELECT ts.id, ts.status, ts.table_id, ts.waiter_id, dt.number AS table_number
          FROM table_sessions ts
          JOIN dining_tables dt ON dt.id = ts.table_id
          WHERE ts.id = ${sessionId}
          FOR UPDATE OF ts
        `;
        const locked = Array.isArray(lockedRows) ? lockedRows[0] : null;
        if (!locked) {
          throw new AppError('Table session not found.', 404, 'SESSION_NOT_FOUND');
        }
        if (locked.status === 'CLOSED') {
          throw new AppError('Cannot generate a bill for a closed session.', 409, 'SESSION_CLOSED');
        }

        if (actor.role === 'WAITER' && locked.waiter_id !== actor.id) {
          throw new AppError('You can only generate bills for your assigned tables.', 403, 'FORBIDDEN');
        }

        const existingBill = await tx.bill.findUnique({
          where: { sessionId },
          select: { id: true, billNumber: true },
        });
        if (existingBill) {
          throw new AppError(
            `A bill (${existingBill.billNumber}) has already been generated for this session.`,
            409,
            'BILL_ALREADY_EXISTS'
          );
        }

        // Single JOIN query fetches only the columns required for exact paise calculation
        const servedItems = await tx.$queryRaw`
          SELECT oi.unit_price, oi.quantity
          FROM orders o
          JOIN order_items oi ON oi.order_id = o.id
          WHERE o.session_id = ${sessionId} AND o.status = 'SERVED'
          ORDER BY o.created_at ASC, oi.id ASC
        `;
        if (!Array.isArray(servedItems) || servedItems.length === 0) {
          throw new AppError(
            'Cannot generate a bill: there are no SERVED orders in this session.',
            400,
            'NO_SERVED_ORDERS'
          );
        }

        const totals = calculateBillTotals({
          items: servedItems.map((it) => ({
            unitPrice: it.unit_price,
            quantity: Number(it.quantity),
          })),
          discount,
          gstRate: gstRateStr,
          serviceChargeRate: scRateStr,
          serviceChargeAccepted: scAccepted,
        });

        const billNumber = await generateNextBillNumber(tx);
        const cleanDiscountReason = Number(totals.discount) > 0 ? discountReason.trim() : null;

        // Avoid heavy BILL_INCLUDE nested SELECTs while holding the session row lock
        const bill = await tx.bill.create({
          data: {
            sessionId,
            billNumber,
            subtotal: totals.subtotal,
            discount: totals.discount,
            discountReason: cleanDiscountReason,
            serviceCharge: totals.serviceCharge,
            serviceChargeAccepted: scAccepted,
            gstRate: gstRateStr,
            cgst: totals.cgst,
            sgst: totals.sgst,
            total: totals.total,
            status: 'PENDING',
            generatedById: actor.id,
          },
          select: { id: true, billNumber: true },
        });

        if (locked.status === 'OPEN') {
          await tx.tableSession.update({
            where: { id: sessionId },
            data: { status: 'BILL_REQUESTED' },
          });
        }

        const auditEntries = [
          {
            userId: actor.id,
            action: 'BILL_GENERATED',
            entity: 'bills',
            entityId: String(bill.id),
            newValue: {
              billNumber: bill.billNumber,
              sessionId,
              tableNumber: Number(locked.table_number),
              subtotal: totals.subtotal,
              discount: totals.discount,
              serviceCharge: totals.serviceCharge,
              cgst: totals.cgst,
              sgst: totals.sgst,
              total: totals.total,
            },
            ipAddress,
          },
        ];

        if (Number(totals.discount) > 0) {
          auditEntries.push({
            userId: actor.id,
            action: 'DISCOUNT_APPLIED',
            entity: 'bills',
            entityId: String(bill.id),
            oldValue: { discount: '0.00' },
            newValue: {
              billNumber: bill.billNumber,
              discount: totals.discount,
              reason: cleanDiscountReason,
            },
            ipAddress,
          });
        }

        await tx.auditLog.createMany({ data: auditEntries });

        return bill.id;
      }, BILL_GENERATE_TX_OPTIONS);
      break;
    } catch (err) {
      if (err?.code === 'P2002' && isUniqueTarget(err, 'bill_number') && attempt < maxAttempts) {
        continue;
      }
      if (err?.code === 'P2002') {
        if (isUniqueTarget(err, 'bill_number')) {
          throw new AppError('Could not allocate a unique bill number. Please retry.', 409, 'BILL_NUMBER_CONFLICT');
        }
        throw new AppError('A bill has already been generated for this session.', 409, 'BILL_ALREADY_EXISTS');
      }
      throw err;
    }
  }

  // Hydrate full bill details for the HTTP response AFTER commit & lock release
  const createdBill = await prisma.bill.findUnique({
    where: { id: createdBillId },
    include: BILL_INCLUDE,
  });

  const formatted = formatBill(createdBill);
  emitBillGenerated(io, {
    billId: formatted.id,
    billNumber: formatted.billNumber,
    sessionId: formatted.sessionId,
    tableNumber: formatted.tableNumber,
    waiterId: formatted.waiterId,
    total: formatted.total,
    status: formatted.status,
  });

  return formatted;
}

/**
 * Guest explicitly agrees to / declines optional service charge before bill payment.
 */
export async function updateGuestServiceChargeConsent(rawSessionToken, accepted, { ipAddress, io }) {
  const session = await requireGuestSessionByToken(rawSessionToken);
  const settings = await prisma.setting.findFirst({ orderBy: { id: 'asc' } });
  const scRateStr = settings ? Number(settings.serviceChargeRate).toFixed(2) : '0.00';

  if (accepted && Number(scRateStr) <= 0) {
    throw new AppError('Service charge is currently disabled by the restaurant.', 400, 'SERVICE_CHARGE_DISABLED');
  }

  const updated = await prisma.$transaction(async (tx) => {
    // Serialize concurrent service-charge consent changes against payment recording
    const lockedRows = await tx.$queryRaw`
      SELECT id, status FROM bills WHERE session_id = ${session.id} FOR UPDATE
    `;
    const locked = Array.isArray(lockedRows) ? lockedRows[0] : null;
    if (!locked) {
      throw new AppError('No bill has been generated yet for your table.', 404, 'BILL_NOT_FOUND');
    }
    if (locked.status !== 'PENDING') {
      throw new AppError('Cannot modify service charge after bill is paid or cancelled.', 409, 'BILL_LOCKED');
    }

    const bill = await tx.bill.findUnique({
      where: { id: locked.id },
      include: {
        session: {
          include: {
            orders: { where: { status: 'SERVED' }, include: { items: true } },
          },
        },
      },
    });
    if (!bill) {
      throw new AppError('No bill has been generated yet for your table.', 404, 'BILL_NOT_FOUND');
    }

    const servedItems = collectServedItems(bill.session.orders);
    const totals = calculateBillTotals({
      items: servedItems.map((it) => ({ unitPrice: it.unitPrice, quantity: it.quantity })),
      discount: Number(bill.discount).toFixed(2),
      gstRate: Number(bill.gstRate).toFixed(2),
      serviceChargeRate: scRateStr,
      serviceChargeAccepted: accepted,
    });

    const saved = await tx.bill.update({
      where: { id: bill.id },
      data: {
        serviceCharge: totals.serviceCharge,
        serviceChargeAccepted: accepted,
        cgst: totals.cgst,
        sgst: totals.sgst,
        total: totals.total,
      },
      include: BILL_INCLUDE,
    });

    await tx.auditLog.create({
      data: {
        action: 'SERVICE_CHARGE_CONSENT_UPDATED',
        entity: 'bills',
        entityId: String(bill.id),
        oldValue: { accepted: bill.serviceChargeAccepted, total: Number(bill.total).toFixed(2) },
        newValue: { accepted, serviceCharge: totals.serviceCharge, total: totals.total },
        ipAddress,
      },
    });

    return saved;
  });

  const formatted = formatBill(updated);
  emitBillGenerated(io, {
    billId: formatted.id,
    billNumber: formatted.billNumber,
    sessionId: formatted.sessionId,
    tableNumber: formatted.tableNumber,
    waiterId: formatted.waiterId,
    total: formatted.total,
    status: formatted.status,
  });

  return formatted;
}

// ============================================================================
// CASH PAYMENTS (CASH only in v1)
// ============================================================================

export async function recordCashPayment(
  billId,
  { method = 'CASH', amountReceived, idempotencyKey },
  { actor, headerIdemKey, ipAddress, io }
) {
  if (method !== 'CASH') {
    throw new AppError('Only CASH payments are supported in this version.', 400, 'PAYMENT_METHOD_NOT_ENABLED');
  }

  const effectiveIdemKey = (headerIdemKey || idempotencyKey || '').trim() || null;

  if (effectiveIdemKey) {
    const dupPay = await prisma.payment.findUnique({
      where: { idempotencyKey: effectiveIdemKey },
      include: { bill: { include: BILL_INCLUDE }, receivedBy: { select: { id: true, name: true } } },
    });
    if (dupPay) {
      return {
        duplicate: true,
        bill: formatBill(dupPay.bill),
        payment: {
          id: dupPay.id,
          method: dupPay.method,
          amount: Number(dupPay.amount).toFixed(2),
          amountReceived: Number(dupPay.amountReceived || dupPay.amount).toFixed(2),
          changeReturned: Number(dupPay.changeReturned || 0).toFixed(2),
          referenceNumber: dupPay.referenceNumber,
          receivedByName: dupPay.receivedBy?.name ?? null,
          createdAt: dupPay.createdAt,
        },
      };
    }
  }

  let txResult;
  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      txResult = await prisma.$transaction(async (tx) => {
    const lockedRows = await tx.$queryRaw`
      SELECT id, status, total, session_id, bill_number FROM bills WHERE id = ${billId} FOR UPDATE
    `;
    const locked = Array.isArray(lockedRows) ? lockedRows[0] : null;
    if (!locked) {
      throw new AppError('Bill not found.', 404, 'BILL_NOT_FOUND');
    }

    const session = await tx.tableSession.findUnique({
      where: { id: locked.session_id },
      select: { id: true, waiterId: true, tableId: true },
    });
    if (actor.role === 'WAITER' && session.waiterId !== actor.id) {
      throw new AppError('You can only collect payment for your assigned tables.', 403, 'FORBIDDEN');
    }

    if (locked.status === 'PAID') {
      throw new AppError(`Bill ${locked.bill_number} has already been paid.`, 409, 'BILL_ALREADY_PAID');
    }
    if (locked.status === 'CANCELLED') {
      throw new AppError(`Bill ${locked.bill_number} has been cancelled.`, 409, 'BILL_CANCELLED');
    }

    const billTotalPaise = toPaise(locked.total);
    const receivedPaise = toPaise(amountReceived);
    if (receivedPaise < billTotalPaise) {
      throw new AppError(
        `Insufficient cash amount. Due: INR ${fromPaise(billTotalPaise)}, received: INR ${fromPaise(receivedPaise)}.`,
        400,
        'INSUFFICIENT_AMOUNT'
      );
    }

    const changePaise = receivedPaise - billTotalPaise;
    const referenceNumber = await generateNextPaymentRef(tx);

    const payment = await tx.payment.create({
      data: {
        billId,
        method: 'CASH',
        amount: fromPaise(billTotalPaise),
        amountReceived: fromPaise(receivedPaise),
        changeReturned: fromPaise(changePaise),
        referenceNumber,
        idempotencyKey: effectiveIdemKey,
        receivedById: actor.id,
      },
      include: { receivedBy: { select: { id: true, name: true } } },
    });

    const updatedBill = await tx.bill.update({
      where: { id: billId },
      data: { status: 'PAID' },
      include: BILL_INCLUDE,
    });

    await tx.auditLog.create({
      data: {
        userId: actor.id,
        action: 'PAYMENT_RECEIVED',
        entity: 'payments',
        entityId: String(payment.id),
        newValue: {
          billId,
          billNumber: updatedBill.billNumber,
          method: 'CASH',
          amount: fromPaise(billTotalPaise),
          amountReceived: fromPaise(receivedPaise),
          changeReturned: fromPaise(changePaise),
          referenceNumber,
        },
        ipAddress,
      },
    });

    await tx.auditLog.create({
      data: {
        userId: actor.id,
        action: 'BILL_PAID',
        entity: 'bills',
        entityId: String(billId),
        oldValue: { status: 'PENDING' },
        newValue: { status: 'PAID', billNumber: updatedBill.billNumber, paymentRef: referenceNumber },
        ipAddress,
      },
    });

    return { payment, bill: updatedBill };
  });
      break;
    } catch (err) {
      if (err?.code === 'P2002' && isUniqueTarget(err, 'reference_number') && attempt < maxAttempts) {
        continue;
      }
      if (err?.code === 'P2002' && isUniqueTarget(err, 'idempotency_key') && effectiveIdemKey) {
        const dupPay = await prisma.payment.findUnique({
          where: { idempotencyKey: effectiveIdemKey },
          include: { bill: { include: BILL_INCLUDE }, receivedBy: { select: { id: true, name: true } } },
        });
        if (dupPay) {
          return {
            duplicate: true,
            bill: formatBill(dupPay.bill),
            payment: {
              id: dupPay.id,
              method: dupPay.method,
              amount: Number(dupPay.amount).toFixed(2),
              amountReceived: Number(dupPay.amountReceived || dupPay.amount).toFixed(2),
              changeReturned: Number(dupPay.changeReturned || 0).toFixed(2),
              referenceNumber: dupPay.referenceNumber,
              receivedByName: dupPay.receivedBy?.name ?? null,
              createdAt: dupPay.createdAt,
            },
          };
        }
      }
      throw err;
    }
  }

  const formattedBill = formatBill(txResult.bill);
  const formattedPayment = {
    id: txResult.payment.id,
    method: txResult.payment.method,
    amount: Number(txResult.payment.amount).toFixed(2),
    amountReceived: Number(txResult.payment.amountReceived).toFixed(2),
    changeReturned: Number(txResult.payment.changeReturned).toFixed(2),
    referenceNumber: txResult.payment.referenceNumber,
    receivedByName: txResult.payment.receivedBy?.name ?? null,
    createdAt: txResult.payment.createdAt,
  };

  const eventPayload = {
    billId: formattedBill.id,
    billNumber: formattedBill.billNumber,
    sessionId: formattedBill.sessionId,
    tableNumber: formattedBill.tableNumber,
    waiterId: formattedBill.waiterId,
    total: formattedBill.total,
    paymentRef: formattedPayment.referenceNumber,
    status: 'PAID',
  };
  emitPaymentReceived(io, eventPayload);
  emitBillPaid(io, eventPayload);

  return { duplicate: false, bill: formattedBill, payment: formattedPayment };
}

// ============================================================================
// READ BILLS & RECEIPT PDF
// ============================================================================

export async function listBillsForStaff(actor, { status, limit = 50 } = {}) {
  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 100);
  const where = {
    ...(status ? { status } : {}),
    ...(actor.role === 'WAITER' ? { session: { waiterId: actor.id } } : {}),
  };

  const [bills, paidAgg, pendingCount] = await Promise.all([
    prisma.bill.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: safeLimit,
      include: BILL_INCLUDE,
    }),
    // Revenue counts PAID bills only!
    prisma.bill.aggregate({
      where: {
        status: 'PAID',
        ...(actor.role === 'WAITER' ? { session: { waiterId: actor.id } } : {}),
      },
      _sum: { total: true, cgst: true, sgst: true },
      _count: true,
    }),
    prisma.bill.count({
      where: {
        status: 'PENDING',
        ...(actor.role === 'WAITER' ? { session: { waiterId: actor.id } } : {}),
      },
    }),
  ]);

  // Also return open BILL_REQUESTED sessions that don't yet have a bill generated
  const pendingBillRequests = await prisma.tableSession.findMany({
    where: {
      status: 'BILL_REQUESTED',
      bill: null,
      ...(actor.role === 'WAITER' ? { waiterId: actor.id } : {}),
    },
    orderBy: { updatedAt: 'asc' },
    include: {
      table: { select: { id: true, number: true } },
      waiter: { select: { id: true, name: true } },
      orders: {
        where: { status: 'SERVED' },
        include: { items: true },
      },
    },
  });

  return {
    bills: bills.map(formatBill),
    billRequests: pendingBillRequests.map((s) => {
      const items = collectServedItems(s.orders);
      const subtotalPaise = items.reduce((sum, it) => sum + toPaise(it.unitPrice) * it.quantity, 0);
      return {
        sessionId: s.id,
        tableId: s.table.id,
        tableNumber: s.table.number,
        guestName: s.guestName,
        waiterId: s.waiterId,
        waiterName: s.waiter?.name ?? null,
        servedOrderCount: s.orders.length,
        estimatedSubtotal: fromPaise(subtotalPaise),
        requestedAt: s.updatedAt,
      };
    }),
    summary: {
      paidBillCount: paidAgg._count || 0,
      pendingBillCount: pendingCount,
      paidRevenue: Number(paidAgg._sum.total || 0).toFixed(2),
      totalCgst: Number(paidAgg._sum.cgst || 0).toFixed(2),
      totalSgst: Number(paidAgg._sum.sgst || 0).toFixed(2),
    },
  };
}

export async function getBillForStaff(billId, actor) {
  const bill = await prisma.bill.findUnique({ where: { id: billId }, include: BILL_INCLUDE });
  if (!bill) {
    throw new AppError('Bill not found.', 404, 'BILL_NOT_FOUND');
  }
  if (actor.role === 'WAITER' && bill.session.waiterId !== actor.id) {
    throw new AppError('You can only view bills for your assigned tables.', 403, 'FORBIDDEN');
  }
  return formatBill(bill);
}

export async function getGuestBill(rawSessionToken) {
  const session = await requireGuestSessionByToken(rawSessionToken, { allowClosed: true });
  const [bill, settings] = await Promise.all([
    prisma.bill.findUnique({ where: { sessionId: session.id }, include: BILL_INCLUDE }),
    prisma.setting.findFirst({ orderBy: { id: 'asc' } }),
  ]);

  return {
    sessionStatus: session.status,
    tableNumber: session.table.number,
    serviceChargeRate: settings ? Number(settings.serviceChargeRate).toFixed(2) : '0.00',
    bill: bill ? formatBill(bill) : null,
  };
}

export async function getReceiptPdfForStaff(billId, actor) {
  const formatted = await getBillForStaff(billId, actor);
  const restaurant = await prisma.setting.findFirst({ orderBy: { id: 'asc' } });
  const buffer = await buildReceiptPdfBuffer({
    bill: formatted,
    restaurant: restaurant || { restaurantName: 'Spice Courtyard', address: '' },
  });
  return { filename: `${formatted.billNumber}.pdf`, buffer };
}

export async function getReceiptPdfForGuest(rawSessionToken) {
  const session = await requireGuestSessionByToken(rawSessionToken, { allowClosed: true });
  const bill = await prisma.bill.findUnique({ where: { sessionId: session.id }, include: BILL_INCLUDE });
  if (!bill) {
    throw new AppError('No bill has been generated yet.', 404, 'BILL_NOT_FOUND');
  }
  if (bill.status !== 'PAID') {
    throw new AppError('Receipt PDF is available only after payment is confirmed.', 403, 'RECEIPT_NOT_AVAILABLE');
  }
  const restaurant = await prisma.setting.findFirst({ orderBy: { id: 'asc' } });
  const formatted = formatBill(bill);
  const buffer = await buildReceiptPdfBuffer({
    bill: formatted,
    restaurant: restaurant || { restaurantName: 'Spice Courtyard', address: '' },
  });
  return { filename: `${formatted.billNumber}.pdf`, buffer };
}

// ============================================================================
// GUEST FEEDBACK (One per session/bill, only after PAID)
// ============================================================================

export async function submitGuestFeedback(rawSessionToken, { rating, comment = null }, { ipAddress, io }) {
  const session = await requireGuestSessionByToken(rawSessionToken, { allowClosed: true });

  const bill = await prisma.bill.findUnique({ where: { sessionId: session.id } });
  if (!bill || bill.status !== 'PAID') {
    throw new AppError('Feedback can be submitted only after your bill is paid.', 409, 'PAYMENT_REQUIRED');
  }

  const existing = await prisma.feedback.findUnique({ where: { sessionId: session.id } });
  if (existing) {
    throw new AppError('Feedback has already been submitted for this visit.', 409, 'FEEDBACK_ALREADY_SUBMITTED');
  }

  const created = await prisma.feedback.create({
    data: {
      sessionId: session.id,
      billId: bill.id,
      rating,
      comment: comment ? comment.trim() : null,
    },
  });

  await writeAuditLog({
    action: 'FEEDBACK_SUBMITTED',
    entity: 'feedback',
    entityId: created.id,
    newValue: { sessionId: session.id, billId: bill.id, rating, tableNumber: session.table.number },
    ipAddress,
  });

  emitFeedbackSubmitted(io, {
    feedbackId: created.id,
    sessionId: session.id,
    billNumber: bill.billNumber,
    tableNumber: session.table.number,
    rating: created.rating,
    at: created.createdAt,
  });

  return {
    id: created.id,
    rating: created.rating,
    comment: created.comment,
    billNumber: bill.billNumber,
    createdAt: created.createdAt,
  };
}

export async function listFeedbackOverview() {
  const [agg, groups, items] = await Promise.all([
    prisma.feedback.aggregate({ _avg: { rating: true }, _count: true }),
    prisma.feedback.groupBy({ by: ['rating'], _count: { _all: true } }),
    prisma.feedback.findMany({
      orderBy: { createdAt: 'desc' },
      take: 30,
      include: {
        session: {
          select: {
            guestName: true,
            table: { select: { number: true } },
          },
        },
        bill: { select: { billNumber: true } },
      },
    }),
  ]);

  const ratingDistribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const g of groups) {
    if (ratingDistribution[g.rating] !== undefined) {
      ratingDistribution[g.rating] = g._count._all;
    }
  }

  return {
    summary: {
      totalCount: agg._count || 0,
      averageRating: agg._avg.rating ? Number(agg._avg.rating).toFixed(2) : '0.00',
      ratingDistribution,
    },
    feedback: items.map((f) => ({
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

