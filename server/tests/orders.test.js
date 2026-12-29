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

const RUN_ID = Date.now().toString(36);
const TEST_PASS = 'OrderTest@Spice2026!';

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
let initialHistorical = {};

async function createAndLogin(key, role) {
  const phone = `5${String(Math.floor(100000000 + Math.random() * 899999999))}`;
  const passwordHash = await argon2.hash(TEST_PASS, {
    type: argon2.argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 1,
  });
  const user = await prisma.user.create({
    data: {
      name: `OrderTest ${key}`,
      email: `ordertest-${RUN_ID}-${key}@spicecourtyard.test`,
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
  initialHistorical = {
    orders: await prisma.order.count(),
    orderItems: await prisma.orderItem.count(),
    bills: await prisma.bill.count(),
    payments: await prisma.payment.count(),
  };

  server = http.createServer(app);
  io = initSocketServer(server);
  app.set('io', io);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  serverUrl = `http://127.0.0.1:${server.address().port}`;

  await createAndLogin('owner', 'OWNER');
  await createAndLogin('receptionist', 'RECEPTIONIST');
  await createAndLogin('chef', 'CHEF');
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
    await prisma.auditLog.deleteMany({ where: { userId: { in: createdUserIds } } });
    await prisma.refreshToken.deleteMany({ where: { userId: { in: createdUserIds } } });
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  }

  if (io) io.close();
  if (server) await new Promise((resolve) => server.close(resolve));
  await disconnectDatabase();
});

describe('Phase 5 — Guest Menu Browsing, Cart, Ordering & Tracking', () => {
  let tableAId, tableBId, sessionAToken, sessionBToken, sessionAId, sessionBId;
  let catId, vegItemId, nonVegItemId, soldOutItemId, inactiveItemId;
  let firstOrderId, secondOrderId;

  const baseNum = 800 + Math.floor(Math.random() * 50);

  it('Setup: creates isolated test tables, menu items, and two guest sessions', async () => {
    // Tables
    const tA = await request(app).post('/api/tables').set('Authorization', `Bearer ${tokens.owner}`).send({ number: baseNum, seats: 4 });
    const tB = await request(app).post('/api/tables').set('Authorization', `Bearer ${tokens.owner}`).send({ number: baseNum + 1, seats: 4 });
    tableAId = tA.body.table.id;
    tableBId = tB.body.table.id;
    createdTableIds.push(tableAId, tableBId);

    const qrA = extractRawQr((await request(app).get(`/api/tables/${tableAId}/qr`).set('Authorization', `Bearer ${tokens.owner}`)).body.qr.qrUrl);
    const qrB = extractRawQr((await request(app).get(`/api/tables/${tableBId}/qr`).set('Authorization', `Bearer ${tokens.owner}`)).body.qr.qrUrl);

    const sA = await request(app).post('/api/sessions/open').send({ qrToken: qrA, guestName: 'Guest Alpha', guestPhone: '9888800001' });
    const sB = await request(app).post('/api/sessions/open').send({ qrToken: qrB, guestName: 'Guest Beta', guestPhone: '9888800002' });
    sessionAToken = sA.body.sessionToken;
    sessionBToken = sB.body.sessionToken;

    const rowA = await prisma.tableSession.findFirst({ where: { tableId: tableAId, status: { not: 'CLOSED' } } });
    const rowB = await prisma.tableSession.findFirst({ where: { tableId: tableBId, status: { not: 'CLOSED' } } });
    sessionAId = rowA.id;
    sessionBId = rowB.id;
    createdSessionIds.push(sessionAId, sessionBId);

    // Category & items
    const cat = await request(app).post('/api/menu/categories').set('Authorization', `Bearer ${tokens.owner}`).send({ name: `OrdTestCat ${RUN_ID}`, sortOrder: 120 });
    catId = cat.body.category.id;
    createdCategoryIds.push(catId);

    const v = await request(app).post('/api/menu/items').set('Authorization', `Bearer ${tokens.owner}`).send({ categoryId: catId, name: `Shahi Paneer ${RUN_ID}`, price: '300.00', isVeg: true, available: true });
    const nv = await request(app).post('/api/menu/items').set('Authorization', `Bearer ${tokens.owner}`).send({ categoryId: catId, name: `Mutton Curry ${RUN_ID}`, price: '450.00', isVeg: false, available: true });
    const so = await request(app).post('/api/menu/items').set('Authorization', `Bearer ${tokens.owner}`).send({ categoryId: catId, name: `SoldOut Dish ${RUN_ID}`, price: '200.00', isVeg: true, available: false });
    const inact = await request(app).post('/api/menu/items').set('Authorization', `Bearer ${tokens.owner}`).send({ categoryId: catId, name: `Inactive Dish ${RUN_ID}`, price: '250.00', isVeg: true, available: true });
    await request(app).patch(`/api/menu/items/${inact.body.item.id}/status`).set('Authorization', `Bearer ${tokens.owner}`).send({ active: false });

    vegItemId = v.body.item.id;
    nonVegItemId = nv.body.item.id;
    soldOutItemId = so.body.item.id;
    inactiveItemId = inact.body.item.id;
    createdItemIds.push(vegItemId, nonVegItemId, soldOutItemId, inactiveItemId);
  });

  it('1–3. Guest menu allows valid session, rejects invalid & missing session tokens', async () => {
    const ok = await request(app).get('/api/orders/guest/menu').set('X-Session-Token', sessionAToken);
    assert.equal(ok.status, 200);
    assert.equal(ok.body.session.tableNumber, baseNum);
    assert.equal(ok.body.restaurant.currency, 'INR');

    assert.equal((await request(app).get('/api/orders/guest/menu')).status, 401);
    assert.equal((await request(app).get('/api/orders/guest/menu').set('X-Session-Token', 'invalid-session-token-00000000')).status, 401);
  });

  it('4–7. Guest menu supports category, veg/non-veg, search, availability filtering & hides inactive dishes', async () => {
    const vegOnly = await request(app)
      .get(`/api/orders/guest/menu/items?categoryId=${catId}&isVeg=true&available=true`)
      .set('X-Session-Token', sessionAToken);
    assert.equal(vegOnly.status, 200);
    assert.equal(vegOnly.body.items.length, 1);
    assert.equal(vegOnly.body.items[0].id, vegItemId);

    const search = await request(app)
      .get(`/api/orders/guest/menu/items?search=${encodeURIComponent(`Mutton Curry ${RUN_ID}`)}`)
      .set('X-Session-Token', sessionAToken);
    assert.equal(search.status, 200);
    assert.equal(search.body.items[0].id, nonVegItemId);

    const allCat = await request(app)
      .get(`/api/orders/guest/menu/items?categoryId=${catId}`)
      .set('X-Session-Token', sessionAToken);
    assert.equal(allCat.body.items.some((i) => i.id === inactiveItemId), false);
    assert.equal(allCat.body.items.some((i) => i.id === soldOutItemId && i.available === false), true);
  });

  it('8–10 & 18. Validates quantities, cooking notes, and rejects client price tampering', async () => {
    assert.equal(
      (await request(app).post('/api/orders/guest').set('X-Session-Token', sessionAToken).send({ items: [{ menuItemId: vegItemId, quantity: 0 }] })).status,
      400
    );
    assert.equal(
      (await request(app).post('/api/orders/guest').set('X-Session-Token', sessionAToken).send({ items: [{ menuItemId: vegItemId, quantity: 99 }] })).status,
      400
    );
    assert.equal(
      (await request(app).post('/api/orders/guest').set('X-Session-Token', sessionAToken).send({ items: [{ menuItemId: vegItemId, quantity: 1, notes: 'x'.repeat(260) }] })).status,
      400
    );
    // Strict schema rejects injected unitPrice / total / discount / gst
    const tampered = await request(app)
      .post('/api/orders/guest')
      .set('X-Session-Token', sessionAToken)
      .send({ items: [{ menuItemId: vegItemId, quantity: 1, unitPrice: '1.00' }] });
    assert.equal(tampered.status, 400);

    const tamperedTotal = await request(app)
      .post('/api/orders/guest')
      .set('X-Session-Token', sessionAToken)
      .send({ items: [{ menuItemId: vegItemId, quantity: 1 }], grandTotal: '1.00' });
    assert.equal(tamperedTotal.status, 400);
  });

  it('16–17. Rejects unavailable (sold out) and inactive dishes', async () => {
    const soldOut = await request(app)
      .post('/api/orders/guest')
      .set('X-Session-Token', sessionAToken)
      .send({ items: [{ menuItemId: soldOutItemId, quantity: 1 }] });
    assert.equal(soldOut.status, 409);
    assert.equal(soldOut.body.error.code, 'MENU_ITEM_UNAVAILABLE');

    const inactive = await request(app)
      .post('/api/orders/guest')
      .set('X-Session-Token', sessionAToken)
      .send({ items: [{ menuItemId: inactiveItemId, quantity: 1 }] });
    assert.equal(inactive.status, 400);
    assert.equal(inactive.body.error.code, 'MENU_ITEM_INACTIVE');
  });

  it('11, 12, 14, 15 & 23. First order -> PENDING_APPROVAL, exact server INR+GST, Socket.IO isolation (no leak to sessionB or CHEF)', async () => {
    const sockA = await connectSocket({ sessionToken: sessionAToken });
    const sockB = await connectSocket({ sessionToken: sessionBToken });
    const sockChef = await connectSocket({ token: tokens.chef });
    const sockRec = await connectSocket({ token: tokens.receptionist });

    let aGot = false, bGot = false, chefGot = false, recGot = false;
    sockA.on('order:created', () => { aGot = true; });
    sockB.on('order:created', () => { bGot = true; });
    sockChef.on('order:created', () => { chefGot = true; });
    sockRec.on('order:created', () => { recGot = true; });

    const idemKey = `test-idem-${RUN_ID}-001`;
    const res = await request(app)
      .post('/api/orders/guest')
      .set('X-Session-Token', sessionAToken)
      .set('Idempotency-Key', idemKey)
      .send({
        items: [
          { menuItemId: vegItemId, quantity: 2, notes: 'Less spicy' }, // 600.00
          { menuItemId: nonVegItemId, quantity: 1 }, // 450.00
        ],
        notes: 'Serve together',
      });

    assert.equal(res.status, 201);
    assert.equal(res.body.order.status, 'PENDING_APPROVAL');
    assert.equal(res.body.order.totals.subtotal, '1050.00');
    assert.equal(res.body.order.totals.cgst, '26.25');
    assert.equal(res.body.order.totals.sgst, '26.25');
    assert.equal(res.body.order.totals.grandTotal, '1102.50');
    assert.equal(res.body.order.totals.serviceCharge, '0.00');
    firstOrderId = res.body.order.id;

    await new Promise((r) => setTimeout(r, 150));
    assert.equal(aGot, true);
    assert.equal(recGot, true);
    assert.equal(bGot, false); // Session B MUST NOT see Session A order
    assert.equal(chefGot, false); // Chef MUST NOT see unapproved PENDING_APPROVAL order

    // 19. Duplicate idempotency key returns existing order without creating a second row
    const dup = await request(app)
      .post('/api/orders/guest')
      .set('X-Session-Token', sessionAToken)
      .set('Idempotency-Key', idemKey)
      .send({ items: [{ menuItemId: vegItemId, quantity: 2 }] });
    assert.equal(dup.status, 200);
    assert.equal(dup.body.duplicate, true);
    assert.equal(dup.body.order.id, firstOrderId);

    sockA.disconnect();
    sockB.disconnect();
    sockChef.disconnect();
    sockRec.disconnect();
  });

  it('13. Approving first order moves it to WAITING and subsequent order goes straight to WAITING', async () => {
    const sockChef = await connectSocket({ token: tokens.chef });
    let chefSawOrder2 = false;
    sockChef.on('order:created', (evt) => {
      if (evt.status === 'WAITING') chefSawOrder2 = true;
    });

    const pendingRec = await request(app)
      .get('/api/orders/pending')
      .set('Authorization', `Bearer ${tokens.receptionist}`);
    assert.equal(pendingRec.status, 200);
    assert.equal(pendingRec.body.orders.some((o) => o.id === firstOrderId), true);

    // Chef must NOT access unapproved pending orders queue
    const pendingChef = await request(app)
      .get('/api/orders/pending')
      .set('Authorization', `Bearer ${tokens.chef}`);
    assert.equal(pendingChef.status, 403);

    const approve = await request(app)
      .post(`/api/orders/${firstOrderId}/approve`)
      .set('Authorization', `Bearer ${tokens.receptionist}`);
    assert.equal(approve.status, 200);
    assert.equal(approve.body.order.status, 'WAITING');

    const pendingAfter = await request(app)
      .get('/api/orders/pending')
      .set('Authorization', `Bearer ${tokens.owner}`);
    assert.equal(pendingAfter.body.orders.some((o) => o.id === firstOrderId), false);

    const ord2 = await request(app)
      .post('/api/orders/guest')
      .set('X-Session-Token', sessionAToken)
      .send({ items: [{ menuItemId: vegItemId, quantity: 1 }] });
    assert.equal(ord2.status, 201);
    assert.equal(ord2.body.order.status, 'WAITING');
    secondOrderId = ord2.body.order.id;

    await new Promise((r) => setTimeout(r, 150));
    assert.equal(chefSawOrder2, true);
    sockChef.disconnect();
  });

  it('22. Cross-session isolation: Session B cannot read or cancel Session A orders', async () => {
    assert.equal(
      (await request(app).get(`/api/orders/guest/${firstOrderId}`).set('X-Session-Token', sessionBToken)).status,
      404
    );
    assert.equal(
      (await request(app).post(`/api/orders/guest/${firstOrderId}/cancel`).set('X-Session-Token', sessionBToken).send({ reason: 'Wrong table' })).status,
      404
    );
  });

  it('20 & 21. Guest can cancel WAITING order (soft cancel, kept in DB), blocked after PREPARING', async () => {
    const cancelOk = await request(app)
      .post(`/api/orders/guest/${secondOrderId}/cancel`)
      .set('X-Session-Token', sessionAToken)
      .send({ reason: 'Changed my mind' });
    assert.equal(cancelOk.status, 200);
    assert.equal(cancelOk.body.order.status, 'CANCELLED');
    assert.equal(cancelOk.body.order.cancelReason, 'Changed my mind');

    // Verify NOT physically deleted
    const dbCancelled = await prisma.order.findUnique({ where: { id: secondOrderId } });
    assert.ok(dbCancelled);
    assert.equal(dbCancelled.status, 'CANCELLED');

    // Move first order to PREPARING (simulating kitchen start) -> guest cancel MUST be blocked
    await prisma.order.update({ where: { id: firstOrderId }, data: { status: 'PREPARING' } });
    const blocked = await request(app)
      .post(`/api/orders/guest/${firstOrderId}/cancel`)
      .set('X-Session-Token', sessionAToken)
      .send({ reason: 'Too late' });
    assert.equal(blocked.status, 409);
    assert.equal(blocked.body.error.code, 'ORDER_NOT_CANCELLABLE');
  });

  it('24. Snapshot preservation: updating dish price does NOT alter existing order item snapshot', async () => {
    const beforeSnap = await prisma.orderItem.findFirst({ where: { orderId: firstOrderId, menuItemId: vegItemId } });
    assert.equal(Number(beforeSnap.unitPrice).toFixed(2), '300.00');

    await request(app)
      .patch(`/api/menu/items/${vegItemId}`)
      .set('Authorization', `Bearer ${tokens.owner}`)
      .send({ price: '999.00' });

    const afterSnap = await prisma.orderItem.findUnique({ where: { id: beforeSnap.id } });
    assert.equal(Number(afterSnap.unitPrice).toFixed(2), '300.00');
    assert.equal(Number(afterSnap.taxRate).toFixed(2), '5.00');

    // Verify closed session cannot access menu
    await request(app).post(`/api/sessions/${sessionBId}/close`).set('Authorization', `Bearer ${tokens.owner}`).send({});
    const closedMenu = await request(app).get('/api/orders/guest/menu').set('X-Session-Token', sessionBToken);
    assert.equal(closedMenu.status, 401);
    assert.equal(closedMenu.body.error.code, 'SESSION_CLOSED');

    // Cleanly close session A
    await request(app).post(`/api/sessions/${sessionAId}/close`).set('Authorization', `Bearer ${tokens.owner}`).send({});

    // Existing historical Phase 1 counts must remain intact after cleanup in after()
    assert.ok((await prisma.order.count()) >= initialHistorical.orders);
    assert.ok((await prisma.orderItem.count()) >= initialHistorical.orderItems);
    assert.equal(await prisma.bill.count(), initialHistorical.bills);
    assert.equal(await prisma.payment.count(), initialHistorical.payments);
  });
});

