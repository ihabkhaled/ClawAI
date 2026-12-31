import { describe, expect, it } from 'vitest';

import type { WatchdogAlertRecordDocument } from '../../alerting/types/alerting.types';
import type { WatcherSnapshot } from '../../self-protection/watcher-heartbeats';
import type { OperationJob, OperationJobStatus } from '../job-status';
import { selectUrgent } from '../on-call';
import { gatherPostureFacts, type PostureReader } from '../posture/posture-facts';
import {
  parseMonth,
  readPosture,
  type PostureDeps,
  type PostureRecord,
} from '../posture/posture-month';
import { POSTURE_RULES, scorePosture, type PostureFacts } from '../posture/posture-score';
import { summariseWatcherStatus } from '../watcher-status';

const NOW = new Date('2026-12-11T10:00:00.000Z');
const HOUR = 3_600_000;

const none = { count: 0, examples: [] };
const facts = (over: Partial<PostureFacts> = {}): PostureFacts => ({
  ...(Object.fromEntries(POSTURE_RULES.map((rule) => [rule.id, none])) as unknown as PostureFacts),
  ...over,
});

const watcher = (domain: string, over: Partial<WatcherSnapshot> = {}): WatcherSnapshot => ({
  name: domain,
  domain,
  state: 'active',
  reason: null,
  message: 'ok',
  lastHeartbeatAt: NOW,
  intervalSeconds: 30,
  ...over,
});
const allJobs = (at: Date = NOW): Map<OperationJob, OperationJobStatus> =>
  new Map(
    (['exposure-check', 'deployment-markers', 'exploit-watch', 'metric-alerts'] as const).map(
      (job) => [job, { state: 'active', reason: null, message: 'ok', at }],
    ),
  );

describe('watcher status', () => {
  it('says everything is reporting only when every watcher and job is', () => {
    const status = summariseWatcherStatus([watcher('log')], allJobs(), NOW, HOUR);
    expect(status).toMatchObject({ allReporting: true, total: 5, reporting: 5, problems: [] });
  });

  it('names the ones that are not, silent first', () => {
    const status = summariseWatcherStatus(
      [
        watcher('mcp', { state: 'idle', reason: 'feed-unreachable' }),
        watcher('log', { state: 'silenced', reason: 'heartbeat-stale' }),
      ],
      allJobs(),
      NOW,
      HOUR,
    );
    expect(status.allReporting).toBe(false);
    expect(status.problems.map((row) => [row.name, row.state])).toEqual([
      ['log', 'silenced'],
      ['mcp', 'idle'],
    ]);
  });

  it('calls a job silent when it stopped or never ran, but not while starting', () => {
    const stale = summariseWatcherStatus(
      [],
      allJobs(new Date(NOW.getTime() - 48 * HOUR)),
      NOW,
      HOUR,
    );
    expect(stale.problems.map((row) => row.reason)).toEqual([
      'heartbeat-stale',
      'heartbeat-stale',
      'heartbeat-stale',
      'heartbeat-stale',
    ]);
    expect(summariseWatcherStatus([], new Map(), NOW, HOUR).problems[0]?.state).toBe('silenced');
    expect(summariseWatcherStatus([], new Map(), NOW, 1_000).problems[0]?.reason).toBe('starting');
  });
});

describe('posture score', () => {
  it('is 100 with nothing wrong', () => {
    expect(scorePosture(facts())).toEqual({ score: 100, deductions: [] });
  });

  it('explains every point lost', () => {
    const result = scorePosture(
      facts({
        'urgent-alert-open': { count: 2, examples: ['a', 'b'] },
        'exposure-critical': { count: 1, examples: ['port open'] },
      }),
    );
    expect(result.score).toBe(75);
    expect(result.deductions.map((d) => [d.rule, d.points])).toEqual([
      ['exposure-critical', 15],
      ['urgent-alert-open', 10],
    ]);
    expect(result.deductions.reduce((sum, d) => sum + d.points, 0)).toBe(100 - result.score);
  });

  it('caps each rule and never goes below zero', () => {
    expect(scorePosture(facts({ 'old-alert-open': { count: 500, examples: [] } })).score).toBe(90);
    const everything = Object.fromEntries(
      POSTURE_RULES.map((rule) => [rule.id, { count: 100, examples: [] }]),
    ) as unknown as PostureFacts;
    expect(scorePosture(everything).score).toBe(0);
  });
});

