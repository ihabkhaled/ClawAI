import { useQuery } from '@tanstack/react-query';

import { DEEP_RESEARCH_ELIGIBILITY_STALE_MS } from '@/constants/deep-research.constants';
import { ROUTES } from '@/constants/routes.constants';
import { DeepResearchRefusal } from '@/enums/deep-research.enum';
import { useCanOpenRoute } from '@/hooks/auth/use-can-open-route';
import { useTranslation } from '@/lib/i18n';
import { deepResearchRepository } from '@/repositories/research/deep-research.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseDeepResearchComposerLinkReturn } from '@/types/deep-research.types';

/**
 * The composer's way to background research. Shown only when this user's plan has
 * it (a busy platform or a used-up month still shows it: the page explains why).
 */
export function useDeepResearchComposerLink(): UseDeepResearchComposerLinkReturn {
  const { t } = useTranslation();
  const canOpen = useCanOpenRoute();
  const eligibility = useQuery({
    queryKey: queryKeys.deepResearch.eligibility(),
    queryFn: () => deepResearchRepository.eligibility(),
    staleTime: DEEP_RESEARCH_ELIGIBILITY_STALE_MS,
    retry: false,
  });
  const reason = eligibility.data?.reason ?? null;
  return {
    visible:
      canOpen(ROUTES.DEEP_RESEARCH) &&
      eligibility.data !== undefined &&
      reason !== DeepResearchRefusal.SWITCHED_OFF &&
      reason !== DeepResearchRefusal.NOT_ON_PLAN &&
      reason !== DeepResearchRefusal.PLAN_UNREADABLE,
    label: t('deepResearch.composerLink'),
  };
}
