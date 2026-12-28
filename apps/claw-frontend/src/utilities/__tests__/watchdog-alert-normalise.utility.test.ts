import { describe, expect, it } from 'vitest';

import { normaliseWatchdogAlertDetail } from '@/utilities/watchdog-alert-normalise.utility';

const ALERT = { id: 'a1', domain: 'db-postgres', severity: 'MEDIUM' };

describe('normaliseWatchdogAlertDetail', () => {
  it('keeps the caught query and the source timeline', () => {
    const detail = normaliseWatchdogAlertDetail({
      alert: ALERT,
      query: { database: 'db', statement: 'SELECT 1', matchedPatterns: ['pg-catalog-probe', 5] },
      timeline: [{ at: '2026-01-01', domain: 'nginx', severity: 'low', summary: 's' }],
    });
    expect(detail.query).toEqual({
      database: 'db',
      statement: 'SELECT 1',
      matchedPatterns: ['pg-catalog-probe'],
    });
    expect(detail.timeline).toEqual([
      { at: '2026-01-01', domain: 'nginx', severity: 'low', summary: 's', line: null },
    ]);
  });

  it('gives no query and an empty timeline when the service sends none', () => {
    const detail = normaliseWatchdogAlertDetail({ alert: ALERT, query: { statement: '' } });
    expect(detail.query).toBeNull();
    expect(detail.timeline).toEqual([]);
  });

  it('refuses an answer without an alert', () => {
    expect(() => normaliseWatchdogAlertDetail({})).toThrow('watchdog-alert-detail-malformed');
  });
});
