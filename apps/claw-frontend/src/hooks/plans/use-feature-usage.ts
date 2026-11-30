import { ProductFeature } from '@claw/shared-types';

import { ROUTES } from '@/constants/routes.constants';
import { useBillingUsage } from '@/hooks/billing/use-billing-usage';
import { useFeatureAccess } from '@/hooks/feature-access/use-feature-access';
import { useHighlightConfig } from '@/hooks/highlights/use-highlight-config';
import { useHighlightHistory } from '@/hooks/highlights/use-highlight-history';
import { useLiveHistory } from '@/hooks/live/use-live-history';
import { useLiveUsage } from '@/hooks/live/use-live-usage';
import type { FeatureManageLink, UseFeatureUsageResult } from '@/types/feature-usage.types';
import { featureUsageLines } from '@/utilities/feature-usage.utility';

/**
 * The product-feature meters of /usage. A hidden feature gets no meter; when something was made
 * there before, a link back to manage it (the navigation no longer shows the page).
 */
export function useFeatureUsage(): UseFeatureUsageResult {
  const live = useFeatureAccess(ProductFeature.LIVE_VIDEOS);
  const highlights = useFeatureAccess(ProductFeature.HIGHLIGHTS);
  const threads = useFeatureAccess(ProductFeature.THREAD_GENERATION);
  const liveUsage = useLiveUsage(live.canCreate);
  const highlightConfig = useHighlightConfig(highlights.canCreate);
  const billing = useBillingUsage(threads.canCreate);
  const liveHistory = useLiveHistory(live.isHidden);
  const highlightHistory = useHighlightHistory(highlights.isHidden);

  const manageLinks: FeatureManageLink[] = [
    ...(live.isHidden && liveHistory.items.length > 0
      ? [
          {
            feature: ProductFeature.LIVE_VIDEOS,
            href: ROUTES.LIVE,
            labelKey: 'featureAccess.usage.manageLive',
          },
        ]
      : []),
    ...(highlights.isHidden && highlightHistory.jobs.length > 0
      ? [
          {
            feature: ProductFeature.HIGHLIGHTS,
            href: ROUTES.HIGHLIGHTS,
            labelKey: 'featureAccess.usage.manageHighlights',
          },
        ]
      : []),
  ];

  return {
    lines: featureUsageLines({
      live,
      highlights,
      threads,
      liveUsage,
      highlightLimits: highlightConfig.config?.limits ?? null,
      billingUsage: billing.usage,
    }),
    manageLinks,
  };
}
