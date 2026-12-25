import type { QueryClient } from '@tanstack/react-query';

import { queryKeys } from '@/repositories/shared/query-keys';
import type { PluginConnectRequestView, PluginConnectTiming } from '@/types/plugin-connect.types';
import type { PluginConsentRequestView } from '@/types/plugin-consent-card.types';

import { isOpenConnectRequest } from './plugin-connect.utility';
import { isOpenRequest } from './plugin-consent-card.utility';

/**
 * True while a connect or approval card is waiting for the user, read from what the card hosts
 * last fetched. A card past its deadline is not open, so this is never true for longer than the
 * server keeps the question. Used to stop the "give up waiting" clocks from running while the
 * turn is paused on purpose.
 */
export function hasOpenPluginPrompt(client: QueryClient, now: number): boolean {
  const connect = client
    .getQueriesData<readonly PluginConnectRequestView[]>({
      queryKey: queryKeys.plugins.connectPendingRoot(),
    })
    .some(([, requests]) => (requests ?? []).some((request) => isOpenConnectRequest(request, now)));
  if (connect) {
    return true;
  }
  return client
    .getQueriesData<readonly PluginConsentRequestView[]>({
      queryKey: queryKeys.plugins.consentPendingRoot(),
    })
    .some(([, requests]) => (requests ?? []).some((request) => isOpenRequest(request, now)));
}

/**
 * How long ONE card may hold a run: the admin's longest wait for a card (`connections.pollMaxMs`, a
 * little over the life of a request), as the card host already fetched it. 0 until the server has
 * answered, which means "no extra waiting": the clocks behave as they did before cards existed.
 * Nothing here is a number of its own; it follows the server's setting.
 */
export function readCardPauseMs(client: QueryClient): number {
  return (
    client.getQueryData<PluginConnectTiming>(queryKeys.plugins.connectTiming())?.pollMaxMs ?? 0
  );
}

/**
 * The most extra time the "give up waiting" clocks may skip in all: a connect card and then the
 * approval cards of the run each hold it for at most one card's wait, so twice that.
 */
export function readTotalPauseMs(client: QueryClient): number {
  return readCardPauseMs(client) * 2;
}
