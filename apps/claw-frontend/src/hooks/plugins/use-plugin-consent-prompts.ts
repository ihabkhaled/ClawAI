import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useRef } from 'react';

import {
  PLUGIN_CONSENT_POLL_MAX_MS,
  PLUGIN_CONSENT_POLL_MS,
} from '@/constants/plugin-consent-card.constants';
import { pluginConsentRequestsRepository } from '@/repositories/plugins/plugin-consent-requests.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type {
  DecideVariables,
  PluginConsentDecisionBody,
  PluginConsentRequestView,
} from '@/types/plugin-consent-card.types';
import { consentErrorKey, isOpenRequest } from '@/utilities/plugin-consent-card.utility';

/**
 * The questions of one conversation waiting for the user's yes or no. Mounted only while a reply is in flight, it
 * looks every two seconds for at most three minutes (a request itself lives two), so the card
 * is found after a reload or a dropped stream too. A decision refreshes the list and the
 * installs, because "Always allow" changes what the Installed page shows.
 */
export function usePluginConsentPrompts(conversationId: string) {
  const queryClient = useQueryClient();
  const startedAt = useRef(Date.now());
  const query = useQuery({
    queryKey: queryKeys.plugins.consentPending(conversationId),
    queryFn: () => pluginConsentRequestsRepository.listPending(conversationId),
    retry: false,
    refetchInterval: () =>
      Date.now() - startedAt.current < PLUGIN_CONSENT_POLL_MAX_MS ? PLUGIN_CONSENT_POLL_MS : false,
  });
  const decide = useMutation({
    mutationFn: (variables: DecideVariables) =>
      pluginConsentRequestsRepository.decide(variables.id, variables.body),
    onError: () => {
      // A refused choice means the card was showing a button the server no longer offers: ask again for its options.
      void queryClient.invalidateQueries({ queryKey: queryKeys.plugins.consentPendingRoot() });
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.plugins.consentPendingRoot() }),
        queryClient.invalidateQueries({ queryKey: queryKeys.plugins.installsRoot() }),
        queryClient.invalidateQueries({ queryKey: queryKeys.plugins.serversRoot() }),
        queryClient.invalidateQueries({ queryKey: queryKeys.plugins.chatGrants() }),
      ]);
    },
  });
  const { mutate } = decide;
  const answer = useCallback(
    (id: string, body: PluginConsentDecisionBody): void => {
      mutate({ id, body });
    },
    [mutate],
  );
  const refresh = useCallback((): void => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.plugins.consentPendingRoot() });
  }, [queryClient]);
  const open: PluginConsentRequestView[] = (query.data ?? []).filter((request) =>
    isOpenRequest(request, Date.now()),
  );
  return {
    requests: open,
    answer,
    refresh,
    isDeciding: decide.isPending,
    decideFailed: decide.isError,
    decideFailureKey: consentErrorKey(decide.error),
  };
}
