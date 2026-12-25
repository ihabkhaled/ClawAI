import { describe, expect, it } from 'vitest';

import { priceNoticeLines } from '@/utilities/price-notice.utility';

const t = (key: string, params?: Record<string, string | number>): string =>
  [key.replace('adminPlans.priceNotice.', ''), ...Object.values(params ?? {})].join(' ');

const status = {
  enabled: true,
  mailConfigured: true,
  daysBeforeEnd: 14,
  recipients: 3,
  notTold: 7,
  stuck: 0,
  lastRun: null,
};
const at = '2026-12-24T08:00:00.000Z';
const keys = (lines: { text: string }[]): string[] =>
  lines.map((line) => line.text.split(' ')[0] ?? '');

describe('priceNoticeLines', () => {
  it('counts who is not told and who would be told now', () => {
    expect(priceNoticeLines(status, t, 'en').map((line) => line.text)).toEqual([
      'notTold 7',
      'due 3',
      'window 14',
      'noRun',
    ]);
  });

  it('warns first when the mail is off, has no server or has stuck mails', () => {
    const lines = priceNoticeLines(
      { ...status, enabled: false, mailConfigured: false, stuck: 2 },
      t,
      'en',
    );

    expect(keys(lines)).toEqual([
      'off',
      'noMailServer',
      'notTold',
      'due',
      'stuck',
      'window',
      'noRun',
    ]);
    expect(lines.filter((line) => line.isWarning)).toHaveLength(3);
  });

  it('warns when payment did not answer for some, so zero due is not read as nobody', () => {
    const lines = priceNoticeLines({ ...status, recipients: 0, unanswered: 2 }, t, 'en');

    expect(lines.map((line) => line.text)).toContain('unanswered 2');
    expect(lines.find((line) => line.text === 'unanswered 2')?.isWarning).toBe(true);
    expect(keys(priceNoticeLines({ ...status, unanswered: 0 }, t, 'en'))).not.toContain(
      'unanswered',
    );
  });

  it('says what the last run did', () => {
    const lastRun = { at, sent: 4, refused: 1, mailReached: true };

    const line = priceNoticeLines({ ...status, lastRun }, t, 'en').at(-1);

    expect(line?.text).toMatch(/^lastRun .*2026.* 4 1$/);
    expect(line?.isWarning).toBe(true);
  });

  it('warns when the last run could not reach the mail server', () => {
    const lastRun = { at, sent: 0, refused: 0, mailReached: false };

    const line = priceNoticeLines({ ...status, lastRun }, t, 'en').at(-1);

    expect(line?.text).toMatch(/^lastRunUnreachable .*2026/);
    expect(line?.isWarning).toBe(true);
  });

  it('works with an auth-service that does not report a last run yet', () => {
    const { lastRun: _lastRun, ...older } = status;

    expect(keys(priceNoticeLines(older, t, 'en'))).toEqual(['notTold', 'due', 'window']);
  });
});
