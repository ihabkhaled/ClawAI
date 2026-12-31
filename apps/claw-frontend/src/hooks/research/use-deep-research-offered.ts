import { useQuery } from '@tanstack/react-query';

import { DEEP_RESEARCH_HIDDEN_REASONS } from '@/constants/deep-research-jobs.constants';
import { DEEP_RESEARCH_ELIGIBILITY_STALE_MS } from '@/constants/deep-research.constants';
import { Permission } from '@/enums';
import { DeepResearchAvailability, DeepResearchRefusal } from '@/enums/deep-research.enum';
import { usePermissions } from '@/hooks/auth/use-permissions';
import { deepResearchRepository } from '@/repositories/research/deep-research.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { DeepResearchEntry } from '@/types/deep-research-hub.types';

/**
 * What Deep research looks like for this person: shown when their role allows it and the switch and their plan
 * do not say no. A busy platform or a used-up month still shows it; the page explains why. An administrator
 * always finds it: while it is off the entry stays, marked off, and the page links to the switch.
 * Nothing is asked of the server for a user whose role cannot use it.
 */
export function useDeepResearchEntry(): DeepResearchEntry {
  const { can, isAdmin } = usePermissions();
  const allowed = can(Permission.RESEARCH_USE);
  const query = useQuery({
    queryKey: queryKeys.deepResearch.eligibility(),
    queryFn: () => deepResearchRepository.eligibility(),
    staleTime: DEEP_RESEARCH_ELIGIBILITY_STALE_MS,
    retry: false,
    enabled: allowed,
  });
  const eligibility = query.data ?? null;
  const adminSeesItOff = isAdmin && eligibility?.reason === DeepResearchRefusal.SWITCHED_OFF;
  const offered =
    allowed &&
    eligibility !== null &&
    (!DEEP_RESEARCH_HIDDEN_REASONS.has(eligibility.reason) || adminSeesItOff);
  const availability = !isAdmin
    ? null
    : (eligibility?.availability ?? (adminSeesItOff ? DeepResearchAvailability.OFF : null));
  const hasHistory = allowed && eligibility?.hasHistory === true;
  return { offered, hasHistory, availability, eligibility };
}

/** True when Deep research is shown to this person (see {@link useDeepResearchEntry}). */
export function useDeepResearchOffered(): boolean {
  return useDeepResearchEntry().offered;
}
