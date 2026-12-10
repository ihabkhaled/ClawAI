import type { ReactElement } from 'react';

import { Button } from '@/components/ui/button';
import { WATCHDOG_SNOOZE_PRESETS } from '@/constants/watchdog-triage.constants';
import type { WatchdogTriageSnoozeProps } from '@/types/watchdog-triage.types';
import { formatDateTimeSafe } from '@/utilities';

export function WatchdogTriageSnooze({
  snoozedUntil,
  snooze,
  disabled,
  t,
}: WatchdogTriageSnoozeProps): ReactElement {
  const title = t('adminWatchdog.triage.snooze.title');
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <h4 className="font-medium">{title}</h4>
      {snoozedUntil === null ? null : (
        <p data-testid="watchdog-snoozed-until">
          {t('adminWatchdog.triage.snooze.until', { time: formatDateTimeSafe(snoozedUntil) })}
        </p>
      )}
      <div role="group" aria-label={title} className="flex flex-wrap gap-2">
        {WATCHDOG_SNOOZE_PRESETS.map((preset) => (
          <Button
            key={preset.minutes}
            type="button"
            variant="outline"
            size="sm"
            className="touch:min-h-11"
            onClick={() => snooze.snooze(preset.minutes)}
            disabled={disabled || snooze.isPending}
          >
            {t(preset.labelKey)}
          </Button>
        ))}
      </div>
    </div>
  );
}
