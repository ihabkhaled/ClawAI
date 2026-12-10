import { useQuery } from '@tanstack/react-query';
import { useParams } from 'next/navigation';

import { useWatchdogAddressTimeline } from '@/hooks/admin/use-watchdog-address-timeline';
import { useTranslation } from '@/lib/i18n';
import { getWatchdogAddressProfile } from '@/repositories/admin/watchdog-address.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { WatchdogAddressPageController } from '@/types/watchdog-address.types';
import {
  decodeWatchdogAddressParam,
  isWatchdogIpAddress,
} from '@/utilities/watchdog-address.utility';
import { resolveWatchdogLoadError } from '@/utilities/watchdog-load-error.utility';

/** Controller of `/admin/security/watchdog/addresses/[ip]`. Nothing is fetched for a non-address. */
export function useWatchdogAddressPage(): WatchdogAddressPageController {
  const { t } = useTranslation();
  const params = useParams<{ ip: string }>();
  const address = decodeWatchdogAddressParam(params.ip);
  const isValidAddress = isWatchdogIpAddress(address);
  const result = useQuery({
    queryKey: queryKeys.watchdogAddresses.detail(address),
    queryFn: () => getWatchdogAddressProfile(address),
    enabled: isValidAddress,
  });
  const timeline = useWatchdogAddressTimeline(address, isValidAddress);
  return {
    t,
    timeline,
    address,
    isValidAddress,
    data: result.data ?? null,
    isLoading: result.isLoading,
    isError: result.isError,
    error: resolveWatchdogLoadError(result.error),
    retry: () => void result.refetch(),
  };
}
