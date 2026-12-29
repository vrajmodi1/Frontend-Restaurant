import './helpers/testBootstrap.js';
import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import request from 'supertest';

process.env.NODE_ENV = 'test';
process.env.COOKIE_SECURE = 'false';

const { default: app } = await import('../src/app.js');
const { env, validateProductionEnv } = await import('../src/config/env.js');
const { default: prisma, disconnectDatabase } = await import('../src/config/db.js');
const { getHealth } = await import('../src/controllers/health.controller.js');

after(async () => {
  await disconnectDatabase();
});

describe('Phase 10 — Production Config & API Security Hardening', () => {
  it('1. validateProductionEnv rejects missing, placeholder, weak, duplicate, or invalid secrets', () => {
    const missingErrs = validateProductionEnv({});
    assert.ok(missingErrs.length >= 4);

    const placeholderErrs = validateProductionEnv({
      POSTGRES_DATABASE_URL: 'postgresql://rms_app:YOUR_STRONG_PASSWORD@host:5432/postgres?sslmode=require',
      JWT_ACCESS_SECRET: 'change_me_to_a_64_char_random_hex_access_secret',
      JWT_REFRESH_SECRET: 'change_me_to_a_64_char_random_hex_refresh_secret',
      TWO_FACTOR_ENCRYPTION_KEY: 'change_me_to_a_64_char_random_hex_encryption_key',
    });
    assert.ok(placeholderErrs.length >= 4);

    const sameJwtErrs = validateProductionEnv({
      POSTGRES_DATABASE_URL: 'postgresql://rms_app:realpass@db.example.com:5432/postgres?sslmode=require',
      JWT_ACCESS_SECRET: 'a'.repeat(64),
      JWT_REFRESH_SECRET: 'a'.repeat(64),
      TWO_FACTOR_ENCRYPTION_KEY: '0'.repeat(64),
    });
    assert.ok(sameJwtErrs.some((e) => e.includes('distinct')));

    const noSslErrs = validateProductionEnv({
      POSTGRES_DATABASE_URL: 'postgresql://rms_app:realpass@db.example.com:5432/postgres',
      JWT_ACCESS_SECRET: 'a'.repeat(64),
      JWT_REFRESH_SECRET: 'b'.repeat(64),
      TWO_FACTOR_ENCRYPTION_KEY: 'f'.repeat(64),
      CLIENT_ORIGIN: 'https://spice-courtyard.vercel.app',
    });
    assert.ok(noSslErrs.some((e) => e.includes('TLS')));

    const badPoolErrs = validateProductionEnv({
      POSTGRES_DATABASE_URL: 'postgresql://rms_app:realpass@db.example.com:5432/postgres?sslmode=require',
      DATABASE_CONNECTION_LIMIT: '0',
      JWT_ACCESS_SECRET: 'a'.repeat(64),
      JWT_REFRESH_SECRET: 'b'.repeat(64),
      TWO_FACTOR_ENCRYPTION_KEY: 'f'.repeat(64),
      CLIENT_ORIGIN: 'https://spice-courtyard.vercel.app',
    });
    assert.ok(badPoolErrs.some((e) => e.includes('DATABASE_CONNECTION_LIMIT')));

    const validErrs = validateProductionEnv({
      POSTGRES_DATABASE_URL: 'postgresql://rms_app:realpass@db.example.com:5432/postgres?sslmode=require',
      DATABASE_CONNECTION_LIMIT: '5',
      JWT_ACCESS_SECRET: 'a'.repeat(64),
      JWT_REFRESH_SECRET: 'b'.repeat(64),
      TWO_FACTOR_ENCRYPTION_KEY: 'f'.repeat(64),
      CLIENT_ORIGIN: 'https://spice-courtyard.vercel.app',
    });
    assert.equal(validErrs.length, 0);
  });

  it('2. Helmet security headers are set and X-Powered-By is disabled', async () => {
    const res = await request(app).get('/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.headers['x-powered-by'], undefined);
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
    assert.ok(res.headers['x-frame-options']);
  });

  it('3. Malformed JSON, unknown routes & oversized payloads fail cleanly with no stack leakage', async () => {
    const badJson = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{invalid-json');
    assert.equal(badJson.status, 400);
    assert.equal(badJson.body.error.code, 'INVALID_JSON');
    assert.equal(badJson.body.stack, undefined);

    const missing = await request(app).get('/api/does-not-exist-phase10');
    assert.equal(missing.status, 404);
    assert.equal(missing.body.error.code, 'NOT_FOUND');
    assert.equal(missing.body.stack, undefined);

    const huge = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'x'.repeat(1_200_000), password: 'abc' });
    assert.ok(huge.status === 413 || huge.status === 400);
  });

  it('4. SQL-injection-style query strings never crash or leak SQL errors', async () => {
    const sqli = await request(app).get(
      `/api/menu/public/items?search=${encodeURIComponent("' OR '1'='1' --")}&categoryId=1%20OR%201=1`
    );
    assert.ok(sqli.status === 400 || sqli.status === 200);
    assert.doesNotMatch(JSON.stringify(sqli.body), /SQL syntax|prisma|postgres|22P02|42601|42P01/i);

    const badQr = await request(app).get(
      `/api/sessions/qr/${encodeURIComponent("1' OR '1'='1")}`
    );
    assert.ok(badQr.status === 400 || badQr.status === 404);
    assert.doesNotMatch(JSON.stringify(badQr.body), /SQL syntax|prisma|postgres|22P02|42601|42P01/i);
  });

  it('5. All protected staff route prefixes reject unauthenticated direct requests with 401', async () => {
    const protectedEndpoints = [
      ['get', '/api/auth/me'],
      ['get', '/api/tables'],
      ['get', '/api/orders/pending'],
      ['get', '/api/orders/kitchen'],
      ['get', '/api/orders/waiter'],
      ['get', '/api/bills'],
      ['get', '/api/feedback'],
      ['get', '/api/attendance/today'],
      ['get', '/api/receptionist/dashboard'],
      ['get', '/api/owner/dashboard'],
      ['get', '/api/owner/settings'],
      ['get', '/api/owner/audit-logs'],
      ['get', '/api/owner/reports/revenue'],
    ];

    for (const [method, path] of protectedEndpoints) {
      const res = await request(app)[method](path);
      assert.equal(res.status, 401, `${method.toUpperCase()} ${path} must return 401`);
    }
  });

  it('6. CORS denies disallowed foreign origins and does not return wildcard Access-Control-Allow-Origin', async () => {
    const res = await request(app)
      .get('/api/health')
      .set('Origin', 'https://evil.example.com');
    assert.equal(res.headers['access-control-allow-origin'], undefined);
  });

  it('7. Production env validation enforces HTTPS non-local CLIENT_ORIGIN and rejects COOKIE_SECURE=false', () => {
    const baseValid = {
      POSTGRES_DATABASE_URL: 'postgresql://rms_app:realpass@db.example.com:5432/postgres?sslmode=require',
      JWT_ACCESS_SECRET: 'a'.repeat(64),
      JWT_REFRESH_SECRET: 'b'.repeat(64),
      TWO_FACTOR_ENCRYPTION_KEY: 'f'.repeat(64),
      CLIENT_ORIGIN: 'https://spice-courtyard.vercel.app',
    };

    // Missing CLIENT_ORIGIN
    const missingOrigin = { ...baseValid };
    delete missingOrigin.CLIENT_ORIGIN;
    assert.ok(validateProductionEnv(missingOrigin).some((e) => e.includes('CLIENT_ORIGIN is missing')));

    // HTTP origin rejected
    assert.ok(
      validateProductionEnv({ ...baseValid, CLIENT_ORIGIN: 'http://spice-courtyard.vercel.app' }).some((e) =>
        e.includes('https://')
      )
    );

    // Localhost, loopback & private LAN origins rejected
    for (const localOrigin of [
      'https://localhost:5173',
      'https://127.0.0.1:5173',
      'https://192.168.29.212:5173',
      'https://10.0.0.5:5173',
    ]) {
      assert.ok(
        validateProductionEnv({ ...baseValid, CLIENT_ORIGIN: localOrigin }).some((e) =>
          e.includes('localhost or a private/local address')
        ),
        `Expected rejection for ${localOrigin}`
      );
    }

    // Invalid URL rejected
    assert.ok(
      validateProductionEnv({ ...baseValid, CLIENT_ORIGIN: 'not-a-url' }).some((e) =>
        e.includes('valid HTTPS URL')
      )
    );

    // COOKIE_SECURE=false rejected in production
    assert.ok(
      validateProductionEnv({ ...baseValid, COOKIE_SECURE: 'false' }).some((e) =>
        e.includes('COOKIE_SECURE must not be false')
      )
    );

    // Invalid COOKIE_SAMESITE rejected; COOKIE_SAMESITE=none requires COOKIE_SECURE=true
    assert.ok(
      validateProductionEnv({ ...baseValid, COOKIE_SAMESITE: 'invalid' }).some((e) =>
        e.includes('COOKIE_SAMESITE must be one of')
      )
    );
    assert.ok(
      validateProductionEnv({ ...baseValid, COOKIE_SAMESITE: 'none', COOKIE_SECURE: 'false' }).some((e) =>
        e.includes('COOKIE_SAMESITE=none requires COOKIE_SECURE=true')
      )
    );
    assert.equal(
      validateProductionEnv({ ...baseValid, COOKIE_SAMESITE: 'none', COOKIE_SECURE: 'true' }).length,
      0
    );

    // Valid HTTPS CLIENT_ORIGIN + optional CLIENT_ORIGINS passes with COOKIE_SECURE unset or true
    assert.equal(validateProductionEnv(baseValid).length, 0);
    assert.equal(
      validateProductionEnv({
        ...baseValid,
        COOKIE_SECURE: 'true',
        CLIENT_ORIGINS: 'https://admin.spice-courtyard.example',
      }).length,
      0
    );

    // Development / test runtime remains unaffected
    assert.equal(env.nodeEnv, 'test');
  });

  it('8. Production health response hides PostgreSQL name & version while keeping 200/503 status', async () => {
    const origNodeEnv = env.nodeEnv;
    const origQueryRaw = prisma.$queryRaw;

    const invokeHealth = async () => {
      let capturedStatus = 200;
      let capturedBody = null;
      const mockRes = {
        status(code) {
          capturedStatus = code;
          return this;
        },
        json(body) {
          capturedBody = body;
          return this;
        },
      };
      await getHealth({}, mockRes, (err) => {
        throw err;
      });
      return { status: capturedStatus, body: capturedBody };
    };

    try {
      // Production + DB connected (stubbed — zero live DB query)
      env.nodeEnv = 'production';
      prisma.$queryRaw = async () => [{ db_name: 'secret_prod_db', version: '8.0.46-commercial' }];
      const okProd = await invokeHealth();
      assert.equal(okProd.status, 200);
      assert.equal(okProd.body.status, 'ok');
      assert.equal(okProd.body.success, true);
      assert.equal(okProd.body.database.connected, true);
      assert.equal(okProd.body.database.name, undefined);
      assert.equal(okProd.body.database.version, undefined);

      // Production + DB degraded (503 preserved)
      prisma.$queryRaw = async () => {
        const err = new Error('down');
        err.code = 'P1001';
        throw err;
      };
      const badProd = await invokeHealth();
      assert.equal(badProd.status, 503);
      assert.equal(badProd.body.status, 'degraded');
      assert.equal(badProd.body.success, false);
      assert.equal(badProd.body.database.connected, false);
      assert.equal(badProd.body.database.errorCode, 'P1001');

      // Development preserves name & version
      env.nodeEnv = 'development';
      prisma.$queryRaw = async () => [{ db_name: 'dev_db', version: '8.0.46' }];
      const okDev = await invokeHealth();
      assert.equal(okDev.status, 200);
      assert.equal(okDev.body.database.name, 'dev_db');
      assert.equal(okDev.body.database.version, '8.0.46');
    } finally {
      env.nodeEnv = origNodeEnv;
      prisma.$queryRaw = origQueryRaw;
    }
  });
});

