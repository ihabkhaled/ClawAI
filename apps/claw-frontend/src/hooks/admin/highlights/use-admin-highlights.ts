import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { QUERY_POLL_BACKGROUND_MS } from '@/constants/query-policy.constants';
import { AdminHighlightsTab } from '@/enums/admin-highlights-tab.enum';
import { useAdminHighlightJobs } from '@/hooks/admin/highlights/use-admin-highlight-jobs';
import { useAdminHighlightPolicy } from '@/hooks/admin/highlights/use-admin-highlight-policy';
import { useAdminHighlightSourceFetch } from '@/hooks/admin/highlights/use-admin-highlight-source-fetch';
import { useAdminHighlightTiktok } from '@/hooks/admin/highlights/use-admin-highlight-tiktok';
import { useAdminHighlightYoutube } from '@/hooks/admin/highlights/use-admin-highlight-youtube';
import { useTranslation } from '@/lib/i18n';
import { highlightAdminRepository } from '@/repositories/highlights/highlight-admin.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseAdminHighlightsResult } from '@/types/highlight-admin.types';

/** Controller for /admin/highlights: overview, jobs (read only while its tab is open), policy, the Google OAuth app, the TikTok app and the paid YouTube fetch service. */
export function useAdminHighlights(): UseAdminHighlightsResult {
  const { t, locale } = useTranslation();
  const [tab, setTab] = useState<AdminHighlightsTab>(AdminHighlightsTab.Overview);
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
    tab,
    setTab,
    jobs: useAdminHighlightJobs(t, tab === AdminHighlightsTab.Jobs),
    policy: useAdminHighlightPolicy(t),
    youtube: useAdminHighlightYoutube(t),
    tiktok: useAdminHighlightTiktok(t),
    sourceFetch: useAdminHighlightSourceFetch(t),
  };
}
