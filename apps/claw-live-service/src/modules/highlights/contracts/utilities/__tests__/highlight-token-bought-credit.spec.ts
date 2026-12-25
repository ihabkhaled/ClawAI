import { describe, expect, it } from 'vitest';
import { QuotaWindow } from '@claw/shared-types';

import type { HighlightTokenQuota } from '../../types/highlight-token.types';
import {
  highlightQuotaForPlan,
  highlightTokenGateError,
  highlightTokenHoldFits,
} from '../highlight-token-room.utility';

const quota = (over: Partial<HighlightTokenQuota> = {}): HighlightTokenQuota => ({
  dailyLimit: 100,
  used: 100,
  unlimited: false,
  adminBypass: false,
  windows: [{ window: QuotaWindow.DAY, limit: 100, used: 100 }],
  ...over,
});

describe('Highlight jobs with bought credit past a used-up window', () => {
  it('start and hold their tokens', () => {
    const tokenQuota = quota({ boughtCreditContinues: true });

    expect(highlightTokenGateError({ isAdmin: false, tokenQuota })).toBeNull();
    expect(highlightTokenHoldFits(tokenQuota, 5_000)).toBe(true);
  });

  it('stop as before without it, and at the monthly money limit', () => {
    expect(highlightTokenHoldFits(quota(), 1)).toBe(false);
    expect(
      highlightTokenHoldFits(quota({ boughtCreditContinues: true, providerCostReached: true }), 1),
    ).toBe(false);
  });

  it('keeps the window for a job the platform pays, and lifts a paid plan', () => {
    const lifted = quota({ boughtCreditContinues: true });

    expect(highlightTokenHoldFits(highlightQuotaForPlan('free', lifted), 1)).toBe(false);
    expect(highlightTokenHoldFits(highlightQuotaForPlan('pro', lifted), 1)).toBe(true);
  });
});
