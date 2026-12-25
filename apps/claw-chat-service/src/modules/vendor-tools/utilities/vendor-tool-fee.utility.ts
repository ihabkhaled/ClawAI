import { randomUUID } from 'node:crypto';
import type { PaygHold, PaygPlatformCostInput } from '@claw/shared-entitlements';

import type { VendorFeeOwner, VendorToolUsage } from '../types/vendor-tool.types';
import { chargeVendorToolUsage } from './vendor-tool-price.utility';

/**
 * The vendor fee to record for an answer whose hold takes no money: charging is off, or the connector is not
 * billed in credit. A metered hold settles the same calls in auth-service, so it gives nothing here and no fee
 * is counted twice. An administrator has no limit and gives nothing.
 */
export function unmeteredVendorFee(
  hold: PaygHold,
  owner: VendorFeeOwner,
  usage: VendorToolUsage,
): PaygPlatformCostInput | undefined {
  if (hold.reason !== 'METERING_DISABLED' && hold.reason !== 'NOT_PAYG') return undefined;
  if (owner.userId === undefined || owner.userId.length === 0) return undefined;
  const { plan, ...call } = owner;
  const { costMicroUsd } = chargeVendorToolUsage({
    usage,
    rates: plan.rates,
    maxSearchCalls: plan.searchMax,
    maxCodeRuns: plan.codeMax,
  });
  return costMicroUsd > 0
    ? { ...call, requestId: `vendor-fee:${randomUUID()}`, costMicroUsd, occurredAt: new Date() }
    : undefined;
}
