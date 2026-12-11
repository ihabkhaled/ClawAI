import type { ReactElement } from 'react';

import { Switch } from '@/components/ui/switch';
import { WATCHDOG_BLOCKER_STATE_LABEL_KEYS } from '@/constants/watchdog-response.constants';
import { WatchdogBlockerState } from '@/enums/watchdog-blocker-state.enum';
import type { WatchdogBlockStatusProps } from '@/types/watchdog-response.types';

/** The on/off switch, the limits, and anything that stops blocks from being applied. */
export function WatchdogBlockStatus({
  overview,
  onToggle,
  disabled,
  t,
}: WatchdogBlockStatusProps): ReactElement {
  const { limits, blocker } = overview;
  const problems = [
    blocker.state === WatchdogBlockerState.OK
      ? null
      : t(WATCHDOG_BLOCKER_STATE_LABEL_KEYS[blocker.state]),
    overview.listWriteFailing ? t('adminWatchdog.response.writeFailing') : null,
    overview.adminAddressesKnown ? null : t('adminWatchdog.response.adminsUnknown'),
  ].filter((problem) => problem !== null);
  return (
    <div className="border-border bg-card flex flex-col gap-3 rounded-lg border p-3 text-sm">
      <div className="flex items-center justify-between gap-3">
        <span id="watchdog-auto-block-label" className="font-medium">
          {t('adminWatchdog.response.switchLabel')}
        </span>
        <Switch
          checked={overview.enabled}
          onCheckedChange={onToggle}
          disabled={disabled}
          aria-labelledby="watchdog-auto-block-label"
        />
      </div>
      <p className="text-muted-foreground">
        {t('adminWatchdog.response.rules', {
          hours: String(limits.blockHours),
          days: String(limits.adminProtectionDays),
          perHour: String(limits.maxPerHour),
          max: String(limits.maxActive),
        })}
      </p>
      <p>
        {t('adminWatchdog.response.counts', {
          active: String(overview.activeCount),
          lastHour: String(overview.blockedLastHour),
        })}
      </p>
      {problems.length === 0 ? (
        <p className="text-muted-foreground">
          {t(WATCHDOG_BLOCKER_STATE_LABEL_KEYS[WatchdogBlockerState.OK])}
        </p>
      ) : (
        <ul role="alert" className="text-destructive flex flex-col gap-1 font-medium">
          {problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
