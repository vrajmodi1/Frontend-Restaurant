import { PrismaClient } from '../../generated/postgresql/index.js';
import { env } from './env.js';

/**
 * Build a safe runtime PostgreSQL datasource URL with bounded pooling for
 * Supabase Supavisor Session Pooler (default pool_size=15 on small/free tiers).
 * Never logs or exposes the URL or credentials.
 */
function buildRuntimeDatasourceUrl(rawUrl) {
  if (!rawUrl) return undefined;
  try {
    const parsed = new URL(rawUrl);
    const isSupabasePooler = parsed.hostname.endsWith('.pooler.supabase.com');
    const explicitLimit = process.env.DATABASE_CONNECTION_LIMIT;

    if (explicitLimit && /^\d+$/.test(explicitLimit.trim())) {
      parsed.searchParams.set('connection_limit', explicitLimit.trim());
    } else if (isSupabasePooler && !parsed.searchParams.has('connection_limit')) {
      // Keep well below Supabase Session Pooler's 15-client cap (even with parallel tests/workers).
      parsed.searchParams.set('connection_limit', '5');
    }

    if (isSupabasePooler && !parsed.searchParams.has('pool_timeout')) {
      parsed.searchParams.set('pool_timeout', '20');
    }

    if (isSupabasePooler && !parsed.searchParams.has('sslmode')) {
      parsed.searchParams.set('sslmode', 'require');
    }

    // If using Supabase Transaction Pooler (port 6543), Prisma requires pgbouncer=true.
    if (isSupabasePooler && parsed.port === '6543' && !parsed.searchParams.has('pgbouncer')) {
      parsed.searchParams.set('pgbouncer', 'true');
    }

    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

const runtimeUrl = buildRuntimeDatasourceUrl(env.databaseUrl);

const prisma = new PrismaClient({
  ...(runtimeUrl ? { datasources: { db: { url: runtimeUrl } } } : {}),
  log: env.nodeEnv === 'development' ? ['warn', 'error'] : ['error'],
});

/**
 * Verify live connectivity to PostgreSQL (Supabase) without exposing credentials.
 * @returns {Promise<{
 *   connected: boolean,
 *   database?: string,
 *   user?: string,
 *   schema?: string,
 *   serverAddress?: string|null,
 *   serverPort?: number|null,
 *   version?: string,
 *   error?: string
 * }>}
 */
export async function checkDatabaseConnection() {
  try {
    const rows = await prisma.$queryRaw`
      SELECT
        current_database() AS db_name,
        current_user AS db_user,
        current_schema() AS db_schema,
        inet_server_addr()::text AS server_addr,
        inet_server_port() AS server_port,
        version() AS version
    `;
    const row = Array.isArray(rows) ? rows[0] : null;
    return {
      connected: true,
      database: row?.db_name ?? 'unknown',
      user: row?.db_user ?? 'unknown',
      schema: row?.db_schema ?? 'unknown',
      serverAddress: row?.server_addr ?? null,
      serverPort: row?.server_port ?? null,
      version: row?.version ?? 'unknown',
    };
  } catch (err) {
    return {
      connected: false,
      error: err?.code || 'DB_CONNECTION_ERROR',
    };
  }
}

export async function disconnectDatabase() {
  await prisma.$disconnect();
}

export default prisma;

