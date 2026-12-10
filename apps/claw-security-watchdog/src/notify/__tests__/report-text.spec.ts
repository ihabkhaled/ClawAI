import { describe, expect, it } from 'vitest';
import type { WatchdogAlertSummary } from '../../alerting/types/alerting.types';

import {
  renderDigestEmail,
  renderReportEmail,
} from '../../alerting/utilities/alert-email-copy.utility';
import { headline, noiseLine, weeklyReport } from '../report-text';
import { safeText } from '../safe-text';
import { periodStats } from './support/fake-notify-store';

function noisy(
  sources: string[],
  requests: number,
  sourceCount = sources.length,
): WatchdogAlertSummary {
  return {
    findingId: 'n',
    explanation: 'noise-detail',
    confidence: 0.5,
    domain: 'log',
    source: sources[0] ?? null,
    detectedAt: null,
    outcome: 'refused-at-edge',
    campaign: {
      family: 'scan',
      noise: true,
      requests,
      paths: [],
      sources,
      sourceCount,
      startedAt: new Date(0),
      lastAt: new Date(0),
    },
  } as unknown as WatchdogAlertSummary;
}

describe('headline', () => {
  it('says all refused only when nothing was served or needs review', () => {
    expect(headline(periodStats())).toBe(
      '212 attack requests from 19 addresses, all refused. 0 served. 3 addresses banned.',
    );
    expect(headline(periodStats({ served: 1, needsReview: 2 }))).toBe(
      '212 attack requests from 19 addresses, 209 refused, 2 to review. 1 served. 3 addresses banned.',
    );
    expect(headline(periodStats({ attackRequests: 0, addresses: 0, banned: 1 }))).toBe(
      '0 attack requests. 0 served. 1 address banned.',
    );
  });
});

describe('noise campaigns', () => {
  it('collapse into one line, counting each address once and the unlisted ones too', () => {
    const alerts = [noisy(['192.0.2.1', '192.0.2.2'], 400), noisy(['192.0.2.2'], 12, 36)];
    expect(noiseLine(alerts)).toBe('37 scanners, 412 requests, all refused');
    const email = renderDigestEmail(alerts, 'https://example.test', 'The lead sentence.');
    expect(email.text.startsWith('The lead sentence.\n37 scanners, 412 requests')).toBe(true);
    expect(email.text).not.toContain('noise-detail');
    expect(email.html).not.toContain('noise-detail');
  });

  it.each(['served', 'server-error', 'unknown'] as const)(
    'never hides a campaign that has a %s request',
    (outcome) => {
      const alert = { ...noisy(['192.0.2.1'], 5), outcomeCounts: { [outcome]: 1 } };
      expect(noiseLine([alert])).toBeNull();
      expect(renderDigestEmail([alert], 'https://example.test').text).toContain('noise-detail');
    },
  );
});

describe('weeklyReport', () => {
  const report = weeklyReport(
    periodStats({
      served: 1,
      topFamilies: [{ name: 'Vite file read', count: 40 }],
      servedRequests: [
        { source: '192.0.2.9', summary: '<img src=x>\n?password=hunter2', at: '2026-12-09' },
      ],
      monitoringGaps: 2,
      gapSummaries: ['nginx log unreadable'],
    }),
    periodStats({ attackRequests: 106 }),
    { open: 4, openHigh: 1 },
  );
  const text = report.lines.join('\n');

  it('has totals, the trend, families, served requests, gaps and open alerts', () => {
    expect(text).toContain('Attack requests: 212 (up 100% from 106)');
    expect(text).toContain('Vite file read: 40');
    expect(text).toContain('192.0.2.9');
    expect(text).toContain('Monitoring gaps (2):');
    expect(text).toContain('nginx log unreadable');
    expect(text).toContain('Open alerts: 4 (1 high)');
  });

  it('names detector ids in words among the attack families', () => {
    const lines = weeklyReport(
      periodStats({ topFamilies: [{ name: 'self-probe+nope', count: 2 }] }),
      periodStats(),
      { open: 0, openHigh: 0 },
    ).lines;
    expect(lines).toContain('- The watchdog tested itself + nope: 2');
  });

  it('redacts secrets and escapes markup in the email', () => {
    expect(text).not.toContain('hunter2');
    const html = renderReportEmail(report, 'https://example.test').html;
    expect(html).toContain('&lt;img src=x&gt;');
    expect(html).not.toContain('<img');
  });
});

describe('safeText', () => {
  it('stays fast on hostile input', () => {
    const started = performance.now();
    safeText(`${'a='.repeat(50_000)}${'\u0000'.repeat(50_000)}`);
    expect(performance.now() - started).toBeLessThan(500);
  });
});
