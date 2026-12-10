import { describe, expect, it } from 'vitest';
import { HeartbeatHistoryRecorder, type SnapshotRow } from '../heartbeat-history-recorder';
import type { HeartbeatHistoryRecord, HeartbeatHistoryWriterPort } from '../explorer.types';
import {
  assembleInsights,
  buildInsightsPipeline,
  findAnomalies,
  insightsWindowStart,
} from '../insights';
import { WatcherHeartbeatRegistry } from '../../self-protection/watcher-heartbeats';
import { toActionSource, toActionSummary } from '../../alerting/mongo/watchdog-dashboard-reader';
import type { AutoActionAuditRecord } from '../../auto-action/watchdog-actions-repository';

class FakeWriter implements HeartbeatHistoryWriterPort {
  readonly rows: HeartbeatHistoryRecord[] = [];
  async write(records: readonly HeartbeatHistoryRecord[]): Promise<void> {
    this.rows.push(...records);
  }
}

const at = (minutes: number): Date => new Date(Date.UTC(2026, 11, 6, 10, minutes, 0));

describe('HeartbeatHistoryRecorder', () => {
  it('writes the first sight, then only changes, then one sample every 5 minutes', async () => {
    const writer = new FakeWriter();
    let rows: SnapshotRow[] = [
      { domain: 'log', state: 'active', reason: null, message: 'ok' },
      { domain: 'nginx', state: 'idle', reason: 'starting', message: 'starting' },
    ];
    const recorder = new HeartbeatHistoryRecorder(writer, () => rows);

    expect(await recorder.tick(at(0))).toBe(2);
    expect(writer.rows.map((r) => r.trigger)).toEqual(['change', 'change']);

    expect(await recorder.tick(at(1))).toBe(0);

    rows = [
      { domain: 'log', state: 'silenced', reason: 'heartbeat-stale', message: 'stopped' },
      { domain: 'nginx', state: 'idle', reason: 'starting', message: 'starting' },
    ];
    expect(await recorder.tick(at(2))).toBe(1);
    expect(writer.rows.at(-1)).toMatchObject({
      domain: 'log',
      state: 'silenced',
      severity: 'critical',
      trigger: 'change',
    });

    // same state, different reason is a change too
    rows = [
      { domain: 'log', state: 'silenced', reason: 'never-reported', message: 'x' },
      { domain: 'nginx', state: 'idle', reason: 'starting', message: 'starting' },
    ];
    expect(await recorder.tick(at(3))).toBe(1);

    expect(await recorder.tick(at(4))).toBe(0);
    expect(await recorder.tick(at(5))).toBe(2);
    expect(writer.rows.slice(-2).map((r) => r.trigger)).toEqual(['sample', 'sample']);
    expect(await recorder.tick(at(9))).toBe(0);
    expect(await recorder.tick(at(10))).toBe(2);
  });
});

describe('watcher registry interval', () => {
  it('reports null before two heartbeats, then a smoothed interval in seconds', () => {
    const registry = new WatcherHeartbeatRegistry({ maxSilenceMs: 60_000 });
    expect(registry.getIntervalSeconds('log')).toBeNull();
    registry.recordHeartbeat('log', new Date(0));
    expect(registry.getIntervalSeconds('log')).toBeNull();
    registry.recordHeartbeat('log', new Date(5_000));
    expect(registry.getIntervalSeconds('log')).toBe(5);
    registry.recordHeartbeat('log', new Date(15_000));
    expect(registry.getIntervalSeconds('log')).toBe(6.5);
    expect(registry.snapshot(['log'])[0]?.intervalSeconds).toBe(6.5);
  });
});

