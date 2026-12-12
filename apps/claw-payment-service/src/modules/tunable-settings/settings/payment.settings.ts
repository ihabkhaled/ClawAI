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
