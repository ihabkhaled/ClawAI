import { useEffect, useRef } from 'react';

import type { HighlightRetryInput } from '@/types/highlight.types';
import { highlightRetryStep } from '@/utilities/highlight-retry.utility';

/** Once the retried video is checked and the models are judged, jumps past what needs nothing. */
export function useHighlightRetryAdvance(isApplied: boolean, input: HighlightRetryInput): void {
  const { config, form, models, source, stepIndex, goTo } = input;
  const done = useRef(false);

  useEffect(() => {
    const isReady = isApplied && config !== null && source.probe !== null && !models.isLoading;
    // A user who already moved on is left where they are.
    if (done.current || !isReady || stepIndex !== 0) {
      return;
    }
    done.current = true;
    goTo(highlightRetryStep({ form, limits: config.limits, models }));
  }, [isApplied, config, form, models, source.probe, stepIndex, goTo]);
}
