import { describe, expect, it } from 'vitest';

import { ModelPricingSource } from '@/enums/model-pricing-source.enum';
import type { ModelCostCatalogRow } from '@/types/model-cost.types';
import {
  buildModelCostFormState,
  buildPublishModelCostRequest,
  isMissingOwnRates,
  isModelCostFormValid,
  resolveModelCostFormErrors,
} from '@/utilities/model-cost-form.utility';
import {
  buildPerUnitState,
  hasPerUnitPrice,
  perUnitRequestFields,
} from '@/utilities/model-cost-per-unit.utility';

const t = (key: string): string => key;

const row = (overrides: Partial<ModelCostCatalogRow> = {}): ModelCostCatalogRow => ({
  provider: 'XAI',
  modelKey: 'grok-imagine',
  displayName: null,
  pricingSource: ModelPricingSource.PUBLISHED,
  inputPerMillionMicroUsd: null,
  outputPerMillionMicroUsd: null,
  cachedInputPerMillionMicroUsd: null,
  costClass: 'STANDARD',
  isAdminOverride: false,
  version: 1,
  lastVerifiedAt: null,
  ...overrides,
});

describe('the per-unit prices in the edit form', () => {
  it('prefills each field as dollars, empty when null or not sent', () => {
    const state = buildPerUnitState(
      row({
        imagePerUnitMicroUsd: 40_000,
        ttsPerCharacterMicroUsd: 15,
        videoPerUnitMicroUsd: null,
      }),
    );
    expect(state.imagePerUnitMicroUsd).toBe('0.04');
    expect(state.ttsPerCharacterMicroUsd).toBe('0.000015');
    expect(state.videoPerUnitMicroUsd).toBe('');
    expect(state.audioPerUnitMicroUsd).toBe('');
    expect(buildPerUnitState(null).searchCallPerUnitMicroUsd).toBe('');
  });

  it('sends a typed price as the exact integer micro-USD', () => {
    const state = { ...buildPerUnitState(null), videoPerUnitMicroUsd: '0.07' };
    expect(perUnitRequestFields(null, state)).toEqual({ videoPerUnitMicroUsd: 70_000 });
  });

  it('leaves a field out when the row never showed it, and clears it when the row did', () => {
    const empty = buildPerUnitState(null);
    expect(perUnitRequestFields(row(), empty)).toEqual({});
    expect(perUnitRequestFields(row({ imagePerUnitMicroUsd: 40_000 }), empty)).toEqual({
      imagePerUnitMicroUsd: null,
    });
  });

  it('refuses what the server refuses', () => {
    const base = buildModelCostFormState(row());
    for (const bad of ['-1', '1e3', '0.0000001', '1001', 'abc', '1,5']) {
      const state = { ...base, perUnit: { ...base.perUnit, imagePerUnitMicroUsd: bad } };
      expect(isModelCostFormValid(resolveModelCostFormErrors(state, t))).toBe(false);
    }
    const ok = { ...base, perUnit: { ...base.perUnit, imagePerUnitMicroUsd: '1000' } };
    expect(isModelCostFormValid(resolveModelCostFormErrors(ok, t))).toBe(true);
  });

  it('lets an unpriced picture model publish with only a per-unit price', () => {
    const unpriced = row({ pricingSource: ModelPricingSource.UNPRICED });
    const base = buildModelCostFormState(unpriced);
    expect(isMissingOwnRates(unpriced, base)).toBe(true);
    const priced = { ...base, perUnit: { ...base.perUnit, imagePerUnitMicroUsd: '0.04' } };
    expect(hasPerUnitPrice(priced.perUnit)).toBe(true);
    expect(isMissingOwnRates(unpriced, priced)).toBe(false);
    const request = buildPublishModelCostRequest(unpriced, priced, t);
    expect(request?.imagePerUnitMicroUsd).toBe(40_000);
    expect(request?.inputPerMillionMicroUsd).toBeNull();
    expect(request?.outputPerMillionMicroUsd).toBeNull();
  });
});
