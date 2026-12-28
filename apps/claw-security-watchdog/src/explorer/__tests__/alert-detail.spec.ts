import { describe, expect, it } from 'vitest';
import { matchWatchdogAlertsRoute } from '../../alerting/http/match-route.utility';
import { assembleAlertDetail, toEvidenceView, toQueryView, toTimelineEntry } from '../alert-detail';
import type { AlertSearchItem, ExplorerEventItem } from '../explorer.types';

const ID = '0b6f3a1e-1111-4222-8333-444455556666';

const alert = {
  id: ID,
  explanation: 'Path-traversal attempt refused at the edge',
  source: '192.0.2.7',
  kind: 'attack-signature',
  verdict: 'attack',
  outcome: 'refused-at-edge',
} as unknown as AlertSearchItem;

const rawEvidence = {
  filePath: '/logs/access.log',
  kind: 'attack-signature',
  outcome: 'refused-at-edge',
  evidence: {
    method: 'GET',
    path: '/@fs/etc/passwd',
    status: 404,
    bytesSent: 146,
    userAgent: 'Mozilla/5.0',
    referer: '-',
    line: 'GET /x?token=abc123secretvalue',
    matches: [{ category: 'path-traversal', part: 'path', pattern: 'x' }, { category: 1 }],
    priorSuccess: { signedInAt: '2026-12-10T02:20:00.000Z', adminAccessAt: null },
  },
};

describe('the alert detail', () => {
  it('answers who, what, outcome, context and what to check', () => {
    const detail = assembleAlertDetail(alert, rawEvidence, {
      relatedAlerts: 3,
      relatedEvents: 4,
      bans: [],
    });
    expect(detail.evidence).toMatchObject({
      path: '/@fs/etc/passwd',
      status: 404,
      bytesSent: 146,
      logFile: '/logs/access.log',
    });
    expect(detail.evidence?.matches).toHaveLength(1);
    expect(detail.context).toMatchObject({
      windowHours: 24,
      relatedAlerts: 3,
      signedInAt: '2026-12-10T02:20:00.000Z',
      adminAccessAt: null,
    });
    expect(detail.guidance?.check).toBeTruthy();
  });

  it('redacts a secret an old event stored', () => {
    expect(JSON.stringify(toEvidenceView(rawEvidence))).not.toContain('abc123secretvalue');
  });

  it.each([undefined, null, {}, { evidence: 'text' }, { kind: 'disk-full' }])(
    'has no evidence, and does not fail, for %j',
    (raw) => {
      const detail = assembleAlertDetail(alert, raw, {
        relatedAlerts: 0,
        relatedEvents: 0,
        bans: [],
      });
      expect(detail.evidence).toBeNull();
    },
  );

  it('is routed by id and never mistakes the search route for an id', () => {
    expect(matchWatchdogAlertsRoute('GET', `/api/admin/watchdog/alerts/${ID}`)).toEqual({
      kind: 'alert-detail',
      id: ID,
    });
    expect(matchWatchdogAlertsRoute('GET', '/api/admin/watchdog/alerts/search')).toEqual({
      kind: 'alerts-search',
    });
    expect(matchWatchdogAlertsRoute('POST', `/api/admin/watchdog/alerts/${ID}`)).toBeNull();
  });
});

describe('edge facts and scanner tag', () => {
  it('returns request id, upstream, host and the scanning tool when they were stored', () => {
    const view = toEvidenceView({
      evidence: {
        path: '/.env',
        requestId: 'abc123',
        upstream: '172.18.0.5:3000',
        host: 'claw.local',
        scanner: 'Nuclei',
      },
    });
    expect(view).toMatchObject({
      requestId: 'abc123',
      upstream: '172.18.0.5:3000',
      host: 'claw.local',
      scanner: 'Nuclei',
    });
  });

  it('leaves them out for an older line', () => {
    const view = toEvidenceView({ evidence: { path: '/x', host: 7 } });
    for (const key of ['requestId', 'upstream', 'host', 'scanner']) {
      expect(view).not.toHaveProperty(key);
    }
  });
});

describe('the caught database query', () => {
  it('is read from a database alert', () => {
    expect(
      toQueryView({
        database: 'claw_auth',
        normalizedQuery: "SELECT * FROM users WHERE id = '?' OR 1=1",
        matchedPatterns: ['tautology', 7],
      }),
    ).toEqual({
      database: 'claw_auth',
      statement: "SELECT * FROM users WHERE id = '?' OR 1=1",
      matchedPatterns: ['tautology'],
    });
  });

  it('is null for an alert that caught no query', () => {
    expect(toQueryView({ evidence: { path: '/x' } })).toBeNull();
  });
});

describe('the source timeline entry', () => {
  const event = {
    id: 'e1',
    detectedAt: '2026-12-10T02:21:00.000Z',
    domain: 'edge',
    source: '192.0.2.7',
    kind: 'attack-signature',
    severity: 'high',
    rawSeverity: 'high',
    verdict: 'attack',
    outcome: 'refused-at-edge',
    summary: 'Path-traversal attempt refused at the edge',
    evidence: { evidence: { line: 'GET /@fs/etc/passwd HTTP/1.1' } },
  } as unknown as ExplorerEventItem;

  it('passes the time, domain, severity and summary through', () => {
    expect(toTimelineEntry(event)).toEqual({
      at: '2026-12-10T02:21:00.000Z',
      domain: 'edge',
      severity: 'high',
      summary: 'Path-traversal attempt refused at the edge',
      line: 'GET /@fs/etc/passwd HTTP/1.1',
    });
  });

  it('falls back to the caught query, then to null, for the line', () => {
    const queryOnly = {
      ...event,
      evidence: { normalizedQuery: 'SELECT 1' },
    } as unknown as ExplorerEventItem;
    expect(toTimelineEntry(queryOnly).line).toBe('SELECT 1');
    const none = { ...event, evidence: {} } as unknown as ExplorerEventItem;
    expect(toTimelineEntry(none).line).toBeNull();
  });

  it('redacts a secret an old event stored', () => {
    const leaky = {
      ...event,
      evidence: { evidence: { line: 'GET /x?token=abc123secretvalue' } },
    } as unknown as ExplorerEventItem;
    expect(JSON.stringify(toTimelineEntry(leaky))).not.toContain('abc123secretvalue');
  });
});
