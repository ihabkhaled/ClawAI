import { useQuery } from '@tanstack/react-query';

import { Permission } from '@/enums/permission.enum';
import { usePermissions } from '@/hooks/auth/use-permissions';
import { plansRepository } from '@/repositories/admin/plans.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseResearchBillingPlansReturn } from '@/types/research-governance.types';

/**
 * The billing plans an admin may pick a research row for. The plans API is for administrators who
 * manage plans, so others see the existing rows by slug and cannot add one.
 */
export function useResearchBillingPlans(): UseResearchBillingPlansReturn {
  const { isAdmin, can } = usePermissions();
  const canList = isAdmin && can(Permission.ADMIN_PLANS_MANAGE);
  const query = useQuery({
    queryKey: queryKeys.adminPlans.lists(),
    queryFn: () => plansRepository.list(),
    enabled: canList,
  });
  return {
    plans: (query.data ?? []).map((plan) => ({ slug: plan.slug, name: plan.name })),
    canList,
  };
}
