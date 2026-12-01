import { useEffect, useState } from 'react';

import {
  HIGHLIGHT_DEADLINE_TICK_MS,
  HIGHLIGHT_MAX_TIMER_MS,
} from '@/constants/highlight.constants';

/**
 * Milliseconds left until `deadline` on the reader's clock, never below 0; null without a deadline.
 * It ticks every 10 s and once more at the deadline itself, then stops.
 */
export function useHighlightCountdown(deadline: string | null): number | null {
  const end = deadline === null ? Number.NaN : Date.parse(deadline);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (Number.isNaN(end)) {
      return undefined;
    }
    const read = (): void => setNow(Date.now());
    read();
    const ticker = setInterval(() => {
      read();
      if (Date.now() >= end) {
        clearInterval(ticker);
      }
    }, HIGHLIGHT_DEADLINE_TICK_MS);
    const wait = Math.min(Math.max(0, end - Date.now()), HIGHLIGHT_MAX_TIMER_MS);
    const atDeadline = setTimeout(read, wait);
    return (): void => {
      clearInterval(ticker);
      clearTimeout(atDeadline);
    };
  }, [end]);

  return Number.isNaN(end) ? null : Math.max(0, end - now);
}
