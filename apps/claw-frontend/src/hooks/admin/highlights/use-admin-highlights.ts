import { useQuery } from '@tanstack/react-query';

import { QUERY_POLL_BACKGROUND_MS } from '@/constants/query-policy.constants';
import { useAdminHighlightJobs } from '@/hooks/admin/highlights/use-admin-highlight-jobs';
import { useAdminHighlightPolicy } from '@/hooks/admin/highlights/use-admin-highlight-policy';
import { useAdminHighlightYoutube } from '@/hooks/admin/highlights/use-admin-highlight-youtube';
import { useTranslation } from '@/lib/i18n';
import { highlightAdminRepository } from '@/repositories/highlights/highlight-admin.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseAdminHighlightsResult } from '@/types/highlight-admin.types';

/** Controller for /admin/highlights: overview, jobs, policy and the Google OAuth app. */
export function useAdminHighlights(): UseAdminHighlightsResult {
  const { t, locale } = useTranslation();
  const overview = useQuery({
    queryKey: queryKeys.highlights.adminOverview(),
    queryFn: () => highlightAdminRepository.getOverview(),
    refetchInterval: QUERY_POLL_BACKGROUND_MS,
  });

  return {
    t,
    locale,
    overview: overview.data ?? null,
    isOverviewLoading: overview.isLoading,
    isOverviewError: overview.isError,
    retryOverview: () => void overview.refetch(),
    jobs: useAdminHighlightJobs(t),
    policy: useAdminHighlightPolicy(t),
    youtube: useAdminHighlightYoutube(t),
  };
}
