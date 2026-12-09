import { describe, expect, it } from 'vitest';

import { WatchdogDomain } from '@/enums/watchdog-domain.enum';
import { WatchdogHeartbeatStatus } from '@/enums/watchdog-heartbeat-status.enum';
import {
  buildWatchdogHeartbeatRows,
  getWatchdogNotMonitoringRows,
  resolveWatchdogHeartbeatStatus,
} from '@/utilities/watchdog-heartbeat.utility';

describe('resolveWatchdogHeartbeatStatus', () => {
  it.each([
    ['ACTIVE', WatchdogHeartbeatStatus.ACTIVE],
    ['IDLE', WatchdogHeartbeatStatus.IDLE],
    ['SILENCED', WatchdogHeartbeatStatus.SILENCED],
    ['active', WatchdogHeartbeatStatus.ACTIVE],
  ])('maps the service state %s to its status', (state, expected) => {
    expect(resolveWatchdogHeartbeatStatus(state)).toBe(expected);
  });

  it('is UNKNOWN for a missing or unrecognised state, never healthy', () => {
    expect(resolveWatchdogHeartbeatStatus(null)).toBe(WatchdogHeartbeatStatus.UNKNOWN);
    expect(resolveWatchdogHeartbeatStatus(undefined)).toBe(WatchdogHeartbeatStatus.UNKNOWN);
    expect(resolveWatchdogHeartbeatStatus('whatever')).toBe(WatchdogHeartbeatStatus.UNKNOWN);
  });

  it('does not depend on how old the last event is: a quiet active watcher stays active', () => {
    const [row] = buildWatchdogHeartbeatRows([
      {
        domain: WatchdogDomain.LOG,
        state: 'ACTIVE',
        reason: null,
        message: 'ok',
        lastHeartbeatAt: new Date().toISOString(),
        lastEventAt: '2020-01-01T00:00:00.000Z',
      },
    ]);
    expect(row?.status).toBe(WatchdogHeartbeatStatus.ACTIVE);
  });
});

describe('buildWatchdogHeartbeatRows', () => {
  it('returns one row per known domain, in the fixed display order', () => {
    const rows = buildWatchdogHeartbeatRows([]);
    expect(rows.map((row) => row.domain)).toEqual([
      WatchdogDomain.LOG,
      WatchdogDomain.NETWORK,
      WatchdogDomain.NGINX,
      WatchdogDomain.CONTAINER,
      WatchdogDomain.MCP,
      WatchdogDomain.FAIL2BAN,
      WatchdogDomain.HOST,
      WatchdogDomain.DB_POSTGRES,
      WatchdogDomain.DB_REDIS,
      WatchdogDomain.DB_MONGO,
      WatchdogDomain.CERT,
      WatchdogDomain.VULN,
    ]);
    expect(rows.every((row) => row.status === WatchdogHeartbeatStatus.UNKNOWN)).toBe(true);
  });

  it('carries reason, message and heartbeat time through, and fills a missing domain as UNKNOWN', () => {
    const rows = buildWatchdogHeartbeatRows([
      {
        domain: WatchdogDomain.CONTAINER,
        state: 'IDLE',
        reason: 'docker-unreachable',
        message: 'Docker is not reachable.',
        lastHeartbeatAt: '2026-12-05T11:59:00.000Z',
        lastEventAt: null,
      },
    ]);
    expect(rows.find((row) => row.domain === WatchdogDomain.CONTAINER)).toEqual({
      domain: WatchdogDomain.CONTAINER,
      status: WatchdogHeartbeatStatus.IDLE,
      reason: 'docker-unreachable',
      message: 'Docker is not reachable.',
      lastHeartbeatAt: '2026-12-05T11:59:00.000Z',
      severity: null,
      intervalSeconds: null,
    });
    expect(rows.find((row) => row.domain === WatchdogDomain.NGINX)).toEqual({
      domain: WatchdogDomain.NGINX,
      status: WatchdogHeartbeatStatus.UNKNOWN,
      reason: null,
      message: '',
      lastHeartbeatAt: null,
      severity: null,
      intervalSeconds: null,
    });
  });

  it('getWatchdogNotMonitoringRows keeps every domain that is not active', () => {
    const rows = buildWatchdogHeartbeatRows([
      {
        domain: WatchdogDomain.LOG,
        state: 'ACTIVE',
        reason: null,
        message: '',
        lastHeartbeatAt: null,
        lastEventAt: null,
      },
      {
        domain: WatchdogDomain.CERT,
        state: 'SILENCED',
        reason: 'heartbeat-stale',
        message: 'Stopped reporting.',
        lastHeartbeatAt: null,
        lastEventAt: null,
      },
    ]);
    const notMonitoring = getWatchdogNotMonitoringRows(rows);
    expect(notMonitoring).toHaveLength(11);
    expect(notMonitoring.some((row) => row.domain === WatchdogDomain.LOG)).toBe(false);
    expect(notMonitoring.some((row) => row.domain === WatchdogDomain.CERT)).toBe(true);
  });
});
