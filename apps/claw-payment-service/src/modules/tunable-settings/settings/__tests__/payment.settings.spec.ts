import {
  SettingAppliesAt,
  SettingDanger,
  SettingFailMode,
  validateValue,
} from '@claw/shared-settings';

import { paymentSettingsRegistry } from '../payment.settings';

describe('payment settings registry', () => {
  const { settings } = paymentSettingsRegistry;

  // The behaviour must not change on deploy: every default is the number the code used before.
  it.each([
    // CHECKOUT_SESSION_TTL_MS = 30 * 60 * 1000
    ['checkoutSessionTtlMs', 30 * 60 * 1000],
    // PLAN_CATALOG_TIMEOUT_MS = 5_000
    ['planCatalogTimeoutMs', 5_000],
    // OUTBOX_DRAIN_BATCH_SIZE = 50
    ['outboxDrainBatchSize', 50],
    // INVOICE_DELIVERY_BATCH_SIZE = 20
    ['invoiceDeliveryBatchSize', 20],
    // ADMIN_USER_RECENT_INVOICE_LIMIT = 24
    ['adminUserRecentInvoiceLimit', 24],
    // BILLING_GRACE_PERIOD_MS env default = 3 days
    ['billingGracePeriodMs', 3 * 24 * 60 * 60 * 1000],
    // AUTOMATIC_REFUND_RETRY_BASE_MS = 60_000
    ['automaticRefundRetryBaseMs', 60_000],
    // PLAN_CATALOG_CACHE_TTL_MS = CREDIT_PACKAGE_CACHE_TTL_MS = 60_000
    ['planCatalogCacheTtlMs', 60_000],
  ] as const)('%s defaults to the value the old constant had', (name, expected) => {
    expect(settings[name].default).toBe(expected);
  });

  it('keeps every key under the payment scope with a unit, description, group and appliesAt', () => {
    expect(paymentSettingsRegistry.definitions).toHaveLength(12);
    for (const definition of paymentSettingsRegistry.definitions) {
      expect(definition.key.startsWith('payment.')).toBe(true);
      expect(definition.description.length).toBeGreaterThan(20);
      expect(definition.unit.length).toBeGreaterThan(0);
      expect(definition.group.length).toBeGreaterThan(0);
      expect(Object.values(SettingAppliesAt)).toContain(definition.appliesAt);
      expect(Object.values(SettingFailMode)).toContain(definition.failMode);
    }
  });

  it('fails the checkout lifetime closed (a priced order stays payable) and every other key to its default', () => {
    expect(settings.checkoutSessionTtlMs.danger).toBe(SettingDanger.Dangerous);
    expect(settings.checkoutSessionTtlMs.failMode).toBe(SettingFailMode.Refuse);
    expect(settings.checkoutSessionTtlMs.appliesAt).toBe(SettingAppliesAt.NextRun);
    for (const name of [
      'planCatalogTimeoutMs',
      'outboxDrainBatchSize',
      'invoiceDeliveryBatchSize',
      'adminUserRecentInvoiceLimit',
      'billingGracePeriodMs',
      'automaticRefundRetryBaseMs',
      'automaticRefundMaxAttempts',
      'planCatalogCacheTtlMs',
      'creditBalanceTimeoutMs',
      'creditReversalSettleMs',
      'refundCallSettleMs',
    ] as const) {
      expect(settings[name].failMode).toBe(SettingFailMode.Default);
    }
  });

  // Dangerous yet fail-to-default on purpose: activation runs after a verified capture (refusing would take the
  // money and withhold the entitlement) and a markPastDue that threw would leave a failed renewal unflagged.
  it('pins the grace period: 0 - 7 days in 1 hour steps, dangerous, next run, default on failure', () => {
    const grace = settings.billingGracePeriodMs;
    expect([grace.min, grace.max, grace.step]).toEqual([0, 604_800_000, 3_600_000]);
    expect(grace.unit).toBe('ms');
    expect(grace.group).toBe('Lifecycle');
    expect(grace.danger).toBe(SettingDanger.Dangerous);
    expect(grace.failMode).toBe(SettingFailMode.Default);
    expect(grace.appliesAt).toBe(SettingAppliesAt.NextRun);
  });

  it('accepts the grace period bounds and refuses 604_800_001 instead of clamping it', () => {
    expect(validateValue(settings.billingGracePeriodMs, 0).ok).toBe(true);
    expect(validateValue(settings.billingGracePeriodMs, 604_800_000).ok).toBe(true);
    expect(validateValue(settings.billingGracePeriodMs, 604_800_001).ok).toBe(false);
    expect(validateValue(settings.billingGracePeriodMs, -1).ok).toBe(false);
  });

  // The compensation cron fires every minute (below 60 s changes nothing); at 300 s the longest wait between tries
  // is 300 s x 64 = about 5.3 h, which caps how long a captured payment waits for its refund.
  it('pins the automatic refund retry base: 60 - 300 s in 30 s steps, caution, next run, default on failure', () => {
    const base = settings.automaticRefundRetryBaseMs;
    expect([base.min, base.max, base.step]).toEqual([60_000, 300_000, 30_000]);
    expect(base.unit).toBe('ms');
    expect(base.danger).toBe(SettingDanger.Caution);
    expect(base.failMode).toBe(SettingFailMode.Default);
    expect(base.appliesAt).toBe(SettingAppliesAt.NextRun);
    expect((base.max * 2 ** 6) / 3_600_000).toBeCloseTo(5.33, 2);
  });

  // Display lists only: the charge path (requireActivePrice, requireActiveCreditPackage) is uncached.
  it('pins the plan catalog cache lifetime: 15 - 300 s in 15 s steps, caution, live, default on failure', () => {
    const ttl = settings.planCatalogCacheTtlMs;
    expect([ttl.min, ttl.max, ttl.step]).toEqual([15_000, 300_000, 15_000]);
    expect(ttl.unit).toBe('ms');
    expect(ttl.danger).toBe(SettingDanger.Caution);
    expect(ttl.failMode).toBe(SettingFailMode.Default);
    expect(ttl.appliesAt).toBe(SettingAppliesAt.Live);
  });

  it('marks the catalog timeout as caution and the batch and list sizes as harmless', () => {
    expect(settings.planCatalogTimeoutMs.danger).toBe(SettingDanger.Caution);
    expect(settings.outboxDrainBatchSize.danger).toBe(SettingDanger.None);
    expect(settings.invoiceDeliveryBatchSize.danger).toBe(SettingDanger.None);
    expect(settings.adminUserRecentInvoiceLimit.danger).toBe(SettingDanger.None);
  });

  it('bounds the checkout lifetime to 10 minutes - 2 hours and the catalog timeout to 1 - 30 seconds', () => {
    expect([settings.checkoutSessionTtlMs.min, settings.checkoutSessionTtlMs.max]).toEqual([
      600_000, 7_200_000,
    ]);
    expect([settings.planCatalogTimeoutMs.min, settings.planCatalogTimeoutMs.max]).toEqual([
      1_000, 30_000,
    ]);
  });

  it('keeps every default inside its own bounds', () => {
    for (const definition of paymentSettingsRegistry.definitions) {
      expect(validateValue(definition, definition.default).ok).toBe(true);
    }
  });

  it.each([
    ['checkoutSessionTtlMs', 599_999],
    ['checkoutSessionTtlMs', 7_200_001],
    ['checkoutSessionTtlMs', 0],
    ['planCatalogTimeoutMs', 999],
    ['planCatalogTimeoutMs', 30_001],
    ['outboxDrainBatchSize', 0],
    ['outboxDrainBatchSize', 501],
    ['invoiceDeliveryBatchSize', 0],
    ['invoiceDeliveryBatchSize', 101],
    ['adminUserRecentInvoiceLimit', 0],
    ['adminUserRecentInvoiceLimit', 101],
    ['billingGracePeriodMs', 604_800_001],
    ['billingGracePeriodMs', -1],
    ['automaticRefundRetryBaseMs', 59_999],
    ['automaticRefundRetryBaseMs', 300_001],
    ['planCatalogCacheTtlMs', 14_999],
    ['planCatalogCacheTtlMs', 300_001],
  ] as const)('refuses %s = %i and never clamps it', (name, value) => {
    const result = validateValue(settings[name], value);
    expect(result.ok).toBe(false);
  });

  it('holds no key outside the keys a production reader exists for', () => {
    expect([...paymentSettingsRegistry.keys()].sort()).toEqual([
      'payment.adminUserRecentInvoiceLimit',
      'payment.automaticRefundMaxAttempts',
      'payment.automaticRefundRetryBaseMs',
      'payment.billingGracePeriodMs',
      'payment.checkoutSessionTtlMs',
      'payment.creditBalanceTimeoutMs',
      'payment.creditReversalSettleMs',
      'payment.invoiceDeliveryBatchSize',
      'payment.outboxDrainBatchSize',
      'payment.planCatalogCacheTtlMs',
      'payment.planCatalogTimeoutMs',
      'payment.refundCallSettleMs',
    ]);
  });
});
