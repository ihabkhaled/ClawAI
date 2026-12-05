import { describe, expect, it } from 'vitest';

import { WatchdogDomain } from '@/enums/watchdog-domain.enum';
import { WatchdogHeartbeatStatus } from '@/enums/watchdog-heartbeat-status.enum';
import {
  buildWatchdogHeartbeatRows,
  resolveWatchdogHeartbeatStatus,
} from '@/utilities/watchdog-heartbeat.utility';

const NOW = new Date('2026-12-05T12:00:00.000Z').getTime();

describe('resolveWatchdogHeartbeatStatus', () => {
  it('is UNKNOWN when never seen', () => {
    expect(resolveWatchdogHeartbeatStatus(null, NOW)).toBe(WatchdogHeartbeatStatus.UNKNOWN);
  });

  it('is UNKNOWN for an unparsable timestamp', () => {
    expect(resolveWatchdogHeartbeatStatus('not-a-date', NOW)).toBe(WatchdogHeartbeatStatus.UNKNOWN);
  });

  it('is GREEN right at the moment of the heartbeat', () => {
    expect(resolveWatchdogHeartbeatStatus(new Date(NOW).toISOString(), NOW)).toBe(
      WatchdogHeartbeatStatus.GREEN,
    );
  });

  it('is GREEN just inside the stale threshold', () => {
    const lastSeenAt = new Date(NOW - 4 * 60_000).toISOString();
    expect(resolveWatchdogHeartbeatStatus(lastSeenAt, NOW)).toBe(WatchdogHeartbeatStatus.GREEN);
  });

  it('is STALE just past the stale threshold', () => {
    const lastSeenAt = new Date(NOW - 6 * 60_000).toISOString();
    expect(resolveWatchdogHeartbeatStatus(lastSeenAt, NOW)).toBe(WatchdogHeartbeatStatus.STALE);
  });

  it('is STALE right at the dead threshold', () => {
    const lastSeenAt = new Date(NOW - 15 * 60_000).toISOString();
    expect(resolveWatchdogHeartbeatStatus(lastSeenAt, NOW)).toBe(WatchdogHeartbeatStatus.STALE);
  });

  it('is DEAD past the dead threshold', () => {
    const lastSeenAt = new Date(NOW - 16 * 60_000).toISOString();
    expect(resolveWatchdogHeartbeatStatus(lastSeenAt, NOW)).toBe(WatchdogHeartbeatStatus.DEAD);
  });

  it('is GREEN for a clock-skewed future timestamp, never DEAD', () => {
    const lastSeenAt = new Date(NOW + 60_000).toISOString();
    expect(resolveWatchdogHeartbeatStatus(lastSeenAt, NOW)).toBe(WatchdogHeartbeatStatus.GREEN);
  });
});

describe('buildWatchdogHeartbeatRows', () => {
  it('returns one row per known domain, in the fixed display order', () => {
    const rows = buildWatchdogHeartbeatRows([], NOW);
    expect(rows.map((row) => row.domain)).toEqual([
      WatchdogDomain.LOG,
      WatchdogDomain.NETWORK,
      WatchdogDomain.NGINX,
      WatchdogDomain.CONTAINER,
      WatchdogDomain.MCP,
      WatchdogDomain.DB_POSTGRES,
      WatchdogDomain.DB_REDIS,
      WatchdogDomain.DB_MONGO,
      WatchdogDomain.CERT,
      WatchdogDomain.VULN,
    ]);
    expect(rows.every((row) => row.status === WatchdogHeartbeatStatus.UNKNOWN)).toBe(true);
  });

  it('a domain the server never mentions still renders, as UNKNOWN', () => {
    const rows = buildWatchdogHeartbeatRows(
      [{ domain: WatchdogDomain.LOG, lastSeenAt: new Date(NOW).toISOString() }],
      NOW,
    );
    const nginxRow = rows.find((row) => row.domain === WatchdogDomain.NGINX);
    expect(nginxRow).toEqual({
      domain: WatchdogDomain.NGINX,
      lastSeenAt: null,
      status: WatchdogHeartbeatStatus.UNKNOWN,
    });
    const logRow = rows.find((row) => row.domain === WatchdogDomain.LOG);
    expect(logRow?.status).toBe(WatchdogHeartbeatStatus.GREEN);
  });

  it('a dead watcher is reported dead, not folded into unknown', () => {
    const rows = buildWatchdogHeartbeatRows(
      [{ domain: WatchdogDomain.CERT, lastSeenAt: new Date(NOW - 20 * 60_000).toISOString() }],
      NOW,
    );
    const certRow = rows.find((row) => row.domain === WatchdogDomain.CERT);
    expect(certRow?.status).toBe(WatchdogHeartbeatStatus.DEAD);
  });
});
