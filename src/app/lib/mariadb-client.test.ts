import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const pools = vi.hoisted(() => ({
  primary: { query: vi.fn(), end: vi.fn(), pool: { on: vi.fn() } },
  replica: { query: vi.fn(), end: vi.fn(), pool: { on: vi.fn() } },
}));

vi.mock('mysql2/promise', () => ({
  default: {
    createPool: vi.fn((options: { database?: string }) =>
      options.database === 'replica' ? pools.replica : pools.primary
    ),
  },
}));

import { closeDb, queryRows, REPLICA_RETRY_AFTER_MS } from './mariadb-client';

const refused = Object.assign(new Error('connect ETIMEDOUT'), { code: 'ETIMEDOUT' });

describe('queryRows replica fallback', () => {
  beforeEach(() => {
    vi.stubEnv('MARIADB_URL', 'mariadb://app:pw@10.0.0.1:3306/primary');
    vi.stubEnv('MARIADB_REPLICA_URL', 'mariadb://app:pw@10.0.0.2:3306/replica');
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    pools.primary.query.mockResolvedValue([[{ id: 1 }]]);
    pools.replica.query.mockRejectedValue(refused);
  });

  afterEach(async () => {
    await closeDb();
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    pools.primary.query.mockReset();
    pools.replica.query.mockReset();
  });

  it('skips an unreachable replica until the retry window has passed', async () => {
    vi.useFakeTimers({ now: 1_000_000 });

    expect(await queryRows('SELECT 1')).toEqual([{ id: 1 }]);
    expect(pools.replica.query).toHaveBeenCalledTimes(1);

    // Within the window: straight to the primary, no new wait on the replica.
    vi.setSystemTime(1_000_000 + REPLICA_RETRY_AFTER_MS - 1);
    expect(await queryRows('SELECT 1')).toEqual([{ id: 1 }]);
    expect(pools.replica.query).toHaveBeenCalledTimes(1);

    // After it: the replica is tried again, and used once it answers.
    pools.replica.query.mockResolvedValue([[{ id: 2 }]]);
    vi.setSystemTime(1_000_000 + REPLICA_RETRY_AFTER_MS + 1);
    expect(await queryRows('SELECT 1')).toEqual([{ id: 2 }]);
    expect(pools.replica.query).toHaveBeenCalledTimes(2);
  });

  it('never skips the replica for errors that are not connection failures', async () => {
    pools.replica.query.mockRejectedValue(Object.assign(new Error('bad sql'), { code: 'ER_PARSE_ERROR' }));
    await expect(queryRows('SELEC 1')).rejects.toThrow('bad sql');
    pools.replica.query.mockResolvedValue([[{ id: 3 }]]);
    expect(await queryRows('SELECT 1')).toEqual([{ id: 3 }]);
  });
});
