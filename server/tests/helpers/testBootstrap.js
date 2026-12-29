import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { assertIsolatedTestDatabase, isGitHubActionsCi } from './dbSafetyGuard.js';

const DEFAULT_ENV_TEST_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../.env.test'
);

/**
 * Fail-closed test environment bootstrap.
 * - Rejects any pre-set POSTGRES_DATABASE_URL or DATABASE_URL that does not target
 *   the approved isolated test database (local spice_test@127.0.0.1:5433/spice_courtyard_test,
 *   or GitHub Actions ephemeral postgres@127.0.0.1:6543/restaurant_management_system).
 * - Locally, explicitly loads server/.env.test (never falls back to server/.env).
 * - Validates POSTGRES_DATABASE_URL via assertIsolatedTestDatabase() before any Prisma import.
 */
export function bootstrapIsolatedTestEnv({
  envTestPath = DEFAULT_ENV_TEST_PATH,
  targetEnv = process.env,
} = {}) {
  const ciMode = isGitHubActionsCi(targetEnv);

  if (targetEnv.POSTGRES_DATABASE_URL) {
    assertIsolatedTestDatabase(targetEnv.POSTGRES_DATABASE_URL, { ciMode });
  }
  if (targetEnv.DATABASE_URL) {
    assertIsolatedTestDatabase(targetEnv.DATABASE_URL, { ciMode });
  }

  if (!fs.existsSync(envTestPath)) {
    if (ciMode && targetEnv.POSTGRES_DATABASE_URL) {
      targetEnv.NODE_ENV = 'test';
      targetEnv.COOKIE_SECURE = 'false';
      return assertIsolatedTestDatabase(targetEnv.POSTGRES_DATABASE_URL, { ciMode });
    }
    throw new Error(
      `DB_SAFETY_BLOCKED: Required isolated test env file not found at "${envTestPath}". Refusing to fall back to .env.`
    );
  }

  const parsed = dotenv.parse(fs.readFileSync(envTestPath, 'utf8'));
  assertIsolatedTestDatabase(parsed.POSTGRES_DATABASE_URL, { ciMode: false });

  for (const [key, value] of Object.entries(parsed)) {
    if (key === 'NODE_ENV' || key === 'COOKIE_SECURE') continue;
    if (targetEnv[key] === undefined || key === 'POSTGRES_DATABASE_URL') {
      targetEnv[key] = value;
    }
  }

  targetEnv.NODE_ENV = 'test';
  targetEnv.COOKIE_SECURE = 'false';

  return assertIsolatedTestDatabase(targetEnv.POSTGRES_DATABASE_URL, { ciMode: false });
}

bootstrapIsolatedTestEnv();
