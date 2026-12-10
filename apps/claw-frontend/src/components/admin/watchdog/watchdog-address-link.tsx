import Link from 'next/link';
import type { ReactElement } from 'react';

import type { WatchdogAddressLinkProps } from '@/types/watchdog-address.types';
import {
  buildWatchdogAddressHref,
  isWatchdogIpAddress,
} from '@/utilities/watchdog-address.utility';

/** A link to an address profile. A source that is not an address gets no link. */
export function WatchdogAddressLink({
  address,
  label,
  fallback,
}: WatchdogAddressLinkProps): ReactElement | null {
  if (!isWatchdogIpAddress(address)) {
    return fallback === undefined ? null : <span>{fallback}</span>;
  }
  return (
    <Link
      href={buildWatchdogAddressHref(address)}
      className="text-primary touch:min-h-11 focus-visible:ring-ring inline-flex max-w-full items-center self-start break-all underline underline-offset-2 focus-visible:ring-2 focus-visible:outline-none dark:text-blue-300"
      data-testid="watchdog-address-link"
    >
      {label ?? address}
    </Link>
  );
}
