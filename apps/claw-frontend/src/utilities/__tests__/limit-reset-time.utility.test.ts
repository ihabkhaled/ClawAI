import { describe, expect, it } from 'vitest';

import { ChatLimitKind } from '@/enums/chat-limit-kind.enum';
import { Locale } from '@/enums/locale.enum';
import { formatLimitResetTime, resolveLimitResetAt } from '@/utilities/limit-reset-time.utility';

const iso = (kind: ChatLimitKind, now: string): string | undefined =>
  resolveLimitResetAt(kind, new Date(now))?.toISOString();

describe('resolveLimitResetAt', () => {
  it('ends a day at the next UTC midnight, over a year end too', () => {
    expect(iso(ChatLimitKind.DailyTokens, '2026-12-31T23:59:00Z')).toBe('2027-01-01T00:00:00.000Z');
    expect(iso(ChatLimitKind.DailyMessages, '2026-10-05T00:00:00Z')).toBe(
      '2026-10-06T00:00:00.000Z',
    );
  });

  it('ends a week on the next UTC Monday, from a Monday and from a Sunday', () => {
    expect(iso(ChatLimitKind.WeeklyTokens, '2026-10-05T10:00:00Z')).toBe(
      '2026-10-12T00:00:00.000Z',
    );
    expect(iso(ChatLimitKind.WeeklyTokens, '2026-10-11T23:00:00Z')).toBe(
      '2026-10-12T00:00:00.000Z',
    );
  });

  it('ends a month on the first of the next one, and knows no time for other limits', () => {
    expect(iso(ChatLimitKind.MonthlyTokens, '2026-12-15T12:00:00Z')).toBe(
      '2027-01-01T00:00:00.000Z',
    );
    expect(iso(ChatLimitKind.TrialExpired, '2026-12-15T12:00:00Z')).toBeUndefined();
  });
});

describe('formatLimitResetTime', () => {
  const now = new Date('2026-10-05T10:00:00Z');

  it('writes the moment in the time zone of the reader', () => {
    const expected = new Intl.DateTimeFormat('en', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date('2026-10-06T00:00:00Z'));
    expect(formatLimitResetTime(ChatLimitKind.DailyTokens, 'en', now)).toBe(expected);
  });

  it('writes Western digits in every language', () => {
    for (const locale of Object.values(Locale)) {
      expect(formatLimitResetTime(ChatLimitKind.DailyTokens, locale, now)).toMatch(/[0-9]/);
    }
  });
});
