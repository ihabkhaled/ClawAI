import { describe, expect, it } from 'vitest';

import {
  HIGHLIGHT_QUOTA_DAY_PATTERN,
  HIGHLIGHT_YOUTUBE_QUOTA_TIME_ZONE,
} from '../constants/highlight-youtube-quota.constants';
import { highlightQuotaDay } from '../utilities/highlight-quota-day.utility';

describe('highlightQuotaDay', () => {
  it('uses the Pacific time zone YouTube resets its quota in', () => {
    expect(HIGHLIGHT_YOUTUBE_QUOTA_TIME_ZONE).toBe('America/Los_Angeles');
  });

  it('is the Pacific calendar date, not the UTC date', () => {
    // 2026-06-15 03:30 UTC is still the evening of the 14th in Los Angeles (PDT, UTC-7).
    expect(highlightQuotaDay(new Date('2026-06-15T03:30:00Z'))).toBe('2026-06-14');
    expect(highlightQuotaDay(new Date('2026-06-15T07:00:00Z'))).toBe('2026-06-15');
  });

  it('moves the day boundary with daylight saving: spring forward on 2026-03-08', () => {
    // Before 10:00 UTC the zone is PST (UTC-8): midnight Pacific is 08:00 UTC.
    expect(highlightQuotaDay(new Date('2026-03-08T07:59:59Z'))).toBe('2026-03-07');
    expect(highlightQuotaDay(new Date('2026-03-08T08:00:00Z'))).toBe('2026-03-08');
    // The 8th is only 23 hours long: it ends at 07:00 UTC on the 9th (PDT, UTC-7).
    expect(highlightQuotaDay(new Date('2026-03-09T06:59:59Z'))).toBe('2026-03-08');
    expect(highlightQuotaDay(new Date('2026-03-09T07:00:00Z'))).toBe('2026-03-09');
  });

  it('moves the day boundary with daylight saving: fall back on 2026-11-01', () => {
    // Until 09:00 UTC the zone is PDT (UTC-7): midnight Pacific is 07:00 UTC.
    expect(highlightQuotaDay(new Date('2026-11-01T06:59:59Z'))).toBe('2026-10-31');
    expect(highlightQuotaDay(new Date('2026-11-01T07:00:00Z'))).toBe('2026-11-01');
    // The 1st is 25 hours long: it ends at 08:00 UTC on the 2nd (PST, UTC-8).
    expect(highlightQuotaDay(new Date('2026-11-02T07:59:59Z'))).toBe('2026-11-01');
    expect(highlightQuotaDay(new Date('2026-11-02T08:00:00Z'))).toBe('2026-11-02');
  });

  it('always matches the form the SQL check accepts', () => {
    for (const at of ['2026-01-01T00:00:00Z', '2026-12-31T23:59:59Z', '2027-02-28T12:00:00Z']) {
      expect(highlightQuotaDay(new Date(at))).toMatch(HIGHLIGHT_QUOTA_DAY_PATTERN);
    }
  });

  it('refuses an invalid date instead of inventing a day', () => {
    expect(() => highlightQuotaDay(new Date('not a date'))).toThrow(RangeError);
  });
});
