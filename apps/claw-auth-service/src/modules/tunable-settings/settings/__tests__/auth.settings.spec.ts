import {
  SettingAppliesAt,
  SettingDanger,
  SettingFailMode,
  SettingRelationOperator,
  validateValue,
} from '@claw/shared-settings';

import {
  PAYG_RESERVATION_SWEEP_INTERVAL_MS,
  PAYG_RESERVATION_TTL_MS,
} from '@claw/shared-constants';

import { authSettingsRegistry } from '../auth.settings';

describe('auth settings registry', () => {
  const { settings } = authSettingsRegistry;

  // The behaviour must not change on deploy: every default is the number the code used before.
  it.each([
    ['refreshReuseGraceMs', 30_000],
    ['sessionOnlyRefreshTtlSeconds', 12 * 60 * 60],
    ['pushMaxSubscriptionsPerUser', 10],
    ['githubReadTimeoutMs', 8_000],
    // ADR-296: the old FREE_ALLOWANCE_FALLBACK_REQUEST_CEILING_MICRO_USD ($0.15) and THREAD_FREE_REFUNDS_PER_DAY.
    ['freeTurnCeilingMicroUsd', 150_000],
    ['threadFreeRefundsPerDay', 5],
    // Rule 76 conversions: the old anti-abuse, email-change, activity and entitlement constants.
    ['networkTrialLimit', 3],
    ['networkTrialWindowMs', 24 * 60 * 60 * 1000],
    ['loginBotCheckFailureThreshold', 5],
    ['loginFailureWindowSeconds', 15 * 60],
    ['paymentEntitlementTimeoutMs', 5_000],
    ['captchaVerifyTimeoutMs', 4_000],
    ['emailChangeMaxRequestsPerDay', 5],
    ['securityActivityTtlSeconds', 7 * 24 * 60 * 60],
    ['securityActivityMaxEntries', 5_000],
    ['creditHoldTtlSeconds', 1_800],
    ['concurrencySlotTtlSeconds', 3_600],
    // ADR-307: Deep research (a price and a Free-plan guard).
    ['deepResearchOveragePriceMicroUsd', 1_000_000],
    ['deepResearchBudgetMinMicroUsd', 1_000_000],
    ['deepResearchBudgetMaxMicroUsd', 20_000_000],
    ['deepResearchBudgetMarginBps', 1060],
    // The new price rule: off, and its margin not set.
    ['deepResearchWalletPolicyEnabled', false],
    ['deepResearchGrossMarginBps', 0],
    ['deepResearchOptionRefundThresholdBps', 3_000],
    ['deepResearchOptionFullPriceBps', 5_000],
    ['deepResearchSuccessCoverageBps', 3_000],
    ['deepResearchPricePhase', 'TRIAL'],
    ['deepResearchUserDailyChargeCapMicroUsd', 50_000_000],
    ['deepResearchMaxExtensionsPerJob', 5],
    ['deepResearchTopUpMinMicroUsd', 1_000_000],
    ['mediaMarginBps', 2000],
    ['deepResearchFreeMinAccountAgeHours', 24],
    ['deepResearchClaimStaleSeconds', 60],
    ['deepResearchClaimWaitSeconds', 3],
    ['deepResearchClaimPollMs', 100],
    // Daily file allowances of a plan with no rule (owner decision 2026-12-22): new keys, no old constant.
    ['fileTransformsPerDayDefault', 20],
    ['fileGenerationsPerDayDefault', 15],
    ['fileReservationLeaseSeconds', 120],
    ['fileReservationStaleSeconds', 3_600],
    ['fileFailuresPerHour', 30],
    ['fileTryRefundsPerHour', 10],
    ['fileTryRefundDelaySeconds', 20],
    ['fileTryRefundMaxAttempts', 40],
    ['fileTryRefundSweepBatch', 50],
  ] as const)('%s defaults to the value the old constant had', (name, expected) => {
    expect(settings[name].default).toBe(expected);
  });

  // The hold counter must outlive the oldest hold the sweeper can still reclaim: its age limit plus two sweeps
  // (one skipped tick). Below that the counter forgets open holds. A change to either sweeper constant fails here.
  it('keeps the credit hold TTL floor above the sweeper reclaim age plus two sweeps', () => {
    const floorSeconds = (PAYG_RESERVATION_TTL_MS + 2 * PAYG_RESERVATION_SWEEP_INTERVAL_MS) / 1000;
    expect(settings.creditHoldTtlSeconds.min).toBeGreaterThanOrEqual(floorSeconds);
    expect(settings.creditHoldTtlSeconds.default).toBeGreaterThanOrEqual(floorSeconds);
    expect(settings.creditHoldTtlSeconds.danger).toBe(SettingDanger.Dangerous);
    expect(settings.creditHoldTtlSeconds.failMode).toBe(SettingFailMode.Default);
    expect(settings.concurrencySlotTtlSeconds.failMode).toBe(SettingFailMode.Default);
  });

  it('shows the testing phase notice until an administrator turns it off', () => {
    expect(settings.pricingStageNoticeEnabled.default).toBe(true);
    expect(settings.pricingStageNoticeEnabled.key).toBe('auth.billing.pricingStageNotice.enabled');
    expect(settings.pricingStageNoticeEnabled.failMode).toBe(SettingFailMode.Default);
  });

  it('keeps every key under the auth scope with a unit, description, group and appliesAt', () => {
    expect(authSettingsRegistry.definitions).toHaveLength(68);
    for (const definition of authSettingsRegistry.definitions) {
      expect(definition.key.startsWith('auth.')).toBe(true);
      expect(definition.description.length).toBeGreaterThan(20);
      expect(definition.unit.length).toBeGreaterThan(0);
      expect(definition.group.length).toBeGreaterThan(0);
      expect(Object.values(SettingAppliesAt)).toContain(definition.appliesAt);
      expect(Object.values(SettingFailMode)).toContain(definition.failMode);
    }
  });

  it('marks the refresh grace dangerous and the session-only lifetime as caution', () => {
    expect(settings.refreshReuseGraceMs.danger).toBe(SettingDanger.Dangerous);
    expect(settings.sessionOnlyRefreshTtlSeconds.danger).toBe(SettingDanger.Caution);
  });

  it('fails the free-turn ceiling closed (it moves money) and the refund cap to its default', () => {
    expect(settings.freeTurnCeilingMicroUsd.failMode).toBe(SettingFailMode.Refuse);
    expect(settings.freeTurnCeilingMicroUsd.danger).toBe(SettingDanger.Dangerous);
    expect(settings.freeTurnCeilingMicroUsd.appliesAt).toBe(SettingAppliesAt.NextRun);
    expect(settings.threadFreeRefundsPerDay.failMode).toBe(SettingFailMode.Default);
    expect(settings.threadFreeRefundsPerDay.danger).toBe(SettingDanger.Caution);
  });

  it('bounds the ceiling to $0.01 - $1.00 (above zero, so it cannot refuse every request) and the refund cap to 0 - 20', () => {
    expect([settings.freeTurnCeilingMicroUsd.min, settings.freeTurnCeilingMicroUsd.max]).toEqual([
      10_000, 1_000_000,
    ]);
    expect([settings.threadFreeRefundsPerDay.min, settings.threadFreeRefundsPerDay.max]).toEqual([
      0, 20,
    ]);
  });

  it('fails the new price rule closed and keeps only its margin confidential', () => {
    for (const definition of [
      settings.deepResearchWalletPolicyEnabled,
      settings.deepResearchGrossMarginBps,
      settings.deepResearchOptionRefundThresholdBps,
      settings.deepResearchOptionFullPriceBps,
      settings.deepResearchSuccessCoverageBps,
      settings.deepResearchUserDailyChargeCapMicroUsd,
    ]) {
      expect(definition.danger).toBe(SettingDanger.Dangerous);
      expect(definition.failMode).toBe(SettingFailMode.Refuse);
    }
    const confidential = authSettingsRegistry.definitions.filter((item) => item.confidential);
    expect(confidential.map((item) => item.key)).toEqual(['auth.deepResearchGrossMarginBps']);
  });

  it('keeps the lower option line at or below the full-price line', () => {
    expect(authSettingsRegistry.relations).toEqual([
      {
        left: 'auth.deepResearchOptionRefundThresholdBps',
        operator: SettingRelationOperator.LessOrEqual,
        right: 'auth.deepResearchOptionFullPriceBps',
      },
    ]);
  });

  it('states the bounds of the grace (0 to 5 minutes) and of the lifetime (1 hour to 30 days)', () => {
    expect([settings.refreshReuseGraceMs.min, settings.refreshReuseGraceMs.max]).toEqual([
      0, 300_000,
    ]);
    expect([
      settings.sessionOnlyRefreshTtlSeconds.min,
      settings.sessionOnlyRefreshTtlSeconds.max,
    ]).toEqual([3_600, 2_592_000]);
  });

  it.each([
    ['refreshReuseGraceMs', 300_001],
    ['refreshReuseGraceMs', -1],
    ['sessionOnlyRefreshTtlSeconds', 3_599],
    ['sessionOnlyRefreshTtlSeconds', 2_592_001],
    ['pushMaxSubscriptionsPerUser', 0],
    ['githubReadTimeoutMs', 999],
    ['freeTurnCeilingMicroUsd', 0],
    ['freeTurnCeilingMicroUsd', 9_999],
    ['freeTurnCeilingMicroUsd', 1_000_001],
    ['threadFreeRefundsPerDay', 21],
    ['threadFreeRefundsPerDay', -1],
    ['deepResearchGrossMarginBps', 10_000],
    ['deepResearchGrossMarginBps', -1],
    ['deepResearchOptionFullPriceBps', 10_100],
    ['deepResearchOptionRefundThresholdBps', 3_050],
    ['deepResearchSuccessCoverageBps', 1],
    ['deepResearchUserDailyChargeCapMicroUsd', -1],
    ['deepResearchUserDailyChargeCapMicroUsd', 1_000_000_001],
    ['deepResearchMaxExtensionsPerJob', -1],
    ['deepResearchMaxExtensionsPerJob', 51],
    ['deepResearchMaxExtensionsPerJob', 1.5],
    ['deepResearchTopUpMinMicroUsd', 0],
    ['deepResearchTopUpMinMicroUsd', 99_999],
  ] as const)('refuses %s = %i and never clamps it', (name, value) => {
    const result = validateValue(settings[name], value);
    expect(result.ok).toBe(false);
  });
});
