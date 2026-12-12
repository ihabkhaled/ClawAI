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
  ] as const)('%s defaults to the value the old constant had', (name, expected) => {
    expect(settings[name].default).toBe(expected);
  });

  it('keeps every key under the payment scope with a unit, description, group and appliesAt', () => {
    expect(paymentSettingsRegistry.definitions).toHaveLength(5);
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
    ] as const) {
      expect(settings[name].failMode).toBe(SettingFailMode.Default);
    }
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
  ] as const)('refuses %s = %i and never clamps it', (name, value) => {
    const result = validateValue(settings[name], value);
    expect(result.ok).toBe(false);
  });

  it('holds no key outside the keys a production reader exists for', () => {
    expect([...paymentSettingsRegistry.keys()].sort()).toEqual([
      'payment.adminUserRecentInvoiceLimit',
      'payment.checkoutSessionTtlMs',
      'payment.invoiceDeliveryBatchSize',
      'payment.outboxDrainBatchSize',
      'payment.planCatalogTimeoutMs',
    ]);
  });
});
