'use client';

import { AccessDenied } from '@/components/admin/access-denied';
import { LoadingSpinner } from '@/components/common/loading-spinner';
import { PlanLockedOffer } from '@/components/feature-access/plan-locked-offer';
import { PLAN_FEATURE_LABEL_KEYS } from '@/constants/upgrade-cta.constants';
import { ComponentSize } from '@/enums';
import { usePasswordChangeHold } from '@/hooks/auth/use-password-change-hold';
import { useRoutePermissionGuard } from '@/hooks/auth/use-route-permission-guard';
import { useTranslation } from '@/lib/i18n';
import type { PortalContentProps } from '@/types';

// Renders the portal page content, gating it behind the route's resolved
// requirement (a Permission, a PlanFeature, both, or neither). When
// entitlements are still loading on first render, show a spinner instead of
// flickering a refusal for plan-feature-gated routes. A page the PLAN alone
// does not include offers the upgrade; any other refusal shows <AccessDenied>.
// The backend still enforces access — this is the UI layer only.
export function PortalContent({ children }: PortalContentProps): React.ReactElement {
  const { allowed, isLoading, lockedPlanFeature } = useRoutePermissionGuard();
  const isHeldForPasswordChange = usePasswordChangeHold();
  const { t } = useTranslation();

  // A forced password change draws no other page: its queries would all be refused (ADR-265).
  if (isHeldForPasswordChange || (isLoading && !allowed)) {
    return (
      <div className="flex items-center justify-center py-20">
        <LoadingSpinner size={ComponentSize.MD} label={t('common.loading')} />
      </div>
    );
  }

  if (!allowed && lockedPlanFeature !== null) {
    // The body is not the product-feature one ("what you made stays yours to manage"): a refused
    // page cannot promise that, so it only says the plan does not include it.
    return (
      <div data-testid="route-plan-locked">
        <PlanLockedOffer
          title={t('featureAccess.locked.title', {
            feature: t(PLAN_FEATURE_LABEL_KEYS[lockedPlanFeature]),
          })}
          description={t('featureAccess.reason.PLAN_LOCKED')}
          t={t}
        />
      </div>
    );
  }

  if (!allowed) {
    return <AccessDenied t={t} />;
  }

  return <>{children}</>;
}
