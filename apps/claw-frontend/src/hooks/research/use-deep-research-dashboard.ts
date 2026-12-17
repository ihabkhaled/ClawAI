import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { DEEP_DASHBOARD_DEFAULT_WINDOW } from '@/constants/deep-research-dashboard.constants';
import { useTranslation } from '@/lib/i18n';
import { deepResearchDashboardRepository } from '@/repositories/research/deep-research-dashboard.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseDeepDashboardResult } from '@/types/deep-research-dashboard.types';

/** The admin overview of every user's Deep research jobs, for one window of days. */
export function useDeepResearchDashboard(): UseDeepDashboardResult {
  const { t, locale } = useTranslation();
  const [days, setDays] = useState(DEEP_DASHBOARD_DEFAULT_WINDOW);
  const query = useQuery({
    queryKey: queryKeys.deepResearchDashboard.overview(days),
    queryFn: () => deepResearchDashboardRepository.overview(days),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
  return {
    t,
    locale,
    days,
    setDays,
    overview: query.data ?? null,
    isLoading: query.isLoading,
    isError: query.isError,
    retry: () => void query.refetch(),
  };
}
