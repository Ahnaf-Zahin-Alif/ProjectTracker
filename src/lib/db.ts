import { Pool } from 'pg';

declare global {
  var __nowAhnafPublicPool: Pool | undefined;
  var __nowAhnafOwnerPool: Pool | undefined;
}

function createPool(connectionString: string, max: number): Pool {
  return new Pool({
    connectionString,
    max,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 5_000,
    ssl: connectionString.includes('localhost') || connectionString.includes('127.0.0.1')
      ? false
      : { rejectUnauthorized: true }
  });
}

/**
 * Least-privilege public_reader pool. Public `/` MUST read only through this pool.
 */
export function getPublicDbPool(): Pool | null {
  const url = (process.env.READER_DATABASE_URL ?? process.env.PUBLIC_DATABASE_URL)?.trim();
  if (!url) return null;
  if (!global.__nowAhnafPublicPool) {
    global.__nowAhnafPublicPool = createPool(url, 3);
  }
  return global.__nowAhnafPublicPool;
}

/**
 * Owner pool for /studio mutations, GitHub sync, and cron. NEVER used on public `/`.
 */
export function getOwnerDbPool(): Pool | null {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) return null;
  if (!global.__nowAhnafOwnerPool) {
    global.__nowAhnafOwnerPool = createPool(url, 5);
  }
  return global.__nowAhnafOwnerPool;
}
