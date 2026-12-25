import { hasPlanFeature, type UserEntitlements } from '@claw/shared-entitlements';
import { isMediaAdapterProvider, mediaPriceConnector } from '@claw/shared-utilities';

import { IMAGE_GENERATION_PLAN_FEATURE } from '../constants/plan-feature-refusal.constants';
import { normalizePaygProvider } from './payg-metering.utility';

/** The name a pick's price and cost class are stored under: a media adapter's connector, or its catalog name. */
export function priceProviderOf(provider: string): string {
  return mediaPriceConnector(normalizePaygProvider(provider));
}

/**
 * A media adapter's cost class comes from its connector's price row, so the class alone would open filmed video
 * to a plan whose classes include it. The plan's media gate still has to be on.
 */
export function isMediaPickLocked(ent: UserEntitlements, provider: string): boolean {
  return isMediaAdapterProvider(provider) && !hasPlanFeature(ent, IMAGE_GENERATION_PLAN_FEATURE);
}
