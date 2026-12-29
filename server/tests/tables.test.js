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
const TEST_PASS = 'TableTest@Spice2026!';

const testUsers = {};
const tokens = {};
const createdUserIds = [];
const createdTableIds = [];
const createdSessionIds = [];
const savedAttendance = [];

let server;
let serverUrl;
let io;
let initialHistorical = {};

async function createAndLogin(key, role) {
  const phone = `6${String(Math.floor(100000000 + Math.random() * 899999999))}`;
  const passwordHash = await argon2.hash(TEST_PASS, {
    type: argon2.argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 1,
  });
  const user = await prisma.user.create({
    data: {
      name: `TableTest ${key}`,
      email: `tabletest-${RUN_ID}-${key}@spicecourtyard.test`,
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

async function setWaiterAttendance(userId, status) {
  const today = getTodayIstSqlDate();
  await prisma.attendance.upsert({
    where: { userId_date: { userId, date: today } },
    update: { status },
    create: { userId, date: today, status, markedById: testUsers.owner.id },
  });
}

async function pauseExistingPresentWaiters() {
  const today = getTodayIstSqlDate();
  const rows = await prisma.attendance.findMany({
    where: {
      date: today,
      status: 'PRESENT',
      userId: { notIn: createdUserIds },
      user: { role: 'WAITER', active: true },
    },
  });
  for (const r of rows) {
    savedAttendance.push({ id: r.id, status: r.status });
    await prisma.attendance.update({ where: { id: r.id }, data: { status: 'ABSENT' } });
  }
}

async function restoreExistingPresentWaiters() {
  for (const r of savedAttendance) {
    await prisma.attendance.update({ where: { id: r.id }, data: { status: r.status } });
  }
  savedAttendance.length = 0;
}

function extractRawQrFromUrl(qrUrl) {
  const parts = qrUrl.split('/t/');
  return decodeURIComponent(parts[1]);
}

before(async () => {
  initialHistorical = {
    orders: await prisma.order.count(),
    bills: await prisma.bill.count(),
    payments: await prisma.payment.count(),
    sessions: await prisma.tableSession.count(),
  };

  server = http.createServer(app);
  io = initSocketServer(server);
  app.set('io', io);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  serverUrl = `http://127.0.0.1:${addr.port}`;

  await createAndLogin('owner', 'OWNER');
  await createAndLogin('receptionist', 'RECEPTIONIST');
  await createAndLogin('chef', 'CHEF');
  await createAndLogin('waiterA', 'WAITER');
  await createAndLogin('waiterB', 'WAITER');

  // Pause existing seeded waiter's PRESENT row during test run so waiter assignment tests are deterministic
  await pauseExistingPresentWaiters();
});

after(async () => {
  try {
    await restoreExistingPresentWaiters();

    if (createdSessionIds.length > 0) {
      await prisma.auditLog.deleteMany({
        where: { entity: 'table_sessions', entityId: { in: createdSessionIds.map(String) } },
      });
      await prisma.tableSession.deleteMany({ where: { id: { in: createdSessionIds } } });
    }
    if (createdTableIds.length > 0) {
      await prisma.tableSession.deleteMany({ where: { tableId: { in: createdTableIds } } });
      await prisma.auditLog.deleteMany({
        where: { entity: 'dining_tables', entityId: { in: createdTableIds.map(String) } },
      });
      await prisma.diningTable.deleteMany({ where: { id: { in: createdTableIds } } });
    }
    if (createdUserIds.length > 0) {
      await prisma.attendance.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.auditLog.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.refreshToken.deleteMany({ where: { userId: { in: createdUserIds } } });
      try {
        await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
      } catch {
        // Fallback if an external live session referenced a synthetic waiter during test window
        await prisma.user.updateMany({ where: { id: { in: createdUserIds } }, data: { active: false } });
      }
    }

    // Clean synthetic QR_VALIDATION_FAILED audit rows created during invalid QR tests
    await prisma.auditLog.deleteMany({
      where: {
        action: 'QR_VALIDATION_FAILED',
        userId: null,
        createdAt: { gte: new Date(Date.now() - 5 * 60 * 1000) },
      },
    });
  } finally {
    if (io) io.close();
    if (server) await new Promise((resolve) => server.close(resolve));
    await disconnectDatabase();
  }
});

describe('Phase 4 — Tables, QR Codes, Guest Sessions, Waiter Assignment & Sockets', () => {
  let table1Id;
  let table2Id;
  let table3Id;
  let table1QrRaw;
  let table2QrRaw;
  let table3QrRaw;
  let session1Id;
  let session1Token;
  let session2Id;
  let session3Id;

  const baseNum = 900 + Math.floor(Math.random() * 60);

  it('1. Creates dining table with hashed QR token + encrypted copy', async () => {
    const res = await request(app)
      .post('/api/tables')
      .set('Authorization', `Bearer ${tokens.owner}`)
      .send({ number: baseNum, label: 'Test Window', seats: 4 });
    assert.equal(res.status, 201);
    assert.equal(res.body.table.status, 'AVAILABLE');
    table1Id = res.body.table.id;
    createdTableIds.push(table1Id);

    const dbRow = await prisma.diningTable.findUnique({ where: { id: table1Id } });
    assert.equal(dbRow.qrToken.length, 64); // SHA-256 hex hash
    assert.ok(dbRow.qrTokenEncrypted.startsWith('v1:')); // AES-256-GCM
  });

  it('2. Rejects duplicate table number with 409', async () => {
    const dup = await request(app)
      .post('/api/tables')
      .set('Authorization', `Bearer ${tokens.receptionist}`)
      .send({ number: baseNum, seats: 2 });
    assert.equal(dup.status, 409);
    assert.equal(dup.body.error.code, 'DUPLICATE_TABLE_NUMBER');
  });

  it('3. Edits table label and capacity', async () => {
    const res = await request(app)
      .patch(`/api/tables/${table1Id}`)
      .set('Authorization', `Bearer ${tokens.receptionist}`)
      .send({ label: 'Test Courtyard', seats: 6 });
    assert.equal(res.status, 200);
    assert.equal(res.body.table.label, 'Test Courtyard');
    assert.equal(res.body.table.seats, 6);
  });

  it('4. Deactivates and reactivates an unoccupied table without deleting it', async () => {
    const off = await request(app)
      .patch(`/api/tables/${table1Id}/status`)
      .set('Authorization', `Bearer ${tokens.owner}`)
      .send({ active: false });
    assert.equal(off.status, 200);
    assert.equal(off.body.table.status, 'INACTIVE');

    const on = await request(app)
      .patch(`/api/tables/${table1Id}/status`)
      .set('Authorization', `Bearer ${tokens.owner}`)
      .send({ active: true });
    assert.equal(on.status, 200);
    assert.equal(on.body.table.status, 'AVAILABLE');
  });

  it('6. Generates QR preview, printable SVG card, and ZIP download-all bundle', async () => {
    const qrRes = await request(app)
      .get(`/api/tables/${table1Id}/qr`)
      .set('Authorization', `Bearer ${tokens.receptionist}`);
    assert.equal(qrRes.status, 200);
    assert.match(qrRes.body.qr.qrDataUrl, /^data:image\/png;base64,/);
    table1QrRaw = extractRawQrFromUrl(qrRes.body.qr.qrUrl);

    const svgRes = await request(app)
      .get(`/api/tables/${table1Id}/qr/download`)
      .set('Authorization', `Bearer ${tokens.owner}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => cb(null, Buffer.concat(chunks).toString('utf8')));
      });
    assert.equal(svgRes.status, 200);
    assert.match(svgRes.headers['content-type'], /image\/svg\+xml/);
    assert.match(svgRes.body, /Spice Courtyard/);
    assert.match(svgRes.body, new RegExp(`Table ${baseNum}`));

    const zipRes = await request(app)
      .get('/api/tables/qr/download-all')
      .set('Authorization', `Bearer ${tokens.owner}`);
    assert.equal(zipRes.status, 200);
    assert.match(zipRes.headers['content-type'], /application\/zip/);
  });

  it('7 & 8. Validates real QR token and rejects invalid/malformed QR tokens', async () => {
    const valid = await request(app).get(`/api/sessions/qr/${table1QrRaw}`);
    assert.equal(valid.status, 200);
    assert.equal(valid.body.valid, true);
    assert.equal(valid.body.tableNumber, baseNum);
    assert.equal(valid.body.status, 'AVAILABLE');

    const invalid = await request(app).get('/api/sessions/qr/this-qr-token-does-not-exist-0000');
    assert.equal(invalid.status, 404);
    assert.equal(invalid.body.error.code, 'INVALID_QR');
  });

  it('15 & 20. No eligible present waiter triggers pending assignment & receptionist-only Socket.IO alert', async () => {
    // Neither testWaiterA nor testWaiterB is PRESENT yet
    const recSocket = await connectSocket({ token: tokens.receptionist });
    const waiterSocket = await connectSocket({ token: tokens.waiterA });

    let recReceivedPending = null;
    let waiterReceivedPending = false;
    recSocket.on('waiter:assignment_pending', (evt) => {
      recReceivedPending = evt;
    });
    waiterSocket.on('waiter:assignment_pending', () => {
      waiterReceivedPending = true;
    });

    // Unauthenticated & forged sockets must be rejected
    await assert.rejects(() => connectSocket({}));
    await assert.rejects(() => connectSocket({ token: 'forged.invalid.jwt' }));

    const openRes = await request(app)
      .post('/api/sessions/open')
      .send({ qrToken: table1QrRaw, guestName: 'Aarav Test', guestPhone: '9876500001' });
    assert.equal(openRes.status, 201);
    assert.equal(openRes.body.session.pendingWaiterAssignment, true);
    assert.equal(openRes.body.session.waiterName, null);
    session1Token = openRes.body.sessionToken;
    assert.ok(session1Token);

    const row = await prisma.tableSession.findFirst({ where: { tableId: table1Id, status: { not: 'CLOSED' } } });
    session1Id = row.id;
    createdSessionIds.push(session1Id);

    // Give socket delivery a moment
    await new Promise((r) => setTimeout(r, 150));
    assert.ok(recReceivedPending);
    assert.equal(recReceivedPending.tableNumber, baseNum);
    assert.equal(waiterReceivedPending, false); // Waiter MUST NOT receive receptionist-only alert

    recSocket.disconnect();
    waiterSocket.disconnect();
  });

  it('5. Rejects deactivating an OCCUPIED table with 409 TABLE_OCCUPIED', async () => {
    const res = await request(app)
      .patch(`/api/tables/${table1Id}/status`)
      .set('Authorization', `Bearer ${tokens.owner}`)
      .send({ active: false });
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'TABLE_OCCUPIED');
  });

  it('11. Duplicate open session is prevented and existing guest phone is never leaked', async () => {
    const dup = await request(app)
      .post('/api/sessions/open')
      .send({ qrToken: table1QrRaw, guestName: 'Other Guest', guestPhone: '9876500099' });
    assert.equal(dup.status, 200);
    assert.equal(dup.body.alreadyOccupied, true);
    assert.equal(dup.body.sessionToken, null);
    assert.equal(dup.body.session.guestPhone, undefined);

    const count = await prisma.tableSession.count({ where: { tableId: table1Id, status: { not: 'CLOSED' } } });
    assert.equal(count, 1);
  });

  it('16. Manual waiter assignment rejects absent waiter and accepts present waiter', async () => {
    // waiterA is still absent -> must reject!
    const absentAssign = await request(app)
      .post(`/api/sessions/${session1Id}/assign-waiter`)
      .set('Authorization', `Bearer ${tokens.receptionist}`)
      .send({ waiterId: testUsers.waiterA.id });
    assert.equal(absentAssign.status, 400);
    assert.equal(absentAssign.body.error.code, 'WAITER_NOT_ELIGIBLE');

    // Mark waiterA PRESENT -> manual assignment succeeds
    await setWaiterAttendance(testUsers.waiterA.id, 'PRESENT');
    const okAssign = await request(app)
      .post(`/api/sessions/${session1Id}/assign-waiter`)
      .set('Authorization', `Bearer ${tokens.receptionist}`)
      .send({ waiterId: testUsers.waiterA.id });
    assert.equal(okAssign.status, 200);
    assert.equal(okAssign.body.assignment.waiterId, testUsers.waiterA.id);
  });

  it('12 & 13. Concurrent check-in creates exactly 1 session and assigns the single eligible waiter', async () => {
    const t2 = await request(app)
      .post('/api/tables')
      .set('Authorization', `Bearer ${tokens.owner}`)
      .send({ number: baseNum + 1, seats: 4 });
    table2Id = t2.body.table.id;
    createdTableIds.push(table2Id);
    const qr2 = await request(app).get(`/api/tables/${table2Id}/qr`).set('Authorization', `Bearer ${tokens.owner}`);
    table2QrRaw = extractRawQrFromUrl(qr2.body.qr.qrUrl);

    const [a, b] = await Promise.all([
      request(app).post('/api/sessions/open').send({ qrToken: table2QrRaw, guestName: 'Race A', guestPhone: '9876511111' }),
      request(app).post('/api/sessions/open').send({ qrToken: table2QrRaw, guestName: 'Race B', guestPhone: '9876522222' }),
    ]);

    const createdResponses = [a, b].filter((r) => r.status === 201);
    const reusedResponses = [a, b].filter((r) => r.status === 200 && r.body.alreadyOccupied === true);
    assert.equal(createdResponses.length, 1);
    assert.equal(reusedResponses.length, 1);

    const openRow = await prisma.tableSession.findFirst({ where: { tableId: table2Id, status: { not: 'CLOSED' } } });
    session2Id = openRow.id;
    createdSessionIds.push(session2Id);
    assert.equal(openRow.waiterId, testUsers.waiterA.id); // Only eligible waiter
  });

  it('14. Multiple eligible waiters: assigns waiter with fewest open tables (waiterB=0 vs waiterA=2)', async () => {
    await setWaiterAttendance(testUsers.waiterB.id, 'PRESENT');

    const t3 = await request(app)
      .post('/api/tables')
      .set('Authorization', `Bearer ${tokens.owner}`)
      .send({ number: baseNum + 2, seats: 2 });
    table3Id = t3.body.table.id;
    createdTableIds.push(table3Id);
    const qr3 = await request(app).get(`/api/tables/${table3Id}/qr`).set('Authorization', `Bearer ${tokens.owner}`);
    table3QrRaw = extractRawQrFromUrl(qr3.body.qr.qrUrl);

    const res = await request(app)
      .post('/api/sessions/open')
      .send({ qrToken: table3QrRaw, guestName: 'Balanced Guest', guestPhone: '9876533333' });
    assert.equal(res.status, 201);
    assert.equal(res.body.session.waiterName, testUsers.waiterB.name);

    const row = await prisma.tableSession.findFirst({ where: { tableId: table3Id, status: { not: 'CLOSED' } } });
    session3Id = row.id;
    createdSessionIds.push(session3Id);
  });

  it('17. Unauthorized role access blocked (CHEF/WAITER cannot manage tables; waiterB cannot close waiterA session)', async () => {
    assert.equal(
      (await request(app).post('/api/tables').set('Authorization', `Bearer ${tokens.chef}`).send({ number: 888, seats: 2 })).status,
      403
    );
    assert.equal(
      (await request(app).post('/api/tables').set('Authorization', `Bearer ${tokens.waiterA}`).send({ number: 888, seats: 2 })).status,
      403
    );
    assert.equal(
      (await request(app).get(`/api/tables/${table1Id}/qr`).set('Authorization', `Bearer ${tokens.waiterA}`)).status,
      403
    );
    // Horizontal ownership check: waiterB cannot close waiterA's session!
    assert.equal(
      (await request(app).post(`/api/sessions/${session1Id}/close`).set('Authorization', `Bearer ${tokens.waiterB}`).send({})).status,
      403
    );
  });

  it('9, 10 & 18. Valid guest session works, closing invalidates session token, and regenerating QR revokes old QR', async () => {
    // Guest socket connects using valid active sessionToken
    const guestSock = await connectSocket({ sessionToken: session1Token });
    let closedEvent = false;
    guestSock.on('session:closed', () => {
      closedEvent = true;
    });

    const cur = await request(app)
      .get('/api/sessions/current')
      .set('X-Session-Token', session1Token);
    assert.equal(cur.status, 200);
    assert.equal(cur.body.session.tableNumber, baseNum);

    // Close session as assigned waiterA with rotateQr=true
    const closeRes = await request(app)
      .post(`/api/sessions/${session1Id}/close`)
      .set('Authorization', `Bearer ${tokens.waiterA}`)
      .send({ rotateQr: true });
    assert.equal(closeRes.status, 200);
    assert.equal(closeRes.body.session.status, 'CLOSED');

    await new Promise((r) => setTimeout(r, 100));
    assert.equal(closedEvent, true);
    guestSock.disconnect();

    // Closed session token must be rejected!
    const afterClose = await request(app)
      .get('/api/sessions/current')
      .set('X-Session-Token', session1Token);
    assert.equal(afterClose.status, 401);
    assert.equal(afterClose.body.error.code, 'SESSION_CLOSED');

    // Rotated/revoked QR token must be rejected!
    const oldQrAfterRotate = await request(app).get(`/api/sessions/qr/${table1QrRaw}`);
    assert.equal(oldQrAfterRotate.status, 404);
    assert.equal(oldQrAfterRotate.body.error.code, 'INVALID_QR');

    // Guest socket with closed session token must be rejected!
    await assert.rejects(() => connectSocket({ sessionToken: session1Token }));

    // Close sessions 2 & 3 cleanly as OWNER
    await request(app).post(`/api/sessions/${session2Id}/close`).set('Authorization', `Bearer ${tokens.owner}`).send({});
    await request(app).post(`/api/sessions/${session3Id}/close`).set('Authorization', `Bearer ${tokens.owner}`).send({});
  });

  it('19. Historical records (orders, bills, payments, sessions) remain fully intact', async () => {
    assert.equal(await prisma.order.count(), initialHistorical.orders);
    assert.equal(await prisma.bill.count(), initialHistorical.bills);
    assert.equal(await prisma.payment.count(), initialHistorical.payments);
    assert.ok((await prisma.tableSession.count()) >= initialHistorical.sessions);
  });
});

