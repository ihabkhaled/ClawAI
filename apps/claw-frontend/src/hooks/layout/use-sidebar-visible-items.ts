'use client';

import { ProductFeature } from '@claw/shared-types';
import { useMemo } from 'react';

import type { SidebarItem } from '@/constants';
import { SIDEBAR_NAV_ITEMS } from '@/constants';
import { usePermissions } from '@/hooks/auth/use-permissions';
import { usePlanFeatures } from '@/hooks/auth/use-plan-features';
import { useFeatureAccess } from '@/hooks/feature-access/use-feature-access';
import { useServiceAvailability } from '@/hooks/health/use-service-availability';
import { useDeepResearchOffered } from '@/hooks/research/use-deep-research-offered';
import type { UseSidebarVisibleItemsReturn } from '@/types';
import { applyServiceAvailability } from '@/utilities/service-availability.utility';
import { applyFeatureAccess, filterSidebarItems } from '@/utilities/sidebar-visibility.utility';

// Controller hook that returns only the sidebar items the signed-in user is
// permitted to see. An item is visible when its route requires no permission
// and no plan feature, OR the user holds both required dimensions. Parents
// with children are kept only if the parent itself is allowed; admin
// implicitly satisfies every permission and every plan feature gate.
export function useSidebarVisibleItems(): UseSidebarVisibleItemsReturn {
  const { can, isSuperAdmin } = usePermissions();
  const { has } = usePlanFeatures();
  const { health, isLoading } = useServiceAvailability();
  const live = useFeatureAccess(ProductFeature.LIVE_VIDEOS);
  const highlights = useFeatureAccess(ProductFeature.HIGHLIGHTS);
  const deepResearch = useDeepResearchOffered();

  const items = useMemo<SidebarItem[]>(() => {
    const visible = applyFeatureAccess(
      filterSidebarItems(SIDEBAR_NAV_ITEMS, can, has, isSuperAdmin).filter(
        (item) => item.deepResearch !== true || deepResearch,
      ),
      { [ProductFeature.LIVE_VIDEOS]: live, [ProductFeature.HIGHLIGHTS]: highlights },
    );
    return isLoading ? visible : applyServiceAvailability(visible, health);
  }, [can, has, live, highlights, deepResearch, health, isLoading, isSuperAdmin]);

  return { items };
}
