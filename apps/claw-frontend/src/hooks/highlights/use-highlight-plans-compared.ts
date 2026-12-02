import { useQuery } from '@tanstack/react-query';
import { useCallback, useMemo, useState } from 'react';

import { HIGHLIGHT_PLANS_CLIENT_STALE_MS } from '@/constants/highlight-plan-limits.constants';
import { ROUTES } from '@/constants/routes.constants';
import { useEntitlements } from '@/hooks/plans/use-entitlements';
import { highlightPlansRepository } from '@/repositories/highlights/highlight-plans.repository';
import { publicPricingRepository } from '@/repositories/marketing/public-pricing.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseHighlightPlansComparedResult } from '@/types/highlight-plan-limits.types';
import type { TranslateFunction } from '@/types/i18n.types';
import { buildHighlightPlanRows, planNamesBySlug } from '@/utilities/highlight-plan-limits.utility';
import { localizeHref } from '@/utilities/locale.utility';

/**
 * The plans-compared disclosure. Nothing is asked until it is opened; the plan names come from
 * the public pricing catalog (a failure there only falls back to the slug), the figures from the
 * public Highlight route, and the caller's own plan is marked by its slug.
 */
export function useHighlightPlansCompared(
  t: TranslateFunction,
  locale: string,
): UseHighlightPlansComparedResult {
  const [isOpen, setIsOpen] = useState(false);
  const plans = useQuery({
    queryKey: queryKeys.highlights.plans(),
    queryFn: () => highlightPlansRepository.list(),
    enabled: isOpen,
    staleTime: HIGHLIGHT_PLANS_CLIENT_STALE_MS,
    retry: false,
  });
  const catalog = useQuery({
    queryKey: queryKeys.publicPricing.catalog(),
    queryFn: ({ signal }) => publicPricingRepository.list(signal),
    enabled: isOpen,
    staleTime: HIGHLIGHT_PLANS_CLIENT_STALE_MS,
    retry: false,
  });
  const currentSlug = useEntitlements().entitlements?.plan?.slug ?? null;
  const rows = useMemo(
    () =>
      buildHighlightPlanRows({
        plans: plans.data ?? [],
        names: planNamesBySlug(catalog.data),
        currentSlug,
        t,
        locale,
      }),
    [plans.data, catalog.data, currentSlug, t, locale],
  );
  const { refetch } = plans;
  return {
    isOpen,
    toggle: useCallback(() => setIsOpen((open) => !open), []),
    isLoading: isOpen && plans.isLoading,
    isError: plans.isError,
    retry: useCallback(() => void refetch(), [refetch]),
    rows,
    planHref: localizeHref(ROUTES.PLAN, locale),
  };
}
