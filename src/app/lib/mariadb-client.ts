import mysql, { Pool, PoolOptions, ResultSetHeader, RowDataPacket } from 'mysql2/promise';

/**
 * MariaDB connection layer. Follows the same topology as the Learian backend
 * (learian/LearianBackend/docs/architecture/database-conventions.md §13.17 / §13.19):
 *
 * | env     | MARIADB_URL (writes + default reads)                    | MARIADB_REPLICA_URL (public reads)   |
 * |---------|---------------------------------------------------------|--------------------------------------|
 * | prod    | Galera sg_osaka through the host unix socket            | unset (every Galera node is primary) |
 * | staging | Osaka primary learian-staging-mariadb :3316             | Singapore replica 100.103.57.87:3316 |
 * | dev     | Osaka primary learian-dev-mariadb :3317                 | Singapore replica 100.103.57.87:3317 |
 *
 * URL format: mariadb://user:pass@host:3306/db  or  mariadb://user:pass@localhost/db?socket=/run/mysqld/mysqld.sock
 * Optional query params: ssl=true, ssl_reject_unauthorized=false.
 * Values come from Infisical (`infisical run --env=dev -- npm run dev`); there is no .env file.
 */

export type Target = 'primary' | 'replica';
type SqlValue = string | number | boolean | Date | Buffer | null;

/** Galera certification conflict / deadlock (1213) and lock wait timeout (1205): safe to retry. */
const RETRYABLE_ERRNOS = new Set([1213, 1205]);
const MAX_WRITE_ATTEMPTS = 3;
const CONNECTION_ERROR_CODES = new Set(['ECONNREFUSED', 'ETIMEDOUT', 'EHOSTUNREACH', 'ENOTFOUND', 'PROTOCOL_CONNECTION_LOST']);

const globalForDb = globalThis as unknown as {
  mariadbPrimary?: Pool;
  mariadbReplica?: Pool | null;
  /** Epoch ms until which the replica is skipped after a connection error. */
  mariadbReplicaDownUntil?: number;
};

export function parseMariaDbUrl(url: string): PoolOptions {
  const parsed = new URL(url);
  if (parsed.protocol !== 'mariadb:' && parsed.protocol !== 'mysql:') {
    throw new Error(`Unsupported database URL protocol: ${parsed.protocol}`);
  }
  const database = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
  if (!database) throw new Error('Database URL must include a database name');

  const socketPath = parsed.searchParams.get('socket') || undefined;
  const ssl =
    parsed.searchParams.get('ssl') === 'true'
      ? { rejectUnauthorized: parsed.searchParams.get('ssl_reject_unauthorized') !== 'false' }
      : undefined;

  return {
    ...(socketPath ? { socketPath } : { host: parsed.hostname, port: parsed.port ? Number.parseInt(parsed.port, 10) : 3306 }),
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    database,
    ssl,
  };
}

function isLoopback(options: PoolOptions): boolean {
  return !!options.socketPath || options.host === 'localhost' || options.host === '127.0.0.1';
}

function createPool(url: string, connectionLimit: number): Pool {
  const target = parseMariaDbUrl(url);
  if (process.env.NODE_ENV === 'production' && process.env.APP_ENV === 'production' && !isLoopback(target) && !target.ssl) {
    throw new Error('Production MariaDB connections must use TLS (ssl=true) unless they target loopback or a socket');
  }

  const pool = mysql.createPool({
    ...target,
    connectionLimit,
    connectTimeout: 5000,
    waitForConnections: true,
    timezone: 'Z',
    charset: 'utf8mb4',
    // TINYINT(1) columns come back as JS booleans, matching the old Postgres BOOLEAN behaviour.
    typeCast(field, next) {
      if (field.type === 'TINY' && field.length === 1) {
        const value = field.string();
        return value === null ? null : value === '1';
      }
      return next();
    },
  });

  // DATETIME(6) columns are stored in UTC (same rule as Learian: server and session time zone UTC).
  pool.pool.on('connection', (conn) => {
    conn.query("SET time_zone = '+00:00'");
  });
  return pool;
}

