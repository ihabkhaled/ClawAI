import { useMutation } from '@tanstack/react-query';
import { useCallback } from 'react';

import { ROUTES } from '@/constants/routes.constants';
import {
  PluginConnectChoice,
  PluginConnectNextStep,
  PluginConnectPhase,
  PluginConnectStatus,
} from '@/enums/plugin-connect-request.enum';
import { pluginConnectRequestsRepository } from '@/repositories/plugins/plugin-connect-requests.repository';
import type {
  PluginConnectRequestView,
  UsePluginConnectPromptsArgs,
} from '@/types/plugin-connect.types';
import type { PluginConnectedMessage } from '@/types/plugin-connections.types';
import {
  closeSignInPlaceholder,
  navigateSignIn,
  navigateToSitePage,
  openConnectionsPage,
} from '@/utilities/plugin-connect-window.utility';
import { buildConnectCards } from '@/utilities/plugin-connect.utility';

import { usePluginConnectPending } from './use-plugin-connect-pending';
import { usePluginConnectSessions } from './use-plugin-connect-sessions';
import { usePluginConnectedSignal } from './use-plugin-connected-signal';

/**
 * The connect cards of one conversation. Connect opens the provider in the tab the click already
 * opened, then the card waits and the server's list says when the turn can go on. Not now and
 * "do not suggest again" answer at once. Nothing here sends message text anywhere.
 */
export function usePluginConnectPrompts(args: UsePluginConnectPromptsArgs) {
  const { requests, refresh } = usePluginConnectPending(args);
  const { sessions, begin, patch, markConnected } = usePluginConnectSessions(requests);
  const decide = useMutation({
    mutationFn: (variables: { id: string; choice: PluginConnectChoice }) =>
      pluginConnectRequestsRepository.decide(variables.id, { choice: variables.choice }),
  });
  const { mutate } = decide;

  const connect = useCallback(
    (request: PluginConnectRequestView, signInWindow: Window | null): void => {
      begin(request);
      mutate(
        { id: request.id, choice: PluginConnectChoice.Connect },
        {
          onSuccess: (view) => {
            if (view.nextStep === PluginConnectNextStep.NeedsAdminSetup) {
              closeSignInPlaceholder(signInWindow);
              patch(request.id, { phase: PluginConnectPhase.Ask, failed: true });
              return;
            }
            if (view.nextStep === PluginConnectNextStep.EnterCredential) {
              if (!navigateToSitePage(signInWindow, ROUTES.PLUGINS_CONNECTIONS)) {
                openConnectionsPage(ROUTES.PLUGINS_CONNECTIONS);
              }
              patch(request.id, { phase: PluginConnectPhase.Waiting });
              return;
            }
            if (view.authorizeUrl === undefined) {
              const done = view.state === PluginConnectStatus.Connected;
              patch(request.id, {
                phase: done ? PluginConnectPhase.Connected : PluginConnectPhase.Waiting,
              });
              refresh();
              return;
            }
            const opened = navigateSignIn(signInWindow, view.authorizeUrl);
            if (!opened) {
              closeSignInPlaceholder(signInWindow);
            }
            patch(request.id, {
              phase: PluginConnectPhase.Waiting,
              authorizeUrl: view.authorizeUrl,
            });
          },
          onError: () => {
            closeSignInPlaceholder(signInWindow);
            patch(request.id, { phase: PluginConnectPhase.Ask, failed: true });
          },
        },
      );
    },
    [begin, mutate, patch, refresh],
  );

  const decline = useCallback(
    (id: string, choice: PluginConnectChoice): void => {
      mutate({ id, choice }, { onSettled: refresh });
    },
    [mutate, refresh],
  );

  const onConnected = useCallback(
    (message: PluginConnectedMessage): void => {
      if (message.connected) {
        markConnected(message.slug);
      }
      refresh();
    },
    [markConnected, refresh],
  );
  usePluginConnectedSignal(onConnected);

  return {
    cards: buildConnectCards(requests, sessions, Date.now()),
    connect,
    decline,
    refresh,
    isDeciding: decide.isPending,
    decideFailed: decide.isError,
  };
}
