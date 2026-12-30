/**
 * One-time data copy from the legacy Postgres database into MariaDB.
 *
 *   LEGACY_POSTGRES_URL=postgres://... infisical run --env=staging -- npx tsx scripts/migrate-postgres-to-mariadb.ts [--dry-run]
 *
 * - Writes to MARIADB_URL (the primary / Galera node), never to the replica.
 * - Idempotent: rows are upserted by primary key (INSERT ... ON DUPLICATE KEY UPDATE), so it can be re-run.
 * - Ends with a per-table row-count parity check and exits non-zero on drift.
 * Apply database/mariadb/001_schema.sql first.
 */
import { Client } from 'pg';
import { closeDb, execute, queryRows } from '../src/app/lib/mariadb-client';

// Parent tables before children (skills -> skill_categories FK).
const TABLES = [
  'admin_emails',
  'profile',
  'system_settings',
  'experiences',
  'skill_categories',
  'skills',
  'projects',
  'availability',
  'services',
  'stats',
  'tech_tags',
  'social_links',
  'testimonials',
];

type SqlValue = string | number | boolean | Date | Buffer | null;

function toMariaValue(value: unknown): SqlValue {
  if (value === undefined || value === null) return null;
  if (Array.isArray(value)) return JSON.stringify(value);
  if (value instanceof Date || Buffer.isBuffer(value)) return value;
  if (typeof value === 'object') return JSON.stringify(value);
  return value as SqlValue;
}

async function mariaColumns(table: string): Promise<Set<string>> {
  const rows = await queryRows(
    'SELECT `COLUMN_NAME` AS name FROM information_schema.COLUMNS WHERE `TABLE_SCHEMA` = DATABASE() AND `TABLE_NAME` = ?',
    [table],
    'primary'
  );
  return new Set(rows.map((r) => String(r.name)));
}

async function copyTable(pg: Client, table: string, dryRun: boolean): Promise<number> {
  const { rows } = await pg.query(`SELECT * FROM public.${table}`);
  if (rows.length === 0) return 0;

  const target = await mariaColumns(table);
  const columns = Object.keys(rows[0]).filter((c) => target.has(c));
  const dropped = Object.keys(rows[0]).filter((c) => !target.has(c));
  if (dropped.length > 0) console.warn(`  ${table}: columns not in MariaDB, skipped: ${dropped.join(', ')}`);

  const colList = columns.map((c) => `\`${c}\``).join(', ');
  const placeholders = columns.map(() => '?').join(', ');
  const updates = columns.filter((c) => c !== 'id').map((c) => `\`${c}\` = VALUES(\`${c}\`)`).join(', ');
  const sql = `INSERT INTO \`${table}\` (${colList}) VALUES (${placeholders}) ON DUPLICATE KEY UPDATE ${updates || '`id` = `id`'}`;

  if (!dryRun) {
    // Row by row keeps each Galera write set small.
    for (const row of rows) {
      await execute(sql, columns.map((c) => toMariaValue(row[c])));
    }
  }
  return rows.length;
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const legacyUrl = process.env.LEGACY_POSTGRES_URL;
  if (!legacyUrl) throw new Error('LEGACY_POSTGRES_URL is required');

  const pg = new Client({ connectionString: legacyUrl });
  await pg.connect();
  let drift = 0;
  try {
    for (const table of TABLES) {
      const copied = await copyTable(pg, table, dryRun);
      console.log(`${dryRun ? '[dry-run] ' : ''}${table}: ${copied} rows`);
    }

    console.log('--- verify ---');
    for (const table of TABLES) {
      const { rows } = await pg.query(`SELECT COUNT(*)::int AS n FROM public.${table}`);
      const [maria] = await queryRows(`SELECT COUNT(*) AS n FROM \`${table}\``, [], 'primary');
      const source = Number(rows[0].n);
      const dest = Number(maria.n);
      const ok = dryRun || source === dest;
      if (!ok) drift++;
      console.log(`${ok ? 'ok   ' : 'DRIFT'} ${table}: postgres=${source} mariadb=${dest}`);
    }
    console.log(drift === 0 ? 'parity ok' : `parity FAILED on ${drift} tables`);
  } finally {
    await pg.end();
    await closeDb();
  }
  if (drift > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
