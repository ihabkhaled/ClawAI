import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';

import { UserRole } from '@/enums/user-role.enum';
import { useCurrentUser } from '@/hooks/auth/use-current-user';
import { useTranslation } from '@/lib/i18n';
import { plansRepository } from '@/repositories/admin/plans.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { PlanFormState, PlanShareEconomics } from '@/types/plan.types';
import { buildPlanShareEconomics } from '@/utilities/plan-share.utility';

/**
 * What the shares an operator is typing come to in real money.
 *
 * The price versions are read from the SAME query key the prices page uses, so the two screens can
 * never quote different figures. A new plan has no price yet, so there is nothing to preview.
 */
export function usePlanShareEconomics(
  planId: string | null,
  state: PlanFormState,
): PlanShareEconomics | null {
  const { locale } = useTranslation();
  const { user } = useCurrentUser();
  const isAdmin = user?.role === UserRole.ADMIN;

  const query = useQuery({
    queryKey: queryKeys.adminPlans.prices(planId ?? 'new'),
    queryFn: () => plansRepository.listPriceVersions(planId ?? ''),
    enabled: isAdmin && planId !== null,
    staleTime: 30_000,
  });

  const prices = query.data;
  const { creditSharePercent, costLimitSharePercent, monthlyProviderCostCeilingMicroUsd } = state;
  return useMemo(
    () =>
      prices === undefined
        ? null
        : buildPlanShareEconomics(
            prices,
            creditSharePercent,
            costLimitSharePercent,
            monthlyProviderCostCeilingMicroUsd,
            locale,
          ),
    [prices, creditSharePercent, costLimitSharePercent, monthlyProviderCostCeilingMicroUsd, locale],
  );
}
