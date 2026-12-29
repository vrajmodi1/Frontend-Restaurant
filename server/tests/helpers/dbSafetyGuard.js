/**
 * Strict database isolation guard for automated database-writing tests and schema tooling.
 * Rejects any connection URL that does not target the local disposable test database:
 *   127.0.0.1:5433/spice_courtyard_test
 * Never logs or exposes credentials or connection strings.
 */

const ALLOWED_PROTOCOLS = new Set(['postgresql:', 'postgres:']);
const ALLOWED_HOST = '127.0.0.1';
const ALLOWED_PORT = '5433';
const ALLOWED_DB_PATH = '/spice_courtyard_test';
const ALLOWED_USER = 'spice_test';

const CI_ALLOWED_PORT = '6543';
const CI_ALLOWED_DB_PATH = '/restaurant_management_system';
const CI_ALLOWED_USER = 'postgres';

export function isGitHubActionsCi(envObj = process.env) {
  return envObj.GITHUB_ACTIONS === 'true' && envObj.CI === 'true';
}

export function assertIsolatedTestDatabase(
  rawUrl = process.env.POSTGRES_DATABASE_URL,
  { ciMode = isGitHubActionsCi() } = {}
) {
  const value = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!value) {
    throw new Error(
      'DB_SAFETY_BLOCKED: POSTGRES_DATABASE_URL is not set. Point tests explicitly to 127.0.0.1:5433/spice_courtyard_test.'
    );
  }

  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error('DB_SAFETY_BLOCKED: POSTGRES_DATABASE_URL is not a valid URL.');
  }

  if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
    throw new Error(
      `DB_SAFETY_BLOCKED: Unsupported protocol "${parsed.protocol}". Expected postgresql://.`
    );
  }

  const host = parsed.hostname.toLowerCase();
  if (host.includes('supabase')) {
    throw new Error(
      'DB_SAFETY_BLOCKED: Refusing to execute against a Supabase database host.'
    );
  }

  const expectedPort = ciMode ? CI_ALLOWED_PORT : ALLOWED_PORT;
  const expectedDbPath = ciMode ? CI_ALLOWED_DB_PATH : ALLOWED_DB_PATH;
  const expectedUser = ciMode ? CI_ALLOWED_USER : ALLOWED_USER;

  if (host !== ALLOWED_HOST || parsed.port !== expectedPort || parsed.pathname !== expectedDbPath) {
    throw new Error(
      `DB_SAFETY_BLOCKED: Target "${host}:${parsed.port || '(default)'}${parsed.pathname}" does not match required isolated database "${ALLOWED_HOST}:${expectedPort}${expectedDbPath}".`
    );
  }

  const user = decodeURIComponent(parsed.username || '');
  if (user !== expectedUser) {
    throw new Error(
      `DB_SAFETY_BLOCKED: Database user "${user || '(empty)'}" is not allowed. Expected "${expectedUser}".`
    );
  }

  return {
    protocol: parsed.protocol,
    host: parsed.hostname,
    port: parsed.port,
    database: parsed.pathname.slice(1),
    user,
  };
}
