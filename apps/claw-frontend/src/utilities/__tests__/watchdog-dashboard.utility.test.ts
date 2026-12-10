import { describe, expect, it } from 'vitest';

import { WatchdogSelfTestStatus } from '@/enums/watchdog-self-test-status.enum';
import {
  buildWatchdogFamilyRows,
  buildWatchdogFunnelSteps,
  buildWatchdogHourCells,
  getWatchdogSelfTestStatus,
  normaliseWatchdogDashboard,
} from '@/utilities/watchdog-dashboard.utility';

const answer = {
  window: '24h',
  funnel: { attackRequests: 200, refusedAtEdge: 150, reachedApp: 50, served: 1 },
  topAttackers: [],
  families: { names: [], timeline: [] },
  hourOfDay: [3],
  needsAttention: [],
  timeToAcknowledge: { medianMinutes: null, count: 0 },
  selfTest: { lastOkAt: null, lastFailedAt: null, logToAlertSeconds: null },
};

describe('normaliseWatchdogDashboard', () => {
  it('pads the hours to a full day', () => {
    const { hourOfDay } = normaliseWatchdogDashboard(answer);
    expect(hourOfDay).toHaveLength(24);
    expect(hourOfDay.slice(0, 2)).toEqual([3, 0]);
  });

  it.each(['funnel', 'needsAttention', 'topAttackers', 'families', 'selfTest'])(
    'refuses an answer without %s instead of showing it as quiet',
    (part) => {
      expect(() => normaliseWatchdogDashboard({ ...answer, [part]: undefined })).toThrow();
    },
  );

  it('refuses a funnel number that is not a number', () => {
    expect(() =>
      normaliseWatchdogDashboard({ ...answer, funnel: { ...answer.funnel, served: null } }),
    ).toThrow();
  });
});

describe('dashboard figures', () => {
  it('gives each funnel step its share of the attack requests', () => {
    expect(buildWatchdogFunnelSteps(answer.funnel).map((step) => step.percent)).toEqual([
      100, 75, 25, 1,
    ]);
  });

  it('shows zero shares when there were no attack requests', () => {
    const empty = { attackRequests: 0, refusedAtEdge: 0, reachedApp: 0, served: 0 };
    expect(buildWatchdogFunnelSteps(empty).every((step) => step.percent === 0)).toBe(true);
  });

  it('puts the busiest family first, on one shared scale', () => {
    const rows = buildWatchdogFamilyRows({
      names: ['small', 'big'],
      timeline: [{ bucketStart: '2026-12-09T00:00:00.000Z', counts: { small: 1, big: 4 } }],
    });
    expect(rows.map((row) => [row.name, row.total, row.points[0]?.percent])).toEqual([
      ['big', 4, 100],
      ['small', 1, 25],
    ]);
  });

  it('never shades a busy hour like an empty one', () => {
    expect(buildWatchdogHourCells([0, 1, 1000]).map((cell) => cell.level)).toEqual([0, 1, 4]);
  });

  it.each([
    [null, null, WatchdogSelfTestStatus.NEVER],
    ['2026-12-09T10:00:00Z', null, WatchdogSelfTestStatus.PASSED],
    [null, '2026-12-09T10:00:00Z', WatchdogSelfTestStatus.FAILED],
    ['2026-12-09T10:00:00Z', '2026-12-09T11:00:00Z', WatchdogSelfTestStatus.FAILED],
    ['2026-12-09T12:00:00Z', '2026-12-09T11:00:00Z', WatchdogSelfTestStatus.PASSED],
    ['garbage', '2026-12-09T11:00:00Z', WatchdogSelfTestStatus.FAILED],
  ])('self-test: ok %s, failed %s', (lastOkAt, lastFailedAt, status) => {
    expect(getWatchdogSelfTestStatus({ lastOkAt, lastFailedAt, logToAlertSeconds: null })).toBe(
      status,
    );
  });
});
