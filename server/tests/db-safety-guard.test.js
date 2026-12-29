import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { assertIsolatedTestDatabase } from './helpers/dbSafetyGuard.js';
import { bootstrapIsolatedTestEnv } from './helpers/testBootstrap.js';

describe('Phase 6 & Phase 1 — Disposable Test Database Safety Guard & Bootstrap', () => {
  it('1. accepts only spice_test@127.0.0.1:5433/spice_courtyard_test', () => {
    const info = assertIsolatedTestDatabase(
      'postgresql://spice_test:dummy@127.0.0.1:5433/spice_courtyard_test?sslmode=disable'
    );
    assert.deepEqual(info, {
      protocol: 'postgresql:',
      host: '127.0.0.1',
      port: '5433',
      database: 'spice_courtyard_test',
      user: 'spice_test',
    });
  });

  it('2. rejects missing URL, Supabase hosts, wrong port, wrong database, localhost alias, and unexpected users', () => {
    assert.throws(() => assertIsolatedTestDatabase(''), /DB_SAFETY_BLOCKED/);
    assert.throws(
      () =>
        assertIsolatedTestDatabase(
          'postgresql://postgres.ref:pass@aws-1-ap-south-1.pooler.supabase.com:5432/postgres?sslmode=require'
        ),
      /Supabase database host/
    );
    assert.throws(
      () => assertIsolatedTestDatabase('postgresql://spice_test:p@127.0.0.1:5432/spice_courtyard_test'),
      /DB_SAFETY_BLOCKED/
    );
    assert.throws(
      () => assertIsolatedTestDatabase('postgresql://spice_test:p@127.0.0.1:5433/postgres'),
      /DB_SAFETY_BLOCKED/
    );
    assert.throws(
      () => assertIsolatedTestDatabase('postgresql://spice_test:p@localhost:5433/spice_courtyard_test'),
      /DB_SAFETY_BLOCKED/
    );
    assert.throws(
      () => assertIsolatedTestDatabase('postgresql://postgres:p@127.0.0.1:5433/spice_courtyard_test'),
      /Database user "postgres" is not allowed/
    );
    assert.throws(
      () => assertIsolatedTestDatabase('postgresql://127.0.0.1:5433/spice_courtyard_test'),
      /Database user "\(empty\)" is not allowed/
    );
  });

  it('3. bootstrapIsolatedTestEnv loads .env.test explicitly and rejects pre-set Supabase URLs', () => {
    const cleanEnv = {};
    const info = bootstrapIsolatedTestEnv({ targetEnv: cleanEnv });
    assert.equal(info.host, '127.0.0.1');
    assert.equal(info.port, '5433');
    assert.equal(info.database, 'spice_courtyard_test');
    assert.equal(info.user, 'spice_test');
    assert.equal(cleanEnv.NODE_ENV, 'test');
    assert.equal(cleanEnv.COOKIE_SECURE, 'false');

    assert.throws(
      () =>
        bootstrapIsolatedTestEnv({
          targetEnv: {
            POSTGRES_DATABASE_URL:
              'postgresql://postgres.ref:pass@aws-1-ap-south-1.pooler.supabase.com:5432/postgres?sslmode=require',
          },
        }),
      /Supabase database host/
    );

    assert.throws(
      () =>
        bootstrapIsolatedTestEnv({
          targetEnv: {
            DATABASE_URL:
              'postgresql://postgres.ref:pass@aws-1-ap-south-1.pooler.supabase.com:5432/postgres?sslmode=require',
          },
        }),
      /Supabase database host/
    );
  });

  it('4. bootstrapIsolatedTestEnv fails closed when .env.test is missing (never falls back to .env)', () => {
    const missingPath = path.join(os.tmpdir(), `nonexistent-env-test-${Date.now()}`);
    assert.throws(
      () => bootstrapIsolatedTestEnv({ envTestPath: missingPath, targetEnv: {} }),
      /Refusing to fall back to \.env/
    );
  });

  it('5. NODE_ENV=test never auto-loads server/.env even without testBootstrap', () => {
    const stdout = execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        "const { env } = await import('./src/config/env.js'); console.log(JSON.stringify({ nodeEnv: env.nodeEnv, hasDbUrl: Boolean(env.databaseUrl) }));",
      ],
      {
        env: { ...process.env, NODE_ENV: 'test', POSTGRES_DATABASE_URL: '' },
        encoding: 'utf8',
      }
    );
    const parsed = JSON.parse(stdout.trim());
    assert.equal(parsed.nodeEnv, 'test');
    assert.equal(parsed.hasDbUrl, false);
  });

  it('6. node --import ./tests/helpers/testBootstrap.js preloads .env.test cleanly', () => {
    const stdout = execFileSync(
      process.execPath,
      [
        '--import',
        './tests/helpers/testBootstrap.js',
        '--input-type=module',
        '-e',
        "const { env } = await import('./src/config/env.js'); const u = new URL(env.databaseUrl); console.log(JSON.stringify({ nodeEnv: env.nodeEnv, host: u.hostname, port: u.port, db: u.pathname, user: u.username }));",
      ],
      {
        env: { ...process.env, NODE_ENV: '', POSTGRES_DATABASE_URL: '' },
        encoding: 'utf8',
      }
    );
    const parsed = JSON.parse(stdout.trim());
    assert.equal(parsed.nodeEnv, 'test');
    assert.equal(parsed.host, '127.0.0.1');
    assert.equal(parsed.port, '5433');
    assert.equal(parsed.db, '/spice_courtyard_test');
    assert.equal(parsed.user, 'spice_test');
  });

  it('7. GitHub Actions CI mode allows ephemeral 127.0.0.1:6543/restaurant_management_system while still blocking Supabase', () => {
    const ciEnv = {
      GITHUB_ACTIONS: 'true',
      CI: 'true',
      POSTGRES_DATABASE_URL:
        'postgresql://postgres:ci_only_not_prod@127.0.0.1:6543/restaurant_management_system?sslmode=disable',
    };
    const missingPath = path.join(os.tmpdir(), `nonexistent-ci-env-${Date.now()}`);
    const info = bootstrapIsolatedTestEnv({ envTestPath: missingPath, targetEnv: ciEnv });
    assert.deepEqual(info, {
      protocol: 'postgresql:',
      host: '127.0.0.1',
      port: '6543',
      database: 'restaurant_management_system',
      user: 'postgres',
    });

    assert.throws(
      () =>
        assertIsolatedTestDatabase(
          'postgresql://postgres.ref:pass@aws-1-ap-south-1.pooler.supabase.com:5432/postgres?sslmode=require',
          { ciMode: true }
        ),
      /Supabase database host/
    );
  });
});
