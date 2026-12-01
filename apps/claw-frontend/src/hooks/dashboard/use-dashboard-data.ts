import { useQuery } from '@tanstack/react-query';

import { CODING_AGENT_THREAD_ORIGIN } from '@/constants/client-surface.constants';
import {
  DASHBOARD_STAT_CARD_DEFAULTS,
  DASHBOARD_CONNECTORS_CARD_LABEL,
  DASHBOARD_STALE_TIME_MS,
} from '@/constants/dashboard.constants';
import { Permission } from '@/enums';
import { usePermissions } from '@/hooks/auth/use-permissions';
import { chatRepository } from '@/repositories/chat/chat.repository';
import { connectorRepository } from '@/repositories/connectors/connector.repository';
import { healthRepository } from '@/repositories/health/health.repository';
import { ollamaRepository } from '@/repositories/ollama/ollama.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { DashboardDataResult, DashboardStatCard } from '@/types/dashboard.types';
import { logger } from '@/utilities';
import { sumThreadTotals } from '@/utilities/dashboard-threads.utility';

export function useDashboardData(): DashboardDataResult {
  const threadsQuery = useQuery({
    queryKey: queryKeys.threads.list({ limit: '1' }),
    queryFn: () => {
      logger.debug({
        component: 'layout',
        action: 'fetch-dashboard-data',
        message: 'Fetching dashboard thread stats',
      });
      return chatRepository.getThreads({ limit: '1', page: '1' });
    },
    staleTime: DASHBOARD_STALE_TIME_MS,
  });

  // The list defaults to web chats; the coding agent's threads are the same user's.
  const agentThreadsQuery = useQuery({
    queryKey: queryKeys.threads.list({ limit: '1', origin: CODING_AGENT_THREAD_ORIGIN }),
    queryFn: () =>
      chatRepository.getThreads({ limit: '1', page: '1', origin: CODING_AGENT_THREAD_ORIGIN }),
    staleTime: DASHBOARD_STALE_TIME_MS,
  });

  // GET /connectors needs this permission on the server, so ask (and draw its card) only with it.
  const { can } = usePermissions();
  const canReadConnectors = can(Permission.ADMIN_CONNECTORS_MANAGE);
  const connectorsQuery = useQuery({
    queryKey: queryKeys.connectors.list({ limit: '100' }),
    queryFn: () => connectorRepository.getConnectors({ limit: '100' }),
    enabled: canReadConnectors,
    staleTime: DASHBOARD_STALE_TIME_MS,
  });

  const localModelsQuery = useQuery({
    queryKey: queryKeys.localModels.lists(),
    queryFn: () => ollamaRepository.getLocalModels(),
    staleTime: DASHBOARD_STALE_TIME_MS,
  });

  const healthQuery = useQuery({
    queryKey: queryKeys.health.aggregated,
    queryFn: () => healthRepository.getAggregatedHealth(),
    staleTime: DASHBOARD_STALE_TIME_MS,
    refetchInterval: 30_000,
  });

  const totalThreads = sumThreadTotals(
    threadsQuery.data?.meta.total,
    agentThreadsQuery.data?.meta.total,
  );
  const activeConnectors = connectorsQuery.data?.data.filter((c) => c.isEnabled).length ?? null;
  const installedModels = localModelsQuery.data?.data.filter((m) => m.isInstalled).length ?? null;
  const healthSummary = healthQuery.data?.summary ?? null;

  const healthLabel =
    healthSummary !== null ? `${String(healthSummary.up)}/${String(healthSummary.total)}` : null;

  const allCards: DashboardStatCard[] = DASHBOARD_STAT_CARD_DEFAULTS.map((card, index) => {
    const values = [totalThreads, activeConnectors, installedModels, healthLabel];
    const value = values[index];
    return {
      ...card,
      value: value !== null && value !== undefined ? value : card.value,
    };
  });
  const statCards = canReadConnectors
    ? allCards
    : allCards.filter((card) => card.label !== DASHBOARD_CONNECTORS_CARD_LABEL);

  const isLoading =
    threadsQuery.isLoading ||
    agentThreadsQuery.isLoading ||
    connectorsQuery.isLoading ||
    localModelsQuery.isLoading ||
    healthQuery.isLoading;

  const isError =
    threadsQuery.isError ||
    agentThreadsQuery.isError ||
    connectorsQuery.isError ||
    localModelsQuery.isError ||
    healthQuery.isError;

  return {
    statCards,
    isLoading,
    isError,
    healthStatus: healthQuery.data?.status ?? null,
    healthServices: healthQuery.data?.services ?? [],
    healthSummary,
  };
}
