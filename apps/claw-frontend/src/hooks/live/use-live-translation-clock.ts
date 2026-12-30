import { useEffect, useState } from 'react';

import type { LiveFeedCard } from '@/types/live.types';
import { nextLiveTranslationDeadline } from '@/utilities/live-reveal.utility';

/** The time the translation wait is judged at; moves on when the next waiting card times out. */
export function useLiveTranslationClock(cards: readonly LiveFeedCard[], language: string): number {
  const [now, setNow] = useState(() => Date.now());
  const deadline = nextLiveTranslationDeadline(cards, language, now);

  useEffect(() => {
    if (deadline === null) {
      return undefined;
    }
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, deadline - Date.now()));
    return (): void => clearTimeout(timer);
  }, [deadline]);

  return now;
}
