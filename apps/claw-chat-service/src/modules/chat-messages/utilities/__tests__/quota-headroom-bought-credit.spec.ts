import { describe, expect, it } from 'vitest';
import { QuotaWindow } from '@claw/shared-types';

import type { QuotaEntitlement } from '../../types/quota-headroom.types';
import { resolveQuotaHeadroom } from '../quota-headroom.utility';

const quota = (used: number, over: Partial<QuotaEntitlement> = {}): QuotaEntitlement => ({
  dailyLimit: 1_000,
  used: 0,
  unlimited: false,
  adminBypass: false,
  windows: [
    { window: QuotaWindow.DAY, limit: 100_000, used: 0 },
    { window: QuotaWindow.MONTH, limit: 1_000, used },
  ],
  ...over,
});

describe('resolveQuotaHeadroom: bought credit past the token windows', () => {
  it.each([1_000, 5_000])('admits with no token ceiling at %s of 1000 used', (used) => {
    const headroom = resolveQuotaHeadroom(quota(used, { boughtCreditContinues: true }), 500);

    expect(headroom).toEqual({ allowed: true, maxOutputTokens: null });
  });

  it('refuses the used-up window when auth says nothing: no charging, or no bought credit', () => {
    expect(resolveQuotaHeadroom(quota(1_000), 500)).toMatchObject({
      allowed: false,
      window: QuotaWindow.MONTH,
    });
  });

  it('admits a prompt larger than the few tokens left', () => {
    const headroom = resolveQuotaHeadroom(quota(900, { boughtCreditContinues: true }), 500);

    expect(headroom).toEqual({ allowed: true, maxOutputTokens: null });
  });

  it('refuses that prompt without bought credit', () => {
    expect(resolveQuotaHeadroom(quota(900), 500)).toMatchObject({ allowed: false, remaining: 100 });
  });

  it('keeps the ceiling while the prompt fits, and a switched-off window', () => {
    expect(resolveQuotaHeadroom(quota(100, { boughtCreditContinues: true }), 500)).toMatchObject({
      maxOutputTokens: 400,
    });
    const off = quota(0, {
      boughtCreditContinues: true,
      windows: [{ window: QuotaWindow.DAY, limit: 0, used: 0 }],
    });
    expect(resolveQuotaHeadroom(off, 500)).toMatchObject({ allowed: false });
  });

  it('does not lift the monthly money limit', () => {
    const headroom = resolveQuotaHeadroom(
      quota(1_000, { boughtCreditContinues: true, providerCostReached: true }),
      0,
    );

    expect(headroom).toMatchObject({ allowed: false, providerCostReached: true });
  });
});
