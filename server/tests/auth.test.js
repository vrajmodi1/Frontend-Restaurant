import './helpers/testBootstrap.js';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import argon2 from 'argon2';
import jwt from 'jsonwebtoken';
import * as OTPAuth from 'otpauth';
import request from 'supertest';

// Configure safe test environment overrides BEFORE importing app/env
process.env.NODE_ENV = 'test';
process.env.COOKIE_SECURE = 'false';
process.env.LOGIN_RATE_LIMIT_MAX = '200';
process.env.MAX_FAILED_LOGIN_ATTEMPTS = '5';
process.env.LOCKOUT_DURATION_MINUTES = '15';
process.env.IDLE_TIMEOUT_MINUTES = '30';

const { default: app } = await import('../src/app.js');
const { default: prisma, disconnectDatabase } = await import('../src/config/db.js');
const { env } = await import('../src/config/env.js');

const RUN_ID = Date.now().toString(36);
const TEST_PASS = 'TestAuth@Spice2026!';

const testUsers = {};
const createdUserIds = [];

function extractCookie(res, name) {
  const cookies = res.headers['set-cookie'] || [];
  for (const c of cookies) {
    if (c.startsWith(`${name}=`)) {
      return c.split(';')[0].slice(name.length + 1);
    }
  }
  return null;
}

