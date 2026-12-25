import { describe, expect, it } from 'vitest';

import { parseCreditNotice, resolveCreditNoticeView } from '@/utilities/credit-notice.utility';

const NOW = new Date('2026-12-25T10:00:00Z');

describe('resolveCreditNoticeView', () => {
  it.each([0, 20261224, 20261340, 20270231])('has no date for %d', (startDate) => {
    expect(resolveCreditNoticeView({ charging: false, startDate }, NOW).date).toBeNull();
  });

  it.each([
    [20261225, '2026-12-25'],
    [20270101, '2027-01-01'],
  ])('keeps %d', (startDate, day) => {
    const view = resolveCreditNoticeView({ charging: false, startDate }, NOW);
    expect(view.date?.toISOString().slice(0, 10)).toBe(day);
  });

  it('drops the date once charging is on', () => {
    expect(resolveCreditNoticeView({ charging: true, startDate: 20270101 }, NOW)).toEqual({
      isCharging: true,
      date: null,
    });
  });
});

describe('parseCreditNotice', () => {
  it('takes only the two known facts', () => {
    expect(parseCreditNotice({ charging: false, startDate: 0, extra: 1 })).toEqual({
      charging: false,
      startDate: 0,
    });
    expect(parseCreditNotice({ statusCode: 404 })).toBeNull();
    expect(parseCreditNotice(null)).toBeNull();
  });
});
