import { describe, expect, it } from 'vitest';

import { readPricingStage } from '@/utilities/pricing-stage.utility';

describe('readPricingStage', () => {
  it('hides the notice only on a clear off', () => {
    expect(readPricingStage({ notice: false }).notice).toBe(false);
  });

  it.each([{ notice: true }, { notice: 'false' }, {}, null, undefined, 'off'])(
    'keeps the notice and says no rule for %j',
    (answer) => {
      expect(readPricingStage(answer)).toEqual({ notice: true, deepResearchRule: null });
    },
  );

  it('reads the shares', () => {
    const rule = { goodResultBps: 3_000, fullPriceBps: 5_000, deliveredBps: 3_000 };

    expect(readPricingStage({ deepResearchRule: rule }).deepResearchRule).toEqual(rule);
  });

  it('reads the sound price facts and leaves out the others', () => {
    const shares = { goodResultBps: 3_000, fullPriceBps: 5_000, deliveredBps: 3_000 };
    const prices = {
      limitMinMicroUsd: 1_000_000,
      limitMaxMicroUsd: 20_000_000,
      optionsPriced: false,
      trialPrices: true,
    };

    expect(
      readPricingStage({ deepResearchRule: { ...shares, ...prices } }).deepResearchRule,
    ).toEqual({ ...shares, ...prices });
    expect(
      readPricingStage({
        deepResearchRule: { ...shares, limitMinMicroUsd: 9, limitMaxMicroUsd: 1, trialPrices: 'y' },
      }).deepResearchRule,
    ).toEqual(shares);
  });

  it.each([
    { goodResultBps: 3_000 },
    { goodResultBps: 3_000, fullPriceBps: 5_000 },
    { goodResultBps: 9_000, fullPriceBps: 5_000, deliveredBps: 3_000 },
    { goodResultBps: -1, fullPriceBps: 5_000, deliveredBps: 3_000 },
    { goodResultBps: 3_000, fullPriceBps: 10_001, deliveredBps: 3_000 },
    { goodResultBps: 3_000, fullPriceBps: '5000', deliveredBps: 3_000 },
    { goodResultBps: 3_000, fullPriceBps: 5_000, deliveredBps: -1 },
  ])('refuses %j', (rule) => {
    expect(readPricingStage({ deepResearchRule: rule }).deepResearchRule).toBeNull();
  });
});
