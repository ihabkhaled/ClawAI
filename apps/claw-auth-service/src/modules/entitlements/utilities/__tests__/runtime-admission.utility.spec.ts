import { describe, expect, it } from 'vitest';
import { QuotaWindow } from '@claw/shared-types';

import type { UserEntitlements } from '../../types/entitlements.types';
import { runtimeAdmissionRefusal } from '../runtime-admission.utility';

const quota = (over: Partial<UserEntitlements['quota']> = {}): UserEntitlements['quota'] => ({
  dailyLimit: 1_000,
  used: 1_000,
  remaining: 0,
  unlimited: false,
  adminBypass: false,
  windows: [{ window: QuotaWindow.DAY, limit: 1_000, used: 1_000 }],
  ...over,
});

describe('runtimeAdmissionRefusal: bought credit past a used-up token window', () => {
  it('admits a coding agent run', () => {
    expect(runtimeAdmissionRefusal(quota({ boughtCreditContinues: true }))).toBe('');
  });

  it('refuses it without bought credit or without charging, as before', () => {
    expect(runtimeAdmissionRefusal(quota())).not.toBe('');
  });

  it('still refuses at the monthly money limit', () => {
    const refusal = runtimeAdmissionRefusal(
      quota({ boughtCreditContinues: true, providerCostReached: true }),
    );

    expect(refusal).not.toBe('');
  });
});
