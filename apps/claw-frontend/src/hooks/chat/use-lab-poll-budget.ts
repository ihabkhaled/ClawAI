import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useRef } from 'react';

import { hasOpenPluginPrompt, readTotalPauseMs } from '@/utilities/plugin-prompt-open.utility';

/**
 * The give-up budget of a lab's result polling. `spend()` is called once per poll and answers
 * whether the budget is used up. A poll made while a connect or approval card is open is not
 * counted (the run is paused on purpose), but only for the admin's card wait twice over in total
 * (`readTotalPauseMs`, from `connections.pollMaxMs`), so nothing can poll forever; before the
 * server's timing is known nothing is skipped. `reset()` starts a new run.
 */
export function useLabPollBudget(
  maxPolls: number,
  intervalMs: number,
): { spend: () => boolean; reset: () => void } {
  const queryClient = useQueryClient();
  const pollsRef = useRef(0);
  const pausedMsRef = useRef(0);

  const spend = useCallback((): boolean => {
    if (
      pausedMsRef.current < readTotalPauseMs(queryClient) &&
      hasOpenPluginPrompt(queryClient, Date.now())
    ) {
      pausedMsRef.current += intervalMs;
      return false;
    }
    pollsRef.current += 1;
    return pollsRef.current >= maxPolls;
  }, [queryClient, maxPolls, intervalMs]);

  const reset = useCallback((): void => {
    pollsRef.current = 0;
    pausedMsRef.current = 0;
  }, []);

  return { spend, reset };
}
