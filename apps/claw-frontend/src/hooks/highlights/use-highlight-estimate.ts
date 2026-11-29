import type { HighlightEstimateRequest } from '@claw/shared-types';
import { useQuery } from '@tanstack/react-query';
import { useCallback } from 'react';

import { HIGHLIGHT_ESTIMATE_DEBOUNCE_MS } from '@/constants/highlight-wizard.constants';
import { QUERY_STALE_DEFAULT_MS } from '@/constants/query-policy.constants';
import { useDebounce } from '@/hooks/common/use-debounce';
import { highlightRepository } from '@/repositories/highlights/highlight.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { TranslateFunction } from '@/types';
import type { UseHighlightEstimateResult } from '@/types/highlight.types';
import { highlightRequestErrorMessage } from '@/utilities/highlight-format.utility';

/** The price range for the current choices, asked for once they stop changing. */
export function useHighlightEstimate(
  request: HighlightEstimateRequest | null,
  t: TranslateFunction,
): UseHighlightEstimateResult {
  const current = request === null ? '' : JSON.stringify(request);
  const settled = useDebounce(current, HIGHLIGHT_ESTIMATE_DEBOUNCE_MS);
  const isSettled = current !== '' && settled === current;
  const query = useQuery({
    queryKey: queryKeys.highlights.estimate(settled),
    queryFn: ({ signal }) =>
      highlightRepository.estimate(JSON.parse(settled) as HighlightEstimateRequest, { signal }),
    enabled: isSettled,
    retry: false,
    staleTime: QUERY_STALE_DEFAULT_MS,
  });
  const { refetch } = query;

  return {
    estimate: isSettled ? (query.data ?? null) : null,
    isLoading: current !== '' && (!isSettled || query.isFetching),
    error:
      isSettled && query.isError
        ? highlightRequestErrorMessage(query.error, t, 'highlights.estimate.error')
        : null,
    refresh: useCallback((): void => void refetch(), [refetch]),
  };
}