function makeCookieHeader(pairs) {
  return Object.entries(pairs)
    .filter(([, v]) => Boolean(v))
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

function currentTotp(base32Secret) {
  const totp = new OTPAuth.TOTP({
    issuer: env.twoFactorIssuer,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(base32Secret),
  });
  return totp.generate();
}

async function createTestUser(key, { role, active = true }) {
  const suffix = `${RUN_ID}-${key}`;
  const phone = `8${String(Math.floor(100000000 + Math.random() * 899999999))}`;
  const passwordHash = await argon2.hash(TEST_PASS, {
    type: argon2.argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 1,
  });
  const user = await prisma.user.create({
    data: {
      name: `Test ${key}`,
      email: `test-${suffix}@spicecourtyard.test`,
      phone,
      passwordHash,
      role,
      active,
      twoFactorEnabled: false,
    },
  });
  createdUserIds.push(user.id);
  testUsers[key] = user;
  return user;
}

async function loginAs(user, password = TEST_PASS) {
  const res = await request(app)
    .post('/api/auth/login')
    .send({ identifier: user.email, password });
  return {
    res,
    accessToken: res.body?.accessToken,
    refreshCookie: extractCookie(res, 'refresh_token'),
    csrfCookie: extractCookie(res, 'csrf_token'),
  };
}

before(async () => {
  await createTestUser('owner', { role: 'OWNER' });
  await createTestUser('receptionist', { role: 'RECEPTIONIST' });
  await createTestUser('chef', { role: 'CHEF' });
  await createTestUser('waiterA', { role: 'WAITER' });
  await createTestUser('waiterB', { role: 'WAITER' });
  await createTestUser('inactive', { role: 'WAITER', active: false });
  await createTestUser('lockout', { role: 'WAITER' });
});

after(async () => {
  // Clean up ONLY synthetic test users, their refresh tokens, and their audit logs
  if (createdUserIds.length > 0) {
    await prisma.auditLog.deleteMany({ where: { userId: { in: createdUserIds } } });
    await prisma.auditLog.deleteMany({
      where: {
        action: 'LOGIN_FAILED',
        entity: 'users',
        userId: null,
        createdAt: { gte: new Date(Date.now() - 5 * 60 * 1000) },
      },
    });
    await prisma.refreshToken.deleteMany({ where: { userId: { in: createdUserIds } } });
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  }
  await disconnectDatabase();
});

describe('Phase 2 — Staff Authentication, JWT, RBAC, 2FA & CSRF', () => {
  it('1. Valid staff login succeeds via email and via phone number (HTTP-only refresh cookie)', async () => {
    const emailLogin = await loginAs(testUsers.chef);
    assert.equal(emailLogin.res.status, 200);
    assert.equal(emailLogin.res.body.success, true);
    assert.ok(emailLogin.accessToken);
    assert.ok(emailLogin.refreshCookie);
    assert.ok(emailLogin.csrfCookie);
    assert.equal(emailLogin.res.body.user.passwordHash, undefined);

    const setCookies = emailLogin.res.headers['set-cookie'] || [];
    const refreshHeader = setCookies.find((c) => c.startsWith('refresh_token='));
    assert.match(refreshHeader, /HttpOnly/i);
    assert.match(refreshHeader, /SameSite=Strict/i);
    assert.match(refreshHeader, /Path=\/api\/auth/i);

    const phoneRes = await request(app)
      .post('/api/auth/login')
      .send({ identifier: testUsers.chef.phone, password: TEST_PASS });
    assert.equal(phoneRes.status, 200);
    assert.equal(phoneRes.body.user.role, 'CHEF');
  });

  it('2. Invalid password and unknown identifier return identical generic message', async () => {
    const wrongPass = await request(app)
      .post('/api/auth/login')
      .send({ identifier: testUsers.chef.email, password: 'WrongPassword1!' });
    const unknownUser = await request(app)
      .post('/api/auth/login')
      .send({ identifier: `nobody-${RUN_ID}@spicecourtyard.test`, password: 'WrongPassword1!' });

    assert.equal(wrongPass.status, 401);
    assert.equal(unknownUser.status, 401);
    assert.equal(wrongPass.body.error.message, unknownUser.body.error.message);
  });

  it('3. Inactive account is rejected on login', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ identifier: testUsers.inactive.email, password: TEST_PASS });
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'ACCOUNT_INACTIVE');
  });

  it('4. Account locks after repeated failed login attempts and rejects valid password while locked', async () => {
    let lastStatus = 0;
    for (let i = 0; i < 5; i++) {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ identifier: testUsers.lockout.email, password: 'BadPassword1!' });
      lastStatus = res.status;
    }
    assert.equal(lastStatus, 423);

    const lockedCheck = await request(app)
      .post('/api/auth/login')
      .send({ identifier: testUsers.lockout.email, password: TEST_PASS });
    assert.equal(lockedCheck.status, 423);
    assert.equal(lockedCheck.body.error.code, 'ACCOUNT_LOCKED');
  });

  it('5. Valid access token grants access to /api/auth/me', async () => {
    const { accessToken } = await loginAs(testUsers.waiterA);
    const res = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${accessToken}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.user.id, testUsers.waiterA.id);
    assert.equal(res.body.user.role, 'WAITER');
  });

  it('6. Expired access token is rejected with TOKEN_EXPIRED', async () => {
    const expiredToken = jwt.sign(
      {
        sub: String(testUsers.waiterA.id),
        role: 'WAITER',
        fid: crypto.randomUUID(),
        purpose: 'access',
      },
      env.jwtAccessSecret,
      {
        algorithm: 'HS256',
        issuer: env.jwtIssuer,
        audience: env.jwtAudience,
        expiresIn: '-5s',
      }
    );
    const res = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${expiredToken}`);
    assert.equal(res.status, 401);
    assert.equal(res.body.error.code, 'TOKEN_EXPIRED');
  });

  it('7. Valid refresh token returns a new access token', async () => {
    const session = await loginAs(testUsers.waiterA);
    const res = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', makeCookieHeader({ refresh_token: session.refreshCookie, csrf_token: session.csrfCookie }))
      .set('X-CSRF-Token', session.csrfCookie);
    assert.equal(res.status, 200);
    assert.ok(res.body.accessToken);
    assert.equal(res.body.user.id, testUsers.waiterA.id);
  });

  it('8. Refresh-token rotation issues a distinct token and marks old token revoked', async () => {
    const session = await loginAs(testUsers.waiterA);
    const refreshRes = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', makeCookieHeader({ refresh_token: session.refreshCookie, csrf_token: session.csrfCookie }))
      .set('X-CSRF-Token', session.csrfCookie);

    assert.equal(refreshRes.status, 200);
    const newRefreshCookie = extractCookie(refreshRes, 'refresh_token');
    assert.ok(newRefreshCookie);
    assert.notEqual(newRefreshCookie, session.refreshCookie);

    const oldHash = crypto.createHash('sha256').update(session.refreshCookie).digest('hex');
    const oldRow = await prisma.refreshToken.findUnique({ where: { tokenHash: oldHash } });
    assert.ok(oldRow.revokedAt);
    assert.ok(oldRow.replacedByHash);
  });

  it('9. Refresh-token reuse is rejected and revokes the entire token family', async () => {
    const session = await loginAs(testUsers.waiterA);
    const r1 = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', makeCookieHeader({ refresh_token: session.refreshCookie, csrf_token: session.csrfCookie }))
      .set('X-CSRF-Token', session.csrfCookie);
    assert.equal(r1.status, 200);
    const rotatedCookie = extractCookie(r1, 'refresh_token');
    const rotatedCsrf = extractCookie(r1, 'csrf_token');

    // Attacker replays old revoked token from a different client (bypasses same-client 10s grace window)
    const reuse = await request(app)
      .post('/api/auth/refresh')
      .set('User-Agent', 'AttackerClient/1.0')
      .set('Cookie', makeCookieHeader({ refresh_token: session.refreshCookie, csrf_token: rotatedCsrf }))
      .set('X-CSRF-Token', rotatedCsrf);
    assert.equal(reuse.status, 401);
    assert.equal(reuse.body.error.code, 'TOKEN_REUSE_DETECTED');

    // Even the newer rotated token in that family must now be revoked!
    const afterReuse = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', makeCookieHeader({ refresh_token: rotatedCookie, csrf_token: rotatedCsrf }))
      .set('X-CSRF-Token', rotatedCsrf);
    assert.equal(afterReuse.status, 401);
  });

  it('10. Logout revokes refresh token and immediately invalidates the access token', async () => {
    const session = await loginAs(testUsers.waiterA);
    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Cookie', makeCookieHeader({ refresh_token: session.refreshCookie, csrf_token: session.csrfCookie }))
      .set('X-CSRF-Token', session.csrfCookie);
    assert.equal(logoutRes.status, 200);

    const meAfter = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${session.accessToken}`);
    assert.equal(meAfter.status, 401);
    assert.equal(meAfter.body.error.code, 'SESSION_REVOKED');

    const refreshAfter = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', makeCookieHeader({ refresh_token: session.refreshCookie, csrf_token: session.csrfCookie }))
      .set('X-CSRF-Token', session.csrfCookie);
    assert.equal(refreshAfter.status, 401);
  });

  it('11. OWNER is authorized across all RBAC scopes', async () => {
    const { accessToken } = await loginAs(testUsers.owner);
    for (const path of ['/rbac/owner', '/rbac/operations', '/rbac/kitchen', '/rbac/waiter']) {
      const res = await request(app)
        .get(`/api/auth${path}`)
        .set('Authorization', `Bearer ${accessToken}`);
      assert.equal(res.status, 200, `Expected OWNER to access ${path}`);
    }
  });

  it('12. RECEPTIONIST gets operations access only (blocked from owner, kitchen, waiter)', async () => {
    const { accessToken } = await loginAs(testUsers.receptionist);
    assert.equal((await request(app).get('/api/auth/rbac/operations').set('Authorization', `Bearer ${accessToken}`)).status, 200);
    assert.equal((await request(app).get('/api/auth/rbac/owner').set('Authorization', `Bearer ${accessToken}`)).status, 403);
    assert.equal((await request(app).get('/api/auth/rbac/kitchen').set('Authorization', `Bearer ${accessToken}`)).status, 403);
    assert.equal((await request(app).get('/api/auth/rbac/waiter').set('Authorization', `Bearer ${accessToken}`)).status, 403);
  });

  it('13. CHEF gets kitchen access only (blocked from owner, operations, waiter, 2FA setup)', async () => {
    const { accessToken } = await loginAs(testUsers.chef);
    assert.equal((await request(app).get('/api/auth/rbac/kitchen').set('Authorization', `Bearer ${accessToken}`)).status, 200);
    assert.equal((await request(app).get('/api/auth/rbac/owner').set('Authorization', `Bearer ${accessToken}`)).status, 403);
    assert.equal((await request(app).get('/api/auth/rbac/operations').set('Authorization', `Bearer ${accessToken}`)).status, 403);
    assert.equal((await request(app).get('/api/auth/rbac/waiter').set('Authorization', `Bearer ${accessToken}`)).status, 403);
    assert.equal((await request(app).post('/api/auth/2fa/setup').set('Authorization', `Bearer ${accessToken}`)).status, 403);
  });

  it('14. WAITER gets own scope only (blocked from other waiter ID, owner, operations, kitchen, 2FA)', async () => {
    const { accessToken } = await loginAs(testUsers.waiterA);
    assert.equal((await request(app).get('/api/auth/rbac/waiter').set('Authorization', `Bearer ${accessToken}`)).status, 200);
    assert.equal((await request(app).get(`/api/auth/rbac/waiter/${testUsers.waiterA.id}`).set('Authorization', `Bearer ${accessToken}`)).status, 200);
    assert.equal((await request(app).get(`/api/auth/rbac/waiter/${testUsers.waiterB.id}`).set('Authorization', `Bearer ${accessToken}`)).status, 403);
    assert.equal((await request(app).get('/api/auth/rbac/owner').set('Authorization', `Bearer ${accessToken}`)).status, 403);
    assert.equal((await request(app).get('/api/auth/rbac/operations').set('Authorization', `Bearer ${accessToken}`)).status, 403);
    assert.equal((await request(app).get('/api/auth/rbac/kitchen').set('Authorization', `Bearer ${accessToken}`)).status, 403);
    assert.equal((await request(app).post('/api/auth/2fa/setup').set('Authorization', `Bearer ${accessToken}`)).status, 403);
  });

  it('15. Unauthorized direct API requests (no token, tampered token, client-forged role) are blocked', async () => {
    assert.equal((await request(app).get('/api/auth/me')).status, 401);
    assert.equal((await request(app).get('/api/auth/rbac/owner').set('Authorization', 'Bearer invalid.jwt.token')).status, 401);

    // Tampered token signed with wrong secret claiming OWNER role
    const forged = jwt.sign(
      { sub: String(testUsers.waiterA.id), role: 'OWNER', purpose: 'access' },
      'wrong-secret-key-at-least-32-chars-long',
      { algorithm: 'HS256', issuer: env.jwtIssuer, audience: env.jwtAudience, expiresIn: '15m' }
    );
    assert.equal((await request(app).get('/api/auth/rbac/owner').set('Authorization', `Bearer ${forged}`)).status, 401);
  });

  it('16 & 17. OWNER 2FA setup encrypts secret at rest, rejects invalid code, enables, enforces at login, supports single-use recovery', async () => {
    const { accessToken } = await loginAs(testUsers.owner);
    assert.equal(testUsers.owner.twoFactorEnabled, false);

    // Setup 2FA
    const setupRes = await request(app)
      .post('/api/auth/2fa/setup')
      .set('Authorization', `Bearer ${accessToken}`);
    assert.equal(setupRes.status, 200);
    assert.match(setupRes.body.qrDataUrl, /^data:image\/png;base64,/);
    const manualKey = setupRes.body.manualEntryKey;
    assert.ok(manualKey);

    // Verify secret stored encrypted in PostgreSQL (AES-256-GCM v1:...), NOT plaintext base32!
    const storedAfterSetup = await prisma.user.findUnique({ where: { id: testUsers.owner.id } });
    assert.ok(storedAfterSetup.twoFactorSecret.startsWith('v1:'));
    assert.notEqual(storedAfterSetup.twoFactorSecret, manualKey);
    assert.equal(storedAfterSetup.twoFactorEnabled, false);

    // 17. Invalid code during enable must be rejected
    const badEnable = await request(app)
      .post('/api/auth/2fa/enable')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ code: '000000' });
    assert.equal(badEnable.status, 400);

    // Enable with real TOTP code
    const enableRes = await request(app)
      .post('/api/auth/2fa/enable')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ code: currentTotp(manualKey) });
    assert.equal(enableRes.status, 200);
    assert.equal(enableRes.body.twoFactorEnabled, true);
    assert.equal(enableRes.body.recoveryCodes.length, 8);
    const firstRecovery = enableRes.body.recoveryCodes[0];

    // Login must now require 2FA challenge (no access token returned!)
    const login2FA = await request(app)
      .post('/api/auth/login')
      .send({ identifier: testUsers.owner.email, password: TEST_PASS });
    assert.equal(login2FA.status, 200);
    assert.equal(login2FA.body.requires2FA, true);
    assert.equal(login2FA.body.accessToken, undefined);
    const challengeToken = login2FA.body.challengeToken;

    // Challenge token must NOT be accepted on protected APIs!
    const abuse = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${challengeToken}`);
    assert.equal(abuse.status, 401);

    // 17. Invalid 2FA login code must be rejected
    const badVerify = await request(app)
      .post('/api/auth/2fa/verify-login')
      .send({ challengeToken, code: '111111' });
    assert.equal(badVerify.status, 401);
    assert.equal(badVerify.body.error.code, 'INVALID_2FA_CODE');

    // Valid TOTP login succeeds
    const goodVerify = await request(app)
      .post('/api/auth/2fa/verify-login')
      .send({ challengeToken, code: currentTotp(manualKey) });
    assert.equal(goodVerify.status, 200);
    assert.ok(goodVerify.body.accessToken);

    // Recovery code works once, then fails on replay
    const recChallenge = await request(app)
      .post('/api/auth/login')
      .send({ identifier: testUsers.owner.email, password: TEST_PASS });
    const recUse1 = await request(app)
      .post('/api/auth/2fa/verify-login')
      .send({ challengeToken: recChallenge.body.challengeToken, recoveryCode: firstRecovery });
    assert.equal(recUse1.status, 200);
    assert.equal(recUse1.body.usedRecovery, true);

    const recReplay = await request(app)
      .post('/api/auth/2fa/verify-login')
      .send({ challengeToken: recChallenge.body.challengeToken, recoveryCode: firstRecovery });
    assert.equal(recReplay.status, 401);
  });

  it('18. CSRF protection blocks missing token, mismatched token, and foreign Origin', async () => {
    const session = await loginAs(testUsers.waiterA);

    const missingHeader = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', makeCookieHeader({ refresh_token: session.refreshCookie, csrf_token: session.csrfCookie }));
    assert.equal(missingHeader.status, 403);
    assert.equal(missingHeader.body.error.code, 'CSRF_INVALID');

    const mismatchHeader = await request(app)
      .post('/api/auth/logout')
      .set('Cookie', makeCookieHeader({ refresh_token: session.refreshCookie, csrf_token: session.csrfCookie }))
      .set('X-CSRF-Token', 'forged-wrong-csrf-token');
    assert.equal(mismatchHeader.status, 403);
    assert.equal(mismatchHeader.body.error.code, 'CSRF_INVALID');

    const foreignOrigin = await request(app)
      .post('/api/auth/refresh')
      .set('Origin', 'https://evil.example.com')
      .set('Cookie', makeCookieHeader({ refresh_token: session.refreshCookie, csrf_token: session.csrfCookie }))
      .set('X-CSRF-Token', session.csrfCookie);
    assert.equal(foreignOrigin.status, 403);
    assert.equal(foreignOrigin.body.error.code, 'CSRF_ORIGIN_MISMATCH');
  });
});

