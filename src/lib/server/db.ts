import { Pool } from 'pg';

const globalForDb = globalThis as unknown as {
  __pacelinePgPool?: Pool;
  __pacelinePgUrl?: string;
};

export function isDatabaseConfigured(
  env: Record<string, string | undefined> = process.env
): boolean {
  return Boolean(env.DATABASE_URL?.trim());
}

function shouldUseSsl(connectionString: string): boolean {
  const lower = connectionString.toLowerCase();
  if (lower.includes('sslmode=disable')) return false;
  if (lower.includes('sslmode=require') || lower.includes('sslmode=verify-')) return true;
  // Localhost connections do not use SSL by default; remote hosts (e.g. Supabase) require SSL
  return !lower.includes('@localhost') && !lower.includes('@127.0.0.1');
}

export function getDbPool(): Pool | null {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) return null;

  if (globalForDb.__pacelinePgPool && globalForDb.__pacelinePgUrl === connectionString) {
    return globalForDb.__pacelinePgPool;
  }

  const useSsl = shouldUseSsl(connectionString);
  const strictSsl = process.env.DATABASE_SSL_STRICT === 'true';
  const pool = new Pool({
    connectionString,
    max: 5,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    query_timeout: 5_000,
    statement_timeout: 5_000,
    ssl: useSsl ? { rejectUnauthorized: strictSsl } : undefined,
  });

  pool.on('error', () => {
    // Prevent unhandled 'error' event on idle pooled connections
  });

  globalForDb.__pacelinePgPool = pool;
  globalForDb.__pacelinePgUrl = connectionString;
  return pool;
}
