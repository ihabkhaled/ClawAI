import { type EntitlementInboxEventCreateInput } from '../../../generated/prisma';

export type ClaimInboxEventData = {
  eventId: string;
  eventType: string;
  schemaVersion: number;
  producer: string;
  userId: string;
  payloadJson: EntitlementInboxEventCreateInput['payloadJson'];
  effectiveAt: Date;
};

// Why an event did or did not change entitlement. Every rejection reason is
// distinct so the reconciliation dashboard can tell a duplicate (harmless) from
// an untrusted producer (a security event worth alerting on).
export type InboxApplyOutcome =
  | 'APPLIED'
  | 'DUPLICATE'
  | 'SKIPPED_STALE'
  | 'REJECTED_SCHEMA'
  | 'REJECTED_PRODUCER'
  | 'REJECTED_VERSION';

export type ApplyEntitlementInput = {
  pattern: string;
  userId: string;
  planId: string | null;
  /** The price version the payment was for; null when the event carried none. */
  planPriceVersionId: string | null;
  subscriptionId: string | null;
  effectiveAtMs: number;
  entitlementValidUntilMs: number;
  sourceEventId: string;
  /** Set by reconciliation: a revocation then ends only the plan that `subscriptionId` itself bought. */
  onlyEndsOwnSubscription?: boolean;
  /** The paid period without grace, when the producer sends it. */
  paidPeriodStartMs?: number;
  paidPeriodEndMs?: number;
};

/** The paid period without grace as the payment service sends it; both absent from an older producer. */
export type PaidPeriodWire = { paidPeriodStart?: string; paidPeriodEnd?: string };

/** The fields of a claimed billing event that decide what is applied. */
export type ClaimedBillingEvent = PaidPeriodWire & {
  eventId: string;
  userId: string;
  effectiveAt: string;
  entitlementValidUntil: string;
  planId?: string;
  planPriceVersionId?: string;
  subscriptionId?: string;
  isFullRefund?: boolean;
  cancelAtPeriodEnd?: boolean;
};
