import Link from 'next/link';
import type { ReactElement } from 'react';

import type { WatchdogDashboardAddressProps } from '@/types/watchdog-dashboard.types';
import {
  buildWatchdogAddressHref,
  isWatchdogIpAddress,
} from '@/utilities/watchdog-address.utility';

/** An address that opens its profile; anything that is not an IP address stays plain text. */
export function WatchdogDashboardAddress({
  source,
  t,
}: WatchdogDashboardAddressProps): ReactElement {
  if (!isWatchdogIpAddress(source)) {
    return (
      <span dir="ltr" className="break-all">
        {source}
      </span>
    );
  }
  return (
    <Link
      href={buildWatchdogAddressHref(source)}
      dir="ltr"
      aria-label={t('adminWatchdog.dashboard.attackers.profile', { address: source })}
      className="text-primary touch:min-h-11 inline-flex items-center break-all underline"
    >
      {source}
    </Link>
  );
}
