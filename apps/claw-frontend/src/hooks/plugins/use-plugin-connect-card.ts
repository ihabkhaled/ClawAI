import { useCallback, useEffect, useRef, useState } from 'react';

import { PLUGIN_CONNECT_TICK_MS } from '@/constants/plugin-connect.constants';
import { PluginConnectChoice, PluginConnectPhase } from '@/enums/plugin-connect-request.enum';
import type { UsePluginConnectCardArgs } from '@/types/plugin-connect.types';
import { openSignInPlaceholder } from '@/utilities/plugin-connect-window.utility';
import { secondsLeft } from '@/utilities/plugin-consent-card.utility';

/**
 * One connect card's behaviour: a countdown that ends at the request's deadline (the server has
 * declined it by then), the sign-in tab opened inside the click itself, and the keyboard. "Not
 * now" takes the first focus so a stray Enter never starts a sign-in; Escape is "Not now".
 */
export function usePluginConnectCard({
  card,
  onConnect,
  onDecline,
  onExpired,
}: UsePluginConnectCardArgs) {
  const { request, phase } = card;
  const [remaining, setRemaining] = useState(() => secondsLeft(request.expiresAt, Date.now()));
  const rootRef = useRef<HTMLDivElement>(null);
  const declineRef = useRef<HTMLButtonElement>(null);
  const settled = phase === PluginConnectPhase.Connected || phase === PluginConnectPhase.Finished;
  const expired = remaining <= 0 && !settled;

  useEffect(() => {
    if (settled) {
      return undefined;
    }
    const timer = setInterval(() => {
      const next = secondsLeft(request.expiresAt, Date.now());
      setRemaining(next);
      if (next <= 0) {
        clearInterval(timer);
        onExpired();
      }
    }, PLUGIN_CONNECT_TICK_MS);
    return () => {
      clearInterval(timer);
    };
  }, [request.expiresAt, settled, onExpired]);

  useEffect(() => {
    if (phase === PluginConnectPhase.Ask) {
      declineRef.current?.focus();
    }
  }, [phase]);

  const notNow = useCallback((): void => {
    onDecline(request.id, PluginConnectChoice.NotNow);
  }, [onDecline, request.id]);
  const neverSuggest = useCallback((): void => {
    onDecline(request.id, PluginConnectChoice.NeverSuggest);
  }, [onDecline, request.id]);
  const connect = useCallback((): void => {
    // The tab must be opened here, in the click, or the browser blocks it as a popup.
    onConnect(request, openSignInPlaceholder());
  }, [onConnect, request]);

  useEffect(() => {
    const root = rootRef.current;
    if (root === null || settled) {
      return undefined;
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        notNow();
      }
    };
    root.addEventListener('keydown', onKeyDown);
    return () => {
      root.removeEventListener('keydown', onKeyDown);
    };
  }, [notNow, settled]);

  return { remaining, expired, rootRef, declineRef, connect, notNow, neverSuggest };
}
