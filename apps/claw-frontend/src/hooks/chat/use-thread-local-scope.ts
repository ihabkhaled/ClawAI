import { useCallback } from 'react';

import { useLocalModelAvailability } from '@/hooks/chat/use-local-model-availability';
import type { JudgeModelOption } from '@/types';
import type { UseThreadLocalScopeResult } from '@/types/model-access.types';
import {
  isLocalOnlyRoutingMode,
  localOnlyJudgeOptions,
} from '@/utilities/local-model-scope.utility';

/**
 * What a thread's labs may offer: a local-only or privacy-first conversation offers local models
 * only, for the Compare lanes, the judge and the critic. The server refuses cloud picks anyway.
 */
export function useThreadLocalScope(
  routingMode: string | null | undefined,
): UseThreadLocalScopeResult {
  const isLocalOnly = isLocalOnlyRoutingMode(routingMode);
  const { availability } = useLocalModelAvailability(isLocalOnly);
  const judgeOptions = useCallback(
    (options: JudgeModelOption[]): JudgeModelOption[] =>
      isLocalOnly ? localOnlyJudgeOptions(options, availability) : options,
    [isLocalOnly, availability],
  );
  return { isLocalOnly, judgeOptions };
}
