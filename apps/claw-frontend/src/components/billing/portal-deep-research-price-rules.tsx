'use client';

import type { ReactElement } from 'react';

import { DeepResearchPriceRules } from '@/components/billing/deep-research-price-rules';
import { useDeepResearchPublicRule } from '@/hooks/billing/use-pricing-stage-notice';
import type { PricingStageNoticeProps } from '@/types/pricing-stage.types';

/** The rule on a signed-in screen: it reads the current shares itself. */
export function PortalDeepResearchPriceRules({ className }: PricingStageNoticeProps): ReactElement {
  return <DeepResearchPriceRules rule={useDeepResearchPublicRule()} className={className} />;
}
