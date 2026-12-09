import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { emitWatchdogEvent } from '../../../shared/event-bus';
import {
  getWatcherSnapshot,
  resetWatcherHeartbeatRegistry,
} from '../../../self-protection/watcher-reporter';
import { PostgresLiveDataSource } from '../live-data-source';
import { PgConnection, parsePostgresUrl } from '../pg-wire';
import { DbPostgresWatcher } from '../watcher';

vi.mock('../../../shared/event-bus', () => ({ emitWatchdogEvent: vi.fn() }));
const emitMock = emitWatchdogEvent as unknown as ReturnType<typeof vi.fn>;

/**
 * Real-database lane, DEV ONLY. It runs when WATCHDOG_IT_POSTGRES_URL (the monitoring role) is set
 * and, for the crafted-condition cases, WATCHDOG_IT_POSTGRES_ADMIN_URL (a superuser of the same
 * dev instance). Otherwise the whole file is skipped.
 */
const monitorUrl = process.env['WATCHDOG_IT_POSTGRES_URL'];
const adminUrl = process.env['WATCHDOG_IT_POSTGRES_ADMIN_URL'];
const live = monitorUrl === undefined ? describe.skip : describe;

async function adminQuery(sql: string): Promise<void> {
  if (adminUrl === undefined) throw new Error('admin url missing');
  const connection = new PgConnection(parsePostgresUrl(adminUrl));
  await connection.connect();
  try {
    await connection.query(sql);
  } finally {
    connection.close();
  }
}

live('postgres watcher against a real instance (dev)', () => {
  const target = parsePostgresUrl(monitorUrl ?? 'postgres://x:y@localhost/z');
  const clock = { now: Date.now() };
  const source = new PostgresLiveDataSource([target], () => new Date(clock.now));

  beforeEach(() => {
    emitMock.mockClear();
    resetWatcherHeartbeatRegistry();
  });
  afterAll(async () => {
    source.close();
    if (adminUrl !== undefined) {
      await adminQuery('DROP ROLE IF EXISTS wd_it_intruder').catch(() => 0);
    }
  });

  it('logs in as the monitoring role, which cannot read application tables or write', async () => {
    const connection = new PgConnection(target);
    await connection.connect();
    try {
      const me = await connection.query(
        'SELECT current_user AS u, usesuper::text AS s FROM pg_user WHERE usename = current_user',
      );
      expect(me[0]).toEqual({ u: target.user, s: 'false' });
      const tables = await connection.query(
        "SELECT tablename FROM pg_tables WHERE schemaname = 'public' LIMIT 1",
      );
      const table = tables[0]?.['tablename'];
      if (table !== undefined && table !== null) {
        await expect(connection.query(`SELECT * FROM "${table}" LIMIT 1`)).rejects.toThrow(
          /permission denied/,
        );
      }
      await expect(connection.query('CREATE TABLE wd_it_nope (a int)')).rejects.toThrow();
      await expect(connection.query("SELECT pg_read_file('/etc/passwd')")).rejects.toThrow(
        /permission denied/,
      );
    } finally {
      connection.close();
    }
  });

  it('leaves idle and reports active with a heartbeat once the source reads', async () => {
    const watcher = new DbPostgresWatcher({ dataSource: source });
    await watcher.tick();
    const row = getWatcherSnapshot().find((entry) => entry.name === 'db-postgres');
    expect(row?.state).toBe('active');
    expect(row?.lastHeartbeatAt).not.toBeNull();
    expect(source.unreadableTargets()).toEqual([]);
  });

  it('reads the posture: roles, extensions, hba rules and settings', async () => {
    clock.now += 120_000;
    const [posture] = await source.pollPosture();
    expect(posture?.roles.length).toBeGreaterThan(0);
    expect(posture?.extensions).toContain('plpgsql');
    expect(posture?.hbaRules).not.toBeNull();
    expect(posture?.passwordEncryption).toBe('scram-sha-256');
  });

  const crafted = adminUrl === undefined ? it.skip : it;
  crafted(
    'detects a crafted new superuser, a long query and an injection-shaped query, then undoes them',
    async () => {
      const watcher = new DbPostgresWatcher({
        dataSource: source,
        postureThresholds: { longQueryMs: 1_000 },
      });
      clock.now += 120_000;
      await watcher.tick(); // baseline
      emitMock.mockClear();

      await adminQuery(
        "CREATE ROLE wd_it_intruder LOGIN SUPERUSER PASSWORD 'wd-it-not-a-secret-0000'",
      );
      const admin = new PgConnection(parsePostgresUrl(adminUrl ?? ''));
      await admin.connect();
      const slow = admin.query('SELECT pg_sleep(4) /* 7 */ WHERE 1 = 1 OR 2 = 2');
      await new Promise((resolve) => setTimeout(resolve, 2_500));
      try {
        clock.now += 120_000;
        await watcher.tick();
        const summaries = emitMock.mock.calls.map((call) =>
          String((call[0] as { summary: string }).summary),
        );
        expect(
          summaries.some((text) => text.includes('wd_it_intruder') && text.includes('SUPERUSER')),
        ).toBe(true);
        expect(summaries.some((text) => text.includes('has run for'))).toBe(true);
        expect(summaries.some((text) => text.includes('Injection-shaped'))).toBe(true);
      } finally {
        await slow.catch(() => 0);
        admin.close();
        await adminQuery('DROP ROLE IF EXISTS wd_it_intruder');
      }
      clock.now += 120_000;
      emitMock.mockClear();
      await watcher.tick();
      expect(emitMock).not.toHaveBeenCalled();
    },
  );
});
