import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import {
  RESEARCH_CATALOG_EMPTY_FILTERS,
  RESEARCH_CATALOG_PAGE_SIZE,
  RESEARCH_CATALOG_QUERY_KEY,
} from '@/constants/research-catalog.constants';
import { usePagination } from '@/hooks/use-pagination';
import { researchCatalogRepository } from '@/repositories/research/research-catalog.repository';
import type {
  ResearchCatalogFilters,
  UseResearchCatalogReturn,
} from '@/types/research-catalog.types';

/** The paged catalogue table: filters, page, page size. Nothing is fetched until `enabled` (section opened). */
export function useResearchCatalog(enabled: boolean): UseResearchCatalogReturn {
  const [filters, setFilters] = useState<ResearchCatalogFilters>(RESEARCH_CATALOG_EMPTY_FILTERS);
  const paging = usePagination({ initialPageSize: RESEARCH_CATALOG_PAGE_SIZE });

  const query = useQuery({
    queryKey: [RESEARCH_CATALOG_QUERY_KEY, 'list', filters, paging.page, paging.pageSize],
    queryFn: () =>
      researchCatalogRepository.list({ ...filters, page: paging.page, limit: paging.pageSize }),
    enabled,
    staleTime: 15_000,
    placeholderData: keepPreviousData,
  });

  const setFilter: UseResearchCatalogReturn['setFilter'] = (key, value) => {
    setFilters((current) => ({ ...current, [key]: value }));
    paging.reset();
  };

  return {
    filters,
    setFilter,
    page: paging.page,
    pageSize: paging.pageSize,
    goToPage: paging.goToPage,
    setPageSize: paging.setPageSize,
    rows: query.data?.data ?? [],
    meta: query.data?.meta ?? null,
    isLoading: query.isLoading,
    isError: query.isError,
  };
}
