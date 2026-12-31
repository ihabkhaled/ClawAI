import { useQuery, type UseQueryResult } from '@tanstack/react-query';

import { creditRepository } from '@/repositories/credit/credit.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { DeepResearchPublicRule, PricingStage } from '@/types/pricing-stage.types';

function usePricingStage(): UseQueryResult<PricingStage> {
  return useQuery({
    queryKey: queryKeys.credit.pricingStage(),
    queryFn: () => creditRepository.getPricingStage(),
  });
}

/**
 * The in-app screens: nothing until auth-service answers, so a hidden notice never flashes. A failed
 * read shows it, the same rule the public pages follow.
 */
export function usePricingStageNotice(): boolean {
  const { data, isError } = usePricingStage();
  return isError || data?.notice === true;
}

/** The Deep research cancel and option shares; null while unknown or not yet in force. */
export function useDeepResearchPublicRule(): DeepResearchPublicRule | null {
  return usePricingStage().data?.deepResearchRule ?? null;
}
