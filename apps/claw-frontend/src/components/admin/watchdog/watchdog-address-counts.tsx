import type { ReactElement } from 'react';

import { WatchdogDetailSection } from '@/components/admin/watchdog/watchdog-detail-section';
import { WatchdogOutcomePill } from '@/components/admin/watchdog/watchdog-outcome-pill';
import type { WatchdogAddressCountsProps } from '@/types/watchdog-address.types';
import { getWatchdogKindTitle } from '@/utilities/watchdog-kind-title.utility';

/** A titled list of values with their counts; outcomes are shown as outcome pills. */
export function WatchdogAddressCounts({
  title,
  items,
  asOutcomes = false,
  asKinds = false,
  t,
}: WatchdogAddressCountsProps): ReactElement {
  return (
    <WatchdogDetailSection title={title}>
      {items.length === 0 ? (
        <p className="text-muted-foreground">{t('adminWatchdog.address.profile.none')}</p>
      ) : (
        <ul className="flex min-w-0 flex-col gap-1">
          {items.map((item) => (
            <li key={item.value} className="flex min-w-0 items-center justify-between gap-2">
              {asOutcomes ? (
                <WatchdogOutcomePill outcome={item.value} t={t} withResult={false} />
              ) : (
                <span dir="auto" className="min-w-0 break-all">
                  {asKinds ? getWatchdogKindTitle(t, item.value) : item.value}
                </span>
              )}
              <span className="font-medium">{item.count}</span>
            </li>
          ))}
        </ul>
      )}
    </WatchdogDetailSection>
  );
}
