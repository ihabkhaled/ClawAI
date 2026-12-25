import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState, useEffect, useMemo } from 'react';

import { SEARCH_DEBOUNCE_MS } from '@/constants/observability-explorer.constants';
import { FeedbackSortDirection, FeedbackSortField } from '@/enums';
import { useDebounce } from '@/hooks/common/use-debounce';
import { usePagination } from '@/hooks/use-pagination';
import { feedbackAdminRepository } from '@/repositories/feedback/feedback-admin.repository';
import type { FeedbackListQuery, FeedbackStatusCounts } from '@/types';

export function useAdminFeedbackList() {
  const [status, setStatus] = useState<string | undefined>(undefined);
  const [type, setType] = useState<string | undefined>(undefined);
  const [source, setSource] = useState<string | undefined>(undefined);
  const [search, setSearch] = useState<string>('');
  // Page and page-size state is the shared control's, not this page's: the
  // hard-coded limit here meant a rows-per-page choice would have changed
  // nothing.
  const { page, pageSize, goToPage, setPageSize, reset } = usePagination();
  // The API validates sortBy against an allowlist and takes direction
  // separately. Sending '-createdAt' was rejected with a 400, so the admin list
  // silently rendered empty.
  const [sortBy, setSortBy] = useState(FeedbackSortField.CREATED_AT);
  const [sortDir, setSortDir] = useState(FeedbackSortDirection.DESC);

  const debouncedSearch = useDebounce(search.trim(), SEARCH_DEBOUNCE_MS);

  const queryFilters: FeedbackListQuery = useMemo(() => {
    const filters: FeedbackListQuery = { page, limit: pageSize, sortBy, sortDir };
    if (status) {
      filters.status = status;
    }
    if (type) {
      filters.type = type;
    }
    if (source) {
      filters.source = source;
    }
    if (debouncedSearch) {
      filters.search = debouncedSearch;
    }
    return filters;
  }, [status, type, source, debouncedSearch, page, pageSize, sortBy, sortDir]);

  const {
    data: listData,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ['admin-feedback-list', queryFilters],
    queryFn: () => feedbackAdminRepository.list(queryFilters),
    // The old rows stay up while the next page or search loads.
    placeholderData: keepPreviousData,
  });

  const { data: statsData } = useQuery({
    queryKey: ['admin-feedback-stats'],
    queryFn: () => feedbackAdminRepository.stats(),
  });

  const items = listData?.items ?? [];
  const total = listData?.total ?? 0;
  const counts = statsData as FeedbackStatusCounts | undefined;

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  // A bulk change can empty the last page; step back to one that has rows.
  useEffect(() => {
    if (listData !== undefined && page > totalPages) {
      goToPage(totalPages);
    }
  }, [listData, page, totalPages, goToPage]);

  const toggleSort = (field: FeedbackSortField): void => {
    const flip = field === sortBy && sortDir === FeedbackSortDirection.DESC;
    setSortBy(field);
    setSortDir(flip ? FeedbackSortDirection.ASC : FeedbackSortDirection.DESC);
    reset();
  };

  const updateStatus = (value: string | undefined): void => {
    setStatus(value);
    reset();
  };
  const updateType = (value: string | undefined): void => {
    setType(value);
    reset();
  };
  const updateSource = (value: string | undefined): void => {
    setSource(value);
    reset();
  };
  const updateSearch = (value: string): void => {
    setSearch(value);
    reset();
  };

  return {
    items,
    total,
    totalPages,
    sort: { sortBy, sortDir, toggle: toggleSort },
    page,
    pageSize,
    setPage: goToPage,
    setPageSize,
    status,
    setStatus: updateStatus,
    type,
    setType: updateType,
    source,
    setSource: updateSource,
    search,
    setSearch: updateSearch,
    counts,
    isLoading,
    isError,
    refetch,
  };
}
