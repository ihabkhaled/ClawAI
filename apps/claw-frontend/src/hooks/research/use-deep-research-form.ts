import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import {
  DEEP_RESEARCH_CONSENT_CODE,
  DEEP_RESEARCH_EMPTY_FORM,
} from '@/constants/deep-research.constants';
import { deepResearchRepository } from '@/repositories/research/deep-research.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import { ApiClientError } from '@/services/shared/api-client';
import type { DeepResearchJobsAllowance } from '@/types/deep-research-jobs.types';
import type {
  StartDeepResearchRequest,
  UseDeepResearchFormReturn,
} from '@/types/deep-research.types';
import { jobNeedsPayment } from '@/utilities/deep-research-allowance.utility';
import { deepResearchRefusalKey, startRequestOf } from '@/utilities/deep-research.utility';

/** The start form. A paid job starts only after the person agrees to the shown price, every time. */
export function useDeepResearchForm(
  maxQueriesAllowed: number,
  allowance: DeepResearchJobsAllowance | null,
): UseDeepResearchFormReturn {
  const client = useQueryClient();
  const [draft, setDraft] = useState(DEEP_RESEARCH_EMPTY_FORM);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [consentOpen, setConsentOpen] = useState(false);
  const start = useMutation({
    mutationFn: (body: StartDeepResearchRequest) => deepResearchRepository.start(body),
    onSuccess: async () => {
      setDraft(DEEP_RESEARCH_EMPTY_FORM);
      setConsentOpen(false);
      await client.invalidateQueries({ queryKey: queryKeys.deepResearch.all });
    },
    onError: (error) => {
      setConsentOpen(false);
      if (
        allowance !== null &&
        error instanceof ApiClientError &&
        error.code === DEEP_RESEARCH_CONSENT_CODE
      ) {
        // The server says this job costs credit and the box has not been answered: ask now.
        setConsentOpen(true);
        return;
      }
      setErrorKey(deepResearchRefusalKey(error) ?? 'deepResearch.errors.start');
    },
  });
  const request = startRequestOf(draft, maxQueriesAllowed);
  return {
    draft,
    canSubmit: request !== null && !start.isPending,
    isStarting: start.isPending,
    errorKey,
    consentOpen,
    dismissConsent: () => setConsentOpen(false),
    confirmPaid: () => {
      if (request !== null && allowance !== null) {
        start.mutate({
          ...request,
          confirmedPaid: true,
          confirmedPriceMicroUsd: allowance.priceMicroUsd,
        });
      }
    },
    change: (patch) => {
      setErrorKey(null);
      setDraft((current) => ({ ...current, ...patch }));
    },
    submit: () => {
      if (request === null) {
        return;
      }
      // Paid jobs are agreed to every time, never remembered.
      if (jobNeedsPayment(allowance)) {
        setConsentOpen(true);
        return;
      }
      start.mutate(request);
    },
  };
}
