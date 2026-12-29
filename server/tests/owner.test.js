import './helpers/testBootstrap.js';
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import argon2 from 'argon2';
import request from 'supertest';

process.env.NODE_ENV = 'test';
process.env.COOKIE_SECURE = 'false';
process.env.LOGIN_RATE_LIMIT_MAX = '200';

const { default: app } = await import('../src/app.js');
const { default: prisma, disconnectDatabase } = await import('../src/config/db.js');
const { computeDelta, resolvePeriodRanges } = await import('../src/services/owner.service.js');
const { REPORT_TYPES } = await import('../src/utils/ownerValidation.js');

const RUN_ID = Date.now().toString(36);
const TEST_PASS = 'OwnerTest@Spice2026!';

const testUsers = {};
const tokens = {};
const createdUserIds = [];
const createdAuditIds = [];
let originalSettings = null;
let historicalBillSnapshot = null;

async function createAndLogin(key, role) {
  const phone = `1${String(Math.floor(100000000 + Math.random() * 899999999))}`;
  const passwordHash = await argon2.hash(TEST_PASS, {
    type: argon2.argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 1,
  });
  const user = await prisma.user.create({
    data: {
      name: `OwnerTest ${key}`,
      email: `ownertest-${RUN_ID}-${key}@spicecourtyard.test`,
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

function pdfParser(res, cb) {
  const chunks = [];
  res.on('data', (c) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
}

before(async () => {
  originalSettings = await prisma.setting.findFirst({ orderBy: { id: 'asc' } });
  historicalBillSnapshot = await prisma.bill.findFirst({
    where: { status: 'PAID' },
    orderBy: { id: 'asc' },
    select: { id: true, gstRate: true, total: true, cgst: true, sgst: true },
  });

  await createAndLogin('owner', 'OWNER');
  await createAndLogin('receptionist', 'RECEPTIONIST');
  await createAndLogin('chef', 'CHEF');
  await createAndLogin('waiter', 'WAITER');
});

after(async () => {
  try {
    // Restore original settings exactly if modified during test
    if (originalSettings) {
      await prisma.setting.update({
        where: { id: originalSettings.id },
        data: {
          restaurantName: originalSettings.restaurantName,
          address: originalSettings.address,
          gstin: originalSettings.gstin,
          fssaiNumber: originalSettings.fssaiNumber,
          gstRate: originalSettings.gstRate,
          serviceChargeRate: originalSettings.serviceChargeRate,
          policies: originalSettings.policies,
          timings: originalSettings.timings,
          contactPhone: originalSettings.contactPhone,
          contactEmail: originalSettings.contactEmail,
        },
      });
    }
    if (createdAuditIds.length > 0) {
      await prisma.auditLog.deleteMany({ where: { id: { in: createdAuditIds } } });
    }
    if (createdUserIds.length > 0) {
      await prisma.auditLog.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.refreshToken.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
  } finally {
    await disconnectDatabase();
  }
});

describe('Phase 9 — Owner Dashboard, Analytics, PDF Reports, Settings & Audit Logs', () => {
  it('1. Enforces strict OWNER-only authorization on every /api/owner endpoint', async () => {
    const endpoints = [
      '/api/owner/dashboard',
      '/api/owner/analytics',
      '/api/owner/reports/revenue',
      '/api/owner/settings',
      '/api/owner/audit-logs',
    ];
    for (const ep of endpoints) {
      assert.equal((await request(app).get(ep)).status, 401, `Unauth must get 401 on ${ep}`);
      assert.equal((await request(app).get(ep).set('Authorization', `Bearer ${tokens.receptionist}`)).status, 403, `RECEPTIONIST must get 403 on ${ep}`);
      assert.equal((await request(app).get(ep).set('Authorization', `Bearer ${tokens.chef}`)).status, 403, `CHEF must get 403 on ${ep}`);
      assert.equal((await request(app).get(ep).set('Authorization', `Bearer ${tokens.waiter}`)).status, 403, `WAITER must get 403 on ${ep}`);
    }
    // PATCH settings blocked for non-owners
    assert.equal(
      (await request(app).patch('/api/owner/settings').set('Authorization', `Bearer ${tokens.receptionist}`).send({ gstRate: '18.00' })).status,
      403
    );
  });

  it('2. Computes PAID-only revenue accurately across 1m/3m/6m/12m with safe zero-baseline deltas', async () => {
    const zeroDelta = computeDelta('500.00', '0.00', { isMoney: true });
    assert.equal(zeroDelta.percentChange, null);
    assert.equal(zeroDelta.delta, '500.00');
    assert.equal(Number.isNaN(zeroDelta.percentChange), false);

    for (const p of ['1m', '3m', '6m', '12m']) {
      const res = await request(app)
        .get(`/api/owner/analytics?period=${p}`)
        .set('Authorization', `Bearer ${tokens.owner}`);
      assert.equal(res.status, 200);
      assert.equal(res.body.busyHours.length, 24);
      assert.equal(res.body.busiestDays.length, 7);
      assert.ok(Array.isArray(res.body.bestDishes));
      assert.ok(Array.isArray(res.body.worstDishes));
      assert.ok(Array.isArray(res.body.waiterPerformance));
    }

    // Match 12m revenue strictly against direct PostgreSQL sum of PAID bills
    const res12 = await request(app)
      .get('/api/owner/analytics?period=12m')
      .set('Authorization', `Bearer ${tokens.owner}`);
    const range12 = resolvePeriodRanges({ period: '12m' });
    const dbPaid = await prisma.bill.aggregate({
      where: { status: 'PAID', createdAt: { gte: range12.curStart, lte: range12.curEnd } },
      _sum: { total: true },
      _count: { _all: true },
    });
    assert.equal(res12.body.summary.paidBillsCount.current, dbPaid._count._all);
    assert.equal(res12.body.summary.totalRevenue.current, Number(dbPaid._sum.total || 0).toFixed(2));
  });

  it('3. Generates all 6 real-data PDF reports and handles invalid types/ranges safely', async () => {
    for (const type of REPORT_TYPES) {
      const pdfRes = await request(app)
        .get(`/api/owner/reports/${type}?period=3m`)
        .set('Authorization', `Bearer ${tokens.owner}`)
        .buffer(true)
        .parse(pdfParser);
      assert.equal(pdfRes.status, 200, `PDF report ${type} should succeed`);
      assert.match(pdfRes.headers['content-type'], /application\/pdf/);
      assert.equal(pdfRes.body.subarray(0, 5).toString('utf8'), '%PDF-', `${type} must be valid PDF`);
    }

    // Empty custom date range succeeds with valid PDF
    const emptyPdf = await request(app)
      .get('/api/owner/reports/revenue?startDate=2020-01-01&endDate=2020-01-31')
      .set('Authorization', `Bearer ${tokens.owner}`)
      .buffer(true)
      .parse(pdfParser);
    assert.equal(emptyPdf.status, 200);
    assert.equal(emptyPdf.body.subarray(0, 5).toString('utf8'), '%PDF-');

    // Invalid report type & invalid date range rejected
    assert.equal(
      (await request(app).get('/api/owner/reports/invalid-type').set('Authorization', `Bearer ${tokens.owner}`)).status,
      400
    );
    assert.equal(
      (await request(app).get('/api/owner/reports/revenue?startDate=2026-12-20&endDate=2026-12-01').set('Authorization', `Bearer ${tokens.owner}`)).status,
      400
    );
  });

  it('4. Validates restaurant settings, preserves historical bills, and creates audit log entries', async () => {
    // Reject invalid GST (>28%), negative GST, invalid GSTIN, invalid FSSAI, injected fields
    assert.equal((await request(app).patch('/api/owner/settings').set('Authorization', `Bearer ${tokens.owner}`).send({ gstRate: '50' })).status, 400);
    assert.equal((await request(app).patch('/api/owner/settings').set('Authorization', `Bearer ${tokens.owner}`).send({ gstRate: '-5' })).status, 400);
    assert.equal((await request(app).patch('/api/owner/settings').set('Authorization', `Bearer ${tokens.owner}`).send({ gstin: 'BADGSTIN' })).status, 400);
    assert.equal((await request(app).patch('/api/owner/settings').set('Authorization', `Bearer ${tokens.owner}`).send({ fssaiNumber: '12345' })).status, 400);
    assert.equal((await request(app).patch('/api/owner/settings').set('Authorization', `Bearer ${tokens.owner}`).send({ unknownField: 'x' })).status, 400);

    // Valid update (GST 18.00%)
    const upd = await request(app)
      .patch('/api/owner/settings')
      .set('Authorization', `Bearer ${tokens.owner}`)
      .send({ gstRate: '18.00' });
    assert.equal(upd.status, 200);
    assert.equal(upd.body.settings.gstRate, '18.00');

    // Historical paid bill MUST remain unchanged
    if (historicalBillSnapshot) {
      const checkBill = await prisma.bill.findUnique({ where: { id: historicalBillSnapshot.id } });
      assert.equal(String(checkBill.gstRate), String(historicalBillSnapshot.gstRate));
      assert.equal(String(checkBill.total), String(historicalBillSnapshot.total));
      assert.equal(String(checkBill.cgst), String(historicalBillSnapshot.cgst));
      assert.equal(String(checkBill.sgst), String(historicalBillSnapshot.sgst));
    }

    // Verify SETTINGS_UPDATED audit log created
    const audit = await prisma.auditLog.findFirst({
      where: { userId: testUsers.owner.id, action: 'SETTINGS_UPDATED', entity: 'settings' },
      orderBy: { id: 'desc' },
    });
    assert.ok(audit);
    assert.equal(audit.newValue.gstRate, '18.00');
  });

  it('5. Audit logs support filtering, pagination, read-only enforcement & secret redaction', async () => {
    // Insert synthetic audit log containing secret-named keys to verify read-time redaction
    const synthetic = await prisma.auditLog.create({
      data: {
        userId: testUsers.owner.id,
        action: 'OWNER_TEST_REDACTION',
        entity: 'users',
        entityId: String(testUsers.owner.id),
        newValue: {
          note: 'safe',
          passwordHash: '$argon2id$secret',
          refreshToken: 'secret-token',
          twoFactorSecret: 'JBSWY3DPEHPK3PXP',
        },
      },
    });
    createdAuditIds.push(synthetic.id);

    const res = await request(app)
      .get('/api/owner/audit-logs?action=OWNER_TEST_REDACTION&page=1&limit=10')
      .set('Authorization', `Bearer ${tokens.owner}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.pagination.total, 1);
    const entry = res.body.logs[0];
    assert.equal(entry.newValue.note, 'safe');
    assert.equal(entry.newValue.passwordHash, '[REDACTED]');
    assert.equal(entry.newValue.refreshToken, '[REDACTED]');
    assert.equal(entry.newValue.twoFactorSecret, '[REDACTED]');

    // Read-only: no DELETE/PATCH endpoints exist
    assert.equal((await request(app).delete(`/api/owner/audit-logs/${synthetic.id}`).set('Authorization', `Bearer ${tokens.owner}`)).status, 404);
    assert.equal((await request(app).patch(`/api/owner/audit-logs/${synthetic.id}`).set('Authorization', `Bearer ${tokens.owner}`).send({})).status, 404);
  });
});

