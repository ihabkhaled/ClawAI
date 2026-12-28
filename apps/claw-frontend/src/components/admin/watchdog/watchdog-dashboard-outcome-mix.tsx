import type { ReactElement } from 'react';

import { WatchdogOutcomePill } from '@/components/admin/watchdog/watchdog-outcome-pill';
import type { WatchdogDashboardOutcomeMixProps } from '@/types/watchdog-dashboard.types';
import { getWatchdogOutcomePill } from '@/utilities/watchdog-attack-outcome.utility';

/** One pill and count per answer the address got; hovering a pill says what it means. */
export function WatchdogDashboardOutcomeMix({
  outcomes,
  t,
}: WatchdogDashboardOutcomeMixProps): ReactElement {
  const entries = Object.entries(outcomes);
  if (entries.length === 0) {
    return (
      <span className="text-muted-foreground">
        {t('adminWatchdog.dashboard.attackers.noOutcomes')}
      </span>
    );
  }
  return (
    <ul className="flex flex-wrap gap-2">
      {entries.map(([outcome, count]) => {
        const { meaningKey } = getWatchdogOutcomePill(outcome);
        return (
          <li
            key={outcome}
            className="flex items-center gap-1"
            title={meaningKey === null ? undefined : t(meaningKey)}
          >
            <WatchdogOutcomePill outcome={outcome} t={t} withResult={false} />
            <span className="tabular-nums">{count}</span>
          </li>
        );
      })}
    </ul>
  );
}
