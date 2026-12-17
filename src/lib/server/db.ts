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

function normalizeConnectionString(connectionString: string, strictSsl: boolean): string {
  if (strictSsl) return connectionString;
  try {
    const parsed = new URL(connectionString);
    // pg-connection-string treats ?sslmode=require as verify-full and overrides Pool's ssl.rejectUnauthorized=false,
    // which breaks Supabase Pooler TLS handshakes with SELF_SIGNED_CERT_IN_CHAIN.
    parsed.searchParams.delete('sslmode');
    return parsed.toString();
  } catch {
    return connectionString;
  }
}

export function getDbPool(): Pool | null {
  const rawConnectionString = process.env.DATABASE_URL?.trim();
  if (!rawConnectionString) return null;

  if (globalForDb.__pacelinePgPool && globalForDb.__pacelinePgUrl === rawConnectionString) {
    return globalForDb.__pacelinePgPool;
  }

  const useSsl = shouldUseSsl(rawConnectionString);
  const strictSsl = process.env.DATABASE_SSL_STRICT === 'true';
  const connectionString = useSsl
    ? normalizeConnectionString(rawConnectionString, strictSsl)
    : rawConnectionString;

  const pool = new Pool({
    connectionString,
    max: 5,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    query_timeout: 5_000,
    ssl: useSsl ? { rejectUnauthorized: strictSsl } : undefined,
  });

  pool.on('error', () => {
    // Prevent unhandled 'error' event on idle pooled connections
  });

  globalForDb.__pacelinePgPool = pool;
  globalForDb.__pacelinePgUrl = rawConnectionString;
  return pool;
}
