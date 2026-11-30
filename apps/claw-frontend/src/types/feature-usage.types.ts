import type { HighlightLimitsView, ProductFeature } from '@claw/shared-types';

import type { BillingUsage } from '@/types/billing.types';
import type { FeatureAccessView } from '@/types/feature-access.types';
import type { TranslateFunction } from '@/types/i18n.types';
import type { UseLiveUsageResult } from '@/types/live.types';

export type FeatureUsageInput = {
  live: FeatureAccessView;
  highlights: FeatureAccessView;
  threads: FeatureAccessView;
  liveUsage: UseLiveUsageResult;
  highlightLimits: HighlightLimitsView | null;
  billingUsage: BillingUsage | null;
};

export type FeatureUsageLine = {
  feature: ProductFeature;
  nameKey: string;
  valueKey: string;
  valueParams?: Record<string, string | number>;
  /** Where the line leads (the upgrade offer of a locked feature). */
  href?: string;
};

/** A hidden feature with content made earlier: the way back to manage it. */
export type FeatureManageLink = {
  feature: ProductFeature;
  href: string;
  labelKey: string;
};

export type UseFeatureUsageResult = {
  lines: FeatureUsageLine[];
  manageLinks: FeatureManageLink[];
};

export type FeatureUsageCardProps = UseFeatureUsageResult & { t: TranslateFunction };
