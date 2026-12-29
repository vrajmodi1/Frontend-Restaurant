import './helpers/testBootstrap.js';
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import argon2 from 'argon2';
import request from 'supertest';

process.env.NODE_ENV = 'test';
process.env.COOKIE_SECURE = 'false';
process.env.LOGIN_RATE_LIMIT_MAX = '200';

// Hard safety guard: never execute mutating integration tests against Supabase / remote production DBs.
const dbUrl = process.env.POSTGRES_DATABASE_URL || process.env.DATABASE_URL || '';
const isSafeLocalHost = (() => {
  if (process.env.ALLOW_ISOLATED_INTEGRATION_TESTS === 'true') return true;
  if (!dbUrl) return false;
  try {
    const host = new URL(dbUrl).hostname.toLowerCase();
    return host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === 'postgres';
  } catch {
    return false;
  }
})();

const RUN_ID = Date.now().toString(36);
const TEST_PASS = 'C1L4Test@Spice2026!';

describe('C1 & L4 — Session close guards, closed-session order guards, and concurrency', { skip: !isSafeLocalHost ? 'Skipped: POSTGRES_DATABASE_URL is not an isolated local PostgreSQL 17 instance.' : false }, () => {
  let app;
  let prisma;
  let disconnectDatabase;
  let sha256Hex;
  let generateOpaqueToken;

  let owner;
  let receptionist;
  let chef;
  let waiterA;
  let waiterB;
  const tokens = {};

  let category;
  let menuItem;
  const createdUserIds = [];
  const createdTableIds = [];
  const createdSessionIds = [];
  const createdOrderIds = [];
  const createdBillIds = [];
  const createdPaymentIds = [];

  async function createUserAndLogin(key, role) {
    const phone = `7${String(Math.floor(100000000 + Math.random() * 899999999))}`;
    const passwordHash = await argon2.hash(TEST_PASS, {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 1,
    });
    const user = await prisma.user.create({
      data: {
        name: `C1L4 ${key}`,
        email: `c1l4-${RUN_ID}-${key}@spicecourtyard.test`,
        phone,
        passwordHash,
        role,
        active: true,
        employmentStatus: 'ACTIVE',
        twoFactorEnabled: false,
      },
    });
    createdUserIds.push(user.id);

    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ identifier: user.email, password: TEST_PASS });
    assert.equal(loginRes.status, 200);
    tokens[key] = loginRes.body.accessToken;
    return user;
  }

  const tableNumBase = 20000 + Math.floor(Math.random() * 50000);

  async function createIsolatedTable(offset) {
    const rawQr = generateOpaqueToken(32);
    const num = tableNumBase + offset;
    const table = await prisma.diningTable.create({
      data: {
        number: num,
        label: `C1L4-${RUN_ID}-${offset}`,
        seats: 4,
        qrToken: sha256Hex(rawQr),
        active: true,
      },
    });
    createdTableIds.push(table.id);
    return { table, rawQr };
  }

  async function createSessionFor(tableId, waiterId, status = 'OPEN') {
    const rawToken = generateOpaqueToken(32);
    const session = await prisma.tableSession.create({
      data: {
        tableId,
        waiterId,
        guestName: `Guest ${RUN_ID}`,
        guestPhone: '9876543210',
        sessionTokenHash: sha256Hex(rawToken),
        status,
        ...(status === 'CLOSED' ? { closedById: owner.id, closedAt: new Date() } : {}),
      },
    });
    createdSessionIds.push(session.id);
    return { session, rawToken };
  }

  async function createOrderFor(sessionId, status) {
    const order = await prisma.order.create({
      data: {
        sessionId,
        status,
        items: {
          create: [
            {
              menuItemId: menuItem.id,
              name: menuItem.name,
              unitPrice: menuItem.price,
              taxRate: '5.00',
              quantity: 1,
            },
          ],
        },
      },
    });
    createdOrderIds.push(order.id);
    return order;
  }

  async function createBillFor(sessionId, status, suffix) {
    const bill = await prisma.bill.create({
      data: {
        sessionId,
        billNumber: `C1L4-${RUN_ID}-${suffix}`,
        subtotal: '250.00',
        discount: '0.00',
        serviceCharge: '0.00',
        cgst: '6.25',
        sgst: '6.25',
        gstRate: '5.00',
        total: '262.50',
        status,
        generatedById: owner.id,
        ...(status === 'CANCELLED' ? { cancelReason: 'Test cancelled bill' } : {}),
      },
    });
    createdBillIds.push(bill.id);
    if (status === 'PAID') {
      const payment = await prisma.payment.create({
        data: {
          billId: bill.id,
          method: 'CASH',
          amount: '262.50',
          amountReceived: '300.00',
          changeReturned: '37.50',
          referenceNumber: `PAY-C1L4-${RUN_ID}-${suffix}`,
          receivedById: owner.id,
        },
      });
      createdPaymentIds.push(payment.id);
    }
    return bill;
  }

  before(async () => {
    ({ default: app } = await import('../src/app.js'));
    ({ default: prisma, disconnectDatabase } = await import('../src/config/db.js'));
    ({ sha256Hex, generateOpaqueToken } = await import('../src/utils/crypto.js'));

    owner = await createUserAndLogin('owner', 'OWNER');
    receptionist = await createUserAndLogin('receptionist', 'RECEPTIONIST');
    chef = await createUserAndLogin('chef', 'CHEF');
    waiterA = await createUserAndLogin('waiterA', 'WAITER');
    waiterB = await createUserAndLogin('waiterB', 'WAITER');

    category = await prisma.category.create({
      data: {
        name: `C1L4 Cat ${RUN_ID}`,
        nameKey: `c1l4-cat-${RUN_ID}`.toLowerCase(),
        active: true,
      },
    });
    menuItem = await prisma.menuItem.create({
      data: {
        categoryId: category.id,
        name: `C1L4 Dish ${RUN_ID}`,
        nameKey: `c1l4-dish-${RUN_ID}`.toLowerCase(),
        price: '250.00',
        isVeg: true,
        available: true,
        active: true,
      },
    });
  });

  after(async () => {
    if (!prisma) return;
    if (createdPaymentIds.length) {
      await prisma.payment.deleteMany({ where: { id: { in: createdPaymentIds } } });
    }
    if (createdBillIds.length) {
      await prisma.bill.deleteMany({ where: { id: { in: createdBillIds } } });
    }
    if (createdSessionIds.length) {
      const sessionOrders = await prisma.order.findMany({
        where: { sessionId: { in: createdSessionIds } },
        select: { id: true },
      });
      for (const o of sessionOrders) {
        if (!createdOrderIds.includes(o.id)) createdOrderIds.push(o.id);
      }
    }
    if (createdOrderIds.length) {
      await prisma.auditLog.deleteMany({
        where: { entity: 'orders', entityId: { in: createdOrderIds.map(String) } },
      });
      await prisma.orderItem.deleteMany({ where: { orderId: { in: createdOrderIds } } });
      await prisma.order.deleteMany({ where: { id: { in: createdOrderIds } } });
    }
    if (createdSessionIds.length) {
      await prisma.auditLog.deleteMany({
        where: { entity: 'table_sessions', entityId: { in: createdSessionIds.map(String) } },
      });
      await prisma.tableSession.deleteMany({ where: { id: { in: createdSessionIds } } });
    }
    if (createdTableIds.length) {
      await prisma.diningTable.deleteMany({ where: { id: { in: createdTableIds } } });
    }
    if (menuItem) {
      await prisma.menuItem.delete({ where: { id: menuItem.id } });
    }
    if (category) {
      await prisma.category.delete({ where: { id: category.id } });
    }
    if (createdUserIds.length) {
      await prisma.auditLog.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.refreshToken.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    await disconnectDatabase();
  });

  it('rejects closing a session with WAITING orders (409 ACTIVE_ORDERS)', async () => {
    const { table } = await createIsolatedTable(1);
    const { session } = await createSessionFor(table.id, waiterA.id);
    await createOrderFor(session.id, 'WAITING');

    const res = await request(app)
      .post(`/api/sessions/${session.id}/close`)
      .set('Authorization', `Bearer ${tokens.receptionist}`)
      .send({});

    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'ACTIVE_ORDERS');
    assert.match(res.body.error.message, /WAITING/);
  });

  it('rejects closing a session with PREPARING orders (409 ACTIVE_ORDERS)', async () => {
    const { table } = await createIsolatedTable(2);
    const { session } = await createSessionFor(table.id, waiterA.id);
    await createOrderFor(session.id, 'PREPARING');

    const res = await request(app)
      .post(`/api/sessions/${session.id}/close`)
      .set('Authorization', `Bearer ${tokens.owner}`)
      .send({});

    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'ACTIVE_ORDERS');
    assert.match(res.body.error.message, /PREPARING/);
  });

  it('rejects closing a session with READY orders (409 ACTIVE_ORDERS)', async () => {
    const { table } = await createIsolatedTable(3);
    const { session } = await createSessionFor(table.id, waiterA.id);
    await createOrderFor(session.id, 'READY');

    const res = await request(app)
      .post(`/api/sessions/${session.id}/close`)
      .set('Authorization', `Bearer ${tokens.waiterA}`)
      .send({});

    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'ACTIVE_ORDERS');
    assert.match(res.body.error.message, /READY/);
  });

  it('rejects closing a session with PENDING_APPROVAL orders (409 ACTIVE_ORDERS)', async () => {
    const { table } = await createIsolatedTable(4);
    const { session } = await createSessionFor(table.id, waiterA.id);
    await createOrderFor(session.id, 'PENDING_APPROVAL');

    const res = await request(app)
      .post(`/api/sessions/${session.id}/close`)
      .set('Authorization', `Bearer ${tokens.receptionist}`)
      .send({});

    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'ACTIVE_ORDERS');
    assert.match(res.body.error.message, /PENDING_APPROVAL/);
  });

  it('rejects closing a session with unbilled SERVED orders (409 UNPAID_BILL)', async () => {
    const { table } = await createIsolatedTable(5);
    const { session } = await createSessionFor(table.id, waiterA.id);
    await createOrderFor(session.id, 'SERVED');

    const res = await request(app)
      .post(`/api/sessions/${session.id}/close`)
      .set('Authorization', `Bearer ${tokens.receptionist}`)
      .send({});

    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'UNPAID_BILL');
  });

  it('rejects closing a session with a CANCELLED bill and SERVED orders (409 UNPAID_BILL)', async () => {
    const { table } = await createIsolatedTable(6);
    const { session } = await createSessionFor(table.id, waiterA.id, 'BILL_REQUESTED');
    await createOrderFor(session.id, 'SERVED');
    await createBillFor(session.id, 'CANCELLED', '6');

    const res = await request(app)
      .post(`/api/sessions/${session.id}/close`)
      .set('Authorization', `Bearer ${tokens.owner}`)
      .send({});

    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'UNPAID_BILL');
    assert.match(res.body.error.message, /cancelled bill/i);
  });

  it('allows closing a fully completed session with SERVED orders and PAID bill', async () => {
    const { table } = await createIsolatedTable(7);
    const { session } = await createSessionFor(table.id, waiterA.id, 'BILL_REQUESTED');
    await createOrderFor(session.id, 'SERVED');
    await createBillFor(session.id, 'PAID', '7');

    const res = await request(app)
      .post(`/api/sessions/${session.id}/close`)
      .set('Authorization', `Bearer ${tokens.receptionist}`)
      .send({});

    assert.equal(res.status, 200);
    assert.equal(res.body.session.status, 'CLOSED');
  });

  it('allows closing a session with CANCELLED bill when all orders are CANCELLED', async () => {
    const { table } = await createIsolatedTable(8);
    const { session } = await createSessionFor(table.id, waiterA.id, 'OPEN');
    await createOrderFor(session.id, 'CANCELLED');
    await createBillFor(session.id, 'CANCELLED', '8');

    const res = await request(app)
      .post(`/api/sessions/${session.id}/close`)
      .set('Authorization', `Bearer ${tokens.owner}`)
      .send({});

    assert.equal(res.status, 200);
    assert.equal(res.body.session.status, 'CLOSED');
  });

  it('enforces 403 ownership before leaking CLOSED status and blocks chef from closing', async () => {
    const { table } = await createIsolatedTable(9);
    const { session } = await createSessionFor(table.id, waiterA.id, 'CLOSED');

    const otherWaiterRes = await request(app)
      .post(`/api/sessions/${session.id}/close`)
      .set('Authorization', `Bearer ${tokens.waiterB}`)
      .send({});
    assert.equal(otherWaiterRes.status, 403);

    const chefRes = await request(app)
      .post(`/api/sessions/${session.id}/close`)
      .set('Authorization', `Bearer ${tokens.chef}`)
      .send({});
    assert.equal(chefRes.status, 403);
  });

  it('rejects approveOrder, rejectPendingOrder, and cancelOrderByStaff on CLOSED sessions (409 SESSION_CLOSED)', async () => {
    const { table } = await createIsolatedTable(10);
    const { session } = await createSessionFor(table.id, waiterA.id, 'CLOSED');
    const pendingOrd = await createOrderFor(session.id, 'PENDING_APPROVAL');
    const waitingOrd = await createOrderFor(session.id, 'WAITING');

    const approveRes = await request(app)
      .post(`/api/orders/${pendingOrd.id}/approve`)
      .set('Authorization', `Bearer ${tokens.owner}`)
      .send({});
    assert.equal(approveRes.status, 409);
    assert.equal(approveRes.body.error.code, 'SESSION_CLOSED');

    const rejectRes = await request(app)
      .post(`/api/orders/${pendingOrd.id}/reject`)
      .set('Authorization', `Bearer ${tokens.receptionist}`)
      .send({ reason: 'Closed table reject attempt' });
    assert.equal(rejectRes.status, 409);
    assert.equal(rejectRes.body.error.code, 'SESSION_CLOSED');

    const cancelRes = await request(app)
      .post(`/api/orders/${waitingOrd.id}/cancel`)
      .set('Authorization', `Bearer ${tokens.owner}`)
      .send({ reason: 'Closed table cancel attempt' });
    assert.equal(cancelRes.status, 409);
    assert.equal(cancelRes.body.error.code, 'SESSION_CLOSED');
  });

  it('serializes concurrent closeTableSession vs placeGuestOrder with zero active orders in a CLOSED session', async () => {
    const { table } = await createIsolatedTable(11);
    const { session, rawToken } = await createSessionFor(table.id, waiterA.id, 'OPEN');

    const [closeRes, orderRes] = await Promise.all([
      request(app)
        .post(`/api/sessions/${session.id}/close`)
        .set('Authorization', `Bearer ${tokens.owner}`)
        .send({}),
      request(app)
        .post('/api/orders/guest')
        .set('X-Session-Token', rawToken)
        .set('Idempotency-Key', `c1l4-race-${RUN_ID}-1`)
        .send({ items: [{ menuItemId: menuItem.id, quantity: 1 }] }),
    ]);

    if (orderRes.status === 201 && orderRes.body?.order?.id) {
      createdOrderIds.push(orderRes.body.order.id);
    }

    const finalSession = await prisma.tableSession.findUnique({
      where: { id: session.id },
      include: { orders: { where: { status: { in: ['PENDING_APPROVAL', 'WAITING', 'PREPARING', 'READY'] } } } },
    });

    if (finalSession.status === 'CLOSED') {
      // Close won the lock first -> order MUST have been rejected cleanly
      assert.equal(closeRes.status, 200);
      assert.equal(orderRes.status, 401);
      assert.equal(orderRes.body.error.code, 'SESSION_CLOSED');
      assert.equal(finalSession.orders.length, 0);
    } else {
      // Order won the lock first -> close MUST have been rejected with ACTIVE_ORDERS
      assert.equal(orderRes.status, 201);
      assert.equal(closeRes.status, 409);
      assert.equal(closeRes.body.error.code, 'ACTIVE_ORDERS');
      assert.equal(finalSession.orders.length, 1);
    }
  });

  it('serializes concurrent closeTableSession vs approveOrder cleanly', async () => {
    const { table } = await createIsolatedTable(12);
    const { session } = await createSessionFor(table.id, waiterA.id, 'OPEN');
    const pendingOrd = await createOrderFor(session.id, 'PENDING_APPROVAL');

    const [closeRes, approveRes] = await Promise.all([
      request(app)
        .post(`/api/sessions/${session.id}/close`)
        .set('Authorization', `Bearer ${tokens.owner}`)
        .send({}),
      request(app)
        .post(`/api/orders/${pendingOrd.id}/approve`)
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .send({}),
    ]);

    assert.equal(closeRes.status, 409);
    assert.equal(closeRes.body.error.code, 'ACTIVE_ORDERS');
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.body.order.status, 'WAITING');
  });

  it('serializes concurrent closeTableSession vs cancelOrderByStaff cleanly', async () => {
    const { table } = await createIsolatedTable(13);
    const { session } = await createSessionFor(table.id, waiterA.id, 'OPEN');
    const waitingOrd = await createOrderFor(session.id, 'WAITING');

    const [closeRes, cancelRes] = await Promise.all([
      request(app)
        .post(`/api/sessions/${session.id}/close`)
        .set('Authorization', `Bearer ${tokens.owner}`)
        .send({}),
      request(app)
        .post(`/api/orders/${waitingOrd.id}/cancel`)
        .set('Authorization', `Bearer ${tokens.receptionist}`)
        .send({ reason: 'Concurrent cancel test' }),
    ]);

    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.body.order.status, 'CANCELLED');

    const finalSession = await prisma.tableSession.findUnique({ where: { id: session.id } });
    if (finalSession.status === 'CLOSED') {
      assert.equal(closeRes.status, 200);
    } else {
      assert.equal(closeRes.status, 409);
      assert.equal(closeRes.body.error.code, 'ACTIVE_ORDERS');
    }
  });
});
