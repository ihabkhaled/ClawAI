import { describe, expect, it } from 'vitest';

import {
  buildModelCostFormState,
  buildPublishModelCostRequest,
} from '@/utilities/model-cost-form.utility';
import { unpricedRowToCatalogRow } from '@/utilities/model-cost-unpriced.utility';

const t = (key: string): string => key;

const unpriced = unpricedRowToCatalogRow({
  provider: 'OPENAI',
  modelKey: 'brand-new',
  displayName: 'Brand new',
  pricingSource: null,
} as unknown as Parameters<typeof unpricedRowToCatalogRow>[0]);

describe('a first price and its access class', () => {
  const state = {
    ...buildModelCostFormState(unpriced),
    inputDollarsPerMillion: '8',
    outputDollarsPerMillion: '40',
  };

  it('has no class picked, so the server takes it from the price', () => {
    expect(state.costClass).toBeNull();
    expect(buildPublishModelCostRequest(unpriced, state, t)).not.toHaveProperty('costClass');
  });

  it('sends the class the operator picks', () => {
    expect(
      buildPublishModelCostRequest(unpriced, { ...state, costClass: 'CHEAP' as never }, t),
    ).toMatchObject({ costClass: 'CHEAP' });
  });

  it('keeps the class of a model that already has a price', () => {
    expect(buildModelCostFormState({ ...unpriced, version: 3, costClass: 'ULTRA' }).costClass).toBe(
      'ULTRA',
    );
  });
});
