import {
  defineRegistry,
  defineSetting,
  SettingAppliesAt,
  SettingDanger,
  SettingFailMode,
  SettingType,
} from '@claw/shared-settings';

import { TUNABLE_SETTINGS_SCOPE } from '../constants/tunable-settings.constants';

/**
 * Every admin-tunable number payment-service owns (rule 76, ADR-295, ADR-297). A default here is the value the
 * code used before the key became a setting, so the first deploy changes nothing. Bounds come from the real
 * limit of each number, not from the default plus a margin. The checkout session lifetime decides how long a
 * priced order stays payable, so it is dangerous and fails closed when the registry has never been readable
 * (a session is never opened on a guessed lifetime); every other key fails to its default. The grace period
 * is dangerous too (it decides how long access outlives a payment) but fails to its default on purpose:
 * activation runs after a verified capture, so refusing would take the money and withhold the entitlement,
 * and a markPastDue that threw would leave a failed renewal unflagged so dunning never starts; the default
 * is what production ran before the key existed.
 */
export const paymentSettingsRegistry = defineRegistry(TUNABLE_SETTINGS_SCOPE, {
  checkoutSessionTtlMs: defineSetting({
    key: 'payment.checkoutSessionTtlMs',
    type: SettingType.Int,
    default: 1_800_000,
    min: 600_000,
    max: 7_200_000,
    step: 60_000,
    unit: 'ms',
    description:
      'How long a priced checkout session (subscription, upgrade, credit top-up, card setup) stays payable after it is opened. A session already open keeps the expiry it was given. Too short and a customer who is still on the gateway page can pay for a session that has already expired; too long and a stale price stays payable. 1,800,000 is 30 minutes.',
    group: 'Checkout',
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.Dangerous,
    failMode: SettingFailMode.Refuse,
  }),
  planCatalogTimeoutMs: defineSetting({
    key: 'payment.planCatalogTimeoutMs',
    type: SettingType.Int,
    default: 5_000,
    min: 1_000,
    max: 30_000,
    step: 500,
    unit: 'ms',
    description:
      'How long a checkout waits for auth-service to answer a plan, price or credit-package read before it fails cleanly. A stalled auth-service then costs one failed checkout, never a held-open request.',
    group: 'Checkout',
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  outboxDrainBatchSize: defineSetting({
    key: 'payment.outboxDrainBatchSize',
    type: SettingType.Int,
    default: 50,
    min: 1,
    max: 100,
    step: 1,
    unit: 'events',
    description:
      'Most outbox events one drain pass claims and publishes (billing events to the broker). A bigger batch clears a backlog faster and holds the drain lock longer; the lock lasts 300 s, so the ceiling is 100.',
    group: 'Outbox',
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.None,
    failMode: SettingFailMode.Default,
  }),
  invoiceDeliveryBatchSize: defineSetting({
    key: 'payment.invoiceDeliveryBatchSize',
    type: SettingType.Int,
    default: 20,
    min: 1,
    max: 30,
    step: 1,
    unit: 'invoices',
    description:
      'Most invoice e-mails one delivery pass sends. A bigger batch clears a backlog faster and sends more mail in one burst; the delivery lock lasts 30 s, so the ceiling is 30.',
    group: 'Invoices',
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.None,
    failMode: SettingFailMode.Default,
  }),
  billingGracePeriodMs: defineSetting({
    key: 'payment.billingGracePeriodMs',
    type: SettingType.Int,
    default: 259_200_000,
    min: 0,
    max: 604_800_000,
    step: 3_600_000,
    unit: 'ms',
    description:
      'How long a customer keeps paid access after a renewal fails (past due) and after a payment is verified, counted from the period end. 0 means no grace: a renewal webhook that arrives seconds late then locks out a paying customer. A change applies only to the next failed renewal or activation; grace deadlines already stored on subscriptions never change. The ceiling is 7 days because monthly is the shortest billing interval. 259,200,000 is 3 days.',
    group: 'Lifecycle',
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.Dangerous,
    failMode: SettingFailMode.Default,
  }),
  automaticRefundRetryBaseMs: defineSetting({
    key: 'payment.automaticRefundRetryBaseMs',
    type: SettingType.Int,
    default: 60_000,
    min: 60_000,
    max: 300_000,
    step: 30_000,
    unit: 'ms',
    description:
      'How long to wait before an automatic refund (the compensation for a payment that was captured but could not be activated) is tried again after the gateway failed it. Each failure doubles the wait, up to 64 times this value. The job runs every minute, so less than 60,000 changes nothing; at 300,000 the longest wait is about 5.3 hours. It only paces retries: the idempotency key and provider refund id stop a double refund. Applies to the next failure. 60,000 is 1 minute.',
    group: 'Lifecycle',
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  refundCallSettleMs: defineSetting({
    key: 'payment.refundCallSettleMs',
    type: SettingType.Int,
    default: 600_000,
    min: 120_000,
    max: 3_600_000,
    step: 60_000,
    unit: 'ms',
    description:
      'How long after a refund was sent to the gateway with no answer recorded it counts as lost (the server stopped during the call). Until then no second refund of that payment starts; after that the Refunds page shows Answer unknown. Keep it well above the gateway timeout times its retries. 600,000 is 10 minutes.',
    group: 'Lifecycle',
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  automaticRefundMaxAttempts: defineSetting({
    key: 'payment.automaticRefundMaxAttempts',
    type: SettingType.Int,
    default: 12,
    min: 3,
    max: 100,
    step: 1,
    unit: 'attempts',
    description:
      'How many times an automatic refund of a payment that could not be activated is tried at the gateway. After the last failure it is marked failed, stays in the admin Refunds list and a person must refund it. Too low and a short gateway outage leaves work for people; too high and a refund that cannot succeed is retried for days. With the default retry delay, 12 attempts take about 7 hours. Applies to the next failure.',
    group: 'Lifecycle',
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  creditBalanceTimeoutMs: defineSetting({
    key: 'payment.creditBalanceTimeoutMs',
    type: SettingType.Int,
    default: 5_000,
    min: 1_000,
    max: 30_000,
    step: 1_000,
    unit: 'ms',
    description:
      'How long a hand refund of bought credit waits for auth-service to say how much of that credit is unused. With no answer the refund is refused. Too low and a slow moment refuses refunds; too high and the administrator waits before being told.',
    group: 'Lifecycle',
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  creditReversalSettleMs: defineSetting({
    key: 'payment.creditReversalSettleMs',
    type: SettingType.Int,
    default: 60_000,
    min: 10_000,
    max: 3_600_000,
    step: 10_000,
    unit: 'ms',
    description:
      'How long after a credit reversal is sent to auth-service it still counts against the unused credit when a hand refund is checked, because the balance may not show it yet. Too low and two refunds can return the same credit; too high and a second refund for the same customer is refused for longer.',
    group: 'Lifecycle',
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  planCatalogCacheTtlMs: defineSetting({
    key: 'payment.planCatalogCacheTtlMs',
    type: SettingType.Int,
    default: 60_000,
    min: 15_000,
    max: 300_000,
    step: 15_000,
    unit: 'ms',
    description:
      'How long the plan list and the credit package list shown at checkout are kept before auth-service is asked again. Display only: the price a customer is charged comes from an uncached read of the active price, never from this cache. Too short and a checkout burst sends every page load to auth-service; too long and a newly published price takes that long to appear on the cards. 60,000 is 1 minute.',
    group: 'Checkout',
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  adminUserRecentInvoiceLimit: defineSetting({
    key: 'payment.adminUserRecentInvoiceLimit',
    type: SettingType.Int,
    default: 24,
    min: 1,
    max: 100,
    step: 1,
    unit: 'invoices',
    description:
      'How many of the most recent invoices of one customer the admin billing page lists. Display only: the totals on that page are summed over all paid invoices, not over this list.',
    group: 'Admin',
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.None,
    failMode: SettingFailMode.Default,
  }),
});
