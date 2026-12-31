'use client';

import type { ReactElement } from 'react';

import { PricingStageNotice } from '@/components/billing/pricing-stage-notice';
import { usePricingStageNotice } from '@/hooks/billing/use-pricing-stage-notice';
import type { PricingStageNoticeProps } from '@/types/pricing-stage.types';

/** The notice on a signed-in screen: it reads the admin setting itself. */
export function PortalPricingStageNotice({
  className,
}: PricingStageNoticeProps): ReactElement | null {
  return usePricingStageNotice() ? <PricingStageNotice className={className} /> : null;
}
