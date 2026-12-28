import { beforeEach, describe, expect, it, vi } from 'vitest';

import { emitWatchdogEvent } from '../../../shared/event-bus';
import { FakePostgresMetadataDataSource } from '../data-source';
import { PostgresLiveDataSource } from '../live-data-source';
import { DbPostgresWatcher } from '../watcher';

vi.mock('../../../shared/event-bus', () => ({ emitWatchdogEvent: vi.fn() }));

const rows: Record<string, string>[] = [];
vi.mock('../pg-wire', () => ({
  PgConnection: class {
    connect(): Promise<void> {
      return Promise.resolve();
    }
    query(): Promise<Record<string, string>[]> {
      return Promise.resolve(rows);
    }
    close(): void {}
  },
}));

const DUMP_QUERY = 'SELECT classid FROM pg_depend UNION ALL SELECT classid FROM pg_depend';

function activity(pid: string, applicationName: string, clientPort: string | null) {
  return {
    pid,
    datname: 'claw_live',
    query: DUMP_QUERY,
    query_start: '2026-12-28 19:04:08',
    application_name: applicationName,
    client_port: clientPort,
  } as unknown as Record<string, string>;
}

describe('our own backup is not an injection', () => {
  beforeEach(() => {
    vi.mocked(emitWatchdogEvent).mockClear();
    rows.length = 0;
  });

  it('marks only a pg_dump session on the local socket as the backup', async () => {
    rows.push(
      activity('1', 'pg_dump', '-1'),
      activity('2', 'pg_dump', '51000'),
      activity('3', '', '-1'),
      activity('4', 'pg_dump', null),
    );
    const source = new PostgresLiveDataSource([
      { label: 'pg-live', host: 'pg-live', port: 5432, user: 'u', password: '', database: 'd' },
    ]);

    const events = await source.pollQueryEvents();

    expect(events.map((event) => event.ownBackup)).toEqual([true, false, false, false]);
  });

  it('raises nothing for the backup and still raises for anyone else', async () => {
    const dataSource = new FakePostgresMetadataDataSource();
    const watcher = new DbPostgresWatcher({ dataSource });
    const event = { timestamp: new Date(), database: 'pg-live', normalizedQuery: DUMP_QUERY };

    dataSource.queueQueryEvents([{ ...event, ownBackup: true }]);
    await watcher.tick();
    expect(emitWatchdogEvent).not.toHaveBeenCalled();

    dataSource.queueQueryEvents([{ ...event, ownBackup: false }]);
    await watcher.tick();
    expect(emitWatchdogEvent).toHaveBeenCalledTimes(1);
  });
});
