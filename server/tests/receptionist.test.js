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
const { getTodayIstDateString } = await import('../src/services/attendance.service.js');

const RUN_ID = Date.now().toString(36);
const TEST_PASS = 'RecTest@Spice2026!';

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
  const phone = `2${String(Math.floor(100000000 + Math.random() * 899999999))}`;
  const passwordHash = await argon2.hash(TEST_PASS, {
    type: argon2.argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 1,
  });
  const user = await prisma.user.create({
    data: {
      name: `RecTest ${key}`,
      email: `rectest-${RUN_ID}-${key}@spicecourtyard.test`,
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
    select: { id: true, status: true, waiterId: true, tableId: true },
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
});

after(async () => {
  try {
    if (createdSessionIds.length > 0) {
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
      const attRows = await prisma.attendance.findMany({ where: { userId: { in: createdUserIds } }, select: { id: true } });
      if (attRows.length > 0) {
        await prisma.auditLog.deleteMany({ where: { entity: 'attendance', entityId: { in: attRows.map((a) => String(a.id)) } } });
      }
      await prisma.attendance.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.auditLog.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.refreshToken.deleteMany({ where: { userId: { in: createdUserIds } } });
      try {
        await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
      } catch {
        await prisma.user.updateMany({ where: { id: { in: createdUserIds } }, data: { active: false } });
      }
    }
  } finally {
    if (io) io.close();
    if (server) await new Promise((resolve) => server.close(resolve));
    await disconnectDatabase();
  }
});

describe('Phase 8 — Receptionist Dashboard, Attendance Management & Table Transfers', () => {
  const todayIst = getTodayIstDateString();
  const baseTableNum = 500 + Math.floor(Math.random() * 40);
  let tableAId, tableBId, sessionId, guestToken, catId, itemId, attendanceId, paidBillId;

  it('1 & 2. Allows OWNER & RECEPTIONIST; blocks unauthenticated, CHEF, and WAITER', async () => {
    assert.equal((await request(app).get('/api/receptionist/dashboard')).status, 401);
    assert.equal((await request(app).get('/api/receptionist/dashboard').set('Authorization', `Bearer ${tokens.chef}`)).status, 403);
    assert.equal((await request(app).get('/api/receptionist/dashboard').set('Authorization', `Bearer ${tokens.waiterA}`)).status, 403);

    assert.equal((await request(app).get('/api/attendance/today').set('Authorization', `Bearer ${tokens.chef}`)).status, 403);
    assert.equal((await request(app).get('/api/attendance/today').set('Authorization', `Bearer ${tokens.waiterA}`)).status, 403);
    assert.equal((await request(app).post('/api/attendance/check-in').set('Authorization', `Bearer ${tokens.waiterA}`).send({ userId: testUsers.waiterA.id })).status, 403);

    assert.equal((await request(app).get('/api/receptionist/dashboard').set('Authorization', `Bearer ${tokens.owner}`)).status, 200);
    const recRes = await request(app).get('/api/receptionist/dashboard').set('Authorization', `Bearer ${tokens.receptionist}`);
    assert.equal(recRes.status, 200);
    assert.ok(recRes.body.overview.totalTables >= 10);
  });

  it('5–11. Attendance check-in, duplicate rejection, invalid check-out rejection, check-out, correction with mandatory reason, history, summary & audit logs', async () => {
    // Initially unmarked (NOT auto-marked absent)
    const todayBefore = await request(app).get('/api/attendance/today').set('Authorization', `Bearer ${tokens.receptionist}`);
    const wRow = todayBefore.body.staff.find((s) => s.userId === testUsers.waiterA.id);
    assert.ok(wRow);
    assert.equal(wRow.status, null);

    // Socket test: RECEPTIONIST receives attendance:updated; CHEF must NOT receive waiter attendance event
    const recSock = await connectSocket({ token: tokens.receptionist });
    const chefSock = await connectSocket({ token: tokens.chef });
    let recSawAtt = false;
    let chefSawAtt = false;
    recSock.on('attendance:updated', (e) => { if (e.userId === testUsers.waiterA.id) recSawAtt = true; });
    chefSock.on('attendance:updated', (e) => { if (e.userId === testUsers.waiterA.id) chefSawAtt = true; });

    // Check-in waiterA at 10:00 IST
    const ci = await request(app)
      .post('/api/attendance/check-in')
      .set('Authorization', `Bearer ${tokens.receptionist}`)
      .send({ userId: testUsers.waiterA.id, date: todayIst, checkInAt: '10:00' });
    assert.equal(ci.status, 201);
    assert.equal(ci.body.record.status, 'PRESENT');
    assert.equal(ci.body.record.missingCheckout, true);
    attendanceId = ci.body.record.id;

    await new Promise((r) => setTimeout(r, 150));
    assert.equal(recSawAtt, true);
    assert.equal(chefSawAtt, false);
    recSock.disconnect();
    chefSock.disconnect();

    // Duplicate check-in / mark rejected
    assert.equal(
      (await request(app).post('/api/attendance/check-in').set('Authorization', `Bearer ${tokens.receptionist}`).send({ userId: testUsers.waiterA.id, date: todayIst })).status,
      409
    );
    assert.equal(
      (await request(app).post('/api/attendance').set('Authorization', `Bearer ${tokens.receptionist}`).send({ userId: testUsers.waiterA.id, date: todayIst, status: 'ABSENT' })).status,
      409
    );

    // Invalid check-out BEFORE check-in rejected (09:00 < 10:00)
    const badCo = await request(app)
      .post('/api/attendance/check-out')
      .set('Authorization', `Bearer ${tokens.receptionist}`)
      .send({ userId: testUsers.waiterA.id, date: todayIst, checkOutAt: '09:00' });
    assert.equal(badCo.status, 400);
    assert.equal(badCo.body.error.code, 'INVALID_CHECKOUT_TIME');

    // Valid check-out at 18:30 IST (510 minutes)
    const co = await request(app)
      .post('/api/attendance/check-out')
      .set('Authorization', `Bearer ${tokens.receptionist}`)
      .send({ userId: testUsers.waiterA.id, date: todayIst, checkOutAt: '18:30' });
    assert.equal(co.status, 200);
    assert.equal(co.body.record.missingCheckout, false);
    assert.equal(co.body.record.workedMinutes, 510);

    // Correction WITHOUT reason rejected (400)
    assert.equal(
      (await request(app).patch(`/api/attendance/${attendanceId}/correct`).set('Authorization', `Bearer ${tokens.receptionist}`).send({ checkOutAt: '19:00' })).status,
      400
    );

    // Correction WITH mandatory reason succeeds & writes audit log with old/new values
    const corr = await request(app)
      .patch(`/api/attendance/${attendanceId}/correct`)
      .set('Authorization', `Bearer ${tokens.receptionist}`)
      .send({ checkOutAt: '19:00', reason: 'Stayed 30 mins late for closing duties' });
    assert.equal(corr.status, 200);
    assert.equal(corr.body.record.workedMinutes, 540);
    assert.equal(corr.body.record.updatedById, testUsers.receptionist.id);

    const audit = await prisma.auditLog.findFirst({
      where: { entity: 'attendance', entityId: String(attendanceId), action: 'ATTENDANCE_CORRECTED' },
    });
    assert.ok(audit);
    assert.equal(audit.newValue.correctionReason, 'Stayed 30 mins late for closing duties');

    // Mark waiterB ABSENT (so waiterB cannot be assigned!)
    const abs = await request(app)
      .post('/api/attendance')
      .set('Authorization', `Bearer ${tokens.receptionist}`)
      .send({ userId: testUsers.waiterB.id, date: todayIst, status: 'ABSENT' });
    assert.equal(abs.status, 201);

    // History & monthly summary filtering
    const hist = await request(app)
      .get(`/api/attendance?date=${todayIst}&userId=${testUsers.waiterA.id}`)
      .set('Authorization', `Bearer ${tokens.receptionist}`);
    assert.equal(hist.status, 200);
    assert.equal(hist.body.records.length, 1);

    const monthStr = todayIst.slice(0, 7);
    const sum = await request(app)
      .get(`/api/attendance/summary?month=${monthStr}`)
      .set('Authorization', `Bearer ${tokens.receptionist}`);
    assert.equal(sum.status, 200);
    const wSum = sum.body.summaries.find((s) => s.userId === testUsers.waiterA.id);
    assert.equal(wSum.presentDays, 1);
    assert.equal(wSum.totalWorkedMinutes, 540);
  });

  it('3, 4 & 14. Table occupancy, waiter reassignment, safe table transfer & Socket.IO delivery', async () => {
    const tA = await request(app).post('/api/tables').set('Authorization', `Bearer ${tokens.owner}`).send({ number: baseTableNum, seats: 4 });
    const tB = await request(app).post('/api/tables').set('Authorization', `Bearer ${tokens.owner}`).send({ number: baseTableNum + 1, seats: 6 });
    tableAId = tA.body.table.id;
    tableBId = tB.body.table.id;
    createdTableIds.push(tableAId, tableBId);

    const qrA = extractRawQr((await request(app).get(`/api/tables/${tableAId}/qr`).set('Authorization', `Bearer ${tokens.owner}`)).body.qr.qrUrl);
    const sRes = await request(app).post('/api/sessions/open').send({ qrToken: qrA, guestName: 'RecTest Guest', guestPhone: '9555500001' });
    assert.equal(sRes.status, 201);
    guestToken = sRes.body.sessionToken;

    const sRow = await prisma.tableSession.findFirst({ where: { tableId: tableAId, status: { not: 'CLOSED' } } });
    sessionId = sRow.id;
    createdSessionIds.push(sessionId);

    // WaiterB is ABSENT -> assignment rejected
    assert.equal(
      (await request(app).post(`/api/sessions/${sessionId}/assign-waiter`).set('Authorization', `Bearer ${tokens.receptionist}`).send({ waiterId: testUsers.waiterB.id })).status,
      400
    );

    // WaiterA is PRESENT -> assignment succeeds
    assert.equal(
      (await request(app).post(`/api/sessions/${sessionId}/assign-waiter`).set('Authorization', `Bearer ${tokens.receptionist}`).send({ waiterId: testUsers.waiterA.id })).status,
      200
    );

    // Socket check for session:transferred
    const guestSock = await connectSocket({ sessionToken: guestToken });
    let sawTransfer = false;
    guestSock.on('session:transferred', (e) => { if (e.toTableId === tableBId) sawTransfer = true; });

    // Transfer session from tableA -> tableB
    const tr = await request(app)
      .post(`/api/sessions/${sessionId}/transfer`)
      .set('Authorization', `Bearer ${tokens.receptionist}`)
      .send({ targetTableId: tableBId, reason: 'Needed bigger table' });
    assert.equal(tr.status, 200);
    assert.equal(tr.body.transfer.fromTableNumber, baseTableNum);
    assert.equal(tr.body.transfer.toTableNumber, baseTableNum + 1);

    await new Promise((r) => setTimeout(r, 150));
    assert.equal(sawTransfer, true);
    guestSock.disconnect();

    // Verify tableA is AVAILABLE and tableB is OCCUPIED in dashboard
    const dash = await request(app).get('/api/receptionist/dashboard').set('Authorization', `Bearer ${tokens.receptionist}`);
    assert.equal(dash.body.tables.find((t) => t.id === tableAId).status, 'AVAILABLE');
    assert.equal(dash.body.tables.find((t) => t.id === tableBId).status, 'OCCUPIED');

    // Transfer by WAITER blocked (403)
    assert.equal(
      (await request(app).post(`/api/sessions/${sessionId}/transfer`).set('Authorization', `Bearer ${tokens.waiterA}`).send({ targetTableId: tableAId })).status,
      403
    );
  });

  it('12 & 13. Paid-only revenue calculation, staff cancel validation, feedback distribution & read-only restriction', async () => {
    const beforeDash = await request(app).get('/api/receptionist/dashboard').set('Authorization', `Bearer ${tokens.receptionist}`);
    const revBeforePaise = Math.round(Number(beforeDash.body.revenue.todayPaidRevenue) * 100);

    const cat = await request(app).post('/api/menu/categories').set('Authorization', `Bearer ${tokens.owner}`).send({ name: `RecCat ${RUN_ID}`, sortOrder: 190 });
    catId = cat.body.category.id;
    createdCategoryIds.push(catId);
    const dish = await request(app).post('/api/menu/items').set('Authorization', `Bearer ${tokens.owner}`).send({ categoryId: catId, name: `Paneer Tikka ${RUN_ID}`, price: '200.00', isVeg: true });
    itemId = dish.body.item.id;
    createdItemIds.push(itemId);

    // Place Order 1 (1x200 = 200.00 -> 5% GST = 210.00) -> approve -> prep -> ready -> served
    const o1 = await request(app).post('/api/orders/guest').set('X-Session-Token', guestToken).send({ items: [{ menuItemId: itemId, quantity: 1 }] });
    await request(app).post(`/api/orders/${o1.body.order.id}/approve`).set('Authorization', `Bearer ${tokens.receptionist}`);
    await request(app).post(`/api/orders/${o1.body.order.id}/start-preparing`).set('Authorization', `Bearer ${tokens.chef}`);
    await request(app).post(`/api/orders/${o1.body.order.id}/mark-ready`).set('Authorization', `Bearer ${tokens.chef}`);
    await request(app).post(`/api/orders/${o1.body.order.id}/mark-served`).set('Authorization', `Bearer ${tokens.waiterA}`);

    // Place Order 2 (WAITING) -> cancel by receptionist WITH reason succeeds; cannot cancel SERVED order 1
    const o2 = await request(app).post('/api/orders/guest').set('X-Session-Token', guestToken).send({ items: [{ menuItemId: itemId, quantity: 1 }] });
    assert.equal(
      (await request(app).post(`/api/orders/${o1.body.order.id}/cancel`).set('Authorization', `Bearer ${tokens.receptionist}`).send({ reason: 'Too late' })).status,
      409
    );
    assert.equal(
      (await request(app).post(`/api/orders/${o2.body.order.id}/cancel`).set('Authorization', `Bearer ${tokens.receptionist}`).send({ reason: 'Guest changed order' })).status,
      200
    );

    // Generate PENDING bill -> revenue MUST NOT increase yet!
    const billRes = await request(app).post(`/api/bills/session/${sessionId}/generate`).set('Authorization', `Bearer ${tokens.receptionist}`).send({});
    assert.equal(billRes.status, 201);
    paidBillId = billRes.body.bill.id;
    const expectedBillPaise = Math.round(Number(billRes.body.bill.total) * 100);

    const midDash = await request(app).get('/api/receptionist/dashboard').set('Authorization', `Bearer ${tokens.receptionist}`);
    assert.equal(Math.round(Number(midDash.body.revenue.todayPaidRevenue) * 100), revBeforePaise);

    // Record CASH payment -> NOW PAID revenue increases by exact bill total
    const payRes = await request(app).post(`/api/bills/${paidBillId}/pay`).set('Authorization', `Bearer ${tokens.receptionist}`).send({ method: 'CASH', amountReceived: billRes.body.bill.total });
    assert.equal(payRes.status, 201);

    const afterDash = await request(app).get('/api/receptionist/dashboard').set('Authorization', `Bearer ${tokens.receptionist}`);
    assert.equal(Math.round(Number(afterDash.body.revenue.todayPaidRevenue) * 100), revBeforePaise + expectedBillPaise);
    assert.ok(afterDash.body.feedback.summary.ratingDistribution);

    // Feedback read-only: no DELETE/PATCH routes allowed for receptionist
    assert.equal((await request(app).delete('/api/feedback/1').set('Authorization', `Bearer ${tokens.receptionist}`)).status, 404);
    assert.equal((await request(app).get('/api/feedback').set('Authorization', `Bearer ${tokens.waiterA}`)).status, 403);

    // Existing open sessions must remain completely intact
    for (const snap of existingOpenSessionsSnapshot) {
      const check = await prisma.tableSession.findUnique({ where: { id: snap.id } });
      assert.ok(check);
      assert.equal(check.status, snap.status);
      assert.equal(check.tableId, snap.tableId);
      assert.equal(check.waiterId, snap.waiterId);
    }

    // Close our test session cleanly
    const closeRes = await request(app).post(`/api/sessions/${sessionId}/close`).set('Authorization', `Bearer ${tokens.receptionist}`).send({});
    assert.equal(closeRes.status, 200);
  });
});

