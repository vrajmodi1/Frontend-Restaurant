import './helpers/testBootstrap.js';
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import argon2 from 'argon2';
import { io as ioClient } from 'socket.io-client';
import request from 'supertest';

process.env.NODE_ENV = 'test';
process.env.COOKIE_SECURE = 'false';
process.env.LOGIN_RATE_LIMIT_MAX = '200';

const { default: app } = await import('../src/app.js');
const { default: prisma, disconnectDatabase } = await import('../src/config/db.js');
const { initSocketServer } = await import('../src/config/socket.js');
const { getTodayIstSqlDate } = await import('../src/services/table.service.js');

const RUN_ID = Date.now().toString(36);
const TEST_PASS = 'KitchenTest@Spice2026!';

const testUsers = {};
const tokens = {};
const createdUserIds = [];
const createdTableIds = [];
const createdSessionIds = [];
const createdCategoryIds = [];
const createdItemIds = [];

let server;
let serverUrl;
let io;
let existingOpenSessionsSnapshot = [];

async function createAndLogin(key, role) {
  const phone = `4${String(Math.floor(100000000 + Math.random() * 899999999))}`;
  const passwordHash = await argon2.hash(TEST_PASS, {
    type: argon2.argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 1,
  });
  const user = await prisma.user.create({
    data: {
      name: `KdsTest ${key}`,
      email: `kdstest-${RUN_ID}-${key}@spicecourtyard.test`,
      phone,
      passwordHash,
      role,
      active: true,
      twoFactorEnabled: false,
    },
  });
  createdUserIds.push(user.id);
  testUsers[key] = user;

  const res = await request(app)
    .post('/api/auth/login')
    .send({ identifier: user.email, password: TEST_PASS });
  assert.equal(res.status, 200);
  tokens[key] = res.body.accessToken;
}

async function connectSocket(auth) {
  return new Promise((resolve, reject) => {
    const sock = ioClient(serverUrl, {
      auth,
      reconnection: false,
      transports: ['websocket'],
      timeout: 3000,
    });
    sock.once('connect', () => resolve(sock));
    sock.once('connect_error', (err) => {
      sock.disconnect();
      reject(err);
    });
  });
}

function extractRawQr(qrUrl) {
  return decodeURIComponent(qrUrl.split('/t/')[1]);
}

before(async () => {
  existingOpenSessionsSnapshot = await prisma.tableSession.findMany({
    where: { status: { not: 'CLOSED' } },
    select: { id: true, status: true, waiterId: true },
  });

  server = http.createServer(app);
  io = initSocketServer(server);
  app.set('io', io);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  serverUrl = `http://127.0.0.1:${server.address().port}`;

  await createAndLogin('owner', 'OWNER');
  await createAndLogin('receptionist', 'RECEPTIONIST');
  await createAndLogin('chef', 'CHEF');
  await createAndLogin('waiterA', 'WAITER');
  await createAndLogin('waiterB', 'WAITER');

  // Mark synthetic waiters PRESENT today (IST)
  const today = getTodayIstSqlDate();
  for (const w of [testUsers.waiterA, testUsers.waiterB]) {
    await prisma.attendance.upsert({
      where: { userId_date: { userId: w.id, date: today } },
      update: { status: 'PRESENT' },
      create: { userId: w.id, date: today, status: 'PRESENT', markedById: testUsers.owner.id },
    });
  }
});

after(async () => {
  if (createdSessionIds.length > 0) {
    const orders = await prisma.order.findMany({
      where: { sessionId: { in: createdSessionIds } },
      select: { id: true },
    });
    const orderIds = orders.map((o) => o.id);
    if (orderIds.length > 0) {
      await prisma.auditLog.deleteMany({
        where: { entity: 'orders', entityId: { in: orderIds.map(String) } },
      });
      await prisma.orderItem.deleteMany({ where: { orderId: { in: orderIds } } });
      await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
    }
    await prisma.auditLog.deleteMany({
      where: { entity: 'table_sessions', entityId: { in: createdSessionIds.map(String) } },
    });
    await prisma.tableSession.deleteMany({ where: { id: { in: createdSessionIds } } });
  }
  if (createdItemIds.length > 0) {
    await prisma.auditLog.deleteMany({
      where: { entity: 'menu_items', entityId: { in: createdItemIds.map(String) } },
    });
    await prisma.menuItem.deleteMany({ where: { id: { in: createdItemIds } } });
  }
  if (createdCategoryIds.length > 0) {
    await prisma.auditLog.deleteMany({
      where: { entity: 'categories', entityId: { in: createdCategoryIds.map(String) } },
    });
    await prisma.category.deleteMany({ where: { id: { in: createdCategoryIds } } });
  }
  if (createdTableIds.length > 0) {
    await prisma.auditLog.deleteMany({
      where: { entity: 'dining_tables', entityId: { in: createdTableIds.map(String) } },
    });
    await prisma.diningTable.deleteMany({ where: { id: { in: createdTableIds } } });
  }
  if (createdUserIds.length > 0) {
    await prisma.attendance.deleteMany({ where: { userId: { in: createdUserIds } } });
    await prisma.auditLog.deleteMany({ where: { userId: { in: createdUserIds } } });
    await prisma.refreshToken.deleteMany({ where: { userId: { in: createdUserIds } } });
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  }

  if (io) io.close();
  if (server) await new Promise((resolve) => server.close(resolve));
  await disconnectDatabase();
});