function poolSize(): number {
  return Number.parseInt(process.env.DB_MAX_CONNS || '10', 10);
}

function getPrimary(): Pool {
  if (!globalForDb.mariadbPrimary) {
    const url = process.env.MARIADB_URL;
    if (!url) throw new Error('Database is not configured: MARIADB_URL is missing (run through `infisical run`)');
    globalForDb.mariadbPrimary = createPool(url, poolSize());
  }
  return globalForDb.mariadbPrimary;
}

function getReplica(): Pool | null {
  if (globalForDb.mariadbReplica === undefined) {
    const url = process.env.MARIADB_REPLICA_URL;
    // Smaller pool for the replica: half of DB_MAX_CONNS, at least 2.
    globalForDb.mariadbReplica = url ? createPool(url, Math.max(2, Math.floor(poolSize() / 2))) : null;
  }
  return globalForDb.mariadbReplica;
}

/** After a replica connection error, reads skip it this long instead of waiting on it again. */
export const REPLICA_RETRY_AFTER_MS = 30_000;

function replicaSkipped(now: number): boolean {
  return (globalForDb.mariadbReplicaDownUntil ?? 0) > now;
}

function isConnectionError(err: unknown): boolean {
  const code = (err as { code?: string }).code;
  return !!code && CONNECTION_ERROR_CODES.has(code);
}

/** Runs a read. Public reads go to the replica when one is configured; if it is unreachable they fall back to the primary. */
export async function queryRows<T extends RowDataPacket = RowDataPacket>(
  sql: string,
  params: SqlValue[] = [],
  target: Target = 'replica'
): Promise<T[]> {
  const start = Date.now();
  const replica = target === 'replica' && !replicaSkipped(start) ? getReplica() : null;
  try {
    if (replica) {
      try {
        const [rows] = await replica.query<T[]>(sql, params);
        console.log('Executed query', { sql, target: 'replica', duration: Date.now() - start, rows: rows.length });
        return rows;
      } catch (err) {
        if (!isConnectionError(err)) throw err;
        // Remember it, so the next reads go straight to the primary instead of each waiting
        // for the connect timeout (that made every staging page 5-10 s slower).
        globalForDb.mariadbReplicaDownUntil = Date.now() + REPLICA_RETRY_AFTER_MS;
        console.warn('WARNING: MariaDB read replica is unreachable, using the primary for 30 s', { code: (err as { code?: string }).code });
      }
    }
    const [rows] = await getPrimary().query<T[]>(sql, params);
    console.log('Executed query', { sql, target: 'primary', duration: Date.now() - start, rows: rows.length });
    return rows;
  } catch (err) {
    console.error('Error executing query', { sql, error: err });
    throw err;
  }
}

/** Runs a single write statement on the primary, retrying Galera certification conflicts and lock timeouts. */
export async function execute(sql: string, params: SqlValue[] = []): Promise<ResultSetHeader> {
  for (let attempt = 1; ; attempt++) {
    const start = Date.now();
    try {
      const [result] = await getPrimary().query<ResultSetHeader>(sql, params);
      console.log('Executed statement', { sql, duration: Date.now() - start, affected: result.affectedRows });
      return result;
    } catch (err) {
      const errno = (err as { errno?: number }).errno;
      if (errno !== undefined && RETRYABLE_ERRNOS.has(errno) && attempt < MAX_WRITE_ATTEMPTS) {
        console.warn('Retrying statement after Galera conflict', { errno, attempt });
        await new Promise((r) => setTimeout(r, 50 * attempt));
        continue;
      }
      console.error('Error executing statement', { sql, error: err });
      throw err;
    }
  }
}

export async function closeDb(): Promise<void> {
  await globalForDb.mariadbPrimary?.end();
  await globalForDb.mariadbReplica?.end();
  globalForDb.mariadbPrimary = undefined;
  globalForDb.mariadbReplica = undefined;
  globalForDb.mariadbReplicaDownUntil = undefined;
}
