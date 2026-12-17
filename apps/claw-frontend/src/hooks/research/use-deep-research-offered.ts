import { useQuery } from '@tanstack/react-query';

import { DEEP_RESEARCH_HIDDEN_REASONS } from '@/constants/deep-research-jobs.constants';
import { DEEP_RESEARCH_ELIGIBILITY_STALE_MS } from '@/constants/deep-research.constants';
import { Permission } from '@/enums';
import { usePermissions } from '@/hooks/auth/use-permissions';
import { deepResearchRepository } from '@/repositories/research/deep-research.repository';
import { queryKeys } from '@/repositories/shared/query-keys';

/**
 * True when Deep research is on for this person: their role allows it and the switch and their
 * plan do not say no. A busy platform or a used-up month still shows it; the page explains why.
 * Nothing is asked of the server for a user whose role cannot use it.
 */
export function useDeepResearchOffered(): boolean {
  const { can } = usePermissions();
  const allowed = can(Permission.RESEARCH_USE);
  const eligibility = useQuery({
    queryKey: queryKeys.deepResearch.eligibility(),
    queryFn: () => deepResearchRepository.eligibility(),
    staleTime: DEEP_RESEARCH_ELIGIBILITY_STALE_MS,
    retry: false,
    enabled: allowed,
  });
  return (
    allowed &&
    eligibility.data !== undefined &&
    !DEEP_RESEARCH_HIDDEN_REASONS.has(eligibility.data.reason)
  );
}
