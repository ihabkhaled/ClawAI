import type { CreditNotice, CreditNoticeView } from '@/types/credit-notice.types';

/** A day that does not exist or has passed is no date: the page then says "soon", never a false day. */
function upcomingDay(yyyymmdd: number, now: Date): Date | null {
  const year = Math.floor(yyyymmdd / 10_000);
  const month = Math.floor(yyyymmdd / 100) % 100;
  const day = yyyymmdd % 100;
  const date = new Date(Date.UTC(year, month - 1, day));
  const exists = year > 0 && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return exists && date.getTime() >= today ? date : null;
}

export function resolveCreditNoticeView(notice: CreditNotice, now: Date): CreditNoticeView {
  return {
    isCharging: notice.charging,
    date: notice.charging ? null : upcomingDay(notice.startDate, now),
  };
}

export function formatNoticeDate(date: Date, locale: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(date);
}

/** An answer from an older auth service, or anything else, is no notice at all. */
export function parseCreditNotice(value: unknown): CreditNotice | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const { charging, startDate } = value as Record<string, unknown>;
  return typeof charging === 'boolean' && typeof startDate === 'number'
    ? { charging, startDate }
    : null;
}
