import { CheckoutSessionPurpose } from '../../../generated/prisma';
import { type PrismaModels, type PrismaSession } from '../../../generated/prisma/client';
import { type PaidTimeHolder } from '../types/paid-time.types';

// Whether the row holding a user's `uniqueActiveKey` stands in the way of a new purchase.
//
// Only a paid period that has not ended does. Grace is access, not paid time: nothing renews on its
// own, so a customer in grace (or waiting for the lifecycle sweep) may buy again, and the new period
// starts at the payment. The exception is a row tied to a gateway subscription (older rows only):
// the gateway could still collect for it, so buying would risk a second charge.
export function holdsPaidTime(holder: PaidTimeHolder, nowMs: number): boolean {
  return (
    nowMs < holder.currentPeriodEnd.getTime() ||
    Boolean(holder.encryptedGatewaySubscriptionId) ||
    Boolean(holder.gatewaySubscriptionLookupHash)
  );
}

// The same rule as a filter: the row holding the key, only if `holdsPaidTime` is false for it.
export function paidTimeOverSubscription(
  orm: PrismaSession['orm'],
  userId: string,
  now: Date,
): ReturnType<PrismaModels['Subscription']['where']> {
  return orm.public.Subscription.where({
    uniqueActiveKey: userId,
    encryptedGatewaySubscriptionId: null,
    gatewaySubscriptionLookupHash: null,
  }).where((subscription) => subscription.currentPeriodEnd.lte(now));
}

// A NEW purchase while another subscription still has paid time: the database would refuse the
// activation, so the money must not be taken. An upgrade or a credit top-up is never refused here.
export function isRefusedSecondPurchase(
  purpose: string,
  holder: PaidTimeHolder | null,
  nowMs: number,
): boolean {
  return (
    purpose === CheckoutSessionPurpose.NEW_SUBSCRIPTION &&
    holder !== null &&
    holdsPaidTime(holder, nowMs)
  );
}