describe('posture facts', () => {
  const reader: PostureReader = {
    succeededAttacks: async () => none,
    urgentOpenAlerts: async () => none,
    oldOpenAlerts: async () => none,
  };

  it('counts blind and silent watchers, exposure issues and affected CVEs', async () => {
    const result = await gatherPostureFacts(
      reader,
      {
        watchers: summariseWatcherStatus(
          [
            watcher('log', { state: 'silenced' }),
            watcher('mcp', { state: 'idle', reason: 'feed-unreachable' }),
            watcher('host', { state: 'idle', reason: 'starting' }),
          ],
          allJobs(),
          NOW,
          HOUR,
        ),
        exposure: null,
        probedCves: [
          {
            cve: 'CVE-X',
            probeName: 'p',
            requests: 1,
            served: 0,
            lastSeenAt: '',
            verdict: 'affected',
            product: 'Vite',
            running: '6.2.0',
          },
        ],
      },
      NOW,
      NOW,
      NOW,
    );
    expect(result['watcher-silent'].count).toBe(1);
    expect(result['watcher-blind'].count).toBe(1);
    expect(result['exposure-not-checked'].count).toBe(1);
    expect(result['probed-weakness-affected'].count).toBe(1);
  });
});

describe('posture by month', () => {
  function deps(): PostureDeps & { saved: Map<string, PostureRecord> } {
    const saved = new Map<string, PostureRecord>();
    return {
      saved,
      reader: {
        succeededAttacks: async () => ({ count: 1, examples: ['password=hunter2'] }),
        urgentOpenAlerts: async () => none,
        oldOpenAlerts: async () => none,
      },
      store: {
        load: async (month) => saved.get(month) ?? null,
        save: async (record) => {
          saved.set(record.month, record);
        },
        history: async () => [...saved.values()].map(({ month, score }) => ({ month, score })),
      },
      state: async () => ({
        watchers: summariseWatcherStatus([], allJobs(), NOW, HOUR),
        exposure: null,
        probedCves: [],
      }),
    };
  }

  it('scores the running month and keeps it', async () => {
    const posture = deps();
    const view = await readPosture(posture, '2026-12', NOW);
    expect(view.isCurrent).toBe(true);
    expect(view.record?.score).toBe(80);
    expect(posture.saved.has('2026-12')).toBe(true);
  });

  it('never invents a score for a month nobody recorded', async () => {
    const view = await readPosture(deps(), '2026-01', NOW);
    expect(view).toMatchObject({ isCurrent: false, record: null });
  });

  it('accepts only a real month', () => {
    expect(parseMonth(null, NOW)).toBe('2026-12');
    expect(parseMonth('2026-02', NOW)).toBe('2026-02');
    for (const bad of ['2026-13', '2026-1', '$where', '2026-12-01']) {
      expect(() => parseMonth(bad, NOW)).toThrow(/month must look like/);
    }
  });
});

describe('on call: only what needs action', () => {
  const alert = (id: string, seen: Date): WatchdogAlertRecordDocument =>
    ({
      _id: id,
      findingId: id,
      severity: 'high',
      explanation: id,
      acknowledged: false,
      createdAt: seen,
      lastSeenAt: seen,
    }) as WatchdogAlertRecordDocument;
  const earlier = new Date(NOW.getTime() - 2 * HOUR);

  it('leaves out snoozed and resolved alerts', () => {
    const result = selectUrgent(
      [alert('open', earlier), alert('snoozed', earlier), alert('resolved', earlier)],
      [
        {
          _id: 'snoozed',
          snooze: { until: new Date(NOW.getTime() + HOUR), at: NOW, authorId: 'a' },
        },
        {
          _id: 'resolved',
          resolution: {
            resolution: 'handled' as never,
            reason: 'r',
            authorId: 'a',
            at: NOW,
            kind: 'k',
            pattern: null,
          },
        },
      ],
      NOW,
    );
    expect(result.alerts.map((row) => row.id)).toEqual(['open']);
    expect(result.total).toBe(1);
  });

  it('shows at most 30 and counts the rest', () => {
    const many = Array.from({ length: 45 }, (_, index) => alert(`a${index}`, earlier));
    const result = selectUrgent(many, [], NOW);
    expect(result.alerts).toHaveLength(30);
    expect(result.total).toBe(45);
  });
});
