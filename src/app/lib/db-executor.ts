import { randomUUID } from 'crypto';
import type { RowDataPacket } from 'mysql2/promise';
import { execute, queryRows, Target } from './mariadb-client';

const ALLOWED_TABLES = [
  'profile',
  'experiences',
  'skill_categories',
  'skills',
  'projects',
  'availability',
  'services',
  'stats',
  'tech_tags',
  'social_links',
  'system_settings',
  'testimonials',
  'admin_emails',
];

/** Columns stored as JSON arrays in MariaDB (they were TEXT[] in Postgres). */
const JSON_COLUMNS: Record<string, string[]> = {
  projects: ['tech_stack', 'key_features', 'challenges'],
};

const IDENTIFIER = /^[a-zA-Z0-9_]+$/;

type SqlValue = string | number | boolean | Date | Buffer | null;
type DbRecord = Record<string, unknown>;

export interface QueryFilter {
  type: 'eq';
  field: string;
  value: unknown;
}

export interface QueryDescription {
  table: string;
  action: 'select' | 'insert' | 'update' | 'delete';
  selectFields?: string;
  filters?: QueryFilter[];
  orders?: Array<{ field: string; ascending: boolean }>;
  limitCount?: number;
  singleFlag?: boolean;
  data?: DbRecord | DbRecord[]; // For insert/update
}

export interface ExecuteOptions {
  /**
   * Where reads go. Defaults to 'replica'. Use 'primary' for read-after-write flows
   * (admin screens, login) so replication lag never shows stale data.
   */
  readFrom?: Target;
}

export interface DbResult {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- callers consume rows dynamically
  data: any;
  error: { message: string } | null;
}

function ident(name: string, what: string): string {
  if (!IDENTIFIER.test(name)) throw new Error(`Invalid ${what}`);
  return `\`${name}\``;
}

function toSqlValue(value: unknown): SqlValue {
  if (value === undefined || value === null) return null;
  if (Array.isArray(value) || (typeof value === 'object' && !(value instanceof Date) && !Buffer.isBuffer(value))) {
    return JSON.stringify(value);
  }
  return value as SqlValue;
}

function decodeRow(table: string, row: RowDataPacket): DbRecord {
  const jsonCols = JSON_COLUMNS[table];
  if (!jsonCols) return { ...row };
  const out: DbRecord = { ...row };
  for (const col of jsonCols) {
    const raw = out[col];
    if (typeof raw === 'string') {
      try {
        out[col] = JSON.parse(raw);
      } catch {
        out[col] = [];
      }
    }
  }
  return out;
}

function buildWhere(filters: QueryFilter[] | undefined, params: SqlValue[]): string {
  if (!filters || filters.length === 0) return '';
  const clauses = filters
    .filter((f) => f.type === 'eq')
    .map((f) => {
      params.push(toSqlValue(f.value));
      return `${ident(f.field, 'filter field')} = ?`;
    });
  return clauses.length > 0 ? ` WHERE ${clauses.join(' AND ')}` : '';
}

async function selectByIds(table: string, ids: string[]): Promise<DbRecord[]> {
  if (ids.length === 0) return [];
  const rows = await queryRows(
    `SELECT * FROM ${ident(table, 'table')} WHERE \`id\` IN (${ids.map(() => '?').join(', ')})`,
    ids,
    'primary'
  );
  return rows.map((r) => decodeRow(table, r));
}

async function matchingIds(desc: QueryDescription): Promise<string[]> {
  const params: SqlValue[] = [];
  const where = buildWhere(desc.filters, params);
  const rows = await queryRows(`SELECT \`id\` FROM ${ident(desc.table, 'table')}${where}`, params, 'primary');
  return rows.map((r) => String(r.id));
}

