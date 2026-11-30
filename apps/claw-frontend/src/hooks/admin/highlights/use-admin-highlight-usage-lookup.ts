import { useAdminUsageLookup } from '@/hooks/admin/feature-access/use-admin-usage-lookup';
import { highlightAdminRepository } from '@/repositories/highlights/highlight-admin.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseAdminUsageLookupResult } from '@/types/admin-usage-lookup.types';
import { describeHighlightUserUsage } from '@/utilities/admin-usage-lookup.utility';

export function useAdminHighlightUsageLookup(): UseAdminUsageLookupResult {
  return useAdminUsageLookup({
    queryKey: queryKeys.highlights.adminUserUsage,
    read: highlightAdminRepository.getUserUsage,
    describe: describeHighlightUserUsage,
  });
}
