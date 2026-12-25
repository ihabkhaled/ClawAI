import type { ReactElement } from 'react';

import { BillingPlanCard } from '@/components/billing/billing-plan-card';
import type { PlanComparisonGridProps } from '@/types/billing-component.types';
import { isCurrentPlan, resolveHeldCredit } from '@/utilities/billing.utility';

export function PlanComparisonGrid({
  plans,
  subscription,
  assignedPlanSlug,
  ownPlanSlug,
  planTerms,
  interval,
  onSelect,
  pendingPlanId,
  isCheckoutBlocked = false,
  t,
}: PlanComparisonGridProps): ReactElement {
  const ordered = [...plans].sort((a, b) => a.displayOrder - b.displayOrder);

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
      {ordered.map((plan) => {
        const isCurrent = isCurrentPlan(plan, subscription) || plan.slug === assignedPlanSlug;
        return (
          <BillingPlanCard
            key={plan.id}
            plan={plan}
            interval={interval}
            isCurrent={isCurrent}
            heldCreditMicroUsd={resolveHeldCredit(
              isCurrent || plan.slug === ownPlanSlug,
              planTerms,
            )}
            onSelect={onSelect}
            isPending={pendingPlanId === plan.id}
            isCheckoutBlocked={isCheckoutBlocked}
            t={t}
          />
        );
      })}
    </div>
  );
}
