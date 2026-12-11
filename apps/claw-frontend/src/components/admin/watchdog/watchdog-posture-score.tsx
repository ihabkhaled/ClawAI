import type { ReactElement } from 'react';

import { Button } from '@/components/ui/button';
import { WATCHDOG_POSTURE_RULE_LABEL_KEYS } from '@/constants/watchdog-operations.constants';
import type { WatchdogPostureScoreProps } from '@/types/watchdog-operations.types';
import { getWatchdogWordLabel } from '@/utilities/watchdog-operations.utility';

/** The month's score with the reason for every point lost. */
export function WatchdogPostureScore({
  posture,
  onSelectMonth,
  t,
}: WatchdogPostureScoreProps): ReactElement {
  const title = t('adminWatchdog.operations.posture.heading');
  const { record } = posture;
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-2">
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="text-muted-foreground text-sm">
        {t('adminWatchdog.operations.posture.description')}
      </p>
      <div
        role="group"
        aria-label={t('adminWatchdog.operations.posture.months')}
        className="flex flex-wrap gap-2"
      >
        {posture.history.map((entry) => (
          <Button
            key={entry.month}
            type="button"
            size="sm"
            variant={entry.month === posture.month ? 'default' : 'outline'}
            aria-pressed={entry.month === posture.month}
            className="touch:min-h-11"
            onClick={() => onSelectMonth(entry.month)}
          >
            <span dir="ltr">{`${entry.month} · ${String(entry.score)}`}</span>
          </Button>
        ))}
      </div>
      {record === null ? (
        <p className="text-sm">{t('adminWatchdog.operations.posture.noRecord')}</p>
      ) : (
        <>
          <p className="text-3xl font-bold" data-testid="watchdog-posture-score">
            {t('adminWatchdog.operations.posture.score', { score: record.score })}
          </p>
          {record.deductions.length === 0 ? (
            <p className="text-sm">{t('adminWatchdog.operations.posture.nothingLost')}</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {record.deductions.map((deduction) => (
                <li key={deduction.rule} className="border-border rounded-md border p-3">
                  <p className="text-sm font-medium break-words">
                    {getWatchdogWordLabel(t, WATCHDOG_POSTURE_RULE_LABEL_KEYS, deduction.rule)}
                  </p>
                  <p className="text-muted-foreground text-xs">
                    {t('adminWatchdog.operations.posture.pointsLost', { points: deduction.points })}
                    {' · '}
                    {t('adminWatchdog.operations.posture.count', { count: deduction.count })}
                  </p>
                  <ul className="mt-1 list-inside list-disc text-xs">
                    {deduction.examples.map((example, index) => (
                      <li key={`${String(index)}-${example}`} dir="auto" className="break-words">
                        {example}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