describe('insights', () => {
  const now = new Date('2026-12-06T10:30:00.000Z');

  it('aligns the window to bucket boundaries', () => {
    expect(insightsWindowStart('24h', now).toISOString()).toBe('2026-12-05T11:00:00.000Z');
    expect(insightsWindowStart('30d', now).toISOString()).toBe('2026-11-07T00:00:00.000Z');
  });

  it('fills empty buckets and totals by class', () => {
    const result = assembleInsights('24h', now, {
      buckets: [
        { index: 23, severity: 'high', count: 4 },
        { index: 23, severity: 'low', count: 1 },
        { index: 0, severity: 'critical', count: 2 },
        { index: 99, severity: 'low', count: 7 },
        { index: 3, severity: 'bogus', count: 7 },
      ],
      topSources: Array.from({ length: 12 }, (_, i) => ({ value: `s${i}`, count: 12 - i })),
      topKinds: [],
      topDomains: [{ value: 'log', count: 3 }],
    });
    expect(result.timeline).toHaveLength(24);
    expect(result.timeline[23]).toMatchObject({ count: 5, bySeverity: { high: 4, low: 1 } });
    expect(result.totals).toEqual({
      events: 7,
      bySeverity: { low: 1, medium: 0, high: 4, critical: 2 },
    });
    expect(result.topSources).toHaveLength(10);
    expect(result.topDomains).toEqual([{ value: 'log', count: 3 }]);
  });

  it('flags only buckets above mean + 3 sigma', () => {
    const quiet = Array.from({ length: 24 }, (_, i) => ({
      bucketStart: `b${i}`,
      count: 1,
      bySeverity: { low: 1, medium: 0, high: 0, critical: 0 },
    }));
    expect(findAnomalies(quiet)).toEqual([]);
    const spiky = quiet.map((b, i) => (i === 10 ? { ...b, count: 60 } : b));
    const anomalies = findAnomalies(spiky);
    expect(anomalies).toHaveLength(1);
    expect(anomalies[0]).toMatchObject({ bucketStart: 'b10', count: 60 });
    expect(anomalies[0]?.score).toBeGreaterThan(3);
    expect(findAnomalies([])).toEqual([]);
  });

  it('builds one bounded aggregation', () => {
    const pipeline = buildInsightsPipeline('7d', now);
    expect(pipeline[0]).toEqual({ $match: { detectedAt: { $gte: '2026-11-29T12:00:00.000Z' } } });
    const facet = pipeline.at(-1)?.['$facet'] as Record<string, unknown[]>;
    expect(Object.keys(facet)).toEqual(['buckets', 'topSources', 'topKinds', 'topDomains']);
    expect(facet['topSources']).toContainEqual({ $limit: 10 });
  });

  it('never invents an "unknown" kind, which no event could be filtered by', () => {
    const pipeline = buildInsightsPipeline('24h', now);
    const facet = pipeline.at(-1)?.['$facet'] as Record<string, unknown[]>;
    expect(facet['topKinds']?.[0]).toEqual({
      $match: { 'rawEvidence.kind': { $type: 'string' } },
    });
    expect(JSON.stringify(pipeline)).not.toContain('unknown');
  });
});

describe('actions source and target', () => {
  const record = (extra: Record<string, unknown> = {}): AutoActionAuditRecord =>
    ({
      id: 'a1',
      actionId: 'a',
      findingId: 'f',
      domain: 'network',
      source: 'evt-source',
      actionType: 'ban-ip',
      target: '1.2.3.4',
      confidence: 1,
      correlatedDomains: [],
      correlatedEventIds: [],
      decidedAt: new Date('2026-12-06T10:00:00.000Z'),
      dryRun: false,
      status: 'executed',
      justification: 'banned',
      ...extra,
    }) as unknown as AutoActionAuditRecord;

  it('defaults to auto-action and carries the target', () => {
    expect(toActionSummary(record())).toMatchObject({ source: 'auto-action', target: '1.2.3.4' });
  });

  it('reads fail2ban and host rows, ignores unknown sources, nulls a missing target', () => {
    expect(toActionSource({ actionSource: 'fail2ban' })).toBe('fail2ban');
    expect(toActionSource({ actionSource: 'host' })).toBe('host');
    expect(toActionSource({ actionSource: 'root' })).toBe('auto-action');
    expect(toActionSummary(record({ target: '' })).target).toBeNull();
  });
});
