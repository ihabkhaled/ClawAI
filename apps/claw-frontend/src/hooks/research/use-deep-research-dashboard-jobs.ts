import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import {
  DEEP_DASHBOARD_DEFAULT_PAGE_SIZE,
  DEEP_DASHBOARD_EMPTY_FILTERS,
  DEEP_DASHBOARD_PAGE_SIZES,
} from '@/constants/deep-research-dashboard.constants';
import { useTranslation } from '@/lib/i18n';
import { deepResearchDashboardRepository } from '@/repositories/research/deep-research-dashboard.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type {
  DeepDashboardJobFilters,
  UseDeepDashboardJobsResult,
} from '@/types/deep-research-dashboard.types';

/**
 * The all-users table: the filters are applied when the admin presses Apply (one request, not one per
 * keystroke), the page size is one of the server's allowed sizes, and changing a filter returns to page 1.
 */
export function useDeepResearchDashboardJobs(): UseDeepDashboardJobsResult {
  const { t, locale } = useTranslation();
  const [draft, setDraft] = useState<DeepDashboardJobFilters>(DEEP_DASHBOARD_EMPTY_FILTERS);
  const [applied, setApplied] = useState<DeepDashboardJobFilters>(DEEP_DASHBOARD_EMPTY_FILTERS);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSizeState] = useState(DEEP_DASHBOARD_DEFAULT_PAGE_SIZE);
  const query = useQuery({
    queryKey: queryKeys.deepResearchDashboard.jobs({ applied, page, pageSize }),
    queryFn: () => deepResearchDashboardRepository.jobs(applied, page, pageSize),
    placeholderData: keepPreviousData,
  });
  return {
    t,
    locale,
    rows: query.data?.data ?? [],
    meta: query.data?.meta ?? null,
    isLoading: query.isLoading,
    isError: query.isError,
    isFetching: query.isFetching,
    retry: () => void query.refetch(),
    draft,
    setDraft,
    apply: () => {
      setApplied(draft);
      setPage(1);
    },
    reset: () => {
      setDraft(DEEP_DASHBOARD_EMPTY_FILTERS);
      setApplied(DEEP_DASHBOARD_EMPTY_FILTERS);
      setPage(1);
    },
    page,
    pageSize,
    setPage,
    setPageSize: (size) => {
      if (DEEP_DASHBOARD_PAGE_SIZES.includes(size)) {
        setPageSizeState(size);
        setPage(1);
      }
    },
  };
}