describe('Phase 6 — Kitchen KDS, Waiter Station, Approvals & Live Alerts', () => {
  let tableId, sessionId, guestToken, catId, itemId, ord1Id, ord2Id, rejectOrdId;
  const tableNum = 700 + Math.floor(Math.random() * 50);

  it('Setup: creates isolated test table, dish, guest session assigned to waiterA', async () => {
    const t = await request(app)
      .post('/api/tables')
      .set('Authorization', `Bearer ${tokens.owner}`)
      .send({ number: tableNum, seats: 4 });
    tableId = t.body.table.id;
    createdTableIds.push(tableId);

    const qrRaw = extractRawQr(
      (await request(app).get(`/api/tables/${tableId}/qr`).set('Authorization', `Bearer ${tokens.owner}`)).body.qr.qrUrl
    );
    const s = await request(app)
      .post('/api/sessions/open')
      .send({ qrToken: qrRaw, guestName: 'KDS Guest', guestPhone: '9777700001' });
    assert.equal(s.status, 201);
    guestToken = s.body.sessionToken;

    const row = await prisma.tableSession.findFirst({ where: { tableId, status: { not: 'CLOSED' } } });
    sessionId = row.id;
    createdSessionIds.push(sessionId);

    // Ensure session belongs strictly to waiterA for ownership tests
    await request(app)
      .post(`/api/sessions/${sessionId}/assign-waiter`)
      .set('Authorization', `Bearer ${tokens.receptionist}`)
      .send({ waiterId: testUsers.waiterA.id });

    const cat = await request(app)
      .post('/api/menu/categories')
      .set('Authorization', `Bearer ${tokens.owner}`)
      .send({ name: `KdsCat ${RUN_ID}`, sortOrder: 150 });
    catId = cat.body.category.id;
    createdCategoryIds.push(catId);

    const dish = await request(app)
      .post('/api/menu/items')
      .set('Authorization', `Bearer ${tokens.owner}`)
      .send({ categoryId: catId, name: `Tandoori Platter ${RUN_ID}`, price: '420.00', isVeg: true, available: true });
    itemId = dish.body.item.id;
    createdItemIds.push(itemId);
  });

  it('Auth & RBAC: blocks unauthenticated, WAITER from kitchen, CHEF from waiter', async () => {
    assert.equal((await request(app).get('/api/orders/kitchen')).status, 401);
    assert.equal((await request(app).get('/api/orders/waiter')).status, 401);

    assert.equal((await request(app).get('/api/orders/kitchen').set('Authorization', `Bearer ${tokens.waiterA}`)).status, 403);
    assert.equal((await request(app).get('/api/orders/waiter').set('Authorization', `Bearer ${tokens.chef}`)).status, 403);
    assert.equal((await request(app).get('/api/orders/pending').set('Authorization', `Bearer ${tokens.chef}`)).status, 403);
  });

  it('Approval prerequisite: OWNER & RECEPTIONIST receive real-time pending order, approve once, duplicate blocked, reject works', async () => {
    const ownerSock = await connectSocket({ token: tokens.owner });
    const recSock = await connectSocket({ token: tokens.receptionist });
    let ownerGot = false, recGot = false;
    ownerSock.on('order:created', (e) => { if (e.status === 'PENDING_APPROVAL') ownerGot = true; });
    recSock.on('order:created', (e) => { if (e.status === 'PENDING_APPROVAL') recGot = true; });

    const o1 = await request(app)
      .post('/api/orders/guest')
      .set('X-Session-Token', guestToken)
      .send({ items: [{ menuItemId: itemId, quantity: 2, notes: 'Extra mint chutney' }] });
    assert.equal(o1.status, 201);
    assert.equal(o1.body.order.status, 'PENDING_APPROVAL');
    ord1Id = o1.body.order.id;

    await new Promise((r) => setTimeout(r, 150));
    assert.equal(ownerGot, true);
    assert.equal(recGot, true);
    ownerSock.disconnect();
    recSock.disconnect();

    // Both OWNER and RECEPTIONIST see pending approval
    const ownerPending = await request(app).get('/api/orders/pending').set('Authorization', `Bearer ${tokens.owner}`);
    const recPending = await request(app).get('/api/orders/pending').set('Authorization', `Bearer ${tokens.receptionist}`);
    assert.equal(ownerPending.body.orders.some((o) => o.id === ord1Id), true);
    assert.equal(recPending.body.orders.some((o) => o.id === ord1Id), true);

    // Reject flow test on a separate pending order first (before approving ord1)
    const oRej = await request(app)
      .post('/api/orders/guest')
      .set('X-Session-Token', guestToken)
      .send({ items: [{ menuItemId: itemId, quantity: 1 }] });
    rejectOrdId = oRej.body.order.id;
    const rejRes = await request(app)
      .post(`/api/orders/${rejectOrdId}/reject`)
      .set('Authorization', `Bearer ${tokens.receptionist}`)
      .send({ reason: 'Item ran out briefly' });
    assert.equal(rejRes.status, 200);
    assert.equal(rejRes.body.order.status, 'CANCELLED');

    // Approve ord1 -> WAITING; duplicate approval rejected (409)
    const app1 = await request(app).post(`/api/orders/${ord1Id}/approve`).set('Authorization', `Bearer ${tokens.owner}`);
    assert.equal(app1.status, 200);
    assert.equal(app1.body.order.status, 'WAITING');
    assert.ok(app1.body.order.approvedAt);

    const dupApp = await request(app).post(`/api/orders/${ord1Id}/approve`).set('Authorization', `Bearer ${tokens.receptionist}`);
    assert.equal(dupApp.status, 409);

    // Second order enters WAITING directly
    const o2 = await request(app)
      .post('/api/orders/guest')
      .set('X-Session-Token', guestToken)
      .send({ items: [{ menuItemId: itemId, quantity: 1 }] });
    assert.equal(o2.status, 201);
    assert.equal(o2.body.order.status, 'WAITING');
    ord2Id = o2.body.order.id;
  });

  it('Kitchen KDS: oldest orders first, valid WAITING->PREPARING->READY, invalid transitions rejected, timestamps recorded', async () => {
    const kds = await request(app).get('/api/orders/kitchen').set('Authorization', `Bearer ${tokens.chef}`);
    assert.equal(kds.status, 200);
    const ids = kds.body.waiting.map((o) => o.id);
    assert.ok(ids.indexOf(ord1Id) < ids.indexOf(ord2Id), 'Oldest waiting order must appear first');

    // Cannot skip straight WAITING -> READY
    assert.equal(
      (await request(app).post(`/api/orders/${ord1Id}/mark-ready`).set('Authorization', `Bearer ${tokens.chef}`)).status,
      409
    );
    // WAITER cannot call chef actions
    assert.equal(
      (await request(app).post(`/api/orders/${ord1Id}/start-preparing`).set('Authorization', `Bearer ${tokens.waiterA}`)).status,
      403
    );

    // Start Preparing
    const prep = await request(app).post(`/api/orders/${ord1Id}/start-preparing`).set('Authorization', `Bearer ${tokens.chef}`);
    assert.equal(prep.status, 200);
    assert.equal(prep.body.order.status, 'PREPARING');
    assert.ok(prep.body.order.preparingAt);

    // Duplicate Start Preparing rejected
    assert.equal(
      (await request(app).post(`/api/orders/${ord1Id}/start-preparing`).set('Authorization', `Bearer ${tokens.chef}`)).status,
      409
    );

    // Mark Ready -> notifies ONLY assigned waiterA (not waiterB)
    const sockA = await connectSocket({ token: tokens.waiterA });
    const sockB = await connectSocket({ token: tokens.waiterB });
    let aGotReady = false, bGotReady = false;
    sockA.on('order:ready', (e) => { if (e.orderId === ord1Id) aGotReady = true; });
    sockB.on('order:ready', (e) => { if (e.orderId === ord1Id) bGotReady = true; });

    const ready = await request(app).post(`/api/orders/${ord1Id}/mark-ready`).set('Authorization', `Bearer ${tokens.chef}`);
    assert.equal(ready.status, 200);
    assert.equal(ready.body.order.status, 'READY');
    assert.ok(ready.body.order.readyAt);

    await new Promise((r) => setTimeout(r, 150));
    assert.equal(aGotReady, true);
    assert.equal(bGotReady, false);
    sockA.disconnect();
    sockB.disconnect();
  });

  it('Kitchen sold-out item notifies guest socket live and blocks new order', async () => {
    const guestSock = await connectSocket({ sessionToken: guestToken });
    let guestSawSoldOut = false;
    guestSock.on('menu:availability', (e) => {
      if (e.menuItemId === itemId && e.available === false) guestSawSoldOut = true;
    });

    const toggle = await request(app)
      .patch(`/api/menu/items/${itemId}/availability`)
      .set('Authorization', `Bearer ${tokens.chef}`)
      .send({ available: false });
    assert.equal(toggle.status, 200);

    await new Promise((r) => setTimeout(r, 150));
    assert.equal(guestSawSoldOut, true);
    guestSock.disconnect();

    const blocked = await request(app)
      .post('/api/orders/guest')
      .set('X-Session-Token', guestToken)
      .send({ items: [{ menuItemId: itemId, quantity: 1 }] });
    assert.equal(blocked.status, 409);
  });

  it('Waiter station: shows assigned tables only, blocks WAITING->SERVED & wrong waiter, serves READY, receives Call Waiter & Bill Requested', async () => {
    const dashA = await request(app).get('/api/orders/waiter').set('Authorization', `Bearer ${tokens.waiterA}`);
    assert.equal(dashA.status, 200);
    assert.equal(dashA.body.tables.some((t) => t.sessionId === sessionId), true);
    assert.equal(dashA.body.readyOrders.some((o) => o.id === ord1Id), true);

    const dashB = await request(app).get('/api/orders/waiter').set('Authorization', `Bearer ${tokens.waiterB}`);
    assert.equal(dashB.body.tables.some((t) => t.sessionId === sessionId), false);

    // WAITER B cannot mark WAITER A's order SERVED
    assert.equal(
      (await request(app).post(`/api/orders/${ord1Id}/mark-served`).set('Authorization', `Bearer ${tokens.waiterB}`)).status,
      403
    );

    // WAITING order (ord2) cannot be marked SERVED
    assert.equal(
      (await request(app).post(`/api/orders/${ord2Id}/mark-served`).set('Authorization', `Bearer ${tokens.waiterA}`)).status,
      409
    );

    // CHEF cannot mark SERVED
    assert.equal(
      (await request(app).post(`/api/orders/${ord1Id}/mark-served`).set('Authorization', `Bearer ${tokens.chef}`)).status,
      403
    );

    // READY order (ord1) marked SERVED by assigned waiterA
    const served = await request(app).post(`/api/orders/${ord1Id}/mark-served`).set('Authorization', `Bearer ${tokens.waiterA}`);
    assert.equal(served.status, 200);
    assert.equal(served.body.order.status, 'SERVED');
    assert.ok(served.body.order.servedAt);

    // Live Call Waiter & Request Bill alerts go to waiterA ONLY (not waiterB)
    const sockA = await connectSocket({ token: tokens.waiterA });
    const sockB = await connectSocket({ token: tokens.waiterB });
    let aCall = false, bCall = false, aBill = false, bBill = false;
    sockA.on('waiter:call', () => { aCall = true; });
    sockB.on('waiter:call', () => { bCall = true; });
    sockA.on('bill:requested', () => { aBill = true; });
    sockB.on('bill:requested', () => { bBill = true; });

    assert.equal(
      (await request(app).post('/api/sessions/current/call-waiter').set('X-Session-Token', guestToken).send({ note: 'Water please' })).status,
      200
    );
    assert.equal(
      (await request(app).post('/api/sessions/current/request-bill').set('X-Session-Token', guestToken)).status,
      200
    );

    await new Promise((r) => setTimeout(r, 150));
    assert.equal(aCall, true);
    assert.equal(bCall, false);
    assert.equal(aBill, true);
    assert.equal(bBill, false);
    sockA.disconnect();
    sockB.disconnect();

    // Verify existing open sessions (from before test) remained 100% untouched!
    for (const snap of existingOpenSessionsSnapshot) {
      const check = await prisma.tableSession.findUnique({ where: { id: snap.id } });
      assert.ok(check);
      assert.equal(check.status, snap.status);
      assert.equal(check.waiterId, snap.waiterId);
    }

    // Close our synthetic test session cleanly
    await request(app).post(`/api/sessions/${sessionId}/close`).set('Authorization', `Bearer ${tokens.owner}`).send({});
  });
});

