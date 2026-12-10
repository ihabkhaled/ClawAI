import { describe, expect, it } from 'vitest';
import { buildAlertsPipeline } from '../../explorer/alerts-query';
import { buildEventsMatch, buildEventsRowsPipeline } from '../../explorer/events-query';
import { parseAlertsQuery, parseEventsQuery } from '../../explorer/query-params';
import type { WatchdogEvent } from '../types/alerting.types';
import {
  renderDigestEmail,
  renderImmediateAlertEmail,
} from '../utilities/alert-email-copy.utility';
import { eventDedupeKey, toEventAlertInput } from '../utilities/alert-record-mapper.utility';

function requestEvent(outcome: string, summary: string, path = '/@fs/etc/passwd'): WatchdogEvent {
  return {
    id: `id-${summary}`,
    domain: 'log',
    severity: outcome === 'served' ? 'confirmed-threat' : 'suspicious',
    source: '192.0.2.7',
    detectedAt: '2026-12-10T02:26:37.000Z',
    summary,
    rawEvidence: {
      kind: outcome === 'served' ? 'attack-served' : 'attack-signature',
      outcome,
      evidence: { method: 'GET', path },
    },
  };
}

describe('alerts keyed on what the server answered', () => {
  it('folds the same request whatever its size or status text', () => {
    expect(eventDedupeKey(requestEvent('refused-at-edge', 'refused (404, 146 bytes)'))).toBe(
      eventDedupeKey(requestEvent('rate-limited', 'rate-limited (429, 90 bytes)')),
    );
  });

  it.each(['served', 'server-error', 'unknown'])(
    'never folds a %s request into the refused alert',
    (outcome) => {
      expect(eventDedupeKey(requestEvent(outcome, 'x'))).not.toBe(
        eventDedupeKey(requestEvent('refused-at-edge', 'x')),
      );
    },
  );

  it('keeps two paths apart', () => {
    expect(eventDedupeKey(requestEvent('refused', 'x', '/a'))).not.toBe(
      eventDedupeKey(requestEvent('refused', 'x', '/b')),
    );
  });

  it('keys an event with no outcome on its summary, as before', () => {
    const disk = (summary: string): WatchdogEvent => ({
      ...requestEvent('refused', summary),
      rawEvidence: { kind: 'disk-full' },
    });
    expect(eventDedupeKey(disk('a'))).not.toBe(eventDedupeKey(disk('b')));
    expect(toEventAlertInput(disk('a'))).not.toHaveProperty('outcome');
  });

  it('records the outcome and starts its count', () => {
    expect(toEventAlertInput(requestEvent('served', 'x'))).toMatchObject({
      outcome: 'served',
      outcomeCounts: { served: 1 },
      severity: 'high',
      kind: 'attack-served',
    });
  });

  it('ignores an outcome that is not on the list', () => {
    expect(toEventAlertInput(requestEvent('$where', 'x'))).not.toHaveProperty('outcome');
  });
});

const emailAlert = {
  recommendedAction: 'alert' as const,
  severity: 'high' as const,
  confidence: 1,
  domain: 'log',
  source: '192.0.2.7',
  detectedAt: new Date('2026-12-10T02:26:37.000Z'),
};

describe('the alert email', () => {
  it('says in the subject that an attack was served, and what to check', () => {
    const mail = renderImmediateAlertEmail(
      { ...emailAlert, explanation: 'x', kind: 'attack-served', outcome: 'served' },
      'https://example.test/dash',
    );
    expect(mail.subject).toContain('ATTACK SERVED');
    expect(mail.text).toContain('Outcome: Served.');
    expect(mail.text).toContain('Verdict: incident');
    expect(mail.text).toContain('What to check:');
  });

  it('says when it was refused', () => {
    const mail = renderImmediateAlertEmail(
      { ...emailAlert, explanation: 'x', kind: 'attack-signature', outcome: 'refused-at-edge' },
      'https://example.test/dash',
    );
    expect(mail.subject).toContain('(refused at the edge)');
    expect(mail.subject).not.toContain('SERVED');
  });

  it('escapes hostile request text', () => {
    const mail = renderImmediateAlertEmail(
      { ...emailAlert, explanation: '<img src=x onerror=alert(1)>', outcome: 'refused' },
      'https://example.test/dash',
    );
    expect(mail.html).not.toContain('<img');
  });

  it('opens the digest with what got through', () => {
    const mail = renderDigestEmail(
      [
        { ...emailAlert, findingId: 'a', explanation: 'x', outcome: 'refused-at-edge' },
        { ...emailAlert, findingId: 'b', explanation: 'y', outcome: 'unknown' },
      ],
      'https://example.test/dash',
    );
    expect(mail.text).toContain('1 got nothing back, 0 served, 1 need review');
  });
});

describe('filtering by outcome', () => {
  it('filters events, alerts and exports', () => {
    const events = parseEventsQuery(new URLSearchParams('outcome=served,unknown'));
    expect(buildEventsRowsPipeline(events, 10)).toContainEqual({
      $match: { _outcome: { $in: ['served', 'unknown'] } },
    });
    expect(buildEventsMatch(events)).toEqual({});
    const alerts = parseAlertsQuery(new URLSearchParams('outcome=served'));
    expect(JSON.stringify(buildAlertsPipeline(alerts))).toContain('"outcome":{"$in":["served"]}');
  });

  it('refuses a value that is not an outcome', () => {
    expect(() => parseEventsQuery(new URLSearchParams('outcome=$where'))).toThrow();
  });
});
