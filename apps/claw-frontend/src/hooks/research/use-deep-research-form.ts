import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import {
  DEEP_RESEARCH_CONSENT_CODE,
  DEEP_RESEARCH_EMPTY_FORM,
} from '@/constants/deep-research.constants';
import { ROUTES } from '@/constants/routes.constants';
import { useDeepResearchDisclosure } from '@/hooks/research/use-deep-research-disclosure';
import { useDeepResearchOptions } from '@/hooks/research/use-deep-research-options';
import { deepResearchRepository } from '@/repositories/research/deep-research.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import { ApiClientError } from '@/services/shared/api-client';
import type { DeepResearchJobsAllowance } from '@/types/deep-research-jobs.types';
import type {
  StartDeepResearchRequest,
  UseDeepResearchFormReturn,
} from '@/types/deep-research.types';
import { jobNeedsPayment } from '@/utilities/deep-research-allowance.utility';
import { budgetChoiceOf } from '@/utilities/deep-research-budget.utility';
import { deepResearchRefusalKey, startRequestOf } from '@/utilities/deep-research.utility';

const noCreditForBudget = (allowance: DeepResearchJobsAllowance | null): boolean =>
  allowance !== null &&
  allowance.budget !== null &&
  budgetChoiceOf(allowance.budget, allowance.creditAvailableMicroUsd) === null;

/**
 * The start form. A paid job starts only after the person agrees to the shown price, every time.
 * `buyRequested` is a budget picked on the billing card (`?budget=`): it asks for a bought job even
 * when included jobs are left, because a budget never takes an included slot (ADR-311).
 */
export function useDeepResearchForm(
  maxQueriesAllowed: number,
  allowance: DeepResearchJobsAllowance | null,
  buyRequested = false,
  disclosureEnabled = false,
): UseDeepResearchFormReturn {
  const client = useQueryClient();
  const router = useRouter();
  const [draft, setDraft] = useState(DEEP_RESEARCH_EMPTY_FORM);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [consentOpen, setConsentOpen] = useState(false);
  // The request the privacy step cleared; the paid box sends this one, never a newer text.
  const [cleared, setCleared] = useState<StartDeepResearchRequest | null>(null);
  // Read with the form: a quote means the job is paid under it, whatever the monthly count says.
  const options = useDeepResearchOptions(allowance !== null);
  const start = useMutation({
    mutationFn: (body: StartDeepResearchRequest) => deepResearchRepository.start(body),
    onSuccess: async (job) => {
      // The job's own page shows it working; staying here would only say "already running".
      router.push(`${ROUTES.DEEP_RESEARCH}/${encodeURIComponent(job.id)}`);
      setDraft(DEEP_RESEARCH_EMPTY_FORM);
      setConsentOpen(false);
      options.reset();
      await client.invalidateQueries({ queryKey: queryKeys.deepResearch.all });
    },
    onError: (error) => {
      setConsentOpen(false);
      // A refused start may mean the prices or limits moved.
      void client.invalidateQueries({
        queryKey: queryKeys.deepResearch.quote(),
        refetchType: 'all',
      });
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
  const proceed = (next: StartDeepResearchRequest): void => {
    setCleared(next);
    // Paid jobs are agreed to every time, never remembered. With no credit for even the smallest
    // budget there is nothing to agree to: the server's refusal (with the top-up link) answers.
    const buying = buyRequested && allowance !== null && allowance.budget !== null;
    const owed = (jobNeedsPayment(allowance) || buying) && !noCreditForBudget(allowance);
    if (options.quote !== null || owed) {
      setConsentOpen(true);
      return;
    }
    start.mutate(next);
  };
  const privacy = useDeepResearchDisclosure({
    enabled: disclosureEnabled,
    onCleared: proceed,
    onRedacted: (text) =>
      setDraft((current) => ({
        ...current,
        topic: text.topic,
        questions: text.questions.join('\n'),
        focus: text.focus ?? '',
      })),
    onFailed: () => setErrorKey('deepResearch.errors.start'),
  });
  return {
    draft,
    canSubmit: request !== null && !start.isPending && !privacy.isChecking,
    isStarting: start.isPending,
    errorKey,
    consentOpen,
    disclosure: privacy.disclosure,
    options: options.choice,
    quote: options.quote,
    dismissConsent: () => setConsentOpen(false),
    confirmPaid: (budgetMicroUsd) => {
      // A server that asks for consent only here (an older page) has nothing cleared yet.
      const next = cleared ?? request;
      if (next === null || allowance === null) {
        return;
      }
      // A budget is also the price agreed to; without one (an older server) the flat price is.
      const chosen = options.choice?.chosen ?? [];
      start.mutate({
        ...next,
        ...(budgetMicroUsd === undefined || chosen.length === 0 ? {} : { options: chosen }),
        confirmedPaid: true,
        confirmedPriceMicroUsd: budgetMicroUsd ?? allowance.priceMicroUsd,
        ...(budgetMicroUsd === undefined ? {} : { budgetMicroUsd }),
      });
    },
    change: (patch) => {
      setErrorKey(null);
      setDraft((current) => ({ ...current, ...patch }));
    },
    submit: () => {
      if (request !== null) {
        privacy.gate(request);
      }
    },
  };
}
