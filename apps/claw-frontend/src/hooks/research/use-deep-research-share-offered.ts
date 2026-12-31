'use client';

import { useQuery } from '@tanstack/react-query';

import { deepResearchShareRepository } from '@/repositories/research/deep-research-share.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseDeepResearchShareOfferedReturn } from '@/types/deep-research-share.types';

/**
 * `isOffered`: the button shows while links are switched on, and afterwards only where one was made, so it can be
 * stopped. `isLive`: a link is being read now, so a saved edit is public at once.
 */
export function useDeepResearchShareOffered(jobId: string): UseDeepResearchShareOfferedReturn {
  const status = useQuery({
    queryKey: queryKeys.deepResearch.share(jobId),
    queryFn: () => deepResearchShareRepository.status(jobId),
  });
  return {
    isOffered: status.data?.available === true || (status.data?.createdAt ?? null) !== null,
    isLive: status.data?.active === true,
  };
}
