import { useQuery } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';

import { MODEL_ACCESS_STALE_MS } from '@/constants/model-picker.constants';
import { highlightRepository } from '@/repositories/highlights/highlight.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { GroupedModels } from '@/types';
import type { UseHighlightModelEligibilityResult } from '@/types/highlight.types';
import { applyHighlightEligibility } from '@/utilities/highlight-eligibility.utility';
import { hashModelCatalogue } from '@/utilities/model-plan-access.utility';

/**
 * Of these models, the ones the server will accept as judges for this user. Until it answers, none
 * is offered: a picker must not show a model that Start would then refuse.
 */
export function useHighlightModelEligibility(
  candidates: readonly GroupedModels[],
): UseHighlightModelEligibilityResult {
  const refs = useMemo(
    () =>
      candidates.flatMap((group) =>
        group.models.map(({ provider, model }) => ({ provider, model })),
      ),
    [candidates],
  );
  const query = useQuery({
    queryKey: queryKeys.highlights.modelEligibility(hashModelCatalogue(refs)),
    queryFn: () => highlightRepository.checkModelEligibility(refs),
    enabled: refs.length > 0,
    staleTime: MODEL_ACCESS_STALE_MS,
    retry: false,
  });
  const { data, refetch } = query;

  return {
    groups: useMemo(() => applyHighlightEligibility(candidates, data ?? []), [candidates, data]),
    isLoading: refs.length > 0 && query.isLoading,
    // A refresh that fails keeps the list already answered, and says nothing.
    isError: query.isError && data === undefined,
    // One answer per model asked about: fewer means a part of the list was not checked.
    isPartial: data !== undefined && data.length < refs.length,
    retry: useCallback((): void => void refetch(), [refetch]),
  };
}
