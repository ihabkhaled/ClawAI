import type { PriceNoticeLine, PriceNoticeStatus, TranslateFunction } from '@/types';

/** The card's lines, warnings about the switch first. `lastRun` is absent on an older auth-service. */
export function priceNoticeLines(
  status: PriceNoticeStatus,
  t: TranslateFunction,
  locale: string,
): PriceNoticeLine[] {
  const line = (
    id: string,
    params?: Record<string, string | number>,
    isWarning = false,
  ): PriceNoticeLine => ({ id, text: t(`adminPlans.priceNotice.${id}`, params), isWarning });
  const date = (at: string): string =>
    new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(
      new Date(at),
    );
  const lines = [
    ...(status.enabled ? [] : [line('off', undefined, true)]),
    ...(status.mailConfigured ? [] : [line('noMailServer', undefined, true)]),
    line('notTold', { count: status.notTold }),
    line('due', { count: status.recipients }),
    ...(status.unanswered ? [line('unanswered', { count: status.unanswered }, true)] : []),
    ...(status.stuck > 0 ? [line('stuck', { count: status.stuck }, true)] : []),
    line('window', { days: status.daysBeforeEnd }),
  ];
  const run = status.lastRun;
  if (run === undefined) {
    return lines;
  }
  if (run === null) {
    return [...lines, line('noRun')];
  }
  return [
    ...lines,
    run.mailReached
      ? line(
          'lastRun',
          { date: date(run.at), sent: run.sent, refused: run.refused },
          run.refused > 0,
        )
      : line('lastRunUnreachable', { date: date(run.at) }, true),
  ];
}
