import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { DEEP_RESEARCH_EMPTY_FORM } from '@/constants/deep-research.constants';
import { deepResearchRepository } from '@/repositories/research/deep-research.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type {
  StartDeepResearchRequest,
  UseDeepResearchFormReturn,
} from '@/types/deep-research.types';
import { deepResearchRefusalKey, startRequestOf } from '@/utilities/deep-research.utility';

/** The start form. A job starts only when the user submits it with the usage accepted. */
export function useDeepResearchForm(
  maxQueriesAllowed: number,
  onStarted: (jobId: string) => void,
): UseDeepResearchFormReturn {
  const client = useQueryClient();
  const [draft, setDraft] = useState(DEEP_RESEARCH_EMPTY_FORM);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const start = useMutation({
    mutationFn: (body: StartDeepResearchRequest) => deepResearchRepository.start(body),
    onSuccess: async (job) => {
      setDraft(DEEP_RESEARCH_EMPTY_FORM);
      onStarted(job.id);
      await client.invalidateQueries({ queryKey: queryKeys.deepResearch.all });
    },
    onError: (error) => setErrorKey(deepResearchRefusalKey(error) ?? 'deepResearch.errors.start'),
  });
  const request = startRequestOf(draft, maxQueriesAllowed);
  return {
    draft,
    canSubmit: request !== null && !start.isPending,
    isStarting: start.isPending,
    errorKey,
    change: (patch) => {
      setErrorKey(null);
      setDraft((current) => ({ ...current, ...patch }));
    },
    submit: () => {
      if (request !== null) {
        start.mutate(request);
      }
    },
  };
}
