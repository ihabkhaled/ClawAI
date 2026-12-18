import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { deepResearchRepository } from '@/repositories/research/deep-research.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { DeepResearchBuyState } from '@/types/deep-research-jobs.types';
import { allowanceOf } from '@/utilities/deep-research-allowance.utility';
import { budgetChoiceOf } from '@/utilities/deep-research-budget.utility';

/**
 * What the "Buy Deep research" card on the billing pages offers, from the server's own eligibility:
 * the range and the start value come from the budget terms, cut at the credit the person has.
 * Nothing is bought here: the pick travels to the Deep research page, whose start holds the budget.
 */
export function useDeepResearchBuy(): DeepResearchBuyState {
  const eligibility = useQuery({
    queryKey: queryKeys.deepResearch.eligibility(),
    queryFn: () => deepResearchRepository.eligibility(),
    retry: false,
  });
  const [picked, setPicked] = useState<number | null>(null);
  const allowance = allowanceOf(eligibility.data ?? null);
  // Administrators are never charged; an older server (no terms) keeps the flat price on the page.
  if (allowance === null || allowance.exempt || allowance.budget === null) {
    return { offered: false, choice: null, value: 0, onChange: setPicked, hasNoCredit: false };
  }
  const choice = budgetChoiceOf(allowance.budget, allowance.creditAvailableMicroUsd, picked);
  return {
    offered: eligibility.data?.available === true,
    choice,
    value: choice === null ? 0 : (picked ?? choice.initialMicroUsd),
    onChange: setPicked,
    hasNoCredit: choice === null,
  };
}
