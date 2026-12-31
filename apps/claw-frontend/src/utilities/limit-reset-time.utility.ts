import { ChatLimitKind } from '@/enums/chat-limit-kind.enum';

/**
 * When a spent daily, weekly or monthly allowance opens again, in the reader's own language and time zone.
 * The windows are the server's and are all UTC: the next midnight, the next Monday, the next first of the
 * month (auth-service `quota.constants`, chat-service daily usage). Null for a kind with no such window.
 */
export function formatLimitResetTime(
  kind: ChatLimitKind,
  locale: string,
  now: Date = new Date(),
): string | null {
  const resetsAt = resolveLimitResetAt(kind, now);
  return resetsAt === null
    ? null
    : new Intl.DateTimeFormat(locale, {
        dateStyle: 'medium',
        timeStyle: 'short',
        numberingSystem: 'latn',
      }).format(resetsAt);
}

export function resolveLimitResetAt(kind: ChatLimitKind, now: Date): Date | null {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const day = now.getUTCDate();
  switch (kind) {
    case ChatLimitKind.DailyTokens:
    case ChatLimitKind.DailyChats:
    case ChatLimitKind.DailyMessages:
      return new Date(Date.UTC(year, month, day + 1));
    case ChatLimitKind.WeeklyTokens:
      // Sunday is day 0 and belongs to the week that started the Monday before.
      return new Date(Date.UTC(year, month, day + (8 - (now.getUTCDay() || 7))));
    case ChatLimitKind.MonthlyTokens:
      return new Date(Date.UTC(year, month + 1, 1));
    default:
      return null;
  }
}
