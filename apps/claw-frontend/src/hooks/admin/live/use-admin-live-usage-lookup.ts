import { useAdminUsageLookup } from '@/hooks/admin/feature-access/use-admin-usage-lookup';
import { liveAdminRepository } from '@/repositories/live/live-admin.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseAdminUsageLookupResult } from '@/types/admin-usage-lookup.types';
import { describeLiveUserUsage } from '@/utilities/admin-usage-lookup.utility';

export function useAdminLiveUsageLookup(): UseAdminUsageLookupResult {
  return useAdminUsageLookup({
    queryKey: queryKeys.live.adminUserUsage,
    read: liveAdminRepository.getUserUsage,
    describe: describeLiveUserUsage,
  });
}
