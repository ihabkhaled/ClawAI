import { EventPattern } from '@claw/shared-types';

import { EntitlementGrantType } from '../../../generated/prisma';

// Only the payment service may move a user onto a paid plan. This is a security
// boundary, not a label: an event claiming a paid activation from any other
// producer is rejected outright.
export const PAYMENT_SERVICE_PRODUCER = 'claw-payment-service';

// Envelope version this consumer understands. An unknown version is parked
// rather than guessed at — entitlement is a security decision, and a
// misinterpreted field could grant access nobody paid for.
export const SUPPORTED_BILLING_SCHEMA_VERSION = 1;

// Event patterns that GRANT or EXTEND entitlement.
export const ENTITLEMENT_GRANTING_PATTERNS: ReadonlyArray<string> = [
  EventPattern.BILLING_SUBSCRIPTION_ACTIVATED,
  EventPattern.BILLING_SUBSCRIPTION_RENEWED,
  EventPattern.BILLING_SUBSCRIPTION_UPGRADED,
  EventPattern.BILLING_SUBSCRIPTION_DOWNGRADED,
];

// Event patterns that REVOKE entitlement immediately.
export const ENTITLEMENT_REVOKING_PATTERNS: ReadonlyArray<string> = [
  EventPattern.BILLING_SUBSCRIPTION_CANCELLED,
  EventPattern.BILLING_SUBSCRIPTION_EXPIRED,
  EventPattern.BILLING_SUBSCRIPTION_SUSPENDED,
  EventPattern.BILLING_PAYMENT_REFUNDED,
  EventPattern.BILLING_PAYMENT_CHARGEBACK,
];

// Revocations where the customer got the money back.
export const RETURNED_PAYMENT_PATTERNS: ReadonlyArray<string> = [
  EventPattern.BILLING_PAYMENT_REFUNDED,
  EventPattern.BILLING_PAYMENT_CHARGEBACK,
];

// Plans a person was given. No subscription paid for them, so no payment event ends them.
export const GIVEN_GRANT_TYPES: ReadonlyArray<EntitlementGrantType> = [
  EntitlementGrantType.ADMIN_GRANT,
  EntitlementGrantType.PROMOTIONAL,
];

// The plan a revoked user falls back to. Leaving them plan-less would fail
// closed on every gate and read as an outage to them.
export const FREE_PLAN_SLUG = 'free';

// Written to the inbox row and logged when a paid event is older than a plan nobody paid for.
export const PAYMENT_NOT_APPLIED_ERROR =
  'PAYMENT_NOT_APPLIED: a newer assignment that no payment made is in force';
export const PAYMENT_NOT_APPLIED_ACTION = 'payment_not_applied';
// How a revocation marks the free assignment it creates.
export const REVOKED_GRANT_REASON_PREFIX = 'Revoked by ';
