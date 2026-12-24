import { useCallback, useEffect, useRef, useState } from 'react';

import { PLUGIN_CONSENT_TICK_MS } from '@/constants/plugin-consent-card.constants';
import { PluginConsentChoice } from '@/enums/plugin-consent-card.enum';
import type { UsePluginConsentCardArgs } from '@/types/plugin-consent-card.types';
import { secondsLeft } from '@/utilities/plugin-consent-card.utility';

/**
 * One consent card's behaviour: a countdown that ends at the request deadline (the buttons then
 * go away and the server has already declined it) and keyboard handling. Deny takes the first
 * focus, so a stray Enter never approves anything; Escape denies.
 */
export function usePluginConsentCard({ request, onDecide, onExpired }: UsePluginConsentCardArgs) {
  const [remaining, setRemaining] = useState(() => secondsLeft(request.expiresAt, Date.now()));
  const rootRef = useRef<HTMLDivElement>(null);
  const denyRef = useRef<HTMLButtonElement>(null);
  const expired = remaining <= 0;

  useEffect(() => {
    if (secondsLeft(request.expiresAt, Date.now()) <= 0) {
      setRemaining(0);
      return undefined;
    }
    const timer = setInterval(() => {
      const next = secondsLeft(request.expiresAt, Date.now());
      setRemaining(next);
      if (next <= 0) {
        clearInterval(timer);
        onExpired();
      }
    }, PLUGIN_CONSENT_TICK_MS);
    return () => {
      clearInterval(timer);
    };
  }, [request.expiresAt, onExpired]);

  useEffect(() => {
    denyRef.current?.focus();
  }, [expired]);

  useEffect(() => {
    const root = rootRef.current;
    if (root === null) {
      return undefined;
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') {
        return;
      }
      event.stopPropagation();
      onDecide(request.id, { choice: PluginConsentChoice.Deny });
    };
    root.addEventListener('keydown', onKeyDown);
    return () => {
      root.removeEventListener('keydown', onKeyDown);
    };
  }, [onDecide, request.id]);

  const choose = useCallback(
    (choice: PluginConsentChoice): void => {
      onDecide(request.id, { choice });
    },
    [onDecide, request.id],
  );

  return {
    remaining,
    expired,
    rootRef,
    denyRef,
    choose,
  };
}
