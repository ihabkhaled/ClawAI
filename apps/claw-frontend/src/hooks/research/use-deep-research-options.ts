import type { DeepResearchPriceLineKey } from '@claw/shared-types';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { deepResearchRepository } from '@/repositories/research/deep-research.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseDeepResearchOptionsReturn } from '@/types/deep-research-jobs.types';
import { optionsChoiceOf } from '@/utilities/deep-research-budget.utility';

/**
 * The extras a bought job can be given. A missing or failed quote means none are offered; it never
 * blocks a start.
 */
export function useDeepResearchOptions(enabled: boolean): UseDeepResearchOptionsReturn {
  const [picked, setPicked] = useState<DeepResearchPriceLineKey[]>([]);
  const answer = useQuery({
    queryKey: queryKeys.deepResearch.quote(),
    queryFn: () => deepResearchRepository.quote(),
    enabled,
    retry: false,
  });
  const choice = enabled && !answer.isError ? optionsChoiceOf(answer.data?.quote, picked) : null;
  return {
    quote: enabled && !answer.isError ? (answer.data?.quote ?? null) : null,
    choice:
      choice === null
        ? null
        : {
            ...choice,
            toggle: (key) =>
              setPicked((current) =>
                current.includes(key) ? current.filter((k) => k !== key) : [...current, key],
              ),
          },
    reset: () => setPicked([]),
  };
}
