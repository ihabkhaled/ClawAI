import { ModelCostClass } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import type { ModelCostSnapshot } from '../../types/model-cost.types';
import { shownPriceBand } from '../shown-price-band.utility';

const snapshot = (overrides: Partial<ModelCostSnapshot>): ModelCostSnapshot =>
  ({
    isPriced: true,
    isFallbackRate: false,
    inputPerMillionMicroUsd: 8_000_000,
    outputPerMillionMicroUsd: 40_000_000,
    costClass: ModelCostClass.STANDARD,
    ...overrides,
  }) as ModelCostSnapshot;

describe('the cost mark the picker shows', () => {
  it('is the same for two models at the same price, whatever class each row was given', () => {
    expect(shownPriceBand(snapshot({}))).toBe(ModelCostClass.ULTRA);
    expect(shownPriceBand(snapshot({ costClass: ModelCostClass.ULTRA }))).toBe(
      ModelCostClass.ULTRA,
    );
  });

  it('calls a $0.50 model cheap although its row says ULTRA', () => {
    const haiku = snapshot({
      inputPerMillionMicroUsd: 100_000,
      outputPerMillionMicroUsd: 500_000,
      costClass: ModelCostClass.ULTRA,
    });
    expect(shownPriceBand(haiku)).toBe(ModelCostClass.CHEAP);
  });

  it('keeps the stored class of a model priced per unit, and marks no stand-in price', () => {
    const image = snapshot({
      inputPerMillionMicroUsd: 0,
      outputPerMillionMicroUsd: 0,
      imagePerUnitMicroUsd: 40_000,
      costClass: ModelCostClass.PREMIUM,
    });
    expect(shownPriceBand(image)).toBe(ModelCostClass.PREMIUM);
    expect(shownPriceBand(snapshot({ isFallbackRate: true }))).toBeNull();
    expect(shownPriceBand(snapshot({ isPriced: false }))).toBeNull();
  });
});
