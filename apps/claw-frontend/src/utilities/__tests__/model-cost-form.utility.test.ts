import { describe, expect, it } from 'vitest';

import { ModelPricingSource } from '@/enums/model-pricing-source.enum';
import { CostClass } from '@/enums/router-models.enum';
import type { ModelCostCatalogRow } from '@/types/model-cost.types';
import {
  buildModelCostFormState,
  buildPublishModelCostRequest,
  isModelCostFormValid,
  resolveModelCostFormErrors,
} from '@/utilities/model-cost-form.utility';
import { microUsdToDecimalString } from '@/utilities/model-cost.utility';

// The translate function only has to hand back the key here.
const t = (key: string): string => key;

const row = (overrides: Partial<ModelCostCatalogRow> = {}): ModelCostCatalogRow => ({
  provider: 'GEMINI',
  modelKey: 'gemini-2.5-flash-lite',
  displayName: null,
  pricingSource: ModelPricingSource.PUBLISHED,
  inputPerMillionMicroUsd: 100_000,
  outputPerMillionMicroUsd: 400_000,
  cachedInputPerMillionMicroUsd: 10_000,
  audioInputPerMillionMicroUsd: 300_000,
  costClass: 'CHEAP',
  isAdminOverride: false,
  version: 3,
  lastVerifiedAt: null,
  ...overrides,
});

describe('the audio input rate in the edit form', () => {
  it('prefills the field from the row, as dollars', () => {
    expect(buildModelCostFormState(row()).audioInputDollarsPerMillion).toBe('0.30');
  });

  it('prefills an empty field when the model has no audio rate (null, or an older service)', () => {
    expect(
      buildModelCostFormState(row({ audioInputPerMillionMicroUsd: null }))
        .audioInputDollarsPerMillion,
    ).toBe('');
    expect(
      buildModelCostFormState(row({ audioInputPerMillionMicroUsd: undefined }))
        .audioInputDollarsPerMillion,
    ).toBe('');
    expect(buildModelCostFormState(null).audioInputDollarsPerMillion).toBe('');
  });

  it('sends the audio rate back as the same integer micro-USD it was read as', () => {
    for (const microUsd of [0, 1, 75_000, 300_000, 500_000, 1_000_000, 999_999_999]) {
      const source = row({ audioInputPerMillionMicroUsd: microUsd });
      const request = buildPublishModelCostRequest(source, buildModelCostFormState(source), t);
      expect(request?.audioInputPerMillionMicroUsd).toBe(microUsd);
    }
  });

  it('sends null for an empty field, never 0 (0 would make audio free)', () => {
    const source = row({ audioInputPerMillionMicroUsd: null });
    const request = buildPublishModelCostRequest(source, buildModelCostFormState(source), t);
    expect(request?.audioInputPerMillionMicroUsd).toBeNull();
  });

  it('sends the edited value, converted by string, not by float', () => {
    const state = { ...buildModelCostFormState(row()), audioInputDollarsPerMillion: '0.07' };
    expect(buildPublishModelCostRequest(row(), state, t)?.audioInputPerMillionMicroUsd).toBe(
      70_000,
    );
  });

  it('keeps the other rates and the class in the same request', () => {
    const request = buildPublishModelCostRequest(row(), buildModelCostFormState(row()), t);
    expect(request).toEqual({
      provider: 'GEMINI',
      modelKey: 'gemini-2.5-flash-lite',
      inputPerMillionMicroUsd: 100_000,
      outputPerMillionMicroUsd: 400_000,
      cachedInputPerMillionMicroUsd: 10_000,
      audioInputPerMillionMicroUsd: 300_000,
      cachedAudioInputPerMillionMicroUsd: null,
      costClass: CostClass.CHEAP,
      longContextThresholdTokens: null,
      longContextInputPerMillionMicroUsd: null,
      longContextCachedInputPerMillionMicroUsd: null,
      longContextOutputPerMillionMicroUsd: null,
    });
  });

  it('refuses a malformed audio rate next to the field and builds no request', () => {
    const base = buildModelCostFormState(row());
    for (const bad of ['-1', '1e3', '1,5', 'abc', '0.0000001', '1000.000001']) {
      const state = { ...base, audioInputDollarsPerMillion: bad };
      const errors = resolveModelCostFormErrors(state, t);
      expect(errors.audioInputDollarsPerMillion, bad).toBe('adminModelCosts.form.invalidRate');
      expect(isModelCostFormValid(errors), bad).toBe(false);
      expect(buildPublishModelCostRequest(row(), state, t), bad).toBeNull();
    }
  });

  it('does not tie the audio rate to the input / output pair rule', () => {
    const noPair = {
      ...buildModelCostFormState(row()),
      inputDollarsPerMillion: '',
      outputDollarsPerMillion: '',
    };
    expect(resolveModelCostFormErrors(noPair, t).audioInputDollarsPerMillion).toBeNull();
  });
});

describe('microUsdToDecimalString', () => {
  // The code before 2026-11-29: the fraction's trailing zeros were removed by a pattern.
  function oldDecimalString(microUsd: number): string {
    const digits = String(Math.trunc(Math.abs(microUsd))).padStart(7, '0');
    const split = digits.length - 6;
    const fraction = digits.slice(split).replace(/0+$/u, '').padEnd(2, '0');
    return `${digits.slice(0, split)}.${fraction}`;
  }

  it('matches the pattern-based version on every micro-USD up to 20,000 and a spread above', () => {
    for (let microUsd = 0; microUsd <= 20_000; microUsd += 1) {
      expect(microUsdToDecimalString(microUsd), String(microUsd)).toBe(oldDecimalString(microUsd));
    }
    for (let microUsd = 20_001; microUsd < 1_000_000_000; microUsd += 99_991) {
      expect(microUsdToDecimalString(microUsd), String(microUsd)).toBe(oldDecimalString(microUsd));
    }
  });

  it.each([
    [2_500_000, '2.50'],
    [75_000, '0.075'],
    [1, '0.000001'],
    [0, '0.00'],
    [10_000_000, '10.00'],
  ])('%d gives %s', (microUsd, expected) => {
    expect(microUsdToDecimalString(microUsd)).toBe(expected);
  });
});
