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
const TEST_PASS = 'BillTest@Spice2026!';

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
let originalServiceChargeRate = '0.00';
let settingId = null;

async function createAndLogin(key, role) {
  const phone = `3${String(Math.floor(100000000 + Math.random() * 899999999))}`;
  const passwordHash = await argon2.hash(TEST_PASS, {
    type: argon2.argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 1,
  });
  const user = await prisma.user.create({
    data: {
      name: `BillTest ${key}`,
      email: `billtest-${RUN_ID}-${key}@spicecourtyard.test`,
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

function pdfParser(res, cb) {
  const chunks = [];
  res.on('data', (c) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
}

before(async () => {
  const setting = await prisma.setting.findFirst({ orderBy: { id: 'asc' } });
  settingId = setting.id;
  originalServiceChargeRate = String(setting.serviceChargeRate);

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
  // Always restore original restaurant service charge setting
  if (settingId) {
    await prisma.setting.update({
      where: { id: settingId },
      data: { serviceChargeRate: originalServiceChargeRate },
    });
  }

  if (createdSessionIds.length > 0) {
    const feedbacks = await prisma.feedback.findMany({
      where: { sessionId: { in: createdSessionIds } },
      select: { id: true },
    });
    const feedbackIds = feedbacks.map((f) => String(f.id));
    if (feedbackIds.length > 0) {
      await prisma.auditLog.deleteMany({
        where: {
          action: 'FEEDBACK_SUBMITTED',
          entity: 'feedback',
          entityId: { in: feedbackIds },
        },
      });
    }
    await prisma.feedback.deleteMany({ where: { sessionId: { in: createdSessionIds } } });
    const bills = await prisma.bill.findMany({ where: { sessionId: { in: createdSessionIds } }, select: { id: true } });
    const billIds = bills.map((b) => b.id);
    if (billIds.length > 0) {
      await prisma.auditLog.deleteMany({ where: { entity: 'bills', entityId: { in: billIds.map(String) } } });
      const pays = await prisma.payment.findMany({ where: { billId: { in: billIds } }, select: { id: true } });
      if (pays.length > 0) {
        await prisma.auditLog.deleteMany({ where: { entity: 'payments', entityId: { in: pays.map((p) => String(p.id)) } } });
      }
      await prisma.payment.deleteMany({ where: { billId: { in: billIds } } });
      await prisma.bill.deleteMany({ where: { id: { in: billIds } } });
    }
    const orders = await prisma.order.findMany({ where: { sessionId: { in: createdSessionIds } }, select: { id: true } });
    const orderIds = orders.map((o) => o.id);
    if (orderIds.length > 0) {
      await prisma.auditLog.deleteMany({ where: { entity: 'orders', entityId: { in: orderIds.map(String) } } });
      await prisma.orderItem.deleteMany({ where: { orderId: { in: orderIds } } });
      await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
    }
    await prisma.auditLog.deleteMany({ where: { entity: 'table_sessions', entityId: { in: createdSessionIds.map(String) } } });
    await prisma.tableSession.deleteMany({ where: { id: { in: createdSessionIds } } });
  }
  if (createdItemIds.length > 0) {
    await prisma.auditLog.deleteMany({ where: { entity: 'menu_items', entityId: { in: createdItemIds.map(String) } } });
    await prisma.menuItem.deleteMany({ where: { id: { in: createdItemIds } } });
  }
  if (createdCategoryIds.length > 0) {
    await prisma.auditLog.deleteMany({ where: { entity: 'categories', entityId: { in: createdCategoryIds.map(String) } } });
    await prisma.category.deleteMany({ where: { id: { in: createdCategoryIds } } });
  }
  if (createdTableIds.length > 0) {
    await prisma.auditLog.deleteMany({ where: { entity: 'dining_tables', entityId: { in: createdTableIds.map(String) } } });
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

describe('Phase 7 — Billing, Cash Payments, PDF Receipts & Feedback', () => {
  let tableId, sessionId, guestToken, catId, item1Id, item2Id, waitingOrderId;
  let billId;
  const tableNum = 600 + Math.floor(Math.random() * 50);

  it('Setup: creates table, items, session, SERVED order (1000.00), WAITING order, and CANCELLED order', async () => {
    const t = await request(app).post('/api/tables').set('Authorization', `Bearer ${tokens.owner}`).send({ number: tableNum, seats: 4 });
    tableId = t.body.table.id;
    createdTableIds.push(tableId);

    const qrRaw = extractRawQr((await request(app).get(`/api/tables/${tableId}/qr`).set('Authorization', `Bearer ${tokens.owner}`)).body.qr.qrUrl);
    const s = await request(app).post('/api/sessions/open').send({ qrToken: qrRaw, guestName: 'Bill Guest', guestPhone: '9666600001' });
    guestToken = s.body.sessionToken;

    const row = await prisma.tableSession.findFirst({ where: { tableId, status: { not: 'CLOSED' } } });
    sessionId = row.id;
    createdSessionIds.push(sessionId);

    await request(app).post(`/api/sessions/${sessionId}/assign-waiter`).set('Authorization', `Bearer ${tokens.receptionist}`).send({ waiterId: testUsers.waiterA.id });

    const cat = await request(app).post('/api/menu/categories').set('Authorization', `Bearer ${tokens.owner}`).send({ name: `BillCat ${RUN_ID}`, sortOrder: 180 });
    catId = cat.body.category.id;
    createdCategoryIds.push(catId);

    const i1 = await request(app).post('/api/menu/items').set('Authorization', `Bearer ${tokens.owner}`).send({ categoryId: catId, name: `Biryani ${RUN_ID}`, price: '400.00', isVeg: false });
    const i2 = await request(app).post('/api/menu/items').set('Authorization', `Bearer ${tokens.owner}`).send({ categoryId: catId, name: `Lassi ${RUN_ID}`, price: '200.00', isVeg: true });
    item1Id = i1.body.item.id;
    item2Id = i2.body.item.id;
    createdItemIds.push(item1Id, item2Id);

    // Order 1: 2x400 + 1x200 = 1000.00 -> approve -> prep -> ready -> SERVED
    const o1 = await request(app).post('/api/orders/guest').set('X-Session-Token', guestToken).send({ items: [{ menuItemId: item1Id, quantity: 2 }, { menuItemId: item2Id, quantity: 1 }] });
    await request(app).post(`/api/orders/${o1.body.order.id}/approve`).set('Authorization', `Bearer ${tokens.receptionist}`);
    await request(app).post(`/api/orders/${o1.body.order.id}/start-preparing`).set('Authorization', `Bearer ${tokens.chef}`);
    await request(app).post(`/api/orders/${o1.body.order.id}/mark-ready`).set('Authorization', `Bearer ${tokens.chef}`);
    await request(app).post(`/api/orders/${o1.body.order.id}/mark-served`).set('Authorization', `Bearer ${tokens.waiterA}`);

    // Order 2: WAITING (must be EXCLUDED from final bill!)
    const o2 = await request(app).post('/api/orders/guest').set('X-Session-Token', guestToken).send({ items: [{ menuItemId: item2Id, quantity: 3 }] });
    waitingOrderId = o2.body.order.id;

    // Order 3: CANCELLED (must be EXCLUDED from final bill!)
    const o3 = await request(app).post('/api/orders/guest').set('X-Session-Token', guestToken).send({ items: [{ menuItemId: item1Id, quantity: 1 }] });
    await request(app).post(`/api/orders/guest/${o3.body.order.id}/cancel`).set('X-Session-Token', guestToken).send({ reason: 'Ordered extra by mistake' });

    // Temporarily enable 10% service charge to test explicit guest consent & GST-on-SC
    await prisma.setting.update({ where: { id: settingId }, data: { serviceChargeRate: '10.00' } });
  });

  it('Enforces RBAC, discount reason, client total tampering & excludes unserved/cancelled orders', async () => {
    // CHEF & waiterB blocked
    assert.equal((await request(app).post(`/api/bills/session/${sessionId}/generate`).set('Authorization', `Bearer ${tokens.chef}`).send({})).status, 403);
    assert.equal((await request(app).post(`/api/bills/session/${sessionId}/generate`).set('Authorization', `Bearer ${tokens.waiterB}`).send({})).status, 403);

    // Client-tampered total rejected by strict Zod
    assert.equal(
      (await request(app).post(`/api/bills/session/${sessionId}/generate`).set('Authorization', `Bearer ${tokens.receptionist}`).send({ total: '1.00' })).status,
      400
    );

    // Discount without reason rejected
    assert.equal(
      (await request(app).post(`/api/bills/session/${sessionId}/generate`).set('Authorization', `Bearer ${tokens.receptionist}`).send({ discount: '100.00' })).status,
      400
    );

    // Waiter cannot apply discount
    assert.equal(
      (await request(app).post(`/api/bills/session/${sessionId}/generate`).set('Authorization', `Bearer ${tokens.waiterA}`).send({ discount: '50.00', discountReason: 'Trying' })).status,
      403
    );

    // Generate bill with 100.00 discount + reason, serviceChargeAccepted=false
    // SERVED subtotal = 1000.00 - 100.00 = 900.00 -> CGST 2.5% = 22.50, SGST 2.5% = 22.50 -> Total = 945.00
    const gen = await request(app)
      .post(`/api/bills/session/${sessionId}/generate`)
      .set('Authorization', `Bearer ${tokens.receptionist}`)
      .send({ discount: '100.00', discountReason: 'Courtesy discount', serviceChargeAccepted: false });
    assert.equal(gen.status, 201);
    assert.equal(gen.body.bill.subtotal, '1000.00');
    assert.equal(gen.body.bill.discount, '100.00');
    assert.equal(gen.body.bill.serviceCharge, '0.00');
    assert.equal(gen.body.bill.cgst, '22.50');
    assert.equal(gen.body.bill.sgst, '22.50');
    assert.equal(gen.body.bill.total, '945.00');
    billId = gen.body.bill.id;

    // Duplicate bill prevention
    const dup = await request(app)
      .post(`/api/bills/session/${sessionId}/generate`)
      .set('Authorization', `Bearer ${tokens.owner}`)
      .send({});
    assert.equal(dup.status, 409);
    assert.equal(dup.body.error.code, 'BILL_ALREADY_EXISTS');
  });

  it('Guest service charge consent recalculates SC + GST on SC server-side', async () => {
    // Taxable: 1000 - 100 = 900; 10% SC = 90; Base = 990; CGST 2.5% = 24.75; SGST 2.5% = 24.75; Total = 1039.50
    const accept = await request(app)
      .post('/api/bills/guest/service-charge')
      .set('X-Session-Token', guestToken)
      .send({ accepted: true });
    assert.equal(accept.status, 200);
    assert.equal(accept.body.bill.serviceCharge, '90.00');
    assert.equal(accept.body.bill.cgst, '24.75');
    assert.equal(accept.body.bill.sgst, '24.75');
    assert.equal(accept.body.bill.total, '1039.50');

    // Guest declines back -> SC returns to 0.00, Total returns to 945.00
    const decline = await request(app)
      .post('/api/bills/guest/service-charge')
      .set('X-Session-Token', guestToken)
      .send({ accepted: false });
    assert.equal(decline.status, 200);
    assert.equal(decline.body.bill.serviceCharge, '0.00');
    assert.equal(decline.body.bill.total, '945.00');
  });

  it('Blocks session close & guest receipt/feedback before payment; rejects UPI/CARD & underpayment', async () => {
    // Cannot close session while an active WAITING order still exists (C1)
    const activeClose = await request(app).post(`/api/sessions/${sessionId}/close`).set('Authorization', `Bearer ${tokens.owner}`).send({});
    assert.equal(activeClose.status, 409);
    assert.equal(activeClose.body.error.code, 'ACTIVE_ORDERS');

    // Cancel the remaining WAITING order, then verify unpaid bill still blocks closing
    const cancelWaiting = await request(app)
      .post(`/api/orders/${waitingOrderId}/cancel`)
      .set('Authorization', `Bearer ${tokens.receptionist}`)
      .send({ reason: 'Guest did not want extra lassi' });
    assert.equal(cancelWaiting.status, 200);

    // Cannot close session with unpaid bill
    const earlyClose = await request(app).post(`/api/sessions/${sessionId}/close`).set('Authorization', `Bearer ${tokens.owner}`).send({});
    assert.equal(earlyClose.status, 409);
    assert.equal(earlyClose.body.error.code, 'UNPAID_BILL');

    // Guest receipt blocked before PAID
    assert.equal((await request(app).get('/api/bills/guest/receipt').set('X-Session-Token', guestToken)).status, 403);

    // Guest feedback blocked before PAID
    assert.equal((await request(app).post('/api/feedback/guest').set('X-Session-Token', guestToken).send({ rating: 5 })).status, 409);

    // UPI rejected
    assert.equal(
      (await request(app).post(`/api/bills/${billId}/pay`).set('Authorization', `Bearer ${tokens.waiterA}`).send({ method: 'UPI', amountReceived: '945.00' })).status,
      400
    );

    // WaiterB blocked from collecting waiterA's bill
    assert.equal(
      (await request(app).post(`/api/bills/${billId}/pay`).set('Authorization', `Bearer ${tokens.waiterB}`).send({ method: 'CASH', amountReceived: '1000.00' })).status,
      403
    );

    // Underpayment rejected
    const short = await request(app).post(`/api/bills/${billId}/pay`).set('Authorization', `Bearer ${tokens.waiterA}`).send({ method: 'CASH', amountReceived: '500.00' });
    assert.equal(short.status, 400);
    assert.equal(short.body.error.code, 'INSUFFICIENT_AMOUNT');
  });

  it('Records CASH payment with exact change, prevents duplicates, generates PDF receipt, emits live events', async () => {
    const guestSock = await connectSocket({ sessionToken: guestToken });
    let guestSawPaid = false;
    guestSock.on('bill:paid', () => { guestSawPaid = true; });

    const payKey = `pay-idem-${RUN_ID}-001`;
    const pay = await request(app)
      .post(`/api/bills/${billId}/pay`)
      .set('Authorization', `Bearer ${tokens.waiterA}`)
      .set('Idempotency-Key', payKey)
      .send({ method: 'CASH', amountReceived: '1000.00' });
    assert.equal(pay.status, 201);
    assert.equal(pay.body.bill.status, 'PAID');
    assert.equal(pay.body.payment.amount, '945.00');
    assert.equal(pay.body.payment.amountReceived, '1000.00');
    assert.equal(pay.body.payment.changeReturned, '55.00');
    assert.match(pay.body.payment.referenceNumber, /^PAY-\d{4}-\d{4}$/);

    await new Promise((r) => setTimeout(r, 150));
    assert.equal(guestSawPaid, true);
    guestSock.disconnect();

    // Idempotency retry returns existing payment without duplicating
    const retry = await request(app)
      .post(`/api/bills/${billId}/pay`)
      .set('Authorization', `Bearer ${tokens.waiterA}`)
      .set('Idempotency-Key', payKey)
      .send({ method: 'CASH', amountReceived: '1000.00' });
    assert.equal(retry.status, 200);
    assert.equal(retry.body.duplicate, true);

    // Distinct second payment rejected (already PAID)
    const dupPay = await request(app)
      .post(`/api/bills/${billId}/pay`)
      .set('Authorization', `Bearer ${tokens.receptionist}`)
      .send({ method: 'CASH', amountReceived: '945.00' });
    assert.equal(dupPay.status, 409);
    assert.equal(dupPay.body.error.code, 'BILL_ALREADY_PAID');

    // Guest PDF receipt downloads real %PDF- file
    const pdfRes = await request(app)
      .get('/api/bills/guest/receipt')
      .set('X-Session-Token', guestToken)
      .buffer(true)
      .parse(pdfParser);
    assert.equal(pdfRes.status, 200);
    assert.match(pdfRes.headers['content-type'], /application\/pdf/);
    assert.equal(pdfRes.body.subarray(0, 5).toString('utf8'), '%PDF-');
  });

  it('Closes session cleanly after payment, allows ONE feedback per session, records closedById', async () => {
    const closeRes = await request(app)
      .post(`/api/sessions/${sessionId}/close`)
      .set('Authorization', `Bearer ${tokens.waiterA}`)
      .send({});
    assert.equal(closeRes.status, 200);
    assert.equal(closeRes.body.session.status, 'CLOSED');

    const closedRow = await prisma.tableSession.findUnique({ where: { id: sessionId } });
    assert.equal(closedRow.closedById, testUsers.waiterA.id);
    assert.ok(closedRow.closedAt);

    // Duplicate close blocked
    assert.equal(
      (await request(app).post(`/api/sessions/${sessionId}/close`).set('Authorization', `Bearer ${tokens.owner}`).send({})).status,
      409
    );

    // Feedback succeeds once after PAID (even after session closes!), duplicate blocked
    const fb1 = await request(app)
      .post('/api/feedback/guest')
      .set('X-Session-Token', guestToken)
      .send({ rating: 5, comment: 'Wonderful meal!' });
    assert.equal(fb1.status, 201);

    const fbDup = await request(app)
      .post('/api/feedback/guest')
      .set('X-Session-Token', guestToken)
      .send({ rating: 4, comment: 'Second try' });
    assert.equal(fbDup.status, 409);
    assert.equal(fbDup.body.error.code, 'FEEDBACK_ALREADY_SUBMITTED');

    // Receptionist/Owner feedback overview readable; Chef blocked
    assert.equal((await request(app).get('/api/feedback').set('Authorization', `Bearer ${tokens.owner}`)).status, 200);
    assert.equal((await request(app).get('/api/feedback').set('Authorization', `Bearer ${tokens.chef}`)).status, 403);
  });
});