async function runSelect(desc: QueryDescription, readFrom: Target): Promise<DbRecord[] | DbRecord | null> {
  const table = ident(desc.table, 'table');

  // Nested skill_categories fetching: select("*, skills (*)")
  if (desc.table === 'skill_categories' && desc.selectFields?.includes('skills')) {
    const [categories, skills] = await Promise.all([
      queryRows('SELECT * FROM `skill_categories` ORDER BY `display_order` ASC', [], readFrom),
      queryRows('SELECT * FROM `skills` ORDER BY `display_order` ASC', [], readFrom),
    ]);
    return categories.map((cat) => ({
      ...cat,
      skills: skills.filter((s) => s.category_id === cat.id).map((s) => ({ ...s })),
    }));
  }

  const selectFields = desc.selectFields && desc.selectFields !== '*' ? desc.selectFields : '*';
  if (!/^[a-zA-Z0-9_*,\s]+$/.test(selectFields)) {
    throw new Error('Invalid select fields');
  }

  const params: SqlValue[] = [];
  let sql = `SELECT ${selectFields} FROM ${table}${buildWhere(desc.filters, params)}`;

  if (desc.orders && desc.orders.length > 0) {
    sql += ` ORDER BY ${desc.orders
      .map((o) => `${ident(o.field, 'order field')} ${o.ascending ? 'ASC' : 'DESC'}`)
      .join(', ')}`;
  }

  if (desc.limitCount !== undefined && desc.limitCount !== null) {
    if (!Number.isInteger(desc.limitCount) || desc.limitCount < 0) throw new Error('Invalid limit');
    sql += ` LIMIT ${desc.limitCount}`;
  }

  const rows = (await queryRows(sql, params, readFrom)).map((r) => decodeRow(desc.table, r));
  return desc.singleFlag ? rows[0] || null : rows;
}

async function runInsert(desc: QueryDescription): Promise<DbRecord[] | DbRecord | null> {
  const records = Array.isArray(desc.data) ? desc.data : desc.data ? [desc.data] : [];
  if (records.length === 0) throw new Error('No data provided for insert');

  const ids: string[] = [];
  for (const input of records) {
    // MariaDB has no RETURNING on every statement type, so ids are generated here
    // and the row is read back from the primary afterwards.
    const record: DbRecord = { ...input, id: input.id ?? randomUUID() };
    const keys = Object.keys(record);
    const columns = keys.map((k) => ident(k, 'insert field name'));
    const values = keys.map((k) => toSqlValue(record[k]));
    await execute(
      `INSERT INTO ${ident(desc.table, 'table')} (${columns.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`,
      values
    );
    ids.push(String(record.id));
  }

  const rows = await selectByIds(desc.table, ids);
  return Array.isArray(desc.data) ? rows : rows[0] || null;
}

async function runUpdate(desc: QueryDescription): Promise<DbRecord | null> {
  const record = desc.data;
  if (!record || Array.isArray(record)) throw new Error('No data provided for update');
  if (!desc.filters || desc.filters.length === 0) {
    throw new Error('UPDATE requires at least one filter to prevent mass update');
  }

  // Resolve target ids first: the update may change the very fields used in the filter.
  const ids = await matchingIds(desc);
  if (ids.length === 0) return null;

  const params: SqlValue[] = [];
  const setClauses = Object.keys(record).map((k) => {
    params.push(toSqlValue(record[k]));
    return `${ident(k, 'update field name')} = ?`;
  });
  if (setClauses.length === 0) throw new Error('No data provided for update');

  await execute(
    `UPDATE ${ident(desc.table, 'table')} SET ${setClauses.join(', ')} WHERE \`id\` IN (${ids.map(() => '?').join(', ')})`,
    [...params, ...ids]
  );

  const rows = await selectByIds(desc.table, ids);
  return rows[0] || null;
}

async function runDelete(desc: QueryDescription): Promise<DbRecord[]> {
  if (!desc.filters || desc.filters.length === 0) {
    throw new Error('DELETE requires at least one filter to prevent mass deletion');
  }
  const ids = await matchingIds(desc);
  if (ids.length === 0) return [];

  const rows = await selectByIds(desc.table, ids);
  await execute(
    `DELETE FROM ${ident(desc.table, 'table')} WHERE \`id\` IN (${ids.map(() => '?').join(', ')})`,
    ids
  );
  return rows;
}

export async function executeDbQuery(desc: QueryDescription, options: ExecuteOptions = {}): Promise<DbResult> {
  try {
    if (!ALLOWED_TABLES.includes(desc.table)) {
      throw new Error(`Unauthorized table access: ${desc.table}`);
    }

    switch (desc.action) {
      case 'select':
        return { data: await runSelect(desc, options.readFrom ?? 'replica'), error: null };
      case 'insert':
        return { data: await runInsert(desc), error: null };
      case 'update':
        return { data: await runUpdate(desc), error: null };
      case 'delete':
        return { data: await runDelete(desc), error: null };
      default:
        throw new Error(`Unsupported action: ${String(desc.action)}`);
    }
  } catch (err: unknown) {
    console.error('Database query execution failed', err);
    return { data: null, error: { message: (err as Error).message || 'Database error' } };
  }
}
