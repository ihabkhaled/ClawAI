import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';

import { DEEP_RESEARCH_ELIGIBILITY_STALE_MS } from '@/constants/deep-research.constants';
import { useLocale } from '@/lib/i18n';
import { deepResearchRepository } from '@/repositories/research/deep-research.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { DeepResearchOfferView } from '@/types/deep-research-chat.types';
import { buildDeepResearchEntry } from '@/utilities/deep-research-chat.utility';

/**
 * The dropdown's Deep research entry. `enabled` is false on a surface whose backend does not take the
 * mode, so no request is made there and no entry appears.
 */
export function useDeepResearchOffer(enabled: boolean): DeepResearchOfferView {
  const { locale } = useLocale();
  const eligibility = useQuery({
    queryKey: queryKeys.deepResearch.eligibility(),
    queryFn: () => deepResearchRepository.eligibility(),
    staleTime: DEEP_RESEARCH_ELIGIBILITY_STALE_MS,
    enabled,
    retry: false,
  });
  const entry = useMemo(
    () => (enabled ? buildDeepResearchEntry(eligibility.data, locale) : null),
    [enabled, eligibility.data, locale],
  );
  return { entry, isUnavailable: eligibility.data !== undefined && entry === null };
}
