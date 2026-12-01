import type { HighlightJobSummary } from '@claw/shared-types';
import { useEffect, useRef } from 'react';

import { useBoundedPoll } from '@/hooks/highlights/use-bounded-poll';
import { useHighlightCountdown } from '@/hooks/highlights/use-highlight-countdown';

/**
 * The time left to download one job's results. Only the server says they are gone: when the
 * reader's clock reaches the deadline the job is read again (every 10 s, a bounded number of
 * times) until it answers `resultsExpired`, so a wrong clock never claims a deletion.
 */
export function useHighlightResultsDeadline(
  job: HighlightJobSummary,
  onDeadline: () => void,
): number | null {
  const remainingMs = useHighlightCountdown(job.resultsExpired ? null : job.clipsExpireAt);
  const isDue = remainingMs === 0;
  const onDeadlineRef = useRef(onDeadline);

  useEffect(() => {
    onDeadlineRef.current = onDeadline;
  }, [onDeadline]);

  useEffect(() => {
    if (isDue) {
      onDeadlineRef.current();
    }
  }, [isDue]);

  useBoundedPoll(isDue, onDeadline);

  return remainingMs;
}
