import { useEffect, useRef } from 'react';

import { HIGHLIGHT_POLL_MAX_ATTEMPTS, HIGHLIGHT_POLL_MS } from '@/constants/highlight.constants';

/** Calls `tick` every 10 s while `active`, at most 360 times. After that the user refreshes. */
export function useBoundedPoll(active: boolean, tick: () => void): void {
  const tickRef = useRef(tick);

  useEffect(() => {
    tickRef.current = tick;
  }, [tick]);

  useEffect(() => {
    if (!active) {
      return undefined;
    }
    let attempts = 0;
    const timer = setInterval(() => {
      attempts += 1;
      tickRef.current();
      if (attempts >= HIGHLIGHT_POLL_MAX_ATTEMPTS) {
        clearInterval(timer);
      }
    }, HIGHLIGHT_POLL_MS);
    return (): void => clearInterval(timer);
  }, [active]);
}
