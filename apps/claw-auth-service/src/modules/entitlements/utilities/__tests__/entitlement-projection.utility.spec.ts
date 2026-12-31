import { describe, expect, it } from 'vitest';
import { PlanModelAccessMode } from '../../../../generated/prisma';
import { type PlanWithAccess } from '../../../plans/types/plans.types';
import {
  pickAllowedModelAccess,
  resolveFreeCreditCeiling,
  switchedOffModelKeys,
} from '../entitlement-projection.utility';

function planWith(partial: Partial<PlanWithAccess>): PlanWithAccess {
  return partial as PlanWithAccess;
}

describe('pickAllowedModelAccess', () => {
  it('returns an empty list when there is no plan', () => {
    expect(pickAllowedModelAccess(null)).toEqual([]);
  });

  it('keeps only allowed rows', () => {
    const allowed = { provider: 'p', model: 'a', isAllowed: true };
    const denied = { provider: 'p', model: 'b', isAllowed: false };
    const plan = planWith({ modelAccess: [allowed, denied] as PlanWithAccess['modelAccess'] });
    expect(pickAllowedModelAccess(plan)).toEqual([allowed]);
  });
});

describe('switchedOffModelKeys', () => {
  const rows = [
    { provider: 'OPENAI', model: 'on', isAllowed: true },
    { provider: 'OPENAI', model: 'off', isAllowed: false },
    { provider: 'GEMINI', model: 'models/Nano', isAllowed: false },
  ] as PlanWithAccess['modelAccess'];

  it.each([PlanModelAccessMode.ALLOW_COST_CLASSES, PlanModelAccessMode.ALLOW_LIST])(
    '%s: names every switched-off model under each of its provider names',
    (modelAccessMode) => {
      const keys = switchedOffModelKeys(planWith({ modelAccessMode, modelAccess: rows }));
      expect(keys).toEqual(
        expect.arrayContaining([
          'OPENAI/off',
          'IMAGE_OPENAI/off',
          'GEMINI/nano',
          'IMAGE_GEMINI/nano',
        ]),
      );
      expect(keys.some((key) => key.endsWith('/on'))).toBe(false);
    },
  );

  it('reads no rows for an open plan, and nothing without a plan', () => {
    const open = planWith({ modelAccessMode: PlanModelAccessMode.ALLOW_ALL, modelAccess: rows });
    expect(switchedOffModelKeys(open)).toEqual([]);
    expect(switchedOffModelKeys(null)).toEqual([]);
  });
});

describe('resolveFreeCreditCeiling', () => {
  it('is null for an administrator', () => {
    const plan = planWith({ creditConnectorFreeMaxModelOutputMicroUsd: 5n });
    expect(resolveFreeCreditCeiling(true, plan)).toBeNull();
  });

  it('is null when the plan is missing or has no ceiling', () => {
    expect(resolveFreeCreditCeiling(false, null)).toBeNull();
    const plan = planWith({ creditConnectorFreeMaxModelOutputMicroUsd: null });
    expect(resolveFreeCreditCeiling(false, plan)).toBeNull();
  });

  it('converts the stored ceiling to a number', () => {
    const plan = planWith({ creditConnectorFreeMaxModelOutputMicroUsd: 7n });
    expect(resolveFreeCreditCeiling(false, plan)).toBe(7);
  });
});
