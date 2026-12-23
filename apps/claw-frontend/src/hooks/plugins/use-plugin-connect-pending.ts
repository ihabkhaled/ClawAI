import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useRef } from 'react';

import { PLUGIN_CONNECT_NO_REQUESTS } from '@/constants/plugin-connect.constants';
import { pluginConnectRequestsRepository } from '@/repositories/plugins/plugin-connect-requests.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UsePluginConnectPromptsArgs } from '@/types/plugin-connect.types';

import { usePluginConnectTiming } from './use-plugin-connect-timing';

/**
 * The "connect first" questions waiting for this user. Mounted only while a reply is in flight,
 * it asks fast at first, then slower, and stops after the admin's longest wait (connections.pollMaxMs,
 * a little over the life of a request), so a card is found again after a reload or a dropped stream
 * and nothing polls forever. It waits for the server's timings and never asks on a guess.
 */
export function usePluginConnectPending({ conversationId }: UsePluginConnectPromptsArgs) {
  const queryClient = useQueryClient();
  const timing = usePluginConnectTiming();
  const startedAt = useRef(Date.now());
  const query = useQuery({
    queryKey: queryKeys.plugins.connectPending(conversationId),
    queryFn: () => pluginConnectRequestsRepository.listPending(conversationId),
    retry: false,
    enabled: timing !== undefined,
    refetchInterval: () => {
      if (timing === undefined) {
        return false;
      }
      const elapsed = Date.now() - startedAt.current;
      if (elapsed >= timing.pollMaxMs) {
        return false;
      }
      return elapsed < timing.pollFastWindowMs ? timing.pollFastMs : timing.pollSlowMs;
    },
  });
  const refresh = useCallback((): void => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.plugins.connectPendingRoot() });
  }, [queryClient]);
  return { requests: query.data ?? PLUGIN_CONNECT_NO_REQUESTS, refresh };
}
