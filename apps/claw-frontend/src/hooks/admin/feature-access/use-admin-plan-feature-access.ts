import { type FeatureAccessState } from '@claw/shared-types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { Permission } from '@/enums/permission.enum';
import { usePermissions } from '@/hooks/auth/use-permissions';
import { useTranslation } from '@/lib/i18n';
import { plansRepository } from '@/repositories/admin/plans.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type {
  UseAdminPlanFeatureAccessInput,
  UseAdminPlanFeatureAccessResult,
} from '@/types/admin-feature-access.types';
import { adminPlanAccessRows } from '@/utilities/admin-feature-access.utility';
import { invalidateUserPlanQueries } from '@/utilities/plan-cache.utility';
import { showToast } from '@/utilities/toast.utility';

/**
 * One feature's state on every active plan, saved plan by plan through auth's plan editor. The
 * plans API is for administrators who manage plans, so others get an explanation, not an error.
 */
export function useAdminPlanFeatureAccess({
  feature,
  meteredSlugs,
}: UseAdminPlanFeatureAccessInput): UseAdminPlanFeatureAccessResult {
  const { t } = useTranslation();
  const client = useQueryClient();
  const { isAdmin, can } = usePermissions();
  const canManagePlans = isAdmin && can(Permission.ADMIN_PLANS_MANAGE);
  const [chosen, setChosen] = useState<Record<string, FeatureAccessState>>({});
  const query = useQuery({
    queryKey: queryKeys.adminPlans.lists(),
    queryFn: () => plansRepository.list(),
    enabled: canManagePlans,
  });
  const mutation = useMutation({
    mutationFn: (input: { planId: string; state: FeatureAccessState }) =>
      plansRepository.update(input.planId, { featureAccess: { [feature]: input.state } }),
    onSuccess: (_view, input) => {
      showToast.success({ description: t('featureAccess.admin.planSaved') });
      setChosen((current) =>
        Object.fromEntries(Object.entries(current).filter(([planId]) => planId !== input.planId)),
      );
      void client.invalidateQueries({ queryKey: queryKeys.adminPlans.lists() });
      void client.invalidateQueries({ queryKey: queryKeys.publicPricing.all });
      void invalidateUserPlanQueries(client);
    },
    onError: (error: Error) => showToast.apiError(error, t('featureAccess.admin.planSaveError')),
  });
  const rows = adminPlanAccessRows({
    plans: query.data ?? [],
    feature,
    chosen,
    savingPlanId: mutation.isPending ? (mutation.variables?.planId ?? null) : null,
    meteredSlugs,
  });

  return {
    t,
    canManagePlans,
    rows,
    isLoading: query.isLoading,
    isError: query.isError,
    retry: () => void query.refetch(),
    choose: (planId, state) => setChosen((current) => ({ ...current, [planId]: state })),
    save: (planId) => {
      const row = rows.find((item) => item.planId === planId);
      if (row?.isDirty === true) {
        mutation.mutate({ planId, state: row.value });
      }
    },
  };
}
