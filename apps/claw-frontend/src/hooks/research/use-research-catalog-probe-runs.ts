import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';

import {
  RESEARCH_CATALOG_PROBE_RUN_ACTIVE_STATUSES,
  RESEARCH_CATALOG_PROBE_RUN_POLL_MAX_MS,
  RESEARCH_CATALOG_PROBE_RUN_POLL_MS,
  RESEARCH_CATALOG_PROBE_RUN_QUERY_KEY,
} from '@/constants/research-catalog-tools.constants';
import { RESEARCH_CATALOG_QUERY_KEY } from '@/constants/research-catalog.constants';
import { researchCatalogToolsRepository } from '@/repositories/research/research-catalog-tools.repository';
import type { UseResearchCatalogProbeRunsReturn } from '@/types/research-catalog-tools.types';

/**
 * The catalogue-wide probe: the latest run and its progress. It is looked at every 5 seconds while a run is active, for
 * at most an hour (then it stops and the admin refreshes), and not at all while the panel is closed.
 */
export function useResearchCatalogProbeRuns(enabled: boolean): UseResearchCatalogProbeRunsReturn {
  const queryClient = useQueryClient();
  const watchStartedAt = useRef<number | null>(null);

  const query = useQuery({
    queryKey: [RESEARCH_CATALOG_PROBE_RUN_QUERY_KEY],
    queryFn: () => researchCatalogToolsRepository.listRuns(),
    enabled,
    refetchInterval: (current) => {
      const active = current.state.data?.some((run) =>
        RESEARCH_CATALOG_PROBE_RUN_ACTIVE_STATUSES.includes(run.status),
      );
      if (active !== true) {
        watchStartedAt.current = null;
        return false;
      }
      watchStartedAt.current ??= Date.now();
      return Date.now() - watchStartedAt.current > RESEARCH_CATALOG_PROBE_RUN_POLL_MAX_MS
        ? false
        : RESEARCH_CATALOG_PROBE_RUN_POLL_MS;
    },
  });

  const refresh = (): void => {
    void queryClient.invalidateQueries({ queryKey: [RESEARCH_CATALOG_PROBE_RUN_QUERY_KEY] });
    void queryClient.invalidateQueries({ queryKey: [RESEARCH_CATALOG_QUERY_KEY] });
  };
  const startMutation = useMutation({
    mutationFn: (country: string) =>
      researchCatalogToolsRepository.startRun(country === '' ? {} : { country }),
    onSuccess: refresh,
  });
  const cancelMutation = useMutation({
    mutationFn: (id: string) => researchCatalogToolsRepository.cancelRun(id),
    onSuccess: refresh,
  });

  const latest = query.data?.[0] ?? null;
  const isActive =
    latest !== null && RESEARCH_CATALOG_PROBE_RUN_ACTIVE_STATUSES.includes(latest.status);

  return {
    latest,
    isActive,
    isLoading: query.isLoading,
    isStarting: startMutation.isPending,
    startFailed: startMutation.isError,
    start: async (country) => {
      try {
        await startMutation.mutateAsync(country.trim().toUpperCase());
      } catch (error) {
        console.error('Catalogue probe run could not start', error);
      }
    },
    cancel: async () => {
      if (latest === null) {
        return;
      }
      try {
        await cancelMutation.mutateAsync(latest.id);
      } catch (error) {
        console.error('Catalogue probe run could not be cancelled', error);
      }
    },
  };
}
